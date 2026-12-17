import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { appToday, dayBound, storedDay } from '../lib/day';
import { reminderInstant, reminderState } from '../lib/districtReminder';
import { clockInZone } from '../lib/day';
import { audit } from '../lib/audit';

const router = Router();
router.use(requireAuth);

/**
 * FR-01 / T020: a planned visit date carries one reminder, at 6:00 AM on the
 * visit day in the business timezone. Clearing the date clears the reminder;
 * moving the date moves the reminder and re-opens it if it was marked done.
 */
async function saveVisitReminder(
  districtId: string,
  plannedVisitDate: Date | null,
  db: Prisma.TransactionClient = prisma
): Promise<void> {
  if (!plannedVisitDate) {
    await db.districtReminder.deleteMany({ where: { districtId } });
    return;
  }
  const scheduledFor = reminderInstant(storedDay(plannedVisitDate));
  await db.districtReminder.upsert({
    where: { districtId },
    create: { districtId, scheduledFor },
    update: { scheduledFor, doneAt: null },
  });
}

router.get('/', async (req, res) => {
  const auth = req.auth!;
  // الحي المشال من قائمة المندوب مابيظهرش في أي قائمة، وصفّه بيفضل في الداتابيز
  // عشان الفرص والعملاء اللي اتسجلوا فيه ما يتيموش.
  const where = {
    removedAt: null,
    ...(auth.role === 'admin' ? {} : { repId: auth.repId ?? '__none__' }),
  };

  const districts = await prisma.district.findMany({
    where,
    orderBy: { name: 'asc' },
    include: {
      _count: { select: { opportunities: true } },
      reminder: { select: { scheduledFor: true, doneAt: true } },
    },
  });

  // T019: every row carries its reminder state (upcoming / due / late / done).
  // A visit already recorded on the planned day marks the reminder done, so the
  // screen never nags about a visit the rep has filed.
  const now = new Date();
  const today = appToday(now);
  const planned = districts.filter((d) => d.plannedVisitDate !== null);
  // المقارنة على الأزواج (حي + يوم) مش على قائمتين منفصلتين: الضرب التقاطعي
  // كان بيعلّم تذكير حي أ «منجز» بسبب زيارة في حي ب في نفس اليوم.
  const recorded = planned.length
    ? await prisma.opportunity.findMany({
        where: {
          OR: planned.map((d) => ({
            districtId: d.id,
            visitDate: d.plannedVisitDate as Date,
          })),
        },
        select: { districtId: true, visitDate: true },
      })
    : [];
  const recordedKeys = new Set(recorded.map((r) => `${r.districtId}:${storedDay(r.visitDate)}`));

  // A district planned before this reminder existed, or seeded straight into
  // the table, has no reminder row yet. The planned date is what schedules it,
  // so the read fills the gap instead of showing the row without a reminder.
  const missing = planned.filter((d) => !d.reminder && d.plannedVisitDate);
  if (missing.length > 0) {
    // قراءة على GET ما تعملش كتابة في لوب (N+1): كتابة واحدة، والتكرار
    // بيتجاهله الفهرس الفريد على districtId.
    await prisma.districtReminder.createMany({
      data: missing.map((d) => ({
        districtId: d.id,
        scheduledFor: reminderInstant(storedDay(d.plannedVisitDate as Date)),
      })),
      skipDuplicates: true,
    });
    for (const district of missing) {
      district.reminder = {
        scheduledFor: reminderInstant(storedDay(district.plannedVisitDate as Date)),
        doneAt: null,
      };
    }
  }

  res.json({
    success: true,
    data: districts.map((district) => ({
      ...district,
      // 06:00 on the business clock, whatever timezone the screen is opened in.
      reminder: district.reminder
        ? { ...district.reminder, clock: clockInZone(district.reminder.scheduledFor) }
        : null,
      reminderStatus: reminderState(
        district.reminder,
        today,
        now,
        district.plannedVisitDate
          ? recordedKeys.has(`${district.id}:${storedDay(district.plannedVisitDate)}`)
          : false
      ),
    })),
  });
});

// شاشة الأحياء بتطلب اسم الحي والتاريخ بس، والمدينة والتفاصيل اختيارية.
const createSchema = z.object({
  name: z.string().trim().min(1, 'اسم الحي مطلوب'),
  city: z.string().trim().optional(),
  targetDate: z.string().date().optional(),
  plannedVisitDate: z.string().date().optional().nullable(),
  details: z.string().trim().optional().nullable(),
  repId: z.string().uuid().optional(),
});

