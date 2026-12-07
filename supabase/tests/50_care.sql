-- =====================================================================
-- Phase 4 — SAV et historique des appareils (après 40_proforma.sql)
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
-- Préparation (directeur) : deux iPhone neufs vendus à un client
-- ---------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
insert into public.product_variants (org_id, product_id, sku, storage, color, condition, sale_price)
select public.current_org_id(), id, 'IP15P-128-NOIR-NEUF', '128 Go', 'Noir', 'new', 700000 from public.products where name = 'iPhone 15 Pro';
select public.stock_entry((select id from public.product_variants where sku = 'IP15P-128-NOIR-NEUF'), 3, 600000, 'Arrivage SAV',
  '[{"imei1":"351111111111111"},{"imei1":"352222222222222"},{"imei1":"353333333333333"}]'::jsonb, null, false);
insert into public.customers (org_id, first_name, last_name, phone) values (public.current_org_id(), 'Aminata', 'Touré', '0109080706');
select public.create_sale(jsonb_build_object('customer_id', (select id from public.customers where phone = '0109080706'),
  'items', jsonb_build_array(
    jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'IP15P-128-NOIR-NEUF'),
                       'serial_number_id', (select id from public.serial_numbers where imei1 = '351111111111111')),
    jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'IP15P-128-NOIR-NEUF'),
                       'serial_number_id', (select id from public.serial_numbers where imei1 = '352222222222222'))),
  'payments', jsonb_build_array(jsonb_build_object('method', 'cash',
    'account_id', (select id from public.financial_accounts where name = 'Caisse boutique'), 'amount', 1400000))));
reset role;
-- Le second appareil a une garantie expirée
update public.warranties set expires_at = current_date - 1
where serial_number_id = (select id from public.serial_numbers where imei1 = '352222222222222');

-- ---------------------------------------------------------------------
-- Caissière : pas d'accès au SAV
-- ---------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
set role authenticated;
select pg_temp.refused($q$select public.create_service_ticket(jsonb_build_object('device_description', 'Tecno', 'issue', 'écran',
  'contact_name', 'X', 'contact_phone', '01'))$q$, 'permission', 'CA1. la caissière ne peut pas ouvrir de dossier SAV');
select pg_temp.refused($q$insert into public.service_tickets (org_id, reference, issue) values (public.current_org_id(), 'X', 'x')$q$,
  'permission', 'CA1. aucune écriture directe dans les dossiers SAV');
reset role;

-- ---------------------------------------------------------------------
-- Directeur : dépôt sous garantie
-- ---------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select public.create_service_ticket(jsonb_build_object(
  'serial_number_id', (select id from public.serial_numbers where imei1 = '351111111111111'),
  'issue', 'Ne charge plus', 'accessories', 'Câble, coque', 'device_condition', 'Rayure dos', 'estimate', 25000)) as t1 \gset
select pg_temp.check((:'t1'::jsonb->>'reference') like 'SAV-%' and (:'t1'::jsonb->>'under_warranty')::boolean,
  'CA2. dossier SAV-… ouvert, garantie détectée par l''IMEI');
select pg_temp.check((select contact_name = 'Aminata Touré' and contact_phone = '0109080706' and estimate = 0 and customer_id is not null
                      from public.service_tickets where id = (:'t1'::jsonb->>'ticket_id')::uuid),
  'CA2. client repris de la vente, pas de devis sous garantie');
select pg_temp.check((select status = 'in_service' from public.serial_numbers where imei1 = '351111111111111'), 'CA2. appareil marqué « en SAV »');
select pg_temp.refused($q$select public.create_service_ticket(jsonb_build_object(
  'serial_number_id', (select id from public.serial_numbers where imei1 = '351111111111111'), 'issue', 'x'))$q$,
  'déjà un dossier', 'CA2. un seul dossier ouvert par appareil');
select pg_temp.refused($q$select public.create_service_ticket(jsonb_build_object(
  'serial_number_id', (select id from public.serial_numbers where imei1 = '353333333333333'), 'issue', 'x'))$q$,
  'pas été vendu', 'CA2. un appareil encore en stock ne relève pas du SAV');

