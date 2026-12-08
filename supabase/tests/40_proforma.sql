-- =====================================================================
-- Factures pro forma (s'exécute après 30_phase3_finance.sql)
-- =====================================================================
\set ON_ERROR_STOP on

create or replace function pg_temp.act_as(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', p::text, false); end $$;
create or replace function pg_temp.check(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'ÉCHEC : %', p_msg; end if;
  raise notice 'OK  : %', p_msg;
end $$;
-- Vérifie qu'une instruction est refusée avec un message contenant p_like
create or replace function pg_temp.refused(p_sql text, p_like text, p_msg text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'ÉCHEC : % (instruction acceptée)', p_msg;
exception when others then
  if sqlerrm like 'ÉCHEC%' then raise; end if;
  if sqlerrm not ilike '%' || p_like || '%' then raise exception 'ÉCHEC : % (message inattendu : %)', p_msg, sqlerrm; end if;
  raise notice 'OK  : %', p_msg;
end $$;


-- ---------------------------------------------------------------------
-- Caissière : pro forma
-- ---------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
set role authenticated;

select public.create_proforma(jsonb_build_object(
  'recipient_title', 'ENTREPRISE', 'recipient_name', 'Société Akwaba SARL', 'recipient_phone', '0102030405', 'valid_days', 10,
  'items', jsonb_build_array(
    jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'quantity', 3, 'warranty', '1 mois'),
    jsonb_build_object('description', 'iPhone 16 Pro Max 512 Go (sur commande)', 'quantity', 1, 'unit_price', 1150000)))) as pf \gset
select pg_temp.check((:'pf'::jsonb->>'reference') like 'PF-%', 'PF1. numérotation PF-AAAA-NNNNNN');
select pg_temp.check((select total = 3 * (select coalesce(promo_price, sale_price) from public.product_variants where sku = 'CHG-USBC-20W') + 1150000
                      from public.proformas where id = (:'pf'::jsonb->>'proforma_id')::uuid),
  'PF2. total = lignes catalogue au prix de vente + ligne libre');
select pg_temp.check((select (x->>'expires_at')::timestamptz > now() + interval '9 days'
                      from jsonb_array_elements(public.list_proformas()) x where x->>'reference' = :'pf'::jsonb->>'reference'),
  'PF3. date de fin de validité calculée');

select pg_temp.refused($q$select public.create_proforma(jsonb_build_object('recipient_name', 'Client', 'valid_days', 7,
  'items', jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'unit_price', 1000))))$q$,
  'Remise non autorisée', 'PF4. la caissière ne peut pas proposer un prix sous le catalogue');
select pg_temp.refused($q$select public.create_proforma(jsonb_build_object('recipient_name', 'Client', 'valid_days', 7, 'items', '[]'::jsonb))$q$,
  'au moins un appareil', 'PF4. pro forma vide refusée');
select pg_temp.refused($q$select public.create_proforma(jsonb_build_object('recipient_name', 'Client', 'valid_days', 120,
  'items', jsonb_build_array(jsonb_build_object('description', 'Coque', 'unit_price', 5000))))$q$,
  'valid_days', 'PF4. validité limitée à 90 jours');
select pg_temp.refused($q$select public.create_proforma(jsonb_build_object('recipient_name', '  ', 'valid_days', 7,
  'items', jsonb_build_array(jsonb_build_object('description', 'Coque', 'unit_price', 5000))))$q$,
  'destinataire', 'PF4. destinataire obligatoire');
select pg_temp.refused($q$update public.proformas set total = 1$q$, 'permission', 'PF5. pro forma émise non modifiable');
select pg_temp.check((select on_hand from public.v_variant_stock where sku = 'CHG-USBC-20W') > 0
                     and not exists (select 1 from public.sales where reference = :'pf'::jsonb->>'reference'),
  'PF5. une pro forma n''est pas une vente');
reset role;
select pg_temp.check((select count(*) = 1 from public.audit_logs where action = 'proforma.create'), 'PF2. émission tracée dans le journal d''audit');


-- Directeur : prix négocié autorisé
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select pg_temp.check((public.create_proforma(jsonb_build_object('recipient_title', 'MADAME', 'recipient_name', 'Aya Koffi', 'valid_days', 7,
  'items', jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'unit_price', 1000))))->>'total')::numeric = 1000,
  'PF6. le directeur peut proposer un prix négocié');
reset role;

-- Autre organisation
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.proformas), 'PF7. une autre organisation ne voit pas les pro forma');
reset role;
