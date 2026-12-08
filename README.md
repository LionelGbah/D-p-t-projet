# IDEBA OS

Système centralisé de gestion de **IDEBA TECH** (Treichville, Abidjan) : produits, IMEI, stocks, caisse, clients, garanties, finances.
Application web responsive (ordinateur, tablette, smartphone) installable en PWA.

> IDEBA TECH — L'innovation à votre portée.

| Tableau de bord | Caisse | Reçu IDEBA TECH (A4, IMEI, garanties · 2 modèles) |
|---|---|---|
| ![Tableau de bord](docs/captures/2-dashboard.png) | ![Caisse](docs/captures/3-pos.png) | ![Reçu](docs/captures/4-receipt.png) |

## État d'avancement

| Phase | Contenu | État |
|---|---|---|
| **0 — Préparation** | Règles de gestion, architecture BDD, rôles, maquettes, dépôt | ✅ Livré |
| **1 — IDEBA CORE** | Authentification, tableau de bord, produits, catégories, IMEI, stocks, mouvements | ✅ Base de données complète · ✅ Interface |
| **2 — IDEBA SALES** | Caisse, ventes, reçus, clients, paiements · achats, fournisseurs | ✅ Livré : caisse, ventes, reçus, fiche client, commandes fournisseurs, réception avec IMEI, coût de revient, paiements et dettes fournisseurs |
| **3 — IDEBA FINANCE** | Dépenses, trésorerie, comptes, marges, créances, dettes | ✅ Livré : compte de résultat, dépenses avec justificatif, trésorerie (virements, comptage de caisse, comptes configurables), créances par ancienneté avec rappel WhatsApp, dettes fournisseurs · ✅ Anniversaires clients et offres sur mesure |
| **4 — IDEBA CARE** | Garanties, SAV, historique appareils | ✅ Livré : dossiers SAV (dépôt, diagnostic, réparation, restitution encaissée), garantie détectée par l'IMEI, bon de dépôt A4, historique complet de chaque appareil, alerte WhatsApp « appareil prêt » |
| **5 — IDEBA CONNECT** | Commandes multicanales, Shopify, livraisons | ✅ Livré : commandes WhatsApp / téléphone / réseaux sociaux / idebatech.com, réservation du stock et des IMEI, livreur, livraison encaissée transformée en vente, échec et annulation motivés · import Shopify signé (webhook) et publication des disponibilités |
| **6 — TEAM & ANALYTICS** | Employés, objectifs, commissions, rapports, exports | ✅ Livré : objectifs mensuels et performance par vendeur, commissions (taux × marge), rapports ventes / stock / SAV avec exports CSV et impression, paramètres de l'entreprise, règles de garantie, rôles et autorisations modifiables, journal d'audit, suivi Shopify |

### Phase 2 — achats et équipe

| Commande fournisseur | Réception avec IMEI | Fiche client |
|---|---|---|
| ![Commande](docs/captures/p2-4-commande-payee.png) | ![Réception](docs/captures/p2-3-reception.png) | ![Fiche client](docs/captures/p2-5-fiche-client.png) |

### Phase 3 — finances et anniversaires

| Synthèse financière | Créances clients | Anniversaires & offres |
|---|---|---|
| ![Synthèse](docs/captures/p3-1-synthese.png) | ![Créances](docs/captures/p3-5-creances.png) | ![Anniversaires](docs/captures/p3-7-anniversaires.png) |

| Facture pro forma (devis) | Reçu « Centré épuré » |
|---|---|
| ![Pro forma](docs/captures/p3-10-proforma.png) | ![Reçu épuré](docs/captures/p3-11-recu-epure.png) |

### Phase 4 — SAV et historique des appareils

| Dossiers SAV | Suivi d'un dossier | Historique d'un appareil |
|---|---|---|
| ![SAV](docs/captures/p4-1-sav.png) | ![Dossier](docs/captures/p4-2-dossier.png) | ![Historique](docs/captures/p4-3-historique.png) |

**Échange sous garantie** : quand un appareil sous garantie n'est pas réparable, le directeur (autorisation « Échanger un appareil sous garantie ») choisit un appareil identique en stock — ou un autre modèle par son IMEI. L'appareil remis sort du stock, l'appareil défectueux est repris et mis à l'écart, la garantie suit le nouvel IMEI jusqu'à la même date, et le coût apparaît au compte de résultat.

