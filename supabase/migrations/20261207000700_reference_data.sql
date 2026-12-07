-- =====================================================================
-- IDEBA OS — Migration 0007 : référentiel des permissions et
-- initialisation d'une organisation (rôles, catégories, comptes,
-- règles de garantie, paramètres).
-- =====================================================================

insert into public.permissions (code, module, description, is_sensitive) values
  ('dashboard.view',            'dashboard', 'Voir le tableau de bord', false),
  ('products.view',             'products',  'Consulter le catalogue et les disponibilités', false),
  ('products.manage',           'products',  'Créer, modifier, archiver des produits', false),
  ('products.cost.view',        'products',  'Voir les prix d''achat, coûts et valeur du stock', true),
  ('products.import',           'products',  'Importer / exporter le catalogue', false),
  ('stock.view',                'stock',     'Consulter les mouvements de stock', false),
  ('stock.entry',               'stock',     'Enregistrer des entrées de marchandises', false),
  ('stock.adjust',              'stock',     'Régulariser le stock (ajustement, casse)', true),
  ('stock.reserve',             'stock',     'Réserver / libérer des produits', false),
  ('stock.inventory',           'stock',     'Réaliser et valider un inventaire', true),
  ('stock.transfer',            'stock',     'Transférer du stock entre boutiques', false),
  ('suppliers.view',            'purchases', 'Consulter les fournisseurs', false),
  ('suppliers.manage',          'purchases', 'Gérer les fournisseurs', false),
  ('purchases.view',            'purchases', 'Consulter les achats', false),
  ('purchases.manage',          'purchases', 'Créer / modifier des commandes fournisseurs', false),
  ('purchases.receive',         'purchases', 'Réceptionner des marchandises', false),
  ('purchases.pay',             'purchases', 'Payer les fournisseurs', true),
  ('sales.view',                'sales',     'Consulter les ventes', false),
  ('sales.create',              'sales',     'Réaliser des ventes (caisse)', false),
  ('sales.credit',              'sales',     'Vendre à crédit / avec acompte', true),
  ('sales.discount.override',   'sales',     'Dépasser la remise maximale autorisée', true),
  ('sales.cancel',              'sales',     'Annuler une vente', true),
  ('payments.collect',          'sales',     'Encaisser des paiements', false),
  ('customers.view',            'customers', 'Consulter les clients', false),
  ('customers.manage',          'customers', 'Créer / modifier des fiches clients', false),
  ('customers.export',          'customers', 'Exporter la base clients', true),
  ('warranties.view',           'care',      'Consulter les garanties', false),
  ('service.view',              'care',      'Consulter les dossiers SAV', false),
  ('service.manage',            'care',      'Gérer les dossiers SAV et réclamations', false),
  ('orders.view',               'orders',    'Consulter les commandes', false),
  ('orders.manage',             'orders',    'Gérer les commandes et livraisons', false),
  ('finance.view',              'finance',   'Voir finances, trésorerie, marges', true),
  ('finance.expenses.create',   'finance',   'Enregistrer des dépenses', false),
  ('finance.expenses.cancel',   'finance',   'Annuler une dépense', true),
  ('finance.treasury.manage',   'finance',   'Gérer les comptes et virements internes', true),
  ('employees.view',            'team',      'Consulter les employés et performances', false),
  ('employees.manage',          'team',      'Gérer les employés, objectifs, commissions', true),
  ('reports.sales',             'reports',   'Rapports commerciaux', false),
  ('reports.finance',           'reports',   'Rapports financiers', true),
  ('reports.export',            'reports',   'Exporter les rapports (PDF, Excel, CSV)', false),
  ('settings.manage',           'settings',  'Paramètres de l''entreprise', true),
  ('settings.roles',            'settings',  'Gérer rôles et autorisations', true),
  ('settings.warranties',       'settings',  'Configurer les règles de garantie', true),
  ('audit.view',                'settings',  'Consulter le journal d''audit', true)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------
-- Initialisation d'une organisation (exécutée avec la clé service_role)
-- ---------------------------------------------------------------------
create or replace function public.bootstrap_organization(p_org_name text, p_admin_user_id uuid, p_admin_name text,
                                                         p_store_name text default 'Boutique Treichville')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_org uuid; v_store uuid; v_admin_role uuid; v_role uuid; v_cat uuid;
  r record;
