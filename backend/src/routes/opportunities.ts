import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { audit } from '../lib/audit';
import { saudiPhone } from '../middleware/zod.middleware';
import {
  appTimezone,
  checkVisitDate,
  registrationDate,
  VISIT_DATE_REQUIRED,
} from '../lib/visitDate';
import { appToday, dayBound } from '../lib/day';
import { phonesWithRejection } from '../lib/customerHistory';

const router = Router();
router.use(requireAuth);

// القائمة الافتراضية تعرض الفرص المفتوحة فقط: الفرصة والعميل المحتمل. العرض
// المُرسل والمعتمد والمرفوض انتقلت إلى قائمة العروض، فلا تعود للقائمة إلا
// بطلبها بحالة صريحة (أو status=all لكل الحالات).
const OPEN_OPPORTUNITY_STATUSES = ['opportunity', 'lead'] as const;

router.get('/', async (req, res) => {
  const auth = req.auth!;
  const { districtId, status, from, to, page, q } = req.query as Record<string, string | undefined>;

  const where: Record<string, unknown> = {};
  if (auth.role !== 'admin') where.repId = auth.repId ?? '__none__';

  // hidden=true يعرض المخفية وحدها، hidden=all يعرض الاثنين، وأي شيء آخر
  // يعرض الظاهرة. القاعدة نفسها للمندوب والمدير حتى يستطيع المندوب إظهار
  // ما أخفاه بنفسه.
  const hiddenFilter = String(req.query.hidden ?? '');
  if (hiddenFilter === 'all') {
    where.hidden = { in: [true, false] };
  } else if (hiddenFilter === 'true') {
    where.hidden = true;
  } else {
    where.hidden = false;
  }

  if (districtId) where.districtId = districtId;
  if (!status || status === 'open') {
    where.status = { in: [...OPEN_OPPORTUNITY_STATUSES] };
  } else if (status !== 'all') {
    where.status = status;
  }
  if (from || to) {
    where.visitDate = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(to) } : {}),
    };
  }

  // «فتح» من سجل الحركة بيبعت معرّف الفرصة (أو العميل المحتمل) في focus،
  // والتصفية بتحصل على السيرفر عشان الصف يظهر مهما كان ترتيبه في الصفحات.
  const focus = (req.query.focus ?? '').toString().trim();
  if (focus) {
    where.AND = [{ OR: [{ id: focus }, { leadId: focus }] }];
  }

  // بحث نصي على السيرفر: شاشة إنشاء العرض ما تحتاجش تحمّل كل الفرص عشان
  // تلاقي عميل قديم؛ بتكتب اسم وتروح للبحث.
  const needle = (q ?? '').trim();
  if (needle) {
    where.OR = [
      { name: { contains: needle, mode: 'insensitive' } },
      { lead: { is: { clientName: { contains: needle, mode: 'insensitive' } } } },
      { lead: { is: { phone: { contains: needle } } } },
    ];
  }

  const take = 20;
  const current = Math.max(1, Number(page ?? 1));

  const [rows, total] = await Promise.all([
    prisma.opportunity.findMany({
      where,
      orderBy: { visitDate: 'desc' },
      skip: (current - 1) * take,
      take,
      include: {
        district: { select: { name: true } },
        lead: { select: { id: true, clientName: true, phone: true } },
      },
    }),
    prisma.opportunity.count({ where }),
  ]);

  const rejectedPhones = await phonesWithRejection(
    rows.map((row) => row.lead?.phone),
    auth.role === 'admin' ? null : auth.repId
  );

  res.json({
    success: true,
    data: {
      // البادج «رفض قبل كده» في صف الفرصة: استعلام واحد للصفحة كلها.
      rows: rows.map((row) => ({
        ...row,
        customerRejectedBefore: row.lead ? rejectedPhones.has(row.lead.phone) : false,
      })),
      total,
      page: current,
      pages: Math.max(1, Math.ceil(total / take)),
    },
  });
});

