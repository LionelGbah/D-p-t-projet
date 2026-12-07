/**
 * Implémentation de production : Supabase (Auth + PostgREST + RPC).
 * Toutes les écritures sensibles passent par les fonctions SQL de
 * supabase/migrations/…_business_functions.sql ; la RLS filtre les lectures.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Api } from './api'
import type {
  Category, CreateSaleInput, CreateSaleResult, Customer, CustomerStats, DashboardSummary, DeviceSearchResult,
  FinancialAccount, NewProductInput, PaymentMethod, RoleCode, SaleDetail, SaleSummary, Serial, SerialInput, Session,
  StockMovement, VariantStock,
} from './types'

type Row = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

function unwrap<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}
const fullName = (c: Row | null) => (c ? [c.first_name, c.last_name].filter(Boolean).join(' ') : null)

export class SupabaseApi implements Api {
  readonly mode = 'supabase' as const
  private sb: SupabaseClient
  private session: Session | null = null

  constructor(url: string, anonKey: string) {
    this.sb = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } })
  }

  private async loadSession(userId: string): Promise<Session> {
    const p = unwrap(await this.sb.from('profiles')
      .select('id, full_name, is_active, role:roles(id, code, name), store:stores(name)').eq('id', userId).single()) as Row
    if (!p.is_active) { await this.sb.auth.signOut(); throw new Error('Compte désactivé') }
    const perms = unwrap(await this.sb.from('role_permissions').select('permission_code').eq('role_id', p.role.id)) as Row[]
    const overrides = unwrap(await this.sb.from('profile_permission_overrides').select('permission_code, granted').eq('profile_id', userId)) as Row[]
    const set = new Set(perms.map((x) => x.permission_code as string))
    for (const o of overrides) { if (o.granted) set.add(o.permission_code); else set.delete(o.permission_code) }
    this.session = { userId, fullName: p.full_name, role: p.role.code as RoleCode, roleName: p.role.name, permissions: [...set],
      storeName: p.store?.name ?? '' }
    return this.session
  }

  async signIn(email: string, password: string) {
    const { data, error } = await this.sb.auth.signInWithPassword({ email, password })
    if (error) throw new Error('Identifiants incorrects')
    return this.loadSession(data.user.id)
  }
  async restoreSession() {
    const { data } = await this.sb.auth.getSession()
    return data.session ? this.loadSession(data.session.user.id) : null
  }
  async signOut() { await this.sb.auth.signOut(); this.session = null }

  async listCategories(): Promise<Category[]> {
    const rows = unwrap(await this.sb.from('categories').select('id, name, slug, is_serialized_default').is('parent_id', null).order('sort_order')) as Row[]
    return rows.map((r) => ({ id: r.id, name: r.name, slug: r.slug, isSerializedDefault: r.is_serialized_default }))
  }

  async listVariants(): Promise<VariantStock[]> {
    const rows = unwrap(await this.sb.from('v_variant_stock').select('*').order('product_name')) as Row[]
    return rows.map((r) => ({
      variantId: r.variant_id, productId: r.product_id, productName: r.product_name, brand: r.brand, categoryId: r.category_id,
      categoryName: r.category_name, sku: r.sku, barcode: r.barcode, storage: r.storage, color: r.color, condition: r.condition,
      salePrice: Number(r.sale_price), promoPrice: r.promo_price == null ? null : Number(r.promo_price),
      costPrice: r.cost_price == null ? null : Number(r.cost_price), alertThreshold: r.alert_threshold, isSerialized: r.is_serialized,
      onHand: r.on_hand, reserved: r.reserved, available: r.available, stockValue: r.stock_value == null ? null : Number(r.stock_value),
      stockStatus: r.stock_status,
    }))
  }

  async listSerials(variantId: string, onlyAvailable = false): Promise<Serial[]> {
    let q = this.sb.from('serial_numbers').select('id, variant_id, imei1, imei2, serial_number, condition, status, received_at').eq('variant_id', variantId)
    if (onlyAvailable) q = q.eq('status', 'available')
    const rows = unwrap(await q.order('received_at')) as Row[]
    return rows.map((r) => ({ id: r.id, variantId: r.variant_id, imei1: r.imei1, imei2: r.imei2, serialNumber: r.serial_number,
      condition: r.condition, status: r.status, receivedAt: r.received_at }))
  }

  async createProduct(i: NewProductInput) {
    const org = await this.orgId()
    const p = unwrap(await this.sb.from('products').insert({ org_id: org, name: i.name, brand: i.brand, category_id: i.categoryId,
      description: i.description, is_serialized: i.isSerialized, warranty_months: i.warrantyMonths ?? null }).select('id').single()) as Row
    const v = unwrap(await this.sb.from('product_variants').insert({ org_id: org, product_id: p.id, sku: i.sku, barcode: i.barcode || null,
      storage: i.storage || null, color: i.color || null, condition: i.condition, sale_price: i.salePrice, promo_price: i.promoPrice ?? null,
      alert_threshold: i.alertThreshold }).select('id').single()) as Row
    return v.id as string
  }

  async updateVariantPrice(variantId: string, salePrice: number, promoPrice: number | null) {
    unwrap(await this.sb.from('product_variants').update({ sale_price: salePrice, promo_price: promoPrice }).eq('id', variantId))
  }

  private orgIdCache: string | null = null
  private async orgId() {
    if (!this.orgIdCache) this.orgIdCache = unwrap(await this.sb.rpc('current_org_id')) as string
    return this.orgIdCache
  }

  async stockEntry(variantId: string, quantity: number, unitCost: number, reason: string, serials: SerialInput[]) {
    const r = unwrap(await this.sb.rpc('stock_entry', { p_variant_id: variantId, p_quantity: quantity, p_unit_cost: unitCost, p_reason: reason,
      p_serials: serials.map((s) => ({ imei1: s.imei1, imei2: s.imei2, serial_number: s.serialNumber, unit_cost: s.unitCost })) })) as Row
    return r.reference as string
  }

  async adjustStock(variantId: string, delta: number, reason: string, type: 'adjustment' | 'damaged', serialId?: string) {
    const r = unwrap(await this.sb.rpc('adjust_stock', { p_variant_id: variantId, p_delta: delta, p_reason: reason, p_type: type,
      p_serial_number_id: serialId ?? null })) as Row
    return r.reference as string
  }

  async listMovements(variantId?: string): Promise<StockMovement[]> {
    let q = this.sb.from('stock_movements').select(`id, occurred_at, variant_id, movement_type, quantity, reason, reference, created_by,
      variant:product_variants(storage, color, product:products(name)), serial:serial_numbers(imei1, serial_number)`)
    if (variantId) q = q.eq('variant_id', variantId)
    const rows = unwrap(await q.order('occurred_at', { ascending: false }).limit(300)) as Row[]
    return rows.map((r) => ({ id: String(r.id), occurredAt: r.occurred_at, variantId: r.variant_id,
      productLabel: [r.variant?.product?.name, r.variant?.storage, r.variant?.color].filter(Boolean).join(' · '),
      movementType: r.movement_type, quantity: r.quantity, reason: r.reason, reference: r.reference,
      imei: r.serial?.imei1 ?? r.serial?.serial_number ?? null, userName: null }))
  }

  async listCustomers(): Promise<(Customer & CustomerStats)[]> {
    const rows = unwrap(await this.sb.from('customers').select('*, sales(total, amount_paid, sold_at, status)').order('last_name')) as Row[]
    return rows.map((r) => {
      const sales = (r.sales as Row[]).filter((s) => s.status === 'confirmed')
      return { id: r.id, firstName: r.first_name, lastName: r.last_name, phone: r.phone, email: r.email, commune: r.commune,
        birthDate: r.birth_date, notes: r.notes, createdAt: r.created_at, purchases: sales.length,
        totalSpent: sales.reduce((a, s) => a + Number(s.total), 0),
        balanceDue: sales.reduce((a, s) => a + Number(s.total) - Number(s.amount_paid), 0),
        lastPurchaseAt: sales.map((s) => s.sold_at as string).sort().at(-1) ?? null }
    })
  }

  async createCustomer(c: Omit<Customer, 'id' | 'createdAt'>): Promise<Customer> {
    const r = unwrap(await this.sb.from('customers').insert({ org_id: await this.orgId(), first_name: c.firstName, last_name: c.lastName,
      phone: c.phone, email: c.email, commune: c.commune, birth_date: c.birthDate, notes: c.notes }).select('*').single()) as Row
    return { id: r.id, firstName: r.first_name, lastName: r.last_name, phone: r.phone, email: r.email, commune: r.commune,
      birthDate: r.birth_date, notes: r.notes, createdAt: r.created_at }
  }

  async listAccounts(): Promise<FinancialAccount[]> {
    const accounts = unwrap(await this.sb.from('financial_accounts').select('id, name, account_type').eq('is_active', true).order('name')) as Row[]
    const balances = this.session?.permissions.includes('finance.view')
      ? (unwrap(await this.sb.from('v_account_balances').select('account_id, balance')) as Row[]) : []
    return accounts.map((a) => ({ id: a.id, name: a.name, accountType: a.account_type,
      balance: balances.length ? Number(balances.find((b) => b.account_id === a.id)?.balance ?? 0) : null }))
  }

  async createSale(i: CreateSaleInput): Promise<CreateSaleResult> {
    const r = unwrap(await this.sb.rpc('create_sale', { p: {
      customer_id: i.customerId ?? null, channel: i.channel, with_delivery: i.withDelivery ?? false, delivery_fee: i.deliveryFee ?? 0,
      due_date: i.dueDate ?? null, notes: i.notes ?? null,
      items: i.items.map((l) => ({ variant_id: l.variantId, serial_number_id: l.serialNumberId ?? null, quantity: l.quantity,
        unit_price: l.unitPrice, discount: l.discount })),
      payments: i.payments.map((p) => ({ method: p.method, account_id: p.accountId, amount: p.amount, external_reference: p.externalReference })),
    } })) as Row
    return { saleId: r.sale_id, reference: r.reference, total: Number(r.total), amountPaid: Number(r.amount_paid), balanceDue: Number(r.balance_due) }
  }

  private saleSelect = `id, reference, sold_at, channel, status, total, amount_paid, balance_due, subtotal, discount_total, delivery_fee,
    cancellation_reason, customer:customers(first_name, last_name, phone), seller:profiles!sales_seller_id_fkey(full_name)`

  private toSummary(r: Row): SaleSummary {
    return { id: r.id, reference: r.reference, soldAt: r.sold_at, customerName: fullName(r.customer), customerPhone: r.customer?.phone ?? null,
      channel: r.channel, status: r.status, total: Number(r.total), amountPaid: Number(r.amount_paid), balanceDue: Number(r.balance_due),
      sellerName: r.seller?.full_name ?? null }
  }

  async listSales() {
    const rows = unwrap(await this.sb.from('sales').select(this.saleSelect).order('sold_at', { ascending: false }).limit(300)) as Row[]
    return rows.map((r) => this.toSummary(r))
  }

  async getSale(id: string): Promise<SaleDetail> {
    const r = unwrap(await this.sb.from('sales').select(`${this.saleSelect},
      items:sale_items(id, description, quantity, unit_price, discount, line_total, serial:serial_numbers(imei1, serial_number)),
      payments(method, amount, paid_at, account:financial_accounts(name))`).eq('id', id).single()) as Row
    const w = unwrap(await this.sb.from('warranties').select('number, sale_item_id, expires_at, warranty_type, conditions_text, status, serial:serial_numbers(imei1)').eq('sale_id', id)) as Row[]
    const items = r.items as Row[]
    return { ...this.toSummary(r), subtotal: Number(r.subtotal), discountTotal: Number(r.discount_total), deliveryFee: Number(r.delivery_fee),
      cancellationReason: r.cancellation_reason,
      items: items.map((it) => ({ description: it.description, quantity: it.quantity, unitPrice: Number(it.unit_price),
        discount: Number(it.discount), lineTotal: Number(it.line_total), imei: it.serial?.imei1 ?? it.serial?.serial_number ?? null })),
      payments: (r.payments as Row[]).map((p) => ({ method: p.method, amount: Number(p.amount), paidAt: p.paid_at, accountName: p.account?.name ?? '' })),
      warranties: w.map((x) => ({ number: x.number, description: items.find((it) => it.id === x.sale_item_id)?.description ?? '',
        imei: x.serial?.imei1 ?? null, expiresAt: x.expires_at, type: x.warranty_type, conditions: x.conditions_text, status: x.status })) }
  }

  async cancelSale(id: string, reason: string) { unwrap(await this.sb.rpc('cancel_sale', { p_sale_id: id, p_reason: reason })) }

  async addSalePayment(saleId: string, method: PaymentMethod, accountId: string, amount: number) {
    unwrap(await this.sb.rpc('add_sale_payment', { p_sale_id: saleId, p_method: method, p_account_id: accountId, p_amount: amount }))
  }

  async dashboard(from: Date, to: Date): Promise<DashboardSummary> {
    const d = unwrap(await this.sb.rpc('dashboard_summary', { p_from: from.toISOString(), p_to: to.toISOString() })) as Row
    const n = (x: unknown) => (x == null ? null : Number(x))
    return { revenue: Number(d.revenue), salesCount: d.sales_count, grossMargin: n(d.gross_margin), cogs: n(d.cogs), collected: n(d.collected),
      expenses: n(d.expenses), stockValue: n(d.stock_value), availableProducts: d.available_products, lowStock: d.low_stock,
      outOfStock: d.out_of_stock, receivables: n(d.receivables), payables: n(d.payables), cashAvailable: n(d.cash_available),
      byCategory: (d.by_category as Row[]).map((x) => ({ category: x.category, revenue: Number(x.revenue), units: Number(x.units) })),
      byPaymentMethod: (d.by_payment_method as Row[]).map((x) => ({ method: x.method, amount: Number(x.amount) })),
      daily: (d.daily as Row[]).map((x) => ({ day: x.day, revenue: Number(x.revenue), margin: n(x.margin), sales: x.sales })) }
  }

  async searchDevice(q: string): Promise<DeviceSearchResult[]> {
    const rows = unwrap(await this.sb.rpc('search_device', { p_query: q.trim() })) as Row[]
    return rows.map((r) => ({ serialNumberId: r.serial_number_id, imei1: r.imei1, imei2: r.imei2, serialNumber: r.serial_number,
      status: r.status, productName: r.product_name, storage: r.storage, color: r.color, customerName: r.customer_name || null,
      customerPhone: r.customer_phone, saleReference: r.sale_reference, soldAt: r.sold_at, warrantyNumber: r.warranty_number,
      warrantyExpiresAt: r.warranty_expires_at, warrantyStatus: r.warranty_status }))
  }
}
