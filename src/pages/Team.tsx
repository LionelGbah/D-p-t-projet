import { Download, Pencil, Target, UserPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge, Button, Card, cx, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, StatTile, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { date, money, num } from '../lib/format'
import type { Employee, InviteEmployeeInput, TeamMemberPerf } from '../lib/types'
import { useAsync } from '../lib/useAsync'
import { downloadCsv } from './Products'

type Tab = 'perf' | 'team'
type Period = 'month' | 'last_month' | 'quarter'
const PERIODS: [Period, string][] = [['month', 'Ce mois'], ['last_month', 'Mois dernier'], ['quarter', '3 derniers mois']]
function periodRange(p: Period): [Date, Date] {
  const n = new Date()
  if (p === 'last_month') return [new Date(n.getFullYear(), n.getMonth() - 1, 1), new Date(n.getFullYear(), n.getMonth(), 1)]
  if (p === 'quarter') return [new Date(n.getFullYear(), n.getMonth() - 2, 1), new Date(n.getFullYear(), n.getMonth() + 1, 1)]
  return [new Date(n.getFullYear(), n.getMonth(), 1), new Date(n.getFullYear(), n.getMonth() + 1, 1)]
}
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`

export default function Team() {
  const { can } = useAuth()
  const [tab, setTab] = useState<Tab>('perf')
  const [inviting, setInviting] = useState(false)
  const [version, setVersion] = useState(0)
  return (
    <>
      <PageHeader title="Équipe" subtitle="Performances, objectifs et commissions ; comptes de connexion et rôles."
        actions={can('employees.manage') && <Button onClick={() => setInviting(true)}><UserPlus size={16} />Inviter un employé</Button>} />
      <div className="mb-4 inline-flex gap-1 rounded-xl border border-slate-200 bg-white p-1">
        {([['perf', 'Performances & objectifs'], ['team', 'Employés']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cx('rounded-lg px-3 py-1.5 text-sm', tab === k ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
        ))}
      </div>
      {tab === 'perf' ? <Performance key={version} /> : <EmployeeList key={version} />}
      {inviting && <InviteModal onClose={() => setInviting(false)} onDone={() => { setInviting(false); setVersion((v) => v + 1) }} />}
    </>
  )
}

function Progress({ value, target }: { value: number; target: number | null }) {
  if (!target) return <span className="text-xs text-slate-400">Pas d'objectif</span>
  const p = value / target
  return (
    <div className="w-36" title={`${Math.round(p * 100)} % de l'objectif`}>
      <div className="mb-1 text-xs font-medium tabular">{Math.round(p * 100)} %</div>
      <div className="h-2 rounded-full bg-slate-100">
        <div className="h-2 rounded-r-[4px] rounded-l-full" style={{ width: `${Math.min(100, p * 100)}%`, background: p >= 1 ? '#00b894' : '#257de0' }} />
      </div>
      <div className="mt-1 whitespace-nowrap text-[11px] text-slate-500">sur {target >= 1000 ? money(target) : `${num(target)} article(s)`}</div>
    </div>
  )
}

