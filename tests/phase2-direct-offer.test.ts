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
 * عرض سعر مباشر (المرحلة الثانية).
 *
 * الشاشة بتستخدم نفس مسارات الطريق العادي بالترتيب: تسجيل الفرصة، تحويلها
 * عميلًا محتملًا، إنشاء العرض، تعليمه مرسلًا. الاختبار بيمشي على نفس التسلسل
 * على التطبيق الحقيقي وبيتأكد إن النتيجة النهائية زي الطريق العادي بالظبط:
 * فرصة واحدة بحالة offer_sent، عميل محتمل واحد، وعرض واحد بحالة sent، من غير
 * أي سجل مكرر.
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
});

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

describe('عرض سعر مباشر بنفس مسارات الطريق العادي', () => {
  it('ينشئ فرصة ثم عميلًا محتملًا ثم عرضًا مرسلًا، مرة واحدة بلا تكرار', async () => {
    const reg = await call('GET', '/api/opportunities/registration-date', { token: repToken });
    const day = (reg.body.data as { date: string }).date;

    const opportunityName = `فرصة مباشرة ${RUN_ID}`;
    const districtName = `حي مباشر ${RUN_ID}`;
    const clientName = `عميل مباشر ${RUN_ID}`;
    const phone = '0551234567';

    // ١) تسجيل الفرصة بالحي المكتوب بالإيد.
    const created = await call('POST', '/api/opportunities', {
      token: repToken,
      body: { name: opportunityName, districtName, visitDate: day, result: 'طلب عرض سعر' },
    });
    expect(created.status).toBe(201);
    const opportunityId = (created.body.data as { id: string }).id;

    // ٢) التحويل إلى عميل محتمل.
    const converted = await call('POST', `/api/opportunities/${opportunityId}/convert`, {
      token: repToken,
      body: { clientName, phone },
    });
    expect(converted.status).toBe(201);
    const leadId = (converted.body.data as { id: string }).id;

    // ٣) إنشاء العرض.
    const offer = await call('POST', '/api/offers', {
      token: repToken,
      body: { leadId, amount: '1500', offerDate: day },
    });
    expect(offer.status).toBe(201);
    const offerId = (offer.body.data as { id: string }).id;

    // ٤) تعليمه مرسلًا.
    const sent = await call('POST', `/api/offers/${offerId}/send`, { token: repToken });
    expect(sent.status).toBe(200);

    // النتيجة النهائية زي الطريق العادي: فرصة واحدة، عميل واحد، عرض واحد.
    const opportunities = await prisma.opportunity.findMany({
      where: { repId, name: opportunityName },
      include: { lead: true, district: true },
    });
    expect(opportunities).toHaveLength(1);
    expect(opportunities[0]).toMatchObject({ status: 'offer_sent', leadId });
    expect(opportunities[0].district.name).toBe(districtName);

    const leads = await prisma.lead.findMany({ where: { repId, clientName } });
    expect(leads).toHaveLength(1);
    expect(leads[0].phone).toBe(phone);

    const offers = await prisma.offer.findMany({ where: { leadId } });
    expect(offers).toHaveLength(1);
    expect(offers[0].status).toBe('sent');
    expect(offers[0].sentAt).not.toBeNull();

    // وبتظهر في قائمة العروض بحالة «مُرسل».
    const list = await call('GET', '/api/offers?status=sent', { token: repToken });
    const rows = (list.body.data as Array<{ id: string; status: string }>).filter(
      (row) => row.id === offerId
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('sent');
  });
});
