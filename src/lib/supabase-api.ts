/**
 * Implémentation de production : Supabase (Auth + PostgREST + RPC).
 * Toutes les écritures sensibles passent par les fonctions SQL de
 * supabase/migrations/…_business_functions.sql ; la RLS filtre les lectures.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Api } from './api'
import type {
  Category, CreateSaleInput, CreateSaleResult, Customer, CustomerStats, DashboardSummary, DeviceSearchResult,
  CustomerDetail, Employee, FinancialAccount, InviteEmployeeInput, Role, NewProductInput, NewPurchaseInput, PaymentMethod, PurchaseDetail, PurchaseSummary,
  ReceptionLine, RoleCode, SaleDetail, SaleSummary, Serial, SerialInput, Session, StockMovement, Supplier, SupplierWithStats,
  VariantStock, AccountTransaction, AccountType, BirthdayCandidate, CrmSettings, Expense, ExpenseCategory, FinanceReport, Followup,
  FollowupChannel, FollowupKind, NewExpenseInput, Receivable, NewProformaInput, Proforma,
  DeviceHistory, NewServiceTicketInput, NewOrderInput, OrderDetail, OrderStatus, OrderSummary, SalePaymentInput, ServiceTicket, ServiceTicketDetail, UpdateServiceTicketInput,
  AuditEntry, EmployeeUpdate, OrgSettings, PermissionInfo, RoleDetail, SalesReport, SalesTargetInput, ServiceReport, StockReportRow, SyncLogEntry,
  TeamMemberPerf, WarrantyRule, WarrantyRuleInput, ImportCatalogReport, ImportCustomersReport,
} from './types'
import { DEFAULT_CRM } from './offers'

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
  private setupKind: 'invite' | 'recovery' | null = null
  private linkError: string | null = null

  constructor(url: string, anonKey: string) {
    // Le lien reçu par e-mail arrive avec #access_token=…&type=invite|recovery : on le lit avant que
    // le client ne l'efface de l'adresse.
    const hash = new URLSearchParams(typeof window !== 'undefined' ? window.location.hash.slice(1) : '')
    const type = hash.get('type')
    if (hash.get('access_token') && (type === 'invite' || type === 'recovery')) this.setupKind = type
    if (hash.get('error')) {
      this.linkError = hash.get('error_code') === 'otp_expired'
        ? 'Ce lien a expiré ou a déjà été utilisé. Demandez un nouveau lien.'
        : 'Ce lien n\'est pas valide. Demandez un nouveau lien.'
      history.replaceState(null, '', window.location.pathname)
    }
    this.sb = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
    this.sb.auth.onAuthStateChange((event) => { if (event === 'PASSWORD_RECOVERY') this.setupKind = 'recovery' })
  }

  pendingPasswordSetup() { return this.setupKind }
  authLinkError() { return this.linkError }

  async setPassword(password: string) {
    if (password.length < 8) throw new Error('Le mot de passe doit contenir au moins 8 caractères.')
    const { error } = await this.sb.auth.updateUser({ password })
    if (error) throw new Error(/different/i.test(error.message)
      ? 'Choisissez un mot de passe différent de l\'ancien.'
      : /weak|short|characters/i.test(error.message) ? 'Mot de passe trop faible : mélangez lettres et chiffres.'
      : 'Impossible d\'enregistrer le mot de passe. Réessayez.')
    this.setupKind = null
  }

  async requestPasswordReset(email: string) {
    const { error } = await this.sb.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
    if (error && !/rate|seconds/i.test(error.message)) throw new Error('Envoi impossible pour le moment. Réessayez plus tard.')
    if (error) throw new Error('Trop de demandes : patientez une minute avant de réessayer.')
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
        birthDate: r.birth_date, notes: r.notes, marketingOptIn: !!r.marketing_opt_in, createdAt: r.created_at, purchases: sales.length,
        totalSpent: sales.reduce((a, s) => a + Number(s.total), 0),
        balanceDue: sales.reduce((a, s) => a + Number(s.total) - Number(s.amount_paid), 0),
        lastPurchaseAt: sales.map((s) => s.sold_at as string).sort().at(-1) ?? null }
    })
  }

  async createCustomer(c: Omit<Customer, 'id' | 'createdAt'>): Promise<Customer> {
    const r = unwrap(await this.sb.from('customers').insert({ org_id: await this.orgId(), first_name: c.firstName, last_name: c.lastName,
      phone: c.phone, email: c.email, commune: c.commune, birth_date: c.birthDate, notes: c.notes, marketing_opt_in: c.marketingOptIn }).select('*').single()) as Row
    return { id: r.id, firstName: r.first_name, lastName: r.last_name, phone: r.phone, email: r.email, commune: r.commune,
      birthDate: r.birth_date, notes: r.notes, marketingOptIn: !!r.marketing_opt_in, createdAt: r.created_at }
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

  async getCustomer(id: string): Promise<CustomerDetail> {
    const all = await this.listCustomers()
    const c = all.find((x) => x.id === id)
    if (!c) throw new Error('Client introuvable')
    const sales = unwrap(await this.sb.from('sales').select(this.saleSelect).eq('customer_id', id).order('sold_at', { ascending: false })) as Row[]
    const w = unwrap(await this.sb.from('warranties').select('number, expires_at, status, serial:serial_numbers(imei1), item:sale_items(description)')
      .eq('customer_id', id).order('expires_at', { ascending: false })) as Row[]
    const today = new Date().toISOString().slice(0, 10)
    return { ...c, followups: await this.listFollowups(id), sales: sales.map((r) => this.toSummary(r)),
      warranties: w.map((x) => ({ number: x.number, description: x.item?.description ?? '', imei: x.serial?.imei1 ?? null, expiresAt: x.expires_at,
        status: x.status === 'active' && x.expires_at < today ? 'expired' : x.status })) }
  }

  // -- Phase 2 : achats & fournisseurs ---------------------------------------
  private toSupplier(r: Row): Supplier {
    return { id: r.id, name: r.name, contactName: r.contact_name, phone: r.phone, email: r.email, address: r.address, country: r.country, notes: r.notes }
  }

  async listSuppliers(): Promise<SupplierWithStats[]> {
    const rows = unwrap(await this.sb.from('suppliers').select('*').eq('is_active', true).order('name')) as Row[]
    const bal = unwrap(await this.sb.from('v_supplier_balances').select('*')) as Row[]
    return rows.map((r) => {
      const b = bal.find((x) => x.supplier_id === r.id)
      return { ...this.toSupplier(r), purchasesCount: Number(b?.purchases_count ?? 0), totalPurchased: Number(b?.total_purchased ?? 0),
        balanceDue: Number(b?.balance_due ?? 0), lastPurchaseAt: b?.last_purchase_at ?? null }
    })
  }

  async saveSupplier(s: Omit<Supplier, 'id'> & { id?: string }): Promise<Supplier> {
    const row = { name: s.name, contact_name: s.contactName, phone: s.phone, email: s.email, address: s.address, country: s.country, notes: s.notes }
    const r: Row = s.id
      ? unwrap(await this.sb.from('suppliers').update(row).eq('id', s.id).select('*').single())
      : unwrap(await this.sb.from('suppliers').insert({ ...row, org_id: await this.orgId() }).select('*').single())
    return this.toSupplier(r)
  }

  private purchaseSelect = `id, reference, supplier_id, status, ordered_at, expected_at, supplier_invoice_ref, subtotal, shipping_fees,
    other_fees, total, amount_paid, balance_due, notes, supplier:suppliers(name)`

  private toPurchase(r: Row): PurchaseSummary {
    return { id: r.id, reference: r.reference, supplierId: r.supplier_id, supplierName: r.supplier?.name ?? '', status: r.status,
      orderedAt: r.ordered_at, expectedAt: r.expected_at, supplierInvoiceRef: r.supplier_invoice_ref, total: Number(r.total),
      amountPaid: Number(r.amount_paid), balanceDue: Number(r.balance_due) }
  }

  async listPurchases() {
    const rows = unwrap(await this.sb.from('purchases').select(this.purchaseSelect).order('created_at', { ascending: false }).limit(300)) as Row[]
    return rows.map((r) => this.toPurchase(r))
  }

  async getPurchase(id: string): Promise<PurchaseDetail> {
    const r = unwrap(await this.sb.from('purchases').select(`${this.purchaseSelect},
      items:purchase_items(id, variant_id, qty_ordered, qty_received, unit_cost, landed_unit_cost,
        variant:product_variants(sku, storage, color, product:products(name, is_serialized))),
      payments(method, amount, paid_at, account:financial_accounts(name))`).eq('id', id).single()) as Row
    return { ...this.toPurchase(r), subtotal: Number(r.subtotal), shippingFees: Number(r.shipping_fees), otherFees: Number(r.other_fees), notes: r.notes,
      items: (r.items as Row[]).map((i) => ({ id: i.id, variantId: i.variant_id,
        label: [i.variant?.product?.name, i.variant?.storage, i.variant?.color].filter(Boolean).join(' · '), sku: i.variant?.sku ?? '',
        isSerialized: !!i.variant?.product?.is_serialized, qtyOrdered: i.qty_ordered, qtyReceived: i.qty_received,
        unitCost: Number(i.unit_cost), landedUnitCost: i.landed_unit_cost == null ? null : Number(i.landed_unit_cost) })),
      payments: (r.payments as Row[]).map((p) => ({ method: p.method, amount: Number(p.amount), paidAt: p.paid_at, accountName: p.account?.name ?? '' })) }
  }

  async createPurchase(i: NewPurchaseInput) {
    const r = unwrap(await this.sb.rpc('create_purchase', { p: { supplier_id: i.supplierId, ordered_at: i.orderedAt ?? null,
      expected_at: i.expectedAt ?? null, supplier_invoice_ref: i.supplierInvoiceRef ?? null, shipping_fees: i.shippingFees,
      other_fees: i.otherFees, notes: i.notes ?? null,
      items: i.items.map((x) => ({ variant_id: x.variantId, quantity: x.quantity, unit_cost: x.unitCost })) } })) as Row
    return { purchaseId: r.purchase_id as string, reference: r.reference as string }
  }

  async receivePurchase(purchaseId: string, lines: ReceptionLine[]) {
    unwrap(await this.sb.rpc('receive_purchase', { p_purchase_id: purchaseId, p_lines: lines.map((l) => ({ purchase_item_id: l.purchaseItemId,
      quantity: l.quantity, serials: l.serials.map((s) => ({ imei1: s.imei1, imei2: s.imei2, serial_number: s.serialNumber })) })) }))
  }

  async paySupplier(purchaseId: string, method: PaymentMethod, accountId: string, amount: number, externalReference?: string) {
    unwrap(await this.sb.rpc('pay_supplier', { p_purchase_id: purchaseId, p_method: method, p_account_id: accountId, p_amount: amount,
      p_external_reference: externalReference ?? null }))
  }

  async cancelPurchase(purchaseId: string, reason: string) {
    unwrap(await this.sb.rpc('cancel_purchase', { p_purchase_id: purchaseId, p_reason: reason }))
  }

  // -- Équipe ------------------------------------------------------------------
  async listEmployees(): Promise<Employee[]> {
    const rows = unwrap(await this.sb.from('employees').select('*, profile:profiles(is_active, role:roles(name))').order('full_name')) as Row[]
    return rows.map((r) => ({ id: r.id, profileId: r.profile_id, fullName: r.full_name, phone: r.phone, jobTitle: r.job_title, hiredAt: r.hired_at,
      status: r.status, roleName: r.profile?.role?.name ?? null, commissionRate: Number(r.commission_rate) }))
  }
  async listRoles(): Promise<Role[]> {
    return unwrap(await this.sb.from('roles').select('id, code, name').order('name')) as Role[]
  }
  async inviteEmployee(i: InviteEmployeeInput) {
    const { data, error } = await this.sb.functions.invoke('invite-employee', { body: { email: i.email, full_name: i.fullName, phone: i.phone,
      job_title: i.jobTitle, role_id: i.roleId, hired_at: i.hiredAt, commission_rate: i.commissionRate } })
    if (error) {
      const detail = await (error as { context?: Response }).context?.json?.().catch(() => null)
      throw new Error(detail?.error ?? error.message)
    }
    if (data?.error) throw new Error(data.error)
  }
  async setEmployeeActive(employeeId: string, active: boolean) {
    const e = unwrap(await this.sb.from('employees').update({ status: active ? 'active' : 'suspended' }).eq('id', employeeId).select('profile_id').single()) as Row
    if (e.profile_id) unwrap(await this.sb.from('profiles').update({ is_active: active }).eq('id', e.profile_id))
  }

  // -- Phase 3 : finances ----------------------------------------------------
  async financeReport(from: Date, to: Date): Promise<FinanceReport> {
    const d = unwrap(await this.sb.rpc('finance_report', { p_from: from.toISOString(), p_to: to.toISOString() })) as Row
    const n = (k: string) => Number(d[k] ?? 0)
    return {
      revenue: n('revenue'), salesCount: n('sales_count'), deliveryFees: n('delivery_fees'), cogs: n('cogs'), grossMargin: n('gross_margin'),
      operatingExpenses: n('operating_expenses'), supplyExpenses: n('supply_expenses'), otherIncome: n('other_income'), warrantyExchangeCost: n('warranty_exchange_cost'),
      operatingResult: n('operating_result'), netResult: n('net_result'), collected: n('collected'), disbursed: n('disbursed'),
      cashAvailable: n('cash_available'), stockValue: n('stock_value'), receivables: n('receivables'), receivablesOverdue: n('receivables_overdue'), payables: n('payables'),
      expensesByCategory: (d.expenses_by_category as Row[]).map((x) => ({ category: x.category, isCogs: x.is_cogs, amount: Number(x.amount) })),
      receivablesAging: (d.receivables_aging as Row[]).map((x) => ({ bucket: x.bucket, amount: Number(x.amount), count: Number(x.count) })),
      trend: (d.trend as Row[]).map((x) => ({ month: x.month, revenue: Number(x.revenue), grossMargin: Number(x.gross_margin),
        operatingExpenses: Number(x.operating_expenses) })),
    }
  }

  async listExpenseCategories(): Promise<ExpenseCategory[]> {
    const rows = unwrap(await this.sb.from('expense_categories').select('id, name, is_cogs').eq('is_active', true).order('name')) as Row[]
    return rows.map((r) => ({ id: r.id, name: r.name, isCogs: r.is_cogs }))
  }

  async listExpenses(from: string, to: string): Promise<Expense[]> {
    const rows = unwrap(await this.sb.from('expenses').select(`id, reference, expense_date, category_id, description, amount, method, receipt_url,
      status, cancellation_reason, category:expense_categories(name, is_cogs), account:financial_accounts(name)`)
      .gte('expense_date', from).lte('expense_date', to).order('expense_date', { ascending: false }).order('created_at', { ascending: false })) as Row[]
    return rows.map((r) => ({ id: r.id, reference: r.reference, date: r.expense_date, categoryId: r.category_id,
      categoryName: r.category?.name ?? '', isCogs: !!r.category?.is_cogs, description: r.description, amount: Number(r.amount),
      method: r.method, accountName: r.account?.name ?? '', receiptPath: r.receipt_url, status: r.status, cancellationReason: r.cancellation_reason }))
  }

  async recordExpense(i: NewExpenseInput) {
    let path: string | null = null
    if (i.receipt) {
      // Justificatif privé, rangé dans le dossier de l'organisation (politique de stockage)
      const ext = (i.receipt.name.split('.').pop() ?? 'bin').toLowerCase().replace(/[^a-z0-9]/g, '')
      path = `${await this.orgId()}/${crypto.randomUUID()}.${ext}`
      unwrap(await this.sb.storage.from('justificatifs').upload(path, i.receipt, { contentType: i.receipt.type, upsert: false }))
    }
    const r = unwrap(await this.sb.rpc('record_expense', { p_category_id: i.categoryId, p_description: i.description, p_amount: i.amount,
      p_method: i.method, p_account_id: i.accountId, p_expense_date: i.date, p_receipt_url: path })) as Row
    return r.reference as string
  }

  async cancelExpense(id: string, reason: string) {
    unwrap(await this.sb.rpc('cancel_expense', { p_expense_id: id, p_reason: reason }))
  }

  async receiptUrl(path: string) {
    const r = unwrap(await this.sb.storage.from('justificatifs').createSignedUrl(path, 300)) as { signedUrl: string }
    return r.signedUrl
  }

  async listAccountsAll(): Promise<FinancialAccount[]> {
    const rows = unwrap(await this.sb.from('v_account_balances').select('account_id, name, account_type, is_active, balance').order('name')) as Row[]
    return rows.map((r) => ({ id: r.account_id, name: r.name, accountType: r.account_type, isActive: r.is_active, balance: Number(r.balance) }))
  }

  async listAccountTransactions(accountId?: string): Promise<AccountTransaction[]> {
    let q = this.sb.from('account_transactions').select('id, account_id, kind, amount, occurred_at, description, reference, account:financial_accounts(name)')
    if (accountId) q = q.eq('account_id', accountId)
    const rows = unwrap(await q.order('occurred_at', { ascending: false }).order('id', { ascending: false }).limit(300)) as Row[]
    return rows.map((r) => ({ id: String(r.id), accountId: r.account_id, accountName: r.account?.name ?? '', kind: r.kind, amount: Number(r.amount),
      occurredAt: r.occurred_at, description: r.description, reference: r.reference }))
  }

  async transferFunds(fromId: string, toId: string, amount: number, note: string) {
    const r = unwrap(await this.sb.rpc('transfer_funds', { p_from: fromId, p_to: toId, p_amount: amount, p_note: note || null })) as Row
    return r.reference as string
  }

  async recordOtherIncome(label: string, amount: number, accountId: string, receivedAt: string) {
    const r = unwrap(await this.sb.rpc('record_other_income', { p_label: label, p_amount: amount, p_account_id: accountId,
      p_received_at: new Date(receivedAt).toISOString() })) as Row
    return r.reference as string
  }

  async adjustAccountBalance(accountId: string, counted: number, reason: string) {
    const r = unwrap(await this.sb.rpc('adjust_account_balance', { p_account_id: accountId, p_counted: counted, p_reason: reason })) as Row
    return Number(r.difference)
  }

  async createAccount(name: string, type: AccountType, openingBalance: number) {
    const a = unwrap(await this.sb.from('financial_accounts').insert({ org_id: await this.orgId(), name, account_type: type })
      .select('id').single()) as Row
    if (openingBalance > 0) unwrap(await this.sb.rpc('set_opening_balance', { p_account_id: a.id, p_amount: openingBalance }))
  }

  async setAccountActive(id: string, active: boolean) {
    unwrap(await this.sb.from('financial_accounts').update({ is_active: active }).eq('id', id))
  }

  async listReceivables(): Promise<Receivable[]> {
    const rows = unwrap(await this.sb.rpc('list_receivables')) as Row[]
    return rows.map((r) => ({ saleId: r.sale_id, reference: r.reference, soldAt: r.sold_at, dueDate: r.due_date, dueDateSet: r.due_date_set,
      total: Number(r.total), amountPaid: Number(r.amount_paid), balanceDue: Number(r.balance_due), daysOld: r.days_old, overdue: r.overdue,
      customerId: r.customer_id, customerName: r.customer_name || null, customerPhone: r.customer_phone, lastReminderAt: r.last_reminder_at }))
  }

  // -- Phase 3 : CRM ---------------------------------------------------------
  async upcomingBirthdays(days: number): Promise<BirthdayCandidate[]> {
    const rows = unwrap(await this.sb.rpc('upcoming_birthdays', { p_days: days })) as Row[]
    return rows.map((r) => ({ customerId: r.customer_id, firstName: r.first_name, lastName: r.last_name, phone: r.phone, commune: r.commune,
      birthDate: r.birth_date, marketingOptIn: r.marketing_opt_in, notes: r.notes, nextBirthday: r.next_birthday, daysUntil: r.days_until,
      turning: r.turning, purchases: Number(r.purchases), totalSpent: Number(r.total_spent), balanceDue: Number(r.balance_due),
      lastPurchaseAt: r.last_purchase_at,
      devices: (r.devices as Row[]).map((d) => ({ label: d.label, soldAt: d.sold_at, brand: d.brand, category: d.category })),
      nextWarrantyExpiry: r.next_warranty_expiry, lastBirthdayFollowup: r.last_birthday_followup }))
  }

  async listFollowups(customerId?: string, from?: Date): Promise<Followup[]> {
    const rows = unwrap(await this.sb.rpc('list_followups', { p_customer_id: customerId ?? null, p_from: from?.toISOString() ?? null })) as Row[]
    return rows.map((r) => ({ id: r.id, customerId: r.customer_id, customerName: r.customer_name, kind: r.kind, channel: r.channel, offer: r.offer,
      message: r.message, createdAt: r.created_at, createdByName: r.created_by_name, converted: r.converted, convertedAmount: Number(r.converted_amount) }))
  }

  async logFollowup(customerId: string, kind: FollowupKind, channel: FollowupChannel, offer: string | null, message: string | null) {
    unwrap(await this.sb.rpc('log_customer_followup', { p_customer_id: customerId, p_kind: kind, p_channel: channel, p_offer: offer, p_message: message }))
  }

  async setMarketingConsent(customerId: string, optIn: boolean) {
    unwrap(await this.sb.from('customers').update({ marketing_opt_in: optIn }).eq('id', customerId))
  }

  async getCrmSettings(): Promise<CrmSettings> {
    const rows = unwrap(await this.sb.from('settings').select('key, value').in('key', ['crm.birthday_offer', 'crm.birthday_message'])) as Row[]
    const get = (k: string) => rows.find((r) => r.key === k)?.value as string | undefined
    return { birthdayOffer: get('crm.birthday_offer') ?? DEFAULT_CRM.birthdayOffer, birthdayMessage: get('crm.birthday_message') ?? DEFAULT_CRM.birthdayMessage }
  }

  async saveCrmSettings(c: CrmSettings) {
    const org = await this.orgId()
    unwrap(await this.sb.from('settings').upsert([
      { org_id: org, key: 'crm.birthday_offer', value: c.birthdayOffer, updated_by: this.session?.userId },
      { org_id: org, key: 'crm.birthday_message', value: c.birthdayMessage, updated_by: this.session?.userId }]))
  }

  // -- Factures pro forma ---------------------------------------------------
  async listProformas(): Promise<Proforma[]> {
    const rows = unwrap(await this.sb.rpc('list_proformas')) as Row[]
    return rows.map((r) => ({ id: r.id, reference: r.reference, customerId: r.customer_id, recipientTitle: r.recipient_title,
      recipientName: r.recipient_name, recipientPhone: r.recipient_phone, validDays: r.valid_days, total: Number(r.total), notes: r.notes,
      createdAt: r.created_at, expiresAt: r.expires_at, createdByName: r.created_by_name,
      items: (r.items as Row[]).map((i) => ({ variantId: i.variant_id, description: i.description, quantity: i.quantity,
        unitPrice: Number(i.unit_price), lineTotal: Number(i.line_total), warranty: i.warranty })) }))
  }

  async createProforma(i: NewProformaInput) {
    const r = unwrap(await this.sb.rpc('create_proforma', { p: {
      customer_id: i.customerId ?? null, recipient_title: i.recipientTitle, recipient_name: i.recipientName,
      recipient_phone: i.recipientPhone ?? null, valid_days: i.validDays, notes: i.notes ?? null,
      items: i.items.map((l) => ({ variant_id: l.variantId ?? null, description: l.description ?? null, quantity: l.quantity,
        unit_price: l.unitPrice ?? null, warranty: l.warranty ?? null })),
    } })) as Row
    return { proformaId: r.proforma_id, reference: r.reference }
  }

  // -- Phase 6 : équipe, rapports, paramètres ---------------------------------
  async updateEmployee(id: string, u: EmployeeUpdate) {
    unwrap(await this.sb.rpc('update_employee', { p_id: id, p: { job_title: u.jobTitle, phone: u.phone, commission_rate: u.commissionRate, role_id: u.roleId } }))
  }
  async teamPerformance(from: Date, to: Date): Promise<TeamMemberPerf[]> {
    const rows = unwrap(await this.sb.rpc('team_performance', { p_from: from.toISOString(), p_to: to.toISOString() })) as Row[]
    const n = (v: unknown) => (v == null ? null : Number(v))
    return rows.map((r) => ({ employeeId: r.employee_id, fullName: r.full_name, jobTitle: r.job_title, status: r.status, commissionRate: Number(r.commission_rate),
      salesCount: Number(r.sales_count), units: Number(r.units), revenue: Number(r.revenue), margin: n(r.margin), commission: n(r.commission),
      revenueTarget: n(r.revenue_target), unitsTarget: n(r.units_target), marginTarget: n(r.margin_target) }))
  }
  async saveSalesTarget(i: SalesTargetInput) {
    unwrap(await this.sb.rpc('save_sales_target', { p: { employee_id: i.employeeId, month: i.month, revenue_target: i.revenueTarget,
      units_target: i.unitsTarget, margin_target: i.marginTarget } }))
  }
  async salesReport(from: Date, to: Date): Promise<SalesReport> {
    const r = unwrap(await this.sb.rpc('sales_report', { p_from: from.toISOString(), p_to: to.toISOString() })) as Row
    const n = (v: unknown) => (v == null ? null : Number(v))
    const row = (x: Row) => ({ label: x.label, units: x.units == null ? undefined : Number(x.units), salesCount: x.sales_count == null ? undefined : Number(x.sales_count),
      revenue: Number(x.revenue), margin: n(x.margin) })
    const t = r.totals
    return {
      totals: { salesCount: Number(t.sales_count), revenue: Number(t.revenue), deliveryFees: Number(t.delivery_fees), discounts: Number(t.discounts),
        collected: Number(t.collected), units: Number(t.units), margin: n(t.margin), cancelledCount: Number(t.cancelled_count) },
      byDay: (r.by_day as Row[]).map((d) => ({ day: d.day, salesCount: Number(d.sales_count), revenue: Number(d.revenue), margin: n(d.margin) })),
      byProduct: (r.by_product as Row[]).map((d) => ({ ...row(d), variantId: d.variant_id, brand: d.brand, categoryName: d.category_name })),
      byCategory: (r.by_category as Row[]).map(row),
      bySeller: (r.by_seller as Row[]).map(row),
      byChannel: (r.by_channel as Row[]).map((d) => ({ ...row({ ...d, label: d.channel }), channel: d.channel })),
    }
  }
  async stockReport(): Promise<StockReportRow[]> {
    const rows = unwrap(await this.sb.rpc('stock_report')) as Row[]
    return rows.map((r) => ({ variantId: r.variant_id, sku: r.sku, label: r.label, brand: r.brand, categoryName: r.category_name, condition: r.condition,
      isSerialized: r.is_serialized, onHand: Number(r.on_hand), reserved: Number(r.reserved), retailValue: Number(r.retail_value),
      costValue: r.cost_value == null ? null : Number(r.cost_value), lastSaleAt: r.last_sale_at, sold90d: Number(r.sold_90d),
      lastInAt: r.last_in_at, oldestUnitAt: r.oldest_unit_at }))
  }
  async serviceReport(from: Date, to: Date): Promise<ServiceReport> {
    const r = unwrap(await this.sb.rpc('service_report', { p_from: from.toISOString(), p_to: to.toISOString() })) as Row
    return { opened: Number(r.opened), openedUnderWarranty: Number(r.opened_under_warranty), returned: Number(r.returned), rejected: Number(r.rejected),
      openNow: Number(r.open_now), readyNow: Number(r.ready_now), revenue: Number(r.revenue), avgDays: r.avg_days == null ? null : Number(r.avg_days),
      byType: r.by_type ?? {} }
  }
  async getOrgSettings(): Promise<OrgSettings> {
    const r = unwrap(await this.sb.rpc('get_org_settings')) as Row
    return { name: r.name, legalName: r.legal_name, phone: r.phone, email: r.email, address: r.address, taxId: r.tax_id, slogan: r.slogan,
      website: r.website, receiptFooter: r.receipt_footer, maxDiscountPercent: Number(r.max_discount_percent) }
  }
  async saveOrgSettings(o: OrgSettings) {
    unwrap(await this.sb.rpc('save_org_settings', { p: { name: o.name, legal_name: o.legalName, phone: o.phone, email: o.email, address: o.address,
      tax_id: o.taxId, slogan: o.slogan, website: o.website, receipt_footer: o.receiptFooter, max_discount_percent: o.maxDiscountPercent } }))
  }
  async getCompanyStamp() {
    return (unwrap(await this.sb.rpc('get_company_stamp')) as string | null) ?? null
  }
  async saveCompanyStamp(image: string | null) {
    unwrap(await this.sb.rpc('save_company_stamp', { p_image: image }))
  }
  async listWarrantyRules(): Promise<WarrantyRule[]> {
    const rows = unwrap(await this.sb.from('warranty_rules').select('*, category:categories(name)').order('name')) as Row[]
    return rows.map((r) => ({ id: r.id, name: r.name, categoryId: r.category_id, categoryName: r.category?.name ?? null, condition: r.condition,
      durationMonths: r.duration_months, warrantyType: r.warranty_type, conditionsText: r.conditions_text, isActive: r.is_active }))
  }
  async saveWarrantyRule(r: WarrantyRuleInput) {
    return unwrap(await this.sb.rpc('save_warranty_rule', { p: { id: r.id ?? null, name: r.name, category_id: r.categoryId, condition: r.condition,
      duration_months: r.durationMonths, warranty_type: r.warrantyType, conditions_text: r.conditionsText, is_active: r.isActive } })) as string
  }
  async listRolesPermissions(): Promise<{ permissions: PermissionInfo[]; roles: RoleDetail[] }> {
    const r = unwrap(await this.sb.rpc('list_roles_permissions')) as Row
    return {
      permissions: (r.permissions as Row[]).map((p) => ({ code: p.code, module: p.module, description: p.description, isSensitive: p.is_sensitive })),
      roles: (r.roles as Row[]).map((x) => ({ id: x.id, code: x.code, name: x.name, isSystem: x.is_system, members: Number(x.members), permissions: x.permissions })),
    }
  }
  async setRolePermissions(roleId: string, codes: string[]) {
    unwrap(await this.sb.rpc('set_role_permissions', { p_role_id: roleId, p_codes: codes }))
  }
  async createRole(name: string, copyFrom?: string) {
    return unwrap(await this.sb.rpc('create_role', { p_name: name, p_copy_from: copyFrom ?? null })) as string
  }
  async listAudit(opts: { limit?: number; before?: string; table?: string } = {}): Promise<AuditEntry[]> {
    const rows = unwrap(await this.sb.rpc('list_audit', { p_limit: opts.limit ?? 100, p_before: opts.before ? Number(opts.before) : null, p_table: opts.table ?? null })) as Row[]
    return rows.map((a) => ({ id: String(a.id), createdAt: a.created_at, action: a.action, tableName: a.table_name, recordId: a.record_id,
      actorName: a.actor_name, label: a.label, changes: a.changes ?? [] }))
  }
  async listSyncLog(): Promise<SyncLogEntry[]> {
    const rows = unwrap(await this.sb.rpc('list_sync_log', { p_limit: 50 })) as Row[]
    return rows.map((r) => ({ id: r.id, provider: r.provider, entity: r.entity, externalId: r.external_id, direction: r.direction, status: r.status,
      message: r.message, createdAt: r.created_at }))
  }
  async runShopifySync() {
    const { data, error } = await this.sb.functions.invoke('shopify-sync', { body: {} })
    if (error) {
      const detail = await (error as { context?: Response }).context?.json?.().catch(() => null)
      throw new Error(detail?.error ?? error.message)
    }
    if (data?.error) throw new Error(data.error)
    return { updated: Number(data?.updated ?? 0), skipped: Array.isArray(data?.missing) ? data.missing.length : 0 }
  }

  async importCatalog(rows: Record<string, string>[], dryRun: boolean): Promise<ImportCatalogReport> {
    const r = unwrap(await this.sb.rpc('import_catalog', { p_rows: rows, p_dry_run: dryRun })) as Row
    return { lines: r.lines, products: r.products, variants: r.variants, units: r.units, imeis: r.imeis, costValue: Number(r.cost_value), errors: r.errors }
  }
  async importCustomers(rows: Record<string, string>[], dryRun: boolean): Promise<ImportCustomersReport> {
    const r = unwrap(await this.sb.rpc('import_customers', { p_rows: rows, p_dry_run: dryRun })) as Row
    return { lines: r.lines, created: r.created, skipped: r.skipped, errors: r.errors }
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

  // -- Phase 4 : SAV -------------------------------------------------------
  private toTicket(r: Row): ServiceTicket {
    return { id: r.id, reference: r.reference, ticketType: r.ticket_type, status: r.status, customerId: r.customer_id,
      serialNumberId: r.serial_number_id, imei: r.imei, serialNumber: r.serial_number, deviceName: r.device_name, saleReference: r.sale_reference,
      issue: r.issue, accessories: r.accessories, deviceCondition: r.device_condition, diagnosis: r.diagnosis, workDone: r.work_done,
      underWarranty: r.under_warranty, warrantyNumber: r.warranty_number, warrantyExpiresAt: r.warranty_expires_at, warrantyNote: r.warranty_note,
      estimate: Number(r.estimate), cost: r.cost == null ? null : Number(r.cost), priceCharged: Number(r.price_charged),
      amountPaid: Number(r.amount_paid), paymentMethod: r.payment_method, contactName: r.contact_name, contactPhone: r.contact_phone,
      receivedAt: r.received_at, returnedAt: r.returned_at, updatedAt: r.updated_at, assignedToName: r.assigned_to_name, createdByName: r.created_by_name,
      variantId: r.variant_id ?? null, replacementSerialId: r.replacement_serial_id ?? null, replacementImei: r.replacement_imei ?? null, replacementName: r.replacement_name ?? null,
      exchangedAt: r.exchanged_at ?? null }
  }
  async exchangeServiceDevice(ticketId: string, replacementSerialId: string, note: string) {
    const r = unwrap(await this.sb.rpc('exchange_service_device', { p_ticket_id: ticketId, p_replacement_serial_id: replacementSerialId, p_note: note })) as Row
    return { warrantyNumber: r.warranty_number ?? null, cost: Number(r.cost) }
  }

  async listServiceTickets(): Promise<ServiceTicket[]> {
    return (unwrap(await this.sb.rpc('list_service_tickets')) as Row[]).map((r) => this.toTicket(r))
  }

  async getServiceTicket(id: string): Promise<ServiceTicketDetail> {
    const r = unwrap(await this.sb.rpc('get_service_ticket', { p_ticket_id: id })) as Row
    return { ...this.toTicket(r), events: (r.events as Row[]).map((e) => ({ status: e.status, note: e.note, createdAt: e.created_at, createdByName: e.created_by_name })) }
  }

  async createServiceTicket(i: NewServiceTicketInput) {
    const r = unwrap(await this.sb.rpc('create_service_ticket', { p: {
      ticket_type: i.ticketType, serial_number_id: i.serialNumberId ?? null, device_description: i.deviceDescription ?? null,
      customer_id: i.customerId ?? null, contact_name: i.contactName ?? null, contact_phone: i.contactPhone ?? null, issue: i.issue,
      accessories: i.accessories ?? null, device_condition: i.deviceCondition ?? null, estimate: i.estimate ?? 0,
    } })) as Row
    return { ticketId: r.ticket_id, reference: r.reference, underWarranty: r.under_warranty }
  }

  async updateServiceTicket(id: string, i: UpdateServiceTicketInput) {
    const p: Row = {}
    if (i.status !== undefined) p.status = i.status
    if (i.note !== undefined) p.note = i.note
    if (i.diagnosis !== undefined) p.diagnosis = i.diagnosis
    if (i.workDone !== undefined) p.work_done = i.workDone
    if (i.cost !== undefined) p.cost = i.cost
    if (i.priceCharged !== undefined) p.price_charged = i.priceCharged
    if (i.underWarranty !== undefined) p.under_warranty = i.underWarranty
    if (i.warrantyNote !== undefined) p.warranty_note = i.warrantyNote
    unwrap(await this.sb.rpc('update_service_ticket', { p_ticket_id: id, p }))
  }

  async deliverServiceTicket(id: string, pay: { method: PaymentMethod; accountId: string; amount: number } | null, note?: string) {
    const r = unwrap(await this.sb.rpc('deliver_service_ticket', { p_ticket_id: id, p_method: pay?.method ?? null,
      p_account_id: pay?.accountId ?? null, p_amount: pay?.amount ?? 0, p_note: note ?? null })) as Row
    return { incomeReference: r.income_reference ?? null }
  }

  async deviceHistory(serialNumberId: string): Promise<DeviceHistory> {
    const r = unwrap(await this.sb.rpc('device_history', { p_serial_id: serialNumberId })) as Row
    return { serialNumberId: r.serial_number_id, imei1: r.imei1, imei2: r.imei2, serialNumber: r.serial_number, status: r.status,
      condition: r.condition, receivedAt: r.received_at, productName: r.product_name, storage: r.storage, color: r.color,
      supplierName: r.supplier_name,
      events: (r.events as Row[]).map((e) => ({ at: e.at, kind: e.kind, type: e.type, reference: e.reference, detail: e.detail,
        customerName: e.customer_name ?? null, by: e.by ?? null, ticketId: e.ticket_id ?? null })) }
  }

  // -- Phase 5 : commandes ---------------------------------------------------
  private toOrder(r: Row): OrderSummary {
    return { id: r.id, reference: r.reference, channel: r.channel, externalId: r.external_id, status: r.status, customerId: r.customer_id,
      contactName: r.contact_name ?? '', contactPhone: r.contact_phone, subtotal: Number(r.subtotal), deliveryFee: Number(r.delivery_fee),
      total: Number(r.total), deliveryAddress: r.delivery_address, deliveryCommune: r.delivery_commune, notes: r.notes, paidOnline: r.paid_online,
      createdAt: r.created_at, deliveredAt: r.delivered_at, cancelReason: r.cancel_reason, itemsCount: Number(r.items_count),
      unmatched: Number(r.unmatched), saleId: r.sale_id, saleReference: r.sale_reference, courierName: r.courier_name, createdByName: r.created_by_name }
  }

  async listOrders(): Promise<OrderSummary[]> {
    return (unwrap(await this.sb.rpc('list_orders')) as Row[]).map((r) => this.toOrder(r))
  }

  async getOrder(id: string): Promise<OrderDetail> {
    const r = unwrap(await this.sb.rpc('get_order', { p_order_id: id })) as Row
    return { ...this.toOrder(r),
      items: (r.items as Row[]).map((i) => ({ id: i.id, variantId: i.variant_id, description: i.description, quantity: i.quantity,
        unitPrice: Number(i.unit_price), sku: i.sku, serialNumberId: i.serial_number_id, imei: i.imei, isSerialized: !!i.is_serialized })),
      history: (r.history as Row[]).map((h) => ({ fromStatus: h.from_status, toStatus: h.to_status, note: h.note, changedAt: h.changed_at, changedByName: h.changed_by_name })),
      deliveries: (r.deliveries as Row[]).map((d) => ({ courierName: d.courier_name, courierPhone: d.courier_phone, status: d.status, fee: Number(d.fee),
        cashCollected: Number(d.cash_collected), scheduledAt: d.scheduled_at, deliveredAt: d.delivered_at, notes: d.notes })) }
  }

  async createOrder(i: NewOrderInput) {
    const r = unwrap(await this.sb.rpc('create_order', { p: {
      channel: i.channel, customer_id: i.customerId ?? null, contact_name: i.contactName ?? null, contact_phone: i.contactPhone ?? null,
      delivery_fee: i.deliveryFee, delivery_address: i.deliveryAddress ?? null, delivery_commune: i.deliveryCommune ?? null, notes: i.notes ?? null,
      items: i.items.map((l) => ({ variant_id: l.variantId, quantity: l.quantity, unit_price: l.unitPrice ?? null })),
    } })) as Row
    return { orderId: r.order_id, reference: r.reference }
  }

  async matchOrderItem(itemId: string, variantId: string) {
    unwrap(await this.sb.rpc('match_order_item', { p_item_id: itemId, p_variant_id: variantId }))
  }

  async confirmOrder(id: string, serials: Record<string, string>, note?: string) {
    unwrap(await this.sb.rpc('confirm_order', { p_order_id: id, p_serials: serials, p_note: note ?? null }))
  }

  async updateOrderStatus(id: string, i: { status: OrderStatus; note?: string; courierName?: string; courierPhone?: string }) {
    unwrap(await this.sb.rpc('update_order_status', { p_order_id: id, p: { status: i.status, note: i.note ?? null,
      courier_name: i.courierName ?? null, courier_phone: i.courierPhone ?? null } }))
  }

  async deliverOrder(id: string, payments: SalePaymentInput[], note?: string) {
    const r = unwrap(await this.sb.rpc('deliver_order', { p_order_id: id, p_note: note ?? null,
      p_payments: payments.map((p) => ({ method: p.method, account_id: p.accountId, amount: p.amount, external_reference: p.externalReference ?? null })) })) as Row
    return { saleId: r.sale_id, reference: r.reference }
  }

  async cancelOrder(id: string, reason: string) {
    unwrap(await this.sb.rpc('cancel_order', { p_order_id: id, p_reason: reason }))
  }
}
