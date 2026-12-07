import { Minus, Plus, Search, Trash2, UserPlus, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge, Button, Card, cx, Empty, ErrorBox, Field, Input, Modal, Select, Spinner } from '../components/ui'
import { useApi, useAuth } from '../lib/auth'
import { channelLabel, conditionLabel, methodAccountType, money, paymentLabel, variantLabel } from '../lib/format'
import type { Customer, PaymentMethod, SalesChannel, Serial, VariantStock } from '../lib/types'
import { useAsync } from '../lib/useAsync'
import { NewCustomerForm } from './Customers'
import { ReceiptModal } from './Sales'

interface Line { key: string; v: VariantStock; serial?: Serial; quantity: number; unitPrice: number; discount: number }
interface Pay { method: PaymentMethod; amount: number; ref: string }

const METHODS: PaymentMethod[] = ['cash', 'orange_money', 'mtn_momo', 'wave', 'bank_transfer']

export default function POS() {
  const api = useApi()
  const { can } = useAuth()
  // Décision DG : seul le Directeur général accorde des remises
  const canDiscount = can('sales.discount.override')
  const variants = useAsync(() => api.listVariants(), [api])
  const customers = useAsync(() => api.listCustomers(), [api])
  const accounts = useAsync(() => api.listAccounts(), [api])

  const [q, setQ] = useState('')
  const [cart, setCart] = useState<Line[]>([])
  const [pickFor, setPickFor] = useState<VariantStock | null>(null)
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [custQuery, setCustQuery] = useState('')
  const [newCustomer, setNewCustomer] = useState(false)
  const [channel, setChannel] = useState<SalesChannel>('store')
  const [delivery, setDelivery] = useState(0)
  const [pays, setPays] = useState<Pay[]>([{ method: 'cash', amount: 0, ref: '' }])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [receiptId, setReceiptId] = useState<string | null>(null)
  const [mobileCart, setMobileCart] = useState(false)

  const results = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (variants.data ?? []).filter((v) => !s || [v.productName, v.sku, v.brand, v.barcode, v.categoryName].some((x) => x?.toLowerCase().includes(s)))
      .sort((a, b) => Number(b.available > 0) - Number(a.available > 0)).slice(0, 60)
  }, [variants.data, q])

  const subtotal = cart.reduce((a, l) => a + l.unitPrice * l.quantity - l.discount, 0)
  const total = subtotal + delivery
  const listTotal = cart.reduce((a, l) => a + (l.v.promoPrice ?? l.v.salePrice) * l.quantity, 0)
  const discount = listTotal - subtotal
  const paid = pays.reduce((a, p) => a + (p.amount || 0), 0)
  const balance = total - paid

  const add = (v: VariantStock, serial?: Serial) => {
    setError(null)
    if (v.isSerialized && !serial) { setPickFor(v); return }
    const inCart = cart.filter((l) => l.v.variantId === v.variantId).reduce((a, l) => a + l.quantity, 0)
    if (inCart + 1 > v.available) { setError(`Stock insuffisant pour « ${v.productName} » (${v.available} disponible)`); return }
    setCart((c) => {
      if (!serial) {
        const existing = c.find((l) => l.v.variantId === v.variantId)
        if (existing) return c.map((l) => (l === existing ? { ...l, quantity: l.quantity + 1 } : l))
      }
      return [...c, { key: crypto.randomUUID(), v, serial, quantity: 1, unitPrice: v.promoPrice ?? v.salePrice, discount: 0 }]
    })
    // Paiement unique : le montant suit le total
    setPays((p) => (p.length === 1 ? [{ ...p[0], amount: 0 }] : p))
  }
  const update = (key: string, patch: Partial<Line>) => setCart((c) => c.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const remove = (key: string) => setCart((c) => c.filter((l) => l.key !== key))

  const custResults = useMemo(() => {
    const s = custQuery.trim().toLowerCase()
    if (s.length < 2) return []
    return (customers.data ?? []).filter((c) => [c.firstName, c.lastName, c.phone].some((x) => x?.toLowerCase().includes(s))).slice(0, 6)
  }, [customers.data, custQuery])

  const accountFor = (m: PaymentMethod) => accounts.data?.find((a) => a.accountType === methodAccountType[m])?.id

  // Paiement unique sans montant saisi = paiement intégral
  const effectivePays = pays.length === 1 && !pays[0].amount ? [{ ...pays[0], amount: total }] : pays.filter((p) => p.amount > 0)
  const effectivePaid = effectivePays.reduce((a, p) => a + p.amount, 0)

  const confirm = async () => {
    setBusy(true); setError(null)
    try {
      const payments = effectivePays.map((p) => {
        const accountId = accountFor(p.method)
        if (!accountId) throw new Error(`Aucun compte de trésorerie configuré pour ${paymentLabel[p.method]}`)
        return { method: p.method, accountId, amount: p.amount, externalReference: p.ref || undefined }
      })
      const r = await api.createSale({
        customerId: customer?.id ?? null, channel, withDelivery: delivery > 0, deliveryFee: delivery,
        items: cart.map((l) => ({ variantId: l.v.variantId, serialNumberId: l.serial?.id, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount })),
        payments,
      })
      setReceiptId(r.saleId)
      setCart([]); setCustomer(null); setDelivery(0); setPays([{ method: 'cash', amount: 0, ref: '' }]); setMobileCart(false)
      variants.reload(); customers.reload()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  const cartPanel = (
    <div className="flex h-full flex-col">
      {/* Client */}
      <div className="border-b border-slate-100 p-4">
        <div className="mb-2 flex items-center justify-between"><span className="text-xs font-medium text-slate-500">Client</span>
          <button className="text-xs font-medium text-brand-600 hover:underline" onClick={() => setNewCustomer(true)}><UserPlus size={12} className="mr-1 inline" />Nouveau</button></div>
        {customer ? (
          <div className="flex items-center justify-between rounded-xl bg-brand-50 px-3 py-2 text-sm">
            <span><span className="font-medium">{[customer.firstName, customer.lastName].filter(Boolean).join(' ')}</span> <span className="text-slate-500">· {customer.phone}</span></span>
            <button onClick={() => setCustomer(null)} aria-label="Retirer le client"><X size={14} /></button>
          </div>
        ) : (
          <div className="relative">
            <Input placeholder="Téléphone ou nom (facultatif)" value={custQuery} onChange={(e) => setCustQuery(e.target.value)} />
            {custResults.length > 0 && (
              <ul className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                {custResults.map((c) => (
                  <li key={c.id}><button className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => { setCustomer(c); setCustQuery('') }}>
                    {[c.firstName, c.lastName].filter(Boolean).join(' ')} <span className="text-slate-500">· {c.phone}</span>
                    {c.balanceDue > 0 && <span className="ml-2"><Badge tone="amber">doit {money(c.balanceDue)}</Badge></span>}
                  </button></li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Panier */}
      <div className="flex-1 overflow-y-auto">
        {!cart.length ? <Empty>Panier vide — sélectionnez un produit.</Empty> : (
          <ul className="divide-y divide-slate-100">
            {cart.map((l) => (
              <li key={l.key} className="p-4">
                <div className="flex justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{variantLabel(l.v)}</div>
                    {l.serial && <div className="font-mono text-xs text-slate-500">IMEI {l.serial.imei1 ?? l.serial.serialNumber}</div>}
                  </div>
                  <button onClick={() => remove(l.key)} className="text-slate-400 hover:text-red-600" aria-label="Retirer"><Trash2 size={16} /></button>
                </div>
                <div className="mt-2 grid grid-cols-[auto_1fr_1fr] items-center gap-2">
                  {l.serial ? <span className="w-[88px] text-center text-xs text-slate-500">Qté 1</span> : (
                    <div className="flex items-center rounded-lg border border-slate-200">
                      <button className="p-1.5" onClick={() => l.quantity > 1 && update(l.key, { quantity: l.quantity - 1 })} aria-label="Moins"><Minus size={14} /></button>
                      <span className="tabular w-8 text-center text-sm">{l.quantity}</span>
                      <button className="p-1.5" onClick={() => (l.quantity < l.v.available ? update(l.key, { quantity: l.quantity + 1 }) : setError('Stock insuffisant'))} aria-label="Plus"><Plus size={14} /></button>
                    </div>
                  )}
                  {canDiscount ? (<>
                    <label className="text-[10px] text-slate-500">Prix unit.<Input type="number" className="py-1.5 text-sm" value={l.unitPrice} onChange={(e) => update(l.key, { unitPrice: Number(e.target.value) })} /></label>
                    <label className="text-[10px] text-slate-500">Remise<Input type="number" className="py-1.5 text-sm" value={l.discount || ''} onChange={(e) => update(l.key, { discount: Number(e.target.value) })} /></label>
                  </>) : (
                    <span className="tabular col-span-2 text-right text-sm font-medium">{money(l.unitPrice * l.quantity)}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Encaissement */}
      <div className="space-y-3 border-t border-slate-100 p-4">
        <div className="grid grid-cols-2 gap-2">
          <Select value={channel} onChange={(e) => setChannel(e.target.value as SalesChannel)} aria-label="Canal">
            {(['store', 'whatsapp', 'website', 'phone', 'social'] as SalesChannel[]).map((c) => <option key={c} value={c}>{channelLabel[c]}</option>)}
          </Select>
          <Input type="number" min={0} step={500} placeholder="Frais de livraison" value={delivery || ''} onChange={(e) => setDelivery(Number(e.target.value))} aria-label="Frais de livraison" />
        </div>

        {pays.map((p, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2">
            <Select value={p.method} onChange={(e) => setPays((ps) => ps.map((x, j) => (j === i ? { ...x, method: e.target.value as PaymentMethod } : x)))} aria-label="Moyen de paiement">
              {METHODS.map((m) => <option key={m} value={m}>{paymentLabel[m]}</option>)}
            </Select>
            <Input type="number" min={0} placeholder={pays.length === 1 ? `${total}` : 'Montant'} value={p.amount || ''}
              onChange={(e) => setPays((ps) => ps.map((x, j) => (j === i ? { ...x, amount: Number(e.target.value) } : x)))} aria-label="Montant" />
            {pays.length > 1 ? <button onClick={() => setPays((ps) => ps.filter((_, j) => j !== i))} className="px-1 text-slate-400" aria-label="Retirer le paiement"><X size={16} /></button> : <span />}
          </div>
        ))}
        <button className="text-xs font-medium text-brand-600 hover:underline" onClick={() => setPays((ps) => [...ps, { method: 'wave', amount: Math.max(0, balance), ref: '' }])}>+ Paiement mixte</button>

        <dl className="space-y-1 text-sm">
          {discount > 0 && <div className="flex justify-between text-slate-500"><dt>Remise</dt><dd className="tabular">− {money(discount)}</dd></div>}
          {delivery > 0 && <div className="flex justify-between text-slate-500"><dt>Livraison</dt><dd className="tabular">{money(delivery)}</dd></div>}
          <div className="flex justify-between text-base font-semibold"><dt>Total</dt><dd className="tabular">{money(total)}</dd></div>
          <div className="flex justify-between text-slate-500"><dt>Encaissé</dt><dd className="tabular">{money(effectivePaid)}</dd></div>
          {total - effectivePaid > 0 && (
            <div className="flex justify-between font-medium text-amber-700"><dt>Reste à payer {can('sales.credit') ? '(acompte / crédit)' : ''}</dt><dd className="tabular">{money(total - effectivePaid)}</dd></div>
          )}
          {effectivePaid > total && <div className="flex justify-between font-medium text-emerald-700"><dt>Monnaie à rendre</dt><dd className="tabular">{money(effectivePaid - total)}</dd></div>}
        </dl>
        <ErrorBox message={error} />
        <Button className="w-full py-3 text-base" disabled={!cart.length || busy || effectivePaid > total} onClick={confirm}>
          Confirmer la vente · {money(total)}
        </Button>
        {effectivePaid > total && <p className="text-center text-xs text-slate-500">Saisissez le montant exact encaissé (la monnaie rendue n'est pas un encaissement).</p>}
      </div>
    </div>
  )

  return (
    <div className="-mx-4 -mt-6 sm:-mx-6 lg:-mx-8 lg:-mt-8">
      <div className="grid lg:h-[100vh] lg:grid-cols-[1fr_400px]">
        {/* Catalogue */}
        <section className="min-w-0 p-4 sm:p-6 lg:overflow-y-auto">
          <div className="mb-4 flex items-center justify-between">
            <h1 className="text-2xl font-semibold tracking-tight">Caisse</h1>
          </div>
          <div className="relative mb-4">
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input autoFocus placeholder="Rechercher ou scanner un produit…" value={q} onChange={(e) => setQ(e.target.value)} className="py-3 pl-10 text-base" />
          </div>
          {variants.loading && !variants.data ? <Spinner /> : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {results.map((v) => (
                <button key={v.variantId} onClick={() => add(v)} disabled={v.available <= 0}
                  className={cx('rounded-2xl border bg-white p-4 text-left transition', v.available > 0 ? 'border-slate-200 hover:border-brand-400 hover:shadow-md' : 'cursor-not-allowed border-slate-100 opacity-50')}>
                  <div className="text-xs text-slate-500">{v.categoryName}</div>
                  <div className="mt-1 line-clamp-2 text-sm font-medium leading-snug">{v.productName}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{[v.storage, v.color, conditionLabel[v.condition]].filter(Boolean).join(' · ')}</div>
                  <div className="mt-3 flex flex-wrap items-end justify-between gap-x-2">
                    <span className="tabular whitespace-nowrap text-sm font-semibold text-brand-700">{money(v.promoPrice ?? v.salePrice)}</span>
                    <span className={cx('text-xs', v.stockStatus === 'ok' ? 'text-slate-400' : 'text-amber-600')}>{v.available} dispo</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Panier : colonne fixe sur ordinateur */}
        <aside className="hidden border-l border-slate-200 bg-white lg:block lg:h-[100vh]">{cartPanel}</aside>
      </div>

      {/* Panier : feuille sur tablette/smartphone */}
      <div className="fixed inset-x-0 bottom-16 z-20 px-4 sm:bottom-4 lg:hidden">
        <Button className="w-full py-3.5 text-base shadow-xl" onClick={() => setMobileCart(true)}>
          Panier ({cart.length}) · {money(total)}
        </Button>
      </div>
      <Modal open={mobileCart} onClose={() => setMobileCart(false)} title="Panier">{<div className="-m-6">{cartPanel}</div>}</Modal>

      {pickFor && <SerialPicker v={pickFor} exclude={cart.map((l) => l.serial?.id).filter(Boolean) as string[]}
        onPick={(s) => { add(pickFor, s); setPickFor(null) }} onClose={() => setPickFor(null)} />}
      <Modal open={newCustomer} onClose={() => setNewCustomer(false)} title="Nouveau client">
        <NewCustomerForm onCreated={(c) => { setCustomer(c); setNewCustomer(false); customers.reload() }} />
      </Modal>
      {receiptId && <ReceiptModal saleId={receiptId} onClose={() => setReceiptId(null)} />}
    </div>
  )
}

/** Sélection de l'appareil vendu (IMEI) : chaque appareil vendu reste traçable. */
function SerialPicker({ v, exclude, onPick, onClose }: { v: VariantStock; exclude: string[]; onPick: (s: Serial) => void; onClose: () => void }) {
  const api = useApi()
  const serials = useAsync(() => api.listSerials(v.variantId, true), [api, v.variantId])
  const [q, setQ] = useState('')
  const list = (serials.data ?? []).filter((s) => !exclude.includes(s.id) && (!q || [s.imei1, s.imei2, s.serialNumber].some((x) => x?.includes(q))))
  return (
    <Modal open onClose={onClose} title={`Choisir l'appareil — ${variantLabel(v)}`}>
      <Field label="Scanner ou saisir l'IMEI"><Input autoFocus value={q} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && list.length === 1) onPick(list[0]) }} /></Field>
      <Card className="mt-4 max-h-80 overflow-y-auto">
        {serials.loading ? <Spinner /> : !list.length ? <Empty>Aucun appareil disponible.</Empty> : (
          <ul className="divide-y divide-slate-100">
            {list.map((s) => (
              <li key={s.id}><button className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-brand-50" onClick={() => onPick(s)}>
                <span className="font-mono text-sm">{s.imei1 ?? s.serialNumber}{s.imei2 && <span className="block text-xs text-slate-500">{s.imei2}</span>}</span>
                <Badge>{conditionLabel[s.condition]}</Badge>
              </button></li>
            ))}
          </ul>
        )}
      </Card>
    </Modal>
  )
}