select pg_temp.refused(format($q$select public.update_service_ticket(%L, '{"status":"ready"}')$q$, :'t1'::jsonb->>'ticket_id'),
  'Étape impossible', 'CA3. on ne saute pas le diagnostic');
select pg_temp.refused(format($q$select public.update_service_ticket(%L, '{"price_charged":30000}')$q$, :'t1'::jsonb->>'ticket_id'),
  'sous garantie', 'CA3. intervention sous garantie jamais facturée');
select public.update_service_ticket((:'t1'::jsonb->>'ticket_id')::uuid, '{"status":"diagnosing","diagnosis":"Connecteur de charge HS"}');
select public.update_service_ticket((:'t1'::jsonb->>'ticket_id')::uuid, '{"status":"in_repair","cost":8000}');
select public.update_service_ticket((:'t1'::jsonb->>'ticket_id')::uuid, '{"status":"ready","work_done":"Connecteur remplacé"}');
select pg_temp.refused(format($q$select public.deliver_service_ticket(%L, 'cash', null, 5000)$q$, :'t1'::jsonb->>'ticket_id'),
  'Montant à encaisser : 0', 'CA4. rien à encaisser sous garantie');
select public.deliver_service_ticket((:'t1'::jsonb->>'ticket_id')::uuid);
select pg_temp.check((select status = 'returned' and returned_at is not null and amount_paid = 0 from public.service_tickets
                      where id = (:'t1'::jsonb->>'ticket_id')::uuid), 'CA4. appareil restitué, dossier clos');
select pg_temp.check((select status = 'sold' from public.serial_numbers where imei1 = '351111111111111'), 'CA4. appareil de nouveau « vendu »');
select pg_temp.check((select count(*) = 5 from public.service_ticket_events where ticket_id = (:'t1'::jsonb->>'ticket_id')::uuid),
  'CA4. chaque étape est tracée');
select pg_temp.refused(format($q$select public.update_service_ticket(%L, '{"status":"in_repair"}')$q$, :'t1'::jsonb->>'ticket_id'),
  'Dossier clos', 'CA4. dossier restitué non modifiable');

-- ---------------------------------------------------------------------
-- Hors garantie : exclusion motivée, facturation, encaissement
-- ---------------------------------------------------------------------
select public.create_service_ticket(jsonb_build_object(
  'serial_number_id', (select id from public.serial_numbers where imei1 = '351111111111111'), 'issue', 'Écran cassé après chute')) as t2 \gset
select pg_temp.refused(format($q$select public.update_service_ticket(%L, '{"under_warranty":false}')$q$, :'t2'::jsonb->>'ticket_id'),
  'Motif obligatoire', 'CA5. exclure la garantie exige un motif');
select public.update_service_ticket((:'t2'::jsonb->>'ticket_id')::uuid,
  '{"status":"diagnosing","under_warranty":false,"warranty_note":"Casse (chute) exclue de la garantie","price_charged":85000}');
select pg_temp.check((select not under_warranty and price_charged = 85000 from public.service_tickets where id = (:'t2'::jsonb->>'ticket_id')::uuid),
  'CA5. exclusion motivée, réparation facturable');
select public.update_service_ticket((:'t2'::jsonb->>'ticket_id')::uuid, '{"status":"in_repair"}');
select public.update_service_ticket((:'t2'::jsonb->>'ticket_id')::uuid, '{"status":"ready","work_done":"Écran remplacé"}');
select pg_temp.refused(format($q$select public.deliver_service_ticket(%L, 'cash', (select id from public.financial_accounts where name = 'Caisse boutique'), 50000)$q$,
  :'t2'::jsonb->>'ticket_id'), 'aucun crédit', 'CA6. pas de restitution sans paiement intégral');
select (select coalesce(sum(amount), 0) from public.account_transactions
        where account_id = (select id from public.financial_accounts where name = 'Wave')) as wave_before \gset
select public.deliver_service_ticket((:'t2'::jsonb->>'ticket_id')::uuid, 'wave', (select id from public.financial_accounts where name = 'Wave'), 85000) as d2 \gset
select pg_temp.check((select coalesce(sum(amount), 0) from public.account_transactions
                      where account_id = (select id from public.financial_accounts where name = 'Wave')) = :wave_before + 85000,
  'CA6. réparation encaissée sur le compte Wave');
