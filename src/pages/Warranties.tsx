import { History, Search, ShieldCheck, Wrench } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, cx, Empty, ErrorBox, Input, PageHeader } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { date, serialStatusLabel } from '../lib/format'
import type { DeviceSearchResult } from '../lib/types'
import { DeviceHistoryModal, NewTicketModal, ServiceBoard } from './Service'

const wTone = (s: string | null) => (s === 'active' ? 'green' : s === 'expired' ? 'amber' : s ? 'red' : 'neutral')
const wLabel: Record<string, string> = { active: 'Garantie active', expired: 'Garantie expirée', void: 'Garantie annulée', claimed: 'Prise en charge' }

export default function Warranties() {
  const { can } = useAuth()
  const [params, setParams] = useSearchParams()
  const [history, setHistory] = useState<string | null>(null)
  const service = can('service.view')
  const tab = !service || params.get('onglet') === 'recherche' ? 'search' : 'service'
  return (
    <>
      {service && (
        <div className="no-print mb-5 inline-flex rounded-xl border border-slate-200 bg-white p-1">
          {([['service', 'Dossiers SAV'], ['search', 'Garanties & historique']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setParams(k === 'service' ? {} : { onglet: 'recherche' })}
              className={cx('whitespace-nowrap rounded-lg px-4 py-1.5 text-sm', tab === k ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
          ))}
        </div>
      )}
      {tab === 'service' ? <ServiceBoard onHistory={setHistory} /> : <DeviceSearch onHistory={setHistory} />}
      {history && <DeviceHistoryModal serialId={history} onClose={() => setHistory(null)} />}
    </>
  )
}

function DeviceSearch({ onHistory }: { onHistory: (serialId: string) => void }) {
  const api = useApi()
  const { can } = useAuth()
  const [, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const [results, setResults] = useState<DeviceSearchResult[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deposit, setDeposit] = useState<DeviceSearchResult | null>(null)

  const search = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null)
    try { setResults(await api.searchDevice(q)) } catch (err) { setError((err as Error).message) }
  }

  return (
    <>
      <PageHeader title="Garanties & historique" subtitle="Retrouvez un appareil, son acheteur, sa garantie et tout son parcours en quelques secondes." />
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
            <Card key={r.serialNumberId} className="flex flex-col p-5">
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
              <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                <Button variant="secondary" onClick={() => onHistory(r.serialNumberId)}><History size={16} />Historique</Button>
                {can('service.manage') && r.status === 'sold' && <Button variant="secondary" onClick={() => setDeposit(r)}><Wrench size={16} />Déposer en SAV</Button>}
              </div>
            </Card>
          ))}
        </div>
      ))}
      {deposit && <NewTicketModal device={deposit} onClose={() => setDeposit(null)} onCreated={(id) => { setDeposit(null); setParams({ dossier: id }) }} />}
    </>
  )
}
