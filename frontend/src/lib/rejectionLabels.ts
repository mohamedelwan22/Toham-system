/**
 * تصنيفات رفض العروض — المصدر الوحيد في الواجهة.
 *
 * نفس الأكواد بتظهر في صفحة العرض، وفي مودال تاريخ العميل، وفي سجل الحركة
 * (هناك عبر lib/auditLabels في الخادم). التسمية هنا مطابقة لتسمية السجل حتى
 * يقرأ المستخدم نفس الكلمة في كل شاشة، وأي كود مش معروف بياخد «سبب آخر»
 * بدل ما يطلع خام.
 */
export const REJECTION_CATEGORY_LABELS: Record<string, string> = {
  price_over_budget: 'السعر أعلى من الميزانية',
  other_resource: 'مصدر آخر',
  project_delayed: 'المشروع متأخر',
  specs_mismatch: 'المواصفات مختلفة',
};

export const rejectionLabel = (code: string | null | undefined): string =>
  code ? (REJECTION_CATEGORY_LABELS[code] ?? 'سبب آخر') : '';
