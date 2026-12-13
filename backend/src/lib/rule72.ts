export const HOURS = 60 * 60 * 1000;

export type FollowupLike = { seq: number; date: Date };

/**
 * قاعدة الـ72 ساعة: العدّاد يبدأ من أول متابعة مسجلة، أو من وقت الإرسال
 * إن لم تُسجل متابعة. تُصفَّر المهلة مع كل متابعة إضافية.
 */
export function latestActionAt(sentAt: Date | null, followups: FollowupLike[]): Date | null {
  // Use the latest (most recent) action date, not the earliest
  if (followups.length > 0) {
    const latest = followups.reduce((a, b) => (a.date >= b.date ? a : b));
    return latest.date;
  }
  return sentAt;
}

export function elapsedHours(from: Date | null, now: Date = new Date()): number | null {
  if (!from) return null;
  return Math.floor((now.getTime() - from.getTime()) / HOURS);
}

export function reminderDue(
  sentAt: Date | null,
  followups: FollowupLike[],
  now: Date = new Date()
): boolean {
  const mandatoryDone = followups.filter((f) => f.seq >= 3).length > 0;
  if (mandatoryDone) return false;
  const base = latestActionAt(sentAt, followups);
  const hours = elapsedHours(base, now);
  return hours !== null && hours >= 72;
}
