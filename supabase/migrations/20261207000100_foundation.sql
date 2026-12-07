-- =====================================================================
-- IDEBA OS — Migration 0001 : fondations
-- Organisation / boutiques (prêt multisite), rôles, permissions (RBAC),
-- profils, paramètres, numérotation des documents, journal d'audit.
-- =====================================================================

create extension if not exists pgcrypto;
create extension if not exists citext;

-- ---------------------------------------------------------------------
-- Organisation et boutiques
-- ---------------------------------------------------------------------
create table public.organizations (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  legal_name    text,
  currency      text not null default 'XOF',            -- FCFA
  phone         text,
  email         text,
  address       text,
  logo_url      text,
  tax_id        text,
  created_at    timestamptz not null default now()
);

create table public.stores (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id),
  code          text not null,
  name          text not null,
  address       text,
  phone         text,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (org_id, code)
);

-- ---------------------------------------------------------------------
-- RBAC : rôles personnalisables, permissions atomiques
-- ---------------------------------------------------------------------
create table public.permissions (
  code          text primary key,              -- ex : 'sales.create'
  module        text not null,                 -- ex : 'sales'
  description   text not null,
  is_sensitive  boolean not null default false
);

create table public.roles (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id),
  code          text not null,
  name          text not null,
  description   text,
  is_system     boolean not null default false,  -- rôle livré par défaut (modifiable, non supprimable)
  created_at    timestamptz not null default now(),
  unique (org_id, code)
);

create table public.role_permissions (
  role_id         uuid not null references public.roles(id) on delete cascade,
  permission_code text not null references public.permissions(code) on delete cascade,
  primary key (role_id, permission_code)
);

-- Profil applicatif lié à auth.users (Supabase Auth)
create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  org_id        uuid not null references public.organizations(id),
  store_id      uuid references public.stores(id),
  role_id       uuid not null references public.roles(id),
  full_name     text not null,
  phone         text,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Autorisations individuelles (en plus / en moins du rôle)
create table public.profile_permission_overrides (
  profile_id      uuid not null references public.profiles(id) on delete cascade,
  permission_code text not null references public.permissions(code) on delete cascade,
  granted         boolean not null,
  primary key (profile_id, permission_code)
);

-- ---------------------------------------------------------------------
-- Paramètres clé/valeur par organisation
-- ---------------------------------------------------------------------
create table public.settings (
  org_id        uuid not null references public.organizations(id),
  key           text not null,
  value         jsonb not null,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.profiles(id),
  primary key (org_id, key)
);

-- ---------------------------------------------------------------------
-- Numérotation unique des documents (VTE-2026-000123, ACH-…, CMD-…)
-- ---------------------------------------------------------------------
create table public.document_counters (
  org_id        uuid not null references public.organizations(id),
  prefix        text not null,
  year          int  not null,
  last_value    bigint not null default 0,
  primary key (org_id, prefix, year)
);

-- ---------------------------------------------------------------------
-- Fonctions d'identité / d'autorisation (utilisées par RLS et RPC)
-- ---------------------------------------------------------------------
create or replace function public.current_profile_id() returns uuid
language sql stable as $$ select auth.uid() $$;

create or replace function public.current_org_id() returns uuid
language sql stable security definer set search_path = public as $$
  select org_id from public.profiles where id = auth.uid() and is_active
$$;

create or replace function public.current_store_id() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(p.store_id,
                  (select s.id from public.stores s where s.org_id = p.org_id and s.is_active order by s.created_at limit 1))
  from public.profiles p where p.id = auth.uid() and p.is_active
$$;

create or replace function public.has_permission(p_code text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active
      and coalesce(
        (select o.granted from public.profile_permission_overrides o
          where o.profile_id = p.id and o.permission_code = p_code),
        exists (select 1 from public.role_permissions rp
                 where rp.role_id = p.role_id and rp.permission_code = p_code)
      )
  )
$$;

-- Lève une erreur explicite si l'utilisateur n'a pas la permission.
create or replace function public.require_permission(p_code text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_permission(p_code) then
    raise exception 'Permission refusée : %', p_code using errcode = '42501';
  end if;
end $$;

create or replace function public.next_reference(p_prefix text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.current_org_id();
  v_year int  := extract(year from now())::int;
  v_val  bigint;
begin
  if v_org is null then raise exception 'Utilisateur non rattaché à une organisation'; end if;
  insert into public.document_counters (org_id, prefix, year, last_value)
  values (v_org, p_prefix, v_year, 1)
  on conflict (org_id, prefix, year)
  do update set last_value = public.document_counters.last_value + 1
  returning last_value into v_val;
  return format('%s-%s-%s', p_prefix, v_year, lpad(v_val::text, 6, '0'));
end $$;

-- ---------------------------------------------------------------------
-- Journal d'audit (append-only)
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id            bigint generated always as identity primary key,
  org_id        uuid references public.organizations(id),
  actor_id      uuid,
  action        text not null,         -- INSERT / UPDATE / DELETE / ou action métier (sale.cancel…)
  table_name    text,
  record_id     text,
  old_data      jsonb,
  new_data      jsonb,
  created_at    timestamptz not null default now()
);
create index audit_logs_org_created_idx on public.audit_logs (org_id, created_at desc);
create index audit_logs_record_idx on public.audit_logs (table_name, record_id);

create or replace function public.log_audit(p_action text, p_table text, p_record text, p_old jsonb, p_new jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs (org_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (public.current_org_id(), auth.uid(), p_action, p_table, p_record, p_old, p_new);
$$;

-- Déclencheur générique : à attacher aux tables sensibles
create or replace function public.tg_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_row jsonb; v_org uuid;
begin
  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_org := coalesce((v_row->>'org_id')::uuid, public.current_org_id());
  insert into public.audit_logs (org_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (v_org, auth.uid(), tg_op, tg_table_name, v_row->>'id',
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

-- Interdit UPDATE / DELETE sur les tables append-only
create or replace function public.tg_forbid_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'La table % est en écriture seule : utilisez une opération de régularisation traçable', tg_table_name
    using errcode = '42501';
end $$;

create trigger audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function public.tg_forbid_mutation();

-- updated_at automatique
create or replace function public.tg_touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.tg_touch_updated_at();
create trigger roles_audit after insert or update or delete on public.roles
  for each row execute function public.tg_audit();
create trigger role_permissions_audit after insert or delete on public.role_permissions
  for each row execute function public.tg_audit();
create trigger profiles_audit after insert or update or delete on public.profiles
  for each row execute function public.tg_audit();
create trigger settings_audit after insert or update or delete on public.settings
  for each row execute function public.tg_audit();
