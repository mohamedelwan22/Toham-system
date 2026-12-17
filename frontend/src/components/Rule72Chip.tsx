import { useEffect, useState } from 'react';

/**
 * عدّاد الـ72 ساعة بجانب حالة العرض.
 *
 * الرقم يبدأ من الخادم (`remainingSeconds` محسوب من `sentAt` وحده — المهلة
 * ما تتصفّرش مع المتابعة — ومن وقت الخادم نفسه)، والشاشة تنقص منه بالوقت
 * المنقضي فقط. يعني جهازان يفتحان
 * نفس العرض في نفس اللحظة يظهران نفس الباقي، ولا يعتمد الرقم على ساعة
 * المتصفح.
 */
type Rule72ChipProps = {
  status: string;
  sentAt: string | null;
  remainingSeconds: number | null | undefined;
  ruleHours?: number;
};

const DECIDED = ['approved', 'rejected'];
const WARN_SECONDS = 12 * 60 * 60;
const TICK_MS = 15000;

export default function Rule72Chip({
  status,
  sentAt,
  remainingSeconds,
  ruleHours = 72,
}: Rule72ChipProps) {
  const baseline = remainingSeconds ?? null;
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (baseline === null) return undefined;
    const startedAt = Date.now();
    setElapsedMs(0);
    const timer = window.setInterval(() => setElapsedMs(Date.now() - startedAt), TICK_MS);
    return () => window.clearInterval(timer);
  }, [baseline, status]);

  if (!sentAt || DECIDED.includes(status) || baseline === null) return null;

  const remaining = baseline - Math.floor(elapsedMs / 1000);
  const overdue = remaining <= 0;
  const hours = Math.max(0, Math.ceil(remaining / 3600));
  const text = overdue
    ? `فاتت الـ${ruleHours} ساعة`
    : hours === 1
      ? 'متبقٍ ساعة واحدة'
      : `متبقٍ ${hours} ساعة`;
  const tone = overdue
    ? 't-badge t-badge-late'
    : remaining <= WARN_SECONDS
      ? 't-badge t-badge-upcoming'
      : 't-badge';

  return (
    <span className={tone} title={`مهلة المتابعة ${ruleHours} ساعة`}>
      {text}
    </span>
  );
}
