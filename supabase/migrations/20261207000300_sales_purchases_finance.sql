-- =====================================================================
-- IDEBA OS — Migration 0003 : clients, ventes, achats, finances
-- Principes :
--   * chiffre d'affaires (sales.total) ≠ encaissements (payments)
--     ≠ trésorerie (account_transactions) ≠ marge (sales.gross_margin) ;
--   * date de vente, date d'encaissement et date de dépense sont distinctes ;
--   * paiements et mouvements de trésorerie sont append-only : on corrige
--     par une écriture inverse.
-- =====================================================================

create type public.payment_method as enum ('cash', 'orange_money', 'mtn_momo', 'wave', 'bank_transfer', 'card', 'other');
create type public.account_type   as enum ('cash', 'orange_money', 'mtn_momo', 'wave', 'bank', 'other');
create type public.sales_channel  as enum ('store', 'website', 'whatsapp', 'phone', 'social', 'other');
create type public.sale_status    as enum ('confirmed', 'cancelled');
create type public.account_tx_kind as enum (
  'opening', 'sale_receipt', 'sale_refund', 'purchase_payment', 'supplier_refund',
  'expense', 'expense_reversal', 'transfer_in', 'transfer_out', 'other_income', 'adjustment');

-- ---------------------------------------------------------------------
-- Clients (CRM)
-- ---------------------------------------------------------------------
create table public.customers (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id),
  first_name      text,
  last_name       text not null,
  phone           text not null,
  phone_alt       text,
  email           citext,
  commune         text,
  address         text,
  birth_date      date,                       -- anniversaires / offres sur mesure
  preferences     text,                       -- marques, budget, usages…
  notes           text,                       -- notes internes
  marketing_opt_in boolean not null default false,
  shopify_customer_id text,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (org_id, phone)
);
create index customers_name_idx on public.customers using gin (to_tsvector('simple', coalesce(first_name,'') || ' ' || last_name || ' ' || phone));
create index customers_birthday_idx on public.customers (org_id, extract(month from birth_date), extract(day from birth_date));
create trigger customers_touch before update on public.customers for each row execute function public.tg_touch_updated_at();
create trigger customers_audit after insert or update on public.customers for each row execute function public.tg_audit();

alter table public.stock_reservations
  add constraint stock_reservations_customer_fk foreign key (customer_id) references public.customers(id);

-- ---------------------------------------------------------------------
-- Comptes financiers et trésorerie
-- ---------------------------------------------------------------------
create table public.financial_accounts (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id),
  store_id        uuid references public.stores(id),
  name            text not null,
  account_type    public.account_type not null,
  number          text,                       -- n° marchand / IBAN (masqué côté UI)
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (org_id, name)
);

create table public.account_transactions (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references public.organizations(id),
  account_id      uuid not null references public.financial_accounts(id),
  kind            public.account_tx_kind not null,
  amount          numeric(14,0) not null check (amount <> 0),   -- signé : + entrée / - sortie
  occurred_at     timestamptz not null default now(),
  description     text,
  reference       text,
  source_table    text,
  source_id       uuid,
  transfer_group  uuid,                       -- relie les 2 jambes d'un virement interne
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now()
);
create index account_tx_account_idx on public.account_transactions (account_id, occurred_at desc);
create index account_tx_org_idx on public.account_transactions (org_id, occurred_at desc);
create trigger account_transactions_immutable before update or delete on public.account_transactions
  for each row execute function public.tg_forbid_mutation();

create or replace view public.v_account_balances with (security_invoker = true) as
select a.id as account_id, a.org_id, a.name, a.account_type, a.is_active,
       coalesce(sum(t.amount), 0)::numeric(16,0) as balance
from public.financial_accounts a
left join public.account_transactions t on t.account_id = a.id
group by a.id;

