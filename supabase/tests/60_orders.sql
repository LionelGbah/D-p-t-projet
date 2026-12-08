-- =====================================================================
-- Phase 5 — commandes, livraisons, import Shopify (après 50_care.sql)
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
-- Caissière : pas d'accès aux commandes
-- ---------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
set role authenticated;
select pg_temp.refused($q$select public.list_orders()$q$, 'permission', 'OR1. la caissière ne voit pas les commandes');
select pg_temp.refused($q$insert into public.orders (org_id, store_id, reference, channel) values (public.current_org_id(), public.current_store_id(), 'X', 'whatsapp')$q$,
  'permission', 'OR1. aucune écriture directe dans les commandes');
reset role;

-- ---------------------------------------------------------------------
-- Directeur : commande WhatsApp livrée
-- ---------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select (select on_hand - reserved from public.stock_levels where variant_id = (select id from public.product_variants where sku = 'CHG-USBC-20W')) as chg_avail \gset
select (select count(*) from public.stock_movements) as mv_before \gset

select pg_temp.refused($q$select public.create_order(jsonb_build_object('channel', 'whatsapp', 'contact_name', 'Ines', 'contact_phone', '0711223344',
  'items', jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W')))))$q$,
  'commune', 'OR2. commande à livrer : commune ou adresse obligatoire');
select public.create_order(jsonb_build_object('channel', 'whatsapp', 'contact_name', 'Inès Bamba', 'contact_phone', '0711223344',
  'delivery_commune', 'Cocody', 'delivery_address', 'Riviera 2, près de la pharmacie', 'delivery_fee', 2000,
  'items', jsonb_build_array(
    jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'IP15P-128-NOIR-NEUF')),
    jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'quantity', 2)))) as o1 \gset
select pg_temp.check((:'o1'::jsonb->>'reference') like 'CMD-%'
  and (:'o1'::jsonb->>'total')::numeric = 700000 + 2 * (select coalesce(promo_price, sale_price) from public.product_variants where sku = 'CHG-USBC-20W') + 2000,
  'OR2. commande CMD-… = articles au prix catalogue + livraison');
select pg_temp.check((select count(*) from public.stock_movements) = :mv_before, 'OR2. une commande ne touche pas au stock');

select pg_temp.refused(format($q$select public.confirm_order(%L)$q$, :'o1'::jsonb->>'order_id'), 'IMEI', 'OR3. IMEI obligatoire pour confirmer un appareil');
select public.confirm_order((:'o1'::jsonb->>'order_id')::uuid, jsonb_build_object(
  (select id::text from public.order_items where order_id = (:'o1'::jsonb->>'order_id')::uuid and sku = 'IP15P-128-NOIR-NEUF'),
  (select id from public.serial_numbers where imei1 = '353333333333333')));
select pg_temp.check((select status = 'reserved' from public.serial_numbers where imei1 = '353333333333333')
  and (select on_hand - reserved from public.stock_levels where variant_id = (select id from public.product_variants where sku = 'CHG-USBC-20W')) = :chg_avail - 2,
  'OR3. confirmation : IMEI et accessoires réservés');
select pg_temp.refused(format($q$select public.update_order_status(%L, '{"status":"out_for_delivery"}')$q$, :'o1'::jsonb->>'order_id'),
  'Étape impossible', 'OR4. pas de livraison sans préparation');
select public.update_order_status((:'o1'::jsonb->>'order_id')::uuid, '{"status":"preparing"}');
select pg_temp.refused(format($q$select public.update_order_status(%L, '{"status":"out_for_delivery"}')$q$, :'o1'::jsonb->>'order_id'),
  'livreur', 'OR4. livreur obligatoire');
select public.update_order_status((:'o1'::jsonb->>'order_id')::uuid, '{"status":"out_for_delivery","courier_name":"Yao Moto","courier_phone":"0505050505"}');
select pg_temp.refused(format($q$select public.update_order_status(%L, '{"status":"preparing"}')$q$, :'o1'::jsonb->>'order_id'),
  'Motif obligatoire', 'OR5. échec de livraison motivé');
select public.update_order_status((:'o1'::jsonb->>'order_id')::uuid, '{"status":"preparing","note":"Client absent"}');
select pg_temp.check((select status = 'failed' from public.deliveries where order_id = (:'o1'::jsonb->>'order_id')::uuid),
  'OR5. tentative de livraison échouée tracée');
select public.update_order_status((:'o1'::jsonb->>'order_id')::uuid, '{"status":"out_for_delivery","courier_name":"Yao Moto"}');

select pg_temp.refused(format($q$select public.deliver_order(%L, jsonb_build_array(jsonb_build_object('method', 'cash',
  'account_id', (select id from public.financial_accounts where name = 'Caisse boutique'), 'amount', 99999999)))$q$, :'o1'::jsonb->>'order_id'),
  'dépasse', 'OR6. encaissement à la livraison contrôlé comme en caisse');
select public.deliver_order((:'o1'::jsonb->>'order_id')::uuid, jsonb_build_array(jsonb_build_object('method', 'cash',
  'account_id', (select id from public.financial_accounts where name = 'Caisse boutique'),
  'amount', (:'o1'::jsonb->>'total')::numeric))) as s1 \gset
select pg_temp.check((select status = 'delivered' and sale_id is not null and customer_id is not null from public.orders where id = (:'o1'::jsonb->>'order_id')::uuid),
  'OR6. livrée : vente créée et rattachée');
