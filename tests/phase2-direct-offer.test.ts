import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { config as loadEnv } from 'dotenv';

if (existsSync('.env.test')) {
  loadEnv({ path: '.env.test' });
} else if (existsSync('.env')) {
  loadEnv({ path: '.env' });
}

/**
 * عرض سعر مباشر.
 *
 * العميل والعرض بيتسجلوا في خطوة واحدة عبر /api/offers/direct: من غير فرصة
 * ومن غير حي (الحي اختياري في السجل). الاختبار بيتأكد إن النتيجة عميل واحد
 * وعرض واحد بحالة «مُرسل»، وإن الجوال المكرر لنفس المندوب بيعيد استخدام نفس
 * العميل بدل ما يعمل صف جديد، وإن القراءات اللي بتعرض الحي ما بتكسرش لما
 * يكون null.
 */

const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type PrismaClient = (typeof import('../backend/src/lib/prisma'))['prisma'];

let server: Server;
let baseUrl: string;
let prisma: PrismaClient;
let repToken: string;
let repId: string;
const userIds: string[] = [];
const repIds: string[] = [];

type ApiResponse = { status: number; body: Record<string, unknown> };

async function call(
  method: 'GET' | 'POST',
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

beforeAll(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'phase2-direct-offer.test.ts needs a database. Set DATABASE_URL (see .env.test.example) and run `npm run db:push` against it first.'
    );
  }

  const { app } = await import('../backend/src/index');
  const { signToken } = await import('../backend/src/lib/jwt');
  const prismaModule = await import('../backend/src/lib/prisma');
  prisma = prismaModule.prisma;

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const user = await prisma.user.create({
    data: {
      name: `Phase2 rep ${RUN_ID}`,
      phone: `+2011000${RUN_ID}`.slice(0, 20),
      role: 'rep',
      username: `phase2-rep-${RUN_ID}`,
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
  repToken = signToken({ userId: user.id, role: 'rep', repId: rep.id, name: user.name });
}, 60_000);

afterAll(async () => {
  if (prisma) {
    const offers = await prisma.offer.findMany({
      where: { lead: { repId: { in: repIds } } },
      select: { id: true },
    });
    await prisma.payment.deleteMany({ where: { offerId: { in: offers.map((o) => o.id) } } });
    await prisma.followup.deleteMany({ where: { offerId: { in: offers.map((o) => o.id) } } });
    await prisma.offer.deleteMany({ where: { lead: { repId: { in: repIds } } } });
    await prisma.lead.deleteMany({ where: { repId: { in: repIds } } });
    await prisma.opportunity.deleteMany({ where: { repId: { in: repIds } } });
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

describe('عرض سعر مباشر: عميل وعرض في خطوة واحدة', () => {
  const clientName = `عميل مباشر ${RUN_ID}`;
  const phone = '0551234567';
  let offerId = '';
  let leadId = '';

  it('يسجّل عميلًا وعرضًا مرسلًا من غير فرصة ولا حي', async () => {
    const created = await call('POST', '/api/offers/direct', {
      token: repToken,
      body: { clientName, phone, amount: 1500 },
    });
    expect(created.status).toBe(201);
    const data = created.body.data as { offerId: string; leadId: string; reusedLead: boolean };
    offerId = data.offerId;
    leadId = data.leadId;
    expect(data.reusedLead).toBe(false);

    const lead = await prisma.lead.findUnique({ where: { id: leadId } });
    expect(lead).toMatchObject({ clientName, phone, repId, districtId: null });

    const offer = await prisma.offer.findUnique({ where: { id: offerId } });
    expect(offer?.status).toBe('sent');
    expect(offer?.sentAt).not.toBeNull();
    expect(Number(offer?.amount)).toBe(1500);

    // مفيش فرصة اتسجلت للعميل ده.
    const opportunities = await prisma.opportunity.findMany({ where: { leadId } });
    expect(opportunities).toHaveLength(0);

    // وبيظهر في قائمة العروض بحالة «مُرسل».
    const list = await call('GET', '/api/offers?status=sent', { token: repToken });
    const rows = (list.body.data as Array<{ id: string; status: string }>).filter(
      (row) => row.id === offerId
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('sent');
  });

  it('يعيد استخدام العميل الموجود لنفس المندوب بنفس الجوال', async () => {
    const again = await call('POST', '/api/offers/direct', {
      token: repToken,
      body: { clientName: 'اسم مختلف', phone: '0551234567', amount: 700 },
    });
    expect(again.status).toBe(201);
    const data = again.body.data as { leadId: string; reusedLead: boolean };
    expect(data.reusedLead).toBe(true);
    expect(data.leadId).toBe(leadId);

    const offers = await prisma.offer.findMany({ where: { leadId } });
    expect(offers).toHaveLength(2);
    // العميل ما اتكررش: صف واحد بالجوال ده للمندوب.
    const leads = await prisma.lead.findMany({ where: { repId, phone } });
    expect(leads).toHaveLength(1);
  });

  it('يرفض جوالًا غير سعودي أو مبلغًا غير صالح', async () => {
    const badPhone = await call('POST', '/api/offers/direct', {
      token: repToken,
      body: { clientName: 'عميل', phone: '12345', amount: 100 },
    });
    expect(badPhone.status).toBe(400);

    const badAmount = await call('POST', '/api/offers/direct', {
      token: repToken,
      body: { clientName: 'عميل', phone: '0559999999', amount: 0 },
    });
    expect(badAmount.status).toBe(400);

    const noName = await call('POST', '/api/offers/direct', {
      token: repToken,
      body: { clientName: '   ', phone: '0559999999', amount: 100 },
    });
    expect(noName.status).toBe(400);
  });

  it('القراءات اللي بتعرض الحي ما بتكسرش مع عميل من غير حي', async () => {
    const detail = await call('GET', `/api/offers/${offerId}`, { token: repToken });
    expect(detail.status).toBe(200);
    const body = detail.body.data as { lead: { district: unknown; districtId: string | null } };
    expect(body.lead.districtId).toBeNull();
    expect(body.lead.district).toBeNull();

    const search = await call(
      'GET',
      `/api/search?q=${encodeURIComponent(clientName)}`,
      { token: repToken }
    );
    expect(search.status).toBe(200);
    const groups = (search.body.data as { groups: Array<{ type: string; results: Array<{ description: string }> }> }).groups;
    const customer = groups.find((group) => group.type === 'customer');
    expect(customer?.results[0]?.description).toContain('بدون حي');
  });

  it('يقبل عرضًا مباشرًا من غير جوال العميل', async () => {
    const emptyPhone = await call('POST', '/api/offers/direct', {
      token: repToken,
      body: { clientName: `عميل بدون جوال ${RUN_ID}`, phone: '', amount: 900 },
    });
    expect(emptyPhone.status).toBe(201);
    const emptyData = emptyPhone.body.data as { leadId: string; offerId: string };
    const emptyLead = await prisma.lead.findUnique({ where: { id: emptyData.leadId } });
    expect(emptyLead?.phone).toBe('');
    const emptyOffer = await prisma.offer.findUnique({ where: { id: emptyData.offerId } });
    expect(emptyOffer?.status).toBe('sent');

    // من غير خانة الجوال خالص برضه بيتقبل.
    const missingPhone = await call('POST', '/api/offers/direct', {
      token: repToken,
      body: { clientName: `عميل من غير خانة ${RUN_ID}`, amount: 950 },
    });
    expect(missingPhone.status).toBe(201);
    const missingData = missingPhone.body.data as { leadId: string; reusedLead: boolean };
    expect(missingData.reusedLead).toBe(false);
    const missingLead = await prisma.lead.findUnique({ where: { id: missingData.leadId } });
    expect(missingLead?.phone).toBe('');

    // عميلان من غير جوال ما بيتعاملوش كأنهم نفس العميل.
    expect(missingData.leadId).not.toBe(emptyData.leadId);

    // والجوال الغلط لسه مرفوض.
    const stillBad = await call('POST', '/api/offers/direct', {
      token: repToken,
      body: { clientName: 'عميل', phone: '05', amount: 100 },
    });
    expect(stillBad.status).toBe(400);
  });
});
