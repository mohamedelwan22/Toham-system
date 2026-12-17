import { Router } from 'express';
import ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { dayBound } from '../lib/day';

const router = Router();

// T054 / T057 / T059: تصدير Excel للإدارة فقط. الملف يُبنى من نفس الجداول التي
// تقرأ منها الشاشات وبنفس الفلاتر، فلا يخرج رقم في ملف لا يظهر على الشاشة.
router.use(requireAuth, requireAdmin);

const DATE_FORMAT = 'dd/mm/yyyy';

type Filters = {
  from?: string;
  to?: string;
  repId?: string;
};

function readFilters(query: Record<string, unknown>): Filters {
  const pick = (key: string): string | undefined => {
    const value = query[key];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
  };
  return { from: pick('from'), to: pick('to'), repId: pick('repId') };
}

function dateRange(filters: Filters): { gte?: Date; lte?: Date } | undefined {
  if (!filters.from && !filters.to) return undefined;
  return {
    ...(filters.from ? { gte: dayBound(filters.from) } : {}),
    ...(filters.to ? { lte: dayBound(filters.to) } : {}),
  };
}

/** عمود تاريخ حقيقي في Excel: يُقرأ ويُفلتر كتاريخ، لا كنص. */
function dateColumn(header: string, key: string, width = 14): Partial<ExcelJS.Column> {
  return { header, key, width, style: { numFmt: DATE_FORMAT } };
}

function moneyColumn(header: string, key: string): Partial<ExcelJS.Column> {
  return { header, key, width: 16, style: { numFmt: '#,##0.00' } };
}

function makeSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  columns: Partial<ExcelJS.Column>[]
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(name, { views: [{ rightToLeft: true }] });
  sheet.columns = columns;
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).alignment = { vertical: 'middle' };
  sheet.views = [{ rightToLeft: true, state: 'frozen', ySplit: 1 }];
  return sheet;
}

const STATUS_LABELS: Record<string, string> = {
  opportunity: 'فرصة',
  lead: 'عميل محتمل',
  offer_sent: 'عرض مُرسل',
  approved: 'معتمد',
  rejected: 'مرفوض',
  draft: 'مسودة',
  sent: 'مُرسل',
  followup_1: 'متابعة ١',
  followup_2: 'متابعة ٢',
  followup_3: 'متابعة ٣',
  upcoming: 'قادمة',
  due: 'مستحقة',
  late: 'متأخرة',
  done: 'منجزة',
};

const label = (value: string | null | undefined): string =>
  value ? (STATUS_LABELS[value] ?? value) : '';

/**
 * GET /api/exports/full.xlsx — ملف واحد بخمس شيتات.
 *
 * الفرص والعروض والمعتمدة والدفعات والملاحظات، كل شيت بعناوين عربية، والتواريخ
 * تواريخ Excel حقيقية. الفلاتر (من/إلى/المندوب) تُطبَّق على كل شيت بنفس معناها
 * على الشاشة.
 */
