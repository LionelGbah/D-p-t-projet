import { Download, FileUp, PackagePlus, Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Table } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { conditionLabel, date, money, serialStatusLabel } from '../lib/format'
import type { Condition, NewProductInput, VariantStock } from '../lib/types'
import { useAsync } from '../lib/useAsync'
import { ImportModal } from '../components/ImportModal'
import { CATALOG_ALIASES, CATALOG_COLUMNS, CATALOG_TEMPLATE } from '../lib/csv'
import { StockEntryModal } from './Stock'

export function StockBadge({ v }: { v: VariantStock }) {
  if (v.stockStatus === 'out') return <Badge tone="red">Rupture</Badge>
  if (v.stockStatus === 'low') return <Badge tone="amber">Faible · {v.available}</Badge>
  return <Badge tone="green">{v.available} dispo.</Badge>
}

export function downloadCsv(name: string, rows: (string | number | null)[][]) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
  a.download = name; a.click(); URL.revokeObjectURL(a.href)
}

export default function Products() {
  const api = useApi()
  const { can } = useAuth()
  const [params] = useSearchParams()
  const { data, error, loading, reload } = useAsync(() => api.listVariants(), [api])
  const categories = useAsync(() => api.listCategories(), [api])
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [cond, setCond] = useState('')
  const [avail, setAvail] = useState(params.get('stock') === 'alert' ? 'alert' : '')
  const [creating, setCreating] = useState(false)
  const [importing, setImporting] = useState(false)
  const [selected, setSelected] = useState<VariantStock | null>(null)
  const [entryFor, setEntryFor] = useState<VariantStock | null>(null)

  const rows = useMemo(() => (data ?? []).filter((v) => {
    const s = q.trim().toLowerCase()
    return (!s || [v.productName, v.sku, v.brand, v.barcode].some((x) => x?.toLowerCase().includes(s)))
      && (!cat || v.categoryId === cat) && (!cond || v.condition === cond)
      && (!avail || (avail === 'in' ? v.available > 0 : avail === 'alert' ? v.stockStatus !== 'ok' : v.available <= 0))
  }), [data, q, cat, cond, avail])

  const showCost = rows.some((r) => r.costPrice != null)

  const exportCsv = () => downloadCsv(`catalogue-ideba-${new Date().toISOString().slice(0, 10)}.csv`, [
    ['SKU', 'Produit', 'Marque', 'Catégorie', 'Stockage', 'Couleur', 'État', 'Prix de vente', 'Prix promo', ...(showCost ? ['Coût moyen'] : []), 'Stock', 'Disponible'],
    ...rows.map((v) => [v.sku, v.productName, v.brand, v.categoryName, v.storage, v.color, conditionLabel[v.condition], v.salePrice, v.promoPrice,
      ...(showCost ? [v.costPrice] : []), v.onHand, v.available]),
  ])

  return (
    <>
      <PageHeader title="Produits" subtitle={data ? `${data.length} références · ${rows.length} affichées` : undefined}
        actions={<>
          {can('products.import') && <Button variant="secondary" onClick={exportCsv}><Download size={16} />Exporter</Button>}
          {can('products.import') && <Button variant="secondary" onClick={() => setImporting(true)}><FileUp size={16} />Importer</Button>}
          {can('products.manage') && <Button onClick={() => setCreating(true)}><Plus size={16} />Nouveau produit</Button>}
        </>} />

      <Card>
        <div className="grid gap-2 border-b border-slate-100 p-4 sm:grid-cols-[1fr_auto_auto_auto]">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input placeholder="Rechercher par nom, référence, marque, code-barres…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
          </div>
          <Select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Catégorie">
            <option value="">Toutes catégories</option>
            {categories.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select value={cond} onChange={(e) => setCond(e.target.value)} aria-label="État">
            <option value="">Tous états</option>
            {Object.entries(conditionLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
          <Select value={avail} onChange={(e) => setAvail(e.target.value)} aria-label="Disponibilité">
            <option value="">Toute disponibilité</option><option value="in">En stock</option><option value="alert">Faible ou rupture</option><option value="out">Rupture</option>
          </Select>
        </div>
        <ErrorBox message={error} />
        {loading && !data ? <Spinner /> : rows.length === 0 ? <Empty>Aucun produit ne correspond à ces critères.</Empty> : (
          <Table head={['Produit', 'Catégorie', 'État', 'Prix de vente', ...(showCost ? ['Coût moyen', 'Marge unit.'] : []), 'Stock', '']}>
            {rows.map((v) => {
              const price = v.promoPrice ?? v.salePrice
              return (
                <tr key={v.variantId} className="cursor-pointer hover:bg-slate-50/70" onClick={() => setSelected(v)}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-ink">{v.productName}</div>
                    <div className="text-xs text-slate-500">{[v.brand, v.storage, v.color].filter(Boolean).join(' · ')} · <span className="font-mono">{v.sku}</span></div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{v.categoryName}</td>
                  <td className="px-4 py-3"><Badge>{conditionLabel[v.condition]}</Badge></td>
                  <td className="tabular whitespace-nowrap px-4 py-3">{money(price)}{v.promoPrice != null && <div className="text-xs text-slate-400 line-through">{money(v.salePrice)}</div>}</td>
                  {showCost && <td className="tabular whitespace-nowrap px-4 py-3 text-slate-600">{money(v.costPrice)}</td>}
                  {showCost && <td className="tabular whitespace-nowrap px-4 py-3 text-slate-600">{v.costPrice ? `${Math.round(((price - v.costPrice) / price) * 100)} %` : '—'}</td>}
                  <td className="px-4 py-3"><StockBadge v={v} /></td>
                  <td className="px-4 py-3 text-right">
                    {can('stock.entry') && <Button variant="ghost" className="px-2 py-1.5" title="Entrée en stock" aria-label="Entrée en stock"
                      onClick={(e) => { e.stopPropagation(); setEntryFor(v) }}><PackagePlus size={16} /></Button>}
                  </td>
                </tr>
              )
            })}
          </Table>
        )}
      </Card>

      <NewProductModal open={creating} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); reload() }} />
      {selected && <ProductDetail v={selected} onClose={() => setSelected(null)} onChanged={() => { setSelected(null); reload() }} />}
      {importing && (
        <ImportModal title="Importer le catalogue et le stock d'ouverture" columns={CATALOG_COLUMNS} aliases={CATALOG_ALIASES} template={CATALOG_TEMPLATE} templateName="modele-catalogue-ideba.csv"
          intro={<>
            <p>Une ligne par référence (SKU). Colonnes : <b>categorie, nom, sku, prix_vente</b> obligatoires ; marque, stockage, couleur, etat (neuf, quasi neuf, seconde main), code_barres, prix_promo, cout, seuil_alerte, quantite, imei.</p>
            <p className="mt-1">Appareils suivis à l'unité : listez les IMEI dans la colonne <b>imei</b>, séparés par « | » (la quantité est le nombre d'IMEI). Accessoires : renseignez <b>quantite</b>. Le coût d'achat est obligatoire dès qu'il y a du stock. Depuis Excel : « Enregistrer sous → CSV UTF-8 ».</p>
          </>}
          run={(rows, dry) => api.importCatalog(rows, dry)}
          summary={(r, done) => <p className="text-sm">{done ? 'Importés' : 'Prêts à importer'} : <b>{r.products}</b> produit(s), <b>{r.variants}</b> référence(s), <b>{r.units}</b> unité(s) en stock dont <b>{r.imeis}</b> IMEI, valeur au coût <b>{money(r.costValue)}</b>.</p>}
          onClose={() => setImporting(false)} onDone={() => { setImporting(false); reload() }} />
      )}
      {entryFor && <StockEntryModal variant={entryFor} onClose={() => setEntryFor(null)} onDone={() => { setEntryFor(null); reload() }} />}
    </>
  )
}

function NewProductModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const api = useApi()
  const categories = useAsync(() => api.listCategories(), [api])
  const empty: NewProductInput = { name: '', brand: '', categoryId: '', isSerialized: true, sku: '', condition: 'new', salePrice: 0, alertThreshold: 2 }
  const [f, setF] = useState<NewProductInput>(empty)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof NewProductInput>(k: K, v: NewProductInput[K]) => setF((x) => ({ ...x, [k]: v }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null)
    try { await api.createProduct(f); setF(empty); onCreated() } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  const suggestSku = () => set('sku', [f.brand.slice(0, 3), f.name.replace(/\s+/g, '').slice(0, 8), f.storage?.replace(/\D/g, ''), f.condition === 'new' ? 'N' : f.condition === 'like_new' ? 'QN' : 'SM']
    .filter(Boolean).join('-').toUpperCase())

  return (
    <Modal open={open} onClose={onClose} title="Nouveau produit" wide>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nom du produit *"><Input required value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="iPhone 15 Pro" /></Field>
        <Field label="Marque *"><Input required value={f.brand} onChange={(e) => set('brand', e.target.value)} placeholder="Apple" /></Field>
        <Field label="Catégorie *">
          <Select required value={f.categoryId} onChange={(e) => {
            const c = categories.data?.find((x) => x.id === e.target.value)
            setF((x) => ({ ...x, categoryId: e.target.value, isSerialized: c?.isSerializedDefault ?? x.isSerialized }))
          }}>
            <option value="">Choisir…</option>
            {categories.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="État *">
          <Select value={f.condition} onChange={(e) => set('condition', e.target.value as Condition)}>
            {Object.entries(conditionLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Capacité de stockage"><Input value={f.storage ?? ''} onChange={(e) => set('storage', e.target.value)} placeholder="256 Go" /></Field>
        <Field label="Couleur"><Input value={f.color ?? ''} onChange={(e) => set('color', e.target.value)} placeholder="Titane naturel" /></Field>
        <Field label="Référence interne (SKU) *">
          <div className="flex gap-2"><Input required value={f.sku} onChange={(e) => set('sku', e.target.value)} className="font-mono" />
            <Button type="button" variant="secondary" onClick={suggestSku}>Générer</Button></div>
        </Field>
        <Field label="Code-barres"><Input value={f.barcode ?? ''} onChange={(e) => set('barcode', e.target.value)} /></Field>
        <Field label="Prix de vente (FCFA) *"><Input required type="number" min={0} step={500} value={f.salePrice || ''} onChange={(e) => set('salePrice', Number(e.target.value))} /></Field>
        <Field label="Prix promotionnel (FCFA)"><Input type="number" min={0} step={500} value={f.promoPrice ?? ''} onChange={(e) => set('promoPrice', e.target.value ? Number(e.target.value) : null)} /></Field>
        <Field label="Seuil d'alerte"><Input type="number" min={0} value={f.alertThreshold} onChange={(e) => set('alertThreshold', Number(e.target.value))} /></Field>
        <Field label="Garantie spécifique (mois)" hint="Vide = règles de garantie de la catégorie"><Input type="number" min={0} value={f.warrantyMonths ?? ''} onChange={(e) => set('warrantyMonths', e.target.value ? Number(e.target.value) : null)} /></Field>
        <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 sm:col-span-2">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={f.isSerialized} onChange={(e) => set('isSerialized', e.target.checked)} />
          <span className="text-sm"><span className="font-medium">Suivi individuel (IMEI / numéro de série)</span>
            <span className="block text-xs text-slate-500">Chaque appareil est enregistré à l'unité avec son prix d'achat et retrouvable après la vente.</span></span>
        </label>
        <Field label="Description"><Input value={f.description ?? ''} onChange={(e) => set('description', e.target.value)} /></Field>
        <p className="self-end text-xs text-slate-500">Le prix d'achat est enregistré à l'entrée en stock (coût réel par appareil ou coût moyen pondéré).</p>
        <div className="sm:col-span-2"><ErrorBox message={error} /></div>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button type="button" variant="secondary" onClick={onClose}>Annuler</Button>
          <Button disabled={busy}>Créer le produit</Button>
        </div>
      </form>
    </Modal>
  )
}

function ProductDetail({ v, onClose, onChanged }: { v: VariantStock; onClose: () => void; onChanged: () => void }) {
  const api = useApi()
  const { can } = useAuth()
  const serials = useAsync(() => (v.isSerialized ? api.listSerials(v.variantId) : Promise.resolve([])), [api, v.variantId])
  const movements = useAsync(() => (can('stock.view') ? api.listMovements(v.variantId) : Promise.resolve([])), [api, v.variantId])
  const [price, setPrice] = useState(v.salePrice)
  const [promo, setPromo] = useState<number | null>(v.promoPrice)
  const [error, setError] = useState<string | null>(null)

  const savePrice = async () => {
    try { await api.updateVariantPrice(v.variantId, price, promo); onChanged() } catch (e) { setError((e as Error).message) }
  }

  return (
    <Modal open onClose={onClose} title={v.productName} wide>
      <div className="mb-4 flex flex-wrap gap-2 text-sm text-slate-600">
        <Badge>{v.categoryName}</Badge><Badge>{conditionLabel[v.condition]}</Badge>
        {v.storage && <Badge>{v.storage}</Badge>}{v.color && <Badge>{v.color}</Badge>}<StockBadge v={v} />
        <span className="font-mono text-xs leading-6">{v.sku}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Card className="p-3"><div className="text-xs text-slate-500">En stock</div><div className="tabular text-lg font-semibold">{v.onHand}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-500">Réservé</div><div className="tabular text-lg font-semibold">{v.reserved}</div></Card>
        {v.costPrice != null && <Card className="p-3"><div className="text-xs text-slate-500">Coût moyen</div><div className="tabular text-lg font-semibold">{money(v.costPrice)}</div></Card>}
        {v.stockValue != null && <Card className="p-3"><div className="text-xs text-slate-500">Valeur du stock</div><div className="tabular text-lg font-semibold">{money(v.stockValue)}</div></Card>}
      </div>

      {can('products.manage') && (
        <div className="mt-5 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <Field label="Prix de vente"><Input type="number" value={price} onChange={(e) => setPrice(Number(e.target.value))} /></Field>
          <Field label="Prix promotionnel"><Input type="number" value={promo ?? ''} onChange={(e) => setPromo(e.target.value ? Number(e.target.value) : null)} /></Field>
          <Button variant="secondary" onClick={savePrice} disabled={price === v.salePrice && promo === v.promoPrice}>Mettre à jour</Button>
          <p className="text-xs text-slate-400 sm:col-span-3">Chaque changement de prix est historisé (table price_history).</p>
        </div>
      )}
      <ErrorBox message={error} />

      {v.isSerialized && (
        <section className="mt-6">
          <h3 className="mb-2 text-sm font-semibold">Appareils (IMEI / n° de série)</h3>
          <Card>{serials.loading ? <Spinner /> : !serials.data?.length ? <Empty>Aucun appareil enregistré.</Empty> : (
            <div className="max-h-64 overflow-y-auto">
              <Table head={['IMEI 1', 'IMEI 2 / Série', 'Entrée', 'Statut']}>
                {serials.data.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2 font-mono text-xs">{s.imei1 ?? '—'}</td>
                    <td className="px-4 py-2 font-mono text-xs">{s.imei2 ?? s.serialNumber ?? '—'}</td>
                    <td className="px-4 py-2 text-xs text-slate-500">{date(s.receivedAt)}</td>
                    <td className="px-4 py-2"><Badge tone={s.status === 'available' ? 'green' : s.status === 'sold' ? 'blue' : 'amber'}>{serialStatusLabel[s.status]}</Badge></td>
                  </tr>
                ))}
              </Table>
            </div>)}
          </Card>
        </section>
      )}

      {can('stock.view') && (
        <section className="mt-6">
          <h3 className="mb-2 text-sm font-semibold">Derniers mouvements</h3>
          <Card className="max-h-56 overflow-y-auto">
            {!movements.data?.length ? <Empty>Aucun mouvement.</Empty> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {movements.data.slice(0, 30).map((m) => (
                  <li key={m.id} className="flex items-center justify-between px-4 py-2">
                    <span className="text-slate-600">{date(m.occurredAt)} · {m.reference}</span>
                    <span className={m.quantity > 0 ? 'tabular font-medium text-emerald-700' : 'tabular font-medium text-slate-700'}>{m.quantity > 0 ? '+' : ''}{m.quantity}</span>
                  </li>
                ))}
              </ul>)}
          </Card>
        </section>
      )}
    </Modal>
  )
}
