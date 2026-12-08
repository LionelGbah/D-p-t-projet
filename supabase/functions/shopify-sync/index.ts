// =====================================================================
// Edge Function « shopify-sync » — publie les stocks disponibles
// (stock physique − réservations) sur la boutique en ligne, par SKU.
// IDEBA OS est la source de vérité du stock ; Shopify n'est qu'un miroir.
//
//   POST (sans corps), Authorization: Bearer <JWT d'un utilisateur>
//   Permission requise : settings.manage
//
// Secrets : SHOPIFY_SHOP (xxx.myshopify.com), SHOPIFY_ADMIN_TOKEN (scopes
// read_products, write_inventory), SHOPIFY_LOCATION_ID (gid://shopify/Location/…)
// Déploiement : npx supabase functions deploy shopify-sync
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2'

const API_VERSION = '2025-01'
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

async function shopify(query: string, variables: Record<string, unknown>) {
  const res = await fetch(`https://${Deno.env.get('SHOPIFY_SHOP')}/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': Deno.env.get('SHOPIFY_ADMIN_TOKEN') ?? '' },
    body: JSON.stringify({ query, variables }),
  })
  const body = await res.json()
  if (!res.ok || body.errors) throw new Error(`Shopify : ${JSON.stringify(body.errors ?? res.status)}`)
  return body.data
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405)
  const url = Deno.env.get('SUPABASE_URL')!
  const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: { user } } = await caller.auth.getUser()
  if (!user) return json({ error: 'Non authentifié' }, 401)
  const { data: allowed } = await caller.rpc('has_permission', { p_code: 'settings.manage' })
  if (!allowed) return json({ error: 'Permission refusée : settings.manage' }, 403)
  const { data: orgId } = await caller.rpc('current_org_id')
  if (!Deno.env.get('SHOPIFY_SHOP') || !Deno.env.get('SHOPIFY_ADMIN_TOKEN') || !Deno.env.get('SHOPIFY_LOCATION_ID')) {
    return json({ error: 'Boutique Shopify non configurée (secrets manquants)' }, 400)
  }

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const log = (status: string, message: string, payload?: unknown) => admin.from('integration_sync_log').insert({
    org_id: orgId, provider: 'shopify', entity: 'inventory', direction: 'push', status, message, payload })
  try {
    const { data: stock, error } = await admin.rpc('online_availability', { p_org_id: orgId })
    if (error) throw new Error(error.message)
    const wanted = new Map((stock as { sku: string; available: number }[]).map((s) => [s.sku, s.available]))

    // 1. Articles Shopify (SKU → article de stock), par pages de 250
    const items = new Map<string, string>()
    let after: string | null = null
    do {
      const d = await shopify(`query($after: String) { productVariants(first: 250, after: $after) {
        nodes { sku inventoryItem { id } } pageInfo { hasNextPage endCursor } } }`, { after })
      for (const n of d.productVariants.nodes) if (n.sku) items.set(n.sku, n.inventoryItem.id)
      after = d.productVariants.pageInfo.hasNextPage ? d.productVariants.pageInfo.endCursor : null
    } while (after)

    // 2. Quantités disponibles, par lots de 250
    const quantities = [...wanted].filter(([sku]) => items.has(sku))
      .map(([sku, q]) => ({ inventoryItemId: items.get(sku)!, locationId: Deno.env.get('SHOPIFY_LOCATION_ID'), quantity: q }))
    const errors: string[] = []
    for (let i = 0; i < quantities.length; i += 250) {
      const d = await shopify(`mutation($input: InventorySetQuantitiesInput!) { inventorySetQuantities(input: $input) {
        userErrors { field message } } }`, { input: { name: 'available', reason: 'correction', ignoreCompareQuantity: true, quantities: quantities.slice(i, i + 250) } })
      errors.push(...d.inventorySetQuantities.userErrors.map((e: { message: string }) => e.message))
    }
    const missing = [...wanted.keys()].filter((sku) => !items.has(sku))
    const message = `${quantities.length} article(s) mis à jour${missing.length ? `, ${missing.length} SKU absent(s) de Shopify` : ''}${errors.length ? `, ${errors.length} erreur(s)` : ''}`
    await log(errors.length ? 'error' : 'success', message, { missing: missing.slice(0, 50), errors: errors.slice(0, 20) })
    return json({ updated: quantities.length, missing, errors })
  } catch (e) {
    await log('error', (e as Error).message)
    return json({ error: (e as Error).message }, 502)
  }
})
