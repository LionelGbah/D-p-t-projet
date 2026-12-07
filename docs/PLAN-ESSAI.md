# Plan de la phase d'essai — IDEBA OS

**Objectif :** valider IDEBA OS en conditions réelles à la boutique de Treichville, avant de l'adopter comme seul outil de gestion.
**Durée proposée :** 3 semaines, après la [mise en service](MISE-EN-SERVICE.md).

| Période | Fonctionnement | But |
|---|---|---|
| **Semaine 1** — essai en parallèle | Chaque vente, entrée de stock et dépense est saisie dans IDEBA OS **et** dans la méthode actuelle (cahier, Excel). | Comparer les deux chaque soir, former l'équipe, corriger les écarts. |
| **Semaine 2** — IDEBA OS seul | La méthode actuelle est arrêtée. Le cahier reste disponible en cas de coupure internet ; il est ressaisi dès le retour de la connexion. | Vérifier que l'équipe travaille sans filet. |
| **Semaine 3** — consolidation | Commandes web (Shopify), objectifs, rapports, clôture du mois. | Bilan et décision d'adoption. |

## 1. Rôles pendant l'essai

| Personne | Rôle IDEBA OS | Responsabilité pendant l'essai |
|---|---|---|
| Directeur | Administrateur / Directeur | Remises, annulations, droits, décision finale. |
| Responsable commercial | Responsable commercial | Ventes, commandes WhatsApp et site, SAV, relances clients. |
| Gestionnaire de stock | Gestionnaire de stock | Réceptions, IMEI, inventaires tournants. |
| Caissier(ère) / vendeur(se) | Caissier / Vendeur | Caisse, reçus, encaissements. |
| Comptable | Comptable / Gestionnaire financier | Dépenses, comptage de caisse, trésorerie, créances. |
| Référent essai | — (le directeur ou une personne désignée) | Tient le journal des anomalies et anime le point du soir. |

**Formation (J-1) :** une heure par rôle, sur la démonstration ou sur la base réelle avant l'import. Chacun réalise lui-même ses scénarios de la section 3.

## 2. Routine quotidienne

| Moment | Qui | Action dans IDEBA OS | Contrôle |
|---|---|---|---|
| Ouverture | Caissier | Connexion sur son propre compte. | Le tableau de bord s'affiche. |
| Journée | Tous | Toute vente passe par la **Caisse** et produit un **reçu** (imprimé, WhatsApp ou PDF). | Aucune vente sans reçu. |
| Journée | Responsable commercial | Commandes WhatsApp / site : à confirmer → préparation → livraison → encaissement. | Aucune commande « nouvelle » de plus de 2 h. |
| Fermeture | Comptable ou caissier | **Finances → Trésorerie → Comptage** de la caisse et des comptes mobile money. | Écart = 0, sinon motif écrit. |
| Fermeture | Gestionnaire de stock | Inventaire tournant : 5 références tirées au hasard, comptées physiquement, et 5 IMEI vérifiés. | Écart = 0, sinon régularisation justifiée. |
| Fermeture (semaine 1) | Référent | Comparaison IDEBA OS / cahier : nombre de ventes, CA, encaissements par moyen de paiement. | Différences consignées au journal. |
| Fin de semaine | Directeur | Rapports (ventes, stock, équipe) et journal d'audit. | Revue des remises et annulations. |

## 3. Scénarios à valider

Chaque scénario est joué au moins une fois en réel pendant la semaine 1.
Le référent coche, date et signe. En cas d'échec, une ligne est ouverte dans le journal des anomalies (section 5).

### Caissier / vendeur

| # | Scénario | Résultat attendu | OK |
|---|---|---|---|
| C1 | Vendre un iPhone en espèces, en scannant ou en choisissant l'IMEI. | Le reçu porte l'IMEI, le n° de garantie et sa date de fin ; l'IMEI passe à « vendu ». | ☐ |
| C2 | Vendre deux accessoires avec un paiement mixte (Wave + espèces). | Le total payé est égal au total ; chaque montant apparaît dans son compte de trésorerie. | ☐ |
| C3 | Tenter une remise ou un prix sous le catalogue. | Refusé : seul le directeur peut le faire. | ☐ |
| C4 | Tenter d'annuler une vente. | Refusé : réservé au directeur. | ☐ |
| C5 | Créer un client avec sa date d'anniversaire et son consentement WhatsApp. | La fiche existe ; l'anniversaire apparaît dans Clients → Anniversaires. | ☐ |
| C6 | Envoyer le reçu par WhatsApp et l'imprimer (modèles « Bandeau pro » et « Centré épuré »). | Le reçu tient sur une page A4 et les coordonnées de la boutique sont correctes. | ☐ |
| C7 | Consulter les coûts d'achat ou les marges. | Invisibles pour ce profil. | ☐ |