// FR-02: the visit date is the registration date, so the server owns what
// "today" means. The form asks instead of trusting the device clock, which can
// sit in another timezone or another day.
router.get('/registration-date', (_req, res) => {
  res.json({ success: true, data: { date: registrationDate(), timezone: appTimezone() } });
});

// FR-03: an opportunity carries no client data. A payload that brings a client
// name or phone is refused instead of quietly dropped, so the rep learns the
// client is recorded at conversion (FR-04), not before it.
const CLIENT_FIELD_KEYS = [
  'clientName',
  'client_name',
  'phone',
  'clientPhone',
  'client_phone',
  'mobile',
  'clientMobile',
  'client_mobile',
];
const CLIENT_FIELDS_REJECTED = 'لا يمكن تسجيل اسم العميل أو جواله قبل تحويل الفرصة إلى عميل محتمل';

// Exactly the five fields of FR-02. `.strict()` is deliberate: status, repId and
// anything else are refused, so a create cannot skip the state machine (III) or
// plant a row on another rep.
//
// الحي بقى كتابة حرة من الشاشة (طلب المستخدم): الشاشة بتبعت districtName،
// وdistrictId باقي مقبول للنداءات القديمة والاختبارات. واحد منهم مطلوب.
const DISTRICT_REQUIRED = 'اكتب اسم الحي';
const DISTRICT_NAME_MAX = 120;
/** نفس افتراضيات إنشاء حي جديد من الإدارة لما المدينة ما تتكتبش. */
const DEFAULT_DISTRICT_CITY = 'الرياض';

const createSchema = z
  .object({
    name: z.string({ required_error: 'اسم الفرصة مطلوب' }).trim().min(1, 'اسم الفرصة مطلوب'),
    districtId: z.string().uuid('اختر الحي').optional(),
    districtName: z.string().trim().max(DISTRICT_NAME_MAX, 'اسم الحي طويل').optional(),
    visitDate: z
      .string({ required_error: VISIT_DATE_REQUIRED })
      .min(1, VISIT_DATE_REQUIRED),
    result: z
      .string({ required_error: 'نتيجة الزيارة مطلوبة' })
      .trim()
      .min(1, 'نتيجة الزيارة مطلوبة'),
  })
  .strict()
  .refine((value) => Boolean(value.districtId) || Boolean(value.districtName), {
    message: DISTRICT_REQUIRED,
    path: ['districtName'],
  });

/**
 * الحي اللي الفرصة بتتسجل عليه.
 *
 * من غير اختيار من قائمة: المندوب بيكتب اسم الحي، والخادم بيربطه بحي من
 * أحياء المندوب بنفس الاسم لو موجود (من غير حساسية لحالة الحروف)، وإلا بيسجّل
 * الحي للمندوب بنفس افتراضيات إنشاء حي جديد. الفرصة تفضل مربوطة بحي حقيقي،
 * فكل الشاشات اللي بتقرأ الحي تفضل زي ما هي.
 */
async function resolveDistrict(
  repId: string,
  input: { districtId?: string; districtName?: string }
): Promise<string | null> {
  if (input.districtId) {
    const district = await prisma.district.findUnique({
      where: { id: input.districtId },
      select: { id: true, repId: true, removedAt: true },
    });
    if (!district || district.removedAt || district.repId !== repId) return null;
    return district.id;
  }

  const name = (input.districtName ?? '').trim();
  if (!name) return null;

  const existing = await prisma.district.findFirst({
    where: { repId, removedAt: null, name: { equals: name, mode: 'insensitive' } },
    select: { id: true },
  });
  if (existing) return existing.id;

  const created = await prisma.district.create({
    data: { name, city: DEFAULT_DISTRICT_CITY, targetDate: dayBound(appToday()), repId },
    select: { id: true },
  });
  return created.id;
}

