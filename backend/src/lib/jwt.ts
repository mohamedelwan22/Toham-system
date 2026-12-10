import jwt from 'jsonwebtoken';

export type TokenPayload = {
  userId: string;
  role: 'admin' | 'rep';
  repId: string | null;
  name: string;
};

const secret = process.env.JWT_SECRET ?? 'dev-secret';

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, secret, { expiresIn: '12h' });
}

export function verifyToken(token: string): TokenPayload {
  return jwt.verify(token, secret) as TokenPayload;
}
