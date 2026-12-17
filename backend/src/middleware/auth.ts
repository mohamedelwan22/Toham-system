import type { NextFunction, Request, Response } from 'express';
import { tokenVersionOf, verifyToken, type TokenPayload } from '../lib/jwt';
import prisma from '../lib/prisma';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: TokenPayload;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ success: false, error: 'unauthorized' });
    return;
  }
  try {
    req.auth = verifyToken(header.slice(7));
    // T008: reject disabled users. والنسخة بتتقارن في نفس الاستعلام: تغيير
    // كلمة المرور بيزوّد `tokenVersion`، فالتوكنات اللي اتوقّعت قبل التغيير
    // بتبقى باطلة من أول طلب بعدها، حتى لو لسه في مدتها.
    const user = await prisma.user.findUnique({
      where: { id: req.auth.userId },
      select: { status: true, tokenVersion: true },
    });
    if (!user || user.status !== 'active') {
      res.status(401).json({ success: false, error: 'الحساب غير نشط أو غير موجود' });
      return;
    }
    if (tokenVersionOf(req.auth) !== user.tokenVersion) {
      res.status(401).json({
        success: false,
        error: 'انتهت الجلسة: تغيّرت كلمة المرور، فادخل مرة أخرى بكلمة المرور الجديدة',
      });
      return;
    }
    next();
  } catch {
    res.status(401).json({ success: false, error: 'invalid_token' });
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.auth?.role !== 'admin') {
    res.status(403).json({ success: false, error: 'forbidden' });
    return;
  }
  next();
}
