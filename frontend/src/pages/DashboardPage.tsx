import { useRef, type CSSProperties, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import StatusBadge from '../components/StatusBadge';
import '../styles/toham.css';

/* --------------------------------------------------------------- types */

type MonthlyPoint = { year: number; month: number; label: string; approved: number };

type OfferStatusCounts = { draft: number; pending: number; approved: number; rejected: number };

type OpportunityStatusCounts = {
  opportunity: number;
  lead: number;
  offer_sent: number;
  approved: number;
  rejected: number;
};

type NeedsActionRow = {
  id: string;
  type: string;
  clientName: string;
  opportunityName?: string | null;
  districtName: string;
  status: string;
  lastActionText: string;
  actionLabel: string;
};

type TodayWorkRow = {
  id: string;
  type: string;
  title: string;
  subtitle: string;
  time: string;
  status: string;
};

type RepTodayRow = {
  repId: string;
  name: string;
  visitsToday: number;
  offersSentToday: number;
  notesDueToday: number;
  approvedTotal: number;
};

type DashboardData = {
  approvedTotal: number;
  collectedTotal: number;
  remainingTotal: number;
  targetAmount: number | null;
  achievement: number | null;
  pendingOffers: number;
  overdueOffers: number;
  notesDue: number;
  year?: number;
  month?: number;
  todaysVisits?: Array<{
    id: string;
    name: string;
    status: string;
    result: string;
    district: { name: string };
  }>;
  plannedDistricts?: Array<{ id: string; name: string; plannedVisitDate: string | null }>;
  previousApprovedTotal?: number | null;
  approvedDeltaPercent?: number | null;
  monthlyApproved?: MonthlyPoint[];
  offerStatusCounts?: OfferStatusCounts;
  opportunityStatusCounts?: OpportunityStatusCounts;
  needsAction?: NeedsActionRow[];
  todaysWork?: TodayWorkRow[];
  repsToday?: RepTodayRow[];
};

/* ------------------------------------------------------------- helpers */

const numberFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

const money = (n: number) => numberFmt.format(Math.round(n));

const Money = ({ value }: { value: number }) => (
  <>
    <span className="t-cell-num">{money(value)}</span> <small>ر.س</small>
  </>
);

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

const monthLabel = (month: number) => MONTH_NAMES[month - 1] ?? String(month);

const WORK_TYPE_LABELS: Record<string, string> = {
  visit: 'زيارة مسجلة',
  planned: 'زيارة مخططة',
  note: 'تذكير',
  followup: 'متابعة عرض',
};

const WORK_STATUS: Record<string, { label: string; className: string; style?: CSSProperties }> = {
  upcoming: { label: 'قادمة', className: 't-badge t-badge-upcoming' },
  due: {
    label: 'مستحقة',
    className: 't-badge',
    style: {
      background: 'var(--brand-soft)',
      borderColor: 'var(--brand-soft)',
      color: 'var(--brand)',
    },
  },
  late: { label: 'متأخرة', className: 't-badge t-badge-late' },
};

const WorkStatusBadge = ({ status }: { status: string }) => {
  const meta = WORK_STATUS[status] ?? {
    label: status,
    className: 't-badge t-badge-upcoming',
  };
  return (
    <span className={meta.className} style={meta.style}>
      {meta.label}
    </span>
  );
};

/* One KPI card: label, value, secondary line. The track is optional. */
function KpiCard({
  label,
  value,
  secondary,
  children,
}: {
  label: string;
  value: ReactNode;
  secondary: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      className="t-card"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-2)',
        padding: 'var(--space-4) var(--space-5)',
        minWidth: 0,
      }}
    >
      <div className="t-label">{label}</div>
      <div
        style={{
          fontSize: 'var(--text-24)',
          fontWeight: 'var(--weight-heavy)',
          lineHeight: 1.3,
          fontVariantNumeric: 'tabular-nums',
          color: 'var(--text)',
        }}
      >
        {value}
      </div>
      {children}
      <div className="t-hint" style={{ marginBlockStart: 'auto' }}>
        {secondary}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- charts */

const CHART_HEIGHT = 148;
const VALUE_SLOT = 22;
const BAR_AREA = CHART_HEIGHT - VALUE_SLOT;

