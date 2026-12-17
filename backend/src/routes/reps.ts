import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { PHONE_INVALID_MESSAGE, validateSaudiPhone } from '../middleware/zod.middleware';
import { audit } from '../lib/audit';
import { appToday, dayBound, dayTimeInstant, storedDay } from '../lib/day';
import { auditActionLabel, auditDetailText } from '../lib/auditLabels';
import { compareTimelineDesc } from '../lib/timeline';
import { generatePassword } from '../lib/passwords';
import { normalizeUsername, USERNAME_TAKEN_MESSAGE, usernameTaken } from '../lib/username';

const router = Router();

// FR-28: حساب المندوب يُنشأ من الإدارة فقط، ولا يوجد تسجيل ذاتي. كل مسار في
// هذا الملف محجوب عن المندوب بدور صريح، لا بالواجهة فقط.
router.use(requireAuth, requireAdmin);

const USERNAME_REGEX = /^[a-z0-9._-]{3,32}$/i;

/** نفس شرط اسم الدخول في الإنشاء، ويُستخدم في التعديل كمان. */
const usernameSchema = z
  .string()
  .trim()
  .min(3, 'اسم الدخول لازم ٣ أحرف على الأقل')
  .max(32, 'اسم الدخول أطول من المسموح')
  .regex(USERNAME_REGEX, 'اسم الدخول بحروف إنجليزية أو أرقام أو . _ - فقط');

const createSchema = z.object({
  name: z.string().trim().min(1, 'اسم المندوب مطلوب'),
  phone: z.string().trim().min(1, 'رقم الجوال مطلوب'),
  username: z
    .string()
    .trim()
    .min(3, 'اسم الدخول لازم ٣ أحرف على الأقل')
    .max(32, 'اسم الدخول أطول من المسموح')
    .regex(USERNAME_REGEX, 'اسم الدخول بحروف إنجليزية أو أرقام أو . _ - فقط'),
  password: z.string().min(8, 'كلمة المرور لازم ٨ أحرف على الأقل'),
  city: z.string().trim().optional(),
  districts: z.array(z.string().trim().min(1)).optional(),
  targetAmount: z.number().positive('المستهدف لازم يكون رقمًا أكبر من صفر').optional().nullable(),
});


function monthBounds(year: number, month: number): { start: Date; end: Date } {
  return { start: new Date(Date.UTC(year, month - 1, 1)), end: new Date(Date.UTC(year, month, 1)) };
}

/**
 * GET /api/reps — كل المناديب مع أرقامهم.
 *
 * الشاشة تحتاج أن تقرأ المندوب في سطر واحد: كم حيًا وكم فرصة وكم عرضًا وكم
 * معتمدًا ومحصّلًا، وأين هو من مستهدف الشهر. تُحسب كلها من الجداول نفسها ولا
 * تُخزَّن، حتى لا يوجد رقم في الشاشة يخالف الواقع.
 */
