import { Card, cx } from './ui'
import { money } from '../lib/format'

export const axis = { fontSize: 11, fill: 'var(--text-secondary)' }

/** Infobulle : valeur seule pour une série, nom + pastille pour plusieurs. */
export function ChartTooltip({ active, payload, label, fmt }: {
  active?: boolean; payload?: { value: number; name: string; color?: string; fill?: string }[]; label?: string; fmt: (l: string) => string
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 text-slate-500">{fmt(String(label))}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          {payload.length > 1 && <span className="h-2 w-2 rounded-sm" style={{ background: p.fill ?? p.color }} />}
          {payload.length > 1 && <span className="text-slate-600">{p.name}</span>}
          <span className="tabular ml-auto font-semibold text-ink">{money(p.value)}</span>
        </div>
      ))}
    </div>
  )
}

export function ChartCard({ title, subtitle, children, className, actions }: { title: string; subtitle?: string; children: React.ReactNode; className?: string; actions?: React.ReactNode }) {
  return (
    <Card className={cx('viz-root p-5', className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div><h2 className="text-sm font-semibold">{title}</h2>{subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}</div>
        {actions}
      </div>
      {children}
    </Card>
  )
}

/** Barres horizontales simples (catégories, moyens de paiement) : un seul ton, libellés directs. */
export function HBars({ rows, empty = 'Aucune donnée sur la période' }: { rows: { label: string; value: number; note?: string }[]; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  if (!rows.length) return <p className="py-8 text-center text-sm text-slate-400">{empty}</p>
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label} className="group" title={`${r.label} : ${money(r.value)}`}>
          <div className="mb-1 flex justify-between gap-2 text-xs">
            <span className="text-slate-700">{r.label}{r.note && <span className="ml-1 text-slate-400">· {r.note}</span>}</span>
            <span className="tabular whitespace-nowrap font-medium text-ink">{money(r.value)}</span>
          </div>
          <div className="h-2 rounded-full bg-slate-100">
            <div className="h-2 rounded-r-[4px] rounded-l-full transition-[filter] group-hover:brightness-90" style={{ width: `${(r.value / max) * 100}%`, background: 'var(--series-1)' }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Légende (obligatoire dès deux séries) */
export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {items.map((i) => <span key={i.label} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} />{i.label}</span>)}
    </div>
  )
}
