# IDEBA OS — Architecture et règles de gestion (Phase 0)

Ce document consigne les décisions prises pour répondre au cahier des charges v1.0. Elles sont à valider par la direction.

## 1. Principes

| Exigence du cahier des charges | Mise en œuvre |
|---|---|
| Vente = transaction cohérente (§5.3) | Fonction SQL `create_sale` : tout ou rien (vente, lignes, sortie de stock, IMEI, paiements, trésorerie, garanties). |
| Stock jamais négatif | Contrôle avant insertion de chaque mouvement + contrainte `CHECK (on_hand >= 0)` + verrouillage des lignes (`FOR UPDATE`) contre les ventes simultanées. |
| Pas de suppression silencieuse | `stock_movements`, `payments`, `account_transactions`, `audit_logs` sont en écriture seule (déclencheur qui refuse UPDATE/DELETE). Ventes et dépenses : annulation, jamais suppression. |
| Annulation = opérations inverses | `cancel_sale` : entrée de stock inverse, IMEI remis disponible, remboursement sur le compte d'origine, garanties annulées, motif obligatoire. |
| Permissions vérifiées côté serveur | Chaque fonction métier appelle `require_permission(...)` ; la RLS filtre toutes les lectures par organisation et permission. |
| Données sensibles non exposées | Coûts d'achat et marges masqués par privilèges de colonnes ; exposés seulement via des vues filtrées (`v_variant_stock`, `v_sales_finance`) aux profils autorisés. |
| CA ≠ bénéfice ≠ trésorerie | Trois notions distinctes : `sales.total` (date de vente), `payments` (date d'encaissement), `account_transactions` (soldes). La marge = CA − coût réel des produits vendus. |
| Virements internes neutres | `transfer_funds` : deux écritures liées (`transfer_group`), ni revenu ni dépense. |
| Multisite futur | `org_id` et `store_id` sur toutes les entités ; une seule boutique active en V1. |
| Journal d'audit | Déclencheur générique sur les tables sensibles + actions métier (`sale.create`, `sale.cancel`, `stock.adjust`…). |

## 2. Modèle de données

25 tables prévues au cahier des charges, plus quelques tables de soutien (`stores`, `role_permissions`, `price_history`, `stock_levels`,
`stock_reservations`, `inventory_counts`, `expense_categories`, `warranty_rules`, `order_items`, `order_status_history`,
`sales_targets`, `tasks`, `integration_sync_log`, `document_counters`).

```mermaid
erDiagram
  products ||--|{ product_variants : "décliné en"
  categories ||--o{ products : classe
  product_variants ||--o{ serial_numbers : "IMEI / série"
  product_variants ||--o{ stock_movements : trace
  product_variants ||--o{ stock_levels : "stock par boutique"
  suppliers ||--o{ purchases : fournit
  purchases ||--|{ purchase_items : contient
  purchase_items ||--o{ serial_numbers : "reçus"
  customers ||--o{ sales : achète
  sales ||--|{ sale_items : contient
  sale_items }o--o| serial_numbers : "appareil vendu"
  sales ||--o{ payments : "encaissée par"
  payments }o--|| financial_accounts : "sur le compte"
  financial_accounts ||--o{ account_transactions : mouvements
  sale_items ||--o| warranties : "garantie auto"
  warranties ||--o{ service_tickets : SAV
  orders ||--o| sales : "devient"
  profiles }o--|| roles : a
  roles ||--o{ role_permissions : accorde
```

### Choix structurants

- **Stock porté par la variante** (iPhone 15 Pro · 256 Go · Titane · Quasi neuf = une variante, avec son SKU et son prix).
- **Coût réel** :
  - appareils sérialisés : coût de l'IMEI précis vendu (prix d'achat individuel + quote-part des frais) ;
  - autres produits : coût moyen pondéré, recalculé à chaque entrée.
- **Frais d'approche** (transport, douane…) répartis au prorata de la valeur des lignes à la réception (`receive_purchase`).
- **Montants en FCFA entiers** (`numeric(14,0)`) : pas de centimes, pas d'erreurs d'arrondi flottant.
- **Références uniques** par type et par année : `VTE-2026-000123`, `GAR-…`, `ENT-…`, `REG-…`, `DEP-…`, `VIR-…`.

## 3. Règles de gestion retenues (à valider)

| Règle | Valeur par défaut | Où la modifier |
|---|---|---|
| Remise | **Aucune remise sans le Directeur général** (plafond 0 %, seul le rôle Directeur a `sales.discount.override`) | Le DG peut relever `settings.sales.max_discount_percent` |
| Vente à crédit / avec acompte | Client identifié obligatoire + permission `sales.credit` (pas le caissier par défaut) | Rôles |
| Annulation d'une vente | Directeur uniquement, sans limite de délai | Rôles |
| Garantie iPhone neuf scellé | Garantie Apple 12 mois (prise en charge Apple) **+ garantie boutique 6 mois** à compter de l'achat | `warranty_rules` |
| Garantie iPhone quasi neuf / seconde main | 3 mois / 1 mois | `warranty_rules` |
| Garantie ordinateurs | 6 mois | `warranty_rules` |
| Autres produits | 1 mois (règle par défaut) ; surcharge possible par produit | `warranty_rules`, `products.warranty_months` |
| Commissions | **Taux du vendeur × marge des articles** (prix net de remise − coût réel), hors livraison ; ventes annulées exclues ; une vente à perte réduit la commission | `employees.commission_rate`, fonction `commission_report` |
| TVA | **Non assujettie** : aucune TVA sur les reçus | `settings.tax.vat_registered = false` |
| Seuil d'alerte stock | 2 par défaut, réglable par variante | Fiche produit |
| Régularisation de stock | Justification obligatoire ; IMEI obligatoire pour un appareil | — |