router.get('/', async (_req, res) => {
  const today = appToday();
  const [year, month] = today.split('-').map(Number);
  const { start, end } = monthBounds(year, month);

  const reps = await prisma.rep.findMany({
    orderBy: { createdAt: 'asc' },
    include: {
      user: { select: { username: true, status: true } },
      // الأحياء المشالة من المندوب ما بتتحسبش في عدّاد أحيائه.
      _count: {
        select: { districts: { where: { removedAt: null } }, opportunities: true },
      },
    },
  });

  // التجميع بقى على الداتابيز: استعلام واحد بيرجّع أرقام كل مندوب، بدل ما
  // الشاشة تقرا كل العروض وكل التعميدات وكل الدفعات في الذاكرة كل مرة.
  const [aggregates, targets] = await Promise.all([
    prisma.$queryRaw<
      Array<{
        rep_id: string;
        offers: number;
        approved_all: string;
        approved_month: string;
        collected: string;
      }>
    >`
      SELECT l."repId" AS rep_id,
             COUNT(DISTINCT o.id)::int AS offers,
             COALESCE(SUM(a."approvedAmount"), 0)::text AS approved_all,
             COALESCE(
               SUM(CASE WHEN a."approvedAt" >= ${start} AND a."approvedAt" < ${end}
                        THEN a."approvedAmount" END), 0)::text AS approved_month,
             COALESCE((
               SELECT SUM(p.amount)
               FROM payments p
               JOIN offers o2 ON o2.id = p."offerId"
               JOIN leads l2 ON l2.id = o2."leadId"
               WHERE l2."repId" = l."repId"
             ), 0)::text AS collected
      FROM leads l
      LEFT JOIN offers o ON o."leadId" = l.id
      LEFT JOIN approvals a ON a."offerId" = o.id
      GROUP BY l."repId"
    `,
    prisma.target.findMany({
      where: { year, month },
      select: { representativeId: true, targetAmount: true },
    }),
  ]);

  const offerCount = new Map<string, number>();
  const approvedAll = new Map<string, number>();
  const approvedMonth = new Map<string, number>();
  const collected = new Map<string, number>();
  for (const row of aggregates) {
    offerCount.set(row.rep_id, Number(row.offers));
    approvedAll.set(row.rep_id, Number(row.approved_all));
    approvedMonth.set(row.rep_id, Number(row.approved_month));
    collected.set(row.rep_id, Number(row.collected));
  }

  const targetByRep = new Map<string, number>();
  for (const target of targets) {
    targetByRep.set(target.representativeId, Number(target.targetAmount));
  }

  res.json({
    success: true,
    data: {
      year,
      month,
      reps: reps.map((rep) => {
        const targetAmount = targetByRep.get(rep.id) ?? null;
        const achieved = approvedMonth.get(rep.id) ?? 0;
        return {
          id: rep.id,
          name: rep.name,
          phone: rep.phone,
          username: rep.user.username,
          status: rep.user.status === 'active' ? 'active' : 'disabled',
          createdAt: rep.createdAt,
          districts: rep._count.districts,
          opportunities: rep._count.opportunities,
          offers: offerCount.get(rep.id) ?? 0,
          approvedTotal: approvedAll.get(rep.id) ?? 0,
          collectedTotal: collected.get(rep.id) ?? 0,
          targetAmount,
          achievedThisMonth: achieved,
          achievement:
            targetAmount && targetAmount > 0 ? Math.round((achieved / targetAmount) * 100) : null,
        };
      }),
    },
  });
});

/**
 * POST /api/reps — إنشاء حساب مندوب.
 *
 * كلمة المرور تُحفظ مشفّرة ولا تُعاد في أي استجابة ولا تُسجَّل، والحساب يُسلَّم
 * للمندوب خارج النظام (FR-28). كل شيء في معاملة واحدة: مستخدم ومنـدوب وأحياء
 * ومستهدف، فلا يبقى حساب نصف مبنى.
 */
