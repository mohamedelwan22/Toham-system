import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { formatMoney } from '../lib/format';
import '../styles/toham.css';

type CommissionRow = {
  repId: string;
  name: string;
  targetAmount: number;
  achieved: number;
  achievementPercent: number | null;
  metTarget: boolean;
  percent: number | null;
  commission: number;
};

type Payload = { year: number; month: number; row: CommissionRow };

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
 * عمولة المندوب.
 *
 * المندوب بيشوف عمولته هو على المعتمد بتاعه في الشهر، محسوبة بنسبته اللي
 * حددها المدير. الرقم بيتحسب من نفس البيانات اللي في الإدارة، فأي اعتماد أو
 * تعديل نسبة بيظهر هنا على طول من غير أي خطوة إضافية.
 */
export default function RepCommissionsPage(): JSX.Element {
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth() + 1);

  const commission = useQuery({
    queryKey: ['my-commission', year, month],
    queryFn: async () =>
      (await api.get('/commissions/reps/me', { params: { year, month } })).data.data as Payload,
  });

  const row = commission.data?.row;
  const years = Array.from({ length: 5 }, (_, index) => today.getFullYear() - index);

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">عمولة المندوب</h1>
          <p className="t-sub">عمولتك على المشاريع المعتمدة في الشهر، بنسبتك المعتمدة.</p>
        </div>
      </div>

      <section className="t-card">
        <div className="t-card-body">
          <div className="t-actions" style={{ justifyContent: 'flex-start' }}>
            <div className="t-field" style={{ width: '168px' }}>
              <label className="t-label" htmlFor="commission-month">
                الشهر
              </label>
              <select
                id="commission-month"
                className="t-input"
                value={month}
                onChange={(event) => setMonth(Number(event.target.value))}
              >
                {MONTHS.map((name, index) => (
                  <option key={name} value={index + 1}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <div className="t-field" style={{ width: '110px' }}>
              <label className="t-label" htmlFor="commission-year">
                السنة
              </label>
              <select
                id="commission-year"
                className="t-input"
                value={year}
                onChange={(event) => setYear(Number(event.target.value))}
              >
                {years.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </section>

      {commission.isPending ? (
        <section className="t-card">
          <div className="t-card-body">
            <p className="t-hint">جارٍ تحميل عمولتك…</p>
          </div>
        </section>
      ) : commission.isError || !row ? (
        <section className="t-card">
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              تعذّر تحميل العمولة.
            </div>
            <button
              type="button"
              className="t-btn t-btn-ghost"
              onClick={() => void commission.refetch()}
            >
              إعادة المحاولة
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="t-kpi-grid t-kpi-grid--auto">
            {[
              {
                label: 'عمولتك',
                value: <span className="t-cell-num">{formatMoney(row.commission)}</span>,
                unit: 'ر.س',
              },
              {
                label: 'المعتمد في الشهر',
                value: <span className="t-cell-num">{formatMoney(row.achieved)}</span>,
                unit: 'ر.س',
              },
              {
                label: 'مستهدف الشهر',
                value: <span className="t-cell-num">{formatMoney(row.targetAmount)}</span>,
                unit: 'ر.س',
              },
              {
                label: 'نسبة الإنجاز',
                value: (
                  <span className="t-cell-num">
                    {row.achievementPercent === null ? '\u2014' : `${row.achievementPercent}%`}
                  </span>
                ),
                unit: '',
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
                  {item.value}
                  {item.unit ? <small> {item.unit}</small> : null}
                </div>
              </div>
            ))}
          </div>

          <section className="t-card">
            <div className="t-card-head">
              <h2 className="t-card-title">تفاصيل الحساب</h2>
              <span className="t-card-meta">
                {MONTHS[month - 1]} {year}
              </span>
            </div>
            <div className="t-card-body">
              <div className="t-def">
                <div className="t-def-item">
                  <span className="t-def-label">المندوب</span>
                  <span className="t-def-value">{row.name}</span>
                </div>
                <div className="t-def-item">
                  <span className="t-def-label">نسبتك</span>
                  <span className="t-def-value">
                    {row.percent === null ? 'لم تُحدَّد بعد' : `${row.percent}%`}
                  </span>
                </div>
                <div className="t-def-item">
                  <span className="t-def-label">حالة المستهدف</span>
                  <span className="t-def-value">
                    {row.metTarget ? (
                      <span className="t-badge t-badge-done">تم تحقيق المستهدف</span>
                    ) : row.targetAmount > 0 ? (
                      <span className="t-badge t-badge-upcoming">لم يُحقَّق بعد</span>
                    ) : (
                      <span className="t-hint">لا يوجد مستهدف لهذا الشهر</span>
                    )}
                  </span>
                </div>
              </div>
              <p className="t-hint" style={{ marginTop: 'var(--space-4)' }}>
                العمولة = المعتمد في الشهر × نسبتك. أي مشروع يتعتمد في الإدارة بيظهر هنا على طول.
              </p>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
