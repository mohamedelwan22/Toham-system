import { Router } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { elapsedHours, reminderDue } from '../lib/rule72';
import { clockInZone, storedDay, todayBounds } from '../lib/day';
import { reminderState } from '../lib/districtReminder';

const router = Router();
router.use(requireAuth);

const HOUR = 60 * 60 * 1000;
const PENDING_STATUSES = ['sent', 'followup_1', 'followup_2', 'followup_3'] as const;
const MAX_ACTION_ROWS = 50;
const CHART_MONTHS = 6;

type NeedsActionKey = 'deadline_passed' | 'issue_offer' | 'record_payment';

type NeedsActionRow = {
  id: string;
  type: 'offer';
  clientName: string;
  opportunityName: string | null;
  districtName: string;
  status: 'offer_sent' | 'draft' | 'approved';
  lastActionText: string;
  /// الإجراء المطلوب كنص مقروء، ومفتاحه عشان الشاشة تلوّن البادج حسب نوعه.
  actionLabel: string;
  actionKey: NeedsActionKey;
};

type TodaysWorkStatus = 'upcoming' | 'due' | 'late';
type TodaysWorkType = 'visit' | 'planned' | 'note' | 'followup';

type TodaysWorkRow = {
  id: string;
  type: TodaysWorkType;
  title: string;
  subtitle: string;
  time: string;
  status: TodaysWorkStatus;
};

type RepTodayRow = {
  repId: string;
  name: string;
  visitsToday: number;
  offersSentToday: number;
  notesDueToday: number;
  approvedTotal: number;
};

// حدود الشهر بـUTC: `approvedAt` مخزّن UTC، وبناء الحدود بتوقيت السيرفر كان
// بيزح الشهر يوم كامل على أي سيرفر غرب UTC.
function startOfMonth(year: number, month: number): Date {
  return new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
}

function startOfNextMonth(year: number, month: number): Date {
  return new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
}

