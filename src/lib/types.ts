// Types partagés — miroir du schéma Supabase (supabase/migrations).

export type RoleCode = 'admin' | 'sales_lead' | 'stock_keeper' | 'cashier' | 'accountant'
export type Condition = 'new' | 'like_new' | 'used'
export type SerialStatus = 'available' | 'reserved' | 'sold' | 'returned' | 'in_service' | 'damaged'
export type PaymentMethod = 'cash' | 'orange_money' | 'mtn_momo' | 'wave' | 'bank_transfer' | 'card' | 'other'
export type SalesChannel = 'store' | 'website' | 'whatsapp' | 'phone' | 'social' | 'other'
export type MovementType =
  | 'opening' | 'purchase_in' | 'manual_in' | 'sale_out' | 'sale_cancel_in' | 'customer_return_in'
  | 'supplier_return_out' | 'transfer_out' | 'transfer_in' | 'adjustment_in' | 'adjustment_out'
  | 'inventory_gain' | 'inventory_loss' | 'damaged_out'

export interface Session {
  userId: string
  fullName: string
  role: RoleCode
  roleName: string
  permissions: string[]
  storeName: string
}

export interface Category { id: string; name: string; slug: string; isSerializedDefault: boolean }

export interface VariantStock {
  variantId: string
  productId: string
  productName: string
  brand: string | null
  categoryId: string
  categoryName: string
  sku: string
  barcode: string | null
  storage: string | null
  color: string | null
  condition: Condition
  salePrice: number
  promoPrice: number | null
  costPrice: number | null      // null si l'utilisateur n'a pas products.cost.view
  alertThreshold: number
  isSerialized: boolean
  onHand: number
  reserved: number
  available: number
  stockValue: number | null
  stockStatus: 'ok' | 'low' | 'out'
}

export interface Serial {
  id: string
  variantId: string
  imei1: string | null
  imei2: string | null
  serialNumber: string | null
  condition: Condition
  status: SerialStatus
  receivedAt: string
}

export interface NewProductInput {
  name: string
  brand: string
  categoryId: string
  description?: string
  isSerialized: boolean
  sku: string
  barcode?: string
  storage?: string
  color?: string
  condition: Condition
  salePrice: number
  promoPrice?: number | null
  alertThreshold: number
  warrantyMonths?: number | null
}

export interface SerialInput { imei1?: string; imei2?: string; serialNumber?: string; unitCost?: number }

export interface StockMovement {
  id: string
  occurredAt: string
  variantId: string
  productLabel: string
  movementType: MovementType
  quantity: number
  reason: string | null
  reference: string | null
  imei: string | null
  userName: string | null
}

export interface Customer {
  id: string
  firstName: string | null
  lastName: string
  phone: string
  email: string | null
  commune: string | null
  birthDate: string | null
  notes: string | null
  /** Accord du client pour recevoir des offres (WhatsApp, SMS) */
  marketingOptIn: boolean
  createdAt: string
}

export interface CustomerStats { purchases: number; totalSpent: number; balanceDue: number; lastPurchaseAt: string | null }

export interface FinancialAccount { id: string; name: string; accountType: string; balance: number | null; isActive?: boolean }

export interface CartLine {
  variantId: string
  serialNumberId?: string
  quantity: number
  unitPrice: number
  discount: number
}

export interface SalePaymentInput { method: PaymentMethod; accountId: string; amount: number; externalReference?: string }

export interface CreateSaleInput {
  customerId?: string | null
  channel: SalesChannel
  withDelivery?: boolean
  deliveryFee?: number
  dueDate?: string | null
  notes?: string
  items: CartLine[]
  payments: SalePaymentInput[]
}

export interface CreateSaleResult { saleId: string; reference: string; total: number; amountPaid: number; balanceDue: number }

export interface SaleSummary {
  id: string
  reference: string
  soldAt: string
  customerName: string | null
  customerPhone: string | null
  channel: SalesChannel
  status: 'confirmed' | 'cancelled'
  total: number
  amountPaid: number
  balanceDue: number
  sellerName: string | null
}

