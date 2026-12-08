-- =====================================================================
-- Échange d'un appareil sous garantie (s'exécute après 90_company_stamp.sql)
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

-- ---------------------------------------------------------------------
-- Préparation (directeur) : 3 iPhone 14 en stock, un vendu puis déposé en SAV sous garantie
-- ---------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
insert into public.product_variants (org_id, product_id, sku, storage, color, condition, sale_price)
select public.current_org_id(), id, 'IP15P-256-BLEU-NEUF', '256 Go', 'Bleu', 'new', 800000 from public.products where name = 'iPhone 15 Pro';
select public.stock_entry((select id from public.product_variants where sku = 'IP15P-256-BLEU-NEUF'), 3, 650000, 'Arrivage échange',
  '[{"imei1":"361111111111111"},{"imei1":"362222222222222"},{"imei1":"363333333333333"}]'::jsonb, null, false);
insert into public.customers (org_id, first_name, last_name, phone) values (public.current_org_id(), 'Koffi', 'Yao', '0177665544');
select public.create_sale(jsonb_build_object('customer_id', (select id from public.customers where phone = '0177665544'),
  'items', jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'IP15P-256-BLEU-NEUF'),
                       'serial_number_id', (select id from public.serial_numbers where imei1 = '361111111111111'))),
  'payments', jsonb_build_array(jsonb_build_object('method', 'cash',
    'account_id', (select id from public.financial_accounts where name = 'Caisse boutique'), 'amount', 800000))));
select public.create_service_ticket(jsonb_build_object(
  'serial_number_id', (select id from public.serial_numbers where imei1 = '361111111111111'), 'issue', 'Carte mère HS')) ->> 'ticket_id' as tk \gset
select public.finance_report(date_trunc('month', now()), date_trunc('month', now()) + interval '1 month') as fin_before \gset
select id as new_serial from public.serial_numbers where imei1 = '362222222222222' \gset
select id as old_serial from public.serial_numbers where imei1 = '361111111111111' \gset
select expires_at as old_expiry from public.warranties where serial_number_id = :'old_serial' \gset

-- X1. Pas d'échange avant le diagnostic
select pg_temp.refused(format('select public.exchange_service_device(%L, %L, %L)', :'tk', :'new_serial', 'Carte mère'),
  'diagnostic ou la réparation', 'X1. échange refusé tant que le dossier n''est pas en diagnostic');
select public.update_service_ticket(:'tk', '{"status": "diagnosing"}');

-- X2. Motif obligatoire
select pg_temp.refused(format('select public.exchange_service_device(%L, %L, %L)', :'tk', :'new_serial', ' '),
  'Motif obligatoire', 'X2. échange sans motif refusé');

-- X3. Un appareil vendu ou l'appareil lui-même ne peut pas servir de remplacement
select pg_temp.refused(format('select public.exchange_service_device(%L, %L, %L)', :'tk', :'old_serial', 'Carte mère'),
  'autre appareil', 'X3. remplacement par le même appareil refusé');

-- X4. Gérer le SAV ne suffit pas : l'échange demande service.exchange
reset role;
insert into public.role_permissions (role_id, permission_code)
select role_id, 'service.manage' from public.profiles where id = '00000000-0000-0000-0000-0000000000c1' on conflict do nothing;
insert into public.role_permissions (role_id, permission_code)
select role_id, 'service.view' from public.profiles where id = '00000000-0000-0000-0000-0000000000c1' on conflict do nothing;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
set role authenticated;
select pg_temp.refused(format('select public.exchange_service_device(%L, %L, %L)', :'tk', :'new_serial', 'Carte mère'),
  'Permission refusée', 'X4. caissière avec droits SAV : échange refusé sans service.exchange');
reset role;
delete from public.role_permissions where permission_code in ('service.manage', 'service.view')
  and role_id = (select role_id from public.profiles where id = '00000000-0000-0000-0000-0000000000c1');

-- X5. Échange par le directeur
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select public.exchange_service_device(:'tk', :'new_serial', 'Carte mère hors service, non réparable') as ex \gset
reset role;
select pg_temp.check((select on_hand from public.stock_levels where variant_id = (select id from public.product_variants where sku = 'IP15P-256-BLEU-NEUF')) = 1,
  'X5. stock vendable : 2 → 1 (remplacement sorti, défectueux mis à l''écart)');
select pg_temp.check((select status from public.serial_numbers where id = :'old_serial') = 'damaged'
  and (select status from public.serial_numbers where id = :'new_serial') = 'sold', 'X6. ancien IMEI « endommagé », nouvel IMEI « vendu »');
select pg_temp.check((select status from public.warranties where serial_number_id = :'old_serial') = 'void'
  and (select expires_at from public.warranties where serial_number_id = :'new_serial' and status = 'active') = :'old_expiry'::date,
  'X7. garantie transférée sur le nouvel IMEI avec la même échéance');
select pg_temp.check((select status = 'ready' and ticket_type = 'exchange' and cost = 650000 and replacement_serial_id = :'new_serial'::uuid
  from public.service_tickets where id = :'tk'), 'X8. dossier prêt, de type échange, coût = coût de l''appareil donné');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select pg_temp.refused(format('select public.update_service_ticket(%L, %L)', :'tk', '{"status": "in_repair"}'),
  'ne peut plus qu', 'X8b. après l''échange, retour en réparation impossible');
reset role;

-- X9. Compte de résultat : coût de l'échange déduit du résultat net
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select public.finance_report(date_trunc('month', now()), date_trunc('month', now()) + interval '1 month') as fin_after \gset
select pg_temp.check((:'fin_after'::jsonb->>'warranty_exchange_cost')::numeric - (:'fin_before'::jsonb->>'warranty_exchange_cost')::numeric = 650000
  and (:'fin_after'::jsonb->>'net_result')::numeric = (:'fin_after'::jsonb->>'gross_margin')::numeric - (:'fin_after'::jsonb->>'operating_expenses')::numeric
      + (:'fin_after'::jsonb->>'other_income')::numeric - (:'fin_after'::jsonb->>'warranty_exchange_cost')::numeric,
  'X9. résultat net = marge − charges + autres revenus − échanges sous garantie');

-- X10. Restitution gratuite ; l'ancien appareil reste écarté ; pas de second échange
select public.deliver_service_ticket(:'tk', null, null, 0);
reset role;
select pg_temp.check((select status from public.serial_numbers where id = :'old_serial') = 'damaged'
  and (select status from public.service_tickets where id = :'tk') = 'returned', 'X10. remise gratuite au client, défectueux toujours écarté');
set role authenticated;
select pg_temp.refused(format('select public.exchange_service_device(%L, %L, %L)', :'tk', (select id from public.serial_numbers where imei1 = '363333333333333'), 'encore'),
  'déjà été échangé', 'X10b. second échange du même dossier refusé');

-- X11. Traçabilité : historique du nouvel appareil, journal d'audit
select pg_temp.check((select bool_or(e->>'reference' = (:'ex'::jsonb->>'reference') and e->>'type' = 'adjustment_out')
                      from jsonb_array_elements(public.device_history(:'new_serial')->'events') e),
  'X11. l''historique du nouvel IMEI montre la sortie liée au dossier SAV');
reset role;
select pg_temp.check((select count(*) = 1 from public.audit_logs where action = 'service.exchange'), 'X11b. échange tracé dans le journal d''audit');
