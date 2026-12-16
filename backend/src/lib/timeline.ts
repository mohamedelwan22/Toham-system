/**
 * ترتيب سجل الحركة: الأحدث أولًا بلحظة حقيقية (`sortAt`)، مش بنص التاريخ.
 *
 * صف «دفعة» بتاريخ يوم كان بيتخزّن كمنتصف ليل UTC، فبيطلع فوق أحداث المساء
 * اللي قبله في توقيت العمل. `sortAt` بيتحسب من أول اليوم بتوقيت العمل للصفوف
 * اللي تاريخها يوم، ومن اللحظة نفسها لغيرها.
 */
export type TimelineSortable = { sortAt: number; at: string };

export const compareTimelineDesc = (a: TimelineSortable, b: TimelineSortable): number =>
  b.sortAt - a.sortAt || (a.at < b.at ? 1 : a.at > b.at ? -1 : 0);
