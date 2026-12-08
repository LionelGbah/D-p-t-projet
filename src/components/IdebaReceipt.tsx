import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { COMPANY } from '../lib/company'
import { date, dateTime, paymentLabel } from '../lib/format'
import type { Proforma, RecipientTitle, SaleDetail } from '../lib/types'

// Documents A4 aux modèles du reçu numérique IDEBA TECH : « Bandeau pro »,
// « Centré épuré » et facture pro forma. Mis en page à 794 px (A4 à 96 dpi),
// réduits à l'écran, imprimés en pleine page via une copie placée sous <body>.
const NAVY = '#042757'
const BLUE = '#5682B2'
const GREY = '#5d6778'
const INK = '#17202e'
const W = 794
const H = 1123

export type ReceiptStyle = 'bande' | 'epure'
export const receiptStyles: { value: ReceiptStyle; label: string }[] = [
  { value: 'bande', label: 'Bandeau pro' },
  { value: 'epure', label: 'Centré épuré' },
]
const STYLE_KEY = 'ideba-receipt-style'
export const loadReceiptStyle = (): ReceiptStyle => (localStorage.getItem(STYLE_KEY) === 'epure' ? 'epure' : 'bande')
export const saveReceiptStyle = (s: ReceiptStyle) => localStorage.setItem(STYLE_KEY, s)

const f = (n: number) => new Intl.NumberFormat('fr-FR').format(Math.round(n)).replace(/ | /g, ' ')

interface DocLine { description: string; sub: string; unitPrice: number; quantity: number; lineTotal: number }
interface DocModel {
  kind: 'receipt' | 'proforma'
  reference: string
  when: string
  heading: string          // « REÇU NUMÉRIQUE DU CLIENT » / « ADRESSÉE À L'ENTREPRISE »
  name: string
  phone: string | null
  seller: string | null
  lines: DocLine[]
  totals: [string, number][]
  total: number
  payment: string | null
  paid: number
  balance: number
  validDays: number | null
  conditions: string[]
  extra: string | null
  cancelled: string | null
}

const RECEIPT_CONDITIONS = ['Merci de conserver ce reçu : il vous sera demandé pour toute réclamation ou prise en charge sous garantie.']

export function saleToDoc(s: SaleDetail): DocModel {
  const paid = s.payments.reduce((t, p) => t + p.amount, 0)
  const methods = [...new Set(s.payments.filter((p) => p.amount > 0).map((p) => paymentLabel[p.method]))]
  const warrantyFor = (imei: string | null, description: string) =>
    s.warranties.find((w) => (imei && w.imei === imei) || (!imei && w.description === description))
  const totals: [string, number][] = [['Sous-total', s.subtotal]]
  if (s.discountTotal > 0) totals.push(['Remise', -s.discountTotal])
  if (s.deliveryFee > 0) totals.push(['Livraison', s.deliveryFee])
  return {
    kind: 'receipt', reference: s.reference, when: dateTime(s.soldAt).replace(' ', ' · '),
    heading: 'REÇU NUMÉRIQUE DU CLIENT', name: s.customerName || 'Client comptoir', phone: s.customerPhone, seller: s.sellerName,
    lines: s.items.map((it) => {
      const w = warrantyFor(it.imei, it.description)
      return { description: it.description, unitPrice: it.unitPrice, quantity: it.quantity, lineTotal: it.lineTotal,
        sub: [it.imei && `IMEI / S.N. : ${it.imei}`, w && `Garantie : jusqu'au ${date(w.expiresAt)}${w.status === 'void' ? ' (annulée)' : ''}`,
          it.discount > 0 && `Remise : − ${f(it.discount)} F`].filter(Boolean).join('  ·  ') }
    }),
    totals, total: s.total, payment: methods.join(', ') || '—', paid, balance: s.total - paid, validDays: null,
    conditions: RECEIPT_CONDITIONS,
    extra: [...new Set(s.warranties.map((w) => w.conditions).filter(Boolean))].join(' ') || null,
    cancelled: s.status === 'cancelled' ? s.cancellationReason ?? '' : null,
  }
}

const titleLabel: Record<RecipientTitle, string> = { MONSIEUR: 'MONSIEUR', MADAME: 'MADAME', ENTREPRISE: "L'ENTREPRISE" }

