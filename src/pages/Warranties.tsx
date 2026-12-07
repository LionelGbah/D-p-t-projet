import { Search, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, Empty, ErrorBox, Input, PageHeader } from '../components/ui'
import { useApi } from '../lib/auth'
import { date, serialStatusLabel } from '../lib/format'
import type { DeviceSearchResult } from '../lib/types'

const wTone = (s: string | null) => (s === 'active' ? 'green' : s === 'expired' ? 'amber' : s ? 'red' : 'neutral')
const wLabel: Record<string, string> = { active: 'Garantie active', expired: 'Garantie expirée', void: 'Garantie annulée', claimed: 'Prise en charge' }

export default function Warranties() {
  const api = useApi()
  const [q, setQ] = useState('')
  const [results, setResults] = useState<DeviceSearchResult[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const search = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null)
    try { setResults(await api.searchDevice(q)) } catch (err) { setError((err as Error).message) }
  }

  return (
    <>
      <PageHeader title="Garanties & SAV" subtitle="Retrouvez un appareil, son acheteur et sa garantie en quelques secondes." />
      <Card className="p-4">
        <form onSubmit={search} className="flex gap-2">
          <div className="relative flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input autoFocus className="py-3 pl-9" placeholder="IMEI, numéro de série ou téléphone du client" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Button>Rechercher</Button>
        </form>
      </Card>
      <div className="mt-4"><ErrorBox message={error} /></div>
      {results && (results.length === 0 ? <Card className="mt-4"><Empty>Aucun appareil trouvé pour « {q} ».</Empty></Card> : (
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {results.map((r) => (
            <Card key={r.serialNumberId} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold">{r.productName}</div>
                  <div className="text-xs text-slate-500">{[r.storage, r.color].filter(Boolean).join(' · ')}</div>
                </div>
                <Badge tone={wTone(r.warrantyStatus)}><ShieldCheck size={12} />{r.warrantyStatus ? wLabel[r.warrantyStatus] : serialStatusLabel[r.status]}</Badge>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <dt className="text-slate-500">IMEI / série</dt><dd className="font-mono text-xs">{r.imei1 ?? r.serialNumber}{r.imei2 && <><br />{r.imei2}</>}</dd>
                <dt className="text-slate-500">Statut appareil</dt><dd>{serialStatusLabel[r.status]}</dd>
                <dt className="text-slate-500">Client</dt><dd>{r.customerName ?? '—'}{r.customerPhone && <div className="text-xs text-slate-500">{r.customerPhone}</div>}</dd>
                <dt className="text-slate-500">Vente</dt><dd>{r.saleReference ? <><span className="font-mono text-xs">{r.saleReference}</span><div className="text-xs text-slate-500">{date(r.soldAt!)}</div></> : '—'}</dd>
                <dt className="text-slate-500">Garantie</dt><dd>{r.warrantyNumber ? <><span className="font-mono text-xs">{r.warrantyNumber}</span><div className="text-xs text-slate-500">jusqu'au {date(r.warrantyExpiresAt!)}</div></> : '—'}</dd>
              </dl>
            </Card>
          ))}
        </div>
      ))}
      <p className="mt-6 text-xs text-slate-400">Dossiers SAV (panne, diagnostic, intervention, restitution) : Phase 4 — IDEBA CARE. Les tables service_tickets et service_ticket_events sont déjà en base.</p>
    </>
  )
}
