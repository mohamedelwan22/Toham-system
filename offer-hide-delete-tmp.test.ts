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
 * إخفاء العرض وحذفه.
 *
 * الإخفاء زي الفرص بالظبط: العرض يخرج من القائمة الافتراضية ومن عدّادات اللوحة
 * ويفضل موجودًا بمتابعاته. الحذف يمحو العرض ومتابعاته، ويرجّع الفرصة إلى قائمة
 * الفرص فقط لما ما يبقاش لها عرض تاني. وعرض عليه دفعة محصّلة واحدة لا يُحذف.
 */

const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type PrismaClient = (typeof import('../backend/src/lib/prisma'))['prisma'];
type VisitDate = typeof import('../backend/src/lib/visitDate');

let server: Server;
let baseUrl: string;
let prisma: PrismaClient;
let visit: VisitDate;
let token: string;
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

type OfferRow = { id: string; offerNo: string; status: string; hidden: boolean };
type OpportunityRow = { id: string; name: string; status: string; hidden: boolean };

const listOffers = async (query = ''): Promise<OfferRow[]> => {
  const res = await call('GET', `/api/offers${query}`, { token });
  expect(res.status).toBe(200);
  return res.body.data as OfferRow[];
};

const listOpportunities = async (query = ''): Promise<OpportunityRow[]> => {
  const res = await call('GET', `/api/opportunities${query}`, { token });
  expect(res.status).toBe(200);
  return (res.body.data as { rows: OpportunityRow[] }).rows;
};

/** فرصة محوّلة إلى عميل محتمل، ومعها عرض مسودة. */
async function opportunityWithDraftOffer(name: string) {
  const created = await call('POST', '/api/opportunities', {
    token,
    body: { name, districtId, visitDate: registrationDay(), result: 'العميل طلب سعرًا' },
  });
  expect(created.status).toBe(201);
  const opportunityId = (created.body.data as { id: string }).id;

  const converted = await call('POST', `/api/opportunities/${opportunityId}/convert`, {
    token,
    body: { clientName: `عميل ${name}`, phone: '0512345678' },
  });
  expect(converted.status).toBe(201);
  const leadId = (converted.body.data as { id: string }).id;

  const offerId = await draftOffer(leadId);
  return { opportunityId, leadId, offerId };
}

async function draftOffer(leadId: string): Promise<string> {
  const offer = await call('POST', '/api/offers', {
    token,
    body: { leadId, amount: 5000, offerDate: registrationDay() },
  });
  expect(offer.status).toBe(201);
  return (offer.body.data as { id: string }).id;
}

const sendOffer = (offerId: string) => call('POST', `/api/offers/${offerId}/send`, { token });

const addFollowup = (offerId: string) =>
  call('POST', `/api/offers/${offerId}/followups`, {
    token,
    body: { text: 'كلّمت العميل ووعدني بالرد', date: registrationDay() },
  });

const approveOffer = (offerId: string) =>
  call('POST', `/api/offers/${offerId}/approve`, {
    token,
    body: { approvedAmount: 5000, installmentsCount: 3 },
  });

const addPayment = (offerId: string) =>
  call('POST', `/api/offers/${offerId}/payments`, {
    token,
    body: { amount: 1000, date: registrationDay(), method: 'تحويل بنكي' },
  });

const hideOffer = (offerId: string) => call('PATCH', `/api/offers/${offerId}/hide`, { token });

const deleteOffer = (offerId: string) => call('DELETE', `/api/offers/${offerId}`, { token });

const dashboard = async () => {
  const now = new Date();
  const res = await call(
    'GET',
    `/api/dashboard?year=${now.getFullYear()}&month=${now.getMonth() + 1}`,
    { token }
  );
  expect(res.status).toBe(200);
  return res.body.data as {
    pendingOffers: number;
    offerStatusCounts: { draft: number; pending: number; approved: number; rejected: number };
  };
};

