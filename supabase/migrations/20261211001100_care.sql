-- =====================================================================
-- IDEBA OS — Phase 4 : IDEBA CARE
--   Dossiers SAV (dépôt → diagnostic → réparation → restitution),
--   prise en charge sous garantie, encaissement des réparations,
--   historique complet d'un appareil (IMEI).
--
-- Règles :
--   * un dossier ne s'écrit qu'au travers des fonctions ci-dessous
--     (aucune écriture directe depuis le client) ;
--   * la garantie est déterminée automatiquement à partir de l'IMEI ;
--     l'exclure (casse, oxydation…) exige un motif, l'accorder hors
--     garantie est un geste commercial réservé au directeur ;
--   * une intervention sous garantie n'est jamais facturée ;
--   * un appareil n'est restitué que réglé intégralement : le montant
--     entre en trésorerie (autre revenu « SAV ») ;
--   * un dossier restitué est clos et ne peut plus changer.
-- =====================================================================

alter table public.service_tickets
  add column contact_name       text,
  add column contact_phone      text,
  add column accessories        text,
  add column device_condition   text,
  add column estimate           numeric(14,0) not null default 0 check (estimate >= 0),
  add column warranty_note      text,
  add column amount_paid        numeric(14,0) not null default 0,
  add column payment_method     public.payment_method,
  add column income_id          uuid references public.other_incomes(id),
  add column serial_prev_status public.serial_status;
alter table public.service_tickets add constraint service_tickets_amounts_chk check (cost >= 0 and price_charged >= 0 and amount_paid >= 0);
alter table public.service_tickets add constraint service_tickets_warranty_free_chk check (not under_warranty or price_charged = 0);
create index service_tickets_org_idx on public.service_tickets (org_id, status, received_at desc);
create index service_tickets_serial_idx on public.service_tickets (serial_number_id);

create trigger service_ticket_events_immutable before update or delete on public.service_ticket_events
  for each row execute function public.tg_forbid_mutation();

-- Écritures uniquement via les fonctions métier
drop policy if exists service_tickets_insert on public.service_tickets;
drop policy if exists service_tickets_update on public.service_tickets;
drop policy if exists service_ticket_events_insert on public.service_ticket_events;
revoke insert, update, delete on public.service_tickets, public.service_ticket_events from authenticated;

-- Montant lisible dans le journal du dossier : 85000 → « 85 000 FCFA »
create or replace function public.fcfa(p numeric) returns text language sql immutable as $$
  select replace(to_char(p, 'FM999G999G999G990'), ',', ' ') || ' FCFA'
$$;

-- ---------------------------------------------------------------------
-- Garantie valide d'un appareil à une date
-- ---------------------------------------------------------------------
create or replace function public.active_warranty(p_serial_id uuid) returns public.warranties
language sql stable security definer set search_path = public as $$
  select w.* from public.warranties w
  where w.serial_number_id = p_serial_id and w.status in ('active', 'claimed') and w.expires_at >= current_date
  order by w.expires_at desc limit 1
