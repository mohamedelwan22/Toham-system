/**
 * FR-01 / T020 — a planned visit date schedules one reminder.
 *
 * The PRD asks for a reminder "on the night of the visit date or 6:00 AM on
 * the visit date"; 6:00 AM on the visit day is the one this build uses, so the
 * rep is reminded on the morning the visit is due, not the evening before.
 * The state is derived at read time from the scheduled instant, so a reminder
 * that nobody touched still turns due and then late on its own.
 */
import { appTimezone, dateOnlyIn } from './visitDate';
import { dayTimeInstant } from './day';

export const VISIT_REMINDER_HOUR = 6;

export type ReminderState = 'upcoming' | 'due' | 'late' | 'done';

export function reminderInstant(day: string, timeZone: string = appTimezone()): Date {
  return dayTimeInstant(day, VISIT_REMINDER_HOUR, 0, timeZone);
}

export function reminderState(
  reminder: { scheduledFor: Date; doneAt: Date | null } | null | undefined,
  today: string,
  now: Date = new Date(),
  visitRecorded = false,
  timeZone: string = appTimezone()
): ReminderState | null {
  if (!reminder) return null;
  if (reminder.doneAt || visitRecorded) return 'done';
  const day = dateOnlyIn(reminder.scheduledFor, timeZone);
  if (day < today) return 'late';
  if (reminder.scheduledFor.getTime() <= now.getTime()) return 'due';
  return 'upcoming';
}
