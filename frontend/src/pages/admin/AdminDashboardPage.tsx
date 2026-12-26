import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import HeaderSearch from '../../components/HeaderSearch';
import { useAuth } from '../../lib/auth';
import { api, errorMessage } from '../../lib/api';
import { formatCount, formatMoney } from '../../lib/format';
import { counted } from '../../lib/count';
import '../../styles/toham.css';

type RepRow = {
  id: string;
  name: string;
  username: string;
  status: 'active' | 'disabled';
  opportunities: number;
  offers: number;
  approvedTotal: number;
  collectedTotal: number;
  targetAmount: number | null;
  achievedThisMonth: number;
  achievement: number | null;
};

type NeedsActionRow = {
  id: string;
  clientName: string;
  opportunityName?: string | null;
  districtName: string;
  status: 'offer_sent' | 'draft' | 'approved';
  lastActionText: string;
  actionLabel: string;
  actionKey?: string;
};

type DashboardData = {
  approvedTotal: number;
  collectedTotal: number;
  remainingTotal: number;
  targetAmount: number | null;
  achievement: number | null;
  hasTarget?: boolean;
  pendingOffers: number;
  overdueOffers: number;
  notesDue: number;
  // الخادم يرسل القائمتين نفسيهما اللتين يستخدمهما المندوب، فالشاشة تعدّهم
  // بدل ما تحوّل مصفوفة إلى رقم (اللي كان بيطبع NaN في الكارت).
  todaysVisits?: unknown[] | number;
  plannedDistricts?: unknown[] | number;
  approvedDeltaPercent?: number | null;
  offerStatusCounts?: { draft: number; pending: number; approved: number; rejected: number };
  needsAction?: NeedsActionRow[];
  repsToday?: Array<{ repId: string; name: string; visitsToday: number; offersSentToday: number; notesDueToday: number }>;
};

const MONTH_NAMES = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

const PERIOD_YEARS_BACK = 3;

const ACTION_STATUS: Record<NeedsActionRow['status'], string> = {
  draft: 'مسودة',
  approved: 'معتمد',
  offer_sent: 'عرض مُرسل',
};

const percent = (value: number | null | undefined): string =>
  value === null || value === undefined ? '—' : `${Math.round(value)}%`;

