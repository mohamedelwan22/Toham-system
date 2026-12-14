import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { audit } from '../lib/audit';
import { elapsedHours, HOURS, latestActionAt, reminderDue } from '../lib/rule72';
import { isOfferDecided } from '../lib/offerStatus';
import { canAccessRep } from '../lib/access';
import { dayBound } from '../lib/day';

const router = Router();
router.use(requireAuth);

async function nextOfferNo(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `OF-${year}-`;
  const last = await prisma.offer.findFirst({
    where: { offerNo: { startsWith: prefix } },
    orderBy: { offerNo: 'desc' },
    select: { offerNo: true },
  });
  const lastSeq = last ? Number(last.offerNo.slice(prefix.length)) : 0;
  return `${prefix}${String(lastSeq + 1).padStart(4, '0')}`;
}

async function loadOffer(id: string) {
  return prisma.offer.findUnique({
    where: { id },
    include: {
      lead: { include: { district: true, opportunity: { select: { id: true, name: true, status: true } } } },
      followups: { orderBy: { seq: 'asc' } },
      approval: true,
      payments: { orderBy: { seq: 'asc' } },
    },
  });
}

const RULE_HOURS = 72;

/**
 * The 72-hour deadline, worked out on the server. The screen shows a countdown,
 * and a countdown computed from the browser clock would disagree between two
 * devices and with the reminder alert. So the server sends both the instant the
 * rule expires and its own `now`; the browser only ticks the difference down
 * and re-syncs on every refetch.
 */
function deadlineOf(
  sentAt: Date | null,
  followups: Array<{ seq: number; date: Date }>,
  now: Date
): { serverNow: string; deadlineAt: string | null; remainingSeconds: number | null } {
  const base = latestActionAt(sentAt, followups);
  const deadline = base ? new Date(base.getTime() + RULE_HOURS * HOURS) : null;
  return {
    serverNow: now.toISOString(),
    deadlineAt: deadline ? deadline.toISOString() : null,
    remainingSeconds: deadline
      ? Math.floor((deadline.getTime() - now.getTime()) / 1000)
      : null,
  };
}

function decorate(
  offer: NonNullable<Awaited<ReturnType<typeof loadOffer>>>,
  now: Date = new Date()
) {
  const base = latestActionAt(offer.sentAt, offer.followups);
  const hours = elapsedHours(base, now);
  const mandatoryDone = offer.followups.some((f) => f.seq >= 3);

  // العرض المعتمد أو المرفوض مقفول: مفيش متابعة تالية، ولا مهلة 72 ساعة شغالة.
  const decided = isOfferDecided(offer.status);
  const nextSeq = decided ? null : offer.followups.length + 1;
  const deadline = deadlineOf(offer.sentAt, offer.followups, now);

  return {
    ...offer,
    decided,
    elapsedHours: hours,
    reminderDue: decided ? false : reminderDue(offer.sentAt, offer.followups, now),
    mandatoryDone,
    nextSeq,
    mandatoryRemaining: decided || mandatoryDone ? 0 : Math.max(0, 3 - offer.followups.length),
    ruleHours: RULE_HOURS,
    ...deadline,
    // العدّاد يقف في نفس لحظة ما تقف المهلة: قرار اتاخد، أو المتابعات
    // الإلزامية الثلاثة اتسجلت (وقتها المهلة بتتصفّر مع كل متابعة وتنتهي
    // بعد الثالثة). غير كده بيفضل شغال.
    remainingSeconds: decided || mandatoryDone ? null : deadline.remainingSeconds,
    deadlineAt: decided || mandatoryDone ? null : deadline.deadlineAt,
  };
}

