import bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';

const SALT_ROUNDS = 10;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, SALT_ROUNDS);
}

export async function comparePassword(
  candidate: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(candidate, hash);
}

export function generateToken(payload: {
  userId: string;
  role: 'admin' | 'rep';
  repId: string | null;
  name: string;
}): string {
  const secret = process.env.JWT_SECRET ?? 'dev-secret';
  const jwt = require('jsonwebtoken');
  return jwt.sign(payload, secret, { expiresIn: '12h' });
}

export function verifyToken(token: string): {
  userId: string;
  role: 'admin' | 'rep';
  repId: string | null;
  name: string;
} | null {
  try {
    const secret = process.env.JWT_SECRET ?? 'dev-secret';
    const jwt = require('jsonwebtoken');
    const decoded: any = jwt.verify(token, secret);
    return {
      userId: decoded.userId,
      role: decoded.role,
      repId: decoded.repId,
      name: decoded.name,
    };
  } catch {
    return null;
  }
}