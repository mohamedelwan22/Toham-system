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
 * تاريخ العميل + خروج العرض المرفوض من «عروض السعر».
 *
 * القرار اللي الاختبارات دي بتحرسه: العرض المرفوض ما يظهرش تاني في جدول
 * «عروض السعر» بتاع المندوب (ولا لما يطلب حالته صريحة)، والفرصة تفضل ظاهرة
 * في «الفرص» بجوال العميل عشان ما تبانش عميل جديد. والأدمن بيفضل شايف كل حاجة.
 * وتاريخ العميل بيتجمع برقم الجوال: فرص، عروض، ومشاريع.
 */

const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type PrismaClient = (typeof import('../backend/src/lib/prisma'))['prisma'];
type VisitDate = typeof import('../backend/src/lib/visitDate');

let server: Server;
let baseUrl: string;
let prisma: PrismaClient;
let visit: VisitDate;
let token: string;
let otherToken: string;
let adminToken: string;
let repId: string;
let repName: string;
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

// رقم سعودي صحيح وفريد لكل تشغيل، عشان ما يتلخبطش مع بيانات تشغيل تاني.
let phoneSeed = Number(String(Date.now()).slice(-6));
const nextPhone = () => `05${String(++phoneSeed).padStart(8, '0')}`;

type OfferRow = {
  id: string;
  status: string;
  hidden: boolean;
  customerRejectedBefore?: boolean;
  lead: { phone: string; clientName: string };
};
type OpportunityRow = {
  id: string;
  status: string;
  customerRejectedBefore?: boolean;
  lead: { phone: string; clientName: string } | null;
};

const listOffers = async (query = '', access = token): Promise<OfferRow[]> => {
  const res = await call('GET', `/api/offers${query}`, { token: access });
  expect(res.status).toBe(200);
  return res.body.data as OfferRow[];
};

const listOpportunities = async (query = '', access = token): Promise<OpportunityRow[]> => {
  const res = await call('GET', `/api/opportunities${query}`, { token: access });
  expect(res.status).toBe(200);
  return (res.body.data as { rows: OpportunityRow[] }).rows;
};

async function createOpportunity(name: string, access = token): Promise<string> {
  const created = await call('POST', '/api/opportunities', {
    token: access,
    body: { name, districtId, visitDate: registrationDay(), result: 'العميل طلب سعرًا' },
  });
  expect(created.status).toBe(201);
  return (created.body.data as { id: string }).id;
}

async function convert(opportunityId: string, clientName: string, phone: string): Promise<string> {
  const converted = await call('POST', `/api/opportunities/${opportunityId}/convert`, {
    token,
    body: { clientName, phone },
  });
  expect([200, 201]).toContain(converted.status);
  return (converted.body.data as { id: string }).id;
}

async function draftOffer(leadId: string, amount = 5000): Promise<string> {
  const offer = await call('POST', '/api/offers', {
    token,
    body: { leadId, amount, offerDate: registrationDay() },
  });
  expect(offer.status).toBe(201);
  return (offer.body.data as { id: string }).id;
}

const sendOffer = (offerId: string) => call('POST', `/api/offers/${offerId}/send`, { token });

const rejectOffer = (offerId: string) =>
  call('POST', `/api/offers/${offerId}/reject`, {
    token,
    body: { reason: 'الميزانية أقل من قيمة العرض', rejectionCategory: 'price_over_budget' },
  });

const approveOffer = (offerId: string) =>
  call('POST', `/api/offers/${offerId}/approve`, {
    token,
    body: { approvedAmount: 4200, installmentsCount: 3 },
  });

type History = {
  found: boolean;
  matchedBy: string;
  rejectedBefore: boolean;
  customer: { name: string | null; phone: string | null };
  opportunities: Array<{ id: string; status: string; name: string }>;
  offers: Array<{
    id: string;
    status: string;
    rejectionReason: string | null;
    rejectionCategory: string | null;
    repName: string | null;
    approved: boolean;
  }>;
  projects: Array<{ offerId: string; approvedAmount: string; installmentsCount: number }>;
};

const history = async (query: string, access = token): Promise<History> => {
  const res = await call('GET', `/api/customers/history${query}`, { token: access });
  expect(res.status).toBe(200);
  return res.body.data as History;
};

