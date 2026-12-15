import { useState } from 'react';
import DateField from '../../components/DateField';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatMoney, formatTime } from '../../lib/format';
import FilterBar from '../../components/FilterBar';
import '../../styles/toham.css';

type AuditRow = {
  id: string;
  at: string;
  userId: string;
  userName: string;
  userRole: 'admin' | 'rep';
  action: string;
  entity: string;
  entityId: string;
  oldValue: string | null;
  newValue: string | null;
};

const ACTION_LABELS: Record<string, string> = {
  create: 'إنشاء',
  delete: 'حذف',
  hide: 'إخفاء',
  show: 'إظهار',
  disable: 'إيقاف حساب',
  enable: 'تفعيل حساب',
  set_target: 'تحديد مستهدف',
  reset_password: 'تغيير كلمة مرور',
  status_change: 'تغيير حالة',
  approve: 'اعتماد',
  reject: 'رفض',
  send: 'إرسال',
  followup: 'متابعة',
  payment: 'دفعة',
};

// القيم تُخزَّن JSON في السجل، والشاشة تعرضها بالعربي. لا تُعرض أقواس ولا
// مفاتيح إنجليزية على المدير.
const VALUE_LABELS: Record<string, string> = {
  hidden: 'مخفي',
  amount: 'المبلغ',
  status: 'الحالة',
  repId: 'المندوب',
  year: 'السنة',
  month: 'الشهر',
  name: 'الاسم',
  username: 'اسم الدخول',
  role: 'الدور',
  districts: 'الأحياء',
  targetAmount: 'المستهدف',
  approvedAmount: 'المبلغ المعتمد',
  installmentsCount: 'الأقساط',
  offerNo: 'رقم العرض',
  clientName: 'العميل',
  leadId: 'العميل',
  districtId: 'الحي',
  visitDate: 'تاريخ الزيارة',
  result: 'النتيجة',
  sentAt: 'تاريخ الإرسال',
  opportunityStatus: 'حالة الفرصة',
  reason: 'سبب الرفض',
  rejectionCategory: 'تصنيف الرفض',
  followups: 'المتابعات',
  opportunityReturned: 'الفرصة رجعت',
  seq: 'المتابعة رقم',
};

const MONEY_KEYS = new Set(['amount', 'targetAmount', 'approvedAmount']);

/**
 * قيم الحقول المحدودة (status, role, …) تُخزَّن إنجليزية وتُقرأ عربية. أي قيمة
 * معروفة بتتترجم، والمجهولة تفضل زي ما هي بدل ما تختفي.
 */
const ENUM_VALUES: Record<string, string> = {
  active: 'نشط',
  disabled: 'موقوف',
  inactive: 'موقوف',
  admin: 'مدير',
  rep: 'مندوب',
  draft: 'مسودة',
  sent: 'مُرسل',
  followup_1: 'متابعة ١',
  followup_2: 'متابعة ٢',
  followup_3: 'متابعة ٣',
  approved: 'معتمد',
  rejected: 'مرفوض',
  opportunity: 'فرصة',
  lead: 'عميل محتمل',
  offer_sent: 'عرض مُرسل',
  yes: 'نعم',
  no: 'لا',
};

const translateValue = (value: string): string => ENUM_VALUES[value] ?? value;

type ValuePair = { label: string; value: string };

/**
 * القيم تُخزَّن JSON في السجل، والشاشة تعرضها بالعربي: كل حقل في سطر، بلا
 * أقواس ولا مفاتيح إنجليزية، وبلا معرّفات طويلة تفيض على العمود المجاور.
 */
