-- =====================================================================
-- IDEBA OS — Migration 0002 : catalogue, traçabilité IMEI, stocks
-- Règles clés :
--   * le stock est porté par la variante et la boutique (stock_levels) ;
--   * il n'évolue QUE via stock_movements (append-only, jamais supprimé) ;
--   * aucun mouvement ne peut rendre le stock négatif ;
--   * les appareils sérialisés (IMEI / n° de série) sont suivis à l'unité.
-- =====================================================================

create type public.product_condition as enum ('new', 'like_new', 'used');           -- neuf / quasi neuf / seconde main
create type public.serial_status     as enum ('available', 'reserved', 'sold', 'returned', 'in_service', 'damaged');
create type public.stock_movement_type as enum (
  'opening',          -- stock initial
  'purchase_in',      -- réception fournisseur
  'manual_in',        -- entrée de marchandises hors commande
  'sale_out',         -- vente
  'sale_cancel_in',   -- annulation de vente (opération inverse)
  'customer_return_in', -- retour client
  'supplier_return_out',-- retour fournisseur
  'transfer_out', 'transfer_in',
  'adjustment_in', 'adjustment_out',  -- régularisation justifiée
  'inventory_gain', 'inventory_loss', -- écart d'inventaire physique
  'damaged_out'       -- produit endommagé sorti du stock vendable
);

-- ---------------------------------------------------------------------
-- Catégories (2 niveaux : catégorie / sous-catégorie)
-- ---------------------------------------------------------------------
create table public.categories (
  id                      uuid primary key default gen_random_uuid(),
  org_id                  uuid not null references public.organizations(id),
  parent_id               uuid references public.categories(id),
  name                    text not null,
  slug                    text not null,
  sort_order              int not null default 0,
  is_serialized_default   boolean not null default false,  -- téléphones, ordinateurs… => IMEI/série
  is_active               boolean not null default true,
  created_at              timestamptz not null default now(),
  unique (org_id, slug)
);

-- ---------------------------------------------------------------------
-- Fournisseurs (déclarés ici car référencés par le catalogue)
-- ---------------------------------------------------------------------
create table public.suppliers (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id),
  name          text not null,
  contact_name  text,
  phone         text,
  email         text,
  address       text,
  country       text default 'Côte d''Ivoire',
  notes         text,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Produits et variantes
-- ---------------------------------------------------------------------
create table public.products (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id),
  name            text not null,
  brand           text,
  category_id     uuid not null references public.categories(id),
  subcategory_id  uuid references public.categories(id),
  description     text,
  photo_url       text,
  default_supplier_id uuid references public.suppliers(id),
  is_serialized   boolean not null default false,
  warranty_months int,                         -- surcharge produit (sinon règles de garantie)
  shopify_product_id text,
  archived_at     timestamptz,                 -- archivage, jamais de suppression
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index products_org_idx on public.products (org_id) where archived_at is null;
create index products_search_idx on public.products using gin (to_tsvector('simple', coalesce(name,'') || ' ' || coalesce(brand,'')));

create table public.product_variants (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id),
  product_id      uuid not null references public.products(id),
  sku             text not null,
  barcode         text,
  storage         text,                       -- ex : 128 Go
  color           text,
  condition       public.product_condition not null default 'new',
  sale_price      numeric(14,0) not null check (sale_price >= 0),   -- FCFA, sans décimales
  promo_price     numeric(14,0) check (promo_price >= 0),
  cost_price      numeric(14,0) not null default 0 check (cost_price >= 0), -- coût moyen pondéré (frais inclus)
  alert_threshold int not null default 2 check (alert_threshold >= 0),
  shopify_variant_id text,
  archived_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (org_id, sku)
);
create unique index product_variants_barcode_uq on public.product_variants (org_id, barcode) where barcode is not null;

create table public.price_history (
  id            bigint generated always as identity primary key,
  org_id        uuid not null,
  variant_id    uuid not null references public.product_variants(id),
  sale_price    numeric(14,0),
  promo_price   numeric(14,0),
  cost_price    numeric(14,0),
  changed_by    uuid,
  changed_at    timestamptz not null default now()
);

create or replace function public.tg_price_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT'
     or new.sale_price is distinct from old.sale_price
     or new.promo_price is distinct from old.promo_price
     or new.cost_price is distinct from old.cost_price then
    insert into public.price_history (org_id, variant_id, sale_price, promo_price, cost_price, changed_by)
    values (new.org_id, new.id, new.sale_price, new.promo_price, new.cost_price, auth.uid());
  end if;
  return new;
end $$;

create trigger product_variants_price_history after insert or update on public.product_variants
  for each row execute function public.tg_price_history();
