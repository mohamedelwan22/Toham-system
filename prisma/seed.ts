import '../backend/src/lib/env';
import bcrypt from 'bcryptjs';
import { PrismaClient, Prisma } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  // كلمة سر الأدمن مالهاش قيمة افتراضية في الكود: أي نشر بكلمة سر معروفة
  // معناه باب مفتوح. بتتقرأ من البيئة، والسكربت بيقف لو مش موجودة.
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!adminPassword || adminPassword.length < 10) {
    console.error(
      'SEED_ADMIN_PASSWORD غير مضبوط أو أقصر من ١٠ حروف. حطّه في .env قبل npm run db:seed.'
    );
    process.exit(1);
  }
  const repPassword = process.env.SEED_REP_PASSWORD;
  if (!repPassword || repPassword.length < 10) {
    console.error(
      'SEED_REP_PASSWORD غير مضبوط أو أقصر من ١٠ حروف. حطّه في .env قبل npm run db:seed.'
    );
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(adminPassword, 10);

  const admin = await prisma.user.upsert({
    where: { username: 'admin' },
    update: {},
    create: {
      name: 'مدير النظام',
      phone: '0500000000',
      role: 'admin',
      username: 'admin',
      passwordHash,
    },
  });

  const repUser = await prisma.user.upsert({
    where: { username: 'mostafa' },
    update: {},
    create: {
      name: 'مصطفى كامل',
      phone: '0500000001',
      role: 'rep',
      username: 'mostafa',
      passwordHash: await bcrypt.hash(repPassword, 10),
    },
  });

  const rep = await prisma.rep.upsert({
    where: { userId: repUser.id },
    update: {},
    create: {
      userId: repUser.id,
      name: 'مصطفى كامل',
      phone: '0500000001',
    },
  });

  const seedDate = new Date();
  await prisma.target.upsert({
    where: { representativeId_year_month: { representativeId: rep.id, year: seedDate.getFullYear(), month: seedDate.getMonth() + 1 } },
    update: {},
    create: { representativeId: rep.id, year: seedDate.getFullYear(), month: seedDate.getMonth() + 1, targetAmount: new Prisma.Decimal('600000.00') },
  });

  const districtNames = ['العليا', 'الملز', 'النرجس', 'الورود', 'المروج'];
  const districts = [];
  for (const name of districtNames) {
    const existing = await prisma.district.findFirst({ where: { name, repId: rep.id } });
    const district =
      existing ??
      (await prisma.district.create({
        data: {
          name,
          city: 'الرياض',
          targetDate: new Date(),
          plannedVisitDate: name === 'النرجس' ? new Date() : null,
          repId: rep.id,
        },
      }));
    districts.push(district);
  }

  const existingOpps = await prisma.opportunity.count({ where: { repId: rep.id } });
  if (existingOpps === 0) {
    const seed = [
      { name: 'فندق تحت الإنشاء', d: 1, status: 'opportunity' as const },
      { name: 'مؤسسة النخبة للتجارة', d: 0, status: 'offer_sent' as const },
      { name: 'مجمع الواحة السكني', d: 2, status: 'approved' as const },
      { name: 'شركة أفق للمقاولات', d: 3, status: 'rejected' as const },
      { name: 'مدارس الرواد الأهلية', d: 4, status: 'lead' as const },
    ];

    for (const item of seed) {
      const opp = await prisma.opportunity.create({
        data: {
          name: item.name,
          districtId: districts[item.d].id,
          visitDate: new Date(),
          result: 'زيارة أولى، العميل مهتم بالأنظمة',
          repId: rep.id,
          status: item.status,
        },
      });

      if (item.status !== 'opportunity') {
        const lead = await prisma.lead.create({
          data: {
            clientName: item.name,
            phone: '0512345678',
            repId: rep.id,
            districtId: districts[item.d].id,
          },
        });
        await prisma.opportunity.update({ where: { id: opp.id }, data: { leadId: lead.id } });

        const offer = await prisma.offer.create({
          data: {
            offerNo: `OF-2026-${String(110 + item.d).padStart(4, '0')}`,
            leadId: lead.id,
            amount: new Prisma.Decimal(String(40000 + item.d * 11000)),
            offerDate: new Date(),
            sentAt: item.status === 'lead' ? null : new Date(Date.now() - 76 * 3600 * 1000),
            status: item.status === 'lead' ? 'draft' : item.status === 'approved' ? 'approved' : item.status === 'rejected' ? 'rejected' : 'sent',
          },
        });

        if (item.status === 'approved') {
          await prisma.approval.create({
            data: {
              offerId: offer.id,
              approvedAt: new Date(),
              approvedAmount: new Prisma.Decimal('84000.00'),
              installmentsCount: 3,
            },
          });
        }
      }
    }
  }

  console.log('seeded:', { admin: admin.username, rep: rep.name, districts: districts.length });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
