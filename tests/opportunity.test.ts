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
 * FR-02 / FR-03 — recording a field visit.
 *
 * These start the real Express app on a random port and call it over HTTP
 * against a real database, so they fail if the five-field create, the
 * visit-date-equals-registration-date rule, the refusal of client data before
 * conversion, or the rep isolation stops working.
 *
 * A reachable Postgres database is required: copy .env.test.example to
 * .env.test and run `npm run db:push` against that database first.
 */

const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type PrismaClient = (typeof import('../backend/src/lib/prisma'))['prisma'];
type VisitDate = typeof import('../backend/src/lib/visitDate');

let server: Server;
let baseUrl: string;
let prisma: PrismaClient;
let visit: VisitDate;
let tokenA: string;
let tokenB: string;
let adminToken: string;
let repAId: string;
let repBId: string;
let districtAId: string;
let districtBId: string;
const userIds: string[] = [];
const repIds: string[] = [];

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

const registrationDay = () => visit.registrationDate();

const shiftDay = (day: string, days: number) => {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const visitPayload = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  districtId: districtAId,
  visitDate: registrationDay(),
  result: 'Client interested',
  ...extra,
});

const countNamed = (name: string) => prisma.opportunity.count({ where: { name } });

beforeAll(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'opportunity.test.ts needs a database. Set DATABASE_URL (see .env.test.example) and run `npm run db:push` against it first.'
    );
  }

  // Imported here, not at the top, so DATABASE_URL is set before Prisma reads it.
  const { app } = await import('../backend/src/index');
  const { signToken } = await import('../backend/src/lib/jwt');
  const prismaModule = await import('../backend/src/lib/prisma');
  const visitModule = await import('../backend/src/lib/visitDate');
  prisma = prismaModule.prisma;
  visit = visitModule;

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const makeUser = async (label: string, role: 'admin' | 'rep') => {
    const user = await prisma.user.create({
      data: {
        name: `Test ${label} ${RUN_ID}`,
        phone: `+2010000${RUN_ID}`.slice(0, 20),
        role,
        username: `opportunity-test-${label}-${RUN_ID}`,
        passwordHash: 'not-used-tokens-are-signed-directly',
        status: 'active',
      },
    });
    userIds.push(user.id);
    return user;
  };

  const makeRep = async (label: string) => {
    const user = await makeUser(label, 'rep');
    const rep = await prisma.rep.create({
      data: { userId: user.id, name: user.name, phone: user.phone, status: 'active' },
    });
    repIds.push(rep.id);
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

  const admin = await makeUser('admin', 'admin');
  adminToken = signToken({ userId: admin.id, role: 'admin', repId: null, name: admin.name });

  const districtA = await prisma.district.create({
    data: {
      name: `حي الفرص أ ${RUN_ID}`,
      city: 'الرياض',
      targetDate: new Date(`${registrationDay()}T00:00:00.000Z`),
      repId: repAId,
    },
  });
  const districtB = await prisma.district.create({
    data: {
      name: `حي الفرص ب ${RUN_ID}`,
      city: 'الرياض',
      targetDate: new Date(`${registrationDay()}T00:00:00.000Z`),
      repId: repBId,
    },
  });
  districtAId = districtA.id;
  districtBId = districtB.id;
});

