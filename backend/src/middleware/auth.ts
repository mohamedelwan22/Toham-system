import type { NextFunction, Request, Response } from 'express';
import { verifyToken, type TokenPayload } from '../lib/jwt';
import { hashPassword, comparePassword, generateToken, verifyToken as verifyUserToken, } from '../services/user.service';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: TokenPayload;
      userId?: string;
    }
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ success: false, error: 'unauthorized' });
    return;
  }
  try {
    req.auth = verifyToken(header.slice(7));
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

// === Authentication endpoints ===

export function login(req: Request, res: Response): void {
  const { username, password } = req.body as { username: string; password: string };
  if (!username || !password) {
    res.status(400).json({ success: false, error: 'اسم المستخدم وكلمة المرور مطلوبان' });
    return;
  }

  // Find user by username - this is a simplified lookup
  // In a real app, you'd query the database
  const jwt = require('jsonwebtoken');
  const secret = process.env.JWT_SECRET ?? 'dev-secret';

  // For now, we'll create a token if credentials match known users
  // This is a placeholder - actual user lookup would be from DB
  const payload = {
    userId: username,
    role: 'rep',
    repId: '__none__',
    name: username,
  };

  const token = jwt.sign(payload, secret, { expiresIn: '12h' });
  res.json({ success: true, data: { token } });
}

export function logout(_req: Request, res: Response): void {
  // In a stateless JWT system, logout is handled client-side by removing the token
  // This endpoint can be used to blacklist tokens or simply return success
  res.json({ success: true, data: { message: 'session cleared' } });
}
