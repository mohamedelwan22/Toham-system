import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { audit } from '../lib/audit';
import {
  elapsedHours,
  HOURS,
  mandatoryComplete,
  mandatoryRemaining,
  reminderDue,
  RULE_HOURS,
} from '../lib/rule72';
import { isOfferDecided } from '../lib/offerStatus';
import { appToday, storedDay } from '../lib/day';
import { canAccessRep } from '../lib/access';
import { dayBound } from '../lib/day';
import { parseDateOnly } from '../lib/visitDate';
import { pageMeta, readPage } from '../lib/pagination';
import { phonesWithRejection } from '../lib/customerHistory';
import { PHONE_INVALID_MESSAGE, validateSaudiPhone } from '../middleware/zod.middleware';

const router = Router();
router.use(requireAuth);

type Tx = Prisma.TransactionClient;

async function nextOfferNo(tx: Tx = prisma as unknown as Tx): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `OF-${year}-`;
  const last = await tx.offer.findFirst({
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
      lead: {
        include: {
          district: true,
          opportunity: { select: { id: true, name: true, status: true } },
          rep: { select: { userId: true } },
        },
      },
      followups: { orderBy: { seq: 'asc' } },
      approval: true,
      payments: { orderBy: { seq: 'asc' } },
    },
  });
}

/**
 * The 72-hour deadline, worked out on the server. The screen shows a countdown,
 * and a countdown computed from the browser clock would disagree between two
 * devices and with the reminder alert. So the server sends both the instant the
 * rule expires and its own `now`; the browser only ticks the difference down
 * and re-syncs on every refetch.
 */
