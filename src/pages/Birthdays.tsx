import { Cake, Gift, MessageCircle, Phone, Settings2, ShieldCheck, Store } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge, Button, Card, cx, Empty, ErrorBox, Field, Input, Modal, Select, Spinner, StatTile, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { date, money } from '../lib/format'
import { DEFAULT_CRM, renderMessage, segmentLabel, segmentOf, suggestOffers, waLink, type Segment } from '../lib/offers'
import type { BirthdayCandidate, CrmSettings, FollowupChannel } from '../lib/types'
import { useAsync } from '../lib/useAsync'

const segTone: Record<Segment, 'blue' | 'green' | 'neutral' | 'amber'> = { vip: 'green', regular: 'blue', occasional: 'neutral', prospect: 'amber' }
export const followupKindLabel: Record<string, string> = { birthday: 'Anniversaire', offer: 'Offre', debt: 'Rappel de solde', after_sale: 'Suivi après-vente', other: 'Autre' }
export const channelFLabel: Record<FollowupChannel, string> = { whatsapp: 'WhatsApp', sms: 'SMS', call: 'Appel', in_store: 'En boutique', email: 'E-mail' }

function whenLabel(c: BirthdayCandidate) {
  if (c.daysUntil === 0) return "Aujourd'hui"
  if (c.daysUntil === 1) return 'Demain'
  return `Dans ${c.daysUntil} jours · ${new Date(c.nextBirthday).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`
}

