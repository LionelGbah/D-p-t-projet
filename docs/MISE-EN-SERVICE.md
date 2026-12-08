# Mise en service d'IDEBA OS

Ce guide décrit, dans l'ordre, la mise en production d'IDEBA OS pour la boutique de Treichville avant la phase d'essai.
Comptez une demi-journée pour la partie technique (étapes 1 à 7), puis une journée pour la reprise des données (étape 8), idéalement un dimanche ou après la fermeture.

> Règle de sécurité permanente : la clé `service_role` de Supabase et les jetons Shopify ne vont **que** dans les secrets des Edge Functions.
> Ils ne figurent jamais dans le fichier `.env` du navigateur, ni dans le dépôt (qui est public), ni dans un message.

## 1. Prérequis

- Un compte Supabase avec un projet sur l'offre **Pro**. Elle est nécessaire pour les sauvegardes à un instant donné (PITR) ; choisissez la région la plus proche d'Abidjan disponible, par exemple Europe de l'Ouest.
- Node.js 20 ou plus récent et `npx` sur l'ordinateur qui fait l'installation.
- Un hébergement de site statique en HTTPS (Vercel, Netlify, Cloudflare Pages…). Le HTTPS est obligatoire pour installer l'application (PWA).
- L'adresse e-mail du directeur, et celles des employés qui auront un compte.
- Pour Shopify : un accès administrateur à la boutique idebatech.com.

## 2. Base de données

Toutes les commandes se lancent depuis le dossier du projet (`git clone` du dépôt, branche `main`), sur un ordinateur avec Node.js 20 ou plus. Le fichier `supabase/config.jsonc` du dépôt contient déjà la configuration nécessaire.

```bash
npx supabase login
```

```bash
npx supabase link --project-ref <reference-du-projet>
```

```bash
npx supabase db push
```

`link` demande le mot de passe de la base, choisi à la création du projet. `db push` affiche la liste des migrations et demande une confirmation.

Les 18 migrations de `supabase/migrations/` s'appliquent dans l'ordre. Elles créent :

- le schéma et les fonctions métier ;
- la sécurité par ligne (RLS) ;
- les autorisations ;
- l'espace de stockage `justificatifs` (photos de factures de dépenses).

La première migration fixe explicitement les droits des rôles de l'API : le schéma ne dépend donc pas du réglage « exposition automatique des nouvelles tables » du projet.

Avant chaque mise à jour de la base de production, vérifiez les migrations en local avec :

```bash
./scripts/db-test.sh
```

Ce script rejoue les 250 contrôles sur une base vierge.

## 3. Authentification

Dans **Authentication → Sign In / Providers → Email** :

1. **Désactivez « Allow new users to sign up »**. Seuls le directeur (étape 4) et les employés invités depuis l'application peuvent avoir un compte.
2. Laissez « Confirm email » activé.

Dans **Authentication → URL Configuration** :

1. Dans « Site URL », mettez l'adresse définitive de l'application, par exemple `https://os.idebatech.com`.
2. Ajoutez cette même adresse dans « Redirect URLs ». Les liens d'invitation et « Mot de passe oublié » y renvoient : l'application affiche alors l'écran « Choisissez votre mot de passe ».

Dans **Authentication → Emails → SMTP Settings**, configurez un serveur d'envoi, par exemple l'adresse de la boutique ou un service transactionnel. Sans SMTP personnel, Supabase limite fortement le nombre d'e-mails d'invitation.

## 4. Compte du directeur et initialisation de l'entreprise

1. Dans **Authentication → Users → Add user**, créez le compte du directeur avec son e-mail et un mot de passe robuste. Copiez son identifiant (UUID).
2. Dans **SQL Editor** (rôle `postgres`), exécutez une seule fois :

   ```sql
   select public.bootstrap_organization('IDEBA TECH', '<uuid-du-directeur>', '<Nom du directeur>');
   ```

   Cette commande crée :
   - la boutique de Treichville ;
   - les 5 rôles par défaut ;
   - les 13 catégories ;
   - les comptes de trésorerie : Caisse, Orange Money, MTN MoMo, Wave et Banque ;
   - les règles de garantie (iPhone neuf : constructeur + 6 mois boutique) ;
   - les paramètres : remise maximale 0 %, pas de TVA.

   La commande renvoie l'identifiant de l'organisation. **Notez-le** : c'est `IDEBA_ORG_ID`, demandé à l'étape 6.

3. Si vous l'avez perdu, retrouvez-le avec :

   ```sql
   select id, name from public.organizations;
   ```

