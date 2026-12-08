import { ArrowRight, ArrowRightLeft, Boxes, History, MessageCircle, PackageCheck, Plus, Printer, Search, ShieldCheck, ShieldOff, Wrench } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { A4View } from '../components/IdebaReceipt'
import { ServiceSlip } from '../components/ServiceSlip'
import { Badge, Button, Card, cx, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, StatTile, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { isOpen, nextSteps, stepAction, ticketStatusLabel, ticketStatusTone, ticketTypeLabel } from '../lib/care'
import { date, dateTime, methodAccountType, money, movementLabel, paymentLabel, serialStatusLabel } from '../lib/format'
import { waLink } from '../lib/offers'
import type { DeviceEvent, DeviceSearchResult, MovementType, PaymentMethod, ServiceTicket, TicketStatus, TicketType } from '../lib/types'
import { useAsync } from '../lib/useAsync'

type Filter = 'open' | 'ready' | 'waiting_parts' | 'returned' | 'all'
const FILTERS: [Filter, string][] = [['open', 'En cours'], ['ready', 'Prêts à restituer'], ['waiting_parts', 'Attente pièce'], ['returned', 'Restitués'], ['all', 'Tous']]

/** Tableau de bord du SAV : dossiers, dépôt, suivi, restitution. */
export function ServiceBoard({ onHistory }: { onHistory: (serialId: string) => void }) {
  const api = useApi()
  const { can } = useAuth()
  const { data, error, loading, reload } = useAsync(() => api.listServiceTickets(), [api])
  const [filter, setFilter] = useState<Filter>('open')
  const [q, setQ] = useState('')
  const [params] = useSearchParams()
  const [open, setOpen] = useState<string | null>(params.get('dossier'))
  const [creating, setCreating] = useState(false)

  const all = useMemo(() => data ?? [], [data])
  const rows = useMemo(() => all.filter((t) =>
    (filter === 'all' || (filter === 'open' ? isOpen(t.status) : t.status === filter)) &&
    (!q || [t.reference, t.contactName, t.contactPhone, t.imei, t.deviceName].some((x) => x?.toLowerCase().includes(q.toLowerCase())))), [all, filter, q])

  const month = Date.now() - 30 * 86_400_000
  const returned30 = all.filter((t) => t.returnedAt && new Date(t.returnedAt).getTime() >= month)
  const avgDays = returned30.length ? returned30.reduce((a, t) => a + (new Date(t.returnedAt!).getTime() - new Date(t.receivedAt).getTime()) / 86_400_000, 0) / returned30.length : null

  return (
    <>
      <PageHeader title="Service après-vente" subtitle="Dépôt, diagnostic, réparation, restitution : chaque étape est tracée."
        actions={can('service.manage') && <Button onClick={() => setCreating(true)}><Plus size={16} />Nouveau dépôt</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Dossiers en cours" value={String(all.filter((t) => isOpen(t.status)).length)} hint={`dont ${all.filter((t) => isOpen(t.status) && t.underWarranty).length} sous garantie`} />
        <StatTile label="Prêts à restituer" value={String(all.filter((t) => t.status === 'ready').length)} hint="client à prévenir" tone={all.some((t) => t.status === 'ready') ? 'warn' : undefined} />
        <StatTile label="Restitués sur 30 jours" value={String(returned30.length)} hint={avgDays == null ? undefined : `délai moyen ${avgDays.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} j`} />
        <StatTile label="Encaissé SAV sur 30 jours" value={money(returned30.reduce((a, t) => a + t.amountPaid, 0))} hint="réparations hors garantie" />
      </div>
      <Card>
        <div className="flex flex-col gap-2 border-b border-slate-100 p-4 lg:flex-row lg:items-center">
          <div className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1">
            {FILTERS.map(([k, l]) => (
              <button key={k} onClick={() => setFilter(k)}
                className={cx('whitespace-nowrap rounded-lg px-3 py-1 text-sm', filter === k ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
            ))}
          </div>
          <div className="relative flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input className="pl-9" placeholder="Référence, client, téléphone, IMEI…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
        <ErrorBox message={error} />
        {loading && !data ? <Spinner /> : !rows.length ? <Empty>Aucun dossier.</Empty> : (
          <Table head={['Dossier', 'Déposé le', 'Client', 'Appareil', 'Panne', 'Garantie', 'Statut', 'À régler']}>
            {rows.map((t) => (
              <tr key={t.id} className="cursor-pointer hover:bg-slate-50/70" onClick={() => setOpen(t.id)}>
                <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">{t.reference}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-500">{date(t.receivedAt)}</td>
                <td className="px-4 py-3">{t.contactName}<div className="text-xs text-slate-500">{t.contactPhone}</div></td>
                <td className="px-4 py-3">{t.deviceName}{t.imei && <div className="font-mono text-xs text-slate-500">{t.imei}</div>}</td>
                <td className="max-w-[16rem] truncate px-4 py-3 text-slate-600" title={t.issue}>{t.issue}</td>
                <td className="px-4 py-3">{t.underWarranty ? <Badge tone="green"><ShieldCheck size={12} />Garantie</Badge> : <Badge tone="neutral">Hors garantie</Badge>}</td>
                <td className="px-4 py-3"><Badge tone={ticketStatusTone[t.status]}>{ticketStatusLabel[t.status]}</Badge></td>
                <td className="tabular whitespace-nowrap px-4 py-3">{t.underWarranty ? '—' : t.status === 'returned' ? money(t.amountPaid) : t.priceCharged ? money(t.priceCharged) : t.estimate ? <span className="text-slate-500">~ {money(t.estimate)}</span> : '—'}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {creating && <NewTicketModal onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); reload(); setOpen(id) }} />}
      {open && <TicketModal id={open} onClose={() => setOpen(null)} onChanged={reload} onHistory={onHistory} />}
    </>
  )
}

// ---------------------------------------------------------------------------
// Dépôt d'un appareil
// ---------------------------------------------------------------------------
export function NewTicketModal({ device, onClose, onCreated }: { device?: DeviceSearchResult; onClose: () => void; onCreated: (id: string) => void }) {
  const api = useApi()
  const [mode, setMode] = useState<'imei' | 'external'>('imei')
  const [q, setQ] = useState('')
  const [results, setResults] = useState<DeviceSearchResult[] | null>(null)
  const [picked, setPicked] = useState<DeviceSearchResult | null>(device ?? null)
  const [type, setType] = useState<TicketType>('repair')
  const [desc, setDesc] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [issue, setIssue] = useState('')
  const [accessories, setAccessories] = useState('')
  const [condition, setCondition] = useState('')
  const [estimate, setEstimate] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const covered = mode === 'imei' && picked?.warrantyStatus === 'active'

  const search = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null)
    try { setResults(await api.searchDevice(q)) } catch (err) { setError((err as Error).message) }
  }
  const submit = async () => {
    setError(null); setBusy(true)
    try {
      const r = await api.createServiceTicket({
        ticketType: type, serialNumberId: mode === 'imei' ? picked?.serialNumberId : null, deviceDescription: mode === 'external' ? desc : null,
        contactName: name.trim() || null, contactPhone: phone.trim() || null, issue, accessories, deviceCondition: condition,
        estimate: covered ? 0 : estimate,
      })
      onCreated(r.ticketId)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title="Dépôt d'un appareil en SAV" wide>
      <div className="space-y-5">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
          {([['imei', 'Vendu par IDEBA TECH (IMEI)'], ['external', 'Autre appareil']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setMode(k)} className={cx('whitespace-nowrap rounded-lg px-3 py-1 text-sm', mode === k ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
          ))}
        </div>

        {mode === 'imei' ? (picked ? (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-4">
            <div>
              <div className="font-semibold">{[picked.productName, picked.storage, picked.color].filter(Boolean).join(' · ')}</div>
              <div className="font-mono text-xs text-slate-500">{picked.imei1 ?? picked.serialNumber}</div>
              <div className="mt-1 text-sm text-slate-600">{picked.customerName ?? 'Client comptoir'}{picked.customerPhone && ` · ${picked.customerPhone}`}{picked.saleReference && <span className="text-slate-400"> · {picked.saleReference}</span>}</div>
            </div>
            <div className="flex flex-col items-end gap-2">
              {covered ? <Badge tone="green"><ShieldCheck size={12} />Sous garantie jusqu'au {date(picked.warrantyExpiresAt!)}</Badge>
                : <Badge tone="amber"><ShieldOff size={12} />{picked.warrantyStatus === 'expired' ? 'Garantie expirée' : 'Hors garantie'}</Badge>}
              {!device && <button className="text-xs text-brand-700 hover:underline" onClick={() => setPicked(null)}>Changer d'appareil</button>}
            </div>
          </div>
        ) : (
          <div>
            <form onSubmit={search} className="flex gap-2">
              <Input autoFocus placeholder="IMEI, numéro de série ou téléphone du client" value={q} onChange={(e) => setQ(e.target.value)} />
              <Button variant="secondary"><Search size={16} />Chercher</Button>
            </form>
            {results && (results.length === 0 ? <p className="mt-3 text-sm text-slate-500">Aucun appareil vendu ne correspond. Utilisez « Autre appareil ».</p> : (
              <div className="mt-3 space-y-2">
                {results.map((r) => {
                  const ok = r.status === 'sold'
                  return (
                    <button key={r.serialNumberId} disabled={!ok} onClick={() => setPicked(r)}
                      className={cx('flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left text-sm', ok ? 'border-slate-200 hover:border-brand-300 hover:bg-brand-50/40' : 'cursor-not-allowed border-slate-100 opacity-60')}>
                      <span><span className="font-medium">{r.productName}</span> <span className="text-slate-500">{[r.storage, r.color].filter(Boolean).join(' · ')}</span>
                        <span className="block font-mono text-xs text-slate-500">{r.imei1 ?? r.serialNumber} · {r.customerName ?? '—'}</span></span>
                      <Badge tone={ok ? 'blue' : 'neutral'}>{ok ? 'Choisir' : serialStatusLabel[r.status]}</Badge>
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        )) : (
          <div className="grid gap-3 sm:grid-cols-[1fr_12rem_12rem]">
            <Field label="Appareil (marque, modèle)"><Input value={desc} placeholder="Ex. Tecno Camon 20 Pro" onChange={(e) => setDesc(e.target.value)} /></Field>
            <Field label="Nom du déposant"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Téléphone"><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
          <Field label="Motif">
            <Select value={type} onChange={(e) => setType(e.target.value as TicketType)}>
              {(Object.keys(ticketTypeLabel) as TicketType[]).map((k) => <option key={k} value={k}>{ticketTypeLabel[k]}</option>)}
            </Select>
          </Field>
          <Field label="Panne déclarée par le client"><Input value={issue} placeholder="Ex. ne charge plus, écran fissuré…" onChange={(e) => setIssue(e.target.value)} /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_10rem]">
          <Field label="Accessoires déposés"><Input value={accessories} placeholder="Câble, coque, boîte…" onChange={(e) => setAccessories(e.target.value)} /></Field>
          <Field label="État à la réception"><Input value={condition} placeholder="Rayures, choc, écran…" onChange={(e) => setCondition(e.target.value)} /></Field>
          <Field label="Devis estimatif" hint={covered ? 'Gratuit sous garantie' : undefined}>
            <Input type="number" min={0} disabled={covered} value={covered ? '' : estimate || ''} onChange={(e) => setEstimate(Number(e.target.value))} />
          </Field>
        </div>

        <ErrorBox message={error} />
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button disabled={busy || !issue.trim() || (mode === 'imei' ? !picked : !desc.trim())} onClick={submit}><PackageCheck size={16} />Enregistrer le dépôt</Button>
        </div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Suivi d'un dossier
// ---------------------------------------------------------------------------
function TicketModal({ id, onClose, onChanged, onHistory }: { id: string; onClose: () => void; onChanged: () => void; onHistory: (serialId: string) => void }) {
  const api = useApi()
  const { can } = useAuth()
  const t = useAsync(() => api.getServiceTicket(id), [api, id])
  const accounts = useAsync(() => api.listAccounts(), [api])
  const [view, setView] = useState<'follow' | 'slip'>('follow')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<{ diagnosis?: string; workDone?: string; priceCharged?: number; cost?: number; note?: string }>({})
  const [warrantyNote, setWarrantyNote] = useState<string | null>(null)
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const d = t.data
  const manage = can('service.manage')

  const act = async (fn: () => Promise<unknown>) => {
    setError(null); setBusy(true)
    try { await fn(); setForm({}); setWarrantyNote(null); t.reload(); onChanged() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const step = (status?: TicketStatus) => act(() => api.updateServiceTicket(id, { ...form, status }))
  const print = () => { setView('slip'); setTimeout(() => window.print(), 80) }

  if (!d) return <Modal open onClose={onClose} title="Dossier SAV" wide>{t.error ? <ErrorBox message={t.error} /> : <Spinner />}</Modal>
  const open = isOpen(d.status)
  const account = accounts.data?.find((a) => a.accountType === methodAccountType[method] && a.isActive !== false)
  const readyMsg = `Bonjour ${d.contactName}, votre ${d.deviceName} (dossier ${d.reference}) est prêt chez IDEBA TECH.${!d.underWarranty && d.priceCharged ? ` Montant à régler : ${money(d.priceCharged)}.` : ''} Merci de venir le récupérer avec votre bon de dépôt.`

  return (
    <Modal open onClose={onClose} title={`Dossier ${d.reference}`} wide>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={ticketStatusTone[d.status]}>{ticketStatusLabel[d.status]}</Badge>
          {d.underWarranty ? <Badge tone="green"><ShieldCheck size={12} />Sous garantie</Badge> : <Badge tone="neutral">Hors garantie</Badge>}
          <Badge>{ticketTypeLabel[d.ticketType]}</Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
            {([['follow', 'Suivi'], ['slip', d.status === 'returned' ? 'Fiche de restitution' : 'Bon de dépôt']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setView(k)} className={cx('whitespace-nowrap rounded-lg px-3 py-1 text-sm', view === k ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
            ))}
          </div>
          <Button variant="secondary" onClick={print}><Printer size={16} />Imprimer</Button>
        </div>
      </div>

      {view === 'slip' ? <A4View page={<ServiceSlip t={d} />} /> : (
        <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
          <div className="space-y-4">
            <Card className="p-4">
              <dl className="grid grid-cols-[8.5rem_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-slate-500">Déposant</dt><dd>{d.contactName} · <a className="text-brand-700 hover:underline" href={`tel:${d.contactPhone}`}>{d.contactPhone}</a></dd>
                <dt className="text-slate-500">Appareil</dt>
                <dd>{d.deviceName}{d.imei && <span className="ml-2 font-mono text-xs text-slate-500">{d.imei}</span>}
                  {d.serialNumberId && <button className="ml-2 inline-flex items-center gap-1 text-xs text-brand-700 hover:underline" onClick={() => onHistory(d.serialNumberId!)}><History size={12} />Historique</button>}</dd>
                {d.saleReference && <><dt className="text-slate-500">Vente</dt><dd className="font-mono text-xs leading-5">{d.saleReference}</dd></>}
                <dt className="text-slate-500">Garantie</dt>
                <dd>{d.underWarranty ? `Prise en charge${d.warrantyNumber ? ` (${d.warrantyNumber}${d.warrantyExpiresAt ? `, jusqu'au ${date(d.warrantyExpiresAt)}` : ''})` : ''}` : 'Hors garantie'}
                  {d.warrantyNote && <div className="text-xs text-slate-500">{d.warrantyNote}</div>}</dd>
                {d.replacementSerialId && <><dt className="text-slate-500">Appareil remis</dt>
                  <dd className="text-emerald-800">{d.replacementName}<span className="ml-2 font-mono text-xs">{d.replacementImei}</span>
                    <button className="ml-2 inline-flex items-center gap-1 text-xs text-brand-700 hover:underline" onClick={() => onHistory(d.replacementSerialId!)}><History size={12} />Historique</button></dd></>}
                <dt className="text-slate-500">Panne déclarée</dt><dd>{d.issue}</dd>
                <dt className="text-slate-500">Accessoires</dt><dd>{d.accessories ?? '—'}</dd>
                <dt className="text-slate-500">État à la réception</dt><dd>{d.deviceCondition ?? '—'}</dd>
                <dt className="text-slate-500">Diagnostic</dt><dd>{d.diagnosis ?? '—'}</dd>
                <dt className="text-slate-500">Travaux réalisés</dt><dd>{d.workDone ?? '—'}</dd>
                <dt className="text-slate-500">Montants</dt>
                <dd className="tabular">{d.underWarranty ? 'Gratuit (garantie)' : <>{d.priceCharged ? `Facturé ${money(d.priceCharged)}` : 'Montant à définir'}{d.estimate > 0 && <span className="text-slate-500"> · devis {money(d.estimate)}</span>}</>}
                  {d.cost != null && d.cost > 0 && <span className="text-slate-500"> · pièces {money(d.cost)}</span>}
                  {d.status === 'returned' && d.amountPaid > 0 && <div className="text-xs text-emerald-700">Encaissé {money(d.amountPaid)} ({paymentLabel[d.paymentMethod!]})</div>}</dd>
              </dl>
            </Card>

            {manage && open && !d.replacementSerialId && (
              <Card className="space-y-3 p-4">
                <div className="flex items-center gap-2 text-sm font-semibold"><Wrench size={16} />Mettre à jour le dossier</div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Diagnostic"><Input value={form.diagnosis ?? ''} placeholder={d.diagnosis ?? 'Cause de la panne'} onChange={(e) => setForm({ ...form, diagnosis: e.target.value })} /></Field>
                  <Field label="Travaux réalisés"><Input value={form.workDone ?? ''} placeholder={d.workDone ?? 'Pièce remplacée, réglage…'} onChange={(e) => setForm({ ...form, workDone: e.target.value })} /></Field>
                  <Field label="Montant à facturer au client" hint={d.underWarranty ? 'Gratuit sous garantie' : undefined}>
                    <Input type="number" min={0} disabled={d.underWarranty} value={form.priceCharged ?? (d.underWarranty ? '' : d.priceCharged || '')} onChange={(e) => setForm({ ...form, priceCharged: Number(e.target.value) })} />
                  </Field>
                  <Field label="Coût des pièces (interne)"><Input type="number" min={0} value={form.cost ?? (d.cost || '')} onChange={(e) => setForm({ ...form, cost: Number(e.target.value) })} /></Field>
                </div>
                <Field label="Note (visible dans l'historique)"><Input value={form.note ?? ''} placeholder="Obligatoire pour refuser la prise en charge" onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
                <div className="flex flex-wrap gap-2">
                  {(nextSteps[d.status] ?? []).map((s) => (
                    <Button key={s} disabled={busy} variant={s === 'rejected' ? 'ghost' : s === nextSteps[d.status]![0] && d.status !== 'ready' ? 'primary' : 'secondary'} onClick={() => step(s)}>
                      {stepAction[s]}<ArrowRight size={14} /></Button>
                  ))}
                  <Button variant="secondary" disabled={busy || !Object.keys(form).length} onClick={() => step()}>Enregistrer</Button>
                </div>
                <div className="border-t border-slate-100 pt-3">
                  {warrantyNote === null ? (
                    <button className="text-sm text-slate-600 hover:text-ink hover:underline" onClick={() => setWarrantyNote('')}>
                      {d.underWarranty ? 'Exclure de la garantie (casse, oxydation, ouverture par un tiers…)' : 'Prendre en charge sous garantie'}
                    </button>
                  ) : (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Input autoFocus value={warrantyNote} placeholder={d.underWarranty ? "Motif de l'exclusion" : 'Motif (geste commercial : directeur uniquement si la garantie est expirée)'} onChange={(e) => setWarrantyNote(e.target.value)} />
                      <Button disabled={busy || !warrantyNote.trim()} onClick={() => act(() => api.updateServiceTicket(id, { underWarranty: !d.underWarranty, warrantyNote }))}>Confirmer</Button>
                      <Button variant="ghost" onClick={() => setWarrantyNote(null)}>Annuler</Button>
                    </div>
                  )}
                </div>
              </Card>
            )}

            {manage && d.underWarranty && d.serialNumberId && !d.replacementSerialId && ['diagnosing', 'waiting_parts', 'in_repair'].includes(d.status) && (
              <ExchangeCard ticket={d} allowed={can('service.exchange')} otherModel={can('sales.discount.override')} onDone={() => { t.reload(); onChanged() }} />
            )}

            {manage && (d.status === 'ready' || d.status === 'rejected') && (
              <Card className="space-y-3 border-emerald-200 p-4">
                <div className="flex items-center gap-2 text-sm font-semibold"><PackageCheck size={16} />Restituer l'appareil au client</div>
                {d.priceCharged > 0 ? (
                  <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                    <Field label={`Encaisser ${money(d.priceCharged)}`}>
                      <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                        {(['cash', 'orange_money', 'mtn_momo', 'wave', 'bank_transfer'] as PaymentMethod[]).map((m) => <option key={m} value={m}>{paymentLabel[m]}</option>)}
                      </Select>
                    </Field>
                    <Button disabled={busy || !can('payments.collect')} onClick={() => act(() => {
                      if (!account) throw new Error('Aucun compte de trésorerie actif pour ce moyen de paiement')
                      return api.deliverServiceTicket(id, { method, accountId: account.id, amount: d.priceCharged }, form.note)
                    })}>Encaisser et restituer</Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-slate-600">{d.underWarranty ? 'Intervention sous garantie : rien à encaisser.' : 'Aucun montant facturé.'}</p>
                    <Button disabled={busy} onClick={() => act(() => api.deliverServiceTicket(id, null, form.note))}>Restituer</Button>
                  </div>
                )}
                {d.priceCharged > 0 && !can('payments.collect') && <p className="text-xs text-amber-700">Encaissement réservé aux personnes autorisées à encaisser.</p>}
              </Card>
            )}
            <ErrorBox message={error} />
          </div>

          <div>
            {d.status === 'ready' && (
              <a href={waLink(d.contactPhone, readyMsg)} target="_blank" rel="noreferrer"
                className="mb-4 flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700">
                <MessageCircle size={16} />Prévenir le client (WhatsApp)</a>
            )}
            <div className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Étapes</div>
            <ol className="relative space-y-4 border-l border-slate-200 pl-4">
              {d.events.map((e, i) => (
                <li key={i} className="relative">
                  <span className={cx('absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white', i === d.events.length - 1 ? 'bg-brand-600' : 'bg-slate-300')} />
                  <div className="text-sm font-medium">{ticketStatusLabel[e.status]}</div>
                  <div className="text-xs text-slate-500">{dateTime(e.createdAt)}{e.createdByName && ` · ${e.createdByName}`}</div>
                  {e.note && <div className="mt-1 text-sm text-slate-600">{e.note}</div>}
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Échange sous garantie : l'appareil n'est pas réparable, on le remplace par un appareil du stock
// ---------------------------------------------------------------------------
function ExchangeCard({ ticket, allowed, otherModel, onDone }: { ticket: ServiceTicket; allowed: boolean; otherModel: boolean; onDone: () => void }) {
  const api = useApi()
  const [open, setOpen] = useState(false)
  const same = useAsync(() => (open && ticket.variantId ? api.listSerials(ticket.variantId, true) : Promise.resolve([])), [api, open, ticket.variantId])
  const [pick, setPick] = useState<{ id: string; label: string } | null>(null)
  const [imei, setImei] = useState('')
  const [found, setFound] = useState<DeviceSearchResult[] | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (!allowed) {
    return (
      <Card className="flex items-start gap-3 border-slate-200 p-4 text-sm text-slate-600">
        <ArrowRightLeft size={16} className="mt-0.5 shrink-0 text-slate-400" />
        <p>Appareil non réparable ? L'échange contre un appareil du stock est réservé au directeur (autorisation « Échanger un appareil sous garantie »).</p>
      </Card>
    )
  }
  const searchOther = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null)
    try { setFound((await api.searchDevice(imei.trim())).filter((r) => r.status === 'available')) } catch (err) { setError((err as Error).message) }
  }
  const confirm = async () => {
    if (!pick) return
    setError(null); setBusy(true)
    try { await api.exchangeServiceDevice(ticket.id, pick.id, note); onDone() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Card className="space-y-3 border-amber-200 p-4">
      <button className="flex w-full items-center gap-2 text-left text-sm font-semibold" onClick={() => setOpen(!open)}>
        <ArrowRightLeft size={16} />Échanger l'appareil (non réparable)
        <span className="ml-auto text-xs font-normal text-slate-500">{open ? 'Fermer' : 'Ouvrir'}</span>
      </button>
      {open && (
        <>
          <p className="text-sm text-slate-600">L'appareil choisi sort du stock et est remis au client ; l'appareil défectueux est repris et mis à l'écart.
            La garantie est transférée sur le nouvel IMEI jusqu'au <b>{ticket.warrantyExpiresAt ? date(ticket.warrantyExpiresAt) : '—'}</b>. Le coût de l'appareil est porté au compte de résultat.</p>
          <div>
            <div className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">Appareils identiques disponibles — {ticket.deviceName}</div>
            {same.loading ? <Spinner /> : !same.data?.length ? <p className="text-sm text-amber-700">Aucun appareil identique en stock.</p> : (
              <div className="flex flex-wrap gap-2">
                {same.data.map((s) => {
                  const label = `${ticket.deviceName} — ${s.imei1 ?? s.serialNumber}`
                  return (
                    <button key={s.id} onClick={() => setPick({ id: s.id, label })}
                      className={cx('rounded-lg border px-3 py-1.5 font-mono text-xs', pick?.id === s.id ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-200 hover:border-brand-300')}>
                      {s.imei1 ?? s.serialNumber}</button>
                  )
                })}
              </div>
            )}
          </div>
          {otherModel && (
            <div>
              <div className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">Autre modèle (directeur)</div>
              <form onSubmit={searchOther} className="flex gap-2">
                <Input placeholder="IMEI de l'appareil de remplacement" value={imei} onChange={(e) => setImei(e.target.value)} />
                <Button variant="secondary" disabled={!imei.trim()}><Search size={16} />Chercher</Button>
              </form>
              {found && (found.length === 0 ? <p className="mt-2 text-sm text-slate-500">Aucun appareil disponible avec cet IMEI.</p> : found.map((r) => {
                const label = `${[r.productName, r.storage, r.color].filter(Boolean).join(' ')} — ${r.imei1 ?? r.serialNumber}`
                return <button key={r.serialNumberId} onClick={() => setPick({ id: r.serialNumberId, label })}
                  className={cx('mt-2 block w-full rounded-lg border px-3 py-2 text-left text-sm', pick?.id === r.serialNumberId ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:border-brand-300')}>{label}</button>
              }))}
            </div>
          )}
          <Field label="Motif de l'échange *"><Input value={note} placeholder="Ex. carte mère hors service, pièce introuvable" onChange={(e) => setNote(e.target.value)} /></Field>
          {pick && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Remis au client : <b>{pick.label}</b></p>}
          <ErrorBox message={error} />
          <div className="flex justify-end">
            <Button disabled={busy || !pick || !note.trim()} onClick={confirm}><ArrowRightLeft size={16} />Confirmer l'échange</Button>
          </div>
        </>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Historique d'un appareil
// ---------------------------------------------------------------------------
const eventTitle = (e: DeviceEvent) =>
  e.kind === 'stock' ? movementLabel[e.type as MovementType] ?? e.type
  : e.kind === 'warranty' ? (e.type === 'void' ? 'Garantie annulée' : 'Garantie émise')
  : `SAV — ${ticketStatusLabel[e.type as TicketStatus] ?? e.type}`

export function DeviceHistoryModal({ serialId, onClose }: { serialId: string; onClose: () => void }) {
  const api = useApi()
  const h = useAsync(() => api.deviceHistory(serialId), [api, serialId])
  const d = h.data
  return (
    <Modal open onClose={onClose} title="Historique de l'appareil" wide>
      {!d ? (h.error ? <ErrorBox message={h.error} /> : <Spinner />) : (
        <div className="space-y-5">
          <Card className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="font-semibold">{[d.productName, d.storage, d.color].filter(Boolean).join(' · ')}</div>
                <div className="font-mono text-xs text-slate-500">{d.imei1 ?? d.serialNumber}{d.imei2 && ` · ${d.imei2}`}</div>
              </div>
              <Badge tone={d.status === 'in_service' ? 'amber' : d.status === 'available' ? 'green' : 'neutral'}>{serialStatusLabel[d.status]}</Badge>
            </div>
            <div className="mt-2 text-sm text-slate-600">Entré en stock le {date(d.receivedAt)}{d.supplierName && ` · fournisseur ${d.supplierName}`}</div>
          </Card>
          <ol className="relative space-y-5 border-l border-slate-200 pl-5">
            {d.events.map((e, i) => (
              <li key={i} className="relative">
                <span className={cx('absolute -left-[31px] top-0 flex h-5 w-5 items-center justify-center rounded-full ring-4 ring-white',
                  e.kind === 'service' ? 'bg-amber-100 text-amber-700' : e.kind === 'warranty' ? 'bg-emerald-100 text-emerald-700' : 'bg-brand-50 text-brand-700')}>
                  {e.kind === 'service' ? <Wrench size={11} /> : e.kind === 'warranty' ? <ShieldCheck size={11} /> : <Boxes size={11} />}
                </span>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-sm font-medium">{eventTitle(e)}{e.customerName && <span className="font-normal text-slate-600"> — {e.customerName}</span>}</span>
                  <span className="text-xs text-slate-500">{dateTime(e.at)}</span>
                </div>
                <div className="text-xs text-slate-500">{[e.reference, e.by].filter(Boolean).join(' · ')}</div>
                {e.detail && <div className="mt-0.5 text-sm text-slate-600">{e.detail}</div>}
              </li>
            ))}
          </ol>
        </div>
      )}
    </Modal>
  )
}