beforeAll(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'customer-history.test.ts needs a database. Set DATABASE_URL (see .env.test.example) and run `npm run db:push` against it first.'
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

  const makeRep = async (label: string) => {
    const user = await prisma.user.create({
      data: {
        name: `Test ${label} ${RUN_ID}`,
        phone: nextPhone(),
        role: 'rep',
        username: `${label}-${RUN_ID}`,
        passwordHash: 'not-used-tokens-are-signed-directly',
        status: 'active',
      },
    });
    userIds.push(user.id);
    const rep = await prisma.rep.create({
      data: { userId: user.id, name: user.name, phone: user.phone, status: 'active' },
    });
    repIds.push(rep.id);
    return { user, rep };
  };

  const main = await makeRep('customer-history');
  const other = await makeRep('customer-history-other');
  repId = main.rep.id;
  repName = main.rep.name;

  token = signToken({
    userId: main.user.id,
    role: 'rep',
    repId: main.rep.id,
    name: main.user.name,
  });
  otherToken = signToken({
    userId: other.user.id,
    role: 'rep',
    repId: other.rep.id,
    name: other.user.name,
  });
  const admin = await prisma.user.create({
    data: {
      name: `Admin ${RUN_ID}`,
      phone: nextPhone(),
      role: 'admin',
      username: `customer-history-admin-${RUN_ID}`,
      passwordHash: 'not-used-tokens-are-signed-directly',
      status: 'active',
    },
  });
  userIds.push(admin.id);
  adminToken = signToken({ userId: admin.id, role: 'admin', repId: null, name: admin.name });
  const district = await prisma.district.create({
    data: {
      name: `حي الهيستوري ${RUN_ID}`,
      city: 'الرياض',
      targetDate: new Date(`${registrationDay()}T00:00:00.000Z`),
      repId: main.rep.id,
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
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('العرض المرفوض خارج «عروض السعر»', () => {
  it('ما يظهرش في قائمة المندوب بأي طلب، ويفضل ظاهرًا للأدمن', async () => {
    const phone = nextPhone();
    const opportunityId = await createOpportunity(`رفض خارج القائمة ${RUN_ID}`);
    const leadId = await convert(opportunityId, `عميل رفض ${RUN_ID}`, phone);
    const offerId = await draftOffer(leadId);
    expect((await sendOffer(offerId)).status).toBe(200);
    expect((await rejectOffer(offerId)).status).toBe(200);

    for (const query of ['', '?status=all', '?status=rejected', '?hidden=all']) {
      const repList = await listOffers(query);
      expect(repList.map((row) => row.id)).not.toContain(offerId);
    }

    for (const query of ['', '?status=rejected']) {
      const adminList = await listOffers(query, adminToken);
      expect(adminList).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: offerId, status: 'rejected' })])
      );
    }

    // سجل الرفض ما اتمحاش: صفحة العرض نفسها لسه بتعرض السبب والتصنيف.
    const detail = await call('GET', `/api/offers/${offerId}`, { token });
    expect(detail.body.data).toMatchObject({
      status: 'rejected',
      rejectionReason: 'الميزانية أقل من قيمة العرض',
    });
  });

  it('الفرصة تفضل في «الفرص» بجوال العميل وبادج «رفض قبل كده»', async () => {
    const phone = nextPhone();
    const opportunityId = await createOpportunity(`فرصة بعد الرفض ${RUN_ID}`);
    const leadId = await convert(opportunityId, `عميل فرصة ${RUN_ID}`, phone);
    const offerId = await draftOffer(leadId);
    expect((await sendOffer(offerId)).status).toBe(200);
    expect((await rejectOffer(offerId)).status).toBe(200);

    const rows = await listOpportunities();
    const row = rows.find((item) => item.id === opportunityId);
    expect(row?.status).toBe('opportunity');
    expect(row?.lead?.phone).toBe(phone);
    expect(row?.customerRejectedBefore).toBe(true);

    // وعرض جديد لنفس العميل بيرفع البادج في «عروض السعر» كمان.
    await convert(opportunityId, `عميل فرصة ${RUN_ID}`, phone);
    const second = await draftOffer(leadId, 4300);
    const offers = await listOffers();
    const offerRow = offers.find((item) => item.id === second);
    expect(offerRow?.customerRejectedBefore).toBe(true);
  });
});