router.post('/', async (req, res) => {
  const auth = req.auth!;
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'بيانات الحي غير مكتملة' });
    return;
  }

  // T023: Representative isolation - rep can only create districts for themselves
  let repId: string | null | undefined;
  if (auth.role === 'admin') {
    repId = parsed.data.repId ?? undefined;
  } else {
    // rep must use their own repId, ignore any from request body
    repId = auth.repId ?? undefined;
  }

  if (!repId) {
    res.status(400).json({ success: false, error: 'لا يوجد مندوب مسند' });
    return;
  }

  if (auth.role === 'admin' && !(await prisma.rep.findUnique({ where: { id: repId }, select: { id: true } }))) {
    res.status(404).json({ success: false, error: 'المندوب غير موجود' });
    return;
  }

  const district = await prisma.$transaction(async (tx) => {
    const district = await tx.district.create({
      data: {
        name: parsed.data.name,
        city: parsed.data.city ?? '',
        targetDate: dayBound(parsed.data.targetDate ?? appToday()),
        plannedVisitDate: parsed.data.plannedVisitDate ? dayBound(parsed.data.plannedVisitDate) : null,
        details: parsed.data.details?.trim() ? parsed.data.details.trim() : null,
        repId,
      },
    });
    await saveVisitReminder(district.id, district.plannedVisitDate, tx);
    await audit({
      tx,
      userId: auth.userId,
      action: 'create',
      entity: 'district',
      entityId: district.id,
      newValue: {
        name: district.name,
        city: district.city,
        details: district.details,
        repId: district.repId,
      },
    });
    return district;
  });

  res.status(201).json({ success: true, data: district });
});

router.patch('/:id/plan', async (req, res) => {
  const auth = req.auth!;
  const parsed = z.object({ plannedVisitDate: z.string().nullable() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'تاريخ غير صالح' });
    return;
  }

  const district = await prisma.district.findUnique({
    where: { id: req.params.id },
  });
  if (!district || district.removedAt) {
    res.status(404).json({ success: false, error: 'الحي غير موجود' });
    return;
  }
  if (auth.role !== 'admin' && district.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  const updated = await prisma.district.update({
    where: { id: district.id },
    data: {
      plannedVisitDate: parsed.data.plannedVisitDate
        ? new Date(parsed.data.plannedVisitDate)
        : null,
    },
  });

  await saveVisitReminder(updated.id, updated.plannedVisitDate);

  await audit({
    userId: auth.userId,
    action: 'plan',
    entity: 'district',
    entityId: updated.id,
    oldValue: { plannedVisitDate: district.plannedVisitDate },
    newValue: { plannedVisitDate: updated.plannedVisitDate },
  });

  res.json({ success: true, data: updated });
});

const updateSchema = z
  .object({
    name: z.string().min(1, 'اسم الحي مطلوب').optional(),
    city: z.string().optional(),
    targetDate: z.string().min(1, 'التاريخ المستهدف مطلوب').optional(),
    plannedVisitDate: z.string().nullable().optional(),
    details: z.string().nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'لا توجد بيانات للتحديث',
  });

router.patch('/:id', async (req, res) => {
  const auth = req.auth!;
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message ?? 'بيانات غير مكتملة',
    });
    return;
  }

  const district = await prisma.district.findUnique({
    where: { id: req.params.id },
  });
  if (!district || district.removedAt) {
    res.status(404).json({ success: false, error: 'الحي غير موجود' });
    return;
  }
  if (auth.role !== 'admin' && district.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  const data: {
    name?: string;
    city?: string;
    targetDate?: Date;
    plannedVisitDate?: Date | null;
    details?: string | null;
  } = {};
  if (parsed.data.name !== undefined) data.name = parsed.data.name;
  if (parsed.data.city !== undefined) data.city = parsed.data.city;
  if (parsed.data.targetDate !== undefined) data.targetDate = new Date(parsed.data.targetDate);
  if (parsed.data.plannedVisitDate !== undefined) {
    data.plannedVisitDate = parsed.data.plannedVisitDate
      ? new Date(parsed.data.plannedVisitDate)
      : null;
  }
  if (parsed.data.details !== undefined) {
    data.details = parsed.data.details?.trim() ? parsed.data.details.trim() : null;
  }

  const updated = await prisma.district.update({
    where: { id: district.id },
    data,
  });

  if (parsed.data.plannedVisitDate !== undefined) {
    await saveVisitReminder(updated.id, updated.plannedVisitDate);
  }

  await audit({
    userId: auth.userId,
    action: 'update',
    entity: 'district',
    entityId: updated.id,
    oldValue: {
      name: district.name,
      city: district.city,
      targetDate: district.targetDate,
      details: district.details,
    },
    newValue: data,
  });

  res.json({ success: true, data: updated });
});

