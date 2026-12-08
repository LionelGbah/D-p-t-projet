-- =====================================================================
-- IDEBA OS — Migration 0008 : Phase 2 — achats & fournisseurs
--   * création / annulation de commandes fournisseurs par RPC ;
--   * verrouillage des colonnes financières des achats (amount_paid,
--     qty_received… ne sont modifiables que par les fonctions métier) ;
--   * frais d'approche figés dès la première réception.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Création d'une commande fournisseur
-- p : { supplier_id, ordered_at?, expected_at?, supplier_invoice_ref?, shipping_fees?, other_fees?, notes?,
--       items: [{variant_id, quantity, unit_cost}] }
-- ---------------------------------------------------------------------
create or replace function public.create_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org   uuid := public.current_org_id();
  v_id    uuid := gen_random_uuid();
  v_ref   text;
  v_it    jsonb;
begin
  perform public.require_permission('purchases.manage');
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'La commande ne contient aucun article'; end if;
  perform public.assert_same_org('public.suppliers', (p->>'supplier_id')::uuid);
  if coalesce((p->>'shipping_fees')::numeric, 0) < 0 or coalesce((p->>'other_fees')::numeric, 0) < 0 then
    raise exception 'Frais invalides';
  end if;

  v_ref := public.next_reference('ACH');
  insert into public.purchases (id, org_id, store_id, reference, supplier_id, status, ordered_at, expected_at,
                                supplier_invoice_ref, shipping_fees, other_fees, notes)
  values (v_id, v_org, public.current_store_id(), v_ref, (p->>'supplier_id')::uuid, 'ordered',
          coalesce(nullif(p->>'ordered_at','')::date, current_date), nullif(p->>'expected_at','')::date,
          nullif(p->>'supplier_invoice_ref',''), coalesce((p->>'shipping_fees')::numeric, 0),
          coalesce((p->>'other_fees')::numeric, 0), nullif(p->>'notes',''));

  for v_it in select * from jsonb_array_elements(p->'items') loop
    perform public.assert_same_org('public.product_variants', (v_it->>'variant_id')::uuid);
    if coalesce((v_it->>'quantity')::int, 0) <= 0 or coalesce((v_it->>'unit_cost')::numeric, -1) < 0 then
      raise exception 'Quantité ou prix d''achat invalide';
    end if;
    insert into public.purchase_items (purchase_id, variant_id, qty_ordered, unit_cost)
    values (v_id, (v_it->>'variant_id')::uuid, (v_it->>'quantity')::int, (v_it->>'unit_cost')::numeric);
  end loop;

  perform public.log_audit('purchase.create', 'purchases', v_id::text, null,
                           jsonb_build_object('reference', v_ref, 'supplier_id', p->>'supplier_id'));
  return jsonb_build_object('purchase_id', v_id, 'reference', v_ref);
end $$;

-- ---------------------------------------------------------------------
-- Annulation : uniquement si rien n'a été reçu ni payé
-- (sinon, régulariser : retour fournisseur / remboursement)
-- ---------------------------------------------------------------------
create or replace function public.cancel_purchase(p_purchase_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_p public.purchases;
begin
  perform public.require_permission('purchases.manage');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Motif obligatoire'; end if;
  select * into v_p from public.purchases where id = p_purchase_id and org_id = public.current_org_id() for update;
  if not found then raise exception 'Achat introuvable'; end if;
  if v_p.status in ('received', 'cancelled') then raise exception 'Achat déjà clôturé (%)', v_p.status; end if;
  if exists (select 1 from public.purchase_items where purchase_id = p_purchase_id and qty_received > 0) or v_p.amount_paid <> 0 then
    raise exception 'Achat déjà partiellement reçu ou payé : annulation impossible, passez par un retour fournisseur';
  end if;
  update public.purchases set status = 'cancelled',
         notes = concat_ws(E'\n', notes, 'Annulé : ' || p_reason)
   where id = p_purchase_id;
  perform public.log_audit('purchase.cancel', 'purchases', p_purchase_id::text, to_jsonb(v_p), jsonb_build_object('reason', p_reason));
end $$;

-- ---------------------------------------------------------------------
-- Frais d'approche figés après la première réception (le coût de revient
-- des unités déjà reçues en dépend)
-- ---------------------------------------------------------------------
create or replace function public.tg_purchase_lock_fees() returns trigger
language plpgsql as $$
begin
  if (new.shipping_fees is distinct from old.shipping_fees or new.other_fees is distinct from old.other_fees)
     and exists (select 1 from public.purchase_items where purchase_id = new.id and qty_received > 0) then
    raise exception 'Frais d''approche non modifiables après une réception' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger purchases_lock_fees before update on public.purchases
  for each row execute function public.tg_purchase_lock_fees();

-- ---------------------------------------------------------------------
-- Privilèges colonnes : les montants et quantités reçues ne bougent que
-- via receive_purchase / pay_supplier / cancel_purchase.
-- ---------------------------------------------------------------------
revoke insert, update on public.purchases from authenticated;
grant update (expected_at, supplier_invoice_ref, invoice_url, notes, shipping_fees, other_fees)
  on public.purchases to authenticated;

revoke insert, update on public.purchase_items from authenticated;
grant insert (purchase_id, variant_id, qty_ordered, unit_cost) on public.purchase_items to authenticated;
grant update (qty_ordered, unit_cost) on public.purchase_items to authenticated;

-- Une ligne déjà (partiellement) reçue n'est plus modifiable ni supprimable
create or replace function public.tg_purchase_item_lock() returns trigger
language plpgsql as $$
begin
  if old.qty_received > 0 then
    raise exception 'Ligne déjà réceptionnée : modification impossible' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger purchase_items_lock before update of qty_ordered, unit_cost or delete on public.purchase_items
  for each row execute function public.tg_purchase_item_lock();

-- Soldes fournisseurs (dettes)
create view public.v_supplier_balances with (security_invoker = true) as
select s.id as supplier_id, s.org_id,
       count(p.id) filter (where p.status <> 'cancelled') as purchases_count,
       coalesce(sum(p.total) filter (where p.status <> 'cancelled'), 0)::numeric(16,0) as total_purchased,
       coalesce(sum(p.balance_due) filter (where p.status <> 'cancelled'), 0)::numeric(16,0) as balance_due,
       max(p.ordered_at) as last_purchase_at
from public.suppliers s
left join public.purchases p on p.supplier_id = s.id
group by s.id;
grant select on public.v_supplier_balances to authenticated;
revoke all on public.v_supplier_balances from anon;
