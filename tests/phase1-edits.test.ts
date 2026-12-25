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
 * تعديلات المرحلة الأولى:
 * ١) الحي في فورم الفرصة كتابة حرة بدل اختيار من قائمة.
 * ٢) اسم العميل والجوال في الملاحظات اختياريان.
 * ٣) عمولة الطفايات تتحسب من الإجمالي × النسبة، وما تتخزنش بقيمة قديمة.
 *
 * كل اختبار بيشغّل التطبيق الحقيقي على قاعدة حقيقية.
 */

const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type PrismaClient = (typeof import('../backend/src/lib/prisma'))['prisma'];

let server: Server;
let baseUrl: string;
let prisma: PrismaClient;
let adminToken: string;
let repToken: string;
let repId: string;
const userIds: string[] = [];
const repIds: string[] = [];

type ApiResponse = { status: number; body: Record<string, unknown> };

async function call(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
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

const registrationDay = async (token: string): Promise<string> => {
  const res = await call('GET', '/api/opportunities/registration-date', { token });
  return (res.body.data as { date: string }).date;
};

beforeAll(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'phase1-edits.test.ts needs a database. Set DATABASE_URL (see .env.test.example) and run `npm run db:push` against it first.'
    );
  }

  const { app } = await import('../backend/src/index');
  const { signToken } = await import('../backend/src/lib/jwt');
  const prismaModule = await import('../backend/src/lib/prisma');
  prisma = prismaModule.prisma;

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const makeUser = async (label: string, role: 'admin' | 'rep') => {
    const user = await prisma.user.create({
      data: {
        name: `Phase1 ${label} ${RUN_ID}`,
        phone: `+2010000${RUN_ID}`.slice(0, 20),
        role,
        username: `phase1-${label}-${RUN_ID}`,
        passwordHash: 'not-used-tokens-are-signed-directly',
        status: 'active',
      },
    });
    userIds.push(user.id);
    return user;
  };

  const repUser = await makeUser('rep', 'rep');
  const rep = await prisma.rep.create({
    data: { userId: repUser.id, name: repUser.name, phone: repUser.phone, status: 'active' },
  });
  repId = rep.id;
  repIds.push(rep.id);
  repToken = signToken({ userId: repUser.id, role: 'rep', repId: rep.id, name: repUser.name });

  const adminUser = await makeUser('admin', 'admin');
  adminToken = signToken({ userId: adminUser.id, role: 'admin', repId: null, name: adminUser.name });
});

