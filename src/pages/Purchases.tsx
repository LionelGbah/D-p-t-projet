import { DeviceScanButton } from '../components/DeviceScan'
import { appendScanLines } from '../lib/device-scan'
import { PackageCheck, Plus, Search, Trash2, Wallet } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge, Button, Card, cx, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, StatTile, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { date, methodAccountType, money, paymentLabel, variantLabel } from '../lib/format'
import type { PaymentMethod, PurchaseDetail, PurchaseStatus, ReceptionLine, Supplier, SupplierWithStats } from '../lib/types'
import { useAsync } from '../lib/useAsync'

const STATUS: Record<PurchaseStatus, { label: string; tone: 'neutral' | 'blue' | 'green' | 'amber' | 'red' }> = {
  draft: { label: 'Brouillon', tone: 'neutral' }, ordered: { label: 'Commandé', tone: 'blue' },
  partially_received: { label: 'Reçu partiellement', tone: 'amber' }, received: { label: 'Reçu', tone: 'green' },
  cancelled: { label: 'Annulé', tone: 'red' },
}

export default function Purchases() {
  const { can } = useAuth()
  const [tab, setTab] = useState<'orders' | 'suppliers'>('orders')
  return (
    <>
      <PageHeader title="Achats & fournisseurs" subtitle="Le coût réel de chaque produit intègre les frais de transport et autres frais." />
      <div className="mb-4 inline-flex rounded-xl border border-slate-200 bg-white p-1">
        {([['orders', 'Commandes fournisseurs'], ['suppliers', 'Fournisseurs']] as const).filter(([k]) => k === 'orders' || can('suppliers.view')).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cx('rounded-lg px-4 py-1.5 text-sm', tab === k ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
        ))}
      </div>
      {tab === 'orders' ? <Orders /> : <Suppliers />}
    </>
  )
}