// FR-23: the list filters by date range, district and status on the server, so
// the numbers a page shows never depend on what happened to be loaded.
router.get('/', async (req, res) => {
  const auth = req.auth!;
  const { from, to, status, districtId } = req.query as Record<string, string | undefined>;

  const leadWhere: Prisma.LeadWhereInput = {};
  if (auth.role !== 'admin') leadWhere.repId = auth.repId ?? '__none__';
  if (districtId) leadWhere.districtId = districtId;

  const where: Prisma.OfferWhereInput = { lead: leadWhere };
  if (status && status !== 'all') where.status = status as Prisma.OfferWhereInput['status'];
  if (from || to) {
    where.offerDate = {
      ...(from ? { gte: dayBound(from) } : {}),
      ...(to ? { lte: dayBound(to) } : {}),
    };
  }

  const offers = await prisma.offer.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include: {
      lead: { include: { opportunity: { select: { id: true, name: true, status: true } } } },
      followups: true,
      approval: true,
    },
  });

  // نفس توقيت الخادم لكل صفوف القائمة، حتى يحسب العدّاد على الشاشة من نفس
  // المصدر ولا يختلف من جهاز لجهاز.
  const now = new Date();
  const rows = offers.map((offer) => {
    const deadline = deadlineOf(offer.sentAt, offer.followups, now);
    const stops = isOfferDecided(offer.status) || offer.followups.some((f) => f.seq >= 3);
    return {
      ...offer,
      ruleHours: RULE_HOURS,
      ...deadline,
      remainingSeconds: stops ? null : deadline.remainingSeconds,
      deadlineAt: stops ? null : deadline.deadlineAt,
    };
  });

  res.json({ success: true, data: rows });
});

const createSchema = z.object({
  leadId: z.string().uuid(),
  amount: z.union([z.number(), z.string()]),
  offerDate: z.string().min(1),
});

router.post('/', async (req, res) => {
  const auth = req.auth!;
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'بيانات العرض غير مكتملة' });
    return;
  }

  const lead = await prisma.lead.findUnique({
    where: { id: parsed.data.leadId },
  });
  if (!lead) {
    res.status(404).json({ success: false, error: 'العميل غير موجود' });
    return;
  }
  if (auth.role !== 'admin' && lead.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  const offerNo = await nextOfferNo();
  const offer = await prisma.offer.create({
    data: {
      offerNo,
      leadId: lead.id,
      amount: new Prisma.Decimal(String(parsed.data.amount)),
      offerDate: new Date(parsed.data.offerDate),
    },
  });

  await audit({
    userId: auth.userId,
    action: 'create',
    entity: 'offer',
    entityId: offer.id,
    newValue: { offerNo, amount: String(offer.amount) },
  });

  res.status(201).json({ success: true, data: offer });
});

router.get('/:id', async (req, res) => {
  const auth = req.auth!;
  const offer = await loadOffer(req.params.id);
  if (!offer) {
    res.status(404).json({ success: false, error: 'العرض غير موجود' });
    return;
  }
  if (auth.role !== 'admin' && offer.lead.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }
  res.json({ success: true, data: decorate(offer) });
});