$$;
revoke execute on function public.active_warranty(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Dépôt d'un appareil
-- p : { ticket_type, serial_number_id | device_description, customer_id,
--       contact_name, contact_phone, issue, accessories, device_condition,
--       estimate, assigned_to }
-- ---------------------------------------------------------------------
create or replace function public.create_service_ticket(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org_id();
  v_serial public.serial_numbers; v_w public.warranties; v_cust public.customers;
  v_type text := coalesce(nullif(p->>'ticket_type', ''), 'repair');
  v_customer uuid := nullif(p->>'customer_id', '')::uuid;
  v_name text := nullif(trim(p->>'contact_name'), '');
  v_phone text := nullif(trim(p->>'contact_phone'), '');
  v_desc text := nullif(trim(p->>'device_description'), '');
  v_id uuid; v_ref text;
begin
  perform public.require_permission('service.manage');
  if coalesce(trim(p->>'issue'), '') = '' then raise exception 'Décrivez la panne ou le motif du dépôt'; end if;
  if v_type not in ('repair', 'return', 'complaint', 'exchange') then raise exception 'Type de dossier inconnu'; end if;
  if coalesce((p->>'estimate')::numeric, 0) < 0 then raise exception 'Devis invalide'; end if;

  if nullif(p->>'serial_number_id', '') is not null then
    select * into v_serial from public.serial_numbers where id = (p->>'serial_number_id')::uuid and org_id = v_org for update;
    if not found then raise exception 'Appareil introuvable'; end if;
    if v_serial.status = 'in_service' then raise exception 'Cet appareil a déjà un dossier SAV en cours'; end if;
    if v_serial.status <> 'sold' then raise exception 'Cet appareil n''a pas été vendu à un client : il relève du stock, pas du SAV'; end if;
    v_w := public.active_warranty(v_serial.id);
    if v_customer is null then
      select sa.customer_id into v_customer from public.sale_items si join public.sales sa on sa.id = si.sale_id
      where si.serial_number_id = v_serial.id and sa.status = 'confirmed' order by sa.sold_at desc limit 1;
    end if;
  elsif v_desc is null then
    raise exception 'Indiquez l''IMEI d''un appareil vendu par la boutique ou décrivez l''appareil';
  end if;

  if v_customer is not null then
    select * into v_cust from public.customers where id = v_customer and org_id = v_org;
    if not found then raise exception 'Client introuvable'; end if;
    v_name := coalesce(v_name, trim(concat_ws(' ', v_cust.first_name, v_cust.last_name)));
    v_phone := coalesce(v_phone, v_cust.phone);
  end if;
  if v_name is null or v_phone is null then raise exception 'Nom et téléphone du déposant obligatoires'; end if;
  if nullif(p->>'assigned_to', '') is not null then
    perform 1 from public.profiles where id = (p->>'assigned_to')::uuid and org_id = v_org;
    if not found then raise exception 'Technicien introuvable'; end if;
  end if;

  v_ref := public.next_reference('SAV');
  insert into public.service_tickets (org_id, store_id, reference, ticket_type, customer_id, warranty_id, serial_number_id,
    device_description, issue, under_warranty, contact_name, contact_phone, accessories, device_condition, estimate,
    assigned_to, serial_prev_status)
  values (v_org, public.current_store_id(), v_ref, v_type, v_customer, v_w.id, v_serial.id, v_desc, trim(p->>'issue'),
    v_w.id is not null, v_name, v_phone, nullif(trim(p->>'accessories'), ''), nullif(trim(p->>'device_condition'), ''),
    case when v_w.id is not null then 0 else coalesce((p->>'estimate')::numeric, 0) end,
    nullif(p->>'assigned_to', '')::uuid, v_serial.status)
  returning id into v_id;

  if v_serial.id is not null then
    update public.serial_numbers set status = 'in_service' where id = v_serial.id;
  end if;
  insert into public.service_ticket_events (ticket_id, status, note)
  values (v_id, 'received', case when v_w.id is not null then 'Sous garantie ' || v_w.number || ' (jusqu''au ' || to_char(v_w.expires_at, 'DD/MM/YYYY') || ')'
                               else 'Hors garantie' end);
  return jsonb_build_object('ticket_id', v_id, 'reference', v_ref, 'under_warranty', v_w.id is not null);
end $$;

-- ---------------------------------------------------------------------
-- Avancement d'un dossier
-- p : { status, note, diagnosis, work_done, cost, price_charged,
--       assigned_to, under_warranty, warranty_note }
-- ---------------------------------------------------------------------
create or replace function public.update_service_ticket(p_ticket_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t public.service_tickets; v_old jsonb;
  v_status text := nullif(p->>'status', '');
  v_note text := nullif(trim(p->>'note'), '');
  v_uw boolean; v_price numeric; v_w public.warranties;
  v_allowed text[];
begin
  perform public.require_permission('service.manage');
  select * into t from public.service_tickets where id = p_ticket_id and org_id = public.current_org_id() for update;
  if not found then raise exception 'Dossier SAV introuvable'; end if;
  if t.status in ('returned', 'closed') then raise exception 'Dossier clos : l''appareil a été restitué'; end if;
  v_old := to_jsonb(t);

  -- Transitions autorisées (la restitution passe par deliver_service_ticket)
  if v_status is not null and v_status <> t.status then
    v_allowed := case t.status
      when 'received'      then array['diagnosing', 'rejected']
      when 'diagnosing'    then array['waiting_parts', 'in_repair', 'ready', 'rejected']
      when 'waiting_parts' then array['in_repair', 'rejected']
      when 'in_repair'     then array['waiting_parts', 'ready']
      when 'ready'         then array['in_repair']
      when 'rejected'      then array['diagnosing']
      else array[]::text[] end;
    if v_status = 'returned' then raise exception 'Utilisez « Restituer l''appareil » pour clore le dossier'; end if;
    if not v_status = any (v_allowed) then
      raise exception 'Étape impossible : « % » → « % »', t.status, v_status;
    end if;
    if v_status = 'rejected' and v_note is null then raise exception 'Motif obligatoire pour refuser la prise en charge'; end if;
  end if;

  -- Garantie
  v_uw := coalesce((p->>'under_warranty')::boolean, t.under_warranty);
  if v_uw <> t.under_warranty then
    if coalesce(trim(p->>'warranty_note'), '') = '' then
      raise exception 'Motif obligatoire pour modifier la prise en charge sous garantie';
    end if;
    if v_uw then
      if t.serial_number_id is not null then v_w := public.active_warranty(t.serial_number_id); end if;
      if v_w.id is null and not public.has_permission('sales.discount.override') then
        raise exception 'Garantie expirée ou inexistante : seul le directeur peut accorder une prise en charge gratuite';
      end if;
    end if;
  end if;

  v_price := case when v_uw then 0 else coalesce((p->>'price_charged')::numeric, t.price_charged) end;
  if v_uw and coalesce((p->>'price_charged')::numeric, 0) > 0 then
    raise exception 'Intervention sous garantie : aucun montant ne peut être facturé au client';
  end if;
  if v_price < 0 or coalesce((p->>'cost')::numeric, t.cost) < 0 then raise exception 'Montant invalide'; end if;
  if nullif(p->>'assigned_to', '') is not null then
    perform 1 from public.profiles where id = (p->>'assigned_to')::uuid and org_id = t.org_id;
    if not found then raise exception 'Technicien introuvable'; end if;
  end if;

  update public.service_tickets set
    status         = coalesce(v_status, status),
    diagnosis      = coalesce(nullif(trim(p->>'diagnosis'), ''), diagnosis),
    work_done      = coalesce(nullif(trim(p->>'work_done'), ''), work_done),
    cost           = coalesce((p->>'cost')::numeric, cost),
    price_charged  = v_price,
    under_warranty = v_uw,
    warranty_id    = case when v_uw then coalesce(v_w.id, warranty_id) else warranty_id end,
    warranty_note  = coalesce(nullif(trim(p->>'warranty_note'), ''), warranty_note),
    assigned_to    = case when p ? 'assigned_to' then nullif(p->>'assigned_to', '')::uuid else assigned_to end
  where id = t.id returning * into t;

  insert into public.service_ticket_events (ticket_id, status, note)
  values (t.id, t.status, concat_ws(' — ',
    case when v_uw <> (v_old->>'under_warranty')::boolean
         then (case when v_uw then 'Prise en charge sous garantie : ' else 'Hors garantie : ' end) || trim(p->>'warranty_note') end,
    case when t.price_charged <> (v_old->>'price_charged')::numeric then 'Montant à facturer : ' || public.fcfa(t.price_charged) end,
    v_note));
  return jsonb_build_object('status', t.status, 'under_warranty', t.under_warranty, 'price_charged', t.price_charged);
end $$;

-- ---------------------------------------------------------------------
-- Restitution au client (dossier « prêt » ou « refusé ») et encaissement
-- ---------------------------------------------------------------------
create or replace function public.deliver_service_ticket(p_ticket_id uuid, p_method public.payment_method default null,
                                                         p_account_id uuid default null, p_amount numeric default 0,
                                                         p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.service_tickets; v_ref text; v_income uuid; v_label text;
begin
  perform public.require_permission('service.manage');
  select * into t from public.service_tickets where id = p_ticket_id and org_id = public.current_org_id() for update;
  if not found then raise exception 'Dossier SAV introuvable'; end if;
  if t.status not in ('ready', 'rejected') then
    raise exception 'L''appareil ne peut être restitué que lorsqu''il est prêt (ou si la prise en charge est refusée)';
  end if;
  if coalesce(p_amount, 0) <> t.price_charged then
    raise exception 'Montant à encaisser : % (aucun crédit sur le SAV)', public.fcfa(t.price_charged);
  end if;

  if t.price_charged > 0 then
    perform public.require_permission('payments.collect');
    if p_method is null or p_account_id is null then raise exception 'Choisissez le moyen de paiement et le compte'; end if;
    perform public.assert_same_org('public.financial_accounts', p_account_id);
    v_ref := public.next_reference('REV');
    v_label := 'SAV ' || t.reference || ' — ' || coalesce(t.device_description,
      (select pr.name from public.serial_numbers s join public.product_variants v on v.id = s.variant_id
       join public.products pr on pr.id = v.product_id where s.id = t.serial_number_id), 'réparation');
    insert into public.other_incomes (org_id, reference, label, amount, account_id)
    values (t.org_id, v_ref, v_label, t.price_charged, p_account_id) returning id into v_income;
    insert into public.account_transactions (org_id, account_id, kind, amount, description, reference, source_table, source_id)
    values (t.org_id, p_account_id, 'other_income', t.price_charged, v_label, v_ref, 'service_tickets', t.id);
  end if;

  update public.service_tickets set status = 'returned', returned_at = now(), amount_paid = t.price_charged,
    payment_method = case when t.price_charged > 0 then p_method end, income_id = v_income
  where id = t.id;
  if t.serial_number_id is not null then
    update public.serial_numbers set status = coalesce(t.serial_prev_status, 'sold') where id = t.serial_number_id and status = 'in_service';
  end if;
  insert into public.service_ticket_events (ticket_id, status, note)
  values (t.id, 'returned', concat_ws(' — ', 'Appareil restitué au client',
    case when t.price_charged > 0 then 'Encaissé ' || public.fcfa(t.price_charged) || ' (' || v_ref || ')' end, nullif(trim(p_note), '')));
  return jsonb_build_object('reference', t.reference, 'income_reference', v_ref);
end $$;

-- ---------------------------------------------------------------------
-- Lecture
-- ---------------------------------------------------------------------
create or replace function public.service_ticket_json(t public.service_tickets) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(t) - 'cost' - 'serial_prev_status' - 'income_id' || jsonb_build_object(
    'cost', case when public.has_permission('finance.view') or public.has_permission('service.manage') then t.cost end,
    'imei', s.imei1, 'serial_number', s.serial_number,
    'device_name', coalesce(t.device_description, concat_ws(' ', pr.name, v.storage, v.color)),
    'warranty_number', w.number, 'warranty_expires_at', w.expires_at,
    'sale_reference', (select sa.reference from public.sale_items si join public.sales sa on sa.id = si.sale_id
                       where si.serial_number_id = t.serial_number_id and sa.status = 'confirmed' order by sa.sold_at desc limit 1),
    'assigned_to_name', (select full_name from public.profiles where id = t.assigned_to),
    'created_by_name', (select full_name from public.profiles where id = t.created_by))
  from (select 1) one
  left join public.serial_numbers s on s.id = t.serial_number_id
  left join public.product_variants v on v.id = s.variant_id
  left join public.products pr on pr.id = v.product_id
  left join public.warranties w on w.id = t.warranty_id
$$;
revoke execute on function public.service_ticket_json(public.service_tickets) from public, anon, authenticated;

create or replace function public.list_service_tickets() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_permission('service.view');
  return coalesce((select jsonb_agg(public.service_ticket_json(t) order by t.received_at desc)
                   from public.service_tickets t where t.org_id = public.current_org_id()), '[]'::jsonb);
end $$;

create or replace function public.get_service_ticket(p_ticket_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t public.service_tickets;
begin
  perform public.require_permission('service.view');
  select * into t from public.service_tickets where id = p_ticket_id and org_id = public.current_org_id();
  if not found then raise exception 'Dossier SAV introuvable'; end if;
  return public.service_ticket_json(t) || jsonb_build_object('events',
    (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'note', e.note, 'created_at', e.created_at,
                                                  'created_by_name', p.full_name) order by e.id), '[]'::jsonb)
     from public.service_ticket_events e left join public.profiles p on p.id = e.created_by where e.ticket_id = t.id));
end $$;

-- ---------------------------------------------------------------------
-- Historique d'un appareil : entrée en stock, vente, garantie, SAV…
-- ---------------------------------------------------------------------
create or replace function public.device_history(p_serial_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); s public.serial_numbers; v_events jsonb; v_head jsonb;
begin
  perform public.require_permission('warranties.view');
  select * into s from public.serial_numbers where id = p_serial_id and org_id = v_org;
  if not found then raise exception 'Appareil introuvable'; end if;

  select jsonb_build_object('serial_number_id', s.id, 'imei1', s.imei1, 'imei2', s.imei2, 'serial_number', s.serial_number,
           'status', s.status, 'condition', s.condition, 'received_at', s.received_at,
           'product_name', pr.name, 'storage', v.storage, 'color', v.color,
           'supplier_name', (select name from public.suppliers where id = s.supplier_id))
  into v_head
  from public.product_variants v join public.products pr on pr.id = v.product_id where v.id = s.variant_id;

  select coalesce(jsonb_agg(e order by e->>'at', e->>'order'), '[]'::jsonb) into v_events from (
    -- Mouvements de stock (réception, vente, annulation, retour…)
    select jsonb_build_object('at', m.occurred_at, 'order', '1', 'kind', 'stock', 'type', m.movement_type,
             'reference', m.reference, 'detail', m.reason,
             'customer_name', case when m.source_table = 'sales' then
               (select trim(concat_ws(' ', c.first_name, c.last_name)) from public.sales sa join public.customers c on c.id = sa.customer_id where sa.id = m.source_id) end,
             'by', (select full_name from public.profiles where id = m.created_by)) as e
    from public.stock_movements m where m.serial_number_id = s.id
    union all
    -- Garanties
    select jsonb_build_object('at', w.created_at, 'order', '2', 'kind', 'warranty', 'type', w.status, 'reference', w.number,
             'detail', 'Garantie jusqu''au ' || to_char(w.expires_at, 'DD/MM/YYYY') || coalesce(' — ' || w.void_reason, ''))
    from public.warranties w where w.serial_number_id = s.id
    union all
    -- Dossiers SAV (étapes)
    select jsonb_build_object('at', ev.created_at, 'order', '3', 'kind', 'service', 'type', ev.status, 'reference', t.reference,
             'detail', ev.note, 'ticket_id', t.id, 'by', (select full_name from public.profiles where id = ev.created_by))
    from public.service_tickets t join public.service_ticket_events ev on ev.ticket_id = t.id
    where t.serial_number_id = s.id and public.has_permission('service.view')
  ) x(e);
  return v_head || jsonb_build_object('events', v_events);
end $$;

grant execute on function public.create_service_ticket(jsonb), public.update_service_ticket(uuid, jsonb),
  public.deliver_service_ticket(uuid, public.payment_method, uuid, numeric, text), public.list_service_tickets(),
  public.get_service_ticket(uuid), public.device_history(uuid) to authenticated;
