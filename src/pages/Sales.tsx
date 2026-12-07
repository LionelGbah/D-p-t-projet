import { Printer, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { channelLabel, date, dateTime, methodAccountType, money, paymentLabel } from '../lib/format'
import type { PaymentMethod } from '../lib/types'
import { useAsync } from '../lib/useAsync'
import { downloadCsv } from './Products'

export default function Sales() {
  const api = useApi()
  const { can } = useAuth()
  const { data, error, loading, reload } = useAsync(() => api.listSales(), [api])
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  const rows = useMemo(() => (data ?? []).filter((s) =>
    (!q || [s.reference, s.customerName, s.customerPhone].some((x) => x?.toLowerCase().includes(q.toLowerCase()))) &&
    (!status || (status === 'due' ? s.status === 'confirmed' && s.balanceDue > 0 : s.status === status))), [data, q, status])

  return (
    <>
      <PageHeader title="Ventes" subtitle="Montant vendu, montant encaissé et reste à recevoir sont suivis séparément."
        actions={can('reports.export') && <Button variant="secondary" onClick={() => downloadCsv('ventes.csv', [
          ['Référence', 'Date', 'Client', 'Téléphone', 'Canal', 'Statut', 'Total', 'Encaissé', 'Reste'],
          ...rows.map((s) => [s.reference, dateTime(s.soldAt), s.customerName, s.customerPhone, channelLabel[s.channel], s.status, s.total, s.amountPaid, s.balanceDue])])}>Exporter</Button>} />
      <Card>
        <div className="grid gap-2 border-b border-slate-100 p-4 sm:grid-cols-[1fr_auto]">
          <div className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input className="pl-9" placeholder="Référence, client, téléphone…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Statut">
            <option value="">Toutes</option><option value="confirmed">Confirmées</option><option value="due">Avec reste à payer</option><option value="cancelled">Annulées</option>
          </Select>
        </div>
        <ErrorBox message={error} />
        {loading && !data ? <Spinner /> : !rows.length ? <Empty>Aucune vente.</Empty> : (
          <Table head={['Référence', 'Date', 'Client', 'Canal', 'Total', 'Encaissé', 'Reste', 'Statut']}>
            {rows.map((s) => (
              <tr key={s.id} className="cursor-pointer hover:bg-slate-50/70" onClick={() => setOpen(s.id)}>
                <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">{s.reference}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-500">{dateTime(s.soldAt)}</td>
                <td className="px-4 py-3">{s.customerName ?? <span className="text-slate-400">Client comptoir</span>}</td>
                <td className="px-4 py-3 text-slate-600">{channelLabel[s.channel]}</td>
                <td className="tabular whitespace-nowrap px-4 py-3 font-medium">{money(s.total)}</td>
                <td className="tabular whitespace-nowrap px-4 py-3 text-slate-600">{money(s.amountPaid)}</td>
                <td className="tabular whitespace-nowrap px-4 py-3">{s.balanceDue > 0 && s.status === 'confirmed' ? <span className="font-medium text-amber-700">{money(s.balanceDue)}</span> : '—'}</td>
                <td className="px-4 py-3">{s.status === 'cancelled' ? <Badge tone="red">Annulée</Badge> : s.balanceDue > 0 ? <Badge tone="amber">Partiel</Badge> : <Badge tone="green">Payée</Badge>}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {open && <ReceiptModal saleId={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </>
  )
}

/** Reçu de vente : impression ou « Enregistrer au format PDF » depuis la boîte d'impression. */
export function ReceiptModal({ saleId, onClose, onChanged }: { saleId: string; onClose: () => void; onChanged?: () => void }) {
  const api = useApi()
  const { can } = useAuth()
  const sale = useAsync(() => api.getSale(saleId), [api, saleId])
  const accounts = useAsync(() => api.listAccounts(), [api])
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [payAmount, setPayAmount] = useState(0)
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash')
  const [error, setError] = useState<string | null>(null)
  const s = sale.data

  const act = async (fn: () => Promise<void>) => {
    setError(null)
    try { await fn(); sale.reload(); onChanged?.() } catch (e) { setError((e as Error).message) }
  }

  return (
    <Modal open onClose={onClose} title={s ? `Vente ${s.reference}` : 'Vente'} wide>
      {!s ? <Spinner /> : (
        <>
          <div id="receipt" className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-sm">
            <div className="text-center">
              <div className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-xl bg-brand-600 text-sm font-bold text-white">ID</div>
              <div className="text-base font-semibold">IDEBA TECH</div>
              <div className="text-xs text-slate-500">Treichville, Abidjan · idebatech.com</div>
            </div>
            <div className="my-4 border-t border-dashed border-slate-300" />
            <div className="flex justify-between text-xs text-slate-600"><span>Reçu {s.reference}</span><span>{dateTime(s.soldAt)}</span></div>
            {s.customerName && <div className="text-xs text-slate-600">Client : {s.customerName} · {s.customerPhone}</div>}
            {s.sellerName && <div className="text-xs text-slate-600">Vendeur : {s.sellerName}</div>}
            {s.status === 'cancelled' && <div className="mt-2 rounded-lg bg-red-50 px-2 py-1 text-center text-xs font-semibold text-red-700">VENTE ANNULÉE — {s.cancellationReason}</div>}
            <div className="my-4 border-t border-dashed border-slate-300" />
            <ul className="space-y-2">
              {s.items.map((it, i) => (
                <li key={i}>
                  <div className="flex justify-between gap-2"><span>{it.quantity} × {it.description}</span><span className="tabular whitespace-nowrap">{money(it.lineTotal)}</span></div>
                  {it.imei && <div className="font-mono text-xs text-slate-500">IMEI {it.imei}</div>}
                  {it.discount > 0 && <div className="text-xs text-slate-500">Remise − {money(it.discount)}</div>}
                </li>
              ))}
            </ul>
            <div className="my-4 border-t border-dashed border-slate-300" />
            <dl className="space-y-1">
              {s.deliveryFee > 0 && <div className="flex justify-between"><dt>Livraison</dt><dd className="tabular">{money(s.deliveryFee)}</dd></div>}
              <div className="flex justify-between text-base font-semibold"><dt>Total</dt><dd className="tabular">{money(s.total)}</dd></div>
              {s.payments.map((p, i) => (
                <div key={i} className="flex justify-between text-xs text-slate-600"><dt>{p.amount < 0 ? 'Remboursement' : paymentLabel[p.method]} · {date(p.paidAt)}</dt><dd className="tabular">{money(p.amount)}</dd></div>
              ))}
              {s.balanceDue > 0 && s.status === 'confirmed' && <div className="flex justify-between font-semibold text-amber-700"><dt>Reste à payer</dt><dd className="tabular">{money(s.balanceDue)}</dd></div>}
            </dl>
            {s.warranties.length > 0 && (
              <>
                <div className="my-4 border-t border-dashed border-slate-300" />
                <div className="text-xs font-semibold">Garanties</div>
                <ul className="mt-1 space-y-1 text-xs text-slate-600">
                  {s.warranties.map((w) => (
                    <li key={w.number}>{w.number} — {w.description}{w.imei ? ` (${w.imei})` : ''} : jusqu'au {date(w.expiresAt)}{w.status === 'void' ? ' — annulée' : ''}
                      {w.conditions && <div className="text-[11px] text-slate-400">{w.conditions}</div>}</li>
                  ))}
                </ul>
              </>
            )}
            <div className="mt-5 text-center text-xs text-slate-500">Merci pour votre confiance.<br />IDEBA TECH — L'innovation à votre portée.</div>
          </div>

          <div className="no-print mt-5 space-y-4">
            <ErrorBox message={error} />
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => window.print()}><Printer size={16} />Imprimer / PDF</Button>
              {can('sales.cancel') && s.status === 'confirmed' && <Button variant="secondary" onClick={() => setCancelling(true)}>Annuler la vente</Button>}
            </div>

            {can('payments.collect') && s.status === 'confirmed' && s.balanceDue > 0 && (
              <Card className="p-4">
                <div className="mb-3 text-sm font-semibold">Encaisser un règlement</div>
                <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)} aria-label="Moyen de paiement">
                    {(['cash', 'orange_money', 'mtn_momo', 'wave', 'bank_transfer'] as PaymentMethod[]).map((m) => <option key={m} value={m}>{paymentLabel[m]}</option>)}
                  </Select>
                  <Input type="number" placeholder={String(s.balanceDue)} value={payAmount || ''} onChange={(e) => setPayAmount(Number(e.target.value))} aria-label="Montant" />
                  <Button onClick={() => act(async () => {
                    const acc = accounts.data?.find((a) => a.accountType === methodAccountType[payMethod])
                    if (!acc) throw new Error('Compte introuvable')
                    await api.addSalePayment(s.id, payMethod, acc.id, payAmount || s.balanceDue); setPayAmount(0)
                  })}>Encaisser</Button>
                </div>
              </Card>
            )}

            {cancelling && (
              <Card className="border-red-200 p-4">
                <p className="mb-3 text-sm text-slate-600">L'annulation remet les produits en stock, rembourse les paiements sur leurs comptes d'origine et annule les garanties. La vente reste visible dans l'historique.</p>
                <Field label="Motif d'annulation (obligatoire)"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                <div className="mt-3 flex justify-end gap-2">
                  <Button variant="secondary" onClick={() => setCancelling(false)}>Retour</Button>
                  <Button variant="danger" disabled={!reason.trim()} onClick={() => act(async () => { await api.cancelSale(s.id, reason); setCancelling(false) })}>Confirmer l'annulation</Button>
                </div>
              </Card>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
