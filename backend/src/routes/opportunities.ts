import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { audit } from '../lib/audit';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const auth = req.auth!;
  const { districtId, status, from, to, page } = req.query as Record<string, string | undefined>;

  const where: Record<string, unknown> = {};
  if (auth.role !== 'admin') where.repId = auth.repId ?? '__none__';
  if (auth.role !== 'admin' || req.query.hidden !== 'true') where.hidden = false;
  if (districtId) where.districtId = districtId;
  if (status && status !== 'all') where.status = status;
  if (from || to) {
    where.visitDate = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(to) } : {}),
    };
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
        lead: { select: { id: true, clientName: true } },
      },
    }),
    prisma.opportunity.count({ where }),
  ]);

  res.json({
    success: true,
    data: {
      rows,
      total,
      page: current,
      pages: Math.max(1, Math.ceil(total / take)),
    },
  });
});

const createSchema = z.object({
  name: z.string().min(1, 'اسم الفرصة مطلوب'),
  districtId: z.string().uuid(),
  visitDate: z.string().min(1),
  result: z.string().min(1, 'نتيجة الزيارة مطلوبة'),
});

router.post('/', async (req, res) => {
  const auth = req.auth!;
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message ?? 'بيانات غير مكتملة',
    });
    return;
  }

  const repId = auth.repId;
  if (!repId) {
    res.status(400).json({ success: false, error: 'لا يوجد مندوب مسند' });
    return;
  }

  const opportunity = await prisma.opportunity.create({
    data: {
      name: parsed.data.name,
      districtId: parsed.data.districtId,
      visitDate: new Date(parsed.data.visitDate),
      result: parsed.data.result,
      repId,
    },
  });

  await audit({
    userId: auth.userId,
    action: 'create',
    entity: 'opportunity',
    entityId: opportunity.id,
    newValue: { name: opportunity.name },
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
  clientName: z.string().min(1, 'اسم العميل مطلوب'),
  phone: z.string().min(9, 'جوال العميل مطلوب'),
});

router.post('/:id/convert', async (req, res) => {
  const auth = req.auth!;
  const parsed = convertSchema.safeParse(req.body);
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
  if (opportunity.leadId) {
    res.status(409).json({ success: false, error: 'تم تحويل هذه الفرصة مسبقًا' });
    return;
  }

  const result = await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.create({
      data: {
        clientName: parsed.data.clientName,
        phone: parsed.data.phone,
        repId: opportunity.repId,
        districtId: opportunity.districtId,
      },
    });

    await tx.opportunity.update({
      where: { id: opportunity.id },
      data: { leadId: lead.id, status: 'lead' },
    });

    return lead;
  });

  await audit({
    userId: auth.userId,
    action: 'convert',
    entity: 'opportunity',
    entityId: opportunity.id,
    newValue: { leadId: result.id, clientName: result.clientName },
  });

  res.status(201).json({ success: true, data: result });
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

  const updated = await prisma.opportunity.update({
    where: { id: opportunity.id },
    data: { status: parsed.data.status },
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

  res.json({ success: true, data: { id: opportunity.id } });
});

export default router;