// ---------------------------------------------------------------------------
// Commandes fournisseurs
// ---------------------------------------------------------------------------
function Orders() {
  const api = useApi()
  const { can } = useAuth()
  const { data, error, loading, reload } = useAsync(() => api.listPurchases(), [api])
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  const rows = useMemo(() => (data ?? []).filter((p) =>
    (!status || (status === 'open' ? ['ordered', 'partially_received'].includes(p.status) : status === 'due' ? p.status !== 'cancelled' && p.balanceDue > 0 : p.status === status)) &&
    (!q || [p.reference, p.supplierName, p.supplierInvoiceRef].some((x) => x?.toLowerCase().includes(q.toLowerCase())))), [data, status, q])
  const active = (data ?? []).filter((p) => p.status !== 'cancelled')
  const debt = active.reduce((a, p) => a + p.balanceDue, 0)
  const pending = active.filter((p) => ['ordered', 'partially_received'].includes(p.status)).length

  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Dettes fournisseurs" value={money(debt)} tone={debt ? 'warn' : undefined} hint="Reste à payer" />
        <StatTile label="Commandes en attente" value={String(pending)} hint="À réceptionner" />
      </div>
      <Card>
        <div className="grid gap-2 border-b border-slate-100 p-4 sm:grid-cols-[1fr_auto_auto]">
          <div className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input className="pl-9" placeholder="Référence, fournisseur, n° de facture…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Statut">
            <option value="">Toutes</option><option value="open">À réceptionner</option><option value="due">Avec reste à payer</option>
            <option value="received">Reçues</option><option value="cancelled">Annulées</option>
          </Select>
          {can('purchases.manage') && <Button onClick={() => setCreating(true)}><Plus size={16} />Nouvelle commande</Button>}
        </div>
        <ErrorBox message={error} />
        {loading && !data ? <Spinner /> : !rows.length ? <Empty>Aucune commande fournisseur.</Empty> : (
          <Table head={['Référence', 'Fournisseur', 'Commandée le', 'Facture', 'Total', 'Payé', 'Reste dû', 'Statut']}>
            {rows.map((p) => (
              <tr key={p.id} className="cursor-pointer hover:bg-slate-50/70" onClick={() => setOpen(p.id)}>
                <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">{p.reference}</td>
                <td className="px-4 py-3 font-medium">{p.supplierName}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-500">{p.orderedAt ? date(p.orderedAt) : '—'}</td>
                <td className="px-4 py-3 font-mono text-xs text-slate-500">{p.supplierInvoiceRef ?? '—'}</td>
                <td className="tabular whitespace-nowrap px-4 py-3">{money(p.total)}</td>
                <td className="tabular whitespace-nowrap px-4 py-3 text-slate-600">{money(p.amountPaid)}</td>
                <td className="tabular whitespace-nowrap px-4 py-3">{p.balanceDue > 0 && p.status !== 'cancelled' ? <span className="font-medium text-amber-700">{money(p.balanceDue)}</span> : '—'}</td>
                <td className="px-4 py-3"><Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge></td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {creating && <NewPurchaseModal onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); reload(); setOpen(id) }} />}
      {open && <PurchaseModal id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </>
  )
}

interface DraftLine { key: string; variantId: string; quantity: number; unitCost: number }

function NewPurchaseModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const api = useApi()
  const suppliers = useAsync(() => api.listSuppliers(), [api])
  const variants = useAsync(() => api.listVariants(), [api])
  const [supplierId, setSupplierId] = useState('')
  const [invoice, setInvoice] = useState('')
  const [expectedAt, setExpectedAt] = useState('')
  const [shipping, setShipping] = useState(0)
  const [other, setOther] = useState(0)
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<DraftLine[]>([{ key: crypto.randomUUID(), variantId: '', quantity: 1, unitCost: 0 }])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const subtotal = lines.reduce((a, l) => a + l.quantity * l.unitCost, 0)
  const ratio = subtotal > 0 ? (shipping + other) / subtotal : 0
  const set = (key: string, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null)
    try {
      const r = await api.createPurchase({ supplierId, supplierInvoiceRef: invoice || undefined, expectedAt: expectedAt || undefined,
        shippingFees: shipping, otherFees: other, notes: notes || undefined,
        items: lines.filter((l) => l.variantId).map((l) => ({ variantId: l.variantId, quantity: l.quantity, unitCost: l.unitCost })) })
      onCreated(r.purchaseId)
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title="Nouvelle commande fournisseur" wide>
      <form onSubmit={submit} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Fournisseur *">
            <Select required value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Choisir…</option>
              {suppliers.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="N° de facture fournisseur"><Input value={invoice} onChange={(e) => setInvoice(e.target.value)} /></Field>
          <Field label="Livraison prévue le"><Input type="date" value={expectedAt} onChange={(e) => setExpectedAt(e.target.value)} /></Field>
        </div>

        <div>
          <div className="mb-2 text-xs font-medium text-slate-600">Produits commandés</div>
          <div className="space-y-2">
            {lines.map((l) => (
              <div key={l.key} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_90px_150px_auto]">
                <Select required value={l.variantId} onChange={(e) => set(l.key, { variantId: e.target.value })} aria-label="Produit">
                  <option value="">Produit…</option>
                  {variants.data?.map((v) => <option key={v.variantId} value={v.variantId}>{variantLabel(v)} — {v.sku}</option>)}
                </Select>
                <Input type="number" min={1} required value={l.quantity} onChange={(e) => set(l.key, { quantity: Number(e.target.value) })} aria-label="Quantité" className="sm:order-none" />
                <Input type="number" min={0} step={500} required placeholder="Prix unitaire" value={l.unitCost || ''} onChange={(e) => set(l.key, { unitCost: Number(e.target.value) })} aria-label="Prix d'achat unitaire" />
                <Button type="button" variant="ghost" className="px-2" aria-label="Retirer la ligne" disabled={lines.length === 1}
                  onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 size={16} /></Button>
              </div>
            ))}
          </div>
          <button type="button" className="mt-2 text-xs font-medium text-brand-600 hover:underline"
            onClick={() => setLines((ls) => [...ls, { key: crypto.randomUUID(), variantId: '', quantity: 1, unitCost: 0 }])}>+ Ajouter un produit</button>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Frais de transport (FCFA)"><Input type="number" min={0} step={500} value={shipping || ''} onChange={(e) => setShipping(Number(e.target.value))} /></Field>
          <Field label="Autres frais (douane, transit…)"><Input type="number" min={0} step={500} value={other || ''} onChange={(e) => setOther(Number(e.target.value))} /></Field>
          <Field label="Notes"><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>

        <div className="rounded-xl bg-slate-50 p-4 text-sm">
          <div className="flex justify-between"><span className="text-slate-600">Marchandises</span><span className="tabular">{money(subtotal)}</span></div>
          <div className="flex justify-between"><span className="text-slate-600">Frais</span><span className="tabular">{money(shipping + other)}</span></div>
          <div className="mt-1 flex justify-between font-semibold"><span>Total à payer</span><span className="tabular">{money(subtotal + shipping + other)}</span></div>
          {ratio > 0 && <p className="mt-2 text-xs text-slate-500">Les frais seront répartis au prorata : chaque prix unitaire est majoré de {(ratio * 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} % pour obtenir le coût réel.</p>}
        </div>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Annuler</Button><Button disabled={busy}>Enregistrer la commande</Button></div>
      </form>
    </Modal>
  )
}

export function PurchaseModal({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const api = useApi()
  const { can } = useAuth()
  const p = useAsync(() => api.getPurchase(id), [api, id])
  const [mode, setMode] = useState<'view' | 'receive' | 'pay' | 'cancel'>('view')
  const [error, setError] = useState<string | null>(null)
  const d = p.data
  const done = () => { setMode('view'); setError(null); p.reload(); onChanged() }
  const open = d && ['ordered', 'partially_received'].includes(d.status)

  return (
    <Modal open onClose={onClose} title={d ? `Commande ${d.reference}` : 'Commande'} wide>
      {!d ? <Spinner /> : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge>
            <span className="font-medium">{d.supplierName}</span>
            {d.supplierInvoiceRef && <span className="text-slate-500">· Facture {d.supplierInvoiceRef}</span>}
            {d.orderedAt && <span className="text-slate-500">· Commandée le {date(d.orderedAt)}</span>}
            {d.expectedAt && open && <span className="text-slate-500">· Attendue le {date(d.expectedAt)}</span>}
          </div>

          <Card>
            <Table head={['Produit', 'Reçu / commandé', 'Prix unitaire', 'Coût réel', 'Montant']}>
              {d.items.map((i) => (
                <tr key={i.id}>
                  <td className="px-4 py-2.5"><div className="font-medium">{i.label}</div><div className="font-mono text-xs text-slate-500">{i.sku}{i.isSerialized && ' · IMEI'}</div></td>
                  <td className="tabular px-4 py-2.5"><span className={i.qtyReceived >= i.qtyOrdered ? 'text-emerald-700' : ''}>{i.qtyReceived} / {i.qtyOrdered}</span></td>
                  <td className="tabular whitespace-nowrap px-4 py-2.5">{money(i.unitCost)}</td>
                  <td className="tabular whitespace-nowrap px-4 py-2.5 text-slate-600">{money(i.landedUnitCost ?? Math.round(i.unitCost * (1 + (d.subtotal ? (d.shippingFees + d.otherFees) / d.subtotal : 0))))}</td>
                  <td className="tabular whitespace-nowrap px-4 py-2.5">{money(i.qtyOrdered * i.unitCost)}</td>
                </tr>
              ))}
            </Table>
          </Card>

          <div className="grid gap-4 sm:grid-cols-2">
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt className="text-slate-600">Marchandises</dt><dd className="tabular">{money(d.subtotal)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Transport</dt><dd className="tabular">{money(d.shippingFees)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Autres frais</dt><dd className="tabular">{money(d.otherFees)}</dd></div>
              <div className="flex justify-between font-semibold"><dt>Total</dt><dd className="tabular">{money(d.total)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Payé</dt><dd className="tabular">{money(d.amountPaid)}</dd></div>
              {d.status !== 'cancelled' && <div className="flex justify-between font-semibold text-amber-700"><dt>Reste dû</dt><dd className="tabular">{money(d.balanceDue)}</dd></div>}
            </dl>
            <div>
              <div className="mb-1 text-xs font-medium text-slate-600">Paiements</div>
              {!d.payments.length ? <p className="text-sm text-slate-400">Aucun paiement.</p> : (
                <ul className="space-y-1 text-sm">{d.payments.map((x, k) => (
                  <li key={k} className="flex justify-between"><span className="text-slate-600">{date(x.paidAt)} · {paymentLabel[x.method]} · {x.accountName}</span><span className="tabular">{money(x.amount)}</span></li>
                ))}</ul>
              )}
            </div>
          </div>
          {d.notes && <p className="whitespace-pre-line rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">{d.notes}</p>}

          <ErrorBox message={error} />
          {mode === 'view' && (
            <div className="flex flex-wrap justify-end gap-2">
              {can('purchases.manage') && open && d.amountPaid === 0 && d.items.every((i) => i.qtyReceived === 0) &&
                <Button variant="secondary" onClick={() => setMode('cancel')}>Annuler la commande</Button>}
              {can('purchases.pay') && d.status !== 'cancelled' && d.balanceDue > 0 && <Button variant="secondary" onClick={() => setMode('pay')}><Wallet size={16} />Payer le fournisseur</Button>}
              {can('purchases.receive') && open && <Button onClick={() => setMode('receive')}><PackageCheck size={16} />Réceptionner</Button>}
            </div>
          )}
          {mode === 'receive' && <ReceptionForm d={d} onCancel={() => setMode('view')} onError={setError} onDone={done} />}
          {mode === 'pay' && <SupplierPaymentForm d={d} onCancel={() => setMode('view')} onError={setError} onDone={done} />}
          {mode === 'cancel' && <CancelPurchaseForm d={d} onCancel={() => setMode('view')} onError={setError} onDone={done} />}
        </div>
      )}
    </Modal>
  )
}

/** Réception : quantité par ligne ; pour les appareils sérialisés, un IMEI par ligne (scanner compatible). */
function ReceptionForm({ d, onCancel, onError, onDone }: { d: PurchaseDetail; onCancel: () => void; onError: (e: string | null) => void; onDone: () => void }) {
  const api = useApi()
  const remaining = d.items.filter((i) => i.qtyReceived < i.qtyOrdered)
  const [qty, setQty] = useState<Record<string, number>>(Object.fromEntries(remaining.map((i) => [i.id, i.isSerialized ? 0 : i.qtyOrdered - i.qtyReceived])))
  const [imeis, setImeis] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const parse = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const parts = l.split(/[\s,;]+/)
    return /^\d{15}$/.test(parts[0]) ? { imei1: parts[0], imei2: parts[1] } : { serialNumber: parts[0] }
  })

  const submit = async () => {
    setBusy(true); onError(null)
    try {
      const lines: ReceptionLine[] = remaining.map((i) => {
        const serials = i.isSerialized ? parse(imeis[i.id] ?? '') : []
        return { purchaseItemId: i.id, quantity: i.isSerialized ? serials.length : qty[i.id] ?? 0, serials }
      }).filter((l) => l.quantity > 0)
      if (!lines.length) throw new Error('Aucune quantité reçue saisie')
      await api.receivePurchase(d.id, lines)
      onDone()
    } catch (e) { onError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <Card className="space-y-4 border-brand-200 p-4">
      <div className="text-sm font-semibold">Réception de marchandises</div>
      {remaining.map((i) => {
        const left = i.qtyOrdered - i.qtyReceived
        const n = i.isSerialized ? parse(imeis[i.id] ?? '').length : qty[i.id] ?? 0
        return (
          <div key={i.id} className="space-y-1.5">
            <div className="flex items-center justify-between text-sm"><span className="font-medium">{i.label}</span><span className={cx('text-xs', n > left ? 'text-red-600' : 'text-slate-500')}>{n} / {left} restant(s)</span></div>
            {i.isSerialized ? (<>
              <DeviceScanButton label="Photo de la boîte" onScan={(scan) => setImeis((x) => ({ ...x, [i.id]: appendScanLines(x[i.id] ?? '', scan) }))} />
              <textarea rows={Math.min(Math.max(left, 2), 6)} value={imeis[i.id] ?? ''} onChange={(e) => setImeis((x) => ({ ...x, [i.id]: e.target.value }))}
                placeholder="Un IMEI par ligne (double SIM : « IMEI1 IMEI2 »)" aria-label={`IMEI reçus — ${i.label}`}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100" />
            </>) : (
              <Input type="number" min={0} max={left} value={qty[i.id] ?? 0} onChange={(e) => setQty((x) => ({ ...x, [i.id]: Number(e.target.value) }))} aria-label={`Quantité reçue — ${i.label}`} />
            )}
          </div>
        )
      })}
      <p className="text-xs text-slate-500">Le stock et le coût de revient (frais inclus) sont mis à jour à la validation. Laissez à 0 ce qui n'est pas encore arrivé.</p>
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onCancel}>Retour</Button><Button disabled={busy} onClick={submit}>Valider la réception</Button></div>
    </Card>
  )
}

function SupplierPaymentForm({ d, onCancel, onError, onDone }: { d: PurchaseDetail; onCancel: () => void; onError: (e: string | null) => void; onDone: () => void }) {
  const api = useApi()
  const accounts = useAsync(() => api.listAccounts(), [api])
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer')
  const [amount, setAmount] = useState(d.balanceDue)
  const [ref, setRef] = useState('')
  const submit = async () => {
    onError(null)
    try {
      const acc = accounts.data?.find((a) => a.accountType === methodAccountType[method])
      if (!acc) throw new Error('Aucun compte de trésorerie pour ce moyen de paiement')
      await api.paySupplier(d.id, method, acc.id, amount, ref || undefined); onDone()
    } catch (e) { onError((e as Error).message) }
  }
  return (
    <Card className="space-y-3 border-brand-200 p-4">
      <div className="text-sm font-semibold">Paiement fournisseur</div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} aria-label="Moyen de paiement">
          {(['bank_transfer', 'cash', 'orange_money', 'mtn_momo', 'wave'] as PaymentMethod[]).map((m) => <option key={m} value={m}>{paymentLabel[m]}</option>)}
        </Select>
        <Input type="number" min={1} max={d.balanceDue} value={amount || ''} onChange={(e) => setAmount(Number(e.target.value))} aria-label="Montant" />
        <Input placeholder="Réf. transaction (facultatif)" value={ref} onChange={(e) => setRef(e.target.value)} />
      </div>
      <p className="text-xs text-slate-500">Reste dû : {money(d.balanceDue)}. Un paiement partiel (acompte) est possible.</p>
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onCancel}>Retour</Button><Button onClick={submit}>Enregistrer le paiement</Button></div>
    </Card>
  )
}

function CancelPurchaseForm({ d, onCancel, onError, onDone }: { d: PurchaseDetail; onCancel: () => void; onError: (e: string | null) => void; onDone: () => void }) {
  const api = useApi()
  const [reason, setReason] = useState('')
  return (
    <Card className="space-y-3 border-red-200 p-4">
      <Field label="Motif d'annulation (obligatoire)"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>Retour</Button>
        <Button variant="danger" disabled={!reason.trim()} onClick={async () => {
          onError(null)
          try { await api.cancelPurchase(d.id, reason); onDone() } catch (e) { onError((e as Error).message) }
        }}>Confirmer l'annulation</Button>
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Fournisseurs
// ---------------------------------------------------------------------------
function Suppliers() {
  const api = useApi()
  const { can } = useAuth()
  const { data, error, loading, reload } = useAsync(() => api.listSuppliers(), [api])
  const [editing, setEditing] = useState<SupplierWithStats | 'new' | null>(null)
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-slate-100 p-4">
        <span className="text-sm text-slate-500">{data ? `${data.length} fournisseurs` : ''}</span>
        {can('suppliers.manage') && <Button onClick={() => setEditing('new')}><Plus size={16} />Nouveau fournisseur</Button>}
      </div>
      <ErrorBox message={error} />
      {loading && !data ? <Spinner /> : !data?.length ? <Empty>Aucun fournisseur.</Empty> : (
        <Table head={['Fournisseur', 'Contact', 'Pays', 'Achats', 'Total acheté', 'Solde dû', 'Dernier achat']}>
          {data.map((s) => (
            <tr key={s.id} className={cx(can('suppliers.manage') && 'cursor-pointer hover:bg-slate-50/70')} onClick={() => can('suppliers.manage') && setEditing(s)}>
              <td className="px-4 py-3 font-medium">{s.name}</td>
              <td className="px-4 py-3 text-slate-600">{[s.contactName, s.phone].filter(Boolean).join(' · ') || '—'}</td>
              <td className="px-4 py-3 text-slate-600">{s.country ?? '—'}</td>
              <td className="tabular px-4 py-3">{s.purchasesCount}</td>
              <td className="tabular whitespace-nowrap px-4 py-3">{money(s.totalPurchased)}</td>
              <td className="tabular whitespace-nowrap px-4 py-3">{s.balanceDue > 0 ? <span className="font-medium text-amber-700">{money(s.balanceDue)}</span> : '—'}</td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-500">{s.lastPurchaseAt ? date(s.lastPurchaseAt) : '—'}</td>
            </tr>
          ))}
        </Table>
      )}
      {editing && <SupplierModal supplier={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload() }} />}
    </Card>
  )
}

function SupplierModal({ supplier, onClose, onSaved }: { supplier: Supplier | null; onClose: () => void; onSaved: () => void }) {
  const api = useApi()
  const [f, setF] = useState<Omit<Supplier, 'id'>>({ name: supplier?.name ?? '', contactName: supplier?.contactName ?? null, phone: supplier?.phone ?? null,
    email: supplier?.email ?? null, address: supplier?.address ?? null, country: supplier?.country ?? "Côte d'Ivoire", notes: supplier?.notes ?? null })
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value || null }))
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null)
    try { await api.saveSupplier({ ...f, name: f.name ?? '', id: supplier?.id }); onSaved() } catch (err) { setError((err as Error).message) }
  }
  return (
    <Modal open onClose={onClose} title={supplier ? supplier.name : 'Nouveau fournisseur'}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Nom commercial *"><Input required value={f.name} onChange={set('name')} /></Field></div>
        <Field label="Contact"><Input value={f.contactName ?? ''} onChange={set('contactName')} /></Field>
        <Field label="Téléphone"><Input type="tel" value={f.phone ?? ''} onChange={set('phone')} /></Field>
        <Field label="E-mail"><Input type="email" value={f.email ?? ''} onChange={set('email')} /></Field>
        <Field label="Pays"><Input value={f.country ?? ''} onChange={set('country')} /></Field>
        <div className="sm:col-span-2"><Field label="Adresse"><Input value={f.address ?? ''} onChange={set('address')} /></Field></div>
        <div className="sm:col-span-2"><Field label="Notes"><Input value={f.notes ?? ''} onChange={set('notes')} /></Field></div>
        <div className="sm:col-span-2"><ErrorBox message={error} /></div>
        <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="secondary" onClick={onClose}>Annuler</Button><Button>Enregistrer</Button></div>
      </form>
    </Modal>
  )
}
