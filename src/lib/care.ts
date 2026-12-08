import type { TicketStatus, TicketType } from './types'

/** Libellés et circuit des dossiers SAV (miroir de update_service_ticket). */
export const ticketStatusLabel: Record<TicketStatus, string> = {
  received: 'Déposé', diagnosing: 'Diagnostic', waiting_parts: 'Attente pièce', in_repair: 'En réparation',
  ready: 'Prêt à restituer', returned: 'Restitué', rejected: 'Refusé', closed: 'Clos',
}
export const ticketStatusTone: Record<TicketStatus, 'neutral' | 'blue' | 'green' | 'amber' | 'red'> = {
  received: 'neutral', diagnosing: 'blue', waiting_parts: 'amber', in_repair: 'blue', ready: 'green', returned: 'neutral', rejected: 'red', closed: 'neutral',
}
export const ticketTypeLabel: Record<TicketType, string> = {
  repair: 'Réparation', return: 'Retour', complaint: 'Réclamation', exchange: 'Échange',
}
/** Étapes suivantes possibles ; la restitution passe par une action dédiée. */
export const nextSteps: Partial<Record<TicketStatus, TicketStatus[]>> = {
  received: ['diagnosing', 'rejected'],
  diagnosing: ['in_repair', 'waiting_parts', 'ready', 'rejected'],
  waiting_parts: ['in_repair', 'rejected'],
  in_repair: ['ready', 'waiting_parts'],
  ready: ['in_repair'],
  rejected: ['diagnosing'],
}
export const stepAction: Partial<Record<TicketStatus, string>> = {
  diagnosing: 'Commencer le diagnostic', waiting_parts: 'En attente de pièce', in_repair: 'Lancer la réparation',
  ready: 'Marquer prêt', rejected: 'Refuser la prise en charge',
}
export const isOpen = (s: TicketStatus) => s !== 'returned' && s !== 'closed'
