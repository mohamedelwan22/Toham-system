import { Router } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { storedDay } from '../lib/day';
import { phonesWithRejection } from '../lib/customerHistory';

const router = Router();
router.use(requireAuth);

/**
 * صفحة «العملاء المحتملين».
 *
 * العميل المحتمل هو الفرصة اللي اتحوّلت بعد ما اتكتب اسم العميل وجواله.
 * بتفضل هنا طول ما مفيش عرض اتبعت: أول ما العرض يتعلّم «تم الإرسال»
 * حالة الفرصة تبقى offer_sent فتخرج من هنا وتظهر في «عروض السعر».
 * ولو العرض اترفض، الفرصة ترجع «فرصة» وتخرج من هنا كمان، وترجع تاني
 * لما المندوب يحوّلها من جديد.
 */
router.get('/', async (req, res) => {
  const auth = req.auth!;
  const needle = String(req.query.q ?? '').trim();
  const current = Math.max(1, Number(req.query.page ?? 1) || 1);
  const take = 20;

  const where: Prisma.LeadWhereInput = {
    opportunity: { is: { status: 'lead', hidden: false } },
  };
  if (auth.role !== 'admin') where.repId = auth.repId ?? '__none__';
  if (needle) {
    where.OR = [
      { clientName: { contains: needle, mode: 'insensitive' } },
      { phone: { contains: needle } },
      { opportunity: { is: { name: { contains: needle, mode: 'insensitive' } } } },
    ];
  }

  const [leads, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (current - 1) * take,
      take,
      include: {
        district: { select: { id: true, name: true } },
        opportunity: { select: { id: true, name: true, visitDate: true } },
        offers: {
          orderBy: { createdAt: 'desc' },
          select: { id: true, offerNo: true, status: true, amount: true, createdAt: true },
        },
      },
    }),
    prisma.lead.count({ where }),
  ]);

  const rejectedPhones = await phonesWithRejection(
    leads.map((lead) => lead.phone),
    auth.role === 'admin' ? null : auth.repId
  );

  res.json({
    success: true,
    data: {
      rows: leads.map((lead) => ({
        id: lead.id,
        clientName: lead.clientName,
        phone: lead.phone,
        districtId: lead.districtId,
        districtName: lead.district?.name ?? '—',
        opportunityId: lead.opportunity?.id ?? null,
        opportunityName: lead.opportunity?.name ?? null,
        visitDate: lead.opportunity ? storedDay(lead.opportunity.visitDate) : null,
        createdAt: lead.createdAt,
        offersCount: lead.offers.length,
        latestOffer: lead.offers[0]
          ? {
              id: lead.offers[0].id,
              offerNo: lead.offers[0].offerNo,
              status: lead.offers[0].status,
              amount: Number(lead.offers[0].amount),
            }
          : null,
        rejectedBefore: rejectedPhones.has(lead.phone),
      })),
      total,
      page: current,
      pages: Math.max(1, Math.ceil(total / take)),
    },
  });
});

export default router;
