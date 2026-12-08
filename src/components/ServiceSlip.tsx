import type { ReactNode } from 'react'
import { BandFooter, BandHeader, DOC, Page } from './IdebaReceipt'
import { date, dateTime, paymentLabel } from '../lib/format'
import type { ServiceTicket } from '../lib/types'
import { ticketTypeLabel } from '../lib/care'

const { NAVY, BLUE, GREY, f } = DOC

/** Bon de dépôt SAV (puis fiche de restitution), au modèle « Bandeau pro ». */
export function ServiceSlip({ t }: { t: ServiceTicket }) {
  const returned = t.status === 'returned' || t.status === 'closed'
  const meta: [string, string][] = [
    ['N°', t.reference], ['Dépôt', dateTime(t.receivedAt).replace(' ', ' · ')],
    ...(t.returnedAt ? [['Restitution', dateTime(t.returnedAt).replace(' ', ' · ')] as [string, string]] : []),
    ['Motif', ticketTypeLabel[t.ticketType]],
  ]
  return (
    <Page>
      <BandHeader title={returned ? 'FICHE DE RESTITUTION' : 'BON DE DÉPÔT SAV'} small />
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '20px 51px 0' }}>
        <div style={{ maxWidth: 420 }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: BLUE }}>DÉPOSANT</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: NAVY, marginTop: 8, textTransform: 'uppercase' }}>{t.contactName}</div>
          <div style={{ fontSize: 16, color: GREY, marginTop: 6 }}>Contact : {t.contactPhone}</div>
          {t.createdByName && <div style={{ fontSize: 14, color: GREY, marginTop: 4 }}>Reçu par : {t.createdByName}</div>}
        </div>
        <dl style={{ width: 260, fontSize: 15, margin: 0 }}>
          {meta.map(([a, v]) => (
            <div key={a} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
              <dt style={{ fontWeight: 700, color: BLUE, whiteSpace: 'nowrap' }}>{a} :</dt><dd style={{ margin: 0, textAlign: 'right' }}>{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div style={{ margin: '16px 51px 0', padding: '14px 22px', borderRadius: 22, border: '1.5px solid #d5deea', background: '#e9eef5' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: BLUE, letterSpacing: 0.5 }}>APPAREIL</div>
        <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>{t.deviceName}</div>
        <div style={{ fontSize: 14, color: GREY, marginTop: 4 }}>
          {[t.imei && `IMEI : ${t.imei}`, !t.imei && t.serialNumber && `N° de série : ${t.serialNumber}`, t.saleReference && `Vente ${t.saleReference}`].filter(Boolean).join('   ·   ') || 'Appareil non vendu par la boutique'}
        </div>
        <div style={{ display: 'flex', gap: 40, marginTop: 10, fontSize: 14.5 }}>
          <span><span style={{ color: GREY }}>Accessoires : </span>{t.accessories ?? 'aucun'}</span>
          <span><span style={{ color: GREY }}>État à la réception : </span>{t.deviceCondition ?? 'non précisé'}</span>
        </div>
      </div>
      {t.replacementSerialId && (
        <div style={{ margin: '12px 51px 0', padding: '12px 22px', borderRadius: 22, border: '1.5px solid #9fd8b8', background: '#eaf7f0' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#0f7a43', letterSpacing: 0.5 }}>APPAREIL REMIS EN ÉCHANGE SOUS GARANTIE</div>
          <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{t.replacementName}</div>
          <div style={{ fontSize: 14, color: GREY, marginTop: 4 }}>
            {[t.replacementImei && `IMEI : ${t.replacementImei}`, t.warrantyNumber && `Garantie ${t.warrantyNumber}${t.warrantyExpiresAt ? ` jusqu'au ${new Date(t.warrantyExpiresAt).toLocaleDateString('fr-FR')}` : ''}`].filter(Boolean).join('   ·   ')}
          </div>
        </div>
      )}

      <div style={{ padding: '6px 51px 0' }}>
        <Block title="Panne déclarée">{t.issue}</Block>
        {(t.diagnosis || t.workDone) && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 28 }}>
            <Block title="Diagnostic">{t.diagnosis ?? '—'}</Block>
            <Block title="Travaux réalisés">{t.workDone ?? '—'}</Block>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, padding: '18px 51px 0' }}>
        <div style={{ maxWidth: 400 }}>
          <div style={{ display: 'inline-block', padding: '6px 14px', borderRadius: 20, fontSize: 15, fontWeight: 700,
            background: t.underWarranty ? '#e3f4ea' : '#fdf1e3', color: t.underWarranty ? '#1d6b3c' : '#8a4b0f' }}>
            {t.underWarranty ? 'Prise en charge sous garantie' : 'Hors garantie'}
          </div>
          {t.underWarranty && t.warrantyNumber && (
            <p style={{ fontSize: 14, color: GREY, margin: '8px 0 0' }}>Garantie {t.warrantyNumber}{t.warrantyExpiresAt && ` valable jusqu'au ${date(t.warrantyExpiresAt)}`}</p>
          )}
          {t.warrantyNote && <p style={{ fontSize: 14, color: GREY, margin: '8px 0 0' }}>{t.warrantyNote}</p>}
          <div style={{ fontSize: 16, fontWeight: 700, color: NAVY, marginTop: 12 }}>Conditions</div>
          {[
            "Présentez ce bon pour récupérer l'appareil.",
            'Sauvegardez vos données avant le dépôt : IDEBA TECH ne peut être tenue responsable de leur perte.',
            !t.underWarranty && 'Le devis est indicatif : tout dépassement vous sera soumis avant intervention.',
          ].filter(Boolean).map((c) => <p key={c as string} style={{ fontSize: 13.5, color: GREY, lineHeight: 1.45, margin: '6px 0 0' }}>{c}</p>)}
        </div>
        <div style={{ width: 290 }}>
          {!t.underWarranty && t.estimate > 0 && <Line a="Devis estimatif" v={`${f(t.estimate)} F CFA`} />}
          {returned && t.paymentMethod && <Line a="Paiement" v={paymentLabel[t.paymentMethod]} />}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: NAVY, color: '#fff', borderRadius: 26, padding: '14px 22px', marginTop: 8, fontSize: 19, fontWeight: 700 }}>
            <span>{returned ? 'Réglé :' : 'À régler :'}</span>
            <span>{t.underWarranty ? 'Gratuit' : `${f(returned ? t.amountPaid : t.priceCharged || t.estimate)} F CFA`}</span>
          </div>
        </div>
      </div>

      <div style={{ flex: 1 }} />
      <BandFooter clientSignature />
    </Page>
  )
}

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <div style={{ marginTop: 13 }}>
    <div style={{ fontSize: 15, fontWeight: 700, color: NAVY, paddingBottom: 4, borderBottom: '1.5px solid #cfd7e4' }}>{title}</div>
    <p style={{ fontSize: 15.5, margin: '6px 0 0', lineHeight: 1.4, whiteSpace: 'pre-wrap' }}>{children}</p>
  </div>
)
const Line = ({ a, v }: { a: string; v: string }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15.5, marginBottom: 10 }}>
    <span style={{ color: GREY }}>{a} :</span><span style={{ fontWeight: 700 }}>{v}</span>
  </div>
)
