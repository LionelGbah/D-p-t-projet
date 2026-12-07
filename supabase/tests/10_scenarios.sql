-- =====================================================================
-- Scénarios de validation (§8 du cahier des charges)
-- Chaque assertion échoue bruyamment (RAISE) si la règle n'est pas tenue.
-- =====================================================================
\set ON_ERROR_STOP on

-- Utilisateurs de test
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'directeur@test.local'),
  ('00000000-0000-0000-0000-0000000000c1', 'caissier@test.local'),
  ('00000000-0000-0000-0000-0000000000e1', 'autre-org@test.local');

select public.bootstrap_organization('IDEBA TECH', '00000000-0000-0000-0000-0000000000a1', 'Lionel Gbah') \gset org_
select public.bootstrap_organization('Autre Entreprise', '00000000-0000-0000-0000-0000000000e1', 'Intrus') \gset other_

insert into public.profiles (id, org_id, role_id, full_name)
select '00000000-0000-0000-0000-0000000000c1', o.id, r.id, 'Awa Caissière'
from public.organizations o join public.roles r on r.org_id = o.id and r.code = 'cashier'
where o.name = 'IDEBA TECH';

-- Helper : agir en tant qu'utilisateur
create or replace function pg_temp.act_as(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', p::text, false); end $$;

create or replace function pg_temp.check(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'ÉCHEC : %', p_msg; end if;
  raise notice 'OK  : %', p_msg;
end $$;

-- ---------------------------------------------------------------------
-- En tant que directeur
-- ---------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;

-- 1. Créer un produit (sérialisé) + 2. son prix
insert into public.products (org_id, name, brand, category_id, is_serialized)
select public.current_org_id(), 'iPhone 15 Pro', 'Apple', id, true from public.categories where slug = 'iphone'
  and org_id = public.current_org_id();
insert into public.product_variants (org_id, product_id, sku, storage, color, condition, sale_price)
select public.current_org_id(), id, 'IP15P-256-NT-QN', '256 Go', 'Titane naturel', 'like_new', 650000
from public.products where name = 'iPhone 15 Pro';

-- Produit non sérialisé (accessoire)
insert into public.products (org_id, name, brand, category_id)
select public.current_org_id(), 'Chargeur USB-C 20W', 'Apple', id from public.categories where slug = 'chargeurs'
  and org_id = public.current_org_id();
insert into public.product_variants (org_id, product_id, sku, sale_price, alert_threshold)
select public.current_org_id(), id, 'CHG-USBC-20W', 15000, 3 from public.products where name = 'Chargeur USB-C 20W';

select pg_temp.check((select count(*) = 2 from public.v_variant_stock), '1-2. produits créés et visibles');

-- 3-4. Entrée en stock avec IMEI (prix d'achat individuel)
select public.stock_entry(
  (select id from public.product_variants where sku = 'IP15P-256-NT-QN'), 2, 520000, 'Stock initial',
  '[{"imei1":"356789012345678","imei2":"356789012345679"},{"imei1":"356789012345680","unit_cost":540000}]'::jsonb,
  null, true);
select public.stock_entry((select id from public.product_variants where sku = 'CHG-USBC-20W'), 10, 6000, 'Stock initial', '[]', null, true);

select pg_temp.check((select on_hand = 2 and cost_price = 530000 from public.v_variant_stock where sku = 'IP15P-256-NT-QN'),
  '3-4. stock iPhone = 2, coût moyen pondéré = 530 000');

-- IMEI en double refusé
do $$ begin
  perform public.stock_entry((select id from public.product_variants where sku = 'IP15P-256-NT-QN'), 1, 1, 'x',
    '[{"imei1":"356789012345678"}]'::jsonb);
  raise exception 'ÉCHEC : IMEI dupliqué accepté';
exception when unique_violation then raise notice 'OK  : IMEI en double refusé';
end $$;

-- Soldes d'ouverture
select public.set_opening_balance((select id from public.financial_accounts where name = 'Caisse boutique'), 100000);

-- Client
insert into public.customers (org_id, first_name, last_name, phone, commune, birth_date)
values (public.current_org_id(), 'Koffi', 'Yao', '0707070707', 'Cocody', '1990-12-07');

-- 5. Vente : iPhone (IMEI précis) + 2 chargeurs, paiement mixte espèces + Wave
select (public.create_sale(jsonb_build_object(
  'customer_id', (select id from public.customers where phone = '0707070707'),
  'items', jsonb_build_array(
     jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'IP15P-256-NT-QN'),
                        'serial_number_id', (select id from public.serial_numbers where imei1 = '356789012345680')),
     jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'quantity', 2)),
  'payments', jsonb_build_array(
     jsonb_build_object('method','cash','account_id',(select id from public.financial_accounts where name = 'Caisse boutique'),'amount',380000),
     jsonb_build_object('method','wave','account_id',(select id from public.financial_accounts where name = 'Wave'),'amount',300000))
)))->>'sale_id' as sale_id \gset