router.get('/full.xlsx', async (req, res) => {
  const filters = readFilters(req.query as Record<string, unknown>);
  const range = dateRange(filters);
  const repScope = filters.repId ? { repId: filters.repId } : {};

  // حد واضح للتصدير الكامل: الملف ما يحمّلش الداتابيز كلها في الذاكرة،
  // ولو اتقطع بيقول ده في شيت «ملاحظة» بدل ما يسيب المستخدم فاضي.
  // الحد ثابت ٢٠٠٠٠ في التشغيل. في الاختبار بس ينفع يتصغّر من البيئة عشان
  // التيست يثبت إن شيت «ملاحظة» بيتكتب لما القص يحصل فعلًا.
  const FULL_EXPORT_LIMIT =
    process.env.NODE_ENV === 'test' ? Number(process.env.FULL_EXPORT_LIMIT ?? 20000) : 20000;
  const take = FULL_EXPORT_LIMIT + 1;

  const [opportunities, offers, approvals, payments, notes] = await Promise.all([
    prisma.opportunity.findMany({
      take,
      where: { ...repScope, ...(range ? { visitDate: range } : {}) },
      orderBy: { visitDate: 'desc' },
      include: { district: { select: { name: true, city: true } }, rep: { select: { name: true } } },
    }),
    prisma.offer.findMany({
      take,
      where: {
        ...(filters.repId ? { lead: { repId: filters.repId } } : {}),
        ...(range ? { offerDate: range } : {}),
      },
      orderBy: { offerDate: 'desc' },
      include: {
        lead: {
          select: {
            clientName: true,
            phone: true,
            rep: { select: { name: true } },
            opportunity: { select: { name: true } },
          },
        },
      },
    }),
    prisma.approval.findMany({
      take,
      where: {
        ...(filters.repId ? { offer: { lead: { repId: filters.repId } } } : {}),
        ...(range ? { approvedAt: range } : {}),
      },
      orderBy: { approvedAt: 'desc' },
      include: {
        offer: {
          select: {
            offerNo: true,
            lead: { select: { clientName: true, rep: { select: { name: true } } } },
            payments: { select: { amount: true } },
          },
        },
      },
    }),
    prisma.payment.findMany({
      take,
      where: {
        ...(filters.repId ? { offer: { lead: { repId: filters.repId } } } : {}),
        ...(range ? { date: range } : {}),
      },
      orderBy: { date: 'desc' },
      include: {
        offer: {
          select: { offerNo: true, lead: { select: { clientName: true, rep: { select: { name: true } } } } },
        },
      },
    }),
    prisma.note.findMany({
      take,
      where: {
        ...(filters.repId ? { creator: { rep: { id: filters.repId } } } : {}),
        ...(range ? { reminderDate: range } : {}),
      },
      orderBy: { reminderDate: 'desc' },
      include: {
        offer: { select: { offerNo: true } },
        creator: { select: { name: true } },
      },
    }),
  ]);

  // الأعلام بتتحسب من نتيجة الاستعلام (limit+1) قبل أي قص، وإلا الشرط
  // اللي بيكتب شيت «ملاحظة» مستحيل يتحقق.
  const truncatedSheets = [
    opportunities.length > FULL_EXPORT_LIMIT ? 'الفرص' : null,
    offers.length > FULL_EXPORT_LIMIT ? 'العروض' : null,
    approvals.length > FULL_EXPORT_LIMIT ? 'التعميدات' : null,
    payments.length > FULL_EXPORT_LIMIT ? 'الدفعات' : null,
    notes.length > FULL_EXPORT_LIMIT ? 'التذاكر' : null,
  ].filter(Boolean) as string[];
  for (const list of [opportunities, offers, approvals, payments, notes]) {
    if (list.length > FULL_EXPORT_LIMIT) list.length = FULL_EXPORT_LIMIT;
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'TOHAM SAFETY';
  workbook.created = new Date();

  const oppSheet = makeSheet(workbook, 'الفرص', [
    { header: 'الفرصة', key: 'name', width: 32 },
    { header: 'الحي', key: 'district', width: 18 },
    { header: 'المدينة', key: 'city', width: 14 },
    dateColumn('تاريخ الزيارة', 'visitDate'),
    { header: 'النتيجة', key: 'result', width: 40 },
    { header: 'الحالة', key: 'status', width: 14 },
    { header: 'المندوب', key: 'rep', width: 20 },
  ]);
  oppSheet.addRows(
    opportunities.map((row) => ({
      name: row.name,
      district: row.district.name,
      city: row.district.city,
      visitDate: row.visitDate,
      result: row.result,
      status: label(row.status),
      rep: row.rep.name,
    }))
  );

  const offerSheet = makeSheet(workbook, 'العروض', [
    { header: 'رقم العرض', key: 'offerNo', width: 16 },
    { header: 'العميل', key: 'client', width: 26 },
    { header: 'الجوال', key: 'phone', width: 14 },
    { header: 'الفرصة', key: 'opportunity', width: 28 },
    moneyColumn('المبلغ', 'amount'),
    { header: 'الحالة', key: 'status', width: 14 },
    dateColumn('تاريخ العرض', 'offerDate'),
    dateColumn('تاريخ الإرسال', 'sentAt'),
    { header: 'المندوب', key: 'rep', width: 20 },
  ]);
  offerSheet.addRows(
    offers.map((row) => ({
      offerNo: row.offerNo,
      client: row.lead.clientName,
      phone: row.lead.phone,
      opportunity: row.lead.opportunity?.name ?? '',
      amount: Number(row.amount),
      status: label(row.status),
      offerDate: row.offerDate,
      sentAt: row.sentAt ?? null,
      rep: row.lead.rep.name,
    }))
  );

  const approvalSheet = makeSheet(workbook, 'المعتمدة', [
    { header: 'رقم العرض', key: 'offerNo', width: 16 },
    { header: 'العميل', key: 'client', width: 26 },
    moneyColumn('المبلغ المعتمد', 'approvedAmount'),
    dateColumn('تاريخ الاعتماد', 'approvedAt'),
    { header: 'الأقساط', key: 'installments', width: 10 },
    moneyColumn('المحصّل', 'collected'),
    moneyColumn('المتبقي', 'remaining'),
    { header: 'المندوب', key: 'rep', width: 20 },
  ]);
  approvalSheet.addRows(
    approvals.map((row) => {
      const approved = Number(row.approvedAmount);
      const collected = row.offer.payments.reduce((sum, payment) => sum + Number(payment.amount), 0);
      return {
        offerNo: row.offer.offerNo,
        client: row.offer.lead.clientName,
        approvedAmount: approved,
        approvedAt: row.approvedAt,
        installments: row.installmentsCount,
        collected,
        remaining: Math.max(approved - collected, 0),
        rep: row.offer.lead.rep.name,
      };
    })
  );

  const paymentSheet = makeSheet(workbook, 'الدفعات', [
    { header: 'رقم العرض', key: 'offerNo', width: 16 },
    { header: 'العميل', key: 'client', width: 26 },
    { header: 'الدفعة', key: 'seq', width: 10 },
    dateColumn('التاريخ', 'date'),
    moneyColumn('المبلغ', 'amount'),
    { header: 'الطريقة', key: 'method', width: 18 },
    { header: 'ملاحظة', key: 'note', width: 30 },
    { header: 'المندوب', key: 'rep', width: 20 },
  ]);
  paymentSheet.addRows(
    payments.map((row) => ({
      offerNo: row.offer.offerNo,
      client: row.offer.lead.clientName,
      seq: row.seq,
      date: row.date,
      amount: Number(row.amount),
      method: row.method,
      note: row.note ?? '',
      rep: row.offer.lead.rep.name,
    }))
  );

  const noteSheet = makeSheet(workbook, 'الملاحظات', [
    { header: 'العميل', key: 'client', width: 26 },
    { header: 'الجوال', key: 'phone', width: 14 },
    { header: 'المطلوب', key: 'action', width: 40 },
    dateColumn('تاريخ التذكير', 'reminderDate'),
    { header: 'الحالة', key: 'status', width: 12 },
    { header: 'العرض', key: 'offerNo', width: 16 },
    { header: 'المندوب', key: 'rep', width: 20 },
  ]);
  noteSheet.addRows(
    notes.map((row) => ({
      client: row.clientName,
      phone: row.phone,
      action: row.requiredAction,
      reminderDate: row.reminderDate,
      status: label(row.status),
      offerNo: row.offer?.offerNo ?? '',
      rep: row.creator.name,
    }))
  );

  if (truncatedSheets.length > 0) {
    const noteSheetExtra = workbook.addWorksheet('ملاحظة');
    noteSheetExtra.addRow(['الملف مقطوع']);
    noteSheetExtra.addRow([
      `هذه الأوراق تحتوي على أكثر من ${FULL_EXPORT_LIMIT} صف وقد قُصّت: ${truncatedSheets.join('، ')}.`,
    ]);
    noteSheetExtra.addRow(['ضيّق الفترة أو المندوب لترى الباقي.']);
  }

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', 'attachment; filename="toham-full-export.xlsx"');
  await workbook.xlsx.write(res);
  res.end();
});

const ACTION_LABELS: Record<string, string> = {
  create: 'إنشاء',
  delete: 'حذف',
  hide: 'إخفاء',
  show: 'إظهار',
  disable: 'إيقاف حساب',
  enable: 'تفعيل حساب',
  set_target: 'تحديد مستهدف',
  reset_password: 'تغيير كلمة مرور',
  send: 'إرسال',
  followup: 'متابعة',
  approve: 'اعتماد',
  reject: 'رفض',
  payment: 'دفعة',
};

const ENTITY_LABELS: Record<string, string> = {
  user: 'حساب',
  target: 'مستهدف',
  offer: 'عرض',
  opportunity: 'فرصة',
  note: 'ملاحظة',
  district: 'حي',
};

/** القيمة المخزّنة JSON تُقرأ في الملف كما تُقرأ على الشاشة. */
function readableValue(raw: string | null): string {
  if (!raw) return '';
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object') return String(parsed);
    if (Array.isArray(parsed)) return parsed.map(String).join('، ');
    return Object.entries(parsed as Record<string, unknown>)
      .map(([key, value]) => `${key}: ${String(value)}`)
      .join(' · ');
  } catch {
    return raw;
  }
}