export function proformaToDoc(p: Proforma): DocModel {
  return {
    kind: 'proforma', reference: p.reference, when: dateTime(p.createdAt).replace(' ', ' · '),
    heading: `ADRESSÉE À ${titleLabel[p.recipientTitle]}`, name: p.recipientName, phone: p.recipientPhone, seller: p.createdByName,
    lines: p.items.map((it) => ({ description: it.description, unitPrice: it.unitPrice, quantity: it.quantity, lineTotal: it.lineTotal,
      sub: it.warranty ? `Garantie : ${it.warranty}` : '' })),
    totals: [['Sous-total', p.total]], total: p.total, payment: null, paid: 0, balance: 0, validDays: p.validDays,
    conditions: [`Offre valable ${p.validDays} jours (jusqu'au ${date(p.expiresAt)}), selon disponibilité.`,
      "Ce document n'est pas une facture et ne vaut pas preuve de paiement."],
    extra: p.notes, cancelled: null,
  }
}

/** Affiche une page A4 réduite à la largeur disponible ; une copie pleine page sert à l'impression. */
export function A4View({ page }: { page: ReactNode }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setScale(Math.min(1, el.clientWidth / W)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={wrap} className="mx-auto w-full" style={{ maxWidth: W }}>
      <div id="receipt" className="receipt-page" style={{ zoom: scale }}>{page}</div>
      {createPortal(<div className="print-root">{page}</div>, document.body)}
    </div>
  )
}

export function IdebaDocument({ doc, layout = 'bande' }: { doc: DocModel; layout?: ReceiptStyle }) {
  return <A4View page={doc.kind === 'receipt' && layout === 'epure' ? <Epure d={doc} /> : <Bande d={doc} />} />
}

/** Reçu de vente (rétrocompatibilité) */
export function IdebaReceipt({ sale, layout }: { sale: SaleDetail; layout?: ReceiptStyle }) {
  return <IdebaDocument doc={saleToDoc(sale)} layout={layout} />
}

export const DOC = { NAVY, BLUE, GREY, INK, W, f }

export const Page = ({ children }: { children: ReactNode }) => (
  <div style={{ width: W, minHeight: H, background: '#fff', color: INK, fontFamily: 'Arial, Helvetica, sans-serif', position: 'relative', display: 'flex', flexDirection: 'column' }}>
    {children}
  </div>
)

const Cancelled = ({ d }: { d: DocModel }) => d.cancelled === null ? null : (
  <div style={{ margin: '14px 51px 0', padding: '8px 12px', borderRadius: 8, background: '#fdecea', color: '#b3261e', fontWeight: 700, fontSize: 15, textAlign: 'center' }}>
    VENTE ANNULÉE — {d.cancelled}
  </div>
)

const Row = ({ a, v, strong, color }: { a: string; v: string; strong?: boolean; color?: string }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15.5, marginBottom: 10, color: color ?? INK, fontWeight: strong ? 700 : 400 }}>
    <span style={{ color: strong ? undefined : GREY }}>{a} :</span><span style={{ fontWeight: 700 }}>{v}</span>
  </div>
)
const fcfa = (v: number) => `${v < 0 ? '− ' : ''}${f(Math.abs(v))} F CFA`

// ---------------------------------------------------------------------------
// Modèle « Bandeau pro » (reçu, pro forma, bon SAV)
// ---------------------------------------------------------------------------
export function BandHeader({ title, small }: { title: string; small?: boolean }) {
  return (
    <div style={{ position: 'relative', height: 183 }}>
      <svg width={W} height={183} viewBox="0 0 1240 285" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0 }} aria-hidden>
        <polygon points="0,0 1240,0 1240,285 660,285 610,235 0,235" fill={NAVY} />
      </svg>
      <div style={{ position: 'absolute', left: 51, top: 42, color: '#fff' }}>
        <div style={{ fontSize: 37, fontWeight: 700, letterSpacing: 0.5 }}>{COMPANY.name}</div>
        <div style={{ fontSize: 16, color: '#cfdcee', marginTop: 4 }}>{COMPANY.slogan}</div>
      </div>
      <div style={{ position: 'absolute', right: 0, width: 380, top: small ? 141 : 136, textAlign: 'center', color: '#fff', fontSize: small ? 28 : 34, fontWeight: 700 }}>
        {title}
      </div>
    </div>
  )
}

