import { ImageUp, Lock, Plus, RefreshCw, Save, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Badge, Button, Card, cx, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { conditionLabel, dateTime, money } from '../lib/format'
import { applyOrgSettings, COMPANY } from '../lib/company'
import { MODULE_LABEL } from '../lib/roles'
import type { AuditEntry, Condition, OrgSettings, RoleDetail, WarrantyRule, WarrantyRuleInput } from '../lib/types'
import { useAsync } from '../lib/useAsync'

type Tab = 'company' | 'warranties' | 'roles' | 'audit' | 'shopify'

export default function Settings() {
  const { can } = useAuth()
  const tabs = ([
    ['company', 'Entreprise', 'settings.manage'], ['warranties', 'Garanties', 'settings.warranties'], ['roles', 'Rôles & autorisations', 'settings.roles'],
    ['audit', "Journal d'audit", 'audit.view'], ['shopify', 'Shopify', 'settings.manage'],
  ] as [Tab, string, string][]).filter(([, , p]) => can(p))
  const [tab, setTab] = useState<Tab>(tabs[0]?.[0] ?? 'company')
  return (
    <>
      <PageHeader title="Paramètres" subtitle="Informations de l'entreprise, règles de garantie, autorisations et traçabilité." />
      <div className="mb-4 inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1">
        {tabs.map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cx('rounded-lg px-3 py-1.5 text-sm', tab === k ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
        ))}
      </div>
      {tab === 'company' && <div className="space-y-4"><Company /><StampCard /></div>}
      {tab === 'warranties' && <Warranties />}
      {tab === 'roles' && <Roles />}
      {tab === 'audit' && <Audit />}
      {tab === 'shopify' && <Shopify />}
    </>
  )
}

