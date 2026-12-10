import { Router } from 'express';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { reminderDue } from '../lib/rule72';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const auth = req.auth!;
  const repId = auth.role === 'admin' ? (req.query.repId as string | undefined) : auth.repId ?? '__none__';

  const offerWhere = repId ? { lead: { repId } } : {};
  const oppWhere = repId ? { repId } : {};

  const [approved, target, pendingOffers, notesDue, todaysVisits, districts] = await Promise.all([
    prisma.approval.findMany({
      where: { offer: offerWhere },
      select: { approvedAmount: true },
    }),
    repId ? prisma.rep.findUnique({ where: { id: repId }, select: { targetAmount: true } }) : null,
    prisma.offer.findMany({
      where: { ...offerWhere, status: { in: ['sent', 'followup_1', 'followup_2', 'followup_3'] } },
      include: { followups: { select: { seq: true, date: true } } },
    }),
    prisma.note.count({ where: { status: { in: ['due', 'late'] } } }),
    prisma.opportunity.findMany({
      where: {
        ...oppWhere,
        visitDate: { gte: startOfDay(new Date()), lte: endOfDay(new Date()) },
      },
      include: { district: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 10,
    }),
    prisma.district.findMany({
      where: repId ? { repId } : {},
      select: { id: true, name: true, plannedVisitDate: true },
    }),
  ]);

  const approvedTotal = approved.reduce((sum, a) => sum + Number(a.approvedAmount), 0);
  const targetAmount = target?.targetAmount ? Number(target.targetAmount) : 0;
  const achievement = targetAmount > 0 ? (approvedTotal / targetAmount) * 100 : 0;
  const overdue = pendingOffers.filter((o) => reminderDue(o.sentAt, o.followups)).length;

  res.json({
    success: true,
    data: {
      approvedTotal,
      targetAmount,
      achievement,
      pendingOffers: pendingOffers.length,
      overdueOffers: overdue,
      notesDue,
      todaysVisits,
      plannedDistricts: districts.filter((d) => d.plannedVisitDate),
    },
  });
});

function startOfDay(d: Date) {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
}
function endOfDay(d: Date) {
  const c = new Date(d);
  c.setHours(23, 59, 59, 999);
  return c;
}

export default router;
