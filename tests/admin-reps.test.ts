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
 * FR-28 / S11 — الأدمن ينشئ حساب مندوب.
 *
 * الحساب يُنشأ بكلمة مرور مشفّرة لا تُعاد ولا تُسجَّل، ويأخذ معه أحياءه
 * ومستهدف شهره في معاملة واحدة. ولا يستطيع المندوب إنشاء حساب ولا قراءة قائمة
 * المناديب: الدور يُفحص في الخادم لا في الواجهة.
 */

const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type PrismaClient = (typeof import('../backend/src/lib/prisma'))['prisma'];

let server: Server;
let baseUrl: string;
let prisma: PrismaClient;
let visit: typeof import('../backend/src/lib/visitDate');
let adminToken: string;
let repToken: string;
let adminUserId: string;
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

type CreatedRep = { id: string; userId: string; name: string; username: string; status: string };

const newRepBody = (suffix: string) => ({
  name: `مندوب ${suffix}`,
  phone: '0551234567',
  username: `rep-${suffix}-${RUN_ID}`,
  password: 'Rep@12345',
  city: 'الرياض',
  districts: ['العليا', 'الملز'],
  targetAmount: 250000,
});

beforeAll(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'admin-reps.test.ts needs a database. Set DATABASE_URL (see .env.test.example) and run `npm run db:push` against it first.'
    );
  }

  const { app } = await import('../backend/src/index');
  const { signToken } = await import('../backend/src/lib/jwt');
  const prismaModule = await import('../backend/src/lib/prisma');
  prisma = prismaModule.prisma;
  visit = await import('../backend/src/lib/visitDate');

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const admin = await prisma.user.create({
    data: {
      name: `Admin ${RUN_ID}`,
      phone: '0500000009',
      role: 'admin',
      username: `admin-${RUN_ID}`,
      passwordHash: 'not-used-tokens-are-signed-directly',
      status: 'active',
    },
  });
  adminUserId = admin.id;
  userIds.push(admin.id);
  adminToken = signToken({ userId: admin.id, role: 'admin', repId: null, name: admin.name });

  const repUser = await prisma.user.create({
    data: {
      name: `Rep ${RUN_ID}`,
      phone: '0500000010',
      role: 'rep',
      username: `plain-rep-${RUN_ID}`,
      passwordHash: 'not-used-tokens-are-signed-directly',
      status: 'active',
    },
  });
  userIds.push(repUser.id);
  const rep = await prisma.rep.create({
    data: { userId: repUser.id, name: repUser.name, phone: repUser.phone, status: 'active' },
  });
  repIds.push(rep.id);
  repToken = signToken({ userId: repUser.id, role: 'rep', repId: rep.id, name: repUser.name });
});