// ---------------------------------------------------------------------------
function Company() {
  const api = useApi()
  const { data, error } = useAsync(() => api.getOrgSettings(), [api])
  const [f, setF] = useState<OrgSettings | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { if (data) setF(data) }, [data])
  if (error) return <ErrorBox message={error} />
  if (!f) return <Spinner />
  const set = <K extends keyof OrgSettings>(k: K, v: OrgSettings[K]) => setF({ ...f, [k]: v })
  const save = async () => {
    setErr(null); setMsg(null)
    try { await api.saveOrgSettings(f); applyOrgSettings(f); setMsg('Paramètres enregistrés. Ils figurent désormais sur les reçus et documents.') } catch (e) { setErr((e as Error).message) }
  }
  return (
    <Card className="max-w-3xl space-y-5 p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nom commercial *"><Input value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Raison sociale"><Input value={f.legalName ?? ''} onChange={(e) => set('legalName', e.target.value)} /></Field>
        <Field label="Téléphone"><Input value={f.phone ?? ''} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="E-mail"><Input type="email" value={f.email ?? ''} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Adresse"><Input value={f.address ?? ''} onChange={(e) => set('address', e.target.value)} /></Field>
        <Field label="N° RCCM / Compte contribuable"><Input value={f.taxId ?? ''} onChange={(e) => set('taxId', e.target.value)} /></Field>
        <Field label="Slogan"><Input value={f.slogan ?? ''} onChange={(e) => set('slogan', e.target.value)} /></Field>
        <Field label="Site web"><Input value={f.website ?? ''} onChange={(e) => set('website', e.target.value)} /></Field>
        <div className="sm:col-span-2"><Field label="Pied de reçu"><Input value={f.receiptFooter ?? ''} onChange={(e) => set('receiptFooter', e.target.value)} /></Field></div>
      </div>
      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
        <div className="grid items-end gap-3 sm:grid-cols-[12rem_1fr]">
          <Field label="Remise maximale sans accord (%)"><Input type="number" min={0} max={100} value={f.maxDiscountPercent} onChange={(e) => set('maxDiscountPercent', Number(e.target.value))} /></Field>
          <p className="pb-2 text-sm text-amber-900">Décision de la direction : <b>0 %</b>. Toute remise ou tout prix sous le catalogue reste réservé au directeur (autorisation « Dépasser la remise maximale »).</p>
        </div>
      </div>
      <p className="text-xs text-slate-500">Pas de TVA : l'entreprise n'est pas assujettie, aucun taux n'est appliqué sur les reçus.</p>
      <ErrorBox message={err} />
      {msg && <p className="text-sm text-emerald-700">{msg}</p>}
      <div className="flex justify-end"><Button onClick={save}><Save size={16} />Enregistrer</Button></div>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Cachet et signature : image déposée par le directeur, stockée dans la base (jamais dans le dépôt).
const MAX_STAMP = 600000

/** Redimensionne l'image (1 400 px de large au plus, net à l'impression) et rend, si demandé, le fond blanc transparent
 *  en renforçant l'encre pour qu'elle reste lisible. */
async function prepareStamp(file: File, clearWhite: boolean): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Choisissez une image PNG, JPEG ou WebP.')
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => {
      const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Image illisible.')); i.src = url
    })
    const scale = Math.min(1, 1400 / img.naturalWidth)
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale)
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0, w, h)
    if (clearWhite) {
      const d = ctx.getImageData(0, 0, w, h), px = d.data
      for (let i = 0; i < px.length; i += 4) {
        const lum = (px[i] + px[i + 1] + px[i + 2]) / 3
        // Fond clair → transparent ; encre pleinement opaque dès qu'elle est franche
        px[i + 3] = Math.min(px[i + 3], Math.max(0, Math.min(255, Math.round(((232 - lum) * 255) / 70))))
        // Encre assombrie de 25 % pour un trait net à l'impression
        px[i] = Math.round(px[i] * 0.75); px[i + 1] = Math.round(px[i + 1] * 0.75); px[i + 2] = Math.round(px[i + 2] * 0.8)
      }
      ctx.putImageData(d, 0, 0)
    }
    // Recadrage automatique sur l'encre : le cachet occupe toute la zone imprimée
    let src: HTMLCanvasElement = canvas
    if (clearWhite) {
      const px = ctx.getImageData(0, 0, w, h).data
      let x0 = w, y0 = h, x1 = -1, y1 = -1
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (px[(y * w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
      }
      if (x1 < 0) throw new Error("Aucun cachet détecté sur l'image : le fond doit être blanc et l'encre foncée.")
      const m = 6, cw = x1 - x0 + 1 + 2 * m, ch = y1 - y0 + 1 + 2 * m
      if (cw < w || ch < h) {
        src = document.createElement('canvas'); src.width = cw; src.height = ch
        src.getContext('2d')!.drawImage(canvas, x0, y0, x1 - x0 + 1, y1 - y0 + 1, m, m, x1 - x0 + 1, y1 - y0 + 1)
      }
    }
    let out = src.toDataURL('image/png')
    if (out.length > MAX_STAMP) out = src.toDataURL('image/webp', 0.92)
    if (out.length > MAX_STAMP) throw new Error('Image trop lourde même après réduction : recadrez-la au plus près du cachet.')
    return out
  } finally { URL.revokeObjectURL(url) }
}