-- ---------------------------------------------------------------------
-- Achats fournisseurs
-- ---------------------------------------------------------------------
create table public.purchases (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organizations(id),
  store_id            uuid not null references public.stores(id),
  reference           text not null,
  supplier_id         uuid not null references public.suppliers(id),
  status              text not null default 'draft'
                      check (status in ('draft','ordered','partially_received','received','cancelled')),
  ordered_at          date,
  expected_at         date,
  supplier_invoice_ref text,
  invoice_url         text,                   -- Supabase Storage
  shipping_fees       numeric(14,0) not null default 0 check (shipping_fees >= 0),
  other_fees          numeric(14,0) not null default 0 check (other_fees >= 0),
  subtotal            numeric(14,0) not null default 0,
  total               numeric(14,0) generated always as (subtotal + shipping_fees + other_fees) stored,
  amount_paid         numeric(14,0) not null default 0,
  balance_due         numeric(14,0) generated always as (subtotal + shipping_fees + other_fees - amount_paid) stored,
  notes               text,
  created_by          uuid default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (org_id, reference)
);
create trigger purchases_touch before update on public.purchases for each row execute function public.tg_touch_updated_at();
create trigger purchases_audit after insert or update on public.purchases for each row execute function public.tg_audit();

create table public.purchase_items (
  id              uuid primary key default gen_random_uuid(),
  purchase_id     uuid not null references public.purchases(id) on delete cascade,
  variant_id      uuid not null references public.product_variants(id),
  qty_ordered     int not null check (qty_ordered > 0),
  qty_received    int not null default 0 check (qty_received >= 0),
  unit_cost       numeric(14,0) not null check (unit_cost >= 0),   -- prix fournisseur
  landed_unit_cost numeric(14,0),                                   -- coût réel (frais répartis)
  check (qty_received <= qty_ordered)
);

create or replace function public.tg_purchase_subtotal() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id uuid := coalesce(new.purchase_id, old.purchase_id);
begin
  update public.purchases
     set subtotal = coalesce((select sum(qty_ordered * unit_cost) from public.purchase_items where purchase_id = v_id), 0)
   where id = v_id;
  return null;
end $$;
create trigger purchase_items_subtotal after insert or update or delete on public.purchase_items
  for each row execute function public.tg_purchase_subtotal();

alter table public.serial_numbers
  add constraint serial_numbers_purchase_item_fk foreign key (purchase_item_id) references public.purchase_items(id);

