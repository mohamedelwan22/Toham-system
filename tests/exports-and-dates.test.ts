import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { config as loadEnv } from 'dotenv';
import ExcelJS from 'exceljs';

// Load database settings before anything imports Prisma.
if (existsSync('.env.test')) {
  loadEnv({ path: '.env.test' });
} else if (existsSync('.env')) {
  loadEnv({ path: '.env' });
}

/**
 * التاسكات السبعة الباقية من الخطة:
 * T031 تاريخ المتابعة لا يسبق الإرسال، T036 لا يسبق المتابعة السابقة،
 * T054 تصدير خمس شيتات، T057 تصدير سجل الحركة، T059 التصدير يحترم الفلاتر،
 * T060 مستهدف شهر لا يمسّ شهرًا آخر، T062 اكتمال سجل التعديل.
 */

const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type PrismaClient = (typeof import('../backend/src/lib/prisma'))['prisma'];
type VisitDate = typeof import('../backend/src/lib/visitDate');

let server: Server;
let baseUrl: string;
let prisma: PrismaClient;
let visit: VisitDate;
let adminToken: string;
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

async function download(path: string, token: string): Promise<{ status: number; buffer: Buffer }> {
  const res = await fetch(`${baseUrl}${path}`, { headers: { authorization: `Bearer ${token}` } });
  const buffer = Buffer.from(await res.arrayBuffer());
  return { status: res.status, buffer };
}

async function loadWorkbook(path: string, token: string): Promise<ExcelJS.Workbook> {
  const { status, buffer } = await download(path, token);
  expect(status).toBe(200);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  return workbook;
}

