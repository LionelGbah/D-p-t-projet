import type { RoleCode } from './types'

/** Miroir des rôles par défaut créés par bootstrap_organization (migration 0007). */
export const ALL_PERMISSIONS = [
  'dashboard.view', 'products.view', 'products.manage', 'products.cost.view', 'products.import',
  'stock.view', 'stock.entry', 'stock.adjust', 'stock.reserve', 'stock.inventory', 'stock.transfer',
  'suppliers.view', 'suppliers.manage', 'purchases.view', 'purchases.manage', 'purchases.receive', 'purchases.pay',
  'sales.view', 'sales.create', 'sales.credit', 'sales.discount.override', 'sales.cancel', 'payments.collect',
  'customers.view', 'customers.manage', 'customers.export', 'warranties.view', 'service.view', 'service.manage', 'service.exchange',
  'orders.view', 'orders.manage', 'finance.view', 'finance.expenses.create', 'finance.expenses.cancel',
  'finance.treasury.manage', 'employees.view', 'employees.manage', 'reports.sales', 'reports.finance',
  'reports.export', 'settings.manage', 'settings.roles', 'settings.warranties', 'audit.view',
] as const

export const ROLES: Record<RoleCode, { name: string; permissions: string[] }> = {
  admin: { name: 'Administrateur / Directeur', permissions: [...ALL_PERMISSIONS] },
  sales_lead: {
    name: 'Responsable commercial',
    permissions: ['dashboard.view', 'products.view', 'products.manage', 'stock.view', 'stock.reserve', 'sales.view', 'sales.create',
      'sales.credit', 'payments.collect', 'customers.view', 'customers.manage', 'warranties.view',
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

/** Miroir de la table permissions (migration 0007). */
export const PERMISSION_INFO: { code: string; module: string; description: string; isSensitive: boolean }[] = [
  { code: 'dashboard.view', module: 'dashboard', description: 'Voir le tableau de bord', isSensitive: false },
  { code: 'products.view', module: 'products', description: 'Consulter le catalogue et les disponibilités', isSensitive: false },
  { code: 'products.manage', module: 'products', description: 'Créer, modifier, archiver des produits', isSensitive: false },
  { code: 'products.cost.view', module: 'products', description: 'Voir les prix d\'achat, coûts et valeur du stock', isSensitive: true },
  { code: 'products.import', module: 'products', description: 'Importer / exporter le catalogue', isSensitive: false },
  { code: 'stock.view', module: 'stock', description: 'Consulter les mouvements de stock', isSensitive: false },
  { code: 'stock.entry', module: 'stock', description: 'Enregistrer des entrées de marchandises', isSensitive: false },
  { code: 'stock.adjust', module: 'stock', description: 'Régulariser le stock (ajustement, casse)', isSensitive: true },
  { code: 'stock.reserve', module: 'stock', description: 'Réserver / libérer des produits', isSensitive: false },
  { code: 'stock.inventory', module: 'stock', description: 'Réaliser et valider un inventaire', isSensitive: true },
  { code: 'stock.transfer', module: 'stock', description: 'Transférer du stock entre boutiques', isSensitive: false },
  { code: 'suppliers.view', module: 'purchases', description: 'Consulter les fournisseurs', isSensitive: false },
  { code: 'suppliers.manage', module: 'purchases', description: 'Gérer les fournisseurs', isSensitive: false },
  { code: 'purchases.view', module: 'purchases', description: 'Consulter les achats', isSensitive: false },
  { code: 'purchases.manage', module: 'purchases', description: 'Créer / modifier des commandes fournisseurs', isSensitive: false },
  { code: 'purchases.receive', module: 'purchases', description: 'Réceptionner des marchandises', isSensitive: false },
  { code: 'purchases.pay', module: 'purchases', description: 'Payer les fournisseurs', isSensitive: true },
  { code: 'sales.view', module: 'sales', description: 'Consulter les ventes', isSensitive: false },
  { code: 'sales.create', module: 'sales', description: 'Réaliser des ventes (caisse)', isSensitive: false },
  { code: 'sales.credit', module: 'sales', description: 'Vendre à crédit / avec acompte', isSensitive: true },
  { code: 'sales.discount.override', module: 'sales', description: 'Dépasser la remise maximale autorisée', isSensitive: true },
  { code: 'sales.cancel', module: 'sales', description: 'Annuler une vente', isSensitive: true },
  { code: 'payments.collect', module: 'sales', description: 'Encaisser des paiements', isSensitive: false },
  { code: 'customers.view', module: 'customers', description: 'Consulter les clients', isSensitive: false },
  { code: 'customers.manage', module: 'customers', description: 'Créer / modifier des fiches clients', isSensitive: false },
  { code: 'customers.export', module: 'customers', description: 'Exporter la base clients', isSensitive: true },
  { code: 'warranties.view', module: 'care', description: 'Consulter les garanties', isSensitive: false },
  { code: 'service.view', module: 'care', description: 'Consulter les dossiers SAV', isSensitive: false },
  { code: 'service.manage', module: 'care', description: 'Gérer les dossiers SAV et réclamations', isSensitive: false },
  { code: 'service.exchange', module: 'care', description: 'Échanger un appareil sous garantie (sortie du stock)', isSensitive: true },
  { code: 'orders.view', module: 'orders', description: 'Consulter les commandes', isSensitive: false },
  { code: 'orders.manage', module: 'orders', description: 'Gérer les commandes et livraisons', isSensitive: false },
  { code: 'finance.view', module: 'finance', description: 'Voir finances, trésorerie, marges', isSensitive: true },
  { code: 'finance.expenses.create', module: 'finance', description: 'Enregistrer des dépenses', isSensitive: false },
  { code: 'finance.expenses.cancel', module: 'finance', description: 'Annuler une dépense', isSensitive: true },
  { code: 'finance.treasury.manage', module: 'finance', description: 'Gérer les comptes et virements internes', isSensitive: true },
  { code: 'employees.view', module: 'team', description: 'Consulter les employés et performances', isSensitive: false },
  { code: 'employees.manage', module: 'team', description: 'Gérer les employés, objectifs, commissions', isSensitive: true },
  { code: 'reports.sales', module: 'reports', description: 'Rapports commerciaux', isSensitive: false },
  { code: 'reports.finance', module: 'reports', description: 'Rapports financiers', isSensitive: true },
  { code: 'reports.export', module: 'reports', description: 'Exporter les rapports (PDF, Excel, CSV)', isSensitive: false },
  { code: 'settings.manage', module: 'settings', description: 'Paramètres de l\'entreprise', isSensitive: true },
  { code: 'settings.roles', module: 'settings', description: 'Gérer rôles et autorisations', isSensitive: true },
  { code: 'settings.warranties', module: 'settings', description: 'Configurer les règles de garantie', isSensitive: true },
  { code: 'audit.view', module: 'settings', description: 'Consulter le journal d\'audit', isSensitive: true },
]
export const MODULE_LABEL: Record<string, string> = {
  dashboard: 'Tableau de bord', products: 'Produits', stock: 'Stock', purchases: 'Achats', sales: 'Ventes & caisse', customers: 'Clients',
  care: 'Garanties & SAV', orders: 'Commandes', finance: 'Finances', team: 'Équipe', reports: 'Rapports', settings: 'Paramètres',
}
