import { Router } from 'express';
import prisma from '../lib/prisma';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { dayBound } from '../lib/day';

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

  res.json({
    success: true,
    data: {
      total,
      limit: MAX_ROWS,
      rows: rows.map((row) => ({
        id: row.id,
        at: row.at,
        userId: row.user.id,
        userName: row.user.name,
        userRole: row.user.role,
        action: row.action,
        entity: row.entity,
        entityId: row.entityId,
        oldValue: row.oldValue,
        newValue: row.newValue,
      })),
    },
  });
});

export default router;
