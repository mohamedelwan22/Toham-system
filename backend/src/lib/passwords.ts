import { randomInt } from 'node:crypto';

/**
 * كلمة المرور التي يولّدها النظام للمندوب.
 *
 * المولّد `randomInt` من `node:crypto`، مش `Math.random`: الثاني متوقَّع
 * وقابل للتخمين، والأول بياخد من مولّد الأرقام العشوائية الآمن اللي بيستخدمه
 * نظام التشغيل. الحروف المتشابهة (l و I و O و 0 و 1) مشالة عشان المدير يقرا
 * الباسورد للمندوب على التليفون من غير لبس.
 *
 * الكلمة فيها حرف صغير وحرف كبير ورقم ورمز بالضرورة، والمواضع نفسها مخلوطة،
 * فمفيش حرف معروف مكانه.
 */
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%&*?';

/** طول كلمة المرور المولّدة. ١٦ حرفًا = مساحة بحث مستحيلة عمليًا. */
export const GENERATED_PASSWORD_LENGTH = 16;

export function generatePassword(length: number = GENERATED_PASSWORD_LENGTH): string {
  const sets = [LOWER, UPPER, DIGITS, SYMBOLS];
  const all = sets.join('');
  const chars = sets.map((set) => set[randomInt(set.length)]);
  while (chars.length < length) {
    chars.push(all[randomInt(all.length)]);
  }
  // Fisher–Yates: الحروف الإجبارية ما تفضلش في أول الكلمة بترتيب ثابت.
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const swap = chars[i];
    chars[i] = chars[j];
    chars[j] = swap;
  }
  return chars.join('');
}
