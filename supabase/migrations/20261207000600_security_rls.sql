-- =====================================================================
-- IDEBA OS — Migration 0006 : sécurité (RLS, privilèges colonnes)
--
-- Modèle :
--   1. Isolation par organisation sur TOUTES les tables (multisite / filiales).
--   2. Lecture et écriture conditionnées à une permission (has_permission).
--   3. Tables « comptables » (mouvements de stock, ventes, paiements,
--      trésorerie, garanties, audit) : AUCUNE écriture directe ;
--      uniquement via les fonctions métier SECURITY DEFINER.
--   4. Coûts d'achat et marges masqués aux profils non autorisés
--      (privilèges colonnes + vues filtrées).
-- =====================================================================

-- ---------------------------------------------------------------------
-- RLS activée partout
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Pas d'accès anonyme
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- Fonctions internes non appelables depuis l'API
revoke execute on function public.log_audit(text, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.next_reference(text) from public, anon, authenticated;
revoke execute on function public.assert_same_org(regclass, uuid) from public, anon, authenticated;
revoke execute on function public.require_permission(text) from public, anon;

-- ---------------------------------------------------------------------
-- Raccourci : création d'une politique « même organisation + permission »
-- ---------------------------------------------------------------------
create or replace function public._policy(p_table text, p_cmd text, p_perm text, p_extra text default null)
returns void language plpgsql as $$
declare v_using text;
begin
  v_using := format('org_id = public.current_org_id() and public.has_permission(%L)', p_perm)
             || coalesce(' and (' || p_extra || ')', '');
  if p_cmd = 'select' then
    execute format('create policy %I on public.%I for select to authenticated using (%s)', p_table || '_select', p_table, v_using);
  elsif p_cmd = 'insert' then
    execute format('create policy %I on public.%I for insert to authenticated with check (%s)', p_table || '_insert', p_table, v_using);
  elsif p_cmd = 'update' then
    execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', p_table || '_update', p_table, v_using, v_using);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Fondations
-- ---------------------------------------------------------------------
create policy organizations_select on public.organizations for select to authenticated using (id = public.current_org_id());
create policy organizations_update on public.organizations for update to authenticated
  using (id = public.current_org_id() and public.has_permission('settings.manage'))
  with check (id = public.current_org_id());
create policy stores_select on public.stores for select to authenticated using (org_id = public.current_org_id());
select public._policy('stores', 'insert', 'settings.manage');
select public._policy('stores', 'update', 'settings.manage');

create policy permissions_select on public.permissions for select to authenticated using (true);
create policy roles_select on public.roles for select to authenticated using (org_id = public.current_org_id());
select public._policy('roles', 'insert', 'settings.roles');
select public._policy('roles', 'update', 'settings.roles');
create policy role_permissions_select on public.role_permissions for select to authenticated
  using (exists (select 1 from public.roles r where r.id = role_id and r.org_id = public.current_org_id()));
create policy role_permissions_write on public.role_permissions for all to authenticated
  using (public.has_permission('settings.roles') and exists (select 1 from public.roles r where r.id = role_id and r.org_id = public.current_org_id()))
  with check (public.has_permission('settings.roles') and exists (select 1 from public.roles r where r.id = role_id and r.org_id = public.current_org_id()));

create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or (org_id = public.current_org_id() and public.has_permission('employees.view')));
select public._policy('profiles', 'update', 'employees.manage');
-- (la création de comptes passe par une Edge Function avec la clé service_role)
create policy profile_overrides_all on public.profile_permission_overrides for all to authenticated
  using (public.has_permission('settings.roles') and exists (select 1 from public.profiles p where p.id = profile_id and p.org_id = public.current_org_id()))
  with check (public.has_permission('settings.roles') and exists (select 1 from public.profiles p where p.id = profile_id and p.org_id = public.current_org_id()));

create policy settings_select on public.settings for select to authenticated using (org_id = public.current_org_id());
select public._policy('settings', 'insert', 'settings.manage');
select public._policy('settings', 'update', 'settings.manage');
select public._policy('audit_logs', 'select', 'audit.view');

