import { Printer, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { IdebaReceipt, loadReceiptStyle, receiptStyles, saveReceiptStyle, type ReceiptStyle } from '../components/IdebaReceipt'
import { Badge, Button, Card, cx, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { channelLabel, dateTime, methodAccountType, money, paymentLabel } from '../lib/format'
import type { PaymentMethod } from '../lib/types'
import { useAsync } from '../lib/useAsync'
import { downloadCsv } from './Products'
import Proformas from './Proformas'

export default function Sales() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('onglet') === 'proforma' ? 'proforma' : 'sales'
  return (
    <>
      <div className="no-print mb-5 inline-flex rounded-xl border border-slate-200 bg-white p-1">
        {([['sales', 'Ventes'], ['proforma', 'Pro forma (devis)']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setParams(k === 'sales' ? {} : { onglet: 'proforma' })}
            className={cx('whitespace-nowrap rounded-lg px-4 py-1.5 text-sm', tab === k ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
        ))}
      </div>
      {tab === 'sales' ? <SalesList /> : <Proformas />}
    </>
  )
}

function SalesList() {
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
  const [layout, setLayout] = useState<ReceiptStyle>(loadReceiptStyle)
  const s = sale.data

  const act = async (fn: () => Promise<void>) => {
    setError(null)
    try { await fn(); sale.reload(); onChanged?.() } catch (e) { setError((e as Error).message) }
  }

  return (
    <Modal open onClose={onClose} title={s ? `Vente ${s.reference}` : 'Vente'} wide>
      {!s ? <Spinner /> : (
        <>
          <div className="no-print mb-4 flex justify-center">
            <StylePicker value={layout} onChange={(v) => { setLayout(v); saveReceiptStyle(v) }} />
          </div>
          <IdebaReceipt sale={s} layout={layout} />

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

/** Choix du modèle de reçu (mémorisé sur cet appareil). */
export function StylePicker({ value, onChange }: { value: ReceiptStyle; onChange: (v: ReceiptStyle) => void }) {
  return (
    <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1" role="radiogroup" aria-label="Modèle de reçu">
      {receiptStyles.map((o) => (
        <button key={o.value} role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cx('whitespace-nowrap rounded-lg px-3 py-1 text-sm', value === o.value ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{o.label}</button>
      ))}
    </div>
  )
}
