-- =====================================================================
-- Cachet et signature de l'entreprise imprimés sur les reçus, pro forma et bons de dépôt.
-- L'image n'est jamais versionnée dans le dépôt : le directeur la dépose depuis Paramètres → Entreprise.
-- Table dédiée (sans tg_audit) pour ne pas recopier l'image dans le journal : seule une trace
-- compacte (taille, empreinte) est écrite dans audit_logs.
-- =====================================================================
create table public.org_assets (
  org_id     uuid primary key references public.organizations(id) on delete cascade,
  stamp      text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
alter table public.org_assets enable row level security;
-- Lecture par tous les membres de l'organisation (nécessaire pour imprimer un reçu)
create policy org_assets_select on public.org_assets for select to authenticated using (org_id = public.current_org_id());
revoke insert, update, delete on public.org_assets from authenticated, anon;

create or replace function public.get_company_stamp() returns text
language sql stable security definer set search_path = public as $$
  select stamp from public.org_assets where org_id = public.current_org_id()
$$;

-- p_image : URL de données PNG, JPEG ou WebP (base64), 600 000 caractères au plus ; null pour retirer le cachet
create or replace function public.save_company_stamp(p_image text) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org_id(); v_img text := nullif(trim(p_image), '');
begin
  perform public.require_permission('settings.manage');
  if v_img is not null then
    if v_img !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' then
      raise exception 'Image invalide : PNG, JPEG ou WebP attendu';
    end if;
    if length(v_img) > 600000 then raise exception 'Image trop lourde (450 Ko au plus)'; end if;
  end if;
  insert into public.org_assets (org_id, stamp, updated_at, updated_by) values (v_org, v_img, now(), auth.uid())
  on conflict (org_id) do update set stamp = excluded.stamp, updated_at = now(), updated_by = excluded.updated_by;
  perform public.log_audit(case when v_img is null then 'stamp.remove' else 'stamp.update' end, 'org_assets', v_org::text, null,
    case when v_img is null then null else jsonb_build_object('taille', length(v_img), 'empreinte', left(md5(v_img), 12)) end);
end $$;

revoke execute on function public.get_company_stamp(), public.save_company_stamp(text) from public, anon;
grant execute on function public.get_company_stamp(), public.save_company_stamp(text) to authenticated;