router.post('/:id/send', async (req, res) => {
  const auth = req.auth!;
  const offer = await loadOffer(req.params.id);
  if (!offer) {
    res.status(404).json({ success: false, error: 'العرض غير موجود' });
    return;
  }
  if (auth.role !== 'admin' && offer.lead.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  const sentAt = new Date();
  // الإرسال وحالة الفرصة في نفس المعاملة: الفرصة المرتبطة بالعميل تتحوّل
  // offer_sent فتخرج من قائمة الفرص وتفضل ظاهرة في العروض، وما ينفعش يبقى
  // العرض مُرسل والفرصة لسه مفتوحة.
  const result = await prisma.$transaction(async (tx) => {
    const sent = await tx.offer.updateMany({
      where: { id: offer.id, status: 'draft' },
      data: { sentAt, status: 'sent', lastActionAt: sentAt },
    });
    if (sent.count === 0) return null;

    const moved = await tx.opportunity.updateMany({
      where: { leadId: offer.leadId },
      data: { status: 'offer_sent' },
    });

    const updated = await tx.offer.findUnique({ where: { id: offer.id } });
    return { updated, opportunitiesMoved: moved.count };
  });

  if (!result) {
    res.status(409).json({
      success: false,
      error: 'لا يمكن إرسال العرض إلا وهو في حالة مسودة.',
    });
    return;
  }

  await audit({
    userId: auth.userId,
    action: 'send',
    entity: 'offer',
    entityId: offer.id,
    newValue: {
      sentAt: sentAt.toISOString(),
      opportunityStatus: result.opportunitiesMoved > 0 ? 'offer_sent' : null,
    },
  });

  res.json({ success: true, data: result.updated });
});

const followupSchema = z.object({
  text: z.string().min(1, 'نص نتيجة المتابعة مطلوب'),
  date: z.string().min(1),
});

router.post('/:id/followups', async (req, res) => {
  const auth = req.auth!;
  const parsed = followupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message ?? 'بيانات غير مكتملة',
    });
    return;
  }

  const offer = await loadOffer(req.params.id);
  if (!offer) {
    res.status(404).json({ success: false, error: 'العرض غير موجود' });
    return;
  }
  if (auth.role !== 'admin' && offer.lead.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }
  if (!offer.sentAt) {
    res.status(409).json({
      success: false,
      error: 'لا يمكن تسجيل متابعة قبل تعليم العرض كمرسل',
    });
    return;
  }
  // القرار اتاخد: المتابعة الإضافية هي المسار الوحيد، ولا يُعاد فتح العرض.
  if (isOfferDecided(offer.status)) {
    res.status(409).json({
      success: false,
      error: 'تم اتخاذ قرار في هذا العرض، سجّل متابعة إضافية بدلًا من المتابعة الإلزامية',
    });
    return;
  }

  // T012: Follow-up sequence enforcement (1 → 2 → 3)
  // Calculate next sequence number
  const nextSeq = offer.followups.length + 1;

  // Check that follow-ups are recorded in correct sequence
  const existingSeqs = offer.followups.map((f) => f.seq).sort((a, b) => a - b);
  const maxSeq = existingSeqs.length > 0 ? existingSeqs[existingSeqs.length - 1] : 0;

  // If no followups yet, first must be seq 1
  if (maxSeq === 0 && nextSeq !== 1) {
    res.status(409).json({
      success: false,
      error: 'يجب أن تبدأ المتابعات من التسلسل الأول',
    });
    return;
  }

  // After follow-up 1, allow follow-up 2
  if (maxSeq === 1 && nextSeq !== 2) {
    res.status(409).json({
      success: false,
      error: 'لا يمكن تسجيل المتابعة الثانية إلا بعد تسجيل المتابعة الأولى',
    });
    return;
  }

  // After follow-up 2, allow follow-up 3
  if (maxSeq === 2 && nextSeq !== 3) {
    res.status(409).json({
      success: false,
      error: 'لا يمكن تسجيل المتابعة الثالثة إلا بعد تسجيل المتابعة الثانية',
    });
    return;
  }

  // After 3 mandatory follow-ups, allow additional (seq 4+)
  if (maxSeq >= 3 && nextSeq <= 3) {
    res.status(409).json({
      success: false,
      error: 'تم تسجيل المتابعات الإلزامية الثلاثة الأولى',
    });
    return;
  }

  const statusMap = ['sent', 'followup_1', 'followup_2', 'followup_3'] as const;

  const followup = await prisma.$transaction(async (tx) => {
    const created = await tx.followup.create({
      data: {
        offerId: offer.id,
        seq: nextSeq,
        date: new Date(parsed.data.date),
        text: parsed.data.text,
        createdBy: auth.userId,
      },
    });

    await tx.offer.update({
      where: { id: offer.id },
      data: {
        lastActionAt: new Date(),
        status: nextSeq <= 3 ? (statusMap[nextSeq] ?? 'followup_3') : 'followup_3',
      },
    });

    return created;
  });

  await audit({
    userId: auth.userId,
    action: 'followup',
    entity: 'offer',
    entityId: offer.id,
    newValue: { seq: nextSeq },
  });

  res.status(201).json({ success: true, data: followup });
});

// The rep records any number of extra follow-ups on any offer, including one
// whose decision is already taken. The mandatory 1 -> 2 -> 3 sequence stays the
// only way to reach the first three, so this route is refused while they are
// incomplete; past them it continues the numbering and never reopens the offer.
router.post('/:id/followups/extra', async (req, res) => {
  const auth = req.auth!;
  const parsed = followupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message ?? 'بيانات غير مكتملة',
    });
    return;
  }

  const offer = await loadOffer(req.params.id);
  if (!offer) {
    res.status(404).json({ success: false, error: 'العرض غير موجود' });
    return;
  }
  if (!canAccessRep(auth, offer.lead.repId)) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  const maxSeq = offer.followups.reduce((max, f) => Math.max(max, f.seq), 0);
  if (!isOfferDecided(offer.status) && maxSeq < 3) {
    res.status(409).json({
      success: false,
      error: 'أكمل المتابعات الإلزامية الثلاثة الأولى قبل تسجيل متابعة إضافية',
    });
    return;
  }

  const followup = await prisma.followup.create({
    data: {
      offerId: offer.id,
      seq: maxSeq + 1,
      date: new Date(parsed.data.date),
      text: parsed.data.text,
      createdBy: auth.userId,
    },
  });

  await audit({
    userId: auth.userId,
    action: 'followup_extra',
    entity: 'offer',
    entityId: offer.id,
    newValue: { seq: followup.seq },
  });

  res.status(201).json({ success: true, data: followup });
});

