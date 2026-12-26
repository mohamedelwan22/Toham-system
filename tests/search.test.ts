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
 * البحث العام في هيدر لوحة التحكم.
 *
 * الاختبارات بتشتغل على التطبيق الحقيقي وقاعدة حقيقية، فبتفشل لو البحث رجّع
 * صف مندوب لمندوب تاني، أو نسي نوعًا من الأنواع الستة، أو رجّع مسار صفحة غلط،
 * أو عدّى الحد الأقصى لكل نوع.
 */

const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const TAG = `zq${RUN_ID}`;

type PrismaClient = (typeof import('../backend/src/lib/prisma'))['prisma'];

type SearchHit = {
  id: string;
  type: string;
  title: string;
  description: string;
  path: string;
};

type SearchBody = {
  query: string;
  total: number;
  groups: Array<{ type: string; results: SearchHit[] }>;
};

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

/** بحث كمندوب/مدير وترجيع جسم البيانات. */
async function search(token: string | undefined, query: string): Promise<SearchBody> {
  const res = await call('GET', `/api/search?q=${encodeURIComponent(query)}`, { token });
  expect(res.status).toBe(200);
  return res.body.data as SearchBody;
}

const groupOf = (body: SearchBody, type: string): SearchHit[] =>
  body.groups.find((group) => group.type === type)?.results ?? [];

const allHits = (body: SearchBody): SearchHit[] => body.groups.flatMap((group) => group.results);

let districtAId: string;
let districtBId: string;
let districtPlainId: string;
let opportunityAId: string;
let opportunityBId: string;
let opportunityHiddenId: string;
let leadAId: string;
let leadBId: string;
let offerAId: string;
let offerANo: string;
let paymentAId: string;
let noteAId: string;

async function makeDistrict(
  token: string,
  name: string,
  plannedVisitDate?: string
): Promise<string> {
  const res = await call('POST', '/api/districts', {
    token,
    body: {
      name,
      city: 'الرياض',
      targetDate: visitDay,
      ...(plannedVisitDate ? { plannedVisitDate } : {}),
    },
  });
  expect(res.status).toBe(201);
  return (res.body.data as { id: string }).id;
}

/** فرصة محوّلة إلى عميل، وعليها عرض مسودة. */
async function leadWithOffer(token: string, districtId: string, label: string) {
  const created = await call('POST', '/api/opportunities', {
    token,
    body: { name: `فرصة ${TAG} ${label}`, districtId, visitDate: visitDay, result: 'زيارة أولى' },
  });
  expect(created.status).toBe(201);
  const opportunityId = (created.body.data as { id: string }).id;

  const converted = await call('POST', `/api/opportunities/${opportunityId}/convert`, {
    token,
    body: { clientName: `عميل ${TAG} ${label}`, phone: '0551234567' },
  });
  expect(converted.status).toBe(201);
  const leadId = (converted.body.data as { id: string }).id;

  const offer = await call('POST', '/api/offers', {
    token,
    body: { leadId, amount: 5000, offerDate: visitDay },
  });
  expect(offer.status).toBe(201);
  const offerId = (offer.body.data as { id: string }).id;

  return { opportunityId, leadId, offerId };
}

// يوم الزيارة المسموح هو يوم الخادم نفسه، فبنسأله بدل ما نعتمد على ساعة الجهاز.
let visitDay: string;

beforeAll(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'search.test.ts needs a database. Set DATABASE_URL (see .env.test.example) and run `npm run db:push` against it first.'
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
      phone: `+2011333${RUN_ID}`.slice(0, 20),
      role: 'admin',
      username: `search-admin-${RUN_ID}`,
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
        phone: `+2011444${RUN_ID}${label}`.slice(0, 20),
        role: 'rep',
        username: `search-rep-${label}-${RUN_ID}`,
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

  const registration = await call('GET', '/api/opportunities/registration-date', {
    token: repAToken,
  });
  expect(registration.status).toBe(200);
  visitDay = (registration.body.data as { date: string }).date;

  // حي أ عليه زيارة مجدولة (مهمة)، وحي ب لمندوب تاني، وحي بدون زيارة.
  districtAId = await makeDistrict(repAToken, `حي ${TAG} أ`, visitDay);
  districtBId = await makeDistrict(repBToken, `حي ${TAG} ب`, visitDay);
  districtPlainId = await makeDistrict(repAToken, `حي ${TAG} بدون زيارة`);

  const leadA = await leadWithOffer(repAToken, districtAId, 'أ');
  const leadB = await leadWithOffer(repBToken, districtBId, 'ب');
  opportunityAId = leadA.opportunityId;
  opportunityBId = leadB.opportunityId;
  leadAId = leadA.leadId;
  leadBId = leadB.leadId;
  offerAId = leadA.offerId;

  // فرصة مخفية: البحث ما يعرضهاش، زي ما القوائم ما بتعرضهاش.
  const hidden = await call('POST', '/api/opportunities', {
    token: repAToken,
    body: {
      name: `فرصة ${TAG} مخفية`,
      districtId: districtAId,
      visitDate: visitDay,
      result: 'زيارة أولى',
    },
  });
  expect(hidden.status).toBe(201);
  opportunityHiddenId = (hidden.body.data as { id: string }).id;
  const hide = await call('DELETE', `/api/opportunities/${opportunityHiddenId}`, {
    token: repAToken,
  });
  expect(hide.status).toBe(200);

  const note = await call('POST', '/api/notes', {
    token: repAToken,
    body: {
      clientName: `عميل ${TAG} أ`,
      phone: '0551234567',
      requiredAction: `متابعة ${TAG} بعد الزيارة`,
      reminderDate: visitDay,
    },
  });
  expect(note.status).toBe(201);
  noteAId = (note.body.data as { id: string }).id;

  // تعميد ودفعة على عرض أ، عشان البحث في الدفعات يكون عليه نتيجة حقيقية.
  const offerRow = await prisma.offer.findUnique({
    where: { id: offerAId },
    select: { offerNo: true },
  });
  offerANo = offerRow?.offerNo ?? '';
  const approved = await call('POST', `/api/offers/${offerAId}/approve`, {
    token: repAToken,
    body: { approvedAmount: 5000, installmentsCount: 1 },
  });
  expect(approved.status).toBe(200);
  const payment = await call('POST', `/api/offers/${offerAId}/payments`, {
    token: repAToken,
    body: { amount: 5000, date: visitDay, method: 'تحويل بنكي' },
  });
  expect(payment.status).toBe(201);
  paymentAId = (payment.body.data as { id: string }).id;
}, 60_000);

