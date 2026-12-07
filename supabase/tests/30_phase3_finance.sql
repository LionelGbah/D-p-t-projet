-- =====================================================================
-- Phase 3 — Finances et CRM (s'exécute après 20_phase2_purchasing.sql)
--   Comptable : dépenses, trésorerie, comptage de caisse, rapport
--   Équipe de vente : relances d'anniversaire avec accord du client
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
-- Comptable : dépenses
-- ---------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
set role authenticated;

select balance as cash0 from public.v_account_balances where name = 'Caisse boutique' \gset
select balance as bank0 from public.v_account_balances where name = 'Banque' \gset
select public.finance_report(date_trunc('month', now()), now() + interval '1 day') as r0 \gset

select pg_temp.refused(format($q$select public.record_expense((select id from public.expense_categories where name = 'Transport'),
  'Taxi livraison', %s, 'cash', (select id from public.financial_accounts where name = 'Caisse boutique'))$q$, :cash0 + 1),
  'Solde insuffisant', 'F1. dépense supérieure au contenu de la caisse refusée');
select pg_temp.refused($q$select public.record_expense((select id from public.expense_categories where name = 'Transport'),
  'Taxi', 5000, 'cash', (select id from public.financial_accounts where name = 'Caisse boutique'), current_date + 1)$q$,
  'futur', 'F1. dépense datée dans le futur refusée');
select pg_temp.refused($q$select public.record_expense((select id from public.expense_categories where name = 'Transport'),
  '  ', 5000, 'cash', (select id from public.financial_accounts where name = 'Caisse boutique'))$q$,
  'Libellé', 'F1. dépense sans libellé refusée');
select pg_temp.refused($q$select public.record_expense((select id from public.expense_categories where name = 'Transport'),
  'Taxi', 5000, 'cash', (select id from public.financial_accounts where name = 'Caisse boutique'), current_date, 'autre-org/facture.pdf')$q$,
  'Justificatif', 'F1. justificatif hors du dossier de l''organisation refusé');

-- Loyer (charge d'exploitation) et approvisionnement (hors charges) payés par la banque
select (public.record_expense((select id from public.expense_categories where name = 'Loyer'), 'Loyer boutique décembre', 300000,
  'bank_transfer', (select id from public.financial_accounts where name = 'Banque'), current_date,
  (select public.current_org_id()::text) || '/bail-decembre.pdf'))->>'expense_id' as rent \gset
select public.record_expense((select id from public.expense_categories where name = 'Approvisionnement'), 'Achat comptant de coques',
  40000, 'bank_transfer', (select id from public.financial_accounts where name = 'Banque'));
select public.record_other_income('Réparation écran (prestation)', 25000, (select id from public.financial_accounts where name = 'Caisse boutique'));

select public.finance_report(date_trunc('month', now()), now() + interval '1 day') as r1 \gset
select pg_temp.check(((:'r1'::jsonb)->>'operating_expenses')::numeric - ((:'r0'::jsonb)->>'operating_expenses')::numeric = 300000,
  'F2. le loyer compte dans les charges d''exploitation');
select pg_temp.check(((:'r1'::jsonb)->>'supply_expenses')::numeric - ((:'r0'::jsonb)->>'supply_expenses')::numeric = 40000
                     and ((:'r1'::jsonb)->>'operating_expenses')::numeric - ((:'r0'::jsonb)->>'operating_expenses')::numeric = 300000,
  'F2. l''approvisionnement est séparé des charges d''exploitation');
select pg_temp.check(((:'r1'::jsonb)->>'operating_result')::numeric
                       = ((:'r1'::jsonb)->>'gross_margin')::numeric - ((:'r1'::jsonb)->>'operating_expenses')::numeric
                     and ((:'r1'::jsonb)->>'net_result')::numeric
                       = ((:'r1'::jsonb)->>'operating_result')::numeric + ((:'r1'::jsonb)->>'other_income')::numeric,
  'F3. résultat opérationnel = marge brute − charges ; résultat net = + autres revenus');
select pg_temp.check(((:'r1'::jsonb)->>'other_income')::numeric - ((:'r0'::jsonb)->>'other_income')::numeric = 25000,
  'F3. autre revenu (prestation) comptabilisé hors chiffre d''affaires');
select pg_temp.check(((:'r1'::jsonb)->>'revenue') = ((:'r0'::jsonb)->>'revenue'),
  'F3. dépenses et autres revenus ne modifient pas le chiffre d''affaires');
select pg_temp.check((select (d->>'revenue') = ((:'r1'::jsonb)->>'revenue') and (d->>'cash_available') = ((:'r1'::jsonb)->>'cash_available')
                      from (select public.dashboard_summary(date_trunc('month', now()), now() + interval '1 day') d) x),
  'F3. rapport financier et tableau de bord concordent (CA, trésorerie)');
select pg_temp.check((select balance from public.v_account_balances where name = 'Banque') = :bank0 - 340000,
  'F4. banque débitée de 340 000 (loyer + approvisionnement)');

-- Virement : la trésorerie totale ne bouge pas, le rapport non plus
select public.transfer_funds((select id from public.financial_accounts where name = 'Caisse boutique'),
                             (select id from public.financial_accounts where name = 'Banque'), 20000, 'Versement banque');
select public.finance_report(date_trunc('month', now()), now() + interval '1 day') as r2 \gset
select pg_temp.check(((:'r2'::jsonb)->>'cash_available') = ((:'r1'::jsonb)->>'cash_available')
                     and ((:'r2'::jsonb)->>'operating_expenses') = ((:'r1'::jsonb)->>'operating_expenses')
                     and ((:'r2'::jsonb)->>'disbursed') = ((:'r1'::jsonb)->>'disbursed'),
  'F5. virement interne : ni dépense, ni décaissement, trésorerie inchangée');

-- Annulation d'une dépense : le compte est recrédité, le rapport corrigé
select public.cancel_expense(:'rent', 'Saisie en double');
select pg_temp.check((select balance from public.v_account_balances where name = 'Banque') = :bank0 - 40000 + 20000,
  'F6. dépense annulée : banque recréditée');
select pg_temp.check((public.finance_report(date_trunc('month', now()), now() + interval '1 day')->>'operating_expenses')::numeric
                     = ((:'r0'::jsonb)->>'operating_expenses')::numeric, 'F6. dépense annulée retirée des charges');

-- ---------------------------------------------------------------------
-- Comptage de caisse
-- ---------------------------------------------------------------------
select balance as cash1 from public.v_account_balances where name = 'Caisse boutique' \gset
select pg_temp.refused(format($q$select public.adjust_account_balance((select id from public.financial_accounts where name = 'Caisse boutique'), %s, 'x')$q$, :cash1),
  'Aucun écart', 'F7. comptage sans écart : rien à régulariser');
select pg_temp.refused(format($q$select public.adjust_account_balance((select id from public.financial_accounts where name = 'Caisse boutique'), %s, '')$q$, :cash1 - 5000),
  'Motif', 'F7. régularisation sans motif refusée');
select (public.adjust_account_balance((select id from public.financial_accounts where name = 'Caisse boutique'), :cash1 - 5000,
  'Comptage du soir : manque 5 000'))->>'difference' as diff \gset
select pg_temp.check(:diff = -5000 and (select balance from public.v_account_balances where name = 'Caisse boutique') = :cash1 - 5000,
  'F7. écart de caisse de −5 000 enregistré, solde = montant compté');
reset role;
select pg_temp.check((select count(*) = 1 from public.audit_logs where action = 'treasury.adjust'), 'F7. régularisation tracée dans le journal d''audit');
set role authenticated;

-- ---------------------------------------------------------------------
-- Comptes configurables
-- ---------------------------------------------------------------------
insert into public.financial_accounts (org_id, name, account_type) values (public.current_org_id(), 'Moov Money', 'other');
select public.set_opening_balance((select id from public.financial_accounts where name = 'Moov Money'), 15000);
select pg_temp.refused($q$update public.financial_accounts set is_active = false where name = 'Moov Money'$q$,
  'Videz le compte', 'F8. compte non vide : désactivation refusée');
select public.transfer_funds((select id from public.financial_accounts where name = 'Moov Money'),
                             (select id from public.financial_accounts where name = 'Banque'), 15000, 'Clôture Moov');
update public.financial_accounts set is_active = false where name = 'Moov Money';
select pg_temp.check((select not is_active from public.financial_accounts where name = 'Moov Money'), 'F8. compte vidé puis désactivé');
select pg_temp.refused($q$select public.record_other_income('x', 1000, (select id from public.financial_accounts where name = 'Moov Money'))$q$,
  'désactivé', 'F8. compte désactivé : plus d''opération possible');

-- Paiement fournisseur en espèces au-delà du contenu de la caisse
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select (public.create_purchase(jsonb_build_object(
  'supplier_id', (select id from public.suppliers where name = 'Abidjan Tech Distribution'),
  'items', jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'IP15P-256-NT-N'),
                                                'quantity', 5, 'unit_cost', 700000)))))->>'purchase_id' as po3 \gset
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select pg_temp.refused(format($q$select public.pay_supplier(%L, 'cash', (select id from public.financial_accounts where name = 'Caisse boutique'),
  (select balance from public.v_account_balances where name = 'Caisse boutique') + 1)$q$, :'po3'),
  'Solde insuffisant', 'F9. paiement fournisseur en espèces au-delà de la caisse refusé');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.cancel_purchase(:'po3', 'Test');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');