### Responsable commercial

| # | Scénario | Résultat attendu | OK |
|---|---|---|---|
| R1 | Saisir une commande WhatsApp avec livraison à Cocody, puis la confirmer en choisissant l'IMEI. | Le stock et l'IMEI sont réservés : l'appareil n'est plus vendable en caisse. | ☐ |
| R2 | Préparation, départ avec livreur, puis livraison encaissée en Orange Money. | Une vente est créée avec les frais de livraison ; le reçu est disponible ; l'historique est complet. | ☐ |
| R3 | Déclarer un échec de livraison (client absent), puis relivrer. | La commande revient en préparation ; le motif est conservé. | ☐ |
| R4 | Annuler une commande confirmée, avec motif. | Les réservations sont libérées et le stock à nouveau disponible. | ☐ |
| R5 | Recevoir une commande du site idebatech.com. | Elle apparaît dans Commandes avec la mention idebatech.com, une seule fois même si Shopify renvoie le webhook. | ☐ |
| R6 | Dépôt SAV d'un iPhone vendu il y a moins de 6 mois. | La garantie est détectée par l'IMEI ; rien n'est facturable ; le bon de dépôt s'imprime. | ☐ |
| R7 | Réparation hors garantie : devis, réparation, restitution encaissée. | Le montant entre en trésorerie ; un message WhatsApp « appareil prêt » est envoyé. | ☐ |
| R8 | Établir une facture pro forma pour une entreprise. | Numéro PF-… ; aucun effet sur le stock ni la caisse. | ☐ |
| R9 | Souhaiter un anniversaire avec une offre (client consentant). | La relance est tracée ; la conversion est visible sous 30 jours. | ☐ |

### Gestionnaire de stock

| # | Scénario | Résultat attendu | OK |
|---|---|---|---|
| S1 | Commande fournisseur, puis réception partielle avec saisie des IMEI. | Le coût de revient inclut les frais ; le stock est à jour ; le reste est à recevoir. | ☐ |
| S2 | Saisir un IMEI déjà existant ou de 14 chiffres. | Refusé. | ☐ |
| S3 | Déclarer un produit endommagé, avec justification. | Sortie de stock tracée, non modifiable. | ☐ |
| S4 | Rapport de stock : stock dormant et valeur au coût. | Cohérents avec l'inventaire du jour. | ☐ |
| S5 | Publier les stocks sur Shopify. | Les quantités sur le site sont égales à la disponibilité dans IDEBA OS. | ☐ |

### Comptable

| # | Scénario | Résultat attendu | OK |
|---|---|---|---|
| F1 | Enregistrer une dépense (loyer, transport) avec la photo du justificatif. | Elle apparaît dans le compte de résultat et diminue la trésorerie. | ☐ |
| F2 | Comptage de caisse avec un écart de 2 000 FCFA. | L'écart est régularisé avec motif et tracé. | ☐ |
| F3 | Virement de la caisse vers la banque. | Le total de la trésorerie ne change pas. | ☐ |
| F4 | Payer un fournisseur. | La dette fournisseur diminue ; un trop-payé est refusé. | ☐ |
| F5 | Créances clients : relance WhatsApp d'un client à crédit. | Le montant dû et l'ancienneté sont justes. | ☐ |
| F6 | Compte de résultat du mois. | Résultat = marge brute − charges + autres revenus (SAV). | ☐ |

### Directeur

