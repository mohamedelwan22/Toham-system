import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';

type HttpError = Error & { status?: number; statusCode?: number; type?: string };

function statusOf(err: HttpError): number {
  return err.status ?? err.statusCode ?? 0;
}

function messageOf(err: HttpError, status: number): string {
  if (err.message && status < 500) return err.message;
  return 'حصل خطأ غير متوقع في السيرفر';
}

/**
 * كل خطأ بيخرج من الـAPI بنفس الشكل: `{ success: false, error }`.
 * من غير الميدلوير ده أي خطأ في مسار async كان بيقتل العملية، والعميل
 * بياخد اتصال مقطوع بدل رد.
 */
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: 'بيانات غير صالحة',
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const map: Record<string, { status: number; error: string }> = {
      P2025: { status: 404, error: 'العنصر غير موجود' },
      P2002: { status: 409, error: 'القيمة مكرّرة بالفعل' },
      P2003: { status: 409, error: 'العنصر مرتبط بسجل تاني' },
      P2023: { status: 400, error: 'قيمة غير صالحة للعمود' },
      P2000: { status: 400, error: 'قيمة أطول من المسموح' },
    };
    const hit = map[err.code];
    if (hit) {
      res.status(hit.status).json({ success: false, error: hit.error, code: err.code });
      return;
    }
    console.error('[api] prisma error', err.code, err.message);
    res.status(500).json({ success: false, error: 'خطأ في قاعدة البيانات', code: err.code });
    return;
  }

  if (err instanceof Prisma.PrismaClientValidationError) {
    res.status(400).json({ success: false, error: 'بيانات غير صالحة للطلب' });
    return;
  }

  const httpErr = err as HttpError;

  // express.json() بيرمي SyntaxError على جسم مش JSON.
  if (httpErr instanceof SyntaxError && httpErr.type === 'entity.parse.failed') {
    res.status(400).json({ success: false, error: 'جسم الطلب ليس JSON صالحًا' });
    return;
  }

  const status = statusOf(httpErr);
  if (status >= 400 && status < 500) {
    res.status(status).json({ success: false, error: messageOf(httpErr, status) });
    return;
  }

  console.error('[api] unhandled error', err);
  res.status(500).json({ success: false, error: 'حصل خطأ غير متوقع في السيرفر' });
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ success: false, error: 'not_found' });
}
