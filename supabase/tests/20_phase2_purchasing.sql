-- =====================================================================
-- Phase 2 — Achats & fournisseurs : circuit complet à plusieurs mains
--   Directeur : commande · Gestionnaire de stock : réception + IMEI
--   Comptable : paiement fournisseur · Caissier : aucun accès
-- (s'exécute après 10_scenarios.sql, sur la même base)
-- =====================================================================
\set ON_ERROR_STOP on

create or replace function pg_temp.act_as(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', p::text, false); end $$;
create or replace function pg_temp.check(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'ÉCHEC : %', p_msg; end if;
  raise notice 'OK  : %', p_msg;
end $$;

reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'stock@test.local'),
  ('00000000-0000-0000-0000-0000000000d1', 'compta@test.local');
insert into public.profiles (id, org_id, role_id, full_name)
select u.id, o.id, r.id, u.name
from (values ('00000000-0000-0000-0000-0000000000b1'::uuid, 'stock_keeper', 'Ibrahim Stock'),
             ('00000000-0000-0000-0000-0000000000d1'::uuid, 'accountant', 'Serge Compta')) u(id, role, name)
join public.organizations o on o.name = 'IDEBA TECH'
join public.roles r on r.org_id = o.id and r.code = u.role;

-- ---------------------------------------------------------------------
-- Directeur : fournisseur + commande (2 lignes, frais d'approche)
-- ---------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;

insert into public.suppliers (org_id, name, phone, country)
values (public.current_org_id(), 'Abidjan Tech Distribution', '0102030405', 'Côte d''Ivoire');

-- iPhone neuf (sérialisé) : 2 × 700 000 ; chargeurs : 20 × 5 000 ; frais 30 000 + 10 000
-- sous-total 1 500 000 → quote-part des frais = 40 000 / 1 500 000 = 2,67 %
select (public.create_purchase(jsonb_build_object(
  'supplier_id', (select id from public.suppliers where name = 'Abidjan Tech Distribution'),
  'shipping_fees', 30000, 'other_fees', 10000, 'supplier_invoice_ref', 'FAC-ATD-889',
  'items', jsonb_build_array(
     jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'IP15P-256-NT-N'), 'quantity', 2, 'unit_cost', 700000),
     jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'quantity', 20, 'unit_cost', 5000))
)))->>'purchase_id' as po \gset

select pg_temp.check((select status = 'ordered' and subtotal = 1500000 and total = 1540000 and balance_due = 1540000
                      and reference like 'ACH-%' from public.purchases where id = :'po'),
  'P2. commande créée : total 1 540 000 frais inclus, statut « commandé »');

do $$ begin
  update public.purchases set amount_paid = 1540000 where reference like 'ACH-%';
  raise exception 'ÉCHEC : montant payé modifiable';
exception when insufficient_privilege then raise notice 'OK  : P2. « montant payé » non modifiable à la main';
end $$;
do $$ begin
  update public.purchase_items set qty_received = 2;
  raise exception 'ÉCHEC : quantité reçue modifiable';
exception when insufficient_privilege then raise notice 'OK  : P2. « quantité reçue » non modifiable à la main';
end $$;

-- ---------------------------------------------------------------------
-- Gestionnaire de stock : réception partielle avec IMEI
-- ---------------------------------------------------------------------
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
set role authenticated;

select public.receive_purchase(:'po', jsonb_build_array(
  jsonb_build_object('purchase_item_id', (select pi.id from public.purchase_items pi join public.product_variants v on v.id = pi.variant_id
                                          where pi.purchase_id = :'po' and v.sku = 'IP15P-256-NT-N'),
                     'quantity', 1, 'serials', jsonb_build_array(jsonb_build_object('imei1', '358888000000017')))));

select pg_temp.check((select status = 'partially_received' from public.purchases where id = :'po'), 'P2. réception partielle (1 iPhone sur 2)');
select pg_temp.check((select on_hand = 1 and cost_price = 718667 from public.v_variant_stock where sku = 'IP15P-256-NT-N'),
  'P2. stock +1 et coût de revient = 700 000 + 2,67 % de frais = 718 667');
