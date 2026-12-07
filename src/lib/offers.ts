/**
 * Offres sur mesure pour les anniversaires et relances clients.
 * Règles simples et explicables : chaque suggestion dit pourquoi elle est proposée.
 * Aucune remise n'est promise ici : toute remise reste une décision du Directeur général.
 */
import type { BirthdayCandidate, CrmSettings } from './types'

export const DEFAULT_CRM: CrmSettings = {
  birthdayOffer: 'un verre trempé offert pour tout achat en boutique ce mois-ci',
  birthdayMessage:
    "Joyeux anniversaire {prenom} ! Toute l'équipe IDEBA TECH vous souhaite une excellente année. Pour l'occasion : {offre}. À très vite en boutique à Treichville !",
}

export type Segment = 'vip' | 'regular' | 'occasional' | 'prospect'
export const segmentLabel: Record<Segment, string> = { vip: 'VIP', regular: 'Régulier', occasional: 'Occasionnel', prospect: 'Sans achat' }

export function segmentOf(c: { purchases: number; totalSpent: number }): Segment {
  if (c.totalSpent >= 1_000_000 || c.purchases >= 5) return 'vip'
  if (c.purchases >= 3) return 'regular'
  if (c.purchases >= 1) return 'occasional'
  return 'prospect'
}

export interface Suggestion { title: string; reason: string; sentence: string }

const PHONE_CATEGORIES = ['iphone', 'samsung', 'google-pixel', 'huawei', 'autres-telephones']
const monthsSince = (iso: string, now: Date) => Math.floor((now.getTime() - new Date(iso).getTime()) / (30.44 * 86_400_000))
const shortLabel = (label: string) => label.split(' ').slice(0, 3).join(' ')

/** Suggestions classées de la plus pertinente à la moins pertinente. */
export function suggestOffers(c: BirthdayCandidate, now = new Date()): Suggestion[] {
  const out: Suggestion[] = []
  const phone = c.devices.find((d) => PHONE_CATEGORIES.includes(d.category))
  if (phone && monthsSince(phone.soldAt, now) >= 18) {
    const m = monthsSince(phone.soldAt, now)
    out.push({ title: `Reprise de son ${shortLabel(phone.label)}`, reason: `Téléphone acheté il y a ${m} mois`,
      sentence: `Votre ${shortLabel(phone.label)} a maintenant ${m} mois : nous pouvons l'estimer en reprise pour un modèle plus récent.` })
  }
  const recent = c.devices.find((d) => monthsSince(d.soldAt, now) < 6)
  if (recent) {
    out.push({ title: `Accessoires pour son ${shortLabel(recent.label)}`, reason: 'Appareil acheté il y a moins de 6 mois',
      sentence: `Nous avons les accessoires assortis à votre ${shortLabel(recent.label)} : coque, verre trempé, chargeur rapide.` })
  }
  if (c.nextWarrantyExpiry) {
    const days = Math.round((new Date(c.nextWarrantyExpiry).getTime() - now.getTime()) / 86_400_000)
    if (days <= 60) {
      const d = new Date(c.nextWarrantyExpiry).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })
      out.push({ title: 'Contrôle avant fin de garantie', reason: `Garantie jusqu'au ${d}`,
        sentence: `Votre garantie IDEBA TECH court jusqu'au ${d} : passez en boutique pour un contrôle gratuit de votre appareil.` })
    }
  }
  const seg = segmentOf(c)
  if (seg === 'vip') {
    out.push({ title: 'Avant-première nouveautés', reason: 'Client VIP', sentence: 'En tant que client fidèle, vous êtes invité à découvrir nos nouveautés en avant-première.' })
  }
  if (seg === 'prospect') {
    out.push({ title: 'Première visite en boutique', reason: 'Aucun achat enregistré', sentence: 'Nous serions ravis de vous accueillir en boutique pour vous conseiller.' })
  }
  return out
}

export function renderMessage(template: string, c: { firstName: string | null; lastName: string }, offer: string, extra?: string) {
  const text = template.replaceAll('{prenom}', c.firstName || c.lastName).replaceAll('{nom}', c.lastName).replaceAll('{offre}', offer)
  return extra ? `${text}\n\n${extra}` : text
}

/** Lien WhatsApp (Côte d'Ivoire : indicatif 225, numéros à 10 chiffres) */
export function waLink(phone: string, text?: string) {
  const digits = phone.replace(/\D/g, '')
  const intl = digits.startsWith('225') && digits.length > 10 ? digits : `225${digits.slice(-10)}`
  return `https://wa.me/${intl}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}
