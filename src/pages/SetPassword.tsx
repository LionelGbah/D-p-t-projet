import { useState } from 'react'
import { Logo } from '../components/Layout'
import { Button, Card, ErrorBox, Field, Input } from '../components/ui'
import { useAuth } from '../lib/auth'

/** Écran affiché après un clic sur le lien d'invitation ou de réinitialisation reçu par e-mail. */
export default function SetPassword({ kind }: { kind: 'invite' | 'recovery' }) {
  const { session, completePasswordSetup, signOut } = useAuth()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null)
    if (password.length < 8) { setError('Le mot de passe doit contenir au moins 8 caractères.'); return }
    if (password !== confirm) { setError('Les deux mots de passe ne sont pas identiques.'); return }
    setBusy(true)
    try { await completePasswordSetup(password) } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-b from-brand-50 to-canvas px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center"><Logo /></div>
        <Card className="p-8">
          <h1 className="text-xl font-semibold tracking-tight">
            {kind === 'invite' ? 'Bienvenue, choisissez votre mot de passe' : 'Choisissez un nouveau mot de passe'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {session?.fullName ? `${session.fullName} — ` : ''}vous l'utiliserez ensuite avec votre adresse e-mail pour vous connecter.
          </p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <Field label="Nouveau mot de passe (8 caractères minimum)">
              <Input type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <Field label="Confirmez le mot de passe">
              <Input type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </Field>
            <ErrorBox message={error} />
            <Button className="w-full" disabled={busy}>Enregistrer et continuer</Button>
            <button type="button" onClick={() => signOut()} className="block w-full text-center text-sm text-slate-500 hover:underline">Annuler</button>
          </form>
        </Card>
      </div>
    </div>
  )
}