select pg_temp.check((select channel = 'whatsapp' and delivery_fee = 2000 and order_id is not null from public.sales where id = (:'s1'::jsonb->>'sale_id')::uuid),
  'OR6. vente au canal WhatsApp avec frais de livraison');
select pg_temp.check((select status = 'sold' from public.serial_numbers where imei1 = '353333333333333')
  and (select reserved from public.stock_levels where variant_id = (select id from public.product_variants where sku = 'CHG-USBC-20W')) = 0
  and (select count(*) = 1 from public.warranties where serial_number_id = (select id from public.serial_numbers where imei1 = '353333333333333')),
  'OR6. IMEI vendu, réservations soldées, garantie émise');
select pg_temp.check((select first_name = 'Inès' and last_name = 'Bamba' from public.customers where phone = '0711223344'),
  'OR6. fiche client créée à partir de la commande');
select pg_temp.check((select cash_collected = (:'o1'::jsonb->>'total')::numeric from public.deliveries
                      where order_id = (:'o1'::jsonb->>'order_id')::uuid and status = 'delivered'), 'OR6. encaissement du livreur tracé');
select pg_temp.check((select count(*) = 7 from public.order_status_history where order_id = (:'o1'::jsonb->>'order_id')::uuid),
  'OR6. chaque étape dans l''historique');
select pg_temp.refused(format($q$select public.cancel_order(%L, 'x')$q$, :'o1'::jsonb->>'order_id'), 'déjà livrée', 'OR6. commande livrée non annulable');

-- Remise réservée au directeur : on vérifie qu'un prix négocié passe pour lui
select pg_temp.check((public.create_order(jsonb_build_object('channel', 'store', 'contact_name', 'Comptoir', 'contact_phone', '0700000001',
  'items', jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'unit_price', 1000))))->>'total')::numeric = 1000,
  'OR7. le directeur peut accorder un prix négocié');

-- Annulation : stock libéré
select public.create_order(jsonb_build_object('channel', 'phone', 'contact_name', 'Paul', 'contact_phone', '0799999999', 'delivery_commune', 'Yopougon',
  'items', jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'quantity', 3)))) as o2 \gset
select public.confirm_order((:'o2'::jsonb->>'order_id')::uuid);
select pg_temp.refused(format($q$select public.cancel_order(%L, '  ')$q$, :'o2'::jsonb->>'order_id'), 'Motif', 'OR8. motif d''annulation obligatoire');
select public.cancel_order((:'o2'::jsonb->>'order_id')::uuid, 'Client injoignable');
select pg_temp.check((select reserved from public.stock_levels where variant_id = (select id from public.product_variants where sku = 'CHG-USBC-20W')) = 0
  and (select status = 'released' from public.stock_reservations where order_id = (:'o2'::jsonb->>'order_id')::uuid),
  'OR8. annulation : stock réservé libéré');
reset role;

-- ---------------------------------------------------------------------
-- Import Shopify (clé service_role) : idempotent, SKU associés
-- ---------------------------------------------------------------------
select public.ingest_external_order((select id from public.organizations where name = 'IDEBA TECH'), 'shopify', jsonb_build_object(
  'external_id', '5550001', 'name', '#1001', 'contact_name', 'Awa Web', 'contact_phone', '0102030499', 'commune', 'Marcory',
  'delivery_fee', 1500, 'paid_online', false,
  'items', jsonb_build_array(jsonb_build_object('external_line_id', 'L1', 'sku', 'CHG-USBC-20W', 'title', 'Chargeur 20W', 'quantity', 1, 'unit_price', 15000),
                             jsonb_build_object('external_line_id', 'L2', 'sku', 'INCONNU', 'title', 'Coque iPhone', 'quantity', 1, 'unit_price', 5000)))) as w1 \gset
select public.ingest_external_order((select id from public.organizations where name = 'IDEBA TECH'), 'shopify',
  jsonb_build_object('external_id', '5550001', 'items', '[]'::jsonb)) as w2 \gset
select pg_temp.check(not (:'w1'::jsonb->>'duplicate')::boolean and (:'w2'::jsonb->>'duplicate')::boolean
  and (select count(*) = 1 from public.orders where external_id = '5550001'), 'OR9. webhook rejoué : aucune commande en double');
select pg_temp.check((:'w1'::jsonb->>'unmatched')::int = 1 and (select count(*) = 2 from public.integration_sync_log where external_id = '5550001'),
  'OR9. SKU inconnu signalé, synchronisation journalisée');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select pg_temp.refused($q$select public.ingest_external_order(public.current_org_id(), 'shopify', '{"external_id":"x"}')$q$,
  'permission', 'OR9. import réservé au serveur (Edge Function)');
select pg_temp.refused(format($q$select public.confirm_order(%L)$q$, :'w1'::jsonb->>'order_id'), 'Associez', 'OR10. article non associé : confirmation bloquée');
select public.match_order_item((select id from public.order_items where order_id = (:'w1'::jsonb->>'order_id')::uuid and sku = 'INCONNU'),
  (select id from public.product_variants where sku = 'CHG-USBC-20W'));
select public.confirm_order((:'w1'::jsonb->>'order_id')::uuid);
select pg_temp.check((select status = 'confirmed' from public.orders where id = (:'w1'::jsonb->>'order_id')::uuid), 'OR10. après association, la commande est confirmée');
select pg_temp.check(jsonb_array_length(public.get_order((:'w1'::jsonb->>'order_id')::uuid)->'items') = 2
  and jsonb_array_length(public.list_orders()) = 4, 'OR11. liste et détail des commandes');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.orders), 'OR12. une autre organisation ne voit pas les commandes');
reset role;