// T019: the rep can close a reminder without changing the planned date.
router.patch('/:id/reminder/done', async (req, res) => {
  const auth = req.auth!;
  const district = await prisma.district.findUnique({ where: { id: req.params.id } });
  if (!district || district.removedAt) {
    res.status(404).json({ success: false, error: 'الحي غير موجود' });
    return;
  }
  if (auth.role !== 'admin' && district.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  const reminder = await prisma.districtReminder.findUnique({ where: { districtId: district.id } });
  if (!reminder) {
    res.status(404).json({ success: false, error: 'لا يوجد تذكير لهذا الحي' });
    return;
  }

  const updated = await prisma.districtReminder.update({
    where: { districtId: district.id },
    data: { doneAt: new Date() },
  });

  await audit({
    userId: auth.userId,
    action: 'reminder_done',
    entity: 'district',
    entityId: district.id,
    oldValue: { doneAt: reminder.doneAt },
    newValue: { doneAt: updated.doneAt },
  });

  res.json({ success: true, data: updated });
});

/**
 * DELETE /api/districts/:id — إزالة الحي من أحياء المندوب.
 *
 * الإزالة بتشيل الإسناد بس: الحي بيختفي من كل قوايم الأحياء ومن شاشة التخطيط،
 * لكن صفّه بيفضل مخزَّن، وكل فرصة وكل عميل سجّلهم المندوب جوّاه بيفضلوا زي ما
 * هما وبنفس نسبهم له. مفيش صف شغل بيتحذف هنا، والتاريخ ما بيتعدّلش.
 */
router.delete('/:id', async (req, res) => {
  const auth = req.auth!;
  const district = await prisma.district.findUnique({
    where: { id: req.params.id },
  });
  if (!district || district.removedAt) {
    res.status(404).json({ success: false, error: 'الحي غير موجود' });
    return;
  }
  if (auth.role !== 'admin' && district.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  await prisma.$transaction(async (tx) => {
    await tx.district.update({ where: { id: district.id }, data: { removedAt: new Date() } });
    // تذكير الزيارة ملوش لازمة بعد الإزالة: الحي نفسه مش في خطة المندوب.
    await tx.districtReminder.deleteMany({ where: { districtId: district.id } });
    await audit({
      tx,
      userId: auth.userId,
      action: 'delete',
      entity: 'district',
      entityId: district.id,
      oldValue: { name: district.name, city: district.city, repId: district.repId },
    });
  });

  res.json({ success: true, data: { id: district.id } });
});

const reassignSchema = z.object({ repId: z.string().uuid() });

/**
 * PATCH /api/districts/:id/rep — المدير ينقل حيًا من مندوب لمندوب.
 *
 * النقل بيتغيّر على صف الحي بس. الفرص اللي اتسجلت قبل كده على المندوب القديم
 * بتفضل باسمه (Opportunity.repId ما بتتلمسش)، فمستهدف وأرقام الشهر القديم ما
 * بتتغيّر. الفرص الجديدة بس هي اللي بتتسجل على المندوب الجديد. ومفيش حذف هنا:
 * عميل محتمل أو فرصة أو تذكير بيفضلوا زي ما هما، مربوطين بنفس الحي.
 */
router.patch('/:id/rep', async (req, res) => {
  const auth = req.auth!;
  if (auth.role !== 'admin') {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }
  const parsed = reassignSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'بيانات غير صحيحة' });
    return;
  }

  const district = await prisma.district.findUnique({
    where: { id: req.params.id },
    include: { rep: { select: { id: true, name: true } } },
  });
  if (!district || district.removedAt) {
    res.status(404).json({ success: false, error: 'الحي غير موجود' });
    return;
  }

  const target = await prisma.rep.findUnique({
    where: { id: parsed.data.repId },
    select: { id: true, name: true },
  });
  if (!target) {
    res.status(404).json({ success: false, error: 'المندوب غير موجود' });
    return;
  }
  if (target.id === district.repId) {
    res.json({ success: true, data: { id: district.id, repId: target.id, repName: target.name } });
    return;
  }

  await prisma.$transaction(async (tx) => {
    await tx.district.update({ where: { id: district.id }, data: { repId: target.id } });
    // repId في القيمتين عشان الحركة تظهر في سجل المندوب القديم والجديد الاتنين.
    await audit({
      tx,
      userId: auth.userId,
      action: 'reassign_rep',
      entity: 'district',
      entityId: district.id,
      oldValue: { name: district.name, repId: district.repId, repName: district.rep.name },
      newValue: { name: district.name, repId: target.id, repName: target.name },
    });
  });

  res.json({ success: true, data: { id: district.id, repId: target.id, repName: target.name } });
});

export default router;