-- ---------------------------------------------------------------------
-- Créances clients
-- ---------------------------------------------------------------------
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select (public.create_sale(jsonb_build_object(
  'customer_id', (select id from public.customers where phone = '0707070707'), 'due_date', current_date + 15,
  'items', jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'quantity', 1)),
  'payments', jsonb_build_array(jsonb_build_object('method', 'cash', 'account_id',
     (select id from public.financial_accounts where name = 'Caisse boutique'), 'amount', 5000)))))->>'reference' as credit_ref \gset
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select pg_temp.check((select bool_or(x->>'reference' = :'credit_ref' and (x->>'balance_due')::numeric > 0 and not (x->>'overdue')::boolean
                                    and x->>'customer_name' = 'Koffi Yao')
                      from jsonb_array_elements(public.list_receivables()) x),
  'F10. vente à crédit listée dans les créances (client, reste dû, échéance non dépassée)');
select pg_temp.check((select sum((x->>'balance_due')::numeric) from jsonb_array_elements(public.list_receivables()) x)
                     = (public.finance_report(now() - interval '1 day', now() + interval '1 day')->>'receivables')::numeric
                     and (select sum((x->>'amount')::numeric) from jsonb_array_elements(public.finance_report(now(), now())->'receivables_aging') x)
                       = (public.finance_report(now(), now())->>'receivables')::numeric,
  'F10. total des créances = liste détaillée = somme des tranches d''ancienneté');