select pg_temp.check((select amount = 85000 and label like 'SAV %' from public.other_incomes where reference = :'d2'::jsonb->>'income_reference'),
  'CA6. comptée en « autre revenu » dans le rapport financier');

-- Garantie expirée : seul le directeur peut accorder un geste commercial
select public.create_service_ticket(jsonb_build_object(
  'serial_number_id', (select id from public.serial_numbers where imei1 = '352222222222222'), 'issue', 'Batterie faible', 'estimate', 30000)) as t3 \gset
select pg_temp.check(not (:'t3'::jsonb->>'under_warranty')::boolean, 'CA7. garantie expirée détectée');
select pg_temp.check((select estimate = 30000 from public.service_tickets where id = (:'t3'::jsonb->>'ticket_id')::uuid), 'CA7. devis estimatif enregistré');
select public.update_service_ticket((:'t3'::jsonb->>'ticket_id')::uuid, '{"under_warranty":true,"warranty_note":"Geste commercial, client fidèle"}');
select pg_temp.check((select under_warranty and price_charged = 0 from public.service_tickets where id = (:'t3'::jsonb->>'ticket_id')::uuid),
  'CA7. le directeur peut accorder une prise en charge gratuite');

-- Refus de prise en charge : motif obligatoire, restitution sans frais
select pg_temp.refused(format($q$select public.update_service_ticket(%L, '{"status":"rejected"}')$q$, :'t3'::jsonb->>'ticket_id'),
  'Motif obligatoire', 'CA8. refus de prise en charge motivé');

-- Appareil non vendu par la boutique
select pg_temp.refused($q$select public.create_service_ticket(jsonb_build_object('device_description', 'Tecno Camon 20', 'issue', 'Écran'))$q$,
  'Nom et téléphone', 'CA9. appareil externe : coordonnées du déposant obligatoires');
select public.create_service_ticket(jsonb_build_object('device_description', 'Tecno Camon 20', 'issue', 'Écran',
  'contact_name', 'Paul Kra', 'contact_phone', '0505050505', 'estimate', 40000)) as t4 \gset
select pg_temp.check(not (:'t4'::jsonb->>'under_warranty')::boolean and jsonb_array_length(public.list_service_tickets()) = 4,
  'CA9. appareil externe accepté, hors garantie');
select pg_temp.check((public.get_service_ticket((:'t2'::jsonb->>'ticket_id')::uuid)->>'device_name') like 'iPhone 15 Pro%'
                     and jsonb_array_length(public.get_service_ticket((:'t2'::jsonb->>'ticket_id')::uuid)->'events') = 5,
  'CA9. fiche du dossier avec ses étapes');

-- Historique de l'appareil
select public.device_history((select id from public.serial_numbers where imei1 = '351111111111111')) as h \gset
select pg_temp.check((select bool_and(k) from (values
    (exists (select 1 from jsonb_array_elements(:'h'::jsonb->'events') e where e->>'type' = 'manual_in')),
    (exists (select 1 from jsonb_array_elements(:'h'::jsonb->'events') e where e->>'type' = 'sale_out' and e->>'customer_name' = 'Aminata Touré')),
    (exists (select 1 from jsonb_array_elements(:'h'::jsonb->'events') e where e->>'kind' = 'warranty')),
    ((select count(distinct e->>'reference') = 2 from jsonb_array_elements(:'h'::jsonb->'events') e where e->>'kind' = 'service'))) t(k)),
  'CA10. historique : entrée en stock, vente au client, garantie, 2 passages en SAV');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
set role authenticated;
select pg_temp.check(not exists (select 1 from jsonb_array_elements(
  public.device_history((select id from public.serial_numbers where imei1 = '351111111111111'))->'events') e where e->>'kind' = 'service'),
  'CA10. la caissière voit l''historique sans le détail SAV');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.service_tickets), 'CA11. une autre organisation ne voit pas les dossiers SAV');
select pg_temp.refused($q$select public.device_history((select id from public.serial_numbers limit 1))$q$, 'introuvable',
  'CA11. ni l''historique de ses appareils');
reset role;