create trigger products_touch before update on public.products for each row execute function public.tg_touch_updated_at();
create trigger product_variants_touch before update on public.product_variants for each row execute function public.tg_touch_updated_at();
create trigger suppliers_touch before update on public.suppliers for each row execute function public.tg_touch_updated_at();
create trigger products_audit after insert or update on public.products for each row execute function public.tg_audit();
create trigger product_variants_audit after insert or update on public.product_variants for each row execute function public.tg_audit();

-- ---------------------------------------------------------------------
-- Niveaux de stock (calculés exclusivement par les mouvements)
-- ---------------------------------------------------------------------
create table public.stock_levels (
  store_id      uuid not null references public.stores(id),
  variant_id    uuid not null references public.product_variants(id),
  org_id        uuid not null references public.organizations(id),
  on_hand       int not null default 0 check (on_hand >= 0),
  reserved      int not null default 0 check (reserved >= 0),
  updated_at    timestamptz not null default now(),
  primary key (store_id, variant_id),
  check (reserved <= on_hand)
);

-- ---------------------------------------------------------------------
-- Appareils individuels (IMEI / numéro de série)
-- ---------------------------------------------------------------------
create table public.serial_numbers (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id),
  variant_id      uuid not null references public.product_variants(id),
  store_id        uuid not null references public.stores(id),
  imei1           text,
  imei2           text,
  serial_number   text,
  condition       public.product_condition not null,
  condition_notes text,
  unit_cost       numeric(14,0) not null check (unit_cost >= 0),  -- prix d'achat individuel (frais inclus)
  received_at     timestamptz not null default now(),
  supplier_id     uuid references public.suppliers(id),
  purchase_item_id uuid,                     -- FK ajoutée en migration 0003
  status          public.serial_status not null default 'available',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (imei1 is not null or serial_number is not null),
  check (imei1 is null or imei1 ~ '^[0-9]{15}$'),
  check (imei2 is null or imei2 ~ '^[0-9]{15}$')
);
create unique index serial_numbers_imei1_uq  on public.serial_numbers (org_id, imei1) where imei1 is not null;
create unique index serial_numbers_imei2_uq  on public.serial_numbers (org_id, imei2) where imei2 is not null;
create unique index serial_numbers_serial_uq on public.serial_numbers (org_id, serial_number) where serial_number is not null;
create index serial_numbers_variant_status_idx on public.serial_numbers (variant_id, status);
create trigger serial_numbers_touch before update on public.serial_numbers for each row execute function public.tg_touch_updated_at();
create trigger serial_numbers_audit after insert or update on public.serial_numbers for each row execute function public.tg_audit();

-- ---------------------------------------------------------------------
-- Mouvements de stock (append-only)
-- ---------------------------------------------------------------------
create table public.stock_movements (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references public.organizations(id),
  store_id        uuid not null references public.stores(id),
  variant_id      uuid not null references public.product_variants(id),
  serial_number_id uuid references public.serial_numbers(id),
  movement_type   public.stock_movement_type not null,
  quantity        int not null check (quantity <> 0),   -- signé : + entrée / - sortie
  unit_cost       numeric(14,0),
  reason          text,
  reference       text,                                 -- ex : VTE-2026-000012
  source_table    text,
  source_id       uuid,
  created_by      uuid,
  occurred_at     timestamptz not null default now(),
  check (
    (movement_type in ('opening','purchase_in','manual_in','sale_cancel_in','customer_return_in',
                       'transfer_in','adjustment_in','inventory_gain') and quantity > 0)
 or (movement_type in ('sale_out','supplier_return_out','transfer_out','adjustment_out',
                       'inventory_loss','damaged_out') and quantity < 0)
  ),
  check (movement_type not in ('adjustment_in','adjustment_out','damaged_out','inventory_gain','inventory_loss')
         or coalesce(length(trim(reason)), 0) > 0)    -- justification obligatoire
);
create index stock_movements_variant_idx on public.stock_movements (variant_id, occurred_at desc);
create index stock_movements_org_idx on public.stock_movements (org_id, occurred_at desc);

create trigger stock_movements_immutable before update or delete on public.stock_movements
  for each row execute function public.tg_forbid_mutation();

-- Applique le mouvement au niveau de stock + coût moyen pondéré
create or replace function public.tg_apply_stock_movement() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_total_on_hand int;
  v_avg numeric;
