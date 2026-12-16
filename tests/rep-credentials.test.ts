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
 * إعدادات الأدمن — إدارة بيانات دخول المناديب.
 *
 * الشاشة بتدير اسم الدخول وكلمة المرور لكل مندوب. اللي بيتحرس هنا:
 * ١. كلمة المرور المولّدة بتتحفظ مشفّرة وترجع مرة واحدة بس، ومش بتظهر في أي GET.
 * ٢. الـendpoint للأدمن وحده، والرفض من السيرفر مش من الواجهة.
 * ٣. الباسورد القديم يتوقف فورًا، والجديد يدخل بيه.
 * ٤. اسم الدخول يتغيّر من غير ما يلمس كلمة المرور، والتكرار بيترفض.
 */

const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type PrismaClient = (typeof import('../backend/src/lib/prisma'))['prisma'];

let server: Server;
let baseUrl: string;
let prisma: PrismaClient;
let adminToken: string;
let repToken: string;
let adminUserId: string;
const userIds: string[] = [];
const repIds: string[] = [];

type ApiResponse = { status: number; body: Record<string, unknown>; headers: Headers };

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
  return {
    status: res.status,
    body: (await res.json()) as Record<string, unknown>,
    headers: res.headers,
  };
}

const OLD_PASSWORD = 'OldPass@12345';
const newRepBody = (suffix: string) => ({
  name: `مندوب ${suffix}`,
  phone: '0551234567',
  username: `cred-${suffix}-${RUN_ID}`,
  password: OLD_PASSWORD,
});

const loginAs = (username: string, password: string) =>
  call('POST', '/api/auth/login', { body: { username, password } });

/** مندوب كامل بحساب وكلمة مرور معروفة. */
async function createRep(suffix: string) {
  const body = newRepBody(suffix);
  const res = await call('POST', '/api/reps', { token: adminToken, body });
  expect(res.status).toBe(201);
  const rep = res.body.data as { id: string; userId: string; name: string; username: string };
  userIds.push(rep.userId);
  repIds.push(rep.id);
  return { rep, body };
}

