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
 * رحلة الفرصة مع عرض السعر.
 *
 * الفرصة تخرج من قائمة الفرص أول ما العرض يتسجل كمُرسل، وترجع تظهر عند طلب
 * حالتها صريحة. التعميد والرفض يكتبان حالة الفرصة في نفس معاملة العرض. وهذه
 * الاختبارات تشغّل التطبيق الحقيقي على قاعدة حقيقية، فتفشل لو رجع أي نصف حالة.
 */

const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type PrismaClient = (typeof import('../backend/src/lib/prisma'))['prisma'];
type VisitDate = typeof import('../backend/src/lib/visitDate');

let server: Server;
let baseUrl: string;
let prisma: PrismaClient;
let visit: VisitDate;
let token: string;
let adminToken: string;
let repName: string;
let repId: string;
let districtId: string;
const userIds: string[] = [];
const repIds: string[] = [];

type ApiResponse = { status: number; body: Record<string, unknown> };

async function call(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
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

type Row = { id: string; name: string; status: string; hidden: boolean };

const listOpportunities = async (query = ''): Promise<Row[]> => {
  const res = await call('GET', `/api/opportunities${query}`, { token });
  expect(res.status).toBe(200);
  return (res.body.data as { rows: Row[] }).rows;
};

/** فرصة محوّلة إلى عميل محتمل، ومعها عرض مسودة. */
async function opportunityWithDraftOffer(name: string) {
  const created = await call('POST', '/api/opportunities', {
    token,
    body: {
      name,
      districtId,
      visitDate: registrationDay(),
      result: 'العميل طلب سعرًا',
    },
  });
  expect(created.status).toBe(201);
  const opportunityId = (created.body.data as { id: string }).id;

  const converted = await call('POST', `/api/opportunities/${opportunityId}/convert`, {
    token,
    body: { clientName: `عميل ${name}`, phone: '0512345678' },
  });
  expect(converted.status).toBe(201);
  const leadId = (converted.body.data as { id: string }).id;

  const offer = await call('POST', '/api/offers', {
    token,
    body: { leadId, amount: 5000, offerDate: registrationDay() },
  });
  expect(offer.status).toBe(201);

  return {
    opportunityId,
    leadId,
    offerId: (offer.body.data as { id: string }).id,
  };
}

const sendOffer = (offerId: string) => call('POST', `/api/offers/${offerId}/send`, { token });

const approveOffer = (offerId: string) =>
  call('POST', `/api/offers/${offerId}/approve`, {
    token,
    body: { approvedAmount: 5000, installmentsCount: 3 },
  });

const opportunityCounts = async (): Promise<Record<string, number>> => {
  const dashboard = await call('GET', '/api/dashboard', { token });
  expect(dashboard.status).toBe(200);
  return (dashboard.body.data as { opportunityStatusCounts: Record<string, number> })
    .opportunityStatusCounts;
};

const rejectOffer = (offerId: string) =>
  call('POST', `/api/offers/${offerId}/reject`, {
    token,
    body: { reason: 'الميزانية أقل من قيمة العرض', rejectionCategory: 'price_over_budget' },
  });

beforeAll(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'offer-flow.test.ts needs a database. Set DATABASE_URL (see .env.test.example) and run `npm run db:push` against it first.'
    );
  }

  const { app } = await import('../backend/src/index');
  const { signToken } = await import('../backend/src/lib/jwt');
  const prismaModule = await import('../backend/src/lib/prisma');
  const visitModule = await import('../backend/src/lib/visitDate');
  prisma = prismaModule.prisma;
  visit = visitModule;

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const user = await prisma.user.create({
    data: {
      name: `Test offer flow ${RUN_ID}`,
      phone: `+2010000${RUN_ID}`.slice(0, 20),
      role: 'rep',
      username: `offer-flow-${RUN_ID}`,
      passwordHash: 'not-used-tokens-are-signed-directly',
      status: 'active',
    },
  });
  userIds.push(user.id);

  const rep = await prisma.rep.create({
    data: { userId: user.id, name: user.name, phone: user.phone, status: 'active' },
  });
  repId = rep.id;
  repIds.push(rep.id);

  token = signToken({ userId: user.id, role: 'rep', repId: rep.id, name: user.name });

  repName = rep.name;
  const admin = await prisma.user.create({
    data: {
      name: `Offer admin ${RUN_ID}`, phone: '0500000099', role: 'admin',
      username: `offer-admin-${RUN_ID}`, passwordHash: 'not-used-tokens-are-signed-directly', status: 'active',
    },
  });
  userIds.push(admin.id);
  adminToken = signToken({ userId: admin.id, role: 'admin', repId: null, name: admin.name });

  const district = await prisma.district.create({
    data: {
      name: `حي العروض ${RUN_ID}`,
      city: 'الرياض',
      targetDate: new Date(`${registrationDay()}T00:00:00.000Z`),
      repId: rep.id,
    },
  });
  districtId = district.id;
});

