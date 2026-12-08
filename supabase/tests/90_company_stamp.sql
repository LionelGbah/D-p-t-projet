-- =====================================================================
-- Cachet et signature de l'entreprise (s'exécute après 80_imports.sql)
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

set role authenticated;

-- K1. Le directeur dépose le cachet ; tout membre de l'organisation peut le lire
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.save_company_stamp('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select pg_temp.check(public.get_company_stamp() like 'data:image/png;base64,%', 'K1. cachet enregistré par le directeur et lisible par la caissière');

-- K2. La caissière ne peut ni le modifier, ni écrire directement dans la table
select pg_temp.refused($$select public.save_company_stamp(null)$$, 'Permission refusée', 'K2. caissière : modification du cachet refusée');
select pg_temp.refused($$update public.org_assets set stamp = null$$, 'permission denied', 'K2b. écriture directe dans org_assets refusée');

-- K3. Formats refusés : autre type, script, image trop lourde
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select pg_temp.refused($$select public.save_company_stamp('data:image/svg+xml;base64,PHN2Zz4=')$$, 'Image invalide', 'K3. SVG refusé');
select pg_temp.refused($$select public.save_company_stamp('javascript:alert(1)')$$, 'Image invalide', 'K3b. texte arbitraire refusé');
select pg_temp.refused($$select public.save_company_stamp('data:image/png;base64,' || repeat('A', 600000))$$, 'trop lourde', 'K3c. image de plus de 450 Ko refusée');

-- K4. Trace compacte dans le journal, sans l'image
select pg_temp.check((select count(*) = 1 and bool_and(length(new_data::text) < 200) from public.audit_logs where action = 'stamp.update'),
  'K4. dépôt tracé dans le journal sans recopier l''image');

-- K5. Cloisonnement : une autre organisation ne voit pas le cachet
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
select pg_temp.check(public.get_company_stamp() is null and (select count(*) from public.org_assets) = 0, 'K5. cachet invisible pour une autre organisation');

-- K6. Retrait du cachet
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.save_company_stamp(null);
select pg_temp.check(public.get_company_stamp() is null, 'K6. cachet retiré');
reset role;