const approveSchema = z.object({
  approvedAmount: z.union([z.number(), z.string()]),
  installmentsCount: z.coerce.number().int().min(1),
  approvedAt: z.string().optional(),
});

router.post('/:id/approve', async (req, res) => {
  const auth = req.auth!;
  const parsed = approveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'بيانات التعميد غير مكتملة' });
    return;
  }

  const offer = await loadOffer(req.params.id);
  if (!offer) {
    res.status(404).json({ success: false, error: 'العرض غير موجود' });
    return;
  }
  if (auth.role !== 'admin' && offer.lead.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  try {
    const approval = await prisma.$transaction(async (tx) => {
      const saved = await tx.approval.upsert({
        where: { offerId: offer.id },
        create: {
          offerId: offer.id,
          approvedAt: parsed.data.approvedAt ? new Date(parsed.data.approvedAt) : new Date(),
          approvedAmount: new Prisma.Decimal(String(parsed.data.approvedAmount)),
          installmentsCount: parsed.data.installmentsCount,
        },
        update: {
          approvedAmount: new Prisma.Decimal(String(parsed.data.approvedAmount)),
          installmentsCount: parsed.data.installmentsCount,
        },
      });

      const guarded = await tx.offer.updateMany({
        where: { id: offer.id, status: { notIn: ['approved', 'rejected'] } },
        data: {
          status: 'approved',
          closedAt: new Date(),
          lastActionAt: new Date(),
        },
      });
      if (guarded.count === 0) {
        throw new Error('OFFER_ALREADY_DECIDED');
      }

      // التعميد يسحب الفرصة من قائمة الفرص كمعتمدة، في نفس المعاملة.
      await tx.opportunity.updateMany({
        where: { leadId: offer.leadId },
        data: { status: 'approved' },
      });

      return saved;
    });

    await audit({
      userId: auth.userId,
      action: 'approve',
      entity: 'offer',
      entityId: offer.id,
      newValue: {
        approvedAmount: String(approval.approvedAmount),
        installmentsCount: approval.installmentsCount,
      },
    });

    res.json({ success: true, data: approval });
  } catch (error) {
    if (error instanceof Error && error.message === 'OFFER_ALREADY_DECIDED') {
      res.status(409).json({
        success: false,
        error: 'تم اتخاذ قرار نهائي في هذا العرض، ولا يمكن تعديله.',
      });
      return;
    }
    throw error;
  }
});

// PRD screen 08 / FR-15: the approved amount is editable by hand after the
// approval, and the change is written to the audit log with the old value.
const approvalEditSchema = z.object({
  approvedAmount: z.union([z.number(), z.string()]),
  installmentsCount: z.coerce.number().int().min(1).optional(),
});

router.patch('/:id/approval', async (req, res) => {
  const auth = req.auth!;
  const parsed = approvalEditSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'بيانات المبلغ المعتمد غير مكتملة' });
    return;
  }

  const offer = await loadOffer(req.params.id);
  if (!offer) {
    res.status(404).json({ success: false, error: 'العرض غير موجود' });
    return;
  }
  if (!canAccessRep(auth, offer.lead.repId)) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }
  if (!offer.approval) {
    res.status(409).json({ success: false, error: 'العرض لم يُعمَّد بعد' });
    return;
  }

  const amount = Number(parsed.data.approvedAmount);
  if (!Number.isFinite(amount) || amount <= 0) {
    res.status(400).json({ success: false, error: 'المبلغ المعتمد يجب أن يكون أكبر من صفر' });
    return;
  }
  const collected = offer.payments.reduce((sum, p) => sum + Number(p.amount), 0);
  if (amount < collected - 0.001) {
    res.status(400).json({
      success: false,
      error: `المبلغ المعتمد لا يقل عن المحصّل (${collected.toFixed(2)} ر.س)`,
    });
    return;
  }

  const updated = await prisma.approval.update({
    where: { offerId: offer.id },
    data: {
      approvedAmount: new Prisma.Decimal(String(amount)),
      ...(parsed.data.installmentsCount !== undefined
        ? { installmentsCount: parsed.data.installmentsCount }
        : {}),
    },
  });

  await audit({
    userId: auth.userId,
    action: 'edit_approved_amount',
    entity: 'offer',
    entityId: offer.id,
    oldValue: {
      approvedAmount: String(offer.approval.approvedAmount),
      installmentsCount: offer.approval.installmentsCount,
    },
    newValue: {
      approvedAmount: String(updated.approvedAmount),
      installmentsCount: updated.installmentsCount,
    },
  });

  res.json({ success: true, data: updated });
});

