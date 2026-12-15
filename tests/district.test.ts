import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { config as loadEnv } from 'dotenv';

// Load database settings before anything imports Prisma.
if (existsSync('.env.test')) {
  loadEnv({ path: '.env.test' });
} else if (existsSync('.env')) {
  loadEnv({ path: '.env' });
}

/**
 * Rep isolation on /api/districts.
 *
 * These start the real Express app on a random port and call it over HTTP
 * against a real database, so they fail if the rep filter on the list, the
 * owner check on the plan update or the token check stops working.
 *
 * A reachable Postgres database is required: copy .env.test.example to
 * .env.test and run `npm run db:push` against that database first.
 */

const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const TODAY = new Date().toISOString().slice(0, 10);

type PrismaClient = (typeof import('../backend/src/lib/prisma'))['prisma'];

let server: Server;
let baseUrl: string;
let prisma: PrismaClient;
let tokenA: string;
let tokenB: string;
let repAId: string;
let repBId: string;
const userIds: string[] = [];

type ApiResponse = { status: number; body: Record<string, unknown> };

async function call(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  options: { token?: string; body?: unknown } = {}
): Promise<ApiResponse> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function createDistrictAs(token: string, name: string, extra: Record<string, unknown> = {}) {
  return call('POST', '/api/districts', {
    token,
    body: { name, city: 'الرياض', targetDate: TODAY, ...extra },
  });
}

let districtAId: string;
let districtBId: string;

beforeAll(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'district.test.ts needs a database. Set DATABASE_URL (see .env.test.example) and run `npm run db:push` against it first.'
    );
  }

  // Imported here, not at the top, so DATABASE_URL is set before Prisma reads it.
  const { app } = await import('../backend/src/index');
  const { signToken } = await import('../backend/src/lib/jwt');
  const prismaModule = await import('../backend/src/lib/prisma');
  prisma = prismaModule.prisma;

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const makeRep = async (label: string) => {
    const user = await prisma.user.create({
      data: {
        name: `Test Rep ${label} ${RUN_ID}`,
        phone: `+2010000${RUN_ID}`.slice(0, 20),
        role: 'rep',
        username: `district-test-${label}-${RUN_ID}`,
        passwordHash: 'not-used-tokens-are-signed-directly',
        status: 'active',
      },
    });
    userIds.push(user.id);
    const rep = await prisma.rep.create({
      data: { userId: user.id, name: user.name, phone: user.phone, status: 'active' },
    });
    return {
      repId: rep.id,
      token: signToken({ userId: user.id, role: 'rep', repId: rep.id, name: user.name }),
    };
  };

  const a = await makeRep('a');
  const b = await makeRep('b');
  repAId = a.repId;
  repBId = b.repId;
  tokenA = a.token;
  tokenB = b.token;

  const createdA = await createDistrictAs(tokenA, `حي أ ${RUN_ID}`);
  const createdB = await createDistrictAs(tokenB, `حي ب ${RUN_ID}`);
  if (createdA.status !== 201 || createdB.status !== 201) {
    throw new Error(
      `could not seed districts: rep A got ${createdA.status}, rep B got ${createdB.status}`
    );
  }
  districtAId = (createdA.body.data as { id: string }).id;
  districtBId = (createdB.body.data as { id: string }).id;
});

