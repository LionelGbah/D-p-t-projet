import { Cake, MessageCircle, Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { channelLabel, date, money } from '../lib/format'
import type { Customer } from '../lib/types'
import { useAsync } from '../lib/useAsync'
import { downloadCsv } from './Products'
import { ReceiptModal } from './Sales'

const COMMUNES = ['Abobo', 'Adjamé', 'Attécoubé', 'Bingerville', 'Cocody', 'Koumassi', 'Marcory', 'Plateau', 'Port-Bouët', 'Treichville', 'Yopougon', 'Songon', 'Anyama', 'Autre']

export default function Customers() {
  const api = useApi()
  const { can } = useAuth()
  const { data, error, loading, reload } = useAsync(() => api.listCustomers(), [api])
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('')
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  const thisMonth = new Date().getMonth()
  const todayMD = new Date().toISOString().slice(5, 10)
  const birthdays = (data ?? []).filter((c) => c.birthDate && new Date(c.birthDate).getMonth() === thisMonth)
    .sort((a, b) => a.birthDate!.slice(8).localeCompare(b.birthDate!.slice(8)))

  const rows = useMemo(() => (data ?? []).filter((c) =>
    (!q || [c.firstName, c.lastName, c.phone, c.commune].some((x) => x?.toLowerCase().includes(q.toLowerCase()))) &&
    (!filter || (filter === 'regular' ? c.purchases >= 3 : filter === 'debt' ? c.balanceDue > 0 : !c.lastPurchaseAt)))
    .sort((a, b) => b.totalSpent - a.totalSpent), [data, q, filter])

  return (
    <>
      <PageHeader title="Clients" subtitle={data ? `${data.length} clients` : undefined}
        actions={<>
          {can('customers.export') && <Button variant="secondary" onClick={() => downloadCsv('clients.csv', [
            ['Prénom', 'Nom', 'Téléphone', 'Commune', 'Anniversaire', 'Achats', 'Total dépensé', 'Solde dû'],
            ...rows.map((c) => [c.firstName, c.lastName, c.phone, c.commune, c.birthDate, c.purchases, c.totalSpent, c.balanceDue])])}>Exporter</Button>}
          {can('customers.manage') && <Button onClick={() => setCreating(true)}><Plus size={16} />Nouveau client</Button>}
        </>} />

      {birthdays.length > 0 && (
        <Card className="mb-4 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Cake size={16} className="text-brand-600" />Anniversaires ce mois-ci — à relancer avec une offre personnalisée</div>
          <div className="flex flex-wrap gap-2">
            {birthdays.map((c) => (
              <a key={c.id} href={`https://wa.me/225${c.phone.replace(/\D/g, '')}?text=${encodeURIComponent(`Joyeux anniversaire ${c.firstName ?? ''} ! Toute l'équipe IDEBA TECH vous offre une attention spéciale en boutique ce mois-ci.`)}`}
                target="_blank" rel="noreferrer"
                className={`rounded-full border px-3 py-1 text-xs hover:bg-brand-50 ${c.birthDate!.slice(5) === todayMD ? 'border-brand-400 bg-brand-50 font-semibold text-brand-700' : 'border-slate-200'}`}>
                {c.firstName} {c.lastName} · {new Date(c.birthDate!).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}{c.birthDate!.slice(5) === todayMD ? " — aujourd'hui" : ''}
              </a>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <div className="grid gap-2 border-b border-slate-100 p-4 sm:grid-cols-[1fr_auto]">
          <div className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input className="pl-9" placeholder="Nom, téléphone, commune…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filtre">
            <option value="">Tous les clients</option><option value="regular">Clients réguliers (3 achats et +)</option><option value="debt">Avec solde dû</option><option value="none">Sans achat</option>
          </Select>
        </div>
        <ErrorBox message={error} />
        {loading && !data ? <Spinner /> : !rows.length ? <Empty>Aucun client.</Empty> : (
          <Table head={['Client', 'Téléphone', 'Commune', 'Achats', 'Total', 'Solde dû', 'Dernier achat']}>
            {rows.map((c) => (
              <tr key={c.id} className="cursor-pointer hover:bg-slate-50/70" onClick={() => setOpen(c.id)}>
                <td className="px-4 py-3 font-medium">{c.firstName} {c.lastName}{c.purchases >= 3 && <span className="ml-2"><Badge tone="blue">Régulier</Badge></span>}</td>
                <td className="whitespace-nowrap px-4 py-3"><a className="text-brand-700 hover:underline" href={`tel:${c.phone}`} onClick={(e) => e.stopPropagation()}>{c.phone}</a></td>
                <td className="px-4 py-3 text-slate-600">{c.commune}</td>
                <td className="tabular px-4 py-3">{c.purchases}</td>
                <td className="tabular whitespace-nowrap px-4 py-3">{money(c.totalSpent)}</td>
                <td className="tabular whitespace-nowrap px-4 py-3">{c.balanceDue > 0 ? <span className="font-medium text-amber-700">{money(c.balanceDue)}</span> : '—'}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-500">{c.lastPurchaseAt ? date(c.lastPurchaseAt) : '—'}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {open && <CustomerModal id={open} onClose={() => setOpen(null)} onChanged={reload} />}
      <Modal open={creating} onClose={() => setCreating(false)} title="Nouveau client">
        <NewCustomerForm onCreated={() => { setCreating(false); reload() }} />
      </Modal>
    </>
  )
}

export function NewCustomerForm({ onCreated }: { onCreated: (c: Customer) => void }) {
  const api = useApi()
  const [f, setF] = useState({ firstName: '', lastName: '', phone: '', email: '', commune: '', birthDate: '', notes: '' })
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }))
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null)
    try {
      onCreated(await api.createCustomer({ firstName: f.firstName || null, lastName: f.lastName, phone: f.phone.replace(/\s/g, ''),
        email: f.email || null, commune: f.commune || null, birthDate: f.birthDate || null, notes: f.notes || null }))
    } catch (err) { setError((err as Error).message) }
  }
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Prénom"><Input value={f.firstName} onChange={set('firstName')} /></Field>
      <Field label="Nom *"><Input required value={f.lastName} onChange={set('lastName')} /></Field>
      <Field label="Téléphone *"><Input required type="tel" inputMode="tel" pattern="[0-9 +]{8,16}" value={f.phone} onChange={set('phone')} placeholder="07 07 07 07 07" /></Field>
      <Field label="Commune"><Select value={f.commune} onChange={set('commune')}><option value="">—</option>{COMMUNES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
      <Field label="E-mail"><Input type="email" value={f.email} onChange={set('email')} /></Field>
      <Field label="Date d'anniversaire" hint="Pour les offres personnalisées"><Input type="date" value={f.birthDate} onChange={set('birthDate')} /></Field>
      <div className="sm:col-span-2"><Field label="Notes internes"><Input value={f.notes} onChange={set('notes')} placeholder="Préférences, budget, usages…" /></Field></div>
      <div className="sm:col-span-2"><ErrorBox message={error} /></div>
      <div className="flex justify-end sm:col-span-2"><Button>Enregistrer</Button></div>
    </form>
  )
}

const wTone: Record<string, 'green' | 'amber' | 'red' | 'neutral'> = { active: 'green', expired: 'amber', void: 'red' }
const wLabel: Record<string, string> = { active: 'Active', expired: 'Expirée', void: 'Annulée', claimed: 'Prise en charge' }

/** Fiche client : historique commercial, garanties, solde, relance. */
function CustomerModal({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const api = useApi()
  const c = useAsync(() => api.getCustomer(id), [api, id])
  const [sale, setSale] = useState<string | null>(null)
  const d = c.data
  const wa = d ? `https://wa.me/225${d.phone.replace(/\D/g, '').slice(-10)}` : '#'
  return (
    <Modal open onClose={onClose} title={d ? [d.firstName, d.lastName].filter(Boolean).join(' ') : 'Client'} wide>
      {!d ? <Spinner /> : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <a href={`tel:${d.phone}`} className="font-medium text-brand-700">{d.phone}</a>
            {d.commune && <span>· {d.commune}</span>}{d.email && <span>· {d.email}</span>}
            {d.birthDate && <span>· Anniversaire : {new Date(d.birthDate).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</span>}
            {d.purchases >= 3 && <Badge tone="blue">Client régulier</Badge>}
            <a href={wa} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50">
              <MessageCircle size={14} />WhatsApp</a>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card className="p-3"><div className="text-xs text-slate-500">Achats</div><div className="tabular text-lg font-semibold">{d.purchases}</div></Card>
            <Card className="p-3"><div className="text-xs text-slate-500">Total dépensé</div><div className="tabular text-lg font-semibold">{money(d.totalSpent)}</div></Card>
            <Card className="p-3"><div className="text-xs text-slate-500">Solde dû</div><div className={`tabular text-lg font-semibold ${d.balanceDue > 0 ? 'text-amber-700' : ''}`}>{money(d.balanceDue)}</div></Card>
            <Card className="p-3"><div className="text-xs text-slate-500">Dernier achat</div><div className="text-lg font-semibold">{d.lastPurchaseAt ? date(d.lastPurchaseAt) : '—'}</div></Card>
          </div>
          {d.notes && <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600"><strong>Notes internes :</strong> {d.notes}</p>}

          <section>
            <h3 className="mb-2 text-sm font-semibold">Historique des achats</h3>
            <Card className="max-h-64 overflow-y-auto">{!d.sales.length ? <Empty>Aucun achat.</Empty> : (
              <Table head={['Référence', 'Date', 'Canal', 'Total', 'Reste', '']}>
                {d.sales.map((s) => (
                  <tr key={s.id} className="cursor-pointer hover:bg-slate-50/70" onClick={() => setSale(s.id)}>
                    <td className="px-4 py-2 font-mono text-xs">{s.reference}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-slate-500">{date(s.soldAt)}</td>
                    <td className="px-4 py-2 text-slate-600">{channelLabel[s.channel]}</td>
                    <td className="tabular whitespace-nowrap px-4 py-2">{money(s.total)}</td>
                    <td className="tabular whitespace-nowrap px-4 py-2">{s.status === 'confirmed' && s.balanceDue > 0 ? <span className="font-medium text-amber-700">{money(s.balanceDue)}</span> : '—'}</td>
                    <td className="px-4 py-2">{s.status === 'cancelled' && <Badge tone="red">Annulée</Badge>}</td>
                  </tr>
                ))}
              </Table>)}
            </Card>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold">Garanties</h3>
            <Card className="max-h-56 overflow-y-auto">{!d.warranties.length ? <Empty>Aucune garantie.</Empty> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {d.warranties.map((w) => (
                  <li key={w.number} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span><span className="font-medium">{w.description}</span>{w.imei && <span className="ml-2 font-mono text-xs text-slate-500">{w.imei}</span>}
                      <span className="block text-xs text-slate-500">{w.number} · jusqu'au {date(w.expiresAt)}</span></span>
                    <Badge tone={wTone[w.status] ?? 'neutral'}>{wLabel[w.status] ?? w.status}</Badge>
                  </li>
                ))}
              </ul>)}
            </Card>
          </section>
        </div>
      )}
      {sale && <ReceiptModal saleId={sale} onClose={() => setSale(null)} onChanged={() => { c.reload(); onChanged() }} />}
    </Modal>
  )
}
