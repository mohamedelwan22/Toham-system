import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import DateField from '../../components/DateField';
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
  const [repId, setRepId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // T054 / T059: الملف يُبنى بنفس فلاتر الشاشة، وكل شيت يخضع لها.
  const exportFull = async (): Promise<void> => {
    setExporting(true);
    setExportError(null);
    try {
      const params = new URLSearchParams();
      if (repId) params.set('repId', repId);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const res = await api.get(`/exports/full.xlsx?${params.toString()}`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data as Blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'toham-full-export.xlsx';
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting(false);
    }
  };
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
    // الشهور اللي فيها حركة فقط: الشهر الفاضي ما بياخدش عمود.
  const activeMonths = months.filter((point) => point.approved > 0);
  const maxApproved = Math.max(1, ...activeMonths.map((point) => point.approved));
  // النسبة بتتقاس على الشهر اللي قبله في التقويم بالظبط، مش على آخر شهر ظاهر:
  // لو فيه فجوة (يونيو ثم سبتمبر) النسبة بتفضل «—» بدل ما تتحسب على ٣ شهور.
  const changeOf = (point: MonthlyPoint): number | null => {
    const index = months.findIndex((m) => m.year === point.year && m.month === point.month);
    if (index <= 0) return null;
    const previous = months[index - 1].approved;
    if (!previous) return null;
    return Math.round(((point.approved - previous) / previous) * 100);
  };

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">الأرقام والتقارير</h1>
          <p className="t-sub">
            الأرقام أولًا، ثم اتجاه الاعتماد على الشهور التي فيها حركة، ثم أداء كل مندوب مقابل مستهدفه.
          </p>
        </div>
      </div>

      {dashboard.isError && (
        <div className="t-alert" role="alert">
          {errorMessage(dashboard.error)}
        </div>
      )}

      <div className="t-kpi-grid t-kpi-grid--auto">
        <div className="t-card t-kpi">
          <span className="t-label">المبلغ المعتمد</span>
          <span className="t-def-value t-num">{formatMoney(data?.approvedTotal ?? 0)}</span>
          <span className="t-hint">إجمالي ما اعتمده العملاء</span>
        </div>
        <div className="t-card t-kpi">
          <span className="t-label">المحصّل</span>
          <span className="t-def-value t-num">{formatMoney(data?.collectedTotal ?? 0)}</span>
          <span className="t-hint">ما دخل الخزنة فعلًا</span>
        </div>
        <div className="t-card t-kpi">
          <span className="t-label">لم يُحصّل بعد</span>
          <span className="t-def-value t-num">{formatMoney(data?.remainingTotal ?? 0)}</span>
          <span className="t-hint">معتمد ولم تُسجَّل دفعته</span>
        </div>
        <div className="t-card t-kpi">
          <span className="t-label">التغيّر عن الشهر السابق</span>
          <span className="t-def-value t-num">{percent(data?.approvedDeltaPercent)}</span>
          <span className="t-hint">
            عروض معلّقة الآن: <span className="t-num">{data?.offerStatusCounts?.pending ?? 0}</span>
          </span>
        </div>
      </div>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">اتجاه الاعتماد</h2>
          <span className="t-card-meta">الشهور التي فيها حركة فقط</span>
        </div>
        <div className="t-card-body">
          {activeMonths.length === 0 ? (
            <div className="t-empty">لا توجد اعتمادات مسجّلة بعد.</div>
          ) : (
            <div
              role="list"
              aria-label="المبلغ المعتمد في كل شهر"
              style={{
                display: 'grid',
                gridAutoFlow: 'column',
                gridAutoColumns: 'minmax(0, 1fr)',
                alignItems: 'end',
                gap: 'var(--space-3)',
                borderBlockEnd: '1px solid var(--border)',
              }}
            >
              {activeMonths.map((point) => {
                const delta = changeOf(point);
                const height = Math.max((point.approved / maxApproved) * 120, 8);
                return (
                  <div
                    key={`${point.year}-${point.month}`}
                    role="listitem"
                    title={`${monthName(point.month)} ${point.year}: ${formatMoney(point.approved)}`}
                    style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}
                  >
                    {/* المبلغ فوق العمود مش جواه: مساحة الرسم ثابتة 120px فمهما
                        كبر الرقم العمود بيفضل تحت حد الرسم. */}
                    <span className="t-num" style={{ fontSize: 'var(--text-12)', textAlign: 'center' }}>
                      {formatMoney(point.approved)}
                    </span>
                    <span
                      aria-hidden="true"
                      style={{
                        display: 'block',
                        blockSize: height,
                        borderRadius: '6px 6px 0 0',
                        background: 'var(--brand)',
                      }}
                    />
                    <span className="t-hint" style={{ textAlign: 'center', paddingBlockStart: 6 }}>
                      {monthName(point.month)}
                      {delta === null ? '' : ` · ${delta > 0 ? '+' : ''}${delta}%`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">أداء المناديب مقابل المستهدف</h2>
          <span className="t-card-meta">مرتّب من الأعلى إنجازًا</span>
        </div>
        {repRows.length === 0 ? (
          <div className="t-empty">لا يوجد مناديب بعد.</div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table t-table-labelled">
              <thead>
                <tr>
                  <th scope="col">المندوب</th>
                  <th scope="col">المستهدف</th>
                  <th scope="col">منجز الشهر</th>
                  <th scope="col">نسبة الإنجاز</th>
                  <th scope="col">معتمد</th>
                  <th scope="col">محصّل</th>
                  <th scope="col">فرص</th>
                  <th scope="col">عروض</th>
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
                    <td className="t-cell-amount" data-label="نسبة الإنجاز">
                      {percent(rep.achievement)}
                    </td>
                    <td className="t-cell-amount" data-label="معتمد">
                      {formatMoney(rep.approvedTotal)}
                    </td>
                    <td className="t-cell-amount" data-label="محصّل">
                      {formatMoney(rep.collectedTotal)}
                    </td>
                    <td className="t-cell-amount" data-label="فرص">
                      {rep.opportunities}
                    </td>
                    <td className="t-cell-amount" data-label="عروض">
                      {rep.offers}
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

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">تصدير Excel</h2>
          <span className="t-card-meta">خمس شيتات في ملف واحد</span>
        </div>
        <div className="t-card-body">
          {exportError && (
            <div className="t-alert" role="alert">
              {exportError}
            </div>
          )}
          <div className="t-form-grid t-form-grid--3">
            <div className="t-field">
              <label className="t-label" htmlFor="export-rep">
                المندوب
              </label>
              <select
                id="export-rep"
                className="t-input"
                value={repId}
                onChange={(event) => setRepId(event.target.value)}
              >
                <option value="">كل المناديب</option>
                {repRows.map((rep) => (
                  <option key={rep.id} value={rep.id}>
                    {rep.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="t-field">
              <label className="t-label" htmlFor="export-from">
                من تاريخ
              </label>
              <DateField id="export-from" value={from} onChange={(event) => setFrom(event.target.value)} />
            </div>
            <div className="t-field">
              <label className="t-label" htmlFor="export-to">
                إلى تاريخ
              </label>
              <DateField id="export-to" value={to} onChange={(event) => setTo(event.target.value)} />
            </div>
          </div>
          <p className="t-hint" style={{ marginBlockStart: 'var(--space-3)' }}>
            الشيتات: الفرص، العروض، المعتمدة، الدفعات، الملاحظات. الفلاتر تُطبَّق على الخمسة،
            والتواريخ تُقرأ كتواريخ Excel.
          </p>
        </div>
        <div className="t-card-foot">
          <button
            type="button"
            className="t-btn t-btn-primary"
            onClick={() => void exportFull()}
            disabled={exporting}
          >
            {exporting ? 'جارٍ التصدير…' : 'تصدير Excel (5 شيتات)'}
          </button>
        </div>
      </div>
    </div>
  );
}