select pg_temp.check((select s.status = 'available' and s.supplier_id is not null from public.serial_numbers s where s.imei1 = '358888000000017'),
  'P2. IMEI reçu, disponible et rattaché au fournisseur');

do $$ begin
  perform public.pay_supplier((select id from public.purchases where supplier_invoice_ref = 'FAC-ATD-889'), 'cash',
                              (select id from public.financial_accounts where name = 'Caisse boutique'), 1000);
  raise exception 'ÉCHEC : le magasinier paie';
exception when insufficient_privilege then raise notice 'OK  : P2. le gestionnaire de stock ne peut pas payer un fournisseur';
end $$;

-- ---------------------------------------------------------------------
-- Directeur : frais figés, annulation impossible après réception
-- ---------------------------------------------------------------------
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
do $$ begin
  update public.purchases set shipping_fees = 0 where supplier_invoice_ref = 'FAC-ATD-889';
  raise exception 'ÉCHEC : frais modifiés après réception';
exception when insufficient_privilege then raise notice 'OK  : P2. frais d''approche figés après la première réception';
end $$;
do $$ begin
  perform public.cancel_purchase((select id from public.purchases where supplier_invoice_ref = 'FAC-ATD-889'), 'test');
  raise exception 'ÉCHEC : annulation après réception';
exception when raise_exception then
  if sqlerrm like 'ÉCHEC%' then raise; end if;
  raise notice 'OK  : P2. annulation refusée après réception';
end $$;

-- Commande non reçue : annulable
select (public.create_purchase(jsonb_build_object(
  'supplier_id', (select id from public.suppliers where name = 'Abidjan Tech Distribution'),
  'items', jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'quantity', 5, 'unit_cost', 5000))
)))->>'purchase_id' as po2 \gset
select public.cancel_purchase(:'po2', 'Erreur de saisie');
select pg_temp.check((select status = 'cancelled' from public.purchases where id = :'po2'), 'P2. commande non reçue annulée avec motif');

-- ---------------------------------------------------------------------
-- Comptable : paiement fournisseur → dette + trésorerie
-- ---------------------------------------------------------------------
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
set role authenticated;

select balance as bank_before from public.v_account_balances where name = 'Banque' \gset
select public.pay_supplier(:'po', 'bank_transfer', (select id from public.financial_accounts where name = 'Banque'), 500000);
select pg_temp.check((select amount_paid = 500000 and balance_due = 1040000 from public.purchases where id = :'po'),
  'P2. acompte fournisseur 500 000 → reste dû 1 040 000');
select pg_temp.check((select balance from public.v_account_balances where name = 'Banque') = :'bank_before'::numeric - 500000,
  'P2. paiement fournisseur débité du compte Banque');
select pg_temp.check((select balance_due = 1040000 and purchases_count = 1 from public.v_supplier_balances b
                      join public.suppliers s on s.id = b.supplier_id where s.name = 'Abidjan Tech Distribution'),
  'P2. fiche fournisseur : 1 achat actif, solde dû 1 040 000');
select pg_temp.check((select (d->>'payables')::numeric >= 1040000
                      from (select public.dashboard_summary(now() - interval '1 day', now() + interval '1 day') d) x),
  'P2. dettes fournisseurs reprises au tableau de bord');
do $$ begin
  perform public.pay_supplier((select id from public.purchases where supplier_invoice_ref = 'FAC-ATD-889'), 'bank_transfer',
                              (select id from public.financial_accounts where name = 'Banque'), 2000000);
  raise exception 'ÉCHEC : surpaiement accepté';
exception when raise_exception then
  if sqlerrm like 'ÉCHEC%' then raise; end if;
  raise notice 'OK  : P2. paiement supérieur au reste dû refusé';
end $$;

-- ---------------------------------------------------------------------
-- Caissier : aucun accès aux achats
-- ---------------------------------------------------------------------
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.purchases), 'P2. le caissier ne voit pas les achats');
select pg_temp.check((select count(*) = 0 from public.suppliers), 'P2. le caissier ne voit pas les fournisseurs');
reset role;