router.post('/', async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    res.status(400).json({ success: false, error: issue?.message ?? 'بيانات غير مكتملة' });
    return;
  }

  const phone = validateSaudiPhone(parsed.data.phone);
  if (!phone) {
    res.status(400).json({ success: false, error: PHONE_INVALID_MESSAGE, field: 'phone' });
    return;
  }

  const username = normalizeUsername(parsed.data.username);
  // المقارنة بحروف صغيرة: «Ahmed» محجوز لو «ahmed» موجود.
  if (await usernameTaken(username)) {
    res.status(409).json({ success: false, error: USERNAME_TAKEN_MESSAGE, field: 'username' });
    return;
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 10);
  const today = appToday();
  const [year, month] = today.split('-').map(Number);
  const districtNames = (parsed.data.districts ?? []).filter(
    (name, index, all) => name.trim() !== '' && all.indexOf(name) === index
  );

  try {
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: parsed.data.name,
          phone,
          role: 'rep',
          username,
          passwordHash,
          status: 'active',
        },
      });

      const rep = await tx.rep.create({
        data: { userId: user.id, name: parsed.data.name, phone, status: 'active' },
      });

      if (districtNames.length > 0) {
        await tx.district.createMany({
          data: districtNames.map((name) => ({
            name,
            city: parsed.data.city?.trim() || 'الرياض',
            targetDate: dayBound(today),
            repId: rep.id,
          })),
        });
      }

      if (parsed.data.targetAmount) {
        await tx.target.create({
          data: {
            representativeId: rep.id,
            year,
            month,
            targetAmount: parsed.data.targetAmount,
          },
        });
      }

      return { user, rep };
    });

    await audit({
      userId: req.auth!.userId,
      action: 'create',
      entity: 'user',
      entityId: created.user.id,
      newValue: {
        name: created.user.name,
        username: created.user.username,
        role: 'rep',
        districts: districtNames,
        targetAmount: parsed.data.targetAmount ?? null,
      },
    });

    res.status(201).json({
      success: true,
      data: {
        id: created.rep.id,
        userId: created.user.id,
        name: created.rep.name,
        phone: created.rep.phone,
        username: created.user.username,
        status: 'active',
        districts: districtNames.length,
      },
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'P2002') {
      res.status(409).json({ success: false, error: USERNAME_TAKEN_MESSAGE, field: 'username' });
      return;
    }
    throw error;
  }
});

/**
 * PATCH /api/reps/:id/status — إيقاف حساب مندوب أو إعادته (T050, T051).
 *
 * الإيقاف يُغلق الدخول فورًا: الوسيط `requireAuth` يقرأ حالة المستخدم مع كل
 * طلب، فالتوكن القديم نفسه يتوقف عن العمل. البيانات لا تُمس، والإدارة تظل
 * تراها. الحالة تُكتب على المستخدم (بوابة الدخول) وعلى المندوب (عرض الشاشة) في
 * معاملة واحدة.
 */
router.patch('/:id/status', async (req, res) => {
  const parsed = z.object({ status: z.enum(['active', 'disabled']) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'حالة غير معروفة' });
    return;
  }

  const rep = await prisma.rep.findUnique({
    where: { id: req.params.id },
    include: { user: { select: { id: true, status: true } } },
  });
  if (!rep) {
    res.status(404).json({ success: false, error: 'المندوب غير موجود' });
    return;
  }

  const nextStatus = parsed.data.status;
  if (rep.user.status === nextStatus) {
    res.json({ success: true, data: { id: rep.id, status: nextStatus } });
    return;
  }

  await prisma.$transaction([
    prisma.user.update({ where: { id: rep.userId }, data: { status: nextStatus } }),
    prisma.rep.update({
      where: { id: rep.id },
      data: { status: nextStatus === 'active' ? 'active' : 'inactive' },
    }),
  ]);

  await audit({
    userId: req.auth!.userId,
    action: nextStatus === 'active' ? 'enable' : 'disable',
    entity: 'user',
    entityId: rep.userId,
    oldValue: { status: rep.user.status },
    newValue: { status: nextStatus },
  });

  res.json({ success: true, data: { id: rep.id, status: nextStatus } });
});

/**
 * POST /api/reps/:id/password — الأدمن يضع كلمة مرور جديدة (FR-28).
 *
 * تُحفظ مشفّرة، ولا تُعاد في الاستجابة. كلمة المرور القديمة تتوقف في الحال،
 * وكل جلسة فاتحة للحساب بتبقى باطلة في نفس اللحظة: `tokenVersion` بيزيد مع
 * الحفظ، والوسيط بيرفض أي توكن برقم قديم. المندوب يدخل بالباسورد الجديد على طول.
 */
router.post('/:id/password', async (req, res) => {
  const parsed = z
    .object({ password: z.string().min(8, 'كلمة المرور لازم ٨ أحرف على الأقل') })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message ?? 'كلمة المرور غير صالحة',
    });
    return;
  }

  const rep = await prisma.rep.findUnique({ where: { id: req.params.id } });
  if (!rep) {
    res.status(404).json({ success: false, error: 'المندوب غير موجود' });
    return;
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 10);
  await prisma.user.update({
    where: { id: rep.userId },
    data: { passwordHash, tokenVersion: { increment: 1 } },
  });

  await audit({
    userId: req.auth!.userId,
    action: 'reset_password',
    entity: 'user',
    entityId: rep.userId,
  });

  res.json({ success: true, data: { id: rep.id } });
});