## 5. Edge Functions

```bash
npx supabase functions deploy invite-employee --use-api
```

```bash
npx supabase functions deploy shopify-sync --use-api
```

```bash
npx supabase functions deploy shopify-webhook --use-api --no-verify-jwt
```

`--use-api` prépare les fonctions sur les serveurs de Supabase : Docker n'est pas nécessaire sur votre ordinateur.

- `invite-employee` et `shopify-sync` vérifient le jeton de l'utilisateur connecté et ses autorisations (`employees.manage`, `settings.manage`).
- `shopify-webhook` est appelée par Shopify, sans utilisateur connecté. Elle n'accepte que les requêtes dont la signature HMAC est valide.
- `SUPABASE_URL`, `SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY` sont fournis automatiquement aux fonctions : ne les définissez pas vous-même.

## 6. Shopify (idebatech.com)

1. Dans l'administration Shopify : **Paramètres → Applications → Développer des applications**, créez une application « IDEBA OS ».
2. Accordez-lui les accès Admin API suivants : `read_orders`, `read_products`, `read_inventory`, `write_inventory`.
3. Installez l'application et copiez le **jeton d'accès Admin API**. Il n'est affiché qu'une fois.
4. Récupérez l'identifiant de l'emplacement de stock (**Paramètres → Emplacements**). C'est le nombre à la fin de l'adresse de la page de l'emplacement.
5. Dans **Paramètres → Notifications → Webhooks**, créez un webhook avec :
   - l'événement « Création de commande » ;
   - le format JSON ;
   - l'URL `https://<reference-du-projet>.supabase.co/functions/v1/shopify-webhook`.

   Copiez la clé de signature affichée sous la liste des webhooks.
6. Enregistrez les secrets. Les valeurs se saisissent dans votre terminal, jamais dans un fichier versionné :

   ```bash
   npx supabase secrets set IDEBA_ORG_ID=<id-organisation> SHOPIFY_SHOP=<boutique>.myshopify.com SHOPIFY_LOCATION_ID=<id-emplacement>
   ```

   ```bash
   npx supabase secrets set SHOPIFY_ADMIN_TOKEN=<jeton-admin> SHOPIFY_WEBHOOK_SECRET=<cle-de-signature>
   ```

7. **Les SKU des variantes Shopify doivent être identiques aux références (SKU) d'IDEBA OS.**
   - Une commande web dont le SKU est inconnu arrive avec la mention « à associer » et ne peut pas être confirmée avant d'avoir été associée.
   - Lors de la publication des stocks, les SKU absents de Shopify sont signalés.
8. Testez :
   - passez une commande test sur le site : elle doit apparaître dans **Commandes & livraisons** ;
   - cliquez sur **Paramètres → Shopify → Publier les stocks** : les quantités disponibles (stock moins réservations) doivent apparaître dans Shopify.

## 7. Application web (Vercel)

