import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import ExcelJS from 'exceljs';
import { config as loadEnv } from 'dotenv';

// Load database settings before anything imports Prisma.
if (existsSync('.env.test')) {
  loadEnv({ path: '.env.test' });
} else if (existsSync('.env')) {
  loadEnv({ path: '.env' });
}

/**
 * التصدير الكامل لازم يقول لما يقطع.
 *
 * الاختبار بيحط الحد على ٢ (من البيئة، مش من الكود الإنتاجي)، بيزوّد بيانات
 * أكتر من الحد، وبيقرا الملف الناتج: لازم يلاقي شيت «ملاحظة» مكتوب فيه اسم
 * الشيت اللي اتقطع. الريجريشن اللي اتصلح كان بيقطع بصمت لأن الأعلام كانت
 * بتتحسب بعد القص، فالاختبار ده بيفشل لو رجع تاني.
 */

const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const TODAY = new Date().toISOString().slice(0, 10);
const LIMIT = 2;

type PrismaClient = (typeof import('../backend/src/lib/prisma'))['prisma'];

let server: Server;
let baseUrl: string;
let prisma: PrismaClient;
let adminUserId = '';
const noteIds: string[] = [];

beforeAll(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'export-limit.test.ts needs a database. Set DATABASE_URL (see .env.test.example) and run `npm run db:push` against it first.'
    );
  }

  process.env.FULL_EXPORT_LIMIT = String(LIMIT);

  const { app } = await import('../backend/src/index');
  const { signToken } = await import('../backend/src/lib/jwt');
  const prismaModule = await import('../backend/src/lib/prisma');
  prisma = prismaModule.prisma;

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const admin = await prisma.user.create({
    data: {
      name: `Export Test Admin ${RUN_ID}`,
      phone: `+2010001${RUN_ID}`.slice(0, 20),
      role: 'admin',
      username: `export-test-${RUN_ID}`,
      passwordHash: 'not-used-tokens-are-signed-directly',
      status: 'active',
    },
  });
  adminUserId = admin.id;
  (server as unknown as { token: string }).token = signToken({
    userId: admin.id,
    role: 'admin',
    repId: null,
    name: admin.name,
  });

  // ثلاث تذاكر: أكتر من الحد بواحدة، فالقطع لازم يحصل.
  for (let index = 1; index <= LIMIT + 1; index += 1) {
    const note = await prisma.note.create({
      data: {
        clientName: `عميل تصدير ${index} ${RUN_ID}`,
        phone: '0500000000',
        requiredAction: `إجراء ${index}`,
        reminderDate: new Date(`${TODAY}T00:00:00.000Z`),
        status: 'upcoming',
        createdBy: admin.id,
      },
    });
    noteIds.push(note.id);
  }
});

afterAll(async () => {
  delete process.env.FULL_EXPORT_LIMIT;
  if (prisma) {
    if (noteIds.length > 0) await prisma.note.deleteMany({ where: { id: { in: noteIds } } });
    if (adminUserId) {
      await prisma.auditLog.deleteMany({ where: { userId: adminUserId } });
      await prisma.user.deleteMany({ where: { id: adminUserId } });
    }
    await prisma.$disconnect();
  }
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe('full export truncation notice', () => {
  it('writes a notice sheet naming the truncated sheet instead of cutting silently', async () => {
    const token = (server as unknown as { token: string }).token;
    const res = await fetch(`${baseUrl}/api/exports/full.xlsx`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);

    const buffer = Buffer.from(await res.arrayBuffer());
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);

    const notice = workbook.getWorksheet('ملاحظة');
    expect(notice, 'notice sheet must exist when a sheet is truncated').toBeTruthy();

    const noticeText = (notice as ExcelJS.Worksheet).getSheetValues().flat().join(' ');
    expect(noticeText).toContain('الملف مقطوع');
    expect(noticeText).toContain('التذاكر');

    // الصفوف نفسها بقت عند الحد: رأس + صفين.
    const notesSheet = workbook.getWorksheet('الملاحظات');
    expect(notesSheet, 'notes sheet must exist').toBeTruthy();
    expect((notesSheet as ExcelJS.Worksheet).rowCount).toBe(LIMIT + 1);
  });
});