/** Cachet et signature déposés dans Paramètres → Entreprise, posés au-dessus de la ligne « Cachet et signature ». */
function Stamp({ width, bottom }: { width: number; bottom: number }) {
  if (!COMPANY.stamp) return null
  return (
    <img src={COMPANY.stamp} alt="Cachet et signature" draggable={false}
      style={{ position: 'absolute', right: 0, bottom, width, maxWidth: 'none', maxHeight: width * 0.45,
        objectFit: 'contain', objectPosition: 'right bottom', pointerEvents: 'none' }} />
  )
}

export function BandFooter({ clientSignature }: { clientSignature?: boolean }) {
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', padding: clientSignature ? '14px 51px 20px' : '40px 51px 26px', gap: 24 }}>
        <div style={{ fontSize: clientSignature ? 13.5 : 14.5, color: GREY, lineHeight: 1.6 }}>
          <div>{COMPANY.address}</div>
          {clientSignature ? <><div>{COMPANY.phone}  ·  {COMPANY.web}</div><div>{COMPANY.email}</div></>
            : <div>{COMPANY.phone}  ·  {COMPANY.web}  ·  {COMPANY.email}</div>}
        </div>
        {clientSignature && (
          <div style={{ width: 190, textAlign: 'center' }}>
            <div style={{ height: 56 }} />
            <div style={{ borderTop: `1.5px solid ${NAVY}`, paddingTop: 8, fontSize: 16, fontWeight: 700, color: NAVY }}>Signature du client</div>
            <div style={{ fontSize: 14, color: GREY, marginTop: 4 }}>Lu et approuvé</div>
          </div>
        )}
        <div style={{ width: clientSignature ? 190 : 230, textAlign: 'center', position: 'relative' }}>
          <div style={{ height: COMPANY.stamp ? (clientSignature ? 118 : 150) : clientSignature ? 56 : 70 }} />
          <Stamp width={clientSignature ? 270 : 340} bottom={clientSignature ? 54 : 60} />
          <div style={{ borderTop: `1.5px solid ${NAVY}`, paddingTop: 8, fontSize: 16, fontWeight: 700, color: NAVY }}>Cachet et signature</div>
          <div style={{ fontSize: 14, color: GREY, marginTop: 4 }}>{COMPANY.name}</div>
        </div>
      </div>
      <svg width={W} height={67} viewBox="0 0 1240 104" preserveAspectRatio="none" aria-hidden style={{ display: 'block' }}>
        <polygon points="0,0 430,0 480,45 1240,45 1240,104 0,104" fill={NAVY} />
      </svg>
    </>
  )
}

