import { Download, Printer } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { axis, ChartCard, ChartTooltip, HBars } from '../components/charts'
import { Button, Card, cx, Empty, ErrorBox, PageHeader, Spinner, StatTile, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { ticketTypeLabel } from '../lib/care'
import { channelLabel, conditionLabel, date, money, moneyShort, num } from '../lib/format'
import type { SalesChannel, SalesReport, ServiceReport, StockReportRow, TicketType } from '../lib/types'
import { useAsync } from '../lib/useAsync'
import { downloadCsv } from './Products'

type Tab = 'ventes' | 'stock' | 'sav'
type Period = 'month' | 'last_month' | 'quarter' | 'year'
const PERIODS: [Period, string][] = [['month', 'Ce mois'], ['last_month', 'Mois dernier'], ['quarter', '3 derniers mois'], ['year', 'Cette année']]
function periodRange(p: Period): [Date, Date] {
  const n = new Date(); const tomorrow = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1)
  if (p === 'last_month') return [new Date(n.getFullYear(), n.getMonth() - 1, 1), new Date(n.getFullYear(), n.getMonth(), 1)]
  if (p === 'quarter') return [new Date(n.getFullYear(), n.getMonth() - 2, 1), tomorrow]
  if (p === 'year') return [new Date(n.getFullYear(), 0, 1), tomorrow]
  return [new Date(n.getFullYear(), n.getMonth(), 1), tomorrow]
}
const dayFmt = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
const chan = (c: string) => (c === 'website' ? 'idebatech.com' : channelLabel[c as SalesChannel] ?? c)
const DORMANT_DAYS = 60
const daysSince = (iso: string | null, now: number) => (iso ? Math.floor((now - new Date(iso).getTime()) / 86_400_000) : null)

