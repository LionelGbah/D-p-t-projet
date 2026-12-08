import { ArrowRight } from 'lucide-react'
import { useState } from 'react'
import { Logo } from '../components/Layout'
import { Button, Card, ErrorBox, Field, Input } from '../components/ui'
import { useAuth } from '../lib/auth'
import { ROLES } from '../lib/roles'
import type { RoleCode } from '../lib/types'

export default function Login() {
  const { api, signIn, demoSignIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState<string | null>(null)
  const [linkError, setLinkError] = useState<string | null>(() => api?.authLinkError?.() ?? null)

  const forgot = async () => {
    setError(null); setInfo(null); setLinkError(null)
    if (!email) { setError('Saisissez d\'abord votre adresse e-mail, puis cliquez à nouveau sur « Mot de passe oublié ».'); return }
    setBusy(true)
    try {
      await api!.requestPasswordReset!(email)
      setInfo(`Si un compte existe pour ${email}, un e-mail vient d'être envoyé. Ouvrez le lien qu'il contient pour choisir un nouveau mot de passe.`)
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null); setLinkError(null)
    try { await signIn(email, password) } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-b from-brand-50 to-canvas px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center"><Logo /></div>
        <Card className="p-8">
          <h1 className="text-xl font-semibold tracking-tight">Connexion</h1>
          <p className="mt-1 text-sm text-slate-500">Centre de contrôle opérationnel de IDEBA TECH.</p>

          {api?.mode === 'supabase' ? (
            <form onSubmit={submit} className="mt-6 space-y-4">
              <Field label="Adresse e-mail"><Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
              <Field label="Mot de passe"><Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
              <ErrorBox message={error ?? linkError} />
              {info && <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{info}</p>}
              <Button className="w-full" disabled={busy}>Se connecter</Button>
              <button type="button" onClick={forgot} disabled={busy}
                className="block w-full text-center text-sm text-brand-700 hover:underline disabled:opacity-50">Mot de passe oublié ?</button>
            </form>
          ) : (
            <div className="mt-6 space-y-2">
              <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Mode démonstration : données fictives stockées dans ce navigateur. Choisissez un profil pour tester les autorisations.
              </p>
              {(Object.keys(ROLES) as RoleCode[]).map((r) => (
                <button key={r} onClick={() => demoSignIn(r)}
                  className="group flex w-full items-center justify-between rounded-xl border border-slate-200 px-4 py-3 text-left text-sm transition hover:border-brand-300 hover:bg-brand-50">
                  <span><span className="font-medium">{ROLES[r].name}</span>
                    <span className="block text-xs text-slate-500">{ROLES[r].permissions.length} autorisations</span></span>
                  <ArrowRight size={16} className="text-slate-300 group-hover:text-brand-600" />
                </button>
              ))}
            </div>
          )}
        </Card>
        <p className="mt-6 text-center text-xs text-slate-400">IDEBA TECH — L'innovation à votre portée.</p>
      </div>
    </div>
  )
}
