import prisma from './prisma';

/**
 * أرقام العملاء اللي عليهم عرض مرفوض واحد على الأقل.
 *
 * البادج «رفض قبل كده» في صف الفرصة وفي صف العرض بيتحسب من هنا، فالقاعدة
 * واحدة في الشاشتين ومحتاجة استعلام واحد للصفحة كلها مش استعلام لكل صف.
 */
export async function phonesWithRejection(
  phones: Array<string | null | undefined>,
  repId?: string | null
): Promise<Set<string>> {
  const unique = [...new Set(phones.filter((phone): phone is string => Boolean(phone)))];
  if (unique.length === 0) return new Set();

  const rows = await prisma.offer.findMany({
    where: {
      status: 'rejected',
      lead: { phone: { in: unique }, ...(repId ? { repId } : {}) },
    },
    select: { lead: { select: { phone: true } } },
  });

  return new Set(rows.map((row) => row.lead.phone));
}
