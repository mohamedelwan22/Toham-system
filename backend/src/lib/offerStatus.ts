/**
 * حالات العرض المنتهية.
 *
 * العرض المعتمد أو المرفوض "مقفول": الساعة الإلزامية (72 ساعة) تتوقف، ولا
 * توجد متابعة "تالية" مستحقة، وصفحة العرض تبطل تعرض فورم المتابعة.
 * التعريف في مكان واحد حتى تتفق عليه كل الشاشات والمسارات.
 */
export const DECIDED_OFFER_STATUSES = ['approved', 'rejected'] as const;

export function isOfferDecided(status: string): boolean {
  return status === 'approved' || status === 'rejected';
}
