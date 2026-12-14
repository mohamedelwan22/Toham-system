import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const auth = req.auth!;
  const where = auth.role === 'admin' ? {} : { repId: auth.repId ?? '__none__' };

  const districts = await prisma.district.findMany({
    where,
    orderBy: { name: 'asc' },
    include: {
      _count: { select: { opportunities: true } },
    },
  });

  res.json({ success: true, data: districts });
});

const createSchema = z.object({
  name: z.string().min(1),
  city: z.string().min(1),
  targetDate: z.string().min(1),
  plannedVisitDate: z.string().optional().nullable(),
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

  const district = await prisma.district.create({
    data: {
      name: parsed.data.name,
      city: parsed.data.city,
      targetDate: new Date(parsed.data.targetDate),
      plannedVisitDate: parsed.data.plannedVisitDate
        ? new Date(parsed.data.plannedVisitDate)
        : null,
      repId,
    },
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
  if (!district) {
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

  res.json({ success: true, data: updated });
});

const updateSchema = z
  .object({
    name: z.string().min(1, 'اسم الحي مطلوب').optional(),
    city: z.string().min(1, 'المدينة مطلوبة').optional(),
    targetDate: z.string().min(1, 'التاريخ المستهدف مطلوب').optional(),
    plannedVisitDate: z.string().nullable().optional(),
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
  if (!district) {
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
  } = {};
  if (parsed.data.name !== undefined) data.name = parsed.data.name;
  if (parsed.data.city !== undefined) data.city = parsed.data.city;
  if (parsed.data.targetDate !== undefined) data.targetDate = new Date(parsed.data.targetDate);
  if (parsed.data.plannedVisitDate !== undefined) {
    data.plannedVisitDate = parsed.data.plannedVisitDate
      ? new Date(parsed.data.plannedVisitDate)
      : null;
  }

  const updated = await prisma.district.update({
    where: { id: district.id },
    data,
  });

  res.json({ success: true, data: updated });
});

router.delete('/:id', async (req, res) => {
  const auth = req.auth!;
  const district = await prisma.district.findUnique({
    where: { id: req.params.id },
    include: { _count: { select: { opportunities: true, leads: true } } },
  });
  if (!district) {
    res.status(404).json({ success: false, error: 'الحي غير موجود' });
    return;
  }
  if (auth.role !== 'admin' && district.repId !== auth.repId) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }
  if (district._count.opportunities > 0 || district._count.leads > 0) {
    res.status(409).json({
      success: false,
      error: 'لا يمكن حذف الحي لوجود فرص أو عملاء مرتبطين به',
    });
    return;
  }

  await prisma.district.delete({ where: { id: district.id } });

  res.json({ success: true, data: { id: district.id } });
});

export default router;
