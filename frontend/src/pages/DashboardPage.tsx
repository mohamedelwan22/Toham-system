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
  /// مفتاح الإجراء المطلوب: deadline_passed / issue_offer / record_payment
  actionKey?: string;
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
  todaysPlan?: TodayWorkRow[];
  todaysNotes?: TodayWorkRow[];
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

// بادج الإجراء المطلوب في «ما يحتاج إجراءً الآن»: لون مختلف لكل نوع إجراء
// حتى يُقرأ المطلوب من نظرة واحدة، والنص نفسه جاي من الخادم.
const ACTION_BADGE: Record<string, string> = {
  deadline_passed: 't-badge t-badge-late',
  issue_offer: 't-badge t-badge-upcoming',
  record_payment: 't-badge t-badge-done',
};

const ACTION_BADGE_STYLE: Record<string, CSSProperties> = {
  deadline_passed: { fontWeight: 'var(--weight-bold)' },
  issue_offer: { fontWeight: 'var(--weight-bold)' },
  record_payment: { fontWeight: 'var(--weight-bold)' },
};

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
    <div className="t-card t-kpi">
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

/* الاعتماد شهريًا: one vertical bar per month. Values are readable on hover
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
          الاعتماد شهريًا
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
                  const showValue = point.approved > 0;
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

  const greetingName = user?.name?.trim();

  /* هيرو الترحيب: الترحيب والدعاء وحقل البحث على اليمين، والشهر والسنة على أقصى
     الشمال. حقل البحث شكل فقط في هذه المرحلة، مش مربوط بأي endpoint. */
  const header = (
    <section className="t-hero" aria-label="الترحيب وفترة العرض">
      <div className="t-hero-main">
        <h1 className="t-hero-greeting">
          أهلاً{' '}
          {greetingName ? <span className="t-hero-name">أ. {greetingName}</span> : null}
        </h1>
        <p className="t-hero-dua">نسأل الله لك الرزق الوفير، وأن يجعل يومك خيرًا من أمسك</p>
        <div className="t-hero-search">
          <svg
            className="t-hero-search-icon"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.6-3.6" />
          </svg>
          <input
            type="search"
            className="t-hero-search-input"
            placeholder="ابحث عن عميل، عرض، أو حي"
            aria-label="بحث"
          />
        </div>
      </div>
      <div className="t-hero-period" role="group" aria-label="فترة العرض">
        <select
          id="period-month"
          className="t-input"
          aria-label="الشهر"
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
        <select
          id="period-year"
          className="t-input"
          aria-label="السنة"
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
    </section>
  );

  if (isLoading) {
    return (
      <div className="t-page" aria-busy="true">
        {header}
        <div className="t-kpi-grid">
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
  const todaysPlan = data.todaysPlan ?? todaysWork.filter((row) => row.type === 'planned');
  const todaysNotes = data.todaysNotes ?? todaysWork.filter((row) => row.type === 'note');
  const needsAction = data.needsAction ?? [];
  const repsToday = data.repsToday ?? [];
  const periodLabel = `${monthLabel(month)} ${year}`;

  return (
    <div className="t-page">
      {header}

      <div className="t-kpi-grid">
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
          label="نسبة الإنجاز"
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
              aria-label="نسبة الإنجاز من المستهدف"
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

      <section className="t-card" aria-labelledby="today-tasks-title">
        <div className="t-card-head">
          <h2 className="t-card-title" id="today-tasks-title">
            مهام اليوم
          </h2>
          <span className="t-card-meta">
            <span className="t-cell-num">{todaysPlan.length}</span> مهمة · {periodLabel}
          </span>
        </div>

        {todaysPlan.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا مهام مخططة لليوم</div>
            <div>أضف مهمة بتاريخ اليوم من شاشة «المهام الأسبوعية»، وستظهر هنا.</div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th scope="col">الحي</th>
                  <th scope="col">الموعد</th>
                  <th scope="col">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {todaysPlan.map((row) => (
                  <tr key={row.id}>
                    <td className="t-cell-name" data-label="الحي">
                      <div className="t-cell-strong">{row.title}</div>
                      {row.subtitle && <div className="t-cell-muted">{row.subtitle}</div>}
                    </td>
                    <td className="t-cell-date" data-label="الموعد">
                      {row.time}
                    </td>
                    <td className="t-cell-status" data-label="الحالة">
                      <WorkStatusBadge status={row.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="t-card" aria-labelledby="today-notes-title">
        <div className="t-card-head">
          <h2 className="t-card-title" id="today-notes-title">
            ملاحظات اليوم
          </h2>
          <span className="t-card-meta">
            <span className="t-cell-num">{todaysNotes.length}</span> ملاحظة · {periodLabel}
          </span>
        </div>

        {todaysNotes.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا ملاحظات لهذا اليوم</div>
            <div>سجّل ملاحظة بتاريخ اليوم من شاشة «الملاحظات»، وستظهر هنا بموعدها.</div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th scope="col">العميل</th>
                  <th scope="col">المطلوب</th>
                  <th scope="col">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {todaysNotes.map((row) => (
                  <tr key={row.id}>
                    <td className="t-cell-name" data-label="العميل">
                      {row.title}
                    </td>
                    <td className="t-cell-meta" data-label="المطلوب">
                      {row.subtitle}
                    </td>
                    <td className="t-cell-status" data-label="الحالة">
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
                  <th scope="col">الفرصة</th>
                  <th scope="col">الحي</th>
                  <th scope="col">الحالة</th>
                  <th scope="col">آخر إجراء</th>
                  <th scope="col">المطلوب</th>
                </tr>
              </thead>
              <tbody>
                {needsAction.map((row) => (
                  <tr key={row.id}>
                    <td className="t-cell-name" data-label="الفرصة">
                      {row.opportunityName ?? row.clientName}
                    </td>
                    <td className="t-cell-meta" data-label="الحي">
                      {row.districtName || '—'}
                    </td>
                    <td className="t-cell-status" data-label="الحالة">
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="t-cell-date" data-label="آخر إجراء">
                      {row.lastActionText}
                    </td>
                    <td className="t-cell-meta" data-label="المطلوب">
                      <span className={ACTION_BADGE[row.actionKey ?? ''] ?? 't-badge'} style={ACTION_BADGE_STYLE[row.actionKey ?? '']}>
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
                  <th scope="col">المندوب</th>
                  <th scope="col">زيارات اليوم</th>
                  <th scope="col">عروض مرسلة اليوم</th>
                  <th scope="col">تذكيرات اليوم</th>
                  <th scope="col">المعتمد في الفترة</th>
                </tr>
              </thead>
              <tbody>
                {repsToday.map((rep) => (
                  <tr key={rep.repId}>
                    <td className="t-cell-name" data-label="المندوب">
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