1. Sur [vercel.com](https://vercel.com), connectez-vous avec votre compte GitHub, puis **Add New → Project** et importez le dépôt `d-p-t-projet`.
2. Vercel lit le fichier `vercel.json` du dépôt : construction `npm run build`, dossier `dist`, renvoi de toutes les adresses vers l'application. Ne changez rien à ces réglages.
3. Dans **Environment Variables**, ajoutez **uniquement** :
   - `VITE_SUPABASE_URL` : l'URL du projet (Supabase → **Project Settings → API**) ;
   - `VITE_SUPABASE_ANON_KEY` : la clé `anon` / publishable, jamais la clé `service_role`.
4. Cliquez sur **Deploy**. Chaque fusion dans `main` republie ensuite l'application automatiquement.
5. Notez l'adresse obtenue (`https://….vercel.app`). Pour une adresse propre comme `os.idebatech.com`, utilisez **Settings → Domains** dans Vercel, puis ajoutez l'enregistrement DNS indiqué chez le gestionnaire du domaine (Shopify → Paramètres → Domaines si le domaine y est géré).
6. Reportez cette adresse dans Supabase (étape 3 : « Site URL » et « Redirect URLs »).
7. Ouvrez l'adresse, connectez-vous avec le compte du directeur, puis installez l'application sur chaque poste. Dans Chrome ou Edge, utilisez « Installer IDEBA OS » ; sur téléphone, « Ajouter à l'écran d'accueil ».

Une connexion internet est nécessaire pour enregistrer une opération. Le mode hors ligne affiche seulement l'interface. Prévoyez une connexion de secours (partage 4G) à la caisse.

## 8. Sauvegardes

1. Dans **Database → Backups**, activez le **Point-in-Time Recovery** avec 7 jours au minimum.
2. **Testez une restauration avant l'essai** (scénario 17 du cahier des charges) :
   - restaurez la base dans un projet de test, à une heure donnée ;
   - vérifiez qu'une vente faite juste avant cette heure est présente, et qu'une vente faite juste après est absente ;
   - consignez la date du test et sa durée.
3. Chaque semaine, exportez les rapports (Rapports → CSV) et la liste des clients sur un support externe. Cela s'ajoute aux sauvegardes Supabase.

## 9. Reprise des données (la veille du démarrage)

Respectez cet ordre : chaque étape s'appuie sur la précédente.

| # | Où | Quoi | Qui |
|---|---|---|---|
| 1 | Paramètres → Entreprise | Raison sociale, téléphone, adresse, e-mail, RCCM. Ces informations sont imprimées sur les reçus et les pro forma. Vérifiez que la remise maximale est bien à **0 %**. Déposez ensuite l'image du **cachet et de la signature** (bloc « Cachet et signature ») : elle s'imprime sur tous les documents. | Directeur |
| 2 | Paramètres → Garanties | Relisez les durées et le texte des conditions imprimées (iPhone neuf : Apple + 6 mois boutique). Ajoutez au besoin des règles par catégorie, par exemple Samsung ou Montres. | Directeur |
| 3 | Paramètres → Rôles | Relisez les autorisations de chaque rôle. Décidez si le caissier peut consulter et ouvrir les dossiers SAV (`service.view`, `service.manage`). | Directeur |
| 4 | Équipe → Inviter | Un compte par personne, avec un rôle et un taux de commission. Les comptes ne se partagent jamais. | Directeur |
| 5 | Achats → Fournisseurs | Fournisseurs habituels : nom, téléphone, pays. Par défaut, seul le directeur a l'autorisation `suppliers.manage` ; il peut la donner au gestionnaire de stock à l'étape 3. | Directeur |
| 6 | **Inventaire physique** | Comptez tout le stock, et scannez ou recopiez l'IMEI de chaque appareil, la boutique étant fermée. | Gestionnaire de stock + directeur |
| 7 | Produits → **Importer** | Fichier catalogue avec stock d'ouverture (modèle téléchargeable dans la fenêtre d'import). Lancez d'abord la vérification, corrigez les lignes signalées, puis importez. Le coût d'achat est obligatoire pour calculer des marges justes. | Gestionnaire de stock |
| 8 | Clients → **Importer** | Fichier clients : nom, téléphone, anniversaire, consentement WhatsApp. Un numéro déjà connu est ignoré. | Responsable commercial |
| 9 | Finances → Trésorerie → Comptage | Saisissez le solde réel de la caisse et de chaque compte mobile money ou bancaire à l'ouverture. Ce solde de départ sert de référence pour les comptages suivants. | Comptable |
| 10 | Paramètres → Shopify | Publiez les stocks une première fois et vérifiez trois produits sur le site. | Directeur |

**Contrôle après import :**

- Le rapport **Rapports → Stock** donne la valeur au coût et le nombre d'unités : comparez-les au comptage physique.
- Tirez au hasard 10 IMEI et vérifiez-les avec **Garanties & SAV → Recherche**.

> Créances anciennes : les dettes clients antérieures au démarrage ne sont pas reprises automatiquement. Tenez-les sur la liste papier existante jusqu'à leur règlement, ou enregistrez chacune comme une vente à crédit datée du jour avec la mention « Reprise solde antérieur ». Ce choix revient au directeur.

## 10. Liste de contrôle avant ouverture

- [ ] L'inscription libre est désactivée et chaque employé a son propre compte.
- [ ] La clé `service_role` n'apparaît que dans Supabase (vérifiez qu'aucun fichier `.env` n'est versionné avec la commande `git status`).
- [ ] Le PITR est actif et une restauration a été testée.
- [ ] Les Edge Functions sont déployées et les secrets Shopify enregistrés ; une commande test web a été reçue.
- [ ] L'en-tête des reçus et le cachet sont corrects, et un reçu test a été imprimé sur l'imprimante de la boutique.
- [ ] Le stock d'ouverture a été importé et le contrôle par échantillon d'IMEI est réalisé.
- [ ] Le solde d'ouverture de chaque compte de trésorerie est saisi.
- [ ] La connexion internet de secours est testée sur le poste caisse.
- [ ] Le [plan d'essai](PLAN-ESSAI.md) a été imprimé et remis à chaque participant.
