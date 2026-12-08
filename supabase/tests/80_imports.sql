-- =====================================================================
-- Phase d'essai : import du catalogue, du stock d'ouverture et des clients
-- (s'exécute après 70_team_reports.sql)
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

-- Fichier valide : 2 variantes d'un même iPhone (3 IMEI) + 1 accessoire (20 unités)
select '[
  {"categorie":"iPhone","marque":"Apple","nom":"iPhone 12","stockage":"64 Go","couleur":"Noir","etat":"seconde main","sku":"IMP-IP12-64-NR","prix_vente":"185 000","cout":"150000","imei":"356000000000011|356000000000029"},
  {"categorie":"iphone","marque":"Apple","nom":"iPhone 12","stockage":"128 Go","couleur":"Blanc","etat":"Quasi neuf","sku":"imp-ip12-128-bl","prix_vente":"215000","cout":"175 000","imei":"356000000000037"},
  {"categorie":"Accessoires","marque":"IDEBA","nom":"Câble Lightning 2 m","sku":"IMP-CBL-L2","prix_vente":"6000","prix_promo":"5000","cout":"2500","quantite":"20","seuil_alerte":"5"}
]' as ok_rows \gset

select public.import_catalog(:'ok_rows'::jsonb, true) as dry \gset
select pg_temp.check((:'dry'::jsonb->>'products')::int = 2 and (:'dry'::jsonb->>'variants')::int = 3 and (:'dry'::jsonb->>'units')::int = 23
                 and (:'dry'::jsonb->>'imeis')::int = 3 and jsonb_array_length(:'dry'::jsonb->'errors') = 0
                 and (:'dry'::jsonb->>'cost_value')::numeric = 2 * 150000 + 175000 + 20 * 2500,
  'I1. vérification : 2 produits, 3 variantes, 23 unités dont 3 IMEI, valeur au coût');
select pg_temp.check(not exists (select 1 from public.product_variants where sku like 'IMP-%'), 'I2. la vérification n''écrit rien');

select public.import_catalog(:'ok_rows'::jsonb, false);
select pg_temp.check((select count(*) from public.product_variants where sku like 'IMP-%') = 3
                 and (select count(distinct product_id) from public.product_variants where sku like 'IMP-%') = 2,
  'I3. import : produits regroupés, SKU en majuscules');
select pg_temp.check((select on_hand from public.v_variant_stock where sku = 'IMP-CBL-L2') = 20
                 and (select on_hand from public.v_variant_stock where sku = 'IMP-IP12-64-NR') = 2,
  'I4. stock d''ouverture enregistré');
select pg_temp.check((select count(*) from public.serial_numbers s join public.product_variants v on v.id = s.variant_id
                       where v.sku like 'IMP-IP12%' and s.status = 'available' and s.condition = v.condition) = 3,
  'I5. IMEI disponibles à la vente, avec l''état de la variante');
reset role;
select pg_temp.check((select bool_and(movement_type = 'opening') from public.stock_movements m join public.product_variants v on v.id = m.variant_id where v.sku like 'IMP-%')
                 and (select cost_price from public.product_variants where sku = 'IMP-IP12-64-NR') = 150000,
  'I6. mouvements « stock d''ouverture » et coût de revient repris');
set role authenticated;

