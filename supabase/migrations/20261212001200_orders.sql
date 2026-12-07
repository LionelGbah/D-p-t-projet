-- =====================================================================
-- IDEBA OS — Phase 5 : IDEBA CONNECT
--   Commandes multicanales (boutique, idebatech.com / Shopify, WhatsApp,
--   téléphone, réseaux sociaux), réservation du stock, livraisons,
--   transformation en vente à la livraison, import Shopify idempotent.
--
-- Circuit : nouvelle → confirmée (stock réservé, IMEI choisis)
--           → en préparation → en livraison → livrée (vente créée)
--           ; annulée à tout moment avant la livraison (stock libéré).
-- Une commande n'a AUCUN effet sur le stock ni sur la caisse avant la
-- livraison : seule la vente créée à la livraison sort le stock et
-- encaisse (mêmes règles que la caisse : remises, crédit, IMEI).
-- =====================================================================

alter table public.orders
  add column contact_name  text,
  add column contact_phone text,
  add column cancel_reason text,
  add column delivered_at  timestamptz,
  add column paid_online   boolean not null default false;
alter table public.order_items
  add column serial_number_id uuid references public.serial_numbers(id),
  add column reservation_id   uuid references public.stock_reservations(id),
  add column sku              text;
create index orders_org_idx on public.orders (org_id, status, created_at desc);
create index deliveries_order_idx on public.deliveries (order_id);

-- Écritures uniquement via les fonctions métier
drop policy if exists orders_insert on public.orders;
drop policy if exists orders_update on public.orders;
drop policy if exists order_items_write on public.order_items;
drop policy if exists deliveries_insert on public.deliveries;
drop policy if exists deliveries_update on public.deliveries;
revoke insert, update, delete on public.orders, public.order_items, public.deliveries, public.order_status_history from authenticated;
create trigger order_status_history_immutable before update or delete on public.order_status_history
  for each row execute function public.tg_forbid_mutation();

-- La note du changement de statut est portée par une variable de session
create or replace function public.tg_order_status_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.order_status_history (order_id, from_status, to_status, note, changed_by)
    values (new.id, case when tg_op = 'UPDATE' then old.status end, new.status,
            nullif(current_setting('ideba.order_note', true), ''), auth.uid());
    perform set_config('ideba.order_note', '', true);
  end if;
  return new;
end $$;