afterAll(async () => {
  if (!prisma) return;
  // الحذف بترتيب التبعية: الأبناء قبل الآباء، وإلا رفضت القاعدة الحذف.
  const offerScope = { offer: { lead: { repId: { in: repIds } } } };
  await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.note.deleteMany({ where: { createdBy: { in: userIds } } });
  await prisma.payment.deleteMany({ where: offerScope });
  await prisma.approval.deleteMany({ where: offerScope });
  await prisma.followup.deleteMany({ where: offerScope });
  await prisma.offer.deleteMany({ where: { lead: { repId: { in: repIds } } } });
  await prisma.opportunity.deleteMany({ where: { repId: { in: repIds } } });
  await prisma.lead.deleteMany({ where: { repId: { in: repIds } } });
  await prisma.target.deleteMany({ where: { representativeId: { in: repIds } } });
  await prisma.districtReminder.deleteMany({ where: { district: { repId: { in: repIds } } } });
  await prisma.district.deleteMany({ where: { repId: { in: repIds } } });
  await prisma.rep.deleteMany({ where: { id: { in: repIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('Phase 12 — الأدمن ينشئ حساب مندوب', () => {
  it('ينشئ الحساب بكلمة مرور مشفّرة وأحياء ومستهدف، ولا يعيد كلمة المرور', async () => {
    const body = newRepBody('one');
    const res = await call('POST', '/api/reps', { token: adminToken, body });
    expect(res.status).toBe(201);

    const created = res.body.data as CreatedRep;
    userIds.push(created.userId);
    repIds.push(created.id);

    // كلمة المرور لا تعود في أي حقل من الاستجابة.
    expect(JSON.stringify(res.body)).not.toContain('Rep@12345');
    expect(JSON.stringify(res.body).toLowerCase()).not.toContain('passwordhash');

    const stored = await prisma.user.findUnique({ where: { id: created.userId } });
    expect(stored?.role).toBe('rep');
    expect(stored?.status).toBe('active');
    expect(stored?.username).toBe(body.username.toLowerCase());
    expect(stored?.passwordHash).not.toBe(body.password);
    expect(stored?.passwordHash.startsWith('$2')).toBe(true);

    const bcrypt = await import('bcryptjs');
    expect(await bcrypt.compare(body.password, stored!.passwordHash)).toBe(true);

    // الأحياء أُسندت له وحده.
    const districts = await prisma.district.findMany({ where: { repId: created.id } });
    expect(districts.map((district) => district.name).sort()).toEqual(
      ['العليا', 'الملز'].sort()
    );
    expect(districts.every((district) => district.city === 'الرياض')).toBe(true);

    // المستهدف على شهر اليوم.
    const now = new Date();
    const target = await prisma.target.findFirst({ where: { representativeId: created.id } });
    expect(Number(target?.targetAmount)).toBe(250000);
    expect(target?.year).toBe(now.getFullYear());
    expect(target?.month).toBe(now.getMonth() + 1);

    // ويظهر في قائمة المناديب بحالته النشطة.
    const list = await call('GET', '/api/reps', { token: adminToken });
    expect(list.status).toBe(200);
    const rows = (list.body.data as { reps: Array<{ id: string; status: string; districts: number }> })
      .reps;
    const row = rows.find((item) => item.id === created.id);
    expect(row?.status).toBe('active');
    expect(row?.districts).toBe(2);
  });

  it('يسجّل إنشاء الحساب في سجل التعديل', async () => {
    const body = newRepBody('audit');
    const res = await call('POST', '/api/reps', { token: adminToken, body });
    expect(res.status).toBe(201);
    const created = res.body.data as CreatedRep;
    userIds.push(created.userId);
    repIds.push(created.id);

    const log = await prisma.auditLog.findFirst({
      where: { entity: 'user', entityId: created.userId, action: 'create' },
    });
    expect(log).not.toBeNull();
    expect(log?.userId).toBe(adminUserId);
    expect(String(log?.newValue)).toContain(body.username.toLowerCase());
  });

  it('يرفض اسم دخول مستخدمًا من قبل', async () => {
    const body = newRepBody('dup');
    const first = await call('POST', '/api/reps', { token: adminToken, body });
    expect(first.status).toBe(201);
    const created = first.body.data as CreatedRep;
    userIds.push(created.userId);
    repIds.push(created.id);

    const second = await call('POST', '/api/reps', { token: adminToken, body });
    expect(second.status).toBe(409);
    expect(String(second.body.error)).toContain('اسم الدخول');
  });

  it('يرفض رقم جوال غير سعودي ويرد على الحقل نفسه', async () => {
    const res = await call('POST', '/api/reps', {
      token: adminToken,
      body: { ...newRepBody('phone'), phone: '0123456789' },
    });
    expect(res.status).toBe(400);
    expect(res.body.field).toBe('phone');
    expect(await prisma.user.count({ where: { username: `rep-phone-${RUN_ID}` } })).toBe(0);
  });

  it('يرفض كلمة مرور أقصر من ٨ أحرف', async () => {
    const res = await call('POST', '/api/reps', {
      token: adminToken,
      body: { ...newRepBody('short'), password: '1234567' },
    });
    expect(res.status).toBe(400);
    expect(String(res.body.error)).toContain('٨');
  });

  it('لا يسمح للمندوب بإنشاء حساب ولا بقراءة قائمة المناديب', async () => {
    const create = await call('POST', '/api/reps', {
      token: repToken,
      body: newRepBody('self'),
    });
    expect(create.status).toBe(403);

    const list = await call('GET', '/api/reps', { token: repToken });
    expect(list.status).toBe(403);

    // ولا حساب بدون دخول أصلًا.
    const anonymous = await call('POST', '/api/reps', { body: newRepBody('anon') });
    expect(anonymous.status).toBe(401);
  });

  it('المندوب الجديد يدخل بحسابه ويرى بياناته وحدها', async () => {
    const body = newRepBody('login');
    const created = await call('POST', '/api/reps', { token: adminToken, body });
    expect(created.status).toBe(201);
    const rep = created.body.data as CreatedRep;
    userIds.push(rep.userId);
    repIds.push(rep.id);

    const login = await call('POST', '/api/auth/login', {
      body: { username: body.username, password: body.password },
    });
    expect(login.status).toBe(200);
    const session = login.body.data as { token: string; user: { repId: string; role: string } };
    expect(session.user.role).toBe('rep');
    expect(session.user.repId).toBe(rep.id);

    // الأحياء التي يراها هي أحياؤه هو، لا أحياء غيره.
    const districts = await call('GET', '/api/districts', { token: session.token });
    expect(districts.status).toBe(200);
    const names = (districts.body.data as Array<{ name: string; repId: string }>).map(
      (district) => district.name
    );
    expect(names.sort()).toEqual(['العليا', 'الملز'].sort());

    // ولا فرصة لغيره تظهر له.
    const opportunities = await call('GET', '/api/opportunities', { token: session.token });
    expect(opportunities.status).toBe(200);
    const rows = (opportunities.body.data as { rows: Array<{ id: string }> }).rows;
    expect(rows).toHaveLength(0);
  });
});

describe('Phase 13 — الأدمن يوقف حساب مندوب ويعيده', () => {
  const createRep = async (suffix: string): Promise<{ rep: CreatedRep; body: ReturnType<typeof newRepBody> }> => {
    const body = newRepBody(suffix);
    const res = await call('POST', '/api/reps', { token: adminToken, body });
    expect(res.status).toBe(201);
    const rep = res.body.data as CreatedRep;
    userIds.push(rep.userId);
    repIds.push(rep.id);
    return { rep, body };
  };

  const loginAs = (username: string, password: string) =>
    call('POST', '/api/auth/login', { body: { username, password } });

  it('يوقف الحساب فيُمنع من الدخول، وتبقى بياناته ظاهرة للإدارة', async () => {
    const { rep, body } = await createRep('stop');
    expect((await loginAs(body.username, body.password)).status).toBe(200);

    const off = await call('PATCH', `/api/reps/${rep.id}/status`, {
      token: adminToken,
      body: { status: 'disabled' },
    });
    expect(off.status).toBe(200);
    expect((off.body.data as { status: string }).status).toBe('disabled');

    // لا دخول جديد.
    expect((await loginAs(body.username, body.password)).status).toBe(401);

    // ولا توكن قديم يشتغل.
    const oldToken = (
      (await loginAs(body.username, body.password)).body as { error?: string }
    ).error;
    expect(oldToken).toBeDefined();
    const { signToken } = await import('../backend/src/lib/jwt');
    const stale = signToken({ userId: rep.userId, role: 'rep', repId: rep.id, name: rep.name });
    const blocked = await call('GET', '/api/opportunities', { token: stale });
    expect(blocked.status).toBe(401);

    // البيانات باقية: الأحياء موجودة، والإدارة تظل تراها بحالة موقوف.
    expect(await prisma.district.count({ where: { repId: rep.id } })).toBe(2);
    const list = await call('GET', '/api/reps', { token: adminToken });
    const row = (
      list.body.data as { reps: Array<{ id: string; status: string; districts: number }> }
    ).reps.find((item) => item.id === rep.id);
    expect(row?.status).toBe('disabled');
    expect(row?.districts).toBe(2);
  });

  it('يعيد تفعيل الحساب فيدخل بنفس كلمة المرور', async () => {
    const { rep, body } = await createRep('enable');
    await call('PATCH', `/api/reps/${rep.id}/status`, {
      token: adminToken,
      body: { status: 'disabled' },
    });
    expect((await loginAs(body.username, body.password)).status).toBe(401);

    const on = await call('PATCH', `/api/reps/${rep.id}/status`, {
      token: adminToken,
      body: { status: 'active' },
    });
    expect(on.status).toBe(200);
    expect((await loginAs(body.username, body.password)).status).toBe(200);
  });

  it('يضع كلمة مرور جديدة فتُرفض القديمة وتدخل الجديدة', async () => {
    const { rep, body } = await createRep('reset');
    const reset = await call('POST', `/api/reps/${rep.id}/password`, {
      token: adminToken,
      body: { password: 'NewPass@123' },
    });
    expect(reset.status).toBe(200);
    expect(JSON.stringify(reset.body)).not.toContain('NewPass@123');

    expect((await loginAs(body.username, body.password)).status).toBe(401);
    expect((await loginAs(body.username, 'NewPass@123')).status).toBe(200);

    const short = await call('POST', `/api/reps/${rep.id}/password`, {
      token: adminToken,
      body: { password: '123' },
    });
    expect(short.status).toBe(400);
  });

  it('لا يستطيع المندوب إيقاف حساب ولا تغيير كلمة مرور', async () => {
    const { rep } = await createRep('noself');
    const off = await call('PATCH', `/api/reps/${rep.id}/status`, {
      token: repToken,
      body: { status: 'disabled' },
    });
    expect(off.status).toBe(403);

    const reset = await call('POST', `/api/reps/${rep.id}/password`, {
      token: repToken,
      body: { password: 'Hacked@123' },
    });
    expect(reset.status).toBe(403);
  });
});

describe('غرفة التحكم: سجل المندوب والمستهدف وسجل الحركة', () => {
  type Detail = {
    rep: { id: string; name: string; status: string };
    period: { year: number; month: number };
    target: { amount: number | null; achieved: number; achievement: number | null };
    totals: { opportunities: number; offers: number; approvedTotal: number; collectedTotal: number };
    notes: Array<{ id: string; clientName: string }>;
    timeline: Array<{ id: string; type: string; by: string; at: string; amount: number | null }>;
  };

  /** مندوب جديد كامل: حي، فرصة، عميل، عرض مُرسل، متابعة، اعتماد، دفعة، وملاحظة. */
  const buildRepWork = async (suffix: string) => {
    const body = newRepBody(suffix);
    const created = await call('POST', '/api/reps', { token: adminToken, body });
    expect(created.status).toBe(201);
    const rep = created.body.data as CreatedRep;
    userIds.push(rep.userId);
    repIds.push(rep.id);

    const login = await call('POST', '/api/auth/login', {
      body: { username: body.username, password: body.password },
    });
    const repToken2 = (login.body.data as { token: string }).token;
    const day = visit.registrationDate();

    const districts = await call('GET', '/api/districts', { token: repToken2 });
    const districtId = (districts.body.data as Array<{ id: string }>)[0].id;

    const opportunity = await call('POST', '/api/opportunities', {
      token: repToken2,
      body: { name: `فرصة ${suffix}`, districtId, visitDate: day, result: 'العميل طلب عرضًا' },
    });
    expect(opportunity.status).toBe(201);
    const opportunityId = (opportunity.body.data as { id: string }).id;

    const lead = await call('POST', `/api/opportunities/${opportunityId}/convert`, {
      token: repToken2,
      body: { clientName: `عميل ${suffix}`, phone: '0512345678' },
    });
    expect(lead.status).toBe(201);
    const leadId = (lead.body.data as { id: string }).id;

    const offer = await call('POST', '/api/offers', {
      token: repToken2,
      body: { leadId, amount: 40000, offerDate: day },
    });
    expect(offer.status).toBe(201);
    const offerId = (offer.body.data as { id: string }).id;

    expect((await call('POST', `/api/offers/${offerId}/send`, { token: repToken2 })).status).toBe(200);
    expect(
      (
        await call('POST', `/api/offers/${offerId}/followups`, {
          token: repToken2,
          body: { text: 'كلّمت العميل', date: day },
        })
      ).status
    ).toBe(201);
    expect(
      (
        await call('POST', `/api/offers/${offerId}/approve`, {
          token: repToken2,
          body: { approvedAmount: 40000, installmentsCount: 2 },
        })
      ).status
    ).toBe(200);
    expect(
      (
        await call('POST', `/api/offers/${offerId}/payments`, {
          token: repToken2,
          body: { amount: 15000, date: day, method: 'تحويل بنكي' },
        })
      ).status
    ).toBe(201);
    expect(
      (
        await call('POST', '/api/notes', {
          token: repToken2,
          body: {
            clientName: `عميل ${suffix}`,
            phone: '0512345678',
            requiredAction: 'متابعة الدفعة الثانية',
            reminderDate: day,
            offerId,
          },
        })
      ).status
    ).toBe(201);

    return { rep, body, repToken: repToken2, offerId, districtId };
  };

  it('يفتح المندوب فيرى كل عمله بمَن عمله ووقته', async () => {
    const { rep, offerId } = await buildRepWork('room');

    const detail = await call('GET', `/api/reps/${rep.id}`, { token: adminToken });
    expect(detail.status).toBe(200);
    const data = detail.body.data as Detail;

    expect(data.rep.id).toBe(rep.id);
    expect(data.totals.opportunities).toBe(1);
    expect(data.totals.offers).toBe(1);
    expect(data.totals.approvedTotal).toBe(40000);
    expect(data.totals.collectedTotal).toBe(15000);
    expect(data.notes).toHaveLength(1);

    const types = new Set(data.timeline.map((row) => row.type));
    for (const type of ['opportunity', 'offer', 'followup', 'payment', 'approval', 'note']) {
      expect(types.has(type)).toBe(true);
    }
    // كل سطر يقول مَن عمله، والدفعة بمبلغها.
    const payment = data.timeline.find((row) => row.type === 'payment');
    expect(payment?.amount).toBe(15000);
    expect(data.timeline.every((row) => row.by.length > 0)).toBe(true);
    // مرتب من الأحدث.
    // الترتيب بلحظة حقيقية (sortAt) مش بنص التاريخ: صف بتاريخ يوم زي الدفعة
    // بيتحسب من أول اليوم بتوقيت العمل، فما بيطلعش فوق أحداث المساء اللي قبله.
    const instants = data.timeline.map((row) => row.sortAt);
    expect([...instants].sort((a, b) => b - a)).toEqual(instants);

    // المدير يقرأ عرض المندوب ويخفيه، فيُسجَّل الفعل باسمه هو.
    const hide = await call('PATCH', `/api/offers/${offerId}/hide`, { token: adminToken });
    expect(hide.status).toBe(200);

    const audit = await call('GET', '/api/audit?entity=offer', { token: adminToken });
    expect(audit.status).toBe(200);
    const rows = (audit.body.data as { rows: Array<{ userName: string; action: string; entityId: string }> })
      .rows;
    const hideRow = rows.find((row) => row.entityId === offerId && row.action === 'hide');
    expect(hideRow).toBeDefined();
    expect(hideRow?.userName).toContain('Admin');
  });

  it('المدير يضع مستهدف الشهر فيراه المندوب في لوحته', async () => {
    const { rep, repToken: repToken2 } = await buildRepWork('target');
    const now = new Date();

    const saved = await call('PUT', `/api/reps/${rep.id}/target`, {
      token: adminToken,
      body: { year: now.getFullYear(), month: now.getMonth() + 1, amount: 100000 },
    });
    expect(saved.status).toBe(200);
    expect((saved.body.data as { amount: number }).amount).toBe(100000);

    // لوحة المندوب تقرأ نفس المستهدف، وتحسب التحقيق من اعتماده.
    const dashboard = await call(
      'GET',
      `/api/dashboard?year=${now.getFullYear()}&month=${now.getMonth() + 1}`,
      { token: repToken2 }
    );
    expect(dashboard.status).toBe(200);
    const payload = dashboard.body.data as {
      targetAmount: number | null;
      hasTarget: boolean;
      approvedTotal: number;
      achievement: number | null;
    };
    expect(payload.targetAmount).toBe(100000);
    expect(payload.hasTarget).toBe(true);
    expect(payload.approvedTotal).toBe(40000);
    expect(Math.round(payload.achievement ?? 0)).toBe(40);

    // وتغييره يُسجَّل في سجل التعديل.
    const audit = await call('GET', '/api/audit?entity=target', { token: adminToken });
    const rows = (audit.body.data as { rows: Array<{ action: string; userName: string }> }).rows;
    expect(rows.some((row) => row.action === 'set_target' && row.userName.includes('Admin'))).toBe(true);
  });

  it('المندوب لا يصل إلى سجل الحركة', async () => {
    const { repToken: repToken2 } = await buildRepWork('audit-deny');
    const denied = await call('GET', '/api/audit', { token: repToken2 });
    expect(denied.status).toBe(403);
  });

  it('صاحب الجلسة يغيّر كلمة مروره بكلمته الحالية', async () => {
    const body = newRepBody('selfpass');
    const created = await call('POST', '/api/reps', { token: adminToken, body });
    const rep = created.body.data as CreatedRep;
    userIds.push(rep.userId);
    repIds.push(rep.id);

    const login = await call('POST', '/api/auth/login', {
      body: { username: body.username, password: body.password },
    });
    const token2 = (login.body.data as { token: string }).token;

    const wrong = await call('POST', '/api/auth/password', {
      token: token2,
      body: { currentPassword: 'not-my-password', newPassword: 'Another@123' },
    });
    expect(wrong.status).toBe(400);

    const ok = await call('POST', '/api/auth/password', {
      token: token2,
      body: { currentPassword: body.password, newPassword: 'Another@123' },
    });
    expect(ok.status).toBe(200);

    expect((await call('POST', '/api/auth/login', { body: { username: body.username, password: body.password } })).status).toBe(401);
    expect((await call('POST', '/api/auth/login', { body: { username: body.username, password: 'Another@123' } })).status).toBe(200);
  });
});


describe('إدارة أحياء المندوب', () => {
  it('يضيف الأدمن حيًا ويزيله، وتظهر الحركتان في سجل المندوب بعد الإزالة', async () => {
    const repId = repIds[0];
    const path = `/api/reps/${repId}`;
    const city = 'الرياض';
    const name = `حي الاختبار ${RUN_ID}`;
    const add = await call('POST', '/api/districts', { token: adminToken, body: { name, city, repId } });
    expect(add.status).toBe(201);
    const district = add.body.data as { id: string; repId: string };
    expect(district.repId).toBe(repId);

    const afterAdd = await call('GET', path, { token: adminToken });
    expect(afterAdd.status).toBe(200);
    expect(afterAdd.body.data).toMatchObject({
      districts: expect.arrayContaining([expect.objectContaining({ id: district.id, name, city })]),
      timeline: expect.arrayContaining([expect.objectContaining({ title: 'إضافة حي', refId: district.id })]),
    });

    const remove = await call('DELETE', `/api/districts/${district.id}`, { token: adminToken });
    expect(remove.status).toBe(200);
    const afterRemove = await call('GET', path, { token: adminToken });
    expect(afterRemove.status).toBe(200);
    expect(afterRemove.body.data).toMatchObject({
      timeline: expect.arrayContaining([
        expect.objectContaining({ title: 'إضافة حي', refId: district.id, detail: expect.stringContaining(name) }),
        expect.objectContaining({ title: 'إزالة حي', refId: district.id, detail: expect.stringContaining(name) }),
      ]),
    });
    expect((afterRemove.body.data as { districts: { id: string }[] }).districts.map(({ id }) => id)).not.toContain(district.id);
  });

  it('إزالة حي عليه فرص وعملاء: الإسناد بيتشال والشغل بيفضل باسم المندوب', async () => {
    const repId = repIds[0];
    const path = `/api/reps/${repId}`;
    const name = `حي عليه عميل ${RUN_ID}`;
    const add = await call('POST', '/api/districts', {
      token: adminToken,
      body: { name, city: 'الرياض', repId },
    });
    expect(add.status).toBe(201);
    const district = add.body.data as { id: string };

    // عميل محتمل من غير فرصة: الحالة اللي كانت الواجهة تفتكرها قابلة للحذف
    // (بتعدّ الفرص بس) والسيرفر يرفضها.
    const lead = await prisma.lead.create({
      data: { clientName: `عميل ${RUN_ID}`, phone: '0500000009', repId, districtId: district.id },
    });

    const detail = await call('GET', path, { token: adminToken });
    expect(detail.status).toBe(200);
    expect(detail.body.data).toMatchObject({
      districts: expect.arrayContaining([
        expect.objectContaining({ id: district.id, opportunities: 0, leads: 1 }),
      ]),
    });

    // فرصة كمان على نفس الحي، عشان الإزالة تتجرّب على حي عليه شغل حقيقي.
    const opportunity = await call('POST', '/api/opportunities', {
      token: repToken,
      body: {
        name: `فرصة الحي المشال ${RUN_ID}`,
        districtId: district.id,
        visitDate: visit.registrationDate(),
        result: 'العميل طلب عرضًا',
      },
    });
    expect(opportunity.status).toBe(201);
    const opportunityId = (opportunity.body.data as { id: string }).id;
    const totalsBefore = (detail.body.data as { totals: { opportunities: number } }).totals.opportunities;

    const removed = await call('DELETE', `/api/districts/${district.id}`, { token: adminToken });
    expect(removed.status).toBe(200);

    const after = await call('GET', path, { token: adminToken });
    expect(after.status).toBe(200);
    // الحي اختفى من القايمة، وكل الشغل اللي عليه فضل مكانه وبنفس نسبه للمندوب.
    expect((after.body.data as { districts: { id: string }[] }).districts.map((d) => d.id)).not.toContain(
      district.id
    );
    expect((after.body.data as { totals: { opportunities: number } }).totals.opportunities).toBe(
      totalsBefore + 1
    );
    expect(after.body.data).toMatchObject({
      timeline: expect.arrayContaining([
        expect.objectContaining({ title: 'إزالة حي', refId: district.id }),
        // الفرصة نفسها لسه ظاهرة في سجل المندوب بعد إزالة الحي.
        expect.objectContaining({ refId: opportunityId }),
      ]),
    });

    const storedOpportunity = await prisma.opportunity.findUnique({
      where: { id: opportunityId },
      select: { repId: true, districtId: true },
    });
    expect(storedOpportunity).toEqual({ repId, districtId: district.id });
    expect(await prisma.lead.count({ where: { id: lead.id } })).toBe(1);

    // ومفيش فرصة جديدة تتحسب على حي مشال.
    const onRemoved = await call('POST', '/api/opportunities', {
      token: repToken,
      body: {
        name: `فرصة على حي مشال ${RUN_ID}`,
        districtId: district.id,
        visitDate: visit.registrationDate(),
        result: 'العميل طلب عرضًا',
      },
    });
    expect(onRemoved.status).toBe(400);

    // القايمة العامة للأحياء ما بترجعش الحي المشال.
    const list = await call('GET', '/api/districts', { token: adminToken });
    expect((list.body.data as { id: string }[]).map((d) => d.id)).not.toContain(district.id);

    // تنظيف
    await prisma.opportunity.deleteMany({ where: { id: opportunityId } });
    await prisma.lead.delete({ where: { id: lead.id } });
    await prisma.district.delete({ where: { id: district.id } });
  });
});

describe('نقل حي لمندوب آخر', () => {
  it('الحي بيتنقل للمندوب الجديد والفرص القديمة بتفضل على القديم', async () => {
    const fromRepId = repIds[0];
    const body = newRepBody('mv');
    const created = await call('POST', '/api/reps', { token: adminToken, body });
    expect(created.status).toBe(201);
    const toRep = created.body.data as CreatedRep;
    userIds.push(toRep.userId);
    repIds.push(toRep.id);

    const districtName = `حي النقل ${RUN_ID}`;
    const add = await call('POST', '/api/districts', {
      token: adminToken,
      body: { name: districtName, city: 'الرياض', repId: fromRepId },
    });
    expect(add.status).toBe(201);
    const districtId = (add.body.data as { id: string }).id;

    const opportunity = await call('POST', '/api/opportunities', {
      token: repToken,
      body: {
        name: `فرصة النقل ${RUN_ID}`,
        districtId,
        visitDate: visit.registrationDate(),
        result: 'العميل طلب عرضًا',
      },
    });
    expect(opportunity.status).toBe(201);
    const opportunityId = (opportunity.body.data as { id: string }).id;

    const forbidden = await call('PATCH', `/api/districts/${districtId}/rep`, {
      token: repToken,
      body: { repId: toRep.id },
    });
    expect(forbidden.status).toBe(403);

    const move = await call('PATCH', `/api/districts/${districtId}/rep`, {
      token: adminToken,
      body: { repId: toRep.id },
    });
    expect(move.status).toBe(200);
    expect(move.body.data).toMatchObject({ id: districtId, repId: toRep.id });

    const oldRep = await call('GET', `/api/reps/${fromRepId}`, { token: adminToken });
    expect((oldRep.body.data as { districts: { id: string }[] }).districts.map((d) => d.id)).not.toContain(
      districtId
    );
    expect(oldRep.body.data).toMatchObject({
      timeline: expect.arrayContaining([
        expect.objectContaining({ title: 'نقل حي لمندوب آخر', refId: districtId }),
      ]),
    });

    const kept = await prisma.opportunity.findUnique({
      where: { id: opportunityId },
      select: { repId: true },
    });
    expect(kept?.repId).toBe(fromRepId);

    const newRep = await call('GET', `/api/reps/${toRep.id}`, { token: adminToken });
    expect((newRep.body.data as { districts: { id: string }[] }).districts.map((d) => d.id)).toContain(
      districtId
    );
    expect(newRep.body.data).toMatchObject({
      timeline: expect.arrayContaining([
        expect.objectContaining({ title: 'نقل حي لمندوب آخر', refId: districtId }),
      ]),
    });
  });
});

describe('تسميات سجل الحركة', () => {
  it('سجل الحركة بيرجع تسميات عربية جاهزة، والأكواد ما توصلش للشاشة', async () => {
    const res = await call('GET', '/api/audit?entity=district', { token: adminToken });
    expect(res.status).toBe(200);
    const rows = (
      res.body.data as {
        rows: Array<{
          action: string;
          actionLabel: string;
          changes: Array<{ field: string; label: string; before?: string; after?: string }>;
        }>;
      }
    ).rows;
    expect(rows.length).toBeGreaterThan(0);

    for (const row of rows) {
      // التسمية عربية ومش نفس الكود.
      expect(row.actionLabel).not.toBe(row.action);
      expect(row.actionLabel).not.toMatch(/^[a-z][a-z0-9_]*$/);
      for (const change of row.changes) {
        expect(change.label).not.toMatch(/^[a-z][a-zA-Z0-9_]*$/);
      }
    }

    // الحركة اللي كانت بتطلع reassign_rep، والحقل اللي كان بيطلع repName.
    const reassign = rows.find((row) => row.action === 'reassign_rep');
    expect(reassign?.actionLabel).toBe('تغيير مندوب');
    const repChange = reassign?.changes.find((change) => change.field === 'repName');
    expect(repChange?.label).toBe('المندوب');
    expect(repChange?.before).toBeTruthy();
    expect(repChange?.after).toBeTruthy();
  });
});
