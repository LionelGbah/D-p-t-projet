import { ArrowDownToLine, SlidersHorizontal } from 'lucide-react'
import { DeviceScanButton } from '../components/DeviceScan'
import { appendScanLines, matchVariant, type DeviceScan } from '../lib/device-scan'
import { useMemo, useState } from 'react'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { dateTime, movementLabel, variantLabel } from '../lib/format'
import type { MovementType, VariantStock } from '../lib/types'
import { useAsync } from '../lib/useAsync'

export default function Stock() {
  const api = useApi()
  const { can } = useAuth()
  const movements = useAsync(() => api.listMovements(), [api])
  const variants = useAsync(() => api.listVariants(), [api])
  const [type, setType] = useState('')
  const [q, setQ] = useState('')
  const [entry, setEntry] = useState(false)
  const [adjust, setAdjust] = useState(false)

  const rows = useMemo(() => (movements.data ?? []).filter((m) =>
    (!type || m.movementType === type) &&
    (!q || [m.productLabel, m.reference, m.imei, m.reason].some((x) => x?.toLowerCase().includes(q.toLowerCase())))), [movements.data, type, q])

  const refresh = () => { movements.reload(); variants.reload() }

  return (
    <>
      <PageHeader title="Stocks" subtitle="Chaque mouvement validé est conservé : les corrections passent par une régularisation justifiée."
        actions={<>
          {can('stock.adjust') && <Button variant="secondary" onClick={() => setAdjust(true)}><SlidersHorizontal size={16} />Régulariser</Button>}
          {can('stock.entry') && <Button onClick={() => setEntry(true)}><ArrowDownToLine size={16} />Entrée de marchandises</Button>}
        </>} />

      <Card>
        <div className="grid gap-2 border-b border-slate-100 p-4 sm:grid-cols-[1fr_auto]">
          <Input placeholder="Produit, référence, IMEI, motif…" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Type de mouvement">
            <option value="">Tous les mouvements</option>
            {Object.entries(movementLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </div>
        <ErrorBox message={movements.error} />
        {movements.loading && !movements.data ? <Spinner /> : !rows.length ? <Empty>Aucun mouvement.</Empty> : (
          <Table head={['Date', 'Produit', 'Type', 'Qté', 'Référence', 'Motif', 'Utilisateur']}>
            {rows.map((m) => (
              <tr key={m.id}>
                <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">{dateTime(m.occurredAt)}</td>
                <td className="px-4 py-2.5"><div className="font-medium">{m.productLabel}</div>{m.imei && <div className="font-mono text-xs text-slate-500">{m.imei}</div>}</td>
                <td className="px-4 py-2.5"><Badge tone={m.quantity > 0 ? 'green' : m.movementType === 'sale_out' ? 'blue' : 'amber'}>{movementLabel[m.movementType as MovementType]}</Badge></td>
                <td className={`tabular px-4 py-2.5 font-medium ${m.quantity > 0 ? 'text-emerald-700' : ''}`}>{m.quantity > 0 ? '+' : ''}{m.quantity}</td>
                <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs">{m.reference}</td>
                <td className="px-4 py-2.5 text-slate-600">{m.reason}</td>
                <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">{m.userName ?? '—'}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      {entry && <StockEntryModal variants={variants.data ?? []} onClose={() => setEntry(false)} onDone={() => { setEntry(false); refresh() }} />}
      {adjust && <AdjustModal variants={variants.data ?? []} onClose={() => setAdjust(false)} onDone={() => { setAdjust(false); refresh() }} />}
    </>
  )
}

function VariantPicker({ variants, value, onChange }: { variants: VariantStock[]; value: string; onChange: (id: string) => void }) {
  return (
    <Select required value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choisir un produit…</option>
      {variants.map((v) => <option key={v.variantId} value={v.variantId}>{variantLabel(v)} — {v.sku} (stock {v.onHand})</option>)}
    </Select>
  )
}

/** Entrée de marchandises : saisie des IMEI une ligne par appareil (compatible douchette code-barres). */
export function StockEntryModal({ variant, variants = [], onClose, onDone }: { variant?: VariantStock; variants?: VariantStock[]; onClose: () => void; onDone: () => void }) {
  const api = useApi()
  const [variantId, setVariantId] = useState(variant?.variantId ?? '')
  const v = variant ?? variants.find((x) => x.variantId === variantId)
  const [qty, setQty] = useState(1)
  const [cost, setCost] = useState(0)
  const [reason, setReason] = useState('Achat fournisseur')
  const [imeis, setImeis] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [scanNote, setScanNote] = useState<string | null>(null)
  const lines = imeis.split('\n').map((l) => l.trim()).filter(Boolean)

  const onScan = (scan: DeviceScan) => {
    setImeis((cur) => appendScanLines(cur, scan))
    setScanNote(null)
    if (!variant && !variantId) {
      const m = matchVariant(scan, variants)
      if (m) {
        setVariantId(m.variantId)
        if (scan.color && m.color && scan.color.toLowerCase() !== m.color.toLowerCase())
          setScanNote(`Couleur lue sur la photo : ${scan.color}. Le produit choisi est en ${m.color} : vérifiez avant de valider.`)
      }
      else if (scan.model) setScanNote(`« ${[scan.model, scan.storage, scan.color].filter(Boolean).join(' · ')} » n'existe pas encore dans le catalogue : choisissez le produit, ou créez-le dans Produits.`)
    }
  }
  const serials = lines.map((l) => {
    const parts = l.split(/[\s,;]+/)
    return /^\d{15}$/.test(parts[0]) ? { imei1: parts[0], imei2: parts[1] } : { serialNumber: parts[0] }
  })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!v) return
    setBusy(true); setError(null)
    try { await api.stockEntry(v.variantId, v.isSerialized ? serials.length : qty, cost, reason, v.isSerialized ? serials : []); onDone() }
    catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title="Entrée de marchandises">
      <form onSubmit={submit} className="space-y-4">
        {variant ? <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm font-medium">{variantLabel(variant)}</div>
          : <Field label="Produit"><VariantPicker variants={variants} value={variantId} onChange={setVariantId} /></Field>}
        {(!v || v.isSerialized) && <DeviceScanButton onScan={onScan} />}
        {scanNote && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{scanNote}</p>}
        {v?.isSerialized ? (
          <Field label={`IMEI / numéros de série — ${serials.length} appareil(s)`} hint="Un appareil par ligne. Pour un double SIM : « IMEI1 IMEI2 ». Photo, douchette ou saisie à la main.">
            <textarea required rows={5} value={imeis} onChange={(e) => setImeis(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 font-mono text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
              placeholder={'356789012345678 356789012345679\n356789012345680'} />
          </Field>
        ) : v && <Field label="Quantité"><Input type="number" min={1} required value={qty} onChange={(e) => setQty(Number(e.target.value))} /></Field>}
        <Field label="Prix d'achat unitaire (FCFA, frais inclus)" hint="Sert au calcul du coût réel et de la marge.">
          <Input type="number" min={0} step={500} required value={cost || ''} onChange={(e) => setCost(Number(e.target.value))} />
        </Field>
        <Field label="Motif"><Input required value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Annuler</Button><Button disabled={busy || !v}>Valider l'entrée</Button></div>
      </form>
    </Modal>
  )
}

function AdjustModal({ variants, onClose, onDone }: { variants: VariantStock[]; onClose: () => void; onDone: () => void }) {
  const api = useApi()
  const [variantId, setVariantId] = useState('')
  const v = variants.find((x) => x.variantId === variantId)
  const serials = useAsync(() => (v?.isSerialized ? api.listSerials(v.variantId) : Promise.resolve([])), [api, v?.variantId])
  const [kind, setKind] = useState<'out' | 'in' | 'damaged'>('out')
  const [qty, setQty] = useState(1)
  const [serialId, setSerialId] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!v) return
    const n = v.isSerialized ? 1 : qty
    try { await api.adjustStock(v.variantId, kind === 'in' ? n : -n, reason, kind === 'damaged' ? 'damaged' : 'adjustment', serialId || undefined); onDone() }
    catch (err) { setError((err as Error).message) }
  }
  const eligible = (serials.data ?? []).filter((s) => (kind === 'in' ? s.status === 'returned' || s.status === 'damaged' : s.status === 'available'))

  return (
    <Modal open onClose={onClose} title="Régularisation de stock">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Produit"><VariantPicker variants={variants} value={variantId} onChange={setVariantId} /></Field>
        <Field label="Type">
          <Select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="out">Sortie (perte, écart constaté…)</option><option value="in">Entrée (écart constaté, retour…)</option><option value="damaged">Produit endommagé</option>
          </Select>
        </Field>
        {v?.isSerialized ? (
          <Field label="Appareil concerné">
            <Select required value={serialId} onChange={(e) => setSerialId(e.target.value)}>
              <option value="">Choisir l'IMEI…</option>
              {eligible.map((s) => <option key={s.id} value={s.id}>{s.imei1 ?? s.serialNumber}</option>)}
            </Select>
          </Field>
        ) : <Field label="Quantité"><Input type="number" min={1} value={qty} onChange={(e) => setQty(Number(e.target.value))} /></Field>}
        <Field label="Justification (obligatoire)"><Input required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. : écran fissuré à la réception" /></Field>
        <p className="text-xs text-slate-500">Cette opération est enregistrée avec votre nom et apparaît dans le journal d'audit.</p>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Annuler</Button><Button disabled={!v}>Enregistrer</Button></div>
      </form>
    </Modal>
  )
}
