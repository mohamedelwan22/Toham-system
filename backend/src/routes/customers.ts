import { Router } from 'express';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

const REJECTION_NOTE_PREFIX = 'سبب الرفض: ';

/**
 * تاريخ العميل الكامل على المنصة — للقراءة فقط.
 *
 * المفتاح هو رقم الجوال: العميل الواحد ممكن يكون له أكتر من صف عميل محتمل
 * (صف لكل تحويل)، والجوال هو اللي بيجمعهم. لو الجوال مش متسجل، الاسم يبقى
 * تلميحًا ثانويًا.
 *
 * المندوب بيشوف عملاءه هو بس، والمدير بيشوف كل حاجة — نفس قاعدة باقي الشاشات،
 * فالبيانات ما بتتسرّبش بين المناديب من شاشة جديدة.
 */
router.get('/history', async (req, res) => {
  const auth = req.auth!;
  const phone = String(req.query.phone ?? '').trim();
  const name = String(req.query.name ?? '').trim();

  if (!phone && !name) {
    res.status(400).json({ success: false, error: 'رقم الجوال أو اسم العميل مطلوب' });
    return;
  }

  const scope = auth.role === 'admin' ? {} : { repId: auth.repId ?? '__none__' };

  const leads = await prisma.lead.findMany({
    where: phone
      ? { phone, ...scope }
      : { clientName: { equals: name, mode: 'insensitive' }, ...scope },
    select: {
      id: true,
      clientName: true,
      phone: true,
      createdAt: true,
      district: { select: { name: true } },
      rep: { select: { name: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  const leadIds = leads.map((lead) => lead.id);

  const [offers, opportunities] = await Promise.all([
    leadIds.length === 0
      ? Promise.resolve([])
      : prisma.offer.findMany({
          where: { leadId: { in: leadIds } },
          select: {
            id: true,
            offerNo: true,
            amount: true,
            status: true,
            offerDate: true,
            sentAt: true,
            closedAt: true,
            rejectionCategory: true,
            lead: {
              select: { id: true, clientName: true, phone: true, rep: { select: { name: true } } },
            },
            approval: {
              select: { approvedAmount: true, approvedAt: true, installmentsCount: true },
            },
            payments: { select: { amount: true } },
          },
          orderBy: [{ offerDate: 'desc' }, { createdAt: 'desc' }],
        }),
    leadIds.length === 0
      ? Promise.resolve([])
      : prisma.opportunity.findMany({
          where: { leadId: { in: leadIds } },
          select: {
            id: true,
            name: true,
            status: true,
            visitDate: true,
            result: true,
            createdAt: true,
            district: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
  ]);

  // سبب الرفض محفوظ في سجل الحركة، والملاحظة القديمة احتياطي لسجلات ما قبله.
  const rejectionReasons = new Map<string, string>();
  const rejectedIds = offers
    .filter((offer) => offer.status === 'rejected')
    .map((offer) => offer.id);
  if (rejectedIds.length > 0) {
    const [logs, notes] = await Promise.all([
      prisma.auditLog.findMany({
        where: { entity: 'offer', entityId: { in: rejectedIds }, action: 'reject' },
        select: { entityId: true, newValue: true },
        orderBy: { at: 'asc' },
      }),
      prisma.note.findMany({
        where: {
          offerId: { in: rejectedIds },
          requiredAction: { startsWith: REJECTION_NOTE_PREFIX },
        },
        select: { offerId: true, requiredAction: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    for (const note of notes) {
      if (!note.offerId) continue;
      const text = note.requiredAction.slice(REJECTION_NOTE_PREFIX.length).trim();
      if (text) rejectionReasons.set(note.offerId, text);
    }
    for (const log of logs) {
      if (!log.newValue) continue;
      try {
        const value = JSON.parse(log.newValue) as { reason?: unknown } | null;
        if (typeof value?.reason === 'string' && value.reason.trim()) {
          rejectionReasons.set(log.entityId, value.reason.trim());
        }
      } catch {
        // سجلات قديمة مالهاش JSON صالح؛ الملاحظة اللي فوق كفاية.
      }
    }
  }

  const projects = offers
    .filter((offer) => offer.approval)
    .map((offer) => {
      const approvedAmount = Number(offer.approval!.approvedAmount);
      const collected = offer.payments.reduce((sum, payment) => sum + Number(payment.amount), 0);
      return {
        offerId: offer.id,
        offerNo: offer.offerNo,
        approvedAmount: offer.approval!.approvedAmount,
        approvedAt: offer.approval!.approvedAt,
        installmentsCount: offer.approval!.installmentsCount,
        collected,
        remaining: approvedAmount - collected,
      };
    });

  res.json({
    success: true,
    data: {
      found: leads.length > 0,
      matchedBy: phone ? 'phone' : 'name',
      customer: leads[0]
        ? {
            name: leads[0].clientName,
            phone: leads[0].phone,
            district: leads[0].district?.name ?? null,
          }
        : { name: phone ? null : name, phone: phone || null, district: null },
      rejectedBefore: offers.some((offer) => offer.status === 'rejected'),
      opportunities: opportunities.map((opportunity) => ({
        id: opportunity.id,
        name: opportunity.name,
        status: opportunity.status,
        visitDate: opportunity.visitDate,
        result: opportunity.result,
        createdAt: opportunity.createdAt,
        district: opportunity.district?.name ?? null,
      })),
      offers: offers.map((offer) => ({
        id: offer.id,
        offerNo: offer.offerNo,
        amount: offer.amount,
        status: offer.status,
        offerDate: offer.offerDate,
        sentAt: offer.sentAt,
        closedAt: offer.closedAt,
        rejectionCategory: offer.rejectionCategory,
        rejectionReason: rejectionReasons.get(offer.id) ?? null,
        repName: offer.lead.rep?.name ?? null,
        approved: Boolean(offer.approval),
      })),
      projects,
    },
  });
});

export default router;