-- ---------------------------------------------------------------------
-- Catalogue & stock
-- ---------------------------------------------------------------------
create policy categories_select on public.categories for select to authenticated using (org_id = public.current_org_id());
select public._policy('categories', 'insert', 'products.manage');
select public._policy('categories', 'update', 'products.manage');
select public._policy('suppliers', 'select', 'suppliers.view');
select public._policy('suppliers', 'insert', 'suppliers.manage');
select public._policy('suppliers', 'update', 'suppliers.manage');
select public._policy('products', 'select', 'products.view');
select public._policy('products', 'insert', 'products.manage');
select public._policy('products', 'update', 'products.manage');
select public._policy('product_variants', 'select', 'products.view');
select public._policy('product_variants', 'insert', 'products.manage');
select public._policy('product_variants', 'update', 'products.manage');
select public._policy('price_history', 'select', 'products.cost.view');
select public._policy('stock_levels', 'select', 'products.view');
select public._policy('serial_numbers', 'select', 'products.view');
select public._policy('stock_movements', 'select', 'stock.view');
select public._policy('stock_reservations', 'select', 'stock.view');
select public._policy('inventory_counts', 'select', 'stock.view');
select public._policy('inventory_counts', 'insert', 'stock.inventory');
select public._policy('inventory_counts', 'update', 'stock.inventory', 'status = ''draft''');
create policy inventory_lines_select on public.inventory_count_lines for select to authenticated
  using (exists (select 1 from public.inventory_counts c where c.id = count_id and c.org_id = public.current_org_id())
         and public.has_permission('stock.view'));
create policy inventory_lines_write on public.inventory_count_lines for all to authenticated
  using (public.has_permission('stock.inventory') and exists (select 1 from public.inventory_counts c
         where c.id = count_id and c.org_id = public.current_org_id() and c.status = 'draft'))
  with check (public.has_permission('stock.inventory') and exists (select 1 from public.inventory_counts c
         where c.id = count_id and c.org_id = public.current_org_id() and c.status = 'draft'));

-- ---------------------------------------------------------------------
-- Clients, ventes, achats, finances
-- ---------------------------------------------------------------------
select public._policy('customers', 'select', 'customers.view');
select public._policy('customers', 'insert', 'customers.manage');
select public._policy('customers', 'update', 'customers.manage');
select public._policy('sales', 'select', 'sales.view');
create policy sale_items_select on public.sale_items for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id and s.org_id = public.current_org_id())
         and public.has_permission('sales.view'));
select public._policy('payments', 'select', 'sales.view');
create policy financial_accounts_select on public.financial_accounts for select to authenticated
  using (org_id = public.current_org_id() and (public.has_permission('finance.view') or public.has_permission('payments.collect')));
select public._policy('financial_accounts', 'insert', 'finance.treasury.manage');
select public._policy('financial_accounts', 'update', 'finance.treasury.manage');
select public._policy('account_transactions', 'select', 'finance.view');
select public._policy('purchases', 'select', 'purchases.view');
select public._policy('purchases', 'insert', 'purchases.manage');
select public._policy('purchases', 'update', 'purchases.manage', 'status in (''draft'',''ordered'',''partially_received'')');
create policy purchase_items_select on public.purchase_items for select to authenticated
  using (public.has_permission('purchases.view') and exists (select 1 from public.purchases p where p.id = purchase_id and p.org_id = public.current_org_id()));
create policy purchase_items_write on public.purchase_items for all to authenticated
  using (public.has_permission('purchases.manage') and exists (select 1 from public.purchases p
         where p.id = purchase_id and p.org_id = public.current_org_id() and p.status in ('draft','ordered')))
  with check (public.has_permission('purchases.manage') and exists (select 1 from public.purchases p
         where p.id = purchase_id and p.org_id = public.current_org_id() and p.status in ('draft','ordered')));