afterAll(async () => {
  if (prisma) {
    await prisma.note.deleteMany({ where: { createdBy: { in: userIds } } });
    await prisma.payment.deleteMany({ where: { offer: { lead: { repId: { in: repIds } } } } });
    await prisma.approval.deleteMany({ where: { offer: { lead: { repId: { in: repIds } } } } });
    await prisma.followup.deleteMany({ where: { offer: { lead: { repId: { in: repIds } } } } });
    await prisma.offer.deleteMany({ where: { lead: { repId: { in: repIds } } } });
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

describe('إرسال العرض ينقل الفرصة إلى العروض', () => {
  it('يضبط حالة الفرصة على offer_sent ويخرجها من القائمة الافتراضية', async () => {
    const { opportunityId, offerId } = await opportunityWithDraftOffer(`إرسال ${RUN_ID}`);

    // قبل الإرسال: الفرصة في القائمة الافتراضية كعميل محتمل.
    const before = await listOpportunities();
    expect(before.map((row) => row.id)).toContain(opportunityId);

    const sent = await sendOffer(offerId);
    expect(sent.status).toBe(200);

    const stored = await prisma.opportunity.findUnique({ where: { id: opportunityId } });
    expect(stored?.status).toBe('offer_sent');

    // بعد الإرسال: خرجت من القائمة الافتراضية.
    const after = await listOpportunities();
    expect(after.map((row) => row.id)).not.toContain(opportunityId);

    // وظهرت عند طلب حالتها صريحة.
    const explicit = await listOpportunities('?status=offer_sent');
    expect(explicit.map((row) => row.id)).toContain(opportunityId);

    const all = await listOpportunities('?status=all');
    expect(all.find((row) => row.id === opportunityId)?.status).toBe('offer_sent');
  });

  it('يسجل تاريخ الإرسال ويرسله للشاشة مع مهلة 72 ساعة', async () => {
    const { offerId } = await opportunityWithDraftOffer(`تاريخ الإرسال ${RUN_ID}`);
    const before = await call('GET', `/api/offers/${offerId}`, { token });
    expect((before.body.data as { sentAt: string | null }).sentAt).toBeNull();

    expect((await sendOffer(offerId)).status).toBe(200);

    const detail = await call('GET', `/api/offers/${offerId}`, { token });
    expect(detail.status).toBe(200);
    const data = detail.body.data as {
      sentAt: string;
      serverNow: string;
      deadlineAt: string;
      remainingSeconds: number;
      ruleHours: number;
    };

    expect(data.sentAt).toBeTruthy();
    expect(data.ruleHours).toBe(72);
    expect(Number.isNaN(Date.parse(data.serverNow))).toBe(false);
    expect(Number.isNaN(Date.parse(data.deadlineAt))).toBe(false);

    // المهلة = وقت الإرسال + 72 ساعة، محسوبة على الخادم.
    const expectedDeadline = Date.parse(data.sentAt) + 72 * 60 * 60 * 1000;
    expect(Math.abs(Date.parse(data.deadlineAt) - expectedDeadline)).toBeLessThan(1000);

    // الباقي يبدأ من 72 ساعة وينقص بالثواني.
    expect(data.remainingSeconds).toBeGreaterThan(72 * 60 * 60 - 60);
    expect(data.remainingSeconds).toBeLessThanOrEqual(72 * 60 * 60);

    // ونفس التوقيت بيوصل مع صفوف القائمة.
    const list = await call('GET', '/api/offers', { token });
    const row = (list.body.data as Array<{ id: string; serverNow: string; deadlineAt: string }>).find(
      (item) => item.id === offerId
    );
    expect(row?.serverNow).toBeTruthy();
    expect(Math.abs(Date.parse(row!.deadlineAt) - expectedDeadline)).toBeLessThan(1000);
  });
});

describe('قرار العرض يحسم حالة الفرصة', () => {
  it('التعميد يحول الفرصة إلى approved', async () => {
    const { opportunityId, offerId } = await opportunityWithDraftOffer(`تعميد ${RUN_ID}`);
    expect((await sendOffer(offerId)).status).toBe(200);
    expect((await approveOffer(offerId)).status).toBe(200);

    const stored = await prisma.opportunity.findUnique({ where: { id: opportunityId } });
    expect(stored?.status).toBe('approved');
    expect((await listOpportunities()).map((row) => row.id)).not.toContain(opportunityId);
    expect((await listOpportunities('?status=approved')).map((row) => row.id)).toContain(
      opportunityId
    );
  });

  it('الرفض يرجّع الفرصة لقائمة الفرص ويكتب تذكرة باسم الفرصة', async () => {
    const name = `رفض ${RUN_ID}`;
    const { opportunityId, offerId } = await opportunityWithDraftOffer(name);
    expect((await sendOffer(offerId)).status).toBe(200);
    expect((await rejectOffer(offerId)).status).toBe(200);

    // قرار المستخدم: العرض المرفوض بيرجّع الفرصة لقائمة «الفرص» عشان
    // المندوب يشوفها تاني أو يمسحها، مش يخزّنها مرفوضة.
    const stored = await prisma.opportunity.findUnique({ where: { id: opportunityId } });
    expect(stored?.status).toBe('opportunity');
    expect((await listOpportunities()).map((row) => row.id)).toContain(opportunityId);

    const notes = await call('GET', '/api/notes', { token });
    expect(notes.status).toBe(200);
    const note = (
      notes.body.data as Array<{ offerId: string | null; opportunityName: string | null }>
    ).find((item) => item.offerId === offerId);
    expect(note?.opportunityName).toBe(name);
  });

  it('يخرج العرض المرفوض من قائمة المندوب ويفضل ظاهرًا للأدمن بسببه واسم المندوب المسند له الحي', async () => {
    const { offerId } = await opportunityWithDraftOffer(`عرض ظاهر ${RUN_ID}`);
    expect((await sendOffer(offerId)).status).toBe(200);
    expect((await rejectOffer(offerId)).status).toBe(200);

    // قرار المستخدم: العرض المرفوض خرج من «عروض السعر» بتاع المندوب نهائيًا،
    // حتى لما يطلب حالته صريحة. الأدمن بيفضل شايف كل حاجة.
    for (const query of ['', '?status=rejected']) {
      const repList = await call('GET', `/api/offers${query}`, { token });
      expect(repList.status).toBe(200);
      expect((repList.body.data as Array<{ id: string }>).map((row) => row.id)).not.toContain(
        offerId
      );

      const adminList = await call('GET', `/api/offers${query}`, { token: adminToken });
      expect(adminList.status).toBe(200);
      expect(adminList.body.data).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: offerId, status: 'rejected' }),
      ]));
    }
    const repDetail = await call('GET', `/api/offers/${offerId}`, { token });
    expect(repDetail.body.data).toMatchObject({ status: 'rejected', rejectionReason: 'الميزانية أقل من قيمة العرض' });
    expect(repDetail.body.data).not.toHaveProperty('assignedRepName');
    const adminDetail = await call('GET', `/api/offers/${offerId}`, { token: adminToken });
    expect(adminDetail.body.data).toMatchObject({
      status: 'rejected', rejectionReason: 'الميزانية أقل من قيمة العرض', assignedRepName: repName,
    });
  });

  it('يعيد تحويل الفرصة بعد الرفض ويتيح إرسال عرض جديد من دون مسح العرض السابق', async () => {
    const { leadId, offerId, opportunityId } = await opportunityWithDraftOffer(`إعادة العرض ${RUN_ID}`);
    expect((await sendOffer(offerId)).status).toBe(200);
    expect((await rejectOffer(offerId)).status).toBe(200);
    expect((await listOpportunities()).find(({ id }) => id === opportunityId)?.status).toBe('opportunity');

    const secondOfferBody = { leadId, amount: 4200, offerDate: registrationDay() };
    expect((await call('POST', '/api/offers', { token, body: secondOfferBody })).status).toBe(409);
    const reopened = await call('POST', `/api/opportunities/${opportunityId}/convert`, {
      token, body: { clientName: 'عميل إعادة العرض', phone: '0551234567' },
    });
    expect(reopened.status).toBe(200);
    expect(reopened.body.data).toMatchObject({ id: leadId, phone: '0551234567' });
    expect((await listOpportunities()).find(({ id }) => id === opportunityId)?.status).toBe('lead');

    const second = await call('POST', '/api/offers', { token, body: secondOfferBody });
    expect(second.status).toBe(201);
    const secondId = (second.body.data as { id: string }).id;
    expect(secondId).not.toBe(offerId);
    expect((await sendOffer(secondId)).status).toBe(200);
    expect((await listOpportunities('?status=offer_sent')).find(({ id }) => id === opportunityId)).toBeDefined();
    const previous = await call('GET', `/api/offers/${offerId}`, { token });
    expect(previous.body.data).toMatchObject({ status: 'rejected', rejectionReason: 'الميزانية أقل من قيمة العرض' });
  });

  it('رفض عرض لا يعيد فتح فرصة لها عرض آخر معتمد', async () => {
    const { leadId, offerId, opportunityId } = await opportunityWithDraftOffer(`عرض آخر معتمد ${RUN_ID}`);
    const another = await call('POST', '/api/offers', { token, body: { leadId, amount: 3500, offerDate: registrationDay() } });
    expect(another.status).toBe(201);
    expect((await approveOffer((another.body.data as { id: string }).id)).status).toBe(200);
    expect((await rejectOffer(offerId)).status).toBe(200);
    expect(await prisma.opportunity.findUnique({ where: { id: opportunityId } })).toMatchObject({ status: 'approved' });
  });

  it('الإرسال مرفوض بعد القرار، وحالة الفرصة لا تتغير', async () => {
    const { opportunityId, offerId } = await opportunityWithDraftOffer(`قرار مسبق ${RUN_ID}`);
    expect((await approveOffer(offerId)).status).toBe(200);
    expect((await sendOffer(offerId)).status).toBe(409);

    const stored = await prisma.opportunity.findUnique({ where: { id: opportunityId } });
    expect(stored?.status).toBe('approved');
  });
});