/**
 * PATCH /api/reps/:id/username — الأدمن يغيّر اسم دخول مندوب.
 *
 * المندوب بيدخل باسم الدخول ده، فلو نسيه أو اتكتب غلط وقت الإنشاء، الإدارة
 * بتصلّحه من غير ما تلمس كلمة المرور. الاسم بيتخزّن بحروف صغيرة زي مسار
 * الإنشاء بالظبط، والتكرار بيترفض بـ409 قبل ما الداتابيز ترفضه.
 */
router.patch('/:id/username', async (req, res) => {
  const parsed = z.object({ username: usernameSchema }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message ?? 'اسم الدخول غير صالح',
      field: 'username',
    });
    return;
  }

  const rep = await prisma.rep.findUnique({
    where: { id: req.params.id },
    include: { user: { select: { id: true, username: true } } },
  });
  if (!rep) {
    res.status(404).json({ success: false, error: 'المندوب غير موجود' });
    return;
  }

  const username = normalizeUsername(parsed.data.username);
  if (username === rep.user.username) {
    res.json({ success: true, data: { id: rep.id, username } });
    return;
  }

  if (await usernameTaken(username, rep.userId)) {
    res.status(409).json({ success: false, error: USERNAME_TAKEN_MESSAGE, field: 'username' });
    return;
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: rep.userId }, data: { username } });
      await audit({
        tx,
        userId: req.auth!.userId,
        action: 'update',
        entity: 'user',
        entityId: rep.userId,
        oldValue: { username: rep.user.username },
        newValue: { username },
      });
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'P2002') {
      res.status(409).json({ success: false, error: USERNAME_TAKEN_MESSAGE, field: 'username' });
      return;
    }
    throw error;
  }

  res.json({ success: true, data: { id: rep.id, username } });
});

/**
 * POST /api/reps/:id/password/generate — الأدمن يولّد كلمة مرور جديدة لمندوب.
 *
 * الباسورد بيتولّد على السيرفر بمولّد آمن (مش في الواجهة)، وبيتحفظ hash
 * بـbcrypt زي أي باسورد تاني، وبيترجع مرة واحدة في نفس الاستجابة عشان الأدمن
 * يبعته للمندوب. مش بيتكتب في أي log، ومش داخل في سطر سجل الحركة، ومفيش أي
 * مسار GET بيرجّعه تاني.
 */
router.post('/:id/password/generate', async (req, res) => {
  const rep = await prisma.rep.findUnique({
    where: { id: req.params.id },
    include: { user: { select: { id: true, username: true } } },
  });
  if (!rep) {
    res.status(404).json({ success: false, error: 'المندوب غير موجود' });
    return;
  }

  const password = generatePassword();
  const passwordHash = await bcrypt.hash(password, 10);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: rep.userId },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
    await audit({
      tx,
      userId: req.auth!.userId,
      action: 'reset_password',
      entity: 'user',
      entityId: rep.userId,
      // اسم الدخول بس: الباسورد نفسه ما يدخلش السجل.
      newValue: { username: rep.user.username, generated: true },
    });
  });

  // الاستجابة فيها باسورد، فما تتخزّنش في أي كاش وسيط.
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    success: true,
    data: {
      id: rep.id,
      name: rep.name,
      username: rep.user.username,
      password,
    },
  });
});

/** الأشهر بالعربية كما تُقرأ في الشاشة، لا كأرقام. */
const MONTH_NAMES = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

