import type { RoleCode } from './types'

/** Miroir des rôles par défaut créés par bootstrap_organization (migration 0007). */
export const ALL_PERMISSIONS = [
  'dashboard.view', 'products.view', 'products.manage', 'products.cost.view', 'products.import',
  'stock.view', 'stock.entry', 'stock.adjust', 'stock.reserve', 'stock.inventory', 'stock.transfer',
  'suppliers.view', 'suppliers.manage', 'purchases.view', 'purchases.manage', 'purchases.receive', 'purchases.pay',
  'sales.view', 'sales.create', 'sales.credit', 'sales.discount.override', 'sales.cancel', 'payments.collect',
  'customers.view', 'customers.manage', 'customers.export', 'warranties.view', 'service.view', 'service.manage',
  'orders.view', 'orders.manage', 'finance.view', 'finance.expenses.create', 'finance.expenses.cancel',
  'finance.treasury.manage', 'employees.view', 'employees.manage', 'reports.sales', 'reports.finance',
  'reports.export', 'settings.manage', 'settings.roles', 'settings.warranties', 'audit.view',
] as const

export const ROLES: Record<RoleCode, { name: string; permissions: string[] }> = {
  admin: { name: 'Administrateur / Directeur', permissions: [...ALL_PERMISSIONS] },
  sales_lead: {
    name: 'Responsable commercial',
    permissions: ['dashboard.view', 'products.view', 'products.manage', 'stock.view', 'stock.reserve', 'sales.view', 'sales.create',
      'sales.credit', 'sales.discount.override', 'payments.collect', 'customers.view', 'customers.manage', 'warranties.view',
      'service.view', 'service.manage', 'orders.view', 'orders.manage', 'reports.sales', 'reports.export'],
  },
  stock_keeper: {
    name: 'Gestionnaire de stock',
    permissions: ['dashboard.view', 'products.view', 'products.manage', 'products.import', 'products.cost.view', 'stock.view',
      'stock.entry', 'stock.adjust', 'stock.reserve', 'stock.inventory', 'stock.transfer', 'suppliers.view', 'purchases.view',
      'purchases.receive'],
  },
  cashier: {
    name: 'Caissier / Vendeur',
    permissions: ['dashboard.view', 'products.view', 'sales.view', 'sales.create', 'payments.collect', 'customers.view',
      'customers.manage', 'warranties.view', 'stock.reserve'],
  },
  accountant: {
    name: 'Comptable / Gestionnaire financier',
    permissions: ['dashboard.view', 'products.view', 'products.cost.view', 'sales.view', 'payments.collect', 'purchases.view',
      'purchases.pay', 'suppliers.view', 'finance.view', 'finance.expenses.create', 'finance.expenses.cancel',
      'finance.treasury.manage', 'reports.finance', 'reports.sales', 'reports.export'],
  },
}

export const DEMO_USERS: Record<RoleCode, string> = {
  admin: 'Lionel Gbah',
  sales_lead: 'Mariam Koné',
  stock_keeper: 'Ibrahim Traoré',
  cashier: 'Awa Diabaté',
  accountant: 'Serge Kouassi',
}
