import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { canAccessRep } from '../lib/access';
import { appToday, storedDay } from '../lib/day';
import type { TokenPayload } from '../lib/jwt';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const auth = req.auth!;
  const where = auth.role === 'admin' ? {} : { creator: { rep: { id: auth.repId ?? '__none__' } } };

  const notes = await prisma.note.findMany({
    where,
    orderBy: { reminderDate: 'asc' },
    include: { offer: { select: { offerNo: true } } },
  });

  // A note dated today is due, not late. The old check compared the stored
  // date against `now`, and a date column reads as midnight, so today always
  // looked overdue. The comparison is now calendar day against calendar day.
  const today = appToday();
  const decorated = notes.map((n) => {
    const day = storedDay(n.reminderDate);
    const displayStatus =
      n.status === 'done' ? 'done' : day < today ? 'late' : day === today ? 'due' : 'upcoming';
    return {
      ...n,
      displayStatus,
    };
  });

  res.json({ success: true, data: decorated });
});

const createSchema = z.object({
  clientName: z.string().min(1),
  phone: z.string().min(9),
  requiredAction: z.string().min(1),
  reminderDate: z.string().min(1),
  offerId: z.string().uuid().optional().nullable(),
});

router.post('/', async (req, res) => {
  const auth = req.auth!;
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'بيانات التذكير غير مكتملة' });
    return;
  }

  const note = await prisma.note.create({
    data: {
      clientName: parsed.data.clientName,
      phone: parsed.data.phone,
      requiredAction: parsed.data.requiredAction,
      reminderDate: new Date(parsed.data.reminderDate),
      offerId: parsed.data.offerId ?? null,
      createdBy: auth.userId,
    },
  });

  res.status(201).json({ success: true, data: note });
});

router.patch('/:id/done', async (req, res) => {
  const auth = req.auth as TokenPayload;
  const note = await prisma.note.findUnique({
    where: { id: req.params.id },
    include: { creator: { include: { rep: true } } },
  });
  if (!note) {
    res.status(404).json({ success: false, error: 'التذكرة غير موجودة' });
    return;
  }
  if (!canAccessRep(auth, note.creator?.rep?.id)) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }
  const updated = await prisma.note.update({
    where: { id: note.id },
    data: { status: 'done' },
  });
  res.json({ success: true, data: updated });
});

router.delete('/:id', async (req, res) => {
  const auth = req.auth as TokenPayload;
  const note = await prisma.note.findUnique({
    where: { id: req.params.id },
    include: { creator: { include: { rep: true } } },
  });
  if (!note) {
    res.status(404).json({ success: false, error: 'التذكرة غير موجودة' });
    return;
  }
  if (!canAccessRep(auth, note.creator?.rep?.id)) {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }
  await prisma.note.delete({
    where: { id: note.id },
  });
  res.json({ success: true, data: { id: note.id } });
});

export default router;
