/**
 * Mode démonstration : base de données locale (localStorage) qui reproduit
 * les règles métier des fonctions SQL (create_sale, cancel_sale, stock_entry…).
 * Sert au prototype et à la formation — jamais à la production.
 */
import type { Api } from './api'
import { DEMO_USERS, ROLES } from './roles'
import type {
  Category, Condition, CreateSaleInput, CreateSaleResult, Customer, CustomerStats, DashboardSummary, DeviceSearchResult,
  FinancialAccount, MovementType, NewProductInput, PaymentMethod, RoleCode, SaleDetail, SaleSummary, SalesChannel, Serial,
  SerialInput, SerialStatus, Session, StockMovement, VariantStock, CustomerDetail, NewPurchaseInput, PurchaseDetail, PurchaseStatus,
  PurchaseSummary, ReceptionLine, Supplier, SupplierWithStats, Employee, InviteEmployeeInput, Role,
} from './types'

// ---------------------------------------------------------------------------
// Modèle stocké
// ---------------------------------------------------------------------------
interface DProduct { id: string; name: string; brand: string; categoryId: string; isSerialized: boolean; warrantyMonths: number | null; description?: string }
interface DVariant { id: string; productId: string; sku: string; barcode: string | null; storage: string | null; color: string | null; condition: Condition; salePrice: number; promoPrice: number | null; costPrice: number; alertThreshold: number }
interface DSerial { id: string; variantId: string; imei1: string | null; imei2: string | null; serialNumber: string | null; condition: Condition; unitCost: number; status: SerialStatus; receivedAt: string; supplierId?: string | null }
interface DMovement { id: string; occurredAt: string; variantId: string; serialId: string | null; type: MovementType; quantity: number; unitCost: number | null; reason: string | null; reference: string | null; userId: string }
interface DSaleItem { id: string; variantId: string; serialId: string | null; description: string; quantity: number; unitPrice: number; discount: number; unitCost: number }
interface DPayment { id: string; saleId: string | null; purchaseId?: string | null; method: PaymentMethod; accountId: string; amount: number; paidAt: string }
interface DSale { id: string; reference: string; soldAt: string; customerId: string | null; channel: SalesChannel; status: 'confirmed' | 'cancelled'; sellerId: string; subtotal: number; discountTotal: number; deliveryFee: number; total: number; cogs: number; amountPaid: number; items: DSaleItem[]; cancellationReason: string | null }
interface DWarranty { id: string; number: string; saleId: string; saleItemId: string; serialId: string | null; customerId: string | null; type: string; startsAt: string; expiresAt: string; conditions: string | null; status: string }
interface DAccountTx { id: string; accountId: string; amount: number; occurredAt: string; kind: string }
interface DExpense { id: string; amount: number; date: string; categoryIsCogs: boolean }
interface DWarrantyRule { categorySlug: string | null; condition: Condition | null; months: number; type: string; conditions: string }

interface DPurchaseItem { id: string; variantId: string; qtyOrdered: number; qtyReceived: number; unitCost: number; landedUnitCost: number | null }
interface DPurchase { id: string; reference: string; supplierId: string; status: PurchaseStatus; orderedAt: string; expectedAt: string | null; supplierInvoiceRef: string | null; shippingFees: number; otherFees: number; notes: string | null; amountPaid: number; items: DPurchaseItem[]; createdAt: string }

interface DemoDb {
  version: number
  categories: Category[]
  products: DProduct[]
  variants: DVariant[]
  serials: DSerial[]
  movements: DMovement[]
  customers: Customer[]
  accounts: { id: string; name: string; accountType: string }[]
  accountTx: DAccountTx[]
  sales: DSale[]
  payments: DPayment[]
  warranties: DWarranty[]
  expenses: DExpense[]
  warrantyRules: DWarrantyRule[]
  suppliers: Supplier[]
  employees: Employee[]
  purchases: DPurchase[]
  counters: Record<string, number>
  settings: { maxDiscountPercent: number }
}

const STORAGE_KEY = 'ideba-os-demo-v2' // v2 : achats & fournisseurs (Phase 2)
const SESSION_KEY = 'ideba-os-demo-session'
const uid = () => crypto.randomUUID()
const delay = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 60))

class BusinessError extends Error {}

export class DemoApi implements Api {
  readonly mode = 'demo' as const
  private db: DemoDb
  private session: Session | null = null

  constructor() {
    const raw = localStorage.getItem(STORAGE_KEY)
    this.db = raw ? (JSON.parse(raw) as DemoDb) : seed()
    this.save()
  }