function deadlineOf(
  sentAt: Date | null,
  now: Date
): { serverNow: string; deadlineAt: string | null; remainingSeconds: number | null } {
  // المهلة من وقت الإرسال فقط. المتابعات ليها عدّادها المستقل ومش بتصفّرها.
  const deadline = sentAt ? new Date(sentAt.getTime() + RULE_HOURS * HOURS) : null;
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
  const hours = elapsedHours(offer.sentAt, now);
  const remainingFollowups = mandatoryRemaining(offer.followups);
  const mandatoryDone = remainingFollowups === 0;

  // العرض المعتمد أو المرفوض مقفول: مفيش متابعة تالية، ولا مهلة 72 ساعة شغالة.
  const decided = isOfferDecided(offer.status);
  const nextSeq = decided ? null : offer.followups.length + 1;
  const deadline = deadlineOf(offer.sentAt, now);

  // المبالغ محسوبة على الخادم مرة واحدة، فالفرونت بيعرض مش بيجمع.
  const collected = offer.payments.reduce((sum, p) => sum + Number(p.amount), 0);
  const approvedTotal = offer.approval ? Number(offer.approval.approvedAmount) : 0;

  return {
    ...offer,
    decided,
    collected,
    approvedTotal,
    remaining: approvedTotal - collected,
    elapsedHours: hours,
    reminderDue: decided ? false : reminderDue(offer.sentAt, offer.followups, now),
    mandatoryDone,
    nextSeq,
    ruleHours: RULE_HOURS,
    mandatoryRemaining: remainingFollowups,
    ...deadline,
    // عدّاد المهلة بيمشي من الإرسال لحد القرار، ومش بيقف لما المتابعات تكمل.
    remainingSeconds: decided ? null : deadline.remainingSeconds,
    deadlineAt: decided ? null : deadline.deadlineAt,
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
  const requestedStatus =
    status && status !== 'all' ? (status as Prisma.OfferWhereInput['status']) : null;

  if (auth.role === 'admin') {
    // المدير بيشوف كل حاجة: المرفوض والمعتمد زي أي عرض، بسجل الرفض وسببه.
    if (requestedStatus) where.status = requestedStatus;
  } else if (requestedStatus === 'approved') {
    // «المشاريع المعتمدة» بتطلب المعتمد صريح.
    where.status = 'approved';
  } else if (requestedStatus === 'rejected') {
    // قرار المستخدم: العرض المرفوض خرج من «عروض السعر» نهائيًا، فطلبه صريح
    // بيرجّع قائمة فاضية بدل ما يفتح بابًا لرجوعه.
    where.status = { in: [] };
  } else if (requestedStatus) {
    where.status = requestedStatus;
  } else {
    // العرض المعتمد بيخرج من «عروض السعر» ويظهر في «المشاريع المعتمدة» بس،
    // والمرفوض خرج خالص، وده بيسري على طلب «الكل» كمان مش على الافتراضي وحده.
    where.status = { notIn: ['approved', 'rejected'] };
  }

  // نفس قاعدة قائمة الفرص: الافتراضي يعرض الظاهرة وحدها، hidden=true يعرض
  // المخفية وحدها، وhidden=all يعرض الاثنين (فلا يُضاف شرط).
  const hiddenFilter = String(req.query.hidden ?? '');
  if (hiddenFilter === 'true') {
    where.hidden = true;
  } else if (hiddenFilter !== 'all') {
    where.hidden = false;
  }
  if (from || to) {
    where.offerDate = {
      ...(from ? { gte: dayBound(from) } : {}),
      ...(to ? { lte: dayBound(to) } : {}),
    };
  }

  // الترقيم اختياري: من غير page المسار بيرجّع كل الصفوف زي قبل.
  const paging = readPage(req.query as Record<string, unknown>);
  const [offers, total] = await Promise.all([
    prisma.offer.findMany({
      where,
      // id كـtiebreaker: صفوف بنفس createdAt كانت بتتنقل بين الصفحات.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(paging ? { skip: paging.skip, take: paging.take } : {}),
      include: {
        lead: { include: { opportunity: { select: { id: true, name: true, status: true } } } },
        followups: true,
        approval: true,
      },
    }),
    paging ? prisma.offer.count({ where }) : Promise.resolve(0),
  ]);

  // نفس توقيت الخادم لكل صفوف القائمة، حتى يحسب العدّاد على الشاشة من نفس
  // المصدر ولا يختلف من جهاز لجهاز.
  const now = new Date();
  // البادج «رفض قبل كده»: استعلام واحد للصفحة كلها مش واحد لكل صف.
  const rejectedPhones = await phonesWithRejection(
    offers.map((offer) => offer.lead.phone),
    auth.role === 'admin' ? null : auth.repId
  );
  const rows = offers.map((offer) => {
    const deadline = deadlineOf(offer.sentAt, now);
    const decided = isOfferDecided(offer.status);
    return {
      ...offer,
      customerRejectedBefore: rejectedPhones.has(offer.lead.phone),
      ruleHours: RULE_HOURS,
      mandatoryRemaining: mandatoryRemaining(offer.followups),
      mandatoryDone: mandatoryComplete(offer.followups),
      reminderDue: !decided && reminderDue(offer.sentAt, offer.followups, now),
      ...deadline,
      remainingSeconds: decided ? null : deadline.remainingSeconds,
      deadlineAt: decided ? null : deadline.deadlineAt,
    };
  });

  res.json({
    success: true,
    data: rows,
    ...(paging ? pageMeta(paging, total) : {}),
  });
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
    include: { opportunity: { select: { status: true } } },
  });
  if (!lead) {
    res.status(404).json({ success: false, error: 'العميل غير موجود' });
    return;
  }
  if (auth.role !== 'admin' && lead.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  if (lead.opportunity?.status === 'opportunity') {
    res.status(409).json({ success: false, error: 'حوّل الفرصة إلى عميل محتمل قبل إنشاء عرض جديد.' });
    return;
  }

  // الشاشة بتمنع المبلغ السالب والتاريخ الغلط، والـAPI ما كانش بيمنعهم.
  const amount = Number(parsed.data.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e10) {
    res.status(400).json({ success: false, error: 'يجب أن تكون قيمة العرض أكبر من صفر' });
    return;
  }
  const offerDate = parseDateOnly(parsed.data.offerDate);
  if (!offerDate) {
    res.status(400).json({ success: false, error: 'تاريخ العرض غير صالح' });
    return;
  }

  // القراءة ثم الكتابة على رقم العرض بتتصادم لو عرضين اتفتحوا في نفس اللحظة.
  // المعاملة بتخلي القراءة والكتابة وحدة واحدة، وإعادة المحاولة على P2002
  // بتاخد الرقم اللي بعده بدل ما ترمي 409 للمندوب.
  let offer: Awaited<ReturnType<typeof prisma.offer.create>> | null = null;
  for (let attempt = 0; attempt < 5 && !offer; attempt += 1) {
    try {
      offer = await prisma.$transaction(async (tx) => {
        // قفل استشاري على مستوى المعاملة: بيسلسل توليد الرقم بين الطلبات
        // المتزامنة، فمفيش اتنين ياخدوا نفس الرقم أصلاً.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(918273)`;
        const offerNo = await nextOfferNo(tx);
        return tx.offer.create({
          data: {
            offerNo,
            leadId: lead.id,
            amount: new Prisma.Decimal(String(amount)),
            offerDate,
          },
        });
      });
    } catch (error) {
      const collision =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
      if (!collision || attempt === 4) throw error;
    }
  }
  if (!offer) {
    res.status(409).json({ success: false, error: 'تعذّر توليد رقم عرض جديد، حاول مرة أخرى.' });
    return;
  }

  await audit({
    userId: auth.userId,
    action: 'create',
    entity: 'offer',
    entityId: offer.id,
    newValue: { offerNo: offer.offerNo, amount: String(offer.amount) },
  });

  res.status(201).json({ success: true, data: offer });
});