-- Le comptable peut tracer un rappel de solde, pas une offre commerciale
-- (il ne lit pas le fichier clients : l'identifiant vient de la liste des créances)
select x->>'customer_id' as koffi from jsonb_array_elements(public.list_receivables()) x where x->>'reference' = :'credit_ref' \gset
select public.log_customer_followup(:'koffi', 'debt', 'whatsapp', null, 'Rappel solde');
select pg_temp.check((select (x->>'last_reminder_at') is not null from jsonb_array_elements(public.list_receivables()) x
                      where x->>'reference' = :'credit_ref'), 'F11. rappel de solde tracé sur la créance');
select pg_temp.refused(format($q$select public.log_customer_followup(%L, 'offer', 'whatsapp')$q$, :'koffi'),
  'Permission', 'F11. le comptable ne peut pas envoyer d''offre commerciale');

-- ---------------------------------------------------------------------
-- CRM : anniversaires et relances
-- ---------------------------------------------------------------------
reset role;
update public.customers set birth_date = (current_date - interval '30 years')::date, marketing_opt_in = false where phone = '0707070707';
insert into public.customers (org_id, first_name, last_name, phone, birth_date, marketing_opt_in)
select org_id, 'Aya', 'Koné', '0505050505', (current_date + 1 - interval '25 years')::date, true from public.customers where phone = '0707070707';
insert into public.customers (org_id, first_name, last_name, phone, birth_date)
select org_id, 'Yao', 'Loin', '0101010101', (current_date + 60 - interval '40 years')::date from public.customers where phone = '0707070707';

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
set role authenticated;
select public.upcoming_birthdays(30) as bd \gset
select pg_temp.check((select (x->>'days_until')::int = 0 and (x->>'turning')::int = 30 and (x->>'purchases')::int >= 1
                             and jsonb_array_length(x->'devices') = 0 and (x->>'balance_due')::numeric > 0
                      from jsonb_array_elements(:'bd'::jsonb) x where x->>'phone' = '0707070707'),
  'C1. anniversaire du jour détecté (30 ans), avec historique (iPhone vendu puis annulé : non listé) et solde dû');
select pg_temp.check((select (x->>'days_until')::int = 1 from jsonb_array_elements(:'bd'::jsonb) x where x->>'phone' = '0505050505')
                     and not exists (select 1 from jsonb_array_elements(:'bd'::jsonb) x where x->>'phone' = '0101010101'),
  'C1. anniversaire de demain listé, celui dans 60 jours exclu de la fenêtre de 30 jours');
select pg_temp.check((select (x->>'phone') = '0707070707' from jsonb_array_elements(:'bd'::jsonb) x limit 1),
  'C1. tri par date la plus proche');

select pg_temp.refused($q$select public.log_customer_followup((select id from public.customers where phone = '0707070707'), 'birthday', 'whatsapp', 'Verre trempé offert')$q$,
  'accord', 'C2. offre refusée sans accord du client (consentement)');
update public.customers set marketing_opt_in = true where phone = '0707070707';
select public.log_customer_followup((select id from public.customers where phone = '0707070707'), 'birthday', 'whatsapp',
  'Verre trempé offert', 'Joyeux anniversaire Koffi !');
select pg_temp.check((select (x->>'last_birthday_followup') is not null from jsonb_array_elements(public.upcoming_birthdays(30)) x
                      where x->>'phone' = '0707070707'), 'C2. relance d''anniversaire enregistrée par la caissière');
select pg_temp.check((select not (x->>'converted')::boolean from jsonb_array_elements(public.list_followups(
                        (select id from public.customers where phone = '0707070707'))) x where x->>'kind' = 'birthday'),
  'C3. relance pas encore convertie');

-- Le client vient en boutique : la relance est convertie
select public.create_sale(jsonb_build_object(
  'customer_id', (select id from public.customers where phone = '0707070707'),
  'items', jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'CHG-USBC-20W'), 'quantity', 1)),
  'payments', jsonb_build_array(jsonb_build_object('method', 'cash', 'account_id',
     (select id from public.financial_accounts where name = 'Caisse boutique'), 'amount',
     (select coalesce(promo_price, sale_price) from public.product_variants where sku = 'CHG-USBC-20W')))));
select pg_temp.check((select (x->>'converted')::boolean and (x->>'converted_amount')::numeric > 0
                      from jsonb_array_elements(public.list_followups((select id from public.customers where phone = '0707070707'))) x
                      where x->>'kind' = 'birthday'), 'C3. achat dans les 30 jours : relance convertie avec le montant');

select pg_temp.refused($q$update public.customer_followups set offer = 'autre'$q$, 'permission', 'C4. journal des relances non modifiable');
select pg_temp.refused($q$select public.finance_report(now(), now())$q$, 'Permission', 'C5. la caissière n''a pas accès au rapport financier');
select pg_temp.refused($q$select public.list_receivables()$q$, 'Permission', 'C5. la caissière n''a pas accès à la liste des créances');

reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.customer_followups)
                     and jsonb_array_length(public.upcoming_birthdays(366)) = 0,
  'C6. une autre organisation ne voit ni relances ni anniversaires');
reset role;