export interface SaleDetail extends SaleSummary {
  subtotal: number
  discountTotal: number
  deliveryFee: number
  cancellationReason: string | null
  items: { description: string; quantity: number; unitPrice: number; discount: number; lineTotal: number; imei: string | null }[]
  payments: { method: PaymentMethod; amount: number; paidAt: string; accountName: string }[]
  warranties: { number: string; description: string; imei: string | null; expiresAt: string; type: string; conditions: string | null; status: string }[]
}

export interface DashboardSummary {
  revenue: number
  salesCount: number
  grossMargin: number | null
  cogs: number | null
  collected: number | null
  expenses: number | null
  stockValue: number | null
  availableProducts: number
  lowStock: number
  outOfStock: number
  receivables: number | null
  payables: number | null
  cashAvailable: number | null
  byCategory: { category: string; revenue: number; units: number }[]
  byPaymentMethod: { method: PaymentMethod; amount: number }[]
  daily: { day: string; revenue: number; margin: number | null; sales: number }[]
}

export interface DeviceSearchResult {
  serialNumberId: string
  imei1: string | null
  imei2: string | null
  serialNumber: string | null
  status: SerialStatus
  productName: string
  storage: string | null
  color: string | null
  customerName: string | null
  customerPhone: string | null
  saleReference: string | null
  soldAt: string | null
  warrantyNumber: string | null
  warrantyExpiresAt: string | null
  warrantyStatus: string | null
}

// ---------------------------------------------------------------------------
// Phase 2 — Achats & fournisseurs, fiche client
// ---------------------------------------------------------------------------
export type PurchaseStatus = 'draft' | 'ordered' | 'partially_received' | 'received' | 'cancelled'

export interface Supplier {
  id: string
  name: string
  contactName: string | null
  phone: string | null
  email: string | null
  address: string | null
  country: string | null
  notes: string | null
}
export interface SupplierWithStats extends Supplier { purchasesCount: number; totalPurchased: number; balanceDue: number; lastPurchaseAt: string | null }

export interface PurchaseSummary {
  id: string
  reference: string
  supplierId: string
  supplierName: string
  status: PurchaseStatus
  orderedAt: string | null
  expectedAt: string | null
  supplierInvoiceRef: string | null
  total: number
  amountPaid: number
  balanceDue: number
}

export interface PurchaseItem {
  id: string
  variantId: string
  label: string
  sku: string
  isSerialized: boolean
  qtyOrdered: number
  qtyReceived: number
  unitCost: number
  landedUnitCost: number | null
}

export interface PurchaseDetail extends PurchaseSummary {
  subtotal: number
  shippingFees: number
  otherFees: number
  notes: string | null
  items: PurchaseItem[]
  payments: { method: PaymentMethod; amount: number; paidAt: string; accountName: string }[]
}

export interface NewPurchaseInput {
  supplierId: string
  orderedAt?: string
  expectedAt?: string
  supplierInvoiceRef?: string
  shippingFees: number
  otherFees: number
  notes?: string
  items: { variantId: string; quantity: number; unitCost: number }[]
}

export interface ReceptionLine { purchaseItemId: string; quantity: number; serials: SerialInput[] }

export interface CustomerDetail extends Customer, CustomerStats {
  followups: Followup[]
  sales: SaleSummary[]
  warranties: { number: string; description: string; imei: string | null; expiresAt: string; status: string }[]
}

export interface Employee {
  id: string
  profileId: string | null
  fullName: string
  phone: string | null
  jobTitle: string
  hiredAt: string | null
  status: 'active' | 'suspended' | 'left'
  roleName: string | null
  commissionRate: number
}
export interface Role { id: string; code: RoleCode | string; name: string }
export interface InviteEmployeeInput { email: string; fullName: string; phone?: string; jobTitle: string; roleId: string; hiredAt?: string; commissionRate: number }

// ---------------------------------------------------------------------------
// Phase 3 — Finances
// ---------------------------------------------------------------------------
export type AccountType = 'cash' | 'orange_money' | 'mtn_momo' | 'wave' | 'bank' | 'other'
export type AccountTxKind =
  | 'opening' | 'sale_receipt' | 'sale_refund' | 'purchase_payment' | 'supplier_refund' | 'expense' | 'expense_reversal'
  | 'transfer_in' | 'transfer_out' | 'other_income' | 'adjustment'

