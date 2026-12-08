-- =====================================================================
-- Régularisation d'un appareil à IMEI (s'exécute après 95_warranty_exchange.sql)
-- =====================================================================
\set ON_ERROR_STOP on

create or replace function pg_temp.act_as(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', p::text, false); end $$;
create or replace function pg_temp.check(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'ÉCHEC : %', p_msg; end if;
  raise notice 'OK  : %', p_msg;
end $$;
create or replace function pg_temp.refused(p_sql text, p_like text, p_msg text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'ÉCHEC : % (instruction acceptée)', p_msg;
exception when others then
  if sqlerrm like 'ÉCHEC%' then raise; end if;
  if sqlerrm not ilike '%' || p_like || '%' then raise exception 'ÉCHEC : % (message inattendu : %)', p_msg, sqlerrm; end if;
  raise notice 'OK  : %', p_msg;
end $$;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select id as v256 from public.product_variants where sku = 'IP15P-256-BLEU-NEUF' \gset
select id as v128 from public.product_variants where sku = 'IP15P-128-NOIR-NEUF' \gset
select on_hand as before from public.stock_levels where variant_id = :'v256' \gset

-- J1. IMEI vendu : casse refusée, stock intact
select pg_temp.refused(format('select public.adjust_stock(%L, -1, %L, %L, (select id from public.serial_numbers where imei1 = %L))', :'v128', 'casse', 'damaged', '351111111111111'),
  'pas en stock disponible', 'J1. casse d''un IMEI déjà vendu refusée');
-- J2. IMEI d'un autre produit refusé
select pg_temp.refused(format('select public.adjust_stock(%L, -1, %L, %L, (select id from public.serial_numbers where imei1 = %L))', :'v256', 'casse', 'damaged', '353333333333333'),
  'ne correspond pas', 'J2. IMEI d''un autre produit refusé');
-- J3. Remettre en stock un appareil vendu : refusé
select pg_temp.refused(format('select public.adjust_stock(%L, 1, %L, %L, (select id from public.serial_numbers where imei1 = %L))', :'v256', 'retrouvé', 'adjustment', '362222222222222'),
  'pas sorti du stock', 'J3. retour en stock d''un appareil vendu refusé');
-- J4. Casse d'un appareil réellement en stock : acceptée, stock −1, IMEI « endommagé »
select public.adjust_stock(:'v256', -1, 'Écran fissuré au déballage', 'damaged', (select id from public.serial_numbers where imei1 = '363333333333333'));
reset role;
select pg_temp.check((select on_hand from public.stock_levels where variant_id = :'v256') = :'before'::int - 1
  and (select status from public.serial_numbers where imei1 = '363333333333333') = 'damaged', 'J4. casse d''un appareil en stock : stock −1, IMEI endommagé');
-- J5. Retour en stock après réparation : accepté
set role authenticated;
select public.adjust_stock(:'v256', 1, 'Réparé par le fournisseur', 'adjustment', (select id from public.serial_numbers where imei1 = '363333333333333'));
reset role;
select pg_temp.check((select on_hand from public.stock_levels where variant_id = :'v256') = :'before'::int
  and (select status from public.serial_numbers where imei1 = '363333333333333') = 'available', 'J5. appareil réparé remis en stock');