/** قائمة أو رقم: الشاشة تتعامل مع الاتنين من غير ما تطبع NaN. */
const countOf = (value: unknown[] | number | null | undefined): number => {
  if (Array.isArray(value)) return value.length;
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const Kpi = ({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}): JSX.Element => (
  <div className="t-card t-kpi">
    <span className="t-label">{label}</span>
    <span className="t-def-value t-num">{value}</span>
    {note ? <span className="t-hint">{note}</span> : null}
  </div>
);

/**
 * لوحة الشركة — أول شاشة للمدير.
 *
 * ليست لوحة مندوب مكبّرة: تقرأ الشركة كلها في صف واحد، ثم تضع كل مندوب في صف
 * أمام مستهدفه، ثم تسمّي ما يحتاج إجراءً اليوم. الأرقام كلها من نفس مصادر
 * شاشات المناديب، فما فيش رقمين متضادين.
 */
export default function AdminDashboardPage(): JSX.Element {
  const { user } = useAuth();
  const today = new Date();
  const [periodYear, setPeriodYear] = useState(today.getFullYear());
  const [periodMonth, setPeriodMonth] = useState(today.getMonth() + 1);
  const yearOptions: number[] = [];
  for (let y = today.getFullYear(); y >= today.getFullYear() - PERIOD_YEARS_BACK; y -= 1) {
    yearOptions.push(y);
  }
  const greetingName = user?.name?.trim();

  const dashboard = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: async () => {
      const res = await api.get('/dashboard');
      return res.data.data as DashboardData;
    },
  });

  const reps = useQuery({
    queryKey: ['reps'],
    queryFn: async () => {
      const res = await api.get('/reps');
      return res.data.data as { year: number; month: number; reps: RepRow[] };
    },
  });

  const data = dashboard.data;
  const repRows = reps.data?.reps ?? [];
  const period = reps.data ? `${reps.data.month}/${reps.data.year}` : '';
  const companyTarget = repRows.reduce((sum, rep) => sum + (rep.targetAmount ?? 0), 0);
  const companyAchieved = repRows.reduce((sum, rep) => sum + rep.achievedThisMonth, 0);
  const companyPercent = companyTarget > 0 ? Math.round((companyAchieved / companyTarget) * 100) : null;
  const todayByRep = new Map((data?.repsToday ?? []).map((row) => [row.repId, row]));
  const counts = data?.offerStatusCounts;
  const conversion =
    counts && counts.pending + counts.approved > 0
      ? Math.round((counts.approved / (counts.pending + counts.approved)) * 100)
      : null;

  return (
    <div className="t-page">
      <section className="t-hero" aria-label="الترحيب وفترة العرض">
        <div className="t-hero-main">
          <h1 className="t-hero-greeting">
            أهلاً{' '}
            {greetingName ? <span className="t-hero-name">أ. {greetingName}</span> : null}
          </h1>
          <p className="t-hero-dua">نسأل الله لك الرزق الوفير، وأن يجعل يومك خيرًا من أمسك</p>
          <HeaderSearch />
        </div>
        <div className="t-hero-period" role="group" aria-label="فترة العرض">
          <select
            id="admin-period-month"
            className="t-input"
            aria-label="الشهر"
            value={periodMonth}
            onChange={(event) => setPeriodMonth(Number(event.target.value))}
          >
            {MONTH_NAMES.map((name, index) => (
              <option key={name} value={index + 1}>
                {name}
              </option>
            ))}
          </select>
          <select
            id="admin-period-year"
            className="t-input"
            aria-label="السنة"
            value={periodYear}
            onChange={(event) => setPeriodYear(Number(event.target.value))}
          >
            {yearOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <Link className="t-btn t-btn-primary" to="/admin/reps">
            المناديب
          </Link>
        </div>
      </section>

      {dashboard.isError && (
        <div className="t-alert" role="alert">
          {errorMessage(dashboard.error)}
        </div>
      )}

      <div className="t-kpi-grid t-kpi-grid--auto">
        <Kpi
          label="معتمد هذا الشهر"
          value={formatMoney(data?.approvedTotal ?? 0)}
          note={
            data?.approvedDeltaPercent === null || data?.approvedDeltaPercent === undefined
              ? undefined
              : `${data.approvedDeltaPercent > 0 ? '+' : ''}${Math.round(data.approvedDeltaPercent)}% عن الشهر السابق`
          }
        />
        <Kpi label="محصّل" value={formatMoney(data?.collectedTotal ?? 0)} note={`متبقٍ ${formatMoney(data?.remainingTotal ?? 0)}`} />
        <Kpi
          label="مستهدف الشركة"
          value={companyTarget > 0 ? formatMoney(companyTarget) : 'لا يوجد'}
          note={companyPercent === null ? 'لا يوجد مستهدف للشهر' : `نسبة الإنجاز ${companyPercent}% · ${formatMoney(companyAchieved)}`}
        />
        <Kpi
          label="عروض معلّقة"
          value={counted(data?.pendingOffers ?? 0, 'عرض واحد', 'عرضان', 'عروض', 'عرضًا')}
          note={`منها متأخر: ${formatCount(data?.overdueOffers ?? 0)} · نسبة الاعتماد: ${percent(conversion)}`}
        />
        <Kpi
          label="زيارات اليوم"
          value={formatCount(countOf(data?.todaysVisits))}
          note={counted(
            countOf(data?.plannedDistricts),
            'حي مخطّط واحد',
            'حيان مخطّطان',
            'أحياء مخطّطة',
            'حيًا مخطّطًا'
          )}
        />
        <Kpi label="ملاحظات مستحقة" value={formatCount(data?.notesDue ?? 0)} note="على مستوى كل المناديب" />
      </div>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">مراقبة المناديب</h2>
          <span className="t-card-meta">{period}</span>
        </div>

        {reps.isLoading ? (
          <div className="t-empty">جارٍ التحميل…</div>
        ) : repRows.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا يوجد مناديب بعد</div>
            <div>أنشئ حساب مندوب، وحدّد له مستهدف الشهر.</div>
            <div className="t-empty-action">
              <Link className="t-btn" to="/admin/reps">
                إضافة مندوب
              </Link>
            </div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table t-table-labelled">
              <thead>
                <tr>
                  <th scope="col">المندوب</th>
                  <th scope="col">الحالة</th>
                  <th scope="col">المستهدف</th>
                  <th scope="col">منجز الشهر</th>
                  <th scope="col">نسبة الإنجاز</th>
                  <th scope="col">معتمد</th>
                  <th scope="col">محصّل</th>
                  <th scope="col">اليوم</th>
                  <th scope="col">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {repRows.map((rep) => {
                  const today = todayByRep.get(rep.id);
                  return (
                    <tr key={rep.id}>
                      <td className="t-cell-name" data-label="المندوب">
                        {rep.name}
                      </td>
                      <td className="t-cell-status" data-label="الحالة">
                        {rep.status === 'active' ? (
                          <span className="t-badge t-badge-done">نشط</span>
                        ) : (
                          <span className="t-badge t-badge-late">موقوف</span>
                        )}
                      </td>
                      <td className="t-cell-amount" data-label="المستهدف">
                        {rep.targetAmount === null ? 'لا يوجد' : formatMoney(rep.targetAmount)}
                      </td>
                      <td className="t-cell-amount" data-label="منجز الشهر">
                        {formatMoney(rep.achievedThisMonth)}
                      </td>
                      <td data-label="نسبة الإنجاز">{percent(rep.achievement)}</td>
                      <td data-label="معتمد">{formatMoney(rep.approvedTotal)}</td>
                      <td data-label="محصّل">{formatMoney(rep.collectedTotal)}</td>
                      <td className="t-cell-muted" data-label="اليوم">
                        {today
                          ? `${formatCount(today.visitsToday)} زيارة · ${formatCount(today.offersSentToday)} عرض · ${formatCount(today.notesDueToday)} تذكير`
                          : '—'}
                      </td>
                      <td className="t-cell-actions">
                        <div className="t-row-actions">
                          <Link className="t-btn t-btn-sm" to={`/admin/reps/${rep.id}`}>
                            فتح
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">يحتاج إجراءً</h2>
          <span className="t-card-meta">
            {counted(data?.needsAction?.length ?? 0, 'عنصر واحد', 'عنصران', 'عناصر', 'عنصرًا')}
          </span>
        </div>
        {data?.needsAction && data.needsAction.length > 0 ? (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th scope="col">العميل</th>
                  <th scope="col">الفرصة</th>
                  <th scope="col">الحي</th>
                  <th scope="col">الحالة</th>
                  <th scope="col">آخر إجراء</th>
                  <th scope="col">المطلوب</th>
                </tr>
              </thead>
              <tbody>
                {data.needsAction.map((row) => (
                  <tr key={row.id}>
                    <td className="t-cell-name" data-label="العميل">
                      {row.clientName}
                    </td>
                    <td className="t-cell-muted" data-label="الفرصة">
                      {row.opportunityName ?? '—'}
                    </td>
                    <td className="t-cell-muted" data-label="الحي">
                      {row.districtName}
                    </td>
                    <td className="t-cell-status" data-label="الحالة">
                      <span className="t-badge t-badge-upcoming">
                        {ACTION_STATUS[row.status]}
                      </span>
                    </td>
                    <td className="t-cell-muted" data-label="آخر إجراء">
                      {row.lastActionText}
                    </td>
                    <td className="t-cell-actions">
                      <Link
                        className={`t-btn t-btn-sm${row.actionKey === 'record_payment' ? ' t-btn-accent' : ''}`}
                        to={`/offers/${row.id}`}
                      >
                        {row.actionLabel}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="t-empty">
            <div className="t-empty-title">لا عروض تحتاج إجراءً</div>
            <div>العروض المرفوضة محفوظة في قائمة العروض ولا تظهر هنا.</div>
          </div>
        )}
      </div>

      {counts && (
        <div className="t-card">
          <div className="t-card-head">
            <h2 className="t-card-title">أين تتوقف العروض</h2>
            <span className="t-card-meta">هذا الشهر</span>
          </div>
          <div className="t-card-body">
            <div className="t-def">
              <div className="t-def-item">
                <span className="t-def-label">مسودة</span>
                <span className="t-def-value t-num">{formatCount(counts.draft)}</span>
              </div>
              <div className="t-def-item">
                <span className="t-def-label">مُرسل ومتابعات</span>
                <span className="t-def-value t-num">{formatCount(counts.pending)}</span>
              </div>
              <div className="t-def-item">
                <span className="t-def-label">معتمد</span>
                <span className="t-def-value t-num">{formatCount(counts.approved)}</span>
              </div>
              <div className="t-def-item">
                <span className="t-def-label">نسبة الاعتماد</span>
                <span className="t-def-value t-num">{percent(conversion)}</span>
              </div>
            </div>
            <p className="t-hint" style={{ marginBlockStart: 'var(--space-3)' }}>
              نسبة الاعتماد = المعتمد ÷ (المُرسل + المعتمد). والرفض يعيد الفرصة إلى قائمة
              الفرص، فلا يدخل في المقام.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
