-- =====================================================================
-- Régularisation de stock d'un appareil à IMEI : contrôle du statut
--   Correctif avant la phase d'essai : une régularisation (casse, écart)
--   acceptait un IMEI déjà vendu ou appartenant à un autre produit, ce qui
--   faussait le stock. L'IMEI doit désormais correspondre au produit et
--   être en stock (sortie) ou sorti par régularisation (entrée).
-- =====================================================================
create or replace function public.adjust_stock(p_variant_id uuid, p_delta int, p_reason text,
                                               p_type text default 'adjustment', p_serial_number_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org   uuid := public.current_org_id();
  v_store uuid := public.current_store_id();
  v_type  public.stock_movement_type;
  v_ref   text := public.next_reference('REG');
  v_ser   boolean;
  v_status public.serial_status;
begin
  perform public.require_permission('stock.adjust');
  if coalesce(trim(p_reason),'') = '' then raise exception 'Justification obligatoire'; end if;
  if p_delta = 0 then raise exception 'Quantité nulle'; end if;
  select pr.is_serialized into v_ser from public.product_variants v join public.products pr on pr.id = v.product_id
   where v.id = p_variant_id and v.org_id = v_org;
  if not found then raise exception 'Produit introuvable'; end if;

  if p_type = 'damaged' then
    if p_delta > 0 then raise exception 'Un produit endommagé est une sortie (quantité négative)'; end if;
    v_type := 'damaged_out';
  elsif p_delta > 0 then v_type := 'adjustment_in';
  else v_type := 'adjustment_out';
  end if;

  if v_ser then
    if p_serial_number_id is null or abs(p_delta) <> 1 then
      raise exception 'Produit sérialisé : régularisation unitaire avec IMEI obligatoire';
    end if;
    select status into v_status from public.serial_numbers
     where id = p_serial_number_id and variant_id = p_variant_id and org_id = v_org for update;
    if not found then raise exception 'Cet IMEI ne correspond pas à ce produit'; end if;
    -- Sortie : seul un appareil présent en stock (disponible) peut sortir ;
    -- entrée : seul un appareil sorti par régularisation (retourné / endommagé) peut revenir.
    -- Un appareil vendu, réservé ou en SAV passe par la vente, la commande ou le dossier SAV.
    if p_delta < 0 and v_status <> 'available' then
      raise exception 'Cet appareil n''est pas en stock disponible (statut : %) : régularisation impossible', v_status;
    end if;
    if p_delta > 0 and v_status not in ('returned', 'damaged') then
      raise exception 'Cet appareil n''est pas sorti du stock (statut : %) : régularisation impossible', v_status;
    end if;
    update public.serial_numbers
       set status = case when p_delta > 0 then 'available' when p_type = 'damaged' then 'damaged' else 'returned' end::public.serial_status
     where id = p_serial_number_id and variant_id = p_variant_id;
  end if;

  insert into public.stock_movements (org_id, store_id, variant_id, serial_number_id, movement_type, quantity, reason, reference)
  values (v_org, v_store, p_variant_id, p_serial_number_id, v_type, p_delta, p_reason, v_ref);
  perform public.log_audit('stock.adjust', 'product_variants', p_variant_id::text, null,
                           jsonb_build_object('delta', p_delta, 'type', v_type, 'reason', p_reason, 'reference', v_ref));
  return jsonb_build_object('reference', v_ref);
end $$;
