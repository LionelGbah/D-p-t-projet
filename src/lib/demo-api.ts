/**
 * Mode démonstration : base de données locale (localStorage) qui reproduit
 * les règles métier des fonctions SQL (create_sale, cancel_sale, stock_entry…).
 * Sert au prototype et à la formation — jamais à la production.
 */
import type { Api } from './api'
import { DEMO_USERS, PERMISSION_INFO, ROLES } from './roles'
import type {
  Category, Condition, CreateSaleInput, CreateSaleResult, Customer, CustomerStats, DashboardSummary, DeviceSearchResult,
  FinancialAccount, MovementType, NewProductInput, PaymentMethod, RoleCode, SaleDetail, SaleSummary, SalesChannel, Serial,
  SerialInput, SerialStatus, Session, StockMovement, VariantStock, CustomerDetail, NewPurchaseInput, PurchaseDetail, PurchaseStatus,
  PurchaseSummary, ReceptionLine, Supplier, SupplierWithStats, Employee, InviteEmployeeInput, Role,
  AccountTransaction, AccountTxKind, AccountType, BirthdayCandidate, CrmSettings, Expense, ExpenseCategory, FinanceReport, Followup,
  FollowupChannel, FollowupKind, NewExpenseInput, Receivable, NewProformaInput, Proforma,
  DeviceEvent, DeviceHistory, NewOrderInput, OrderDetail, OrderHistory, OrderStatus, OrderSummary, SalePaymentInput, Delivery, NewServiceTicketInput, ServiceTicket, ServiceTicketDetail, ServiceTicketEvent, TicketStatus, UpdateServiceTicketInput,
  AuditEntry, EmployeeUpdate, OrgSettings, PermissionInfo, RoleDetail, SalesReport, SalesTargetInput, ServiceReport, StockReportRow, SyncLogEntry,
  TeamMemberPerf, WarrantyRule, WarrantyRuleInput,
  ImportCatalogReport, ImportCustomersReport, ImportError,
} from './types'
import { DEFAULT_CRM } from './offers'
import { money } from './format'

// ---------------------------------------------------------------------------
// Modèle stocké
// ---------------------------------------------------------------------------
interface DProduct { id: string; name: string; brand: string; categoryId: string; isSerialized: boolean; warrantyMonths: number | null; description?: string }
interface DVariant { id: string; productId: string; sku: string; barcode: string | null; storage: string | null; color: string | null; condition: Condition; salePrice: number; promoPrice: number | null; costPrice: number; alertThreshold: number }
interface DSerial { id: string; variantId: string; imei1: string | null; imei2: string | null; serialNumber: string | null; condition: Condition; unitCost: number; status: SerialStatus; receivedAt: string; supplierId?: string | null }
interface DMovement { id: string; occurredAt: string; variantId: string; serialId: string | null; type: MovementType; quantity: number; unitCost: number | null; reason: string | null; reference: string | null; userId: string; source?: string }
interface DSaleItem { id: string; variantId: string; serialId: string | null; description: string; quantity: number; unitPrice: number; discount: number; unitCost: number }
interface DPayment { id: string; saleId: string | null; purchaseId?: string | null; method: PaymentMethod; accountId: string; amount: number; paidAt: string }
interface DSale { id: string; reference: string; soldAt: string; dueDate?: string | null; customerId: string | null; channel: SalesChannel; status: 'confirmed' | 'cancelled'; sellerId: string; subtotal: number; discountTotal: number; deliveryFee: number; total: number; cogs: number; amountPaid: number; items: DSaleItem[]; cancellationReason: string | null }
interface DWarranty { id: string; number: string; saleId: string; saleItemId: string; serialId: string | null; customerId: string | null; type: string; startsAt: string; expiresAt: string; conditions: string | null; status: string; voidReason?: string }
interface DAccountTx { id: string; accountId: string; amount: number; occurredAt: string; kind: AccountTxKind | string; description?: string | null; reference?: string | null }
interface DExpense { id: string; reference: string; amount: number; date: string; categoryId: string; categoryIsCogs: boolean; description: string;
  method: PaymentMethod; accountId: string; receipt: string | null; status: 'recorded' | 'cancelled'; cancellationReason: string | null; createdAt: string }
interface DOtherIncome { id: string; reference: string; label: string; amount: number; receivedAt: string; accountId: string }
interface DFollowup { id: string; customerId: string; kind: FollowupKind; channel: FollowupChannel; offer: string | null; message: string | null; createdAt: string; createdBy: string }
interface DWarrantyRule { id?: string; name?: string; isActive?: boolean; categorySlug: string | null; condition: Condition | null; months: number; type: string; conditions: string }
interface DTarget { employeeId: string; month: string; revenueTarget: number | null; unitsTarget: number | null; marginTarget: number | null }
interface DAudit { id: number; createdAt: string; action: string; tableName: string; recordId: string | null; actor: string; label: string | null; changes: { field: string; old: unknown; new: unknown }[] }
interface DCustomRole { id: string; name: string; permissions: string[] }

interface DTicket extends Omit<ServiceTicket, 'imei' | 'serialNumber' | 'deviceName' | 'saleReference' | 'warrantyNumber' | 'warrantyExpiresAt' | 'assignedToName' | 'createdByName' | 'replacementSerialId' | 'replacementImei' | 'replacementName' | 'exchangedAt' | 'variantId'> {
  replacementSerialId?: string | null; exchangedAt?: string | null
  deviceDescription: string | null; warrantyId: string | null; createdBy: string; serialPrevStatus: SerialStatus | null
  events: (Omit<ServiceTicketEvent, 'createdByName'> & { createdBy: string })[]
}
interface DOrderItem { id: string; variantId: string | null; description: string; quantity: number; unitPrice: number; sku: string | null; serialId: string | null; reserved: boolean }
interface DOrder extends Omit<OrderSummary, 'subtotal' | 'total' | 'itemsCount' | 'unmatched' | 'saleReference' | 'courierName' | 'createdByName'> {
  createdBy: string; items: DOrderItem[]; history: (Omit<OrderHistory, 'changedByName'> & { changedBy: string })[]; deliveries: Delivery[]
}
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
  accounts: { id: string; name: string; accountType: string; isActive: boolean }[]
  expenseCategories: ExpenseCategory[]
  otherIncomes: DOtherIncome[]
  followups: DFollowup[]
  tickets: DTicket[]
  orders: DOrder[]
  proformas: (Omit<Proforma, 'expiresAt' | 'createdByName'> & { createdBy: string })[]
  crm: CrmSettings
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
  targets?: DTarget[]
  audit?: DAudit[]
  rolePerms?: Partial<Record<RoleCode, string[]>>
  customRoles?: DCustomRole[]
  org?: Omit<OrgSettings, 'maxDiscountPercent'>
  stamp?: string | null
}

const STORAGE_KEY = 'ideba-os-demo-v3' // v3 : finances et relances clients (Phase 3)
const SESSION_KEY = 'ideba-os-demo-session'
const uid = () => crypto.randomUUID()
const delay = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 60))

