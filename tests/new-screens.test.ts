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
 * الشاشات الجديدة: العملاء المحتملون، الدفعات، عمولات المناديب، عمولة
 * الطفايات، وعهدة المناديب.
 *
 * كل اختبار هنا بيشغّل التطبيق الحقيقي على قاعدة حقيقية، فبيفشل لو خرج
 * العميل المحتمل من قائمته في الوقت الغلط، أو ظهرت دفعة/عهدة مندوب لمندوب
 * تاني، أو بقى مسار الإدارة متاح للمندوب.
 */

const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const TODAY = new Date().toISOString().slice(0, 10);
const YEAR = new Date().getUTCFullYear();
const MONTH = new Date().getUTCMonth() + 1;

type PrismaClient = (typeof import('../backend/src/lib/prisma'))['prisma'];

let server: Server;
let baseUrl: string;
let prisma: PrismaClient;
let adminToken: string;
let repAToken: string;
let repBToken: string;
let repAId: string;
let repBId: string;
const userIds: string[] = [];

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

let districtAId: string;
let districtBId: string;

async function makeDistrict(token: string, name: string, extra: Record<string, unknown> = {}) {
  const res = await call('POST', '/api/districts', {
    token,
    body: { name, city: 'الرياض', targetDate: TODAY, ...extra },
  });
  expect(res.status).toBe(201);
  return (res.body.data as { id: string }).id;
}

/** فرصة محوّلة إلى عميل محتمل، ومعها عرض مسودة. */
async function leadWithDraftOffer(token: string, districtId: string, label: string) {
  const created = await call('POST', '/api/opportunities', {
    token,
    body: { name: `فرصة ${label} ${RUN_ID}`, districtId, visitDate: TODAY, result: 'زيارة أولى' },
  });
  expect(created.status).toBe(201);
  const opportunityId = (created.body.data as { id: string }).id;

  const converted = await call('POST', `/api/opportunities/${opportunityId}/convert`, {
    token,
    body: { clientName: `عميل ${label} ${RUN_ID}`, phone: '0551234567' },
  });
  expect(converted.status).toBe(201);
  const leadId = (converted.body.data as { id: string }).id;

  const offer = await call('POST', '/api/offers', {
    token,
    body: { leadId, amount: 12000, offerDate: TODAY },
  });
  expect(offer.status).toBe(201);
  const offerId = (offer.body.data as { id: string }).id;

  return { opportunityId, leadId, offerId };
}

let sentOffer: { opportunityId: string; leadId: string; offerId: string };
let pendingLead: { opportunityId: string; leadId: string; offerId: string };
let approvedOffer: { opportunityId: string; leadId: string; offerId: string };

