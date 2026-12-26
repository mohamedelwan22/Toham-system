import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { signToken } from '../lib/jwt';
import { requireAuth } from '../middleware/auth';
import { loginRateLimit } from '../middleware/rateLimit';
import { audit } from '../lib/audit';
import {
  findUserByUsername,
  normalizeUsername,
  USERNAME_TAKEN_MESSAGE,
  usernameTaken,
} from '../lib/username';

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

  // اسم الدخول بيتقارن من غير حساسية لحالة الحروف: «Ahmed» و«ahmed» اسم واحد،
  // واللي اتخزن بحروف كبيرة قبل التوحيد بيدخل برضه.
  const user = await findUserByUsername(parsed.data.username);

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
    tokenVersion: user.tokenVersion,
  });

  res.json({
    success: true,
    data: {
      token,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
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
 *
 * تغيير كلمة المرور بيزوّد `tokenVersion`، فكل جلسة اتفتحت قبل التغيير بتبقى
 * باطلة — وأي جهاز تاني كان داخل بالحساب لازم يدخل بالباسورد الجديد. الجلسة
 * اللي طلبت التغيير نفسها بتاخد توكنًا جديدًا في نفس الاستجابة، عشان ما يخرجش
 * المستخدم من الشاشة اللي هو واقف فيها وهو لسه حالًا مغير الباسورد.
 */
router.post('/password', requireAuth, async (req, res) => {
  const parsed = z
    .object({
      currentPassword: z.string().min(1, 'كلمة المرور الحالية مطلوبة'),
      newPassword: z.string().min(8, 'كلمة المرور الجديدة لازم ٨ أحرف على الأقل'),
      // اسم المستخدم يتغيّر مع كلمة المرور في نفس الفورم (قرار المستخدم).
      newUsername: z
        .string()
        .trim()
        .min(3, 'يجب ألا يقل اسم المستخدم عن ٣ أحرف')
        .max(32, 'اسم المستخدم أطول من المسموح')
        .regex(/^[A-Za-z0-9._-]+$/, 'اسم المستخدم بحروف إنجليزية وأرقام فقط')
        .optional(),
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

  // اسم الدخول الجديد يتخزن ويُقارن بحروف صغيرة، زي مسار إنشاء الحساب بالظبط.
  const nextUsername = parsed.data.newUsername ? normalizeUsername(parsed.data.newUsername) : undefined;
  if (nextUsername && nextUsername !== user.username) {
    if (await usernameTaken(nextUsername, user.id)) {
      res.status(409).json({
        success: false,
        error: USERNAME_TAKEN_MESSAGE,
        field: 'newUsername',
      });
      return;
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await bcrypt.hash(parsed.data.newPassword, 10),
        // كل التوكنات اللي فاتت بتبقى نسخة قديمة.
        tokenVersion: { increment: 1 },
        ...(nextUsername && nextUsername !== user.username ? { username: nextUsername } : {}),
      },
    });
    await audit({
      tx,
      userId: user.id,
      action: 'update',
      entity: 'user',
      entityId: user.id,
      oldValue: { username: user.username },
      newValue: {
        username: saved.username,
        passwordChanged: true,
      },
    });
    return saved;
  });

  // توكن جديد للجهاز اللي غيّر الباسورد، بنسخة الجلسات الجديدة.
  const token = signToken({
    userId: updated.id,
    role: updated.role,
    repId: req.auth!.repId,
    name: updated.name,
    tokenVersion: updated.tokenVersion,
  });

  res.json({ success: true, data: { id: updated.id, username: updated.username, token } });
});

router.get('/me', requireAuth, async (req, res) => {
  const auth = req.auth!;
  res.json({
    success: true,
    data: {
      userId: auth.userId,
      name: auth.name,
      username: (await prisma.user.findUnique({
        where: { id: auth.userId },
        select: { username: true },
      }))?.username ?? null,
      role: auth.role,
      repId: auth.repId,
    },
  });
});

export default router;
