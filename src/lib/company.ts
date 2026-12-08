import type { OrgSettings } from './types'

// Coordonnées imprimées sur les reçus (reprises du reçu numérique IDEBA TECH).
// Valeurs par défaut, remplacées par les paramètres de l'entreprise (Paramètres → Entreprise)
// dès la connexion ; un champ laissé vide conserve la valeur par défaut.
export const COMPANY = {
  name: 'IDEBA TECH',
  slogan: "L'innovation à votre portée",
  address: 'Treichville – Marché Samsung, Abidjan',
  phone: '07 59 992 988',
  web: 'idebatech.com',
  email: 'idebatech@gmail.com',
  /** Cachet et signature (URL de données), déposé dans Paramètres → Entreprise ; jamais versionné */
  stamp: null as string | null,
}

export function applyOrgSettings(s: OrgSettings) {
  const keep = (v: string | null | undefined, d: string) => (v && v.trim() ? v.trim() : d)
  COMPANY.name = keep(s.name, COMPANY.name)
  COMPANY.slogan = keep(s.slogan?.replace(/\.$/, ''), COMPANY.slogan)
  COMPANY.address = keep(s.address, COMPANY.address)
  COMPANY.phone = keep(s.phone, COMPANY.phone)
  COMPANY.web = keep(s.website?.replace(/^https?:\/\//, '').replace(/\/$/, ''), COMPANY.web)
  COMPANY.email = keep(s.email, COMPANY.email)
}
