export const HOURS = 60 * 60 * 1000;
export const RULE_HOURS = 72;
export const MANDATORY_FOLLOWUPS = 3;

export type FollowupLike = { seq: number; date: Date };

/**
 * قاعدة الـ72 ساعة: المهلة تُقاس من وقت إرسال العرض فقط، ولا تتصفّر مع أي
 * متابعة. المتابعات لها عدّادها المستقل (المتابعات الإلزامية الباقية)،
 * والمهلة توقف فقط لما العرض يتعمّد أو يترفض.
 */
export function latestActionAt(sentAt: Date | null, followups: FollowupLike[]): Date | null {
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

/** كم متابعة إلزامية من الثلاثة اتسجلت فعلًا. */
export function mandatoryLogged(followups: FollowupLike[]): number {
  const seqs = new Set(followups.filter((f) => f.seq >= 1 && f.seq <= MANDATORY_FOLLOWUPS).map((f) => f.seq));
  return seqs.size;
}

/** المتابعات الإلزامية الباقية: 3 → 2 → 1 → 0. */
export function mandatoryRemaining(followups: FollowupLike[]): number {
  return Math.max(0, MANDATORY_FOLLOWUPS - mandatoryLogged(followups));
}

/** المتابعات الإلزامية الثلاثة اتسجلت كلها. */
export function mandatoryComplete(followups: FollowupLike[]): boolean {
  return mandatoryRemaining(followups) === 0;
}

/** المهلة انتهت: 72 ساعة من الإرسال، والمتابعات الإلزامية لسه ما كملتش. */
export function reminderDue(
  sentAt: Date | null,
  followups: FollowupLike[],
  now: Date = new Date()
): boolean {
  if (!sentAt) return false;
  if (mandatoryComplete(followups)) return false;
  const hours = elapsedHours(sentAt, now);
  return hours !== null && hours >= RULE_HOURS;
}