type TimelineRow = {
  id: string;
  type: 'opportunity' | 'offer' | 'followup' | 'payment' | 'note' | 'approval' | 'audit';
  at: string;
  /** لحظة الترتيب الحقيقية: صف «دفعة» بتاريخ يوم بيتحسب من أول اليوم بتوقيت
   *  العمل، مش من منتصف الليل UTC (اللي بيحطه بعد أحداث المساء اللي قبله). */
  sortAt: number;
  title: string;
  detail: string;
  dateOnly?: boolean;
  amount: number | null;
  status: string | null;
  by: string;
  refId: string;
};

/**
 * GET /api/reps/:id — غرفة التحكم في مندوب واحد.
 *
 * كل ما عمله المندوب في مكان واحد: الفرص والعروض والمتابعات والدفعات
 * والملاحظات والاعتمادات، كل واحدة بتفاصيلها ومَن عملها ووقتها، مرتبة من الأحدث.
 * لا تُخزَّن سطور السجل: تُبنى من الجداول نفسها وقت القراءة، فما فيش سطر يخالف
 * الواقع ولا سطر يتوه.
 */
router.get('/:id', async (req, res) => {
  const rep = await prisma.rep.findUnique({
    where: { id: req.params.id },
    include: { user: { select: { id: true, username: true, status: true, createdAt: true } } },
  });
  if (!rep) {
    res.status(404).json({ success: false, error: 'المندوب غير موجود' });
    return;
  }

  const today = appToday();
  const [year, month] = today.split('-').map(Number);
  const { start, end } = monthBounds(year, month);

  const [districts, opportunities, offers, notes, targets] = await Promise.all([
    prisma.district.findMany({
      where: { repId: rep.id, removedAt: null },
      orderBy: { name: 'asc' },
      // الفرص والعملاء المحتملون معًا، ومحسوبين على المندوب صاحب الصفحة بس:
      // الحي اللي اتنقل من مندوب تاني بيبدأ عنده بصفر، وشغل المندوب القديم
      // ما بيتحسبش عليه ولا بيتنسب له.
      include: {
        _count: {
          select: {
            opportunities: { where: { repId: rep.id } },
            leads: { where: { repId: rep.id } },
          },
        },
      },
    }),
    prisma.opportunity.findMany({
      where: { repId: rep.id },
      orderBy: { createdAt: 'desc' },
      include: { district: { select: { name: true } }, lead: { select: { id: true, clientName: true } } },
    }),
    prisma.offer.findMany({
      where: { lead: { repId: rep.id } },
      orderBy: { createdAt: 'desc' },
      include: {
        lead: {
          select: {
            id: true,
            clientName: true,
            phone: true,
            opportunity: { select: { id: true, name: true } },
          },
        },
        followups: { include: { creator: { select: { name: true } } }, orderBy: { seq: 'asc' } },
        payments: { orderBy: { seq: 'asc' } },
        approval: true,
      },
    }),
    prisma.note.findMany({
      where: { createdBy: rep.userId },
      orderBy: { createdAt: 'desc' },
      include: { creator: { select: { name: true } }, offer: { select: { offerNo: true } } },
    }),
    prisma.target.findMany({
      where: { representativeId: rep.id },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
    }),
  ]);

  // سجل التعديل يُقرأ بعد الفرص والفرص المحتملة، لأن صفوفه تُطابق بمعرّفاتها.
  // اربط الحذف بالمندوب حتى بعد اختفاء صف الحي؛ القيم هنا JSON مسطّح من audit().
  const repAuditKey = `"repId":${JSON.stringify(rep.id)}`;
  const audits = await prisma.auditLog.findMany({
    where: {
      OR: [
        { userId: rep.userId },
        { entity: 'district', entityId: { in: districts.map((district) => district.id) } },
        {
          entity: 'district',
          OR: [{ oldValue: { contains: repAuditKey } }, { newValue: { contains: repAuditKey } }],
        },
        { entityId: { in: offers.map((offer) => offer.id) } },
        { entityId: { in: opportunities.map((opportunity) => opportunity.id) } },
      ],
    },
    orderBy: { at: 'desc' },
    take: 300,
    include: { user: { select: { name: true, role: true } } },
  });

  const approvedAll = offers.reduce(
    (sum, offer) => sum + (offer.approval ? Number(offer.approval.approvedAmount) : 0),
    0
  );
  const collected = offers.reduce(
    (sum, offer) => sum + offer.payments.reduce((inner, payment) => inner + Number(payment.amount), 0),
    0
  );
  const approvedThisMonth = offers.reduce((sum, offer) => {
    if (!offer.approval) return sum;
    const at = offer.approval.approvedAt.getTime();
    return at >= start.getTime() && at < end.getTime() ? sum + Number(offer.approval.approvedAmount) : sum;
  }, 0);

  const currentTarget = targets.find((row) => row.year === year && row.month === month) ?? null;
  const targetAmount = currentTarget ? Number(currentTarget.targetAmount) : null;

  const timeline: TimelineRow[] = [];
  for (const opportunity of opportunities) {
    timeline.push({
      id: `opp-${opportunity.id}`,
      type: 'opportunity',
      at: opportunity.createdAt.toISOString(),
      sortAt: opportunity.createdAt.getTime(),
      title: opportunity.name,
      detail: `${opportunity.district.name} · ${opportunity.result}`,
      amount: null,
      status: opportunity.status,
      by: rep.name,
      refId: opportunity.id,
    });
  }
  for (const offer of offers) {
    timeline.push({
      id: `offer-${offer.id}`,
      type: 'offer',
      at: (offer.sentAt ?? offer.createdAt).toISOString(),
      sortAt: (offer.sentAt ?? offer.createdAt).getTime(),
      title: `عرض ${offer.offerNo}`,
      detail: `${offer.lead.clientName}${offer.lead.opportunity ? ` · ${offer.lead.opportunity.name}` : ''}`,
      amount: Number(offer.amount),
      status: offer.status,
      by: rep.name,
      refId: offer.id,
    });
    for (const followup of offer.followups) {
      timeline.push({
        id: `fu-${followup.id}`,
        type: 'followup',
        at: followup.createdAt.toISOString(),
        sortAt: followup.createdAt.getTime(),
        title: `متابعة ${followup.seq} — عرض ${offer.offerNo}`,
        detail: followup.text,
        amount: null,
        status: null,
        by: followup.creator.name,
        refId: offer.id,
      });
    }
    for (const payment of offer.payments) {
      timeline.push({
        id: `pay-${payment.id}`,
        type: 'payment',
        at: payment.date.toISOString(),
        sortAt: dayTimeInstant(storedDay(payment.date), 0).getTime(),
        dateOnly: true,
        title: `دفعة ${payment.seq} — عرض ${offer.offerNo}`,
        detail: `${payment.method}${payment.note ? ` · ${payment.note}` : ''}`,
        amount: Number(payment.amount),
        status: null,
        by: rep.name,
        refId: offer.id,
      });
    }
    if (offer.approval) {
      timeline.push({
        id: `appr-${offer.approval.id}`,
        type: 'approval',
        at: offer.approval.approvedAt.toISOString(),
        sortAt: offer.approval.approvedAt.getTime(),
        dateOnly: true,
        title: `اعتماد عرض ${offer.offerNo}`,
        detail: `${offer.approval.installmentsCount} أقساط · ${offer.lead.clientName}`,
        amount: Number(offer.approval.approvedAmount),
        status: 'approved',
        by: rep.name,
        refId: offer.id,
      });
    }
  }
  for (const note of notes) {
    timeline.push({
      id: `note-${note.id}`,
      type: 'note',
      at: note.createdAt.toISOString(),
      sortAt: note.createdAt.getTime(),
      title: note.clientName,
      detail: note.requiredAction,
      amount: null,
      status: note.status,
      by: note.creator.name,
      refId: note.id,
    });
  }
  for (const log of audits) {
    timeline.push({
      id: `audit-${log.id}`,
      type: 'audit',
      at: log.at.toISOString(),
      sortAt: log.at.getTime(),
      title: log.entity === 'district' && log.action === 'create'
        ? 'إضافة حي'
        : log.entity === 'district' && log.action === 'delete'
          ? 'إزالة حي'
          : log.entity === 'district' && log.action === 'reassign_rep'
            ? 'نقل حي لمندوب آخر'
            : auditActionLabel(log.action),
      detail: auditDetailText(log.oldValue, log.newValue),
      amount: null,
      status: null,
      by: log.user.name,
      refId: log.entityId,
    });
  }

  // الأحدث أولًا بلحظة حقيقية لكل نوع حركة. الترتيب على نص ISO كان بيحط
  // صفوف الدفعات (تاريخ يوم = منتصف ليل UTC) فوق أحداث المساء اللي قبله.
  timeline.sort(compareTimelineDesc);

  res.json({
    success: true,
    data: {
      rep: {
        id: rep.id,
        name: rep.name,
        phone: rep.phone,
        username: rep.user.username,
        status: rep.user.status === 'active' ? 'active' : 'disabled',
        createdAt: rep.createdAt,
      },
      period: { year, month, label: `${MONTH_NAMES[month - 1]} ${year}` },
      target: targetAmount
        ? {
            amount: targetAmount,
            achieved: approvedThisMonth,
            achievement: Math.round((approvedThisMonth / targetAmount) * 100),
          }
        : { amount: null, achieved: approvedThisMonth, achievement: null },
      totals: {
        districts: districts.length,
        opportunities: opportunities.length,
        offers: offers.length,
        approvedTotal: approvedAll,
        collectedTotal: collected,
        remainingTotal: Math.max(approvedAll - collected, 0),
        notes: notes.length,
        followups: offers.reduce((sum, offer) => sum + offer.followups.length, 0),
        payments: offers.reduce((sum, offer) => sum + offer.payments.length, 0),
      },
      districts: districts.map((district) => ({
        id: district.id,
        name: district.name,
        city: district.city,
        status: district.status,
        opportunities: district._count.opportunities,
        leads: district._count.leads,
      })),
      notes: notes.map((note) => ({
        id: note.id,
        clientName: note.clientName,
        phone: note.phone,
        requiredAction: note.requiredAction,
        reminderDate: note.reminderDate,
        status: note.status,
        by: note.creator.name,
        offerNo: note.offer?.offerNo ?? null,
      })),
      timeline: timeline.slice(0, 500),
    },
  });
});

