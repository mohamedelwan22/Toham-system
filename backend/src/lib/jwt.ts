import jwt from 'jsonwebtoken';

export type TokenPayload = {
  userId: string;
  role: 'admin' | 'rep';
  repId: string | null;
  name: string;
  /**
   * رقم نسخة الجلسات وقت إصدار التوكن (`User.tokenVersion`). بيتقارن بالرقم
   * اللي في الداتابيز في كل طلب، فأي تغيير لكلمة المرور بيلغي كل توكن قديم.
   *
   * اختياري عن قصد: التوكنات اللي اتوقّعت قبل ما العمود يتضاف مالهاش الرقم ده،
   * وبتتحسب صفر زي المستخدمين القدام اللي نسختهم صفر — فما حدش يخرج من حسابه
   * بمجرد النشر، وأول تغيير باسورد بيلغيهم زي أي توكن تاني.
   */
  tokenVersion?: number;
};

/** رقم النسخة اللي التوكن بيحملها، والتوكن القديم اللي مالوش رقم نسخته صفر. */
export function tokenVersionOf(payload: TokenPayload): number {
  return payload.tokenVersion ?? 0;
}

const MIN_SECRET_LENGTH = 32;

/**
 * سر التوقيع لازم يجي من البيئة، ومفيش قيمة افتراضية.
 *
 * السر الافتراضي معناه إن أي حد يعرف الريبو يقدر يوقّع توكن بدور `admin`
 * ويدخل على كل الشركة، فالإقلاع بيقف لو السر ناقص. شرط الطول مش بيتطبّق في
 * بيئة الاختبار عشان الاختبارات ما تحتاجش سر إنتاجي.
 */
function resolveSecret(): string {
  const isTest = process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';
  const secret = process.env.JWT_SECRET?.trim();

  if (!secret) {
    throw new Error(
      'JWT_SECRET غير مضبوط: ضع سرًا عشوائيًا طويلًا (٣٢ حرف على الأقل) في .env قبل تشغيل الـAPI.'
    );
  }

  if (!isTest && secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET أقصر من ${MIN_SECRET_LENGTH} حرف، وهذا غير آمن للتشغيل. ولّد سرًا جديدًا: openssl rand -base64 48`
    );
  }

  return secret;
}

const secret = resolveSecret();

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, secret, { expiresIn: '12h' });
}

export function verifyToken(token: string): TokenPayload {
  return jwt.verify(token, secret) as TokenPayload;
}