// ---------------------------------------------------------------------------
// Modèle « Bandeau pro » (reçu et pro forma)
// ---------------------------------------------------------------------------
function Bande({ d }: { d: DocModel }) {
  const pro = d.kind === 'proforma'
  const meta: [string, string][] = pro
    ? [['N°', d.reference], ['Date', d.when], ['Validité', `${d.validDays} jours`]]
    : [['N° du reçu', d.reference], ['Date', d.when], ['Paiement', d.payment ?? '—']]
  const totals: [string, number][] = pro ? d.totals
    : [...d.totals, ['Montant payé', d.paid], [d.balance < 0 ? 'Monnaie rendue' : 'Reste à payer', Math.abs(d.balance)]]
  const cols = '52px 1fr 100px 50px 125px'
  return (
    <Page>
      <BandHeader title={pro ? 'FACTURE PRO FORMA' : "REÇU D'ACHAT"} small={pro} />

      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '26px 51px 0' }}>
        <div style={{ maxWidth: 410 }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: BLUE }}>{d.heading}</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: NAVY, marginTop: 8, textTransform: 'uppercase' }}>{d.name}</div>
          {d.phone && <div style={{ fontSize: 16, color: GREY, marginTop: 6 }}>Contact : {d.phone}</div>}
          {d.seller && <div style={{ fontSize: 14, color: GREY, marginTop: 4 }}>{pro ? 'Établie par' : 'Vendeur'} : {d.seller}</div>}
        </div>
        <dl style={{ width: 250, fontSize: 15, margin: 0 }}>
          {meta.map(([a, v]) => (
            <div key={a} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
              <dt style={{ fontWeight: 700, color: BLUE, whiteSpace: 'nowrap' }}>{a} :</dt><dd style={{ margin: 0, textAlign: 'right' }}>{v}</dd>
            </div>
          ))}
        </dl>
      </div>
      <Cancelled d={d} />

      <div style={{ padding: '30px 51px 0' }}>
        <div style={{ display: 'grid', gridTemplateColumns: cols, fontSize: 15, fontWeight: 700, color: NAVY, padding: '0 16px 10px', borderBottom: '1.5px solid #cfd7e4' }}>
          <span>N°</span><span>APPAREIL</span><span style={{ textAlign: 'right' }}>PRIX</span><span style={{ textAlign: 'center' }}>QTÉ</span><span style={{ textAlign: 'right' }}>TOTAL</span>
        </div>
        {d.lines.map((it, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: cols, alignItems: 'center', marginTop: 9, padding: '10px 16px', minHeight: 56, borderRadius: 28, border: '1.5px solid #d5deea', background: i % 2 ? '#fff' : '#e9eef5', breakInside: 'avoid' }}>
            <span style={{ fontSize: 15, color: GREY }}>{String(i + 1).padStart(2, '0')}</span>
            <span>
              <span style={{ display: 'block', fontSize: 17, fontWeight: 700 }}>{it.description}</span>
              {it.sub && <span style={{ display: 'block', fontSize: 12.5, color: GREY, marginTop: 3 }}>{it.sub}</span>}
            </span>
            <span style={{ textAlign: 'right', fontSize: 15.5 }}>{f(it.unitPrice)} F</span>
            <span style={{ textAlign: 'center', fontSize: 15.5 }}>{it.quantity}</span>
            <span style={{ textAlign: 'right', fontSize: 17, fontWeight: 700 }}>{f(it.lineTotal)} F</span>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, padding: '30px 51px 0' }}>
        <div style={{ maxWidth: 380 }}>
          <div style={{ fontSize: 19, fontWeight: 700, color: NAVY }}>Merci pour votre confiance</div>
          <div style={{ fontSize: 16.5, fontWeight: 700, color: NAVY, marginTop: 26 }}>Conditions</div>
          {d.conditions.map((c) => <p key={c} style={{ fontSize: 14, color: GREY, lineHeight: 1.45, margin: '8px 0 0' }}>{c}</p>)}
          {d.extra && <p style={{ fontSize: 12.5, color: GREY, lineHeight: 1.45, margin: '8px 0 0' }}>{d.extra}</p>}
        </div>
        <div style={{ width: 280 }}>
          {totals.map(([a, v]) => <Row key={a} a={a} v={fcfa(v)} />)}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: NAVY, color: '#fff', borderRadius: 26, padding: '14px 22px', marginTop: 8, fontSize: 20, fontWeight: 700 }}>
            <span>Total :</span><span>{f(d.total)} F CFA</span>
          </div>
        </div>
      </div>

      <div style={{ flex: 1 }} />
      <BandFooter />
    </Page>
  )
}