router.post('/', async (req, res) => {
  const auth = req.auth!;
  const body = (req.body ?? {}) as Record<string, unknown>;

  if (CLIENT_FIELD_KEYS.some((key) => key in body)) {
    res.status(400).json({ success: false, error: CLIENT_FIELDS_REJECTED });
    return;
  }

  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const error =
      first?.code === 'unrecognized_keys'
        ? `حقول غير معروفة في الطلب: ${first.keys.join('، ')}`
        : (first?.message ?? 'بيانات غير مكتملة');
    res.status(400).json({ success: false, error });
    return;
  }

  const repId = auth.repId;
  if (!repId) {
    res.status(400).json({ success: false, error: 'لا يوجد مندوب مسند' });
    return;
  }

  const visit = checkVisitDate(parsed.data.visitDate);
  if (!visit.ok) {
    res.status(400).json({ success: false, error: visit.error });
    return;
  }

  // XIX: the district has to be one of the rep's own. Another rep's district and
  // a district that does not exist answer the same way, so the reply reveals
  // nothing about other reps' records.
  // الحي المشال من قائمة المندوب ما ينفعش تتسجل عليه فرصة جديدة.
  const districtId = await resolveDistrict(repId, parsed.data);
  if (!districtId) {
    res.status(400).json({ success: false, error: 'اختر حيًا من قائمة أحيائك' });
    return;
  }

  const opportunity = await prisma.opportunity.create({
    data: {
      name: parsed.data.name,
      districtId,
      visitDate: visit.date,
      result: parsed.data.result,
      repId,
    },
  });

  await audit({
    userId: auth.userId,
    action: 'create',
    entity: 'opportunity',
    entityId: opportunity.id,
    newValue: {
      name: opportunity.name,
      districtId: opportunity.districtId,
      districtName: parsed.data.districtName ?? null,
      visitDate: parsed.data.visitDate,
      result: opportunity.result,
    },
  });

  res.status(201).json({ success: true, data: opportunity });
});

