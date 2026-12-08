/**
 * Lecture des fichiers CSV d'import (export Excel « CSV UTF-8 » ou Google Sheets).
 * - séparateur détecté sur la ligne d'en-tête : « ; » (Excel français), « , » ou tabulation ;
 * - guillemets et retours à la ligne dans les cellules gérés ;
 * - en-têtes normalisés (minuscules, sans accents, espaces → _) puis ramenés aux noms attendus.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '')
  const firstLine = src.split(/\r?\n/, 1)[0] ?? ''
  const count = (c: string) => firstLine.split(c).length - 1
  const sep = [';', ',', '\t'].sort((a, b) => count(b) - count(a))[0]
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

export const normalizeHeader = (h: string) =>
  h.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

/** Transforme le fichier en objets { colonne_attendue: valeur } ; renvoie aussi les colonnes inconnues. */
export function csvToObjects(text: string, aliases: Record<string, string>, expected: string[]) {
  const rows = parseCsv(text)
  if (rows.length < 2) return { rows: [] as Record<string, string>[], unknown: [] as string[], missing: expected.filter((e) => e) }
  const headers = rows[0].map((h) => { const n = normalizeHeader(h); return aliases[n] ?? n })
  const unknown = headers.filter((h) => !expected.includes(h))
  return {
    rows: rows.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? '').trim()]).filter(([h]) => expected.includes(h)))),
    unknown,
    missing: [] as string[],
  }
}

/** JJ/MM/AAAA, JJ-MM-AAAA ou AAAA-MM-JJ → AAAA-MM-JJ (sinon renvoyé tel quel pour que le serveur signale l'erreur). */
export function toIsoDate(v: string) {
  const s = v.trim()
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return s
}

export const CATALOG_COLUMNS = ['categorie', 'marque', 'nom', 'stockage', 'couleur', 'etat', 'sku', 'code_barres', 'prix_vente', 'prix_promo', 'cout', 'seuil_alerte', 'quantite', 'imei', 'serialise']
export const CATALOG_ALIASES: Record<string, string> = {
  category: 'categorie', marque_fabricant: 'marque', brand: 'marque', produit: 'nom', designation: 'nom', modele: 'nom', name: 'nom',
  capacite: 'stockage', memoire: 'stockage', storage: 'stockage', coloris: 'couleur', color: 'couleur', condition: 'etat',
  reference: 'sku', ref: 'sku', code_barre: 'code_barres', ean: 'code_barres', barcode: 'code_barres', prix: 'prix_vente', prix_de_vente: 'prix_vente',
  promo: 'prix_promo', cout_achat: 'cout', prix_achat: 'cout', prix_d_achat: 'cout', cout_d_achat: 'cout', cout_unitaire: 'cout',
  seuil: 'seuil_alerte', alerte: 'seuil_alerte', qte: 'quantite', quantity: 'quantite', stock: 'quantite', imeis: 'imei', imei1: 'imei',
  numeros_de_serie: 'imei', serie: 'imei', serialise_oui_non: 'serialise',
}
export const CATALOG_TEMPLATE = [
  CATALOG_COLUMNS.join(';'),
  'iPhone;Apple;iPhone 13;128 Go;Minuit;seconde main;IP13-128-MIN-SM;;265000;;220000;2;;356789012345671|356789012345689;',
  'Accessoires;IDEBA;Verre trempé iPhone 13;;;neuf;VT-IP13;;5000;;1200;10;40;;',
].join('\r\n')

export const CUSTOMER_COLUMNS = ['prenom', 'nom', 'telephone', 'telephone2', 'email', 'commune', 'adresse', 'date_naissance', 'notes', 'consentement']
export const CUSTOMER_ALIASES: Record<string, string> = {
  first_name: 'prenom', last_name: 'nom', nom_de_famille: 'nom', tel: 'telephone', phone: 'telephone', numero: 'telephone', whatsapp: 'telephone',
  telephone_2: 'telephone2', tel2: 'telephone2', mail: 'email', e_mail: 'email', quartier: 'commune', date_de_naissance: 'date_naissance',
  naissance: 'date_naissance', anniversaire: 'date_naissance', remarques: 'notes', accord_marketing: 'consentement', optin: 'consentement', opt_in: 'consentement',
}
export const CUSTOMER_TEMPLATE = [
  CUSTOMER_COLUMNS.join(';'),
  'Aya;Konan;0712345678;;;Cocody;Angré 8e tranche;14/03/1995;Cliente fidèle;oui',
].join('\r\n')