const valuePairs = (raw: string | null): ValuePair[] => {
  if (raw === null || raw === '') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [{ label: '', value: raw }];
  }
  if (parsed === null || typeof parsed !== 'object') {
    return [{ label: '', value: typeof parsed === 'boolean' ? (parsed ? 'نعم' : 'لا') : String(parsed) }];
  }
  if (Array.isArray(parsed)) {
    return [{ label: '', value: parsed.map(String).join('، ') || '—' }];
  }
  return Object.entries(parsed as Record<string, unknown>).map(([key, value]) => {
    // «المتابعة رقم 1» جملة واحدة، مش مفتاح إنجليزي وقيمة جنبه.
    if (key === 'seq') return { label: '', value: `المتابعة رقم ${String(value)}` };
    const label = VALUE_LABELS[key] ?? key;
    if (value === true) return { label, value: 'نعم' };
    if (value === false) return { label, value: 'لا' };
    if (value === null || value === undefined) return { label, value: '—' };
    if (typeof value === 'number') {
      return { label, value: MONEY_KEYS.has(key) ? formatMoney(value) : String(value) };
    }
    if (typeof value === 'string' && MONEY_KEYS.has(key) && !Number.isNaN(Number(value))) {
      return { label, value: formatMoney(value) };
    }
    // معرّف تقني لا يُقرأ: أوله فقط، والباقي في التلميح.
    if (typeof value === 'string' && /^[0-9a-f-]{20,}$/i.test(value)) {
      return { label, value: `${value.slice(0, 8)}…` };
    }
    if (Array.isArray(value)) return { label, value: value.map(String).join('، ') || '—' };
    if (typeof value === 'string') return { label, value: translateValue(value) };
    return { label, value: String(value) };
  });
};

const ValueCell = ({ raw }: { raw: string | null }): JSX.Element => {
  const pairs = valuePairs(raw);
  if (pairs.length === 0) return <>—</>;
  return (
    <div style={{ display: 'grid', gap: 2, overflowWrap: 'anywhere', maxInlineSize: '30ch' }}>
      {pairs.map((pair, index) => (
        <span key={`${pair.label}-${index}`}>
          {pair.label ? <span className="t-hint">{pair.label}: </span> : null}
          {pair.value}
        </span>
      ))}
    </div>
  );
};

const ENTITY_LABELS: Record<string, string> = {
  user: 'حساب',
  target: 'مستهدف',
  offer: 'عرض',
  opportunity: 'فرصة',
  note: 'ملاحظة',
  district: 'حي',
};

/**
 * سجل الحركة — من فعل ماذا ومتى.
 *
 * هذا هو السجل الذي يجعل عمل الأدمن ظاهرًا: كل فعل يقع باسم صاحبه، فإذا عدّل
 * المدير عرضًا أو أوقف حسابًا، يظهر ذلك في السجل بدل أن يختلط برقم المندوب.
 * السجل للقراءة فقط، ولا مسار في النظام يعدّله.
 */
