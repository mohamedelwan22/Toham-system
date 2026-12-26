import { Router } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { storedDay } from '../lib/day';

const router = Router();
router.use(requireAuth);

/**
 * صفحة «الدفعات».
 *
 * صف لكل مشروع معتمد: المبلغ المعتمد، اللي اتقبض، والمتبقي على العميل،
 * وتفاصيل كل دفعة اتسجلت. الأرقام بتتحسب من جدول الدفعات في كل قراءة، فأي
 * دفعة تتسجل أو تتعدّل أو تتشال من شاشة العرض بتظهر هنا فورًا من غير أي
 * خطوة تحديث يدوية.
 */
router.get('/overview', async (req, res) => {
  const auth = req.auth!;
  const needle = String(req.query.q ?? '').trim();

  const leadWhere: Prisma.LeadWhereInput = {};
  if (auth.role !== 'admin') leadWhere.repId = auth.repId ?? '__none__';
  if (needle) {
    leadWhere.OR = [
      { clientName: { contains: needle, mode: 'insensitive' } },
      { phone: { contains: needle } },
    ];
  }

  const approvals = await prisma.approval.findMany({
    where: { offer: { lead: leadWhere, hidden: false } },
    orderBy: [{ approvedAt: 'desc' }],
    include: {
      offer: {
        include: {
          lead: {
            select: {
              clientName: true,
              phone: true,
              district: { select: { id: true, name: true } },
              opportunity: { select: { id: true, name: true } },
            },
          },
          payments: { orderBy: { seq: 'asc' } },
        },
      },
    },
  });

  const rows = approvals.map((approval) => {
    const approvedAmount = Number(approval.approvedAmount);
    const payments = approval.offer.payments.map((payment) => ({
      id: payment.id,
      seq: payment.seq,
      date: storedDay(payment.date),
      amount: Number(payment.amount),
      method: payment.method,
      note: payment.note,
    }));
    const collected = payments.reduce((sum, payment) => sum + payment.amount, 0);
    const lastPayment = payments.length > 0 ? payments[payments.length - 1] : null;
    return {
      offerId: approval.offerId,
      offerNo: approval.offer.offerNo,
      clientName: approval.offer.lead.clientName,
      phone: approval.offer.lead.phone,
      districtName: approval.offer.lead.district?.name ?? '—',
      opportunityName: approval.offer.lead.opportunity?.name ?? null,
      approvedAmount,
      approvedAt: storedDay(approval.approvedAt),
      installmentsCount: approval.installmentsCount,
      collected,
      remaining: Math.max(0, approvedAmount - collected),
      paymentsCount: payments.length,
      lastPaymentDate: lastPayment?.date ?? null,
      payments,
    };
  });

  const summary = rows.reduce(
    (acc, row) => ({
      count: acc.count + 1,
      approvedTotal: acc.approvedTotal + row.approvedAmount,
      collectedTotal: acc.collectedTotal + row.collected,
      remainingTotal: acc.remainingTotal + row.remaining,
      settledCount: acc.settledCount + (row.remaining <= 0.001 ? 1 : 0),
    }),
    { count: 0, approvedTotal: 0, collectedTotal: 0, remainingTotal: 0, settledCount: 0 }
  );

  res.json({ success: true, data: { rows, summary } });
});

export default router;