const rejectSchema = z.object({
  reason: z.string().min(5, 'سبب الرفض مكتوب وإلزامي'),
  rejectionCategory: z.enum(
    ['price_over_budget', 'other_resource', 'project_delayed', 'specs_mismatch'],
    {
      message: 'تصنيف سبب الرفض مطلوب',
    }
  ),
});

router.post('/:id/reject', async (req, res) => {
  const auth = req.auth!;
  const parsed = rejectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message ?? 'سبب الرفض مطلوب',
    });
    return;
  }

  const offer = await loadOffer(req.params.id);
  if (!offer) {
    res.status(404).json({ success: false, error: 'العرض غير موجود' });
    return;
  }
  if (auth.role !== 'admin' && offer.lead.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  try {
    await prisma.$transaction(async (tx) => {
      const guarded = await tx.offer.updateMany({
        where: { id: offer.id, status: { notIn: ['approved', 'rejected'] } },
        data: {
          status: 'rejected',
          rejectionCategory: parsed.data.rejectionCategory,
          closedAt: new Date(),
          lastActionAt: new Date(),
        },
      });
      if (guarded.count === 0) {
        throw new Error('OFFER_ALREADY_DECIDED');
      }

      // الرفض يسحب الفرصة من قائمة الفرص كمرفوضة، في نفس المعاملة.
      await tx.opportunity.updateMany({
        where: { leadId: offer.leadId },
        data: { status: 'rejected' },
      });
      await tx.note.create({
        data: {
          clientName: offer.lead.clientName,
          phone: offer.lead.phone,
          requiredAction: `سبب الرفض: ${parsed.data.reason}`,
          reminderDate: new Date(),
          status: 'done',
          offerId: offer.id,
          createdBy: auth.userId,
        },
      });
    });

    await audit({
      userId: auth.userId,
      action: 'reject',
      entity: 'offer',
      entityId: offer.id,
      newValue: {
        reason: parsed.data.reason,
        rejectionCategory: parsed.data.rejectionCategory,
      },
    });

    res.json({ success: true, data: { id: offer.id, status: 'rejected' } });
  } catch (error) {
    if (error instanceof Error && error.message === 'OFFER_ALREADY_DECIDED') {
      res.status(409).json({
        success: false,
        error: 'تم اتخاذ قرار نهائي في هذا العرض، ولا يمكن تعديله.',
      });
      return;
    }
    throw error;
  }
});

const paymentSchema = z.object({
  amount: z.union([z.number(), z.string()]),
  date: z.string().min(1),
  method: z.string().min(1, 'طريقة التحصيل مطلوبة'),
  note: z.string().optional(),
});

router.post('/:id/payments', async (req, res) => {
  const auth = req.auth!;
  const parsed = paymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message ?? 'بيانات الدفعة غير مكتملة',
    });
    return;
  }

  const offer = await loadOffer(req.params.id);
  if (!offer) {
    res.status(404).json({ success: false, error: 'العرض غير موجود' });
    return;
  }
  if (!canAccessRep(auth, offer.lead.repId)) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }
  if (!offer.approval) {
    res.status(409).json({ success: false, error: 'لا يمكن تسجيل دفعة قبل التعميد' });
    return;
  }

  const collected = offer.payments.reduce((sum, p) => sum + Number(p.amount), 0);
  const approved = Number(offer.approval.approvedAmount);
  const remaining = approved - collected;
  const amount = Number(parsed.data.amount);

  if (amount <= 0) {
    res.status(400).json({ success: false, error: 'قيمة الدفعة يجب أن تكون أكبر من صفر' });
    return;
  }
  if (amount > remaining + 0.001) {
    res.status(400).json({
      success: false,
      error: `قيمة الدفعة أكبر من المتبقي (${remaining.toFixed(2)} ر.س)`,
    });
    return;
  }

  const payment = await prisma.payment.create({
    data: {
      offerId: offer.id,
      seq: offer.payments.length + 1,
      date: new Date(parsed.data.date),
      amount: new Prisma.Decimal(String(amount)),
      method: parsed.data.method,
      note: parsed.data.note ?? null,
    },
  });

  await audit({
    userId: auth.userId,
    action: 'payment',
    entity: 'offer',
    entityId: offer.id,
    newValue: { amount, seq: payment.seq },
  });

  res.status(201).json({ success: true, data: payment });
});

export default router;
