import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { canAccessRep } from '../lib/access';
import { saudiPhone } from '../middleware/zod.middleware';
import { pageMeta, readPage } from '../lib/pagination';
import { audit } from '../lib/audit';
import { appToday, storedDay } from '../lib/day';
import type { TokenPayload } from '../lib/jwt';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const auth = req.auth!;
  const where = auth.role === 'admin' ? {} : { creator: { rep: { id: auth.repId ?? '__none__' } } };

  const paging = readPage(req.query as Record<string, unknown>);
  const [notes, total] = await Promise.all([
    prisma.note.findMany({
    where,
    orderBy: { reminderDate: 'asc' },
    ...(paging ? { skip: paging.skip, take: paging.take } : {}),
    include: {
      offer: {
        select: {
          offerNo: true,
          lead: { select: { opportunity: { select: { name: true } } } },
        },
      },
    },
    }),
    paging ? prisma.note.count({ where }) : Promise.resolve(0),
  ]);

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
      // التذكرة المرتبطة بعرض تتعرف باسم الفرصة، زي ما العرض نفسه بيتعرف
      // باسمها. التذكرة اليدوية (بدون عرض) تفضل باسم العميل اللي اتكتب فيها.
      opportunityName: n.offer?.lead?.opportunity?.name ?? null,
      displayStatus,
    };
  });

  res.json({
    success: true,
    data: decorated,
    ...(paging ? pageMeta(paging, total) : {}),
  });
});

// اسم العميل وجواله اختياريان (طلب المستخدم): الخانتان فاضيتان مسموحتان،
// والحفظ بيمشي من غيرهما. لو اتكتب جوال بيتحقق من صيغته زي الأول.
const createSchema = z.object({
  clientName: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  requiredAction: z.string().min(1),
  reminderDate: z.string().min(1),
  offerId: z.string().uuid().optional().nullable(),
});

router.post('/', saudiPhone, async (req, res) => {
  const auth = req.auth!;
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'بيانات التذكير غير مكتملة' });
    return;
  }

  // ربط التذكرة بعرض لازم يتحقق من ملكية العرض: من غير كده مندوب يقدر
  // يعلّق على عرض مندوب تاني لو معاه الـid.
  if (parsed.data.offerId) {
    const offer = await prisma.offer.findUnique({
      where: { id: parsed.data.offerId },
      select: { id: true, lead: { select: { repId: true } } },
    });
    if (!offer || !canAccessRep(auth, offer.lead.repId)) {
      res.status(404).json({ success: false, error: 'العرض غير موجود' });
      return;
    }
  }

  const note = await prisma.note.create({
    data: {
      clientName: parsed.data.clientName ?? '',
      phone: parsed.data.phone ?? '',
      requiredAction: parsed.data.requiredAction,
      reminderDate: new Date(parsed.data.reminderDate),
      offerId: parsed.data.offerId ?? null,
      createdBy: auth.userId,
    },
  });

  await audit({
    userId: auth.userId,
    action: 'create',
    entity: 'note',
    entityId: note.id,
    newValue: { clientName: note.clientName, reminderDate: note.reminderDate },
  });

  res.status(201).json({ success: true, data: note });
});

// The note is editable from its own panel: the text, the client and the
// reminder day. The status keeps its own endpoint, so editing never marks a
// note done by accident.
const updateSchema = z.object({
  clientName: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  requiredAction: z.string().min(1).optional(),
  reminderDate: z.string().min(1).optional(),
});

router.patch('/:id', saudiPhone, async (req, res) => {
  const auth = req.auth as TokenPayload;
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'بيانات الملاحظة غير مكتملة' });
    return;
  }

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
    data: {
      ...(parsed.data.clientName !== undefined ? { clientName: parsed.data.clientName } : {}),
      ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
      ...(parsed.data.requiredAction !== undefined
        ? { requiredAction: parsed.data.requiredAction }
        : {}),
      ...(parsed.data.reminderDate !== undefined
        ? { reminderDate: new Date(parsed.data.reminderDate) }
        : {}),
    },
  });

  await audit({
    userId: auth.userId,
    action: 'update',
    entity: 'note',
    entityId: note.id,
    oldValue: {
      clientName: note.clientName,
      phone: note.phone,
      requiredAction: note.requiredAction,
      reminderDate: note.reminderDate.toISOString().slice(0, 10),
    },
    newValue: {
      clientName: updated.clientName,
      phone: updated.phone,
      requiredAction: updated.requiredAction,
      reminderDate: updated.reminderDate.toISOString().slice(0, 10),
    },
  });

  res.json({ success: true, data: updated });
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
  await audit({
    userId: auth.userId,
    action: 'done',
    entity: 'note',
    entityId: note.id,
    oldValue: { status: note.status },
    newValue: { status: updated.status },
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
  await audit({
    userId: auth.userId,
    action: 'delete',
    entity: 'note',
    entityId: note.id,
    oldValue: { clientName: note.clientName },
  });
  res.json({ success: true, data: { id: note.id } });
});

export default router;
