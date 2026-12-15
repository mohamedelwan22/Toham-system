import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import '../../styles/toham.css';

type MonthlyPoint = { year: number; month: number; label: string; approved: number };

type DashboardData = {
  approvedTotal: number;
  collectedTotal: number;
  remainingTotal: number;
  previousApprovedTotal?: number | null;
  approvedDeltaPercent?: number | null;
  monthlyApproved?: MonthlyPoint[];
  offerStatusCounts?: { draft: number; pending: number; approved: number; rejected: number };
};

type RepRow = {
  id: string;
  name: string;
  targetAmount: number | null;
  achievedThisMonth: number;
  achievement: number | null;
  approvedTotal: number;
  collectedTotal: number;
  offers: number;
  opportunities: number;
};

const percent = (value: number | null | undefined): string =>
  value === null || value === undefined ? '—' : `${Math.round(value)}%`;

const monthName = (month: number): string =>
  ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'][
    month - 1
  ];

/**
 * الأرقام والتقارير — أرقام تُقرأ لرفع المبيعات لا للزينة.
 *
 * كل جدول هنا يجيب سؤالًا واحدًا: أين الاتجاه؟ من فوق مستهدفه ومن تحته؟ وأين
 * تتجمع الأموال غير المحصّلة؟ ولا رقم هنا يُكتب يدويًا؛ كلها من نفس مصادر اللوحة.
 */
export default function AdminReportsPage(): JSX.Element {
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
      return res.data.data as { reps: RepRow[] };
    },
  });

  const data = dashboard.data;
  const months = data?.monthlyApproved ?? [];
  const repRows = reps.data?.reps ?? [];
  const sorted = [...repRows].sort((a, b) => (b.achievement ?? -1) - (a.achievement ?? -1));
  const maxApproved = Math.max(1, ...months.map((point) => point.approved));

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">الأرقام والتقارير</h1>
          <p className="t-sub">
            اتجاه الاعتماد على ستة أشهر، وأداء كل مندوب مقابل مستهدفه، والمبالغ التي لم تُحصّل بعد.
          </p>
        </div>
      </div>

      {dashboard.isError && (
        <div className="t-alert" role="alert">
          {errorMessage(dashboard.error)}
        </div>
      )}

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">اتجاه الاعتماد</h2>
          <span className="t-card-meta">آخر ستة أشهر</span>
        </div>
        {months.length === 0 ? (
          <div className="t-empty">لا توجد اعتمادات مسجّلة بعد.</div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>الشهر</th>
                  <th>المعتمد</th>
                  <th>الاتجاه</th>
                  <th>التغيّر</th>
                </tr>
              </thead>
              <tbody>
                {months.map((point, index) => {
                  const previous = index > 0 ? months[index - 1].approved : null;
                  const delta =
                    previous === null || previous === 0
                      ? null
                      : Math.round(((point.approved - previous) / previous) * 100);
                  return (
                    <tr key={point.label}>
                      <td className="t-cell-name" data-label="الشهر">
                        {monthName(point.month)} {point.year}
                      </td>
                      <td className="t-cell-amount" data-label="المعتمد">
                        {formatMoney(point.approved)}
                      </td>
                      <td data-label="الاتجاه">
                        <span
                          aria-hidden="true"
                          style={{
                            display: 'block',
                            blockSize: 8,
                            inlineSize: `${Math.max((point.approved / maxApproved) * 100, 2)}%`,
                            borderRadius: 999,
                            background: 'var(--brand)',
                          }}
                        />
                      </td>
                      <td className="t-cell-muted" data-label="التغيّر">
                        {delta === null ? '—' : `${delta > 0 ? '+' : ''}${delta}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="t-card-body">
          <div className="t-def">
            <div className="t-def-item">
              <span className="t-def-label">محصّل</span>
              <span className="t-def-value t-num">{formatMoney(data?.collectedTotal ?? 0)}</span>
            </div>
            <div className="t-def-item">
              <span className="t-def-label">لم يُحصّل بعد</span>
              <span className="t-def-value t-num">{formatMoney(data?.remainingTotal ?? 0)}</span>
            </div>
            <div className="t-def-item">
              <span className="t-def-label">التغيّر عن الشهر السابق</span>
              <span className="t-def-value t-num">{percent(data?.approvedDeltaPercent)}</span>
            </div>
            <div className="t-def-item">
              <span className="t-def-label">عروض معلّقة</span>
              <span className="t-def-value t-num">{data?.offerStatusCounts?.pending ?? 0}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">أداء المناديب مقابل المستهدف</h2>
          <span className="t-card-meta">مرتّب من الأعلى تحقيقًا</span>
        </div>
        {repRows.length === 0 ? (
          <div className="t-empty">لا يوجد مناديب بعد.</div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>المندوب</th>
                  <th>المستهدف</th>
                  <th>منجز الشهر</th>
                  <th>التحقيق</th>
                  <th>معتمد (كل الفترات)</th>
                  <th>محصّل</th>
                  <th>فرص / عروض</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((rep) => (
                  <tr key={rep.id}>
                    <td className="t-cell-name" data-label="المندوب">
                      {rep.name}
                    </td>
                    <td className="t-cell-amount" data-label="المستهدف">
                      {rep.targetAmount === null ? 'لا يوجد' : formatMoney(rep.targetAmount)}
                    </td>
                    <td className="t-cell-amount" data-label="منجز الشهر">
                      {formatMoney(rep.achievedThisMonth)}
                    </td>
                    <td data-label="التحقيق">{percent(rep.achievement)}</td>
                    <td data-label="معتمد">{formatMoney(rep.approvedTotal)}</td>
                    <td data-label="محصّل">{formatMoney(rep.collectedTotal)}</td>
                    <td className="t-cell-muted" data-label="فرص / عروض">
                      {rep.opportunities} / {rep.offers}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="t-card-body">
          <p className="t-hint">
            المندوب الذي تحت مستهدفه بفارق كبير يحتاج زيارة منك قبل آخر الشهر، لا تقريرًا بعده.
          </p>
        </div>
      </div>
    </div>
  );
}
