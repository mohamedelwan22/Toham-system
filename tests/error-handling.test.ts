import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { errorHandler } from '../backend/src/middleware/error';
import { loginRateLimit, resetLoginRateLimit } from '../backend/src/middleware/rateLimit';

function mockRes() {
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as any,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
    setHeader(name: string, value: string) {
      res.headers[name.toLowerCase()] = value;
    },
    on() {
      return res;
    },
    headersSent: false,
  };
  return res;
}

function prismaError(code: string) {
  return new Prisma.PrismaClientKnownRequestError('boom', {
    code,
    clientVersion: '5.22.0',
  });
}

describe('errorHandler', () => {
  it('maps P2025 to 404', () => {
    const res = mockRes();
    errorHandler(prismaError('P2025'), {} as any, res, vi.fn());
    expect(res.statusCode).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('maps P2002 to 409 with the code kept', () => {
    const res = mockRes();
    errorHandler(prismaError('P2002'), {} as any, res, vi.fn());
    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe('P2002');
  });

  it('maps a ZodError to 400 with details', () => {
    const res = mockRes();
    const err = new ZodError([{ path: ['offerDate'], message: 'تاريخ غير صالح', code: 'custom' }]);
    errorHandler(err, {} as any, res, vi.fn());
    expect(res.statusCode).toBe(400);
    expect(res.body.details[0].path).toBe('offerDate');
  });

  it('returns 500 JSON instead of throwing on an unknown error', () => {
    const res = mockRes();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => errorHandler(new Error('kaboom'), {} as any, res, vi.fn())).not.toThrow();
    expect(res.statusCode).toBe(500);
    expect(res.body.success).toBe(false);
    spy.mockRestore();
  });

  it('delegates when headers are already sent', () => {
    const res = mockRes();
    res.headersSent = true;
    const next = vi.fn();
    errorHandler(new Error('late'), {} as any, res, next);
    expect(next).toHaveBeenCalled();
  });
});

describe('loginRateLimit', () => {
  it('blocks the 11th attempt in the window with 429 and Retry-After', () => {
    resetLoginRateLimit();
    const req: any = { body: { username: 'admin' }, ip: '10.0.0.1', socket: {} };
    for (let i = 0; i < 10; i += 1) {
      const res = mockRes();
      let finished: (() => void) | undefined;
      res.on = (_e: string, cb: () => void) => {
        finished = cb;
        return res;
      };
      const next = vi.fn();
      loginRateLimit(req, res, next);
      expect(next).toHaveBeenCalled();
      res.statusCode = 401;
      finished?.();
    }
    const blocked = mockRes();
    const next = vi.fn();
    loginRateLimit(req, blocked, next);
    expect(next).not.toHaveBeenCalled();
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
  });

  it('clears the counter after a successful login', () => {
    resetLoginRateLimit();
    const req: any = { body: { username: 'admin' }, ip: '10.0.0.2', socket: {} };
    const res = mockRes();
    let finished: (() => void) | undefined;
    res.on = (_e: string, cb: () => void) => {
      finished = cb;
      return res;
    };
    loginRateLimit(req, res, vi.fn());
    res.statusCode = 401;
    finished?.();
    const ok = mockRes();
    let done: (() => void) | undefined;
    ok.on = (_e: string, cb: () => void) => {
      done = cb;
      return ok;
    };
    loginRateLimit(req, ok, vi.fn());
    ok.statusCode = 200;
    done?.();
    for (let i = 0; i < 10; i += 1) {
      const again = mockRes();
      again.on = () => again;
      const next = vi.fn();
      loginRateLimit(req, again, next);
      expect(next).toHaveBeenCalled();
    }
  });
});
