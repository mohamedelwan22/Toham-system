import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { signToken } from '../lib/jwt';
import { requireAuth } from '../middleware/auth';
import { loginRateLimit } from '../middleware/rateLimit';

const router = Router();

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

router.post('/login', loginRateLimit, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'بيانات الدخول غير مكتملة' });
    return;
  }

  const user = await prisma.user.findUnique({
    where: { username: parsed.data.username },
    include: { rep: true },
  });

  if (!user || user.status !== 'active') {
    res.status(401).json({ success: false, error: 'اسم الدخول أو كلمة المرور غير صحيحة' });
    return;
  }

  const ok = await bcrypt.compare(parsed.data.password, user.passwordHash);
  if (!ok) {
    res.status(401).json({ success: false, error: 'اسم الدخول أو كلمة المرور غير صحيحة' });
    return;
  }

  const token = signToken({
    userId: user.id,
    role: user.role,
    repId: user.rep?.id ?? null,
    name: user.name,
  });

  res.json({
    success: true,
    data: {
      token,
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        repId: user.rep?.id ?? null,
      },
    },
  });
});

/**
 * POST /api/auth/password — تغيير كلمة مرور صاحب الجلسة.
 *
 * كلمة المرور الحالية مطلوبة، والجديدة لا تقل عن ٨ أحرف وتُحفظ مشفّرة. المسار
 * يخدم الإعدادات: المدير يغيّر كلمته من غير أن يمر على أحد.
 */
router.post('/password', requireAuth, async (req, res) => {
  const parsed = z
    .object({
      currentPassword: z.string().min(1, 'كلمة المرور الحالية مطلوبة'),
      newPassword: z.string().min(8, 'كلمة المرور الجديدة لازم ٨ أحرف على الأقل'),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: parsed.error.issues[0]?.message ?? 'بيانات غير مكتملة' });
    return;
  }

  const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
  if (!user) {
    res.status(401).json({ success: false, error: 'الحساب غير موجود' });
    return;
  }

  const ok = await bcrypt.compare(parsed.data.currentPassword, user.passwordHash);
  if (!ok) {
    res.status(400).json({ success: false, error: 'كلمة المرور الحالية غير صحيحة', field: 'currentPassword' });
    return;
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(parsed.data.newPassword, 10) },
  });

  res.json({ success: true, data: { id: user.id } });
});

router.get('/me', requireAuth, async (req, res) => {
  const auth = req.auth!;
  res.json({
    success: true,
    data: {
      userId: auth.userId,
      name: auth.name,
      role: auth.role,
      repId: auth.repId,
    },
  });
});

export default router;