describe('العرض يتعرف باسم الفرصة', () => {
  it('قائمة العروض وصفحة العرض تحملان اسم الفرصة', async () => {
    const name = `اسم الفرصة ${RUN_ID}`;
    const { offerId } = await opportunityWithDraftOffer(name);

    const list = await call('GET', '/api/offers', { token });
    const row = (
      list.body.data as Array<{ id: string; lead: { opportunity: { name: string } | null } }>
    ).find((item) => item.id === offerId);
    expect(row?.lead.opportunity?.name).toBe(name);

    const detail = await call('GET', `/api/offers/${offerId}`, { token });
    expect(
      (detail.body.data as { lead: { opportunity: { name: string } | null } }).lead.opportunity?.name
    ).toBe(name);
  });

  it('قائمة المعتمدات تحمل اسم الفرصة', async () => {
    const name = `معتمد باسم ${RUN_ID}`;
    const { offerId } = await opportunityWithDraftOffer(name);
    expect((await sendOffer(offerId)).status).toBe(200);
    expect((await approveOffer(offerId)).status).toBe(200);

    const approvals = await call('GET', '/api/approvals', { token });
    expect(approvals.status).toBe(200);
    const row = (
      approvals.body.data as { rows: Array<{ offerId: string; opportunityName: string | null }> }
    ).rows.find((item) => item.offerId === offerId);
    expect(row?.opportunityName).toBe(name);
  });
});