export interface FinanceReport {
  revenue: number
  salesCount: number
  deliveryFees: number
  cogs: number
  grossMargin: number
  operatingExpenses: number
  supplyExpenses: number
  otherIncome: number
  /** Appareils donnés en échange sous garantie, au coût */
  warrantyExchangeCost: number
  operatingResult: number
  netResult: number
  collected: number
  disbursed: number
  cashAvailable: number
  stockValue: number
  receivables: number
  receivablesOverdue: number
  payables: number
  expensesByCategory: { category: string; isCogs: boolean; amount: number }[]
  receivablesAging: { bucket: '0-30' | '31-60' | '61-90' | '90+'; amount: number; count: number }[]
  trend: { month: string; revenue: number; grossMargin: number; operatingExpenses: number }[]
}

export interface ExpenseCategory { id: string; name: string; isCogs: boolean }

export interface Expense {
  id: string
  reference: string
  date: string
  categoryId: string
  categoryName: string
  isCogs: boolean
  description: string
  amount: number
  method: PaymentMethod
  accountName: string
  receiptPath: string | null
  status: 'recorded' | 'cancelled'
  cancellationReason: string | null
}

export interface NewExpenseInput {
  categoryId: string
  description: string
  amount: number
  date: string
  method: PaymentMethod
  accountId: string
  receipt?: File | null
}

export interface AccountTransaction {
  id: string
  accountId: string
  accountName: string
  kind: AccountTxKind
  amount: number
  occurredAt: string
  description: string | null
  reference: string | null
}

export interface Receivable {
  saleId: string
  reference: string
  soldAt: string
  dueDate: string
  dueDateSet: boolean
  total: number
  amountPaid: number
  balanceDue: number
  daysOld: number
  overdue: boolean
  customerId: string | null
  customerName: string | null
  customerPhone: string | null
  lastReminderAt: string | null
}

// ---------------------------------------------------------------------------
// Phase 3 — CRM : anniversaires et relances
// ---------------------------------------------------------------------------
export type FollowupKind = 'birthday' | 'offer' | 'debt' | 'after_sale' | 'other'
export type FollowupChannel = 'whatsapp' | 'sms' | 'call' | 'in_store' | 'email'

export interface BirthdayCandidate {
  customerId: string
  firstName: string | null
  lastName: string
  phone: string
  commune: string | null
  birthDate: string
  marketingOptIn: boolean
  notes: string | null
  nextBirthday: string
  daysUntil: number
  turning: number
  purchases: number
  totalSpent: number
  balanceDue: number
  lastPurchaseAt: string | null
  devices: { label: string; soldAt: string; brand: string | null; category: string }[]
  nextWarrantyExpiry: string | null
  lastBirthdayFollowup: string | null
}

export interface Followup {
  id: string
  customerId: string
  customerName: string
  kind: FollowupKind
  channel: FollowupChannel
  offer: string | null
  message: string | null
  createdAt: string
  createdByName: string | null
  converted: boolean
  convertedAmount: number
}

export interface CrmSettings { birthdayOffer: string; birthdayMessage: string }

// -- Factures pro forma -----------------------------------------------------
export type RecipientTitle = 'MONSIEUR' | 'MADAME' | 'ENTREPRISE'
export interface ProformaLine { variantId: string | null; description: string; quantity: number; unitPrice: number; lineTotal: number; warranty: string | null }
export interface Proforma {
  id: string
  reference: string
  customerId: string | null
  recipientTitle: RecipientTitle
  recipientName: string
  recipientPhone: string | null
  validDays: number
  items: ProformaLine[]
  total: number
  notes: string | null
  createdAt: string
  expiresAt: string
  createdByName: string | null
}
export interface NewProformaInput {
  customerId?: string | null
  recipientTitle: RecipientTitle
  recipientName: string
  recipientPhone?: string | null
  validDays: number
  notes?: string | null
  items: { variantId?: string | null; description?: string; quantity: number; unitPrice?: number | null; warranty?: string | null }[]
}

