-- =====================================================================
-- IDEBA OS — Migration 0005 : fonctions métier (RPC)
-- Toutes les opérations sensibles passent par ces fonctions :
--   * exécution dans UNE transaction (tout ou rien) ;
--   * vérification des permissions côté base ;
--   * verrouillage des lignes concernées (pas de survente concurrente) ;
--   * journalisation dans audit_logs.
-- Le front-end n'écrit jamais directement dans stock_movements, sales,
-- payments ou account_transactions (aucune politique RLS d'écriture).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Utilitaires
-- ---------------------------------------------------------------------
create or replace function public.setting_numeric(p_key text, p_default numeric) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select (value #>> '{}')::numeric from public.settings
                    where org_id = public.current_org_id() and key = p_key), p_default)
$$;

create or replace function public.assert_same_org(p_table regclass, p_id uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid;
begin
  if p_id is null then return; end if;
  execute format('select org_id from %s where id = $1', p_table) into v_org using p_id;
  if v_org is null or v_org <> public.current_org_id() then
    raise exception 'Enregistrement introuvable (%): %', p_table, p_id using errcode = 'P0002';
  end if;
end $$;

-- Règle de garantie applicable (la plus spécifique gagne)
create or replace function public.resolve_warranty_rule(p_variant_id uuid)
returns public.warranty_rules
language sql stable security definer set search_path = public as $$
  select r.* from public.warranty_rules r
  join public.product_variants v on v.id = p_variant_id
  join public.products p on p.id = v.product_id
  where r.org_id = v.org_id and r.is_active
    and (r.product_id is null or r.product_id = p.id)
    and (r.category_id is null or r.category_id in (p.category_id, p.subcategory_id))
    and (r.condition is null or r.condition = v.condition)
  order by (r.product_id is not null) desc,
           (r.category_id is not null and r.condition is not null) desc,
           (r.category_id is not null) desc,
           (r.condition is not null) desc,
           r.created_at
  limit 1
$$;

-- ---------------------------------------------------------------------
-- VENTE : création (POS, commande, WhatsApp, livraison, acompte, crédit)
-- p : {
--   customer_id?, channel?, with_delivery?, delivery_fee?, due_date?, notes?, order_id?,
--   items: [{variant_id, serial_number_id?, quantity?, unit_price?, discount?}],
--   payments: [{method, account_id, amount, external_reference?}]
-- }
-- ---------------------------------------------------------------------
create or replace function public.create_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org        uuid := public.current_org_id();
  v_store      uuid := public.current_store_id();
  v_sale_id    uuid := gen_random_uuid();
  v_ref        text;
  v_item       jsonb;
  v_pay        jsonb;
  v_var        record;
  v_serial     record;
  v_rule       public.warranty_rules;
  v_qty        int;
  v_list_price numeric;
  v_price      numeric;
  v_disc       numeric;
  v_cost       numeric;
  v_subtotal   numeric := 0;   -- au prix catalogue
  v_net        numeric := 0;   -- après remises
  v_cogs       numeric := 0;
  v_paid       numeric := 0;
  v_delivery   numeric := coalesce((p->>'delivery_fee')::numeric, 0);
  v_total      numeric;
  v_max_disc   numeric;
  v_customer   uuid := nullif(p->>'customer_id','')::uuid;
  v_item_id    uuid;
  v_months     int;
  v_wtype      text;
  v_wcond      text;
  v_lines      jsonb := '[]'::jsonb;
begin
  perform public.require_permission('sales.create');
  if v_org is null or v_store is null then raise exception 'Profil sans organisation ou boutique'; end if;
  if jsonb_array_length(coalesce(p->'items','[]')) = 0 then raise exception 'La vente ne contient aucun article'; end if;
  perform public.assert_same_org('public.customers', v_customer);

  -- 1. Contrôle et valorisation des lignes (avec verrous)
  for v_item in select * from jsonb_array_elements(p->'items') loop
    select v.*, pr.name as product_name, pr.is_serialized, pr.org_id as p_org
      into v_var
      from public.product_variants v join public.products pr on pr.id = v.product_id
     where v.id = (v_item->>'variant_id')::uuid and v.archived_at is null and pr.archived_at is null
       for update of v;
    if not found or v_var.org_id <> v_org then raise exception 'Produit introuvable : %', v_item->>'variant_id'; end if;

    v_qty := coalesce((v_item->>'quantity')::int, 1);
    if v_qty <= 0 then raise exception 'Quantité invalide'; end if;
    v_list_price := coalesce(v_var.promo_price, v_var.sale_price);
    v_price := coalesce((v_item->>'unit_price')::numeric, v_list_price);
    v_disc := coalesce((v_item->>'discount')::numeric, 0);
    if v_price < 0 or v_disc < 0 or v_disc > v_price * v_qty then raise exception 'Prix ou remise invalide'; end if;

    if v_var.is_serialized then
      if v_item->>'serial_number_id' is null or v_qty <> 1 then
        raise exception 'Le produit « % » exige la sélection d''un IMEI / numéro de série (quantité 1)', v_var.product_name;
      end if;
      select * into v_serial from public.serial_numbers
       where id = (v_item->>'serial_number_id')::uuid for update;
      if not found or v_serial.variant_id <> v_var.id or v_serial.org_id <> v_org then
        raise exception 'Appareil introuvable pour ce produit';
      end if;
      if v_serial.status <> 'available' then
        raise exception 'L''appareil % n''est pas disponible (statut : %)', coalesce(v_serial.imei1, v_serial.serial_number), v_serial.status;
      end if;
      v_cost := v_serial.unit_cost;
    else
      v_cost := v_var.cost_price;
    end if;

    v_subtotal := v_subtotal + v_list_price * v_qty;
    v_net      := v_net + v_price * v_qty - v_disc;
    v_cogs     := v_cogs + v_cost * v_qty;
    v_lines := v_lines || jsonb_build_object(
      'variant_id', v_var.id, 'serial_number_id', v_item->>'serial_number_id',
      'description', trim(concat_ws(' ', v_var.product_name, v_var.storage, v_var.color)),
      'quantity', v_qty, 'unit_price', v_price, 'discount', v_disc, 'unit_cost', v_cost,
      'is_serialized', v_var.is_serialized);
  end loop;

  -- 2. Remise autorisée (écart prix catalogue → prix net)
  v_max_disc := public.setting_numeric('sales.max_discount_percent', 0);
  if v_subtotal > 0 and (v_subtotal - v_net) / v_subtotal * 100 > v_max_disc
     and not public.has_permission('sales.discount.override') then
    raise exception 'Remise de % FCFA non autorisée (plafond : %%%). Seul le Directeur général peut accorder cette remise.',
      v_subtotal - v_net, v_max_disc using errcode = '42501';
  end if;

  v_total := v_net + v_delivery;

  -- 3. Paiements
  for v_pay in select * from jsonb_array_elements(coalesce(p->'payments','[]')) loop
    if (v_pay->>'amount')::numeric <= 0 then raise exception 'Montant de paiement invalide'; end if;
    v_paid := v_paid + (v_pay->>'amount')::numeric;
  end loop;
  if v_paid > v_total then raise exception 'Le montant encaissé (%) dépasse le total (%)', v_paid, v_total; end if;
  if v_paid < v_total then
    if v_customer is null then raise exception 'Une vente avec solde restant (acompte / crédit) exige un client identifié'; end if;
    if not public.has_permission('sales.credit') then
      raise exception 'Vente à crédit ou avec acompte non autorisée pour ce profil' using errcode = '42501';
    end if;
  end if;

  -- 4. Écritures
  v_ref := public.next_reference('VTE');
  insert into public.sales (id, org_id, store_id, reference, customer_id, channel, with_delivery, seller_id,
                            subtotal, discount_total, delivery_fee, total, cogs, due_date, order_id, notes)
  values (v_sale_id, v_org, v_store, v_ref, v_customer,
          coalesce(p->>'channel','store')::public.sales_channel, coalesce((p->>'with_delivery')::boolean, false),
          auth.uid(), v_subtotal, v_subtotal - v_net, v_delivery, v_total, v_cogs,
          nullif(p->>'due_date','')::date, nullif(p->>'order_id','')::uuid, p->>'notes');

  for v_item in select * from jsonb_array_elements(v_lines) loop
    insert into public.sale_items (sale_id, variant_id, serial_number_id, description, quantity, unit_price, discount, unit_cost)
    values (v_sale_id, (v_item->>'variant_id')::uuid, nullif(v_item->>'serial_number_id','')::uuid, v_item->>'description',
            (v_item->>'quantity')::int, (v_item->>'unit_price')::numeric, (v_item->>'discount')::numeric, (v_item->>'unit_cost')::numeric)
    returning id into v_item_id;

    insert into public.stock_movements (org_id, store_id, variant_id, serial_number_id, movement_type, quantity, unit_cost,
                                        reason, reference, source_table, source_id)
    values (v_org, v_store, (v_item->>'variant_id')::uuid, nullif(v_item->>'serial_number_id','')::uuid, 'sale_out',
            -(v_item->>'quantity')::int, (v_item->>'unit_cost')::numeric, 'Vente', v_ref, 'sales', v_sale_id);

    if v_item->>'serial_number_id' is not null then
      update public.serial_numbers set status = 'sold' where id = (v_item->>'serial_number_id')::uuid;
    end if;

    -- Garantie automatique
    v_rule := public.resolve_warranty_rule((v_item->>'variant_id')::uuid);
    select pr.warranty_months into v_months
      from public.product_variants v join public.products pr on pr.id = v.product_id
     where v.id = (v_item->>'variant_id')::uuid;
    v_wtype := coalesce(v_rule.warranty_type, 'shop');
    v_wcond := v_rule.conditions_text;
    v_months := coalesce(v_months, v_rule.duration_months, 0);
    if v_months > 0 then
      insert into public.warranties (org_id, number, sale_id, sale_item_id, variant_id, serial_number_id, customer_id, rule_id,
                                     warranty_type, purchased_at, starts_at, expires_at, conditions_text)
      values (v_org, public.next_reference('GAR'), v_sale_id, v_item_id, (v_item->>'variant_id')::uuid,
              nullif(v_item->>'serial_number_id','')::uuid, v_customer, v_rule.id, v_wtype,
              current_date, current_date, (current_date + make_interval(months => v_months))::date, v_wcond);
    end if;
  end loop;

  for v_pay in select * from jsonb_array_elements(coalesce(p->'payments','[]')) loop
    perform public.assert_same_org('public.financial_accounts', (v_pay->>'account_id')::uuid);
    insert into public.payments (org_id, direction, sale_id, method, account_id, amount, external_reference, note)
    values (v_org, 'in', v_sale_id, (v_pay->>'method')::public.payment_method, (v_pay->>'account_id')::uuid,
            (v_pay->>'amount')::numeric, v_pay->>'external_reference', 'Encaissement ' || v_ref);
  end loop;

  if (p->>'order_id') is not null then
    update public.orders set sale_id = v_sale_id where id = (p->>'order_id')::uuid and org_id = v_org;
  end if;

  perform public.log_audit('sale.create', 'sales', v_sale_id::text, null,
                           jsonb_build_object('reference', v_ref, 'total', v_total, 'paid', v_paid));
  return jsonb_build_object('sale_id', v_sale_id, 'reference', v_ref, 'total', v_total,
                            'amount_paid', v_paid, 'balance_due', v_total - v_paid, 'gross_margin', v_total - v_delivery - v_cogs);
end $$;

-- ---------------------------------------------------------------------
-- VENTE : encaissement complémentaire (acompte, échéance, crédit)
-- ---------------------------------------------------------------------
create or replace function public.add_sale_payment(p_sale_id uuid, p_method public.payment_method, p_account_id uuid,
                                                   p_amount numeric, p_external_reference text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_sale public.sales;
begin
  perform public.require_permission('payments.collect');
  select * into v_sale from public.sales where id = p_sale_id and org_id = public.current_org_id() for update;
  if not found then raise exception 'Vente introuvable'; end if;
  if v_sale.status <> 'confirmed' then raise exception 'Vente annulée'; end if;
  if p_amount <= 0 or p_amount > v_sale.balance_due then
    raise exception 'Montant invalide : reste à payer %', v_sale.balance_due;
  end if;
  perform public.assert_same_org('public.financial_accounts', p_account_id);
  insert into public.payments (org_id, direction, sale_id, method, account_id, amount, external_reference, note)
  values (v_sale.org_id, 'in', p_sale_id, p_method, p_account_id, p_amount, p_external_reference, 'Règlement ' || v_sale.reference);
  return jsonb_build_object('balance_due', v_sale.balance_due - p_amount);
end $$;

-- ---------------------------------------------------------------------
-- VENTE : annulation = opérations inverses documentées
-- ---------------------------------------------------------------------
create or replace function public.cancel_sale(p_sale_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sale public.sales;
  v_it   record;
  v_pay  record;
begin
  perform public.require_permission('sales.cancel');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Le motif d''annulation est obligatoire'; end if;
  select * into v_sale from public.sales where id = p_sale_id and org_id = public.current_org_id() for update;
  if not found then raise exception 'Vente introuvable'; end if;
  if v_sale.status = 'cancelled' then raise exception 'Vente déjà annulée'; end if;

  for v_it in select * from public.sale_items where sale_id = p_sale_id loop
    insert into public.stock_movements (org_id, store_id, variant_id, serial_number_id, movement_type, quantity, unit_cost,
                                        reason, reference, source_table, source_id)
    values (v_sale.org_id, v_sale.store_id, v_it.variant_id, v_it.serial_number_id, 'sale_cancel_in', v_it.quantity,
            v_it.unit_cost, 'Annulation : ' || p_reason, v_sale.reference, 'sales', p_sale_id);
    if v_it.serial_number_id is not null then
      update public.serial_numbers set status = 'available' where id = v_it.serial_number_id;
    end if;
  end loop;

  -- Remboursement : extourne de chaque paiement net sur son compte d'origine
  for v_pay in
    select account_id, method, sum(amount) as net from public.payments
     where sale_id = p_sale_id group by account_id, method having sum(amount) <> 0
  loop
    insert into public.payments (org_id, direction, sale_id, method, account_id, amount, note)
    values (v_sale.org_id, 'in', p_sale_id, v_pay.method, v_pay.account_id, -v_pay.net,
            'Remboursement annulation ' || v_sale.reference);
  end loop;

  update public.warranties set status = 'void', void_reason = 'Vente annulée' where sale_id = p_sale_id;
  update public.sales set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
                          cancellation_reason = p_reason
   where id = p_sale_id;

  perform public.log_audit('sale.cancel', 'sales', p_sale_id::text, to_jsonb(v_sale), jsonb_build_object('reason', p_reason));
  return jsonb_build_object('sale_id', p_sale_id, 'status', 'cancelled');
end $$;

-- ---------------------------------------------------------------------
-- STOCK : entrée hors commande (stock initial, achat direct…)
-- p_serials : [{imei1, imei2?, serial_number?, condition?, condition_notes?, unit_cost?}]
-- ---------------------------------------------------------------------
create or replace function public.stock_entry(p_variant_id uuid, p_quantity int, p_unit_cost numeric, p_reason text,
                                              p_serials jsonb default '[]', p_supplier_id uuid default null,
                                              p_opening boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org   uuid := public.current_org_id();
  v_store uuid := public.current_store_id();
  v_var   record;
  v_s     jsonb;
  v_sid   uuid;
  v_ref   text := public.next_reference('ENT');
begin
  perform public.require_permission('stock.entry');
  select v.*, pr.is_serialized into v_var from public.product_variants v join public.products pr on pr.id = v.product_id
   where v.id = p_variant_id and v.org_id = v_org;
  if not found then raise exception 'Produit introuvable'; end if;
  if p_quantity <= 0 then raise exception 'Quantité invalide'; end if;
  perform public.assert_same_org('public.suppliers', p_supplier_id);

  if v_var.is_serialized then
    if jsonb_array_length(coalesce(p_serials,'[]')) <> p_quantity then
      raise exception 'Produit sérialisé : % IMEI / n° de série attendus, % fournis', p_quantity, jsonb_array_length(coalesce(p_serials,'[]'));
    end if;
    for v_s in select * from jsonb_array_elements(p_serials) loop
      insert into public.serial_numbers (org_id, variant_id, store_id, imei1, imei2, serial_number, condition, condition_notes,
                                         unit_cost, supplier_id)
      values (v_org, p_variant_id, v_store, nullif(v_s->>'imei1',''), nullif(v_s->>'imei2',''), nullif(v_s->>'serial_number',''),
              coalesce((v_s->>'condition')::public.product_condition, v_var.condition), v_s->>'condition_notes',
              coalesce((v_s->>'unit_cost')::numeric, p_unit_cost), p_supplier_id)
      returning id into v_sid;
      insert into public.stock_movements (org_id, store_id, variant_id, serial_number_id, movement_type, quantity, unit_cost, reason, reference)
      values (v_org, v_store, p_variant_id, v_sid, case when p_opening then 'opening' else 'manual_in' end::public.stock_movement_type,
              1, coalesce((v_s->>'unit_cost')::numeric, p_unit_cost), p_reason, v_ref);
    end loop;
  else
    insert into public.stock_movements (org_id, store_id, variant_id, movement_type, quantity, unit_cost, reason, reference)
    values (v_org, v_store, p_variant_id, case when p_opening then 'opening' else 'manual_in' end::public.stock_movement_type,
            p_quantity, p_unit_cost, p_reason, v_ref);
  end if;
  return jsonb_build_object('reference', v_ref);
end $$;

-- ---------------------------------------------------------------------
-- STOCK : régularisation justifiée (+/-), produit endommagé
-- ---------------------------------------------------------------------
create or replace function public.adjust_stock(p_variant_id uuid, p_delta int, p_reason text,
                                               p_type text default 'adjustment', p_serial_number_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org   uuid := public.current_org_id();
  v_store uuid := public.current_store_id();
  v_type  public.stock_movement_type;
  v_ref   text := public.next_reference('REG');
  v_ser   boolean;
begin
  perform public.require_permission('stock.adjust');
  if coalesce(trim(p_reason),'') = '' then raise exception 'Justification obligatoire'; end if;
  if p_delta = 0 then raise exception 'Quantité nulle'; end if;
  select pr.is_serialized into v_ser from public.product_variants v join public.products pr on pr.id = v.product_id
   where v.id = p_variant_id and v.org_id = v_org;
  if not found then raise exception 'Produit introuvable'; end if;

  if p_type = 'damaged' then
    if p_delta > 0 then raise exception 'Un produit endommagé est une sortie (quantité négative)'; end if;
    v_type := 'damaged_out';
  elsif p_delta > 0 then v_type := 'adjustment_in';
  else v_type := 'adjustment_out';
  end if;

  if v_ser then
    if p_serial_number_id is null or abs(p_delta) <> 1 then
      raise exception 'Produit sérialisé : régularisation unitaire avec IMEI obligatoire';
    end if;
    update public.serial_numbers
       set status = case when p_delta > 0 then 'available' when p_type = 'damaged' then 'damaged' else 'returned' end::public.serial_status
     where id = p_serial_number_id and variant_id = p_variant_id;
  end if;

  insert into public.stock_movements (org_id, store_id, variant_id, serial_number_id, movement_type, quantity, reason, reference)
  values (v_org, v_store, p_variant_id, p_serial_number_id, v_type, p_delta, p_reason, v_ref);
  perform public.log_audit('stock.adjust', 'product_variants', p_variant_id::text, null,
                           jsonb_build_object('delta', p_delta, 'type', v_type, 'reason', p_reason, 'reference', v_ref));
  return jsonb_build_object('reference', v_ref);
end $$;

-- ---------------------------------------------------------------------
-- STOCK : réservation / libération
-- ---------------------------------------------------------------------
create or replace function public.reserve_stock(p_variant_id uuid, p_quantity int, p_customer_id uuid default null,
                                                p_serial_number_id uuid default null, p_expires_at timestamptz default null,
                                                p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org_id(); v_store uuid := public.current_store_id(); v_id uuid; v_avail int;
begin
  perform public.require_permission('stock.reserve');
  select on_hand - reserved into v_avail from public.stock_levels
   where store_id = v_store and variant_id = p_variant_id and org_id = v_org for update;
  if coalesce(v_avail,0) < p_quantity then raise exception 'Stock disponible insuffisant (%)', coalesce(v_avail,0); end if;
  update public.stock_levels set reserved = reserved + p_quantity where store_id = v_store and variant_id = p_variant_id;
  if p_serial_number_id is not null then
    update public.serial_numbers set status = 'reserved' where id = p_serial_number_id and status = 'available' and org_id = v_org;
    if not found then raise exception 'Appareil non disponible'; end if;
  end if;
  insert into public.stock_reservations (org_id, store_id, variant_id, serial_number_id, quantity, customer_id, expires_at, note)
  values (v_org, v_store, p_variant_id, p_serial_number_id, p_quantity, p_customer_id, p_expires_at, p_note)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.release_reservation(p_reservation_id uuid, p_converted boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v_r public.stock_reservations;
begin
  perform public.require_permission('stock.reserve');
  select * into v_r from public.stock_reservations where id = p_reservation_id and org_id = public.current_org_id() for update;
  if not found or v_r.status <> 'active' then raise exception 'Réservation introuvable ou close'; end if;
  update public.stock_levels set reserved = reserved - v_r.quantity where store_id = v_r.store_id and variant_id = v_r.variant_id;
  if v_r.serial_number_id is not null then
    update public.serial_numbers set status = 'available' where id = v_r.serial_number_id and status = 'reserved';
  end if;
  update public.stock_reservations set status = case when p_converted then 'converted' else 'released' end, closed_at = now()
   where id = p_reservation_id;
end $$;

-- ---------------------------------------------------------------------
-- STOCK : validation d'un inventaire physique
-- ---------------------------------------------------------------------
create or replace function public.validate_inventory(p_count_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_c public.inventory_counts; v_l record; v_n int := 0; v_on_hand int;
begin
  perform public.require_permission('stock.inventory');
  select * into v_c from public.inventory_counts where id = p_count_id and org_id = public.current_org_id() for update;
  if not found or v_c.status <> 'draft' then raise exception 'Inventaire introuvable ou déjà validé'; end if;
  for v_l in select * from public.inventory_count_lines where count_id = p_count_id loop
    select coalesce((select on_hand from public.stock_levels where store_id = v_c.store_id and variant_id = v_l.variant_id), 0)
      into v_on_hand;
    if v_l.counted_qty <> v_on_hand then
      insert into public.stock_movements (org_id, store_id, variant_id, movement_type, quantity, reason, reference, source_table, source_id)
      values (v_c.org_id, v_c.store_id, v_l.variant_id,
              case when v_l.counted_qty > v_on_hand then 'inventory_gain' else 'inventory_loss' end::public.stock_movement_type,
              v_l.counted_qty - v_on_hand, coalesce(v_l.note, 'Écart d''inventaire'), v_c.reference, 'inventory_counts', p_count_id);
      v_n := v_n + 1;
    end if;
  end loop;
  update public.inventory_counts set status = 'validated', validated_by = auth.uid(), validated_at = now() where id = p_count_id;
  perform public.log_audit('stock.inventory.validate', 'inventory_counts', p_count_id::text, null, jsonb_build_object('adjusted_lines', v_n));
  return jsonb_build_object('adjusted_lines', v_n);
end $$;

-- ---------------------------------------------------------------------
-- STOCK : transfert entre boutiques (prêt pour le multisite)
-- ---------------------------------------------------------------------
create or replace function public.transfer_stock(p_variant_id uuid, p_to_store uuid, p_quantity int, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v_from uuid := public.current_store_id(); v_ref text := public.next_reference('TRF');
begin
  perform public.require_permission('stock.transfer');
  perform public.assert_same_org('public.stores', p_to_store);
  if p_to_store = v_from then raise exception 'Boutique de destination identique'; end if;
  if exists (select 1 from public.products pr join public.product_variants v on v.product_id = pr.id
              where v.id = p_variant_id and pr.is_serialized) then
    raise exception 'Transfert d''appareils sérialisés : à faire appareil par appareil (phase multisite)';
  end if;
  insert into public.stock_movements (org_id, store_id, variant_id, movement_type, quantity, reason, reference)
  values (v_org, v_from, p_variant_id, 'transfer_out', -p_quantity, p_note, v_ref),
         (v_org, p_to_store, p_variant_id, 'transfer_in', p_quantity, p_note, v_ref);
  return jsonb_build_object('reference', v_ref);
end $$;

-- ---------------------------------------------------------------------
-- ACHATS : réception partielle ou totale avec coût de revient réel
-- p_lines : [{purchase_item_id, quantity, serials?: [{imei1, imei2?, serial_number?, condition?}]}]
-- Les frais (transport + autres) sont répartis au prorata de la valeur.
-- ---------------------------------------------------------------------
create or replace function public.receive_purchase(p_purchase_id uuid, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_p     public.purchases;
  v_l     jsonb;
  v_it    record;
  v_qty   int;
  v_ratio numeric;
  v_landed numeric;
  v_s     jsonb;
  v_sid   uuid;
begin
  perform public.require_permission('purchases.receive');
  select * into v_p from public.purchases where id = p_purchase_id and org_id = public.current_org_id() for update;
  if not found then raise exception 'Achat introuvable'; end if;
  if v_p.status in ('received','cancelled') then raise exception 'Achat déjà clôturé (%)', v_p.status; end if;
  v_ratio := case when v_p.subtotal > 0 then (v_p.shipping_fees + v_p.other_fees) / v_p.subtotal else 0 end;

  for v_l in select * from jsonb_array_elements(p_lines) loop
    select pi.*, pr.is_serialized, v.condition as v_condition
      into v_it from public.purchase_items pi
      join public.product_variants v on v.id = pi.variant_id join public.products pr on pr.id = v.product_id
     where pi.id = (v_l->>'purchase_item_id')::uuid and pi.purchase_id = p_purchase_id for update of pi;
    if not found then raise exception 'Ligne d''achat introuvable'; end if;
    v_qty := (v_l->>'quantity')::int;
    if v_qty <= 0 or v_it.qty_received + v_qty > v_it.qty_ordered then
      raise exception 'Quantité reçue invalide (commandé %, déjà reçu %)', v_it.qty_ordered, v_it.qty_received;
    end if;
    v_landed := round(v_it.unit_cost * (1 + v_ratio));

    if v_it.is_serialized then
      if jsonb_array_length(coalesce(v_l->'serials','[]')) <> v_qty then
        raise exception 'Produit sérialisé : % IMEI / n° de série attendus', v_qty;
      end if;
      for v_s in select * from jsonb_array_elements(v_l->'serials') loop
        insert into public.serial_numbers (org_id, variant_id, store_id, imei1, imei2, serial_number, condition, unit_cost,
                                           supplier_id, purchase_item_id)
        values (v_p.org_id, v_it.variant_id, v_p.store_id, nullif(v_s->>'imei1',''), nullif(v_s->>'imei2',''),
                nullif(v_s->>'serial_number',''), coalesce((v_s->>'condition')::public.product_condition, v_it.v_condition),
                v_landed, v_p.supplier_id, v_it.id)
        returning id into v_sid;
        insert into public.stock_movements (org_id, store_id, variant_id, serial_number_id, movement_type, quantity, unit_cost,
                                            reason, reference, source_table, source_id)
        values (v_p.org_id, v_p.store_id, v_it.variant_id, v_sid, 'purchase_in', 1, v_landed, 'Réception fournisseur',
                v_p.reference, 'purchases', v_p.id);
      end loop;
    else
      insert into public.stock_movements (org_id, store_id, variant_id, movement_type, quantity, unit_cost, reason, reference,
                                          source_table, source_id)
      values (v_p.org_id, v_p.store_id, v_it.variant_id, 'purchase_in', v_qty, v_landed, 'Réception fournisseur',
              v_p.reference, 'purchases', v_p.id);
    end if;
    update public.purchase_items set qty_received = qty_received + v_qty, landed_unit_cost = v_landed where id = v_it.id;
  end loop;

  update public.purchases set status = case
           when not exists (select 1 from public.purchase_items where purchase_id = p_purchase_id and qty_received < qty_ordered)
           then 'received' else 'partially_received' end
   where id = p_purchase_id;
  return (select jsonb_build_object('status', status) from public.purchases where id = p_purchase_id);
end $$;

create or replace function public.pay_supplier(p_purchase_id uuid, p_method public.payment_method, p_account_id uuid,
                                               p_amount numeric, p_external_reference text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_p public.purchases;
begin
  perform public.require_permission('purchases.pay');
  select * into v_p from public.purchases where id = p_purchase_id and org_id = public.current_org_id() for update;
  if not found then raise exception 'Achat introuvable'; end if;
  if p_amount <= 0 or p_amount > v_p.balance_due then raise exception 'Montant invalide : reste dû %', v_p.balance_due; end if;
  perform public.assert_same_org('public.financial_accounts', p_account_id);
  insert into public.payments (org_id, direction, purchase_id, method, account_id, amount, external_reference, note)
  values (v_p.org_id, 'out', p_purchase_id, p_method, p_account_id, p_amount, p_external_reference, 'Paiement ' || v_p.reference);
  return jsonb_build_object('balance_due', v_p.balance_due - p_amount);
end $$;

-- ---------------------------------------------------------------------
-- FINANCES : dépenses, autres revenus, virements internes, solde initial
-- ---------------------------------------------------------------------
create or replace function public.record_expense(p_category_id uuid, p_description text, p_amount numeric,
                                                 p_method public.payment_method, p_account_id uuid,
                                                 p_expense_date date default current_date, p_receipt_url text default null,
                                                 p_supplier_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v_id uuid; v_ref text := public.next_reference('DEP');
begin
  perform public.require_permission('finance.expenses.create');
  perform public.assert_same_org('public.expense_categories', p_category_id);
  perform public.assert_same_org('public.financial_accounts', p_account_id);
  insert into public.expenses (org_id, store_id, reference, category_id, description, amount, expense_date, method, account_id,
                               supplier_id, receipt_url)
  values (v_org, public.current_store_id(), v_ref, p_category_id, p_description, p_amount, p_expense_date, p_method, p_account_id,
          p_supplier_id, p_receipt_url)
  returning id into v_id;
  insert into public.account_transactions (org_id, account_id, kind, amount, occurred_at, description, reference, source_table, source_id)
  values (v_org, p_account_id, 'expense', -p_amount, p_expense_date::timestamptz, p_description, v_ref, 'expenses', v_id);
  return jsonb_build_object('expense_id', v_id, 'reference', v_ref);
end $$;

create or replace function public.cancel_expense(p_expense_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_e public.expenses;
begin
  perform public.require_permission('finance.expenses.cancel');
  if coalesce(trim(p_reason),'') = '' then raise exception 'Motif obligatoire'; end if;
  select * into v_e from public.expenses where id = p_expense_id and org_id = public.current_org_id() for update;
  if not found or v_e.status <> 'recorded' then raise exception 'Dépense introuvable ou déjà annulée'; end if;
  insert into public.account_transactions (org_id, account_id, kind, amount, description, reference, source_table, source_id)
  values (v_e.org_id, v_e.account_id, 'expense_reversal', v_e.amount, 'Annulation : ' || p_reason, v_e.reference, 'expenses', v_e.id);
  update public.expenses set status = 'cancelled', cancelled_at = now(), cancellation_reason = p_reason where id = p_expense_id;
end $$;

create or replace function public.record_other_income(p_label text, p_amount numeric, p_account_id uuid,
                                                      p_received_at timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v_id uuid; v_ref text := public.next_reference('REV');
begin
  perform public.require_permission('finance.treasury.manage');
  perform public.assert_same_org('public.financial_accounts', p_account_id);
  insert into public.other_incomes (org_id, reference, label, amount, received_at, account_id)
  values (v_org, v_ref, p_label, p_amount, p_received_at, p_account_id) returning id into v_id;
  insert into public.account_transactions (org_id, account_id, kind, amount, occurred_at, description, reference, source_table, source_id)
  values (v_org, p_account_id, 'other_income', p_amount, p_received_at, p_label, v_ref, 'other_incomes', v_id);
  return jsonb_build_object('reference', v_ref);
end $$;

-- Virement interne : ni revenu ni dépense
create or replace function public.transfer_funds(p_from uuid, p_to uuid, p_amount numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v_g uuid := gen_random_uuid(); v_ref text := public.next_reference('VIR'); v_bal numeric;
begin
  perform public.require_permission('finance.treasury.manage');
  perform public.assert_same_org('public.financial_accounts', p_from);
  perform public.assert_same_org('public.financial_accounts', p_to);
  if p_from = p_to or p_amount <= 0 then raise exception 'Virement invalide'; end if;
  perform 1 from public.financial_accounts where id = p_from for update;
  select coalesce(sum(amount),0) into v_bal from public.account_transactions where account_id = p_from;
  if v_bal < p_amount then raise exception 'Solde insuffisant (%)', v_bal; end if;
  insert into public.account_transactions (org_id, account_id, kind, amount, description, reference, transfer_group)
  values (v_org, p_from, 'transfer_out', -p_amount, p_note, v_ref, v_g),
         (v_org, p_to,   'transfer_in',   p_amount, p_note, v_ref, v_g);
  return jsonb_build_object('reference', v_ref);
end $$;

create or replace function public.set_opening_balance(p_account_id uuid, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_permission('finance.treasury.manage');
  perform public.assert_same_org('public.financial_accounts', p_account_id);
  if exists (select 1 from public.account_transactions where account_id = p_account_id) then
    raise exception 'Le compte a déjà des mouvements : utilisez une régularisation';
  end if;
  insert into public.account_transactions (org_id, account_id, kind, amount, description)
  values (public.current_org_id(), p_account_id, 'opening', p_amount, 'Solde d''ouverture');
end $$;

-- ---------------------------------------------------------------------
-- SAV : recherche rapide par IMEI / n° de série / téléphone client
-- ---------------------------------------------------------------------
create or replace function public.search_device(p_query text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) from (
    select s.id as serial_number_id, s.imei1, s.imei2, s.serial_number, s.status,
           pr.name as product_name, v.storage, v.color, v.condition,
           c.id as customer_id, trim(concat_ws(' ', c.first_name, c.last_name)) as customer_name, c.phone as customer_phone,
           sa.reference as sale_reference, sa.sold_at,
           w.number as warranty_number, w.expires_at as warranty_expires_at,
           case when w.status = 'active' and w.expires_at < current_date then 'expired' else w.status end as warranty_status
    from public.serial_numbers s
    join public.product_variants v on v.id = s.variant_id
    join public.products pr on pr.id = v.product_id
    left join public.sale_items si on si.serial_number_id = s.id
    left join public.sales sa on sa.id = si.sale_id and sa.status = 'confirmed'
    left join public.customers c on c.id = sa.customer_id
    left join public.warranties w on w.sale_item_id = si.id
    where s.org_id = public.current_org_id()
      and public.has_permission('warranties.view')
      and (s.imei1 = p_query or s.imei2 = p_query or s.serial_number ilike p_query
           or c.phone = p_query or c.phone_alt = p_query)
    order by sa.sold_at desc nulls last
    limit 50
  ) x
$$;

-- ---------------------------------------------------------------------
-- TABLEAU DE BORD : indicateurs sur une période
-- CA (date de vente) ≠ encaissements (date de paiement) ≠ trésorerie.
-- ---------------------------------------------------------------------
create or replace function public.dashboard_summary(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v jsonb; v_fin boolean := public.has_permission('finance.view');
begin
  perform public.require_permission('dashboard.view');
  with s as (
    select * from public.sales where org_id = v_org and status = 'confirmed' and sold_at >= p_from and sold_at < p_to
  ), stock as (
    select coalesce(sum(stock_value),0) as value, count(*) filter (where available > 0) as available_products,
           count(*) filter (where stock_status = 'low') as low, count(*) filter (where stock_status = 'out') as out_of_stock
    from public.v_variant_stock where org_id = v_org
  )
  select jsonb_build_object(
    'revenue',          (select coalesce(sum(total),0) from s),
    'sales_count',      (select count(*) from s),
    'gross_margin',     case when v_fin then (select coalesce(sum(gross_margin),0) from s) end,
    'cogs',             case when v_fin then (select coalesce(sum(cogs),0) from s) end,
    'collected',        case when v_fin then (select coalesce(sum(amount),0) from public.payments
                          where org_id = v_org and direction = 'in' and paid_at >= p_from and paid_at < p_to) end,
    'expenses',         case when v_fin then (select coalesce(sum(e.amount),0) from public.expenses e
                          join public.expense_categories ec on ec.id = e.category_id
                          where e.org_id = v_org and e.status = 'recorded' and not ec.is_cogs
                            and e.expense_date >= p_from::date and e.expense_date < p_to::date) end,
    'stock_value',      case when v_fin then (select value from stock) end,
    'available_products', (select available_products from stock),
    'low_stock',        (select low from stock),
    'out_of_stock',     (select out_of_stock from stock),
    'receivables',      case when v_fin then (select coalesce(sum(balance_due),0) from public.sales
                          where org_id = v_org and status = 'confirmed' and balance_due > 0) end,
    'payables',         case when v_fin then (select coalesce(sum(balance_due),0) from public.purchases
                          where org_id = v_org and status <> 'cancelled' and balance_due > 0) end,
    'cash_available',   case when v_fin then (select coalesce(sum(balance),0) from public.v_account_balances where org_id = v_org) end,
    'by_category', (select coalesce(jsonb_agg(x order by x.revenue desc), '[]') from (
        select c.name as category, sum(si.line_total) as revenue, sum(si.quantity) as units
        from s join public.sale_items si on si.sale_id = s.id
        join public.product_variants pv on pv.id = si.variant_id join public.products pr on pr.id = pv.product_id
        join public.categories c on c.id = pr.category_id group by c.name) x),
    'by_payment_method', (select coalesce(jsonb_agg(x), '[]') from (
        select method, sum(amount) as amount from public.payments
        where org_id = v_org and direction = 'in' and paid_at >= p_from and paid_at < p_to group by method) x),
    'daily', (select coalesce(jsonb_agg(x order by x.day), '[]') from (
        select date_trunc('day', sold_at)::date as day, sum(total) as revenue,
               case when v_fin then sum(gross_margin) end as margin, count(*) as sales
        from s group by 1) x)
  ) into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- ÉQUIPE : commissions des vendeurs
-- Décision DG : commission = taux du vendeur × marge des ARTICLES vendus
-- (prix net de remise − coût réel), hors frais de livraison.
-- Une ligne vendue à perte diminue la commission. Ventes annulées exclues.
-- ---------------------------------------------------------------------
create or replace function public.commission_report(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v jsonb;
begin
  perform public.require_permission('employees.manage');
  select coalesce(jsonb_agg(x order by x.commission desc), '[]'::jsonb) into v from (
    select e.id as employee_id, e.full_name, e.commission_rate,
           count(distinct s.id) as sales_count,
           coalesce(sum(si.line_total), 0) as revenue,
           coalesce(sum(si.line_total - si.line_cost), 0) as items_margin,
           round(coalesce(sum(si.line_total - si.line_cost), 0) * e.commission_rate / 100) as commission
    from public.employees e
    left join public.sales s on s.seller_id = e.profile_id and s.org_id = v_org and s.status = 'confirmed'
                            and s.sold_at >= p_from and s.sold_at < p_to
    left join public.sale_items si on si.sale_id = s.id
    where e.org_id = v_org and e.profile_id is not null
    group by e.id
  ) x;
  return v;
end $$;