-- 6. Stock diminué
select pg_temp.check((select on_hand from public.v_variant_stock where sku = 'IP15P-256-NT-QN') = 1, '6. stock iPhone 2 → 1');
select pg_temp.check((select on_hand from public.v_variant_stock where sku = 'CHG-USBC-20W') = 8, '6. stock chargeurs 10 → 8');
select pg_temp.check((select status = 'sold' from public.serial_numbers where imei1 = '356789012345680'), '6. IMEI vendu marqué « sold »');

-- 7. Marge = 680 000 - (540 000 IMEI réel + 2 × 6 000) = 128 000
select pg_temp.check((select total = 680000 and cogs = 552000 and gross_margin = 128000
                      from public.v_sales_finance where id = :'sale_id'), '7. marge calculée sur le coût réel de l''IMEI');

-- 8. Encaissement et trésorerie
select pg_temp.check((select amount_paid = 680000 and balance_due = 0 from public.sales where id = :'sale_id'), '8. vente entièrement encaissée');
select pg_temp.check((select balance from public.v_account_balances where name = 'Caisse boutique') = 480000, '8. caisse = 100 000 + 380 000');
select pg_temp.check((select balance from public.v_account_balances where name = 'Wave') = 300000, '8. Wave = 300 000');

-- 9-11. Référence unique / client retrouvé / garantie
select pg_temp.check((select reference like 'VTE-%-000001' from public.sales where id = :'sale_id'), '9. référence de vente unique générée');
select pg_temp.check((select (public.search_device('0707070707')->0->>'imei1') = '356789012345680'), '10. client retrouvé par téléphone');
select pg_temp.check((select w.expires_at = (current_date + interval '3 months')::date and w.warranty_type = 'shop'
                      from public.warranties w join public.serial_numbers s on s.id = w.serial_number_id
                      where s.imei1 = '356789012345680'), '11. garantie iPhone quasi neuf = 3 mois');
select pg_temp.check((select count(*) = 1 from public.warranties w join public.sale_items si on si.id = w.sale_item_id
                      join public.product_variants v on v.id = si.variant_id where v.sku = 'CHG-USBC-20W'),
                     '11. garantie par défaut (1 mois) sur l''accessoire');

-- 12. Dépense
select public.record_expense((select id from public.expense_categories where name = 'Électricité' and org_id = public.current_org_id()),
  'Facture CIE décembre', 45000, 'cash', (select id from public.financial_accounts where name = 'Caisse boutique'));
select pg_temp.check((select balance from public.v_account_balances where name = 'Caisse boutique') = 435000, '12. dépense déduite de la caisse');

-- Virement interne : ni revenu ni dépense
select public.transfer_funds((select id from public.financial_accounts where name = 'Wave'),
                             (select id from public.financial_accounts where name = 'Banque'), 200000, 'Versement banque');

-- 13. Rapport financier
select pg_temp.check((select (d->>'revenue')::numeric = 680000 and (d->>'gross_margin')::numeric = 128000
                         and (d->>'expenses')::numeric = 45000 and (d->>'cash_available')::numeric = 735000
                      from (select public.dashboard_summary(now() - interval '1 day', now() + interval '1 day') as d) x),
  '13. tableau de bord : CA 680 000, marge 128 000, dépenses 45 000, trésorerie 735 000 (virement neutre)');

-- Stock négatif impossible
do $$ begin
  perform public.create_sale(jsonb_build_object('items', jsonb_build_array(
     jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'quantity', 50)),
     'payments', '[]'::jsonb, 'customer_id', (select id from public.customers where phone = '0707070707')));
  raise exception 'ÉCHEC : survente acceptée';
exception when raise_exception then
  if sqlerrm like 'ÉCHEC%' then raise; end if;
  raise notice 'OK  : vente au-delà du stock refusée (%)', sqlerrm;
