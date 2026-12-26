import type { NextFunction, Request, Response } from 'express';

type Entry = { count: number; resetAt: number };

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;
const attempts = new Map<string, Entry>();

function keyFor(req: Request): string {
  const username =
    typeof (req.body as { username?: unknown })?.username === 'string'
      ? String((req.body as { username: string }).username).trim().toLowerCase()
      : '';
  const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
  return `${ip}|${username}`;
}

function prune(now: number): void {
  if (attempts.size < 500) return;
  for (const [key, entry] of attempts) {
    if (entry.resetAt <= now) attempts.delete(key);
  }
}

/**
 * حد لمحاولات الدخول الفاشلة: ١٠ في ١٥ دقيقة لكل IP + اسم مستخدم.
 * العدّاد بيزيد على 401 بس وبيتصفّر على دخول ناجح، عشان مستخدم شرعي
 * داخل كذا مرة ما يتقفلش.
 */
export function loginRateLimit(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  prune(now);

  const key = keyFor(req);
  const entry = attempts.get(key);

  if (entry && entry.resetAt > now && entry.count >= MAX_FAILURES) {
    const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({
      success: false,
      error: `محاولات دخول كثيرة. حاول مرة أخرى بعد ${Math.ceil(retryAfter / 60)} دقيقة.`,
    });
    return;
  }

  res.on('finish', () => {
    const current = attempts.get(key);
    if (res.statusCode === 401) {
      const fresh =
        current && current.resetAt > Date.now()
          ? { count: current.count + 1, resetAt: current.resetAt }
          : { count: 1, resetAt: Date.now() + WINDOW_MS };
      attempts.set(key, fresh);
    } else if (res.statusCode === 200) {
      attempts.delete(key);
    }
  });

  next();
}

export function resetLoginRateLimit(): void {
  attempts.clear();
}
