import { AlertTriangle } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, cx, ErrorBox, Input, PageHeader, Spinner, StatTile } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { money, moneyShort, num, paymentLabel } from '../lib/format'
import { useAsync } from '../lib/useAsync'

type Period = 'today' | 'week' | 'month' | 'year' | 'custom'
const PERIODS: [Period, string][] = [['today', "Aujourd'hui"], ['week', 'Cette semaine'], ['month', 'Ce mois'], ['year', 'Cette année'], ['custom', 'Personnalisée']]

function range(p: Period, from: string, to: string): [Date, Date] {
  const now = new Date(); const start = new Date(now); start.setHours(0, 0, 0, 0)
  const end = new Date(start); end.setDate(end.getDate() + 1)
  if (p === 'week') start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  if (p === 'month') start.setDate(1)
  if (p === 'year') start.setMonth(0, 1)
  if (p === 'custom') { const e = new Date(to); e.setDate(e.getDate() + 1); return [new Date(from), e] }
  return [start, end]
}

const axis = { fontSize: 11, fill: 'var(--text-secondary)' }

function ChartTooltip({ active, payload, label, fmt }: { active?: boolean; payload?: { value: number; name: string }[]; label?: string; fmt: (l: string) => string }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 text-slate-500">{fmt(String(label))}</div>
      {payload.map((p) => <div key={p.name} className="tabular font-semibold text-ink">{money(p.value)}</div>)}
    </div>
  )
}

function ChartCard({ title, subtitle, children, className }: { title: string; subtitle?: string; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cx('viz-root p-5', className)}>
      <div className="mb-4"><h2 className="text-sm font-semibold">{title}</h2>{subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}</div>
      {children}
    </Card>
  )
}