-- ---------------------------------------------------------------------
-- Ventes
-- ---------------------------------------------------------------------
create table public.sales (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organizations(id),
  store_id            uuid not null references public.stores(id),
  reference           text not null,
  customer_id         uuid references public.customers(id),
  channel             public.sales_channel not null default 'store',
  with_delivery       boolean not null default false,
  status              public.sale_status not null default 'confirmed',
  sold_at             timestamptz not null default now(),   -- date de vente (≠ date d'encaissement)
  seller_id           uuid references public.profiles(id),
  subtotal            numeric(14,0) not null,               -- avant remise
  discount_total      numeric(14,0) not null default 0,
  delivery_fee        numeric(14,0) not null default 0,
  total               numeric(14,0) not null,               -- montant vendu (CA TTC)
  cogs                numeric(14,0) not null,               -- coût des marchandises vendues
  gross_margin        numeric(14,0) generated always as (total - delivery_fee - cogs) stored,
  amount_paid         numeric(14,0) not null default 0,     -- montant encaissé
  balance_due         numeric(14,0) generated always as (total - amount_paid) stored, -- reste à recevoir
  due_date            date,                                 -- échéance (crédit / échelonné)
  order_id            uuid,                                 -- FK en migration 0004
  notes               text,
  cancelled_at        timestamptz,
  cancelled_by        uuid,
  cancellation_reason text,
  created_at          timestamptz not null default now(),
  unique (org_id, reference),
  check (total >= 0 and discount_total >= 0),
  check (status <> 'cancelled' or (cancelled_at is not null and cancellation_reason is not null))
);
create index sales_org_sold_idx on public.sales (org_id, sold_at desc);
create index sales_customer_idx on public.sales (customer_id);
create index sales_seller_idx on public.sales (seller_id, sold_at desc);
create trigger sales_audit after insert or update on public.sales for each row execute function public.tg_audit();
-- Les ventes ne se suppriment jamais : on les annule.
create trigger sales_no_delete before delete on public.sales for each row execute function public.tg_forbid_mutation();

create table public.sale_items (
  id                uuid primary key default gen_random_uuid(),
  sale_id           uuid not null references public.sales(id),
  variant_id        uuid not null references public.product_variants(id),
  serial_number_id  uuid references public.serial_numbers(id),
  description       text not null,                -- libellé figé au moment de la vente
  quantity          int not null check (quantity > 0),
  unit_price        numeric(14,0) not null check (unit_price >= 0),
  discount          numeric(14,0) not null default 0 check (discount >= 0),  -- remise sur la ligne
  line_total        numeric(14,0) generated always as (quantity * unit_price - discount) stored,
  unit_cost         numeric(14,0) not null,       -- coût réel figé (IMEI ou CMP)
  line_cost         numeric(14,0) generated always as (quantity * unit_cost) stored,
  check (serial_number_id is null or quantity = 1),
  check (discount <= quantity * unit_price)
);
create index sale_items_sale_idx on public.sale_items (sale_id);
create index sale_items_serial_idx on public.sale_items (serial_number_id);
create trigger sale_items_no_delete before delete on public.sale_items for each row execute function public.tg_forbid_mutation();

-- ---------------------------------------------------------------------
-- Paiements (encaissements clients / décaissements fournisseurs)
-- ---------------------------------------------------------------------
create table public.payments (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organizations(id),
  direction           text not null check (direction in ('in','out')),
  sale_id             uuid references public.sales(id),
  purchase_id         uuid references public.purchases(id),
  method              public.payment_method not null,
  account_id          uuid not null references public.financial_accounts(id),
  amount              numeric(14,0) not null check (amount <> 0),  -- négatif = remboursement / extourne
  paid_at             timestamptz not null default now(),          -- date d'encaissement
  external_reference  text,                                        -- ID transaction OM / Wave…
  note                text,
  reverses_payment_id uuid references public.payments(id),
  created_by          uuid default auth.uid(),
  created_at          timestamptz not null default now(),
  check (num_nonnulls(sale_id, purchase_id) <= 1)
);
create index payments_sale_idx on public.payments (sale_id);
create index payments_purchase_idx on public.payments (purchase_id);
create trigger payments_immutable before update or delete on public.payments
  for each row execute function public.tg_forbid_mutation();

-- Chaque paiement alimente la trésorerie et le solde du document lié.
create or replace function public.tg_apply_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_ref text;
begin
  if new.sale_id is not null then
    update public.sales set amount_paid = amount_paid + new.amount where id = new.sale_id returning reference into v_ref;
  elsif new.purchase_id is not null then
    update public.purchases set amount_paid = amount_paid + new.amount where id = new.purchase_id returning reference into v_ref;
  end if;

  insert into public.account_transactions (org_id, account_id, kind, amount, occurred_at, description, reference, source_table, source_id, created_by)
  values (new.org_id, new.account_id,
          case when new.direction = 'in' and new.amount > 0 then 'sale_receipt'
               when new.direction = 'in' then 'sale_refund'
               when new.amount > 0 then 'purchase_payment'
               else 'supplier_refund' end::public.account_tx_kind,
          case when new.direction = 'in' then new.amount else -new.amount end,
          new.paid_at, new.note, v_ref, 'payments', new.id, new.created_by);
  return new;
end $$;
create trigger payments_apply after insert on public.payments for each row execute function public.tg_apply_payment();

-- ---------------------------------------------------------------------
-- Dépenses
-- ---------------------------------------------------------------------
create table public.expense_categories (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id),
  name        text not null,
  is_cogs     boolean not null default false,   -- « approvisionnement » : hors charges d'exploitation
  is_active   boolean not null default true,
  unique (org_id, name)
);

create table public.expenses (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id),
  store_id        uuid references public.stores(id),
  reference       text not null,
  category_id     uuid not null references public.expense_categories(id),
  description     text not null,
  amount          numeric(14,0) not null check (amount > 0),
  expense_date    date not null default current_date,      -- date de la dépense
  method          public.payment_method not null,
  account_id      uuid not null references public.financial_accounts(id),
  supplier_id     uuid references public.suppliers(id),
  receipt_url     text,                                     -- justificatif (facultatif)
  status          text not null default 'recorded' check (status in ('recorded','cancelled')),
  cancelled_at    timestamptz,
  cancellation_reason text,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (org_id, reference)
);
create index expenses_org_date_idx on public.expenses (org_id, expense_date desc);
create trigger expenses_audit after insert or update on public.expenses for each row execute function public.tg_audit();
create trigger expenses_no_delete before delete on public.expenses for each row execute function public.tg_forbid_mutation();

-- Autres revenus (hors ventes)
create table public.other_incomes (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id),
  reference       text not null,
  label           text not null,
  amount          numeric(14,0) not null check (amount > 0),
  received_at     timestamptz not null default now(),
  account_id      uuid not null references public.financial_accounts(id),
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (org_id, reference)
);
