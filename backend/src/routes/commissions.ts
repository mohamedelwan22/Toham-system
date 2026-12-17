import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { requireAuth, requireAdmin } from '../middleware/auth';
import { audit } from '../lib/audit';

const router = Router();
router.use(requireAuth);

function startOfMonth(year: number, month: number): Date {
  return new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
}

function startOfNextMonth(year: number, month: number): Date {
  return new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
}

function readPeriod(query: Record<string, unknown>): { year: number; month: number } {
  const now = new Date();
  const rawYear = Number(query.year);
  const rawMonth = Number(query.month);
  return {
    year: Number.isInteger(rawYear) && rawYear >= 2000 && rawYear <= 2100 ? rawYear : now.getUTCFullYear(),
    month: Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12 ? rawMonth : now.getUTCMonth() + 1,
  };
}

/**
 * عمولات المناديب — للمدير وحده.
 *
 * الصف بيظهر للمندوب اللي حقّق مستهدف الشهر (المعتمد في الشهر ≥ المستهدف).
 * النسبة بيضبطها المدير لكل مندوب، والعمولة بتتحسب على النسبة الحالية في
 * كل قراءة، فتعديل النسبة بيغيّر الرقم على طول من غير أي خطوة إضافية.
 */
router.get('/reps', requireAdmin, async (req, res) => {
  const { year, month } = readPeriod(req.query as Record<string, unknown>);

  const reps = await prisma.rep.findMany({
    where: { status: 'active' },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, commissionPercent: true },
  });

  const [targets, approvals] = await Promise.all([
    prisma.target.findMany({ where: { year, month }, select: { representativeId: true, targetAmount: true } }),
    prisma.approval.findMany({
      where: { approvedAt: { gte: startOfMonth(year, month), lt: startOfNextMonth(year, month) } },
      select: { approvedAmount: true, offer: { select: { lead: { select: { repId: true } } } } },
    }),
  ]);

  const targetByRep = new Map(targets.map((row) => [row.representativeId, Number(row.targetAmount)]));
  const approvedByRep = new Map<string, number>();
  for (const row of approvals) {
    const repId = row.offer.lead.repId;
    approvedByRep.set(repId, (approvedByRep.get(repId) ?? 0) + Number(row.approvedAmount));
  }

  const rows = reps
    .map((rep) => {
      const targetAmount = targetByRep.get(rep.id) ?? 0;
      const achieved = approvedByRep.get(rep.id) ?? 0;
      const percent = rep.commissionPercent === null ? null : Number(rep.commissionPercent);
      const metTarget = targetAmount > 0 && achieved >= targetAmount;
      return {
        repId: rep.id,
        name: rep.name,
        targetAmount,
        achieved,
        achievementPercent: targetAmount > 0 ? Math.round((achieved / targetAmount) * 100) : null,
        metTarget,
        percent,
        commission: percent === null ? 0 : Math.round(achieved * (percent / 100) * 100) / 100,
      };
    })
    .filter((row) => row.metTarget);

  res.json({ success: true, data: { year, month, rows } });
});

const percentSchema = z.object({
  percent: z
    .number({ invalid_type_error: 'النسبة يجب أن تكون رقمًا' })
    .min(0, 'النسبة لا تقل عن صفر')
    .max(100, 'النسبة لا تتجاوز ١٠٠'),
});

router.patch('/reps/:repId', requireAdmin, async (req, res) => {
  const auth = req.auth!;
  const parsed = percentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: parsed.error.issues[0]?.message ?? 'النسبة غير صالحة' });
    return;
  }

  const rep = await prisma.rep.findUnique({
    where: { id: req.params.repId },
    select: { id: true, name: true, commissionPercent: true },
  });
  if (!rep) {
    res.status(404).json({ success: false, error: 'المندوب غير موجود' });
    return;
  }

  const percent = Math.round(parsed.data.percent * 100) / 100;
  const updated = await prisma.rep.update({
    where: { id: rep.id },
    data: { commissionPercent: percent },
  });

  await audit({
    userId: auth.userId,
    action: 'update',
    entity: 'rep_commission',
    entityId: rep.id,
    oldValue: { name: rep.name, percent: rep.commissionPercent === null ? null : Number(rep.commissionPercent) },
    newValue: { name: rep.name, percent },
  });

  res.json({ success: true, data: { repId: rep.id, percent } });
});

