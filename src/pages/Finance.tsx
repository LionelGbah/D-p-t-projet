import { AlertTriangle, ArrowLeftRight, Calculator, FileText, MessageCircle, Plus, Search, Wallet } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { axis, ChartCard, ChartTooltip, HBars, Legend } from '../components/charts'
import { Badge, Button, Card, cx, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, StatTile, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { date, dateTime, methodAccountType, money, moneyShort, paymentLabel } from '../lib/format'
import { waLink } from '../lib/offers'
import type { AccountTxKind, AccountType, Expense, FinancialAccount, PaymentMethod, Receivable } from '../lib/types'
import { useAsync } from '../lib/useAsync'
import { downloadCsv } from './Products'
import { PurchaseModal } from './Purchases'
import { ReceiptModal } from './Sales'

type Tab = 'synthese' | 'depenses' | 'tresorerie' | 'creances' | 'dettes'
const TABS: [Tab, string][] = [['synthese', 'Synthèse'], ['depenses', 'Dépenses'], ['tresorerie', 'Trésorerie'], ['creances', 'Créances clients'], ['dettes', 'Dettes fournisseurs']]

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

export default function Finance() {
  const [params, setParams] = useSearchParams()
  const tab = (TABS.find(([k]) => k === params.get('onglet'))?.[0] ?? 'synthese') as Tab
  return (
    <>
      <PageHeader title="Finances" subtitle="Chiffre d'affaires, bénéfice et trésorerie sont trois choses différentes : chacune a sa date et sa ligne." />
      <div className="no-print mb-5 flex overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 sm:inline-flex">
        {TABS.map(([k, l]) => (
          <button key={k} onClick={() => setParams({ onglet: k })}
            className={cx('whitespace-nowrap rounded-lg px-4 py-1.5 text-sm', tab === k ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
        ))}
      </div>
      {tab === 'synthese' && <Overview />}
      {tab === 'depenses' && <Expenses />}
      {tab === 'tresorerie' && <Treasury />}
      {tab === 'creances' && <Receivables />}
      {tab === 'dettes' && <Payables />}
    </>
  )
}

// ---------------------------------------------------------------------------
// Synthèse : compte de résultat simplifié + trésorerie
// ---------------------------------------------------------------------------
type Period = 'month' | 'last_month' | 'quarter' | 'year'
const PERIODS: [Period, string][] = [['month', 'Ce mois'], ['last_month', 'Mois dernier'], ['quarter', '3 derniers mois'], ['year', 'Cette année']]
function periodRange(p: Period): [Date, Date] {
  const n = new Date(); const tomorrow = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1)
  if (p === 'last_month') return [new Date(n.getFullYear(), n.getMonth() - 1, 1), new Date(n.getFullYear(), n.getMonth(), 1)]
  if (p === 'quarter') return [new Date(n.getFullYear(), n.getMonth() - 2, 1), tomorrow]
  if (p === 'year') return [new Date(n.getFullYear(), 0, 1), tomorrow]
  return [new Date(n.getFullYear(), n.getMonth(), 1), tomorrow]
}
const monthFmt = (m: string) => new Date(m + '-01').toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' })
const SERIES = [
  { key: 'revenue', label: "Chiffre d'affaires", color: 'var(--series-1)', hex: '#257de0' },
  { key: 'grossMargin', label: 'Marge brute', color: 'var(--series-3)', hex: '#00b894' },
  { key: 'operatingExpenses', label: "Charges d'exploitation", color: 'var(--series-2)', hex: '#f47230' },
] as const

function Overview() {
  const api = useApi()
  const [period, setPeriod] = useState<Period>('month')
  const [from, to] = useMemo(() => periodRange(period), [period])
  const { data: r, error, loading } = useAsync(() => api.financeReport(from, to), [api, from.getTime(), to.getTime()])
  const [, setParams] = useSearchParams()
  const pct = (x: number) => (r && r.revenue ? `${Math.round((x / r.revenue) * 100)} % du CA` : '')
  const label = PERIODS.find(([p]) => p === period)![1].toLowerCase()

  const exportCsv = () => r && downloadCsv(`compte-de-resultat-${period}.csv`, [
    ['Poste', 'Montant (FCFA)'], ["Chiffre d'affaires", r.revenue], ['Frais de livraison refacturés', r.deliveryFees],
    ['Coût des marchandises vendues', r.cogs], ['Marge brute', r.grossMargin], ["Charges d'exploitation", r.operatingExpenses],
    ['Résultat opérationnel estimé', r.operatingResult], ['Autres revenus', r.otherIncome], ['Échanges sous garantie', -r.warrantyExchangeCost], ['Résultat net estimé', r.netResult],
    ['Approvisionnement payé en dépense', r.supplyExpenses], ['Encaissements', r.collected], ['Décaissements', r.disbursed],
    ['Trésorerie disponible', r.cashAvailable], ['Valeur du stock', r.stockValue], ['Créances clients', r.receivables], ['Dettes fournisseurs', r.payables],
    [], ['Charges par catégorie'], ...r.expensesByCategory.map((c) => [c.category, c.amount])])

  return (
    <>
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap rounded-xl border border-slate-200 bg-white p-1">
          {PERIODS.map(([p, l]) => (
            <button key={p} onClick={() => setPeriod(p)} className={cx('rounded-lg px-3 py-1.5 text-sm', period === p ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
          ))}
        </div>
        <Button variant="secondary" onClick={exportCsv} disabled={!r}><FileText size={16} />Exporter (CSV)</Button>
      </div>
      <ErrorBox message={error} />
      {loading && !r ? <Spinner /> : r && (
        <>
          <div className="grid gap-4 lg:grid-cols-5">
            <Card className="p-5 lg:col-span-3">
              <h2 className="text-sm font-semibold">Compte de résultat simplifié</h2>
              <p className="mb-4 text-xs text-slate-500">{label} · ventes à leur date de vente, dépenses à leur date de dépense</p>
              <dl className="text-sm">
                <PlRow label="Chiffre d'affaires" value={r.revenue} hint={`${r.salesCount} vente${r.salesCount > 1 ? 's' : ''}`} />
                {r.deliveryFees > 0 && <PlRow label="Frais de livraison refacturés" value={-r.deliveryFees} hint="Hors marge" />}
                <PlRow label="Coût des marchandises vendues" value={-r.cogs} hint="Coût réel (IMEI ou coût moyen)" />
                <PlRow label="Marge brute" value={r.grossMargin} hint={pct(r.grossMargin)} total />
                <PlRow label="Charges d'exploitation" value={-r.operatingExpenses} hint="Loyer, salaires, transport…" />
                <PlRow label="Résultat opérationnel estimé" value={r.operatingResult} hint={pct(r.operatingResult)} total />
                <PlRow label="Autres revenus" value={r.otherIncome} hint="Prestations, hors ventes" />
                {r.warrantyExchangeCost > 0 && <PlRow label="Échanges sous garantie" value={-r.warrantyExchangeCost} hint="Appareils remplacés, au coût" />}
                <PlRow label="Résultat net estimé" value={r.netResult} hint="Avant impôts" total strong />
              </dl>
              {r.supplyExpenses > 0 && (
                <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-600">
                  {money(r.supplyExpenses)} d'approvisionnement payés en dépense directe sur la période : c'est du stock, pas une charge — non compté dans le résultat.
                </p>
              )}
            </Card>
            <Card className="p-5 lg:col-span-2">
              <h2 className="text-sm font-semibold">Trésorerie et engagements</h2>
              <p className="mb-4 text-xs text-slate-500">Argent réellement disponible, à recevoir et à payer</p>
              <dl className="space-y-3 text-sm">
                <KeyRow label="Trésorerie disponible" value={r.cashAvailable} big onClick={() => setParams({ onglet: 'tresorerie' })} />
                <KeyRow label={`Encaissé (${label})`} value={r.collected} hint="Date d'encaissement" />
                <KeyRow label={`Décaissé (${label})`} value={-r.disbursed} hint="Fournisseurs et dépenses" />
                <KeyRow label="Créances clients" value={r.receivables} tone={r.receivablesOverdue ? 'warn' : undefined}
                  hint={r.receivablesOverdue ? `dont ${money(r.receivablesOverdue)} en retard` : 'Aucun retard'} onClick={() => setParams({ onglet: 'creances' })} />
                <KeyRow label="Dettes fournisseurs" value={-r.payables} onClick={() => setParams({ onglet: 'dettes' })} />
                <KeyRow label="Valeur du stock" value={r.stockValue} hint="Au coût d'achat réel" />
                <div className="border-t border-slate-100 pt-3">
                  <KeyRow label="Position nette" value={r.cashAvailable + r.receivables + r.stockValue - r.payables} hint="Trésorerie + créances + stock − dettes" />
                </div>
              </dl>
            </Card>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-5">
            <ChartCard title="Évolution sur 6 mois" subtitle="Par mois : chiffre d'affaires, marge brute et charges d'exploitation" className="lg:col-span-3"
              actions={<Legend items={SERIES.map((s) => ({ label: s.label, color: s.hex }))} />}>
              <div className="h-60">
                <ResponsiveContainer>
                  <BarChart data={r.trend} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%" barGap={2}>
                    <CartesianGrid vertical={false} stroke="var(--grid)" />
                    <XAxis dataKey="month" tickFormatter={monthFmt} tick={axis} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={moneyShort} tick={axis} axisLine={false} tickLine={false} width={56} />
                    <Tooltip content={<ChartTooltip fmt={monthFmt} />} cursor={{ fill: 'rgba(15,23,42,0.04)' }} />
                    {SERIES.map((s) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={22} animationDuration={500} />)}
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <details className="mt-3 text-xs">
                <summary className="cursor-pointer text-slate-500 hover:text-slate-700">Voir les valeurs</summary>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full">
                    <thead><tr className="text-left text-slate-500"><th className="py-1 pr-3 font-medium">Mois</th>{SERIES.map((s) => <th key={s.key} className="py-1 pr-3 text-right font-medium">{s.label}</th>)}</tr></thead>
                    <tbody>{r.trend.map((m) => (
                      <tr key={m.month} className="border-t border-slate-100"><td className="py-1 pr-3">{monthFmt(m.month)}</td>
                        {SERIES.map((s) => <td key={s.key} className="tabular py-1 pr-3 text-right">{money(m[s.key])}</td>)}</tr>))}
                    </tbody>
                  </table>
                </div>
              </details>
            </ChartCard>
            <ChartCard title="Charges par catégorie" subtitle={label} className="lg:col-span-2">
              <HBars rows={r.expensesByCategory.map((c) => ({ label: c.category, value: c.amount, note: c.isCogs ? 'stock, hors charges' : undefined }))}
                empty="Aucune dépense sur la période" />
            </ChartCard>
          </div>
          <p className="mt-4 flex items-start gap-2 text-xs text-slate-500">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            Résultat estimé : hors impôts, amortissements et variations de stock non vendues. Le chiffre d'affaires n'est jamais le bénéfice, et le bénéfice n'est pas la trésorerie.
          </p>
        </>
      )}
    </>
  )
}

function PlRow({ label, value, hint, total, strong }: { label: string; value: number; hint?: string; total?: boolean; strong?: boolean }) {
  return (
    <div className={cx('flex items-baseline justify-between gap-4 py-2', total && 'border-t border-slate-200', strong && 'text-base')}>
      <dt className={cx(total ? 'font-semibold' : 'text-slate-600')}>{label}{hint && <span className="ml-2 text-xs font-normal text-slate-400">{hint}</span>}</dt>
      <dd className={cx('tabular whitespace-nowrap', total && 'font-semibold', value < 0 && total && 'text-red-600')}>{value < 0 ? '− ' : ''}{money(Math.abs(value))}</dd>
    </div>
  )
}

function KeyRow({ label, value, hint, big, tone, onClick }: { label: string; value: number; hint?: string; big?: boolean; tone?: 'warn'; onClick?: () => void }) {
  const C = onClick ? 'button' : 'div'
  return (
    <C onClick={onClick} className={cx('flex w-full items-baseline justify-between gap-3 text-left', onClick && 'rounded-lg hover:bg-slate-50')}>
      <span><span className="block text-slate-600">{label}</span>{hint && <span className={cx('text-xs', tone === 'warn' ? 'text-amber-700' : 'text-slate-400')}>{hint}</span>}</span>
      <span className={cx('tabular whitespace-nowrap font-semibold', big && 'text-xl', value < 0 && 'text-slate-700')}>{value < 0 ? '− ' : ''}{money(Math.abs(value))}</span>
    </C>
  )
}

// ---------------------------------------------------------------------------
// Dépenses
// ---------------------------------------------------------------------------
function Expenses() {
  const api = useApi()
  const { can } = useAuth()
  const [month, setMonth] = useState(today().slice(0, 7))
  const [cat, setCat] = useState('')
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)
  const [cancelling, setCancelling] = useState<Expense | null>(null)
  const [viewing, setViewing] = useState<Expense | null>(null)
  const last = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()
  const { data, error, loading, reload } = useAsync(() => api.listExpenses(`${month}-01`, `${month}-${last}`), [api, month])
  const cats = useAsync(() => api.listExpenseCategories(), [api])
  const rows = useMemo(() => (data ?? []).filter((e) => (!cat || e.categoryId === cat) &&
    (!q || [e.description, e.reference, e.categoryName].some((x) => x.toLowerCase().includes(q.toLowerCase())))), [data, cat, q])
  const active = rows.filter((e) => e.status === 'recorded')
  const opex = active.filter((e) => !e.isCogs).reduce((a, e) => a + e.amount, 0)
  const supply = active.filter((e) => e.isCogs).reduce((a, e) => a + e.amount, 0)
  const missing = active.filter((e) => !e.receiptPath).length

  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Charges d'exploitation" value={money(opex)} hint={new Date(month + '-01').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })} />
        <StatTile label="Approvisionnement" value={money(supply)} hint="Stock, hors charges" />
        <StatTile label="Dépenses enregistrées" value={String(active.length)} />
        <StatTile label="Sans justificatif" value={String(missing)} tone={missing ? 'warn' : undefined} hint="Facultatif mais conseillé" />
      </div>
      <Card>
        <div className="grid gap-2 border-b border-slate-100 p-4 sm:grid-cols-[1fr_auto_auto_auto]">
          <div className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input className="pl-9" placeholder="Libellé, référence…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Input type="month" value={month} max={today().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Mois" />
          <Select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Catégorie">
            <option value="">Toutes les catégories</option>{(cats.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => downloadCsv(`depenses-${month}.csv`, [
              ['Date', 'Référence', 'Catégorie', 'Libellé', 'Moyen', 'Compte', 'Montant', 'Statut'],
              ...rows.map((e) => [e.date, e.reference, e.categoryName, e.description, paymentLabel[e.method], e.accountName, e.amount, e.status === 'cancelled' ? 'Annulée' : ''])])}>Exporter</Button>
            {can('finance.expenses.create') && <Button onClick={() => setCreating(true)}><Plus size={16} />Dépense</Button>}
          </div>
        </div>
        <ErrorBox message={error} />
        {loading && !data ? <Spinner /> : !rows.length ? <Empty>Aucune dépense ce mois-ci.</Empty> : (
          <Table head={['Date', 'Catégorie', 'Libellé', 'Payé par', 'Montant', '', '']}>
            {rows.map((e) => (
              <tr key={e.id} className={cx(e.status === 'cancelled' && 'text-slate-400')}>
                <td className="whitespace-nowrap px-4 py-3">{date(e.date)}<span className="block font-mono text-[11px] text-slate-400">{e.reference}</span></td>
                <td className="whitespace-nowrap px-4 py-3">{e.categoryName}{e.isCogs && <span className="ml-2"><Badge>Stock</Badge></span>}</td>
                <td className="px-4 py-3">{e.description}{e.cancellationReason && <span className="block text-xs">Annulée : {e.cancellationReason}</span>}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-600">{paymentLabel[e.method]} · {e.accountName}</td>
                <td className={cx('tabular whitespace-nowrap px-4 py-3 font-medium', e.status === 'cancelled' && 'line-through')}>{money(e.amount)}</td>
                <td className="px-4 py-3">{e.receiptPath && <button onClick={() => setViewing(e)} className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-brand-700 hover:underline" aria-label="Voir le justificatif"><FileText size={14} />Justificatif</button>}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right">
                  {e.status === 'cancelled' ? <Badge tone="red">Annulée</Badge>
                    : can('finance.expenses.cancel') && <button onClick={() => setCancelling(e)} className="text-xs text-slate-500 hover:text-red-600">Annuler</button>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {creating && <ExpenseModal onClose={() => setCreating(false)} onDone={() => { setCreating(false); reload() }} />}
      {cancelling && <ReasonModal title={`Annuler la dépense ${cancelling.reference}`}
        intro={`${cancelling.description} · ${money(cancelling.amount)}. Le compte ${cancelling.accountName} sera recrédité ; la dépense reste visible, barrée.`}
        confirm="Annuler la dépense" onClose={() => setCancelling(null)}
        onConfirm={async (reason) => { await api.cancelExpense(cancelling.id, reason); setCancelling(null); reload() }} />}
      {viewing && <ReceiptViewer expense={viewing} onClose={() => setViewing(null)} />}
    </>
  )
}

function useAccounts() {
  const api = useApi()
  return useAsync(() => api.listAccountsAll(), [api])
}

function ExpenseModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const api = useApi()
  const cats = useAsync(() => api.listExpenseCategories(), [api])
  const accounts = useAccounts()
  const [f, setF] = useState({ categoryId: '', description: '', amount: '', date: today(), method: 'cash' as PaymentMethod, accountId: '' })
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const active = (accounts.data ?? []).filter((a) => a.isActive !== false)
  const accountId = f.accountId || active.find((a) => a.accountType === methodAccountType[f.method])?.id || ''
  const acc = active.find((a) => a.id === accountId)
  const amount = Number(f.amount) || 0
  const short = acc && acc.accountType !== 'bank' && acc.balance != null && amount > acc.balance
  const isCogs = cats.data?.find((c) => c.id === f.categoryId)?.isCogs

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null); setBusy(true)
    try {
      await api.recordExpense({ categoryId: f.categoryId, description: f.description, amount, date: f.date, method: f.method, accountId, receipt: file })
      onDone()
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Nouvelle dépense">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Catégorie *"><Select required value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
          <option value="">Choisir…</option>{(cats.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Date de la dépense *"><Input type="date" required max={today()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Field label="Libellé *"><Input required value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Ex. Facture CIE novembre" /></Field></div>
        <Field label="Montant (FCFA) *"><Input required type="number" inputMode="numeric" min={1} step={1} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Moyen de paiement *"><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as PaymentMethod, accountId: '' })}>
          {(['cash', 'orange_money', 'mtn_momo', 'wave', 'bank_transfer', 'card', 'other'] as PaymentMethod[]).map((m) => <option key={m} value={m}>{paymentLabel[m]}</option>)}</Select></Field>
        <Field label="Compte débité *" hint={acc?.balance != null ? `Solde : ${money(acc.balance)}` : undefined}>
          <Select required value={accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })}>
            <option value="">Choisir…</option>{active.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
        <Field label="Justificatif (facultatif)" hint="Photo ou PDF de la facture, 5 Mo max">
          <Input type="file" accept="image/*,application/pdf" capture="environment" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="py-2 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-1 file:text-xs file:font-medium file:text-brand-700" />
        </Field>
        {isCogs && <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 sm:col-span-2">Approvisionnement : pour des produits à revendre, préférez une commande fournisseur (module Achats) afin que le stock et le coût réel soient mis à jour.</p>}
        {short && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 sm:col-span-2">Le compte {acc!.name} ne contient que {money(acc!.balance)} : la dépense sera refusée.</p>}
        <div className="sm:col-span-2"><ErrorBox message={error} /></div>
        <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="secondary" onClick={onClose}>Annuler</Button><Button disabled={busy}>Enregistrer la dépense</Button></div>
      </form>
    </Modal>
  )
}

function ReceiptViewer({ expense, onClose }: { expense: Expense; onClose: () => void }) {
  const api = useApi()
  const { data: url, error } = useAsync(() => api.receiptUrl(expense.receiptPath!), [api, expense.receiptPath])
  const isPdf = url?.startsWith('data:application/pdf') || /\.pdf(\?|$)/i.test(url ?? '')
  return (
    <Modal open onClose={onClose} title={`Justificatif · ${expense.reference}`} wide>
      <ErrorBox message={error} />
      {!url ? <Spinner /> : isPdf ? <iframe src={url} title="Justificatif" className="h-[70vh] w-full rounded-xl border border-slate-200" />
        : <img src={url} alt={`Justificatif ${expense.description}`} className="mx-auto max-h-[70vh] rounded-xl border border-slate-200" />}
    </Modal>
  )
}

function ReasonModal({ title, intro, confirm, onClose, onConfirm }: { title: string; intro: string; confirm: string; onClose: () => void; onConfirm: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <Modal open onClose={onClose} title={title}>
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setError(null); try { await onConfirm(reason) } catch (err) { setError((err as Error).message) } }}>
        <p className="text-sm text-slate-600">{intro}</p>
        <Field label="Motif *"><Input required value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Retour</Button><Button variant="danger">{confirm}</Button></div>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Trésorerie
// ---------------------------------------------------------------------------
const accountTypeLabel: Record<string, string> = { cash: 'Caisse', orange_money: 'Orange Money', mtn_momo: 'MTN MoMo', wave: 'Wave', bank: 'Banque', other: 'Autre' }
const txLabel: Record<AccountTxKind, string> = {
  opening: "Solde d'ouverture", sale_receipt: 'Encaissement vente', sale_refund: 'Remboursement client', purchase_payment: 'Paiement fournisseur',
  supplier_refund: 'Remboursement fournisseur', expense: 'Dépense', expense_reversal: 'Annulation de dépense', transfer_in: 'Virement reçu',
  transfer_out: 'Virement émis', other_income: 'Autre revenu', adjustment: 'Régularisation',
}

function Treasury() {
  const api = useApi()
  const { can } = useAuth()
  const manage = can('finance.treasury.manage')
  const accounts = useAccounts()
  const [filter, setFilter] = useState('')
  const journal = useAsync(() => api.listAccountTransactions(filter || undefined), [api, filter])
  const [modal, setModal] = useState<null | 'transfer' | 'income' | 'count' | 'account'>(null)
  const [countAccount, setCountAccount] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const reload = () => { accounts.reload(); journal.reload() }
  const active = (accounts.data ?? []).filter((a) => a.isActive !== false)
  const inactive = (accounts.data ?? []).filter((a) => a.isActive === false)
  const total = active.reduce((a, x) => a + (x.balance ?? 0), 0)

  const deactivate = async (a: FinancialAccount) => {
    setError(null)
    try { await api.setAccountActive(a.id, false); reload() } catch (e) { setError((e as Error).message) }
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div><div className="text-xs font-medium text-slate-500">Trésorerie disponible</div><div className="tabular text-3xl font-semibold tracking-tight">{money(total)}</div></div>
        {manage && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setModal('transfer')}><ArrowLeftRight size={16} />Virement interne</Button>
            <Button variant="secondary" onClick={() => { setCountAccount(''); setModal('count') }}><Calculator size={16} />Comptage</Button>
            <Button variant="secondary" onClick={() => setModal('income')}><Plus size={16} />Autre revenu</Button>
            <Button variant="secondary" onClick={() => setModal('account')}><Wallet size={16} />Nouveau compte</Button>
          </div>
        )}
      </div>
      <ErrorBox message={accounts.error ?? error} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {active.map((a) => (
          <Card key={a.id} className={cx('p-4', filter === a.id && 'ring-2 ring-brand-500')}>
            <button className="w-full text-left" onClick={() => setFilter(filter === a.id ? '' : a.id)} title="Afficher le journal de ce compte">
              <div className="text-xs text-slate-500">{accountTypeLabel[a.accountType] ?? a.accountType}</div>
              <div className="truncate text-sm font-medium">{a.name}</div>
              <div className={cx('tabular mt-2 whitespace-nowrap text-lg font-semibold', (a.balance ?? 0) < 0 && 'text-red-600')}>{money(a.balance)}</div>
            </button>
            {manage && (
              <div className="mt-2 flex gap-3 text-xs">
                {a.accountType !== 'bank' && <button className="text-brand-700 hover:underline" onClick={() => { setCountAccount(a.id); setModal('count') }}>Compter</button>}
                {a.balance === 0 && <button className="text-slate-500 hover:text-red-600" onClick={() => deactivate(a)}>Désactiver</button>}
              </div>
            )}
          </Card>
        ))}
      </div>
      {inactive.length > 0 && <p className="mb-4 text-xs text-slate-500">Comptes désactivés : {inactive.map((a) => a.name).join(', ')}</p>}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4">
          <h2 className="text-sm font-semibold">Journal des mouvements</h2>
          <div className="w-56"><Select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Compte">
            <option value="">Tous les comptes</option>{(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select></div>
        </div>
        <ErrorBox message={journal.error} />
        {journal.loading && !journal.data ? <Spinner /> : !journal.data?.length ? <Empty>Aucun mouvement.</Empty> : (
          <Table head={['Date', 'Compte', 'Opération', 'Libellé', 'Montant']}>
            {journal.data.slice(0, 150).map((t) => (
              <tr key={t.id}>
                <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">{dateTime(t.occurredAt)}</td>
                <td className="whitespace-nowrap px-4 py-2.5">{t.accountName}</td>
                <td className="whitespace-nowrap px-4 py-2.5">{txLabel[t.kind] ?? t.kind}</td>
                <td className="px-4 py-2.5 text-slate-600">{t.description}{t.reference && <span className="ml-2 font-mono text-[11px] text-slate-400">{t.reference}</span>}</td>
                <td className={cx('tabular whitespace-nowrap px-4 py-2.5 text-right font-medium', t.amount > 0 ? 'text-emerald-700' : 'text-ink')}>{t.amount > 0 ? '+ ' : '− '}{money(Math.abs(t.amount))}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      {modal === 'transfer' && <TransferModal accounts={active} onClose={() => setModal(null)} onDone={() => { setModal(null); reload() }} />}
      {modal === 'income' && <IncomeModal accounts={active} onClose={() => setModal(null)} onDone={() => { setModal(null); reload() }} />}
      {modal === 'count' && <CountModal accounts={active} initial={countAccount} onClose={() => setModal(null)} onDone={() => { setModal(null); reload() }} />}
      {modal === 'account' && <AccountModal onClose={() => setModal(null)} onDone={() => { setModal(null); reload() }} />}
    </>
  )
}

function FormModal({ title, children, submit, label, onClose }: { title: string; children: React.ReactNode; submit: () => Promise<void>; label: string; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Modal open onClose={onClose} title={title}>
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setError(null); setBusy(true); try { await submit() } catch (err) { setError((err as Error).message) } finally { setBusy(false) } }}>
        {children}
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Annuler</Button><Button disabled={busy}>{label}</Button></div>
      </form>
    </Modal>
  )
}

const AccountSelect = ({ accounts, value, onChange, label }: { accounts: FinancialAccount[]; value: string; onChange: (v: string) => void; label: string }) => (
  <Field label={label}><Select required value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">Choisir…</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name} · {money(a.balance)}</option>)}</Select></Field>
)

function TransferModal({ accounts, onClose, onDone }: { accounts: FinancialAccount[]; onClose: () => void; onDone: () => void }) {
  const api = useApi()
  const [from, setFrom] = useState(accounts.find((a) => a.accountType === 'cash')?.id ?? '')
  const [to, setTo] = useState(accounts.find((a) => a.accountType === 'bank')?.id ?? '')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('Versement banque')
  return (
    <FormModal title="Virement interne" label="Valider le virement" onClose={onClose} submit={async () => { await api.transferFunds(from, to, Number(amount), note); onDone() }}>
      <p className="text-sm text-slate-600">Déplacement d'argent entre deux comptes : ce n'est ni un revenu, ni une dépense.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <AccountSelect accounts={accounts} value={from} onChange={setFrom} label="Depuis *" />
        <AccountSelect accounts={accounts.filter((a) => a.id !== from)} value={to} onChange={setTo} label="Vers *" />
        <Field label="Montant (FCFA) *"><Input required type="number" inputMode="numeric" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </FormModal>
  )
}

function IncomeModal({ accounts, onClose, onDone }: { accounts: FinancialAccount[]; onClose: () => void; onDone: () => void }) {
  const api = useApi()
  const [f, setF] = useState({ label: '', amount: '', accountId: accounts.find((a) => a.accountType === 'cash')?.id ?? '', date: today() })
  return (
    <FormModal title="Autre revenu" label="Enregistrer" onClose={onClose}
      submit={async () => { await api.recordOtherIncome(f.label, Number(f.amount), f.accountId, f.date === today() ? new Date().toISOString() : `${f.date}T12:00:00`); onDone() }}>
      <p className="text-sm text-slate-600">Revenu hors vente de produits (prestation, réparation, configuration…). Il n'entre pas dans le chiffre d'affaires.</p>
      <Field label="Libellé *"><Input required value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="Ex. Transfert de données" /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Montant (FCFA) *"><Input required type="number" inputMode="numeric" min={1} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Date *"><Input required type="date" max={today()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
      </div>
      <AccountSelect accounts={accounts} value={f.accountId} onChange={(v) => setF({ ...f, accountId: v })} label="Encaissé sur *" />
    </FormModal>
  )
}

function CountModal({ accounts, initial, onClose, onDone }: { accounts: FinancialAccount[]; initial: string; onClose: () => void; onDone: () => void }) {
  const api = useApi()
  const [accountId, setAccountId] = useState(initial || accounts.find((a) => a.accountType === 'cash')?.id || '')
  const [counted, setCounted] = useState('')
  const [reason, setReason] = useState('')
  const acc = accounts.find((a) => a.id === accountId)
  const diff = counted === '' || !acc ? null : Number(counted) - (acc.balance ?? 0)
  return (
    <FormModal title="Comptage et régularisation" label="Enregistrer l'écart" onClose={onClose}
      submit={async () => { await api.adjustAccountBalance(accountId, Number(counted), reason); onDone() }}>
      <p className="text-sm text-slate-600">Comptez l'argent réellement présent (caisse) ou relevez le solde affiché (Orange Money, Wave…). L'écart éventuel est enregistré avec son motif et tracé.</p>
      <AccountSelect accounts={accounts} value={accountId} onChange={setAccountId} label="Compte *" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Solde théorique"><Input disabled value={money(acc?.balance)} /></Field>
        <Field label="Montant constaté (FCFA) *"><Input required type="number" inputMode="numeric" min={0} value={counted} onChange={(e) => setCounted(e.target.value)} /></Field>
      </div>
      {diff != null && (
        <p className={cx('rounded-xl px-3 py-2 text-sm', diff === 0 ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900')}>
          {diff === 0 ? 'Aucun écart : rien à régulariser.' : `Écart : ${diff > 0 ? '+' : '−'} ${money(Math.abs(diff))} (${diff > 0 ? 'excédent' : 'manquant'})`}
        </p>
      )}
      <Field label="Motif *"><Input required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. Comptage de fin de journée" /></Field>
    </FormModal>
  )
}

function AccountModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const api = useApi()
  const [f, setF] = useState({ name: '', type: 'other' as AccountType, opening: '' })
  return (
    <FormModal title="Nouveau compte" label="Créer le compte" onClose={onClose} submit={async () => { await api.createAccount(f.name, f.type, Number(f.opening) || 0); onDone() }}>
      <Field label="Nom *"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ex. Moov Money, Banque 2…" /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Type *"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as AccountType })}>
          {Object.entries(accountTypeLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Solde d'ouverture (FCFA)"><Input type="number" inputMode="numeric" min={0} value={f.opening} onChange={(e) => setF({ ...f, opening: e.target.value })} /></Field>
      </div>
    </FormModal>
  )
}

// ---------------------------------------------------------------------------
// Créances clients
// ---------------------------------------------------------------------------
const AGING_LABEL: Record<string, string> = { '0-30': 'Moins de 30 jours', '31-60': '31 à 60 jours', '61-90': '61 à 90 jours', '90+': 'Plus de 90 jours' }

function Receivables() {
  const api = useApi()
  const { data, error, loading, reload } = useAsync(() => api.listReceivables(), [api])
  const [sale, setSale] = useState<string | null>(null)
  const [onlyLate, setOnlyLate] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const rows = (data ?? []).filter((r) => !onlyLate || r.overdue)
  const total = (data ?? []).reduce((a, r) => a + r.balanceDue, 0)
  const late = (data ?? []).filter((r) => r.overdue).reduce((a, r) => a + r.balanceDue, 0)
  const buckets = (['0-30', '31-60', '61-90', '90+'] as const).map((b) => {
    const xs = (data ?? []).filter((r) => b === '0-30' ? r.daysOld <= 30 : b === '31-60' ? r.daysOld > 30 && r.daysOld <= 60 : b === '61-90' ? r.daysOld > 60 && r.daysOld <= 90 : r.daysOld > 90)
    return { b, amount: xs.reduce((a, r) => a + r.balanceDue, 0), count: xs.length }
  })

  const remind = (r: Receivable) => {
    setErr(null)
    const msg = `Bonjour ${r.customerName ?? ''}, IDEBA TECH vous remercie pour votre achat du ${date(r.soldAt)} (${r.reference}). ` +
      `Pour rappel, il reste ${money(r.balanceDue)} à régler${r.overdue ? '' : ` avant le ${date(r.dueDate)}`}. ` +
      'Vous pouvez payer en boutique, par Wave ou Orange Money. Merci et à bientôt !'
    // Ouverture immédiate (sinon bloquée par le navigateur sur mobile), puis traçabilité du rappel
    window.open(waLink(r.customerPhone!, msg), '_blank', 'noopener,noreferrer')
    api.logFollowup(r.customerId!, 'debt', 'whatsapp', null, msg).then(reload)
      .catch((e: Error) => setErr(`Message ouvert, mais le rappel n'a pas été enregistré : ${e.message}`))
  }

  return (
    <>
      <div className="mb-3"><div className="text-xs font-medium text-slate-500">Total à recevoir</div>
        <div className="tabular text-3xl font-semibold tracking-tight">{money(total)}</div>
        <div className={cx('text-xs', late ? 'text-amber-700' : 'text-slate-400')}>{late ? `dont ${money(late)} en retard` : 'Aucun retard'}</div></div>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {buckets.map((x) => <StatTile key={x.b} label={AGING_LABEL[x.b]} value={money(x.amount)} hint={`${x.count} vente${x.count > 1 ? 's' : ''}`} tone={x.b === '90+' && x.amount ? 'bad' : undefined} />)}
      </div>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4">
          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={onlyLate} onChange={(e) => setOnlyLate(e.target.checked)} className="h-4 w-4 accent-brand-600" />Échéance dépassée uniquement</label>
          <Button variant="secondary" onClick={() => downloadCsv('creances-clients.csv', [['Client', 'Téléphone', 'Vente', 'Date', 'Échéance', 'Ancienneté (j)', 'Total', 'Payé', 'Reste dû'],
            ...rows.map((r) => [r.customerName, r.customerPhone, r.reference, r.soldAt.slice(0, 10), r.dueDate, r.daysOld, r.total, r.amountPaid, r.balanceDue])])}>Exporter</Button>
        </div>
        <ErrorBox message={error ?? err} />
        {loading && !data ? <Spinner /> : !rows.length ? <Empty>Aucune créance client.</Empty> : (
          <Table head={['Client', 'Vente', 'Échéance', 'Reste dû', 'Dernier rappel', '']}>
            {rows.map((r) => (
              <tr key={r.saleId}>
                <td className="px-4 py-3"><span className="font-medium">{r.customerName ?? 'Client non identifié'}</span>{r.customerPhone && <a href={`tel:${r.customerPhone}`} className="block text-xs text-brand-700">{r.customerPhone}</a>}</td>
                <td className="whitespace-nowrap px-4 py-3"><button className="font-mono text-xs text-brand-700 hover:underline" onClick={() => setSale(r.saleId)}>{r.reference}</button>
                  <span className="block text-xs text-slate-500">{date(r.soldAt)} · il y a {r.daysOld} j</span></td>
                <td className="whitespace-nowrap px-4 py-3">{r.overdue ? <Badge tone="red">En retard · {date(r.dueDate)}</Badge> : <span className="text-slate-600">{date(r.dueDate)}</span>}
                  {!r.dueDateSet && <span className="block text-[11px] text-slate-400">par défaut : 30 jours</span>}</td>
                <td className="tabular whitespace-nowrap px-4 py-3 font-semibold text-amber-700">{money(r.balanceDue)}<span className="block text-xs font-normal text-slate-500">sur {money(r.total)}</span></td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-500">{r.lastReminderAt ? date(r.lastReminderAt) : '—'}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right">
                  <div className="flex justify-end gap-2">
                    {r.customerPhone && <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => remind(r)}><MessageCircle size={14} />Rappeler</Button>}
                    <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setSale(r.saleId)}>Encaisser</Button>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {sale && <ReceiptModal saleId={sale} onClose={() => setSale(null)} onChanged={reload} />}
    </>
  )
}

// ---------------------------------------------------------------------------
// Dettes fournisseurs
// ---------------------------------------------------------------------------
function Payables() {
  const api = useApi()
  const { can } = useAuth()
  const { data, error, loading, reload } = useAsync(() => api.listPurchases(), [api])
  const [open, setOpen] = useState<string | null>(null)
  const rows = (data ?? []).filter((p) => p.status !== 'cancelled' && p.balanceDue > 0).sort((a, b) => (a.orderedAt ?? '').localeCompare(b.orderedAt ?? ''))
  const bySupplier = [...rows.reduce((m, p) => m.set(p.supplierName, (m.get(p.supplierName) ?? 0) + p.balanceDue), new Map<string, number>())]
    .map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)
  if (!can('purchases.view')) return <Empty>Accès aux achats non autorisé.</Empty>
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <div className="border-b border-slate-100 p-4"><h2 className="text-sm font-semibold">Commandes à payer</h2><p className="text-xs text-slate-500">De la plus ancienne à la plus récente</p></div>
        <ErrorBox message={error} />
        {loading && !data ? <Spinner /> : !rows.length ? <Empty>Aucune dette fournisseur.</Empty> : (
          <Table head={['Fournisseur', 'Commande', 'Total', 'Payé', 'Reste dû']}>
            {rows.map((p) => (
              <tr key={p.id} className="cursor-pointer hover:bg-slate-50/70" onClick={() => setOpen(p.id)}>
                <td className="px-4 py-3 font-medium">{p.supplierName}</td>
                <td className="whitespace-nowrap px-4 py-3"><span className="font-mono text-xs">{p.reference}</span><span className="block text-xs text-slate-500">{p.orderedAt ? date(p.orderedAt) : ''}</span></td>
                <td className="tabular whitespace-nowrap px-4 py-3">{money(p.total)}</td>
                <td className="tabular whitespace-nowrap px-4 py-3 text-slate-600">{money(p.amountPaid)}</td>
                <td className="tabular whitespace-nowrap px-4 py-3 font-semibold text-amber-700">{money(p.balanceDue)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <ChartCard title="Par fournisseur" subtitle={`Total : ${money(rows.reduce((a, p) => a + p.balanceDue, 0))}`}>
        <HBars rows={bySupplier} empty="Aucune dette" />
      </ChartCard>
      {open && <PurchaseModal id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </div>
  )
}
