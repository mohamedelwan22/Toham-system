/**
 * ترحيل بيانات: بعد ما الرفض بقى يرجّع الفرصة لقائمة الفرص بدل ما يعلّمها
 * «مرفوضة»، الصفوف القديمة اللي لسه على `rejected` بتفضل مخفية للأبد. السكربت
 * ده بيرجّعها مرة واحدة، وبيرجّع كمان الفرص اللي اتخفت مع الرفض القديم.
 *
 * التشغيل: npx tsx prisma/backfill-rejected-opportunities.ts
 */
import { PrismaClient } from '@prisma/client';

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  const stale = await prisma.opportunity.findMany({
    where: { status: 'rejected' },
    select: { id: true, name: true },
  });
  if (stale.length === 0) {
    console.log('لا توجد فرص بحالة «مرفوض» — لا يوجد ما يُرحَّل.');
    await prisma.$disconnect();
    return;
  }
  const result = await prisma.opportunity.updateMany({
    where: { status: 'rejected' },
    data: { status: 'opportunity', hidden: false },
  });
  console.log(`تم ترحيل ${result.count} فرصة من «مرفوض» إلى «فرصة».`);
  for (const row of stale.slice(0, 20)) console.log(` - ${row.name}`);
  await prisma.$disconnect();
}

void main();
