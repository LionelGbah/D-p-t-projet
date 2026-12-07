-- =====================================================================
-- Factures pro forma (devis) au modèle IDEBA TECH
--   * Numérotation PF-AAAA-NNNNNN, document non modifiable une fois émis
--   * Lignes du catalogue au prix de vente (remise réservée au DG) ou
--     lignes libres (appareil à commander), validité 1 à 90 jours
--   * Ne touche ni au stock, ni à la caisse : ce n'est pas une vente
-- =====================================================================

create table public.proformas (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id),
  reference       text not null,
  customer_id     uuid references public.customers(id),
  recipient_title text not null check (recipient_title in ('MONSIEUR', 'MADAME', 'ENTREPRISE')),
  recipient_name  text not null check (length(trim(recipient_name)) > 0),
  recipient_phone text,
  valid_days      int  not null check (valid_days between 1 and 90),
  items           jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0),
  total           numeric(14,0) not null check (total >= 0),
  notes           text,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (org_id, reference)
);
create index proformas_org_idx on public.proformas (org_id, created_at desc);
create trigger proformas_immutable before update or delete on public.proformas
  for each row execute function public.tg_forbid_mutation();
alter table public.proformas enable row level security;
create policy proformas_select on public.proformas for select to authenticated
  using (org_id = public.current_org_id() and public.has_permission('sales.view'));
revoke insert, update, delete on public.proformas from authenticated, anon;

-- p : { customer_id?, recipient_title, recipient_name, recipient_phone?, valid_days, notes?,
--       items: [{ variant_id?, description?, quantity, unit_price?, warranty? }] }
create or replace function public.create_proforma(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org   uuid := public.current_org_id();
  v_id    uuid := gen_random_uuid();
  v_ref   text;
  v_item  jsonb;
  v_var   record;
  v_qty   int;
  v_price numeric;
  v_list  numeric;
  v_desc  text;
  v_lines jsonb := '[]'::jsonb;
  v_total numeric := 0;
  v_cust  public.customers;
  v_name  text := trim(coalesce(p->>'recipient_name', ''));
  v_phone text := nullif(trim(coalesce(p->>'recipient_phone', '')), '');
begin
  perform public.require_permission('sales.create');
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'Ajoutez au moins un appareil à la pro forma';
  end if;
  if nullif(p->>'customer_id', '') is not null then
    select * into v_cust from public.customers where id = (p->>'customer_id')::uuid and org_id = v_org;
    if not found then raise exception 'Client introuvable'; end if;
    if v_name = '' then v_name := trim(concat_ws(' ', v_cust.first_name, v_cust.last_name)); end if;
    v_phone := coalesce(v_phone, v_cust.phone);
  end if;
  if v_name = '' then raise exception 'Indiquez le destinataire de la pro forma'; end if;

  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_qty := coalesce((v_item->>'quantity')::int, 1);
    if v_qty < 1 then raise exception 'Quantité invalide'; end if;
    if nullif(v_item->>'variant_id', '') is not null then
      select v.id, coalesce(v.promo_price, v.sale_price) as list_price,
             trim(concat_ws(' ', pr.name, v.storage, v.color)) as label
        into v_var
        from public.product_variants v join public.products pr on pr.id = v.product_id
       where v.id = (v_item->>'variant_id')::uuid and v.org_id = v_org;
      if not found then raise exception 'Article introuvable'; end if;
      v_list  := v_var.list_price;
      v_price := coalesce((v_item->>'unit_price')::numeric, v_list);
      v_desc  := coalesce(nullif(trim(v_item->>'description'), ''), v_var.label);
      if v_price < v_list and not public.has_permission('sales.discount.override') then
        raise exception 'Remise non autorisée : seul le directeur peut proposer un prix inférieur au prix catalogue';
      end if;
    else
      v_desc  := nullif(trim(coalesce(v_item->>'description', '')), '');
      v_price := (v_item->>'unit_price')::numeric;
      if v_desc is null then raise exception 'Décrivez chaque appareil de la pro forma'; end if;
    end if;
    if v_price is null or v_price <= 0 then raise exception 'Prix invalide pour « % »', v_desc; end if;
    v_price := round(v_price);
    v_total := v_total + v_qty * v_price;
    v_lines := v_lines || jsonb_build_object(
      'variant_id', nullif(v_item->>'variant_id', ''), 'description', v_desc, 'quantity', v_qty,
      'unit_price', v_price, 'line_total', v_qty * v_price,
      'warranty', nullif(trim(coalesce(v_item->>'warranty', '')), ''));
  end loop;

  v_ref := public.next_reference('PF');
  insert into public.proformas (id, org_id, reference, customer_id, recipient_title, recipient_name, recipient_phone,
                                valid_days, items, total, notes)
  values (v_id, v_org, v_ref, v_cust.id, coalesce(nullif(p->>'recipient_title', ''), 'MONSIEUR'), v_name, v_phone,
          coalesce((p->>'valid_days')::int, 7), v_lines, v_total, nullif(trim(coalesce(p->>'notes', '')), ''));
  perform public.log_audit('proforma.create', 'proformas', v_id::text, null, jsonb_build_object('reference', v_ref, 'total', v_total));
  return jsonb_build_object('proforma_id', v_id, 'reference', v_ref, 'total', v_total);
end $$;

create or replace function public.list_proformas() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.require_permission('sales.view');
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]') into v from (
    select f.id, f.reference, f.customer_id, f.recipient_title, f.recipient_name, f.recipient_phone, f.valid_days,
           f.items, f.total, f.notes, f.created_at, f.created_at + make_interval(days => f.valid_days) as expires_at,
           p.full_name as created_by_name
    from public.proformas f left join public.profiles p on p.id = f.created_by
    where f.org_id = public.current_org_id()) x;
  return v;
end $$;

revoke execute on function public.create_proforma(jsonb), public.list_proformas() from public, anon;
grant execute on function public.create_proforma(jsonb), public.list_proformas() to authenticated;