| Choix de l'appareil de remplacement | Fiche de restitution |
|---|---|
| ![Échange](docs/captures/p4-4-echange.png) | ![Restitution](docs/captures/p4-5-echange-fiche.png) |

### Phase 5 — commandes et livraisons

| Commandes | Suivi et encaissement à la livraison | Saisie d'une commande WhatsApp |
|---|---|---|
| ![Commandes](docs/captures/p5-1-commandes.png) | ![Livraison](docs/captures/p5-2-livraison.png) | ![Saisie](docs/captures/p5-3-saisie.png) |

### Phase 6 — équipe, rapports et paramètres

| Performances & objectifs | Rapport des ventes | Rapport de stock |
|---|---|---|
| ![Équipe](docs/captures/p6-1-equipe.png) | ![Rapports](docs/captures/p6-2-rapports.png) | ![Stock](docs/captures/p6-3-stock.png) |

| Rôles & autorisations | Journal d'audit |
|---|---|
| ![Rôles](docs/captures/p6-4-roles.png) | ![Audit](docs/captures/p6-5-audit.png) |

Reçus : deux modèles au choix (« Bandeau pro » et « Centré épuré »), mémorisés sur l'appareil. Pro forma : onglet **Ventes → Pro forma**, numérotation PF-AAAA-NNNNNN, validité 1 à 90 jours, lignes du catalogue ou hors catalogue ; aucun effet sur le stock ni la caisse, et seul le directeur peut proposer un prix sous le catalogue.

## Phase d'essai

