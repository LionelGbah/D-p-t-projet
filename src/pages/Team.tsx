import { UserPlus } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { date } from '../lib/format'
import type { InviteEmployeeInput } from '../lib/types'
import { useAsync } from '../lib/useAsync'

export default function Team() {
  const api = useApi()
  const { can, session } = useAuth()
  const { data, error, loading, reload } = useAsync(() => api.listEmployees(), [api])
  const [inviting, setInviting] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const toggle = async (id: string, active: boolean) => {
    setActionError(null)
    try { await api.setEmployeeActive(id, active); reload() } catch (e) { setActionError((e as Error).message) }
  }

  return (
    <>
      <PageHeader title="Employés" subtitle="Comptes de connexion et rôles. Objectifs, tâches et commissions : Phase 6."
        actions={can('employees.manage') && <Button onClick={() => setInviting(true)}><UserPlus size={16} />Inviter un employé</Button>} />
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
                <td className="px-4 py-3 text-right">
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
      {inviting && <InviteModal onClose={() => setInviting(false)} onDone={() => { setInviting(false); reload() }} />}
    </>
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
