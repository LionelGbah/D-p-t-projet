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
  createdAt: string
}

export interface CustomerStats { purchases: number; totalSpent: number; balanceDue: number; lastPurchaseAt: string | null }

export interface FinancialAccount { id: string; name: string; accountType: string; balance: number | null }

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