function StampCard() {
  const api = useApi()
  const { can } = useAuth()
  const { data, error, reload } = useAsync(() => api.getCompanyStamp(), [api])
  const [preview, setPreview] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [clearWhite, setClearWhite] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => {
    if (!file) return
    let live = true
    prepareStamp(file, clearWhite).then((d) => { if (live) { setPreview(d); setErr(null) } }).catch((e) => { if (live) { setPreview(null); setErr((e as Error).message) } })
    return () => { live = false }
  }, [file, clearWhite])
  const current = preview ?? data ?? null
  const save = async (img: string | null) => {
    setErr(null); setMsg(null)
    try {
      await api.saveCompanyStamp(img); COMPANY.stamp = img; setFile(null); setPreview(null); reload()
      setMsg(img ? 'Cachet enregistré : il figure désormais sur les reçus, pro forma et bons de dépôt.' : 'Cachet retiré des documents.')
    } catch (e) { setErr((e as Error).message) }
  }
  return (
    <Card className="max-w-3xl space-y-4 p-5">
      <div>
        <h3 className="font-semibold text-slate-900">Cachet et signature</h3>
        <p className="text-sm text-slate-600">Imprimés dans la zone « Cachet et signature » des reçus, des factures pro forma et des bons de dépôt SAV.
          Une photo ou un scan du cachet signé sur papier blanc suffit : le fond blanc est rendu transparent.</p>
      </div>
      <ErrorBox message={error ?? err} />
      <div className="flex min-h-32 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-[repeating-linear-gradient(45deg,#f8fafc_0_10px,#f1f5f9_10px_20px)] p-4">
        {current ? <img src={current} alt="Cachet et signature" className="max-h-40 max-w-full object-contain" />
          : <span className="text-sm text-slate-500">Aucun cachet : la zone reste vide pour un cachet apposé à la main.</span>}
      </div>
      {preview && <p className="text-xs text-amber-700">Aperçu non enregistré.</p>}
      {can('settings.manage') && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              <ImageUp size={16} />Choisir une image
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { setMsg(null); setFile(e.target.files?.[0] ?? null); e.target.value = '' }} />
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={clearWhite} onChange={(e) => setClearWhite(e.target.checked)} />Rendre le fond blanc transparent
            </label>
          </div>
          <div className="flex gap-2">
            {data && !preview && <Button variant="secondary" onClick={() => save(null)}><Trash2 size={16} />Retirer</Button>}
            {preview && <Button variant="secondary" onClick={() => { setFile(null); setPreview(null) }}>Annuler</Button>}
            {preview && <Button onClick={() => save(preview)}><Save size={16} />Enregistrer le cachet</Button>}
          </div>
        </div>
      )}
      {msg && <p className="text-sm text-emerald-700">{msg}</p>}
      <p className="text-xs text-slate-500">L'image est conservée dans votre base IDEBA OS, lisible par les seuls membres de l'entreprise pour imprimer les documents ; seul un compte autorisé à gérer les paramètres peut la changer. Chaque changement est tracé dans le journal d'audit.</p>
    </Card>
  )
}