begin
  -- Coût moyen pondéré sur les entrées valorisées
  if new.movement_type in ('opening','purchase_in','manual_in') and new.unit_cost is not null then
    select coalesce(sum(on_hand),0) into v_total_on_hand from public.stock_levels where variant_id = new.variant_id;
    select cost_price into v_avg from public.product_variants where id = new.variant_id for update;
    update public.product_variants
       set cost_price = round(((v_total_on_hand * coalesce(v_avg,0)) + (new.quantity * new.unit_cost))
                              / nullif(v_total_on_hand + new.quantity, 0))
     where id = new.variant_id;
  end if;

  -- Une sortie sans ligne de stock existante est refusée en amont
  -- (tg_check_stock_movement) ; le CHECK (on_hand >= 0) reste un garde-fou.
  -- NB : PostgreSQL valide les CHECK de la ligne proposée AVANT de traiter
  -- ON CONFLICT, d'où greatest(…, 0) pour la valeur d'insertion.
  insert into public.stock_levels as sl (store_id, variant_id, org_id, on_hand)
  values (new.store_id, new.variant_id, new.org_id, greatest(new.quantity, 0))
  on conflict (store_id, variant_id) do update
     set on_hand = sl.on_hand + new.quantity, updated_at = now();
  return new;
end $$;

create trigger stock_movements_apply after insert on public.stock_movements
  for each row execute function public.tg_apply_stock_movement();

-- Contrôle de disponibilité AVANT insertion : aucune sortie au-delà du
-- stock disponible (stock physique - réservations).
create or replace function public.tg_check_stock_movement() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_available int;
begin
  if new.quantity < 0 then
    select on_hand - reserved into v_available
      from public.stock_levels where store_id = new.store_id and variant_id = new.variant_id for update;
    -- les ventes d'articles réservés libèrent la réservation avant la sortie
    if coalesce(v_available, 0) + new.quantity < 0 then
      raise exception 'Stock insuffisant pour la variante % (disponible : %, demandé : %)',
        new.variant_id, coalesce(v_available,0), -new.quantity using errcode = 'P0001';
    end if;
  end if;
  new.created_by := coalesce(new.created_by, auth.uid());
  return new;
end $$;

create trigger stock_movements_check before insert on public.stock_movements
  for each row execute function public.tg_check_stock_movement();

-- ---------------------------------------------------------------------
-- Réservations
-- ---------------------------------------------------------------------
create table public.stock_reservations (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id),
  store_id        uuid not null references public.stores(id),
  variant_id      uuid not null references public.product_variants(id),
  serial_number_id uuid references public.serial_numbers(id),
  quantity        int not null check (quantity > 0),
  customer_id     uuid,                       -- FK ajoutée en migration 0003
  order_id        uuid,                       -- FK ajoutée en migration 0004
  status          text not null default 'active' check (status in ('active','released','converted')),
  expires_at      timestamptz,
  note            text,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  closed_at       timestamptz
);

-- ---------------------------------------------------------------------
-- Inventaires physiques
-- ---------------------------------------------------------------------
create table public.inventory_counts (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id),
  store_id      uuid not null references public.stores(id),
  reference     text not null,
  status        text not null default 'draft' check (status in ('draft','validated','cancelled')),
  note          text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  validated_by  uuid,
  validated_at  timestamptz
);

create table public.inventory_count_lines (
  id            uuid primary key default gen_random_uuid(),
  count_id      uuid not null references public.inventory_counts(id) on delete cascade,
  variant_id    uuid not null references public.product_variants(id),
  expected_qty  int not null,
  counted_qty   int not null check (counted_qty >= 0),
  note          text,
  unique (count_id, variant_id)
);

-- ---------------------------------------------------------------------
-- Vues pratiques
-- ---------------------------------------------------------------------
create or replace view public.v_variant_stock with (security_invoker = true) as
select v.id as variant_id, v.org_id, v.product_id, p.name as product_name, p.brand, p.category_id,
       c.name as category_name, v.sku, v.storage, v.color, v.condition,
       v.sale_price, v.promo_price, v.cost_price, v.alert_threshold, p.is_serialized,
       coalesce(sum(sl.on_hand),0)::int as on_hand,
       coalesce(sum(sl.reserved),0)::int as reserved,
       (coalesce(sum(sl.on_hand),0) - coalesce(sum(sl.reserved),0))::int as available,
       (coalesce(sum(sl.on_hand),0) * v.cost_price)::numeric(16,0) as stock_value,
       case when coalesce(sum(sl.on_hand),0) - coalesce(sum(sl.reserved),0) <= 0 then 'out'
            when coalesce(sum(sl.on_hand),0) - coalesce(sum(sl.reserved),0) <= v.alert_threshold then 'low'
            else 'ok' end as stock_status
from public.product_variants v
join public.products p on p.id = v.product_id
join public.categories c on c.id = p.category_id
left join public.stock_levels sl on sl.variant_id = v.id
where v.archived_at is null and p.archived_at is null
group by v.id, p.id, c.id;