  private save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.db)) }
  private can(p: string) { return !!this.session?.permissions.includes(p) }
  private require(p: string) { if (!this.can(p)) throw new BusinessError(`Permission refusée : ${p}`) }
  private nextRef(prefix: string) {
    const y = new Date().getFullYear(); const k = `${prefix}-${y}`
    this.db.counters[k] = (this.db.counters[k] ?? 0) + 1
    return `${k}-${String(this.db.counters[k]).padStart(6, '0')}`
  }
  /** Réinitialise les données de démonstration */
  reset() { this.db = seed(); this.save() }

  // -- Authentification ------------------------------------------------------
  async signIn(): Promise<Session> { throw new BusinessError('Mode démo : choisissez un profil ci-dessous.') }
  async demoSignIn(role: RoleCode) {
    this.session = { userId: `demo-${role}`, fullName: DEMO_USERS[role], role, roleName: ROLES[role].name,
      permissions: ROLES[role].permissions, storeName: 'Boutique Treichville' }
    localStorage.setItem(SESSION_KEY, role)
    return delay(this.session)
  }
  async restoreSession() {
    const role = localStorage.getItem(SESSION_KEY) as RoleCode | null
    return role && ROLES[role] ? this.demoSignIn(role) : null
  }
  async signOut() { this.session = null; localStorage.removeItem(SESSION_KEY) }

  // -- Catalogue -------------------------------------------------------------
  async listCategories() { return delay(this.db.categories) }

  private onHand(variantId: string) {
    return this.db.movements.filter((m) => m.variantId === variantId).reduce((s, m) => s + m.quantity, 0)
  }

  async listVariants(): Promise<VariantStock[]> {
    this.require('products.view')
    const showCost = this.can('products.cost.view')
    const onHand = new Map<string, number>()
    for (const m of this.db.movements) onHand.set(m.variantId, (onHand.get(m.variantId) ?? 0) + m.quantity)
    const reserved = new Map<string, number>()
    for (const s of this.db.serials) if (s.status === 'reserved') reserved.set(s.variantId, (reserved.get(s.variantId) ?? 0) + 1)
    return delay(this.db.variants.map((v) => {
      const p = this.db.products.find((x) => x.id === v.productId)!
      const c = this.db.categories.find((x) => x.id === p.categoryId)!
      const oh = onHand.get(v.id) ?? 0; const rs = reserved.get(v.id) ?? 0; const av = oh - rs
      return {
        variantId: v.id, productId: p.id, productName: p.name, brand: p.brand, categoryId: c.id, categoryName: c.name,
        sku: v.sku, barcode: v.barcode, storage: v.storage, color: v.color, condition: v.condition, salePrice: v.salePrice,
        promoPrice: v.promoPrice, costPrice: showCost ? v.costPrice : null, alertThreshold: v.alertThreshold,
        isSerialized: p.isSerialized, onHand: oh, reserved: rs, available: av, stockValue: showCost ? oh * v.costPrice : null,
        stockStatus: av <= 0 ? 'out' : av <= v.alertThreshold ? 'low' : 'ok',
      } satisfies VariantStock
    }))
  }

  async listSerials(variantId: string, onlyAvailable = false): Promise<Serial[]> {
    this.require('products.view')
    return delay(this.db.serials
      .filter((s) => s.variantId === variantId && (!onlyAvailable || s.status === 'available'))
      .map(({ unitCost: _c, ...s }) => s))
  }

  async createProduct(input: NewProductInput) {
    this.require('products.manage')
    if (this.db.variants.some((v) => v.sku.toLowerCase() === input.sku.toLowerCase())) throw new BusinessError('Cette référence (SKU) existe déjà')
    const productId = uid(); const variantId = uid()
    this.db.products.push({ id: productId, name: input.name, brand: input.brand, categoryId: input.categoryId,
      isSerialized: input.isSerialized, warrantyMonths: input.warrantyMonths ?? null, description: input.description })
    this.db.variants.push({ id: variantId, productId, sku: input.sku, barcode: input.barcode || null, storage: input.storage || null,
      color: input.color || null, condition: input.condition, salePrice: input.salePrice, promoPrice: input.promoPrice ?? null,
      costPrice: 0, alertThreshold: input.alertThreshold })
    this.save()
    return delay(variantId)
  }

  async updateVariantPrice(variantId: string, salePrice: number, promoPrice: number | null) {
    this.require('products.manage')
    const v = this.db.variants.find((x) => x.id === variantId)!
    v.salePrice = salePrice; v.promoPrice = promoPrice; this.save()
  }

  // -- Stock -----------------------------------------------------------------
  private addMovement(m: Omit<DMovement, 'id' | 'occurredAt' | 'userId'> & { occurredAt?: string }) {
    if (m.quantity < 0 && this.onHand(m.variantId) + m.quantity < 0) {
      throw new BusinessError(`Stock insuffisant (disponible : ${this.onHand(m.variantId)}, demandé : ${-m.quantity})`)
    }
    if (m.quantity > 0 && m.unitCost != null && ['opening', 'purchase_in', 'manual_in'].includes(m.type)) {
      const v = this.db.variants.find((x) => x.id === m.variantId)!
      const oh = this.onHand(m.variantId)
      v.costPrice = Math.round((oh * v.costPrice + m.quantity * m.unitCost) / (oh + m.quantity))
    }
    this.db.movements.push({ id: uid(), occurredAt: m.occurredAt ?? new Date().toISOString(), userId: this.session?.userId ?? 'system', ...m })
  }

  async stockEntry(variantId: string, quantity: number, unitCost: number, reason: string, serials: SerialInput[]) {
    this.require('stock.entry')
    const v = this.db.variants.find((x) => x.id === variantId)!
    const p = this.db.products.find((x) => x.id === v.productId)!
    if (quantity <= 0) throw new BusinessError('Quantité invalide')
    const ref = this.nextRef('ENT')
    if (p.isSerialized) {
      if (serials.length !== quantity) throw new BusinessError(`Produit sérialisé : ${quantity} IMEI / n° de série attendus`)
      for (const s of serials) {
        if (!s.imei1 && !s.serialNumber) throw new BusinessError('IMEI ou numéro de série obligatoire')
        for (const imei of [s.imei1, s.imei2].filter(Boolean) as string[]) {
          if (!/^\d{15}$/.test(imei)) throw new BusinessError(`IMEI invalide (15 chiffres) : ${imei}`)
          if (this.db.serials.some((x) => x.imei1 === imei || x.imei2 === imei)) throw new BusinessError(`IMEI déjà enregistré : ${imei}`)
        }
      }
      for (const s of serials) {
        const id = uid()
        this.db.serials.push({ id, variantId, imei1: s.imei1 || null, imei2: s.imei2 || null, serialNumber: s.serialNumber || null,
          condition: v.condition, unitCost: s.unitCost ?? unitCost, status: 'available', receivedAt: new Date().toISOString() })
        this.addMovement({ variantId, serialId: id, type: 'manual_in', quantity: 1, unitCost: s.unitCost ?? unitCost, reason, reference: ref })
      }
    } else {
      this.addMovement({ variantId, serialId: null, type: 'manual_in', quantity, unitCost, reason, reference: ref })
    }
    this.save()
    return delay(ref)
  }

  async adjustStock(variantId: string, delta: number, reason: string, type: 'adjustment' | 'damaged', serialId?: string) {
    this.require('stock.adjust')
    if (!reason.trim()) throw new BusinessError('Justification obligatoire')
    if (delta === 0) throw new BusinessError('Quantité nulle')
    const v = this.db.variants.find((x) => x.id === variantId)!
    const p = this.db.products.find((x) => x.id === v.productId)!
    if (type === 'damaged' && delta > 0) throw new BusinessError('Un produit endommagé est une sortie')
    if (p.isSerialized) {
      if (!serialId || Math.abs(delta) !== 1) throw new BusinessError('Produit sérialisé : régularisation unitaire avec IMEI obligatoire')
    }
    const ref = this.nextRef('REG')
    this.addMovement({ variantId, serialId: serialId ?? null, quantity: delta, unitCost: null, reason, reference: ref,
      type: type === 'damaged' ? 'damaged_out' : delta > 0 ? 'adjustment_in' : 'adjustment_out' })
    if (serialId) {
      const s = this.db.serials.find((x) => x.id === serialId)!
      s.status = delta > 0 ? 'available' : type === 'damaged' ? 'damaged' : 'returned'
    }
    this.save()
    return delay(ref)
  }

  async listMovements(variantId?: string): Promise<StockMovement[]> {
    this.require('stock.view')
    return delay(this.db.movements
      .filter((m) => !variantId || m.variantId === variantId)
      .slice(-300).reverse()
      .map((m) => {
        const v = this.db.variants.find((x) => x.id === m.variantId)!
        const p = this.db.products.find((x) => x.id === v.productId)!
        const s = m.serialId ? this.db.serials.find((x) => x.id === m.serialId) : null
        const role = m.userId.replace('demo-', '') as RoleCode
        return { id: m.id, occurredAt: m.occurredAt, variantId: m.variantId,
          productLabel: [p.name, v.storage, v.color].filter(Boolean).join(' · '), movementType: m.type, quantity: m.quantity,
          reason: m.reason, reference: m.reference, imei: s?.imei1 ?? s?.serialNumber ?? null, userName: DEMO_USERS[role] ?? 'Système' }
      }))
  }

  // -- Clients ---------------------------------------------------------------
  async listCustomers() {
    this.require('customers.view')
    return delay(this.db.customers.map((c) => {
      const sales = this.db.sales.filter((s) => s.customerId === c.id && s.status === 'confirmed')
      const stats: CustomerStats = {
        purchases: sales.length, totalSpent: sales.reduce((a, s) => a + s.total, 0),
        balanceDue: sales.reduce((a, s) => a + (s.total - s.amountPaid), 0),
        lastPurchaseAt: sales.map((s) => s.soldAt).sort().at(-1) ?? null,
      }
      return { ...c, ...stats }
    }))
  }

  async createCustomer(c: Omit<Customer, 'id' | 'createdAt'>) {
    this.require('customers.manage')
    if (!c.lastName.trim() || !c.phone.trim()) throw new BusinessError('Nom et téléphone obligatoires')
    if (this.db.customers.some((x) => x.phone === c.phone)) throw new BusinessError('Un client existe déjà avec ce numéro')
    const customer: Customer = { ...c, id: uid(), createdAt: new Date().toISOString() }
    this.db.customers.push(customer); this.save()
    return delay(customer)
  }

  async listAccounts(): Promise<FinancialAccount[]> {
    if (!this.can('finance.view') && !this.can('payments.collect')) throw new BusinessError('Permission refusée')
    const fin = this.can('finance.view')
    return delay(this.db.accounts.map((a) => ({ ...a,
      balance: fin ? this.db.accountTx.filter((t) => t.accountId === a.id).reduce((s, t) => s + t.amount, 0) : null })))
  }

  // -- Ventes ----------------------------------------------------------------
  private warrantyFor(variantId: string): { months: number; type: string; conditions: string | null } {
    const v = this.db.variants.find((x) => x.id === variantId)!
    const p = this.db.products.find((x) => x.id === v.productId)!
    const slug = this.db.categories.find((c) => c.id === p.categoryId)!.slug
    const rules = this.db.warrantyRules.filter((r) => (r.categorySlug == null || r.categorySlug === slug) && (r.condition == null || r.condition === v.condition))
    rules.sort((a, b) => Number(b.categorySlug != null && b.condition != null) - Number(a.categorySlug != null && a.condition != null)
      || Number(b.categorySlug != null) - Number(a.categorySlug != null) || Number(b.condition != null) - Number(a.condition != null))
    const r = rules[0]
    return { months: p.warrantyMonths ?? r?.months ?? 0, type: r?.type ?? 'shop', conditions: r?.conditions ?? null }
  }

  async createSale(input: CreateSaleInput, soldAt?: string, asUser?: string): Promise<CreateSaleResult> {
    if (!asUser) this.require('sales.create')
    if (!input.items.length) throw new BusinessError('Le panier est vide')
    let subtotal = 0, net = 0, cogs = 0
    const items: DSaleItem[] = []
    const usedSerials = new Set<string>()
    for (const line of input.items) {
      const v = this.db.variants.find((x) => x.id === line.variantId)
      if (!v) throw new BusinessError('Produit introuvable')
      const p = this.db.products.find((x) => x.id === v.productId)!
      const listPrice = v.promoPrice ?? v.salePrice
      if (line.quantity <= 0 || line.unitPrice < 0 || line.discount < 0 || line.discount > line.unitPrice * line.quantity) {
        throw new BusinessError('Quantité, prix ou remise invalide')
      }
      let unitCost = v.costPrice
      if (p.isSerialized) {
        if (!line.serialNumberId || line.quantity !== 1) throw new BusinessError(`« ${p.name} » : sélectionnez l'IMEI / n° de série vendu`)
        const s = this.db.serials.find((x) => x.id === line.serialNumberId)
        if (!s || s.variantId !== v.id) throw new BusinessError('Appareil introuvable')
        if (s.status !== 'available' || usedSerials.has(s.id)) throw new BusinessError(`L'appareil ${s.imei1 ?? s.serialNumber} n'est pas disponible`)
        usedSerials.add(s.id); unitCost = s.unitCost
      } else {
        const inCart = input.items.filter((l) => l.variantId === v.id).reduce((a, l) => a + l.quantity, 0)
        if (this.onHand(v.id) < inCart) throw new BusinessError(`Stock insuffisant pour « ${p.name} » (disponible : ${this.onHand(v.id)})`)
      }
      subtotal += listPrice * line.quantity
      net += line.unitPrice * line.quantity - line.discount
      cogs += unitCost * line.quantity
      items.push({ id: uid(), variantId: v.id, serialId: line.serialNumberId ?? null, description: [p.name, v.storage, v.color].filter(Boolean).join(' '),
        quantity: line.quantity, unitPrice: line.unitPrice, discount: line.discount, unitCost })
    }
    const discountPct = subtotal > 0 ? ((subtotal - net) / subtotal) * 100 : 0
    if (!asUser && discountPct > this.db.settings.maxDiscountPercent && !this.can('sales.discount.override')) {
      throw new BusinessError(`Remise de ${(subtotal - net).toLocaleString('fr-FR')} FCFA non autorisée (plafond : ${this.db.settings.maxDiscountPercent} %). Seul le Directeur général peut accorder cette remise.`)
    }
    const deliveryFee = input.deliveryFee ?? 0
    const total = net + deliveryFee
    const paid = input.payments.reduce((a, p) => a + p.amount, 0)
    if (input.payments.some((p) => p.amount <= 0)) throw new BusinessError('Montant de paiement invalide')
    if (paid > total) throw new BusinessError('Le montant encaissé dépasse le total')
    if (paid < total) {
      if (!input.customerId) throw new BusinessError('Une vente avec reste à payer (acompte / crédit) exige un client identifié')
      if (!asUser && !this.can('sales.credit')) throw new BusinessError('Vente à crédit ou avec acompte non autorisée pour ce profil')
    }

    const at = soldAt ?? new Date().toISOString()
    const saleId = uid(); const reference = this.nextRef('VTE')
    for (const it of items) {
      this.addMovement({ variantId: it.variantId, serialId: it.serialId, type: 'sale_out', quantity: -it.quantity, unitCost: it.unitCost, reason: 'Vente', reference, occurredAt: at })
      if (it.serialId) this.db.serials.find((s) => s.id === it.serialId)!.status = 'sold'
      const w = this.warrantyFor(it.variantId)
      if (w.months > 0) {
        const exp = new Date(at); exp.setMonth(exp.getMonth() + w.months)
        this.db.warranties.push({ id: uid(), number: this.nextRef('GAR'), saleId, saleItemId: it.id, serialId: it.serialId,
          customerId: input.customerId ?? null, type: w.type, startsAt: at, expiresAt: exp.toISOString(), conditions: w.conditions, status: 'active' })
      }
    }
    this.db.sales.push({ id: saleId, reference, soldAt: at, customerId: input.customerId ?? null, channel: input.channel, status: 'confirmed',
      sellerId: asUser ?? this.session!.userId, subtotal, discountTotal: subtotal - net, deliveryFee, total, cogs, amountPaid: paid, items, cancellationReason: null })
    for (const p of input.payments) this.recordPayment(saleId, p.method, p.accountId, p.amount, at)
    this.save()
    return delay({ saleId, reference, total, amountPaid: paid, balanceDue: total - paid })
  }

  private recordPayment(saleId: string, method: PaymentMethod, accountId: string, amount: number, at = new Date().toISOString()) {
    this.db.payments.push({ id: uid(), saleId, method, accountId, amount, paidAt: at })
    this.db.accountTx.push({ id: uid(), accountId, amount, occurredAt: at, kind: amount > 0 ? 'sale_receipt' : 'sale_refund' })
  }

  async addSalePayment(saleId: string, method: PaymentMethod, accountId: string, amount: number) {
    this.require('payments.collect')
    const s = this.db.sales.find((x) => x.id === saleId)!
    if (s.status !== 'confirmed') throw new BusinessError('Vente annulée')
    if (amount <= 0 || amount > s.total - s.amountPaid) throw new BusinessError(`Montant invalide : reste à payer ${s.total - s.amountPaid}`)
    this.recordPayment(saleId, method, accountId, amount); s.amountPaid += amount; this.save()
  }

  async cancelSale(id: string, reason: string) {
    this.require('sales.cancel')
    if (!reason.trim()) throw new BusinessError("Le motif d'annulation est obligatoire")
    const s = this.db.sales.find((x) => x.id === id)!
    if (s.status === 'cancelled') throw new BusinessError('Vente déjà annulée')
    for (const it of s.items) {
      this.addMovement({ variantId: it.variantId, serialId: it.serialId, type: 'sale_cancel_in', quantity: it.quantity, unitCost: it.unitCost, reason: `Annulation : ${reason}`, reference: s.reference })
      if (it.serialId) this.db.serials.find((x) => x.id === it.serialId)!.status = 'available'
    }
    const net = new Map<string, { method: PaymentMethod; accountId: string; amount: number }>()
    for (const p of this.db.payments.filter((x) => x.saleId === id)) {
      const k = `${p.accountId}|${p.method}`
      const e = net.get(k) ?? { method: p.method, accountId: p.accountId, amount: 0 }
      e.amount += p.amount; net.set(k, e)
    }
    for (const p of net.values()) if (p.amount !== 0) this.recordPayment(id, p.method, p.accountId, -p.amount)
    s.amountPaid = 0
    for (const w of this.db.warranties.filter((x) => x.saleId === id)) w.status = 'void'
    s.status = 'cancelled'; s.cancellationReason = reason
    this.save()
  }

  private customerName(id: string | null) {
    const c = id ? this.db.customers.find((x) => x.id === id) : null
    return c ? { name: [c.firstName, c.lastName].filter(Boolean).join(' '), phone: c.phone } : { name: null, phone: null }
  }

  private toSummary(s: DSale): SaleSummary {
    const c = this.customerName(s.customerId)
    const role = s.sellerId.replace('demo-', '') as RoleCode
    return { id: s.id, reference: s.reference, soldAt: s.soldAt, customerName: c.name, customerPhone: c.phone, channel: s.channel,
      status: s.status, total: s.total, amountPaid: s.amountPaid, balanceDue: s.total - s.amountPaid, sellerName: DEMO_USERS[role] ?? null }
  }

  async listSales() {
    this.require('sales.view')
    return delay([...this.db.sales].sort((a, b) => b.soldAt.localeCompare(a.soldAt)).slice(0, 300).map((s) => this.toSummary(s)))
  }

  async getSale(id: string): Promise<SaleDetail> {
    this.require('sales.view')
    const s = this.db.sales.find((x) => x.id === id)!
    const serial = (sid: string | null) => (sid ? this.db.serials.find((x) => x.id === sid) : null)
    return delay({
      ...this.toSummary(s), subtotal: s.subtotal, discountTotal: s.discountTotal, deliveryFee: s.deliveryFee, cancellationReason: s.cancellationReason,
      items: s.items.map((it) => ({ description: it.description, quantity: it.quantity, unitPrice: it.unitPrice, discount: it.discount,
        lineTotal: it.unitPrice * it.quantity - it.discount, imei: serial(it.serialId)?.imei1 ?? serial(it.serialId)?.serialNumber ?? null })),
      payments: this.db.payments.filter((p) => p.saleId === id).map((p) => ({ method: p.method, amount: p.amount, paidAt: p.paidAt,
        accountName: this.db.accounts.find((a) => a.id === p.accountId)?.name ?? '' })),
      warranties: this.db.warranties.filter((w) => w.saleId === id).map((w) => {
        const it = s.items.find((i) => i.id === w.saleItemId)!
        return { number: w.number, description: it.description, imei: serial(w.serialId)?.imei1 ?? null, expiresAt: w.expiresAt,
          type: w.type, conditions: w.conditions, status: w.status }
      }),
    })
  }

  // -- Tableau de bord -------------------------------------------------------
  async dashboard(from: Date, to: Date): Promise<DashboardSummary> {
    this.require('dashboard.view')
    const fin = this.can('finance.view')
    const inRange = (iso: string) => iso >= from.toISOString() && iso < to.toISOString()
    const sales = this.db.sales.filter((s) => s.status === 'confirmed' && inRange(s.soldAt))
    const variants = await this.listVariants()
    const byCat = new Map<string, { revenue: number; units: number }>()
    for (const s of sales) for (const it of s.items) {
      const v = this.db.variants.find((x) => x.id === it.variantId)!
      const p = this.db.products.find((x) => x.id === v.productId)!
      const name = this.db.categories.find((c) => c.id === p.categoryId)!.name
      const e = byCat.get(name) ?? { revenue: 0, units: 0 }
      e.revenue += it.unitPrice * it.quantity - it.discount; e.units += it.quantity; byCat.set(name, e)
    }
    const byMethod = new Map<PaymentMethod, number>()
    for (const p of this.db.payments.filter((x) => inRange(x.paidAt))) byMethod.set(p.method, (byMethod.get(p.method) ?? 0) + p.amount)
    const daily = new Map<string, { revenue: number; margin: number; sales: number }>()
    for (const s of sales) {
      const d = s.soldAt.slice(0, 10)
      const e = daily.get(d) ?? { revenue: 0, margin: 0, sales: 0 }
      e.revenue += s.total; e.margin += s.total - s.deliveryFee - s.cogs; e.sales += 1; daily.set(d, e)
    }
    const fromDay = from.toISOString().slice(0, 10), toDay = to.toISOString().slice(0, 10)
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
    return delay({
      revenue: sum(sales.map((s) => s.total)),
      salesCount: sales.length,
      grossMargin: fin ? sum(sales.map((s) => s.total - s.deliveryFee - s.cogs)) : null,
      cogs: fin ? sum(sales.map((s) => s.cogs)) : null,
      collected: fin ? sum(this.db.payments.filter((p) => inRange(p.paidAt)).map((p) => p.amount)) : null,
      expenses: fin ? sum(this.db.expenses.filter((e) => !e.categoryIsCogs && e.date >= fromDay && e.date < toDay).map((e) => e.amount)) : null,
      stockValue: fin ? sum(variants.map((v) => v.stockValue ?? 0)) : null,
      availableProducts: variants.filter((v) => v.available > 0).length,
      lowStock: variants.filter((v) => v.stockStatus === 'low').length,
      outOfStock: variants.filter((v) => v.stockStatus === 'out').length,
      receivables: fin ? sum(this.db.sales.filter((s) => s.status === 'confirmed').map((s) => s.total - s.amountPaid)) : null,
      payables: fin ? sum(this.db.purchases.filter((p) => p.status !== 'cancelled').map((p) => this.purchaseTotal(p) - p.amountPaid)) : null,
      cashAvailable: fin ? sum(this.db.accountTx.map((t) => t.amount)) : null,
      byCategory: [...byCat].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.revenue - a.revenue),
      byPaymentMethod: [...byMethod].map(([method, amount]) => ({ method, amount })).sort((a, b) => b.amount - a.amount),
      daily: [...daily].map(([day, v]) => ({ day, ...v, margin: fin ? v.margin : null })).sort((a, b) => a.day.localeCompare(b.day)),
    })
  }

  // -- Fiche client ----------------------------------------------------------
  async getCustomer(id: string): Promise<CustomerDetail> {
    const c = (await this.listCustomers()).find((x) => x.id === id)
    if (!c) throw new BusinessError('Client introuvable')
    const sales = this.db.sales.filter((s) => s.customerId === id).sort((a, b) => b.soldAt.localeCompare(a.soldAt))
    const now = new Date().toISOString()
    return delay({ ...c, sales: sales.map((s) => this.toSummary(s)),
      warranties: this.db.warranties.filter((w) => w.customerId === id).sort((a, b) => b.expiresAt.localeCompare(a.expiresAt)).map((w) => {
        const sale = this.db.sales.find((s) => s.id === w.saleId)!
        const it = sale.items.find((i) => i.id === w.saleItemId)!
        const ser = w.serialId ? this.db.serials.find((x) => x.id === w.serialId) : null
        return { number: w.number, description: it.description, imei: ser?.imei1 ?? ser?.serialNumber ?? null, expiresAt: w.expiresAt,
          status: w.status === 'active' && w.expiresAt < now ? 'expired' : w.status }
      }) })
  }

  // -- Phase 2 : achats & fournisseurs ---------------------------------------
  private purchaseTotal(p: DPurchase) { return p.items.reduce((a, i) => a + i.qtyOrdered * i.unitCost, 0) + p.shippingFees + p.otherFees }

  async listSuppliers(): Promise<SupplierWithStats[]> {
    this.require('suppliers.view')
    return delay(this.db.suppliers.map((s) => {
      const ps = this.db.purchases.filter((p) => p.supplierId === s.id && p.status !== 'cancelled')
      return { ...s, purchasesCount: ps.length, totalPurchased: ps.reduce((a, p) => a + this.purchaseTotal(p), 0),
        balanceDue: ps.reduce((a, p) => a + this.purchaseTotal(p) - p.amountPaid, 0), lastPurchaseAt: ps.map((p) => p.orderedAt).sort().at(-1) ?? null }
    }).sort((a, b) => a.name.localeCompare(b.name)))
  }

  async saveSupplier(s: Omit<Supplier, 'id'> & { id?: string }): Promise<Supplier> {
    this.require('suppliers.manage')
    if (!s.name.trim()) throw new BusinessError('Nom du fournisseur obligatoire')
    if (s.id) {
      const x = this.db.suppliers.find((y) => y.id === s.id)!
      Object.assign(x, s); this.save(); return delay(x)
    }
    const x: Supplier = { ...s, id: uid() }
    this.db.suppliers.push(x); this.save()
    return delay(x)
  }

  private toPurchase(p: DPurchase): PurchaseSummary {
    const total = this.purchaseTotal(p)
    return { id: p.id, reference: p.reference, supplierId: p.supplierId, supplierName: this.db.suppliers.find((s) => s.id === p.supplierId)?.name ?? '',
      status: p.status, orderedAt: p.orderedAt, expectedAt: p.expectedAt, supplierInvoiceRef: p.supplierInvoiceRef, total,
      amountPaid: p.amountPaid, balanceDue: total - p.amountPaid }
  }

  async listPurchases() {
    this.require('purchases.view')
    return delay([...this.db.purchases].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((p) => this.toPurchase(p)))
  }

  async getPurchase(id: string): Promise<PurchaseDetail> {
    this.require('purchases.view')
    const p = this.db.purchases.find((x) => x.id === id)!
    return delay({ ...this.toPurchase(p), subtotal: p.items.reduce((a, i) => a + i.qtyOrdered * i.unitCost, 0),
      shippingFees: p.shippingFees, otherFees: p.otherFees, notes: p.notes,
      items: p.items.map((i) => {
        const v = this.db.variants.find((x) => x.id === i.variantId)!
        const pr = this.db.products.find((x) => x.id === v.productId)!
        return { id: i.id, variantId: i.variantId, label: [pr.name, v.storage, v.color].filter(Boolean).join(' · '), sku: v.sku,
          isSerialized: pr.isSerialized, qtyOrdered: i.qtyOrdered, qtyReceived: i.qtyReceived, unitCost: i.unitCost, landedUnitCost: i.landedUnitCost }
      }),
      payments: this.db.payments.filter((x) => x.purchaseId === id).map((x) => ({ method: x.method, amount: x.amount, paidAt: x.paidAt,
        accountName: this.db.accounts.find((a) => a.id === x.accountId)?.name ?? '' })) })
  }

  async createPurchase(i: NewPurchaseInput, at?: string) {
    this.require('purchases.manage')
    if (!i.supplierId) throw new BusinessError('Choisissez un fournisseur')
    if (!i.items.length) throw new BusinessError('La commande ne contient aucun article')
    if (i.shippingFees < 0 || i.otherFees < 0) throw new BusinessError('Frais invalides')
    for (const it of i.items) if (it.quantity <= 0 || it.unitCost < 0) throw new BusinessError("Quantité ou prix d'achat invalide")
    const p: DPurchase = { id: uid(), reference: this.nextRef('ACH'), supplierId: i.supplierId, status: 'ordered',
      orderedAt: i.orderedAt || (at ?? new Date().toISOString()).slice(0, 10), expectedAt: i.expectedAt || null,
      supplierInvoiceRef: i.supplierInvoiceRef || null, shippingFees: i.shippingFees, otherFees: i.otherFees, notes: i.notes || null,
      amountPaid: 0, createdAt: at ?? new Date().toISOString(),
      items: i.items.map((x) => ({ id: uid(), variantId: x.variantId, qtyOrdered: x.quantity, qtyReceived: 0, unitCost: x.unitCost, landedUnitCost: null })) }
    this.db.purchases.push(p); this.save()
    return delay({ purchaseId: p.id, reference: p.reference })
  }

  async receivePurchase(purchaseId: string, lines: ReceptionLine[], at?: string) {
    this.require('purchases.receive')
    const p = this.db.purchases.find((x) => x.id === purchaseId)!
    if (p.status === 'received' || p.status === 'cancelled') throw new BusinessError('Achat déjà clôturé')
    const subtotal = p.items.reduce((a, i) => a + i.qtyOrdered * i.unitCost, 0)
    const ratio = subtotal > 0 ? (p.shippingFees + p.otherFees) / subtotal : 0
    // Validation complète avant toute écriture (tout ou rien)
    for (const l of lines) {
      const it = p.items.find((x) => x.id === l.purchaseItemId)
      if (!it) throw new BusinessError("Ligne d'achat introuvable")
      if (l.quantity <= 0 || it.qtyReceived + l.quantity > it.qtyOrdered) throw new BusinessError(`Quantité reçue invalide (commandé ${it.qtyOrdered}, déjà reçu ${it.qtyReceived})`)
      const v = this.db.variants.find((x) => x.id === it.variantId)!
      if (this.db.products.find((x) => x.id === v.productId)!.isSerialized) {
        if (l.serials.length !== l.quantity) throw new BusinessError(`Produit sérialisé : ${l.quantity} IMEI / n° de série attendus`)
        for (const s of l.serials) {
          if (!s.imei1 && !s.serialNumber) throw new BusinessError('IMEI ou numéro de série obligatoire')
          for (const imei of [s.imei1, s.imei2].filter(Boolean) as string[]) {
            if (!/^\d{15}$/.test(imei)) throw new BusinessError(`IMEI invalide (15 chiffres) : ${imei}`)
            if (this.db.serials.some((x) => x.imei1 === imei || x.imei2 === imei)) throw new BusinessError(`IMEI déjà enregistré : ${imei}`)
          }
        }
      }
    }
    const when = at ?? new Date().toISOString()
    for (const l of lines) {
      const it = p.items.find((x) => x.id === l.purchaseItemId)!
      const landed = Math.round(it.unitCost * (1 + ratio))
      const v = this.db.variants.find((x) => x.id === it.variantId)!
      if (this.db.products.find((x) => x.id === v.productId)!.isSerialized) {
        for (const s of l.serials) {
          const id = uid()
          this.db.serials.push({ id, variantId: v.id, imei1: s.imei1 || null, imei2: s.imei2 || null, serialNumber: s.serialNumber || null,
            condition: v.condition, unitCost: landed, status: 'available', receivedAt: when, supplierId: p.supplierId })
          this.addMovement({ variantId: v.id, serialId: id, type: 'purchase_in', quantity: 1, unitCost: landed, reason: 'Réception fournisseur', reference: p.reference, occurredAt: when })
        }
      } else {
        this.addMovement({ variantId: v.id, serialId: null, type: 'purchase_in', quantity: l.quantity, unitCost: landed, reason: 'Réception fournisseur', reference: p.reference, occurredAt: when })
      }
      it.qtyReceived += l.quantity; it.landedUnitCost = landed
    }
    p.status = p.items.every((i) => i.qtyReceived >= i.qtyOrdered) ? 'received' : 'partially_received'
    this.save()
  }

  async paySupplier(purchaseId: string, method: PaymentMethod, accountId: string, amount: number, _ref?: string, at?: string) {
    this.require('purchases.pay')
    const p = this.db.purchases.find((x) => x.id === purchaseId)!
    const due = this.purchaseTotal(p) - p.amountPaid
    if (p.status === 'cancelled') throw new BusinessError('Achat annulé')
    if (amount <= 0 || amount > due) throw new BusinessError(`Montant invalide : reste dû ${due.toLocaleString('fr-FR')} FCFA`)
    const when = at ?? new Date().toISOString()
    this.db.payments.push({ id: uid(), saleId: null, purchaseId, method, accountId, amount, paidAt: when })
    this.db.accountTx.push({ id: uid(), accountId, amount: -amount, occurredAt: when, kind: 'purchase_payment' })
    p.amountPaid += amount; this.save()
  }

  async cancelPurchase(purchaseId: string, reason: string) {
    this.require('purchases.manage')
    if (!reason.trim()) throw new BusinessError('Motif obligatoire')
    const p = this.db.purchases.find((x) => x.id === purchaseId)!
    if (p.status === 'received' || p.status === 'cancelled') throw new BusinessError('Achat déjà clôturé')
    if (p.items.some((i) => i.qtyReceived > 0) || p.amountPaid !== 0) {
      throw new BusinessError('Achat déjà partiellement reçu ou payé : annulation impossible, passez par un retour fournisseur')
    }
    p.status = 'cancelled'; p.notes = [p.notes, `Annulé : ${reason}`].filter(Boolean).join('\n'); this.save()
  }

  /** Jeu de données : fournisseurs et achats récents (dont un partiellement reçu, avec dette) */
  seedPurchasing() {
    const sup = (name: string, country: string, phone: string, contactName: string) => {
      const s: Supplier = { id: uid(), name, contactName, phone, email: null, address: null, country, notes: null }
      this.db.suppliers.push(s); return s.id
    }
    const dubai = sup('Gulf Mobile Trading', 'Émirats arabes unis', '+971 4 000 0000', 'Ahmed')
    const local = sup('Abidjan Tech Distribution', "Côte d'Ivoire", '01 02 03 04 05', 'M. Yao')
    sup('Shenzhen Accessories Co.', 'Chine', '+86 755 0000 0000', 'Lily')
    const v = (sku: string) => this.db.variants.find((x) => x.sku.startsWith(sku))!
    const acc = (type: string) => this.db.accounts.find((a) => a.accountType === type)!.id
    const days = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
    const rnd = mulberry32(99)
    const imeis = (n: number) => Array.from({ length: n }, () => ({ imei1: '35' + Array.from({ length: 13 }, () => Math.floor(rnd() * 10)).join('') }))

    // 1. Achat Dubaï reçu et soldé
    const a = this.db.purchases.length
    void this.createPurchase({ supplierId: dubai, shippingFees: 85000, otherFees: 40000, supplierInvoiceRef: 'GMT-2026-1182',
      items: [{ variantId: v('IPHONE14').id, quantity: 3, unitCost: 318000 }, { variantId: v('IPHONE13').id, quantity: 3, unitCost: 200000 }] }, days(20))
    const p1 = this.db.purchases[a]
    void this.receivePurchase(p1.id, p1.items.map((i) => ({ purchaseItemId: i.id, quantity: i.qtyOrdered, serials: imeis(i.qtyOrdered) })), days(14))
    void this.paySupplier(p1.id, 'bank_transfer', acc('bank'), this.purchaseTotal(p1), undefined, days(14))

    // 2. Achat local partiellement reçu, acompte versé → dette fournisseur
    void this.createPurchase({ supplierId: local, shippingFees: 15000, otherFees: 0, supplierInvoiceRef: 'ATD-4471',
      items: [{ variantId: v('GALAXYA55').id, quantity: 4, unitCost: 188000 }, { variantId: v('AIRPODSPRO').id, quantity: 6, unitCost: 124000 }] }, days(6))
    const p2 = this.db.purchases[a + 1]
    void this.receivePurchase(p2.id, [{ purchaseItemId: p2.items[1].id, quantity: 6, serials: [] }], days(4))
    void this.paySupplier(p2.id, 'wave', acc('wave'), 500000, undefined, days(4))

    // 3. Commande en attente de livraison
    void this.createPurchase({ supplierId: dubai, shippingFees: 60000, otherFees: 0, expectedAt: days(-5).slice(0, 10),
      items: [{ variantId: v('IPHONE15PR-128').id, quantity: 4, unitCost: 510000 }] }, days(2))
  }

  // -- Équipe ------------------------------------------------------------------
  async listEmployees() { this.require('employees.view'); return delay(this.db.employees) }
  async listRoles(): Promise<Role[]> { return delay((Object.keys(ROLES) as RoleCode[]).map((r) => ({ id: r, code: r, name: ROLES[r].name }))) }
  async inviteEmployee(i: InviteEmployeeInput) {
    this.require('employees.manage')
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(i.email)) throw new BusinessError('Adresse e-mail invalide')
    if (!i.fullName.trim() || !i.jobTitle.trim()) throw new BusinessError('Nom et fonction obligatoires')
    if (i.roleId === 'admin' && !this.can('settings.roles')) throw new BusinessError('Seule la direction peut créer un compte Directeur')
    // Mode démo : aucun e-mail n'est envoyé ; le compte apparaît dans la liste.
    this.db.employees.push({ id: uid(), profileId: `invite-${uid()}`, fullName: i.fullName, phone: i.phone ?? null, jobTitle: i.jobTitle,
      hiredAt: i.hiredAt ?? null, status: 'active', roleName: ROLES[i.roleId as RoleCode]?.name ?? null, commissionRate: i.commissionRate })
    this.save()
  }
  async setEmployeeActive(employeeId: string, active: boolean) {
    this.require('employees.manage')
    const e = this.db.employees.find((x) => x.id === employeeId)!
    if (e.profileId === this.session?.userId) throw new BusinessError('Vous ne pouvez pas suspendre votre propre compte')
    e.status = active ? 'active' : 'suspended'; this.save()
  }

  async searchDevice(q: string): Promise<DeviceSearchResult[]> {
    this.require('warranties.view')
    const query = q.trim()
    if (!query) return []
    const customerIds = new Set(this.db.customers.filter((c) => c.phone === query).map((c) => c.id))
    const out: DeviceSearchResult[] = []
    for (const s of this.db.serials) {
      const sale = this.db.sales.find((x) => x.status === 'confirmed' && x.items.some((i) => i.serialId === s.id))
      const match = s.imei1 === query || s.imei2 === query || s.serialNumber?.toLowerCase() === query.toLowerCase()
        || (sale?.customerId != null && customerIds.has(sale.customerId))
      if (!match) continue
      const v = this.db.variants.find((x) => x.id === s.variantId)!
      const p = this.db.products.find((x) => x.id === v.productId)!
      const w = sale ? this.db.warranties.find((x) => x.saleId === sale.id && x.serialId === s.id) : null
      const c = this.customerName(sale?.customerId ?? null)
      out.push({ serialNumberId: s.id, imei1: s.imei1, imei2: s.imei2, serialNumber: s.serialNumber, status: s.status, productName: p.name,
        storage: v.storage, color: v.color, customerName: c.name, customerPhone: c.phone, saleReference: sale?.reference ?? null,
        soldAt: sale?.soldAt ?? null, warrantyNumber: w?.number ?? null, warrantyExpiresAt: w?.expiresAt ?? null,
        warrantyStatus: w ? (w.status === 'active' && w.expiresAt < new Date().toISOString() ? 'expired' : w.status) : null })
    }
    return delay(out)
  }

  /** Utilisé par le jeu de données initial */
  seedHistory(floor: Map<string, number> = new Map()) {
    const avail = (vid: string) => this.db.serials.filter((s) => s.variantId === vid && s.status === 'available').length
    const rnd = mulberry32(42)
    const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]
    const acc = (type: string) => this.db.accounts.find((a) => a.accountType === type)!.id
    const methods: [PaymentMethod, string, number][] = [['cash', 'cash', 0.38], ['wave', 'wave', 0.3], ['orange_money', 'orange_money', 0.2], ['mtn_momo', 'mtn_momo', 0.07], ['bank_transfer', 'bank', 0.05]]
    const sellers = ['demo-admin', 'demo-sales_lead', 'demo-cashier', 'demo-cashier']
    const now = new Date()
    for (let d = 89; d >= 0; d--) {
      const day = new Date(now); day.setDate(now.getDate() - d); day.setHours(9, 0, 0, 0)
      const n = Math.floor(rnd() * 4) + (day.getDay() === 6 ? 3 : 1)
      for (let k = 0; k < n; k++) {
        const at = new Date(day); at.setMinutes(Math.floor(rnd() * 600))
        if (at > now) continue
        const lines: CreateSaleInput['items'] = []
        const accessoryOnly = rnd() < 0.5
        const serialVariants = this.db.variants.filter((v) => avail(v.id) > (floor.get(v.id) ?? 0))
        if (!accessoryOnly && serialVariants.length) {
          const v = pick(serialVariants)
          const s = this.db.serials.find((x) => x.variantId === v.id && x.status === 'available')!
          lines.push({ variantId: v.id, serialNumberId: s.id, quantity: 1, unitPrice: v.promoPrice ?? v.salePrice, discount: rnd() < 0.2 ? 10000 : 0 })
        }
        const accs = this.db.variants.filter((v) => !this.db.products.find((p) => p.id === v.productId)!.isSerialized && this.onHand(v.id) > (floor.get(v.id) ?? 3) + 2)
        if (accs.length && (accessoryOnly || rnd() < 0.4)) {
          const v = pick(accs)
          lines.push({ variantId: v.id, quantity: 1 + Math.floor(rnd() * 2), unitPrice: v.salePrice, discount: 0 })
        }
        if (!lines.length) continue
        const total = lines.reduce((a, l) => a + l.unitPrice * l.quantity - l.discount, 0)
        let r = rnd(), m = methods[0]
        for (const x of methods) { if (r < x[2]) { m = x; break } r -= x[2] }
        const credit = total > 300000 && rnd() < 0.12
        const customer = rnd() < 0.7 || credit ? pick(this.db.customers).id : null
        const channel: SalesChannel = rnd() < 0.72 ? 'store' : rnd() < 0.6 ? 'whatsapp' : 'website'
        this.createSale({ customerId: customer, channel, items: lines,
          payments: [{ method: m[0], accountId: acc(m[1]), amount: credit ? Math.round(total * 0.5 / 1000) * 1000 : total }] }, at.toISOString(), pick(sellers))
      }
      if (day.getDate() === 1 || d === 89) {
        this.db.expenses.push({ id: uid(), amount: 450000, date: day.toISOString().slice(0, 10), categoryIsCogs: false })
        this.db.accountTx.push({ id: uid(), accountId: acc('bank'), amount: -450000, occurredAt: day.toISOString(), kind: 'expense' })
      }
      if (d % 7 === 0) {
        const amount = 25000 + Math.floor(rnd() * 40000)
        this.db.expenses.push({ id: uid(), amount, date: day.toISOString().slice(0, 10), categoryIsCogs: false })
        this.db.accountTx.push({ id: uid(), accountId: acc('cash'), amount: -amount, occurredAt: day.toISOString(), kind: 'expense' })
      }
    }
  }

  /** Expose la base pour le jeu de données initial */
  get raw() { return this.db }
}