describe('إخفاء الفرصة وإظهارها', () => {
  it('الإخفاء يخرجها من القائمة، وطلب المخفية يرجعها، والإظهار يعيدها', async () => {
    const { opportunityId } = await opportunityWithDraftOffer(`إخفاء ${RUN_ID}`);

    const hidden = await call('PATCH', `/api/opportunities/${opportunityId}/hide`, { token });
    expect(hidden.status).toBe(200);

    expect((await listOpportunities()).map((row) => row.id)).not.toContain(opportunityId);
    expect((await listOpportunities('?hidden=true')).map((row) => row.id)).toContain(
      opportunityId
    );

    const shown = await call('PATCH', `/api/opportunities/${opportunityId}/hide`, { token });
    expect(shown.status).toBe(200);
    expect((await listOpportunities()).map((row) => row.id)).toContain(opportunityId);
  });
});

describe('عدّادات لوحة التحكم تتفق مع القوائم', () => {
  it('يستبعد المرفوض من إجراء الأدمن ويبقي المسودة والمعتمد بلا دفعات', async () => {
    const rejected = await opportunityWithDraftOffer(`مرفوض خارج الإجراء ${RUN_ID}`);
    expect((await rejectOffer(rejected.offerId)).status).toBe(200);
    const draft = await opportunityWithDraftOffer(`مسودة في الإجراء ${RUN_ID}`);
    const unpaid = await opportunityWithDraftOffer(`دفعة معلقة في الإجراء ${RUN_ID}`);
    expect((await approveOffer(unpaid.offerId)).status).toBe(200);

    const dashboard = await call('GET', `/api/dashboard?repId=${repId}`, { token: adminToken });
    expect(dashboard.status).toBe(200);
    const data = dashboard.body.data as {
      needsAction: Array<{ id: string; status: string }>;
      offerStatusCounts: { rejected: number };
    };
    expect(data.needsAction).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: draft.offerId, status: 'draft' }),
      expect.objectContaining({ id: unpaid.offerId, status: 'approved' }),
    ]));
    expect(data.needsAction).not.toContainEqual(expect.objectContaining({ status: 'rejected' }));
    expect(data.offerStatusCounts.rejected).toBeGreaterThan(0);
  });

  it('عدد الفرص المفتوحة في اللوحة يساوي طول القائمة الافتراضية', async () => {
    await opportunityWithDraftOffer(`عدّاد مفتوح ${RUN_ID}`);
    const sent = await opportunityWithDraftOffer(`عدّاد مُرسل ${RUN_ID}`);
    expect((await sendOffer(sent.offerId)).status).toBe(200);

    const dashboard = await call('GET', '/api/dashboard', { token });
    expect(dashboard.status).toBe(200);
    const counts = (
      dashboard.body.data as {
        opportunityStatusCounts: Record<string, number>;
      }
    ).opportunityStatusCounts;

    const open = await listOpportunities();
    const all = await listOpportunities('?status=all');

    expect(open.length).toBe(counts.opportunity + counts.lead);
    expect(all.length).toBe(
      counts.opportunity + counts.lead + counts.offer_sent + counts.approved + counts.rejected
    );
    expect(counts.offer_sent).toBeGreaterThan(0);
    expect(counts.approved).toBeGreaterThan(0);
  });

  it('رفض عرض ما بيزوّدش عدّاد «مرفوض» ولا بيخفي الفرصة', async () => {
    const before = await opportunityCounts();
    const { opportunityId, offerId } = await opportunityWithDraftOffer(`رفض ${RUN_ID}`);
    expect((await sendOffer(offerId)).status).toBe(200);
    expect((await rejectOffer(offerId)).status).toBe(200);

    const after = await opportunityCounts();
    // الحالة بتتقاس بالنسبة للداتابيز نفسها، مش بافتراض إنها فاضية: صفوف
    // قديمة بحالة rejected على داتابيز حقيقية مش المفروض تفشّل الاختبار.
    expect(after.rejected).toBe(before.rejected);
    expect(after.opportunity + after.lead).toBe(before.opportunity + before.lead + 1);
    expect((await listOpportunities()).map((row) => row.id)).toContain(opportunityId);
  });
});