/**
 * GET /api/exports/audit.xlsx — سجل الحركة كاملًا بفلاتره (T057).
 *
 * نفس فلاتر شاشة السجل: الكيان والحركة والفترة. كل صف يقول مَن فعلها ووقتها
 * والقيمة قبل وبعد.
 */
router.get('/audit.xlsx', async (req, res) => {
  const filters = readFilters(req.query as Record<string, unknown>);
  const entity = typeof req.query.entity === 'string' ? req.query.entity : undefined;
  const action = typeof req.query.action === 'string' ? req.query.action : undefined;
  const range = dateRange(filters);

  // audit_log.userId معرّف مستخدم (users.id) مش معرّف مندوب (reps.id)،
  // فالفلتر بيحوّل الأول قبل ما يقارن.
  const repUserId = filters.repId
    ? (await prisma.rep.findUnique({ where: { id: filters.repId }, select: { userId: true } }))?.userId
    : null;

  const where: Prisma.AuditLogWhereInput = {
    ...(entity ? { entity } : {}),
    ...(action ? { action } : {}),
    ...(range ? { at: range } : {}),
    ...(filters.repId
      ? { OR: [{ userId: repUserId ?? '__none__' }, { entityId: filters.repId }] }
      : {}),
  };

  // سقف واضح: بنقرا صف زيادة عشان نعرف إن فيه اللي اتقطع، والملف بيقول
  // ده في آخره بدل ما يسيب المستخدم فاكر إنه شاف كل حاجة.
  const AUDIT_EXPORT_LIMIT = 5000;
  const rows = await prisma.auditLog.findMany({
    where,
    orderBy: { at: 'desc' },
    take: AUDIT_EXPORT_LIMIT + 1,
    include: { user: { select: { name: true, role: true } } },
  });
  const truncated = rows.length > AUDIT_EXPORT_LIMIT;
  if (truncated) rows.length = AUDIT_EXPORT_LIMIT;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'TOHAM SAFETY';
  workbook.created = new Date();

  const sheet = makeSheet(workbook, 'سجل الحركة', [
    { header: 'التاريخ والوقت', key: 'at', width: 20, style: { numFmt: 'dd/mm/yyyy hh:mm' } },
    { header: 'مَن', key: 'user', width: 22 },
    { header: 'الدور', key: 'role', width: 12 },
    { header: 'الحركة', key: 'action', width: 16 },
    { header: 'الكيان', key: 'entity', width: 14 },
    { header: 'قبل', key: 'before', width: 40 },
    { header: 'بعد', key: 'after', width: 40 },
  ]);
  sheet.addRows(
    rows.map((row) => ({
      at: row.at,
      user: row.user.name,
      role: row.user.role === 'admin' ? 'مدير' : 'مندوب',
      action: ACTION_LABELS[row.action] ?? row.action,
      entity: ENTITY_LABELS[row.entity] ?? row.entity,
      before: readableValue(row.oldValue),
      after: readableValue(row.newValue),
    }))
  );
  if (truncated) {
    sheet.addRow({
      at: new Date(),
      user: 'ملاحظة',
      role: '',
      action: 'الملف مقطوع',
      entity: '',
      before: '',
      after: `يحتوي الملف على أول ${AUDIT_EXPORT_LIMIT} حركة فقط. ضيّق الفترة أو الفلاتر لترى الباقي.`,
    });
  }

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', 'attachment; filename="toham-audit-log.xlsx"');
  await workbook.xlsx.write(res);
  res.end();
});

export default router;