const directOfferSchema = z.object({
  clientName: z.string().trim().min(1, 'اسم العميل مطلوب'),
  /// اختياري: العرض المباشر بيقبل عميل من غير جوال، ولو اتكتب بيتحقق منه تحت.
  phone: z.string().trim().optional(),
  amount: z.union([z.number(), z.string()]),
  offerDate: z.string().optional(),
});

/**
 * عرض سعر مباشر: عميل وعرض في خطوة واحدة، من غير فرصة ولا حي.
 *
 * لو الجوال مسجل عند نفس المندوب بنستخدم العميل الموجود بدل ما نعمل عميل
 * مكرر. العرض بيتسجل «مُرسل» على طول (نفس نتيجة الطريق العادي بعد الإرسال)،
 * والعميل بياخد حي = null لأن مفيش زيارة اتعملت. الرقم بيتولد بنفس قفل
 * المعاملة اللي بيستخدمه الإنشاء العادي.
 */
router.post('/direct', async (req, res) => {
  const auth = req.auth!;
  if (!auth.repId) {
    res.status(400).json({ success: false, error: 'لا يوجد مندوب مسند لهذا الحساب' });
    return;
  }

  const parsed = directOfferSchema.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({ success: false, error: parsed.error.issues[0]?.message ?? 'بيانات العرض غير مكتملة' });
    return;
  }

  // الجوال اختياري: لو اتساب فاضي بنسجّل العميل من غير رقم (زي أي عميل مباشر
  // من غير بيانات تواصل)، ولو اتكتب لازم يكون رقمًا سعوديًا صحيحًا.
  const rawPhone = (parsed.data.phone ?? '').trim();
  const phone = rawPhone === '' ? '' : validateSaudiPhone(rawPhone);
  if (phone === null) {
    res.status(400).json({ success: false, error: PHONE_INVALID_MESSAGE });
    return;
  }

  const amount = Number(parsed.data.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e10) {
    res.status(400).json({ success: false, error: 'يجب أن تكون قيمة العرض أكبر من صفر' });
    return;
  }

  const offerDate = parseDateOnly(parsed.data.offerDate ?? appToday());
  if (!offerDate) {
    res.status(400).json({ success: false, error: 'تاريخ العرض غير صالح' });
    return;
  }

  const clientName = parsed.data.clientName.trim();
  const repId = auth.repId;
  let created: {
    offerId: string;
    leadId: string;
    offerNo: string;
    reusedLead: boolean;
  } | null = null;

  for (let attempt = 0; attempt < 5 && !created; attempt += 1) {
    try {
      created = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(918273)`;
        // البحث بالجوال بيمشي بس لما الجوال موجود؛ من غيره مفيش عميل يتطابق.
        const existing = phone
          ? await tx.lead.findFirst({
              where: { repId, phone },
              orderBy: { createdAt: 'asc' },
              select: { id: true },
            })
          : null;
        const lead =
          existing ??
          (await tx.lead.create({
            data: { clientName, phone, repId, districtId: null },
            select: { id: true },
          }));
        const offerNo = await nextOfferNo(tx);
        const sentAt = new Date();
        const offer = await tx.offer.create({
          data: {
            offerNo,
            leadId: lead.id,
            amount: new Prisma.Decimal(String(amount)),
            offerDate,
            status: 'sent',
            sentAt,
            lastActionAt: sentAt,
          },
          select: { id: true, offerNo: true },
        });
        return {
          offerId: offer.id,
          leadId: lead.id,
          offerNo: offer.offerNo,
          reusedLead: Boolean(existing),
        };
      });
    } catch (error) {
      const collision =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
      if (!collision || attempt === 4) throw error;
    }
  }

  if (!created) {
    res.status(409).json({ success: false, error: 'تعذّر توليد رقم عرض جديد، حاول مرة أخرى.' });
    return;
  }

  await audit({
    userId: auth.userId,
    action: 'create',
    entity: 'offer',
    entityId: created.offerId,
    newValue: {
      offerNo: created.offerNo,
      amount: String(amount),
      direct: true,
      reusedLead: created.reusedLead,
    },
  });
  await audit({
    userId: auth.userId,
    action: 'send',
    entity: 'offer',
    entityId: created.offerId,
    newValue: { sentAt: new Date().toISOString(), direct: true },
  });

  res.status(201).json({ success: true, data: created });
});

const REJECTION_NOTE_PREFIX = 'سبب الرفض: ';

async function recordedRejectionReason(offerId: string): Promise<string | null> {
  const log = await prisma.auditLog.findFirst({
    where: { entity: 'offer', entityId: offerId, action: 'reject' },
    select: { newValue: true },
    orderBy: { at: 'desc' },
  });
  if (log?.newValue) {
    try {
      const value = JSON.parse(log.newValue) as { reason?: unknown } | null;
      if (typeof value?.reason === 'string' && value.reason.trim()) return value.reason.trim();
    } catch {
      // Some older records only have the linked rejection note.
    }
  }
  const legacyNote = await prisma.note.findFirst({
    where: { offerId, requiredAction: { startsWith: REJECTION_NOTE_PREFIX } },
    select: { requiredAction: true },
    orderBy: { createdAt: 'asc' },
  });
  return legacyNote?.requiredAction.slice(REJECTION_NOTE_PREFIX.length).trim() || null;
}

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
  const [rejectionReason, assignment] = await Promise.all([
    offer.status === 'rejected' ? recordedRejectionReason(offer.id) : null,
    auth.role === 'admin' && offer.lead.districtId
      ? prisma.district.findUnique({
          where: { id: offer.lead.districtId },
          select: { rep: { select: { name: true } } },
        })
      : null,
  ]);
  res.json({
    success: true,
    data: {
      ...decorate(offer),
      rejectionReason,
      ...(auth.role === 'admin' && { assignedRepName: assignment?.rep.name ?? null }),
    },
  });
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

  // T031 / T036: تاريخ المتابعة لا يسبق تاريخ الإرسال، ولا يسبق المتابعة التي
  // قبلها. التاريخ يُقارن يومًا بيوم في توقيت العمل، لا لحظة بلحظة.
  const followupDay = parsed.data.date;
  if (offer.sentAt && followupDay < storedDay(offer.sentAt)) {
    res.status(400).json({
      success: false,
      error: 'تاريخ المتابعة لا يسبق تاريخ إرسال العرض',
      field: 'date',
    });
    return;
  }
  const previous = offer.followups[offer.followups.length - 1];
  if (previous && followupDay < storedDay(previous.date)) {
    res.status(400).json({
      success: false,
      error: 'تاريخ المتابعة لا يسبق تاريخ المتابعة السابقة',
      field: 'date',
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

const MAX_AMOUNT = 1e10;
const MAX_INSTALLMENTS = 60;

const approveSchema = z.object({
  approvedAmount: z.union([z.number(), z.string()]),
  installmentsCount: z.coerce.number().int().min(1).max(MAX_INSTALLMENTS),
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

  const approvedAmount = Number(parsed.data.approvedAmount);
  if (!Number.isFinite(approvedAmount) || approvedAmount <= 0 || approvedAmount > MAX_AMOUNT) {
    res.status(400).json({ success: false, error: 'يجب أن يكون المبلغ المعتمد أكبر من صفر' });
    return;
  }

  try {
    const approval = await prisma.$transaction(async (tx) => {
      const saved = await tx.approval.upsert({
        where: { offerId: offer.id },
        create: {
          offerId: offer.id,
          // تاريخ التعميد من السيرفر: هو أساس كل مقاييس الفترة، وما ينفعش
          // ييجي من جسم الطلب فينقل مبلغ معتمد بين الشهور.
          approvedAt: new Date(),
          approvedAmount: new Prisma.Decimal(String(approvedAmount)),
          installmentsCount: parsed.data.installmentsCount,
        },
        update: {
          approvedAmount: new Prisma.Decimal(String(approvedAmount)),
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
// PRD:1117: تعديل المبلغ المعتمد يحتاج سببًا مكتوبًا مع سجل التدقيق.
const approvalEditSchema = z.object({
  approvedAmount: z.union([z.number(), z.string()]),
  installmentsCount: z.coerce.number().int().min(1).max(MAX_INSTALLMENTS).optional(),
  reason: z
    .string({ required_error: 'سبب التعديل مكتوب وإلزامي' })
    .trim()
    .min(3, 'سبب التعديل مكتوب وإلزامي'),
});

router.patch('/:id/approval', async (req, res) => {
  const auth = req.auth!;
  const parsed = approvalEditSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message ?? 'بيانات المبلغ المعتمد غير مكتملة',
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
      reason: parsed.data.reason,
    },
  });

  res.json({ success: true, data: updated });
});

const rejectSchema = z.object({
  reason: z.string().trim().min(5, 'سبب الرفض مكتوب وإلزامي'),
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

      // لو فيه عرض آخر بالفعل مُرسل أو معتمد، سيبه هو اللي يحدد حالة الفرصة.
      await tx.opportunity.updateMany({
        where: {
          leadId: offer.leadId,
          lead: { offers: { none: { status: { notIn: ['draft', 'rejected'] } } } },
        },
        data: { status: 'opportunity', hidden: false },
      });
      await tx.note.create({
        data: {
          clientName: offer.lead.clientName,
          phone: offer.lead.phone,
          requiredAction: `${REJECTION_NOTE_PREFIX}${parsed.data.reason}`,
          reminderDate: new Date(),
          status: 'done',
          offerId: offer.id,
          // التذكرة بتتكتب باسم صاحب العرض، مش باسم اللي رفض: مندوب ما يقدرش
          // يشوف أو يعدّل تذكرة كاتبها الأدمن، فسبب الرفض كان بيضيع عليه.
          createdBy: offer.lead.rep?.userId ?? auth.userId,
        },
      });
      await audit({
        tx,
        userId: auth.userId,
        action: 'reject',
        entity: 'offer',
        entityId: offer.id,
        newValue: {
          reason: parsed.data.reason,
          rejectionCategory: parsed.data.rejectionCategory,
        },
      });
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

/**
 * إلغاء الاعتماد: للمندوب وحده، بيرجّع العرض مرحلة لورا (مرسل) ويشيل
 * التعميد — فالمبلغ المعتمد ما يفضلش محسوبًا في التقارير. مقفول لو فيه
 * دفعات، لأن الفلوس المقبوضة ليها مسارها (حذف الدفعة بسبب).
 */
router.post('/:id/unapprove', async (req, res) => {
  const auth = req.auth!;
  if (auth.role !== 'rep') {
    res.status(403).json({
      success: false,
      error: 'إلغاء الاعتماد متاح للمندوب صاحب العرض فقط.',
    });
    return;
  }

  const offer = await loadOffer(req.params.id);
  if (!offer) {
    res.status(404).json({ success: false, error: 'العرض غير موجود' });
    return;
  }
  if (offer.lead.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }
  if (!offer.approval) {
    res.status(409).json({ success: false, error: 'العرض غير معتمد أصلًا.' });
    return;
  }
  if (offer.payments.length > 0) {
    res.status(409).json({
      success: false,
      error: 'لا يمكن إلغاء الاعتماد لوجود دفعات مسجلة. احذف الدفعات أولًا بسبب مكتوب.',
    });
    return;
  }

  const approval = offer.approval;

  // نفس القفل الاستشاري اللي تسجيل الدفعة بياخده: من غيره ممكن دفعة تتسجل
  // في نفس اللحظة اللي بنلغي فيها الاعتماد، فتطلع دفعة على عرض مش معتمد.
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${offer.id}))`;

    const fresh = await tx.offer.findUnique({
      where: { id: offer.id },
      select: { approval: { select: { id: true } }, _count: { select: { payments: true } } },
    });
    if (!fresh?.approval) throw new Error('UNAPPROVE_ALREADY_DONE');
    if (fresh._count.payments > 0) throw new Error('UNAPPROVE_HAS_PAYMENTS');

    await tx.approval.delete({ where: { offerId: offer.id } });
    await tx.offer.update({
      where: { id: offer.id },
      data: { status: 'sent', closedAt: null, lastActionAt: new Date(), sentAt: new Date() },
    });
    await tx.opportunity.updateMany({
      where: { leadId: offer.leadId },
      data: { status: 'offer_sent' },
    });
    // الأثر الكامل للتعميد اللي اتشال: المبلغ والأقساط وتاريخ الاعتماد ومين
    // اعتمد، عشان الصف يفضل قابل للتتبع بعد ما يتمسح من العرض.
    await audit({
      tx,
      userId: auth.userId,
      action: 'unapprove',
      entity: 'offer',
      entityId: offer.id,
      oldValue: {
        approvedAmount: String(approval.approvedAmount),
        installmentsCount: approval.installmentsCount,
        approvedAt: approval.approvedAt.toISOString(),
      },
    });
  }).catch((error: unknown) => {
    if (error instanceof Error && error.message === 'UNAPPROVE_HAS_PAYMENTS') {
      res.status(409).json({
        success: false,
        error: 'لا يمكن إلغاء الاعتماد لوجود دفعات مسجّلة. احذف الدفعات أولًا بسبب مكتوب.',
      });
      return;
    }
    if (error instanceof Error && error.message === 'UNAPPROVE_ALREADY_DONE') {
      res.status(409).json({ success: false, error: 'العرض غير معتمد أصلًا.' });
      return;
    }
    throw error;
  });

  res.json({ success: true, data: { id: offer.id, status: 'sent' } });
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

  if (!Number.isFinite(amount) || amount <= 0) {
    res.status(400).json({ success: false, error: 'قيمة الدفعة يجب أن تكون أكبر من صفر' });
    return;
  }

  // عدد الدفعات في التعميد تقدير مش سقف: الفلوس المقبوضة بتتسجل دايمًا.
  // الـPRD بيمنع تجاوز المبلغ، مش تجاوز العدد، فالتجاوز هنا تحذير في الرد.
  const overInstallments = offer.payments.length + 1 > offer.approval.installmentsCount;

  const paymentDate = parseDateOnly(parsed.data.date);
  if (!paymentDate) {
    res.status(400).json({ success: false, error: 'تاريخ الدفعة غير صالح' });
    return;
  }
  if (paymentDate.getTime() < new Date(offer.approval.approvedAt).getTime()) {
    res.status(400).json({ success: false, error: 'تاريخ الدفعة لا يسبق تاريخ التعميد' });
    return;
  }
  if (amount > remaining + 0.001) {
    res.status(400).json({
      success: false,
      error: `قيمة الدفعة أكبر من المتبقي (${remaining.toFixed(2)} ر.س)`,
    });
    return;
  }

  // الفحص والإنشاء في معاملة واحدة: التسلسل (seq) بيتحسب جوّه، وأي تصادم
  // من طلب متزامن بيتعاد عليه بدل ما يرجّع خطأ للمندوب.
  let payment: Awaited<ReturnType<typeof prisma.payment.create>> | null = null;
  for (let attempt = 0; attempt < 3 && !payment; attempt += 1) {
    try {
      payment = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${offer.id}))`;
        const saved = await tx.payment.findMany({
          where: { offerId: offer.id },
          select: { seq: true, amount: true },
        });
        const collectedInTx = saved.reduce((sum, p) => sum + Number(p.amount), 0);
        if (collectedInTx + amount > approved + 0.001) throw new Error('PAYMENT_OVER_REMAINING');
        return tx.payment.create({
          data: {
            offerId: offer.id,
            seq: saved.reduce((max, p) => Math.max(max, p.seq), 0) + 1,
            date: paymentDate,
            amount: new Prisma.Decimal(String(amount)),
            method: parsed.data.method,
            note: parsed.data.note ?? null,
          },
        });
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'PAYMENT_OVER_REMAINING') {
        res.status(400).json({ success: false, error: 'قيمة الدفعة أكبر من المتبقي.' });
        return;
      }
      const collision =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
      if (!collision || attempt === 2) throw error;
    }
  }
  if (!payment) {
    res.status(409).json({ success: false, error: 'تعذّر تسجيل الدفعة، حاول مرة أخرى.' });
    return;
  }

  await audit({
    userId: auth.userId,
    action: 'payment',
    entity: 'offer',
    entityId: offer.id,
    newValue: { amount, seq: payment.seq },
  });

  res.status(201).json({
    success: true,
    data: payment,
    ...(overInstallments
      ? {
          warning: `أصبح عدد الدفعات ${offer.payments.length + 1} والمسجل في التعميد ${offer.approval.installmentsCount}.`,
        }
      : {}),
  });
});

const paymentDeleteSchema = z.object({
  reason: z
    .string({ required_error: 'سبب حذف الدفعة مكتوب وإلزامي' })
    .trim()
    .min(3, 'سبب حذف الدفعة مكتوب وإلزامي'),
});

/**
 * حذف دفعة: بسبب مكتوب إلزامي، والسجل بيحفظ الدفعة كاملة قبل الحذف
 * (المبلغ والتاريخ والطريقة والتسلسل) مع السبب، فما يضيعش أثر.
 */
router.delete('/:id/payments/:paymentId', async (req, res) => {
  const auth = req.auth!;
  const parsed = paymentDeleteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message ?? 'سبب حذف الدفعة مطلوب',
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

  const payment = offer.payments.find((row) => row.id === req.params.paymentId);
  if (!payment) {
    res.status(404).json({ success: false, error: 'الدفعة غير موجودة' });
    return;
  }

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${offer.id}))`;
    await tx.payment.delete({ where: { id: payment.id } });
    await audit({
      tx,
      userId: auth.userId,
      action: 'payment_delete',
      entity: 'offer',
      entityId: offer.id,
      oldValue: {
        seq: payment.seq,
        amount: String(payment.amount),
        date: payment.date,
        method: payment.method,
        note: payment.note,
      },
      newValue: { reason: parsed.data.reason },
    });
  });

  res.json({ success: true, data: { id: payment.id } });
});

