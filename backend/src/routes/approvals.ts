import { Router } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { dayBound, storedDay } from '../lib/day';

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
  districtId: string;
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

  const approvals = await prisma.approval.findMany({
    where,
    orderBy: [{ approvedAt: 'desc' }, { offer: { offerNo: 'desc' } }],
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
  });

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
      districtId: approval.offer.lead.district.id,
      districtName: approval.offer.lead.district.name,
      approvedAmount,
      approvedAt: storedDay(approval.approvedAt),
      installmentsCount: approval.installmentsCount,
      paymentsCount: approval.offer.payments.length,
      collected,
      remaining: Math.max(0, approvedAmount - collected),
      status: rowStatus(collected, approvedAmount, approval.offer.payments.length),
    };
  });

  const summary = rows.reduce(
    (acc, row) => ({
      count: acc.count + 1,
      approvedTotal: acc.approvedTotal + row.approvedAmount,
      collectedTotal: acc.collectedTotal + row.collected,
      remainingTotal: acc.remainingTotal + row.remaining,
    }),
    { count: 0, approvedTotal: 0, collectedTotal: 0, remainingTotal: 0 }
  );

  res.json({ success: true, data: { rows, summary } });
});

export default router;