// ---------------------------------------------------------------------------
// Jeu de données de démonstration
// ---------------------------------------------------------------------------
function mulberry32(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

function seed(): DemoDb {
  const cats: [string, string, boolean][] = [
    ['iPhone', 'iphone', true], ['Samsung', 'samsung', true], ['Google Pixel', 'google-pixel', true], ['Huawei', 'huawei', true],
    ['Autres téléphones', 'autres-telephones', true], ['Tablettes', 'tablettes', true], ['Ordinateurs', 'ordinateurs', true],
    ['Montres', 'montres', true], ['Audio et sons', 'audio', false], ['Caméras', 'cameras', true], ['Jeux', 'jeux', false],
    ['Chargeurs', 'chargeurs', false], ['Accessoires', 'accessoires', false],
  ]
  const db: DemoDb = {
    version: 1,
    categories: cats.map(([name, slug, ser]) => ({ id: uid(), name, slug, isSerializedDefault: ser })),
    products: [], variants: [], serials: [], movements: [], customers: [], sales: [], payments: [], warranties: [], expenses: [],
    suppliers: [], purchases: [],
    employees: (Object.keys(DEMO_USERS) as RoleCode[]).map((r) => ({ id: uid(), profileId: `demo-${r}`, fullName: DEMO_USERS[r],
      phone: null, jobTitle: ROLES[r].name, hiredAt: null, status: 'active' as const, roleName: ROLES[r].name, commissionRate: r === 'cashier' || r === 'sales_lead' ? 5 : 0 })),
    accounts: [
      { id: uid(), name: 'Caisse boutique', accountType: 'cash' }, { id: uid(), name: 'Orange Money', accountType: 'orange_money' },
      { id: uid(), name: 'MTN MoMo', accountType: 'mtn_momo' }, { id: uid(), name: 'Wave', accountType: 'wave' },
      { id: uid(), name: 'Banque', accountType: 'bank' },
    ],
    accountTx: [],
    warrantyRules: [
      { categorySlug: 'iphone', condition: 'new', months: 6, type: 'manufacturer+shop', conditions: "Garantie constructeur Apple (12 mois, prise en charge par Apple) + garantie boutique IDEBA TECH de 6 mois à compter de la date d'achat." },
      { categorySlug: 'iphone', condition: 'like_new', months: 3, type: 'shop', conditions: 'Garantie boutique 3 mois. Exclut casse, oxydation, ouverture par un tiers.' },
      { categorySlug: 'iphone', condition: 'used', months: 1, type: 'shop', conditions: 'Garantie boutique 1 mois. Exclut casse, oxydation, ouverture par un tiers.' },
      { categorySlug: 'ordinateurs', condition: null, months: 6, type: 'shop', conditions: 'Garantie boutique 6 mois.' },
      { categorySlug: null, condition: null, months: 1, type: 'shop', conditions: 'Garantie boutique 1 mois.' },
    ],
    counters: {},
    settings: { maxDiscountPercent: 0 }, // décision DG : aucune remise sans son accord
  }
  const api = Object.create(DemoApi.prototype) as DemoApi
  Object.assign(api, { db, session: { userId: 'system', permissions: ROLES.admin.permissions } })
  const cat = (slug: string) => db.categories.find((c) => c.slug === slug)!.id
  const rnd = mulberry32(7)
  const imei = () => '35' + Array.from({ length: 13 }, () => Math.floor(rnd() * 10)).join('')
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

  type P = [string, string, string, boolean, Condition, string | null, string | null, number, number, number, number]
  //        nom, marque, catégorie, sérialisé, état, stockage, couleur, prix vente, coût, qté, seuil
  const catalogue: P[] = [
    ['iPhone 15 Pro Max', 'Apple', 'iphone', true, 'new', '256 Go', 'Titane naturel', 895000, 790000, 4, 1],
    ['iPhone 15 Pro', 'Apple', 'iphone', true, 'like_new', '128 Go', 'Titane bleu', 615000, 515000, 6, 2],
    ['iPhone 14', 'Apple', 'iphone', true, 'like_new', '128 Go', 'Minuit', 395000, 320000, 8, 2],
    ['iPhone 13', 'Apple', 'iphone', true, 'used', '128 Go', 'Lumière stellaire', 265000, 205000, 9, 2],
    ['iPhone 12', 'Apple', 'iphone', true, 'used', '64 Go', 'Noir', 175000, 130000, 5, 2],
    ['Galaxy S24 Ultra', 'Samsung', 'samsung', true, 'new', '256 Go', 'Gris titane', 820000, 715000, 3, 1],
    ['Galaxy A55', 'Samsung', 'samsung', true, 'new', '128 Go', 'Bleu marine', 235000, 190000, 7, 2],
    ['Pixel 8 Pro', 'Google', 'google-pixel', true, 'like_new', '128 Go', 'Obsidienne', 455000, 375000, 3, 1],
    ['iPad Air M2', 'Apple', 'tablettes', true, 'new', '128 Go', 'Gris sidéral', 520000, 445000, 3, 1],
    ['MacBook Air M3', 'Apple', 'ordinateurs', true, 'new', '256 Go', 'Minuit', 1050000, 905000, 2, 1],
    ['Apple Watch Series 9', 'Apple', 'montres', true, 'new', '45 mm', 'Minuit', 295000, 240000, 4, 1],
    ['AirPods Pro 2', 'Apple', 'audio', false, 'new', null, 'Blanc', 165000, 125000, 12, 4],
    ['JBL Flip 6', 'JBL', 'audio', false, 'new', null, 'Noir', 85000, 58000, 6, 2],
    ['Chargeur USB-C 20 W', 'Apple', 'chargeurs', false, 'new', null, 'Blanc', 15000, 6000, 45, 10],
    ['Chargeur 45 W Super Fast', 'Samsung', 'chargeurs', false, 'new', null, 'Noir', 20000, 9000, 25, 8],
    ['Câble USB-C vers Lightning', 'Apple', 'accessoires', false, 'new', '1 m', 'Blanc', 10000, 3500, 60, 15],
    ['Coque MagSafe iPhone 15', 'Apple', 'accessoires', false, 'new', null, 'Transparente', 12000, 4000, 30, 8],
    ['Verre trempé iPhone', 'Générique', 'accessoires', false, 'new', null, null, 5000, 1200, 80, 20],
    ['Manette DualSense', 'Sony', 'jeux', false, 'new', null, 'Blanc', 55000, 41000, 2, 2],
  ]
  const floor = new Map<string, number>()
  for (const [name, brand, slug, ser, cond, storage, color, price, cost, qty, threshold] of catalogue) {
    const productId = uid(), variantId = uid()
    db.products.push({ id: productId, name, brand, categoryId: cat(slug), isSerialized: ser, warrantyMonths: null })
    const sku = (name.replace(/[^A-Za-z0-9]/g, '').slice(0, 10) + '-' + (storage ?? '').replace(/\D/g, '')).toUpperCase().replace(/-$/, '')
    db.variants.push({ id: variantId, productId, sku, barcode: null, storage, color, condition: cond, salePrice: price,
      promoPrice: null, costPrice: 0, alertThreshold: threshold })
    floor.set(variantId, qty)
    // Stock initial « historique » (90 jours) pour alimenter les ventes de démonstration
    const total = ser ? qty + 22 : qty + 60
    if (ser) {
      for (let i = 0; i < total; i++) {
        const id = uid(); const c = Math.round(cost * (0.95 + rnd() * 0.1) / 1000) * 1000
        db.serials.push({ id, variantId, imei1: slug === 'ordinateurs' || slug === 'montres' ? null : imei(), imei2: null,
          serialNumber: slug === 'ordinateurs' || slug === 'montres' ? 'C02' + Math.floor(rnd() * 1e8) : null, condition: cond, unitCost: c,
          status: 'available', receivedAt: daysAgo(95) })
        ;(api as unknown as { addMovement: (m: object) => void }).addMovement({ variantId, serialId: id, type: 'opening', quantity: 1, unitCost: c, reason: 'Stock initial', reference: 'ENT-INIT', occurredAt: daysAgo(95) })
      }
    } else {
      ;(api as unknown as { addMovement: (m: object) => void }).addMovement({ variantId, serialId: null, type: 'opening', quantity: total, unitCost: cost, reason: 'Stock initial', reference: 'ENT-INIT', occurredAt: daysAgo(95) })
    }
  }
  const first = ['Koffi', 'Aya', 'Yao', 'Adjoua', 'Moussa', 'Fatou', 'Kouamé', 'Mariam', 'Jean-Marc', 'Aminata', 'Didier', 'Salimata', 'Hervé', 'Nadia', 'Ange']
  const last = ['Kouassi', 'Koné', 'Traoré', 'Yao', 'Bamba', 'Ouattara', 'N\'Guessan', 'Diallo', 'Kouadio', 'Coulibaly', 'Touré', 'Aka', 'Gbagbo', 'Brou', 'Konan']
  const communes = ['Treichville', 'Cocody', 'Marcory', 'Yopougon', 'Plateau', 'Koumassi', 'Abobo', 'Port-Bouët', 'Bingerville', 'Adjamé']
  for (let i = 0; i < 40; i++) {
    const birth = new Date(1975 + Math.floor(rnd() * 30), Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 28))
    db.customers.push({ id: uid(), firstName: first[i % first.length], lastName: last[(i * 7) % last.length],
      phone: '07' + String(10000000 + Math.floor(rnd() * 89999999)), email: null, commune: communes[i % communes.length],
      birthDate: birth.toISOString().slice(0, 10), notes: null, createdAt: daysAgo(100 - i) })
  }
  // Un client fête son anniversaire aujourd'hui (démonstration des relances)
  db.customers[0].birthDate = `1992-${new Date().toISOString().slice(5, 10)}`
  db.accountTx.push(...db.accounts.map((a) => ({ id: uid(), accountId: a.id, amount: a.accountType === 'bank' ? 2_500_000 : a.accountType === 'cash' ? 300_000 : 0, occurredAt: daysAgo(95), kind: 'opening' })).filter((t) => t.amount))
  api.seedHistory(floor)
  api.seedPurchasing()
  return db
}
