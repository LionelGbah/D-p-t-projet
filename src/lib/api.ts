import type {
  Category, CreateSaleInput, CreateSaleResult, Customer, CustomerStats, DashboardSummary, DeviceSearchResult,
  CustomerDetail, Employee, FinancialAccount, InviteEmployeeInput, Role, NewProductInput, NewPurchaseInput, PaymentMethod, PurchaseDetail, PurchaseSummary,
  ReceptionLine, RoleCode, SaleDetail, SaleSummary, Serial, SerialInput, Session, StockMovement, Supplier, SupplierWithStats,
  VariantStock, AccountTransaction, BirthdayCandidate, CrmSettings, Expense, ExpenseCategory, FinanceReport, Followup,
  FollowupChannel, FollowupKind, NewExpenseInput, Receivable, AccountType, NewProformaInput, Proforma,
  DeviceHistory, NewServiceTicketInput, NewOrderInput, OrderDetail, OrderStatus, OrderSummary, SalePaymentInput, ServiceTicket, ServiceTicketDetail, UpdateServiceTicketInput,
  AuditEntry, EmployeeUpdate, OrgSettings, PermissionInfo, RoleDetail, SalesReport, SalesTargetInput, ServiceReport, StockReportRow, SyncLogEntry,
  TeamMemberPerf, WarrantyRule, WarrantyRuleInput, ImportCatalogReport, ImportCustomersReport,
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
  /** Lien d'invitation ou de réinitialisation ouvert : l'utilisateur doit choisir son mot de passe */
  pendingPasswordSetup?(): 'invite' | 'recovery' | null
  /** Erreur portée par un lien d'e-mail (lien expiré, déjà utilisé…) */
  authLinkError?(): string | null
  setPassword?(password: string): Promise<void>
  requestPasswordReset?(email: string): Promise<void>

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

  getCustomer(id: string): Promise<CustomerDetail>

  // Phase 2 — achats & fournisseurs
  listSuppliers(): Promise<SupplierWithStats[]>
  saveSupplier(s: Omit<Supplier, 'id'> & { id?: string }): Promise<Supplier>
  listPurchases(): Promise<PurchaseSummary[]>
  getPurchase(id: string): Promise<PurchaseDetail>
  createPurchase(input: NewPurchaseInput): Promise<{ purchaseId: string; reference: string }>
  receivePurchase(purchaseId: string, lines: ReceptionLine[]): Promise<void>
  paySupplier(purchaseId: string, method: PaymentMethod, accountId: string, amount: number, externalReference?: string): Promise<void>
  cancelPurchase(purchaseId: string, reason: string): Promise<void>

  // Équipe : comptes employés (création via l'Edge Function invite-employee)
  listEmployees(): Promise<Employee[]>
  listRoles(): Promise<Role[]>
  inviteEmployee(input: InviteEmployeeInput): Promise<void>
  setEmployeeActive(employeeId: string, active: boolean): Promise<void>

  // Phase 3 — finances
  financeReport(from: Date, to: Date): Promise<FinanceReport>
  listExpenseCategories(): Promise<ExpenseCategory[]>
  listExpenses(from: string, to: string): Promise<Expense[]>
  recordExpense(input: NewExpenseInput): Promise<string>
  cancelExpense(id: string, reason: string): Promise<void>
  /** Lien temporaire vers le justificatif d'une dépense */
  receiptUrl(path: string): Promise<string>
  listAccountsAll(): Promise<FinancialAccount[]>
  listAccountTransactions(accountId?: string): Promise<AccountTransaction[]>
  transferFunds(fromId: string, toId: string, amount: number, note: string): Promise<string>
  recordOtherIncome(label: string, amount: number, accountId: string, receivedAt: string): Promise<string>
  adjustAccountBalance(accountId: string, counted: number, reason: string): Promise<number>
  createAccount(name: string, type: AccountType, openingBalance: number): Promise<void>
  setAccountActive(id: string, active: boolean): Promise<void>
  listReceivables(): Promise<Receivable[]>

  // Phase 3 — CRM
  upcomingBirthdays(days: number): Promise<BirthdayCandidate[]>
  listFollowups(customerId?: string, from?: Date): Promise<Followup[]>
  logFollowup(customerId: string, kind: FollowupKind, channel: FollowupChannel, offer: string | null, message: string | null): Promise<void>
  setMarketingConsent(customerId: string, optIn: boolean): Promise<void>
  getCrmSettings(): Promise<CrmSettings>
  saveCrmSettings(s: CrmSettings): Promise<void>

  // Factures pro forma
  listProformas(): Promise<Proforma[]>
  createProforma(input: NewProformaInput): Promise<{ proformaId: string; reference: string }>

  // Phase 4 — SAV et historique des appareils
  listServiceTickets(): Promise<ServiceTicket[]>
  getServiceTicket(id: string): Promise<ServiceTicketDetail>
  createServiceTicket(input: NewServiceTicketInput): Promise<{ ticketId: string; reference: string; underWarranty: boolean }>
  updateServiceTicket(id: string, input: UpdateServiceTicketInput): Promise<void>
  /** Restitue l'appareil ; encaisse le montant facturé s'il y en a un */
  /** Échange sous garantie : remplace l'appareil déposé par un appareil du stock (autorisation service.exchange) */
  exchangeServiceDevice(ticketId: string, replacementSerialId: string, note: string): Promise<{ warrantyNumber: string | null; cost: number }>
  deliverServiceTicket(id: string, payment: { method: PaymentMethod; accountId: string; amount: number } | null, note?: string): Promise<{ incomeReference: string | null }>
  deviceHistory(serialNumberId: string): Promise<DeviceHistory>

  // Phase 5 — commandes multicanales et livraisons
  listOrders(): Promise<OrderSummary[]>
  getOrder(id: string): Promise<OrderDetail>
  createOrder(input: NewOrderInput): Promise<{ orderId: string; reference: string }>
  matchOrderItem(itemId: string, variantId: string): Promise<void>
  /** Réserve le stock ; serials : ligne → IMEI choisi */
  confirmOrder(id: string, serials: Record<string, string>, note?: string): Promise<void>
  updateOrderStatus(id: string, input: { status: OrderStatus; note?: string; courierName?: string; courierPhone?: string }): Promise<void>
  /** La commande devient une vente (stock, garanties, encaissement) */
  deliverOrder(id: string, payments: SalePaymentInput[], note?: string): Promise<{ saleId: string; reference: string }>
  cancelOrder(id: string, reason: string): Promise<void>

  // Phase 6 — équipe, rapports, paramètres
  updateEmployee(id: string, u: EmployeeUpdate): Promise<void>
  teamPerformance(from: Date, to: Date): Promise<TeamMemberPerf[]>
  saveSalesTarget(i: SalesTargetInput): Promise<void>
  salesReport(from: Date, to: Date): Promise<SalesReport>
  stockReport(): Promise<StockReportRow[]>
  serviceReport(from: Date, to: Date): Promise<ServiceReport>
  getOrgSettings(): Promise<OrgSettings>
  saveOrgSettings(s: OrgSettings): Promise<void>
  /** Cachet et signature (URL de données PNG/JPEG/WebP), null si absent */
  getCompanyStamp(): Promise<string | null>
  saveCompanyStamp(image: string | null): Promise<void>
  listWarrantyRules(): Promise<WarrantyRule[]>
  saveWarrantyRule(r: WarrantyRuleInput): Promise<string>
  listRolesPermissions(): Promise<{ permissions: PermissionInfo[]; roles: RoleDetail[] }>
  setRolePermissions(roleId: string, codes: string[]): Promise<void>
  createRole(name: string, copyFrom?: string): Promise<string>
  listAudit(opts?: { limit?: number; before?: string; table?: string }): Promise<AuditEntry[]>
  listSyncLog(): Promise<SyncLogEntry[]>
  runShopifySync(): Promise<{ updated: number; skipped: number }>

  // Phase d'essai — reprise des données (vérification puis import tout ou rien)
  importCatalog(rows: Record<string, string>[], dryRun: boolean): Promise<ImportCatalogReport>
  importCustomers(rows: Record<string, string>[], dryRun: boolean): Promise<ImportCustomersReport>

  dashboard(from: Date, to: Date): Promise<DashboardSummary>
  searchDevice(q: string): Promise<DeviceSearchResult[]>
}

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

// Une seule instance, même si getApi est appelé deux fois en parallèle (React StrictMode) :
// deux clients Supabase se disputeraient la session et le lien reçu par e-mail.
let instance: Promise<Api> | null = null
export function getApi(): Promise<Api> {
  instance ??= (async () => {
    if (url && key) {
      const { SupabaseApi } = await import('./supabase-api')
      return new SupabaseApi(url, key)
    }
    const { DemoApi } = await import('./demo-api')
    return new DemoApi()
  })()
  return instance
}
