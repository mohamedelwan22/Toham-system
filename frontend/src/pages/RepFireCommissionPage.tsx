import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { formatMoney } from '../lib/format';
import '../styles/toham.css';

type FireRow = {
  id: string | null;
  year: number;
  month: number;
  day: number | null;
  repId: string | null;
  repName: string | null;
  totalIncome: number;
  commission: number;
  due: number;
  saved: boolean;
  updatedAt: string | null;
};

const MONTHS = [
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

/**
 * عمولة الطفايات — للمندوب.
 *
 * بيدخل هنا سجلاته هو بس. أي سجل بيضيفه المدير أو بيعدّله أو بيمسحه بيظهر
 * هنا على طول، لأن الشاشة بتقرأ نفس السجل من الخادم.
 */
export default function RepFireCommissionPage(): JSX.Element {
  const fire = useQuery({
    queryKey: ['my-fire-commission'],
    queryFn: async () =>
      (await api.get('/commissions/fire/me')).data.data.rows as FireRow[],
  });

  const rows = fire.data ?? [];
  const total = rows.reduce(
    (sum, row) => ({
      totalIncome: sum.totalIncome + row.totalIncome,
      commission: sum.commission + row.commission,
      due: sum.due + row.due,
    }),
    { totalIncome: 0, commission: 0, due: 0 }
  );

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">عمولة الطفايات</h1>
          <p className="t-sub">عمولتك المسجّلة لك، شهر بشهر.</p>
        </div>
      </div>

      {fire.isPending ? (
        <section className="t-card">
          <div className="t-card-body">
            <p className="t-hint">جارٍ تحميل العمولة…</p>
          </div>
        </section>
      ) : fire.isError ? (
        <section className="t-card">
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              تعذّر تحميل العمولة.
            </div>
            <button type="button" className="t-btn t-btn-ghost" onClick={() => void fire.refetch()}>
              إعادة المحاولة
            </button>
          </div>
        </section>
      ) : rows.length === 0 ? (
        <section className="t-card">
          <div className="t-empty">
            <p className="t-empty-title">لا توجد عمولة مسجّلة لك بعد</p>
            <p>لما تسجّل عمولة لك في الإدارة، هتظهر هنا.</p>
          </div>
        </section>
      ) : (
        <>
          <div className="t-kpi-grid">
            {[
              {
                label: 'إجمالي الدخل',
                value: <span className="t-cell-num">{formatMoney(total.totalIncome)}</span>,
              },
              {
                label: 'العمولة',
                value: <span className="t-cell-num">{formatMoney(total.commission)}</span>,
              },
              {
                label: 'المستحق',
                value: <span className="t-cell-num">{formatMoney(total.due)}</span>,
              },
            ].map((item) => (
              <div key={item.label} className="t-card t-kpi">
                <div className="t-label">{item.label}</div>
                <div
                  style={{
                    fontSize: 'var(--text-24)',
                    fontWeight: 'var(--weight-heavy)',
                    lineHeight: 1.3,
                  }}
                >
                  {item.value} <small>ر.س</small>
                </div>
              </div>
            ))}
          </div>

          <section className="t-card" aria-labelledby="my-fire-title">
            <div className="t-card-head">
              <h2 id="my-fire-title" className="t-card-title">
                السجلات
              </h2>
            </div>
            <div className="t-table-wrap">
              <table className="t-table t-table-labelled" aria-labelledby="my-fire-title">
                <thead>
                  <tr>
                    <th scope="col">الشهر</th>
                    <th scope="col">اليوم</th>
                    <th scope="col">إجمالي الدخل</th>
                    <th scope="col">العمولة</th>
                    <th scope="col">المستحق</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id ?? `${row.year}-${row.month}`}>
                      <td className="t-cell-name" data-label="الشهر">
                        {MONTHS[row.month - 1]} {row.year}
                      </td>
                      <td className="t-cell-num" data-label="اليوم">
                        {row.day ?? '\u2014'}
                      </td>
                      <td className="t-cell-amount" data-label="إجمالي الدخل">
                        {formatMoney(row.totalIncome)} ر.س
                      </td>
                      <td className="t-cell-amount" data-label="العمولة">
                        {formatMoney(row.commission)} ر.س
                      </td>
                      <td className="t-cell-amount" data-label="المستحق">
                        {formatMoney(row.due)} ر.س
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
