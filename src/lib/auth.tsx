import { applyOrgSettings, COMPANY } from './company'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { getApi, type Api } from './api'
import type { RoleCode, Session } from './types'

interface AuthCtx {
  api: Api | null
  session: Session | null
  loading: boolean
  /** Invitation ou réinitialisation en cours : afficher l'écran « Choisir mon mot de passe » */
  passwordSetup: 'invite' | 'recovery' | null
  completePasswordSetup: (password: string) => Promise<void>
  can: (permission: string) => boolean
  signIn: (email: string, password: string) => Promise<void>
  demoSignIn: (role: RoleCode) => Promise<void>
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthCtx | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [api, setApi] = useState<Api | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [passwordSetup, setPasswordSetup] = useState<'invite' | 'recovery' | null>(null)

  useEffect(() => {
    getApi().then(async (a) => {
      setApi(a)
      try {
        setSession(await a.restoreSession())
        setPasswordSetup(a.pendingPasswordSetup?.() ?? null)
      } finally { setLoading(false) }
    })
  }, [])

  // Coordonnées de l'entreprise pour les reçus et documents
  useEffect(() => {
    if (!api || !session) return
    api.getOrgSettings().then(applyOrgSettings).catch(() => {})
    api.getCompanyStamp().then((s) => { COMPANY.stamp = s }).catch(() => {})
  }, [api, session])

  const can = useCallback((p: string) => !!session?.permissions.includes(p), [session])
  const value: AuthCtx = {
    api, session, loading, can, passwordSetup,
    completePasswordSetup: async (p) => { await api!.setPassword!(p); setPasswordSetup(null) },
    signIn: async (e, p) => setSession(await api!.signIn(e, p)),
    demoSignIn: async (r) => setSession(await api!.demoSignIn!(r)),
    signOut: async () => { await api!.signOut(); setSession(null); setPasswordSetup(null) },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useAuth hors AuthProvider')
  return c
}

/** API garantie non nulle dans les pages protégées */
export function useApi(): Api {
  const { api } = useAuth()
  if (!api) throw new Error('API non initialisée')
  return api
}