/** Anniversaires à venir, offre sur mesure, relance tracée et mesure du résultat. */
export default function Birthdays() {
  const api = useApi()
  const { can } = useAuth()
  const [days, setDays] = useState(30)
  const list = useAsync(() => api.upcomingBirthdays(days), [api, days])
  const crm = useAsync(() => api.getCrmSettings(), [api])
  const yearStart = useMemo(() => new Date(new Date().getFullYear(), 0, 1), [])
  const history = useAsync(() => api.listFollowups(undefined, yearStart), [api, yearStart])
  const [preparing, setPreparing] = useState<BirthdayCandidate | null>(null)
  const [editing, setEditing] = useState(false)

  const bdays = (history.data ?? []).filter((f) => f.kind === 'birthday')
  const converted = bdays.filter((f) => f.converted)
  const thisYear = String(new Date().getFullYear())
  const reload = () => { list.reload(); history.reload() }

  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="À fêter (7 prochains jours)" value={String((list.data ?? []).filter((c) => c.daysUntil <= 7).length)} hint={`dont ${(list.data ?? []).filter((c) => c.daysUntil === 0).length} aujourd'hui`} />
        <StatTile label={`Relances anniversaire ${thisYear}`} value={String(bdays.length)} />
        <StatTile label="Taux de retour en boutique" value={bdays.length ? `${Math.round((converted.length / bdays.length) * 100)} %` : '—'} hint={`${converted.length} client${converted.length > 1 ? 's' : ''} dans les 30 jours`} />
        <StatTile label="Ventes après relance" value={money(converted.reduce((a, f) => a + f.convertedAmount, 0))} hint="Achats dans les 30 jours" />
      </div>

      <Card className="mb-4 flex flex-wrap items-center gap-3 p-4">
        <Gift size={18} className="text-brand-600" />
        <div className="min-w-0 flex-1 text-sm">
          <span className="text-slate-500">Offre anniversaire du moment : </span>
          <span className="font-medium">{crm.data?.birthdayOffer ?? DEFAULT_CRM.birthdayOffer}</span>
          <span className="block text-xs text-slate-400">Un cadeau, pas une remise : toute remise reste une décision du Directeur général.</span>
        </div>
        {can('settings.manage') && <Button variant="secondary" onClick={() => setEditing(true)}><Settings2 size={16} />Modifier l'offre et le message</Button>}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Cake size={16} className="text-brand-600" />Anniversaires à venir</h2>
          <div className="w-52"><Select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Période">
            <option value={7}>7 prochains jours</option><option value={30}>30 prochains jours</option><option value={60}>60 prochains jours</option>
          </Select></div>
        </div>
        <ErrorBox message={list.error} />
        {list.loading && !list.data ? <Spinner /> : !list.data?.length ? <Empty>Aucun anniversaire sur la période.</Empty> : (
          <ul className="divide-y divide-slate-100">
            {list.data.map((c) => {
              const seg = segmentOf(c)
              const sugg = suggestOffers(c)
              const done = c.lastBirthdayFollowup?.startsWith(c.nextBirthday.slice(0, 4))
              return (
                <li key={c.customerId} className={cx('grid gap-3 px-4 py-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.5fr)_auto] md:items-center', c.daysUntil === 0 && 'bg-brand-50/50')}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{c.firstName} {c.lastName}</span>
                      <Badge tone={segTone[seg]}>{segmentLabel[seg]}</Badge>
                    </div>
                    <div className={cx('text-sm', c.daysUntil === 0 ? 'font-semibold text-brand-700' : 'text-slate-600')}>{whenLabel(c)} · {c.turning} ans</div>
                    <div className="text-xs text-slate-500">
                      {c.purchases ? `${c.purchases} achat${c.purchases > 1 ? 's' : ''} · ${money(c.totalSpent)}${c.lastPurchaseAt ? ` · dernier le ${date(c.lastPurchaseAt)}` : ''}` : 'Aucun achat'}
                      {c.balanceDue > 0 && <span className="text-amber-700"> · solde dû {money(c.balanceDue)}</span>}
                    </div>
                  </div>
                  <div className="min-w-0 text-sm">
                    {c.devices.length > 0 && <div className="truncate text-xs text-slate-500">Possède : {c.devices.map((d) => d.label).join(', ')}</div>}
                    {sugg.length ? (
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {sugg.slice(0, 2).map((s) => <span key={s.title} title={s.reason} className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{s.title}</span>)}
                      </div>
                    ) : <div className="text-xs text-slate-400">Offre anniversaire standard</div>}
                  </div>
                  <div className="flex items-center gap-2 md:justify-end">
                    {!c.marketingOptIn && <Badge tone="amber">Accord à recueillir</Badge>}
                    {done ? <Badge tone="green">Relancé le {date(c.lastBirthdayFollowup!)}</Badge>
                      : can('customers.manage') && <Button className="px-3 py-1.5 text-xs" variant={c.daysUntil === 0 ? 'primary' : 'secondary'} onClick={() => setPreparing(c)}><MessageCircle size={14} />Préparer le message</Button>}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      <Card className="mt-4">
        <div className="border-b border-slate-100 p-4"><h2 className="text-sm font-semibold">Relances de l'année</h2><p className="text-xs text-slate-500">Une relance est « convertie » si le client achète dans les 30 jours</p></div>
        <ErrorBox message={history.error} />
        {!history.data?.length ? <Empty>Aucune relance cette année.</Empty> : (
          <Table head={['Date', 'Client', 'Type', 'Offre', 'Par', 'Résultat']}>
            {history.data.slice(0, 30).map((f) => (
              <tr key={f.id}>
                <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">{date(f.createdAt)}</td>
                <td className="px-4 py-2.5 font-medium">{f.customerName}</td>
                <td className="whitespace-nowrap px-4 py-2.5">{followupKindLabel[f.kind]} · {channelFLabel[f.channel]}</td>
                <td className="px-4 py-2.5 text-slate-600">{f.offer ?? '—'}</td>
                <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">{f.createdByName ?? '—'}</td>
                <td className="whitespace-nowrap px-4 py-2.5">{f.converted ? <Badge tone="green">Achat · {money(f.convertedAmount)}</Badge> : <span className="text-xs text-slate-400">—</span>}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      {preparing && crm.data && <PrepareModal c={preparing} crm={crm.data} onClose={() => setPreparing(null)} onDone={() => { setPreparing(null); reload() }} />}
      {editing && crm.data && <CrmSettingsModal value={crm.data} onClose={() => setEditing(false)} onDone={() => { setEditing(false); crm.reload() }} />}
    </>
  )
}

function PrepareModal({ c, crm, onClose, onDone }: { c: BirthdayCandidate; crm: CrmSettings; onClose: () => void; onDone: () => void }) {
  const api = useApi()
  const sugg = suggestOffers(c)
  const [pick, setPick] = useState(sugg.length ? 0 : -1)
  const [offer, setOffer] = useState(crm.birthdayOffer)
  const [text, setText] = useState(() => renderMessage(crm.birthdayMessage, c, crm.birthdayOffer, sugg[0]?.sentence))
  const [channel, setChannel] = useState<FollowupChannel>('whatsapp')
  const [consent, setConsent] = useState(c.marketingOptIn)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const regenerate = (i: number, o = offer) => { setPick(i); setText(renderMessage(crm.birthdayMessage, c, o, i >= 0 ? sugg[i].sentence : undefined)) }
  const send = async () => {
    setError(null); setBusy(true)
    // Ouvrir WhatsApp / SMS / appel immédiatement au clic (les navigateurs mobiles bloquent
    // les ouvertures différées), puis enregistrer la relance.
    if (channel === 'whatsapp') window.open(waLink(c.phone, text), '_blank', 'noopener,noreferrer')
    if (channel === 'sms') window.open(`sms:${c.phone}?body=${encodeURIComponent(text)}`, '_self')
    if (channel === 'call') window.open(`tel:${c.phone}`, '_self')
    try {
      if (!c.marketingOptIn && consent) await api.setMarketingConsent(c.customerId, true)
      const offerLabel = [offer, pick >= 0 ? sugg[pick].title : null].filter(Boolean).join(' + ')
      await api.logFollowup(c.customerId, 'birthday', channel, offerLabel, text)
      onDone()
    } catch (e) { setError(`${channel === 'in_store' ? '' : 'Message ouvert, mais '}la relance n'a pas été enregistrée : ${(e as Error).message}`) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title={`Anniversaire de ${c.firstName ?? ''} ${c.lastName}`} wide>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2 text-sm text-slate-600">
          <span>{whenLabel(c)} · {c.turning} ans</span><span>·</span><a className="text-brand-700" href={`tel:${c.phone}`}>{c.phone}</a>
          {c.notes && <span className="w-full rounded-lg bg-slate-50 px-3 py-2 text-xs">Notes : {c.notes}</span>}
        </div>

        <section>
          <h3 className="mb-2 text-sm font-semibold">Offre sur mesure</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {sugg.map((s, i) => (
              <label key={s.title} className={cx('cursor-pointer rounded-xl border px-3 py-2 text-sm', pick === i ? 'border-brand-500 bg-brand-50' : 'border-slate-200 hover:bg-slate-50')}>
                <input type="radio" name="sugg" className="sr-only" checked={pick === i} onChange={() => regenerate(i)} />
                <span className="font-medium">{s.title}</span><span className="block text-xs text-slate-500">{s.reason}</span>
              </label>
            ))}
            <label className={cx('cursor-pointer rounded-xl border px-3 py-2 text-sm', pick === -1 ? 'border-brand-500 bg-brand-50' : 'border-slate-200 hover:bg-slate-50')}>
              <input type="radio" name="sugg" className="sr-only" checked={pick === -1} onChange={() => regenerate(-1)} />
              <span className="font-medium">Offre anniversaire seule</span><span className="block text-xs text-slate-500">Sans proposition complémentaire</span>
            </label>
          </div>
          <div className="mt-3"><Field label="Cadeau d'anniversaire"><Input value={offer} onChange={(e) => { setOffer(e.target.value); regenerate(pick, e.target.value) }} /></Field></div>
        </section>

        <Field label="Message (modifiable)"><textarea value={text} onChange={(e) => setText(e.target.value)} rows={6}
          className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100" /></Field>

        <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-center">
          <div className="inline-flex rounded-xl border border-slate-200 p-1">
            {([['whatsapp', MessageCircle], ['sms', MessageCircle], ['call', Phone], ['in_store', Store]] as const).map(([k, Icon]) => (
              <button key={k} type="button" onClick={() => setChannel(k)} className={cx('inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs', channel === k ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100')}><Icon size={13} />{channelFLabel[k]}</button>
            ))}
          </div>
          {!c.marketingOptIn && (
            <label className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-600" />
              <span><ShieldCheck size={13} className="mr-1 inline" />Le client a accepté de recevoir nos offres (à confirmer de vive voix ou par écrit). Sans accord, l'offre ne peut pas être envoyée.</span>
            </label>
          )}
        </div>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button onClick={send} disabled={busy || !consent || !text.trim()}>
            {channel === 'whatsapp' ? 'Ouvrir WhatsApp et enregistrer' : channel === 'sms' ? 'Ouvrir les SMS et enregistrer' : channel === 'call' ? 'Appeler et enregistrer' : 'Enregistrer la relance'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function CrmSettingsModal({ value, onClose, onDone }: { value: CrmSettings; onClose: () => void; onDone: () => void }) {
  const api = useApi()
  const [v, setV] = useState(value)
  const [error, setError] = useState<string | null>(null)
  return (
    <Modal open onClose={onClose} title="Offre et message d'anniversaire">
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setError(null); try { await api.saveCrmSettings(v); onDone() } catch (err) { setError((err as Error).message) } }}>
        <Field label="Cadeau d'anniversaire *" hint="Ex. un verre trempé offert, une coque offerte, un nettoyage gratuit…"><Input required value={v.birthdayOffer} onChange={(e) => setV({ ...v, birthdayOffer: e.target.value })} /></Field>
        <Field label="Modèle de message *" hint="{prenom} et {offre} sont remplacés automatiquement">
          <textarea required rows={5} value={v.birthdayMessage} onChange={(e) => setV({ ...v, birthdayMessage: e.target.value })}
            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100" />
        </Field>
        <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">Aperçu : {renderMessage(v.birthdayMessage, { firstName: 'Aya', lastName: 'Koné' }, v.birthdayOffer)}</p>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Annuler</Button><Button>Enregistrer</Button></div>
      </form>
    </Modal>
  )
}