router.patch('/:id/hide', async (req, res) => {
  const auth = req.auth!;
  const offer = await prisma.offer.findUnique({
    where: { id: req.params.id },
    include: { lead: { select: { repId: true } } },
  });
  if (!offer) {
    res.status(404).json({ success: false, error: 'العرض غير موجود' });
    return;
  }
  if (!canAccessRep(auth, offer.lead.repId)) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  const updated = await prisma.offer.update({
    where: { id: offer.id },
    data: { hidden: !offer.hidden },
  });

  await audit({
    userId: auth.userId,
    action: updated.hidden ? 'hide' : 'show',
    entity: 'offer',
    entityId: offer.id,
    newValue: { hidden: updated.hidden },
  });

  res.json({ success: true, data: updated });
});

// حذف العرض: يمحو العرض مع متابعاته وتعميده، ويعيد الفرصة إلى «عميل محتمل»
// فقط لو ما بقاش لها عرض تاني. دفعة محصّلة واحدة توقف الحذف، لأن سجل فلوس
// اتقبضت ما يتمحاش: المسار وقتها إخفاء العرض.
router.delete('/:id', async (req, res) => {
  const auth = req.auth!;
  const offer = await loadOffer(req.params.id);
  if (!offer) {
    res.status(404).json({ success: false, error: 'العرض غير موجود' });
    return;
  }
  if (!canAccessRep(auth, offer.lead.repId)) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  if (offer.payments.length > 0) {
    res.status(409).json({
      success: false,
      error:
        'هذا العرض عليه دفعات محصّلة مسجلة، فلا يمكن حذفه. أخفِ العرض بدلًا من حذفه حتى لا يُمحى سجل التحصيل.',
    });
    return;
  }

  // عرض معتمد من غير دفعات: حذفه كان بيمسح صف التعميد، فالمبلغ المعتمد
  // بيختفي من كل التقارير ويفضل في السجل بس. المسار هنا إخفاء.
  if (offer.approval) {
    res.status(409).json({
      success: false,
      error: 'العرض معتمد، فلا يمكن حذفه. أخفِ العرض بدلًا من حذفه حتى لا يختفي المبلغ المعتمد من التقارير.',
    });
    return;
  }

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      // الفحص جوّه المعاملة: دفعة تتسجل في اللحظة نفسها توقف الحذف بدل ما تتمحى.
      const payments = await tx.payment.count({ where: { offerId: offer.id } });
      if (payments > 0) throw new Error('OFFER_HAS_PAYMENTS');

      await tx.followup.deleteMany({ where: { offerId: offer.id } });
      await tx.approval.deleteMany({ where: { offerId: offer.id } });
      // ملاحظة الرفض تحمل سبب العميل، فتفضل موجودة من غير ربط بالعرض.
      await tx.note.updateMany({ where: { offerId: offer.id }, data: { offerId: null } });
      await tx.offer.delete({ where: { id: offer.id } });

      const remaining = await tx.offer.count({ where: { leadId: offer.leadId } });
      let opportunityReturned = false;
      if (remaining === 0) {
        const moved = await tx.opportunity.updateMany({
          where: { leadId: offer.leadId },
          data: { status: 'lead', hidden: false },
        });
        opportunityReturned = moved.count > 0;
      }

      return { opportunityReturned, remaining };
    });

    await audit({
      userId: auth.userId,
      action: 'delete',
      entity: 'offer',
      entityId: offer.id,
      oldValue: {
        offerNo: offer.offerNo,
        status: offer.status,
        amount: String(offer.amount),
        followups: offer.followups.length,
        opportunityReturned: outcome.opportunityReturned,
      },
    });

    res.json({ success: true, data: { id: offer.id, ...outcome } });
  } catch (error) {
    if (error instanceof Error && error.message === 'OFFER_HAS_PAYMENTS') {
      res.status(409).json({
        success: false,
        error:
          'هذا العرض عليه دفعات محصّلة مسجلة، فلا يمكن حذفه. أخفِ العرض بدلًا من حذفه حتى لا يُمحى سجل التحصيل.',
      });
      return;
    }
    throw error;
  }
});

export default router;
