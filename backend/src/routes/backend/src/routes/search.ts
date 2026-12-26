import { Router } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { storedDay } from '../lib/day';

const router = Router();
router.use(requireAuth);

/** البحث بيبدأ من حرفين: حرف واحد بيرجّع نص القاعدة تقريبًا. */
export const SEARCH_MIN_LENGTH = 2;

/** أقصى عدد نتايج لكل نوع، فالقائمة المنسدلة تفضل قائمة مش تقريرًا. */
export const SEARCH_PER_TYPE = 5;

export type SearchType = 'customer' | 'offer' | 'opportunity' | 'district' | 'note' | 'task';

export type SearchHit = {
  id: string;
  type: SearchType;
  title: string;
  description: string;
  path: string;
};

export type SearchGroup = { type: SearchType; results: SearchHit[] };

/**
 * حالات العرض والفرصة والملاحظة بعربي في وصف النتيجة.
 *
 * الشاشات ليها خرائطها لأنها بتعرض شارات وألوان؛ الوصف هنا جملة واحدة، فمحتاج
 * تسمية واحدة لكل كود. نفس كلمات الواجهة (مسودة، عرض مُرسل، معتمد…).
 */
const STATUS_LABELS: Record<string, string> = {
  draft: 'مسودة',
  sent: 'مُرسل',
  followup_1: 'متابعة أولى',
  followup_2: 'متابعة ثانية',
  followup_3: 'متابعة ثالثة',
  approved: 'معتمد',
  rejected: 'مرفوض',
  opportunity: 'فرصة',
  lead: 'عميل محتمل',
  offer_sent: 'عرض مُرسل',
  upcoming: 'قادمة',
  due: 'مستحقة',
  late: 'متأخرة',
  done: 'منجزة',
};

const statusLabel = (status: string): string => STATUS_LABELS[status] ?? status;

/** 84000 -> "84,000": نفس تنسيق الأرقام في الشاشات (لاتيني ومجمّع). */
function moneyText(value: unknown): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '0';
  const digits = Number.isInteger(amount) ? 0 : 2;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}

/** "2026-12-28" -> "28/12/2026": ميلادي بأرقام لاتينية زي باقي الشاشات. */
function dateText(day: string): string {
  const [year, month, date] = day.split('-');
  return `${date}/${month}/${year}`;
}

const contains = (needle: string): Prisma.StringFilter => ({
  contains: needle,
  mode: 'insensitive',
});

/**
 * البحث العام في الهيدر: اسم واحد يرجّع العميل وعرضه وفرصته وحيّه وتذكرته
 * ومهمته، كل نوع في مجموعة لوحده عشان الشاشة تجمّعهم.
 *
 * الصلاحيات هي نفس قاعدة كل الشاشات: المندوب بيشوف اللي بتاعه بس (العملاء
 * والعروض والفرص والأحياء والمهام بمعرّف المندوب، والملاحظات بكاتبها)،
 * والمدير بيشوف الكل. الفلترة على السيرفر، مش على العميل.
 *
 * النتيجة بتشيل مسار الصفحة اللي بتتفتح عليها: العرض صفحته، والفرصة بتتفتح
 * بـ?focus، والعميل اللي لسه من غير عرض بيروح لقايمة العملاء بنفس الاسم.
 */
