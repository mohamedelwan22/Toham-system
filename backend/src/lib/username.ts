import prisma from './prisma';
import type { Prisma } from '@prisma/client';

type UserWithRep = Prisma.UserGetPayload<{ include: { rep: true } }>;

/**
 * اسم الدخول: بيتخزن بحروف صغيرة وبيتقارن بحروف صغيرة (قرار المستخدم).
 *
 * «أحمد» و«Ahmed» و«AHMED» اسم واحد عند الناس، فلو اتسمحوا كأسماء مختلفة
 * بيبقى فيه حسابين لنفس الشخص وأحدهم بيدخل على شغل التاني. التوحيد هنا في
 * مكان واحد، وكل مسار بيكتب أو بيقارن اسم دخول بيمر عليه.
 */

/** الشكل الوحيد اللي بيتخزن في الداتابيز: من غير مسافات على الأطراف، بحروف صغيرة. */
export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * الرسالة اللي بتوصل للمستخدم لما الاسم يكون محجوز — بتقوله يعمل إيه، مش بس
 * إن الاسم مرفوض: يضيف أرقام جنبه عشان يبقى اسمًا مختلفًا.
 */
export const USERNAME_TAKEN_MESSAGE =
  'اسم الدخول ده محجوز لحساب تاني — ضيف أرقام جنبه عشان يبقى مختلف';

/**
 * صاحب اسم الدخول، من غير حساسية لحالة الحروف.
 *
 * المقارنة مش `findUnique` على العمود: الصفوف اللي اتكتبت قبل التوحيد ممكن
 * تكون بحروف كبيرة، والبحث الحسّاس كان هيقول «مفيش حد بالاسم ده» ويدخّله على
 * حساب تاني. الاسم اللي بيتخزن جديد دايمًا صغير، فالنتيجة واحدة للحالتين.
 */
export async function findUserByUsername(username: string): Promise<UserWithRep | null> {
  const normalized = normalizeUsername(username);
  if (!normalized) return null;
  return prisma.user.findFirst({
    where: { username: { equals: normalized, mode: 'insensitive' } },
    include: { rep: true },
  });
}

/** هل الاسم محجوز لحساب تاني؟ (`exceptUserId` لما صاحب الحساب بيغيّر اسمه هو). */
export async function usernameTaken(username: string, exceptUserId?: string): Promise<boolean> {
  const normalized = normalizeUsername(username);
  if (!normalized) return false;
  const row = await prisma.user.findFirst({
    where: {
      username: { equals: normalized, mode: 'insensitive' },
      ...(exceptUserId ? { NOT: { id: exceptUserId } } : {}),
    },
    select: { id: true },
  });
  return Boolean(row);
}
