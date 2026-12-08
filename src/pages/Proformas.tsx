import { FileText, Plus, Printer, Search, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { IdebaDocument, proformaToDoc } from '../components/IdebaReceipt'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { date, money } from '../lib/format'
import type { Proforma, RecipientTitle, VariantStock } from '../lib/types'
import { useAsync } from '../lib/useAsync'

const titleLabel: Record<RecipientTitle, string> = { MONSIEUR: 'Monsieur', MADAME: 'Madame', ENTREPRISE: 'Entreprise' }
const isExpired = (p: Proforma) => new Date(p.expiresAt).getTime() < Date.now()

/** Factures pro forma (devis) : n'engagent ni le stock ni la caisse. */
export default function Proformas() {
  const api = useApi()
  const { can } = useAuth()
  const { data, error, loading, reload } = useAsync(() => api.listProformas(), [api])
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Proforma | null>(null)
  const [creating, setCreating] = useState(false)

  const rows = useMemo(() => (data ?? []).filter((p) =>
    !q || [p.reference, p.recipientName, p.recipientPhone].some((x) => x?.toLowerCase().includes(q.toLowerCase()))), [data, q])

  return (
    <>
      <PageHeader title="Factures pro forma" subtitle="Devis remis au client ou à l'entreprise : aucun effet sur le stock ni sur la caisse."
        actions={can('sales.create') && <Button onClick={() => setCreating(true)}><Plus size={16} />Nouvelle pro forma</Button>} />
      <Card>
        <div className="border-b border-slate-100 p-4">
          <div className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input className="pl-9" placeholder="Référence, destinataire, téléphone…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
        <ErrorBox message={error} />
        {loading && !data ? <Spinner /> : !rows.length ? <Empty>Aucune pro forma.</Empty> : (
          <Table head={['Référence', 'Date', 'Destinataire', 'Total', 'Validité', 'Établie par']}>
            {rows.map((p) => (
              <tr key={p.id} className="cursor-pointer hover:bg-slate-50/70" onClick={() => setOpen(p)}>
                <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">{p.reference}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-500">{date(p.createdAt)}</td>
                <td className="px-4 py-3"><span className="text-slate-400">{titleLabel[p.recipientTitle]} · </span>{p.recipientName}</td>
                <td className="tabular whitespace-nowrap px-4 py-3 font-medium">{money(p.total)}</td>
                <td className="whitespace-nowrap px-4 py-3">{isExpired(p) ? <Badge tone="neutral">Expirée</Badge> : <Badge tone="green">Valide jusqu'au {date(p.expiresAt)}</Badge>}</td>
                <td className="px-4 py-3 text-slate-600">{p.createdByName ?? '—'}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {open && <ProformaModal p={open} onClose={() => setOpen(null)} />}
      {creating && <NewProformaModal onClose={() => setCreating(false)} onCreated={async (ref) => {
        setCreating(false)
        const list = await api.listProformas()
        reload()
        setOpen(list.find((x) => x.reference === ref) ?? null)
      }} />}
    </>
  )
}

function ProformaModal({ p, onClose }: { p: Proforma; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={`Pro forma ${p.reference}`} wide>
      <IdebaDocument doc={proformaToDoc(p)} />
      <div className="no-print mt-5 flex justify-center">
        <Button onClick={() => window.print()}><Printer size={16} />Imprimer / PDF</Button>
      </div>
    </Modal>
  )
}

interface Line { key: number; variant: VariantStock | null; description: string; quantity: number; unitPrice: number; warranty: string }
const catalogPrice = (v: VariantStock) => v.promoPrice ?? v.salePrice
const variantLabel = (v: VariantStock) => [v.productName, v.storage, v.color].filter(Boolean).join(' · ')

function NewProformaModal({ onClose, onCreated }: { onClose: () => void; onCreated: (reference: string) => void }) {
  const api = useApi()
  const { can } = useAuth()
  const canDiscount = can('sales.discount.override')
  const variants = useAsync(() => api.listVariants(), [api])
  const customers = useAsync(() => api.listCustomers(), [api])
  const [title, setTitle] = useState<RecipientTitle>('MONSIEUR')
  const [customerId, setCustomerId] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [validDays, setValidDays] = useState(7)
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [pick, setPick] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const total = lines.reduce((t, l) => t + l.quantity * l.unitPrice, 0)
  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const add = (variant: VariantStock | null) => setLines((ls) => [...ls, {
    key: Date.now() + ls.length, variant, description: '', quantity: 1, unitPrice: variant ? catalogPrice(variant) : 0,
    warranty: variant && /iphone/i.test(variant.productName) ? '6 mois' : '',
  }])

  const chooseCustomer = (id: string) => {
    setCustomerId(id)
    const c = customers.data?.find((x) => x.id === id)
    if (c) { setName([c.firstName, c.lastName].filter(Boolean).join(' ')); setPhone(c.phone); if (title === 'ENTREPRISE') setTitle('MONSIEUR') }
  }

  const submit = async () => {
    setError(null); setBusy(true)
    try {
      const r = await api.createProforma({
        customerId: customerId || null, recipientTitle: title, recipientName: name.trim(), recipientPhone: phone.trim() || null,
        validDays, notes: notes.trim() || null,
        items: lines.map((l) => ({ variantId: l.variant?.variantId ?? null, description: l.variant ? undefined : l.description.trim(), quantity: l.quantity, unitPrice: l.unitPrice, warranty: l.warranty.trim() || null })),
      })
      onCreated(r.reference)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title="Nouvelle facture pro forma" wide>
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <Field label="Adressée à">
            <Select value={title} onChange={(e) => setTitle(e.target.value as RecipientTitle)}>
              {(Object.keys(titleLabel) as RecipientTitle[]).map((t) => <option key={t} value={t}>{titleLabel[t]}</option>)}
            </Select>
          </Field>
          <Field label="Client existant (facultatif)">
            <Select value={customerId} onChange={(e) => chooseCustomer(e.target.value)}>
              <option value="">— Saisie libre —</option>
              {(customers.data ?? []).map((c) => <option key={c.id} value={c.id}>{[c.firstName, c.lastName].filter(Boolean).join(' ')} · {c.phone}</option>)}
            </Select>
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem_8rem]">
          <Field label={title === 'ENTREPRISE' ? "Nom de l'entreprise" : 'Nom du destinataire'}><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Téléphone"><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          <Field label="Validité (jours)"><Input type="number" min={1} max={90} value={validDays} onChange={(e) => setValidDays(Number(e.target.value))} /></Field>
        </div>

        <div>
          <div className="mb-2 text-sm font-semibold">Appareils proposés</div>
          <div className="space-y-2">
            {lines.map((l) => {
              const floor = l.variant ? catalogPrice(l.variant) : 0
              const below = l.variant != null && l.unitPrice < floor
              return (
                <div key={l.key} className="rounded-xl border border-slate-200 p-3">
                  <div className="grid gap-2 sm:grid-cols-[1fr_5rem_9rem_8rem_auto] sm:items-end">
                    {l.variant
                      ? <Field label="Article du catalogue"><div className="py-2 text-sm font-medium">{variantLabel(l.variant)}</div></Field>
                      : <Field label="Description (hors catalogue)"><Input value={l.description} placeholder="Ex. Samsung Galaxy S25 Ultra 512 Go (sur commande)" onChange={(e) => update(l.key, { description: e.target.value })} /></Field>}
                    <Field label="Qté"><Input type="number" min={1} value={l.quantity} onChange={(e) => update(l.key, { quantity: Math.max(1, Number(e.target.value)) })} /></Field>
                    <Field label="Prix unitaire" hint={l.variant && !canDiscount ? 'Prix catalogue minimum' : undefined}>
                      <Input type="number" min={l.variant && !canDiscount ? floor : 0} value={l.unitPrice || ''} onChange={(e) => update(l.key, { unitPrice: Number(e.target.value) })} />
                    </Field>
                    <Field label="Garantie"><Input value={l.warranty} placeholder="—" onChange={(e) => update(l.key, { warranty: e.target.value })} /></Field>
                    <Button variant="ghost" aria-label="Retirer la ligne" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 size={16} /></Button>
                  </div>
                  {below && <p className={canDiscount ? 'mt-2 text-xs text-amber-700' : 'mt-2 text-xs text-red-600'}>
                    {canDiscount ? `Prix négocié : ${money(floor - l.unitPrice)} sous le catalogue.` : `Seul le directeur peut proposer moins que ${money(floor)}.`}</p>}
                </div>
              )
            })}
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
            <Select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Article du catalogue">
              <option value="">Choisir un article du catalogue…</option>
              {(variants.data ?? []).map((v) => <option key={v.variantId} value={v.variantId}>{variantLabel(v)} — {money(catalogPrice(v))}{v.available > 0 ? '' : ' (rupture)'}</option>)}
            </Select>
            <Button variant="secondary" disabled={!pick} onClick={() => { const v = variants.data?.find((x) => x.variantId === pick); if (v) { add(v); setPick('') } }}><Plus size={16} />Ajouter</Button>
            <Button variant="secondary" onClick={() => add(null)}><FileText size={16} />Ligne libre</Button>
          </div>
        </div>

        <Field label="Notes (facultatif)"><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex. livraison sous 48 h après commande" /></Field>

        <ErrorBox message={error} />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="text-sm text-slate-600">Total proposé <span className="tabular ml-2 text-lg font-semibold text-ink">{money(total)}</span></div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>Annuler</Button>
            <Button disabled={busy || !lines.length || !name.trim()} onClick={submit}>Établir la pro forma</Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