// ---------------------------------------------------------------------------
// Modèle « Centré épuré » (reçu)
// ---------------------------------------------------------------------------
function Epure({ d }: { d: DocModel }) {
  const cols = '1fr 60px 170px'
  return (
    <Page>
      <div style={{ padding: '52px 51px 0', textAlign: 'center' }}>
        <div style={{ fontSize: 41, fontWeight: 700, color: NAVY, letterSpacing: 0.5 }}>{COMPANY.name}</div>
        <div style={{ fontSize: 17, color: BLUE, marginTop: 6 }}>{COMPANY.slogan}</div>
        <div style={{ fontSize: 15.5, color: GREY, marginTop: 14 }}>{COMPANY.address}  ·  {COMPANY.phone}</div>
        <div style={{ fontSize: 15.5, color: GREY, marginTop: 6 }}>{COMPANY.web}  ·  {COMPANY.email}</div>
      </div>
      <div style={{ margin: '20px 51px 0', borderTop: `1.5px solid ${BLUE}`, paddingTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span style={{ fontSize: 18, fontWeight: 700, color: NAVY }}>N° {d.reference}</span>
        <span style={{ fontSize: 16.5, color: GREY }}>{d.when}</span>
      </div>

      <div style={{ textAlign: 'center', padding: '44px 51px 0' }}>
        <div style={{ fontSize: 25, fontWeight: 700, color: NAVY }}>{d.heading}</div>
        <div style={{ fontSize: 25, fontWeight: 700, color: NAVY, marginTop: 12, textTransform: 'uppercase' }}>{d.name}</div>
        {d.phone && <div style={{ fontSize: 16.5, color: GREY, marginTop: 8 }}>Contact : {d.phone}</div>}
        {d.seller && <div style={{ fontSize: 14, color: GREY, marginTop: 4 }}>Vendeur : {d.seller}</div>}
      </div>
      <Cancelled d={d} />

      <div style={{ padding: '26px 51px 0' }}>
        <div style={{ display: 'grid', gridTemplateColumns: cols, fontSize: 16, fontWeight: 700, color: NAVY, padding: '11px 16px', borderTop: `2px solid ${NAVY}`, borderBottom: `2px solid ${NAVY}` }}>
          <span>APPAREIL</span><span style={{ textAlign: 'center' }}>QTÉ</span><span style={{ textAlign: 'right' }}>MONTANT</span>
        </div>
        {d.lines.map((it, i) => (
          <div key={i} style={{ padding: '14px 16px', borderBottom: '1.5px solid #dfe5ee', breakInside: 'avoid' }}>
            <div style={{ display: 'grid', gridTemplateColumns: cols, alignItems: 'baseline' }}>
              <span style={{ fontSize: 19, fontWeight: 700 }}>{it.description}</span>
              <span style={{ textAlign: 'center', fontSize: 18 }}>{it.quantity}</span>
              <span style={{ textAlign: 'right', fontSize: 19, fontWeight: 700 }}>{f(it.lineTotal)} F CFA</span>
            </div>
            {(it.sub || it.quantity > 1) && (
              <div style={{ fontSize: 14, color: GREY, marginTop: 6 }}>
                {[it.sub, it.quantity > 1 && `Prix unitaire : ${f(it.unitPrice)} F`].filter(Boolean).join('   ·   ')}
              </div>
            )}
          </div>
        ))}
      </div>

      <div style={{ padding: '20px 51px 0', display: 'flex', justifyContent: 'flex-end' }}>
        <div style={{ width: 384 }}>
          {d.totals.length > 1 && d.totals.map(([a, v]) => <Row key={a} a={a} v={fcfa(v)} />)}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: NAVY, color: '#fff', padding: '13px 18px', fontSize: 21, fontWeight: 700 }}>
            <span>TOTAL</span><span>{f(d.total)} F CFA</span>
          </div>
        </div>
      </div>
      <div style={{ padding: '22px 51px 0', display: 'flex', justifyContent: 'space-between', gap: 24 }}>
        <div style={{ fontSize: 16.5 }}>Mode de paiement : {d.payment}</div>
        <div style={{ width: 384 }}>
          <Row a="Montant payé" v={fcfa(d.paid)} />
          <Row a={d.balance < 0 ? 'Monnaie rendue' : 'Reste à payer'} v={fcfa(Math.abs(d.balance))} strong color={NAVY} />
        </div>
      </div>

      <div style={{ padding: '24px 51px 0' }}>
        {d.conditions.map((c) => <p key={c} style={{ fontSize: 14, color: GREY, margin: 0 }}>{c}</p>)}
        {d.extra && <p style={{ fontSize: 12.5, color: GREY, margin: '6px 0 0' }}>{d.extra}</p>}
      </div>
      <div style={{ padding: COMPANY.stamp ? '124px 51px 0' : '36px 51px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <div style={{ fontSize: 16.5, fontWeight: 700, color: NAVY }}>Signature du client</div>
          <div style={{ fontSize: 14, color: GREY, marginTop: 4 }}>Lu et approuvé</div>
        </div>
        <div style={{ position: 'relative', textAlign: 'center' }}>
          <Stamp width={340} bottom={30} />
          <div style={{ fontSize: 16.5, fontWeight: 700, color: NAVY, position: 'relative' }}>Cachet et signature {COMPANY.name}</div>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: COMPANY.stamp ? 20 : 90 }} />
      <div style={{ margin: '0 51px', borderTop: '1.5px solid #dfe5ee', padding: '22px 0 40px', textAlign: 'center', fontSize: 18, color: BLUE }}>
        Merci pour votre confiance.
      </div>
    </Page>
  )
}