afterAll(async () => {
  if (!prisma) return;
  const repIds = [repAId, repBId].filter(Boolean);
  if (userIds.length > 0) {
    await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
  }
  if (repIds.length > 0) {
    await prisma.note.deleteMany({ where: { createdBy: { in: userIds } } });
    await prisma.payment.deleteMany({ where: { offer: { lead: { repId: { in: repIds } } } } });
    await prisma.approval.deleteMany({ where: { offer: { lead: { repId: { in: repIds } } } } });
    await prisma.followup.deleteMany({ where: { offer: { lead: { repId: { in: repIds } } } } });
    await prisma.offer.deleteMany({ where: { lead: { repId: { in: repIds } } } });
    await prisma.opportunity.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.lead.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.districtReminder.deleteMany({ where: { district: { repId: { in: repIds } } } });
    await prisma.district.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.rep.deleteMany({ where: { id: { in: repIds } } });
  }
  if (userIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('صلاحيات البحث', () => {
  it('يرفض البحث بدون توكن', async () => {
    const res = await call('GET', `/api/search?q=${TAG}`);
    expect(res.status).toBe(401);
  });

  it('يرجّع نتيجة فاضية من غير استعلام لأقل من حرفين', async () => {
    const body = await search(repAToken, 'ا');
    expect(body.total).toBe(0);
    expect(body.groups).toHaveLength(0);
  });

  it('المندوب يشوف بتاعه بس', async () => {
    const body = await search(repAToken, TAG);
    const ids = allHits(body).map((hit) => hit.id);
    expect(ids).toContain(leadAId);
    expect(ids).toContain(offerAId);
    expect(ids).toContain(opportunityAId);
    expect(ids).toContain(noteAId);
    expect(ids).not.toContain(leadBId);
    expect(ids).not.toContain(opportunityBId);
    expect(ids).not.toContain(districtBId);
  });

  it('المندوب التاني يشوف بتاعه هو بس', async () => {
    const body = await search(repBToken, TAG);
    const ids = allHits(body).map((hit) => hit.id);
    expect(ids).toContain(leadBId);
    expect(ids).toContain(districtBId);
    expect(ids).not.toContain(leadAId);
    expect(ids).not.toContain(offerAId);
    expect(ids).not.toContain(noteAId);
  });

  it('المدير يشوف كل المناديب', async () => {
    const body = await search(adminToken, TAG);
    const ids = allHits(body).map((hit) => hit.id);
    expect(ids).toContain(leadAId);
    expect(ids).toContain(leadBId);
    expect(ids).toContain(districtAId);
    expect(ids).toContain(districtBId);
  });
});

describe('البحث في كل نوع', () => {
  it('العملاء: بالاسم، ومسار النتيجة على العرض', async () => {
    const body = await search(repAToken, TAG);
    const hits = groupOf(body, 'customer');
    const hit = hits.find((item) => item.id === leadAId);
    expect(hit).toBeDefined();
    expect(hit?.title).toContain(`عميل ${TAG}`);
    expect(hit?.description).toContain('0551234567');
    expect(hit?.path).toBe(`/offers/${offerAId}`);
  });

  it('العملاء: بالجوال', async () => {
    const body = await search(repAToken, '0551234567');
    expect(groupOf(body, 'customer').map((hit) => hit.id)).toContain(leadAId);
  });

  it('العروض: برقم العرض، ومسارها صفحة العرض', async () => {
    const offer = await prisma.offer.findUnique({
      where: { id: offerAId },
      select: { offerNo: true },
    });
    const body = await search(repAToken, offer?.offerNo ?? '');
    const hits = groupOf(body, 'offer');
    const hit = hits.find((item) => item.id === offerAId);
    expect(hit).toBeDefined();
    expect(hit?.path).toBe(`/offers/${offerAId}`);
    expect(hit?.description).toContain('5,000');
  });

  it('الفرص: بالاسم، ومسارها ?focus', async () => {
    const body = await search(repAToken, TAG);
    const hit = groupOf(body, 'opportunity').find((item) => item.id === opportunityAId);
    expect(hit).toBeDefined();
    expect(hit?.path).toBe(`/opportunities?focus=${opportunityAId}`);
  });

  it('الأحياء: بالاسم، ومسارها شاشة الأحياء', async () => {
    const body = await search(repAToken, TAG);
    const hit = groupOf(body, 'district').find((item) => item.id === districtPlainId);
    expect(hit).toBeDefined();
    expect(hit?.path).toBe('/districts');
  });

  it('الملاحظات: بالمطلوب، ومسارها شاشة الملاحظات', async () => {
    const body = await search(repAToken, TAG);
    const hit = groupOf(body, 'note').find((item) => item.id === noteAId);
    expect(hit).toBeDefined();
    expect(hit?.path).toBe('/notes');
    expect(hit?.title).toContain(TAG);
  });

  it('المهام: الحي اللي عليه زيارة مجدولة، ومسارها خطة الأسبوع', async () => {
    const body = await search(repAToken, TAG);
    const hit = groupOf(body, 'task').find((item) => item.id === districtAId);
    expect(hit).toBeDefined();
    expect(hit?.path).toBe('/plan-week');
    // الحي اللي من غير تاريخ زيارة مش مهمة.
    expect(groupOf(body, 'task').map((item) => item.id)).not.toContain(districtPlainId);
  });

  it('ما يعرضش الفرصة المخفية', async () => {
    const body = await search(repAToken, TAG);
    expect(allHits(body).map((hit) => hit.id)).not.toContain(opportunityHiddenId);
  });

  it('يرجّع نتيجة فارغة لنص غير موجود', async () => {
    const body = await search(repAToken, `لا-يوجد-${TAG}-xyz`);
    expect(body.total).toBe(0);
    expect(body.groups).toHaveLength(0);
  });

  it('كل نوع محدود بخمس نتايج', async () => {
    // ست أحياء بنفس الكلمة: القايمة لازم تفضل خمسة.
    const extra: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      extra.push(await makeDistrict(repAToken, `حي ${TAG} عدد ${i}`));
    }
    const body = await search(repAToken, TAG);
    expect(groupOf(body, 'district').length).toBe(5);
    expect(groupOf(body, 'task').length).toBeLessThanOrEqual(5);
    expect(allHits(body).length).toBeLessThanOrEqual(5 * 8);
    expect(extra).toHaveLength(6);
  });
});

describe('البحث في المناديب والدفعات', () => {
  it('المدير يلاقي المندوب بالاسم، ومسارها صفحة المندوب', async () => {
    const body = await search(adminToken, 'Test Rep a');
    const hit = groupOf(body, 'rep').find((item) => item.id === repAId);
    expect(hit).toBeDefined();
    expect(hit?.title).toContain('Test Rep a');
    expect(hit?.path).toBe(`/admin/reps/${repAId}`);
  });

  it('المدير يلاقي المندوب باسم الدخول', async () => {
    const body = await search(adminToken, `search-rep-b-${RUN_ID}`);
    expect(groupOf(body, 'rep').map((item) => item.id)).toContain(repBId);
  });

  it('المندوب ما يشوفش المناديب ولا زمايله', async () => {
    const body = await search(repAToken, 'Test Rep');
    expect(groupOf(body, 'rep')).toHaveLength(0);
    expect(body.groups.map((group) => group.type)).not.toContain('rep');
  });

  it('الدفعات تظهر للمدير برقم العرض واسم العميل والمبلغ', async () => {
    const byNumber = await search(adminToken, offerANo);
    const byNumberHit = groupOf(byNumber, 'payment').find((item) => item.id === paymentAId);
    expect(byNumberHit).toBeDefined();
    expect(byNumberHit?.path).toBe(`/offers/${offerAId}`);
    expect(byNumberHit?.description).toContain('5,000');

    const byClient = await search(adminToken, `عميل ${TAG} أ`);
    expect(groupOf(byClient, 'payment').map((item) => item.id)).toContain(paymentAId);

    const byAmount = await search(adminToken, '5,000');
    expect(groupOf(byAmount, 'payment').map((item) => item.id)).toContain(paymentAId);
  });

  it('المندوب يشوف دفعاته هو بس', async () => {
    const mine = await search(repAToken, offerANo);
    expect(groupOf(mine, 'payment').map((item) => item.id)).toContain(paymentAId);

    const other = await search(repBToken, offerANo);
    expect(groupOf(other, 'payment')).toHaveLength(0);
    expect(groupOf(other, 'offer').map((item) => item.id)).not.toContain(offerAId);
  });
});
