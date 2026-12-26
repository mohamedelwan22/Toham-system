/**
 * تسميات سجل الحركة — المصدر الوحيد.
 *
 * كل ما يُكتب في audit_log يُخزَّن بأكواد إنجليزية (action، مفاتيح JSON، قيم
 * محدودة). التسميات هنا هي اللي بتحوّل الأكواد لعربي في كل شاشة تقرا نفس
 * الصفوف: سجل الحركة في الأدمن وسجل المندوب في صفحته. وأي كود مش معروف بياخد
 * تسمية عامة بدل ما يطلع خام للمستخدم.
 */

/** رقم بفواصل، بدون كسور لما يكون صحيحًا. */
const money = (value: number): string => new Intl.NumberFormat('en-US').format(value);

const AUDIT_ACTION_LABELS: Record<string, string> = {
  create: 'إنشاء',
  update: 'تعديل',
  delete: 'حذف',
  hide: 'إخفاء',
  show: 'إظهار',
  disable: 'إيقاف حساب',
  enable: 'تفعيل حساب',
  set_target: 'تحديد مستهدف',
  reset_password: 'تغيير كلمة مرور',
  status: 'تغيير حالة',
  approve: 'اعتماد',
  unapprove: 'إلغاء اعتماد',
  edit_approved_amount: 'تعديل المبلغ المعتمد',
  reject: 'رفض',
  send: 'إرسال',
  followup: 'متابعة',
  followup_extra: 'متابعة إضافية',
  payment: 'دفعة',
  payment_delete: 'حذف دفعة',
  convert: 'تحويل إلى عميل',
  plan: 'تعديل خطة الزيارة',
  reminder_done: 'إنجاز تذكير',
  done: 'إنجاز تذكرة',
  reassign_rep: 'تغيير مندوب',
};

const AUDIT_FIELD_LABELS: Record<string, string> = {
  status: 'الحالة',
  offerNo: 'رقم العرض',
  hidden: 'مخفي',
  amount: 'المبلغ',
  approvedAmount: 'المبلغ المعتمد',
  installmentsCount: 'الأقساط',
  reason: 'السبب',
  rejectionCategory: 'تصنيف السبب',
  username: 'اسم المستخدم',
  passwordChanged: 'تم تغيير كلمة المرور',
  generated: 'كلمة مرور مولّدة',
  city: 'المدينة',
  phone: 'الجوال',
  requiredAction: 'المطلوب',
  reminderDate: 'تاريخ التذكير',
  doneAt: 'وقت الإنجاز',
  targetDate: 'التاريخ المستهدف',
  plannedVisitDate: 'تاريخ الزيارة',
  name: 'الاسم',
  seq: 'التسلسل',
  date: 'التاريخ',
  method: 'طريقة التحصيل',
  followups: 'المتابعات',
  opportunityReturned: 'عادت إلى قائمة الفرص',
  note: 'ملاحظة',
  approvedAt: 'تاريخ الاعتماد',
  scheduledFor: 'موعد الإرسال',
  role: 'الدور',
  district: 'الحي',
  repName: 'المندوب',
  clientName: 'العميل',
  leadId: 'العميل',
  opportunityStatus: 'حالة الفرصة',
  sentAt: 'تاريخ الإرسال',
  districts: 'الأحياء',
  visitDate: 'تاريخ الزيارة',
  result: 'النتيجة',
  targetAmount: 'المستهدف',
  visits: 'الزيارات',
  offers: 'العروض',
};

const AUDIT_VALUE_LABELS: Record<string, string> = {
  opportunity: 'فرصة',
  lead: 'عميل محتمل',
  offer_sent: 'عرض مُرسل',
  approved: 'معتمد',
  rejected: 'مرفوض',
  draft: 'مسودة',
  sent: 'مُرسل',
  active: 'نشط',
  disabled: 'موقوف',
  upcoming: 'قادمة',
  done: 'منجزة',
  late: 'متأخرة',
  admin: 'مدير',
  rep: 'مندوب',
  price_over_budget: 'السعر أعلى من الميزانية',
  other_resource: 'مصدر آخر',
  project_delayed: 'المشروع متأخر',
  specs_mismatch: 'المواصفات مختلفة',
};

/** JSON المخزَّن في السجل بيتحول جملة عربية: «الحالة: فرصة»، مش أقواس ومفاتيح. */
function auditValueText(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'نعم' : 'لا';
  if (typeof value === 'string') return AUDIT_VALUE_LABELS[value] ?? value;
  return String(value);
}

function auditPairs(raw: string | null): Map<string, unknown> | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return new Map(Object.entries(parsed as Record<string, unknown>));
}

