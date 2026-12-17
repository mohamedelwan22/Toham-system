import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import '../../styles/toham.css';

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

type CommissionPayload = { year: number; month: number; rows: CommissionRow[] };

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

const money = formatMoney;

/**
 * عمولات المناديب: كل مندوب حقّق مستهدف الشهر، ومستهدفه، ومعتمده، ونسبته،
 * والعمولة الناتجة. النسبة يعدّلها المدير هنا، والعمولة تُحسب على النسبة
 * الجديدة مباشرة.
 */
export default function AdminCommissionsPage(): JSX.Element {
  const queryClient = useQueryClient();
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [rowError, setRowError] = useState<string | null>(null);

  const commissions = useQuery({
    queryKey: ['commissions', year, month],
    queryFn: async () =>
      (await api.get('/commissions/reps', { params: { year, month } }))
        .data.data as CommissionPayload,
  });

  useEffect(() => {
    setDrafts({});
  }, [year, month]);

  const savePercent = useMutation({
    mutationFn: async (input: { repId: string; percent: number }) =>
      api.patch(`/commissions/reps/${input.repId}`, { percent: input.percent }),
    onSuccess: async () => {
      setRowError(null);
      await queryClient.invalidateQueries({ queryKey: ['commissions'] });
    },
    onError: (error) => setRowError(errorMessage(error)),
  });

  const rows = commissions.data?.rows ?? [];
  const totalCommission = rows.reduce((sum, row) => sum + row.commission, 0);

  const commit = (row: CommissionRow): void => {
    const raw = drafts[row.repId];
    if (raw === undefined) return;
    const value = Number(raw.replace(',', '.'));
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      setRowError('النسبة يجب أن تكون رقمًا بين صفر و١٠٠.');
      return;
    }
    if (row.percent !== null && Math.abs(row.percent - value) < 0.001) return;
    savePercent.mutate({ repId: row.repId, percent: value });
  };

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">عمولات المناديب</h1>
          <p className="t-sub">
            المناديب الذين حققوا مستهدف الشهر. عدّل النسبة وسيُعاد حساب العمولة فورًا.
          </p>
        </div>
        <div className="t-actions">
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
          <label className="t-label" htmlFor="commission-year">
            السنة
          </label>
          <input
            id="commission-year"
            className="t-input"
            type="number"
            min={2000}
            max={2100}
            value={year}
            onChange={(event) => setYear(Number(event.target.value))}
            style={{ maxWidth: '110px' }}
          />
        </div>
      </div>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">المحقّقون للمستهدف</h2>
          <span className="t-card-meta">
            {rows.length === 1 ? 'مندوب واحد' : `${rows.length} مناديب`} · إجمالي العمولات{' '}
            <span className="t-cell-num">{money(totalCommission)}</span> ر.س
          </span>
        </div>

        {rowError && (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              {rowError}
            </div>
          </div>
        )}

        {commissions.isLoading ? (
          <div className="t-card-body">
            <div className="t-hint">جارٍ التحميل…</div>
          </div>
        ) : commissions.isError ? (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              تعذر تحميل العمولات.
            </div>
          </div>
        ) : rows.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا مندوب حقّق مستهدفه في هذا الشهر</div>
            <div>حدّد المستهدف من شاشة المناديب، وسيظهر هنا كل من بلغه أو تجاوزه.</div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th scope="col">المندوب</th>
                  <th scope="col">المستهدف</th>
                  <th scope="col">المعتمد في الشهر</th>
                  <th scope="col">نسبة الإنجاز</th>
                  <th scope="col">النسبة ٪</th>
                  <th scope="col">العمولة</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.repId}>
                    <td className="t-cell-name" data-label="المندوب">
                      {row.name}
                    </td>
                    <td className="t-cell-amount" data-label="المستهدف">
                      {money(row.targetAmount)}
                    </td>
                    <td className="t-cell-amount" data-label="المعتمد في الشهر">
                      {money(row.achieved)}
                    </td>
                    <td className="t-cell-num" data-label="نسبة الإنجاز">
                      {row.achievementPercent ?? 0}%
                    </td>
                    <td data-label="النسبة ٪">
                      <input
                        className="t-input"
                        type="number"
                        min={0}
                        max={100}
                        step="0.5"
                        style={{ maxWidth: '100px' }}
                        value={drafts[row.repId] ?? (row.percent === null ? '' : String(row.percent))}
                        onChange={(event) =>
                          setDrafts((current) => ({ ...current, [row.repId]: event.target.value }))
                        }
                        onBlur={() => commit(row)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            commit(row);
                          }
                        }}
                        aria-label={`نسبة عمولة ${row.name}`}
                      />
                    </td>
                    <td className="t-cell-amount" data-label="العمولة">
                      <strong>{money(row.commission)}</strong>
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
