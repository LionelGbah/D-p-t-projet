import { Bike, Check, Globe, MessageCircle, PackageCheck, Phone, Plus, Search, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge, Button, Card, cx, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, StatTile, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { channelLabel, dateTime, date, methodAccountType, money, paymentLabel, variantLabel } from '../lib/format'
import { waLink } from '../lib/offers'
import type { OrderStatus, PaymentMethod, SalesChannel, Serial, VariantStock } from '../lib/types'
import { useAsync } from '../lib/useAsync'
import { ReceiptModal } from './Sales'

export const COMMUNES = ['Abobo', 'Adjamé', 'Attécoubé', 'Bingerville', 'Cocody', 'Koumassi', 'Marcory', 'Plateau', 'Port-Bouët', 'Treichville', 'Yopougon', 'Songon', 'Anyama', 'Autre']
export const orderStatusLabel: Record<OrderStatus, string> = {
  new: 'Nouvelle', confirmed: 'Confirmée', preparing: 'En préparation', out_for_delivery: 'En livraison', delivered: 'Livrée', cancelled: 'Annulée',
}
const tone: Record<OrderStatus, 'neutral' | 'blue' | 'green' | 'amber' | 'red'> = {
  new: 'amber', confirmed: 'blue', preparing: 'blue', out_for_delivery: 'blue', delivered: 'green', cancelled: 'red',
}
const channelOf = (c: SalesChannel) => (c === 'website' ? 'idebatech.com' : channelLabel[c])
type Filter = 'todo' | 'new' | 'delivery' | 'delivered' | 'cancelled' | 'all'
const FILTERS: [Filter, string][] = [['todo', 'À traiter'], ['new', 'Nouvelles'], ['delivery', 'En livraison'], ['delivered', 'Livrées'], ['cancelled', 'Annulées'], ['all', 'Toutes']]
const isActive = (s: OrderStatus) => s !== 'delivered' && s !== 'cancelled'

export default function Orders() {
  const api = useApi()
  const { can } = useAuth()
  const { data, error, loading, reload } = useAsync(() => api.listOrders(), [api])
  const [filter, setFilter] = useState<Filter>('todo')
  const [channel, setChannel] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const all = useMemo(() => data ?? [], [data])
  const rows = useMemo(() => all.filter((o) =>
    (filter === 'all' || (filter === 'todo' ? isActive(o.status) : filter === 'delivery' ? o.status === 'out_for_delivery' : o.status === filter)) &&
    (!channel || o.channel === channel) &&
    (!q || [o.reference, o.contactName, o.contactPhone, o.deliveryCommune].some((x) => x?.toLowerCase().includes(q.toLowerCase())))), [all, filter, channel, q])
  const since = Date.now() - 30 * 86_400_000
  const delivered30 = all.filter((o) => o.status === 'delivered' && o.deliveredAt && new Date(o.deliveredAt).getTime() >= since)

  return (
    <>
      <PageHeader title="Commandes & livraisons" subtitle="WhatsApp, téléphone, réseaux sociaux et idebatech.com : de la commande à la livraison encaissée."
        actions={can('orders.manage') && <Button onClick={() => setCreating(true)}><Plus size={16} />Nouvelle commande</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Nouvelles à confirmer" value={String(all.filter((o) => o.status === 'new').length)} tone={all.some((o) => o.status === 'new') ? 'warn' : undefined}
          hint={`${all.filter((o) => o.status === 'new' && o.channel === 'website').length} venant du site`} />
        <StatTile label="À préparer" value={String(all.filter((o) => o.status === 'confirmed' || o.status === 'preparing').length)} hint="stock réservé" />
        <StatTile label="En livraison" value={String(all.filter((o) => o.status === 'out_for_delivery').length)}
          hint={money(all.filter((o) => o.status === 'out_for_delivery').reduce((a, o) => a + o.total, 0)) + ' à encaisser'} />
        <StatTile label="Livrées sur 30 jours" value={String(delivered30.length)} hint={money(delivered30.reduce((a, o) => a + o.total, 0))} />
      </div>
      <Card>
        <div className="flex flex-col gap-2 border-b border-slate-100 p-4 lg:flex-row lg:items-center">
          <div className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1">
            {FILTERS.map(([k, l]) => (
              <button key={k} onClick={() => setFilter(k)} className={cx('whitespace-nowrap rounded-lg px-3 py-1 text-sm', filter === k ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
            ))}
          </div>
          <Select className="lg:w-48" value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Canal">
            <option value="">Tous les canaux</option>
            {(['whatsapp', 'website', 'phone', 'social', 'store'] as SalesChannel[]).map((c) => <option key={c} value={c}>{channelOf(c)}</option>)}
          </Select>
          <div className="relative flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input className="pl-9" placeholder="Référence, client, téléphone, commune…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
        <ErrorBox message={error} />
        {loading && !data ? <Spinner /> : !rows.length ? <Empty>Aucune commande.</Empty> : (
          <Table head={['Commande', 'Reçue le', 'Canal', 'Client', 'Livraison', 'Articles', 'Total', 'Statut']}>
            {rows.map((o) => (
              <tr key={o.id} className="cursor-pointer hover:bg-slate-50/70" onClick={() => setOpen(o.id)}>
                <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">{o.reference}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-500">{dateTime(o.createdAt)}</td>
                <td className="whitespace-nowrap px-4 py-3">{o.channel === 'website' ? <Badge tone="blue"><Globe size={12} />idebatech.com</Badge> : channelOf(o.channel)}</td>
                <td className="px-4 py-3">{o.contactName}<div className="text-xs text-slate-500">{o.contactPhone}</div></td>
                <td className="px-4 py-3 text-slate-600">{o.deliveryCommune ?? (o.deliveryFee ? '—' : 'Retrait boutique')}{o.courierName && o.status === 'out_for_delivery' && <div className="text-xs text-slate-500">{o.courierName}</div>}</td>
                <td className="px-4 py-3">{o.itemsCount}{o.unmatched > 0 && <Badge tone="amber">{o.unmatched} à associer</Badge>}</td>
                <td className="tabular whitespace-nowrap px-4 py-3 font-medium">{money(o.total)}</td>
                <td className="px-4 py-3"><Badge tone={tone[o.status]}>{orderStatusLabel[o.status]}</Badge></td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {creating && <NewOrderModal onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); reload(); setOpen(id) }} />}
      {open && <OrderModal id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </>
  )
}

// ---------------------------------------------------------------------------
// Saisie rapide (WhatsApp, téléphone…)
// ---------------------------------------------------------------------------
function NewOrderModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const api = useApi()
  const { can } = useAuth()
  const variants = useAsync(() => api.listVariants(), [api])
  const customers = useAsync(() => api.listCustomers(), [api])
  const [channel, setChannel] = useState<SalesChannel>('whatsapp')
  const [customerId, setCustomerId] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [commune, setCommune] = useState('')
  const [address, setAddress] = useState('')
  const [fee, setFee] = useState(0)
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<{ v: VariantStock; quantity: number; unitPrice: number }[]>([])
  const [pick, setPick] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const pickup = channel === 'store'
  const subtotal = lines.reduce((a, l) => a + l.quantity * l.unitPrice, 0)

  const chooseCustomer = (id: string) => {
    setCustomerId(id)
    const c = customers.data?.find((x) => x.id === id)
    if (c) { setName([c.firstName, c.lastName].filter(Boolean).join(' ')); setPhone(c.phone); if (c.commune) setCommune(c.commune) }
  }
  const submit = async () => {
    setError(null); setBusy(true)
    try {
      const r = await api.createOrder({ channel, customerId: customerId || null, contactName: name, contactPhone: phone,
        deliveryCommune: pickup ? null : commune || null, deliveryAddress: pickup ? null : address || null, deliveryFee: pickup ? 0 : fee, notes,
        items: lines.map((l) => ({ variantId: l.v.variantId, quantity: l.quantity, unitPrice: l.unitPrice })) })
      onCreated(r.orderId)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title="Nouvelle commande" wide>
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-[11rem_1fr]">
          <Field label="Canal">
            <Select value={channel} onChange={(e) => setChannel(e.target.value as SalesChannel)}>
              {(['whatsapp', 'phone', 'social', 'store'] as SalesChannel[]).map((c) => <option key={c} value={c}>{c === 'store' ? 'Retrait en boutique' : channelLabel[c]}</option>)}
            </Select>
          </Field>
          <Field label="Client existant (facultatif)">
            <Select value={customerId} onChange={(e) => chooseCustomer(e.target.value)}>
              <option value="">— Nouveau client —</option>
              {(customers.data ?? []).map((c) => <option key={c.id} value={c.id}>{[c.firstName, c.lastName].filter(Boolean).join(' ')} · {c.phone}</option>)}
            </Select>
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nom du client"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Téléphone (WhatsApp)"><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        </div>
        {!pickup && (
          <div className="grid gap-3 sm:grid-cols-[12rem_1fr_9rem]">
            <Field label="Commune"><Select value={commune} onChange={(e) => setCommune(e.target.value)}><option value="">—</option>{COMMUNES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
            <Field label="Adresse / repère"><Input value={address} placeholder="Quartier, repère, immeuble…" onChange={(e) => setAddress(e.target.value)} /></Field>
            <Field label="Frais de livraison"><Input type="number" min={0} value={fee || ''} onChange={(e) => setFee(Number(e.target.value))} /></Field>
          </div>
        )}

        <div>
          <div className="mb-2 text-sm font-semibold">Articles</div>
          <div className="space-y-2">
            {lines.map((l, k) => {
              const list = l.v.promoPrice ?? l.v.salePrice
              return (
                <div key={l.v.variantId} className="grid items-end gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_5rem_9rem_auto]">
                  <div className="text-sm"><div className="font-medium">{variantLabel(l.v)}</div><div className="text-xs text-slate-500">{l.v.available} disponible(s)</div></div>
                  <Field label="Qté"><Input type="number" min={1} disabled={l.v.isSerialized} value={l.quantity} onChange={(e) => setLines(lines.map((x, j) => j === k ? { ...x, quantity: Math.max(1, Number(e.target.value)) } : x))} /></Field>
                  <Field label="Prix unitaire"><Input type="number" min={can('sales.discount.override') ? 0 : list} value={l.unitPrice} onChange={(e) => setLines(lines.map((x, j) => j === k ? { ...x, unitPrice: Number(e.target.value) } : x))} /></Field>
                  <Button variant="ghost" aria-label="Retirer" onClick={() => setLines(lines.filter((_, j) => j !== k))}><Trash2 size={16} /></Button>
                </div>
              )
            })}
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto]">
            <Select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Article">
              <option value="">Choisir un article…</option>
              {(variants.data ?? []).filter((v) => v.available > 0 && !lines.some((l) => l.v.variantId === v.variantId))
                .map((v) => <option key={v.variantId} value={v.variantId}>{variantLabel(v)} — {money(v.promoPrice ?? v.salePrice)} ({v.available} dispo.)</option>)}
            </Select>
            <Button variant="secondary" disabled={!pick} onClick={() => { const v = variants.data!.find((x) => x.variantId === pick)!; setLines([...lines, { v, quantity: 1, unitPrice: v.promoPrice ?? v.salePrice }]); setPick('') }}><Plus size={16} />Ajouter</Button>
          </div>
        </div>
        <Field label="Notes (facultatif)"><Input value={notes} placeholder="Heure de livraison, consignes…" onChange={(e) => setNotes(e.target.value)} /></Field>
        <ErrorBox message={error} />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="text-sm text-slate-600">Total <span className="tabular ml-2 text-lg font-semibold text-ink">{money(subtotal + (pickup ? 0 : fee))}</span></div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>Annuler</Button>
            <Button disabled={busy || !lines.length || !name.trim() || !phone.trim()} onClick={submit}>Enregistrer la commande</Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Suivi d'une commande
// ---------------------------------------------------------------------------
function OrderModal({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const api = useApi()
  const { can } = useAuth()
  const o = useAsync(() => api.getOrder(id), [api, id])
  const accounts = useAsync(() => api.listAccounts(), [api])
  const variants = useAsync(() => api.listVariants(), [api])
  const [serials, setSerials] = useState<Record<string, string>>({})
  const [courier, setCourier] = useState({ name: '', phone: '' })
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [amount, setAmount] = useState<number | null>(null)
  const [reason, setReason] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState<string | null>(null)
  const d = o.data
  const manage = can('orders.manage')

  const act = async (fn: () => Promise<unknown>) => {
    setError(null); setBusy(true)
    try { await fn(); setReason(null); setFailure(null); o.reload(); onChanged() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  if (!d) return <Modal open onClose={onClose} title="Commande" xwide>{o.error ? <ErrorBox message={o.error} /> : <Spinner />}</Modal>
  const account = accounts.data?.find((a) => a.accountType === methodAccountType[method] && a.isActive !== false)
  const toPay = amount ?? d.total
  const deliverable = d.status === 'out_for_delivery' || ((d.status === 'confirmed' || d.status === 'preparing') && (d.channel === 'store' || d.deliveryFee === 0))
  const waText = d.status === 'new' || d.status === 'confirmed'
    ? `Bonjour ${d.contactName}, IDEBA TECH confirme votre commande ${d.reference} : ${d.items.map((i) => `${i.quantity} × ${i.description}`).join(', ')}. Total : ${money(d.total)}${d.deliveryCommune ? `, livraison à ${d.deliveryCommune}` : ''}. Merci !`
    : d.status === 'out_for_delivery' ? `Bonjour ${d.contactName}, votre commande ${d.reference} est en route${d.courierName ? ` avec ${d.courierName}` : ''}. Montant à régler : ${money(d.total)}.`
    : `Bonjour ${d.contactName}, merci pour votre commande ${d.reference} chez IDEBA TECH.`

  return (
    <Modal open onClose={onClose} title={`Commande ${d.reference}`} xwide>
      <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={tone[d.status]}>{orderStatusLabel[d.status]}</Badge>
            <Badge>{channelOf(d.channel)}</Badge>
            {d.paidOnline && <Badge tone="green">Payée en ligne</Badge>}
            {d.saleReference && <button className="text-xs text-brand-700 hover:underline" onClick={() => setReceipt(d.saleId)}>Vente {d.saleReference}</button>}
          </div>
          <Card className="p-4">
            <dl className="grid grid-cols-[7.5rem_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-slate-500">Client</dt>
              <dd>{d.contactName}{d.contactPhone && <> · <a className="text-brand-700 hover:underline" href={`tel:${d.contactPhone}`}><Phone size={12} className="inline" /> {d.contactPhone}</a></>}</dd>
              <dt className="text-slate-500">Livraison</dt>
              <dd>{d.deliveryFee || d.deliveryCommune ? <>{[d.deliveryCommune, d.deliveryAddress].filter(Boolean).join(' — ') || '—'} <span className="text-slate-500">· frais {money(d.deliveryFee)}</span></> : 'Retrait en boutique'}</dd>
              {d.notes && <><dt className="text-slate-500">Notes</dt><dd>{d.notes}</dd></>}
              {d.cancelReason && <><dt className="text-slate-500">Annulation</dt><dd className="text-red-700">{d.cancelReason}</dd></>}
            </dl>
          </Card>
          <Card>
            <Table head={['Article', 'Qté', 'Prix', 'IMEI']}>
              {d.items.map((i) => (
                <tr key={i.id}>
                  <td className="px-4 py-3">{i.description}{i.sku && <div className="font-mono text-[11px] text-slate-400">{i.sku}</div>}
                    {!i.variantId && manage && d.status === 'new' && (
                      <Select className="mt-2" defaultValue="" aria-label="Associer au catalogue" onChange={(e) => e.target.value && act(() => api.matchOrderItem(i.id, e.target.value))}>
                        <option value="">Associer à un article du catalogue…</option>
                        {(variants.data ?? []).map((v) => <option key={v.variantId} value={v.variantId}>{variantLabel(v)} ({v.sku})</option>)}
                      </Select>
                    )}</td>
                  <td className="px-4 py-3">{i.quantity}</td>
                  <td className="tabular whitespace-nowrap px-4 py-3">{money(i.unitPrice)}</td>
                  <td className="px-4 py-3">{i.imei ? <span className="font-mono text-xs">{i.imei}</span>
                    : i.isSerialized && d.status === 'new' && manage ? <SerialPicker variantId={i.variantId!} value={serials[i.id] ?? ''} onChange={(sid) => setSerials({ ...serials, [i.id]: sid })} />
                    : '—'}</td>
                </tr>
              ))}
            </Table>
            <div className="flex justify-end gap-6 border-t border-slate-100 px-4 py-3 text-sm">
              <span className="text-slate-500">Articles {money(d.subtotal)} · livraison {money(d.deliveryFee)}</span>
              <span className="tabular font-semibold">Total {money(d.total)}</span>
            </div>
          </Card>

          {manage && isActive(d.status) && (
            <Card className="space-y-3 p-4">
              {d.status === 'new' && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-slate-600">Confirmer réserve le stock{d.items.some((i) => i.isSerialized) ? ' et les IMEI choisis' : ''}.</p>
                  <Button disabled={busy || d.unmatched > 0} onClick={() => act(() => api.confirmOrder(id, serials))}><Check size={16} />Confirmer et réserver</Button>
                </div>
              )}
              {d.status === 'confirmed' && (
                <div className="flex flex-wrap justify-end gap-2">
                  <Button disabled={busy} onClick={() => act(() => api.updateOrderStatus(id, { status: 'preparing' }))}><PackageCheck size={16} />Commencer la préparation</Button>
                </div>
              )}
              {d.status === 'preparing' && d.deliveryFee > 0 && (
                <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <Field label="Livreur"><Input value={courier.name} placeholder="Nom ou société" onChange={(e) => setCourier({ ...courier, name: e.target.value })} /></Field>
                  <Field label="Téléphone du livreur"><Input value={courier.phone} onChange={(e) => setCourier({ ...courier, phone: e.target.value })} /></Field>
                  <Button disabled={busy || !courier.name.trim()} onClick={() => act(() => api.updateOrderStatus(id, { status: 'out_for_delivery', courierName: courier.name, courierPhone: courier.phone }))}><Bike size={16} />Départ en livraison</Button>
                </div>
              )}
              {deliverable && (
                <div className="space-y-2 rounded-xl bg-emerald-50/60 p-3">
                  <div className="text-sm font-semibold">{d.status === 'out_for_delivery' ? 'Livrée : encaisser' : 'Remise au client : encaisser'}</div>
                  <div className="grid gap-2 sm:grid-cols-[12rem_10rem_auto] sm:items-end">
                    <Field label="Moyen de paiement">
                      <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                        {(['cash', 'orange_money', 'mtn_momo', 'wave', 'bank_transfer'] as PaymentMethod[]).map((m) => <option key={m} value={m}>{paymentLabel[m]}</option>)}
                      </Select>
                    </Field>
                    <Field label="Montant reçu" hint={toPay < d.total ? `Reste ${money(d.total - toPay)} (crédit)` : undefined}>
                      <Input type="number" min={0} value={toPay} onChange={(e) => setAmount(Number(e.target.value))} />
                    </Field>
                    <Button disabled={busy || !can('sales.create')} onClick={() => act(async () => {
                      if (toPay > 0 && !account) throw new Error('Aucun compte de trésorerie actif pour ce moyen de paiement')
                      const r = await api.deliverOrder(id, toPay > 0 ? [{ method, accountId: account!.id, amount: toPay }] : [])
                      setReceipt(r.saleId)
                    })}><Check size={16} />Valider la livraison</Button>
                  </div>
                  <p className="text-xs text-slate-500">La commande devient une vente : sortie de stock, garanties et reçu.</p>
                </div>
              )}
              {d.status === 'out_for_delivery' && (failure === null
                ? <button className="text-sm text-slate-600 hover:underline" onClick={() => setFailure('')}>Échec de livraison (client absent, refus…)</button>
                : <div className="flex flex-col gap-2 sm:flex-row">
                    <Input autoFocus value={failure} placeholder="Motif de l'échec" onChange={(e) => setFailure(e.target.value)} />
                    <Button variant="secondary" disabled={busy || !failure.trim()} onClick={() => act(() => api.updateOrderStatus(id, { status: 'preparing', note: failure }))}>Retour en préparation</Button>
                  </div>)}
              <div className="border-t border-slate-100 pt-3">
                {reason === null
                  ? <button className="text-sm text-red-700 hover:underline" onClick={() => setReason('')}>Annuler la commande</button>
                  : <div className="flex flex-col gap-2 sm:flex-row">
                      <Input autoFocus value={reason} placeholder="Motif d'annulation" onChange={(e) => setReason(e.target.value)} />
                      <Button variant="danger" disabled={busy || !reason.trim()} onClick={() => act(() => api.cancelOrder(id, reason))}><X size={16} />Annuler</Button>
                    </div>}
              </div>
            </Card>
          )}
          <ErrorBox message={error} />
        </div>

        <div>
          {d.contactPhone && (
            <a href={waLink(d.contactPhone, waText)} target="_blank" rel="noreferrer"
              className="mb-4 flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700">
              <MessageCircle size={16} />Écrire au client (WhatsApp)</a>
          )}
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Historique</div>
          <ol className="relative space-y-4 border-l border-slate-200 pl-4">
            {d.history.map((h, i) => (
              <li key={i} className="relative">
                <span className={cx('absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white', i === d.history.length - 1 ? 'bg-brand-600' : 'bg-slate-300')} />
                <div className="text-sm font-medium">{orderStatusLabel[h.toStatus]}</div>
                <div className="text-xs text-slate-500">{dateTime(h.changedAt)}{h.changedByName && ` · ${h.changedByName}`}</div>
                {h.note && <div className="mt-1 text-sm text-slate-600">{h.note}</div>}
              </li>
            ))}
          </ol>
          {d.deliveries.length > 0 && (
            <>
              <div className="mb-2 mt-5 text-xs font-medium uppercase tracking-wide text-slate-500">Livraisons</div>
              <ul className="space-y-2 text-sm">
                {d.deliveries.map((x, i) => (
                  <li key={i} className="rounded-lg border border-slate-200 p-2">
                    <div className="font-medium">{x.courierName}{x.courierPhone && <span className="font-normal text-slate-500"> · {x.courierPhone}</span>}</div>
                    <div className="text-xs text-slate-500">{x.scheduledAt && date(x.scheduledAt)} · {({ in_transit: 'en cours', delivered: `livrée, ${money(x.cashCollected)} encaissés`, failed: 'échec', cancelled: 'annulée' } as Record<string, string>)[x.status] ?? x.status}</div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
      {receipt && <ReceiptModal saleId={receipt} onClose={() => setReceipt(null)} />}
    </Modal>
  )
}

function SerialPicker({ variantId, value, onChange }: { variantId: string; value: string; onChange: (id: string) => void }) {
  const api = useApi()
  const s = useAsync<Serial[]>(() => api.listSerials(variantId, true), [api, variantId])
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label="IMEI">
      <option value="">Choisir l'IMEI…</option>
      {(s.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.imei1 ?? x.serialNumber}</option>)}
    </Select>
  )
}