Décisions validées par la direction le 7 décembre 2026.

## 4. Rôles par défaut (§4)

| Permission clé | Directeur | Resp. commercial | Gest. stock | Caissier | Comptable |
|---|:-:|:-:|:-:|:-:|:-:|
| Vendre / encaisser | ✓ | ✓ | | ✓ | encaisser |
| Crédit | ✓ | ✓ | | | |
| Accorder une remise | ✓ | | | | |
| Annuler une vente | ✓ | | | | |
| Voir coûts et valeur du stock | ✓ | | ✓ | | ✓ |
| Entrées / régularisations de stock | ✓ | | ✓ | | |
| Finances, trésorerie, dépenses | ✓ | | | | ✓ |
| Rôles, paramètres, audit | ✓ | | | | |

Les rôles sont des données (`roles`, `role_permissions`) : la direction peut les modifier ou en créer, et accorder ou retirer une permission à une personne (`profile_permission_overrides`).

## 5. Intégration Shopify (Phase 5) — source de vérité

| Donnée | Source de vérité | Sens |
|---|---|---|
| Stock physique, coûts | IDEBA OS | IDEBA OS → Shopify (disponibilités) |
| Catalogue, prix | IDEBA OS | IDEBA OS → Shopify |
| Commandes web | Shopify (création) puis IDEBA OS (traitement) | Webhook Shopify → Edge Function → `orders` |
| Statuts de commande | IDEBA OS | IDEBA OS → Shopify (expédition) |

Anti-doublons : contrainte unique `(org_id, channel, external_id)` sur `orders` et clé d'idempotence dans `integration_sync_log`.
Les clés API Shopify restent dans les secrets des Edge Functions, jamais dans le navigateur.

Mise en œuvre :
- `shopify-webhook` (déployée avec `--no-verify-jwt`) vérifie la signature HMAC SHA-256 (`SHOPIFY_WEBHOOK_SECRET`), ne traite que `orders/create` et appelle `ingest_external_order` avec la clé service_role (`IDEBA_ORG_ID`). Le SKU Shopify est associé à la variante IDEBA ; un SKU inconnu laisse la ligne « à associer » et bloque la confirmation. Un renvoi du même webhook est ignoré.
- `shopify-sync` (JWT avec `settings.manage`) lit `online_availability` (disponible − réservé) et publie les quantités par `inventorySetQuantities` (`SHOPIFY_SHOP`, `SHOPIFY_ADMIN_TOKEN`, `SHOPIFY_LOCATION_ID`). Chaque passage est tracé dans `integration_sync_log`.

Circuit d'une commande (RPC uniquement, écritures directes révoquées) : `create_order` → `confirm_order` (réserve le stock et les IMEI) → `update_order_status` (préparation, puis départ avec livreur ; échec = retour en préparation avec motif) → `deliver_order` (libère les réservations, crée la vente via `create_sale` avec frais de livraison, crée la fiche client si besoin) ; `cancel_order` (motif, libère tout). L'historique `order_status_history` n'est pas modifiable.

## 6. Achats (Phase 2)

- Une commande (`create_purchase`) n'a aucun effet sur le stock ; seule la réception (`receive_purchase`) crée les mouvements, les IMEI et met à jour le coût moyen pondéré.
- Les frais (transport, autres) sont répartis au prorata de la valeur des lignes : coût de revient = prix unitaire + part des frais.
- Une fois une réception faite, les frais et les lignes reçues sont verrouillés (déclencheurs) ; `amount_paid` et `qty_received` ne sont modifiables que par les fonctions.
- Annulation (`cancel_purchase`) possible seulement si rien n'a été reçu ni payé.
- Les comptes des employés sont créés par l'Edge Function `invite-employee`, qui vérifie `employees.manage` avec le jeton de l'appelant ; attribuer le rôle Administrateur exige en plus `settings.roles`.

## 7. Finances et CRM (Phase 3)