// ---------------------------------------------------------------------------
// Phase 4 — IDEBA CARE : SAV et historique des appareils
// ---------------------------------------------------------------------------
export type TicketType = 'repair' | 'return' | 'complaint' | 'exchange'
export type TicketStatus = 'received' | 'diagnosing' | 'waiting_parts' | 'in_repair' | 'ready' | 'returned' | 'rejected' | 'closed'
export interface ServiceTicket {
  id: string
  reference: string
  ticketType: TicketType
  status: TicketStatus
  customerId: string | null
  serialNumberId: string | null
  imei: string | null
  serialNumber: string | null
  deviceName: string
  saleReference: string | null
  issue: string
  accessories: string | null
  deviceCondition: string | null
  diagnosis: string | null
  workDone: string | null
  underWarranty: boolean
  warrantyNumber: string | null
  warrantyExpiresAt: string | null
  warrantyNote: string | null
  estimate: number
  /** Coût des pièces / sous-traitance (masqué sans droit SAV ou finance) */
  cost: number | null
  priceCharged: number
  amountPaid: number
  paymentMethod: PaymentMethod | null
  contactName: string
  contactPhone: string
  receivedAt: string
  returnedAt: string | null
  updatedAt: string
  assignedToName: string | null
  createdByName: string | null
  /** Échange sous garantie : appareil remis au client à la place de l'appareil déposé */
  /** Variante de l'appareil déposé (pour proposer un remplacement identique) */
  variantId: string | null
  replacementSerialId: string | null
  replacementImei: string | null
  replacementName: string | null
  exchangedAt: string | null
}
export interface ServiceTicketEvent { status: TicketStatus; note: string | null; createdAt: string; createdByName: string | null }
export interface ServiceTicketDetail extends ServiceTicket { events: ServiceTicketEvent[] }
export interface NewServiceTicketInput {
  ticketType: TicketType
  serialNumberId?: string | null
  deviceDescription?: string | null
  customerId?: string | null
  contactName?: string | null
  contactPhone?: string | null
  issue: string
  accessories?: string | null
  deviceCondition?: string | null
  estimate?: number
}
export interface UpdateServiceTicketInput {
  status?: TicketStatus
  note?: string
  diagnosis?: string
  workDone?: string
  cost?: number
  priceCharged?: number
  underWarranty?: boolean
  warrantyNote?: string
}
export interface DeviceEvent {
  at: string
  kind: 'stock' | 'warranty' | 'service'
  type: string
  reference: string | null
  detail: string | null
  customerName?: string | null
  by?: string | null
  ticketId?: string | null
}
export interface DeviceHistory {
  serialNumberId: string
  imei1: string | null
  imei2: string | null
  serialNumber: string | null
  status: SerialStatus
  condition: Condition
  receivedAt: string
  productName: string
  storage: string | null
  color: string | null
  supplierName: string | null
  events: DeviceEvent[]
}

// ---------------------------------------------------------------------------
// Phase 5 — IDEBA CONNECT : commandes multicanales et livraisons
// ---------------------------------------------------------------------------
export type OrderStatus = 'new' | 'confirmed' | 'preparing' | 'out_for_delivery' | 'delivered' | 'cancelled'
export interface OrderSummary {
  id: string
  reference: string
  channel: SalesChannel
  externalId: string | null
  status: OrderStatus
  customerId: string | null
  contactName: string
  contactPhone: string | null
  subtotal: number
  deliveryFee: number
  total: number
  deliveryAddress: string | null
  deliveryCommune: string | null
  notes: string | null
  paidOnline: boolean
  createdAt: string
  deliveredAt: string | null
  cancelReason: string | null
  itemsCount: number
  unmatched: number
  saleId: string | null
  saleReference: string | null
  courierName: string | null
  createdByName: string | null
}
export interface OrderItem { id: string; variantId: string | null; description: string; quantity: number; unitPrice: number; sku: string | null; serialNumberId: string | null; imei: string | null; isSerialized: boolean }
export interface OrderHistory { fromStatus: OrderStatus | null; toStatus: OrderStatus; note: string | null; changedAt: string; changedByName: string | null }
export interface Delivery { courierName: string | null; courierPhone: string | null; status: string; fee: number; cashCollected: number; scheduledAt: string | null; deliveredAt: string | null; notes: string | null }
export interface OrderDetail extends OrderSummary { items: OrderItem[]; history: OrderHistory[]; deliveries: Delivery[] }
export interface NewOrderInput {
  channel: SalesChannel
  customerId?: string | null
  contactName?: string | null
  contactPhone?: string | null
  items: { variantId: string; quantity: number; unitPrice?: number }[]
  deliveryFee: number
  deliveryAddress?: string | null
  deliveryCommune?: string | null
  notes?: string | null
}
export interface SyncLogEntry { id: number; provider: string; entity: string; externalId: string | null; direction: string; status: string; message: string | null; createdAt: string }