afterAll(async () => {
  if (prisma) {
    await prisma.note.deleteMany({ where: { createdBy: { in: userIds } } });
    await prisma.opportunity.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.district.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.fireCommission.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.rep.deleteMany({ where: { id: { in: repIds } } });
    if (userIds.length > 0) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  }
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe('الحي في فورم الفرصة كتابة حرة', () => {
  it('يحفظ الحي المكتوب بالإيد ويربط الفرصة بيه', async () => {
    const day = await registrationDay(repToken);
    const districtName = `حي مكتوب ${RUN_ID}`;
    const name = `فرصة بحي مكتوب ${RUN_ID}`;

    const res = await call('POST', '/api/opportunities', {
      token: repToken,
      body: { name, districtName, visitDate: day, result: 'العميل طلب عرضًا' },
    });
    expect(res.status).toBe(201);

    const created = res.body.data as { id: string; districtId: string };
    const district = await prisma.district.findUnique({ where: { id: created.districtId } });
    expect(district).not.toBeNull();
    expect(district).toMatchObject({ name: districtName, repId, removedAt: null });

    // القائمة بترجع الحي زي ما بيتكتب في الشاشة.
    const list = await call('GET', `/api/opportunities?focus=${created.id}`, { token: repToken });
    const rows = (list.body.data as { rows: Array<{ district: { name: string } }> }).rows;
    expect(rows[0]?.district.name).toBe(districtName);
  });

  it('ما يكررش نفس الحي: نفس الاسم بمسافات زيادة بيرجع لنفس الحي', async () => {
    const day = await registrationDay(repToken);
    const districtName = `حي متكرر ${RUN_ID}`;

    const first = await call('POST', '/api/opportunities', {
      token: repToken,
      body: { name: `فرصة ١ ${RUN_ID}`, districtName, visitDate: day, result: 'زيارة' },
    });
    const second = await call('POST', '/api/opportunities', {
      token: repToken,
      body: { name: `فرصة ٢ ${RUN_ID}`, districtName: `  ${districtName}  `, visitDate: day, result: 'زيارة' },
    });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    const a = first.body.data as { districtId: string };
    const b = second.body.data as { districtId: string };
    expect(b.districtId).toBe(a.districtId);
    expect(await prisma.district.count({ where: { repId, name: districtName } })).toBe(1);
  });

  it('يرفض الفرصة من غير حي', async () => {
    const day = await registrationDay(repToken);
    const res = await call('POST', '/api/opportunities', {
      token: repToken,
      body: { name: `فرصة بدون حي ${RUN_ID}`, visitDate: day, result: 'زيارة' },
    });
    expect(res.status).toBe(400);
  });
});

describe('اسم العميل والجوال في الملاحظات اختياريان', () => {
  it('يحفظ الملاحظة من غير اسم عميل ولا جوال', async () => {
    const day = await registrationDay(repToken);
    const res = await call('POST', '/api/notes', {
      token: repToken,
      body: { clientName: '', phone: '', requiredAction: 'متابعة العميل', reminderDate: day },
    });
    expect(res.status).toBe(201);

    const created = res.body.data as { id: string; clientName: string; phone: string };
    expect(created.clientName).toBe('');
    expect(created.phone).toBe('');
    const stored = await prisma.note.findUnique({ where: { id: created.id } });
    expect(stored).toMatchObject({ clientName: '', phone: '' });
  });

  it('يقبل تعديل الملاحظة ومسح الاسم والجوال', async () => {
    const day = await registrationDay(repToken);
    const created = await call('POST', '/api/notes', {
      token: repToken,
      body: { clientName: 'عميل', phone: '0555555555', requiredAction: 'متابعة', reminderDate: day },
    });
    expect(created.status).toBe(201);
    const id = (created.body.data as { id: string }).id;

    const patched = await call('PATCH', `/api/notes/${id}`, {
      token: repToken,
      body: { clientName: '', phone: '' },
    });
    expect(patched.status).toBe(200);
    expect(patched.body.data).toMatchObject({ clientName: '', phone: '' });
  });
});

describe('عمولة الطفايات بتتحسب من الإجمالي والنسبة', () => {
  const period = { year: 2097, month: 7 };

  it('١٠٠ × ٢٥٪ = ٢٥، وتغيير الإجمالي بيغيّر العمولة المحفوظة', async () => {
    try {
      const first = await call('PUT', '/api/commissions/fire', {
        token: adminToken,
        body: { ...period, repId, totalIncome: 100, percent: 25, due: 0 },
      });
      expect(first.status).toBe(200);
      expect(first.body.data).toMatchObject({ totalIncome: 100, commission: 25 });

      const second = await call('PUT', '/api/commissions/fire', {
        token: adminToken,
        body: { ...period, repId, totalIncome: 200, percent: 25, due: 0 },
      });
      expect(second.status).toBe(200);
      expect(second.body.data).toMatchObject({ totalIncome: 200, commission: 50 });

      const read = await call('GET', `/api/commissions/fire?year=${period.year}&month=${period.month}&repId=${repId}`, {
        token: adminToken,
      });
      expect(read.body.data).toMatchObject({ totalIncome: 200, commission: 50, saved: true });
    } finally {
      await prisma.fireCommission.deleteMany({ where: period });
    }
  });

  it('يرفض نسبة أكبر من ١٠٠', async () => {
    const res = await call('PUT', '/api/commissions/fire', {
      token: adminToken,
      body: { ...period, repId, totalIncome: 100, percent: 150, due: 0 },
    });
    expect(res.status).toBe(400);
  });
});
