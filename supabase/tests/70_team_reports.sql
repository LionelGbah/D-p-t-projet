-- =====================================================================
-- Phase 6 : objectifs, performance, rapports, paramètres, rôles, audit
-- (s'exécute après 60_orders.sql)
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

-- La caissière a une fiche employé (taux 5 %)
insert into public.employees (org_id, profile_id, full_name, job_title, commission_rate)
select org_id, id, full_name, 'Caissière', 5 from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'
on conflict (profile_id) do nothing;
select id as emp_c1 from public.employees where profile_id = '00000000-0000-0000-0000-0000000000c1' \gset
select id as emp_a1 from public.employees where profile_id = '00000000-0000-0000-0000-0000000000a1' \gset
select id as role_cashier from public.roles r where code = 'cashier' and org_id = (select org_id from public.profiles where id = '00000000-0000-0000-0000-0000000000c1') \gset
select id as role_admin from public.roles r where code = 'admin' and org_id = (select org_id from public.profiles where id = '00000000-0000-0000-0000-0000000000c1') \gset

-- ---------------------------------------------------------------------
-- Objectifs et performance
-- ---------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;

select public.save_sales_target(jsonb_build_object('employee_id', :'emp_a1', 'month', current_date, 'revenue_target', 5000000, 'units_target', 10));
select public.save_sales_target(jsonb_build_object('employee_id', :'emp_a1', 'month', date_trunc('month', current_date) + interval '12 days', 'revenue_target', 6000000, 'units_target', 12));
select pg_temp.check((select count(*) = 1 and max(revenue_target) = 6000000 and max(period_start) = date_trunc('month', current_date)::date
                      from public.sales_targets where employee_id = :'emp_a1'),
  'T1. un seul objectif par employé et par mois (mise à jour)');
select pg_temp.refused($$select public.save_sales_target(jsonb_build_object('employee_id', '$$ || :'emp_a1' || $$', 'month', current_date, 'revenue_target', -1))$$,
  'négatif', 'T2. objectif négatif refusé');

select public.team_performance(date_trunc('month', now()), date_trunc('month', now()) + interval '1 month') as perf \gset
select pg_temp.check((select (x->>'revenue')::numeric > 0 and (x->>'revenue_target')::numeric = 6000000 and x ? 'commission' and (x->>'margin') is not null
                      from jsonb_array_elements(:'perf'::jsonb) x where x->>'employee_id' = :'emp_a1'),
  'T3. performance du directeur : CA réalisé, objectif du mois, marge et commission');
select pg_temp.check((select (x->>'commission')::numeric = round((x->>'margin')::numeric * (x->>'commission_rate')::numeric / 100)
                      from jsonb_array_elements(:'perf'::jsonb) x where x->>'employee_id' = :'emp_a1'),
  'T4. commission = taux × marge des articles');
select pg_temp.check((select sum((x->>'revenue')::numeric) = (select sum(si.line_total) from public.sales s join public.sale_items si on si.sale_id = s.id
                        where s.org_id = public.current_org_id() and s.status = 'confirmed' and s.seller_id is not null
                          and s.sold_at >= date_trunc('month', now()) and s.sold_at < date_trunc('month', now()) + interval '1 month')
                      from jsonb_array_elements(:'perf'::jsonb) x),
  'T5. la somme des CA vendeurs = CA articles des ventes confirmées du mois');

-- ---------------------------------------------------------------------
-- Rapports
-- ---------------------------------------------------------------------
select public.sales_report(now() - interval '400 days', now() + interval '1 day') as rep \gset
select pg_temp.check((:'rep'::jsonb->'totals'->>'revenue')::numeric =
                     (select sum(total) from public.sales where org_id = public.current_org_id() and status = 'confirmed'),
  'R1. rapport des ventes : CA = ventes confirmées (annulées exclues)');
select pg_temp.check((select sum((d->>'revenue')::numeric) from jsonb_array_elements(:'rep'::jsonb->'by_day') d) = (:'rep'::jsonb->'totals'->>'revenue')::numeric
                 and (select sum((d->>'revenue')::numeric) from jsonb_array_elements(:'rep'::jsonb->'by_channel') d) = (:'rep'::jsonb->'totals'->>'revenue')::numeric
                 and (select sum((d->>'revenue')::numeric) from jsonb_array_elements(:'rep'::jsonb->'by_seller') d) = (:'rep'::jsonb->'totals'->>'revenue')::numeric,
  'R2. ventilations par jour, canal et vendeur cohérentes avec le total');
select pg_temp.check((select sum((d->>'revenue')::numeric) from jsonb_array_elements(:'rep'::jsonb->'by_product') d)
                   = (select sum((d->>'revenue')::numeric) from jsonb_array_elements(:'rep'::jsonb->'by_category') d)
                 and (:'rep'::jsonb->'totals'->>'margin') is not null,
  'R3. produits = catégories ; marge visible pour le directeur');
select public.stock_report() as stk \gset
reset role;
select pg_temp.check((select sum((x->>'cost_value')::numeric) from jsonb_array_elements(:'stk'::jsonb) x)
                   = (select sum(sl.on_hand * v.cost_price) from public.stock_levels sl join public.product_variants v on v.id = sl.variant_id
                      where sl.org_id = public.current_org_id()),
  'R4. valorisation du stock au coût = stock × coût moyen');
set role authenticated;
select pg_temp.check((select (public.service_report(now() - interval '400 days', now() + interval '1 day')->>'opened')::int
                      = (select count(*) from public.service_tickets where org_id = public.current_org_id())),
  'R5. rapport SAV : nombre de dossiers ouverts');

reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
set role authenticated;
select pg_temp.check((select (public.sales_report(now() - interval '400 days', now() + interval '1 day')->'totals'->>'margin') is not null),
  'R6. le comptable voit les marges (reports.finance)');
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
set role authenticated;
select pg_temp.refused($$select public.sales_report(now() - interval '30 days', now())$$, 'Permission refusée', 'R7. caissière : rapports refusés');
select pg_temp.refused($$select public.team_performance(now() - interval '30 days', now())$$, 'Permission refusée', 'R8. caissière : performance de l''équipe refusée');
select pg_temp.refused($$select public.save_sales_target(jsonb_build_object('employee_id', '$$ || :'emp_c1' || $$', 'month', current_date, 'revenue_target', 1))$$,
  'Permission refusée', 'R9. caissière : ne fixe pas ses objectifs');
select pg_temp.refused($$insert into public.sales_targets (org_id, employee_id, period_start, period_end, revenue_target)
  values (public.current_org_id(), '$$ || :'emp_c1' || $$', current_date, current_date, 1)$$, 'denied', 'R10. écriture directe des objectifs révoquée');
select pg_temp.check((select (public.get_org_settings()->>'name') = 'IDEBA TECH'), 'S1. paramètres de l''entreprise lisibles par tous (reçus)');
select pg_temp.refused($$select public.save_org_settings('{"name":"Pirate"}')$$, 'Permission refusée', 'S2. caissière : modification des paramètres refusée');
select pg_temp.refused($$select public.list_audit()$$, 'Permission refusée', 'S3. caissière : journal d''audit refusé');
select pg_temp.refused($$select public.set_role_permissions('$$ || :'role_cashier' || $$', array['sales.cancel'])$$, 'Permission refusée',
  'S4. caissière : ne peut pas s''attribuer des droits');

-- ---------------------------------------------------------------------
-- Paramètres, garanties, rôles, audit (directeur)
-- ---------------------------------------------------------------------
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select public.save_org_settings(jsonb_build_object('name', 'IDEBA TECH', 'phone', '+225 07 00 00 00 00', 'address', 'Treichville, Abidjan',
  'slogan', 'L''innovation à votre portée.', 'website', 'https://idebatech.com', 'receipt_footer', 'Merci', 'max_discount_percent', 0));
select pg_temp.check((select phone = '+225 07 00 00 00 00' from public.organizations where id = public.current_org_id())
                 and public.setting_numeric('sales.max_discount_percent', -1) = 0,
  'S5. paramètres enregistrés (plafond de remise maintenu à 0 %)');
select pg_temp.refused($$select public.save_org_settings('{"name":"IDEBA TECH","max_discount_percent":150}')$$, 'entre 0 et 100', 'S6. plafond de remise borné');

select public.save_warranty_rule(jsonb_build_object('name', 'Montres connectées', 'category_id',
  (select id from public.categories where org_id = public.current_org_id() and slug = 'montres'), 'duration_months', 3, 'warranty_type', 'shop',
  'conditions_text', 'Garantie boutique 3 mois.')) as rule \gset
select pg_temp.check((select (public.resolve_warranty_rule(v.id)).id = :'rule'::uuid
                      from public.product_variants v join public.products p on p.id = v.product_id
                      join public.categories c on c.id = p.category_id and c.slug = 'montres' limit 1) is not false,
  'G1. nouvelle règle de garantie appliquée à sa catégorie');
select pg_temp.refused($$select public.save_warranty_rule('{"name":"Trop long","duration_months":120}')$$, 'entre 0 et 60', 'G2. durée de garantie bornée');
select pg_temp.refused($$update public.warranty_rules set duration_months = 99$$, 'denied', 'G3. modification directe des règles révoquée');

select public.set_role_permissions(:'role_cashier', (select array_agg(permission_code) || array['reports.sales'] from public.role_permissions where role_id = :'role_cashier'));
select pg_temp.check((select count(*) = 1 from public.role_permissions where role_id = :'role_cashier' and permission_code = 'reports.sales'),
  'P1. le directeur ajoute une autorisation à un rôle');
select pg_temp.check((select count(*) >= 1 from public.audit_logs where action = 'role.permissions' and record_id = :'role_cashier'),
  'P2. modification des droits tracée dans l''audit');
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
set role authenticated;
select pg_temp.check((select (public.sales_report(now() - interval '30 days', now())->'totals'->>'margin') is null),
  'P3. la caissière accède aux rapports commerciaux, sans les marges');
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select pg_temp.refused($$select public.set_role_permissions('$$ || :'role_admin' || $$', array['dashboard.view'])$$, 'conserve toutes',
  'P4. le rôle Directeur ne peut pas perdre ses droits');
select pg_temp.refused($$select public.set_role_permissions('$$ || :'role_cashier' || $$', array['n.existe.pas'])$$, 'inconnue',
  'P5. autorisation inconnue refusée');
select public.create_role('Livreur', :'role_cashier') as role_new \gset
select pg_temp.check((select count(*) from public.role_permissions where role_id = :'role_new') = (select count(*) from public.role_permissions where role_id = :'role_cashier'),
  'P6. nouveau rôle créé par copie');
select pg_temp.refused($$select public.update_employee('$$ || :'emp_a1' || $$', '{"role_id":"$$ || :'role_cashier' || $$"}')$$, 'au moins un administrateur',
  'P7. impossible de retirer le dernier administrateur');
select public.update_employee(:'emp_c1', jsonb_build_object('commission_rate', 7.5, 'job_title', 'Vendeuse'));
select pg_temp.check((select commission_rate = 7.5 and job_title = 'Vendeuse' from public.employees where id = :'emp_c1'), 'P8. fiche employé mise à jour');

select public.list_audit(500) as aud \gset
select pg_temp.check((select count(*) > 0 from jsonb_array_elements(:'aud'::jsonb) x where x->>'table_name' = 'employees' and x->>'action' = 'UPDATE'
                       and exists (select 1 from jsonb_array_elements(x->'changes') c where c->>'field' = 'commission_rate')),
  'A1. journal d''audit : changement de commission visible avec l''ancienne et la nouvelle valeur');
select pg_temp.check((select bool_and(x->>'actor_name' is not null) from jsonb_array_elements(:'aud'::jsonb) x where x->>'table_name' = 'employees' and x->>'action' = 'UPDATE'),
  'A2. auteur de chaque modification identifié');
select pg_temp.refused($$delete from public.audit_logs$$, '', 'A3. journal d''audit non supprimable');
select pg_temp.check(jsonb_typeof(public.list_sync_log()) = 'array', 'A4. journal de synchronisation Shopify consultable');

reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
set role authenticated;
select pg_temp.check((select count(*) = 0 from jsonb_array_elements(public.list_audit(500)) x where x->>'record_id' = :'emp_c1'),
  'A5. une autre organisation ne voit pas notre journal d''audit');
select pg_temp.refused($$select public.save_sales_target(jsonb_build_object('employee_id', '$$ || :'emp_c1' || $$', 'month', current_date, 'revenue_target', 1))$$,
  'introuvable', 'A6. une autre organisation ne peut pas fixer nos objectifs');
reset role;
