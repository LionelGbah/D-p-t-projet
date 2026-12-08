-- =====================================================================
-- Échange d'un appareil sous garantie (dossier SAV)
--   * réservé à l'autorisation service.exchange (directeur par défaut) ;
--   * dossier sous garantie, appareil vendu par la boutique, en cours de traitement ;
--   * l'appareil de remplacement (IMEI disponible) sort du stock au coût, tracé sur le dossier ;
--   * l'appareil défectueux est repris puis mis à l'écart du stock vendable (statut « endommagé ») ;
--   * la garantie est transférée sur le nouvel IMEI pour la durée restante ;
--   * le coût de l'appareil donné apparaît dans le compte de résultat.
-- =====================================================================

insert into public.permissions (code, module, description, is_sensitive)
values ('service.exchange', 'care', 'Échanger un appareil sous garantie (sortie du stock)', true)
on conflict (code) do nothing;
-- Le rôle Directeur détient toutes les autorisations
insert into public.role_permissions (role_id, permission_code)
select r.id, 'service.exchange' from public.roles r where r.code = 'admin'
on conflict do nothing;

alter table public.service_tickets
  add column replacement_serial_id uuid references public.serial_numbers(id),
  add column exchanged_at timestamptz;
create unique index service_tickets_replacement_uq on public.service_tickets (replacement_serial_id) where replacement_serial_id is not null;

-- Après un échange, le dossier ne peut plus que être restitué
create or replace function public.tg_service_ticket_exchanged() returns trigger
language plpgsql as $$
begin
  if old.replacement_serial_id is not null and new.status not in ('ready', 'returned') then
    raise exception 'Appareil déjà échangé : le dossier ne peut plus qu''être restitué au client';
  end if;
  return new;
end $$;
create trigger service_tickets_exchanged before update on public.service_tickets
  for each row execute function public.tg_service_ticket_exchanged();