/**
 * الحركة بتتقرأ سطر واحد: الحقل اللي اتغيّر بيتكتب «من القديم إلى الجديد»،
 * والحقل اللي ظهر في ناحية واحدة بس بيتكتب بقيمته. القديم مابيتشالش.
 */
export function auditDetailText(raw: string | null, after: string | null = null): string {
  const before = auditPairs(raw);
  const next = auditPairs(after);
  if (!before && !next) {
    if (!raw) return '';
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed === null || typeof parsed !== 'object') return String(parsed);
    } catch {
      return String(raw);
    }
    return String(raw);
  }
  const keys = new Set([...(before?.keys() ?? []), ...(next?.keys() ?? [])]);
  const parts: string[] = [];
  for (const key of keys) {
    if (key === 'repId') continue; // معرّف الربط الداخلي، والمندوب ظاهر في عنوان الصفحة.
    const label = auditFieldLabel(key);
    const oldValue = before?.get(key);
    const newValue = next?.get(key);
    const hasOld = oldValue !== null && oldValue !== undefined;
    const hasNew = newValue !== null && newValue !== undefined;
    // نفس تنسيق القيم اللي شاشة سجل الحركة بتستخدمه: تاريخ مقروء، مبلغ بفواصل،
    // معرّف مختصر، وكود مترجم — مفيش ISO ولا UUID خام في سطر للمستخدم.
    if (hasOld && hasNew && String(oldValue) !== String(newValue)) {
      parts.push(`${label}: ${auditDisplayValue(key, oldValue)} ← ${auditDisplayValue(key, newValue)}`);
    } else if (hasNew) {
      parts.push(`${label}: ${auditDisplayValue(key, newValue)}`);
    } else if (hasOld) {
      parts.push(`${label}: ${auditDisplayValue(key, oldValue)}`);
    }
  }
  return parts.join(' · ');
}

/** كود إنجليزي (snake_case / camelCase) مش نص حر: مش عايزينه يطلع للشاشة. */
const looksLikeCode = (value: string): boolean => /^[a-z][a-zA-Z0-9_]*$/.test(value);

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? 'حركة أخرى';
}

export function auditFieldLabel(key: string): string {
  return AUDIT_FIELD_LABELS[key] ?? 'تفصيل';
}

/** القيمة المحدودة تتترجم؛ النص الحر (اسم، ملاحظة) يفضل زي ما هو. */
export function auditValueLabel(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'نعم' : 'لا';
  if (typeof value === 'number') return money(value);
  const text = String(value ?? '');
  const known = AUDIT_VALUE_LABELS[text];
  if (known) return known;
  if (looksLikeCode(text)) return 'قيمة غير معروفة';
  return text;
}

export type AuditChange = { field: string; label: string; before?: string; after?: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2})?/;
const MONEY_KEYS = new Set(['amount', 'targetAmount', 'approvedAmount']);

/** القيمة كما تُعرض: مبلغ بفواصل، تاريخ يوم/شهر/سنة، معرّف مختصر، كود مترجم. */
export function auditDisplayValue(key: string, value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'نعم' : 'لا';
  if (typeof value === 'number') return MONEY_KEYS.has(key) ? money(value) : String(value);
  const text = String(value);
  if (MONEY_KEYS.has(key) && !Number.isNaN(Number(text))) return money(Number(text));
  if (/^[0-9a-f-]{20,}$/i.test(text)) return `${text.slice(0, 8)}…`;
  if (ISO_DATE.test(text)) {
    const [date, time] = text.split(/[T ]/);
    const [year, month, day] = date.split('-');
    const clock = time && /^\d{2}:\d{2}/.test(time) ? ` ${time.slice(0, 5)}` : '';
    return `${day}/${month}/${year}${clock}`;
  }
  return auditValueLabel(text);
}

/** التغيير سطر لكل حقل: «المندوب: مصطفى كامل ← أحمد سيد». */
export function auditChanges(oldRaw: string | null, newRaw: string | null): AuditChange[] {
  const before = auditPairs(oldRaw);
  const after = auditPairs(newRaw);
  const keys = new Set([...(before?.keys() ?? []), ...(after?.keys() ?? [])]);
  const changes: AuditChange[] = [];
  for (const key of keys) {
    const oldValue = before?.get(key);
    const newValue = after?.get(key);
    const hasOld = oldValue !== null && oldValue !== undefined;
    const hasNew = newValue !== null && newValue !== undefined;
    if (hasOld && hasNew && String(oldValue) === String(newValue)) continue;
    changes.push({
      field: key,
      label: auditFieldLabel(key),
      before: hasOld ? auditDisplayValue(key, oldValue) : undefined,
      after: hasNew ? auditDisplayValue(key, newValue) : undefined,
    });
  }
  return changes;
}