- `finance_report(from, to)` : compte de résultat simplifié. Marge brute = CA − livraisons refacturées − coût réel ; résultat opérationnel = marge − charges d'exploitation ; résultat net estimé = + autres revenus. Les dépenses de catégorie « Approvisionnement » (`is_cogs`) sont du stock : affichées à part, hors résultat.
- Caisse et mobile money ne peuvent jamais devenir négatifs (`assert_account_funds`, appelé par dépenses et paiements fournisseurs) ; la banque peut être à découvert. Un compte désactivé (seulement s'il est vide) refuse toute opération (déclencheur sur `account_transactions`).
- Comptage de caisse : `adjust_account_balance` enregistre l'écart constaté (motif obligatoire, journal d'audit).
- Créances : échéance par défaut à 30 jours si aucune n'est fixée à la vente ; tranches 0-30 / 31-60 / 61-90 / 90+ jours.
- Justificatifs : stockage privé `justificatifs/<org_id>/…`, lien signé de 5 minutes.
- Anniversaires (`upcoming_birthdays`) et relances (`customer_followups`, ajout seul) : une offre commerciale exige l'accord du client (`marketing_opt_in`) ; une relance est « convertie » si le client achète dans les 30 jours. L'offre d'anniversaire est un cadeau paramétrable par la direction, jamais une remise.

## 8. SAV et historique des appareils (Phase 4)

- Écritures uniquement via `create_service_ticket`, `update_service_ticket`, `deliver_service_ticket` (insert/update directs révoqués) ; chaque étape ajoute une ligne non modifiable dans `service_ticket_events`.
- Circuit : déposé → diagnostic → (attente pièce ⇄ réparation) → prêt → restitué ; refus de prise en charge possible avec motif. Un dossier restitué est clos.
- La garantie est déterminée par l'IMEI (`active_warranty`) ; l'exclure exige un motif, l'accorder sans garantie valide est réservé au directeur (`sales.discount.override`). Sous garantie, aucun montant ne peut être facturé (contrainte `service_tickets_warranty_free_chk`).
- Un appareil déposé passe au statut `in_service` (un seul dossier ouvert à la fois) et reprend son statut à la restitution. Seuls les appareils vendus relèvent du SAV ; les appareils externes sont acceptés avec description et coordonnées.
- Restitution : paiement intégral obligatoire (pas de crédit SAV, permission `payments.collect`), enregistré en « autre revenu » (`other_incomes`) et en trésorerie : il apparaît donc dans le résultat net du rapport financier. Le coût des pièces est une information interne ; les achats de pièces restent des dépenses.
- `device_history(serial)` : mouvements de stock (réception, vente au client, annulation…), garanties et étapes SAV (ces dernières seulement avec `service.view`).

## 9. Équipe, rapports et paramètres (Phase 6)

- Objectifs : `save_sales_target` (un objectif par employé et par mois, CA / articles / marge ; tout vide = suppression). Écriture directe révoquée, chaque changement audité.
- `team_performance(from, to)` : ventes, articles, CA articles par vendeur et objectifs du ou des mois couverts ; marge et commission seulement avec `employees.manage` (commission = taux × marge des articles, décision DG).
- Rapports : `sales_report` (jour, article, catégorie, vendeur, canal ; marges seulement avec `reports.finance`), `stock_report` (valeur de vente, valeur au coût avec `products.cost.view`, vendu 90 j, dernière vente, ancienneté de la plus vieille unité ; « dormant » = rien vendu depuis 60 jours), `service_report`. Exports CSV (séparateur `;`, BOM UTF-8 pour Excel) avec `reports.export`, impression PDF par le navigateur.
- Paramètres : `get_org_settings` (lisible par tous pour les reçus) / `save_org_settings` (`settings.manage`, remise maximale bornée 0–100 %, décision DG = 0 %).
- Garanties : `save_warranty_rule` (`settings.warranties`, durée 0–60 mois) ; les garanties déjà délivrées ne changent pas.
- Rôles : `list_roles_permissions`, `set_role_permissions` (`settings.roles`, rôle `admin` intouchable), `create_role` (copie possible) ; `update_employee` refuse de retirer le dernier administrateur actif. Les nouveaux droits s'appliquent à la connexion suivante.
- Audit : `list_audit` (`audit.view`) restitue auteur, élément et différences champ par champ des déclencheurs `tg_audit` et des actions métier (`sale.cancel`, `role.permissions`…). `list_sync_log` expose le journal Shopify ; le bouton « Publier les stocks » appelle l'Edge Function `shopify-sync`.

## 10. Prochaines étapes techniques

1. ~~Échange d'appareil sous garantie~~ : livré (`exchange_service_device`, autorisation `service.exchange` réservée au directeur par défaut, garantie transférée, coût au compte de résultat).
2. Tester l'Edge Function `invite-employee` sur le projet Supabase réel (e-mail d'invitation, annulation si l'insertion échoue).
3. ~~Import CSV du catalogue~~ : livré (`import_catalog`, `import_customers`, vérification sans écriture puis import tout ou rien).
4. Sauvegardes : activer le PITR Supabase et tester une restauration (scénario 17) — voir `docs/MISE-EN-SERVICE.md`.
5. Shopify : renvoyer le statut « expédiée » à Shopify et gérer les remboursements web.
6. ~~Image du cachet et de la signature~~ : livré (table `org_assets`, `save_company_stamp`, déposé dans Paramètres → Entreprise, jamais versionné).
7. Mode hors ligne avec file d'attente des ventes.
