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

type CommissionRow = {
  repId: string;
  name: string;
  targetAmount: number;
  achieved: number;
  achievementPercent: number | null;
  metTarget: boolean;
  percent: number | null;
  commission: number;
};

/**
 * عمولات المناديب — تُحسب من الجداول نفسها ولا تُخزَّن، فتعديل النسبة أو
 * اعتماد مشروع بيغيّر الرقم على طول من غير أي خطوة إضافية.
 *
 * onlyRepId بيحصر الحساب في مندوب واحد، وهو اللي بيستخدمه مسار المندوب حتى
 * لا يخرج من الخادم رقم يخص غيره.
 */
async function commissionRows(
  year: number,
  month: number,
  onlyRepId?: string
): Promise<CommissionRow[]> {
  const reps = await prisma.rep.findMany({
    where: onlyRepId ? { id: onlyRepId } : { status: 'active' },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, commissionPercent: true },
  });

  const [targets, approvals] = await Promise.all([
    prisma.target.findMany({
      where: { year, month },
      select: { representativeId: true, targetAmount: true },
    }),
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

  return reps.map((rep) => {
    const targetAmount = targetByRep.get(rep.id) ?? 0;
    const achieved = approvedByRep.get(rep.id) ?? 0;
    const percent = rep.commissionPercent === null ? null : Number(rep.commissionPercent);
    return {
      repId: rep.id,
      name: rep.name,
      targetAmount,
      achieved,
      achievementPercent: targetAmount > 0 ? Math.round((achieved / targetAmount) * 100) : null,
      metTarget: targetAmount > 0 && achieved >= targetAmount,
      percent,
      commission: percent === null ? 0 : Math.round(achieved * (percent / 100) * 100) / 100,
    };
  });
}

/** عمولات المناديب — للمدير وحده. الصف بيظهر للمندوب اللي حقّق مستهدف الشهر. */
router.get('/reps', requireAdmin, async (req, res) => {
  const { year, month } = readPeriod(req.query as Record<string, unknown>);
  const rows = (await commissionRows(year, month)).filter((row) => row.metTarget);
  res.json({ success: true, data: { year, month, rows } });
});

/**
 * عمولة المندوب نفسه — يقرأها صاحبها وحده. الرقم بيظهر له حتى لو ما حقّقش
 * المستهدف، لأنه عمولته هو على المعتمد بتاعه.
 */
router.get('/reps/me', async (req, res) => {
  const auth = req.auth!;
  if (!auth.repId) {
    res.status(404).json({ success: false, error: 'لا يوجد مندوب مسند لهذا الحساب' });
    return;
  }
  const { year, month } = readPeriod(req.query as Record<string, unknown>);
  const [row] = await commissionRows(year, month, auth.repId);
  if (!row) {
    res.status(404).json({ success: false, error: 'لا يوجد مندوب مسند لهذا الحساب' });
    return;
  }
  res.json({ success: true, data: { year, month, row } });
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

const fireSchema = z
  .object({
    id: z.string().uuid().optional(),
    year: z.number().int().min(2000).max(2100).optional(),
    month: z.number().int().min(1).max(12).optional(),
    day: z.number().int().min(1).max(31).nullable().optional(),
    repId: z.string().uuid('اختر مندوبًا صالحًا').nullable().optional(),
    totalIncome: z.number({ invalid_type_error: 'إجمالي الدخل يجب أن يكون رقمًا' }).min(0, 'إجمالي الدخل لا يقل عن صفر'),
    /** النسبة المئوية: لو جت، الخادم بيحسب العمولة منها ومابياخدش رقم جاهز. */
    percent: z
      .number({ invalid_type_error: 'النسبة يجب أن تكون رقمًا' })
      .min(0, 'النسبة لا تقل عن صفر')
      .max(100, 'النسبة لا تتجاوز ١٠٠')
      .optional(),
    commission: z.number({ invalid_type_error: 'العمولة يجب أن تكون رقمًا' }).min(0, 'العمولة لا تقل عن صفر').optional(),
  })
  .refine((value) => value.percent !== undefined || value.commission !== undefined, {
    message: 'العمولة مطلوبة',
    path: ['commission'],
  });

type FireRow = {
  id: string | null;
  year: number;
  month: number;
  day: number | null;
  repId: string | null;
  repName: string | null;
  totalIncome: number;
  commission: number;
  due: number;
  saved: boolean;
  updatedAt: string | null;
};

function fireRow(
  year: number,
  month: number,
  repId: string | null,
  row:
    | {
        id: string;
        day: number | null;
        repId: string | null;
        totalIncome: unknown;
        commission: unknown;
        due: unknown;
        updatedAt: Date;
        rep?: { name: string } | null;
      }
    | null
): FireRow {
  if (!row) {
    return {
      id: null,
      year,
      month,
      day: null,
      repId,
      repName: null,
      totalIncome: 0,
      commission: 0,
      due: 0,
      saved: false,
      updatedAt: null,
    };
  }
  return {
    id: row.id,
    year,
    month,
    day: row.day,
    repId: row.repId,
    repName: row.rep?.name ?? null,
    totalIncome: Number(row.totalIncome),
    commission: Number(row.commission),
    due: Number(row.due),
    saved: true,
    updatedAt: row.updatedAt.toISOString(),
  };
}

const fireInclude = { rep: { select: { name: true } } } as const;

/** قائمة المناديب النشطين لاختيار صاحب العمولة. */
router.get('/fire/reps', requireAdmin, async (_req, res) => {
  const reps = await prisma.rep.findMany({
    where: { status: 'active' },
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
  });
  res.json({ success: true, data: { reps } });
});

/** عمولة الطفايات لمندوب في شهر. repId فاضي معناها سجل غير محدد المندوب. */
router.get('/fire', requireAdmin, async (req, res) => {
  const { year, month } = readPeriod(req.query as Record<string, unknown>);
  const raw = req.query.repId;
  const repId = typeof raw === 'string' && raw.trim() !== '' ? raw : null;
  const row = await prisma.fireCommission.findFirst({
    where: { year, month, repId },
    include: fireInclude,
  });
  res.json({ success: true, data: fireRow(year, month, repId, row) });
});

/** كل سجلات عمولة الطفايات، ومعاها اسم المندوب. */
router.get('/fire/months', requireAdmin, async (_req, res) => {
  const rows = await prisma.fireCommission.findMany({
    orderBy: [{ year: 'desc' }, { month: 'desc' }],
    include: fireInclude,
  });
  res.json({
    success: true,
    data: {
      rows: rows.map((row) => fireRow(row.year, row.month, row.repId, row)),
    },
  });
});

/** عمولة الطفايات الخاصة بالمندوب — سجلاته هو فقط. */
router.get('/fire/me', async (req, res) => {
  const auth = req.auth!;
  if (!auth.repId) {
    res.status(404).json({ success: false, error: 'لا يوجد مندوب مسند لهذا الحساب' });
    return;
  }
  const rows = await prisma.fireCommission.findMany({
    where: { repId: auth.repId },
    orderBy: [{ year: 'desc' }, { month: 'desc' }],
    include: fireInclude,
  });
  res.json({
    success: true,
    data: { rows: rows.map((row) => fireRow(row.year, row.month, row.repId, row)) },
  });
});

/** حفظ عمولة الطفايات لمندوب في شهر، أو تعديل سجل محفوظ. */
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

  const repId = parsed.data.repId ?? null;
  let repName: string | null = null;
  if (repId) {
    const rep = await prisma.rep.findUnique({ where: { id: repId }, select: { id: true, name: true } });
    if (!rep) {
      res.status(404).json({ success: false, error: 'المندوب غير موجود' });
      return;
    }
    repName = rep.name;
  }

  // العمولة بتتحسب على السيرفر من الإجمالي × النسبة، فالسجل ما بيتخزنش برقم
  // قديم لو الإجمالي اتغير. لو النسبة ما جتش (نداء قديم) بناخد الرقم الجاهز.
  const commission =
    parsed.data.percent !== undefined
      ? Math.round(parsed.data.totalIncome * parsed.data.percent) / 100
      : (parsed.data.commission ?? 0);

  // خانة «المستحق» القديمة اتشالت من الفورم: العمود لسه في القاعدة، وبيتكتب
  // دايمًا مساويًا للعمولة المحسوبة (الإجمالي × النسبة) — رقم واحد متسق.
  const values = {
    totalIncome: parsed.data.totalIncome,
    commission,
    due: commission,
  };

  // السجل بيتحدد بالـ id لو جاي من الشاشة، وإلا بـ (شهر + مندوب). من غير
  // كده كان تعديل سجل «غير محدد» لمندوب هيكتب فوق سجل المندوب نفسه.
  const target = parsed.data.id
    ? await prisma.fireCommission.findUnique({ where: { id: parsed.data.id } })
    : await prisma.fireCommission.findFirst({ where: { year, month, repId } });
  if (parsed.data.id && !target) {
    res.status(404).json({ success: false, error: 'السجل غير موجود' });
    return;
  }
  if (target) {
    const clash = await prisma.fireCommission.findFirst({
      where: { year, month, repId, NOT: { id: target.id } },
      select: { id: true },
    });
    if (clash) {
      res.status(409).json({
        success: false,
        error: repName
          ? `لدى ${repName} سجل عمولة في الشهر نفسه بالفعل.`
          : 'يوجد سجل غير محدد المندوب في الشهر نفسه بالفعل.',
      });
      return;
    }
  }

  const saved = target
    ? await prisma.fireCommission.update({
        where: { id: target.id },
        data: { year, month, repId, ...values, ...(day === undefined ? {} : { day }) },
        include: fireInclude,
      })
    : await prisma.fireCommission.create({
        data: { year, month, repId, day: day ?? null, ...values },
        include: fireInclude,
      });

  await audit({
    userId: auth.userId,
    action: target ? 'update' : 'create',
    entity: 'fire_commission',
    entityId: saved.id,
    oldValue: target
      ? {
          totalIncome: Number(target.totalIncome),
          commission: Number(target.commission),
          day: target.day,
          due: Number(target.due),
          repName: repName ?? null,
        }
      : undefined,
    newValue: { year, month, day: saved.day, repId, repName, ...values },
  });

  res.json({ success: true, data: fireRow(year, month, repId, saved) });
});

/** حذف سجل عمولة — بيختفي من عند المندوب على طول. */
router.delete('/fire/:id', requireAdmin, async (req, res) => {
  const auth = req.auth!;
  const existing = await prisma.fireCommission.findUnique({
    where: { id: req.params.id },
    include: fireInclude,
  });
  if (!existing) {
    res.status(404).json({ success: false, error: 'السجل غير موجود' });
    return;
  }

  await prisma.fireCommission.delete({ where: { id: existing.id } });

  await audit({
    userId: auth.userId,
    action: 'delete',
    entity: 'fire_commission',
    entityId: existing.id,
    oldValue: {
      year: existing.year,
      month: existing.month,
      day: existing.day,
      totalIncome: Number(existing.totalIncome),
      commission: Number(existing.commission),
      due: Number(existing.due),
      repName: existing.rep?.name ?? null,
    },
  });

  res.json({ success: true, data: { id: existing.id, deleted: true } });
});

export default router;
