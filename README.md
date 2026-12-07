# IDEBA OS

Système centralisé de gestion de **IDEBA TECH** (Treichville, Abidjan) : produits, IMEI, stocks, caisse, clients, garanties, finances.
Application web responsive (ordinateur, tablette, smartphone) installable en PWA.

> IDEBA TECH — L'innovation à votre portée.

| Tableau de bord | Caisse | Reçu avec IMEI et garanties |
|---|---|---|
| ![Tableau de bord](docs/captures/2-dashboard.png) | ![Caisse](docs/captures/3-pos.png) | ![Reçu](docs/captures/4-receipt.png) |

## État d'avancement

| Phase | Contenu | État |
|---|---|---|
| **0 — Préparation** | Règles de gestion, architecture BDD, rôles, maquettes, dépôt | ✅ Livré |
| **1 — IDEBA CORE** | Authentification, tableau de bord, produits, catégories, IMEI, stocks, mouvements | ✅ Base de données complète · ✅ Interface |
| **2 — IDEBA SALES** | Caisse, ventes, reçus, clients, paiements · achats, fournisseurs | ✅ Caisse, ventes, reçus, clients · 🟡 Achats : base prête, interface à faire |
| **3 — IDEBA FINANCE** | Dépenses, trésorerie, comptes, marges, créances, dettes | 🟡 Base prête et testée, interface à faire |
| **4 — IDEBA CARE** | Garanties, SAV, historique appareils | ✅ Garanties auto + recherche IMEI · 🟡 Dossiers SAV : base prête |
| **5 — IDEBA CONNECT** | Commandes multicanales, Shopify, livraisons | 🟡 Tables prêtes (anti-doublons de synchro) |
| **6 — TEAM & ANALYTICS** | Employés, objectifs, commissions, rapports, exports | 🟡 Tables prêtes · exports CSV déjà présents |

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
3. Copiez `.env.example` en `.env` et renseignez `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` (**jamais** la clé `service_role` côté navigateur).

## Tests

```bash
./scripts/db-test.sh
```

Applique toutes les migrations sur un PostgreSQL vierge puis exécute **43 contrôles automatiques** couvrant les scénarios obligatoires du §8 :
création produit, entrée de stock avec IMEI, vente, baisse du stock, marge sur coût réel, encaissement, reçu, client, garantie,
dépense, rapport financier, permissions d'un caissier, annulation de vente — plus survente impossible, IMEI en double refusé,
mouvements non modifiables, coûts invisibles pour un caissier, isolation entre organisations, et les décisions de la direction (garantie, remises, commissions).
La CI GitHub (`.github/workflows/ci.yml`) les rejoue à chaque push.

## Structure

```
supabase/migrations/   Schéma, fonctions métier, RLS, données de référence (7 migrations)
supabase/tests/        Simulation locale de Supabase + scénarios de validation
src/lib/api.ts         Contrat d'accès aux données (Supabase ou démo)
src/lib/supabase-api.ts  Implémentation production (RPC + RLS)
src/lib/demo-api.ts    Implémentation démonstration (mêmes règles, données locales)
src/pages/             Tableau de bord, Caisse, Ventes, Produits, Stocks, Clients, Garanties
docs/ARCHITECTURE.md   Décisions d'architecture et règles de gestion
```

Voir [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) pour le détail des choix techniques.