router.get('/', async (req, res) => {
  const auth = req.auth!;
  const needle = String(req.query.q ?? '').trim();
  const ownOnly = auth.role !== 'admin';
  const repId = auth.repId ?? '__none__';

  // حرف واحد أو فراغ: مفيش استعلام على القاعدة أصلًا.
  if (needle.length < SEARCH_MIN_LENGTH) {
    res.json({ success: true, data: { query: needle, total: 0, groups: [] as SearchGroup[] } });
    return;
  }

  const [customers, offers, opportunities, districts, notes, tasks] = await Promise.all([
    prisma.lead.findMany({
      where: {
        ...(ownOnly ? { repId } : {}),
        OR: [{ clientName: contains(needle) }, { phone: { contains: needle } }],
      },
      orderBy: { createdAt: 'desc' },
      take: SEARCH_PER_TYPE,
      include: {
        district: { select: { name: true } },
        offers: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, offerNo: true, status: true },
        },
      },
    }),
    prisma.offer.findMany({
      where: {
        hidden: false,
        AND: [
          ownOnly ? { lead: { repId } } : {},
          {
            OR: [
              { offerNo: contains(needle) },
              { lead: { is: { clientName: contains(needle) } } },
              { lead: { is: { phone: { contains: needle } } } },
            ],
          },
        ],
      },
      orderBy: [{ offerDate: 'desc' }, { createdAt: 'desc' }],
      take: SEARCH_PER_TYPE,
      include: {
        lead: { select: { clientName: true, phone: true } },
      },
    }),
    prisma.opportunity.findMany({
      where: {
        hidden: false,
        AND: [
          ownOnly ? { repId } : {},
          {
            OR: [
              { name: contains(needle) },
              { district: { is: { name: contains(needle) } } },
              { lead: { is: { clientName: contains(needle) } } },
              { lead: { is: { phone: { contains: needle } } } },
            ],
          },
        ],
      },
      orderBy: [{ visitDate: 'desc' }, { createdAt: 'desc' }],
      take: SEARCH_PER_TYPE,
      include: { district: { select: { name: true } } },
    }),
    prisma.district.findMany({
      where: {
        removedAt: null,
        ...(ownOnly ? { repId } : {}),
        OR: [{ name: contains(needle) }, { city: contains(needle) }],
      },
      orderBy: { name: 'asc' },
      take: SEARCH_PER_TYPE,
    }),
    prisma.note.findMany({
      where: {
        AND: [
          ownOnly ? { creator: { rep: { id: repId } } } : {},
          {
            OR: [
              { requiredAction: contains(needle) },
              { clientName: contains(needle) },
              { phone: { contains: needle } },
            ],
          },
        ],
      },
      orderBy: { reminderDate: 'asc' },
      take: SEARCH_PER_TYPE,
    }),
    // «المهام» هي خطة الأسبوع: الأحياء اللي عليها تاريخ زيارة مجدولة.
    prisma.district.findMany({
      where: {
        removedAt: null,
        plannedVisitDate: { not: null },
        ...(ownOnly ? { repId } : {}),
        OR: [{ name: contains(needle) }, { city: contains(needle) }],
      },
      orderBy: { plannedVisitDate: 'asc' },
      take: SEARCH_PER_TYPE,
    }),
  ]);

  const customerHits: SearchHit[] = customers.map((lead) => {
    const name = lead.clientName.trim() || lead.phone;
    const latestOffer = lead.offers[0] ?? null;
    return {
      id: lead.id,
      type: 'customer',
      title: name,
      description: [`جوال ${lead.phone}`, `حي ${lead.district.name}`].join(' · '),
      // العميل اللي عليه عرض اتفتح عنده العرض نفسه، واللي لسه محتمل بيروح
      // لقايمة العملاء بنفس الاسم — نفس مسار الشاشات الموجود.
      path: latestOffer ? `/offers/${latestOffer.id}` : `/leads?q=${encodeURIComponent(name)}`,
    };
  });

  const offerHits: SearchHit[] = offers.map((offer) => ({
    id: offer.id,
    type: 'offer',
    title: `${offer.offerNo} — ${offer.lead.clientName}`,
    description: [
      `${moneyText(offer.amount)} ر.س`,
      statusLabel(offer.status),
      dateText(storedDay(offer.offerDate)),
    ].join(' · '),
    path: `/offers/${offer.id}`,
  }));

  const opportunityHits: SearchHit[] = opportunities.map((opportunity) => ({
    id: opportunity.id,
    type: 'opportunity',
    title: opportunity.name,
    description: [
      statusLabel(opportunity.status),
      `حي ${opportunity.district.name}`,
      dateText(storedDay(opportunity.visitDate)),
    ].join(' · '),
    path: `/opportunities?focus=${opportunity.id}`,
  }));

  const districtHits: SearchHit[] = districts.map((district) => ({
    id: district.id,
    type: 'district',
    title: district.name,
    description: [
      district.city,
      district.plannedVisitDate ? `زيارة ${dateText(storedDay(district.plannedVisitDate))}` : null,
    ]
      .filter(Boolean)
      .join(' · '),
    path: '/districts',
  }));

  const noteHits: SearchHit[] = notes.map((note) => {
    const action = note.requiredAction.trim();
    return {
      id: note.id,
      type: 'note',
      title: action.length > 70 ? `${action.slice(0, 70)}…` : action,
      description: [
        note.clientName.trim() || 'بدون عميل',
        dateText(storedDay(note.reminderDate)),
        statusLabel(note.status),
      ].join(' · '),
      path: '/notes',
    };
  });

  const taskHits: SearchHit[] = tasks.map((district) => ({
    id: district.id,
    type: 'task',
    title: district.name,
    description: [
      'مهمة زيارة',
      district.city,
      dateText(storedDay(district.plannedVisitDate as Date)),
    ].join(' · '),
    path: '/plan-week',
  }));

  // الترتيب ثابت: العميل الأول (هو اللي بيدور عليه غالبًا)، وبعده المستندات.
  const allGroups: SearchGroup[] = [
    { type: 'customer', results: customerHits },
    { type: 'offer', results: offerHits },
    { type: 'opportunity', results: opportunityHits },
    { type: 'district', results: districtHits },
    { type: 'note', results: noteHits },
    { type: 'task', results: taskHits },
  ];
  const groups = allGroups.filter((group) => group.results.length > 0);

  const total = groups.reduce((sum, group) => sum + group.results.length, 0);

  res.json({ success: true, data: { query: needle, total, groups } });
});

export default router;
