-- =====================================================================
-- IDEBA OS — Phase 3 : finances (rapport, créances, trésorerie)
--            + CRM : anniversaires et relances commerciales
--
-- Rappel des principes (cahier des charges, module 6) :
--   chiffre d'affaires (date de vente) ≠ encaissements (date de paiement)
--   ≠ dépenses (date de dépense) ≠ trésorerie disponible ≠ bénéfice.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Trésorerie : un compte de caisse ou de mobile money ne peut pas
-- devenir négatif (l'argent n'existe pas). Seule la banque peut être
-- à découvert.
-- ---------------------------------------------------------------------
create or replace function public.assert_account_funds(p_account_id uuid, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
declare v_a public.financial_accounts; v_bal numeric;
begin
  select * into v_a from public.financial_accounts where id = p_account_id for update;
  if not found then raise exception 'Compte introuvable'; end if;
  if not v_a.is_active then raise exception 'Le compte « % » est désactivé', v_a.name; end if;
  if v_a.account_type = 'bank' then return; end if;
  select coalesce(sum(amount), 0) into v_bal from public.account_transactions where account_id = p_account_id;
  if v_bal < p_amount then
    raise exception 'Solde insuffisant sur « % » : % FCFA disponibles', v_a.name, to_char(v_bal, 'FM999G999G999G990');
  end if;
end $$;
revoke execute on function public.assert_account_funds(uuid, numeric) from public, anon, authenticated;

-- Dépense : mêmes règles qu'avant + contrôles de saisie et de solde.
create or replace function public.record_expense(p_category_id uuid, p_description text, p_amount numeric,
                                                 p_method public.payment_method, p_account_id uuid,
                                                 p_expense_date date default current_date, p_receipt_url text default null,
                                                 p_supplier_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v_id uuid; v_ref text;
begin
  perform public.require_permission('finance.expenses.create');
  perform public.assert_same_org('public.expense_categories', p_category_id);
  perform public.assert_same_org('public.financial_accounts', p_account_id);
  if coalesce(trim(p_description), '') = '' then raise exception 'Libellé de la dépense obligatoire'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Montant invalide'; end if;
  if p_expense_date > current_date then raise exception 'La date de dépense ne peut pas être dans le futur'; end if;
  if p_receipt_url is not null and p_receipt_url not like v_org::text || '/%' then
    raise exception 'Justificatif invalide';
  end if;
  perform public.assert_account_funds(p_account_id, p_amount);
  v_ref := public.next_reference('DEP');
  insert into public.expenses (org_id, store_id, reference, category_id, description, amount, expense_date, method, account_id,
                               supplier_id, receipt_url)
  values (v_org, public.current_store_id(), v_ref, p_category_id, trim(p_description), p_amount, p_expense_date, p_method, p_account_id,
          p_supplier_id, p_receipt_url)
  returning id into v_id;
  insert into public.account_transactions (org_id, account_id, kind, amount, occurred_at, description, reference, source_table, source_id)
  values (v_org, p_account_id, 'expense', -p_amount, p_expense_date::timestamptz, trim(p_description), v_ref, 'expenses', v_id);
  return jsonb_build_object('expense_id', v_id, 'reference', v_ref);
end $$;

-- Paiement fournisseur : ajoute le contrôle de solde du compte débité.
create or replace function public.pay_supplier(p_purchase_id uuid, p_method public.payment_method, p_account_id uuid,
                                               p_amount numeric, p_external_reference text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_p public.purchases;
begin
  perform public.require_permission('purchases.pay');
  select * into v_p from public.purchases where id = p_purchase_id and org_id = public.current_org_id() for update;
  if not found then raise exception 'Achat introuvable'; end if;
  if v_p.status = 'cancelled' then raise exception 'Commande annulée'; end if;
  if p_amount <= 0 or p_amount > v_p.balance_due then raise exception 'Montant invalide : reste dû %', v_p.balance_due; end if;
  perform public.assert_same_org('public.financial_accounts', p_account_id);
  perform public.assert_account_funds(p_account_id, p_amount);
  insert into public.payments (org_id, direction, purchase_id, method, account_id, amount, external_reference, note)
  values (v_p.org_id, 'out', p_purchase_id, p_method, p_account_id, p_amount, p_external_reference, 'Paiement ' || v_p.reference);
  return jsonb_build_object('balance_due', v_p.balance_due - p_amount);
end $$;

-- Autre revenu : libellé obligatoire, pas de date future.
create or replace function public.record_other_income(p_label text, p_amount numeric, p_account_id uuid,
                                                      p_received_at timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v_id uuid; v_ref text;
begin
  perform public.require_permission('finance.treasury.manage');
  perform public.assert_same_org('public.financial_accounts', p_account_id);
  if coalesce(trim(p_label), '') = '' then raise exception 'Libellé obligatoire'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Montant invalide'; end if;
  if p_received_at > now() + interval '1 hour' then raise exception 'La date ne peut pas être dans le futur'; end if;
  v_ref := public.next_reference('REV');
  insert into public.other_incomes (org_id, reference, label, amount, received_at, account_id)
  values (v_org, v_ref, trim(p_label), p_amount, p_received_at, p_account_id) returning id into v_id;
  insert into public.account_transactions (org_id, account_id, kind, amount, occurred_at, description, reference, source_table, source_id)
  values (v_org, p_account_id, 'other_income', p_amount, p_received_at, trim(p_label), v_ref, 'other_incomes', v_id);
  return jsonb_build_object('reference', v_ref);
end $$;

-- Comptage de caisse / rapprochement : enregistre l'écart entre le solde
-- théorique et le solde réellement constaté. Motif obligatoire, tracé.
create or replace function public.adjust_account_balance(p_account_id uuid, p_counted numeric, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v_bal numeric; v_diff numeric; v_ref text;
begin
  perform public.require_permission('finance.treasury.manage');
  perform public.assert_same_org('public.financial_accounts', p_account_id);
  if coalesce(trim(p_reason), '') = '' then raise exception 'Motif obligatoire'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Montant constaté invalide'; end if;
  perform 1 from public.financial_accounts where id = p_account_id for update;
  select coalesce(sum(amount), 0) into v_bal from public.account_transactions where account_id = p_account_id;
  v_diff := p_counted - v_bal;
  if v_diff = 0 then raise exception 'Aucun écart : le solde constaté correspond au solde théorique'; end if;
  v_ref := public.next_reference('AJT');
  insert into public.account_transactions (org_id, account_id, kind, amount, description, reference)
  values (v_org, p_account_id, 'adjustment', v_diff, 'Régularisation : ' || trim(p_reason), v_ref);
  perform public.log_audit('treasury.adjust', 'financial_accounts', p_account_id::text,
                           jsonb_build_object('balance', v_bal), jsonb_build_object('counted', p_counted, 'reason', p_reason));
  return jsonb_build_object('reference', v_ref, 'difference', v_diff, 'previous_balance', v_bal);
end $$;

-- Un compte ne peut être désactivé que vide.
create or replace function public.tg_account_deactivate() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_bal numeric;
begin
  if old.is_active and not new.is_active then
    select coalesce(sum(amount), 0) into v_bal from public.account_transactions where account_id = new.id;
    if v_bal <> 0 then raise exception 'Videz le compte (virement) avant de le désactiver : solde %', v_bal; end if;
  end if;
  if new.org_id <> old.org_id then raise exception 'Organisation non modifiable'; end if;
  return new;
end $$;
create trigger financial_accounts_deactivate before update on public.financial_accounts
  for each row execute function public.tg_account_deactivate();

-- Aucune opération (vente, dépense, virement…) sur un compte désactivé.
create or replace function public.tg_account_tx_active() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_a public.financial_accounts;
begin
  select * into v_a from public.financial_accounts where id = new.account_id;
  if not v_a.is_active then raise exception 'Le compte « % » est désactivé', v_a.name; end if;
  if v_a.org_id <> new.org_id then raise exception 'Compte d''une autre organisation'; end if;
  return new;
end $$;
create trigger account_transactions_active before insert on public.account_transactions
  for each row execute function public.tg_account_tx_active();

-- ---------------------------------------------------------------------
-- Rapport financier sur une période
-- ---------------------------------------------------------------------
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
      (select coalesce(sum(amount), 0) from public.other_incomes where org_id = v_org and received_at >= p_from and received_at < p_to) as other_income
  )
  select jsonb_build_object(
    'revenue', k.revenue, 'sales_count', k.sales_count, 'delivery_fees', k.delivery_fees, 'cogs', k.cogs,
    'gross_margin', k.gross_margin, 'operating_expenses', k.operating_expenses, 'supply_expenses', k.supply_expenses,
    'other_income', k.other_income,
    'operating_result', k.gross_margin - k.operating_expenses,
    'net_result', k.gross_margin - k.operating_expenses + k.other_income,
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

-- Créances clients : ventes confirmées avec un reste à payer.
create or replace function public.list_receivables() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.require_permission('finance.view');
  select coalesce(jsonb_agg(x order by x.sold_at), '[]') into v from (
    select s.id as sale_id, s.reference, s.sold_at, coalesce(s.due_date, (s.sold_at + interval '30 days')::date) as due_date,
           s.due_date is not null as due_date_set, s.total, s.amount_paid, s.balance_due,
           current_date - s.sold_at::date as days_old,
           coalesce(s.due_date, (s.sold_at + interval '30 days')::date) < current_date as overdue,
           c.id as customer_id, trim(concat_ws(' ', c.first_name, c.last_name)) as customer_name, c.phone as customer_phone,
           (select max(f.created_at) from public.customer_followups f where f.customer_id = c.id and f.kind = 'debt') as last_reminder_at
    from public.sales s left join public.customers c on c.id = s.customer_id
    where s.org_id = public.current_org_id() and s.status = 'confirmed' and s.balance_due > 0
  ) x;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- CRM : relances clients (anniversaires, offres, rappels de solde)
-- Journal en ajout seul : on sait qui a été contacté, quand, pour quoi,
-- et si la relance a été suivie d'un achat (conversion calculée).
-- ---------------------------------------------------------------------
create table public.customer_followups (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id),
  customer_id  uuid not null references public.customers(id),
  kind         text not null check (kind in ('birthday', 'offer', 'debt', 'after_sale', 'other')),
  channel      text not null check (channel in ('whatsapp', 'sms', 'call', 'in_store', 'email')),
  offer        text,
  message      text,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now()
);
create index customer_followups_customer_idx on public.customer_followups (customer_id, created_at desc);
create index customer_followups_org_idx on public.customer_followups (org_id, created_at desc);
create trigger customer_followups_immutable before update or delete on public.customer_followups
  for each row execute function public.tg_forbid_mutation();
alter table public.customer_followups enable row level security;
create policy customer_followups_select on public.customer_followups for select to authenticated
  using (org_id = public.current_org_id() and (public.has_permission('customers.view') or public.has_permission('finance.view')));
revoke insert, update, delete on public.customer_followups from authenticated, anon;

create or replace function public.log_customer_followup(p_customer_id uuid, p_kind text, p_channel text,
                                                        p_offer text default null, p_message text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_c public.customers;
begin
  -- Relance de solde : comptable autorisé ; relances commerciales : équipe de vente.
  if p_kind = 'debt' then
    if not (public.has_permission('customers.manage') or public.has_permission('finance.view')) then
      perform public.require_permission('customers.manage');
    end if;
  else
    perform public.require_permission('customers.manage');
  end if;
  select * into v_c from public.customers where id = p_customer_id and org_id = public.current_org_id();
  if not found then raise exception 'Client introuvable'; end if;
  -- Offres commerciales : uniquement aux clients qui ont donné leur accord.
  if p_kind in ('birthday', 'offer') and not v_c.marketing_opt_in then
    raise exception 'Ce client n''a pas accepté de recevoir des offres : recueillez d''abord son accord';
  end if;
  insert into public.customer_followups (org_id, customer_id, kind, channel, offer, message)
  values (v_c.org_id, p_customer_id, p_kind, p_channel, nullif(trim(p_offer), ''), nullif(trim(p_message), ''))
  returning id into v_id;
  return v_id;
end $$;

-- Relances avec leur résultat : achat dans les 30 jours qui suivent.
create or replace function public.list_followups(p_customer_id uuid default null, p_from timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not (public.has_permission('customers.view') or public.has_permission('finance.view')) then
    perform public.require_permission('customers.view');
  end if;
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]') into v from (
    select f.id, f.customer_id, trim(concat_ws(' ', c.first_name, c.last_name)) as customer_name, f.kind, f.channel, f.offer,
           f.message, f.created_at, p.full_name as created_by_name,
           conv.n > 0 as converted, conv.amount as converted_amount
    from public.customer_followups f
    join public.customers c on c.id = f.customer_id
    left join public.profiles p on p.id = f.created_by
    cross join lateral (
      select count(*) as n, coalesce(sum(s.total), 0) as amount from public.sales s
      where s.customer_id = f.customer_id and s.status = 'confirmed'
        and s.sold_at >= f.created_at and s.sold_at < f.created_at + interval '30 days') conv
    where f.org_id = public.current_org_id()
      and (p_customer_id is null or f.customer_id = p_customer_id)
      and (p_from is null or f.created_at >= p_from)
    limit 500
  ) x;
  return v;
end $$;

-- Anniversaires des N prochains jours, avec ce qu'il faut pour une offre
-- sur mesure : historique, appareils possédés, garanties, dernière relance.
create or replace function public.upcoming_birthdays(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.require_permission('customers.view');
  if p_days < 0 or p_days > 366 then raise exception 'Période invalide'; end if;
  select coalesce(jsonb_agg(x order by x.days_until, x.last_name), '[]') into v from (
    select c.id as customer_id, c.first_name, c.last_name, c.phone, c.commune, c.birth_date, c.marketing_opt_in, c.notes, c.preferences,
           nb.next_birthday, nb.next_birthday - current_date as days_until,
           extract(year from age(nb.next_birthday, c.birth_date))::int as turning,
           st.purchases, st.total_spent, st.balance_due, st.last_purchase_at,
           (select coalesce(jsonb_agg(d order by d.sold_at desc), '[]') from (
              select si.description as label, s.sold_at, pr.brand, cat.slug as category
              from public.sale_items si join public.sales s on s.id = si.sale_id
              join public.product_variants pv on pv.id = si.variant_id join public.products pr on pr.id = pv.product_id
              join public.categories cat on cat.id = pr.category_id
              where s.customer_id = c.id and s.status = 'confirmed' and si.serial_number_id is not null
              order by s.sold_at desc limit 3) d) as devices,
           (select min(w.expires_at) from public.warranties w where w.customer_id = c.id and w.status = 'active'
              and w.expires_at >= current_date) as next_warranty_expiry,
           (select max(f.created_at) from public.customer_followups f where f.customer_id = c.id and f.kind = 'birthday') as last_birthday_followup
    from public.customers c
    cross join lateral (
      select (c.birth_date + make_interval(years => date_part('year', age(current_date, c.birth_date))::int))::date as this_year) y
    cross join lateral (
      select case when y.this_year = current_date then y.this_year
                  else (c.birth_date + make_interval(years => date_part('year', age(current_date, c.birth_date))::int + 1))::date
             end as next_birthday) nb
    cross join lateral (
      select count(*) as purchases, coalesce(sum(total), 0) as total_spent, coalesce(sum(balance_due), 0) as balance_due,
             max(sold_at) as last_purchase_at
      from public.sales where customer_id = c.id and status = 'confirmed') st
    where c.org_id = public.current_org_id() and c.birth_date is not null
      and nb.next_birthday <= current_date + p_days
  ) x;
  return v;
end $$;

-- Paramètres CRM par défaut (modifiables par la direction).
-- L'offre d'anniversaire est un cadeau, pas une remise : toute remise reste
-- une décision du Directeur général (sales.discount.override).
insert into public.settings (org_id, key, value)
select id, 'crm.birthday_offer', '"un verre trempé offert pour tout achat en boutique ce mois-ci"'::jsonb from public.organizations
on conflict do nothing;
insert into public.settings (org_id, key, value)
select id, 'crm.birthday_message',
  '"Joyeux anniversaire {prenom} ! Toute l''équipe IDEBA TECH vous souhaite une excellente année. Pour l''occasion : {offre}. À très vite en boutique à Treichville !"'::jsonb
from public.organizations
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Justificatifs de dépenses : stockage privé, rangé par organisation
-- (chemin « <org_id>/<fichier> »). Créé seulement sur Supabase.
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('justificatifs', 'justificatifs', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
    on conflict (id) do nothing;
    execute $p$create policy justificatifs_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'justificatifs' and (storage.foldername(name))[1] = public.current_org_id()::text
                  and public.has_permission('finance.expenses.create'))$p$;
    execute $p$create policy justificatifs_select on storage.objects for select to authenticated
      using (bucket_id = 'justificatifs' and (storage.foldername(name))[1] = public.current_org_id()::text
             and public.has_permission('finance.view'))$p$;
  end if;
end $$;

-- Droits d'exécution
revoke execute on function public.finance_report(timestamptz, timestamptz), public.list_receivables(),
  public.log_customer_followup(uuid, text, text, text, text), public.list_followups(uuid, timestamptz),
  public.upcoming_birthdays(int), public.adjust_account_balance(uuid, numeric, text) from public, anon;
grant execute on function public.finance_report(timestamptz, timestamptz), public.list_receivables(),
  public.log_customer_followup(uuid, text, text, text, text), public.list_followups(uuid, timestamptz),
  public.upcoming_birthdays(int), public.adjust_account_balance(uuid, numeric, text) to authenticated;
