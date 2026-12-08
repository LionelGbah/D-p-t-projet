// =====================================================================
// Edge Function « shopify-webhook » — commandes de idebatech.com
//
// Shopify appelle cette URL à chaque nouvelle commande (sujet orders/create).
// La signature HMAC est vérifiée, puis la commande est importée par
// public.ingest_external_order (idempotent : un webhook rejoué ne crée
// jamais de doublon). Les articles sont associés au catalogue par SKU.
//
// Secrets (npx supabase secrets set …) :
//   SHOPIFY_WEBHOOK_SECRET  clé de signature des webhooks (Shopify)
//   IDEBA_ORG_ID            organisation IDEBA OS qui reçoit les commandes
// Déploiement : npx supabase functions deploy shopify-webhook --no-verify-jwt
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2'
import { mapShopifyOrder, verifyShopifyHmac } from '../_shared/shopify.ts'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Méthode non autorisée', { status: 405 })
  const raw = await req.text()
  const ok = await verifyShopifyHmac(raw, req.headers.get('X-Shopify-Hmac-Sha256'), Deno.env.get('SHOPIFY_WEBHOOK_SECRET') ?? '')
  if (!ok) return new Response('Signature invalide', { status: 401 })

  const topic = req.headers.get('X-Shopify-Topic')
  if (topic !== 'orders/create') return new Response('Sujet ignoré', { status: 200 })

  let order: Record<string, unknown>
  try { order = JSON.parse(raw) } catch { return new Response('Corps invalide', { status: 400 }) }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data, error } = await admin.rpc('ingest_external_order', {
    p_org_id: Deno.env.get('IDEBA_ORG_ID'), p_provider: 'shopify', p: mapShopifyOrder(order),
  })
  if (error) {
    // Shopify réessaiera : on journalise l'erreur sans exposer de détail
    await admin.from('integration_sync_log').insert({ org_id: Deno.env.get('IDEBA_ORG_ID'), provider: 'shopify', entity: 'order',
      external_id: String(order.id ?? ''), direction: 'pull', status: 'error', message: error.message })
    return new Response('Erreur d\'import', { status: 500 })
  }
  return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } })
})
