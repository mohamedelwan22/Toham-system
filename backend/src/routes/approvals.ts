import { Router } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { dayBound, storedDay } from '../lib/day';
import { pageMeta, readPage } from '../lib/pagination';

const router = Router();
router.use(requireAuth);

/**
 * PRD §6.8 / FR-15 / T014 — the approved projects list.
 *
 * One row per approved offer with its approval date, and the four numbers the
 * screen prints under the table. The row status follows FR-17: how much of the
 * approved amount has been collected decides the badge.
 */
type ApprovalRow = {
  id: string;
  offerId: string;
  offerNo: string;
  clientName: string;
  opportunityName: string | null;
  phone: string;
  districtId: string | null;
  districtName: string;
  approvedAmount: number;
  approvedAt: string;
  installmentsCount: number;
  paymentsCount: number;
  collected: number;
  remaining: number;
  status: 'awaiting_first' | 'first_paid' | 'collecting' | 'complete';
};

function rowStatus(collected: number, approved: number, paymentsCount: number): ApprovalRow['status'] {
  if (collected >= approved - 0.001 && approved > 0) return 'complete';
  if (paymentsCount === 0) return 'awaiting_first';
  if (paymentsCount === 1) return 'first_paid';
  return 'collecting';
}

/**
 * ملخص التعميدات على كل الصفوف المطابقة، محسوب على الداتابيز باستعلام واحد
 * (بدل ما نقرا كل الصفوف في الذاكرة كل مرة) — ونفس تعريف «المتبقي» اللي
 * الشاشة بتستخدمه: (معتمد − محصّل) لكل عرض، وما ينزلش تحت الصفر.
 */
async function summaryOf(
  auth: { role: string; repId: string | null },
  filters: { from?: string; to?: string; districtId?: string }
): Promise<{ count: number; approvedTotal: number; collectedTotal: number; remainingTotal: number }> {
  const parts: Prisma.Sql[] = [];
  if (auth.role !== 'admin') parts.push(Prisma.sql`l."repId" = ${auth.repId ?? '__none__'}`);
  if (filters.districtId) parts.push(Prisma.sql`l."districtId" = ${filters.districtId}`);
  if (filters.from) parts.push(Prisma.sql`a."approvedAt" >= ${dayBound(filters.from)}`);
  if (filters.to) parts.push(Prisma.sql`a."approvedAt" <= ${dayBound(filters.to)}`);
  const whereSql = parts.length > 0 ? Prisma.sql`WHERE ${Prisma.join(parts, ' AND ')}` : Prisma.empty;

  const [row] = await prisma.$queryRaw<
    Array<{ count: number; approved: string; collected: string; remaining: string }>
  >`
    SELECT COUNT(*)::int AS count,
           COALESCE(SUM(a."approvedAmount"), 0)::text AS approved,
           COALESCE(SUM(COALESCE(p.paid, 0)), 0)::text AS collected,
           COALESCE(SUM(GREATEST(a."approvedAmount" - COALESCE(p.paid, 0), 0)), 0)::text AS remaining
    FROM approvals a
    JOIN offers o ON o.id = a."offerId"
    JOIN leads l ON l.id = o."leadId"
    LEFT JOIN (
      SELECT "offerId", SUM(amount) AS paid FROM payments GROUP BY "offerId"
    ) p ON p."offerId" = a."offerId"
    ${whereSql}
  `;

  return {
    count: Number(row?.count ?? 0),
    approvedTotal: Number(row?.approved ?? 0),
    collectedTotal: Number(row?.collected ?? 0),
    remainingTotal: Number(row?.remaining ?? 0),
  };
}

router.get('/', async (req, res) => {
  const auth = req.auth!;
  const { from, to, districtId } = req.query as Record<string, string | undefined>;

  const leadWhere: Prisma.LeadWhereInput = {};
  if (auth.role !== 'admin') leadWhere.repId = auth.repId ?? '__none__';
  if (districtId) leadWhere.districtId = districtId;

  const where: Prisma.ApprovalWhereInput = { offer: { lead: leadWhere } };
  if (from || to) {
    where.approvedAt = {
      ...(from ? { gte: dayBound(from) } : {}),
      ...(to ? { lte: dayBound(to) } : {}),
    };
  }

  const paging = readPage(req.query as Record<string, unknown>);
  const [approvals, total] = await Promise.all([
    prisma.approval.findMany({
    where,
    orderBy: [{ approvedAt: 'desc' }, { offer: { offerNo: 'desc' } }],
    ...(paging ? { skip: paging.skip, take: paging.take } : {}),
    include: {
      offer: {
        include: {
          lead: {
            include: {
              district: { select: { id: true, name: true } },
              opportunity: { select: { name: true } },
            },
          },
          payments: { select: { amount: true } },
        },
      },
    },
    }),
    paging ? prisma.approval.count({ where }) : Promise.resolve(0),
  ]);

  const rows: ApprovalRow[] = approvals.map((approval) => {
    const approvedAmount = Number(approval.approvedAmount);
    const collected = approval.offer.payments.reduce((sum, p) => sum + Number(p.amount), 0);
    return {
      id: approval.id,
      offerId: approval.offerId,
      offerNo: approval.offer.offerNo,
      clientName: approval.offer.lead.clientName,
      opportunityName: approval.offer.lead.opportunity?.name ?? null,
      phone: approval.offer.lead.phone,
      districtId: approval.offer.lead.districtId,
      districtName: approval.offer.lead.district?.name ?? '—',
      approvedAmount,
      approvedAt: storedDay(approval.approvedAt),
      installmentsCount: approval.installmentsCount,
      paymentsCount: approval.offer.payments.length,
      collected,
      remaining: Math.max(0, approvedAmount - collected),
      status: rowStatus(collected, approvedAmount, approval.offer.payments.length),
    };
  });

  // مع الترقيم، الملخص لازم يغطي كل الصفوف المطابقة مش الصفحة الحالية،
  // فبيتحسب من استعلام خفيف (المبالغ بس) بدل صفوف كاملة.
  const summary = paging
    ? await summaryOf(auth, { from, to, districtId })
    : rows.reduce(
        (acc, row) => ({
          count: acc.count + 1,
          approvedTotal: acc.approvedTotal + row.approvedAmount,
          collectedTotal: acc.collectedTotal + row.collected,
          remainingTotal: acc.remainingTotal + row.remaining,
        }),
        { count: 0, approvedTotal: 0, collectedTotal: 0, remainingTotal: 0 }
      );

  res.json({
    success: true,
    data: { rows, summary, ...(paging ? pageMeta(paging, total) : {}) },
  });
});

export default router;