begin
  insert into public.organizations (name, currency) values (p_org_name, 'XOF') returning id into v_org;
  insert into public.stores (org_id, code, name, address) values (v_org, 'TRE', p_store_name, 'Treichville, Abidjan')
  returning id into v_store;

  -- Rôles par défaut (§4 du cahier des charges) — personnalisables ensuite
  for r in select * from (values
    ('admin',      'Administrateur / Directeur', null::text[]),
    ('sales_lead', 'Responsable commercial', array['dashboard.view','products.view','products.manage','stock.view','stock.reserve',
        'sales.view','sales.create','sales.credit','payments.collect','customers.view','customers.manage',
        'warranties.view','service.view','service.manage','orders.view','orders.manage','reports.sales','reports.export']),
    ('stock_keeper','Gestionnaire de stock', array['dashboard.view','products.view','products.manage','products.import',
        'products.cost.view','stock.view','stock.entry','stock.adjust','stock.reserve','stock.inventory','stock.transfer',
        'suppliers.view','purchases.view','purchases.receive']),
    ('cashier',    'Caissier / Vendeur', array['dashboard.view','products.view','sales.view','sales.create','payments.collect',
        'customers.view','customers.manage','warranties.view','stock.reserve']),
    ('accountant', 'Comptable / Gestionnaire financier', array['dashboard.view','products.view','products.cost.view','sales.view',
        'payments.collect','purchases.view','purchases.pay','suppliers.view','finance.view','finance.expenses.create',
        'finance.expenses.cancel','finance.treasury.manage','reports.finance','reports.sales','reports.export'])
  ) as t(code, name, perms) loop
    insert into public.roles (org_id, code, name, is_system) values (v_org, r.code, r.name, true) returning id into v_role;
    if r.code = 'admin' then
      v_admin_role := v_role;
      insert into public.role_permissions select v_role, code from public.permissions;
    else
      insert into public.role_permissions select v_role, unnest(r.perms);
    end if;
  end loop;

  insert into public.profiles (id, org_id, store_id, role_id, full_name)
  values (p_admin_user_id, v_org, v_store, v_admin_role, p_admin_name);
  insert into public.employees (org_id, store_id, profile_id, full_name, job_title)
  values (v_org, v_store, p_admin_user_id, p_admin_name, 'Directeur');

  -- Catégories initiales (§ Module 2)
  insert into public.categories (org_id, name, slug, sort_order, is_serialized_default) values
    (v_org, 'iPhone', 'iphone', 1, true), (v_org, 'Samsung', 'samsung', 2, true),
    (v_org, 'Google Pixel', 'google-pixel', 3, true), (v_org, 'Huawei', 'huawei', 4, true),
    (v_org, 'Autres téléphones', 'autres-telephones', 5, true), (v_org, 'Tablettes', 'tablettes', 6, true),
    (v_org, 'Ordinateurs', 'ordinateurs', 7, true), (v_org, 'Montres', 'montres', 8, true),
    (v_org, 'Audio et sons', 'audio', 9, false), (v_org, 'Caméras', 'cameras', 10, true),
    (v_org, 'Jeux', 'jeux', 11, false), (v_org, 'Chargeurs', 'chargeurs', 12, false),
    (v_org, 'Accessoires', 'accessoires', 13, false);

  -- Règles de garantie initiales (modifiables par la direction)
  select id into v_cat from public.categories where org_id = v_org and slug = 'iphone';
  insert into public.warranty_rules (org_id, name, category_id, condition, duration_months, warranty_type, conditions_text) values
    (v_org, 'iPhone neuf scellé', v_cat, 'new', 6, 'manufacturer+shop', 'Garantie constructeur Apple (12 mois, prise en charge par Apple) + garantie boutique IDEBA TECH de 6 mois à compter de la date d''achat.'),
    (v_org, 'iPhone quasi neuf', v_cat, 'like_new', 3, 'shop', 'Garantie boutique 3 mois. Exclut casse, oxydation, ouverture par un tiers.'),
    (v_org, 'iPhone seconde main', v_cat, 'used', 1, 'shop', 'Garantie boutique 1 mois. Exclut casse, oxydation, ouverture par un tiers.');
  select id into v_cat from public.categories where org_id = v_org and slug = 'ordinateurs';
  insert into public.warranty_rules (org_id, name, category_id, duration_months, warranty_type, conditions_text) values
    (v_org, 'Ordinateurs', v_cat, 6, 'shop', 'Garantie boutique 6 mois.');
  insert into public.warranty_rules (org_id, name, duration_months, warranty_type, conditions_text) values
    (v_org, 'Défaut — autres produits', 1, 'shop', 'Garantie boutique 1 mois (durée configurable par catégorie ou produit).');

  -- Comptes de trésorerie
  insert into public.financial_accounts (org_id, store_id, name, account_type) values
    (v_org, v_store, 'Caisse boutique', 'cash'), (v_org, null, 'Orange Money', 'orange_money'),
    (v_org, null, 'MTN MoMo', 'mtn_momo'), (v_org, null, 'Wave', 'wave'), (v_org, null, 'Banque', 'bank');

  -- Catégories de dépenses
  insert into public.expense_categories (org_id, name, is_cogs) values
    (v_org, 'Loyer', false), (v_org, 'Salaires', false), (v_org, 'Transport', false), (v_org, 'Électricité', false),
    (v_org, 'Internet', false), (v_org, 'Publicité', false), (v_org, 'Approvisionnement', true),
    (v_org, 'Frais bancaires', false), (v_org, 'Autres charges', false);

  insert into public.settings (org_id, key, value) values
    (v_org, 'sales.max_discount_percent', '0'),   -- décision DG : aucune remise sans son accord
    (v_org, 'company.slogan', '"L''innovation à votre portée."'),
    (v_org, 'company.website', '"https://idebatech.com"'),
    (v_org, 'tax.vat_registered', 'false'),   -- non assujettie : pas de TVA sur les reçus
    (v_org, 'tax.vat_rate', '0'),
    (v_org, 'receipt.footer', '"Merci pour votre confiance — IDEBA TECH"');
  return v_org;
end $$;

revoke execute on function public.bootstrap_organization(text, uuid, text, text) from public, anon, authenticated;