export default function AdminAuditPage(): JSX.Element {
  const [entity, setEntity] = useState('');
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // نفس الفلاتر التي تُبنى منها القائمة تُمرَّر إلى التصدير، فالملف يطابق
  // الشاشة صفًا بصف.
  const filterParams = (): URLSearchParams => {
    const params = new URLSearchParams();
    if (entity) params.set('entity', entity);
    if (action) params.set('action', action);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    return params;
  };

  const audit = useQuery({
    queryKey: ['audit', entity, action, from, to],
    queryFn: async () => {
      const res = await api.get(`/audit?${filterParams().toString()}`);
      return res.data.data as { total: number; limit: number; rows: AuditRow[] };
    },
  });

  const exportAudit = async (): Promise<void> => {
    setExporting(true);
    setExportError(null);
    try {
      const res = await api.get(`/exports/audit.xlsx?${filterParams().toString()}`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(res.data as Blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'toham-audit-log.xlsx';
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const rows = (audit.data?.rows ?? []).filter((row) => {
    if (!search.trim()) return true;
    const needle = search.trim();
    return (
      row.userName.includes(needle) ||
      row.entityId.includes(needle) ||
      (ACTION_LABELS[row.action] ?? row.action).includes(needle)
    );
  });

  const activeFilters = [
    ...(entity
      ? [{ key: 'entity', label: `الكيان: ${ENTITY_LABELS[entity] ?? entity}`, onClear: () => setEntity('') }]
      : []),
    ...(action
      ? [{ key: 'action', label: `الحركة: ${ACTION_LABELS[action] ?? action}`, onClear: () => setAction('') }]
      : []),
    ...(from ? [{ key: 'from', label: `من: ${from}`, onClear: () => setFrom('') }] : []),
    ...(to ? [{ key: 'to', label: `إلى: ${to}`, onClear: () => setTo('') }] : []),
  ];

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">سجل الحركة</h1>
          <p className="t-sub">
            كل تعديل على مبلغ أو حالة أو حساب يُسجَّل باسم صاحبه ووقته. أفعالك أنت تظهر هنا باسمك،
            كما تظهر أفعال كل مندوب باسمه.
          </p>
        </div>
      </div>

      {audit.isError && (
        <div className="t-alert" role="alert">
          {errorMessage(audit.error)}
        </div>
      )}

      {exportError && (
        <div className="t-alert" role="alert">
          {exportError}
        </div>
      )}

      <FilterBar
        active={activeFilters}
        onClearAll={() => {
          setEntity('');
          setAction('');
          setFrom('');
          setTo('');
        }}
      >
        <div className="t-field">
          <label className="t-label" htmlFor="audit-search">
            بحث
          </label>
          <input
            id="audit-search"
            className="t-input"
            placeholder="اسم المستخدم أو معرّف العنصر"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="t-field">
          <label className="t-label" htmlFor="audit-entity">
            الكيان
          </label>
          <select
            id="audit-entity"
            className="t-input"
            value={entity}
            onChange={(event) => setEntity(event.target.value)}
          >
            <option value="">كل الكيانات</option>
            {Object.entries(ENTITY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="t-field">
          <label className="t-label" htmlFor="audit-from">
            من تاريخ
          </label>
          <DateField id="audit-from" value={from} onChange={(event) => setFrom(event.target.value)} />
        </div>
        <div className="t-field">
          <label className="t-label" htmlFor="audit-to">
            إلى تاريخ
          </label>
          <DateField id="audit-to" value={to} onChange={(event) => setTo(event.target.value)} />
        </div>
        <div className="t-field">
          <label className="t-label" htmlFor="audit-action">
            الحركة
          </label>
          <select
            id="audit-action"
            className="t-input"
            value={action}
            onChange={(event) => setAction(event.target.value)}
          >
            <option value="">كل الحركات</option>
            {Object.entries(ACTION_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </FilterBar>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">آخر الحركات</h2>
          <div className="t-row-actions">
            <span className="t-card-meta">
              {rows.length} من {audit.data?.total ?? 0}
            </span>
            <button
              type="button"
              className="t-btn t-btn-sm"
              onClick={() => void exportAudit()}
              disabled={exporting || rows.length === 0}
            >
              {exporting ? 'جارٍ التصدير…' : 'تصدير Excel'}
            </button>
          </div>
        </div>

        {audit.isLoading ? (
          <div className="t-empty">جارٍ التحميل…</div>
        ) : rows.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا حركات مطابقة</div>
            <div>غيّر الفلترة أو امسح البحث.</div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th scope="col">الوقت</th>
                  <th scope="col">مَن</th>
                  <th scope="col">الحركة</th>
                  <th scope="col">الكيان</th>
                  <th scope="col">قبل</th>
                  <th scope="col">بعد</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="t-cell-date" data-label="الوقت">
                      {formatDate(row.at)} {formatTime(row.at)}
                    </td>
                    <td className="t-cell-name" data-label="مَن">
                      {row.userName}
                      <div className="t-hint">{row.userRole === 'admin' ? 'مدير' : 'مندوب'}</div>
                    </td>
                    <td className="t-cell-status" data-label="الحركة">
                      <span className="t-badge t-badge-brand">
                        {ACTION_LABELS[row.action] ?? row.action}
                      </span>
                    </td>
                    <td className="t-cell-muted" data-label="الكيان">
                      {ENTITY_LABELS[row.entity] ?? row.entity}
                    </td>
                    <td className="t-cell-muted" data-label="قبل">
                      <ValueCell raw={row.oldValue} />
                    </td>
                    <td className="t-cell-muted" data-label="بعد">
                      <ValueCell raw={row.newValue} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