beforeAll(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'rep-credentials.test.ts needs a database. Set DATABASE_URL (see .env.test.example) and run `npm run db:push` against it first.'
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
      name: `Admin ${RUN_ID}`,
      phone: '0500000009',
      role: 'admin',
      username: `admin-cred-${RUN_ID}`,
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
      username: `plain-rep-cred-${RUN_ID}`,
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
  await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.note.deleteMany({ where: { createdBy: { in: userIds } } });
  await prisma.target.deleteMany({ where: { representativeId: { in: repIds } } });
  await prisma.district.deleteMany({ where: { repId: { in: repIds } } });
  await prisma.rep.deleteMany({ where: { id: { in: repIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('قائمة بيانات الدخول', () => {
  it('ترجع الاسم واسم الدخول والحالة، ولا ترجع أي باسورد ولا hash', async () => {
    const { rep } = await createRep('list');
    const res = await call('GET', '/api/reps', { token: adminToken });
    expect(res.status).toBe(200);

    const rows = (res.body.data as { reps: Array<Record<string, unknown>> }).reps;
    const row = rows.find((item) => item.id === rep.id);
    expect(row?.username).toBe(rep.username);
    expect(row?.status).toBe('active');
    expect(row?.name).toBe(rep.name);

    const raw = JSON.stringify(res.body).toLowerCase();
    expect(raw).not.toContain('passwordhash');
    expect(raw).not.toContain(OLD_PASSWORD.toLowerCase());
    expect(raw).not.toContain('"password"');
  });

  it('صفحة المندوب نفسها ما فيهاش باسورد ولا hash', async () => {
    const { rep } = await createRep('detail');
    const res = await call('GET', `/api/reps/${rep.id}`, { token: adminToken });
    expect(res.status).toBe(200);
    const raw = JSON.stringify(res.body).toLowerCase();
    expect(raw).not.toContain('passwordhash');
    expect(raw).not.toContain(OLD_PASSWORD.toLowerCase());
  });
});

describe('توليد كلمة مرور جديدة', () => {
  it('يولّد باسورد قوي، يحفظه hash، ويرجّعه مرة واحدة', async () => {
    const { rep, body } = await createRep('generate');

    const res = await call('POST', `/api/reps/${rep.id}/password/generate`, { token: adminToken });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');

    const data = res.body.data as { id: string; username: string; password: string };
    expect(data.id).toBe(rep.id);
    expect(data.username).toBe(rep.username);
    expect(typeof data.password).toBe('string');
    expect(data.password).toHaveLength(16);
    expect(data.password).toMatch(/[a-z]/);
    expect(data.password).toMatch(/[A-Z]/);
    expect(data.password).toMatch(/[0-9]/);
    expect(data.password).toMatch(/[!@#$%&*?]/);
    expect(data.password).not.toBe(body.password);
    // ما فيش hash في الاستجابة، ولا اسم الحقل أصلًا.
    expect(JSON.stringify(res.body).toLowerCase()).not.toContain('passwordhash');

    // المخزّن hash bcrypt، مش الباسورد نفسه.
    const stored = await prisma.user.findUnique({ where: { id: rep.userId } });
    expect(stored?.passwordHash).not.toBe(data.password);
    expect(stored?.passwordHash.startsWith('$2')).toBe(true);
    const bcrypt = await import('bcryptjs');
    expect(await bcrypt.compare(data.password, stored!.passwordHash)).toBe(true);

    // القديم يتوقف، والجديد يدخل.
    expect((await loginAs(rep.username, body.password)).status).toBe(401);
    expect((await loginAs(rep.username, data.password)).status).toBe(200);
  });

  it('كل استدعاء يولّد باسورد مختلف، والقديم يتوقف بعد كل مرة', async () => {
    const { rep } = await createRep('twice');

    const first = await call('POST', `/api/reps/${rep.id}/password/generate`, { token: adminToken });
    const second = await call('POST', `/api/reps/${rep.id}/password/generate`, { token: adminToken });
    const firstPassword = (first.body.data as { password: string }).password;
    const secondPassword = (second.body.data as { password: string }).password;

    expect(firstPassword).not.toBe(secondPassword);
    expect((await loginAs(rep.username, firstPassword)).status).toBe(401);
    expect((await loginAs(rep.username, secondPassword)).status).toBe(200);
  });

  it('يسجّل التغيير في سجل الحركة من غير الباسورد', async () => {
    const { rep } = await createRep('audit');
    const res = await call('POST', `/api/reps/${rep.id}/password/generate`, { token: adminToken });
    const password = (res.body.data as { password: string }).password;

    const log = await prisma.auditLog.findFirst({
      where: { entity: 'user', entityId: rep.userId, action: 'reset_password' },
      orderBy: { at: 'desc' },
    });
    expect(log).not.toBeNull();
    expect(log?.userId).toBe(adminUserId);
    expect(String(log?.newValue)).toContain(rep.username);
    expect(String(log?.newValue)).not.toContain(password);
    expect(String(log?.oldValue ?? '')).not.toContain(password);

    // والسطر يتقرأ عربي في سجل الحركة، من غير أي كود إنجليزي خام.
    const { auditDetailText, auditActionLabel } = await import('../backend/src/lib/auditLabels');
    expect(auditActionLabel('reset_password')).toBe('تغيير كلمة مرور');
    const line = auditDetailText(log?.oldValue ?? null, log?.newValue ?? null);
    expect(line).toContain('اسم المستخدم: ' + rep.username);
    expect(line).toContain('كلمة مرور مولّدة: نعم');
  });

  it('الباسورد المولّد مش بيرجع في أي GET بعد كده', async () => {
    const { rep } = await createRep('afterget');
    const res = await call('POST', `/api/reps/${rep.id}/password/generate`, { token: adminToken });
    const password = (res.body.data as { password: string }).password;

    for (const path of ['/api/reps', `/api/reps/${rep.id}`]) {
      const get = await call('GET', path, { token: adminToken });
      expect(get.status).toBe(200);
      expect(JSON.stringify(get.body)).not.toContain(password);
    }
  });

  it('المندوب ما يقدرش يولّد باسورد، وبدون دخول 401، ومندوب غير موجود 404', async () => {
    const { rep } = await createRep('forbidden');

    expect(
      (await call('POST', `/api/reps/${rep.id}/password/generate`, { token: repToken })).status
    ).toBe(403);
    expect((await call('POST', `/api/reps/${rep.id}/password/generate`)).status).toBe(401);

    const missing = await call(
      'POST',
      '/api/reps/00000000-0000-4000-8000-000000000000/password/generate',
      { token: adminToken }
    );
    expect(missing.status).toBe(404);
  });
});

describe('تعديل اسم الدخول', () => {
  it('يغيّر الاسم فيدخل بيه المندوب، والقديم يتوقف، وكلمة المرور ما تتغيرش', async () => {
    const { rep, body } = await createRep('rename');
    const next = `renamed-${RUN_ID}`;

    const res = await call('PATCH', `/api/reps/${rep.id}/username`, {
      token: adminToken,
      body: { username: next },
    });
    expect(res.status).toBe(200);
    expect((res.body.data as { username: string }).username).toBe(next);

    const stored = await prisma.user.findUnique({ where: { id: rep.userId } });
    expect(stored?.username).toBe(next);
    expect(stored?.passwordHash.startsWith('$2')).toBe(true);

    expect((await loginAs(rep.username, body.password)).status).toBe(401);
    const login = await loginAs(next, body.password);
    expect(login.status).toBe(200);
    expect((login.body.data as { user: { repId: string } }).user.repId).toBe(rep.id);

    const log = await prisma.auditLog.findFirst({
      where: { entity: 'user', entityId: rep.userId, action: 'update' },
      orderBy: { at: 'desc' },
    });
    expect(String(log?.oldValue)).toContain(rep.username);
    expect(String(log?.newValue)).toContain(next);
  });

  it('يخزّن الاسم بحروف صغيرة زي مسار الإنشاء', async () => {
    const { rep } = await createRep('case');
    const mixed = `Mixed-${RUN_ID}`;
    const res = await call('PATCH', `/api/reps/${rep.id}/username`, {
      token: adminToken,
      body: { username: mixed },
    });
    expect(res.status).toBe(200);
    expect((res.body.data as { username: string }).username).toBe(mixed.toLowerCase());
  });

  it('يرفض اسمًا محجوزًا واسمًا غير صالح', async () => {
    const first = await createRep('taken-a');
    const second = await createRep('taken-b');

    const conflict = await call('PATCH', `/api/reps/${second.rep.id}/username`, {
      token: adminToken,
      body: { username: first.rep.username },
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.field).toBe('username');

    for (const bad of ['ab', 'has space', 'عربي', 'x'.repeat(33)]) {
      const res = await call('PATCH', `/api/reps/${second.rep.id}/username`, {
        token: adminToken,
        body: { username: bad },
      });
      expect(res.status).toBe(400);
      expect(res.body.field).toBe('username');
    }

    // ما اتغيرش حاجة بعد الرفض.
    const stored = await prisma.user.findUnique({ where: { id: second.rep.userId } });
    expect(stored?.username).toBe(second.rep.username);
  });

  it('نفس الاسم الحالي بيرجع 200 من غير ما يكتب سطر في السجل', async () => {
    const { rep } = await createRep('same');
    const before = await prisma.auditLog.count({ where: { entityId: rep.userId } });
    const res = await call('PATCH', `/api/reps/${rep.id}/username`, {
      token: adminToken,
      body: { username: rep.username },
    });
    expect(res.status).toBe(200);
    expect(await prisma.auditLog.count({ where: { entityId: rep.userId } })).toBe(before);
  });

  it('المندوب ما يقدرش يغيّر اسم دخول، وبدون دخول 401، ومندوب غير موجود 404', async () => {
    const { rep } = await createRep('noforbidden');
    expect(
      (
        await call('PATCH', `/api/reps/${rep.id}/username`, {
          token: repToken,
          body: { username: `hijack-${RUN_ID}` },
        })
      ).status
    ).toBe(403);
    expect(
      (await call('PATCH', `/api/reps/${rep.id}/username`, { body: { username: `anon-${RUN_ID}` } }))
        .status
    ).toBe(401);
    expect(
      (
        await call('PATCH', '/api/reps/00000000-0000-4000-8000-000000000000/username', {
          token: adminToken,
          body: { username: `ghost-${RUN_ID}` },
        })
      ).status
    ).toBe(404);
  });
});
