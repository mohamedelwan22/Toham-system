import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { audit } from '../lib/audit';

const router = Router();
router.use(requireAuth);

/**
 * عهدة المناديب.
 *
 * المدير بيضيف بند عهدة لمندوب (نص البند + ملاحظات اختيارية) وبيشوف كل
 * مندوب إدّاه إيه. المندوب بيفتح نفس الصفحة قراءة فقط، وبيشوف عهدته هو بس —
 * عهد أي مندوب تاني ما بتوصلوش أصلًا من الخادم.
 */
router.get('/', async (req, res) => {
  const auth = req.auth!;

  if (auth.role === 'admin') {
    const reps = await prisma.rep.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        status: true,
        custodies: {
          orderBy: { createdAt: 'desc' },
          select: { id: true, text: true, note: true, createdAt: true },
        },
      },
    });
    res.json({
      success: true,
      data: {
        role: 'admin',
        reps: reps.map((rep) => ({
          repId: rep.id,
          name: rep.name,
          status: rep.status,
          items: rep.custodies,
        })),
      },
    });
    return;
  }

  if (!auth.repId) {
    res.status(404).json({ success: false, error: 'لا يوجد مندوب مسند لهذا الحساب' });
    return;
  }

  const rep = await prisma.rep.findUnique({
    where: { id: auth.repId },
    select: {
      id: true,
      name: true,
      custodies: {
        orderBy: { createdAt: 'desc' },
        select: { id: true, text: true, note: true, createdAt: true },
      },
    },
  });
  if (!rep) {
    res.status(404).json({ success: false, error: 'لا يوجد مندوب مسند لهذا الحساب' });
    return;
  }

  res.json({
    success: true,
    data: { role: 'rep', reps: [{ repId: rep.id, name: rep.name, status: 'active', items: rep.custodies }] },
  });
});

const createSchema = z.object({
  repId: z.string({ required_error: 'اختر المندوب' }).uuid('اختر المندوب'),
  text: z.string({ required_error: 'اكتب بند العهدة' }).trim().min(1, 'اكتب بند العهدة'),
  note: z.string().trim().optional().nullable(),
});

router.post('/', async (req, res) => {
  const auth = req.auth!;
  if (auth.role !== 'admin') {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }

  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: parsed.error.issues[0]?.message ?? 'بيانات غير مكتملة' });
    return;
  }

  const rep = await prisma.rep.findUnique({
    where: { id: parsed.data.repId },
    select: { id: true, name: true },
  });
  if (!rep) {
    res.status(404).json({ success: false, error: 'المندوب غير موجود' });
    return;
  }

  const note = parsed.data.note?.trim() ? parsed.data.note.trim() : null;
  const created = await prisma.custody.create({
    data: { repId: rep.id, text: parsed.data.text, note, createdById: auth.userId },
  });

  await audit({
    userId: auth.userId,
    action: 'create',
    entity: 'custody',
    entityId: created.id,
    newValue: { repId: rep.id, repName: rep.name, text: created.text, note: created.note },
  });

  res.status(201).json({
    success: true,
    data: {
      id: created.id,
      repId: rep.id,
      text: created.text,
      note: created.note,
      createdAt: created.createdAt,
    },
  });
});

export default router;