create policy expense_categories_select on public.expense_categories for select to authenticated using (org_id = public.current_org_id());
select public._policy('expense_categories', 'insert', 'settings.manage');
select public._policy('expense_categories', 'update', 'settings.manage');
select public._policy('expenses', 'select', 'finance.view');
select public._policy('other_incomes', 'select', 'finance.view');

-- ---------------------------------------------------------------------
-- Garanties, SAV, commandes, équipe, intégrations
-- ---------------------------------------------------------------------
create policy warranty_rules_select on public.warranty_rules for select to authenticated using (org_id = public.current_org_id());
select public._policy('warranty_rules', 'insert', 'settings.warranties');
select public._policy('warranty_rules', 'update', 'settings.warranties');
select public._policy('warranties', 'select', 'warranties.view');
select public._policy('service_tickets', 'select', 'service.view');
select public._policy('service_tickets', 'insert', 'service.manage');
select public._policy('service_tickets', 'update', 'service.manage');
create policy service_ticket_events_select on public.service_ticket_events for select to authenticated
  using (public.has_permission('service.view') and exists (select 1 from public.service_tickets t where t.id = ticket_id and t.org_id = public.current_org_id()));
create policy service_ticket_events_insert on public.service_ticket_events for insert to authenticated
  with check (public.has_permission('service.manage') and exists (select 1 from public.service_tickets t where t.id = ticket_id and t.org_id = public.current_org_id()));
select public._policy('orders', 'select', 'orders.view');
select public._policy('orders', 'insert', 'orders.manage');
select public._policy('orders', 'update', 'orders.manage');
create policy order_items_select on public.order_items for select to authenticated
  using (public.has_permission('orders.view') and exists (select 1 from public.orders o where o.id = order_id and o.org_id = public.current_org_id()));
create policy order_items_write on public.order_items for all to authenticated
  using (public.has_permission('orders.manage') and exists (select 1 from public.orders o where o.id = order_id and o.org_id = public.current_org_id()))
  with check (public.has_permission('orders.manage') and exists (select 1 from public.orders o where o.id = order_id and o.org_id = public.current_org_id()));
create policy order_status_history_select on public.order_status_history for select to authenticated
  using (public.has_permission('orders.view') and exists (select 1 from public.orders o where o.id = order_id and o.org_id = public.current_org_id()));
select public._policy('deliveries', 'select', 'orders.view');
select public._policy('deliveries', 'insert', 'orders.manage');
select public._policy('deliveries', 'update', 'orders.manage');
select public._policy('employees', 'select', 'employees.view');
select public._policy('employees', 'insert', 'employees.manage');
select public._policy('employees', 'update', 'employees.manage');
select public._policy('sales_targets', 'select', 'employees.view');
select public._policy('sales_targets', 'insert', 'employees.manage');
select public._policy('sales_targets', 'update', 'employees.manage');
create policy tasks_select on public.tasks for select to authenticated
  using (org_id = public.current_org_id() and (public.has_permission('employees.view')
         or assigned_to in (select e.id from public.employees e where e.profile_id = auth.uid())));
select public._policy('tasks', 'insert', 'employees.manage');
create policy tasks_update on public.tasks for update to authenticated
  using (org_id = public.current_org_id() and (public.has_permission('employees.manage')
         or assigned_to in (select e.id from public.employees e where e.profile_id = auth.uid())))
  with check (org_id = public.current_org_id());
select public._policy('integration_sync_log', 'select', 'settings.manage');

drop function public._policy(text, text, text, text);

-- ---------------------------------------------------------------------
-- Masquage des coûts : privilèges colonnes
-- Un caissier voit les prix de vente mais jamais les coûts d'achat ni les
-- marges. Les coûts sont exposés via les vues ci-dessous, filtrées par
-- la permission products.cost.view / finance.view.
-- ---------------------------------------------------------------------
revoke select, insert, update on public.product_variants from authenticated;
grant select (id, org_id, product_id, sku, barcode, storage, color, condition, sale_price, promo_price, alert_threshold,
              shopify_variant_id, archived_at, created_at, updated_at) on public.product_variants to authenticated;
