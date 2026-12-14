// FR-05 / T010 — Saudi phone validation, enforced on the API.
//
// The PRD asks only for a number "بصيغة سعودية" (in Saudi format). A Saudi
// mobile is 05xxxxxxxx nationally, or 9665xxxxxxxx / +9665xxxxxxxx written
// internationally; every Saudi mobile range starts 05, so those three shapes
// are the ones accepted, and the two international ones are normalised to
// 05xxxxxxxx before anything is stored.
export const SAUDI_PHONE_REGEX = /^(?:05\d{8}|9665\d{8}|\+9665\d{8})$/;

export const PHONE_INVALID_MESSAGE =
  'رقم الجوال غير صالح. اكتب رقمًا سعوديًا من 10 أرقام يبدأ بـ 05، أو بصيغة 9665 أو ‎+9665.';

/** Normalises 9665… and +9665… to 05…, and strips spaces and dashes. */
export function normalizeSaudiPhone(phone: string): string {
  const cleaned = String(phone ?? '')
    .trim()
    .replace(/[\s-]/g, '');
  if (/^05\d{8}$/.test(cleaned)) return cleaned;
  if (/^9665\d{8}$/.test(cleaned)) return `05${cleaned.slice(4)}`;
  if (/^\+9665\d{8}$/.test(cleaned)) return `05${cleaned.slice(5)}`;
  return cleaned;
}

/** The stored form (05…) when the number is a Saudi mobile, otherwise null. */
export function validateSaudiPhone(phone: string): string | null {
  const normalized = normalizeSaudiPhone(phone);
  return /^05\d{8}$/.test(normalized) ? normalized : null;
}

/**
 * Express middleware: refuses an invalid phone with the message the form shows
 * under the field, and hands the route the normalised value.
 */
export function saudiPhone(req: any, res: any, next: any) {
  const raw = req.body?.phone ?? req.body?.Phone ?? req.body?.phoneNumber;

  if (raw === undefined || raw === null || raw === '') {
    // A missing phone is a required-field error, which the route's schema owns.
    return next();
  }

  const validated = validateSaudiPhone(String(raw));
  if (!validated) {
    res.status(400).json({ success: false, error: PHONE_INVALID_MESSAGE, field: 'phone' });
    return;
  }

  req.body.phone = validated;
  next();
}
