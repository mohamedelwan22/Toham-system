import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import prisma from "../lib/prisma";
import { signToken } from "../lib/jwt";
import { requireAuth } from "../middleware/auth";

const router = Router();

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

router.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: "بيانات الدخول غير مكتملة" });
    return;
  }

  const user = await prisma.user.findUnique({
    where: { username: parsed.data.username },
    include: { rep: true },
  });

  if (!user || user.status !== "active") {
    res
      .status(401)
      .json({ success: false, error: "اسم الدخول أو كلمة المرور غير صحيحة" });
    return;
  }

  const ok = await bcrypt.compare(parsed.data.password, user.passwordHash);
  if (!ok) {
    res
      .status(401)
      .json({ success: false, error: "اسم الدخول أو كلمة المرور غير صحيحة" });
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

router.get("/me", requireAuth, async (req, res) => {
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