grant insert (org_id, product_id, sku, barcode, storage, color, condition, sale_price, promo_price, alert_threshold,
              shopify_variant_id) on public.product_variants to authenticated;
grant update (sku, barcode, storage, color, condition, sale_price, promo_price, alert_threshold, shopify_variant_id, archived_at)
  on public.product_variants to authenticated;

revoke select on public.serial_numbers from authenticated;
grant select (id, org_id, variant_id, store_id, imei1, imei2, serial_number, condition, condition_notes, received_at,
              supplier_id, purchase_item_id, status, created_at, updated_at) on public.serial_numbers to authenticated;

revoke select on public.sales from authenticated;
grant select (id, org_id, store_id, reference, customer_id, channel, with_delivery, status, sold_at, seller_id, subtotal,
              discount_total, delivery_fee, total, amount_paid, balance_due, due_date, order_id, notes, cancelled_at,
              cancelled_by, cancellation_reason, created_at) on public.sales to authenticated;

revoke select on public.sale_items from authenticated;
grant select (id, sale_id, variant_id, serial_number_id, description, quantity, unit_price, discount, line_total)
  on public.sale_items to authenticated;

-- Écritures uniquement via RPC sur les tables comptables
revoke insert, update, delete on public.stock_levels, public.stock_movements, public.serial_numbers, public.sales,
  public.sale_items, public.payments, public.account_transactions, public.expenses, public.other_incomes,
  public.warranties, public.audit_logs, public.document_counters, public.price_history, public.stock_reservations
  from authenticated;
-- Pas de suppression physique sur les données métier
revoke delete on all tables in schema public from authenticated;
grant delete on public.inventory_count_lines, public.purchase_items, public.order_items, public.role_permissions,
  public.profile_permission_overrides to authenticated;

-- ---------------------------------------------------------------------
-- Vues filtrées (exécutées avec les droits du propriétaire, filtrage
-- explicite par organisation et permission ; coûts masqués si non autorisé)
-- ---------------------------------------------------------------------
drop view if exists public.v_variant_stock;
create view public.v_variant_stock as
select v.id as variant_id, v.org_id, v.product_id, p.name as product_name, p.brand, p.category_id,
       c.name as category_name, v.sku, v.barcode, v.storage, v.color, v.condition,
       v.sale_price, v.promo_price, v.alert_threshold, p.is_serialized, p.photo_url,
       case when public.has_permission('products.cost.view') then v.cost_price end as cost_price,
       coalesce(sum(sl.on_hand),0)::int as on_hand,
       coalesce(sum(sl.reserved),0)::int as reserved,
       (coalesce(sum(sl.on_hand),0) - coalesce(sum(sl.reserved),0))::int as available,
       case when public.has_permission('products.cost.view')
            then (coalesce(sum(sl.on_hand),0) * v.cost_price)::numeric(16,0) end as stock_value,
       case when coalesce(sum(sl.on_hand),0) - coalesce(sum(sl.reserved),0) <= 0 then 'out'
            when coalesce(sum(sl.on_hand),0) - coalesce(sum(sl.reserved),0) <= v.alert_threshold then 'low'
            else 'ok' end as stock_status
from public.product_variants v
join public.products p on p.id = v.product_id
join public.categories c on c.id = p.category_id
left join public.stock_levels sl on sl.variant_id = v.id
where v.archived_at is null and p.archived_at is null
  and v.org_id = public.current_org_id() and public.has_permission('products.view')
group by v.id, p.id, c.id;

create view public.v_sales_finance as
select s.id, s.org_id, s.reference, s.sold_at, s.status, s.customer_id, s.seller_id, s.channel,
       s.total, s.delivery_fee, s.cogs, s.gross_margin, s.amount_paid, s.balance_due
from public.sales s
where s.org_id = public.current_org_id() and public.has_permission('finance.view');

revoke all on public.v_variant_stock, public.v_sales_finance from anon;
grant select on public.v_variant_stock, public.v_sales_finance to authenticated;

-- dashboard_summary lit v_variant_stock : la valeur du stock est donc
-- calculée avec le coût uniquement si l'utilisateur y a droit.