beforeAll(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'offer-hide-delete.test.ts needs a database. Set DATABASE_URL (see .env.test.example) and run `npm run db:push` against it first.'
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
      name: `Test offer hide ${RUN_ID}`,
      phone: `+2010001${RUN_ID}`.slice(0, 20),
      role: 'rep',
      username: `offer-hide-${RUN_ID}`,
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

  const district = await prisma.district.create({
    data: {
      name: `حي الإخفاء ${RUN_ID}`,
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

describe('إخفاء العرض وإظهاره', () => {
  it('يخفي العرض من القائمة الافتراضية ويعرضه في قائمة المخفي وحده', async () => {
    const { offerId } = await opportunityWithDraftOffer(`إخفاء ${RUN_ID}`);

    const before = await listOffers();
    expect(before.map((row) => row.id)).toContain(offerId);

    const hidden = await hideOffer(offerId);
    expect(hidden.status).toBe(200);
    expect((hidden.body.data as OfferRow).hidden).toBe(true);

    // القائمة الافتراضية لا تعرضه.
    const after = await listOffers();
    expect(after.map((row) => row.id)).not.toContain(offerId);

    // وقائمة المخفي تعرضه.
    const hiddenList = await listOffers('?hidden=true');
    const row = hiddenList.find((item) => item.id === offerId);
    expect(row?.hidden).toBe(true);

    // والإظهار يرجّعه للقائمة الافتراضية.
    const shown = await hideOffer(offerId);
    expect((shown.body.data as OfferRow).hidden).toBe(false);
    const back = await listOffers();
    expect(back.map((item) => item.id)).toContain(offerId);
    expect((await listOffers('?hidden=true')).map((item) => item.id)).not.toContain(offerId);
  });

  it('يخرج العرض المخفي من عدّادات اللوحة', async () => {
    const { offerId } = await opportunityWithDraftOffer(`لوحة ${RUN_ID}`);
    expect((await sendOffer(offerId)).status).toBe(200);

    const before = await dashboard();
    const pendingBefore = before.offerStatusCounts.pending;

    expect((await hideOffer(offerId)).status).toBe(200);

    const after = await dashboard();
    expect(after.pendingOffers).toBe(before.pendingOffers - 1);
    expect(after.offerStatusCounts.pending).toBe(pendingBefore - 1);
  });
});

describe('حذف العرض', () => {
  it('يحذف العرض مع متابعاته ويرجّع الفرصة إلى قائمة الفرص', async () => {
    const { opportunityId, offerId } = await opportunityWithDraftOffer(`حذف ${RUN_ID}`);
    expect((await sendOffer(offerId)).status).toBe(200);
    expect((await addFollowup(offerId)).status).toBe(201);

    // بعد الإرسال: الفرصة خرجت من القائمة الافتراضية.
    expect((await listOpportunities()).map((row) => row.id)).not.toContain(opportunityId);

    const deleted = await deleteOffer(offerId);
    expect(deleted.status).toBe(200);
    expect((deleted.body.data as { opportunityReturned: boolean }).opportunityReturned).toBe(true);

    // العرض ومتابعاته اختفوا.
    expect((await listOffers('?hidden=all')).map((row) => row.id)).not.toContain(offerId);
    expect(await prisma.followup.count({ where: { offerId } })).toBe(0);

    // والفرصة رجعت عميلًا محتملًا في القائمة الافتراضية.
    const stored = await prisma.opportunity.findUnique({ where: { id: opportunityId } });
    expect(stored?.status).toBe('lead');
    const rows = await listOpportunities();
    expect(rows.map((row) => row.id)).toContain(opportunityId);
  });

  it('يرفض حذف عرض عليه دفعات محصّلة ويسيبه موجود', async () => {
    const { offerId } = await opportunityWithDraftOffer(`دفعات ${RUN_ID}`);
    expect((await approveOffer(offerId)).status).toBe(200);
    expect((await addPayment(offerId)).status).toBe(201);

    const refused = await deleteOffer(offerId);
    expect(refused.status).toBe(409);
    expect(String(refused.body.error)).toContain('دفعات');

    // العرض لسه موجود بدفعاته.
    const still = await call('GET', `/api/offers/${offerId}`, { token });
    expect(still.status).toBe(200);
    expect(await prisma.payment.count({ where: { offerId } })).toBe(1);
  });

  it('يسيب الفرصة زي ما هي لما يبقى لها عرض تاني', async () => {
    const { opportunityId, leadId, offerId } = await opportunityWithDraftOffer(`عرضين ${RUN_ID}`);
    const secondOfferId = await draftOffer(leadId);
    expect((await sendOffer(offerId)).status).toBe(200);
    expect((await sendOffer(secondOfferId)).status).toBe(200);

    const deleted = await deleteOffer(offerId);
    expect(deleted.status).toBe(200);
    expect((deleted.body.data as { opportunityReturned: boolean }).opportunityReturned).toBe(false);

    const stored = await prisma.opportunity.findUnique({ where: { id: opportunityId } });
    expect(stored?.status).toBe('offer_sent');
    expect(await prisma.offer.count({ where: { leadId } })).toBe(1);

    // وحذف العرض الأخير يرجّعها.
    const last = await deleteOffer(secondOfferId);
    expect(last.status).toBe(200);
    expect((last.body.data as { opportunityReturned: boolean }).opportunityReturned).toBe(true);
    expect((await prisma.opportunity.findUnique({ where: { id: opportunityId } }))?.status).toBe(
      'lead'
    );
  });
});