const fireSchema = z.object({
  year: z.number().int().min(2000).max(2100).optional(),
  month: z.number().int().min(1).max(12).optional(),
  day: z.number().int().min(1).max(31).nullable().optional(),
  totalIncome: z.number({ invalid_type_error: 'إجمالي الدخل يجب أن يكون رقمًا' }).min(0, 'إجمالي الدخل لا يقل عن صفر'),
  commission: z.number({ invalid_type_error: 'العمولة يجب أن تكون رقمًا' }).min(0, 'العمولة لا تقل عن صفر'),
  due: z.number({ invalid_type_error: 'المستحق يجب أن يكون رقمًا' }).min(0, 'المستحق لا يقل عن صفر'),
});

/** عمولة الطفايات: سجل لكل شهر، مع يوم اختياري. */
router.get('/fire', requireAdmin, async (req, res) => {
  const { year, month } = readPeriod(req.query as Record<string, unknown>);
  const row = await prisma.fireCommission.findUnique({ where: { year_month: { year, month } } });
  res.json({
    success: true,
    data: {
      year,
      month,
      day: row?.day ?? null,
      totalIncome: row ? Number(row.totalIncome) : 0,
      commission: row ? Number(row.commission) : 0,
      due: row ? Number(row.due) : 0,
      saved: Boolean(row),
      updatedAt: row?.updatedAt ?? null,
    },
  });
});

router.get('/fire/months', requireAdmin, async (_req, res) => {
  const months = await prisma.fireCommission.findMany({
    orderBy: [{ year: 'desc' }, { month: 'desc' }],
    select: { year: true, month: true, day: true, totalIncome: true, commission: true, due: true, updatedAt: true },
  });
  res.json({
    success: true,
    data: {
      rows: months.map((row) => ({
        ...row,
        totalIncome: Number(row.totalIncome),
        commission: Number(row.commission),
        due: Number(row.due),
        saved: true,
      })),
    },
  });
});

router.put('/fire', requireAdmin, async (req, res) => {
  const auth = req.auth!;
  const parsed = fireSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: parsed.error.issues[0]?.message ?? 'بيانات غير مكتملة' });
    return;
  }
  const { year, month } = readPeriod(parsed.data as unknown as Record<string, unknown>);
  const { day } = parsed.data;
  if (day != null && day > new Date(Date.UTC(year, month, 0)).getUTCDate()) {
    res.status(400).json({ success: false, error: 'اليوم المحدّد غير موجود في هذا الشهر.' });
    return;
  }
  const values = {
    totalIncome: parsed.data.totalIncome,
    commission: parsed.data.commission,
    due: parsed.data.due,
  };

  const previous = await prisma.fireCommission.findUnique({ where: { year_month: { year, month } } });
  const saved = await prisma.fireCommission.upsert({
    where: { year_month: { year, month } },
    create: { year, month, day: day ?? null, ...values },
    update: { ...values, ...(day === undefined ? {} : { day }) },
  });

  await audit({
    userId: auth.userId,
    action: previous ? 'update' : 'create',
    entity: 'fire_commission',
    entityId: saved.id,
    oldValue: previous
      ? {
          totalIncome: Number(previous.totalIncome),
          commission: Number(previous.commission),
          day: previous.day,
          due: Number(previous.due),
        }
      : undefined,
    newValue: { year, month, day: saved.day, ...values },
  });

  res.json({ success: true, data: { year, month, day: saved.day, ...values, saved: true, updatedAt: saved.updatedAt } });
});

export default router;
