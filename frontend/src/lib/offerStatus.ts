/**
 * العرض المعتمد أو المرفوض "مقفول": لا متابعة تالية مستحقة ولا فورم متابعة.
 * التعريف في مكان واحد حتى لا تختلف الشاشات في تفسير الحالة.
 */
export const DECIDED_OFFER_STATUSES = ['approved', 'rejected'] as const;

export function isOfferDecided(status: string): boolean {
  return status === 'approved' || status === 'rejected';
}