end $$;

-- Mouvements de stock non modifiables
do $$ begin
  update public.stock_movements set quantity = 99;
  raise exception 'ÉCHEC : mouvement modifiable';
exception when insufficient_privilege then raise notice 'OK  : modification directe d''un mouvement de stock refusée';
end $$;

-- 15. Annulation de vente : opérations inverses
select public.cancel_sale(:'sale_id', 'Client a changé d''avis');
select pg_temp.check((select on_hand from public.v_variant_stock where sku = 'IP15P-256-NT-QN') = 2, '15. stock iPhone restauré');
select pg_temp.check((select status = 'available' from public.serial_numbers where imei1 = '356789012345680'), '15. IMEI de nouveau disponible');
select pg_temp.check((select balance from public.v_account_balances where name = 'Caisse boutique') = 55000, '15. espèces remboursées');
select pg_temp.check((select status = 'void' from public.warranties where sale_id = :'sale_id' limit 1), '15. garanties annulées');
select pg_temp.check((select count(*) from public.stock_movements where reference = (select reference from public.sales where id = :'sale_id')) = 4,
  '15. historique conservé : 2 sorties + 2 entrées inverses');

-- Achat fournisseur avec frais d'approche
insert into public.suppliers (org_id, name, country) values (public.current_org_id(), 'Dubaï Mobile LLC', 'Émirats arabes unis');
insert into public.purchases (org_id, store_id, reference, supplier_id, status, shipping_fees, other_fees)
select public.current_org_id(), public.current_store_id(), 'ACH-TEST-1', id, 'ordered', 3000, 2000 from public.suppliers where name = 'Dubaï Mobile LLC';
insert into public.purchase_items (purchase_id, variant_id, qty_ordered, unit_cost)
select p.id, v.id, 10, 5000 from public.purchases p, public.product_variants v where p.reference = 'ACH-TEST-1' and v.sku = 'CHG-USBC-20W';
select public.receive_purchase((select id from public.purchases where reference = 'ACH-TEST-1'),
  jsonb_build_array(jsonb_build_object('purchase_item_id', (select pi.id from public.purchase_items pi join public.purchases p on p.id = pi.purchase_id where p.reference = 'ACH-TEST-1'), 'quantity', 4)));
select pg_temp.check((select landed_unit_cost = 5500 from public.purchase_items pi join public.purchases p on p.id = pi.purchase_id where p.reference = 'ACH-TEST-1'),
  'Achat : coût de revient = 5 000 + quote-part frais (10 %) = 5 500');
select pg_temp.check((select status = 'partially_received' and balance_due = 55000 from public.purchases where reference = 'ACH-TEST-1'),
  'Achat : réception partielle, dette fournisseur 55 000');

-- ---------------------------------------------------------------------
-- Décisions de la direction (07/12/2026)
-- ---------------------------------------------------------------------
-- Garantie iPhone neuf : 6 mois boutique (en plus de la garantie Apple)
insert into public.product_variants (org_id, product_id, sku, storage, color, condition, sale_price)
select public.current_org_id(), id, 'IP15P-256-NT-N', '256 Go', 'Titane naturel', 'new', 820000 from public.products where name = 'iPhone 15 Pro';
select pg_temp.check((select duration_months = 6 and warranty_type = 'manufacturer+shop'
                      from public.resolve_warranty_rule((select id from public.product_variants where sku = 'IP15P-256-NT-N'))),
  'DG : garantie boutique iPhone neuf = 6 mois (+ garantie Apple)');

-- Remise : seul le DG peut l'accorder
select pg_temp.check((select (public.create_sale(jsonb_build_object('items', jsonb_build_array(
     jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'discount', 1000)),
     'payments', jsonb_build_array(jsonb_build_object('method','cash','account_id',
        (select id from public.financial_accounts where name = 'Caisse boutique'),'amount',14000))))->>'total')::numeric = 14000),
  'DG : le directeur accorde une remise de 1 000 FCFA');
select pg_temp.check(not exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                                 where r.code <> 'admin' and rp.permission_code = 'sales.discount.override'),
  'DG : aucun autre rôle ne peut dépasser le plafond de remise');

