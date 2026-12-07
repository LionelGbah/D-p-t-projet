import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { COMPANY } from '../lib/company'
import { date, dateTime, paymentLabel } from '../lib/format'
import type { SaleDetail } from '../lib/types'

// Reçu A4 au modèle « Bandeau pro » du reçu numérique IDEBA TECH.
// Mis en page à 794 px (A4 à 96 dpi), réduit à l'écran, pleine page à l'impression.
const NAVY = '#042757'
const BLUE = '#5682B2'
const GREY = '#5d6778'
const INK = '#17202e'
const W = 794

const f = (n: number) => new Intl.NumberFormat('fr-FR').format(Math.round(n)).replace(/ | /g, ' ')

export function IdebaReceipt({ sale: s }: { sale: SaleDetail }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setScale(Math.min(1, el.clientWidth / W)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const paid = s.payments.reduce((t, p) => t + p.amount, 0)
  const lastMethod = [...s.payments].reverse().find((p) => p.amount > 0)?.method
  const methods = [...new Set(s.payments.filter((p) => p.amount > 0).map((p) => paymentLabel[p.method]))]
  const warrantyFor = (imei: string | null, description: string) =>
    s.warranties.find((w) => (imei && w.imei === imei) || (!imei && w.description === description))

  const totals: [string, number][] = [['Sous-total', s.subtotal]]
  if (s.discountTotal > 0) totals.push(['Remise', -s.discountTotal])
  if (s.deliveryFee > 0) totals.push(['Livraison', s.deliveryFee])
  totals.push(['Montant payé', paid])
  totals.push([paid > s.total ? 'Monnaie rendue' : 'Reste à payer', Math.abs(s.total - paid)])

  const page = (
    <div style={{ width: W, minHeight: 1123, background: '#fff', color: INK, fontFamily: 'Arial, Helvetica, sans-serif', position: 'relative', display: 'flex', flexDirection: 'column' }}>
      {/* Bandeau */}
      <div style={{ position: 'relative', height: 183 }}>
        <svg width={W} height={183} viewBox="0 0 1240 285" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0 }} aria-hidden>
          <polygon points="0,0 1240,0 1240,285 660,285 610,235 0,235" fill={NAVY} />
        </svg>
        <div style={{ position: 'absolute', left: 51, top: 42, color: '#fff' }}>
          <div style={{ fontSize: 37, fontWeight: 700, letterSpacing: 0.5 }}>{COMPANY.name}</div>
          <div style={{ fontSize: 16, color: '#cfdcee', marginTop: 4 }}>{COMPANY.slogan}</div>
        </div>
        <div style={{ position: 'absolute', right: 0, width: 380, top: 136, textAlign: 'center', color: '#fff', fontSize: 34, fontWeight: 700 }}>
          REÇU D'ACHAT
        </div>
      </div>

      {/* Client et références */}
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '26px 51px 0' }}>
        <div style={{ maxWidth: 410 }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: BLUE }}>REÇU NUMÉRIQUE DU CLIENT</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: NAVY, marginTop: 8, textTransform: 'uppercase' }}>{s.customerName || 'Client comptoir'}</div>
          {s.customerPhone && <div style={{ fontSize: 16, color: GREY, marginTop: 6 }}>Contact : {s.customerPhone}</div>}
          {s.sellerName && <div style={{ fontSize: 14, color: GREY, marginTop: 4 }}>Vendeur : {s.sellerName}</div>}
        </div>
        <dl style={{ width: 250, fontSize: 15, margin: 0 }}>
          {([['N° du reçu', s.reference], ['Date', dateTime(s.soldAt).replace(' ', ' · ')], ['Paiement', methods.join(', ') || (lastMethod ? paymentLabel[lastMethod] : '—')]] as const).map(([a, v]) => (
            <div key={a} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
              <dt style={{ fontWeight: 700, color: BLUE, whiteSpace: 'nowrap' }}>{a} :</dt><dd style={{ margin: 0, textAlign: 'right' }}>{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      {s.status === 'cancelled' && (
        <div style={{ margin: '14px 51px 0', padding: '8px 12px', borderRadius: 8, background: '#fdecea', color: '#b3261e', fontWeight: 700, fontSize: 15, textAlign: 'center' }}>
          VENTE ANNULÉE — {s.cancellationReason}
        </div>
      )}

      {/* Lignes */}
      <div style={{ padding: '30px 51px 0' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '52px 1fr 100px 50px 125px', fontSize: 15, fontWeight: 700, color: NAVY, padding: '0 16px 10px', borderBottom: '1.5px solid #cfd7e4' }}>
          <span>N°</span><span>APPAREIL</span><span style={{ textAlign: 'right' }}>PRIX</span><span style={{ textAlign: 'center' }}>QTÉ</span><span style={{ textAlign: 'right' }}>TOTAL</span>
        </div>
        {s.items.map((it, i) => {
          const w = warrantyFor(it.imei, it.description)
          const sub = [it.imei && `IMEI / S.N. : ${it.imei}`, w && `Garantie : jusqu'au ${date(w.expiresAt)}${w.status === 'void' ? ' (annulée)' : ''}`, it.discount > 0 && `Remise : − ${f(it.discount)} F`].filter(Boolean).join('  ·  ')
          return (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '52px 1fr 100px 50px 125px', alignItems: 'center', marginTop: 9, padding: '10px 16px', minHeight: 56, borderRadius: 28, border: '1.5px solid #d5deea', background: i % 2 ? '#fff' : '#e9eef5', breakInside: 'avoid' }}>
              <span style={{ fontSize: 15, color: GREY }}>{String(i + 1).padStart(2, '0')}</span>
              <span>
                <span style={{ display: 'block', fontSize: 17, fontWeight: 700 }}>{it.description}</span>
                {sub && <span style={{ display: 'block', fontSize: 12.5, color: GREY, marginTop: 3 }}>{sub}</span>}
              </span>
              <span style={{ textAlign: 'right', fontSize: 15.5 }}>{f(it.unitPrice)} F</span>
              <span style={{ textAlign: 'center', fontSize: 15.5 }}>{it.quantity}</span>
              <span style={{ textAlign: 'right', fontSize: 17, fontWeight: 700 }}>{f(it.lineTotal)} F</span>
            </div>
          )
        })}
      </div>

      {/* Totaux + conditions */}
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, padding: '30px 51px 0' }}>
        <div style={{ maxWidth: 380 }}>
          <div style={{ fontSize: 19, fontWeight: 700, color: NAVY }}>Merci pour votre confiance</div>
          <div style={{ fontSize: 16.5, fontWeight: 700, color: NAVY, marginTop: 26 }}>Conditions</div>
          <p style={{ fontSize: 14, color: GREY, lineHeight: 1.45, margin: '8px 0 0' }}>
            Merci de conserver ce reçu : il vous sera demandé pour toute réclamation ou prise en charge sous garantie.
          </p>
          {s.warranties.some((w) => w.conditions) && (
            <p style={{ fontSize: 12.5, color: GREY, lineHeight: 1.45, margin: '8px 0 0' }}>
              {[...new Set(s.warranties.map((w) => w.conditions).filter(Boolean))].join(' ')}
            </p>
          )}
        </div>
        <div style={{ width: 280 }}>
          {totals.map(([a, v]) => (
            <div key={a} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15.5, marginBottom: 10 }}>
              <span style={{ color: GREY }}>{a} :</span><span style={{ fontWeight: 700 }}>{v < 0 ? '− ' : ''}{f(Math.abs(v))} F CFA</span>
            </div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: NAVY, color: '#fff', borderRadius: 26, padding: '14px 22px', marginTop: 8, fontSize: 20, fontWeight: 700 }}>
            <span>Total :</span><span>{f(s.total)} F CFA</span>
          </div>
        </div>
      </div>

      <div style={{ flex: 1 }} />

      {/* Pied */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', padding: '40px 51px 26px' }}>
        <div style={{ fontSize: 14.5, color: GREY, lineHeight: 1.6 }}>
          <div>{COMPANY.address}</div>
          <div>{COMPANY.phone}  ·  {COMPANY.web}  ·  {COMPANY.email}</div>
        </div>
        <div style={{ width: 230, textAlign: 'center' }}>
          <div style={{ height: 70 }} />
          <div style={{ borderTop: `1.5px solid ${NAVY}`, paddingTop: 8, fontSize: 16, fontWeight: 700, color: NAVY }}>Cachet et signature</div>
          <div style={{ fontSize: 14, color: GREY, marginTop: 4 }}>{COMPANY.name}</div>
        </div>
      </div>
      <svg width={W} height={67} viewBox="0 0 1240 104" preserveAspectRatio="none" aria-hidden style={{ display: 'block' }}>
        <polygon points="0,0 430,0 480,45 1240,45 1240,104 0,104" fill={NAVY} />
      </svg>
    </div>
  )

  return (
    <div ref={wrap} className="receipt-wrap mx-auto w-full" style={{ maxWidth: W }}>
      <div id="receipt" className="receipt-page" style={{ zoom: scale }}>
        {page}
      </div>
      {createPortal(<div className="print-root">{page}</div>, document.body)}
    </div>
  )
}