/* التحقيق شهريًا: one vertical bar per month. Values are readable on hover
   through a title attribute and printed above the tallest bars. On a narrow
   screen the plot scrolls inside its card so the page never overflows. */
function MonthlyApprovedChart({ points }: { points: MonthlyPoint[] }) {
  const max = points.reduce((m, p) => Math.max(m, p.approved), 0);
  const hasData = points.length > 0 && max > 0;
  const total = points.reduce((sum, p) => sum + p.approved, 0);

  return (
    <section className="t-card" aria-labelledby="chart-monthly-title">
      <div className="t-card-head">
        <h2 className="t-card-title" id="chart-monthly-title">
          التحقيق شهريًا
        </h2>
        <span className="t-card-meta">
          {hasData ? (
            <>
              الإجمالي <span className="t-cell-num">{money(total)}</span> ر.س
            </>
          ) : (
            'لا توجد تعميدات في هذه الأشهر'
          )}
        </span>
      </div>

      <div className="t-card-body">
        {!hasData ? (
          <div className="t-empty">
            <div className="t-empty-title">لا توجد تعميدات مسجلة</div>
            <div>ستظهر الأعمدة بعد تسجيل أول تعميد على عرض.</div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto', overscrollBehaviorX: 'contain' }}>
            <div style={{ minWidth: `${points.length * 34}px` }}>
              <div
                role="list"
                aria-label="المبلغ المعتمد لكل شهر"
                style={{
                  display: 'grid',
                  gridAutoFlow: 'column',
                  gridAutoColumns: 'minmax(0, 1fr)',
                  alignItems: 'end',
                  gap: 'var(--space-2)',
                  height: `${CHART_HEIGHT}px`,
                  borderBlockEnd: '1px solid var(--border)',
                }}
              >
                {points.map((point) => {
                  const ratio = max > 0 ? point.approved / max : 0;
                  const showValue = ratio >= 0.7;
                  const label = `${point.label}: ${money(point.approved)} ر.س`;
                  return (
                    <div
                      role="listitem"
                      key={`${point.year}-${point.month}`}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'flex-end',
                        alignItems: 'center',
                        height: '100%',
                        minWidth: 0,
                      }}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          height: `${VALUE_SLOT}px`,
                          lineHeight: `${VALUE_SLOT}px`,
                          maxWidth: '100%',
                          textAlign: 'center',
                          overflow: 'hidden',
                          fontSize: 'clamp(10px, 2.9vw, 13px)',
                          fontWeight: 'var(--weight-bold)',
                          color: 'var(--text-muted)',
                          fontVariantNumeric: 'tabular-nums',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {showValue ? money(point.approved) : ''}
                      </span>
                      <div
                        title={label}
                        aria-label={label}
                        style={{
                          width: '100%',
                          maxWidth: '46px',
                          flex: '0 0 auto',
                          height: point.approved > 0 ? `${Math.max(ratio * BAR_AREA, 3)}px` : '2px',
                          background: point.approved > 0 ? 'var(--brand)' : 'var(--border)',
                          borderRadius: 'var(--radius-sm) var(--radius-sm) 0 0',
                        }}
                      />
                    </div>
                  );
                })}
              </div>

              <div
                aria-hidden="true"
                style={{
                  display: 'grid',
                  gridAutoFlow: 'column',
                  gridAutoColumns: 'minmax(0, 1fr)',
                  gap: 'var(--space-2)',
                  paddingBlockStart: 'var(--space-2)',
                }}
              >
                {points.map((point) => (
                  <div
                    key={`label-${point.year}-${point.month}`}
                    style={{
                      textAlign: 'center',
                      fontSize: 'clamp(10px, 3.1vw, 13px)',
                      color: 'var(--text-muted)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {point.label}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/* حالة العروض: four labelled figures, each with its count and a bar whose
   length is proportional to the largest figure. */
function OfferStatusChart({ counts }: { counts: OfferStatusCounts }) {
  const rows = [
    {
      key: 'draft',
      label: 'بانتظار إصدار العرض',
      value: counts.draft,
      colour: 'var(--text-faint)',
    },
    { key: 'pending', label: 'قيد المتابعة', value: counts.pending, colour: 'var(--warn)' },
    { key: 'approved', label: 'معتمدة', value: counts.approved, colour: 'var(--ok)' },
    { key: 'rejected', label: 'مرفوضة', value: counts.rejected, colour: 'var(--danger)' },
  ];
  const max = rows.reduce((m, r) => Math.max(m, r.value), 0);
  const total = rows.reduce((sum, r) => sum + r.value, 0);

  return (
    <section className="t-card" aria-labelledby="chart-status-title">
      <div className="t-card-head">
        <h2 className="t-card-title" id="chart-status-title">
          حالة العروض
        </h2>
        <span className="t-card-meta">
          <span className="t-cell-num">{total}</span> عرضًا
        </span>
      </div>

      <div className="t-card-body">
        {total === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا توجد عروض بعد</div>
            <div>أصدر أول عرض من شاشة العميل المحتمل ليظهر هنا.</div>
          </div>
        ) : (
          <ul
            style={{
              listStyle: 'none',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-3)',
            }}
          >
            {rows.map((row) => (
              <li
                key={row.key}
                style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    gap: 'var(--space-3)',
                  }}
                >
                  <span style={{ fontSize: 'var(--text-15)' }}>{row.label}</span>
                  <span
                    className="t-cell-num"
                    style={{ fontWeight: 'var(--weight-bold)', fontSize: 'var(--text-15)' }}
                  >
                    {row.value}
                  </span>
                </div>
                <div
                  style={{
                    height: '8px',
                    background: 'var(--surface-muted)',
                    borderRadius: 'var(--radius-sm)',
                    overflow: 'hidden',
                  }}
                  role="presentation"
                >
                  <div
                    style={{
                      width:
                        max > 0 && row.value > 0
                          ? `${Math.max((row.value / max) * 100, 4)}%`
                          : '0%',
                      height: '100%',
                      background: row.colour,
                      borderRadius: 'var(--radius-sm)',
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/* حالة الفرص: five labelled figures, each with its count and a bar whose
   length is proportional to the largest figure. Colour follows the stage of
   the opportunity, and every bar carries its Arabic label, so colour is never
   the only signal. */
function OpportunityStatusChart({ counts }: { counts: OpportunityStatusCounts }) {
  const rows = [
    {
      key: 'opportunity',
      label: 'فرصة',
      value: counts.opportunity,
      colour: 'var(--text-faint)',
    },
    { key: 'lead', label: 'عميل محتمل', value: counts.lead, colour: 'var(--text-muted)' },
    { key: 'offer_sent', label: 'عرض مرسل', value: counts.offer_sent, colour: 'var(--warn)' },
    { key: 'approved', label: 'معتمد', value: counts.approved, colour: 'var(--ok)' },
    { key: 'rejected', label: 'مرفوض', value: counts.rejected, colour: 'var(--danger)' },
  ];
  const max = rows.reduce((m, r) => Math.max(m, r.value), 0);
  const total = rows.reduce((sum, r) => sum + r.value, 0);

  return (
    <section className="t-card" aria-labelledby="chart-opportunity-title">
      <div className="t-card-head">
        <h2 className="t-card-title" id="chart-opportunity-title">
          حالة الفرص
        </h2>
        <span className="t-card-meta">
          <span className="t-cell-num">{counts.opportunity + counts.lead}</span> فرصة مفتوحة ·{' '}
          <span className="t-cell-num">{total - counts.opportunity - counts.lead}</span> مغلقة
        </span>
      </div>

      <div className="t-card-body">
        {total === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا توجد فرص بعد</div>
            <div>سجّل أول فرصة من شاشة الفرص ليظهر هنا.</div>
          </div>
        ) : (
          <ul
            style={{
              listStyle: 'none',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-3)',
            }}
          >
            {rows.map((row) => (
              <li
                key={row.key}
                style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    gap: 'var(--space-3)',
                  }}
                >
                  <span style={{ fontSize: 'var(--text-15)' }}>{row.label}</span>
                  <span
                    className="t-cell-num"
                    style={{ fontWeight: 'var(--weight-bold)', fontSize: 'var(--text-15)' }}
                  >
                    {row.value}
                  </span>
                </div>
                <div
                  style={{
                    height: '8px',
                    background: 'var(--surface-muted)',
                    borderRadius: 'var(--radius-sm)',
                    overflow: 'hidden',
                  }}
                  role="presentation"
                >
                  <div
                    style={{
                      width:
                        max > 0 && row.value > 0
                          ? `${Math.max((row.value / max) * 100, 4)}%`
                          : '0%',
                      height: '100%',
                      background: row.colour,
                      borderRadius: 'var(--radius-sm)',
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- page */

const PERIOD_YEARS_BACK = 3;

export default function DashboardPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const today = new Date();
  const year = Number(searchParams.get('year')) || today.getFullYear();
  const month = Number(searchParams.get('month')) || today.getMonth() + 1;

  /* The dashboard query keeps the app-wide ['dashboard'] key so the shell can
     read the same cached payload. The chosen period travels in a ref, and a
     period change refetches that one key instead of inventing a new one. */
  const period = useRef({ year, month });
  period.current = { year, month };

  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: async () => {
      const chosen = period.current;
      const res = await api.get('/dashboard', {
        params: { year: chosen.year, month: chosen.month },
      });
      return res.data.data as DashboardData;
    },
  });

  const changePeriod = (nextYear: number, nextMonth: number) => {
    period.current = { year: nextYear, month: nextMonth };
    const next = new URLSearchParams(searchParams);
    next.set('year', String(nextYear));
    next.set('month', String(nextMonth));
    setSearchParams(next, { replace: true });
    void queryClient.refetchQueries({ queryKey: ['dashboard'] });
  };

  const yearOptions: number[] = [];
  for (let y = today.getFullYear(); y >= today.getFullYear() - PERIOD_YEARS_BACK; y -= 1) {
    yearOptions.push(y);
  }
  if (!yearOptions.includes(year)) yearOptions.unshift(year);

  const header = (
    <div className="t-header">
      <div className="t-header-text">
        <h1 className="t-title">لوحة التحكم</h1>
        <p className="t-sub">
          المبلغ المعتمد والمحصّل والمتبقي ونسبة التحقيق، وما يحتاج إجراءً الآن، وأعمال اليوم
          وتذكيراته.
        </p>
      </div>
      <div className="t-actions" role="group" aria-label="فترة العرض">
        <div className="t-field" style={{ minWidth: '140px' }}>
          <label className="t-label" htmlFor="period-month">
            الشهر
          </label>
          <select
            id="period-month"
            className="t-input"
            value={month}
            disabled={isFetching}
            onChange={(event) => changePeriod(year, Number(event.target.value))}
          >
            {MONTH_NAMES.map((name, index) => (
              <option key={name} value={index + 1}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="t-field" style={{ minWidth: '120px' }}>
          <label className="t-label" htmlFor="period-year">
            السنة
          </label>
          <select
            id="period-year"
            className="t-input"
            value={year}
            disabled={isFetching}
            onChange={(event) => changePeriod(Number(event.target.value), month)}
          >
            {yearOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );

  if (isLoading) {
    return (
      <div className="t-page" aria-busy="true">
        {header}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))',
            gap: 'var(--space-4)',
          }}
        >
          {[0, 1, 2, 3, 4, 5].map((card) => (
            <div className="t-card" key={card} style={{ padding: 'var(--space-4)' }}>
              <span className="t-skeleton t-skeleton-cell-sm" />
              <div style={{ marginBlockStart: 'var(--space-3)' }}>
                <span className="t-skeleton t-skeleton-title" />
              </div>
            </div>
          ))}
        </div>
        <div className="t-card" style={{ padding: 'var(--space-5)' }}>
          <span className="t-skeleton t-skeleton-cell" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="t-page">
        {header}
        <div className="t-alert" role="alert">
          تعذر تحميل لوحة التحكم: {errorMessage(error)}
        </div>
      </div>
    );
  }

  if (!data) return <div className="t-page">{header}</div>;

  const isAdmin = user?.role === 'admin';
  const target = data.targetAmount;
  const hasTarget = target !== null && target > 0;
  const achievementPercent =
    hasTarget && data.achievement !== null ? Math.round(data.achievement) : null;
  const previousTotal = data.previousApprovedTotal ?? null;
  const deltaPercent = data.approvedDeltaPercent;
  const hasPrevious = previousTotal !== null && previousTotal > 0 && deltaPercent !== null;
  const isUp = (deltaPercent ?? 0) > 0;
  const isFlat = (deltaPercent ?? 0) === 0;

  const monthly = data.monthlyApproved ?? [];
  const statusCounts: OfferStatusCounts = data.offerStatusCounts ?? {
    draft: 0,
    pending: data.pendingOffers,
    approved: 0,
    rejected: 0,
  };
  const opportunityCounts: OpportunityStatusCounts = data.opportunityStatusCounts ?? {
    opportunity: 0,
    lead: 0,
    offer_sent: 0,
    approved: 0,
    rejected: 0,
  };
  const todaysWork = data.todaysWork ?? [];
  const needsAction = data.needsAction ?? [];
  const repsToday = data.repsToday ?? [];
  const periodLabel = `${monthLabel(month)} ${year}`;

  return (
    <div className="t-page">
      {header}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))',
          gap: 'var(--space-4)',
        }}
      >
        <KpiCard
          label="المبلغ المعتمد"
          value={<Money value={data.approvedTotal} />}
          secondary={
            hasPrevious ? (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 'var(--space-1)',
                  color: isUp ? 'var(--ok)' : isFlat ? 'var(--text-muted)' : 'var(--danger)',
                  fontWeight: 'var(--weight-bold)',
                }}
              >
                {!isFlat && (
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    style={{ transform: isUp ? 'none' : 'rotate(180deg)' }}
                  >
                    <path d="M12 19V5M6 11l6-6 6 6" />
                  </svg>
                )}
                <span className="t-cell-num">{Math.abs(Math.round(deltaPercent ?? 0))}%</span>
                <span style={{ color: 'var(--text-muted)', fontWeight: 'var(--weight-regular)' }}>
                  عن الشهر الماضي ({money(previousTotal ?? 0)} ر.س)
                </span>
              </span>
            ) : (
              <span className="t-hint">لا توجد بيانات للشهر الماضي للمقارنة</span>
            )
          }
        />

        <KpiCard
          label="المحصّل"
          value={<Money value={data.collectedTotal} />}
          secondary={`الدفعات المسجلة في ${periodLabel}`}
        />

        <KpiCard
          label="المتبقي"
          value={<Money value={data.remainingTotal} />}
          secondary="المعتمد ناقص المحصّل في الفترة"
        />

        <KpiCard
          label="نسبة التحقيق"
          value={
            achievementPercent !== null ? (
              <>
                <span className="t-cell-num">{achievementPercent}</span>
                <small>%</small>
              </>
            ) : (
              'لا يوجد مستهدف'
            )
          }
          secondary={
            hasTarget ? (
              <>
                من مستهدف <span className="t-cell-num">{money(target ?? 0)}</span> ر.س
              </>
            ) : (
              'لا يوجد مستهدف لهذه الفترة'
            )
          }
        >
          {achievementPercent !== null && (
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(achievementPercent, 100)}
              aria-label="نسبة التحقيق من المستهدف"
              style={{
                height: '6px',
                background: 'var(--surface-muted)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${Math.min(achievementPercent, 100)}%`,
                  height: '100%',
                  background: 'var(--brand)',
                }}
              />
            </div>
          )}
        </KpiCard>

        <KpiCard
          label="عروض قيد المتابعة"
          value={<span className="t-cell-num">{data.pendingOffers}</span>}
          secondary={
            data.overdueOffers > 0 ? (
              <span style={{ color: 'var(--brand)', fontWeight: 'var(--weight-bold)' }}>
                <span className="t-cell-num">{data.overdueOffers}</span> انتهت مهلة ٧٢ ساعة
              </span>
            ) : (
              'كل العروض داخل مهلة ٧٢ ساعة'
            )
          }
        />

        <KpiCard
          label="تذكيرات اليوم"
          value={<span className="t-cell-num">{data.notesDue}</span>}
          secondary="ملاحظات ومتابعات مستحقة"
        />
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))',
          gap: 'var(--space-4)',
          alignItems: 'stretch',
        }}
      >
        <MonthlyApprovedChart points={monthly} />
        <OfferStatusChart counts={statusCounts} />
        <OpportunityStatusChart counts={opportunityCounts} />
      </div>

      <section className="t-card" aria-labelledby="today-work-title">
        <div className="t-card-head">
          <h2 className="t-card-title" id="today-work-title">
            أعمال اليوم
          </h2>
          <span className="t-card-meta">
            <span className="t-cell-num">{todaysWork.length}</span> عملًا · {periodLabel}
          </span>
        </div>

        {todaysWork.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا أعمال مسجلة اليوم</div>
            <div>سجّل زيارة أو تذكيرًا، وسيظهر هنا بموعده وحالته.</div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>النوع</th>
                  <th>العميل أو الحي</th>
                  <th>الموعد</th>
                  <th>الحالة</th>
                </tr>
              </thead>
              <tbody>
                {todaysWork.map((row) => (
                  <tr key={row.id}>
                    <td data-label="النوع">
                      <span
                        className="t-badge"
                        style={{
                          background: 'var(--surface-muted)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {WORK_TYPE_LABELS[row.type] ?? row.type}
                      </span>
                    </td>
                    <td className="t-cell-block" data-label="العميل أو الحي">
                      <div className="t-cell-strong">{row.title}</div>
                      {row.subtitle && <div className="t-cell-muted">{row.subtitle}</div>}
                    </td>
                    <td className="t-cell-muted t-cell-nowrap" data-label="الموعد">
                      {row.time}
                    </td>
                    <td data-label="الحالة">
                      <WorkStatusBadge status={row.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="t-card" aria-labelledby="needs-action-title">
        <div className="t-card-head">
          <h2 className="t-card-title" id="needs-action-title">
            ما يحتاج إجراء الآن
          </h2>
          <span className="t-card-meta">
            <span className="t-cell-num">{needsAction.length}</span> بندًا بحسب الأولوية
          </span>
        </div>

        {needsAction.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا شيء يحتاج إجراءً الآن</div>
            <div>كل العروض والملاحظات في مواعيدها.</div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>الفرصة</th>
                  <th>الحي</th>
                  <th>الحالة</th>
                  <th>آخر إجراء</th>
                  <th>المطلوب</th>
                </tr>
              </thead>
              <tbody>
                {needsAction.map((row) => (
                  <tr key={row.id}>
                    <td className="t-cell-strong" data-label="الفرصة">
                      {row.opportunityName ?? row.clientName}
                    </td>
                    <td className="t-cell-muted" data-label="الحي">
                      {row.districtName || '—'}
                    </td>
                    <td data-label="الحالة">
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="t-cell-muted t-cell-nowrap" data-label="آخر إجراء">
                      {row.lastActionText}
                    </td>
                    <td data-label="المطلوب">
                      <span
                        className="t-badge"
                        style={{
                          background: 'var(--brand-soft)',
                          borderColor: 'var(--brand-line)',
                          color: 'var(--brand)',
                        }}
                      >
                        {row.actionLabel}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {isAdmin && repsToday.length > 0 && (
        <section className="t-card" aria-labelledby="reps-today-title">
          <div className="t-card-head">
            <h2 className="t-card-title" id="reps-today-title">
              المندوبون اليوم
            </h2>
            <span className="t-card-meta">
              <span className="t-cell-num">{repsToday.length}</span> مندوبًا · {periodLabel}
            </span>
          </div>
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>المندوب</th>
                  <th>زيارات اليوم</th>
                  <th>عروض مرسلة اليوم</th>
                  <th>تذكيرات اليوم</th>
                  <th>المعتمد في الفترة</th>
                </tr>
              </thead>
              <tbody>
                {repsToday.map((rep) => (
                  <tr key={rep.repId}>
                    <td className="t-cell-strong" data-label="المندوب">
                      {rep.name}
                    </td>
                    <td className="t-cell-num" data-label="زيارات اليوم">
                      {rep.visitsToday}
                    </td>
                    <td className="t-cell-num" data-label="عروض مرسلة اليوم">
                      {rep.offersSentToday}
                    </td>
                    <td className="t-cell-num" data-label="تذكيرات اليوم">
                      {rep.notesDueToday}
                    </td>
                    <td className="t-cell-num" data-label="المعتمد في الفترة">
                      <Money value={rep.approvedTotal} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