-- Erreurs détectées avant toute écriture
select public.import_catalog('[
  {"categorie":"Inconnue","nom":"X","sku":"E1","prix_vente":"1"},
  {"categorie":"iPhone","nom":"iPhone 13","sku":"IMP-IP12-64-NR","prix_vente":"1","cout":"1","imei":"356000000000045"},
  {"categorie":"iPhone","nom":"iPhone 13","sku":"E3","prix_vente":"300000","cout":"250000","imei":"356000000000011"},
  {"categorie":"iPhone","nom":"iPhone 13","sku":"E4","prix_vente":"300000","cout":"250000","imei":"12345"},
  {"categorie":"iPhone","nom":"iPhone 13","sku":"E5","prix_vente":"300000","cout":"250000","quantite":"2","imei":"356000000000052"},
  {"categorie":"Accessoires","nom":"Coque","sku":"E6","prix_vente":"5000","quantite":"3"},
  {"categorie":"Accessoires","nom":"Coque","sku":"E7","prix_vente":"5000","prix_promo":"6000"},
  {"categorie":"Accessoires","nom":"Coque","sku":"E8","prix_vente":"5000","etat":"cassé"},
  {"categorie":"Accessoires","nom":"Coque","sku":"E9","prix_vente":"5000"},
  {"categorie":"Accessoires","nom":"Coque bis","sku":"e9","prix_vente":"5000"}
]'::jsonb, true) as bad \gset
select pg_temp.check(jsonb_array_length(:'bad'::jsonb->'errors') = 9, 'I7. 9 lignes en erreur détectées (catégorie, SKU existant, IMEI connu, IMEI invalide, quantité ≠ IMEI, coût manquant, promo, état, doublon)');
select pg_temp.check((select bool_and((e->>'line')::int between 2 and 11) from jsonb_array_elements(:'bad'::jsonb->'errors') e)
                 and exists (select 1 from jsonb_array_elements(:'bad'::jsonb->'errors') e where e->>'line' = '3' and e->>'message' like '%déjà au catalogue%'),
  'I8. chaque erreur indique sa ligne dans le fichier');
select pg_temp.refused($$select public.import_catalog('[{"categorie":"Accessoires","nom":"Ok","sku":"OK-1","prix_vente":"100"},{"categorie":"Nope","nom":"X","sku":"OK-2","prix_vente":"1"}]', false)$$,
  'Import annulé', 'I9. import réel refusé dès qu''une ligne est en erreur');
select pg_temp.check(not exists (select 1 from public.product_variants where sku = 'OK-1'), 'I10. tout ou rien : aucune ligne écrite');
select pg_temp.refused('select public.import_catalog(' || quote_literal(:'ok_rows') || '::jsonb, false)', 'Import annulé', 'I11. réimport du même fichier refusé (pas de double stock d''ouverture)');

-- Clients
select public.import_customers('[
  {"prenom":"Aya","nom":"Konan","telephone":"+225 07 12 34 56 78","date_naissance":"1995-03-14","commune":"Cocody","consentement":"oui"},
  {"nom":"Traoré","telephone":"05 55 66 77 88","email":"traore@example.com"},
  {"nom":"Doublon","telephone":"0109080706"}
]'::jsonb, false) as cust \gset
select pg_temp.check((:'cust'::jsonb->>'created')::int = 2 and (:'cust'::jsonb->>'skipped')::int = 1,
  'C1. clients importés ; numéro déjà connu ignoré sans écraser la fiche');
select pg_temp.check((select phone = '0712345678' and marketing_opt_in and birth_date = '1995-03-14' from public.customers where last_name = 'Konan'),
  'C2. téléphone normalisé (+225 retiré), consentement et anniversaire repris');
select pg_temp.check(jsonb_array_length((public.import_customers('[{"nom":"","telephone":"0700000000"},{"nom":"A","telephone":"12"},{"nom":"B","telephone":"0700000001","date_naissance":"2999-01-01"},{"nom":"C","telephone":"0700000002"},{"nom":"D","telephone":"07 00 00 00 02"}]'::jsonb, true))->'errors') = 4,
  'C3. nom manquant, téléphone invalide, date impossible et doublon détectés');

reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
set role authenticated;
select pg_temp.refused($$select public.import_catalog('[{"categorie":"Accessoires","nom":"X","sku":"X1","prix_vente":"1"}]', true)$$, 'Permission refusée', 'C4. caissière : import du catalogue refusé');
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
set role authenticated;
select pg_temp.check((public.import_catalog('[{"categorie":"Accessoires","nom":"X","sku":"IMP-CBL-L2","prix_vente":"1"}]', true)->'errors') = '[]'::jsonb,
  'C5. les SKU sont propres à chaque organisation');
reset role;
