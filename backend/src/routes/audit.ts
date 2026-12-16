import { Router } from 'express';
import prisma from '../lib/prisma';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { dayBound } from '../lib/day';
import { auditActionLabel, auditChanges } from '../lib/auditLabels';

const router = Router();

// FR-27: سجل التعديل للإدارة فقط، للقراءة فقط. لا مسار في النظام يعدّل صفًا
// فيه أو يحذفه.
router.use(requireAuth, requireAdmin);

const MAX_ROWS = 200;

/**
 * GET /api/audit — سجل الحركة.
 *
 * كل صف يقول مَن فعلها ووقتها وما الذي تغيّر. الفلترة بالمستخدم والكيان ونوع
 * الحركة والفترة، والأحدث أولًا. هذا هو السجل الذي يُحاسب به الأدمن نفسه:
 * أفعاله تظهر باسمه، فلا يختلط رقم المندوب بعمل الأدمن.
 */
router.get('/', async (req, res) => {
  const { userId, entity, action, from, to } = req.query as Record<string, string | undefined>;

  const where: Record<string, unknown> = {};
  if (userId) where.userId = userId;
  if (entity) where.entity = entity;
  if (action) where.action = action;
  if (from || to) {
    where.at = {
      ...(from ? { gte: dayBound(from) } : {}),
      ...(to ? { lte: dayBound(to) } : {}),
    };
  }

  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { at: 'desc' },
      take: MAX_ROWS,
      include: { user: { select: { id: true, name: true, role: true } } },
    }),
    prisma.auditLog.count({ where }),
  ]);

  // اسم الكيان بدل الـUUID: السجل بيتقرا بالعربي، والمعرّف التقني ما يظهرش
  // للمدير في عمود «الكيان».
  const idsByEntity = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!idsByEntity.has(row.entity)) idsByEntity.set(row.entity, new Set());
    idsByEntity.get(row.entity)!.add(row.entityId);
  }

  const labelFor = new Map<string, string>();
  const collect = (entity: string) => [...(idsByEntity.get(entity) ?? [])];

  if (idsByEntity.has('offer')) {
    const offers = await prisma.offer.findMany({
      where: { id: { in: collect('offer') } },
      select: { id: true, offerNo: true },
    });
    for (const offer of offers) labelFor.set(`offer:${offer.id}`, offer.offerNo);
  }
  if (idsByEntity.has('opportunity')) {
    const opportunities = await prisma.opportunity.findMany({
      where: { id: { in: collect('opportunity') } },
      select: { id: true, name: true },
    });
    for (const opportunity of opportunities) {
      labelFor.set(`opportunity:${opportunity.id}`, opportunity.name);
    }
  }
  if (idsByEntity.has('note')) {
    const notes = await prisma.note.findMany({
      where: { id: { in: collect('note') } },
      select: { id: true, clientName: true },
    });
    for (const note of notes) labelFor.set(`note:${note.id}`, note.clientName);
  }
  if (idsByEntity.has('district')) {
    const districts = await prisma.district.findMany({
      where: { id: { in: collect('district') } },
      select: { id: true, name: true },
    });
    for (const district of districts) labelFor.set(`district:${district.id}`, district.name);
  }
  if (idsByEntity.has('user')) {
    const users = await prisma.user.findMany({
      where: { id: { in: collect('user') } },
      select: { id: true, name: true },
    });
    for (const user of users) labelFor.set(`user:${user.id}`, user.name);
  }

  res.json({
    success: true,
    data: {
      total,
      limit: MAX_ROWS,
      rows: rows.map((row) => ({
        entityLabel: labelFor.get(`${row.entity}:${row.entityId}`) ?? null,
        id: row.id,
        at: row.at,
        userId: row.user.id,
        userName: row.user.name,
        userRole: row.user.role,
        action: row.action,
        // التسميات من مصدر واحد (lib/auditLabels): الأكواد ما توصلش للشاشة.
        actionLabel: auditActionLabel(row.action),
        changes: auditChanges(row.oldValue, row.newValue),
        entity: row.entity,
        entityId: row.entityId,
        oldValue: row.oldValue,
        newValue: row.newValue,
      })),
    },
  });
});

export default router;
