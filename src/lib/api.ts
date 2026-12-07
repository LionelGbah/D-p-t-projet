import type {
  Category, CreateSaleInput, CreateSaleResult, Customer, CustomerStats, DashboardSummary, DeviceSearchResult,
  FinancialAccount, NewProductInput, PaymentMethod, RoleCode, SaleDetail, SaleSummary, Serial, SerialInput, Session,
  StockMovement, VariantStock,
} from './types'

/**
 * Contrat unique d'accès aux données.
 * - SupabaseApi : production (RPC + RLS, règles métier exécutées en base).
 * - DemoApi     : prototype autonome dans le navigateur (mêmes règles, données locales).
 */
export interface Api {
  readonly mode: 'demo' | 'supabase'
  signIn(email: string, password: string): Promise<Session>
  demoSignIn?(role: RoleCode): Promise<Session>
  restoreSession(): Promise<Session | null>
  signOut(): Promise<void>

  listCategories(): Promise<Category[]>
  listVariants(): Promise<VariantStock[]>
  listSerials(variantId: string, onlyAvailable?: boolean): Promise<Serial[]>
  createProduct(input: NewProductInput): Promise<string>
  updateVariantPrice(variantId: string, salePrice: number, promoPrice: number | null): Promise<void>

  stockEntry(variantId: string, quantity: number, unitCost: number, reason: string, serials: SerialInput[]): Promise<string>
  adjustStock(variantId: string, delta: number, reason: string, type: 'adjustment' | 'damaged', serialId?: string): Promise<string>
  listMovements(variantId?: string): Promise<StockMovement[]>

  listCustomers(): Promise<(Customer & CustomerStats)[]>
  createCustomer(c: Omit<Customer, 'id' | 'createdAt'>): Promise<Customer>
  listAccounts(): Promise<FinancialAccount[]>

  createSale(input: CreateSaleInput): Promise<CreateSaleResult>
  listSales(): Promise<SaleSummary[]>
  getSale(id: string): Promise<SaleDetail>
  cancelSale(id: string, reason: string): Promise<void>
  addSalePayment(saleId: string, method: PaymentMethod, accountId: string, amount: number): Promise<void>

  dashboard(from: Date, to: Date): Promise<DashboardSummary>
  searchDevice(q: string): Promise<DeviceSearchResult[]>
}

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

let instance: Api | null = null
export async function getApi(): Promise<Api> {
  if (instance) return instance
  if (url && key) {
    const { SupabaseApi } = await import('./supabase-api')
    instance = new SupabaseApi(url, key)
  } else {
    const { DemoApi } = await import('./demo-api')
    instance = new DemoApi()
  }
  return instance
}
