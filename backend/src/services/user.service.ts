import bcrypt from 'bcryptjs';
import { signToken, verifyToken, TokenPayload } from '../lib/jwt';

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

/**
 * التوقيع والتحقق بيمروا على `lib/jwt` عشان يبقى فيه مصدر واحد للسر وشرط
 * الإقلاع. الملف ده كان فيه نسخة تانية من السر الافتراضي، فأي حد يستورده
 * كان بيلف على شرط `jwt.ts`.
 */
export function generateToken(payload: TokenPayload): string {
  return signToken(payload);
}

export function verifyTokenOrNull(token: string): TokenPayload | null {
  try {
    return verifyToken(token);
  } catch {
    return null;
  }
}