// ---------------------------------------------------------------------------
// Phase 6 — équipe, rapports, paramètres
// ---------------------------------------------------------------------------
export interface TeamMemberPerf {
  employeeId: string; fullName: string; jobTitle: string; status: string; commissionRate: number
  salesCount: number; units: number; revenue: number; margin: number | null; commission: number | null
  revenueTarget: number | null; unitsTarget: number | null; marginTarget: number | null
}
export interface SalesTargetInput { employeeId: string; month: string; revenueTarget: number | null; unitsTarget: number | null; marginTarget: number | null }
export interface EmployeeUpdate { jobTitle?: string; phone?: string; commissionRate?: number; roleId?: string }

export interface ReportRow { label: string; units?: number; salesCount?: number; revenue: number; margin: number | null }
export interface SalesReport {
  totals: { salesCount: number; revenue: number; deliveryFees: number; discounts: number; collected: number; units: number; margin: number | null; cancelledCount: number }
  byDay: { day: string; salesCount: number; revenue: number; margin: number | null }[]
  byProduct: (ReportRow & { variantId: string; brand: string | null; categoryName: string })[]
  byCategory: ReportRow[]
  bySeller: ReportRow[]
  byChannel: (ReportRow & { channel: SalesChannel })[]
}
export interface StockReportRow {
  variantId: string; sku: string; label: string; brand: string | null; categoryName: string; condition: Condition; isSerialized: boolean
  onHand: number; reserved: number; retailValue: number; costValue: number | null
  lastSaleAt: string | null; sold90d: number; lastInAt: string | null; oldestUnitAt: string | null
}
export interface ServiceReport {
  opened: number; openedUnderWarranty: number; returned: number; rejected: number; openNow: number; readyNow: number
  revenue: number; avgDays: number | null; byType: Record<string, number>
}

export interface OrgSettings {
  name: string; legalName: string | null; phone: string | null; email: string | null; address: string | null; taxId: string | null
  slogan: string | null; website: string | null; receiptFooter: string | null; maxDiscountPercent: number
}
export interface WarrantyRule {
  id: string; name: string; categoryId: string | null; categoryName: string | null; condition: Condition | null
  durationMonths: number; warrantyType: 'shop' | 'manufacturer+shop' | 'none' | string; conditionsText: string | null; isActive: boolean
}
export type WarrantyRuleInput = Omit<WarrantyRule, 'id' | 'categoryName'> & { id?: string }
export interface PermissionInfo { code: string; module: string; description: string; isSensitive: boolean }
export interface RoleDetail { id: string; code: string; name: string; isSystem: boolean; members: number; permissions: string[] }
export interface AuditEntry {
  id: string; createdAt: string; action: string; tableName: string | null; recordId: string | null; actorName: string | null; label: string | null
  changes: { field: string; old: unknown; new: unknown }[]
}

// ---------------------------------------------------------------------------
// Phase d'essai — imports
// ---------------------------------------------------------------------------
export interface ImportError { line: number; message: string }
export interface ImportCatalogReport { lines: number; products: number; variants: number; units: number; imeis: number; costValue: number; errors: ImportError[] }
export interface ImportCustomersReport { lines: number; created: number; skipped: number; errors: ImportError[] }
