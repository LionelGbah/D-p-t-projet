// =====================================================================
// Edge Function « invite-employee » — création d'un compte employé
// La clé service_role reste côté serveur (variable d'environnement
// fournie automatiquement par Supabase), jamais dans le navigateur.
//
//   POST { email, full_name, phone?, job_title, role_id, hired_at?, commission_rate? }
//   Authorization: Bearer <JWT de l'utilisateur connecté>
//
// Contrôles : permission employees.manage ; rôle de la même organisation ;
// création d'un compte Directeur réservée à settings.roles.
// Déploiement : npx supabase functions deploy invite-employee
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const authHeader = req.headers.get('Authorization') ?? ''

  // 1. Identité et droits de l'appelant (avec SON jeton : la RLS s'applique)
  const caller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } })
  const { data: { user } } = await caller.auth.getUser()
  if (!user) return json({ error: 'Non authentifié' }, 401)
  const { data: canManage } = await caller.rpc('has_permission', { p_code: 'employees.manage' })
  if (!canManage) return json({ error: 'Permission refusée : employees.manage' }, 403)
  const { data: orgId } = await caller.rpc('current_org_id')
  const { data: storeId } = await caller.rpc('current_store_id')

  // 2. Validation des données
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'Corps de requête invalide' }, 400) }
  const email = String(body.email ?? '').trim().toLowerCase()
  const fullName = String(body.full_name ?? '').trim()
  const jobTitle = String(body.job_title ?? '').trim()
  const roleId = String(body.role_id ?? '')
  const rate = Number(body.commission_rate ?? 0)
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Adresse e-mail invalide' }, 400)
  if (!fullName || !jobTitle) return json({ error: 'Nom et fonction obligatoires' }, 400)
  if (!(rate >= 0 && rate <= 100)) return json({ error: 'Taux de commission invalide' }, 400)

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })
  const { data: role } = await admin.from('roles').select('id, code').eq('id', roleId).eq('org_id', orgId).maybeSingle()
  if (!role) return json({ error: 'Rôle inconnu' }, 400)
  if (role.code === 'admin') {
    const { data: canRoles } = await caller.rpc('has_permission', { p_code: 'settings.roles' })
    if (!canRoles) return json({ error: 'Seule la direction peut créer un compte Directeur' }, 403)
  }

  // 3. Invitation (e-mail avec lien de création du mot de passe)
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: fullName },
    redirectTo: req.headers.get('origin') ?? undefined,
  })
  if (inviteError || !invited.user) return json({ error: inviteError?.message ?? 'Invitation impossible' }, 400)

  // 4. Profil + fiche employé ; en cas d'échec, on supprime le compte créé
  const newId = invited.user.id
  const { error: profileError } = await admin.from('profiles').insert({
    id: newId, org_id: orgId, store_id: storeId, role_id: role.id, full_name: fullName, phone: body.phone ?? null,
  })
  const { error: employeeError } = profileError ? { error: profileError } : await admin.from('employees').insert({
    org_id: orgId, store_id: storeId, profile_id: newId, full_name: fullName, phone: body.phone ?? null, job_title: jobTitle,
    hired_at: body.hired_at ?? null, commission_rate: rate,
  })
  if (profileError || employeeError) {
    await admin.from('profiles').delete().eq('id', newId)
    await admin.auth.admin.deleteUser(newId)
    return json({ error: (profileError ?? employeeError)!.message }, 400)
  }

  await admin.from('audit_logs').insert({ org_id: orgId, actor_id: user.id, action: 'employee.invite', table_name: 'profiles',
    record_id: newId, new_data: { email, full_name: fullName, role: role.code } })
  return json({ user_id: newId })
})