const dayPlus = (days: number): string => {
  const today = visit.registrationDate();
  const date = new Date(`${today}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

type RepFixture = {
  repId: string;
  userId: string;
  token: string;
  districtId: string;
  opportunityId: string;
  leadId: string;
  offerId: string;
  clientName: string;
  repName: string;
};

/** مندوب كامل: حي، فرصة، عميل، عرض مُرسل، اعتماد، دفعة، وملاحظة. */
async function makeRep(suffix: string): Promise<RepFixture> {
  const repName = `مندوب ${suffix} ${RUN_ID}`;
  const username = `rep-${suffix}-${RUN_ID}`;
  const created = await call('POST', '/api/reps', {
    token: adminToken,
    body: {
      name: repName,
      phone: '0551112233',
      username,
      password: 'Rep@12345',
      city: 'الرياض',
      districts: [`حي ${suffix} ${RUN_ID}`],
    },
  });
  expect(created.status).toBe(201);
  const rep = created.body.data as { id: string; userId: string };
  userIds.push(rep.userId);
  repIds.push(rep.id);

  const login = await call('POST', '/api/auth/login', {
    body: { username, password: 'Rep@12345' },
  });
  const token = (login.body.data as { token: string }).token;

  const districts = await call('GET', '/api/districts', { token });
  const districtId = (districts.body.data as Array<{ id: string }>)[0].id;
  const today = visit.registrationDate();

  const opportunity = await call('POST', '/api/opportunities', {
    token,
    body: { name: `فرصة ${suffix} ${RUN_ID}`, districtId, visitDate: today, result: 'طلب عرضًا' },
  });
  expect(opportunity.status).toBe(201);
  const opportunityId = (opportunity.body.data as { id: string }).id;

  const clientName = `عميل ${suffix} ${RUN_ID}`;
  const lead = await call('POST', `/api/opportunities/${opportunityId}/convert`, {
    token,
    body: { clientName, phone: '0512345678' },
  });
  expect(lead.status).toBe(201);
  const leadId = (lead.body.data as { id: string }).id;

  const offer = await call('POST', '/api/offers', {
    token,
    body: { leadId, amount: 12000, offerDate: today },
  });
  expect(offer.status).toBe(201);
  const offerId = (offer.body.data as { id: string }).id;

  expect((await call('POST', `/api/offers/${offerId}/send`, { token })).status).toBe(200);

  return {
    repId: rep.id,
    userId: rep.userId,
    token,
    districtId,
    opportunityId,
    leadId,
    offerId,
    clientName,
    repName,
  };
}

beforeAll(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'exports-and-dates.test.ts needs a database. Set DATABASE_URL (see .env.test.example) and run `npm run db:push` against it first.'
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
      phone: '0500000011',
      role: 'admin',
      username: `admin-export-${RUN_ID}`,
      passwordHash: 'not-used-tokens-are-signed-directly',
      status: 'active',
    },
  });
  userIds.push(admin.id);
  adminToken = signToken({ userId: admin.id, role: 'admin', repId: null, name: admin.name });
});

afterAll(async () => {
  if (!prisma) return;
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

describe('T031 / T036 — قواعد تاريخ المتابعة', () => {
  it('T031: يرفض متابعة تاريخها قبل تاريخ إرسال العرض', async () => {
    const rep = await makeRep('t031');
    const refused = await call('POST', `/api/offers/${rep.offerId}/followups`, {
      token: rep.token,
      body: { text: 'متابعة بتاريخ قديم', date: dayPlus(-3) },
    });
    expect(refused.status).toBe(400);
    expect(refused.body.field).toBe('date');
    expect(String(refused.body.error)).toContain('إرسال');
    expect(await prisma.followup.count({ where: { offerId: rep.offerId } })).toBe(0);
  });

  it('T036: يرفض متابعة تاريخها قبل المتابعة السابقة', async () => {
    const rep = await makeRep('t036');
    const first = await call('POST', `/api/offers/${rep.offerId}/followups`, {
      token: rep.token,
      body: { text: 'المتابعة الأولى', date: dayPlus(3) },
    });
    expect(first.status).toBe(201);

    const earlier = await call('POST', `/api/offers/${rep.offerId}/followups`, {
      token: rep.token,
      body: { text: 'متابعة أقدم من السابقة', date: dayPlus(1) },
    });
    expect(earlier.status).toBe(400);
    expect(earlier.body.field).toBe('date');
    expect(String(earlier.body.error)).toContain('السابقة');

    // والتاريخ المساوي أو الأحدث مقبول.
    const sameDay = await call('POST', `/api/offers/${rep.offerId}/followups`, {
      token: rep.token,
      body: { text: 'في نفس اليوم', date: dayPlus(3) },
    });
    expect(sameDay.status).toBe(201);
  });
});

describe('T054 / T057 / T059 — تصدير Excel', () => {
  it('T054: ملف واحد بخمس شيتات عربية وتواريخ Excel حقيقية', async () => {
    const repA = await makeRep('exp-a');
    expect(
      (
        await call('POST', `/api/offers/${repA.offerId}/approve`, {
          token: repA.token,
          body: { approvedAmount: 12000, installmentsCount: 3 },
        })
      ).status
    ).toBe(200);
    expect(
      (
        await call('POST', `/api/offers/${repA.offerId}/payments`, {
          token: repA.token,
          body: { amount: 4000, date: visit.registrationDate(), method: 'تحويل بنكي' },
        })
      ).status
    ).toBe(201);
    expect(
      (
        await call('POST', '/api/notes', {
          token: repA.token,
          body: {
            clientName: repA.clientName,
            phone: '0512345678',
            requiredAction: 'متابعة الدفعة الثانية',
            reminderDate: visit.registrationDate(),
            offerId: repA.offerId,
          },
        })
      ).status
    ).toBe(201);

    const workbook = await loadWorkbook('/api/exports/full.xlsx', adminToken);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      'الفرص',
      'العروض',
      'المعتمدة',
      'الدفعات',
      'الملاحظات',
    ]);

    for (const sheet of workbook.worksheets) {
      expect(sheet.getRow(1).getCell(1).value).toBeTruthy();
      expect(sheet.views[0]?.rightToLeft).toBe(true);
    }

    const offers = workbook.getWorksheet('العروض')!;
    const offerRow = offers
      .getRows(2, offers.rowCount - 1)
      ?.find((row) => String(row.getCell(1).value).startsWith('OF-'));
    expect(offerRow).toBeDefined();

    // التاريخ عمود تاريخ في Excel، مش نص.
    const visitDateCell = workbook.getWorksheet('الفرص')!.getRow(2).getCell(4);
    expect(visitDateCell.value instanceof Date).toBe(true);
    expect(String(visitDateCell.numFmt)).toContain('dd/mm/yyyy');
  });

  it('T057: تصدير سجل الحركة يرتّب ويقرأ القيم', async () => {
    const rep = await makeRep('exp-audit');
    await call('PATCH', `/api/offers/${rep.offerId}/hide`, { token: adminToken });

    const workbook = await loadWorkbook('/api/exports/audit.xlsx', adminToken);
    const sheet = workbook.getWorksheet('سجل الحركة')!;
    expect(sheet.name).toBe('سجل الحركة');
    expect(String(sheet.getRow(1).getCell(4).value)).toBe('الحركة');

    const rows = sheet.getRows(2, sheet.rowCount - 1) ?? [];
    const hideRow = rows.find((row) => String(row.getCell(4).value) === 'إخفاء');
    expect(hideRow).toBeDefined();
    expect(String(hideRow!.getCell(2).value)).toContain('Admin');
    expect(String(hideRow!.getCell(7).value)).toContain('hidden');
  });

  it('T059: كل شيت يحترم فلتر المندوب والفترة', async () => {
    const repA = await makeRep('filt-a');
    const repB = await makeRep('filt-b');
    expect(
      (
        await call('POST', `/api/offers/${repB.offerId}/approve`, {
          token: repB.token,
          body: { approvedAmount: 9000, installmentsCount: 2 },
        })
      ).status
    ).toBe(200);

    const workbook = await loadWorkbook(
      `/api/exports/full.xlsx?repId=${repA.repId}`,
      adminToken
    );

    const dump = (): string =>
      workbook.worksheets
        .map((sheet) =>
          (sheet.getRows(2, Math.max(sheet.rowCount - 1, 0)) ?? [])
            .map((row) => row.values)
            .flat()
            .join(' | ')
        )
        .join(' || ');

    const text = dump();
    expect(text).toContain(repA.clientName);
    expect(text).not.toContain(repB.clientName);

    // فترة لا تشمل اليوم: الملف يخرج فاضي من الصفوف لكن الشيتات تبقى.
    const empty = await loadWorkbook(
      `/api/exports/full.xlsx?from=2020-01-01&to=2020-01-31`,
      adminToken
    );
    expect(empty.worksheets).toHaveLength(5);
    for (const sheet of empty.worksheets) {
      expect(sheet.rowCount).toBe(1);
    }
  });
});

describe('T060 — مستهدف شهر لا يمسّ شهرًا آخر', () => {
  it('يحفظ يناير وفبراير منفصلين ويقرأ الشهر الحالي وحده', async () => {
    const rep = await makeRep('targets');
    const now = new Date();
    const otherMonth = now.getMonth() === 0 ? 12 : now.getMonth();
    const otherYear = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();

    expect(
      (
        await call('PUT', `/api/reps/${rep.repId}/target`, {
          token: adminToken,
          body: { year: otherYear, month: otherMonth, amount: 111000 },
        })
      ).status
    ).toBe(200);
    expect(
      (
        await call('PUT', `/api/reps/${rep.repId}/target`, {
          token: adminToken,
          body: { year: now.getFullYear(), month: now.getMonth() + 1, amount: 222000 },
        })
      ).status
    ).toBe(200);

    const stored = await prisma.target.findMany({ where: { representativeId: rep.repId } });
    expect(stored).toHaveLength(2);
    const previous = stored.find((row) => row.month === otherMonth && row.year === otherYear);
    const current = stored.find(
      (row) => row.month === now.getMonth() + 1 && row.year === now.getFullYear()
    );
    expect(Number(previous?.targetAmount)).toBe(111000);
    expect(Number(current?.targetAmount)).toBe(222000);

    // لوحة المندوب تقرأ مستهدف الشهر الحالي فقط.
    const dashboard = await call(
      'GET',
      `/api/dashboard?year=${now.getFullYear()}&month=${now.getMonth() + 1}`,
      { token: rep.token }
    );
    expect((dashboard.body.data as { targetAmount: number }).targetAmount).toBe(222000);
  });
});

describe('T062 — اكتمال سجل التعديل', () => {
  it('كل تغيير حساس يترك صفًا بمَن فعله ووقته والقيمة قبل وبعد', async () => {
    const rep = await makeRep('audit-full');

    expect(
      (
        await call('POST', `/api/offers/${rep.offerId}/followups`, {
          token: rep.token,
          body: { text: 'متابعة أولى', date: visit.registrationDate() },
        })
      ).status
    ).toBe(201);
    expect(
      (
        await call('POST', `/api/offers/${rep.offerId}/approve`, {
          token: rep.token,
          body: { approvedAmount: 12000, installmentsCount: 3 },
        })
      ).status
    ).toBe(200);
    expect(
      (
        await call('POST', `/api/offers/${rep.offerId}/payments`, {
          token: rep.token,
          body: { amount: 1000, date: visit.registrationDate(), method: 'نقدًا' },
        })
      ).status
    ).toBe(201);
    expect(
      (await call('PATCH', `/api/reps/${rep.repId}/status`, { token: adminToken, body: { status: 'disabled' } }))
        .status
    ).toBe(200);
    expect(
      (
        await call('PUT', `/api/reps/${rep.repId}/target`, {
          token: adminToken,
          body: { year: new Date().getFullYear(), month: new Date().getMonth() + 1, amount: 50000 },
        })
      ).status
    ).toBe(200);

    const rows = await prisma.auditLog.findMany({
      where: { entityId: { in: [rep.offerId, rep.repId, rep.userId] } },
      include: { user: { select: { name: true, role: true } } },
    });
    const actions = new Set(rows.map((row) => row.action));
    for (const action of ['send', 'followup', 'approve', 'payment', 'disable']) {
      expect(actions.has(action)).toBe(true);
    }

    // كل صف يحمل مَن فعله ووقته.
    expect(rows.every((row) => row.user.name.length > 0)).toBe(true);
    expect(rows.every((row) => row.at instanceof Date)).toBe(true);

    // الاعتماد والدفعة يحملان القيمة الجديدة.
    const approveRow = rows.find((row) => row.action === 'approve');
    expect(approveRow?.newValue).toBeTruthy();
    const paymentRow = rows.find((row) => row.action === 'payment');
    expect(paymentRow?.newValue).toBeTruthy();

    // وفعل المدير مسجّل باسم المدير، لا باسم المندوب.
    const disableRow = rows.find((row) => row.action === 'disable');
    expect(disableRow?.user.role).toBe('admin');
    expect(disableRow?.oldValue).toContain('active');
    expect(disableRow?.newValue).toContain('disabled');
  });
});