router.get('/:id', async (req, res) => {
  const auth = req.auth!;
  const opportunity = await prisma.opportunity.findUnique({
    where: { id: req.params.id },
    include: {
      district: true,
      lead: { include: { offers: { orderBy: { createdAt: 'desc' } } } },
    },
  });

  if (!opportunity) {
    res.status(404).json({ success: false, error: 'الفرصة غير موجودة' });
    return;
  }
  if (auth.role !== 'admin' && opportunity.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  res.json({ success: true, data: opportunity });
});

const convertSchema = z.object({
  clientName: z.string().trim().min(1, 'اسم العميل مطلوب'),
  phone: z.string().min(1, 'جوال العميل مطلوب'),
});

// FR-05 / T010: the phone is checked on the way in, and the answer carries the
// field name so the form can print the message under the phone input.
router.post('/:id/convert', saudiPhone, async (req, res) => {
  const auth = req.auth!;
  const parsed = convertSchema.safeParse(req.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path[0] === 'phone' ? 'phone' : 'clientName';
    res.status(400).json({
      success: false,
      error: issue?.message ?? 'بيانات غير مكتملة',
      field,
    });
    return;
  }

  const opportunity = await prisma.opportunity.findUnique({
    where: { id: req.params.id },
  });
  if (!opportunity) {
    res.status(404).json({ success: false, error: 'الفرصة غير موجودة' });
    return;
  }
  if (auth.role !== 'admin' && opportunity.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }
  const result = await prisma.$transaction(async (tx) => {
    // احتفظ بالعميل نفسه عند إعادة فتح الفرصة. فصل العميل قد يقطع رابط
    // العروض القديمة بالفرصة. شرط الحالة يمنع تحويل فرصة انتهت أو تكرار التحويل.
    const moved = await tx.opportunity.updateMany({
      where: {
        id: opportunity.id,
        leadId: opportunity.leadId,
        status: opportunity.leadId ? 'opportunity' : { in: ['opportunity', 'lead'] },
      },
      data: { status: 'lead' },
    });
    if (!moved.count) return null;

    const client = { clientName: parsed.data.clientName, phone: parsed.data.phone };
    const lead = opportunity.leadId
      ? await tx.lead.update({ where: { id: opportunity.leadId }, data: client })
      : await tx.lead.create({
          data: { ...client, repId: opportunity.repId, districtId: opportunity.districtId },
        });
    if (!opportunity.leadId) {
      await tx.opportunity.update({ where: { id: opportunity.id }, data: { leadId: lead.id } });
    }
    await audit({
      tx,
      userId: auth.userId,
      action: 'convert',
      entity: 'opportunity',
      entityId: opportunity.id,
      oldValue: { status: opportunity.status },
      newValue: { leadId: lead.id, clientName: lead.clientName, status: 'lead' },
    });
    return lead;
  });

  if (!result) {
    res.status(409).json({ success: false, error: 'لا يمكن تحويل هذه الفرصة في حالتها الحالية.' });
    return;
  }
  res.status(opportunity.leadId ? 200 : 201).json({ success: true, data: result });
});

router.patch('/:id/hide', async (req, res) => {
  const auth = req.auth!;
  const opportunity = await prisma.opportunity.findUnique({
    where: { id: req.params.id },
  });
  if (!opportunity) {
    res.status(404).json({ success: false, error: 'الفرصة غير موجودة' });
    return;
  }
  if (auth.role !== 'admin' && opportunity.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  const updated = await prisma.opportunity.update({
    where: { id: opportunity.id },
    data: { hidden: !opportunity.hidden },
  });

  await audit({
    userId: auth.userId,
    action: updated.hidden ? 'hide' : 'show',
    entity: 'opportunity',
    entityId: opportunity.id,
    oldValue: { hidden: opportunity.hidden },
    newValue: { hidden: updated.hidden },
  });

  res.json({ success: true, data: updated });
});

const statusSchema = z.object({
  status: z.enum(['opportunity', 'lead', 'offer_sent', 'approved', 'rejected'], {
    errorMap: () => ({ message: 'حالة الفرصة غير صالحة' }),
  }),
});

router.patch('/:id/status', async (req, res) => {
  const auth = req.auth!;
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message ?? 'بيانات غير مكتملة',
    });
    return;
  }

  const opportunity = await prisma.opportunity.findUnique({
    where: { id: req.params.id },
  });
  if (!opportunity) {
    res.status(404).json({ success: false, error: 'الفرصة غير موجودة' });
    return;
  }
  if (auth.role !== 'admin' && opportunity.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  // «مرفوضة» بإيد المندوب مطلوبة في FR-13، لكن «معتمدة» و«تم إرسال عرض»
  // مسارهم التعميد. لو اتحطوا بإيد المندوب العدّادات بتعد معتمدات مش موجودة.
  if (auth.role !== 'admin' && (parsed.data.status === 'approved' || parsed.data.status === 'offer_sent')) {
    res.status(403).json({
      success: false,
      error: 'هذه الحالة تُحدَّد من مسار العرض، لا من شاشة الفرصة.',
    });
    return;
  }

  if (parsed.data.status === 'lead' && opportunity.status !== 'lead') {
    res.status(409).json({
      success: false,
      error: 'حوّل الفرصة إلى عميل محتمل بإدخال اسم العميل وجواله.',
    });
    return;
  }

  const updated = await prisma.opportunity.update({
    where: { id: opportunity.id },
    data: { status: parsed.data.status },
  });

  await audit({
    userId: auth.userId,
    action: 'status',
    entity: 'opportunity',
    entityId: opportunity.id,
    oldValue: { status: opportunity.status },
    newValue: { status: updated.status },
  });

  res.json({ success: true, data: updated });
});

router.delete('/:id', async (req, res) => {
  const auth = req.auth!;
  const opportunity = await prisma.opportunity.findUnique({
    where: { id: req.params.id },
  });
  if (!opportunity) {
    res.status(404).json({ success: false, error: 'الفرصة غير موجودة' });
    return;
  }
  if (auth.role !== 'admin' && opportunity.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  // leadId is a nullable FK on Opportunity: deleting the opportunity keeps the lead
  await prisma.opportunity.delete({ where: { id: opportunity.id } });

  await audit({
    userId: auth.userId,
    action: 'delete',
    entity: 'opportunity',
    entityId: opportunity.id,
    oldValue: { name: opportunity.name, status: opportunity.status },
  });

  res.json({ success: true, data: { id: opportunity.id } });
});

export default router;