describe('المتابعة لا تعيد ضبط المهلة', () => {
  it('العدّاد يفضل من وقت الإرسال، والمتابعات ليها عدّادها', async () => {
    const { offerId } = await opportunityWithDraftOffer(`متابعة بلا تصفير ${RUN_ID}`);
    expect((await sendOffer(offerId)).status).toBe(200);

    const before = await call('GET', `/api/offers/${offerId}`, { token });
    const beforeData = before.body.data as { remainingSeconds: number; mandatoryRemaining: number };
    expect(beforeData.mandatoryRemaining).toBe(3);

    const followup = await call('POST', `/api/offers/${offerId}/followups`, {
      token,
      body: { text: 'اتصلت بالعميل، طلب مراجعة السعر', date: registrationDay() },
    });
    expect(followup.status).toBe(201);

    const after = await call('GET', `/api/offers/${offerId}`, { token });
    const afterData = after.body.data as {
      remainingSeconds: number;
      mandatoryRemaining: number;
      sentAt: string;
      deadlineAt: string;
    };

    // المهلة لم تتصفّر: الباقي لسه محسوب من وقت الإرسال.
    expect(afterData.mandatoryRemaining).toBe(2);
    expect(
      Math.abs(Date.parse(afterData.deadlineAt) - (Date.parse(afterData.sentAt) + 72 * 60 * 60 * 1000))
    ).toBeLessThan(1000);
    expect(afterData.remainingSeconds).toBeLessThanOrEqual(beforeData.remainingSeconds);
    expect(afterData.remainingSeconds).toBeGreaterThan(72 * 60 * 60 - 120);
  });
});