// ---------------------------------------------------------------------------
const TYPE_LABEL: Record<string, string> = { shop: 'Boutique', 'manufacturer+shop': 'Constructeur + boutique', none: 'Sans garantie' }
function Warranties() {
  const api = useApi()
  const { data, error, loading, reload } = useAsync(() => api.listWarrantyRules(), [api])
  const [edit, setEdit] = useState<WarrantyRuleInput | null>(null)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">La règle la plus précise s'applique : catégorie + état, puis catégorie, puis état, puis règle par défaut. Une modification ne touche pas les garanties déjà délivrées.</p>
        <Button onClick={() => setEdit({ name: '', categoryId: null, condition: null, durationMonths: 1, warrantyType: 'shop', conditionsText: '', isActive: true })}><Plus size={16} />Nouvelle règle</Button>
      </div>
      <ErrorBox message={error} />
      <Card>
        {loading && !data ? <Spinner /> : !data?.length ? <Empty>Aucune règle.</Empty> : (
          <Table head={['Règle', 'S\'applique à', 'Durée', 'Type', 'Conditions imprimées', '']}>
            {data.map((r) => (
              <tr key={r.id} className={cx(!r.isActive && 'opacity-50')}>
                <td className="px-4 py-3 font-medium">{r.name}{!r.isActive && <Badge>Inactive</Badge>}</td>
                <td className="px-4 py-3 text-slate-600">{r.categoryName ?? 'Toutes catégories'}{r.condition && ` · ${conditionLabel[r.condition]}`}</td>
                <td className="tabular whitespace-nowrap px-4 py-3">{r.durationMonths} mois</td>
                <td className="px-4 py-3">{TYPE_LABEL[r.warrantyType] ?? r.warrantyType}</td>
                <td className="max-w-md px-4 py-3 text-xs text-slate-500">{r.conditionsText}</td>
                <td className="px-4 py-3 text-right"><Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setEdit(r)}>Modifier</Button></td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {edit && <RuleModal rule={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload() }} />}
    </div>
  )
}

function RuleModal({ rule, onClose, onSaved }: { rule: WarrantyRuleInput | WarrantyRule; onClose: () => void; onSaved: () => void }) {
  const api = useApi()
  const cats = useAsync(() => api.listCategories(), [api])
  const [f, setF] = useState<WarrantyRuleInput>({ id: rule.id, name: rule.name, categoryId: rule.categoryId, condition: rule.condition, durationMonths: rule.durationMonths,
    warrantyType: rule.warrantyType, conditionsText: rule.conditionsText, isActive: rule.isActive })
  const [err, setErr] = useState<string | null>(null)
  const set = <K extends keyof WarrantyRuleInput>(k: K, v: WarrantyRuleInput[K]) => setF({ ...f, [k]: v })
  const save = async () => { setErr(null); try { await api.saveWarrantyRule(f); onSaved() } catch (e) { setErr((e as Error).message) } }
  return (
    <Modal open onClose={onClose} title={rule.id ? `Règle — ${rule.name}` : 'Nouvelle règle de garantie'}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Nom *"><Input value={f.name} placeholder="Ex. Montres connectées" onChange={(e) => set('name', e.target.value)} /></Field></div>
        <Field label="Catégorie">
          <Select value={f.categoryId ?? ''} onChange={(e) => set('categoryId', e.target.value || null)}>
            <option value="">Toutes catégories</option>
            {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="État de l'appareil">
          <Select value={f.condition ?? ''} onChange={(e) => set('condition', (e.target.value || null) as Condition | null)}>
            <option value="">Tous états</option>
            {(Object.keys(conditionLabel) as Condition[]).map((c) => <option key={c} value={c}>{conditionLabel[c]}</option>)}
          </Select>
        </Field>
        <Field label="Durée (mois)"><Input type="number" min={0} max={60} value={f.durationMonths} onChange={(e) => set('durationMonths', Number(e.target.value))} /></Field>
        <Field label="Type">
          <Select value={f.warrantyType} onChange={(e) => set('warrantyType', e.target.value)}>
            {Object.entries(TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        <div className="sm:col-span-2"><Field label="Conditions imprimées sur le reçu">
          <textarea className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100" rows={3}
            value={f.conditionsText ?? ''} onChange={(e) => set('conditionsText', e.target.value)} />
        </Field></div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.isActive} onChange={(e) => set('isActive', e.target.checked)} />Règle active</label>
        <div className="sm:col-span-2"><ErrorBox message={err} /></div>
        <div className="flex justify-end gap-2 sm:col-span-2"><Button variant="secondary" onClick={onClose}>Annuler</Button><Button onClick={save}>Enregistrer</Button></div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
function Roles() {
  const api = useApi()
  const { data, error, loading, reload } = useAsync(() => api.listRolesPermissions(), [api])
  const [sel, setSel] = useState<string | null>(null)
  const [draft, setDraft] = useState<Set<string> | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const role: RoleDetail | undefined = data?.roles.find((r) => r.id === sel) ?? data?.roles[0]
  const modules = useMemo(() => {
    const m = new Map<string, NonNullable<typeof data>['permissions']>()
    for (const p of data?.permissions ?? []) m.set(p.module, [...(m.get(p.module) ?? []), p])
    return [...m.entries()]
  }, [data])
  if (error) return <ErrorBox message={error} />
  if (loading && !data) return <Spinner />
  if (!data || !role) return <Empty>Aucun rôle.</Empty>
  const locked = role.code === 'admin'
  const current = draft ?? new Set(role.permissions)
  const dirty = draft != null && (draft.size !== role.permissions.length || role.permissions.some((p) => !draft.has(p)))
  const choose = (id: string) => { setSel(id); setDraft(null); setErr(null); setMsg(null) }
  const toggle = (code: string) => { const n = new Set(current); if (n.has(code)) n.delete(code); else n.add(code); setDraft(n) }
  const save = async () => {
    setErr(null); setMsg(null)
    try { await api.setRolePermissions(role.id, [...current]); setDraft(null); setMsg('Autorisations enregistrées. Les employés concernés les obtiennent à leur prochaine connexion.'); reload() }
    catch (e) { setErr((e as Error).message) }
  }
  return (
    <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
      <Card className="h-fit p-2">
        {data.roles.map((r) => (
          <button key={r.id} onClick={() => choose(r.id)}
            className={cx('flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm', r.id === role.id ? 'bg-brand-50 font-medium text-brand-700' : 'hover:bg-slate-50')}>
            <span>{r.name}</span><span className="text-xs text-slate-400">{r.members} pers.</span>
          </button>
        ))}
        <button onClick={() => setCreating(true)} className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-brand-700 hover:bg-slate-50"><Plus size={14} />Nouveau rôle</button>
      </Card>
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">{role.name}</h2>
            <p className="text-xs text-slate-500">{current.size} autorisation(s) sur {data.permissions.length}{role.isSystem ? ' · rôle par défaut' : ' · rôle personnalisé'}</p>
          </div>
          {locked ? <Badge tone="blue"><Lock size={12} />Toutes les autorisations, non modifiable</Badge>
                  : <Button disabled={!dirty} onClick={save}><Save size={16} />Enregistrer</Button>}
        </div>
        <ErrorBox message={err} />
        {msg && <p className="mb-3 text-sm text-emerald-700">{msg}</p>}
        <div className="grid gap-4 md:grid-cols-2">
          {modules.map(([mod, perms]) => (
            <div key={mod} className="rounded-xl border border-slate-200 p-3">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{MODULE_LABEL[mod] ?? mod}</div>
              <ul className="space-y-1.5">
                {perms.map((p) => (
                  <li key={p.code}>
                    <label className={cx('flex items-start gap-2 text-sm', locked ? 'cursor-default' : 'cursor-pointer')}>
                      <input type="checkbox" className="mt-0.5" disabled={locked} checked={current.has(p.code)} onChange={() => toggle(p.code)} />
                      <span>{p.description}{p.isSensitive && <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">sensible</span>}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Card>
      {creating && <NewRoleModal roles={data.roles} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); reload(); choose(id) }} />}
    </div>
  )
}

function NewRoleModal({ roles, onClose, onCreated }: { roles: RoleDetail[]; onClose: () => void; onCreated: (id: string) => void }) {
  const api = useApi()
  const [name, setName] = useState('')
  const [copy, setCopy] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const save = async () => { setErr(null); try { onCreated(await api.createRole(name, copy || undefined)) } catch (e) { setErr((e as Error).message) } }
  return (
    <Modal open onClose={onClose} title="Nouveau rôle">
      <div className="space-y-4">
        <Field label="Nom du rôle"><Input value={name} placeholder="Ex. Livreur, Technicien SAV" onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Partir des autorisations de">
          <Select value={copy} onChange={(e) => setCopy(e.target.value)}>
            <option value="">Aucune (rôle vide)</option>
            {roles.filter((r) => r.code !== 'admin').map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
        <ErrorBox message={err} />
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Annuler</Button><Button disabled={!name.trim()} onClick={save}>Créer</Button></div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
const TABLE_LABEL: Record<string, string> = {
  sales: 'Vente', sale_items: 'Ligne de vente', expenses: 'Dépense', employees: 'Employé', roles: 'Rôle', role_permissions: 'Autorisation', profiles: 'Compte',
  settings: 'Paramètre', organizations: 'Entreprise', warranty_rules: 'Règle de garantie', product_variants: 'Article', products: 'Produit',
  serial_numbers: 'IMEI', sales_targets: 'Objectif', service_tickets: 'Dossier SAV', purchases: 'Achat', customers: 'Client', financial_accounts: 'Compte',
}
const ACTION_LABEL: Record<string, string> = {
  INSERT: 'Création', UPDATE: 'Modification', DELETE: 'Suppression', 'sale.cancel': 'Annulation de vente', 'expense.cancel': 'Annulation de dépense',
  'role.permissions': 'Autorisations modifiées',
}
const FIELD_LABEL: Record<string, string> = {
  commission_rate: 'Taux de commission', commissionRate: 'Taux de commission', sale_price: 'Prix de vente', salePrice: 'Prix de vente', promo_price: 'Prix promo',
  promoPrice: 'Prix promo', cost_price: 'Coût', status: 'Statut', job_title: 'Fonction', jobTitle: 'Fonction', roleName: 'Rôle', role_id: 'Rôle',
  is_active: 'Actif', duration_months: 'Durée (mois)', months: 'Durée (mois)', maxDiscountPercent: 'Remise maximale', value: 'Valeur', permissions: 'Autorisations',
  revenueTarget: 'Objectif CA', revenue_target: 'Objectif CA', unitsTarget: 'Objectif articles', units_target: 'Objectif articles', marginTarget: 'Objectif marge',
}
function fmtVal(v: unknown): string {
  if (v == null || v === '') return '∅'
  if (typeof v === 'number') return v >= 1000 ? money(v) : String(v)
  if (typeof v === 'boolean') return v ? 'oui' : 'non'
  if (Array.isArray(v)) return `${v.length} élément(s)`
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 80)
  return String(v).slice(0, 80)
}
function describe(c: AuditEntry['changes'][number]) {
  if (Array.isArray(c.old) && Array.isArray(c.new)) {
    const add = (c.new as string[]).filter((x) => !(c.old as string[]).includes(x)), rem = (c.old as string[]).filter((x) => !(c.new as string[]).includes(x))
    return [add.length ? `+ ${add.join(', ')}` : '', rem.length ? `− ${rem.join(', ')}` : ''].filter(Boolean).join(' ; ') || 'inchangé'
  }
  return `${FIELD_LABEL[c.field] ?? c.field} : ${fmtVal(c.old)} → ${fmtVal(c.new)}`
}

function Audit() {
  const api = useApi()
  const [table, setTable] = useState('')
  const [rows, setRows] = useState<AuditEntry[]>([])
  const [more, setMore] = useState(true)
  const first = useAsync(() => api.listAudit({ limit: 50, table: table || undefined }), [api, table])
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { if (first.data) { setRows(first.data); setMore(first.data.length === 50) } }, [first.data])
  const loadMore = async () => {
    setErr(null)
    try { const next = await api.listAudit({ limit: 50, before: rows[rows.length - 1]?.id, table: table || undefined }); setRows([...rows, ...next]); setMore(next.length === 50) }
    catch (e) { setErr((e as Error).message) }
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">Chaque modification sensible est enregistrée avec son auteur ; le journal ne peut être ni modifié ni supprimé.</p>
        <Select className="w-56" value={table} onChange={(e) => setTable(e.target.value)} aria-label="Filtrer">
          <option value="">Tous les éléments</option>
          {Object.entries(TABLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
      </div>
      <ErrorBox message={first.error ?? err} />
      <Card>
        {first.loading && !first.data ? <Spinner /> : !rows.length ? <Empty>Aucune entrée.</Empty> : (
          <Table head={['Date', 'Auteur', 'Action', 'Élément', 'Détail']}>
            {rows.map((a) => (
              <tr key={a.id}>
                <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">{dateTime(a.createdAt)}</td>
                <td className="px-4 py-2.5">{a.actorName ?? 'Système'}</td>
                <td className="px-4 py-2.5"><Badge tone={a.action.includes('cancel') || a.action === 'DELETE' ? 'red' : a.action === 'INSERT' ? 'green' : 'blue'}>{ACTION_LABEL[a.action] ?? a.action}</Badge></td>
                <td className="px-4 py-2.5">{TABLE_LABEL[a.tableName ?? ''] ?? a.tableName}<div className="font-mono text-[11px] text-slate-400">{a.label}</div></td>
                <td className="max-w-md px-4 py-2.5 text-xs text-slate-600">{a.changes.slice(0, 4).map((c, i) => <div key={i}>{describe(c)}</div>)}{a.changes.length > 4 && <div className="text-slate-400">+ {a.changes.length - 4} autre(s)</div>}</td>
              </tr>
            ))}
          </Table>
        )}
        {more && rows.length > 0 && <div className="border-t border-slate-100 p-3 text-center"><Button variant="ghost" onClick={loadMore}>Afficher plus</Button></div>}
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------------------
function Shopify() {
  const api = useApi()
  const log = useAsync(() => api.listSyncLog(), [api])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const sync = async () => {
    setBusy(true); setErr(null); setMsg(null)
    try { const r = await api.runShopifySync(); setMsg(`${r.updated} article(s) mis à jour sur Shopify${r.skipped ? `, ${r.skipped} SKU absent(s) de la boutique en ligne` : ''}.`); log.reload() }
    catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const last = log.data?.[0]
  return (
    <div className="space-y-4">
      <Card className="grid gap-4 p-5 md:grid-cols-[1fr_auto] md:items-center">
        <div className="space-y-1 text-sm text-slate-700">
          <div className="font-semibold">idebatech.com (Shopify)</div>
          <p>IDEBA OS est la référence du stock. Les commandes web arrivent automatiquement (webhook signé) dans <b>Commandes & livraisons</b> ; les disponibilités (stock − réservations) sont publiées sur Shopify par SKU.</p>
          <p className="text-xs text-slate-500">Dernier échange : {last ? `${dateTime(last.createdAt)} — ${last.message ?? last.status}` : 'aucun'}</p>
        </div>
        <Button disabled={busy} onClick={sync}><RefreshCw size={16} className={cx(busy && 'animate-spin')} />Publier les stocks</Button>
      </Card>
      <ErrorBox message={err ?? log.error} />
      {msg && <p className="text-sm text-emerald-700">{msg}</p>}
      <Card>
        {log.loading && !log.data ? <Spinner /> : !log.data?.length ? <Empty>Aucun échange avec Shopify pour l'instant.</Empty> : (
          <Table head={['Date', 'Sens', 'Objet', 'Statut', 'Message']}>
            {log.data.map((l) => (
              <tr key={l.id}>
                <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">{dateTime(l.createdAt)}</td>
                <td className="px-4 py-2.5">{l.direction === 'pull' ? 'Shopify → IDEBA' : 'IDEBA → Shopify'}</td>
                <td className="px-4 py-2.5">{({ order: 'Commande', inventory: 'Stocks', product: 'Produit' } as Record<string, string>)[l.entity] ?? l.entity}</td>
                <td className="px-4 py-2.5"><Badge tone={l.status === 'success' ? 'green' : l.status === 'error' ? 'red' : 'neutral'}>{({ success: 'Réussi', error: 'Erreur', skipped: 'Ignoré' } as Record<string, string>)[l.status] ?? l.status}</Badge></td>
                <td className="px-4 py-2.5 text-xs text-slate-600">{l.message}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  )
}