create or replace function public.exchange_service_device(p_ticket_id uuid, p_replacement_serial_id uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t public.service_tickets; v_old public.serial_numbers; v_new public.serial_numbers;
  v_w public.warranties; v_new_w uuid; v_new_w_number text; v_cost numeric; v_ref text; v_store uuid;
  v_old_name text; v_new_name text;
begin
  perform public.require_permission('service.manage');
  perform public.require_permission('service.exchange');
  if coalesce(trim(p_note), '') = '' then raise exception 'Motif obligatoire : pourquoi l''appareil n''est pas réparable'; end if;

  select * into t from public.service_tickets where id = p_ticket_id and org_id = public.current_org_id() for update;
  if not found then raise exception 'Dossier SAV introuvable'; end if;
  if t.replacement_serial_id is not null then raise exception 'Cet appareil a déjà été échangé'; end if;
  if t.status not in ('diagnosing', 'waiting_parts', 'in_repair') then
    raise exception 'Échange possible uniquement pendant le diagnostic ou la réparation';
  end if;
  if not t.under_warranty then raise exception 'Échange réservé aux appareils pris en charge sous garantie'; end if;
  if t.serial_number_id is null then raise exception 'Seul un appareil vendu par la boutique (IMEI connu) peut être échangé'; end if;

  select * into v_old from public.serial_numbers where id = t.serial_number_id for update;
  select * into v_new from public.serial_numbers where id = p_replacement_serial_id and org_id = t.org_id for update;
  if not found then raise exception 'Appareil de remplacement introuvable'; end if;
  if v_new.id = v_old.id then raise exception 'Choisissez un autre appareil'; end if;
  if v_new.status <> 'available' then raise exception 'L''appareil de remplacement doit être disponible en stock (ni vendu, ni réservé)'; end if;
  if v_new.variant_id <> v_old.variant_id and not public.has_permission('sales.discount.override') then
    raise exception 'Remplacement par un modèle différent : réservé au directeur';
  end if;

  select concat_ws(' ', pr.name, v.storage, v.color) into v_old_name from public.product_variants v join public.products pr on pr.id = v.product_id where v.id = v_old.variant_id;
  select concat_ws(' ', pr.name, v.storage, v.color), v.cost_price into v_new_name, v_cost
    from public.product_variants v join public.products pr on pr.id = v.product_id where v.id = v_new.variant_id;
  v_cost := coalesce(v_cost, 0);
  v_store := coalesce(t.store_id, public.current_store_id());
  v_ref := t.reference;

  -- 1. Appareil défectueux : repris au client puis mis à l'écart du stock vendable
  insert into public.stock_movements (org_id, store_id, variant_id, serial_number_id, movement_type, quantity, reason, reference, source_table, source_id)
  values (t.org_id, v_store, v_old.variant_id, v_old.id, 'customer_return_in', 1, 'Repris en échange sous garantie', v_ref, 'service_tickets', t.id);
  insert into public.stock_movements (org_id, store_id, variant_id, serial_number_id, movement_type, quantity, reason, reference, source_table, source_id)
  values (t.org_id, v_store, v_old.variant_id, v_old.id, 'damaged_out', -1, 'Défectueux, échangé sous garantie : ' || trim(p_note), v_ref, 'service_tickets', t.id);
  update public.serial_numbers set status = 'damaged' where id = v_old.id;

  -- 2. Appareil de remplacement : sortie du stock au coût
  insert into public.stock_movements (org_id, store_id, variant_id, serial_number_id, movement_type, quantity, unit_cost, reason, reference, source_table, source_id)
  values (t.org_id, v_store, v_new.variant_id, v_new.id, 'adjustment_out', -1, v_cost,
          'Remplacement sous garantie de l''IMEI ' || coalesce(v_old.imei1, v_old.serial_number), v_ref, 'service_tickets', t.id);
  update public.serial_numbers set status = 'sold' where id = v_new.id;

  -- 3. Garantie transférée sur le nouvel appareil pour la durée restante
  select * into v_w from public.warranties where id = t.warranty_id;
  if v_w.id is null then v_w := public.active_warranty(v_old.id); end if;
  if v_w.id is not null then
    v_new_w_number := public.next_reference('GAR');
    insert into public.warranties (org_id, number, sale_id, sale_item_id, variant_id, serial_number_id, customer_id, rule_id,
                                   warranty_type, purchased_at, starts_at, expires_at, conditions_text)
    values (t.org_id, v_new_w_number, v_w.sale_id, v_w.sale_item_id, v_new.variant_id, v_new.id, coalesce(v_w.customer_id, t.customer_id),
            v_w.rule_id, v_w.warranty_type, v_w.purchased_at, current_date, greatest(v_w.expires_at, current_date), v_w.conditions_text)
    returning id into v_new_w;
    update public.warranties set status = 'void',
      void_reason = 'Appareil échangé (' || v_ref || ') : garantie transférée sur l''IMEI ' || coalesce(v_new.imei1, v_new.serial_number) || ' (' || v_new_w_number || ')'
    where id = v_w.id;
  end if;

  -- 4. Dossier : prêt à remettre au client, coût de l'échange enregistré
  update public.service_tickets set
    ticket_type = 'exchange', status = 'ready', replacement_serial_id = v_new.id, exchanged_at = now(),
    cost = cost + v_cost, warranty_id = coalesce(v_new_w, warranty_id),
    work_done = concat_ws(E'\n', work_done, 'Échange sous garantie : remplacé par ' || v_new_name || ' — IMEI ' || coalesce(v_new.imei1, v_new.serial_number))
  where id = t.id;
  insert into public.service_ticket_events (ticket_id, status, note)
  values (t.id, 'ready', 'Échange sous garantie — ' || trim(p_note) || ' — Remplacé par ' || v_new_name || ' (IMEI ' || coalesce(v_new.imei1, v_new.serial_number) || ')'
    || coalesce(' — garantie ' || v_new_w_number || ' jusqu''au ' || to_char(greatest(v_w.expires_at, current_date), 'DD/MM/YYYY'), ''));
  perform public.log_audit('service.exchange', 'service_tickets', t.id::text, null,
    jsonb_build_object('reference', v_ref, 'ancien_imei', coalesce(v_old.imei1, v_old.serial_number), 'nouvel_imei', coalesce(v_new.imei1, v_new.serial_number),
                       'cout', v_cost, 'motif', trim(p_note), 'garantie', v_new_w_number));
  return jsonb_build_object('reference', v_ref, 'warranty_number', v_new_w_number, 'cost', v_cost);
end $$;

-- Le dossier expose l'appareil remis au client
create or replace function public.service_ticket_json(t public.service_tickets) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(t) - 'cost' - 'serial_prev_status' - 'income_id' || jsonb_build_object(
    'cost', case when public.has_permission('finance.view') or public.has_permission('service.manage') then t.cost end,
    'imei', s.imei1, 'serial_number', s.serial_number,
    'device_name', coalesce(t.device_description, concat_ws(' ', pr.name, v.storage, v.color)),
    'warranty_number', w.number, 'warranty_expires_at', w.expires_at,
    'sale_reference', (select sa.reference from public.sale_items si join public.sales sa on sa.id = si.sale_id
                       where si.serial_number_id = t.serial_number_id and sa.status = 'confirmed' order by sa.sold_at desc limit 1),
    'variant_id', s.variant_id,
    'replacement_imei', (select coalesce(rs.imei1, rs.serial_number) from public.serial_numbers rs where rs.id = t.replacement_serial_id),
    'replacement_name', (select concat_ws(' ', rp.name, rv.storage, rv.color) from public.serial_numbers rs
                         join public.product_variants rv on rv.id = rs.variant_id join public.products rp on rp.id = rv.product_id
                         where rs.id = t.replacement_serial_id),
    'assigned_to_name', (select full_name from public.profiles where id = t.assigned_to),
    'created_by_name', (select full_name from public.profiles where id = t.created_by))
  from (select 1) one
  left join public.serial_numbers s on s.id = t.serial_number_id
  left join public.product_variants v on v.id = s.variant_id
  left join public.products pr on pr.id = v.product_id
  left join public.warranties w on w.id = t.warranty_id
$$;
revoke execute on function public.service_ticket_json(public.service_tickets) from public, anon, authenticated;

-- Compte de résultat : coût des échanges sous garantie déduit du résultat net
create or replace function public.finance_report(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid := public.current_org_id();
  v jsonb;
  v_trend_start date := (date_trunc('month', p_to - interval '1 second') - interval '5 months')::date;
begin
  perform public.require_permission('finance.view');
  with s as (
    select * from public.sales where org_id = v_org and status = 'confirmed' and sold_at >= p_from and sold_at < p_to
  ), e as (
    select e.amount, ec.name as category, ec.is_cogs
    from public.expenses e join public.expense_categories ec on ec.id = e.category_id
    where e.org_id = v_org and e.status = 'recorded' and e.expense_date >= p_from::date and e.expense_date < p_to::date
  ), k as (
    select
      (select coalesce(sum(total), 0) from s) as revenue,
      (select count(*) from s) as sales_count,
      (select coalesce(sum(delivery_fee), 0) from s) as delivery_fees,
      (select coalesce(sum(cogs), 0) from s) as cogs,
      (select coalesce(sum(gross_margin), 0) from s) as gross_margin,
      (select coalesce(sum(amount), 0) from e where not is_cogs) as operating_expenses,
      (select coalesce(sum(amount), 0) from e where is_cogs) as supply_expenses,
      (select coalesce(sum(amount), 0) from public.other_incomes where org_id = v_org and received_at >= p_from and received_at < p_to) as other_income,
      -- Appareils de remplacement donnés au titre de la garantie (valorisés au coût)
      (select coalesce(sum(-m.quantity * coalesce(m.unit_cost, 0)), 0) from public.stock_movements m
        where m.org_id = v_org and m.source_table = 'service_tickets' and m.movement_type = 'adjustment_out'
          and m.occurred_at >= p_from and m.occurred_at < p_to) as warranty_exchange_cost
  )
  select jsonb_build_object(
    'revenue', k.revenue, 'sales_count', k.sales_count, 'delivery_fees', k.delivery_fees, 'cogs', k.cogs,
    'gross_margin', k.gross_margin, 'operating_expenses', k.operating_expenses, 'supply_expenses', k.supply_expenses,
    'other_income', k.other_income, 'warranty_exchange_cost', k.warranty_exchange_cost,
    'operating_result', k.gross_margin - k.operating_expenses,
    'net_result', k.gross_margin - k.operating_expenses + k.other_income - k.warranty_exchange_cost,
    'collected', (select coalesce(sum(amount), 0) from public.payments
                  where org_id = v_org and direction = 'in' and paid_at >= p_from and paid_at < p_to),
    'disbursed', (select coalesce(-sum(amount), 0) from public.account_transactions
                  where org_id = v_org and kind in ('purchase_payment', 'supplier_refund', 'expense', 'expense_reversal')
                    and occurred_at >= p_from and occurred_at < p_to),
    'cash_available', (select coalesce(sum(t.amount), 0) from public.account_transactions t where t.org_id = v_org),
    -- Valeur du stock au coût réel (masquée à 0 sans products.cost.view, via la vue filtrée)
    'stock_value', (select coalesce(sum(stock_value), 0) from public.v_variant_stock where org_id = v_org),
    'receivables', (select coalesce(sum(balance_due), 0) from public.sales where org_id = v_org and status = 'confirmed' and balance_due > 0),
    'receivables_overdue', (select coalesce(sum(balance_due), 0) from public.sales
                            where org_id = v_org and status = 'confirmed' and balance_due > 0
                              and coalesce(due_date, (sold_at + interval '30 days')::date) < current_date),
    'payables', (select coalesce(sum(balance_due), 0) from public.purchases where org_id = v_org and status <> 'cancelled' and balance_due > 0),
    'expenses_by_category', (select coalesce(jsonb_agg(x order by x.amount desc), '[]') from (
        select category, is_cogs, sum(amount) as amount from e group by category, is_cogs) x),
    'receivables_aging', (select coalesce(jsonb_agg(x order by x.sort), '[]') from (
        select b.bucket, b.sort, coalesce(sum(sa.balance_due), 0) as amount, count(sa.id) as count
        from (values ('0-30', 1, 0, 30), ('31-60', 2, 31, 60), ('61-90', 3, 61, 90), ('90+', 4, 91, 100000)) b(bucket, sort, lo, hi)
        left join public.sales sa on sa.org_id = v_org and sa.status = 'confirmed' and sa.balance_due > 0
              and (current_date - sa.sold_at::date) between b.lo and b.hi
        group by b.bucket, b.sort) x),
    'trend', (select coalesce(jsonb_agg(x order by x.month), '[]') from (
        select to_char(m, 'YYYY-MM') as month,
               (select coalesce(sum(total), 0) from public.sales where org_id = v_org and status = 'confirmed'
                  and sold_at >= m and sold_at < m + interval '1 month') as revenue,
               (select coalesce(sum(gross_margin), 0) from public.sales where org_id = v_org and status = 'confirmed'
                  and sold_at >= m and sold_at < m + interval '1 month') as gross_margin,
               (select coalesce(sum(ex.amount), 0) from public.expenses ex join public.expense_categories ec on ec.id = ex.category_id
                  where ex.org_id = v_org and ex.status = 'recorded' and not ec.is_cogs
                    and ex.expense_date >= m::date and ex.expense_date < (m + interval '1 month')::date) as operating_expenses
        from generate_series(v_trend_start::timestamptz, date_trunc('month', p_to - interval '1 second'), interval '1 month') m) x)
  ) into v from k;
  return v;
end $$;

revoke execute on function public.exchange_service_device(uuid, uuid, text) from public, anon;
grant execute on function public.exchange_service_device(uuid, uuid, text) to authenticated;
