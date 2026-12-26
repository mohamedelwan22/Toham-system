/**
 * FR-02 — تاريخ الزيارة هو تاريخ التسجيل نفسه.
 *
 * The PRD keeps a single date on the opportunity (`visit_date`,
 * mds/PRD_RIHLET_ALMANDOUB_TOHAM.md §6.3: «تاريخ الزيارة، وهو تاريخ التسجيل»),
 * so the only way the rule can fail is a visit date that is not the calendar
 * day the row is created on. The check therefore compares the submitted day
 * with the day of registration in the business timezone, never the server's.
 *
 * Everything here is pure so a test can pin the clock and the zone.
 */

/** Business timezone. The visits happen in Saudi Arabia; the server may not be there. */
export const DEFAULT_TIMEZONE = 'Asia/Riyadh';

export function appTimezone(): string {
  return process.env.APP_TIMEZONE?.trim() || DEFAULT_TIMEZONE;
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The calendar day of `instant` in `timeZone`, as YYYY-MM-DD. */
export function dateOnlyIn(instant: Date, timeZone: string = appTimezone()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** The day a visit recorded at `now` is registered on. */
export function registrationDate(now: Date = new Date(), timeZone: string = appTimezone()): string {
  return dateOnlyIn(now, timeZone);
}

/** dd/mm/yyyy, Latin digits — how the screens print a date. */
export function formatDateOnly(value: string): string {
  const match = DATE_ONLY.exec(value);
  if (!match) return value;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Parses YYYY-MM-DD into the UTC midnight a Prisma `date` column stores, or
 * null when the text is not a real calendar day.
 */
export function parseDateOnly(value: string): Date | null {
  const match = DATE_ONLY.exec(value.trim());
  if (!match) return null;
  const [, year, month, day] = match;
  const date = new Date(`${year}-${month}-${day}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  // 2026-02-31 rolls over into March; reject it instead of storing another day.
  if (date.toISOString().slice(0, 10) !== `${year}-${month}-${day}`) return null;
  return date;
}

export const VISIT_DATE_REQUIRED = 'تاريخ الزيارة مطلوب';
export const VISIT_DATE_INVALID = 'تاريخ الزيارة غير صالح';
export const VISIT_DATE_NOT_REGISTRATION_DAY = (day: string): string =>
  `يجب أن يكون تاريخ الزيارة هو تاريخ التسجيل نفسه (${formatDateOnly(day)}). سجّل الزيارة في يومها.`;

export type VisitDateResult = { ok: true; date: Date } | { ok: false; error: string };

/**
 * T022: a visit is recorded on the day it happened, so the submitted day has to
 * be the registration day. Anything else is refused with the reason.
 */
export function checkVisitDate(
  value: unknown,
  now: Date = new Date(),
  timeZone: string = appTimezone()
): VisitDateResult {
  if (typeof value !== 'string' || value.trim() === '') {
    return { ok: false, error: VISIT_DATE_REQUIRED };
  }
  const day = value.trim();
  const date = parseDateOnly(day);
  if (!date) return { ok: false, error: VISIT_DATE_INVALID };

  const today = registrationDate(now, timeZone);
  if (day !== today) return { ok: false, error: VISIT_DATE_NOT_REGISTRATION_DAY(today) };

  return { ok: true, date };
}