export default function Reports() {
  const { can } = useAuth()
  const tabs = ([['ventes', 'Ventes'], ['stock', 'Stock'], ['sav', 'SAV']] as [Tab, string][])
    .filter(([t]) => t !== 'sav' || can('service.view'))
  const [tab, setTab] = useState<Tab>('ventes')
  const [period, setPeriod] = useState<Period>('month')
  const [from, to] = useMemo(() => periodRange(period), [period])
  const periodLabel = `du ${date(from.toISOString())} au ${date(new Date(to.getTime() - 1).toISOString())}`

  return (
    <>
      <PageHeader title="Rapports" subtitle={tab === 'stock' ? 'Valorisation, rotation et stock dormant à date.' : `Période ${periodLabel}.`}
        actions={<Button variant="secondary" onClick={() => window.print()}><Printer size={16} />Imprimer / PDF</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <div className="inline-flex gap-1 rounded-xl border border-slate-200 bg-white p-1">
          {tabs.map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={cx('rounded-lg px-3 py-1.5 text-sm', tab === k ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
          ))}
        </div>
        {tab !== 'stock' && (
          <div className="inline-flex gap-1 rounded-xl border border-slate-200 bg-white p-1">
            {PERIODS.map(([p, l]) => (
              <button key={p} onClick={() => setPeriod(p)} className={cx('rounded-lg px-3 py-1.5 text-sm', period === p ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
            ))}
          </div>
        )}
      </div>
      {tab === 'ventes' && <SalesTab from={from} to={to} period={period} />}
      {tab === 'stock' && <StockTab />}
      {tab === 'sav' && <ServiceTab from={from} to={to} />}
    </>
  )
}

function SalesTab({ from, to, period }: { from: Date; to: Date; period: Period }) {
  const api = useApi()
  const { can } = useAuth()
  const { data, error, loading } = useAsync<SalesReport>(() => api.salesReport(from, to), [api, from.getTime(), to.getTime()])
  const [all, setAll] = useState(false)
  if (error) return <ErrorBox message={error} />
  if (loading || !data) return <Spinner />
  const t = data.totals
  const fin = t.margin != null
  const pct = (m: number | null, r: number) => (m == null || !r ? '—' : `${(Math.round((m / r) * 1000) / 10).toLocaleString('fr-FR')} %`)
  const exportCsv = () => downloadCsv(`rapport-ventes-${period}.csv`, [
    ['Rubrique', 'Libellé', 'Ventes', 'Articles', "Chiffre d'affaires", ...(fin ? ['Marge'] : [])],
    ...data.byDay.map((d) => ['Jour', d.day, d.salesCount, '', d.revenue, ...(fin ? [d.margin] : [])]),
    ...data.byProduct.map((d) => ['Produit', d.label, '', d.units ?? '', d.revenue, ...(fin ? [d.margin] : [])]),
    ...data.byCategory.map((d) => ['Catégorie', d.label, '', d.units ?? '', d.revenue, ...(fin ? [d.margin] : [])]),
    ...data.bySeller.map((d) => ['Vendeur', d.label, d.salesCount ?? '', '', d.revenue, ...(fin ? [d.margin] : [])]),
    ...data.byChannel.map((d) => ['Canal', chan(d.channel), d.salesCount ?? '', '', d.revenue, ...(fin ? [d.margin] : [])]),
  ])
  const products = all ? data.byProduct : data.byProduct.slice(0, 15)

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="Chiffre d'affaires" value={money(t.revenue)} hint={`${num(t.salesCount)} vente(s) · ${t.cancelledCount} annulée(s)`} />
        <StatTile label="Panier moyen" value={money(t.salesCount ? Math.round(t.revenue / t.salesCount) : 0)} hint={`${num(t.units)} article(s) vendus`} />
        <StatTile label="Encaissé" value={money(t.collected)} hint={t.revenue - t.collected > 0 ? `${money(t.revenue - t.collected)} restant dû` : 'Tout est réglé'} />
        <StatTile label="Remises accordées" value={money(t.discounts)} hint={`Livraisons facturées ${money(t.deliveryFees)}`} />
        {fin ? <StatTile label="Marge brute" value={money(t.margin!)} hint={`Taux ${pct(t.margin, t.revenue - t.deliveryFees)}`} />
             : <StatTile label="Marge brute" value="—" hint="Réservée aux profils financiers" />}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard title="Chiffre d'affaires par jour" subtitle="Ventes confirmées, date de vente" className="lg:col-span-2"
          actions={can('reports.export') && <Button variant="secondary" className="px-2.5 py-1.5 text-xs print:hidden" onClick={exportCsv}><Download size={14} />CSV (Excel)</Button>}>
          {!data.byDay.length ? <Empty>Aucune vente sur la période.</Empty> : (
            <div className="h-60">
              <ResponsiveContainer>
                <BarChart data={data.byDay} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="25%">
                  <CartesianGrid vertical={false} stroke="var(--grid)" />
                  <XAxis dataKey="day" tickFormatter={dayFmt} tick={axis} axisLine={false} tickLine={false} minTickGap={16} />
                  <YAxis tickFormatter={moneyShort} tick={axis} axisLine={false} tickLine={false} width={56} />
                  <Tooltip content={<ChartTooltip fmt={dayFmt} />} cursor={{ fill: 'rgba(15,23,42,0.04)' }} />
                  <Bar dataKey="revenue" name="CA" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={28} animationDuration={400} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
        <ChartCard title="Par catégorie" subtitle="Chiffre d'affaires des articles">
          <HBars rows={data.byCategory.slice(0, 8).map((c) => ({ label: c.label, value: c.revenue, note: fin ? `marge ${pct(c.margin, c.revenue)}` : `${c.units} u.` }))} />
        </ChartCard>
        <ChartCard title="Par vendeur" subtitle="Chiffre d'affaires encaissé ou à crédit">
          <HBars rows={data.bySeller.map((c) => ({ label: c.label, value: c.revenue, note: `${c.salesCount} vente(s)` }))} />
        </ChartCard>
        <ChartCard title="Par canal" subtitle="Boutique, WhatsApp, site…">
          <HBars rows={data.byChannel.map((c) => ({ label: chan(c.channel), value: c.revenue, note: `${c.salesCount} vente(s)` }))} />
        </ChartCard>
        <ChartCard title="Lecture rapide" subtitle="Points d'attention de la période">
          <ul className="space-y-2 text-sm text-slate-700">
            {data.byProduct[0] && <li>Meilleure vente : <b>{data.byProduct[0].label}</b> ({money(data.byProduct[0].revenue)})</li>}
            {data.byCategory[0] && <li>Première catégorie : <b>{data.byCategory[0].label}</b> ({Math.round((data.byCategory[0].revenue / Math.max(1, t.revenue - t.deliveryFees)) * 100)} % du CA articles)</li>}
            {t.discounts > 0 && <li>Remises : {money(t.discounts)} ({(Math.round((t.discounts / Math.max(1, t.revenue + t.discounts)) * 1000) / 10).toLocaleString('fr-FR')} % du CA brut)</li>}
            {fin && data.byProduct.some((p) => (p.margin ?? 0) < 0) && <li className="text-red-700">{data.byProduct.filter((p) => (p.margin ?? 0) < 0).length} article(s) vendu(s) à perte</li>}
            {t.cancelledCount > 0 && <li>{t.cancelledCount} vente(s) annulée(s) sur la période</li>}
          </ul>
        </ChartCard>
      </div>

      <Card>
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold">Ventes par article</h2>
          {data.byProduct.length > 15 && <button className="text-sm text-brand-700 hover:underline print:hidden" onClick={() => setAll(!all)}>{all ? 'Top 15' : `Tout afficher (${data.byProduct.length})`}</button>}
        </div>
        {!products.length ? <Empty>Aucune vente.</Empty> : (
          <Table head={['Article', 'Catégorie', 'Quantité', "Chiffre d'affaires", ...(fin ? ['Marge', 'Taux'] : [])]}>
            {products.map((p) => (
              <tr key={p.variantId}>
                <td className="px-4 py-2.5">{p.label}</td>
                <td className="px-4 py-2.5 text-slate-500">{p.categoryName}</td>
                <td className="tabular px-4 py-2.5">{p.units}</td>
                <td className="tabular whitespace-nowrap px-4 py-2.5 font-medium">{money(p.revenue)}</td>
                {fin && <td className={cx('tabular whitespace-nowrap px-4 py-2.5', (p.margin ?? 0) < 0 && 'text-red-700')}>{money(p.margin!)}</td>}
                {fin && <td className="tabular px-4 py-2.5 text-slate-500">{pct(p.margin, p.revenue)}</td>}
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  )
}

type StockFilter = 'all' | 'dormant' | 'out'
function StockTab() {
  const api = useApi()
  const { can } = useAuth()
  const { data, error, loading } = useAsync<StockReportRow[]>(() => api.stockReport(), [api])
  const [filter, setFilter] = useState<StockFilter>('all')
  const [now] = useState(() => Date.now())
  if (error) return <ErrorBox message={error} />
  if (loading || !data) return <Spinner />
  const cost = data.some((r) => r.costValue != null)
  const isDormant = (r: StockReportRow) => r.onHand > 0 && (daysSince(r.lastSaleAt, now) ?? Infinity) >= DORMANT_DAYS && (daysSince(r.oldestUnitAt, now) ?? 0) >= DORMANT_DAYS
  const dormant = data.filter(isDormant)
  const rows = data.filter((r) => (filter === 'all' ? r.onHand > 0 : filter === 'dormant' ? isDormant(r) : r.onHand - r.reserved <= 0))
  const sum = (f: (r: StockReportRow) => number) => data.reduce((a, r) => a + f(r), 0)
  const exportCsv = () => downloadCsv('rapport-stock.csv', [
    ['SKU', 'Article', 'Catégorie', 'État', 'En stock', 'Réservé', 'Valeur de vente', ...(cost ? ['Valeur au coût'] : []), 'Vendu 90 j', 'Dernière vente', 'Plus ancienne unité (jours)'],
    ...data.map((r) => [r.sku, r.label, r.categoryName, conditionLabel[r.condition], r.onHand, r.reserved, r.retailValue, ...(cost ? [r.costValue] : []),
      r.sold90d, r.lastSaleAt ? r.lastSaleAt.slice(0, 10) : '', daysSince(r.oldestUnitAt, now) ?? '']),
  ])

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cost ? <StatTile label="Valeur au coût d'achat" value={money(sum((r) => r.costValue ?? 0))} hint="Coût moyen pondéré, frais inclus" />
              : <StatTile label="Valeur au coût" value="—" hint="Réservée aux profils autorisés" />}
        <StatTile label="Valeur au prix de vente" value={money(sum((r) => r.retailValue))} hint={cost ? `Marge potentielle ${money(sum((r) => r.retailValue - (r.costValue ?? 0)))}` : undefined} />
        <StatTile label="Unités en stock" value={num(sum((r) => r.onHand))} hint={`${data.filter((r) => r.onHand > 0).length} référence(s) · ${num(sum((r) => r.reserved))} réservée(s)`} />
        <StatTile label={`Stock dormant (${DORMANT_DAYS} j+)`} value={String(dormant.length)} tone={dormant.length ? 'warn' : undefined}
          hint={dormant.length ? `${money(dormant.reduce((a, r) => a + (cost ? r.costValue ?? 0 : r.retailValue), 0))} immobilisés` : 'Aucune référence'} />
      </div>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4">
          <div className="inline-flex gap-1 rounded-xl border border-slate-200 bg-white p-1 print:hidden">
            {([['all', 'En stock'], ['dormant', 'Dormant'], ['out', 'Rupture']] as [StockFilter, string][]).map(([k, l]) => (
              <button key={k} onClick={() => setFilter(k)} className={cx('rounded-lg px-3 py-1 text-sm', filter === k ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
            ))}
          </div>
          {can('reports.export') && <Button variant="secondary" className="px-2.5 py-1.5 text-xs print:hidden" onClick={exportCsv}><Download size={14} />CSV (Excel)</Button>}
        </div>
        {!rows.length ? <Empty>Aucune référence.</Empty> : (
          <Table head={['Article', 'Catégorie', 'Stock', 'Réservé', ...(cost ? ['Valeur coût'] : []), 'Valeur vente', 'Vendu 90 j', 'Dernière vente', 'Ancienneté']}>
            {rows.map((r) => {
              const age = daysSince(r.oldestUnitAt, now)
              return (
                <tr key={r.variantId}>
                  <td className="px-4 py-2.5">{r.label}<div className="font-mono text-[11px] text-slate-400">{r.sku} · {conditionLabel[r.condition]}</div></td>
                  <td className="px-4 py-2.5 text-slate-500">{r.categoryName}</td>
                  <td className="tabular px-4 py-2.5 font-medium">{r.onHand}</td>
                  <td className="tabular px-4 py-2.5 text-slate-500">{r.reserved || '—'}</td>
                  {cost && <td className="tabular whitespace-nowrap px-4 py-2.5">{money(r.costValue ?? 0)}</td>}
                  <td className="tabular whitespace-nowrap px-4 py-2.5">{money(r.retailValue)}</td>
                  <td className="tabular px-4 py-2.5">{r.sold90d}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">{r.lastSaleAt ? date(r.lastSaleAt) : 'Jamais'}</td>
                  <td className={cx('tabular whitespace-nowrap px-4 py-2.5', isDormant(r) ? 'font-medium text-amber-700' : 'text-slate-500')}>{age != null && r.onHand > 0 ? `${age} j` : '—'}</td>
                </tr>
              )
            })}
          </Table>
        )}
      </Card>
    </div>
  )
}

function ServiceTab({ from, to }: { from: Date; to: Date }) {
  const api = useApi()
  const { data, error, loading } = useAsync<ServiceReport>(() => api.serviceReport(from, to), [api, from.getTime(), to.getTime()])
  if (error) return <ErrorBox message={error} />
  if (loading || !data) return <Spinner />
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Dossiers ouverts" value={String(data.opened)} hint={`${data.openedUnderWarranty} sous garantie`} />
        <StatTile label="Appareils restitués" value={String(data.returned)} hint={data.avgDays != null ? `Délai moyen ${String(data.avgDays).replace('.', ',')} jour(s)` : 'Aucune restitution'} />
        <StatTile label="Encaissé (SAV)" value={money(data.revenue)} hint="Réparations hors garantie" />
        <StatTile label="En cours aujourd'hui" value={String(data.openNow)} tone={data.readyNow ? 'warn' : undefined} hint={`${data.readyNow} prêt(s) à restituer · ${data.rejected} refus`} />
      </div>
      <ChartCard title="Dossiers par type" subtitle="Ouverts sur la période">
        <HBarsCount rows={Object.entries(data.byType).map(([k, v]) => ({ label: ticketTypeLabel[k as TicketType] ?? k, value: v }))} />
      </ChartCard>
    </div>
  )
}

function HBarsCount({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  if (!rows.length) return <p className="py-8 text-center text-sm text-slate-400">Aucun dossier sur la période</p>
  return (
    <ul className="space-y-3">
      {rows.sort((a, b) => b.value - a.value).map((r) => (
        <li key={r.label} title={`${r.label} : ${r.value}`}>
          <div className="mb-1 flex justify-between text-xs"><span className="text-slate-700">{r.label}</span><span className="tabular font-medium">{r.value}</span></div>
          <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-r-[4px] rounded-l-full" style={{ width: `${(r.value / max) * 100}%`, background: 'var(--series-1)' }} /></div>
        </li>
      ))}
    </ul>
  )
}