function previousPeriod(year: number, month: number): { year: number; month: number } {
  const d = new Date(year, month - 2, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

function monthLabel(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function lastNMonths(
  year: number,
  month: number,
  count: number
): { year: number; month: number }[] {
  const out: { year: number; month: number }[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(year, month - 1 - i, 1);
    out.push({ year: d.getFullYear(), month: d.getMonth() + 1 });
  }
  return out;
}

/** Arabic counted noun: 1 → one, 2 → dual, 3-10 → plural, 11+ → singular accusative. */
function arabicUnit(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${n} ${few}`;
  return `${n} ${many}`;
}

function hoursText(hours: number): string {
  if (hours < 1) return 'قبل أقل من ساعة';
  return `قبل ${arabicUnit(hours, 'ساعة', 'ساعتين', 'ساعات', 'ساعة')}`;
}

function relativeText(from: Date, now: Date): string {
  const diff = now.getTime() - from.getTime();
  if (diff < HOUR) return 'الآن';
  const hours = Math.floor(diff / HOUR);
  if (hours < 24) return hoursText(hours);
  const days = Math.floor(hours / 24);
  if (days < 30) return `قبل ${arabicUnit(days, 'يوم', 'يومين', 'أيام', 'يومًا')}`;
  const months = Math.floor(days / 30);
  return `قبل ${arabicUnit(months, 'شهر', 'شهرين', 'أشهر', 'شهرًا')}`;
}

function clockText(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

const WORK_ORDER: Record<TodaysWorkStatus, number> = { late: 0, due: 1, upcoming: 2 };

router.get('/', async (req, res) => {
  const auth = req.auth!;
  const now = new Date();

  // Scope: a rep is always pinned to their own repId; an admin may pass repId,
  // and without one the admin sees every rep. null = all reps (admin only).
  const requestedRepId =
    typeof req.query.repId === 'string' && req.query.repId.length > 0 ? req.query.repId : null;
  const scopedRepId: string | null =
    auth.role === 'admin' ? requestedRepId : (auth.repId ?? '__none__');

  const rawYear = Number(req.query.year);
  const rawMonth = Number(req.query.month);
  const year =
    Number.isInteger(rawYear) && rawYear >= 2000 && rawYear <= 2100 ? rawYear : now.getFullYear();
  const month =
    Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12 ? rawMonth : now.getMonth() + 1;

  const periodStart = startOfMonth(year, month);
  const periodEnd = startOfNextMonth(year, month);
  const prev = previousPeriod(year, month);
  const prevStart = startOfMonth(prev.year, prev.month);
  const prevEnd = startOfNextMonth(prev.year, prev.month);
  const chartMonths = lastNMonths(year, month, CHART_MONTHS);
  const chartStart = startOfMonth(chartMonths[0].year, chartMonths[0].month);

  // Calendar-day bounds in the business timezone. Date columns compare against
  // `todayStart`/`todayEnd` as calendar dates, and the day's instants decide
  // what still counts as today for a timestamp.
  const { today, start: todayStart, end: todayEnd, dayStart, dayEnd } = todayBounds(now);

  // Every read below is scoped at the query level, never in the browser.
  const offerScope: Prisma.OfferWhereInput = scopedRepId ? { lead: { repId: scopedRepId } } : {};
  // العرض المخفي يخرج من قوائم اللوحة وعدّاداتها زي الفرصة المخفية. مبالغ
  // التعميد والتحصيل تفضل على offerScope كله: إخفاء عرض ما يمحاش مبلغ اتّعمد
  // أو فلوس اتقبضت.
  const visibleOfferScope: Prisma.OfferWhereInput = { ...offerScope, hidden: false };
  const oppScope: Prisma.OpportunityWhereInput = scopedRepId
    ? { repId: scopedRepId, hidden: false }
    : { hidden: false };
  const noteScope: Prisma.NoteWhereInput = scopedRepId
    ? { creator: { rep: { id: scopedRepId } } }
    : {};
  const districtScope: Prisma.DistrictWhereInput = {
    removedAt: null,
    ...(scopedRepId ? { repId: scopedRepId } : {}),
  };

  // Due/late come from the calendar day of reminderDate, never from a
  // timestamp comparison: a note dated today is due today, not overdue.
  const isDueOrLate = (note: { status: string; reminderDate: Date }): string => {
    if (note.status === 'done') return 'done';
    const day = storedDay(note.reminderDate);
    return day < today ? 'late' : day === today ? 'due' : 'upcoming';
  };

  const periodTarget: Promise<Prisma.Decimal | null> = scopedRepId
    ? prisma.target
        .findUnique({
          where: { representativeId_year_month: { representativeId: scopedRepId, year, month } },
          select: { targetAmount: true },
        })
        .then((row) => row?.targetAmount ?? null)
    : prisma.target
        .aggregate({ _sum: { targetAmount: true }, where: { year, month } })
        .then((agg) => agg._sum.targetAmount ?? null);

  const [
    periodApprovals,
    previousApprovals,
    chartApprovals,
    periodPayments,
    targetAmountRaw,
    pendingOffers,
    offerStatusGroups,
    actionOffers,
    todaysVisits,
    plannedDistricts,
    dueNotes,
    todaysNotes,
    opportunityStatusGroups,
    remainingRows,
  ] = await Promise.all([
    prisma.approval.findMany({
      where: { offer: offerScope, approvedAt: { gte: periodStart, lt: periodEnd } },
      select: { approvedAmount: true },
    }),
    prisma.approval.findMany({
      where: { offer: offerScope, approvedAt: { gte: prevStart, lt: prevEnd } },
      select: { approvedAmount: true },
    }),
    prisma.approval.findMany({
      where: { offer: offerScope, approvedAt: { gte: chartStart, lt: periodEnd } },
      select: { approvedAt: true, approvedAmount: true },
    }),
    prisma.payment.findMany({
      where: { offer: offerScope, date: { gte: periodStart, lt: periodEnd } },
      select: { amount: true },
    }),
    periodTarget,
    prisma.offer.findMany({
      where: { ...visibleOfferScope, status: { in: [...PENDING_STATUSES] } },
      include: {
        lead: {
          select: {
            clientName: true,
            district: { select: { name: true } },
            opportunity: { select: { name: true } },
          },
        },
        followups: { select: { seq: true, date: true } },
      },
    }),
    prisma.offer.groupBy({ by: ['status'], where: visibleOfferScope, _count: { _all: true } }),
    prisma.offer.findMany({
      where: {
        ...visibleOfferScope,
        OR: [{ status: 'draft' }, { status: 'approved', payments: { none: {} } }],
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 200,
      include: {
        lead: {
          select: {
            clientName: true,
            district: { select: { name: true } },
            opportunity: { select: { name: true } },
          },
        },
        approval: { select: { approvedAt: true } },
      },
    }),
    prisma.opportunity.findMany({
      where: { ...oppScope, visitDate: { gte: todayStart, lt: todayEnd } },
      include: { district: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 10,
    }),
    prisma.district.findMany({
      where: { ...districtScope, plannedVisitDate: { gte: todayStart, lt: todayEnd } },
      select: {
        id: true,
        name: true,
        city: true,
        plannedVisitDate: true,
        reminder: { select: { scheduledFor: true, doneAt: true } },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.note.findMany({
      where: { ...noteScope, status: { not: 'done' }, reminderDate: { lt: todayEnd } },
      select: { status: true, reminderDate: true },
    }),
    prisma.note.findMany({
      where: {
        ...noteScope,
        status: { not: 'done' },
        reminderDate: { gte: todayStart, lt: todayEnd },
      },
      select: {
        id: true,
        clientName: true,
        requiredAction: true,
        status: true,
        reminderDate: true,
      },
      orderBy: { clientName: 'asc' },
    }),
    prisma.opportunity.groupBy({ by: ['status'], where: oppScope, _count: { _all: true } }),
    prisma.approval.findMany({
      where: { offer: offerScope },
      select: {
        approvedAmount: true,
        offer: { select: { payments: { select: { amount: true } } } },
      },
    }).then((approvals) =>
      approvals.map((approval) => ({
        approvedAmount: approval.approvedAmount,
        paid: approval.offer.payments.reduce((sum, p) => sum + Number(p.amount), 0),
      }))
    ),
  ]);

  // ---- remaining (FR-17): approved minus collected per offer, across every
  // approval — not (approved of the month − collected of the month), which
  // showed 0 for an offer approved in November and paid in December. ----
  const remainingTotal = remainingRows.reduce(
    (sum, row) => sum + Math.max(0, Number(row.approvedAmount) - Number(row.paid)),
    0
  );

  // ---- period metrics (PRD 3.4: approved = approvals dated inside the period) ----
  const approvedTotal = periodApprovals.reduce((sum, a) => sum + Number(a.approvedAmount), 0);
  const previousApprovedTotal = previousApprovals.reduce(
    (sum, a) => sum + Number(a.approvedAmount),
    0
  );
  const collectedTotal = periodPayments.reduce((sum, p) => sum + Number(p.amount), 0);
  const targetNum = targetAmountRaw ? Number(targetAmountRaw) : 0;
  const hasTarget = targetNum > 0;
  const achievement = hasTarget ? (approvedTotal / targetNum) * 100 : null;
  const approvedDeltaPercent =
    previousApprovedTotal > 0
      ? ((approvedTotal - previousApprovedTotal) / previousApprovedTotal) * 100
      : null;

  const chartBuckets = new Map<string, number>();
  for (const row of chartApprovals) {
    const key = monthLabel(row.approvedAt.getUTCFullYear(), row.approvedAt.getUTCMonth() + 1);
    chartBuckets.set(key, (chartBuckets.get(key) ?? 0) + Number(row.approvedAmount));
  }
  const monthlyApproved = chartMonths.map((m) => {
    const label = monthLabel(m.year, m.month);
    return { year: m.year, month: m.month, label, approved: chartBuckets.get(label) ?? 0 };
  });

  const countStatus = (status: string): number =>
    offerStatusGroups.find((g) => g.status === status)?._count._all ?? 0;
  const offerStatusCounts = {
    draft: countStatus('draft'),
    pending: PENDING_STATUSES.reduce((sum, s) => sum + countStatus(s), 0),
    approved: countStatus('approved'),
    rejected: countStatus('rejected'),
  };

  // حالة الفرص: opportunities counted by their own status, under the same scope.
  const countOpportunityStatus = (status: string): number =>
    opportunityStatusGroups.find((g) => g.status === status)?._count._all ?? 0;
  const opportunityStatusCounts = {
    opportunity: countOpportunityStatus('opportunity'),
    lead: countOpportunityStatus('lead'),
    offer_sent: countOpportunityStatus('offer_sent'),
    approved: countOpportunityStatus('approved'),
    rejected: countOpportunityStatus('rejected'),
  };

  const overdue = pendingOffers.filter((o) => reminderDue(o.sentAt, o.followups, now)).length;

  // ---- ما يحتاج إجراء الآن: priority 72h → draft → approved unpaid ----
  const needsAction: NeedsActionRow[] = [];

  const expired = pendingOffers
    .filter((o) => reminderDue(o.sentAt, o.followups, now))
    .map((o) => ({
      offer: o,
      hours: elapsedHours(o.sentAt, now) ?? 0,
    }))
    .sort((a, b) => b.hours - a.hours);
  for (const row of expired) {
    needsAction.push({
      id: row.offer.id,
      type: 'offer',
      clientName: row.offer.lead.clientName,
      opportunityName: row.offer.lead.opportunity?.name ?? null,
      districtName: row.offer.lead.district?.name ?? '—',
      status: 'offer_sent',
      lastActionText: hoursText(row.hours),
      actionLabel: 'مهلة ٧٢ ساعة انتهت',
      actionKey: 'deadline_passed',
    });
  }

  for (const offer of actionOffers.filter((o) => o.status === 'draft')) {
    needsAction.push({
      id: offer.id,
      type: 'offer',
      clientName: offer.lead.clientName,
      opportunityName: offer.lead.opportunity?.name ?? null,
      districtName: offer.lead.district?.name ?? '—',
      status: 'draft',
      lastActionText: relativeText(offer.lastActionAt ?? offer.createdAt, now),
      actionLabel: 'إصدار عرض',
      actionKey: 'issue_offer',
    });
  }

  for (const offer of actionOffers.filter((o) => o.status === 'approved')) {
    needsAction.push({
      id: offer.id,
      type: 'offer',
      clientName: offer.lead.clientName,
      opportunityName: offer.lead.opportunity?.name ?? null,
      districtName: offer.lead.district?.name ?? '—',
      status: 'approved',
      lastActionText: relativeText(offer.approval?.approvedAt ?? offer.createdAt, now),
      actionLabel: 'تسجيل دفعة',
      actionKey: 'record_payment',
    });
  }

  // ---- أعمال اليوم: recorded visits + planned districts + notes + follow-ups due ----
  const todaysWork: TodaysWorkRow[] = [];

  for (const visit of todaysVisits) {
    todaysWork.push({
      id: visit.id,
      type: 'visit',
      title: visit.name,
      subtitle: visit.district.name,
      time: 'اليوم',
      status: 'due',
    });
  }

  for (const district of plannedDistricts) {
    // T020: the planned-visit reminder is the row's own state, so a visit that
    // is still ahead reads "قادمة" and one nobody attended reads "متأخرة".
    const state = reminderState(district.reminder, today, now) ?? 'due';
    todaysWork.push({
      id: district.id,
      type: 'planned',
      title: district.name,
      subtitle: district.city,
      time: district.reminder ? clockInZone(district.reminder.scheduledFor) : 'اليوم',
      status: state === 'late' ? 'late' : state === 'upcoming' ? 'upcoming' : 'due',
    });
  }

  for (const note of todaysNotes) {
    todaysWork.push({
      id: note.id,
      type: 'note',
      title: note.clientName,
      subtitle: note.requiredAction,
      time: 'اليوم',
      status: isDueOrLate(note) === 'late' ? 'late' : 'due',
    });
  }

  for (const offer of pendingOffers) {
    // مهلة الـ72 ساعة من وقت الإرسال فقط.
    const base = offer.sentAt;
    if (!base) continue;
    const deadline = new Date(base.getTime() + 72 * HOUR);
    if (deadline < dayStart || deadline >= dayEnd) continue;
    todaysWork.push({
      id: offer.id,
      type: 'followup',
      title: offer.lead.opportunity?.name ?? offer.lead.clientName,
      subtitle: `متابعة العرض ${offer.offerNo}`,
      time: clockText(deadline),
      status: deadline <= now ? 'late' : 'upcoming',
    });
  }

  todaysWork.sort((a, b) => WORK_ORDER[a.status] - WORK_ORDER[b.status]);

  // ودجت «مهام اليوم» بياخد مهام الخطة الأسبوعية المخططة لليوم، وودجت
  // «ملاحظات اليوم» بياخد ملاحظات اليوم. الاتنين من نفس الصفوف المحسوبة فوق.
  const todaysPlan = todaysWork.filter((row) => row.type === 'planned');
  const todaysNotesList = todaysWork.filter((row) => row.type === 'note');

  const notesDue = dueNotes.filter((n) => {
    const s = isDueOrLate(n);
    return s === 'due' || s === 'late';
  }).length;

  // ---- المندوبون اليوم (admin, all reps only) ----
  let repsToday: RepTodayRow[] = [];
  if (auth.role === 'admin' && scopedRepId === null) {
    const reps = await prisma.rep.findMany({
      where: { status: 'active' },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const repIds = reps.map((r) => r.id);
    if (repIds.length > 0) {
      const [repVisits, repSentOffers, repNotes, repApprovals] = await Promise.all([
        prisma.opportunity.findMany({
          where: {
            repId: { in: repIds },
            hidden: false,
            visitDate: { gte: todayStart, lt: todayEnd },
          },
          select: { repId: true },
        }),
        prisma.offer.findMany({
          where: {
            sentAt: { gte: dayStart, lt: dayEnd },
            hidden: false,
            lead: { repId: { in: repIds } },
          },
          select: { lead: { select: { repId: true } } },
        }),
        prisma.note.findMany({
          where: {
            creator: { rep: { id: { in: repIds } } },
            status: { not: 'done' },
            reminderDate: { gte: todayStart, lt: todayEnd },
          },
          select: { creator: { select: { rep: { select: { id: true } } } } },
        }),
        prisma.approval.findMany({
          where: {
            approvedAt: { gte: periodStart, lt: periodEnd },
            offer: { lead: { repId: { in: repIds } } },
          },
          select: {
            approvedAmount: true,
            offer: { select: { lead: { select: { repId: true } } } },
          },
        }),
      ]);

      const empty = { visits: 0, offers: 0, notes: 0, approved: 0 };
      const tally = new Map<string, typeof empty>();
      for (const id of repIds) tally.set(id, { ...empty });
      for (const row of repVisits) {
        const t = tally.get(row.repId);
        if (t) t.visits += 1;
      }
      for (const row of repSentOffers) {
        const t = tally.get(row.lead.repId);
        if (t) t.offers += 1;
      }
      for (const row of repNotes) {
        const id = row.creator.rep?.id;
        if (!id) continue;
        const t = tally.get(id);
        if (t) t.notes += 1;
      }
      for (const row of repApprovals) {
        const t = tally.get(row.offer.lead.repId);
        if (t) t.approved += Number(row.approvedAmount);
      }

      repsToday = reps.map((rep) => {
        const t = tally.get(rep.id) ?? { ...empty };
        return {
          repId: rep.id,
          name: rep.name,
          visitsToday: t.visits,
          offersSentToday: t.offers,
          notesDueToday: t.notes,
          approvedTotal: t.approved,
        };
      });
    }
  }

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
      plannedDistricts,
      previousApprovedTotal,
      approvedDeltaPercent,
      monthlyApproved,
      offerStatusCounts,
      opportunityStatusCounts,
      needsAction: needsAction.slice(0, MAX_ACTION_ROWS),
      todaysWork,
      todaysPlan,
      todaysNotes: todaysNotesList,
      repsToday,
    },
  });
});

export default router;