-- Commission = taux × marge des articles (ventes confirmées uniquement)
update public.employees set commission_rate = 10 where profile_id = auth.uid();
select r->>'commission' as commission, r->>'items_margin' as items_margin
from jsonb_array_elements(public.commission_report(now() - interval '1 day', now() + interval '1 day')) r
where r->>'full_name' = 'Lionel Gbah' \gset rep_
reset role;   -- contrôle indépendant, avec accès aux coûts
select pg_temp.check((select :'rep_items_margin'::numeric = sum(si.line_total - si.line_cost)
                        and :'rep_commission'::numeric = round(sum(si.line_total - si.line_cost) * 0.10)
                      from public.sales s join public.sale_items si on si.sale_id = s.id
                      where s.seller_id = '00000000-0000-0000-0000-0000000000a1' and s.status = 'confirmed'),
  'DG : commission = 10 % de la marge des articles (' || :'rep_commission' || ' FCFA), vente annulée exclue');
set role authenticated;

-- ---------------------------------------------------------------------
-- 14. Permissions d'un caissier
-- ---------------------------------------------------------------------
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
set role authenticated;

select pg_temp.check((select count(*) = 3 from public.v_variant_stock), '14. caissier voit le catalogue');
select pg_temp.check((select bool_and(cost_price is null and stock_value is null) from public.v_variant_stock), '14. caissier ne voit pas les coûts');
select pg_temp.check((select count(*) = 0 from public.v_sales_finance), '14. caissier ne voit pas les marges');
select pg_temp.check((select count(*) = 0 from public.account_transactions), '14. caissier ne voit pas la trésorerie');
do $$ begin
  perform cost_price from public.product_variants limit 1;
  raise exception 'ÉCHEC : colonne de coût lisible';
exception when insufficient_privilege then raise notice 'OK  : 14. colonne cost_price inaccessible au caissier';
end $$;
do $$ begin
  perform public.cancel_sale((select id from public.sales limit 1), 'test');
  raise exception 'ÉCHEC : annulation autorisée';
exception when insufficient_privilege then raise notice 'OK  : 14. caissier ne peut pas annuler une vente';
end $$;
do $$ begin
  perform public.create_sale(jsonb_build_object('items', jsonb_build_array(
     jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'unit_price', 10000)),
     'payments', jsonb_build_array(jsonb_build_object('method','cash','account_id',
        (select id from public.financial_accounts where name = 'Caisse boutique'),'amount',10000))));
  raise exception 'ÉCHEC : remise excessive acceptée';
exception when insufficient_privilege then raise notice 'OK  : 14. remise refusée au caissier';
end $$;
do $$ begin
  perform public.create_sale(jsonb_build_object('customer_id', (select id from public.customers limit 1), 'items', jsonb_build_array(
     jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'))), 'payments', '[]'::jsonb));
  raise exception 'ÉCHEC : crédit accepté';
exception when insufficient_privilege then raise notice 'OK  : 14. vente à crédit refusée au caissier';
end $$;
do $$ begin
  perform public.create_sale(jsonb_build_object('items', jsonb_build_array(
     jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'discount', 500)),
     'payments', jsonb_build_array(jsonb_build_object('method','cash','account_id',
        (select id from public.financial_accounts where name = 'Caisse boutique'),'amount',14500))));
  raise exception 'ÉCHEC : petite remise acceptée';
exception when insufficient_privilege then raise notice 'OK  : DG : même une remise de 500 FCFA est refusée au caissier';
end $$;
do $$ begin
  perform public.commission_report(now() - interval '1 day', now());
  raise exception 'ÉCHEC : commissions visibles';
exception when insufficient_privilege then raise notice 'OK  : 14. caissier ne voit pas le rapport de commissions';
end $$;
-- Le caissier vend normalement
select pg_temp.check((select (public.create_sale(jsonb_build_object('items', jsonb_build_array(
     jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'))),
     'payments', jsonb_build_array(jsonb_build_object('method','orange_money','account_id',
        (select id from public.financial_accounts where name = 'Orange Money'),'amount',15000))))->>'balance_due')::numeric = 0),
  '14. caissier réalise une vente Orange Money');

-- ---------------------------------------------------------------------
-- Isolation entre organisations
-- ---------------------------------------------------------------------
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.v_variant_stock), 'Isolation : autre organisation ne voit aucun produit');
select pg_temp.check((select count(*) = 0 from public.customers), 'Isolation : autre organisation ne voit aucun client');
select pg_temp.check((select count(*) = 0 from public.sales), 'Isolation : autre organisation ne voit aucune vente');

reset role;