create or replace function public.set_order_note(p_note text) returns void
language sql as $$ select set_config('ideba.order_note', coalesce(p_note, ''), true) $$;
revoke execute on function public.set_order_note(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Lignes : contrôle et valorisation (catalogue, remise réservée au DG)
-- ---------------------------------------------------------------------
create or replace function public.order_line(p_org uuid, p_item jsonb, p_check_discount boolean) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v record; v_qty int := coalesce((p_item->>'quantity')::int, 1); v_price numeric; v_list numeric;
begin
  if v_qty <= 0 then raise exception 'Quantité invalide'; end if;
  if nullif(p_item->>'variant_id', '') is null then
    if coalesce(trim(p_item->>'description'), '') = '' then raise exception 'Article non identifié'; end if;
    v_price := coalesce((p_item->>'unit_price')::numeric, 0);
    return jsonb_build_object('variant_id', null, 'description', trim(p_item->>'description'), 'quantity', v_qty,
                              'unit_price', v_price, 'sku', p_item->>'sku', 'external_line_id', p_item->>'external_line_id');
  end if;
  select pv.*, pr.name as product_name into v from public.product_variants pv join public.products pr on pr.id = pv.product_id
  where pv.id = (p_item->>'variant_id')::uuid and pv.org_id = p_org and pv.archived_at is null;
  if not found then raise exception 'Produit introuvable'; end if;
  v_list := coalesce(v.promo_price, v.sale_price);
  v_price := coalesce((p_item->>'unit_price')::numeric, v_list);
  if v_price < 0 then raise exception 'Prix invalide'; end if;
  if p_check_discount and v_price < v_list and not public.has_permission('sales.discount.override') then
    raise exception 'Remise non autorisée : seul le directeur peut accorder un prix inférieur au catalogue' using errcode = '42501';
  end if;
  return jsonb_build_object('variant_id', v.id, 'description', trim(concat_ws(' ', v.product_name, v.storage, v.color)),
                            'quantity', v_qty, 'unit_price', v_price, 'sku', v.sku, 'external_line_id', p_item->>'external_line_id');
end $$;
revoke execute on function public.order_line(uuid, jsonb, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Saisie d'une commande (WhatsApp, téléphone, réseaux sociaux, boutique)
-- p : { channel, customer_id | contact_name + contact_phone, items[],
--       delivery_fee, delivery_address, delivery_commune, notes }
-- ---------------------------------------------------------------------
create or replace function public.create_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org_id(); v_id uuid; v_ref text; v_item jsonb; v_line jsonb; v_sub numeric := 0;
  v_customer uuid := nullif(p->>'customer_id', '')::uuid; v_c public.customers;
  v_name text := nullif(trim(p->>'contact_name'), ''); v_phone text := nullif(trim(p->>'contact_phone'), '');
  v_channel public.sales_channel := coalesce(nullif(p->>'channel', ''), 'whatsapp')::public.sales_channel;
begin
  perform public.require_permission('orders.manage');
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'La commande ne contient aucun article'; end if;
  if coalesce((p->>'delivery_fee')::numeric, 0) < 0 then raise exception 'Frais de livraison invalides'; end if;
  if v_customer is null and v_phone is not null then
    select id into v_customer from public.customers where org_id = v_org and (phone = v_phone or phone_alt = v_phone) limit 1;
  end if;
  if v_customer is not null then
    select * into v_c from public.customers where id = v_customer and org_id = v_org;
    if not found then raise exception 'Client introuvable'; end if;
    v_name := coalesce(v_name, trim(concat_ws(' ', v_c.first_name, v_c.last_name)));
    v_phone := coalesce(v_phone, v_c.phone);
  end if;
  if v_name is null or v_phone is null then raise exception 'Nom et téléphone du client obligatoires'; end if;
  if v_channel <> 'store' and coalesce(trim(p->>'delivery_address'), '') = '' and coalesce(trim(p->>'delivery_commune'), '') = '' then
    raise exception 'Indiquez la commune ou l''adresse de livraison';
  end if;

  v_id := gen_random_uuid(); v_ref := public.next_reference('CMD');
  insert into public.orders (id, org_id, store_id, reference, channel, customer_id, contact_name, contact_phone, status,
                             delivery_fee, delivery_address, delivery_commune, notes)
  values (v_id, v_org, public.current_store_id(), v_ref, v_channel, v_customer, v_name, v_phone, 'new',
          coalesce((p->>'delivery_fee')::numeric, 0), nullif(trim(p->>'delivery_address'), ''),
          nullif(trim(p->>'delivery_commune'), ''), nullif(trim(p->>'notes'), ''));
  for v_item in select * from jsonb_array_elements(p->'items') loop
    if nullif(v_item->>'variant_id', '') is null then raise exception 'Choisissez chaque article dans le catalogue'; end if;
    v_line := public.order_line(v_org, v_item, true);
    insert into public.order_items (order_id, variant_id, description, quantity, unit_price, sku)
    values (v_id, (v_line->>'variant_id')::uuid, v_line->>'description', (v_line->>'quantity')::int, (v_line->>'unit_price')::numeric, v_line->>'sku');
    v_sub := v_sub + (v_line->>'quantity')::int * (v_line->>'unit_price')::numeric;
  end loop;
  update public.orders set subtotal = v_sub where id = v_id;
  return jsonb_build_object('order_id', v_id, 'reference', v_ref, 'total', v_sub + coalesce((p->>'delivery_fee')::numeric, 0));
end $$;

-- ---------------------------------------------------------------------
-- Import d'une commande Shopify (Edge Function, clé service_role).
-- Idempotent : une commande déjà importée n'est jamais dupliquée.
-- p : { external_id, name, contact_name, contact_phone, email, address,
--       commune, note, delivery_fee, paid_online,
--       items: [{ external_line_id, sku, title, quantity, unit_price }] }
-- ---------------------------------------------------------------------
create or replace function public.ingest_external_order(p_org_id uuid, p_provider text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_existing uuid; v_id uuid := gen_random_uuid(); v_ref text; v_item jsonb; v_variant uuid; v_sub numeric := 0;
  v_store uuid; v_customer uuid; v_unmatched int := 0; v_key text := p_provider || ':order:' || (p->>'external_id');
begin
  if p_provider <> 'shopify' then raise exception 'Fournisseur inconnu'; end if;
  if coalesce(p->>'external_id', '') = '' then raise exception 'Identifiant externe manquant'; end if;
  select id into v_existing from public.orders where org_id = p_org_id and channel = 'website' and external_id = p->>'external_id';
  if found then
    insert into public.integration_sync_log (org_id, provider, entity, external_id, direction, status, idempotency_key, message)
    values (p_org_id, p_provider, 'order', p->>'external_id', 'pull', 'skipped', v_key || ':' || gen_random_uuid(), 'Déjà importée');
    return jsonb_build_object('order_id', v_existing, 'duplicate', true);
  end if;
  select id into v_store from public.stores where org_id = p_org_id order by created_at limit 1;
  if v_store is null then raise exception 'Organisation inconnue'; end if;
  select id into v_customer from public.customers
   where org_id = p_org_id and nullif(p->>'contact_phone', '') is not null and (phone = p->>'contact_phone' or phone_alt = p->>'contact_phone') limit 1;

  -- next_reference lit l'organisation de l'utilisateur : ici on la fixe explicitement
  insert into public.document_counters (org_id, prefix, year, last_value) values (p_org_id, 'CMD', extract(year from now())::int, 1)
  on conflict (org_id, prefix, year) do update set last_value = public.document_counters.last_value + 1
  returning format('CMD-%s-%s', year, lpad(last_value::text, 6, '0')) into v_ref;

  insert into public.orders (id, org_id, store_id, reference, channel, external_id, customer_id, contact_name, contact_phone, status,
                             delivery_fee, delivery_address, delivery_commune, notes, paid_online)
  values (v_id, p_org_id, v_store, v_ref, 'website', p->>'external_id', v_customer,
          coalesce(nullif(trim(p->>'contact_name'), ''), 'Client Shopify'), nullif(trim(p->>'contact_phone'), ''), 'new',
          coalesce((p->>'delivery_fee')::numeric, 0), nullif(trim(p->>'address'), ''), nullif(trim(p->>'commune'), ''),
          concat_ws(' — ', 'Shopify ' || coalesce(p->>'name', p->>'external_id'), nullif(trim(p->>'note'), '')),
          coalesce((p->>'paid_online')::boolean, false));
  for v_item in select * from jsonb_array_elements(coalesce(p->'items', '[]')) loop
    select id into v_variant from public.product_variants
     where org_id = p_org_id and archived_at is null and sku = nullif(v_item->>'sku', '') limit 1;
    if v_variant is null then v_unmatched := v_unmatched + 1; end if;
    insert into public.order_items (order_id, variant_id, description, quantity, unit_price, sku, external_line_id)
    values (v_id, v_variant, coalesce(nullif(v_item->>'title', ''), 'Article Shopify'), greatest(coalesce((v_item->>'quantity')::int, 1), 1),
            coalesce((v_item->>'unit_price')::numeric, 0), nullif(v_item->>'sku', ''), v_item->>'external_line_id');
    v_sub := v_sub + greatest(coalesce((v_item->>'quantity')::int, 1), 1) * coalesce((v_item->>'unit_price')::numeric, 0);
  end loop;
  update public.orders set subtotal = v_sub where id = v_id;
  insert into public.integration_sync_log (org_id, provider, entity, external_id, direction, status, idempotency_key, message)
  values (p_org_id, p_provider, 'order', p->>'external_id', 'pull', 'success', v_key,
          v_ref || case when v_unmatched > 0 then ' — ' || v_unmatched || ' article(s) à associer au catalogue' else '' end);
  return jsonb_build_object('order_id', v_id, 'reference', v_ref, 'duplicate', false, 'unmatched', v_unmatched);
end $$;
revoke execute on function public.ingest_external_order(uuid, text, jsonb) from public, anon, authenticated;

-- Associer une ligne importée à un article du catalogue
create or replace function public.match_order_item(p_item_id uuid, p_variant_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o public.orders; v_line jsonb; i public.order_items;
begin
  perform public.require_permission('orders.manage');
  select * into i from public.order_items where id = p_item_id;
  select * into o from public.orders where id = i.order_id and org_id = public.current_org_id() for update;
  if not found then raise exception 'Commande introuvable'; end if;
  if o.status <> 'new' then raise exception 'Seule une commande nouvelle peut être modifiée'; end if;
  v_line := public.order_line(o.org_id, jsonb_build_object('variant_id', p_variant_id, 'quantity', i.quantity, 'unit_price', i.unit_price), false);
  update public.order_items set variant_id = p_variant_id, sku = v_line->>'sku' where id = p_item_id;
end $$;

-- ---------------------------------------------------------------------
-- Libère les réservations d'une commande (annulation ou livraison)
-- ---------------------------------------------------------------------
create or replace function public.release_order_reservations(p_order_id uuid, p_converted boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r public.stock_reservations;
begin
  for r in select * from public.stock_reservations where order_id = p_order_id and status = 'active' for update loop
    update public.stock_levels set reserved = reserved - r.quantity where store_id = r.store_id and variant_id = r.variant_id;
    if r.serial_number_id is not null then
      update public.serial_numbers set status = 'available' where id = r.serial_number_id and status = 'reserved';
    end if;
    update public.stock_reservations set status = case when p_converted then 'converted' else 'released' end, closed_at = now() where id = r.id;
  end loop;
end $$;
revoke execute on function public.release_order_reservations(uuid, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Confirmation : réserve le stock (et l'IMEI choisi pour chaque appareil)
-- p_serials : { "<order_item_id>": "<serial_number_id>", … }
-- ---------------------------------------------------------------------
create or replace function public.confirm_order(p_order_id uuid, p_serials jsonb default '{}', p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o public.orders; i record; v_avail int; v_serial uuid; v_res uuid;
begin
  perform public.require_permission('orders.manage');
  select * into o from public.orders where id = p_order_id and org_id = public.current_org_id() for update;
  if not found then raise exception 'Commande introuvable'; end if;
  if o.status <> 'new' then raise exception 'Seule une commande nouvelle peut être confirmée'; end if;

  for i in select oi.*, pr.is_serialized, pr.name as product_name from public.order_items oi
           left join public.product_variants v on v.id = oi.variant_id left join public.products pr on pr.id = v.product_id
           where oi.order_id = o.id loop
    if i.variant_id is null then raise exception 'Associez « % » à un article du catalogue avant de confirmer', i.description; end if;
    select on_hand - reserved into v_avail from public.stock_levels where store_id = o.store_id and variant_id = i.variant_id for update;
    if coalesce(v_avail, 0) < i.quantity then
      raise exception 'Stock disponible insuffisant pour « % » (%)', i.description, coalesce(v_avail, 0);
    end if;
    v_serial := null;
    if i.is_serialized then
      if i.quantity <> 1 then raise exception '« % » : un appareil par ligne', i.description; end if;
      v_serial := nullif(p_serials->>(i.id::text), '')::uuid;
      if v_serial is null then raise exception 'Choisissez l''IMEI de « % »', i.description; end if;
      update public.serial_numbers set status = 'reserved'
       where id = v_serial and variant_id = i.variant_id and org_id = o.org_id and status = 'available';
      if not found then raise exception 'Appareil non disponible pour « % »', i.description; end if;
    end if;
    update public.stock_levels set reserved = reserved + i.quantity where store_id = o.store_id and variant_id = i.variant_id;
    insert into public.stock_reservations (org_id, store_id, variant_id, serial_number_id, quantity, customer_id, order_id, note)
    values (o.org_id, o.store_id, i.variant_id, v_serial, i.quantity, o.customer_id, o.id, 'Commande ' || o.reference)
    returning id into v_res;
    update public.order_items set serial_number_id = v_serial, reservation_id = v_res where id = i.id;
  end loop;
  perform public.set_order_note(coalesce(nullif(trim(p_note), ''), 'Stock réservé'));
  update public.orders set status = 'confirmed' where id = o.id;
end $$;

-- ---------------------------------------------------------------------
-- Avancement : préparation, départ en livraison, échec de livraison
-- p : { status, note, courier_name, courier_phone }
-- ---------------------------------------------------------------------
create or replace function public.update_order_status(p_order_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare o public.orders; v_to text := p->>'status'; v_note text := nullif(trim(p->>'note'), '');
begin
  perform public.require_permission('orders.manage');
  select * into o from public.orders where id = p_order_id and org_id = public.current_org_id() for update;
  if not found then raise exception 'Commande introuvable'; end if;
  if not ((o.status = 'confirmed' and v_to = 'preparing')
       or (o.status = 'preparing' and v_to = 'out_for_delivery')
       or (o.status = 'out_for_delivery' and v_to = 'preparing')) then
    raise exception 'Étape impossible : « % » → « % »', o.status, v_to;
  end if;
  if v_to = 'out_for_delivery' then
    if coalesce(trim(p->>'courier_name'), '') = '' then raise exception 'Indiquez le livreur'; end if;
    insert into public.deliveries (org_id, order_id, courier_name, courier_phone, address, commune, fee, status, scheduled_at, notes)
    values (o.org_id, o.id, trim(p->>'courier_name'), nullif(trim(p->>'courier_phone'), ''), o.delivery_address, o.delivery_commune,
            o.delivery_fee, 'in_transit', now(), v_note);
  elsif o.status = 'out_for_delivery' then
    if v_note is null then raise exception 'Motif obligatoire en cas d''échec de livraison'; end if;
    update public.deliveries set status = 'failed', notes = concat_ws(' — ', notes, v_note)
     where order_id = o.id and status = 'in_transit';
  end if;
  perform public.set_order_note(case when o.status = 'out_for_delivery' then 'Échec de livraison : ' || v_note
                                     when v_to = 'out_for_delivery' then concat_ws(' — ', 'Livreur : ' || trim(p->>'courier_name'), v_note)
                                     else v_note end);
  update public.orders set status = v_to where id = o.id;
end $$;

-- ---------------------------------------------------------------------
-- Livraison : la commande devient une vente (stock, IMEI, garanties,
-- encaissement), avec les mêmes contrôles que la caisse.
-- p_payments : [{ method, account_id, amount }]
-- ---------------------------------------------------------------------
create or replace function public.deliver_order(p_order_id uuid, p_payments jsonb default '[]', p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.orders; v_sale jsonb; v_customer uuid; v_first text; v_last text; v_paid numeric := 0; v_pay jsonb;
begin
  perform public.require_permission('orders.manage');
  select * into o from public.orders where id = p_order_id and org_id = public.current_org_id() for update;
  if not found then raise exception 'Commande introuvable'; end if;
  if o.status not in ('out_for_delivery', 'preparing', 'confirmed') then
    raise exception 'La commande doit être confirmée avant d''être livrée ou remise';
  end if;
  if o.status <> 'out_for_delivery' and o.channel <> 'store' and coalesce(o.delivery_fee, 0) > 0 then
    raise exception 'Mettez d''abord la commande en livraison (livreur)';
  end if;

  -- Client : celui de la commande, sinon fiche créée à partir des coordonnées
  v_customer := o.customer_id;
  if v_customer is null and o.contact_phone is not null then
    select id into v_customer from public.customers where org_id = o.org_id and (phone = o.contact_phone or phone_alt = o.contact_phone) limit 1;
    if v_customer is null then
      v_first := nullif(split_part(o.contact_name, ' ', 1), '');
      v_last := nullif(trim(substr(o.contact_name, length(split_part(o.contact_name, ' ', 1)) + 1)), '');
      insert into public.customers (org_id, first_name, last_name, phone, notes)
      values (o.org_id, case when v_last is null then null else v_first end, coalesce(v_last, v_first, 'Client'), o.contact_phone,
              'Créé à la livraison de ' || o.reference)
      returning id into v_customer;
    end if;
  end if;
  for v_pay in select * from jsonb_array_elements(coalesce(p_payments, '[]')) loop v_paid := v_paid + (v_pay->>'amount')::numeric; end loop;

  perform public.release_order_reservations(o.id, true);
  v_sale := public.create_sale(jsonb_build_object(
    'customer_id', v_customer, 'channel', o.channel, 'with_delivery', o.delivery_fee > 0, 'delivery_fee', o.delivery_fee,
    'order_id', o.id, 'notes', 'Commande ' || o.reference,
    'items', (select jsonb_agg(jsonb_build_object('variant_id', variant_id, 'serial_number_id', serial_number_id,
                                                  'quantity', quantity, 'unit_price', unit_price)) from public.order_items where order_id = o.id),
    'payments', coalesce(p_payments, '[]')));

  update public.deliveries set status = 'delivered', delivered_at = now(), cash_collected = v_paid
   where order_id = o.id and status = 'in_transit';
  perform public.set_order_note(concat_ws(' — ', 'Vente ' || (v_sale->>'reference'), nullif(trim(p_note), '')));
  update public.orders set status = 'delivered', delivered_at = now(), customer_id = v_customer where id = o.id;
  return v_sale;
end $$;

-- ---------------------------------------------------------------------
-- Annulation (avant livraison) : libère le stock réservé
-- ---------------------------------------------------------------------
create or replace function public.cancel_order(p_order_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  perform public.require_permission('orders.manage');
  select * into o from public.orders where id = p_order_id and org_id = public.current_org_id() for update;
  if not found then raise exception 'Commande introuvable'; end if;
  if o.status in ('delivered', 'cancelled') then raise exception 'Commande déjà livrée ou annulée'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Motif d''annulation obligatoire'; end if;
  perform public.release_order_reservations(o.id, false);
  update public.deliveries set status = 'cancelled' where order_id = o.id and status in ('pending', 'assigned', 'in_transit');
  perform public.set_order_note('Annulée : ' || trim(p_reason));
  update public.orders set status = 'cancelled', cancel_reason = trim(p_reason) where id = o.id;
end $$;

-- ---------------------------------------------------------------------
-- Lecture
-- ---------------------------------------------------------------------
create or replace function public.order_json(o public.orders, p_detail boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(o) || jsonb_build_object(
    'items_count', (select coalesce(sum(quantity), 0) from public.order_items where order_id = o.id),
    'unmatched', (select count(*) from public.order_items where order_id = o.id and variant_id is null),
    'sale_reference', (select reference from public.sales where id = o.sale_id),
    'courier_name', (select courier_name from public.deliveries where order_id = o.id order by created_at desc limit 1),
    'created_by_name', (select full_name from public.profiles where id = o.created_by))
  || case when p_detail then jsonb_build_object(
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', oi.id, 'variant_id', oi.variant_id, 'description', oi.description,
                'quantity', oi.quantity, 'unit_price', oi.unit_price, 'sku', oi.sku, 'serial_number_id', oi.serial_number_id,
                'imei', s.imei1, 'is_serialized', pr.is_serialized) order by oi.description), '[]'::jsonb)
              from public.order_items oi left join public.serial_numbers s on s.id = oi.serial_number_id
              left join public.product_variants v on v.id = oi.variant_id left join public.products pr on pr.id = v.product_id
              where oi.order_id = o.id),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('from_status', h.from_status, 'to_status', h.to_status, 'note', h.note,
                  'changed_at', h.changed_at, 'changed_by_name', p.full_name) order by h.id), '[]'::jsonb)
                from public.order_status_history h left join public.profiles p on p.id = h.changed_by where h.order_id = o.id),
    'deliveries', (select coalesce(jsonb_agg(jsonb_build_object('courier_name', d.courier_name, 'courier_phone', d.courier_phone,
                  'status', d.status, 'fee', d.fee, 'cash_collected', d.cash_collected, 'scheduled_at', d.scheduled_at,
                  'delivered_at', d.delivered_at, 'notes', d.notes) order by d.created_at), '[]'::jsonb)
                from public.deliveries d where d.order_id = o.id))
  else '{}'::jsonb end
$$;
revoke execute on function public.order_json(public.orders, boolean) from public, anon, authenticated;

create or replace function public.list_orders() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_permission('orders.view');
  return coalesce((select jsonb_agg(public.order_json(o, false) order by o.created_at desc)
                   from public.orders o where o.org_id = public.current_org_id()), '[]'::jsonb);
end $$;

create or replace function public.get_order(p_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o public.orders;
begin
  perform public.require_permission('orders.view');
  select * into o from public.orders where id = p_order_id and org_id = public.current_org_id();
  if not found then raise exception 'Commande introuvable'; end if;
  return public.order_json(o, true);
end $$;

-- Disponibilités à publier sur la boutique en ligne (par SKU)
create or replace function public.online_availability(p_org_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('sku', x.sku, 'available', x.available, 'price', x.price) order by x.sku), '[]'::jsonb)
  from (select v.sku, greatest(coalesce(sum(sl.on_hand - sl.reserved), 0), 0)::int as available, coalesce(v.promo_price, v.sale_price) as price
        from public.product_variants v left join public.stock_levels sl on sl.variant_id = v.id
        where v.org_id = p_org_id and v.archived_at is null group by v.id) x
$$;
revoke execute on function public.online_availability(uuid) from public, anon, authenticated;

grant execute on function public.create_order(jsonb), public.match_order_item(uuid, uuid), public.confirm_order(uuid, jsonb, text),
  public.update_order_status(uuid, jsonb), public.deliver_order(uuid, jsonb, text), public.cancel_order(uuid, text),
  public.list_orders(), public.get_order(uuid) to authenticated;
