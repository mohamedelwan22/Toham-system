/**
 * تاريخ اليوم في تقويم الجهاز المحلي، بصيغة YYYY-MM-DD.
 *
 * `toISOString()` بيرجّع يوم UTC، فأي مستخدم في توقيت +3 بيشوف تاريخ أمس
 * بين نص الليل و٣ الفجر، والدفعة بتتسجل بيوم غلط (أو بتترفض لأنها قبل الإرسال).
 */
export function todayLocal(now: Date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