function Performance() {
  const api = useApi()
  const { can } = useAuth()
  const [period, setPeriod] = useState<Period>('month')
  const [from, to] = useMemo(() => periodRange(period), [period])
  const { data, error, loading, reload } = useAsync<TeamMemberPerf[]>(() => api.teamPerformance(from, to), [api, from.getTime(), to.getTime()])
  const [editing, setEditing] = useState<TeamMemberPerf | null>(null)
  const mgr = can('employees.manage')
  const rows = data ?? []
  const total = rows.reduce((a, r) => a + r.revenue, 0)
  const target = rows.reduce((a, r) => a + (r.revenueTarget ?? 0), 0)
  const commissions = rows.reduce((a, r) => a + (r.commission ?? 0), 0)
  const exportCsv = () => downloadCsv(`commissions-${monthKey(from).slice(0, 7)}.csv`, [
    ['Employé', 'Fonction', 'Ventes', 'Articles', "Chiffre d'affaires articles", 'Objectif CA', 'Marge articles', 'Taux commission (%)', 'Commission'],
    ...rows.map((r) => [r.fullName, r.jobTitle, r.salesCount, r.units, r.revenue, r.revenueTarget, r.margin, r.commissionRate, r.commission]),
  ])
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex gap-1 rounded-xl border border-slate-200 bg-white p-1">
          {PERIODS.map(([p, l]) => (
            <button key={p} onClick={() => setPeriod(p)} className={cx('rounded-lg px-3 py-1 text-sm', period === p ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
          ))}
        </div>
        {mgr && can('reports.export') && <Button variant="secondary" onClick={exportCsv} disabled={!rows.length}><Download size={16} />Commissions (CSV)</Button>}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="CA articles de l'équipe" value={money(total)} hint={`${num(rows.reduce((a, r) => a + r.salesCount, 0))} vente(s)`} />
        <StatTile label="Objectif cumulé" value={target ? money(target) : '—'} hint={target ? `${Math.round((total / target) * 100)} % atteint` : 'Aucun objectif fixé'} />
        <StatTile label="Articles vendus" value={num(rows.reduce((a, r) => a + r.units, 0))} />
        {mgr ? <StatTile label="Commissions à verser" value={money(commissions)} hint="Taux × marge des articles (décision DG)" />
             : <StatTile label="Vendeurs actifs" value={String(rows.filter((r) => r.salesCount > 0).length)} />}
      </div>
      <ErrorBox message={error} />
      <Card>
        {loading && !data ? <Spinner /> : !rows.length ? <Empty>Aucun vendeur.</Empty> : (
          <Table head={['Vendeur', 'Ventes', "CA articles", 'Objectif CA', 'Objectif articles', ...(mgr ? ['Marge', 'Commission', ''] : [])]}>
            {rows.map((r) => (
              <tr key={r.employeeId}>
                <td className="px-4 py-3 font-medium">{r.fullName}<div className="text-xs font-normal text-slate-500">{r.jobTitle}</div></td>
                <td className="tabular whitespace-nowrap px-4 py-3">{r.salesCount}<div className="text-xs text-slate-500">{r.units} article(s)</div></td>
                <td className="tabular whitespace-nowrap px-4 py-3 font-medium">{money(r.revenue)}</td>
                <td className="px-4 py-3"><Progress value={r.revenue} target={r.revenueTarget} /></td>
                <td className="px-4 py-3"><Progress value={r.units} target={r.unitsTarget} /></td>
                {mgr && <td className={cx('tabular whitespace-nowrap px-4 py-3', (r.margin ?? 0) < 0 && 'text-red-700')}>{money(r.margin ?? 0)}</td>}
                {mgr && <td className="tabular whitespace-nowrap px-4 py-3">{money(r.commission ?? 0)}<div className="text-xs text-slate-500">{r.commissionRate} % de la marge</div></td>}
                {mgr && <td className="px-4 py-3 text-right"><Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setEditing(r)}><Target size={14} />Objectif</Button></td>}
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {period === 'quarter' && <p className="text-xs text-slate-500">Sur plusieurs mois, les objectifs mensuels sont additionnés.</p>}
      {editing && <TargetModal member={editing} month={period === 'last_month' ? monthKey(from) : monthKey(new Date())}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload() }} />}
    </div>
  )
}

function TargetModal({ member, month, onClose, onSaved }: { member: TeamMemberPerf; month: string; onClose: () => void; onSaved: () => void }) {
  const api = useApi()
  const [m, setM] = useState(month.slice(0, 7))
  const [rev, setRev] = useState(member.revenueTarget ?? 0)
  const [units, setUnits] = useState(member.unitsTarget ?? 0)
  const [margin, setMargin] = useState(member.marginTarget ?? 0)
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setError(null)
    try { await api.saveSalesTarget({ employeeId: member.employeeId, month: m + '-01', revenueTarget: rev || null, unitsTarget: units || null, marginTarget: margin || null }); onSaved() }
    catch (e) { setError((e as Error).message) }
  }
  return (
    <Modal open onClose={onClose} title={`Objectif — ${member.fullName}`}>
      <div className="space-y-4">
        <Field label="Mois"><Input type="month" value={m} onChange={(e) => setM(e.target.value)} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Chiffre d'affaires"><Input type="number" min={0} step={50000} value={rev || ''} onChange={(e) => setRev(Number(e.target.value))} /></Field>
          <Field label="Articles"><Input type="number" min={0} value={units || ''} onChange={(e) => setUnits(Number(e.target.value))} /></Field>
          <Field label="Marge"><Input type="number" min={0} step={10000} value={margin || ''} onChange={(e) => setMargin(Number(e.target.value))} /></Field>
        </div>
        <p className="text-xs text-slate-500">Laissez tout à vide pour supprimer l'objectif du mois. Chaque modification est tracée dans le journal d'audit.</p>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Annuler</Button><Button onClick={save}>Enregistrer</Button></div>
      </div>
    </Modal>
  )
}

function EmployeeList() {
  const api = useApi()
  const { can, session } = useAuth()
  const { data, error, loading, reload } = useAsync(() => api.listEmployees(), [api])
  const [actionError, setActionError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Employee | null>(null)
  const toggle = async (id: string, active: boolean) => {
    setActionError(null)
    try { await api.setEmployeeActive(id, active); reload() } catch (e) { setActionError((e as Error).message) }
  }
  return (
    <>
      <ErrorBox message={error ?? actionError} />
      <Card>
        {loading && !data ? <Spinner /> : !data?.length ? <Empty>Aucun employé.</Empty> : (
          <Table head={['Nom', 'Fonction', 'Rôle', 'Entrée', 'Commission', 'Statut', '']}>
            {data.map((e) => (
              <tr key={e.id}>
                <td className="px-4 py-3 font-medium">{e.fullName}{e.phone && <div className="text-xs text-slate-500">{e.phone}</div>}</td>
                <td className="px-4 py-3 text-slate-600">{e.jobTitle}</td>
                <td className="px-4 py-3">{e.roleName ? <Badge tone="blue">{e.roleName}</Badge> : <span className="text-slate-400">Sans compte</span>}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-500">{e.hiredAt ? date(e.hiredAt) : '—'}</td>
                <td className="tabular px-4 py-3">{e.commissionRate ? `${e.commissionRate} % de la marge` : '—'}</td>
                <td className="px-4 py-3">{e.status === 'active' ? <Badge tone="green">Actif</Badge> : <Badge tone="red">Suspendu</Badge>}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right">
                  {can('employees.manage') && (
                    <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setEditing(e)}><Pencil size={14} />Modifier</Button>
                  )}
                  {can('employees.manage') && e.profileId !== session?.userId && (
                    <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => toggle(e.id, e.status !== 'active')}>
                      {e.status === 'active' ? 'Suspendre' : 'Réactiver'}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {editing && <EditEmployeeModal e={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload() }} />}
    </>
  )
}

function EditEmployeeModal({ e, onClose, onSaved }: { e: Employee; onClose: () => void; onSaved: () => void }) {
  const api = useApi()
  const { can } = useAuth()
  const roles = useAsync(() => api.listRoles(), [api])
  const [jobTitle, setJobTitle] = useState(e.jobTitle)
  const [phone, setPhone] = useState(e.phone ?? '')
  const [rate, setRate] = useState(e.commissionRate)
  const current = roles.data?.find((r) => r.name === e.roleName)?.id ?? ''
  const [roleId, setRoleId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setError(null)
    try { await api.updateEmployee(e.id, { jobTitle, phone, commissionRate: rate, roleId: roleId && roleId !== current ? roleId : undefined }); onSaved() }
    catch (err) { setError((err as Error).message) }
  }
  return (
    <Modal open onClose={onClose} title={`Modifier — ${e.fullName}`}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Fonction"><Input value={jobTitle} onChange={(x) => setJobTitle(x.target.value)} /></Field>
        <Field label="Téléphone"><Input value={phone} onChange={(x) => setPhone(x.target.value)} /></Field>
        <Field label="Commission (% de la marge des articles)"><Input type="number" min={0} max={100} step={0.5} value={rate} onChange={(x) => setRate(Number(x.target.value))} /></Field>
        {e.profileId && (
          <Field label="Rôle (autorisations)" hint={can('settings.roles') ? undefined : 'Réservé à la direction'}>
            <Select value={roleId ?? current} disabled={!can('settings.roles')} onChange={(x) => setRoleId(x.target.value)}>
              {roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          </Field>
        )}
        <div className="sm:col-span-2"><ErrorBox message={error} /></div>
        <div className="flex justify-end gap-2 sm:col-span-2"><Button variant="secondary" onClick={onClose}>Annuler</Button><Button onClick={save}>Enregistrer</Button></div>
      </div>
    </Modal>
  )
}

function InviteModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const api = useApi()
  const roles = useAsync(() => api.listRoles(), [api])
  const [f, setF] = useState<InviteEmployeeInput>({ email: '', fullName: '', jobTitle: '', roleId: '', commissionRate: 0 })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof InviteEmployeeInput>(k: K, v: InviteEmployeeInput[K]) => setF((x) => ({ ...x, [k]: v }))
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null)
    try { await api.inviteEmployee(f); onDone() } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Inviter un employé">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nom complet *"><Input required value={f.fullName} onChange={(e) => set('fullName', e.target.value)} /></Field>
        <Field label="E-mail *" hint="Reçoit le lien pour créer son mot de passe"><Input required type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Téléphone"><Input type="tel" value={f.phone ?? ''} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="Fonction *"><Input required value={f.jobTitle} onChange={(e) => set('jobTitle', e.target.value)} placeholder="Vendeuse" /></Field>
        <Field label="Rôle (autorisations) *">
          <Select required value={f.roleId} onChange={(e) => set('roleId', e.target.value)}>
            <option value="">Choisir…</option>
            {roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
        <Field label="Date d'entrée"><Input type="date" value={f.hiredAt ?? ''} onChange={(e) => set('hiredAt', e.target.value)} /></Field>
        <Field label="Commission (% de la marge des articles)"><Input type="number" min={0} max={100} step={0.5} value={f.commissionRate} onChange={(e) => set('commissionRate', Number(e.target.value))} /></Field>
        <div className="sm:col-span-2"><ErrorBox message={error} /></div>
        <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="secondary" onClick={onClose}>Annuler</Button><Button disabled={busy}>Envoyer l'invitation</Button></div>
      </form>
    </Modal>
  )
}