class BusinessError extends Error {}
/** Date locale AAAA-MM-JJ */
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export class DemoApi implements Api {
  readonly mode = 'demo' as const
  private db: DemoDb
  private session: Session | null = null

  constructor() {
    const raw = localStorage.getItem(STORAGE_KEY)
    this.db = raw ? (JSON.parse(raw) as DemoDb) : seed()
    this.db.proformas ??= []
    if (!this.db.tickets) { this.db.tickets = []; seedService(this) }
    if (!this.db.orders) { this.db.orders = []; seedOrders(this) }
    if (!this.db.targets) seedTeam(this.db)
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
  reset() { this.db = seed(); seedTeam(this.db); this.save() }

  // -- Authentification ------------------------------------------------------
  async signIn(): Promise<Session> { throw new BusinessError('Mode démo : choisissez un profil ci-dessous.') }
  async demoSignIn(role: RoleCode) {
    this.session = { userId: `demo-${role}`, fullName: DEMO_USERS[role], role, roleName: ROLES[role].name,
      permissions: [...(this.db.rolePerms?.[role] ?? ROLES[role].permissions)], storeName: 'Boutique Treichville' }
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
    for (const o of this.db.orders ?? []) for (const it of o.items) {
      if (it.reserved && !it.serialId && it.variantId) reserved.set(it.variantId, (reserved.get(it.variantId) ?? 0) + it.quantity)
    }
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
    this.logAudit('UPDATE', 'product_variants', v.id, v.sku, this.diff({ salePrice: v.salePrice, promoPrice: v.promoPrice }, { salePrice, promoPrice }))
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
      const s = this.db.serials.find((x) => x.id === serialId && x.variantId === variantId)
      if (!s) throw new BusinessError('Cet IMEI ne correspond pas à ce produit')
      if (delta < 0 && s.status !== 'available') throw new BusinessError(`Cet appareil n'est pas en stock disponible (statut : ${s.status}) : régularisation impossible`)
      if (delta > 0 && s.status !== 'returned' && s.status !== 'damaged') throw new BusinessError(`Cet appareil n'est pas sorti du stock (statut : ${s.status}) : régularisation impossible`)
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
    return delay(this.db.accounts.filter((a) => a.isActive).map((a) => ({ ...a, balance: fin ? this.balance(a.id) : null })))
  }

  // -- Ventes ----------------------------------------------------------------
  private warrantyFor(variantId: string): { months: number; type: string; conditions: string | null } {
    const v = this.db.variants.find((x) => x.id === variantId)!
    const p = this.db.products.find((x) => x.id === v.productId)!
    const slug = this.db.categories.find((c) => c.id === p.categoryId)!.slug
    const rules = this.db.warrantyRules.filter((r) => r.isActive !== false && (r.categorySlug == null || r.categorySlug === slug) && (r.condition == null || r.condition === v.condition))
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
    this.db.sales.push({ id: saleId, reference, soldAt: at, dueDate: input.dueDate ?? null, customerId: input.customerId ?? null, channel: input.channel, status: 'confirmed',
      sellerId: asUser ?? this.session!.userId, subtotal, discountTotal: subtotal - net, deliveryFee, total, cogs, amountPaid: paid, items, cancellationReason: null })
    for (const p of input.payments) this.recordPayment(saleId, p.method, p.accountId, p.amount, at)
    this.save()
    return delay({ saleId, reference, total, amountPaid: paid, balanceDue: total - paid })
  }

  private recordPayment(saleId: string, method: PaymentMethod, accountId: string, amount: number, at = new Date().toISOString()) {
    this.db.payments.push({ id: uid(), saleId, method, accountId, amount, paidAt: at })
    this.addTx(accountId, amount > 0 ? 'sale_receipt' : 'sale_refund', amount, at, null, this.db.sales.find((s) => s.id === saleId)?.reference ?? null)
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
    this.logAudit('sale.cancel', 'sales', s.id, s.reference, [{ field: 'motif', old: null, new: reason }])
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

  // -- Phase 3 : trésorerie -------------------------------------------------
  private balance(accountId: string) {
    return this.db.accountTx.filter((t) => t.accountId === accountId).reduce((a, t) => a + t.amount, 0)
  }
  private addTx(accountId: string, kind: AccountTxKind, amount: number, at: string, description: string | null, reference: string | null) {
    const a = this.db.accounts.find((x) => x.id === accountId)
    if (!a) throw new BusinessError('Compte introuvable')
    if (!a.isActive) throw new BusinessError(`Le compte « ${a.name} » est désactivé`)
    this.db.accountTx.push({ id: uid(), accountId, amount, occurredAt: at, kind, description, reference })
  }
  /** Caisse et mobile money ne peuvent pas devenir négatifs ; la banque peut être à découvert. */
  private assertFunds(accountId: string, amount: number) {
    const a = this.db.accounts.find((x) => x.id === accountId)!
    if (!a.isActive) throw new BusinessError(`Le compte « ${a.name} » est désactivé`)
    if (a.accountType === 'bank') return
    const b = this.balance(accountId)
    if (b < amount) throw new BusinessError(`Solde insuffisant sur « ${a.name} » : ${b.toLocaleString('fr-FR')} FCFA disponibles`)
  }

  async financeReport(from: Date, to: Date): Promise<FinanceReport> {
    this.require('finance.view')
    const f = from.toISOString(), t = to.toISOString()
    const fd = localDay(from), td = localDay(to)
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
    const sales = this.db.sales.filter((s) => s.status === 'confirmed' && s.soldAt >= f && s.soldAt < t)
    const exp = this.db.expenses.filter((e) => e.status === 'recorded' && e.date >= fd && e.date < td)
    const revenue = sum(sales.map((s) => s.total)), cogs = sum(sales.map((s) => s.cogs)), deliveryFees = sum(sales.map((s) => s.deliveryFee))
    const grossMargin = revenue - deliveryFees - cogs
    const operatingExpenses = sum(exp.filter((e) => !e.categoryIsCogs).map((e) => e.amount))
    const supplyExpenses = sum(exp.filter((e) => e.categoryIsCogs).map((e) => e.amount))
    const otherIncome = sum(this.db.otherIncomes.filter((o) => o.receivedAt >= f && o.receivedAt < t).map((o) => o.amount))
    const warrantyExchangeCost = sum(this.db.movements.filter((m) => m.source === 'service_tickets' && m.type === 'adjustment_out' && m.occurredAt >= f && m.occurredAt < t)
      .map((m) => -m.quantity * (m.unitCost ?? 0)))
    const today = localDay(new Date())
    const open = this.db.sales.filter((s) => s.status === 'confirmed' && s.total > s.amountPaid)
    const dueOf = (s: DSale) => s.dueDate ?? localDay(new Date(new Date(s.soldAt).getTime() + 30 * 86_400_000))
    const ageOf = (s: DSale) => Math.round((new Date(today).getTime() - new Date(localDay(new Date(s.soldAt))).getTime()) / 86_400_000)
    const byCat = new Map<string, { isCogs: boolean; amount: number }>()
    for (const e of exp) {
      const name = this.db.expenseCategories.find((c) => c.id === e.categoryId)?.name ?? 'Autres charges'
      const x = byCat.get(name) ?? { isCogs: e.categoryIsCogs, amount: 0 }; x.amount += e.amount; byCat.set(name, x)
    }
    const buckets: [FinanceReport['receivablesAging'][number]['bucket'], number, number][] = [['0-30', 0, 30], ['31-60', 31, 60], ['61-90', 61, 90], ['90+', 91, 1e9]]
    const end = new Date(to.getTime() - 1000)
    const trend = Array.from({ length: 6 }, (_, i) => {
      const m0 = new Date(end.getFullYear(), end.getMonth() - 5 + i, 1), m1 = new Date(m0.getFullYear(), m0.getMonth() + 1, 1)
      const ss = this.db.sales.filter((s) => s.status === 'confirmed' && s.soldAt >= m0.toISOString() && s.soldAt < m1.toISOString())
      return { month: `${m0.getFullYear()}-${String(m0.getMonth() + 1).padStart(2, '0')}`, revenue: sum(ss.map((s) => s.total)),
        grossMargin: sum(ss.map((s) => s.total - s.deliveryFee - s.cogs)),
        operatingExpenses: sum(this.db.expenses.filter((e) => e.status === 'recorded' && !e.categoryIsCogs && e.date >= localDay(m0) && e.date < localDay(m1)).map((e) => e.amount)) }
    })
    return delay({
      revenue, salesCount: sales.length, deliveryFees, cogs, grossMargin, operatingExpenses, supplyExpenses, otherIncome, warrantyExchangeCost,
      operatingResult: grossMargin - operatingExpenses, netResult: grossMargin - operatingExpenses + otherIncome - warrantyExchangeCost,
      collected: sum(this.db.payments.filter((p) => p.saleId && p.paidAt >= f && p.paidAt < t).map((p) => p.amount)),
      disbursed: -sum(this.db.accountTx.filter((x) => ['purchase_payment', 'supplier_refund', 'expense', 'expense_reversal'].includes(x.kind)
        && x.occurredAt >= f && x.occurredAt < t).map((x) => x.amount)),
      cashAvailable: sum(this.db.accountTx.map((x) => x.amount)),
      stockValue: sum((await this.listVariants()).map((v) => v.stockValue ?? 0)),
      receivables: sum(open.map((s) => s.total - s.amountPaid)),
      receivablesOverdue: sum(open.filter((s) => dueOf(s) < today).map((s) => s.total - s.amountPaid)),
      payables: sum(this.db.purchases.filter((p) => p.status !== 'cancelled').map((p) => this.purchaseTotal(p) - p.amountPaid)),
      expensesByCategory: [...byCat].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.amount - a.amount),
      receivablesAging: buckets.map(([bucket, lo, hi]) => {
        const xs = open.filter((s) => ageOf(s) >= lo && ageOf(s) <= hi)
        return { bucket, amount: sum(xs.map((s) => s.total - s.amountPaid)), count: xs.length }
      }),
      trend,
    })
  }

  async listExpenseCategories() { return delay(this.db.expenseCategories) }

  async listExpenses(from: string, to: string): Promise<Expense[]> {
    this.require('finance.view')
    return delay(this.db.expenses.filter((e) => e.date >= from && e.date <= to)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
      .map((e) => {
        const c = this.db.expenseCategories.find((x) => x.id === e.categoryId)
        return { id: e.id, reference: e.reference, date: e.date, categoryId: e.categoryId, categoryName: c?.name ?? '', isCogs: e.categoryIsCogs,
          description: e.description, amount: e.amount, method: e.method, accountName: this.db.accounts.find((a) => a.id === e.accountId)?.name ?? '',
          receiptPath: e.receipt ? e.id : null, status: e.status, cancellationReason: e.cancellationReason }
      }))
  }

  async recordExpense(i: NewExpenseInput) {
    this.require('finance.expenses.create')
    const cat = this.db.expenseCategories.find((c) => c.id === i.categoryId)
    if (!cat) throw new BusinessError('Catégorie obligatoire')
    if (!i.description.trim()) throw new BusinessError('Libellé de la dépense obligatoire')
    if (!(i.amount > 0)) throw new BusinessError('Montant invalide')
    if (i.date > localDay(new Date())) throw new BusinessError('La date de dépense ne peut pas être dans le futur')
    this.assertFunds(i.accountId, i.amount)
    let receipt: string | null = null
    if (i.receipt) {
      if (i.receipt.size > 1_500_000) throw new BusinessError('Mode démo : justificatif limité à 1,5 Mo')
      receipt = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(i.receipt!) })
    }
    const reference = this.nextRef('DEP')
    const e: DExpense = { id: uid(), reference, amount: i.amount, date: i.date, categoryId: cat.id, categoryIsCogs: cat.isCogs, description: i.description.trim(),
      method: i.method, accountId: i.accountId, receipt, status: 'recorded', cancellationReason: null, createdAt: new Date().toISOString() }
    this.db.expenses.push(e)
    this.addTx(i.accountId, 'expense', -i.amount, new Date(i.date + 'T12:00:00').toISOString(), e.description, reference)
    this.save()
    return delay(reference)
  }

  async cancelExpense(id: string, reason: string) {
    this.require('finance.expenses.cancel')
    if (!reason.trim()) throw new BusinessError('Motif obligatoire')
    const e = this.db.expenses.find((x) => x.id === id)
    if (!e || e.status !== 'recorded') throw new BusinessError('Dépense introuvable ou déjà annulée')
    this.addTx(e.accountId, 'expense_reversal', e.amount, new Date().toISOString(), `Annulation : ${reason}`, e.reference)
    e.status = 'cancelled'; e.cancellationReason = reason
    this.logAudit('expense.cancel', 'expenses', e.id, e.reference, [{ field: 'motif', old: null, new: reason }]); this.save()
  }

  async receiptUrl(path: string) {
    const e = this.db.expenses.find((x) => x.id === path)
    if (!e?.receipt) throw new BusinessError('Justificatif introuvable')
    return e.receipt
  }

  async listAccountsAll(): Promise<FinancialAccount[]> {
    this.require('finance.view')
    return delay(this.db.accounts.map((a) => ({ id: a.id, name: a.name, accountType: a.accountType, isActive: a.isActive, balance: this.balance(a.id) })))
  }

  async listAccountTransactions(accountId?: string): Promise<AccountTransaction[]> {
    this.require('finance.view')
    return delay(this.db.accountTx.filter((t) => !accountId || t.accountId === accountId)
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 300)
      .map((t) => ({ id: t.id, accountId: t.accountId, accountName: this.db.accounts.find((a) => a.id === t.accountId)?.name ?? '',
        kind: t.kind as AccountTxKind, amount: t.amount, occurredAt: t.occurredAt, description: t.description ?? null, reference: t.reference ?? null })))
  }

  async transferFunds(fromId: string, toId: string, amount: number, note: string, at?: string) {
    if (!at) this.require('finance.treasury.manage')
    if (fromId === toId || !(amount > 0)) throw new BusinessError('Virement invalide')
    const b = this.balance(fromId)
    if (b < amount) throw new BusinessError(`Solde insuffisant (${b.toLocaleString('fr-FR')} FCFA)`)
    const ref = this.nextRef('VIR'), when = at ?? new Date().toISOString()
    this.addTx(fromId, 'transfer_out', -amount, when, note || null, ref)
    this.addTx(toId, 'transfer_in', amount, when, note || null, ref)
    if (!at) this.save()
    return delay(ref)
  }

  async recordOtherIncome(label: string, amount: number, accountId: string, receivedAt: string, seeding = false) {
    if (!seeding) this.require('finance.treasury.manage')
    if (!label.trim()) throw new BusinessError('Libellé obligatoire')
    if (!(amount > 0)) throw new BusinessError('Montant invalide')
    const when = new Date(receivedAt).toISOString()
    if (when > new Date(Date.now() + 3_600_000).toISOString()) throw new BusinessError('La date ne peut pas être dans le futur')
    const reference = this.nextRef('REV')
    this.addTx(accountId, 'other_income', amount, when, label.trim(), reference)
    this.db.otherIncomes.push({ id: uid(), reference, label: label.trim(), amount, receivedAt: when, accountId })
    if (!seeding) this.save()
    return delay(reference)
  }

  async adjustAccountBalance(accountId: string, counted: number, reason: string) {
    this.require('finance.treasury.manage')
    if (!reason.trim()) throw new BusinessError('Motif obligatoire')
    if (!(counted >= 0)) throw new BusinessError('Montant constaté invalide')
    const diff = counted - this.balance(accountId)
    if (diff === 0) throw new BusinessError('Aucun écart : le solde constaté correspond au solde théorique')
    this.addTx(accountId, 'adjustment', diff, new Date().toISOString(), `Régularisation : ${reason.trim()}`, this.nextRef('AJT'))
    this.save()
    return delay(diff)
  }

  async createAccount(name: string, type: AccountType, openingBalance: number) {
    this.require('finance.treasury.manage')
    if (!name.trim()) throw new BusinessError('Nom du compte obligatoire')
    if (this.db.accounts.some((a) => a.name.toLowerCase() === name.trim().toLowerCase())) throw new BusinessError('Un compte porte déjà ce nom')
    const id = uid()
    this.db.accounts.push({ id, name: name.trim(), accountType: type, isActive: true })
    if (openingBalance > 0) this.addTx(id, 'opening', openingBalance, new Date().toISOString(), "Solde d'ouverture", null)
    this.save()
  }

  async setAccountActive(id: string, active: boolean) {
    this.require('finance.treasury.manage')
    const a = this.db.accounts.find((x) => x.id === id)!
    if (!active && this.balance(id) !== 0) throw new BusinessError(`Videz le compte (virement) avant de le désactiver : solde ${this.balance(id).toLocaleString('fr-FR')} FCFA`)
    a.isActive = active; this.save()
  }

  async listReceivables(): Promise<Receivable[]> {
    this.require('finance.view')
    const today = localDay(new Date())
    return delay(this.db.sales.filter((s) => s.status === 'confirmed' && s.total > s.amountPaid)
      .sort((a, b) => a.soldAt.localeCompare(b.soldAt))
      .map((s) => {
        const c = this.customerName(s.customerId)
        const due = s.dueDate ?? localDay(new Date(new Date(s.soldAt).getTime() + 30 * 86_400_000))
        const last = this.db.followups.filter((f) => f.customerId === s.customerId && f.kind === 'debt').map((f) => f.createdAt).sort().at(-1) ?? null
        return { saleId: s.id, reference: s.reference, soldAt: s.soldAt, dueDate: due, dueDateSet: !!s.dueDate, total: s.total, amountPaid: s.amountPaid,
          balanceDue: s.total - s.amountPaid, daysOld: Math.round((new Date(today).getTime() - new Date(localDay(new Date(s.soldAt))).getTime()) / 86_400_000),
          overdue: due < today, customerId: s.customerId, customerName: c.name, customerPhone: c.phone, lastReminderAt: last }
      }))
  }

  // -- Phase 3 : CRM ---------------------------------------------------------
  async upcomingBirthdays(days: number): Promise<BirthdayCandidate[]> {
    this.require('customers.view')
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const out: BirthdayCandidate[] = []
    for (const c of this.db.customers) {
      if (!c.birthDate) continue
      const [y, m, d] = c.birthDate.split('-').map(Number)
      let next = new Date(today.getFullYear(), m - 1, d)
      if (next < today) next = new Date(today.getFullYear() + 1, m - 1, d)
      const daysUntil = Math.round((next.getTime() - today.getTime()) / 86_400_000)
      if (daysUntil > days) continue
      const sales = this.db.sales.filter((s) => s.customerId === c.id && s.status === 'confirmed')
      const devices = sales.flatMap((s) => s.items.filter((it) => it.serialId).map((it) => {
        const v = this.db.variants.find((x) => x.id === it.variantId)!; const p = this.db.products.find((x) => x.id === v.productId)!
        return { label: it.description, soldAt: s.soldAt, brand: p.brand, category: this.db.categories.find((k) => k.id === p.categoryId)!.slug }
      })).sort((a, b) => b.soldAt.localeCompare(a.soldAt)).slice(0, 3)
      const nowIso = new Date().toISOString()
      out.push({ customerId: c.id, firstName: c.firstName, lastName: c.lastName, phone: c.phone, commune: c.commune, birthDate: c.birthDate,
        marketingOptIn: !!c.marketingOptIn, notes: c.notes, nextBirthday: localDay(next), daysUntil, turning: next.getFullYear() - y,
        purchases: sales.length, totalSpent: sales.reduce((a, s) => a + s.total, 0), balanceDue: sales.reduce((a, s) => a + s.total - s.amountPaid, 0),
        lastPurchaseAt: sales.map((s) => s.soldAt).sort().at(-1) ?? null, devices,
        nextWarrantyExpiry: this.db.warranties.filter((w) => w.customerId === c.id && w.status === 'active' && w.expiresAt >= nowIso)
          .map((w) => w.expiresAt.slice(0, 10)).sort()[0] ?? null,
        lastBirthdayFollowup: this.db.followups.filter((f) => f.customerId === c.id && f.kind === 'birthday').map((f) => f.createdAt).sort().at(-1) ?? null })
    }
    return delay(out.sort((a, b) => a.daysUntil - b.daysUntil || a.lastName.localeCompare(b.lastName)))
  }

  async listFollowups(customerId?: string, from?: Date): Promise<Followup[]> {
    if (!this.can('customers.view') && !this.can('finance.view')) throw new BusinessError('Permission refusée')
    return delay(this.db.followups.filter((f) => (!customerId || f.customerId === customerId) && (!from || f.createdAt >= from.toISOString()))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((f) => {
        const end = new Date(new Date(f.createdAt).getTime() + 30 * 86_400_000).toISOString()
        const conv = this.db.sales.filter((s) => s.customerId === f.customerId && s.status === 'confirmed' && s.soldAt >= f.createdAt && s.soldAt < end)
        return { id: f.id, customerId: f.customerId, customerName: this.customerName(f.customerId).name ?? '', kind: f.kind, channel: f.channel,
          offer: f.offer, message: f.message, createdAt: f.createdAt, createdByName: DEMO_USERS[f.createdBy.replace('demo-', '') as RoleCode] ?? null,
          converted: conv.length > 0, convertedAmount: conv.reduce((a, s) => a + s.total, 0) }
      }))
  }

  async logFollowup(customerId: string, kind: FollowupKind, channel: FollowupChannel, offer: string | null, message: string | null, at?: string, by?: string) {
    if (!at) {
      if (kind === 'debt') { if (!this.can('customers.manage') && !this.can('finance.view')) this.require('customers.manage') }
      else this.require('customers.manage')
    }
    const c = this.db.customers.find((x) => x.id === customerId)
    if (!c) throw new BusinessError('Client introuvable')
    if ((kind === 'birthday' || kind === 'offer') && !c.marketingOptIn) {
      throw new BusinessError("Ce client n'a pas accepté de recevoir des offres : recueillez d'abord son accord")
    }
    this.db.followups.push({ id: uid(), customerId, kind, channel, offer: offer?.trim() || null, message: message?.trim() || null,
      createdAt: at ?? new Date().toISOString(), createdBy: by ?? this.session!.userId })
    if (!at) this.save()
  }

  async setMarketingConsent(customerId: string, optIn: boolean) {
    this.require('customers.manage')
    this.db.customers.find((x) => x.id === customerId)!.marketingOptIn = optIn; this.save()
  }

  async getCrmSettings() { return delay(this.db.crm) }
  async saveCrmSettings(c: CrmSettings) {
    this.require('settings.manage')
    if (!c.birthdayOffer.trim() || !c.birthdayMessage.trim()) throw new BusinessError('Offre et message obligatoires')
    this.db.crm = { birthdayOffer: c.birthdayOffer.trim(), birthdayMessage: c.birthdayMessage.trim() }; this.save()
  }

  // -- Tableau de bord -------------------------------------------------------
  // -- Factures pro forma ---------------------------------------------------
  async listProformas(): Promise<Proforma[]> {
    this.require('sales.view')
    return delay(this.db.proformas.map((p) => ({ ...p, expiresAt: new Date(new Date(p.createdAt).getTime() + p.validDays * 86_400_000).toISOString(),
      createdByName: this.db.employees.find((e) => e.profileId === p.createdBy)?.fullName ?? null }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
  }

  async createProforma(i: NewProformaInput, at?: string, asUser?: string) {
    if (!asUser) this.require('sales.create')
    if (!i.items.length) throw new BusinessError('Ajoutez au moins un appareil à la pro forma')
    if (!Number.isInteger(i.validDays) || i.validDays < 1 || i.validDays > 90) throw new BusinessError('Validité : entre 1 et 90 jours')
    const customer = i.customerId ? this.db.customers.find((c) => c.id === i.customerId) : null
    if (i.customerId && !customer) throw new BusinessError('Client introuvable')
    const name = i.recipientName.trim() || (customer ? [customer.firstName, customer.lastName].filter(Boolean).join(' ') : '')
    if (!name) throw new BusinessError('Indiquez le destinataire de la pro forma')
    const items = i.items.map((l) => {
      const qty = l.quantity ?? 1
      if (!Number.isInteger(qty) || qty < 1) throw new BusinessError('Quantité invalide')
      let description = (l.description ?? '').trim(); let price = l.unitPrice ?? null
      if (l.variantId) {
        const v = this.db.variants.find((x) => x.id === l.variantId)
        if (!v) throw new BusinessError('Article introuvable')
        const p = this.db.products.find((x) => x.id === v.productId)!
        const list = v.promoPrice ?? v.salePrice
        description ||= [p.name, v.storage, v.color].filter(Boolean).join(' ')
        price ??= list
        if (price < list && !asUser && !this.can('sales.discount.override')) {
          throw new BusinessError('Remise non autorisée : seul le directeur peut proposer un prix inférieur au prix catalogue')
        }
      } else if (!description) throw new BusinessError('Décrivez chaque appareil de la pro forma')
      if (!price || price <= 0) throw new BusinessError(`Prix invalide pour « ${description} »`)
      price = Math.round(price)
      return { variantId: l.variantId ?? null, description, quantity: qty, unitPrice: price, lineTotal: qty * price, warranty: l.warranty?.trim() || null }
    })
    const reference = this.nextRef('PF')
    const id = uid()
    this.db.proformas.push({ id, reference, customerId: customer?.id ?? null, recipientTitle: i.recipientTitle, recipientName: name,
      recipientPhone: i.recipientPhone?.trim() || customer?.phone || null, validDays: i.validDays, items,
      total: items.reduce((a, l) => a + l.lineTotal, 0), notes: i.notes?.trim() || null, createdAt: at ?? new Date().toISOString(),
      createdBy: asUser ?? this.session!.userId })
    this.save()
    return delay({ proformaId: id, reference })
  }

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
    return delay({ ...c, followups: await this.listFollowups(id), sales: sales.map((s) => this.toSummary(s)),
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
    if (!at) this.assertFunds(accountId, amount)
    const when = at ?? new Date().toISOString()
    this.db.payments.push({ id: uid(), saleId: null, purchaseId, method, accountId, amount, paidAt: when })
    this.addTx(accountId, 'purchase_payment', -amount, when, `Paiement ${p.reference}`, p.reference)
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
      const found = this.db.suppliers.find((x) => x.name === name)
      if (found) return found.id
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
    void this.paySupplier(p2.id, 'bank_transfer', acc('bank'), 500000, undefined, days(4))

    // 3. Commande en attente de livraison
    void this.createPurchase({ supplierId: dubai, shippingFees: 60000, otherFees: 0, expectedAt: days(-5).slice(0, 10),
      items: [{ variantId: v('IPHONE15PR-128').id, quantity: 4, unitCost: 510000 }] }, days(2))
  }

  // -- Équipe ------------------------------------------------------------------
  async listEmployees() { this.require('employees.view'); return delay(this.db.employees) }
  async listRoles(): Promise<Role[]> {
    return delay([...(Object.keys(ROLES) as RoleCode[]).map((r) => ({ id: r, code: r, name: ROLES[r].name })),
      ...(this.db.customRoles ?? []).map((r) => ({ id: r.id, code: 'custom', name: r.name }))])
  }
  async inviteEmployee(i: InviteEmployeeInput) {
    this.require('employees.manage')
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(i.email)) throw new BusinessError('Adresse e-mail invalide')
    if (!i.fullName.trim() || !i.jobTitle.trim()) throw new BusinessError('Nom et fonction obligatoires')
    if (i.roleId === 'admin' && !this.can('settings.roles')) throw new BusinessError('Seule la direction peut créer un compte Directeur')
    // Mode démo : aucun e-mail n'est envoyé ; le compte apparaît dans la liste.
    this.db.employees.push({ id: uid(), profileId: `invite-${uid()}`, fullName: i.fullName, phone: i.phone ?? null, jobTitle: i.jobTitle,
      hiredAt: i.hiredAt ?? null, status: 'active', roleName: ROLES[i.roleId as RoleCode]?.name ?? this.db.customRoles?.find((r) => r.id === i.roleId)?.name ?? null,
      commissionRate: i.commissionRate, roleId: i.roleId } as Employee)
    this.save()
  }
  async setEmployeeActive(employeeId: string, active: boolean) {
    this.require('employees.manage')
    const e = this.db.employees.find((x) => x.id === employeeId)!
    if (e.profileId === this.session?.userId) throw new BusinessError('Vous ne pouvez pas suspendre votre propre compte')
    e.status = active ? 'active' : 'suspended'; this.save()
  }

  // -- Phase 6 : équipe, rapports, paramètres ---------------------------------
  private logAudit(action: string, tableName: string, recordId: string | null, label: string | null, changes: DAudit['changes'] = []) {
    const a = (this.db.audit ??= [])
    a.push({ id: (a[a.length - 1]?.id ?? 0) + 1, createdAt: new Date().toISOString(), action, tableName, recordId, actor: this.session?.userId ?? 'system', label, changes })
  }
  private diff<T extends object>(before: T, after: T) {
    return (Object.keys(after) as (keyof T)[]).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
      .map((k) => ({ field: String(k), old: before[k] as unknown, new: after[k] as unknown }))
  }
  private nameOf(userId: string | null | undefined) {
    if (!userId) return null
    return this.db.employees.find((e) => e.profileId === userId)?.fullName ?? DEMO_USERS[userId.replace('demo-', '') as RoleCode] ?? null
  }
  private roleIdOf(e: Employee) {
    const x = e as Employee & { roleId?: string }
    if (x.roleId) return x.roleId
    if (e.profileId?.startsWith('demo-')) return e.profileId.slice(5)
    return (Object.keys(ROLES) as RoleCode[]).find((r) => ROLES[r].name === e.roleName) ?? null
  }
  private permsOf(roleId: string) {
    return this.db.rolePerms?.[roleId as RoleCode] ?? (ROLES[roleId as RoleCode]?.permissions as readonly string[] | undefined)
      ?? this.db.customRoles?.find((r) => r.id === roleId)?.permissions ?? []
  }

  async updateEmployee(id: string, u: EmployeeUpdate) {
    this.require('employees.manage')
    const e = this.db.employees.find((x) => x.id === id) as (Employee & { roleId?: string }) | undefined
    if (!e) throw new BusinessError('Employé introuvable')
    const before = { jobTitle: e.jobTitle, phone: e.phone, commissionRate: e.commissionRate, roleName: e.roleName }
    if (u.commissionRate != null && (u.commissionRate < 0 || u.commissionRate > 100)) throw new BusinessError('Taux de commission entre 0 et 100 %')
    if (u.roleId && u.roleId !== this.roleIdOf(e)) {
      this.require('settings.roles')
      const admins = this.db.employees.filter((x) => x.status === 'active' && this.roleIdOf(x) === 'admin')
      if (this.roleIdOf(e) === 'admin' && admins.length <= 1) throw new BusinessError('Il doit rester au moins un administrateur actif')
      if (e.profileId?.startsWith('demo-')) throw new BusinessError('Mode démo : le rôle des profils de démonstration ne change pas (utilisez un employé invité)')
      e.roleId = u.roleId
      e.roleName = ROLES[u.roleId as RoleCode]?.name ?? this.db.customRoles?.find((r) => r.id === u.roleId)?.name ?? e.roleName
    }
    if (u.jobTitle?.trim()) e.jobTitle = u.jobTitle.trim()
    if (u.phone?.trim()) e.phone = u.phone.trim()
    if (u.commissionRate != null) e.commissionRate = u.commissionRate
    this.logAudit('UPDATE', 'employees', e.id, e.fullName, this.diff(before, { jobTitle: e.jobTitle, phone: e.phone, commissionRate: e.commissionRate, roleName: e.roleName }))
    this.save(); await delay(null)
  }

  async teamPerformance(from: Date, to: Date): Promise<TeamMemberPerf[]> {
    this.require('employees.view')
    const mgr = this.can('employees.manage')
    const f = from.toISOString(), t = to.toISOString()
    const monthKeys = new Set<string>()
    for (const d = new Date(from.getFullYear(), from.getMonth(), 1); d < to; d.setMonth(d.getMonth() + 1)) monthKeys.add(localDay(d).slice(0, 7))
    const rows = this.db.employees.filter((e) => e.profileId).map((e) => {
      const sales = this.db.sales.filter((s) => s.status === 'confirmed' && s.sellerId === e.profileId && s.soldAt >= f && s.soldAt < t)
      const items = sales.flatMap((s) => s.items)
      const revenue = items.reduce((a, i) => a + i.quantity * i.unitPrice - i.discount, 0)
      const margin = items.reduce((a, i) => a + i.quantity * i.unitPrice - i.discount - i.quantity * i.unitCost, 0)
      const tg = (this.db.targets ?? []).filter((x) => x.employeeId === e.id && monthKeys.has(x.month.slice(0, 7)))
      const sum = (k: 'revenueTarget' | 'unitsTarget' | 'marginTarget') => (tg.some((x) => x[k] != null) ? tg.reduce((a, x) => a + (x[k] ?? 0), 0) : null)
      return { employeeId: e.id, fullName: e.fullName, jobTitle: e.jobTitle, status: e.status, commissionRate: e.commissionRate,
        salesCount: sales.length, units: items.reduce((a, i) => a + i.quantity, 0), revenue,
        margin: mgr ? margin : null, commission: mgr ? Math.round(margin * e.commissionRate / 100) : null,
        revenueTarget: sum('revenueTarget'), unitsTarget: sum('unitsTarget'), marginTarget: mgr ? sum('marginTarget') : null }
    }).filter((r) => r.status === 'active' || r.salesCount > 0)
    return delay(rows.sort((a, b) => b.revenue - a.revenue || a.fullName.localeCompare(b.fullName)))
  }

  async saveSalesTarget(i: SalesTargetInput) {
    this.require('employees.manage')
    if (!this.db.employees.some((e) => e.id === i.employeeId)) throw new BusinessError('Employé introuvable')
    if ([i.revenueTarget, i.unitsTarget, i.marginTarget].some((x) => x != null && x < 0)) throw new BusinessError('Un objectif ne peut pas être négatif')
    const month = i.month.slice(0, 7) + '-01'
    const list = (this.db.targets ??= [])
    const k = list.findIndex((x) => x.employeeId === i.employeeId && x.month === month)
    const empty = i.revenueTarget == null && i.unitsTarget == null && i.marginTarget == null
    const before = k >= 0 ? { ...list[k] } : null
    if (empty) { if (k >= 0) list.splice(k, 1) }
    else if (k >= 0) Object.assign(list[k], { revenueTarget: i.revenueTarget, unitsTarget: i.unitsTarget, marginTarget: i.marginTarget })
    else list.push({ employeeId: i.employeeId, month, revenueTarget: i.revenueTarget, unitsTarget: i.unitsTarget, marginTarget: i.marginTarget })
    const name = this.db.employees.find((e) => e.id === i.employeeId)!.fullName
    this.logAudit(empty ? 'DELETE' : before ? 'UPDATE' : 'INSERT', 'sales_targets', i.employeeId, `${name} — ${month.slice(0, 7)}`,
      before && !empty ? this.diff({ revenueTarget: before.revenueTarget, unitsTarget: before.unitsTarget, marginTarget: before.marginTarget },
        { revenueTarget: i.revenueTarget, unitsTarget: i.unitsTarget, marginTarget: i.marginTarget }) : [])
    this.save(); await delay(null)
  }

  private itemLabel(variantId: string) {
    const v = this.db.variants.find((x) => x.id === variantId)!
    const p = this.db.products.find((x) => x.id === v.productId)!
    return { label: [p.name, v.storage, v.color].filter(Boolean).join(' · '), brand: p.brand, categoryName: this.db.categories.find((c) => c.id === p.categoryId)!.name }
  }

  async salesReport(from: Date, to: Date): Promise<SalesReport> {
    this.require('reports.sales')
    const fin = this.can('reports.finance')
    const f = from.toISOString(), t = to.toISOString()
    const inRange = this.db.sales.filter((s) => s.soldAt >= f && s.soldAt < t)
    const sales = inRange.filter((s) => s.status === 'confirmed')
    const m = (x: number) => (fin ? x : null)
    const saleMargin = (s: DSale) => s.total - s.deliveryFee - s.cogs
    const group = <K extends string>(keys: { key: K; revenue: number; margin: number; units?: number; count?: number }[]) => {
      const g = new Map<K, { revenue: number; margin: number; units: number; count: number }>()
      for (const x of keys) {
        const c = g.get(x.key) ?? { revenue: 0, margin: 0, units: 0, count: 0 }
        c.revenue += x.revenue; c.margin += x.margin; c.units += x.units ?? 0; c.count += x.count ?? 0; g.set(x.key, c)
      }
      return [...g.entries()].sort((a, b) => b[1].revenue - a[1].revenue)
    }
    const items = sales.flatMap((s) => s.items.map((i) => ({ ...i, ...this.itemLabel(i.variantId), lineTotal: i.quantity * i.unitPrice - i.discount })))
    return delay({
      totals: { salesCount: sales.length, revenue: sales.reduce((a, s) => a + s.total, 0), deliveryFees: sales.reduce((a, s) => a + s.deliveryFee, 0),
        discounts: sales.reduce((a, s) => a + s.discountTotal, 0), collected: sales.reduce((a, s) => a + s.amountPaid, 0),
        units: items.reduce((a, i) => a + i.quantity, 0), margin: m(sales.reduce((a, s) => a + saleMargin(s), 0)),
        cancelledCount: inRange.filter((s) => s.status === 'cancelled').length },
      byDay: group(sales.map((s) => ({ key: localDay(new Date(s.soldAt)), revenue: s.total, margin: saleMargin(s), count: 1 })))
        .map(([day, c]) => ({ day, salesCount: c.count, revenue: c.revenue, margin: m(c.margin) })).sort((a, b) => a.day.localeCompare(b.day)),
      byProduct: group(items.map((i) => ({ key: i.variantId, revenue: i.lineTotal, margin: i.lineTotal - i.quantity * i.unitCost, units: i.quantity })))
        .map(([variantId, c]) => ({ variantId, ...this.itemLabel(variantId), units: c.units, revenue: c.revenue, margin: m(c.margin) })),
      byCategory: group(items.map((i) => ({ key: i.categoryName, revenue: i.lineTotal, margin: i.lineTotal - i.quantity * i.unitCost, units: i.quantity })))
        .map(([label, c]) => ({ label, units: c.units, revenue: c.revenue, margin: m(c.margin) })),
      bySeller: group(sales.map((s) => ({ key: this.nameOf(s.sellerId) ?? '—', revenue: s.total, margin: saleMargin(s), count: 1 })))
        .map(([label, c]) => ({ label, salesCount: c.count, revenue: c.revenue, margin: m(c.margin) })),
      byChannel: group(sales.map((s) => ({ key: s.channel, revenue: s.total, margin: saleMargin(s), count: 1 })))
        .map(([channel, c]) => ({ label: channel, channel, salesCount: c.count, revenue: c.revenue, margin: m(c.margin) })),
    })
  }

  async stockReport(): Promise<StockReportRow[]> {
    if (!this.can('reports.sales') && !this.can('stock.view')) this.require('reports.sales')
    const cost = this.can('products.cost.view')
    const variants = await this.listVariants()
    const since90 = new Date(Date.now() - 90 * 86_400_000).toISOString()
    const rows = variants.map((v) => {
      const sold = this.db.sales.filter((s) => s.status === 'confirmed').flatMap((s) => s.items.filter((i) => i.variantId === v.variantId).map((i) => ({ at: s.soldAt, q: i.quantity })))
      const ins = this.db.movements.filter((mv) => mv.variantId === v.variantId && mv.quantity > 0).map((mv) => mv.occurredAt).sort()
      const serials = this.db.serials.filter((x) => x.variantId === v.variantId && (x.status === 'available' || x.status === 'reserved')).map((x) => x.receivedAt).sort()
      const dv = this.db.variants.find((x) => x.id === v.variantId)!
      return { variantId: v.variantId, sku: v.sku, label: [v.productName, v.storage, v.color].filter(Boolean).join(' · '), brand: v.brand, categoryName: v.categoryName,
        condition: v.condition, isSerialized: v.isSerialized, onHand: v.onHand, reserved: v.reserved, retailValue: v.onHand * (v.promoPrice ?? v.salePrice),
        costValue: cost ? v.onHand * dv.costPrice : null, lastSaleAt: sold.map((x) => x.at).sort().pop() ?? null,
        sold90d: sold.filter((x) => x.at >= since90).reduce((a, x) => a + x.q, 0), lastInAt: ins[ins.length - 1] ?? null,
        oldestUnitAt: v.isSerialized ? serials[0] ?? null : ins[ins.length - 1] ?? null }
    })
    return rows.sort((a, b) => a.categoryName.localeCompare(b.categoryName) || a.label.localeCompare(b.label))
  }

  async serviceReport(from: Date, to: Date): Promise<ServiceReport> {
    this.require('service.view')
    const f = from.toISOString(), t = to.toISOString()
    const tk = this.db.tickets
    const opened = tk.filter((x) => x.receivedAt >= f && x.receivedAt < t)
    const returned = tk.filter((x) => x.status === 'returned' && x.returnedAt && x.returnedAt >= f && x.returnedAt < t)
    const byType: Record<string, number> = {}
    for (const x of opened) byType[x.ticketType] = (byType[x.ticketType] ?? 0) + 1
    return delay({ opened: opened.length, openedUnderWarranty: opened.filter((x) => x.underWarranty).length, returned: returned.length,
      rejected: tk.filter((x) => x.status === 'rejected' && x.updatedAt >= f && x.updatedAt < t).length,
      openNow: tk.filter((x) => !['returned', 'rejected', 'closed'].includes(x.status)).length, readyNow: tk.filter((x) => x.status === 'ready').length,
      revenue: returned.reduce((a, x) => a + x.amountPaid, 0),
      avgDays: returned.length ? Math.round(returned.reduce((a, x) => a + (new Date(x.returnedAt!).getTime() - new Date(x.receivedAt).getTime()) / 86_400_000, 0) / returned.length * 10) / 10 : null,
      byType })
  }

  async getOrgSettings(): Promise<OrgSettings> {
    return delay({ ...DEFAULT_ORG, ...this.db.org, maxDiscountPercent: this.db.settings.maxDiscountPercent })
  }
  async getCompanyStamp() {
    return delay(this.db.stamp ?? null)
  }
  async saveCompanyStamp(image: string | null) {
    this.require('settings.manage')
    const img = image?.trim() || null
    if (img && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(img)) throw new BusinessError('Image invalide : PNG, JPEG ou WebP attendu')
    if (img && img.length > 600000) throw new BusinessError('Image trop lourde (450 Ko au plus)')
    this.db.stamp = img
    this.logAudit(img ? 'stamp.update' : 'stamp.remove', 'org_assets', 'org', 'Cachet et signature', img ? [{ field: 'taille', old: null, new: img.length }] : [])
    this.save()
    return delay(undefined)
  }
  async saveOrgSettings(o: OrgSettings) {
    this.require('settings.manage')
    if (!o.name.trim()) throw new BusinessError('Nom commercial obligatoire')
    if (o.maxDiscountPercent < 0 || o.maxDiscountPercent > 100) throw new BusinessError('Remise maximale entre 0 et 100 %')
    const before = { ...DEFAULT_ORG, ...this.db.org, maxDiscountPercent: this.db.settings.maxDiscountPercent }
    const { maxDiscountPercent, ...org } = o
    const clean = Object.fromEntries(Object.entries(org).map(([k, v]) => [k, typeof v === 'string' ? v.trim() || null : v])) as typeof org
    this.db.org = { ...clean, name: o.name.trim() }
    this.db.settings.maxDiscountPercent = maxDiscountPercent
    this.logAudit('UPDATE', 'organizations', 'org', o.name, this.diff(before, { ...this.db.org, maxDiscountPercent }))
    this.save(); await delay(null)
  }

  async listWarrantyRules(): Promise<WarrantyRule[]> {
    return delay(this.db.warrantyRules.map((r) => {
      const c = r.categorySlug ? this.db.categories.find((x) => x.slug === r.categorySlug) : null
      return { id: r.id!, name: r.name!, categoryId: c?.id ?? null, categoryName: c?.name ?? null, condition: r.condition, durationMonths: r.months,
        warrantyType: r.type, conditionsText: r.conditions, isActive: r.isActive !== false }
    }).sort((a, b) => a.name.localeCompare(b.name)))
  }
  async saveWarrantyRule(r: WarrantyRuleInput) {
    this.require('settings.warranties')
    if (!r.name.trim()) throw new BusinessError('Nom de la règle obligatoire')
    if (!(r.durationMonths >= 0 && r.durationMonths <= 60)) throw new BusinessError('Durée de garantie entre 0 et 60 mois')
    const slug = r.categoryId ? this.db.categories.find((c) => c.id === r.categoryId)?.slug ?? null : null
    const next: DWarrantyRule = { id: r.id ?? uid(), name: r.name.trim(), isActive: r.isActive, categorySlug: slug, condition: r.condition,
      months: r.durationMonths, type: r.warrantyType, conditions: r.conditionsText?.trim() ?? '' }
    const k = this.db.warrantyRules.findIndex((x) => x.id === r.id)
    if (k >= 0) {
      const b = this.db.warrantyRules[k]
      this.logAudit('UPDATE', 'warranty_rules', next.id!, next.name!, this.diff({ name: b.name, months: b.months, type: b.type, condition: b.condition, categorySlug: b.categorySlug, isActive: b.isActive !== false, conditions: b.conditions },
        { name: next.name, months: next.months, type: next.type, condition: next.condition, categorySlug: next.categorySlug, isActive: next.isActive !== false, conditions: next.conditions }))
      this.db.warrantyRules[k] = next
    } else {
      this.db.warrantyRules.push(next)
      this.logAudit('INSERT', 'warranty_rules', next.id!, next.name!)
    }
    this.save()
    return delay(next.id!)
  }

  async listRolesPermissions(): Promise<{ permissions: PermissionInfo[]; roles: RoleDetail[] }> {
    this.require('settings.roles')
    const members = (id: string) => this.db.employees.filter((e) => e.status === 'active' && this.roleIdOf(e) === id).length
    const roles: RoleDetail[] = [
      ...(Object.keys(ROLES) as RoleCode[]).map((r) => ({ id: r, code: r, name: ROLES[r].name, isSystem: true, members: members(r), permissions: [...this.permsOf(r)].sort() })),
      ...(this.db.customRoles ?? []).map((r) => ({ id: r.id, code: 'custom', name: r.name, isSystem: false, members: members(r.id), permissions: [...r.permissions].sort() })),
    ]
    return delay({ permissions: PERMISSION_INFO, roles })
  }
  async setRolePermissions(roleId: string, codes: string[]) {
    this.require('settings.roles')
    if (roleId === 'admin') throw new BusinessError('Le rôle Administrateur / Directeur conserve toutes les autorisations')
    const unknown = codes.find((c) => !PERMISSION_INFO.some((p) => p.code === c))
    if (unknown) throw new BusinessError(`Autorisation inconnue : ${unknown}`)
    const old = [...this.permsOf(roleId)].sort()
    const next = [...new Set(codes)].sort()
    const custom = this.db.customRoles?.find((r) => r.id === roleId)
    if (custom) custom.permissions = next
    else if (ROLES[roleId as RoleCode]) (this.db.rolePerms ??= {})[roleId as RoleCode] = next
    else throw new BusinessError('Rôle introuvable')
    const name = custom?.name ?? ROLES[roleId as RoleCode].name
    this.logAudit('role.permissions', 'roles', roleId, name, [{ field: 'permissions', old, new: next }])
    this.save(); await delay(null)
  }
  async createRole(name: string, copyFrom?: string) {
    this.require('settings.roles')
    if (!name.trim()) throw new BusinessError('Nom du rôle obligatoire')
    const all = [...Object.values(ROLES).map((r) => r.name), ...(this.db.customRoles ?? []).map((r) => r.name)]
    if (all.some((n) => n.toLowerCase() === name.trim().toLowerCase())) throw new BusinessError('Un rôle porte déjà ce nom')
    const r: DCustomRole = { id: uid(), name: name.trim(), permissions: copyFrom ? [...this.permsOf(copyFrom)] : [] }
    ;(this.db.customRoles ??= []).push(r)
    this.logAudit('INSERT', 'roles', r.id, r.name)
    this.save()
    return delay(r.id)
  }

  async listAudit(opts: { limit?: number; before?: string; table?: string } = {}): Promise<AuditEntry[]> {
    this.require('audit.view')
    const before = opts.before ? Number(opts.before) : Infinity
    const rows = (this.db.audit ?? []).filter((a) => a.id < before && (!opts.table || a.tableName === opts.table))
      .sort((a, b) => b.id - a.id).slice(0, opts.limit ?? 100)
    return delay(rows.map((a) => ({ id: String(a.id), createdAt: a.createdAt, action: a.action, tableName: a.tableName, recordId: a.recordId,
      actorName: this.nameOf(a.actor) ?? (a.actor === 'system' ? 'Système' : null), label: a.label, changes: a.changes })))
  }
  async listSyncLog(): Promise<SyncLogEntry[]> {
    this.require('settings.manage')
    const web = this.db.orders.filter((o) => o.channel === 'website').map((o, k) => ({ id: k + 1, provider: 'shopify', entity: 'order', externalId: o.notes ?? o.reference,
      direction: 'pull', status: 'success', message: `Commande ${o.reference} importée`, createdAt: o.createdAt }))
    return delay(web.sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
  }
  async runShopifySync(): Promise<{ updated: number; skipped: number }> {
    this.require('settings.manage')
    throw new BusinessError('Mode démonstration : la synchronisation Shopify n\'est disponible qu\'avec Supabase et les secrets Shopify configurés.')
  }

  // -- Phase d'essai : imports (mêmes contrôles que import_catalog / import_customers)
  async importCatalog(rows: Record<string, string>[], dryRun: boolean): Promise<ImportCatalogReport> {
    this.require('products.import')
    if (!rows.length) throw new BusinessError('Fichier vide')
    const errors: ImportError[] = []
    const digits = (v?: string) => { const d = (v ?? '').replace(/[^0-9]/g, ''); return d === '' ? null : Number(d) }
    const condOf = (v?: string): Condition | null | undefined => {
      const k = (v ?? '').trim().toLowerCase()
      if (['', 'neuf', 'new', 'scellé', 'scelle'].includes(k)) return 'new'
      if (['quasi neuf', 'quasi-neuf', 'like_new', 'comme neuf'].includes(k)) return 'like_new'
      if (['seconde main', 'occasion', 'used', 'reconditionné', 'reconditionne'].includes(k)) return 'used'
      return null
    }
    const seenSku = new Set<string>(), seenImei = new Set<string>(), products = new Set<string>()
    type Prep = { pkey: string; categoryId: string; brand: string; name: string; serialized: boolean; sku: string; barcode: string | null; storage: string | null; color: string | null; condition: Condition; price: number; promo: number | null; cost: number; alert: number; qty: number; imeis: string[] }
    const prepared: Prep[] = []
    let units = 0, imeis = 0, value = 0
    rows.forEach((r, k) => {
      const line = k + 2
      const err = (message: string) => errors.push({ line, message })
      const cat = this.db.categories.find((c) => c.name.toLowerCase() === (r.categorie ?? '').trim().toLowerCase() || c.slug === (r.categorie ?? '').trim().toLowerCase())
      if (!cat) return err(`Catégorie inconnue : « ${r.categorie ?? ''} »`)
      const name = (r.nom ?? '').trim(), sku = (r.sku ?? '').trim().toUpperCase()
      if (!name) return err('Nom du produit manquant')
      if (!sku) return err('Référence (SKU) manquante')
      if (seenSku.has(sku)) return err(`SKU ${sku} en double dans le fichier`)
      seenSku.add(sku)
      if (this.db.variants.some((v) => v.sku.toUpperCase() === sku)) return err(`SKU ${sku} déjà au catalogue (le stock d'ouverture ne s'importe qu'une fois)`)
      const condition = condOf(r.etat)
      if (!condition) return err(`État inconnu : « ${r.etat} » (neuf, quasi neuf, seconde main)`)
      const price = digits(r.prix_vente), promo = digits(r.prix_promo), cost = digits(r.cout) ?? 0
      let qty = digits(r.quantite)
      if (price == null) return err('Prix de vente manquant')
      if (promo != null && promo >= price) return err('Prix promo supérieur ou égal au prix de vente')
      const flag = (r.serialise ?? '').trim().toLowerCase()
      const serialized = flag === 'oui' ? true : flag === 'non' ? false : cat.isSerializedDefault
      const list = (r.imei ?? '').split(/[|,;\s]+/).filter(Boolean)
      if (serialized) {
        if (qty != null && qty !== list.length) return err(`Quantité ${qty} mais ${list.length} IMEI / n° de série fournis`)
        qty = list.length
        for (const x of list) {
          if (/^\d+$/.test(x) && x.length !== 15) err(`IMEI ${x} invalide (15 chiffres attendus)`)
          else if (seenImei.has(x)) err(`IMEI / n° de série ${x} en double dans le fichier`)
          else if (this.db.serials.some((sn) => sn.imei1 === x || sn.imei2 === x || sn.serialNumber === x)) err(`IMEI / n° de série ${x} déjà enregistré`)
          seenImei.add(x)
        }
      } else if (list.length) return err("IMEI fournis pour un produit non suivi à l'unité (colonne serialise = oui ?)")
      qty ??= 0
      if (qty > 0 && cost === 0) return err("Coût d'achat obligatoire pour le stock d'ouverture (marges justes)")
      const pkey = `${cat.id}|${(r.marque ?? '').trim().toLowerCase()}|${name.toLowerCase()}`
      products.add(pkey); units += qty; value += qty * cost; if (serialized) imeis += qty
      prepared.push({ pkey, categoryId: cat.id, brand: (r.marque ?? '').trim(), name, serialized, sku, barcode: r.code_barres?.trim() || null,
        storage: r.stockage?.trim() || null, color: r.couleur?.trim() || null, condition, price, promo, cost, alert: digits(r.seuil_alerte) ?? 2, qty, imeis: list })
    })
    const report = { lines: rows.length, products: products.size, variants: prepared.length, units, imeis, costValue: value, errors }
    if (dryRun) return delay(report)
    if (errors.length) throw new BusinessError(`Import annulé : ${errors.length} erreur(s), ex. ligne ${errors[0].line} : ${errors[0].message}`)
    if (units > 0) this.require('stock.entry')
    const pids = new Map<string, string>()
    const ref = this.nextRef('ENT')
    for (const x of prepared) {
      let productId = pids.get(x.pkey)
      if (!productId) {
        productId = uid(); pids.set(x.pkey, productId)
        this.db.products.push({ id: productId, name: x.name, brand: x.brand, categoryId: x.categoryId, isSerialized: x.serialized, warrantyMonths: null })
      }
      const variantId = uid()
      this.db.variants.push({ id: variantId, productId, sku: x.sku, barcode: x.barcode, storage: x.storage, color: x.color, condition: x.condition,
        salePrice: x.price, promoPrice: x.promo, costPrice: 0, alertThreshold: x.alert })
      const reason = "Stock d'ouverture (import)"
      if (x.serialized) for (const code of x.imeis) {
        const id = uid(); const isImei = /^\d{15}$/.test(code)
        this.db.serials.push({ id, variantId, imei1: isImei ? code : null, imei2: null, serialNumber: isImei ? null : code, condition: x.condition,
          unitCost: x.cost, status: 'available', receivedAt: new Date().toISOString() })
        this.addMovement({ variantId, serialId: id, type: 'opening', quantity: 1, unitCost: x.cost, reason, reference: ref })
      } else if (x.qty > 0) this.addMovement({ variantId, serialId: null, type: 'opening', quantity: x.qty, unitCost: x.cost, reason, reference: ref })
    }
    this.logAudit('import.catalog', 'products', null, `${report.variants} référence(s), ${units} unité(s)`)
    this.save()
    return delay(report)
  }

  async importCustomers(rows: Record<string, string>[], dryRun: boolean): Promise<ImportCustomersReport> {
    this.require('customers.manage')
    if (!rows.length) throw new BusinessError('Fichier vide')
    const errors: ImportError[] = []
    const seen = new Set<string>(); let skipped = 0
    const ok: Customer[] = []
    rows.forEach((r, k) => {
      const line = k + 2
      const phone = (r.telephone ?? '').replace(/[^0-9+]/g, '').replace(/^(\+225|00225)/, '')
      if (!(r.nom ?? '').trim()) return errors.push({ line, message: 'Nom manquant' })
      if (!/^\d{8,10}$/.test(phone)) return errors.push({ line, message: `Téléphone invalide : « ${r.telephone ?? ''} »` })
      if (seen.has(phone)) return errors.push({ line, message: `Téléphone ${phone} en double dans le fichier` })
      seen.add(phone)
      const birth = (r.date_naissance ?? '').trim() || null
      if (birth && (!/^\d{4}-\d{2}-\d{2}$/.test(birth) || isNaN(Date.parse(birth)))) return errors.push({ line, message: 'Date de naissance illisible (AAAA-MM-JJ)' })
      if (birth && (birth > localDay(new Date()) || birth < '1900-01-01')) return errors.push({ line, message: 'Date de naissance impossible' })
      if (this.db.customers.some((c) => c.phone === phone)) { skipped++; return }
      ok.push({ id: uid(), firstName: r.prenom?.trim() || null, lastName: r.nom.trim(), phone, email: r.email?.trim() || null, commune: r.commune?.trim() || null,
        birthDate: birth, notes: r.notes?.trim() || null, marketingOptIn: ['oui', 'yes', '1', 'true', 'x'].includes((r.consentement ?? '').trim().toLowerCase()) } as Customer)
    })
    const report = { lines: rows.length, created: ok.length, skipped, errors }
    if (dryRun) return delay(report)
    if (errors.length) throw new BusinessError(`Import annulé : ${errors.length} erreur(s), ex. ligne ${errors[0].line} : ${errors[0].message}`)
    this.db.customers.push(...ok)
    this.logAudit('import.customers', 'customers', null, `${ok.length} client(s)`)
    this.save()
    return delay(report)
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


  // -- Phase 4 : SAV et historique des appareils ------------------------------
  private userName(id: string | null | undefined) {
    return id ? this.db.employees.find((e) => e.profileId === id)?.fullName ?? null : null
  }
  private activeWarranty(serialId: string) {
    const today = localDay(new Date())
    return this.db.warranties.filter((w) => w.serialId === serialId && (w.status === 'active' || w.status === 'claimed') && w.expiresAt.slice(0, 10) >= today)
      .sort((a, b) => b.expiresAt.localeCompare(a.expiresAt))[0] ?? null
  }
  private toTicket(t: DTicket): ServiceTicket {
    const serial = t.serialNumberId ? this.db.serials.find((x) => x.id === t.serialNumberId) : null
    const v = serial ? this.db.variants.find((x) => x.id === serial.variantId) : null
    const p = v ? this.db.products.find((x) => x.id === v.productId) : null
    const w = t.warrantyId ? this.db.warranties.find((x) => x.id === t.warrantyId) : null
    const sale = serial ? this.db.sales.find((x) => x.status === 'confirmed' && x.items.some((i) => i.serialId === serial.id)) : null
    const { events: _e, deviceDescription, warrantyId: _w, createdBy, serialPrevStatus: _s, replacementSerialId, exchangedAt, ...rest } = t // eslint-disable-line @typescript-eslint/no-unused-vars
    const rs = replacementSerialId ? this.db.serials.find((x) => x.id === replacementSerialId) : null
    const rv = rs ? this.db.variants.find((x) => x.id === rs.variantId) : null
    const rp = rv ? this.db.products.find((x) => x.id === rv.productId) : null
    return { ...rest, variantId: serial?.variantId ?? null, replacementSerialId: replacementSerialId ?? null, exchangedAt: exchangedAt ?? null,
      replacementImei: rs ? rs.imei1 ?? rs.serialNumber : null, replacementName: rv ? [rp?.name, rv.storage, rv.color].filter(Boolean).join(' ') : null,
      cost: this.can('finance.view') || this.can('service.manage') ? t.cost : null,
      imei: serial?.imei1 ?? null, serialNumber: serial?.serialNumber ?? null,
      deviceName: deviceDescription ?? [p?.name, v?.storage, v?.color].filter(Boolean).join(' '),
      saleReference: sale?.reference ?? null, warrantyNumber: w?.number ?? null, warrantyExpiresAt: w?.expiresAt ?? null,
      assignedToName: null, createdByName: this.userName(createdBy) }
  }

  async listServiceTickets(): Promise<ServiceTicket[]> {
    this.require('service.view')
    return delay(this.db.tickets.map((t) => this.toTicket(t)).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)))
  }

  async getServiceTicket(id: string): Promise<ServiceTicketDetail> {
    this.require('service.view')
    const t = this.db.tickets.find((x) => x.id === id)
    if (!t) throw new BusinessError('Dossier SAV introuvable')
    return delay({ ...this.toTicket(t), events: t.events.map(({ createdBy, ...e }) => ({ ...e, createdByName: this.userName(createdBy) })) })
  }

  async createServiceTicket(i: NewServiceTicketInput, at?: string, asUser?: string) {
    if (!asUser) this.require('service.manage')
    const when = at ?? new Date().toISOString(); const by = asUser ?? this.session!.userId
    if (!i.issue.trim()) throw new BusinessError('Décrivez la panne ou le motif du dépôt')
    if ((i.estimate ?? 0) < 0) throw new BusinessError('Devis invalide')
    let customerId = i.customerId ?? null
    let warranty: DWarranty | null = null
    const serial = i.serialNumberId ? this.db.serials.find((x) => x.id === i.serialNumberId) : null
    if (i.serialNumberId) {
      if (!serial) throw new BusinessError('Appareil introuvable')
      if (serial.status === 'in_service') throw new BusinessError('Cet appareil a déjà un dossier SAV en cours')
      if (serial.status !== 'sold') throw new BusinessError("Cet appareil n'a pas été vendu à un client : il relève du stock, pas du SAV")
      warranty = this.activeWarranty(serial.id)
      customerId ??= this.db.sales.find((x) => x.status === 'confirmed' && x.items.some((it) => it.serialId === serial.id))?.customerId ?? null
    } else if (!i.deviceDescription?.trim()) {
      throw new BusinessError("Indiquez l'IMEI d'un appareil vendu par la boutique ou décrivez l'appareil")
    }
    const c = this.customerName(customerId)
    const contactName = i.contactName?.trim() || c.name
    const contactPhone = i.contactPhone?.trim() || c.phone
    if (!contactName || !contactPhone) throw new BusinessError('Nom et téléphone du déposant obligatoires')
    const reference = this.nextRef('SAV')
    const id = uid()
    this.db.tickets.push({ id, reference, ticketType: i.ticketType, status: 'received', customerId, serialNumberId: serial?.id ?? null,
      deviceDescription: serial ? null : i.deviceDescription!.trim(), issue: i.issue.trim(), accessories: i.accessories?.trim() || null,
      deviceCondition: i.deviceCondition?.trim() || null, diagnosis: null, workDone: null, underWarranty: !!warranty, warrantyId: warranty?.id ?? null,
      warrantyNote: null, estimate: warranty ? 0 : Math.round(i.estimate ?? 0), cost: 0, priceCharged: 0, amountPaid: 0, paymentMethod: null,
      contactName, contactPhone, receivedAt: when, returnedAt: null, updatedAt: when, createdBy: by, serialPrevStatus: serial?.status ?? null,
      events: [{ status: 'received', createdAt: when, createdBy: by,
        note: warranty ? `Sous garantie ${warranty.number} (jusqu'au ${new Date(warranty.expiresAt).toLocaleDateString('fr-FR')})` : 'Hors garantie' }] })
    if (serial) serial.status = 'in_service'
    if (!at) this.save()
    return delay({ ticketId: id, reference, underWarranty: !!warranty })
  }

  async updateServiceTicket(id: string, i: UpdateServiceTicketInput, at?: string, asUser?: string) {
    if (!asUser) this.require('service.manage')
    const when = at ?? new Date().toISOString(); const by = asUser ?? this.session!.userId
    const t = this.db.tickets.find((x) => x.id === id)
    if (!t) throw new BusinessError('Dossier SAV introuvable')
    if (t.status === 'returned' || t.status === 'closed') throw new BusinessError("Dossier clos : l'appareil a été restitué")
    if (t.replacementSerialId && i.status && i.status !== 'ready') throw new BusinessError("Appareil déjà échangé : le dossier ne peut plus qu'être restitué au client")
    const note = i.note?.trim() || null
    if (i.status && i.status !== t.status) {
      const allowed: Partial<Record<TicketStatus, TicketStatus[]>> = {
        received: ['diagnosing', 'rejected'], diagnosing: ['waiting_parts', 'in_repair', 'ready', 'rejected'],
        waiting_parts: ['in_repair', 'rejected'], in_repair: ['waiting_parts', 'ready'], ready: ['in_repair'], rejected: ['diagnosing'],
      }
      if (i.status === 'returned') throw new BusinessError("Utilisez « Restituer l'appareil » pour clore le dossier")
      if (!allowed[t.status]?.includes(i.status)) throw new BusinessError(`Étape impossible : « ${t.status} » → « ${i.status} »`)
      if (i.status === 'rejected' && !note) throw new BusinessError('Motif obligatoire pour refuser la prise en charge')
    }
    const uw = i.underWarranty ?? t.underWarranty
    let warrantyId = t.warrantyId
    if (uw !== t.underWarranty) {
      if (!i.warrantyNote?.trim()) throw new BusinessError('Motif obligatoire pour modifier la prise en charge sous garantie')
      if (uw) {
        const w = t.serialNumberId ? this.activeWarranty(t.serialNumberId) : null
        if (!w && !asUser && !this.can('sales.discount.override')) {
          throw new BusinessError('Garantie expirée ou inexistante : seul le directeur peut accorder une prise en charge gratuite')
        }
        warrantyId = w?.id ?? warrantyId
      }
    }
    if (uw && (i.priceCharged ?? 0) > 0) throw new BusinessError('Intervention sous garantie : aucun montant ne peut être facturé au client')
    const price = uw ? 0 : Math.round(i.priceCharged ?? t.priceCharged)
    if (price < 0 || (i.cost ?? 0) < 0) throw new BusinessError('Montant invalide')
    const parts = [
      uw !== t.underWarranty ? `${uw ? 'Prise en charge sous garantie : ' : 'Hors garantie : '}${i.warrantyNote!.trim()}` : null,
      price !== t.priceCharged ? `Montant à facturer : ${money(price)}` : null, note,
    ].filter(Boolean)
    Object.assign(t, {
      status: i.status ?? t.status, diagnosis: i.diagnosis?.trim() || t.diagnosis, workDone: i.workDone?.trim() || t.workDone,
      cost: i.cost ?? t.cost, priceCharged: price, underWarranty: uw, warrantyId, warrantyNote: i.warrantyNote?.trim() || t.warrantyNote, updatedAt: when,
    })
    t.events.push({ status: t.status, note: parts.join(' — ') || null, createdAt: when, createdBy: by })
    if (!at) this.save()
    await delay(null)
  }

  async exchangeServiceDevice(ticketId: string, replacementSerialId: string, note: string) {
    this.require('service.manage'); this.require('service.exchange')
    if (!note.trim()) throw new BusinessError("Motif obligatoire : pourquoi l'appareil n'est pas réparable")
    const t = this.db.tickets.find((x) => x.id === ticketId)
    if (!t) throw new BusinessError('Dossier SAV introuvable')
    if (t.replacementSerialId) throw new BusinessError('Cet appareil a déjà été échangé')
    if (!['diagnosing', 'waiting_parts', 'in_repair'].includes(t.status)) throw new BusinessError('Échange possible uniquement pendant le diagnostic ou la réparation')
    if (!t.underWarranty) throw new BusinessError('Échange réservé aux appareils pris en charge sous garantie')
    const old = t.serialNumberId ? this.db.serials.find((x) => x.id === t.serialNumberId) : null
    if (!old) throw new BusinessError('Seul un appareil vendu par la boutique (IMEI connu) peut être échangé')
    const nw = this.db.serials.find((x) => x.id === replacementSerialId)
    if (!nw) throw new BusinessError('Appareil de remplacement introuvable')
    if (nw.id === old.id) throw new BusinessError('Choisissez un autre appareil')
    if (nw.status !== 'available') throw new BusinessError("L'appareil de remplacement doit être disponible en stock (ni vendu, ni réservé)")
    if (nw.variantId !== old.variantId && !this.can('sales.discount.override')) throw new BusinessError('Remplacement par un modèle différent : réservé au directeur')
    const nv = this.db.variants.find((x) => x.id === nw.variantId)!
    const np = this.db.products.find((x) => x.id === nv.productId)!
    const newName = [np.name, nv.storage, nv.color].filter(Boolean).join(' ')
    const oldId = old.imei1 ?? old.serialNumber, newId = nw.imei1 ?? nw.serialNumber
    const cost = nv.costPrice
    const when = new Date().toISOString()
    this.addMovement({ variantId: old.variantId, serialId: old.id, type: 'customer_return_in', quantity: 1, unitCost: null, reason: 'Repris en échange sous garantie', reference: t.reference, source: 'service_tickets' })
    this.addMovement({ variantId: old.variantId, serialId: old.id, type: 'damaged_out', quantity: -1, unitCost: null, reason: `Défectueux, échangé sous garantie : ${note.trim()}`, reference: t.reference, source: 'service_tickets' })
    old.status = 'damaged'
    this.addMovement({ variantId: nw.variantId, serialId: nw.id, type: 'adjustment_out', quantity: -1, unitCost: cost, reason: `Remplacement sous garantie de l'IMEI ${oldId}`, reference: t.reference, source: 'service_tickets' })
    nw.status = 'sold'
    const w = (t.warrantyId ? this.db.warranties.find((x) => x.id === t.warrantyId) : null) ?? this.activeWarranty(old.id)
    let warrantyNumber: string | null = null
    let expires: string | null = null
    if (w) {
      warrantyNumber = this.nextRef('GAR')
      const today = localDay(new Date())
      expires = w.expiresAt.slice(0, 10) >= today ? w.expiresAt : today
      const id = uid()
      this.db.warranties.push({ ...w, id, number: warrantyNumber, serialId: nw.id, startsAt: today, expiresAt: expires, status: 'active', voidReason: undefined })
      w.status = 'void'; w.voidReason = `Appareil échangé (${t.reference}) : garantie transférée sur l'IMEI ${newId} (${warrantyNumber})`
      t.warrantyId = id
    }
    Object.assign(t, { ticketType: 'exchange', status: 'ready', replacementSerialId: nw.id, exchangedAt: when, cost: (t.cost ?? 0) + cost, updatedAt: when,
      workDone: [t.workDone, `Échange sous garantie : remplacé par ${newName} — IMEI ${newId}`].filter(Boolean).join('\n') })
    t.events.push({ status: 'ready', createdAt: when, createdBy: this.session!.userId,
      note: `Échange sous garantie — ${note.trim()} — Remplacé par ${newName} (IMEI ${newId})${warrantyNumber ? ` — garantie ${warrantyNumber} jusqu'au ${new Date(expires!).toLocaleDateString('fr-FR')}` : ''}` })
    this.logAudit('service.exchange', 'service_tickets', t.id, t.reference, [
      { field: 'ancien_imei', old: null, new: oldId }, { field: 'nouvel_imei', old: null, new: newId }, { field: 'cout', old: null, new: cost }, { field: 'motif', old: null, new: note.trim() }])
    this.save()
    return delay({ warrantyNumber, cost })
  }

  async deliverServiceTicket(id: string, pay: { method: PaymentMethod; accountId: string; amount: number } | null, note?: string, at?: string, asUser?: string) {
    if (!asUser) this.require('service.manage')
    const when = at ?? new Date().toISOString(); const by = asUser ?? this.session!.userId
    const t = this.db.tickets.find((x) => x.id === id)
    if (!t) throw new BusinessError('Dossier SAV introuvable')
    if (t.status !== 'ready' && t.status !== 'rejected') {
      throw new BusinessError("L'appareil ne peut être restitué que lorsqu'il est prêt (ou si la prise en charge est refusée)")
    }
    if ((pay?.amount ?? 0) !== t.priceCharged) throw new BusinessError(`Montant à encaisser : ${money(t.priceCharged)} (aucun crédit sur le SAV)`)
    let incomeReference: string | null = null
    if (t.priceCharged > 0) {
      if (!asUser) this.require('payments.collect')
      if (!pay?.method || !pay.accountId) throw new BusinessError('Choisissez le moyen de paiement et le compte')
      incomeReference = this.nextRef('REV')
      const label = `SAV ${t.reference} — ${this.toTicket(t).deviceName || 'réparation'}`
      this.addTx(pay.accountId, 'other_income', t.priceCharged, when, label, incomeReference)
      this.db.otherIncomes.push({ id: uid(), reference: incomeReference, label, amount: t.priceCharged, receivedAt: when, accountId: pay.accountId })
    }
    Object.assign(t, { status: 'returned', returnedAt: when, updatedAt: when, amountPaid: t.priceCharged, paymentMethod: t.priceCharged > 0 ? pay!.method : null })
    const serial = t.serialNumberId ? this.db.serials.find((x) => x.id === t.serialNumberId) : null
    if (serial?.status === 'in_service') serial.status = t.serialPrevStatus ?? 'sold'
    t.events.push({ status: 'returned', createdAt: when, createdBy: by,
      note: ['Appareil restitué au client', incomeReference && `Encaissé ${money(t.priceCharged)} (${incomeReference})`, note?.trim()].filter(Boolean).join(' — ') })
    if (!at) this.save()
    return delay({ incomeReference })
  }

  async deviceHistory(serialNumberId: string): Promise<DeviceHistory> {
    this.require('warranties.view')
    const s = this.db.serials.find((x) => x.id === serialNumberId)
    if (!s) throw new BusinessError('Appareil introuvable')
    const v = this.db.variants.find((x) => x.id === s.variantId)!
    const p = this.db.products.find((x) => x.id === v.productId)!
    const events: DeviceEvent[] = [
      ...this.db.movements.filter((m) => m.serialId === s.id).map((m) => {
        const sale = m.type === 'sale_out' || m.type === 'sale_cancel_in' ? this.db.sales.find((x) => x.reference === m.reference) : null
        return { at: m.occurredAt, kind: 'stock' as const, type: m.type, reference: m.reference, detail: m.reason,
          customerName: sale ? this.customerName(sale.customerId).name : null, by: this.userName(m.userId) }
      }),
      ...this.db.warranties.filter((w) => w.serialId === s.id).map((w) => ({ at: this.db.sales.find((x) => x.id === w.saleId)?.soldAt ?? w.startsAt,
        kind: 'warranty' as const, type: w.status, reference: w.number,
        detail: `Garantie jusqu'au ${new Date(w.expiresAt).toLocaleDateString('fr-FR')}${w.status === 'void' ? ` — ${w.voidReason ?? 'Vente annulée'}` : ''}` })),
      ...(this.can('service.view') ? this.db.tickets.filter((t) => t.serialNumberId === s.id).flatMap((t) => t.events.map((e) => ({
        at: e.createdAt, kind: 'service' as const, type: e.status, reference: t.reference, detail: e.note, ticketId: t.id, by: this.userName(e.createdBy) }))) : []),
    ].sort((a, b) => a.at.localeCompare(b.at))
    return delay({ serialNumberId: s.id, imei1: s.imei1, imei2: s.imei2, serialNumber: s.serialNumber, status: s.status, condition: s.condition,
      receivedAt: s.receivedAt, productName: p.name, storage: v.storage, color: v.color,
      supplierName: s.supplierId ? this.db.suppliers.find((x) => x.id === s.supplierId)?.name ?? null : null, events })
  }


  // -- Phase 5 : commandes et livraisons --------------------------------------
  private toOrder(o: DOrder): OrderSummary {
    const subtotal = o.items.reduce((a, i) => a + i.quantity * i.unitPrice, 0)
    const { items, history: _h, deliveries, createdBy, ...rest } = o // eslint-disable-line @typescript-eslint/no-unused-vars
    return { ...rest, subtotal, total: subtotal + o.deliveryFee, itemsCount: items.reduce((a, i) => a + i.quantity, 0),
      unmatched: items.filter((i) => !i.variantId).length, saleReference: o.saleId ? this.db.sales.find((x) => x.id === o.saleId)?.reference ?? null : null,
      courierName: deliveries.at(-1)?.courierName ?? null, createdByName: this.userName(createdBy) }
  }
  private orderOf(id: string) {
    const o = this.db.orders.find((x) => x.id === id)
    if (!o) throw new BusinessError('Commande introuvable')
    return o
  }
  private setOrderStatus(o: DOrder, to: OrderStatus, note: string | null, at: string, by: string) {
    o.history.push({ fromStatus: o.status, toStatus: to, note, changedAt: at, changedBy: by }); o.status = to
  }
  private availableFor(variantId: string) {
    return this.onHand(variantId) - this.db.serials.filter((s) => s.variantId === variantId && s.status === 'reserved').length
      - this.db.orders.flatMap((o) => o.items).filter((i) => i.reserved && !i.serialId && i.variantId === variantId).reduce((a, i) => a + i.quantity, 0)
  }
  private releaseOrder(o: DOrder) {
    for (const it of o.items) {
      if (!it.reserved) continue
      const s = it.serialId ? this.db.serials.find((x) => x.id === it.serialId) : null
      if (s?.status === 'reserved') s.status = 'available'
      it.reserved = false
    }
  }

  async listOrders(): Promise<OrderSummary[]> {
    this.require('orders.view')
    return delay(this.db.orders.map((o) => this.toOrder(o)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
  }

  async getOrder(id: string): Promise<OrderDetail> {
    this.require('orders.view')
    const o = this.orderOf(id)
    return delay({ ...this.toOrder(o),
      items: o.items.map((i) => {
        const v = i.variantId ? this.db.variants.find((x) => x.id === i.variantId) : null
        const p = v ? this.db.products.find((x) => x.id === v.productId) : null
        return { id: i.id, variantId: i.variantId, description: i.description, quantity: i.quantity, unitPrice: i.unitPrice, sku: i.sku,
          serialNumberId: i.serialId, imei: i.serialId ? this.db.serials.find((x) => x.id === i.serialId)?.imei1 ?? null : null, isSerialized: !!p?.isSerialized }
      }),
      history: o.history.map(({ changedBy, ...h }) => ({ ...h, changedByName: this.userName(changedBy) })), deliveries: o.deliveries })
  }

  async createOrder(i: NewOrderInput, at?: string, asUser?: string, external?: { externalId: string; paidOnline: boolean; items: DOrderItem[] }) {
    if (!asUser) this.require('orders.manage')
    const when = at ?? new Date().toISOString(); const by = asUser ?? this.session!.userId
    if (!external && !i.items.length) throw new BusinessError('La commande ne contient aucun article')
    if (i.deliveryFee < 0) throw new BusinessError('Frais de livraison invalides')
    let customerId = i.customerId ?? null
    if (!customerId && i.contactPhone) customerId = this.db.customers.find((c) => c.phone === i.contactPhone?.trim())?.id ?? null
    const c = this.customerName(customerId)
    const contactName = i.contactName?.trim() || c.name; const contactPhone = i.contactPhone?.trim() || c.phone
    if (!contactName || !contactPhone) throw new BusinessError('Nom et téléphone du client obligatoires')
    if (i.channel !== 'store' && !i.deliveryAddress?.trim() && !i.deliveryCommune?.trim()) throw new BusinessError("Indiquez la commune ou l'adresse de livraison")
    const items: DOrderItem[] = external?.items ?? i.items.map((l) => {
      const v = this.db.variants.find((x) => x.id === l.variantId)
      if (!v) throw new BusinessError('Produit introuvable')
      const p = this.db.products.find((x) => x.id === v.productId)!
      const list = v.promoPrice ?? v.salePrice; const price = l.unitPrice ?? list
      if (l.quantity <= 0) throw new BusinessError('Quantité invalide')
      if (price < list && !asUser && !this.can('sales.discount.override')) throw new BusinessError('Remise non autorisée : seul le directeur peut accorder un prix inférieur au catalogue')
      return { id: uid(), variantId: v.id, description: [p.name, v.storage, v.color].filter(Boolean).join(' '), quantity: l.quantity, unitPrice: Math.round(price), sku: v.sku, serialId: null, reserved: false }
    })
    const reference = this.nextRef('CMD'); const id = uid()
    this.db.orders.push({ id, reference, channel: i.channel, externalId: external?.externalId ?? null, status: 'new', customerId, contactName, contactPhone,
      deliveryFee: Math.round(i.deliveryFee), deliveryAddress: i.deliveryAddress?.trim() || null, deliveryCommune: i.deliveryCommune?.trim() || null,
      notes: i.notes?.trim() || null, paidOnline: external?.paidOnline ?? false, createdAt: when, deliveredAt: null, cancelReason: null, saleId: null,
      createdBy: by, items, deliveries: [], history: [{ fromStatus: null, toStatus: 'new', note: null, changedAt: when, changedBy: by }] })
    if (!at) this.save()
    return delay({ orderId: id, reference })
  }

  async matchOrderItem(itemId: string, variantId: string) {
    this.require('orders.manage')
    const o = this.db.orders.find((x) => x.items.some((i) => i.id === itemId))
    if (!o) throw new BusinessError('Commande introuvable')
    if (o.status !== 'new') throw new BusinessError('Seule une commande nouvelle peut être modifiée')
    const v = this.db.variants.find((x) => x.id === variantId)
    if (!v) throw new BusinessError('Produit introuvable')
    const it = o.items.find((i) => i.id === itemId)!
    it.variantId = v.id; it.sku = v.sku
    this.save(); await delay(null)
  }

  async confirmOrder(id: string, serials: Record<string, string>, note?: string, at?: string, asUser?: string) {
    if (!asUser) this.require('orders.manage')
    const o = this.orderOf(id)
    if (o.status !== 'new') throw new BusinessError('Seule une commande nouvelle peut être confirmée')
    for (const it of o.items) {
      if (!it.variantId) throw new BusinessError(`Associez « ${it.description} » à un article du catalogue avant de confirmer`)
      const v = this.db.variants.find((x) => x.id === it.variantId)!
      const p = this.db.products.find((x) => x.id === v.productId)!
      if (this.availableFor(v.id) < it.quantity) throw new BusinessError(`Stock disponible insuffisant pour « ${it.description} » (${Math.max(this.availableFor(v.id), 0)})`)
      if (p.isSerialized) {
        if (it.quantity !== 1) throw new BusinessError(`« ${it.description} » : un appareil par ligne`)
        const s = serials[it.id] ? this.db.serials.find((x) => x.id === serials[it.id]) : null
        if (!serials[it.id]) throw new BusinessError(`Choisissez l'IMEI de « ${it.description} »`)
        if (!s || s.variantId !== v.id || s.status !== 'available') throw new BusinessError(`Appareil non disponible pour « ${it.description} »`)
      }
    }
    for (const it of o.items) {
      const sid = serials[it.id]
      if (sid) { this.db.serials.find((x) => x.id === sid)!.status = 'reserved'; it.serialId = sid }
      it.reserved = true
    }
    this.setOrderStatus(o, 'confirmed', note?.trim() || 'Stock réservé', at ?? new Date().toISOString(), asUser ?? this.session!.userId)
    if (!at) this.save()
    await delay(null)
  }

  async updateOrderStatus(id: string, i: { status: OrderStatus; note?: string; courierName?: string; courierPhone?: string }, at?: string, asUser?: string) {
    if (!asUser) this.require('orders.manage')
    const when = at ?? new Date().toISOString()
    const o = this.orderOf(id)
    const ok = (o.status === 'confirmed' && i.status === 'preparing') || (o.status === 'preparing' && i.status === 'out_for_delivery') || (o.status === 'out_for_delivery' && i.status === 'preparing')
    if (!ok) throw new BusinessError(`Étape impossible : « ${o.status} » → « ${i.status} »`)
    const note = i.note?.trim() || null
    let label = note
    if (i.status === 'out_for_delivery') {
      if (!i.courierName?.trim()) throw new BusinessError('Indiquez le livreur')
      o.deliveries.push({ courierName: i.courierName.trim(), courierPhone: i.courierPhone?.trim() || null, status: 'in_transit', fee: o.deliveryFee,
        cashCollected: 0, scheduledAt: when, deliveredAt: null, notes: note })
      label = ['Livreur : ' + i.courierName.trim(), note].filter(Boolean).join(' — ')
    } else if (o.status === 'out_for_delivery') {
      if (!note) throw new BusinessError("Motif obligatoire en cas d'échec de livraison")
      const d = o.deliveries.find((x) => x.status === 'in_transit'); if (d) { d.status = 'failed'; d.notes = [d.notes, note].filter(Boolean).join(' — ') }
      label = 'Échec de livraison : ' + note
    }
    this.setOrderStatus(o, i.status, label, when, asUser ?? this.session!.userId)
    if (!at) this.save()
    await delay(null)
  }

  async deliverOrder(id: string, payments: SalePaymentInput[], note?: string, at?: string, asUser?: string) {
    if (!asUser) this.require('orders.manage')
    const when = at ?? new Date().toISOString()
    const o = this.orderOf(id)
    if (!['out_for_delivery', 'preparing', 'confirmed'].includes(o.status)) throw new BusinessError("La commande doit être confirmée avant d'être livrée ou remise")
    if (o.status !== 'out_for_delivery' && o.channel !== 'store' && o.deliveryFee > 0) throw new BusinessError("Mettez d'abord la commande en livraison (livreur)")
    let customerId = o.customerId ?? (o.contactPhone ? this.db.customers.find((c) => c.phone === o.contactPhone)?.id ?? null : null)
    const snapshot = JSON.stringify({ items: o.items, serials: this.db.serials.filter((s) => o.items.some((i) => i.serialId === s.id)).map((s) => [s.id, s.status]) })
    this.releaseOrder(o)
    // createSale écrit de façon synchrone : on récupère la vente aussitôt pour que tout soit enregistré dans le même tour
    let newCustomer: Customer | null = null
    if (!customerId && o.contactPhone) {
      const [first, ...rest] = o.contactName.split(' ')
      newCustomer = { id: uid(), firstName: rest.length ? first : null, lastName: rest.join(' ') || first || 'Client', phone: o.contactPhone, email: null,
        commune: o.deliveryCommune, birthDate: null, notes: `Créé à la livraison de ${o.reference}`, marketingOptIn: false } as Customer
    }
    if (newCustomer) this.db.customers.push(newCustomer)
    const before = this.db.sales.length
    const pending = this.createSale({ customerId: newCustomer?.id ?? customerId, channel: o.channel, withDelivery: o.deliveryFee > 0, deliveryFee: o.deliveryFee, notes: `Commande ${o.reference}`,
      items: o.items.map((i) => ({ variantId: i.variantId!, serialNumberId: i.serialId ?? undefined, quantity: i.quantity, unitPrice: i.unitPrice, discount: 0 })), payments }, at, asUser)
    const sale = this.db.sales.length > before ? this.db.sales[this.db.sales.length - 1] : null
    if (!sale) {
      // Tout ou rien : on remet les réservations et on renvoie l'erreur de la vente
      const snap = JSON.parse(snapshot) as { items: DOrderItem[]; serials: [string, SerialStatus][] }
      o.items = snap.items
      for (const [sid, st] of snap.serials) this.db.serials.find((x) => x.id === sid)!.status = st
      if (newCustomer) this.db.customers = this.db.customers.filter((c) => c !== newCustomer)
      await pending
      throw new BusinessError('Vente impossible')
    }
    if (newCustomer) customerId = newCustomer.id
    const d = o.deliveries.find((x) => x.status === 'in_transit')
    if (d) { d.status = 'delivered'; d.deliveredAt = when; d.cashCollected = payments.reduce((a, p) => a + p.amount, 0) }
    o.saleId = sale.id; o.customerId = customerId; o.deliveredAt = when
    this.setOrderStatus(o, 'delivered', [`Vente ${sale.reference}`, note?.trim()].filter(Boolean).join(' — '), when, asUser ?? this.session!.userId)
    if (!at) this.save()
    await pending
    return { saleId: sale.id, reference: sale.reference }
  }

  async cancelOrder(id: string, reason: string, at?: string, asUser?: string) {
    if (!asUser) this.require('orders.manage')
    const o = this.orderOf(id)
    if (o.status === 'delivered' || o.status === 'cancelled') throw new BusinessError('Commande déjà livrée ou annulée')
    if (!reason.trim()) throw new BusinessError("Motif d'annulation obligatoire")
    this.releaseOrder(o)
    for (const d of o.deliveries) if (d.status === 'in_transit') d.status = 'cancelled'
    o.cancelReason = reason.trim()
    this.setOrderStatus(o, 'cancelled', 'Annulée : ' + reason.trim(), at ?? new Date().toISOString(), asUser ?? this.session!.userId)
    if (!at) this.save()
    await delay(null)
  }

  /** Simule l'arrivée d'une commande idebatech.com (webhook Shopify) */
  seedWebOrder(externalId: string, contactName: string, contactPhone: string, commune: string, fee: number, lines: { sku: string; title: string; quantity: number; price: number }[], at: string) {
    if (this.db.orders.some((o) => o.channel === 'website' && o.externalId === externalId)) return
    const items: DOrderItem[] = lines.map((l) => {
      const v = this.db.variants.find((x) => x.sku === l.sku)
      return { id: uid(), variantId: v?.id ?? null, description: l.title, quantity: l.quantity, unitPrice: l.price, sku: l.sku, serialId: null, reserved: false }
    })
    void this.createOrder({ channel: 'website', contactName, contactPhone, deliveryCommune: commune, deliveryFee: fee, items: [], notes: `Shopify #${externalId.slice(-4)}` },
      at, 'system', { externalId, paidOnline: false, items })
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
    const spend = (day: Date, catName: string, description: string, amount: number, type: string, method: PaymentMethod) => {
      const c = this.db.expenseCategories.find((x) => x.name === catName)!
      const at = new Date(day); at.setHours(11)
      if (at > now || (type !== 'bank' && this.balance(acc(type)) < amount)) return
      const reference = this.nextRef('DEP')
      this.db.expenses.push({ id: uid(), reference, amount, date: localDay(day), categoryId: c.id, categoryIsCogs: c.isCogs, description, method,
        accountId: acc(type), receipt: null, status: 'recorded', cancellationReason: null, createdAt: at.toISOString() })
      this.addTx(acc(type), 'expense', -amount, at.toISOString(), description, reference)
    }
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
        // Le 2e client garde un seul achat ancien (démonstration de l'offre de reprise)
        const customer = rnd() < 0.7 || credit ? pick(this.db.customers.filter((_, i) => i !== 1)).id : null
        const channel: SalesChannel = rnd() < 0.72 ? 'store' : rnd() < 0.6 ? 'whatsapp' : 'website'
        this.createSale({ customerId: customer, channel, items: lines, dueDate: credit ? localDay(new Date(at.getTime() + 30 * 86_400_000)) : null,
          payments: [{ method: m[0], accountId: acc(m[1]), amount: credit ? Math.round(total * 0.5 / 1000) * 1000 : total }] }, at.toISOString(), pick(sellers))
      }
      // Charges courantes (dates réalistes, comptes cohérents)
      const dom = day.getDate(), lastDom = new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate()
      if (dom === 1 || d === 89) spend(day, 'Loyer', 'Loyer boutique Treichville', 450000, 'bank', 'bank_transfer')
      if (dom === 5) spend(day, 'Électricité', 'Facture CIE', 52000 + Math.floor(rnd() * 20) * 1000, 'cash', 'cash')
      if (dom === 10) spend(day, 'Internet', 'Abonnement fibre Orange', 35000, 'wave', 'wave')
      if (dom === 15) spend(day, 'Publicité', 'Campagne Facebook / Instagram', 100000, 'orange_money', 'orange_money')
      if (dom === 28) spend(day, 'Salaires', 'Salaires du personnel', 650000, 'bank', 'bank_transfer')
      if (dom === lastDom) spend(day, 'Frais bancaires', 'Frais de tenue de compte', 7500, 'bank', 'bank_transfer')
      if (d % 7 === 0) spend(day, 'Transport', 'Courses et livraisons', 25000 + Math.floor(rnd() * 40) * 1000, 'cash', 'cash')
      if (d % 19 === 3) this.recordOtherIncome('Configuration et transfert de données', 15000 + Math.floor(rnd() * 5) * 5000, acc('cash'), new Date(day.getTime() + 5 * 3_600_000).toISOString(), true)
      // Versement hebdomadaire de la caisse et des mobile money à la banque (virement interne)
      if (day.getDay() === 6) {
        const at = new Date(day); at.setHours(19)
        for (const [type, keep] of [['cash', 150000], ['wave', 100000], ['orange_money', 100000], ['mtn_momo', 50000]] as const) {
          const amt = Math.floor((this.balance(acc(type)) - keep) / 10000) * 10000
          if (amt > 0) this.transferFunds(acc(type), acc('bank'), amt, 'Versement banque', at.toISOString())
        }
        // Règlement progressif du stock initial acheté à crédit (garde 3 M en banque)
        const init = this.db.purchases.find((x) => x.supplierInvoiceRef === 'GMT-STOCK-INIT')
        if (init) {
          const amt = Math.min(this.purchaseTotal(init) - init.amountPaid, Math.floor((this.balance(acc('bank')) - 3_000_000) / 100_000) * 100_000)
          if (amt > 0) void this.paySupplier(init.id, 'bank_transfer', acc('bank'), amt, undefined, new Date(at.getTime() + 3_600_000).toISOString())
        }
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
      { id: uid(), name: 'Caisse boutique', accountType: 'cash', isActive: true }, { id: uid(), name: 'Orange Money', accountType: 'orange_money', isActive: true },
      { id: uid(), name: 'MTN MoMo', accountType: 'mtn_momo', isActive: true }, { id: uid(), name: 'Wave', accountType: 'wave', isActive: true },
      { id: uid(), name: 'Banque', accountType: 'bank', isActive: true },
    ],
    expenseCategories: ([['Loyer', false], ['Salaires', false], ['Transport', false], ['Électricité', false], ['Internet', false], ['Publicité', false],
      ['Approvisionnement', true], ['Frais bancaires', false], ['Autres charges', false]] as const).map(([name, isCogs]) => ({ id: uid(), name, isCogs })),
    otherIncomes: [], followups: [], proformas: [], tickets: [], orders: [], crm: { ...DEFAULT_CRM },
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
  const initItems: DPurchaseItem[] = []
  for (const [name, brand, slug, ser, cond, storage, color, price, cost, qty, threshold] of catalogue) {
    const productId = uid(), variantId = uid()
    db.products.push({ id: productId, name, brand, categoryId: cat(slug), isSerialized: ser, warrantyMonths: null })
    const sku = (name.replace(/[^A-Za-z0-9]/g, '').slice(0, 10) + '-' + (storage ?? '').replace(/\D/g, '')).toUpperCase().replace(/-$/, '')
    db.variants.push({ id: variantId, productId, sku, barcode: null, storage, color, condition: cond, salePrice: price,
      promoPrice: null, costPrice: 0, alertThreshold: threshold })
    floor.set(variantId, qty)
    // Stock initial « historique » (90 jours) pour alimenter les ventes de démonstration
    const total = ser ? qty + 22 : qty + 60
    initItems.push({ id: uid(), variantId, qtyOrdered: total, qtyReceived: total, unitCost: cost, landedUnitCost: cost })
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
  // Le stock initial a été acheté à crédit au grossiste : il est réglé chaque semaine depuis la banque
  db.suppliers.push({ id: uid(), name: 'Gulf Mobile Trading', contactName: 'Ahmed', phone: '+971 4 000 0000', email: null, address: null, country: 'Émirats arabes unis', notes: null })
  db.purchases.push({ id: uid(), reference: (api as unknown as { nextRef: (p: string) => string }).nextRef('ACH'), supplierId: db.suppliers[0].id, status: 'received',
    orderedAt: daysAgo(96), expectedAt: null, supplierInvoiceRef: 'GMT-STOCK-INIT', shippingFees: 0, otherFees: 0,
    notes: "Stock initial (reprise de l'existant), réglé par virements hebdomadaires", amountPaid: 0, items: initItems, createdAt: daysAgo(96) })
  const first = ['Koffi', 'Aya', 'Yao', 'Adjoua', 'Moussa', 'Fatou', 'Kouamé', 'Mariam', 'Jean-Marc', 'Aminata', 'Didier', 'Salimata', 'Hervé', 'Nadia', 'Ange']
  const last = ['Kouassi', 'Koné', 'Traoré', 'Yao', 'Bamba', 'Ouattara', 'N\'Guessan', 'Diallo', 'Kouadio', 'Coulibaly', 'Touré', 'Aka', 'Gbagbo', 'Brou', 'Konan']
  const communes = ['Treichville', 'Cocody', 'Marcory', 'Yopougon', 'Plateau', 'Koumassi', 'Abobo', 'Port-Bouët', 'Bingerville', 'Adjamé']
  for (let i = 0; i < 40; i++) {
    const birth = new Date(1975 + Math.floor(rnd() * 30), Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 28))
    db.customers.push({ id: uid(), firstName: first[i % first.length], lastName: last[(i * 7) % last.length],
      phone: '07' + String(10000000 + Math.floor(rnd() * 89999999)), email: null, commune: communes[i % communes.length],
      birthDate: localDay(birth), notes: null, marketingOptIn: rnd() < 0.8, createdAt: daysAgo(100 - i) })
  }
  // Anniversaires à venir (démonstration des relances) : aujourd'hui, dans 2, 5 et 12 jours
  const inDays = (n: number, year: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${year}${localDay(d).slice(4)}` }
  db.customers[0].birthDate = inDays(0, 1992); db.customers[0].marketingOptIn = true
  db.customers[1].birthDate = inDays(2, 1986); db.customers[1].marketingOptIn = true
  db.customers[2].birthDate = inDays(5, 1999); db.customers[2].marketingOptIn = false
  db.customers[3].birthDate = inDays(12, 2001); db.customers[3].marketingOptIn = true
  // Ouverture des comptes : la moitié du stock initial est réglée le jour même (apport), le reste à crédit
  const initPurchase = db.purchases[0]
  const upfront = Math.round(initPurchase.items.reduce((a, i) => a + i.qtyOrdered * i.unitCost, 0) / 2 / 100_000) * 100_000
  db.accountTx.push(...db.accounts.map((a) => ({ id: uid(), accountId: a.id, amount: a.accountType === 'bank' ? 2_500_000 + upfront : a.accountType === 'cash' ? 300_000 : 0, occurredAt: daysAgo(95), kind: 'opening', description: "Solde d'ouverture", reference: null })).filter((t) => t.amount))
  void api.paySupplier(initPurchase.id, 'bank_transfer', db.accounts.find((a) => a.accountType === 'bank')!.id, upfront, undefined, new Date(Date.now() - 95 * 86_400_000 + 3_600_000).toISOString())
  // Un client a acheté un iPhone il y a 20 mois (suggestion de reprise)
  const ip12 = db.variants.find((v) => v.sku.startsWith('IPHONE12'))!
  const old = new Date(); old.setMonth(old.getMonth() - 20)
  api.createSale({ customerId: db.customers[1].id, channel: 'store', items: [{ variantId: ip12.id, quantity: 1, unitPrice: 395000, discount: 0,
    serialNumberId: db.serials.find((x) => x.variantId === ip12.id && x.status === 'available')!.id }],
    payments: [{ method: 'cash', accountId: db.accounts[0].id, amount: 395000 }] }, old.toISOString(), 'demo-sales_lead')
  api.seedHistory(floor)
  api.seedPurchasing()
  seedService(api)
  seedOrders(api)
  // Deux pro forma récentes (entreprise et particulier)
  const pick = (prefix: string) => db.variants.find((v) => v.sku.startsWith(prefix))
  const pfA = [pick('IPHONE15PR-256'), pick('CHARGEURUS')].filter(Boolean) as DVariant[]
  if (pfA.length) void api.createProforma({ recipientTitle: 'ENTREPRISE', recipientName: 'Société Akwaba Logistique', recipientPhone: '27 21 35 40 00', validDays: 15,
    items: pfA.map((v, k) => ({ variantId: v.id, quantity: k ? 5 : 3, warranty: k ? '1 mois' : '6 mois boutique + garantie Apple' })) },
    new Date(Date.now() - 3 * 86_400_000).toISOString(), 'demo-sales_lead')
  void api.createProforma({ customerId: db.customers[3].id, recipientTitle: 'MADAME', recipientName: '', validDays: 7,
    items: [{ description: 'Samsung Galaxy S25 Ultra 512 Go (sur commande)', quantity: 1, unitPrice: 985000, warranty: '12 mois constructeur' }] },
    new Date(Date.now() - 12 * 86_400_000).toISOString(), 'demo-cashier')
  // Relances d'anniversaire passées (sur les 60 derniers jours) et rappels de solde
  const today = new Date(); today.setHours(10, 0, 0, 0)
  for (const c of db.customers) {
    if (!c.birthDate || !c.marketingOptIn) continue
    const bd = new Date(today.getFullYear(), Number(c.birthDate.slice(5, 7)) - 1, Number(c.birthDate.slice(8, 10)), 10)
    const ago = (today.getTime() - bd.getTime()) / 86_400_000
    if (ago >= 1 && ago <= 60 && rnd() < 0.8) {
      void api.logFollowup(c.id, 'birthday', 'whatsapp', db.crm.birthdayOffer, null, bd.toISOString(), rnd() < 0.5 ? 'demo-sales_lead' : 'demo-cashier')
    }
  }
  for (const s of db.sales.filter((x) => x.status === 'confirmed' && x.total > x.amountPaid && x.customerId).slice(0, 3)) {
    const at = new Date(new Date(s.soldAt).getTime() + 20 * 86_400_000)
    if (at < new Date()) void api.logFollowup(s.customerId!, 'debt', 'whatsapp', null, 'Rappel du solde restant', at.toISOString(), 'demo-accountant')
  }
  return db
}

/** Dossiers SAV de démonstration : un par étape du circuit. */
function seedService(api: DemoApi) {
  const db = (api as unknown as { db: DemoDb }).db
  const hours = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString()
  const sold = db.serials.filter((s) => s.status === 'sold')
    .map((s) => ({ s, sale: db.sales.find((x) => x.status === 'confirmed' && x.customerId && x.items.some((i) => i.serialId === s.id)) }))
    .filter((x) => x.sale).sort((a, b) => b.sale!.soldAt.localeCompare(a.sale!.soldAt))
  if (sold.length < 4) return
  const wave = db.accounts.find((a) => a.accountType === 'wave')!.id
  const lead = 'demo-sales_lead', admin = 'demo-admin'
  // Les écritures de la démo sont faites immédiatement (seule la réponse est différée) : on enchaîne sans attendre.
  const run = (p: Promise<unknown>) => { p.catch(() => { /* jeu de démonstration : étape ignorée */ }) }
  const mk = (i: NewServiceTicketInput, h: number) => { run(api.createServiceTicket(i, hours(h), lead)); return { ticketId: db.tickets[db.tickets.length - 1].id } }
  {
    // 1. Restitué sous garantie
    const a = mk({ ticketType: 'repair', serialNumberId: sold[0].s.id, issue: 'Ne charge plus', accessories: 'Câble USB-C', deviceCondition: 'Bon état' }, 120)
    run(api.updateServiceTicket(a.ticketId, { status: 'diagnosing', diagnosis: 'Connecteur de charge oxydé légèrement, couvert' }, hours(118), lead))
    run(api.updateServiceTicket(a.ticketId, { status: 'in_repair', cost: 6000 }, hours(100), lead))
    run(api.updateServiceTicket(a.ticketId, { status: 'ready', workDone: 'Connecteur de charge remplacé' }, hours(80), lead))
    run(api.deliverServiceTicket(a.ticketId, null, undefined, hours(72), lead))
    // 2. Hors garantie (casse), restitué et encaissé
    const b = mk({ ticketType: 'repair', serialNumberId: sold[1].s.id, issue: 'Écran fissuré après une chute', accessories: 'Aucun', deviceCondition: 'Écran brisé, coque rayée' }, 96)
    run(api.updateServiceTicket(b.ticketId, { status: 'diagnosing', underWarranty: false, warrantyNote: 'Casse (chute) exclue de la garantie', priceCharged: 85000, diagnosis: 'Dalle et vitre à remplacer' }, hours(94), lead))
    run(api.updateServiceTicket(b.ticketId, { status: 'in_repair', cost: 52000 }, hours(70), lead))
    run(api.updateServiceTicket(b.ticketId, { status: 'ready', workDone: 'Écran d\'origine remplacé, test tactile OK' }, hours(30), lead))
    run(api.deliverServiceTicket(b.ticketId, { method: 'wave', accountId: wave, amount: 85000 }, undefined, hours(26), lead))
    // 3. Prêt à restituer (client à prévenir)
    const c = mk({ ticketType: 'repair', serialNumberId: sold[2].s.id, issue: 'Haut-parleur grésille', accessories: 'Coque' }, 50)
    run(api.updateServiceTicket(c.ticketId, { status: 'diagnosing', diagnosis: 'Haut-parleur interne défectueux' }, hours(48), lead))
    run(api.updateServiceTicket(c.ticketId, { status: 'in_repair' }, hours(30), lead))
    run(api.updateServiceTicket(c.ticketId, { status: 'ready', workDone: 'Haut-parleur remplacé' }, hours(4), lead))
    // 4. En attente de pièce
    const d = mk({ ticketType: 'repair', serialNumberId: sold[3].s.id, issue: 'Face ID ne fonctionne plus', deviceCondition: 'Très bon état' }, 30)
    run(api.updateServiceTicket(d.ticketId, { status: 'diagnosing', diagnosis: 'Module caméra TrueDepth à remplacer' }, hours(28), admin))
    run(api.updateServiceTicket(d.ticketId, { status: 'waiting_parts', note: 'Pièce commandée chez le fournisseur, livraison sous 5 jours' }, hours(27), admin))
    // 5. Appareil externe, devis, tout juste déposé
    mk({ ticketType: 'repair', deviceDescription: 'Tecno Camon 20 Pro', contactName: 'Paul Kra', contactPhone: '05 05 05 05 05',
      issue: 'Batterie gonflée', accessories: 'Chargeur', deviceCondition: 'Dos légèrement soulevé', estimate: 25000 }, 2)
  }
}

/** Commandes de démonstration : une par étape du circuit, tous canaux. */
function seedOrders(api: DemoApi) {
  const db = (api as unknown as { db: DemoDb }).db
  const hours = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString()
  const run = (p: Promise<unknown>) => { p.catch(() => { /* jeu de démonstration : étape ignorée */ }) }
  const avail = (pred: (v: DVariant) => boolean) => db.variants.filter(pred).find((v) => db.serials.some((s) => s.variantId === v.id && s.status === 'available'))
  const accessory = db.variants.find((v) => !db.products.find((p) => p.id === v.productId)!.isSerialized && db.movements.filter((m) => m.variantId === v.id).reduce((a, m) => a + m.quantity, 0) > 5)
  const phone = avail((v) => v.sku.startsWith('IPHONE13') || v.sku.startsWith('IPHONE14')) ?? avail(() => true)
  const phone2 = avail((v) => v.id !== phone?.id && (v.sku.startsWith('SAMSUNG') || v.sku.startsWith('GALAXY'))) ?? avail((v) => v.id !== phone?.id)
  if (!phone || !accessory || !phone2) return
  const serial = (v: DVariant, skip = 0) => db.serials.filter((s) => s.variantId === v.id && s.status === 'available')[skip]?.id
  const wave = db.accounts.find((a) => a.accountType === 'wave')!.id
  const lead = 'demo-sales_lead'
  const mk = (i: NewOrderInput, h: number) => { run(api.createOrder(i, hours(h), lead)); return db.orders[db.orders.length - 1] }
  const price = (v: DVariant) => v.promoPrice ?? v.salePrice
  {
    // Livrée il y a 2 jours (WhatsApp, Cocody)
    const a = mk({ channel: 'whatsapp', contactName: 'Fatou Sanogo', contactPhone: '0707112233', deliveryCommune: 'Cocody', deliveryAddress: 'Angré 8e tranche', deliveryFee: 2000,
      items: [{ variantId: phone2.id, quantity: 1 }, { variantId: accessory.id, quantity: 1 }] }, 60)
    run(api.confirmOrder(a.id, { [a.items[0].id]: serial(phone2)! }, undefined, hours(59), lead))
    run(api.updateOrderStatus(a.id, { status: 'preparing' }, hours(58), lead))
    run(api.updateOrderStatus(a.id, { status: 'out_for_delivery', courierName: 'Yao Moto', courierPhone: '0505050505' }, hours(52), lead))
    run(api.deliverOrder(a.id, [{ method: 'wave', accountId: wave, amount: price(phone2) + price(accessory) + 2000 }], undefined, hours(50), lead))
    // En livraison (téléphone, Yopougon)
    const b = mk({ channel: 'phone', contactName: 'Jean-Marc Yapi', contactPhone: '0101445566', deliveryCommune: 'Yopougon', deliveryAddress: 'Siporex, face à la mairie', deliveryFee: 2500,
      items: [{ variantId: phone.id, quantity: 1 }] }, 8)
    run(api.confirmOrder(b.id, { [b.items[0].id]: serial(phone)! }, undefined, hours(7), lead))
    run(api.updateOrderStatus(b.id, { status: 'preparing' }, hours(6), lead))
    run(api.updateOrderStatus(b.id, { status: 'out_for_delivery', courierName: 'Koffi Express', courierPhone: '0545454545' }, hours(1), lead))
    // Confirmée, à préparer (réseaux sociaux)
    const c = mk({ channel: 'social', contactName: 'Mariam Ouattara', contactPhone: '0758990011', deliveryCommune: 'Marcory', deliveryFee: 1500,
      items: [{ variantId: accessory.id, quantity: 2 }] }, 5)
    run(api.confirmOrder(c.id, {}, undefined, hours(4), lead))
    // Nouvelle (WhatsApp)
    mk({ channel: 'whatsapp', contactName: 'Serge Aka', contactPhone: '0777665544', deliveryCommune: 'Plateau', deliveryAddress: 'Immeuble Alpha 2000', deliveryFee: 1000,
      items: [{ variantId: accessory.id, quantity: 1 }], notes: 'Livrer après 17 h' }, 2)
    // Annulée
    const e = mk({ channel: 'whatsapp', contactName: 'Didier Gnagne', contactPhone: '0709080706', deliveryCommune: 'Abobo', deliveryFee: 2500,
      items: [{ variantId: accessory.id, quantity: 1 }] }, 30)
    run(api.cancelOrder(e.id, 'Client injoignable après 3 appels', hours(26), lead))
    // Arrivée de idebatech.com (Shopify) avec un article à associer
    api.seedWebOrder('5843219001', 'Aïcha Diallo', '0748123456', 'Treichville', 1500,
      [{ sku: accessory.sku, title: 'Accessoire (idebatech.com)', quantity: 1, price: price(accessory) }, { sku: 'COQ-IP15-NOIR', title: 'Coque silicone iPhone 15 — Noir', quantity: 1, price: 7000 }], hours(1.5))
  }
}

const DEFAULT_ORG: Omit<OrgSettings, 'maxDiscountPercent'> = {
  name: 'IDEBA TECH', legalName: null, phone: '07 59 992 988', email: 'idebatech@gmail.com', address: 'Treichville – Marché Samsung, Abidjan',
  taxId: null, slogan: "L'innovation à votre portée", website: 'https://idebatech.com', receiptFooter: 'Merci pour votre confiance — IDEBA TECH',
}

/** Phase 6 : règles de garantie nommées, objectifs du mois, journal d'audit initial. */
function seedTeam(db: DemoDb) {
  const names: Record<string, string> = { iphone: 'iPhone', ordinateurs: 'Ordinateurs' }
  const cond: Record<string, string> = { new: 'neuf scellé', like_new: 'quasi neuf', used: 'seconde main' }
  for (const r of db.warrantyRules) {
    r.id ??= uid(); r.isActive ??= true
    r.name ??= r.categorySlug ? [names[r.categorySlug] ?? r.categorySlug, r.condition ? cond[r.condition] : null].filter(Boolean).join(' ') : 'Défaut — autres produits'
  }
  db.org ??= { ...DEFAULT_ORG }
  const month = localDay(new Date()).slice(0, 7) + '-01'
  const prev = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return localDay(d) })()
  const goal: Partial<Record<RoleCode, [number, number]>> = { admin: [6_000_000, 8], sales_lead: [12_000_000, 18], cashier: [8_000_000, 14] }
  db.targets = []
  for (const e of db.employees) {
    const g = goal[e.profileId?.replace('demo-', '') as RoleCode]
    if (!g) continue
    db.targets.push({ employeeId: e.id, month, revenueTarget: g[0], unitsTarget: g[1], marginTarget: Math.round(g[0] * 0.12) })
    db.targets.push({ employeeId: e.id, month: prev, revenueTarget: g[0], unitsTarget: g[1], marginTarget: Math.round(g[0] * 0.12) })
  }
  const audit: DAudit[] = []
  const push = (createdAt: string, action: string, tableName: string, recordId: string | null, label: string | null, actor = 'demo-admin', changes: DAudit['changes'] = []) =>
    audit.push({ id: 0, createdAt, action, tableName, recordId, actor, label, changes })
  for (const s of db.sales.filter((x) => x.status === 'cancelled')) push(s.soldAt, 'sale.cancel', 'sales', s.id, s.reference, 'demo-admin', [{ field: 'motif', old: null, new: s.cancellationReason }])
  for (const x of db.expenses.filter((e) => e.status === 'cancelled')) push(x.date, 'expense.cancel', 'expenses', x.id, x.reference, 'demo-accountant')
  const first = db.sales.map((x) => x.soldAt).sort()[0] ?? new Date().toISOString()
  push(first, 'UPDATE', 'settings', 'sales.max_discount_percent', 'sales.max_discount_percent', 'demo-admin', [{ field: 'value', old: 5, new: 0 }])
  for (const e of db.employees.filter((x) => x.commissionRate > 0)) push(first, 'UPDATE', 'employees', e.id, e.fullName, 'demo-admin', [{ field: 'commission_rate', old: 0, new: e.commissionRate }])
  audit.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).forEach((a, k) => { a.id = k + 1 })
  db.audit = audit
}