/** Barres horizontales simples (catégories, moyens de paiement) : un seul ton, libellés directs. */
function HBars({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  if (!rows.length) return <p className="py-8 text-center text-sm text-slate-400">Aucune donnée sur la période</p>
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label} className="group" title={`${r.label} : ${money(r.value)}`}>
          <div className="mb-1 flex justify-between text-xs"><span className="text-slate-700">{r.label}</span><span className="tabular font-medium text-ink">{money(r.value)}</span></div>
          <div className="h-2 rounded-full bg-slate-100">
            <div className="h-2 rounded-r-[4px] rounded-l-full transition-[filter] group-hover:brightness-90" style={{ width: `${(r.value / max) * 100}%`, background: 'var(--series-1)' }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

export default function Dashboard() {
  const api = useApi()
  const { session, can } = useAuth()
  const fin = can('finance.view')
  const [period, setPeriod] = useState<Period>('month')
  const today = new Date().toISOString().slice(0, 10)
  const [from, setFrom] = useState(today.slice(0, 8) + '01')
  const [to, setTo] = useState(today)
  const [start, end] = useMemo(() => range(period, from, to), [period, from, to])

  const { data, error, loading } = useAsync(() => api.dashboard(start, end), [api, start.getTime(), end.getTime()])
  const year = useAsync(() => { const s = new Date(); s.setMonth(s.getMonth() - 11, 1); s.setHours(0, 0, 0, 0); const e = new Date(); e.setDate(e.getDate() + 1); return api.dashboard(s, e) }, [api])

  // Série journalière continue : les jours sans vente valent 0 (pas de trou dans la courbe)
  const daily = useMemo(() => {
    const byDay = new Map((data?.daily ?? []).map((d) => [d.day, d]))
    const out: { day: string; revenue: number; margin: number | null }[] = []
    const last = new Date(Math.min(end.getTime(), Date.now()))
    for (const d = new Date(start); d < last; d.setDate(d.getDate() + 1)) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const x = byDay.get(key)
      out.push({ day: key, revenue: x?.revenue ?? 0, margin: x ? x.margin : fin ? 0 : null })
    }
    return out
  }, [data, start, end, fin])

  const monthly = useMemo(() => {
    const m = new Map<string, number>()
    for (const d of year.data?.daily ?? []) m.set(d.day.slice(0, 7), (m.get(d.day.slice(0, 7)) ?? 0) + d.revenue)
    return [...m].map(([month, revenue]) => ({ month, revenue }))
  }, [year.data])

  const dayFmt = (d: string) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
  const monthFmt = (m: string) => new Date(m + '-01').toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' })

  return (
    <>
      <PageHeader title={`Bonjour, ${session?.fullName.split(' ')[0]}`} subtitle={`${session?.storeName} · ${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}`} />

      {/* Filtre de période */}
      <div className="no-print mb-6 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-xl border border-slate-200 bg-white p-1">
          {PERIODS.map(([p, l]) => (
            <button key={p} onClick={() => setPeriod(p)} className={cx('rounded-lg px-3 py-1.5 text-sm transition', period === p ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
          ))}
        </div>
        {period === 'custom' && (
          <div className="flex items-center gap-2">
            <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="w-auto py-1.5" aria-label="Du" />
            <span className="text-slate-400">→</span>
            <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="w-auto py-1.5" aria-label="Au" />
          </div>
        )}
      </div>

      <ErrorBox message={error} />
      {loading && !data ? <Spinner /> : data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Chiffre d'affaires" value={money(data.revenue)} hint={`${num(data.salesCount)} vente${data.salesCount > 1 ? 's' : ''}`} />
            {fin && <StatTile label="Marge brute" value={money(data.grossMargin)} hint={data.revenue ? `${Math.round(((data.grossMargin ?? 0) / data.revenue) * 100)} % du CA` : undefined} />}
            {fin && <StatTile label="Encaissé sur la période" value={money(data.collected)} hint="Date d'encaissement" />}
            {fin && <StatTile label="Dépenses" value={money(data.expenses)} hint="Hors approvisionnement" />}
            {fin && <StatTile label="Trésorerie disponible" value={money(data.cashAvailable)} hint="Tous comptes confondus" />}
            {fin && <StatTile label="Valeur du stock" value={money(data.stockValue)} hint="Au coût d'achat réel" />}
            {fin && <StatTile label="Créances clients" value={money(data.receivables)} tone={data.receivables ? 'warn' : undefined} hint="Reste à recevoir" />}
            {fin && <StatTile label="Dettes fournisseurs" value={money(data.payables)} />}
            <StatTile label="Produits disponibles" value={num(data.availableProducts)} hint="Références en stock" />
            <StatTile label="Stock faible / rupture" value={`${data.lowStock} / ${data.outOfStock}`} tone={data.outOfStock ? 'bad' : data.lowStock ? 'warn' : undefined} />
          </div>

          {(data.lowStock > 0 || data.outOfStock > 0) && (
            <Link to="/produits?stock=alert" className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 hover:bg-amber-100">
              <AlertTriangle size={16} /> {data.lowStock + data.outOfStock} référence(s) à réapprovisionner — voir la liste
            </Link>
          )}

          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            <ChartCard title="Évolution du chiffre d'affaires" subtitle="Par jour, date de vente" className="lg:col-span-2">
              <div className="h-64">
                <ResponsiveContainer>
                  <AreaChart data={daily} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                    <defs><linearGradient id="ca" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--series-1)" stopOpacity={0.18} /><stop offset="1" stopColor="var(--series-1)" stopOpacity={0} /></linearGradient></defs>
                    <CartesianGrid vertical={false} stroke="var(--grid)" />
                    <XAxis dataKey="day" tickFormatter={dayFmt} tick={axis} axisLine={false} tickLine={false} minTickGap={24} />
                    <YAxis tickFormatter={moneyShort} tick={axis} axisLine={false} tickLine={false} width={56} />
                    <Tooltip content={<ChartTooltip fmt={dayFmt} />} cursor={{ stroke: 'var(--text-secondary)', strokeDasharray: '3 3' }} />
                    <Area type="monotone" dataKey="revenue" name="CA" stroke="var(--series-1)" strokeWidth={2} fill="url(#ca)" animationDuration={500} activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
            <ChartCard title="Ventes par catégorie" subtitle="Chiffre d'affaires">
              <HBars rows={data.byCategory.slice(0, 7).map((c) => ({ label: c.category, value: c.revenue }))} />
            </ChartCard>

            {fin && (
              <ChartCard title="Évolution de la marge brute" subtitle="Par jour — CA moins coût réel des produits vendus" className="lg:col-span-2">
                <div className="h-56">
                  <ResponsiveContainer>
                    <AreaChart data={daily} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="var(--grid)" />
                      <XAxis dataKey="day" tickFormatter={dayFmt} tick={axis} axisLine={false} tickLine={false} minTickGap={24} />
                      <YAxis tickFormatter={moneyShort} tick={axis} axisLine={false} tickLine={false} width={56} />
                      <Tooltip content={<ChartTooltip fmt={dayFmt} />} cursor={{ stroke: 'var(--text-secondary)', strokeDasharray: '3 3' }} />
                      <Area type="monotone" dataKey="margin" name="Marge" stroke="var(--series-3)" strokeWidth={2} fill="none" animationDuration={500} activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>
            )}
            <ChartCard title="Moyens de paiement" subtitle="Montants encaissés sur la période">
              <HBars rows={data.byPaymentMethod.filter((p) => p.amount > 0).map((p) => ({ label: paymentLabel[p.method], value: p.amount }))} />
            </ChartCard>

            <ChartCard title="Comparaison mensuelle" subtitle="Chiffre d'affaires des 12 derniers mois" className="lg:col-span-3">
              <div className="h-56">
                <ResponsiveContainer>
                  <BarChart data={monthly} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="30%">
                    <CartesianGrid vertical={false} stroke="var(--grid)" />
                    <XAxis dataKey="month" tickFormatter={monthFmt} tick={axis} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={moneyShort} tick={axis} axisLine={false} tickLine={false} width={56} />
                    <Tooltip content={<ChartTooltip fmt={monthFmt} />} cursor={{ fill: 'rgba(15,23,42,0.04)' }} />
                    <Bar dataKey="revenue" name="CA" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={40} animationDuration={500} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>
          {!fin && <p className="mt-6 text-xs text-slate-400">Les indicateurs financiers (marges, trésorerie, valeur du stock) sont réservés aux profils autorisés.</p>}
        </>
      )}
    </>
  )
}
