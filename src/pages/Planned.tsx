import type { NavItem } from '../components/Layout'
import { Badge, Card, PageHeader } from '../components/ui'

const CONTENT: Record<string, { phase: string; items: string[]; ready: string }> = {
  '/achats': { phase: 'Phase 2 — IDEBA SALES', ready: 'Tables purchases / purchase_items / suppliers et fonctions receive_purchase, pay_supplier déjà en base (coût de revient avec frais répartis testé).',
    items: ['Fiches fournisseurs et historique', 'Commandes fournisseurs', 'Réception partielle ou totale avec saisie des IMEI', 'Frais de transport intégrés au coût réel', 'Paiements et solde restant dû'] },
  '/finances': { phase: 'Phase 3 — IDEBA FINANCE', ready: 'Comptes, trésorerie, dépenses, virements internes (fonctions record_expense, transfer_funds…) déjà en base et testés.',
    items: ['Dépenses par catégorie avec justificatif', 'Trésorerie : Caisse, Orange Money, MTN MoMo, Wave, Banque', 'Virements internes neutres', 'CA, coût des ventes, marge brute, charges, résultat', 'Créances clients et dettes fournisseurs'] },
  '/commandes': { phase: 'Phase 5 — IDEBA CONNECT', ready: 'Tables orders, order_items, order_status_history (historique automatique), deliveries, integration_sync_log (anti-doublons) déjà en base.',
    items: ['Commandes boutique, idebatech.com, WhatsApp', 'Statuts : nouvelle → livrée / annulée', 'Livraisons par commune et frais', 'Synchronisation Shopify (Admin API)', 'Saisie rapide des commandes WhatsApp'] },
  '/equipe': { phase: 'Phase 6 — IDEBA TEAM', ready: 'Tables employees, sales_targets, tasks déjà en base ; les ventes sont rattachées au vendeur.',
    items: ['Fiches employés et comptes', 'Tâches attribuées', 'Objectifs commerciaux', 'Commissions configurables', 'Historique des opérations'] },
  '/rapports': { phase: 'Phase 6 — IDEBA ANALYTICS', ready: 'La fonction dashboard_summary fournit déjà la base des rapports.',
    items: ['Rapports journalier, hebdomadaire, mensuel, annuel', 'Dépenses, marges, stocks', 'Produits les plus vendus et les plus rentables', 'Performances commerciales', 'Exports PDF, Excel, CSV'] },
  '/parametres': { phase: 'Phase 6', ready: 'Rôles, permissions, règles de garantie et paramètres déjà en base, modifiables via RLS par la direction.',
    items: ['Identité, logo, coordonnées', 'Rôles et autorisations personnalisables', 'Règles de garantie', 'Moyens de paiement et comptes', 'Journal d\'audit'] },
}

export default function Planned({ item }: { item: NavItem }) {
  const c = CONTENT[item.to]
  return (
    <>
      <PageHeader title={item.label} subtitle={c.phase} />
      <Card className="max-w-2xl p-6">
        <Badge tone="blue">Module planifié</Badge>
        <ul className="mt-4 space-y-2 text-sm text-slate-700">{c.items.map((i) => <li key={i} className="flex gap-2"><span className="text-brand-600">•</span>{i}</li>)}</ul>
        <p className="mt-5 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-600"><strong>Déjà prêt :</strong> {c.ready}</p>
      </Card>
    </>
  )
}
