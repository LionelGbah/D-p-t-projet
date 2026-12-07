-- =====================================================================
-- Phase 6 — TEAM & ANALYTICS
-- Objectifs commerciaux, performance de l'équipe, rapports (ventes, stock,
-- SAV), paramètres de l'entreprise, règles de garantie, rôles et
-- autorisations, journal d'audit, journal de synchronisation.
-- Toutes les écritures passent par des fonctions contrôlées et tracées.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Objectifs commerciaux : un objectif par employé et par mois
-- ---------------------------------------------------------------------
create unique index if not exists sales_targets_employee_period_uq on public.sales_targets (employee_id, period_start);
alter table public.sales_targets add constraint sales_targets_values_chk
  check (coalesce(revenue_target, 0) >= 0 and coalesce(units_target, 0) >= 0 and coalesce(margin_target, 0) >= 0);
create trigger sales_targets_audit after insert or update or delete on public.sales_targets
  for each row execute function public.tg_audit();

drop policy if exists sales_targets_insert on public.sales_targets;
drop policy if exists sales_targets_update on public.sales_targets;
drop policy if exists sales_targets_delete on public.sales_targets;
revoke insert, update, delete on public.sales_targets from authenticated;

-- p : { employee_id, month (date, n'importe quel jour du mois), revenue_target?, units_target?, margin_target? }
-- Tous les objectifs vides = suppression de l'objectif du mois.
create or replace function public.save_sales_target(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org_id();
  v_emp uuid := (p->>'employee_id')::uuid;
  v_start date := date_trunc('month', (p->>'month')::date)::date;
  v_rev numeric := nullif(p->>'revenue_target', '')::numeric;
  v_units int := nullif(p->>'units_target', '')::int;
  v_margin numeric := nullif(p->>'margin_target', '')::numeric;
begin
  perform public.require_permission('employees.manage');
  if v_start is null then raise exception 'Mois de l''objectif obligatoire'; end if;
  perform public.assert_same_org('public.employees', v_emp);
  if coalesce(v_rev, 0) < 0 or coalesce(v_units, 0) < 0 or coalesce(v_margin, 0) < 0 then
    raise exception 'Un objectif ne peut pas être négatif';
  end if;
  if v_rev is null and v_units is null and v_margin is null then
    delete from public.sales_targets where employee_id = v_emp and period_start = v_start;
    return;
  end if;
  insert into public.sales_targets (org_id, employee_id, period_start, period_end, revenue_target, units_target, margin_target)
  values (v_org, v_emp, v_start, (v_start + interval '1 month - 1 day')::date, v_rev, v_units, v_margin)
  on conflict (employee_id, period_start) do update
    set revenue_target = excluded.revenue_target, units_target = excluded.units_target, margin_target = excluded.margin_target;
end $$;

-- ---------------------------------------------------------------------
-- 2. Performance de l'équipe sur une période
--    CA et volumes pour employees.view ; marge et commission pour
--    employees.manage (décision DG : commission = taux × marge articles).
-- ---------------------------------------------------------------------
create or replace function public.team_performance(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v_mgr boolean; v jsonb;
begin
  perform public.require_permission('employees.view');
  v_mgr := public.has_permission('employees.manage');
  select coalesce(jsonb_agg(x order by x.revenue desc, x.full_name), '[]'::jsonb) into v from (
    select e.id as employee_id, e.full_name, e.job_title, e.status, e.commission_rate,
           coalesce(st.sales_count, 0) as sales_count,
           coalesce(st.units, 0) as units,
           coalesce(st.revenue, 0) as revenue,
           case when v_mgr then coalesce(st.margin, 0) end as margin,
           case when v_mgr then round(coalesce(st.margin, 0) * e.commission_rate / 100) end as commission,
           tg.revenue_target, tg.units_target,
           case when v_mgr then tg.margin_target end as margin_target
    from public.employees e
    left join lateral (
      select count(distinct s.id) as sales_count, sum(si.quantity) as units,
             sum(si.line_total) as revenue, sum(si.line_total - si.line_cost) as margin
      from public.sales s join public.sale_items si on si.sale_id = s.id
      where s.org_id = v_org and s.seller_id = e.profile_id and s.status = 'confirmed'
        and s.sold_at >= p_from and s.sold_at < p_to
    ) st on true
    left join lateral (
      select sum(t.revenue_target) as revenue_target, sum(t.units_target)::int as units_target, sum(t.margin_target) as margin_target
      from public.sales_targets t
      where t.employee_id = e.id and t.period_start >= date_trunc('month', p_from)::date and t.period_start < p_to::date
    ) tg on true
    where e.org_id = v_org and e.profile_id is not null and (e.status = 'active' or coalesce(st.sales_count, 0) > 0)
  ) x;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 3. Rapport des ventes (par jour, produit, catégorie, vendeur, canal)
--    Les marges ne sont renvoyées qu'avec reports.finance.
-- ---------------------------------------------------------------------
create or replace function public.sales_report(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v_fin boolean; v jsonb;
begin
  perform public.require_permission('reports.sales');
  v_fin := public.has_permission('reports.finance');
  with s as (
    select * from public.sales where org_id = v_org and status = 'confirmed' and sold_at >= p_from and sold_at < p_to
  ), i as (
    select si.*, s.sold_at, s.seller_id, s.channel, p.name as product_name, p.brand, c.name as category_name,
           concat_ws(' · ', p.name, v.storage, v.color) as label
    from public.sale_items si join s on s.id = si.sale_id
    join public.product_variants v on v.id = si.variant_id
    join public.products p on p.id = v.product_id
    join public.categories c on c.id = p.category_id
  )
  select jsonb_build_object(
    'totals', (select jsonb_build_object(
        'sales_count', count(*), 'revenue', coalesce(sum(total), 0), 'delivery_fees', coalesce(sum(delivery_fee), 0),
        'discounts', coalesce(sum(discount_total), 0), 'collected', coalesce(sum(amount_paid), 0),
        'units', (select coalesce(sum(quantity), 0) from i),
        'margin', case when v_fin then coalesce(sum(gross_margin), 0) end,
        'cancelled_count', (select count(*) from public.sales where org_id = v_org and status = 'cancelled' and sold_at >= p_from and sold_at < p_to))
      from s),
    'by_day', (select coalesce(jsonb_agg(d order by d.day), '[]'::jsonb) from (
        select (sold_at at time zone 'Africa/Abidjan')::date as day, count(*) as sales_count, sum(total) as revenue,
               case when v_fin then sum(gross_margin) end as margin
        from s group by 1) d),
    'by_product', (select coalesce(jsonb_agg(d order by d.revenue desc), '[]'::jsonb) from (
        select variant_id, label, brand, category_name, sum(quantity) as units, sum(line_total) as revenue,
               case when v_fin then sum(line_total - line_cost) end as margin
        from i group by variant_id, label, brand, category_name) d),
    'by_category', (select coalesce(jsonb_agg(d order by d.revenue desc), '[]'::jsonb) from (
        select category_name as label, sum(quantity) as units, sum(line_total) as revenue,
               case when v_fin then sum(line_total - line_cost) end as margin
        from i group by category_name) d),
    'by_seller', (select coalesce(jsonb_agg(d order by d.revenue desc), '[]'::jsonb) from (
        select coalesce(pr.full_name, '—') as label, count(*) as sales_count, sum(s.total) as revenue,
               case when v_fin then sum(s.gross_margin) end as margin
        from s left join public.profiles pr on pr.id = s.seller_id group by pr.full_name) d),
    'by_channel', (select coalesce(jsonb_agg(d order by d.revenue desc), '[]'::jsonb) from (
        select channel::text as channel, count(*) as sales_count, sum(total) as revenue,
               case when v_fin then sum(gross_margin) end as margin
        from s group by channel) d)
  ) into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 4. Rapport de stock : valorisation, ancienneté, rotation
--    Valeur au coût seulement avec products.cost.view.
-- ---------------------------------------------------------------------
create or replace function public.stock_report() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v_cost boolean; v jsonb;
begin
  if not (public.has_permission('reports.sales') or public.has_permission('stock.view')) then
    perform public.require_permission('reports.sales');
  end if;
  v_cost := public.has_permission('products.cost.view');
  select coalesce(jsonb_agg(x order by x.category_name, x.label), '[]'::jsonb) into v from (
    select v.id as variant_id, v.sku, concat_ws(' · ', p.name, v.storage, v.color) as label, p.brand, c.name as category_name,
           v.condition::text as condition, p.is_serialized,
           coalesce(sl.on_hand, 0) as on_hand, coalesce(sl.reserved, 0) as reserved,
           coalesce(sl.on_hand, 0) * coalesce(v.promo_price, v.sale_price) as retail_value,
           case when v_cost then coalesce(sl.on_hand, 0) * v.cost_price end as cost_value,
           (select max(s.sold_at) from public.sale_items si join public.sales s on s.id = si.sale_id
             where si.variant_id = v.id and s.status = 'confirmed') as last_sale_at,
           (select coalesce(sum(si.quantity), 0) from public.sale_items si join public.sales s on s.id = si.sale_id
             where si.variant_id = v.id and s.status = 'confirmed' and s.sold_at >= now() - interval '90 days') as sold_90d,
           (select max(m.occurred_at) from public.stock_movements m where m.variant_id = v.id and m.quantity > 0) as last_in_at,
           case when p.is_serialized
                then (select min(sn.received_at) from public.serial_numbers sn where sn.variant_id = v.id and sn.status in ('available','reserved'))
                else (select max(m.occurred_at) from public.stock_movements m where m.variant_id = v.id and m.quantity > 0) end as oldest_unit_at
    from public.product_variants v
    join public.products p on p.id = v.product_id
    join public.categories c on c.id = p.category_id
    left join (select variant_id, sum(on_hand) as on_hand, sum(reserved) as reserved
               from public.stock_levels where org_id = v_org group by variant_id) sl on sl.variant_id = v.id
    where v.org_id = v_org and v.archived_at is null and p.archived_at is null
  ) x;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 5. Rapport SAV
-- ---------------------------------------------------------------------
create or replace function public.service_report(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v jsonb;
begin
  perform public.require_permission('service.view');
  select jsonb_build_object(
    'opened', count(*) filter (where received_at >= p_from and received_at < p_to),
    'opened_under_warranty', count(*) filter (where received_at >= p_from and received_at < p_to and under_warranty),
    'returned', count(*) filter (where returned_at >= p_from and returned_at < p_to and status = 'returned'),
    'rejected', count(*) filter (where updated_at >= p_from and updated_at < p_to and status = 'rejected'),
    'open_now', count(*) filter (where status not in ('returned','rejected','closed')),
    'ready_now', count(*) filter (where status = 'ready'),
    'revenue', coalesce(sum(amount_paid) filter (where returned_at >= p_from and returned_at < p_to), 0),
    'avg_days', round(avg(extract(epoch from returned_at - received_at) / 86400)
                      filter (where returned_at >= p_from and returned_at < p_to and status = 'returned')::numeric, 1),
    'by_type', (select coalesce(jsonb_object_agg(ticket_type, n), '{}'::jsonb) from (
                 select ticket_type, count(*) as n from public.service_tickets
                 where org_id = v_org and received_at >= p_from and received_at < p_to group by ticket_type) t)
  ) into v
  from public.service_tickets where org_id = v_org;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 6. Paramètres de l'entreprise
-- ---------------------------------------------------------------------
create or replace function public.get_org_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', o.name, 'legal_name', o.legal_name, 'phone', o.phone, 'email', o.email, 'address', o.address, 'tax_id', o.tax_id,
    'slogan', (select value #>> '{}' from public.settings where org_id = o.id and key = 'company.slogan'),
    'website', (select value #>> '{}' from public.settings where org_id = o.id and key = 'company.website'),
    'receipt_footer', (select value #>> '{}' from public.settings where org_id = o.id and key = 'receipt.footer'),
    'max_discount_percent', coalesce((select (value #>> '{}')::numeric from public.settings where org_id = o.id and key = 'sales.max_discount_percent'), 0))
  from public.organizations o where o.id = public.current_org_id()
$$;

create or replace function public.save_org_settings(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v_disc numeric; k text;
begin
  perform public.require_permission('settings.manage');
  if nullif(trim(p->>'name'), '') is null then raise exception 'Nom commercial obligatoire'; end if;
  v_disc := coalesce(nullif(p->>'max_discount_percent', '')::numeric, 0);
  if v_disc < 0 or v_disc > 100 then raise exception 'Remise maximale entre 0 et 100 %%'; end if;
  update public.organizations set
    name = trim(p->>'name'), legal_name = nullif(trim(p->>'legal_name'), ''), phone = nullif(trim(p->>'phone'), ''),
    email = nullif(trim(p->>'email'), ''), address = nullif(trim(p->>'address'), ''), tax_id = nullif(trim(p->>'tax_id'), '')
  where id = v_org;
  foreach k in array array['slogan', 'website', 'receipt_footer'] loop
    insert into public.settings (org_id, key, value, updated_by)
    values (v_org, case k when 'slogan' then 'company.slogan' when 'website' then 'company.website' else 'receipt.footer' end,
            to_jsonb(coalesce(trim(p->>k), '')), auth.uid())
    on conflict (org_id, key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by;
  end loop;
  insert into public.settings (org_id, key, value, updated_by) values (v_org, 'sales.max_discount_percent', to_jsonb(v_disc), auth.uid())
  on conflict (org_id, key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by;
end $$;

create trigger organizations_audit after update on public.organizations for each row execute function public.tg_audit();

-- ---------------------------------------------------------------------
-- 7. Règles de garantie
-- ---------------------------------------------------------------------
drop policy if exists warranty_rules_insert on public.warranty_rules;
drop policy if exists warranty_rules_update on public.warranty_rules;
revoke insert, update, delete on public.warranty_rules from authenticated;

-- p : { id?, name, category_id?, product_id?, condition?, duration_months, warranty_type, conditions_text?, is_active? }
create or replace function public.save_warranty_rule(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v_id uuid := nullif(p->>'id', '')::uuid; v_months int := (p->>'duration_months')::int;
        v_type text := coalesce(nullif(p->>'warranty_type', ''), 'shop');
begin
  perform public.require_permission('settings.warranties');
  if nullif(trim(p->>'name'), '') is null then raise exception 'Nom de la règle obligatoire'; end if;
  if v_months is null or v_months < 0 or v_months > 60 then raise exception 'Durée de garantie entre 0 et 60 mois'; end if;
  if v_type not in ('shop', 'manufacturer+shop', 'none') then raise exception 'Type de garantie inconnu'; end if;
  perform public.assert_same_org('public.categories', nullif(p->>'category_id', '')::uuid);
  perform public.assert_same_org('public.products', nullif(p->>'product_id', '')::uuid);
  if v_id is null then
    insert into public.warranty_rules (org_id, name, category_id, product_id, condition, duration_months, warranty_type, conditions_text, is_active)
    values (v_org, trim(p->>'name'), nullif(p->>'category_id', '')::uuid, nullif(p->>'product_id', '')::uuid,
            nullif(p->>'condition', '')::public.product_condition, v_months, v_type, nullif(trim(p->>'conditions_text'), ''),
            coalesce((p->>'is_active')::boolean, true))
    returning id into v_id;
  else
    perform public.assert_same_org('public.warranty_rules', v_id);
    update public.warranty_rules set name = trim(p->>'name'), category_id = nullif(p->>'category_id', '')::uuid,
      product_id = nullif(p->>'product_id', '')::uuid, condition = nullif(p->>'condition', '')::public.product_condition,
      duration_months = v_months, warranty_type = v_type, conditions_text = nullif(trim(p->>'conditions_text'), ''),
      is_active = coalesce((p->>'is_active')::boolean, true)
    where id = v_id;
  end if;
  -- Les garanties déjà délivrées ne changent pas : la règle s'applique aux ventes suivantes.
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 8. Rôles et autorisations
-- ---------------------------------------------------------------------
drop policy if exists role_permissions_insert on public.role_permissions;
drop policy if exists role_permissions_delete on public.role_permissions;
drop policy if exists role_permissions_write on public.role_permissions;
drop policy if exists roles_insert on public.roles;
drop policy if exists roles_update on public.roles;
revoke insert, update, delete on public.role_permissions, public.roles from authenticated;

create or replace function public.list_roles_permissions() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := public.current_org_id();
begin
  perform public.require_permission('settings.roles');
  return jsonb_build_object(
    'permissions', (select jsonb_agg(jsonb_build_object('code', code, 'module', module, 'description', description, 'is_sensitive', is_sensitive)
                                     order by module, code) from public.permissions),
    'roles', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', r.id, 'code', r.code, 'name', r.name, 'is_system', r.is_system,
                'members', (select count(*) from public.profiles pr where pr.role_id = r.id and pr.is_active),
                'permissions', (select coalesce(jsonb_agg(rp.permission_code order by rp.permission_code), '[]'::jsonb)
                                from public.role_permissions rp where rp.role_id = r.id)) order by r.is_system desc, r.name), '[]'::jsonb)
              from public.roles r where r.org_id = v_org));
end $$;

create or replace function public.set_role_permissions(p_role_id uuid, p_codes text[]) returns void
language plpgsql security definer set search_path = public as $$
declare v_role public.roles; v_old jsonb; v_unknown text;
begin
  perform public.require_permission('settings.roles');
  perform public.assert_same_org('public.roles', p_role_id);
  select * into v_role from public.roles where id = p_role_id;
  if v_role.code = 'admin' then
    raise exception 'Le rôle Administrateur / Directeur conserve toutes les autorisations' using errcode = '42501';
  end if;
  select c into v_unknown from unnest(coalesce(p_codes, '{}')) c where c not in (select code from public.permissions) limit 1;
  if v_unknown is not null then raise exception 'Autorisation inconnue : %', v_unknown; end if;
  select coalesce(jsonb_agg(permission_code order by permission_code), '[]'::jsonb) into v_old from public.role_permissions where role_id = p_role_id;
  delete from public.role_permissions where role_id = p_role_id;
  insert into public.role_permissions (role_id, permission_code) select distinct p_role_id, unnest(coalesce(p_codes, '{}'));
  perform public.log_audit('role.permissions', 'roles', p_role_id::text, jsonb_build_object('permissions', v_old),
    jsonb_build_object('permissions', (select coalesce(jsonb_agg(permission_code order by permission_code), '[]'::jsonb)
                                       from public.role_permissions where role_id = p_role_id)));
end $$;

-- Nouveau rôle personnalisé (copie éventuelle d'un rôle existant)
create or replace function public.create_role(p_name text, p_copy_from uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v_id uuid; v_code text;
begin
  perform public.require_permission('settings.roles');
  if nullif(trim(p_name), '') is null then raise exception 'Nom du rôle obligatoire'; end if;
  if exists (select 1 from public.roles where org_id = v_org and lower(name) = lower(trim(p_name))) then
    raise exception 'Un rôle porte déjà ce nom';
  end if;
  v_code := 'custom_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  insert into public.roles (org_id, code, name, is_system) values (v_org, v_code, trim(p_name), false) returning id into v_id;
  if p_copy_from is not null then
    perform public.assert_same_org('public.roles', p_copy_from);
    insert into public.role_permissions select v_id, permission_code from public.role_permissions where role_id = p_copy_from;
  end if;
  return v_id;
end $$;

-- Changer le rôle, la fonction ou le taux de commission d'un employé
-- p : { job_title?, commission_rate?, role_id?, phone? }
create or replace function public.update_employee(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_emp public.employees; v_role uuid := nullif(p->>'role_id', '')::uuid; v_rate numeric;
begin
  perform public.require_permission('employees.manage');
  perform public.assert_same_org('public.employees', p_id);
  select * into v_emp from public.employees where id = p_id;
  v_rate := coalesce(nullif(p->>'commission_rate', '')::numeric, v_emp.commission_rate);
  if v_rate < 0 or v_rate > 100 then raise exception 'Taux de commission entre 0 et 100 %%'; end if;
  update public.employees set job_title = coalesce(nullif(trim(p->>'job_title'), ''), job_title),
    phone = coalesce(nullif(trim(p->>'phone'), ''), phone), commission_rate = v_rate
  where id = p_id;
  if v_role is not null and v_emp.profile_id is not null
     and v_role is distinct from (select role_id from public.profiles where id = v_emp.profile_id) then
    perform public.require_permission('settings.roles');
    perform public.assert_same_org('public.roles', v_role);
    if (select r.code from public.roles r join public.profiles pr on pr.role_id = r.id where pr.id = v_emp.profile_id) = 'admin'
       and (select count(*) from public.profiles pr join public.roles r on r.id = pr.role_id
            where pr.org_id = v_emp.org_id and r.code = 'admin' and pr.is_active) <= 1 then
      raise exception 'Il doit rester au moins un administrateur actif';
    end if;
    update public.profiles set role_id = v_role where id = v_emp.profile_id;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 9. Journal d'audit (lecture)
-- ---------------------------------------------------------------------
create or replace function public.list_audit(p_limit int default 100, p_before bigint default null, p_table text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v jsonb;
begin
  perform public.require_permission('audit.view');
  select coalesce(jsonb_agg(x order by x.id desc), '[]'::jsonb) into v from (
    select a.id, a.created_at, a.action, a.table_name, a.record_id, pr.full_name as actor_name,
           coalesce(a.new_data->>'reference', a.old_data->>'reference', a.new_data->>'name', a.new_data->>'full_name', a.new_data->>'sku',
                    a.new_data->>'key', a.record_id) as label,
           case when a.action = 'UPDATE' then
             (select coalesce(jsonb_agg(jsonb_build_object('field', n.key, 'old', a.old_data->n.key, 'new', n.value)), '[]'::jsonb)
              from jsonb_each(a.new_data) n
              where n.key not in ('updated_at', 'created_at') and (a.old_data->n.key) is distinct from n.value)
           when a.action not in ('INSERT', 'DELETE') then
             jsonb_build_array(jsonb_build_object('field', 'détail', 'old', a.old_data, 'new', a.new_data))
           else '[]'::jsonb end as changes
    from public.audit_logs a left join public.profiles pr on pr.id = a.actor_id
    where a.org_id = v_org and (p_before is null or a.id < p_before) and (p_table is null or a.table_name = p_table)
    order by a.id desc limit least(greatest(coalesce(p_limit, 100), 1), 500)
  ) x;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 10. Journal de synchronisation Shopify (lecture)
-- ---------------------------------------------------------------------
create or replace function public.list_sync_log(p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.require_permission('settings.manage');
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) into v from (
    select id, provider, entity, external_id, direction, status, message, created_at
    from public.integration_sync_log where org_id = public.current_org_id()
    order by created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) x;
  return v;
end $$;

revoke execute on function public.save_sales_target(jsonb), public.team_performance(timestamptz, timestamptz),
  public.sales_report(timestamptz, timestamptz), public.stock_report(), public.service_report(timestamptz, timestamptz),
  public.get_org_settings(), public.save_org_settings(jsonb), public.save_warranty_rule(jsonb), public.list_roles_permissions(),
  public.set_role_permissions(uuid, text[]), public.create_role(text, uuid), public.update_employee(uuid, jsonb),
  public.list_audit(int, bigint, text), public.list_sync_log(int) from public, anon;
grant execute on function public.save_sales_target(jsonb), public.team_performance(timestamptz, timestamptz),
  public.sales_report(timestamptz, timestamptz), public.stock_report(), public.service_report(timestamptz, timestamptz),
  public.get_org_settings(), public.save_org_settings(jsonb), public.save_warranty_rule(jsonb), public.list_roles_permissions(),
  public.set_role_permissions(uuid, text[]), public.create_role(text, uuid), public.update_employee(uuid, jsonb),
  public.list_audit(int, bigint, text), public.list_sync_log(int) to authenticated;
