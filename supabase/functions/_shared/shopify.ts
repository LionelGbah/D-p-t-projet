// =====================================================================
// Outils Shopify partagés par les Edge Functions (sans dépendance) :
// vérification de la signature des webhooks et conversion d'une
// commande Shopify au format de public.ingest_external_order.
// =====================================================================

/** Vérifie l'en-tête X-Shopify-Hmac-Sha256 (HMAC-SHA256 base64 du corps brut). */
export async function verifyShopifyHmac(rawBody: string, header: string | null, secret: string): Promise<boolean> {
  if (!header || !secret) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)))
  const expected = btoa(String.fromCharCode(...sig))
  if (expected.length !== header.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ header.charCodeAt(i)
  return diff === 0
}

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>
const amount = (v: unknown) => Math.round(Number(v ?? 0)) || 0
const clean = (...parts: unknown[]) => parts.map((p) => (p == null ? '' : String(p).trim())).filter(Boolean)

/** Numéro ivoirien à 10 chiffres quand c'est possible (+225 07 00 00 00 00 → 0700000000). */
export function normalizePhone(p: unknown): string | null {
  const digits = String(p ?? '').replace(/\D/g, '')
  if (!digits) return null
  return digits.startsWith('225') && digits.length === 13 ? digits.slice(3) : digits
}

/** Commande Shopify (webhook orders/create) → format IDEBA OS. */
export function mapShopifyOrder(o: Json): Json {
  const ship = o.shipping_address ?? {}
  const cust = o.customer ?? {}
  const name = clean(ship.first_name ?? cust.first_name, ship.last_name ?? cust.last_name).join(' ')
  const shipping = o.total_shipping_price_set?.shop_money?.amount
    ?? (o.shipping_lines ?? []).reduce((a: number, l: Json) => a + Number(l.price ?? 0), 0)
  return {
    // admin_graphql_api_id est une chaîne : pas de perte de précision sur les grands identifiants
    external_id: String(o.admin_graphql_api_id ?? o.id).split('/').pop(),
    name: o.name ?? null,
    contact_name: name || null,
    contact_phone: normalizePhone(ship.phone ?? o.phone ?? cust.phone),
    email: o.email ?? cust.email ?? null,
    address: clean(ship.address1, ship.address2).join(', ') || null,
    commune: clean(ship.city ?? ship.province).join('') || null,
    note: o.note ?? null,
    delivery_fee: amount(shipping),
    paid_online: o.financial_status === 'paid',
    items: (o.line_items ?? []).map((l: Json) => ({
      external_line_id: String(l.id),
      sku: l.sku || null,
      title: clean(l.title, l.variant_title).join(' — '),
      quantity: Number(l.quantity ?? 1),
      unit_price: amount(l.price),
    })),
  }
}
