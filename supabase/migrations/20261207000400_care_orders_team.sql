-- =====================================================================
-- IDEBA OS — Migration 0004 : garanties & SAV, commandes & livraisons,
-- employés & objectifs, intégrations (Shopify)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Règles de garantie (modifiables par la direction)
-- Résolution : produit > (catégorie + état) > catégorie > état > défaut.
-- ---------------------------------------------------------------------
create table public.warranty_rules (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id),
  name            text not null,
  product_id      uuid references public.products(id),
  category_id     uuid references public.categories(id),
  condition       public.product_condition,
  duration_months int not null check (duration_months >= 0),
  warranty_type   text not null default 'shop',     -- shop / manufacturer+shop / none
  conditions_text text,                             -- conditions applicables imprimées sur le reçu
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);
create trigger warranty_rules_audit after insert or update or delete on public.warranty_rules for each row execute function public.tg_audit();

create table public.warranties (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id),
  number            text not null,
  sale_id           uuid not null references public.sales(id),
  sale_item_id      uuid not null references public.sale_items(id),
  variant_id        uuid not null references public.product_variants(id),
  serial_number_id  uuid references public.serial_numbers(id),
  customer_id       uuid references public.customers(id),
  rule_id           uuid references public.warranty_rules(id),
  warranty_type     text not null,
  purchased_at      date not null,
  starts_at         date not null,
  expires_at        date not null,
  conditions_text   text,
  status            text not null default 'active' check (status in ('active','expired','void','claimed')),
  void_reason       text,
  created_at        timestamptz not null default now(),
  unique (org_id, number)
);
create index warranties_serial_idx on public.warranties (serial_number_id);
create index warranties_customer_idx on public.warranties (customer_id);

-- ---------------------------------------------------------------------
-- SAV / réclamations
-- ---------------------------------------------------------------------
create table public.service_tickets (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id),
  store_id          uuid references public.stores(id),
  reference         text not null,
  ticket_type       text not null default 'repair' check (ticket_type in ('repair','return','complaint','exchange')),
  customer_id       uuid references public.customers(id),
  warranty_id       uuid references public.warranties(id),
  serial_number_id  uuid references public.serial_numbers(id),
  device_description text,                          -- si appareil non vendu par IDEBA
  issue             text not null,                  -- panne déclarée / motif
  received_at       timestamptz not null default now(),
  diagnosis         text,
  work_done         text,
  under_warranty    boolean not null default false,
  cost              numeric(14,0) not null default 0,
  price_charged     numeric(14,0) not null default 0,
  status            text not null default 'received'
                    check (status in ('received','diagnosing','waiting_parts','in_repair','ready','returned','rejected','closed')),
  returned_at       timestamptz,
  assigned_to       uuid references public.profiles(id),
  created_by        uuid default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (org_id, reference)
);
create trigger service_tickets_touch before update on public.service_tickets for each row execute function public.tg_touch_updated_at();
create trigger service_tickets_audit after insert or update on public.service_tickets for each row execute function public.tg_audit();

create table public.service_ticket_events (
  id          bigint generated always as identity primary key,
  ticket_id   uuid not null references public.service_tickets(id),
  status      text not null,
  note        text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Commandes multicanales et livraisons
-- ---------------------------------------------------------------------
create table public.orders (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id),
  store_id          uuid not null references public.stores(id),
  reference         text not null,
  channel           public.sales_channel not null,
  external_id       text,                        -- ID Shopify / n° WhatsApp
  customer_id       uuid references public.customers(id),
  status            text not null default 'new' check (status in (
                      'new','pending_confirmation','confirmed','preparing','awaiting_payment',
                      'paid','out_for_delivery','delivered','cancelled')),
  subtotal          numeric(14,0) not null default 0,
  delivery_fee      numeric(14,0) not null default 0,
  total             numeric(14,0) generated always as (subtotal + delivery_fee) stored,
  delivery_address  text,
  delivery_commune  text,
  assigned_to       uuid references public.profiles(id),
  sale_id           uuid references public.sales(id),   -- vente générée à la confirmation
  notes             text,
  created_by        uuid default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (org_id, reference),
  unique (org_id, channel, external_id)              -- anti-doublon de synchronisation
);
create trigger orders_touch before update on public.orders for each row execute function public.tg_touch_updated_at();

create table public.order_items (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete cascade,
  variant_id  uuid references public.product_variants(id),
  description text not null,
  quantity    int not null check (quantity > 0),
  unit_price  numeric(14,0) not null check (unit_price >= 0),
  external_line_id text
);

create table public.order_status_history (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders(id),
  from_status text,
  to_status   text not null,
  note        text,
  changed_by  uuid default auth.uid(),
  changed_at  timestamptz not null default now()
);

create or replace function public.tg_order_status_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.order_status_history (order_id, from_status, to_status, changed_by)
    values (new.id, case when tg_op = 'UPDATE' then old.status end, new.status, auth.uid());
  end if;
  return new;
end $$;
create trigger orders_status_history after insert or update on public.orders
  for each row execute function public.tg_order_status_history();

create table public.deliveries (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id),
  order_id        uuid not null references public.orders(id),
  courier_name    text,
  courier_phone   text,
  address         text,
  commune         text,
  fee             numeric(14,0) not null default 0,
  status          text not null default 'pending' check (status in ('pending','assigned','in_transit','delivered','failed','cancelled')),
  scheduled_at    timestamptz,
  delivered_at    timestamptz,
  cash_collected  numeric(14,0) not null default 0,   -- encaissement à la livraison
  notes           text,
  created_at      timestamptz not null default now()
);

alter table public.sales add constraint sales_order_fk foreign key (order_id) references public.orders(id);
alter table public.stock_reservations add constraint stock_reservations_order_fk foreign key (order_id) references public.orders(id);

-- ---------------------------------------------------------------------
-- Employés, objectifs, commissions, tâches
-- ---------------------------------------------------------------------
create table public.employees (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id),
  store_id        uuid references public.stores(id),
  profile_id      uuid unique references public.profiles(id),   -- compte de connexion (facultatif)
  full_name       text not null,
  phone           text,
  job_title       text not null,
  hired_at        date,
  status          text not null default 'active' check (status in ('active','suspended','left')),
  commission_rate numeric(5,2) not null default 0 check (commission_rate between 0 and 100), -- % de la marge
  created_at      timestamptz not null default now()
);
create trigger employees_audit after insert or update on public.employees for each row execute function public.tg_audit();

create table public.sales_targets (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id),
  employee_id   uuid not null references public.employees(id),
  period_start  date not null,
  period_end    date not null,
  revenue_target numeric(14,0),
  units_target   int,
  margin_target  numeric(14,0),
  check (period_end >= period_start)
);

create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id),
  title         text not null,
  description   text,
  assigned_to   uuid references public.employees(id),
  due_at        timestamptz,
  status        text not null default 'todo' check (status in ('todo','in_progress','done','cancelled')),
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  completed_at  timestamptz
);

-- ---------------------------------------------------------------------
-- Intégrations (Shopify, WhatsApp) : journal de synchronisation
-- ---------------------------------------------------------------------
create table public.integration_sync_log (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references public.organizations(id),
  provider      text not null check (provider in ('shopify','whatsapp')),
  entity        text not null,          -- product / order / inventory
  external_id   text,
  direction     text not null check (direction in ('pull','push')),
  status        text not null check (status in ('success','error','skipped')),
  idempotency_key text,
  message       text,
  payload       jsonb,
  created_at    timestamptz not null default now(),
  unique (org_id, provider, idempotency_key)
);
