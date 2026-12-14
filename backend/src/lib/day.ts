/**
 * Day boundaries for the business timezone.
 *
 * Every date column in the schema is a `@db.Date`, so Prisma compares a bound
 * by its UTC calendar date. A bound built from the server's own midnight
 * (`setHours(0, 0, 0, 0)`) carries the previous UTC date whenever the server
 * sits east of UTC, and that is how yesterday's rows leaked into today's
 * lists. These helpers turn "today" into a calendar day first, then into the
 * UTC midnight of that day, so a comparison never depends on where the server
 * happens to run.
 */
import { appTimezone, dateOnlyIn } from './visitDate';

export const DAY_MS = 24 * 60 * 60 * 1000;

/** The calendar day in the business timezone, as YYYY-MM-DD. */
export function appToday(now: Date = new Date(), timeZone: string = appTimezone()): string {
  return dateOnlyIn(now, timeZone);
}

/** UTC midnight of a YYYY-MM-DD day: what a Prisma date bound must carry. */
export function dayBound(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date));
}

export function addDays(day: string, days: number): string {
  return new Date(dayBound(day).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** The calendar day a stored date column holds. */
export function storedDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** Minutes east of UTC for `instant` in `timeZone`. */
function offsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second')
  );
  return Math.round((asUtc - instant.getTime()) / 60000);
}

/** The instant at `hour:minute` wall-clock on `day` in the business timezone. */
export function dayTimeInstant(
  day: string,
  hour: number,
  minute = 0,
  timeZone: string = appTimezone()
): Date {
  const [year, month, date] = day.split('-').map(Number);
  const naive = Date.UTC(year, month - 1, date, hour, minute);
  const first = offsetMinutes(new Date(naive), timeZone);
  const second = offsetMinutes(new Date(naive - first * 60000), timeZone);
  return new Date(naive - second * 60000);
}

/** HH:MM of an instant on the business clock. */
export function clockInZone(instant: Date, timeZone: string = appTimezone()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(instant);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('hour')}:${get('minute')}`;
}

/** Today as date-column bounds, [today, tomorrow), plus the day's instants. */
export function todayBounds(
  now: Date = new Date(),
  timeZone: string = appTimezone()
): { today: string; start: Date; end: Date; dayStart: Date; dayEnd: Date } {
  const today = appToday(now, timeZone);
  const tomorrow = addDays(today, 1);
  return {
    today,
    start: dayBound(today),
    end: dayBound(tomorrow),
    dayStart: dayTimeInstant(today, 0, 0, timeZone),
    dayEnd: dayTimeInstant(tomorrow, 0, 0, timeZone),
  };
}