afterAll(async () => {
  if (prisma) {
    await prisma.opportunity.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.lead.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.district.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.rep.deleteMany({ where: { id: { in: repIds } } });
    if (userIds.length > 0) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  }
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe('تسجيل زيارة كفرصة', () => {
  it('ينشئ الفرصة بالحقول الخمسة ويأخذ المندوب من الجلسة', async () => {
    const name = `Met client ${RUN_ID}`;
    const res = await call('POST', '/api/opportunities', { token: tokenA, body: visitPayload(name) });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    const created = res.body.data as Record<string, unknown>;
    expect(created.name).toBe(name);
    expect(created.districtId).toBe(districtAId);
    expect(created.result).toBe('Client interested');
    expect(created.repId).toBe(repAId);
    expect(created.status).toBe('opportunity');

    const stored = await prisma.opportunity.findUnique({
      where: { id: created.id as string },
    });
    expect(stored).not.toBeNull();
    // Exactly the five business fields, and no client name or phone on the row.
    expect(Object.keys(stored ?? {}).sort()).toEqual(
      [
        'id',
        'name',
        'districtId',
        'visitDate',
        'result',
        'repId',
        'status',
        'hidden',
        'leadId',
        'createdAt',
      ].sort()
    );
    expect(stored?.name).toBe(name);
    expect(stored?.result).toBe('Client interested');
    expect(stored?.repId).toBe(repAId);
    expect(stored?.status).toBe('opportunity');
    expect(stored?.leadId).toBeNull();
  });

  it('تاريخ الزيارة المخزّن هو تاريخ التسجيل نفسه', async () => {
    const name = `تاريخ التسجيل ${RUN_ID}`;
    const res = await call('POST', '/api/opportunities', { token: tokenA, body: visitPayload(name) });
    expect(res.status).toBe(201);

    const stored = await prisma.opportunity.findFirst({ where: { name } });
    const registrationDayOfRow = visit.dateOnlyIn(stored!.createdAt);

    expect(stored?.visitDate.toISOString().slice(0, 10)).toBe(registrationDayOfRow);
    expect(stored?.visitDate.toISOString().slice(0, 10)).toBe(registrationDay());
  });

  it('الفرصة تظهر فورًا في قائمة المندوب', async () => {
    const name = `فورًا ${RUN_ID}`;
    const created = await call('POST', '/api/opportunities', {
      token: tokenA,
      body: visitPayload(name),
    });
    expect(created.status).toBe(201);
    const id = (created.body.data as { id: string }).id;

    const list = await call('GET', '/api/opportunities?status=all', { token: tokenA });
    expect(list.status).toBe(200);
    const rows = (list.body.data as { rows: Array<{ id: string; name: string }> }).rows;
    expect(rows.map((row) => row.id)).toContain(id);
  });

  it('المندوب الآخر لا يرى الفرصة', async () => {
    const name = `عزل ${RUN_ID}`;
    const created = await call('POST', '/api/opportunities', {
      token: tokenA,
      body: visitPayload(name),
    });
    const id = (created.body.data as { id: string }).id;

    const listB = await call('GET', '/api/opportunities?status=all', { token: tokenB });
    expect(listB.status).toBe(200);
    const rowsB = (listB.body.data as { rows: Array<{ id: string }> }).rows;
    expect(rowsB.map((row) => row.id)).not.toContain(id);
  });

  it('نقطة تاريخ التسجيل ترجع يوم التسجيل نفسه', async () => {
    const res = await call('GET', '/api/opportunities/registration-date', { token: tokenA });

    expect(res.status).toBe(200);
    const data = res.body.data as { date: string; timezone: string };
    expect(data.date).toBe(registrationDay());
    expect(data.timezone).toBeTruthy();
  });
});

describe('شرط تاريخ الزيارة = تاريخ التسجيل', () => {
  it('يرفض تاريخ الأمس برسالة تشرح تاريخ التسجيل', async () => {
    const name = `أمس ${RUN_ID}`;
    const res = await call('POST', '/api/opportunities', {
      token: tokenA,
      body: visitPayload(name, { visitDate: shiftDay(registrationDay(), -1) }),
    });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    const error = res.body.error as string;
    expect(error).toContain('تاريخ التسجيل');
    expect(await countNamed(name)).toBe(0);
  });

  it('يرفض تاريخًا في المستقبل', async () => {
    const name = `غدًا ${RUN_ID}`;
    const res = await call('POST', '/api/opportunities', {
      token: tokenA,
      body: visitPayload(name, { visitDate: shiftDay(registrationDay(), 1) }),
    });

    expect(res.status).toBe(400);
    expect(await countNamed(name)).toBe(0);
  });

  it('يرفض تاريخًا غير موجود في التقويم', async () => {
    const name = `تاريخ وهمي ${RUN_ID}`;
    const res = await call('POST', '/api/opportunities', {
      token: tokenA,
      body: visitPayload(name, { visitDate: '2026-02-31' }),
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('تاريخ الزيارة غير صالح');
    expect(await countNamed(name)).toBe(0);
  });

  it('يرفض الطلب بلا تاريخ زيارة', async () => {
    const name = `بلا تاريخ ${RUN_ID}`;
    const res = await call('POST', '/api/opportunities', {
      token: tokenA,
      body: { name, districtId: districtAId, result: 'Client interested' },
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('تاريخ الزيارة مطلوب');
    expect(await countNamed(name)).toBe(0);
  });
});

describe('الفرصة بلا بيانات عميل قبل التحويل', () => {
  it('يرفض اسم عميل مع الفرصة', async () => {
    const name = `اسم عميل ${RUN_ID}`;
    const res = await call('POST', '/api/opportunities', {
      token: tokenA,
      body: visitPayload(name, { clientName: 'شركة العميل' }),
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe(
      'لا يمكن تسجيل اسم العميل أو جواله قبل تحويل الفرصة إلى عميل محتمل'
    );
    expect(await countNamed(name)).toBe(0);
  });

  it('يرفض جوال عميل مع الفرصة', async () => {
    const name = `جوال عميل ${RUN_ID}`;
    const res = await call('POST', '/api/opportunities', {
      token: tokenA,
      body: visitPayload(name, { phone: '0551234567' }),
    });

    expect(res.status).toBe(400);
    expect(await countNamed(name)).toBe(0);
  });

  it('يرفض حقولاً ليست من الحقول الخمسة، مثل الحالة أو معرّف المندوب', async () => {
    const withStatus = await call('POST', '/api/opportunities', {
      token: tokenA,
      body: visitPayload(`حالة من الطلب ${RUN_ID}`, { status: 'approved' }),
    });
    expect(withStatus.status).toBe(400);
    expect(withStatus.body.error).toContain('status');
    expect(await countNamed(`حالة من الطلب ${RUN_ID}`)).toBe(0);

    const withRep = await call('POST', '/api/opportunities', {
      token: tokenB,
      body: visitPayload(`مندوب من الطلب ${RUN_ID}`, { repId: repAId }),
    });
    expect(withRep.status).toBe(400);
    expect(await countNamed(`مندوب من الطلب ${RUN_ID}`)).toBe(0);
  });

  it('يرفض حيًا لمندوب آخر', async () => {
    const name = `حي غير حيي ${RUN_ID}`;
    const res = await call('POST', '/api/opportunities', {
      token: tokenA,
      body: { ...visitPayload(name), districtId: districtBId },
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('اختر حيًا من قائمة أحيائك');
    expect(await countNamed(name)).toBe(0);
  });
});

describe('حدود الوصول', () => {
  it('طلب بلا توكن يُرفض بـ401', async () => {
    const res = await call('POST', '/api/opportunities', { body: visitPayload(`بلا توكن ${RUN_ID}`) });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ success: false, error: 'unauthorized' });
  });

  it('الأدمن بلا مندوب مسند لا ينشئ فرصة', async () => {
    const res = await call('POST', '/api/opportunities', {
      token: adminToken,
      body: visitPayload(`فرصة أدمن ${RUN_ID}`),
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('لا يوجد مندوب مسند');
    expect(await countNamed(`فرصة أدمن ${RUN_ID}`)).toBe(0);
  });
});


it('لا يغيّر الحالة إلى عميل محتمل من غير تسجيل الاسم والجوال بالتحويل', async () => {
  const opportunity = await call('POST', '/api/opportunities', {
    token: tokenA, body: visitPayload(`تحويل ${RUN_ID}`),
  });
  expect(opportunity.status).toBe(201);
  const { id } = opportunity.body.data as { id: string };
  const direct = await call('PATCH', `/api/opportunities/${id}/status`, { token: tokenA, body: { status: 'lead' } });
  expect(direct.status).toBe(409);
  expect(await prisma.opportunity.findUnique({ where: { id } })).toMatchObject({ status: 'opportunity', leadId: null });
  const convert = await call('POST', `/api/opportunities/${id}/convert`, {
    token: tokenA, body: { clientName: 'عميل التحويل', phone: '0551234567' },
  });
  expect(convert.status).toBe(201);
  expect(await prisma.opportunity.findUnique({ where: { id }, include: { lead: true } })).toMatchObject({
    status: 'lead', lead: { clientName: 'عميل التحويل', phone: '0551234567' },
  });
});