| # | Scénario | Résultat attendu | OK |
|---|---|---|---|
| D1 | Accorder une remise à un client fidèle. | Autorisé ; la remise apparaît dans le rapport des ventes. | ☐ |
| D2 | Annuler une vente, avec motif. | Le stock et l'IMEI reviennent ; la garantie est annulée ; l'action figure dans le journal d'audit. | ☐ |
| D3 | Fixer les objectifs du mois et vérifier les commissions. | Commission = taux × marge des articles. | ☐ |
| D4 | Ajouter une autorisation à un rôle, puis la retirer. | Effective à la reconnexion ; tracée dans l'audit. | ☐ |
| D5 | Modifier une règle de garantie. | Seules les ventes suivantes sont concernées. | ☐ |
| D6 | Exporter les rapports en CSV et les ouvrir dans Excel. | Accents corrects et colonnes séparées. | ☐ |
| D7 | Restauration de sauvegarde (avant l'essai, voir la mise en service). | Restauration réussie, date consignée. | ☐ |

## 4. Critères d'acceptation

L'adoption définitive est décidée en fin de semaine 3 si **tous** les critères bloquants sont remplis.

| Critère | Seuil | Bloquant |
|---|---|---|
| Écart de stock sur les appareils à IMEI (inventaire de fin d'essai complet) | 0 appareil | Oui |
| Écart de stock sur les accessoires | ≤ 1 % des unités, chaque écart expliqué | Oui |
| Écart de caisse inexpliqué (cumul de l'essai) | 0 FCFA | Oui |
| Ventes de la semaine 1 présentes dans IDEBA OS et dans le cahier | 100 % | Oui |
| Ventes avec reçu | 100 % | Oui |
| Action interdite réussie (scénarios C3, C4, C7, S2) | 0 | Oui |
| Commandes web reçues et sans doublon | 100 % | Oui |
| Restauration de sauvegarde testée | Oui | Oui |
| Temps moyen d'une vente simple (accessoire) | < 1 min | Non |
| Temps moyen d'une vente d'appareil avec IMEI et reçu | < 3 min | Non |
| Scénarios de la section 3 validés | ≥ 95 %, le reste avec contournement documenté | Non |
| Satisfaction de l'équipe (note de 1 à 5) | ≥ 4 | Non |

## 5. Journal des anomalies

Consignez chaque anomalie dès qu'elle survient. Le référent la classe le soir même.

| N° | Date | Rôle | Scénario | Ce qui s'est passé | Attendu | Gravité | Contournement | Statut |
|---|---|---|---|---|---|---|---|---|
| 1 | | | | | | | | |

**Gravité :**

- **Bloquante** : empêche de vendre ou fausse le stock, la caisse ou une garantie. Elle est corrigée sous 24 h ; la vente se fait sur le cahier en attendant.
- **Majeure** : contournement possible mais coûteux. Elle est corrigée dans la semaine.
- **Mineure** : confort, libellés. Elle est regroupée pour la fin d'essai.

## 6. Limites connues à l'entrée en essai

- **Échange d'un appareil sous garantie** : le remplacement n'est pas encore automatisé dans le stock.
  - Procédure : clôturez le dossier SAV, puis enregistrez la sortie de l'appareil de remplacement par une régularisation de stock justifiée (« échange garantie SAV-… »).
  - Notez le nouvel IMEI dans le dossier.
- **Créances antérieures au démarrage** : elles ne sont pas reprises automatiquement (voir la section 9 de la mise en service).
- **Cachet et signature** : la zone est prévue sur les reçus et les pro forma, mais l'image du cachet n'est pas encore intégrée. Apposez le cachet à la main sur les documents imprimés.
- **Shopify** :
  - le statut « expédiée » n'est pas encore renvoyé à Shopify ; marquez la commande comme traitée dans Shopify ;
  - les remboursements web se font dans Shopify, puis se régularisent dans IDEBA OS.
- **Hors ligne** : l'application a besoin d'internet pour enregistrer. Gardez le partage 4G de secours prêt et le cahier pour une coupure longue.
- **Une seule boutique** : les transferts entre boutiques ne sont pas encore utilisés.

## 7. Décision de fin d'essai

Réunion de bilan, avec le directeur, le référent et un représentant de chaque rôle. Ordre du jour :

1. Revue des critères de la section 4.
2. Revue des anomalies ouvertes.
3. Décision.

Trois décisions sont possibles :

- **Adoption** : IDEBA OS devient l'unique outil et le cahier est archivé.
- **Adoption sous réserve** : des anomalies majeures sont à corriger, avec des dates.
- **Prolongation** d'une semaine sur les points non validés.

En cas d'arrêt, les données restent consultables et exportables (CSV), et la méthode précédente est reprise sans perte : elle a été tenue en parallèle pendant la semaine 1.
