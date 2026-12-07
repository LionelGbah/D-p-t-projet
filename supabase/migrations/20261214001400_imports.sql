-- =====================================================================
-- Phase d'essai — reprise des données réelles
-- import_catalog   : catalogue + stock d'ouverture (IMEI pour les appareils)
-- import_customers : fichier clients
-- Chaque import se fait en deux temps : vérification (p_dry_run = true,
-- rien n'est écrit) puis import « tout ou rien » : la moindre erreur
-- annule l'ensemble. Les lignes sont fournies par l'application après
-- lecture du fichier CSV (colonnes normalisées).
-- =====================================================================

create or replace function public.parse_condition(p text) returns public.product_condition
language sql immutable as $$
  select case lower(trim(coalesce(p, '')))
    when '' then 'new' when 'neuf' then 'new' when 'new' then 'new' when 'scelle' then 'new' when 'scellé' then 'new'
    when 'quasi neuf' then 'like_new' when 'quasi-neuf' then 'like_new' when 'like_new' then 'like_new' when 'comme neuf' then 'like_new'
    when 'seconde main' then 'used' when 'occasion' then 'used' when 'used' then 'used' when 'reconditionné' then 'used' when 'reconditionne' then 'used'
  end::public.product_condition
$$;

-- p_rows : [{ categorie, marque?, nom, stockage?, couleur?, etat?, sku, code_barres?, prix_vente, prix_promo?,
--             cout?, seuil_alerte?, quantite?, imei? (plusieurs séparés par | , ; ou espace) }]
create or replace function public.import_catalog(p_rows jsonb, p_dry_run boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org_id();
  r record; v_errors jsonb := '[]'; v_line int; v_cat public.categories; v_cond public.product_condition;
  v_ser boolean; v_imeis text[]; v_qty int; v_price numeric; v_cost numeric; v_promo numeric;
  v_seen_sku text[] := '{}'; v_seen_imei text[] := '{}'; v_prepared jsonb := '[]';
  v_products int := 0; v_variants int := 0; v_units int := 0; v_imei_count int := 0; v_value numeric := 0;
  v_pkey text; v_pid uuid; v_vid uuid; v_map jsonb := '{}'; p jsonb; v_serials jsonb; x text;
  v_name text; v_sku text;
begin
  perform public.require_permission('products.import');
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'Fichier vide'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'Fichier trop volumineux (5000 lignes maximum par import)'; end if;

  for r in select value as j, ordinality as n from jsonb_array_elements(p_rows) with ordinality loop
    v_line := r.n + 1;  -- ligne 1 = en-tête
    v_name := nullif(trim(r.j->>'nom'), ''); v_sku := upper(nullif(trim(r.j->>'sku'), ''));
    select * into v_cat from public.categories c where c.org_id = v_org
      and (lower(c.name) = lower(trim(r.j->>'categorie')) or c.slug = lower(trim(r.j->>'categorie'))) limit 1;
    if v_cat.id is null then
      v_errors := v_errors || jsonb_build_object('line', v_line, 'message', format('Catégorie inconnue : « %s »', coalesce(r.j->>'categorie', '')));
      continue;
    end if;
    if v_name is null then v_errors := v_errors || jsonb_build_object('line', v_line, 'message', 'Nom du produit manquant'); continue; end if;
    if v_sku is null then v_errors := v_errors || jsonb_build_object('line', v_line, 'message', 'Référence (SKU) manquante'); continue; end if;
    if v_sku = any(v_seen_sku) then v_errors := v_errors || jsonb_build_object('line', v_line, 'message', format('SKU %s en double dans le fichier', v_sku)); continue; end if;
    v_seen_sku := v_seen_sku || v_sku;
    if exists (select 1 from public.product_variants where org_id = v_org and upper(sku) = v_sku) then
      v_errors := v_errors || jsonb_build_object('line', v_line, 'message', format('SKU %s déjà au catalogue (le stock d''ouverture ne s''importe qu''une fois)', v_sku)); continue;
    end if;
    v_cond := public.parse_condition(r.j->>'etat');
    if v_cond is null then v_errors := v_errors || jsonb_build_object('line', v_line, 'message', format('État inconnu : « %s » (neuf, quasi neuf, seconde main)', r.j->>'etat')); continue; end if;
    begin
      v_price := nullif(regexp_replace(coalesce(r.j->>'prix_vente', ''), '[^0-9]', '', 'g'), '')::numeric;
      v_promo := nullif(regexp_replace(coalesce(r.j->>'prix_promo', ''), '[^0-9]', '', 'g'), '')::numeric;
      v_cost  := coalesce(nullif(regexp_replace(coalesce(r.j->>'cout', ''), '[^0-9]', '', 'g'), '')::numeric, 0);
      v_qty   := nullif(regexp_replace(coalesce(r.j->>'quantite', ''), '[^0-9]', '', 'g'), '')::int;
    exception when others then
      v_errors := v_errors || jsonb_build_object('line', v_line, 'message', 'Montant ou quantité illisible'); continue;
    end;
    if v_price is null then v_errors := v_errors || jsonb_build_object('line', v_line, 'message', 'Prix de vente manquant'); continue; end if;
    if v_promo is not null and v_promo >= v_price then v_errors := v_errors || jsonb_build_object('line', v_line, 'message', 'Prix promo supérieur ou égal au prix de vente'); continue; end if;
    v_ser := coalesce(case lower(trim(coalesce(r.j->>'serialise', ''))) when 'oui' then true when 'non' then false end, v_cat.is_serialized_default);
    v_imeis := array(select t from regexp_split_to_table(coalesce(r.j->>'imei', ''), '[|,;\s]+') t where t <> '');
    if v_ser then
      if v_qty is not null and v_qty <> coalesce(array_length(v_imeis, 1), 0) then
        v_errors := v_errors || jsonb_build_object('line', v_line, 'message', format('Quantité %s mais %s IMEI / n° de série fournis', v_qty, coalesce(array_length(v_imeis, 1), 0))); continue;
      end if;
      v_qty := coalesce(array_length(v_imeis, 1), 0);
      foreach x in array v_imeis loop
        if x ~ '^[0-9]+$' and length(x) <> 15 then
          v_errors := v_errors || jsonb_build_object('line', v_line, 'message', format('IMEI %s invalide (15 chiffres attendus)', x));
        elsif x = any(v_seen_imei) then
          v_errors := v_errors || jsonb_build_object('line', v_line, 'message', format('IMEI / n° de série %s en double dans le fichier', x));
        elsif exists (select 1 from public.serial_numbers where org_id = v_org and (imei1 = x or imei2 = x or serial_number = x)) then
          v_errors := v_errors || jsonb_build_object('line', v_line, 'message', format('IMEI / n° de série %s déjà enregistré', x));
        end if;
        v_seen_imei := v_seen_imei || x;
      end loop;
    elsif array_length(v_imeis, 1) > 0 then
      v_errors := v_errors || jsonb_build_object('line', v_line, 'message', 'IMEI fournis pour un produit non suivi à l''unité (colonne serialise = oui ?)'); continue;
    end if;
    v_qty := coalesce(v_qty, 0);
    if v_qty > 0 and v_cost = 0 then
      v_errors := v_errors || jsonb_build_object('line', v_line, 'message', 'Coût d''achat obligatoire pour le stock d''ouverture (marges justes)'); continue;
    end if;
    v_pkey := v_cat.id::text || '|' || lower(coalesce(trim(r.j->>'marque'), '')) || '|' || lower(v_name);
    if not v_map ? v_pkey then v_map := v_map || jsonb_build_object(v_pkey, null); v_products := v_products + 1; end if;
    v_variants := v_variants + 1; v_units := v_units + v_qty; v_value := v_value + v_qty * v_cost;
    if v_ser then v_imei_count := v_imei_count + v_qty; end if;
    v_prepared := v_prepared || jsonb_build_object('pkey', v_pkey, 'category_id', v_cat.id, 'brand', nullif(trim(r.j->>'marque'), ''), 'name', v_name,
      'serialized', v_ser, 'sku', v_sku, 'barcode', nullif(trim(r.j->>'code_barres'), ''), 'storage', nullif(trim(r.j->>'stockage'), ''),
      'color', nullif(trim(r.j->>'couleur'), ''), 'condition', v_cond, 'price', v_price, 'promo', v_promo, 'cost', v_cost,
      'alert', coalesce(nullif(regexp_replace(coalesce(r.j->>'seuil_alerte', ''), '[^0-9]', '', 'g'), '')::int, 2),
      'qty', v_qty, 'imeis', to_jsonb(v_imeis));
  end loop;

  if p_dry_run or jsonb_array_length(v_errors) > 0 then
    if not p_dry_run then
      raise exception 'Import annulé : % erreur(s), ex. ligne % : %', jsonb_array_length(v_errors), v_errors->0->>'line', v_errors->0->>'message';
    end if;
    return jsonb_build_object('lines', jsonb_array_length(p_rows), 'products', v_products, 'variants', v_variants, 'units', v_units,
      'imeis', v_imei_count, 'cost_value', v_value, 'errors', v_errors);
  end if;
  if v_units > 0 then perform public.require_permission('stock.entry'); end if;

  v_map := '{}';
  for p in select * from jsonb_array_elements(v_prepared) loop
    if v_map ? (p->>'pkey') then
      v_pid := (v_map->>(p->>'pkey'))::uuid;
    else
      insert into public.products (org_id, name, brand, category_id, is_serialized)
      values (v_org, p->>'name', p->>'brand', (p->>'category_id')::uuid, (p->>'serialized')::boolean) returning id into v_pid;
      v_map := v_map || jsonb_build_object(p->>'pkey', v_pid);
    end if;
    insert into public.product_variants (org_id, product_id, sku, barcode, storage, color, condition, sale_price, promo_price, alert_threshold)
    values (v_org, v_pid, p->>'sku', p->>'barcode', p->>'storage', p->>'color', (p->>'condition')::public.product_condition,
            (p->>'price')::numeric, (p->>'promo')::numeric, (p->>'alert')::int) returning id into v_vid;
    if (p->>'qty')::int > 0 then
      select coalesce(jsonb_agg(case when i ~ '^[0-9]{15}$' then jsonb_build_object('imei1', i) else jsonb_build_object('serial_number', i) end), '[]')
        into v_serials from jsonb_array_elements_text(p->'imeis') i;
      perform public.stock_entry(v_vid, (p->>'qty')::int, (p->>'cost')::numeric, 'Stock d''ouverture (import)', v_serials, null, true);
    end if;
  end loop;
  perform public.log_audit('import.catalog', 'products', null, null,
    jsonb_build_object('products', v_products, 'variants', v_variants, 'units', v_units, 'imeis', v_imei_count, 'cost_value', v_value));
  return jsonb_build_object('lines', jsonb_array_length(p_rows), 'products', v_products, 'variants', v_variants, 'units', v_units,
    'imeis', v_imei_count, 'cost_value', v_value, 'errors', '[]'::jsonb);
end $$;

-- p_rows : [{ prenom?, nom, telephone, telephone2?, email?, commune?, adresse?, date_naissance? (AAAA-MM-JJ), notes?, consentement? (oui/non) }]
-- Un téléphone déjà connu est ignoré (pas d'écrasement de fiche).
create or replace function public.import_customers(p_rows jsonb, p_dry_run boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org_id(); r record; v_errors jsonb := '[]'; v_line int; v_phone text; v_birth date;
  v_seen text[] := '{}'; v_skipped int := 0; v_created int := 0; v_ok jsonb := '[]'; c jsonb;
begin
  perform public.require_permission('customers.manage');
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'Fichier vide'; end if;
  if jsonb_array_length(p_rows) > 20000 then raise exception 'Fichier trop volumineux (20000 lignes maximum)'; end if;
  for r in select value as j, ordinality as n from jsonb_array_elements(p_rows) with ordinality loop
    v_line := r.n + 1;
    v_phone := regexp_replace(coalesce(r.j->>'telephone', ''), '[^0-9+]', '', 'g');
    v_phone := regexp_replace(v_phone, '^(\+225|00225)', '');
    if nullif(trim(r.j->>'nom'), '') is null then v_errors := v_errors || jsonb_build_object('line', v_line, 'message', 'Nom manquant'); continue; end if;
    if v_phone !~ '^[0-9]{8,10}$' then v_errors := v_errors || jsonb_build_object('line', v_line, 'message', format('Téléphone invalide : « %s »', coalesce(r.j->>'telephone', ''))); continue; end if;
    if v_phone = any(v_seen) then v_errors := v_errors || jsonb_build_object('line', v_line, 'message', format('Téléphone %s en double dans le fichier', v_phone)); continue; end if;
    v_seen := v_seen || v_phone;
    begin v_birth := nullif(trim(r.j->>'date_naissance'), '')::date;
    exception when others then v_errors := v_errors || jsonb_build_object('line', v_line, 'message', 'Date de naissance illisible (AAAA-MM-JJ)'); continue; end;
    if v_birth is not null and (v_birth > current_date or v_birth < date '1900-01-01') then
      v_errors := v_errors || jsonb_build_object('line', v_line, 'message', 'Date de naissance impossible'); continue;
    end if;
    if exists (select 1 from public.customers where org_id = v_org and phone = v_phone) then v_skipped := v_skipped + 1; continue; end if;
    v_created := v_created + 1;
    v_ok := v_ok || jsonb_build_object('first_name', nullif(trim(r.j->>'prenom'), ''), 'last_name', trim(r.j->>'nom'), 'phone', v_phone,
      'phone_alt', nullif(regexp_replace(coalesce(r.j->>'telephone2', ''), '[^0-9]', '', 'g'), ''), 'email', nullif(trim(r.j->>'email'), ''),
      'commune', nullif(trim(r.j->>'commune'), ''), 'address', nullif(trim(r.j->>'adresse'), ''), 'birth_date', v_birth,
      'notes', nullif(trim(r.j->>'notes'), ''), 'opt_in', lower(trim(coalesce(r.j->>'consentement', ''))) in ('oui', 'yes', '1', 'true', 'x'));
  end loop;
  if p_dry_run or jsonb_array_length(v_errors) > 0 then
    if not p_dry_run then
      raise exception 'Import annulé : % erreur(s), ex. ligne % : %', jsonb_array_length(v_errors), v_errors->0->>'line', v_errors->0->>'message';
    end if;
    return jsonb_build_object('lines', jsonb_array_length(p_rows), 'created', v_created, 'skipped', v_skipped, 'errors', v_errors);
  end if;
  for c in select * from jsonb_array_elements(v_ok) loop
    insert into public.customers (org_id, first_name, last_name, phone, phone_alt, email, commune, address, birth_date, notes, marketing_opt_in)
    values (v_org, c->>'first_name', c->>'last_name', c->>'phone', c->>'phone_alt', (c->>'email')::citext, c->>'commune', c->>'address',
            (c->>'birth_date')::date, c->>'notes', (c->>'opt_in')::boolean);
  end loop;
  perform public.log_audit('import.customers', 'customers', null, null, jsonb_build_object('created', v_created, 'skipped', v_skipped));
  return jsonb_build_object('lines', jsonb_array_length(p_rows), 'created', v_created, 'skipped', v_skipped, 'errors', '[]'::jsonb);
end $$;

revoke execute on function public.import_catalog(jsonb, boolean), public.import_customers(jsonb, boolean) from public, anon;
grant execute on function public.import_catalog(jsonb, boolean), public.import_customers(jsonb, boolean) to authenticated;
