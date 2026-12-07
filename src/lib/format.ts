import type { Condition, MovementType, PaymentMethod, SalesChannel, SerialStatus } from './types'

const fcfa = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

/** 650000 → « 650 000 FCFA » */
export const money = (n: number | null | undefined) => (n == null ? '—' : `${fcfa.format(n)} FCFA`)
/** Format compact pour les axes : 1 250 000 → « 1,25 M » */
export const moneyShort = (n: number) =>
  Math.abs(n) >= 1_000_000 ? `${(n / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`
  : Math.abs(n) >= 1_000 ? `${Math.round(n / 1_000)} k` : String(n)
export const num = (n: number) => fcfa.format(n)

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const date = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })

export const conditionLabel: Record<Condition, string> = { new: 'Neuf', like_new: 'Quasi neuf', used: 'Seconde main' }
export const serialStatusLabel: Record<SerialStatus, string> = {
  available: 'Disponible', reserved: 'Réservé', sold: 'Vendu', returned: 'Retourné', in_service: 'En SAV', damaged: 'Endommagé',
}
export const paymentLabel: Record<PaymentMethod, string> = {
  cash: 'Espèces', orange_money: 'Orange Money', mtn_momo: 'MTN MoMo', wave: 'Wave', bank_transfer: 'Virement', card: 'Carte', other: 'Autre',
}
export const channelLabel: Record<SalesChannel, string> = {
  store: 'Boutique', website: 'Site web', whatsapp: 'WhatsApp', phone: 'Téléphone', social: 'Réseaux sociaux', other: 'Autre',
}
export const movementLabel: Record<MovementType, string> = {
  opening: 'Stock initial', purchase_in: 'Réception fournisseur', manual_in: 'Entrée', sale_out: 'Vente',
  sale_cancel_in: 'Annulation de vente', customer_return_in: 'Retour client', supplier_return_out: 'Retour fournisseur',
  transfer_out: 'Transfert sortant', transfer_in: 'Transfert entrant', adjustment_in: 'Régularisation +',
  adjustment_out: 'Régularisation −', inventory_gain: 'Inventaire +', inventory_loss: 'Inventaire −', damaged_out: 'Endommagé',
}

/** Compte de trésorerie associé par défaut à un moyen de paiement */
export const methodAccountType: Record<PaymentMethod, string> = {
  cash: 'cash', orange_money: 'orange_money', mtn_momo: 'mtn_momo', wave: 'wave', bank_transfer: 'bank', card: 'bank', other: 'cash',
}

export const variantLabel = (v: { productName: string; storage: string | null; color: string | null }) =>
  [v.productName, v.storage, v.color].filter(Boolean).join(' · ')