describe('تاريخ العميل برقم الجوال', () => {
  it('يجمع الفرص والعروض والمشاريع، ويحكي سبب الرفض', async () => {
    const phone = nextPhone();
    const clientName = `عميل هيستوري ${RUN_ID}`;
    const opportunityId = await createOpportunity(`فرصة هيستوري ${RUN_ID}`);
    const leadId = await convert(opportunityId, clientName, phone);

    const rejectedId = await draftOffer(leadId, 5000);
    expect((await sendOffer(rejectedId)).status).toBe(200);
    expect((await rejectOffer(rejectedId)).status).toBe(200);

    // عرض تاني لنفس العميل بعد إعادة التحويل، وده اللي بيتعمد ويبقى مشروعًا.
    await convert(opportunityId, clientName, phone);
    const approvedId = await draftOffer(leadId, 4200);
    expect((await sendOffer(approvedId)).status).toBe(200);
    expect((await approveOffer(approvedId)).status).toBe(200);

    const data = await history(`?phone=${encodeURIComponent(phone)}`);
    expect(data.found).toBe(true);
    expect(data.matchedBy).toBe('phone');
    expect(data.rejectedBefore).toBe(true);
    expect(data.customer.phone).toBe(phone);

    expect(data.opportunities.map((item) => item.id)).toContain(opportunityId);

    const rejected = data.offers.find((offer) => offer.id === rejectedId);
    expect(rejected).toMatchObject({
      status: 'rejected',
      rejectionReason: 'الميزانية أقل من قيمة العرض',
      rejectionCategory: 'price_over_budget',
      repName,
    });
    expect(data.offers.find((offer) => offer.id === approvedId)).toMatchObject({
      status: 'approved',
      approved: true,
    });

    expect(data.projects).toHaveLength(1);
    expect(data.projects[0]).toMatchObject({
      offerId: approvedId,
      installmentsCount: 3,
    });
    expect(Number(data.projects[0].approvedAmount)).toBe(4200);
  });

  it('بيرجع «مفيش تاريخ سابق» لرقم مش متسجل', async () => {
    const data = await history(`?phone=${nextPhone()}`);
    expect(data.found).toBe(false);
    expect(data.opportunities).toEqual([]);
    expect(data.offers).toEqual([]);
    expect(data.projects).toEqual([]);
  });

  it('الاسم تلميح ثانوي لما الجوال مش مبعوت', async () => {
    const phone = nextPhone();
    const clientName = `عميل بالاسم ${RUN_ID}`;
    const opportunityId = await createOpportunity(`فرصة بالاسم ${RUN_ID}`);
    const leadId = await convert(opportunityId, clientName, phone);
    await draftOffer(leadId);

    const data = await history(`?name=${encodeURIComponent(clientName)}`);
    expect(data.found).toBe(true);
    expect(data.matchedBy).toBe('name');
    expect(data.offers).toHaveLength(1);
  });

  it('مندوب تاني ما يشوفش تاريخ عميل مش بتاعه', async () => {
    const phone = nextPhone();
    const opportunityId = await createOpportunity(`فرصة العزل ${RUN_ID}`);
    const leadId = await convert(opportunityId, `عميل العزل ${RUN_ID}`, phone);
    await draftOffer(leadId);

    const data = await history(`?phone=${encodeURIComponent(phone)}`, otherToken);
    expect(data.found).toBe(false);
    expect(data.offers).toEqual([]);
  });

  it('البحث بالاسم ما يوصّلش مندوبًا لتاريخ عميل مندوب تاني', async () => {
    // الجوال هو المفتاح، والاسم بديل لما الجوال مش مبعوت — والبديل ده لازم
    // يفضل جوّه نطاق صاحب الجلسة زي الجوال بالظبط.
    const phone = nextPhone();
    const clientName = `عميل اسم العزل ${RUN_ID}`;
    const opportunityId = await createOpportunity(`فرصة اسم العزل ${RUN_ID}`);
    const leadId = await convert(opportunityId, clientName, phone);
    await draftOffer(leadId);

    const stranger = await history(`?name=${encodeURIComponent(clientName)}`, otherToken);
    expect(stranger.found).toBe(false);
    expect(stranger.opportunities).toEqual([]);
    expect(stranger.offers).toEqual([]);

    // وصاحب العميل نفسه بيلاقيه بالاسم.
    const owner = await history(`?name=${encodeURIComponent(clientName)}`);
    expect(owner.found).toBe(true);
    expect(owner.matchedBy).toBe('name');
    expect(owner.offers).toHaveLength(1);
  });

  it('من غير جوال ولا اسم بيرفض الطلب', async () => {
    const res = await call('GET', '/api/customers/history', { token });
    expect(res.status).toBe(400);
  });
});