/**
 * PUT /api/reps/:id/target — مستهدف الشهر (BR-01).
 *
 * المستهدف يُخزَّن لكل شهر على حدة، فشهر جديد لا يرث رقم الشهر اللي قبله. المدير
 * هو من يضعه، ويظهر للمندوب في لوحته مقابل ما حققه فعلًا.
 */
router.put('/:id/target', async (req, res) => {
  const parsed = z
    .object({
      year: z.number().int().min(2000).max(2100),
      month: z.number().int().min(1).max(12),
      amount: z.number().min(0, 'المستهدف لا يكون سالبًا'),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' });
    return;
  }

  const rep = await prisma.rep.findUnique({ where: { id: req.params.id } });
  if (!rep) {
    res.status(404).json({ success: false, error: 'المندوب غير موجود' });
    return;
  }

  const { year, month, amount } = parsed.data;
  const previous = await prisma.target.findUnique({
    where: { representativeId_year_month: { representativeId: rep.id, year, month } },
  });

  const saved = await prisma.target.upsert({
    where: { representativeId_year_month: { representativeId: rep.id, year, month } },
    create: { representativeId: rep.id, year, month, targetAmount: amount },
    update: { targetAmount: amount },
  });

  await audit({
    userId: req.auth!.userId,
    action: 'set_target',
    entity: 'target',
    entityId: saved.id,
    oldValue: previous ? { amount: Number(previous.targetAmount) } : undefined,
    newValue: { repId: rep.id, year, month, amount },
  });

  res.json({
    success: true,
    data: { id: saved.id, year, month, amount: Number(saved.targetAmount) },
  });
});

export default router;
