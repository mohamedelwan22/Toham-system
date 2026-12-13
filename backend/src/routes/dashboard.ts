import { Router } from 'express';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { reminderDue } from '../lib/rule72';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const auth = req.auth!;
  const repId =
    auth.role === 'admin' ? (req.query.repId as string | undefined) : (auth.repId ?? '__none__');

  const offerWhere = repId ? { lead: { repId } } : {};
  const oppWhere = repId ? { repId } : {};

  const nowDate = new Date();
  const year = Number(req.query.year) || nowDate.getFullYear();
  const month = Number(req.query.month) || nowDate.getMonth() + 1;

  // Derive due/late from reminderDate at read time (same logic as notes list displayStatus)
  const isDueOrLate = (note: { status: string; reminderDate: Date }) =>
    note.status !== 'done' && note.reminderDate < nowDate
      ? note.status === 'upcoming' ? 'late' : 'due'
      : note.status;

  const notesDueRaw = await prisma.note.findMany({
    where: { reminderDate: { lt: nowDate } },
    select: { status: true, reminderDate: true },
  });
  const notesDue = notesDueRaw.filter((n) => {
    const s = isDueOrLate(n);
    return s === 'due' || s === 'late';
  }).length;

  const [approved, target, pendingOffers, , todaysVisits, districts, payments] =
    await Promise.all([
      prisma.approval.findMany({
        where: { offer: offerWhere },
        select: { approvedAmount: true },
      }),
      repId
        ? prisma.target.findUnique({
            where: {
              representativeId_year_month: {
                representativeId: repId,
                year,
                month,
              },
            },
            select: { targetAmount: true },
          })
        : null,
      prisma.offer.findMany({
        where: {
          ...offerWhere,
          status: { in: ['sent', 'followup_1', 'followup_2', 'followup_3'] },
        },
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
      prisma.payment.findMany({
        where: { offer: offerWhere },
        select: { amount: true },
      }),
    ]);

  const approvedTotal = approved.reduce((sum, a) => sum + Number(a.approvedAmount), 0);
  const targetNum = target?.targetAmount ? Number(target.targetAmount) : 0;
  const collectedTotal = payments.reduce((sum, p) => sum + Number(p.amount), 0);
  const remainingTotal = Math.max(0, approvedTotal - collectedTotal);
  const hasTarget = targetNum > 0;
  const achievement = hasTarget ? (approvedTotal / targetNum) * 100 : null;
  const overdue = pendingOffers.filter((o) => reminderDue(o.sentAt, o.followups)).length;

  res.json({
    success: true,
    data: {
      approvedTotal,
      collectedTotal,
      remainingTotal,
      targetAmount: hasTarget ? targetNum : null,
      achievement,
      hasTarget,
      year,
      month,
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