afterAll(async () => {
  if (prisma) {
    // مسارات الحي بقت بتكتب سجل حركة، والسجل مرتبط بالمستخدم بمنع حذف:
    // نمسح سجلات الاختبار قبل المستخدمين.
    if (userIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
    }
    await prisma.district.deleteMany({
      where: { repId: { in: [repAId, repBId].filter(Boolean) } },
    });
    await prisma.rep.deleteMany({ where: { id: { in: [repAId, repBId].filter(Boolean) } } });
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.$disconnect();
  }
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe('عزل الأحياء بين المندوبين', () => {
  it('المندوب ينشئ حياً ويُعاد له بمعرّفه هو', async () => {
    const res = await createDistrictAs(tokenA, `حي جديد ${RUN_ID}`);

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    const district = res.body.data as { id: string; name: string; repId: string; city: string };
    expect(district.name).toBe(`حي جديد ${RUN_ID}`);
    expect(district.city).toBe('الرياض');
    expect(district.repId).toBe(repAId);

    const stored = await prisma.district.findUnique({ where: { id: district.id } });
    expect(stored?.repId).toBe(repAId);
  });

  it('المندوب لا يستطيع إنشاء حي باسم مندوب آخر', async () => {
    const res = await createDistrictAs(tokenB, `حي منتحل ${RUN_ID}`, { repId: repAId });

    expect(res.status).toBe(201);
    // the route ignores a repId coming from the body for a non-admin token
    expect((res.body.data as { repId: string }).repId).toBe(repBId);
  });

  it('قائمة المندوب ب لا تحتوي أي حي للمندوب أ', async () => {
    const res = await call('GET', '/api/districts', { token: tokenB });

    expect(res.status).toBe(200);
    const districts = res.body.data as { id: string; repId: string }[];
    const ids = districts.map((d) => d.id);
    expect(ids).toContain(districtBId);
    expect(ids).not.toContain(districtAId);
    expect(districts.every((d) => d.repId === repBId)).toBe(true);
  });

  it('قائمة المندوب أ تحتوي حيه ولا تحتوي حي ب', async () => {
    const res = await call('GET', '/api/districts', { token: tokenA });

    expect(res.status).toBe(200);
    const districts = res.body.data as { id: string; repId: string }[];
    const ids = districts.map((d) => d.id);
    expect(ids).toContain(districtAId);
    expect(ids).not.toContain(districtBId);
    expect(districts.every((d) => d.repId === repAId)).toBe(true);
  });

  it('المندوب ب لا يستطيع قراءة حي المندوب أ بالمعرّف', async () => {
    // The router exposes no GET /api/districts/:id, so the request falls through
    // to the app's 404 handler and no district data comes back.
    const res = await call('GET', `/api/districts/${districtAId}`, { token: tokenB });

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.data).toBeUndefined();
  });

  it('المندوب ب لا يستطيع تعديل خطة زيارة حي المندوب أ', async () => {
    const res = await call('PATCH', `/api/districts/${districtAId}/plan`, {
      token: tokenB,
      body: { plannedVisitDate: '2027-01-20' },
    });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ success: false, error: 'forbidden' });

    const stored = await prisma.district.findUnique({ where: { id: districtAId } });
    expect(stored?.plannedVisitDate).toBeNull();
  });

  it('المندوب أ يستطيع تعديل خطة زيارة حيه', async () => {
    const res = await call('PATCH', `/api/districts/${districtAId}/plan`, {
      token: tokenA,
      body: { plannedVisitDate: '2027-02-10' },
    });

    expect(res.status).toBe(200);
    expect((res.body.data as { plannedVisitDate: string }).plannedVisitDate).toContain(
      '2027-02-10'
    );

    const stored = await prisma.district.findUnique({ where: { id: districtAId } });
    expect(stored?.plannedVisitDate?.toISOString()).toContain('2027-02-10');
  });

  it('طلب بلا توكن يُرفض بـ401', async () => {
    const list = await call('GET', '/api/districts');
    expect(list.status).toBe(401);
    expect(list.body).toEqual({ success: false, error: 'unauthorized' });

    const create = await call('POST', '/api/districts', {
      body: { name: `بلا توكن ${RUN_ID}`, city: 'الرياض', targetDate: TODAY },
    });
    expect(create.status).toBe(401);
    expect(create.body).toEqual({ success: false, error: 'unauthorized' });
  });

  it('توكن غير صالح يُرفض بـ401', async () => {
    const res = await call('GET', '/api/districts', { token: 'not-a-real-token' });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });
});