beforeAll(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'new-screens.test.ts needs a database. Set DATABASE_URL (see .env.test.example) and run `npm run db:push` against it first.'
    );
  }

  const { app } = await import('../backend/src/index');
  const { signToken } = await import('../backend/src/lib/jwt');
  const prismaModule = await import('../backend/src/lib/prisma');
  prisma = prismaModule.prisma;

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const admin = await prisma.user.create({
    data: {
      name: `Test Admin ${RUN_ID}`,
      phone: `+2011111${RUN_ID}`.slice(0, 20),
      role: 'admin',
      username: `screens-admin-${RUN_ID}`,
      passwordHash: 'not-used-tokens-are-signed-directly',
      status: 'active',
    },
  });
  userIds.push(admin.id);
  adminToken = signToken({ userId: admin.id, role: 'admin', repId: null, name: admin.name });

  const makeRep = async (label: string) => {
    const user = await prisma.user.create({
      data: {
        name: `Test Rep ${label} ${RUN_ID}`,
        phone: `+2012222${RUN_ID}${label}`.slice(0, 20),
        role: 'rep',
        username: `screens-rep-${label}-${RUN_ID}`,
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
  repAToken = a.token;
  repBToken = b.token;

  districtAId = await makeDistrict(repAToken, `حي أ ${RUN_ID}`);
  districtBId = await makeDistrict(repBToken, `حي ب ${RUN_ID}`);

  // عميل محتمل لسه عليه عرض مسودة: مكانه في «العملاء المحتملين».
  pendingLead = await leadWithDraftOffer(repAToken, districtAId, 'محتمل');

  sentOffer = await leadWithDraftOffer(repAToken, districtAId, 'مُرسل');
  const sent = await call('POST', `/api/offers/${sentOffer.offerId}/send`, { token: repAToken });
  expect(sent.status).toBe(200);

  approvedOffer = await leadWithDraftOffer(repAToken, districtAId, 'معتمد');
  expect(
    (await call('POST', `/api/offers/${approvedOffer.offerId}/send`, { token: repAToken })).status
  ).toBe(200);
  const approved = await call('POST', `/api/offers/${approvedOffer.offerId}/approve`, {
    token: repAToken,
    body: { approvedAmount: 12000, installmentsCount: 3 },
  });
  expect(approved.status).toBe(200);
  const payment = await call('POST', `/api/offers/${approvedOffer.offerId}/payments`, {
    token: repAToken,
    body: { amount: 4000, date: TODAY, method: 'تحويل بنكي' },
  });
  expect(payment.status).toBe(201);

  // مستهدف الشهر للمندوب أ: 10000، والمعتمد 12000 — أي أنه حقّق المستهدف.
  await prisma.target.create({
    data: {
      representativeId: repAId,
      year: YEAR,
      month: MONTH,
      targetAmount: 10000,
    },
  });
});

afterAll(async () => {
  if (!prisma) return;
  const repIds = [repAId, repBId].filter(Boolean);
  if (userIds.length > 0) {
    await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
  }
  if (repIds.length > 0) {
    await prisma.custody.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.target.deleteMany({ where: { representativeId: { in: repIds } } });
    await prisma.payment.deleteMany({ where: { offer: { lead: { repId: { in: repIds } } } } });
    await prisma.approval.deleteMany({ where: { offer: { lead: { repId: { in: repIds } } } } });
    await prisma.followup.deleteMany({ where: { offer: { lead: { repId: { in: repIds } } } } });
    await prisma.offer.deleteMany({ where: { lead: { repId: { in: repIds } } } });
    await prisma.opportunity.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.lead.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.fireCommission.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.districtReminder.deleteMany({ where: { district: { repId: { in: repIds } } } });
    await prisma.district.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.rep.deleteMany({ where: { id: { in: repIds } } });
  }
  await prisma.fireCommission.deleteMany({ where: { year: YEAR, month: MONTH } });
  if (userIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('العملاء المحتملون', () => {
  it('يعرض العميل المحتمل الذي لم يُرسل له عرض', async () => {
    const res = await call('GET', '/api/leads', { token: repAToken });
    expect(res.status).toBe(200);
    const rows = (res.body.data as { rows: Array<{ id: string; clientName: string }> }).rows;
    expect(rows.map((row) => row.id)).toContain(pendingLead.leadId);
    expect(rows.map((row) => row.id)).not.toContain(approvedOffer.leadId);
  });

  it('يخرج العميل المحتمل من القائمة بعد تعليم عرضه «تم الإرسال»', async () => {
    const res = await call('GET', '/api/leads', { token: repAToken });
    const rows = (res.body.data as { rows: Array<{ id: string }> }).rows;
    expect(rows.map((row) => row.id)).not.toContain(sentOffer.leadId);
  });

  it('لا يرى المندوب عملاء مندوب آخر', async () => {
    const res = await call('GET', '/api/leads', { token: repBToken });
    expect(res.status).toBe(200);
    const rows = (res.body.data as { rows: Array<{ id: string }> }).rows;
    expect(rows).toHaveLength(0);
  });
});

describe('الدفعات', () => {
  it('يعرض المعتمد والمحصّل والمتبقي لكل عميل', async () => {
    const res = await call('GET', '/api/payments/overview', { token: repAToken });
    expect(res.status).toBe(200);
    const data = res.body.data as {
      rows: Array<{ offerId: string; approvedAmount: number; collected: number; remaining: number }>;
      summary: { approvedTotal: number; collectedTotal: number; remainingTotal: number };
    };
    const row = data.rows.find((item) => item.offerId === approvedOffer.offerId);
    expect(row).toMatchObject({ approvedAmount: 12000, collected: 4000, remaining: 8000 });
    expect(data.summary.approvedTotal).toBe(12000);
    expect(data.summary.collectedTotal).toBe(4000);
    expect(data.summary.remainingTotal).toBe(8000);
  });

  it('يتحدّث المتبقي بعد تسجيل دفعة جديدة', async () => {
    const payment = await call('POST', `/api/offers/${approvedOffer.offerId}/payments`, {
      token: repAToken,
      body: { amount: 2000, date: TODAY, method: 'نقدًا' },
    });
    expect(payment.status).toBe(201);

    const res = await call('GET', '/api/payments/overview', { token: repAToken });
    const data = res.body.data as {
      rows: Array<{ offerId: string; collected: number; remaining: number }>;
    };
    const row = data.rows.find((item) => item.offerId === approvedOffer.offerId);
    expect(row).toMatchObject({ collected: 6000, remaining: 6000 });
  });

  it('لا يعرض دفعات مندوب آخر', async () => {
    const res = await call('GET', '/api/payments/overview', { token: repBToken });
    const data = res.body.data as { rows: unknown[] };
    expect(data.rows).toHaveLength(0);
  });
});

describe('عمولات المناديب', () => {
  it('يمنع المندوب من قراءة العمولات', async () => {
    const res = await call('GET', '/api/commissions/reps', { token: repAToken });
    expect(res.status).toBe(403);
  });

  it('يعرض المندوب الذي حقّق مستهدفه بالعمولة على نسبته', async () => {
    const res = await call(
      'GET',
      `/api/commissions/reps?year=${YEAR}&month=${MONTH}`,
      { token: adminToken }
    );
    expect(res.status).toBe(200);
    const rows = (
      res.body.data as { rows: Array<{ repId: string; targetAmount: number; achieved: number; percent: number | null; commission: number }> }
    ).rows;
    const row = rows.find((item) => item.repId === repAId);
    expect(row).toBeDefined();
    expect(row?.targetAmount).toBe(10000);
    expect(row?.achieved).toBe(12000);
    expect(row?.percent).toBeNull();
    expect(row?.commission).toBe(0);
    expect(rows.find((item) => item.repId === repBId)).toBeUndefined();
  });

  it('يعدّل النسبة فتتغيّر العمولة فورًا', async () => {
    const patched = await call('PATCH', `/api/commissions/reps/${repAId}`, {
      token: adminToken,
      body: { percent: 5 },
    });
    expect(patched.status).toBe(200);

    const res = await call(
      'GET',
      `/api/commissions/reps?year=${YEAR}&month=${MONTH}`,
      { token: adminToken }
    );
    const rows = (res.body.data as { rows: Array<{ repId: string; percent: number | null; commission: number }> }).rows;
    const row = rows.find((item) => item.repId === repAId);
    expect(row?.percent).toBe(5);
    expect(row?.commission).toBe(600);
  });

  it('يرفض نسبة أكبر من ١٠٠', async () => {
    const res = await call('PATCH', `/api/commissions/reps/${repAId}`, {
      token: adminToken,
      body: { percent: 150 },
    });
    expect(res.status).toBe(400);
  });
});

describe('عمولة الطفايات', () => {
  it('تحفظ الخانات الثلاث وتُقرأ كما حُفظت', async () => {
    const saved = await call('PUT', '/api/commissions/fire', {
      token: adminToken,
      body: { year: YEAR, month: MONTH, totalIncome: 50000, commission: 2500, due: 1000 },
    });
    expect(saved.status).toBe(200);

    const res = await call(
      'GET',
      `/api/commissions/fire?year=${YEAR}&month=${MONTH}`,
      { token: adminToken }
    );
    expect(res.body.data).toMatchObject({
      day: null,
      totalIncome: 50000,
      commission: 2500,
      due: 1000,
      saved: true,
    });
  });

  it('تعرض للمدير الشهور المحفوظة فقط، من الأحدث للأقدم، دون تكرار بعد التعديل', async () => {
    const periods = [{ year: 2098, month: 12 }, { year: 2099, month: 1 }, { year: 2099, month: 2 }];
    const criteria = { OR: periods };
    expect(await prisma.fireCommission.count({ where: criteria })).toBe(0);
    const write = (period: (typeof periods)[number], totalIncome: number, day?: number) =>
      call('PUT', '/api/commissions/fire', {
        token: adminToken,
        body: { ...period, ...(day === undefined ? {} : { day }), totalIncome, commission: 27.25, due: 10.5 },
      });

    try {
      expect((await write(periods[2], 200.25)).status).toBe(200);
      expect((await write(periods[1], 100.5, 14)).status).toBe(200);
      expect((await write(periods[0], 300)).status).toBe(200);
      expect((await write(periods[1], 123.45)).status).toBe(200);
      const res = await call('GET', '/api/commissions/fire/months', { token: adminToken });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const { rows } = res.body.data as { rows: Array<{ year: number; month: number }> };
      expect(rows.filter(({ year }) => year === 2098 || year === 2099)).toEqual([
        expect.objectContaining({ ...periods[2], day: null, totalIncome: 200.25, commission: 27.25, due: 10.5, saved: true, repId: null, repName: null, updatedAt: expect.any(String) }),
        expect.objectContaining({ ...periods[1], day: 14, totalIncome: 123.45, commission: 27.25, due: 10.5, saved: true, repId: null, repName: null, updatedAt: expect.any(String) }),
        expect.objectContaining({ ...periods[0], day: null, totalIncome: 300, commission: 27.25, due: 10.5, saved: true, repId: null, repName: null, updatedAt: expect.any(String) }),
      ]);
    } finally {
      await prisma.fireCommission.deleteMany({ where: criteria });
    }
  });

  it('يتحقق من صحة اليوم داخل الشهر ويقبل مسح اليوم دون حذف الشهر', async () => {
    const period = { year: 2096, month: 2 };
    expect(await prisma.fireCommission.count({ where: period })).toBe(0);
    const put = (day: number | null) => call('PUT', '/api/commissions/fire', {
      token: adminToken,
      body: { ...period, day, totalIncome: 100, commission: 10, due: 5 },
    });
    try {
      expect((await put(30)).status).toBe(400);
      expect((await put(29)).body.data).toMatchObject({ saved: true, day: 29 });
      expect((await put(null)).body.data).toMatchObject({ saved: true, day: null });
      expect(await prisma.fireCommission.count({ where: period })).toBe(1);
      const saved = await call('GET', '/api/commissions/fire?year=2096&month=2', { token: adminToken });
      expect(saved.body.data).toMatchObject({ saved: true, day: null });
    } finally {
      await prisma.fireCommission.deleteMany({ where: period });
    }
  });

  it('يمنع قراءة قائمة الشهور من دون تسجيل الدخول أو بحساب مندوب', async () => {
    expect((await call('GET', '/api/commissions/fire/months')).status).toBe(401);
    expect((await call('GET', '/api/commissions/fire/months', { token: repAToken })).status).toBe(403);
  });

  it('يمنع المندوب من قراءتها أو تعديلها', async () => {
    expect((await call('GET', '/api/commissions/fire', { token: repAToken })).status).toBe(403);
    expect(
      (
        await call('PUT', '/api/commissions/fire', {
          token: repAToken,
          body: { year: YEAR, month: MONTH, totalIncome: 1, commission: 1, due: 1 },
        })
      ).status
    ).toBe(403);
  });
});

describe('عمولة الطفايات لكل مندوب', () => {
  const PERIOD = { year: 2095, month: 3 };
  const cleanup = () => prisma.fireCommission.deleteMany({ where: PERIOD });

  it('تُسجَّل لمندوب بعينه وتظهر له هو فقط', async () => {
    await cleanup();
    const saved = await call('PUT', '/api/commissions/fire', {
      token: adminToken,
      body: { ...PERIOD, repId: repAId, totalIncome: 9000, commission: 450, due: 100 },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.data).toMatchObject({ repId: repAId, saved: true, commission: 450 });

    const mineA = await call('GET', '/api/commissions/fire/me', { token: repAToken });
    expect(mineA.status).toBe(200);
    const rowsA = (mineA.body.data as { rows: Array<Record<string, unknown>> }).rows;
    expect(rowsA).toHaveLength(1);
    expect(rowsA[0]).toMatchObject({ year: 2095, month: 3, commission: 450, repId: repAId });

    const mineB = await call('GET', '/api/commissions/fire/me', { token: repBToken });
    expect((mineB.body.data as { rows: unknown[] }).rows).toHaveLength(0);
  });

  it('تعديل السجل وحذفه يوصل للمندوب على طول', async () => {
    await cleanup();
    const saved = await call('PUT', '/api/commissions/fire', {
      token: adminToken,
      body: { ...PERIOD, repId: repAId, totalIncome: 9000, commission: 450, due: 100 },
    });
    const id = (saved.body.data as { id: string }).id;
    expect(id).toBeTruthy();

    const updated = await call('PUT', '/api/commissions/fire', {
      token: adminToken,
      body: { id, ...PERIOD, repId: repAId, totalIncome: 12000, commission: 600, due: 200 },
    });
    expect(updated.status).toBe(200);

    const mine = await call('GET', '/api/commissions/fire/me', { token: repAToken });
    const rows = (mine.body.data as { rows: Array<Record<string, unknown>> }).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ commission: 600, due: 200 });

    expect((await call('DELETE', `/api/commissions/fire/${id}`, { token: repAToken })).status).toBe(403);
    expect((await call('DELETE', `/api/commissions/fire/${id}`, { token: adminToken })).status).toBe(200);
    const after = await call('GET', '/api/commissions/fire/me', { token: repAToken });
    expect((after.body.data as { rows: unknown[] }).rows).toHaveLength(0);
  });

  it('يحدد مندوبًا لسجل قديم غير محدد، ويرفض سجلين لنفس المندوب في الشهر', async () => {
    await cleanup();
    const legacy = await call('PUT', '/api/commissions/fire', {
      token: adminToken,
      body: { ...PERIOD, totalIncome: 5000, commission: 250, due: 50 },
    });
    expect(legacy.status).toBe(200);
    const legacyId = (legacy.body.data as { id: string }).id;
    expect(legacy.body.data).toMatchObject({ repId: null, saved: true });

    const assigned = await call('PUT', '/api/commissions/fire', {
      token: adminToken,
      body: { id: legacyId, ...PERIOD, repId: repAId, totalIncome: 5000, commission: 250, due: 50 },
    });
    expect(assigned.status).toBe(200);
    expect(assigned.body.data).toMatchObject({ repId: repAId, saved: true });

    const forB = await call('PUT', '/api/commissions/fire', {
      token: adminToken,
      body: { ...PERIOD, repId: repBId, totalIncome: 1000, commission: 50, due: 10 },
    });
    expect(forB.status).toBe(200);

    const clash = await call('PUT', '/api/commissions/fire', {
      token: adminToken,
      body: { id: legacyId, ...PERIOD, repId: repBId, totalIncome: 5000, commission: 250, due: 50 },
    });
    expect(clash.status).toBe(409);

    const mineA = await call('GET', '/api/commissions/fire/me', { token: repAToken });
    expect((mineA.body.data as { rows: unknown[] }).rows).toHaveLength(1);
    const mineB = await call('GET', '/api/commissions/fire/me', { token: repBToken });
    expect((mineB.body.data as { rows: unknown[] }).rows).toHaveLength(1);
  });

  it('عمولة المندوب تُحسب بنسبته وتظهر له وحده', async () => {
    const patched = await call('PATCH', `/api/commissions/reps/${repAId}`, {
      token: adminToken,
      body: { percent: 5 },
    });
    expect(patched.status).toBe(200);

    const mine = await call('GET', `/api/commissions/reps/me?year=${YEAR}&month=${MONTH}`, {
      token: repAToken,
    });
    expect(mine.status).toBe(200);
    const row = (mine.body.data as { row: { repId: string; achieved: number; percent: number; commission: number } }).row;
    expect(row.repId).toBe(repAId);
    expect(row.percent).toBe(5);
    expect(row.commission).toBe(Math.round(row.achieved * 0.05 * 100) / 100);

    const other = await call('GET', `/api/commissions/reps/me?year=${YEAR}&month=${MONTH}`, {
      token: repBToken,
    });
    const otherRow = (other.body.data as { row: { repId: string; commission: number } }).row;
    expect(otherRow.repId).toBe(repBId);
    expect(otherRow.commission).toBe(0);

    expect((await call('GET', '/api/commissions/reps/me', { token: adminToken })).status).toBe(404);
    expect((await call('GET', '/api/commissions/reps/me')).status).toBe(401);
  });
});

describe('عهدة المناديب', () => {
  it('يضيف المدير بند عهدة لمندوب', async () => {
    const res = await call('POST', '/api/custody', {
      token: adminToken,
      body: { repId: repAId, text: `عهدة ${RUN_ID}`, note: 'ملاحظة' },
    });
    expect(res.status).toBe(201);
  });

  it('يرفض المندوب إضافة بند عهدة', async () => {
    const res = await call('POST', '/api/custody', {
      token: repAToken,
      body: { repId: repAId, text: 'بند' },
    });
    expect(res.status).toBe(403);
  });

  it('يرى المندوب عهدته هو فقط', async () => {
    const mine = await call('GET', '/api/custody', { token: repAToken });
    expect(mine.status).toBe(200);
    const mineData = mine.body.data as { reps: Array<{ repId: string; items: Array<{ text: string }> }> };
    expect(mineData.reps).toHaveLength(1);
    expect(mineData.reps[0].repId).toBe(repAId);
    expect(mineData.reps[0].items.map((item) => item.text)).toContain(`عهدة ${RUN_ID}`);

    const other = await call('GET', '/api/custody', { token: repBToken });
    const otherData = other.body.data as { reps: Array<{ repId: string; items: unknown[] }> };
    expect(otherData.reps).toHaveLength(1);
    expect(otherData.reps[0].repId).toBe(repBId);
    expect(otherData.reps[0].items).toHaveLength(0);
  });

  it('يرى المدير عهدة كل المناديب', async () => {
    const res = await call('GET', '/api/custody', { token: adminToken });
    expect(res.status).toBe(200);
    const data = res.body.data as { reps: Array<{ repId: string; items: Array<{ text: string }> }> };
    const row = data.reps.find((rep) => rep.repId === repAId);
    expect(row?.items.map((item) => item.text)).toContain(`عهدة ${RUN_ID}`);
  });
});

describe('الأحياء', () => {
  it('يقبل حيًا باسم وتاريخ وتفاصيل دون مدينة', async () => {
    const res = await call('POST', '/api/districts', {
      token: repAToken,
      body: { name: `حي بلا مدينة ${RUN_ID}`, targetDate: TODAY, details: 'بجوار المسجد' },
    });
    expect(res.status).toBe(201);
    const created = res.body.data as { id: string; details: string; city: string };
    expect(created.details).toBe('بجوار المسجد');
    expect(created.city).toBe('');

    const list = await call('GET', '/api/districts', { token: repAToken });
    const rows = list.body.data as Array<{ id: string; details: string | null }>;
    expect(rows.find((row) => row.id === created.id)?.details).toBe('بجوار المسجد');
  });
});