- **[Guide de mise en service](docs/MISE-EN-SERVICE.md)** : base Supabase, authentification, compte du directeur, Edge Functions, Shopify, hébergement, sauvegardes, reprise des données et liste de contrôle.
- **[Plan d'essai](docs/PLAN-ESSAI.md)** : trois semaines (dont une en parallèle du cahier), routine quotidienne, scénarios par rôle, critères d'acceptation, journal des anomalies et décision finale.
- **Reprise des données** : **Produits → Importer** (catalogue et stock d'ouverture avec IMEI) et **Clients → Importer**. Le fichier CSV est d'abord vérifié ligne par ligne sans rien écrire ; l'import est ensuite « tout ou rien ». Un modèle est téléchargeable dans chaque fenêtre ; Excel (séparateur `;`) et les guillemets sont acceptés.
- Les reçus, bons de dépôt et pro forma reprennent les coordonnées saisies dans **Paramètres → Entreprise**, ainsi que le **cachet et la signature** déposés au même endroit (photo ou scan sur papier blanc, fond rendu transparent). L'image est stockée dans la base de l'entreprise, jamais dans ce dépôt public.

## Démarrage rapide (mode démonstration)

Aucun serveur requis : les données fictives sont générées dans le navigateur.

```bash
npm install
```

```bash
npm run dev
```

Ouvrez http://localhost:5173, puis choisissez un profil (Directeur, Caissier…) pour tester les autorisations.

## Connexion à Supabase (production)

1. Créez un projet Supabase et appliquez les migrations :
   ```bash
   npx supabase link --project-ref <votre-projet>
   ```
   ```bash
   npx supabase db push
   ```
2. Dans *Authentication → Users*, créez le compte du directeur, puis dans l'éditeur SQL (rôle `postgres`) :
   ```sql
   select public.bootstrap_organization('IDEBA TECH', '<uuid-du-compte>', 'Lionel Gbah');
   ```
   Cela crée la boutique de Treichville, les 5 rôles, les 13 catégories, les comptes de trésorerie (Caisse, Orange Money, MTN MoMo, Wave, Banque), les règles de garantie et les paramètres.
3. Déployez la fonction qui crée les comptes des employés (elle seule détient la clé `service_role`) :
   ```bash
   npx supabase functions deploy invite-employee
   ```
4. Copiez `.env.example` en `.env` et renseignez `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` (**jamais** la clé `service_role` côté navigateur).

## Tests

```bash
./scripts/db-test.sh
```

Applique toutes les migrations sur un PostgreSQL vierge puis exécute **250 contrôles automatiques** (43 pour les scénarios du §8, 17 pour les achats, 37 pour les finances et le CRM, 12 pour les pro forma, 30 pour le SAV, 29 pour les commandes, 38 pour l'équipe, les rapports et les paramètres, 16 pour les imports CSV, 9 pour le cachet, 14 pour l'échange sous garantie, 5 pour la régularisation des IMEI) couvrant les scénarios obligatoires du §8 :
création produit, entrée de stock avec IMEI, vente, baisse du stock, marge sur coût réel, encaissement, reçu, client, garantie,
dépense, rapport financier, permissions d'un caissier, annulation de vente — plus survente impossible, IMEI en double refusé,
mouvements non modifiables, coûts invisibles pour un caissier, isolation entre organisations, et les décisions de la direction (garantie, remises, commissions).
Côté achats : commande, réception partielle avec IMEI, frais répartis dans le coût de revient, frais verrouillés après réception,
paiement fournisseur par le comptable uniquement, trop-perçu refusé, dettes reprises au tableau de bord, achats invisibles pour le caissier.
Côté finances : caisse et mobile money jamais négatifs, dépense future ou sans libellé refusée, résultat = marge − charges, approvisionnement hors charges,
virement neutre, comptage de caisse tracé, compte désactivé inutilisable, créances = détail = tranches d'ancienneté ;
CRM : anniversaires du jour et à venir, offre refusée sans accord du client, relance non modifiable, conversion mesurée sur 30 jours ;
pro forma : prix sous catalogue refusé au caissier, validité bornée, document non modifiable, aucun mouvement de stock ni vente créés ;
SAV : garantie détectée par l'IMEI, intervention sous garantie jamais facturée, exclusion motivée, geste commercial réservé au directeur, étapes dans l'ordre, restitution réglée intégralement et entrée en trésorerie, dossier clos non modifiable, historique de l'appareil ;
commandes : client ou contact obligatoire, adresse exigée hors retrait boutique, stock et IMEI réservés à la confirmation puis libérés à l'annulation, livreur obligatoire, historique complet, encaissement limité au total, import Shopify idempotent et réservé au serveur, article inconnu à associer avant confirmation ;
équipe et paramètres : un objectif par vendeur et par mois, commission = taux × marge, rapports cohérents (jour = canal = vendeur = total, produits = catégories, stock au coût), marges masquées sans `reports.finance`, plafond de remise borné, règles de garantie bornées, rôle Directeur non modifiable, dernier administrateur protégé, changements de droits et de commission tracés avec auteur et anciennes valeurs, journal d'audit non supprimable et cloisonné par organisation ;
imports CSV : vérification sans écriture, import tout ou rien, SKU et IMEI en double refusés, quantité cohérente avec les IMEI, coût obligatoire pour le stock d'ouverture, clients déjà connus ignorés ;
cachet et signature : dépôt réservé aux paramètres, PNG/JPEG/WebP uniquement et taille bornée, lisible par toute l'organisation et invisible des autres, journal sans copie de l'image ;
échange sous garantie : réservé à `service.exchange`, uniquement en diagnostic ou réparation et sous garantie, remplacement disponible en stock, stock et IMEI à jour, garantie transférée à la même échéance, coût déduit du résultat net, dossier ensuite verrouillé jusqu'à la restitution, tracé dans l'historique et l'audit.
La CI GitHub (`.github/workflows/ci.yml`) les rejoue à chaque push.

## Structure

```
supabase/migrations/   Schéma, fonctions métier, RLS, données de référence (9 migrations)
supabase/functions/    Edge Functions : invite-employee (comptes), shopify-webhook (commandes web), shopify-sync (disponibilités)
supabase/tests/        Simulation locale de Supabase + scénarios de validation
src/lib/api.ts         Contrat d'accès aux données (Supabase ou démo)
src/lib/supabase-api.ts  Implémentation production (RPC + RLS)
src/lib/demo-api.ts    Implémentation démonstration (mêmes règles, données locales)
src/pages/             Tableau de bord, Caisse, Ventes, Produits, Stocks, Clients (anniversaires), Garanties & SAV, Achats, Finances, Commandes, Équipe, Rapports, Paramètres
docs/ARCHITECTURE.md   Décisions d'architecture et règles de gestion
```

Voir [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) pour le détail des choix techniques.
