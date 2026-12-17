import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { formatMoney, formatDate } from '../../lib/format';
import '../../styles/toham.css';

type FirePayload = {
  year: number;
  month: number;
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

const money = formatMoney;
const savedClock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/**
 * عمولة الطفايات: ثلاث خانات لكل شهر — إجمالي الدخل، والعمولة، والمستحق.
 * القيم تُحفظ لكل شهر على حدة، وتُعرض كما حُفظت عند إعادة فتح الشاشة.
 */
export default function AdminFireCommissionPage(): JSX.Element {
  const queryClient = useQueryClient();
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [form, setForm] = useState({ totalIncome: '', commission: '', due: '' });

  const fire = useQuery({
    queryKey: ['fire-commission', year, month],
    queryFn: async () =>
      (await api.get('/commissions/fire', { params: { year, month } })).data.data as FirePayload,
  });

  useEffect(() => {
    if (!fire.data) return;
    setForm({
      totalIncome: String(fire.data.totalIncome),
      commission: String(fire.data.commission),
      due: String(fire.data.due),
    });
  }, [fire.data]);

  const save = useMutation({
    mutationFn: async () =>
      api.put('/commissions/fire', {
        year,
        month,
        totalIncome: Number(form.totalIncome || 0),
        commission: Number(form.commission || 0),
        due: Number(form.due || 0),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['fire-commission', year, month] }),
  });

  const field = (key: 'totalIncome' | 'commission' | 'due', label: string, id: string): JSX.Element => (
    <div className="t-field">
      <label className="t-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="t-input"
        type="number"
        min={0}
        step="0.01"
        value={form[key]}
        disabled={save.isPending}
        onChange={(event) => {
          setForm((current) => ({ ...current, [key]: event.target.value }));
          save.reset();
        }}
      />
    </div>
  );

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">عمولة الطفايات</h1>
          <p className="t-sub">سجّل إجمالي الدخل والعمولة والمستحق لهذا الشهر.</p>
        </div>
        <div className="t-actions">
          <label className="t-label" htmlFor="fire-month">
            الشهر
          </label>
          <select
            id="fire-month"
            className="t-input"
            value={month}
            disabled={save.isPending}
            onChange={(event) => {
              setMonth(Number(event.target.value));
              save.reset();
            }}
          >
            {MONTHS.map((name, index) => (
              <option key={name} value={index + 1}>
                {name}
              </option>
            ))}
          </select>
          <label className="t-label" htmlFor="fire-year">
            السنة
          </label>
          <input
            id="fire-year"
            className="t-input"
            type="number"
            min={2000}
            max={2100}
            value={year}
            disabled={save.isPending}
            onChange={(event) => {
              setYear(Number(event.target.value));
              save.reset();
            }}
            style={{ maxWidth: '110px' }}
          />
        </div>
      </div>

      <form
        className="t-card"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div className="t-card-head">
          <h2 className="t-card-title">
            {MONTHS[month - 1]} {year}
          </h2>
          <span className="t-card-meta">
            {fire.data?.updatedAt ? (
              <>
                آخر حفظ:{' '}
                <time dateTime={fire.data.updatedAt} dir="ltr">
                  {formatDate(fire.data.updatedAt)} · {savedClock.format(new Date(fire.data.updatedAt))}
                </time>
              </>
            ) : (
              'لم يُسجَّل لهذا الشهر بعد'
            )}
          </span>
        </div>

        <div className="t-card-body">
          <div className="t-stack">
            {save.isError && (
              <div className="t-alert" role="alert">
                {errorMessage(save.error)}
              </div>
            )}
            {save.isSuccess && (
              <div className="t-alert" role="status">
                تم حفظ أرقام الشهر.
              </div>
            )}

            <div className="t-form-grid">
              {field('totalIncome', 'إجمالي الدخل', 'fire-total-income')}
              {field('commission', 'العمولة', 'fire-commission')}
              {field('due', 'المستحق', 'fire-due')}
            </div>

            <div className="t-hint">
              إجمالي الدخل المحصّل:{' '}
              <span className="t-cell-num">{money(form.totalIncome || 0)}</span> ر.س · العمولة:{' '}
              <span className="t-cell-num">{money(form.commission || 0)}</span> ر.س · المستحق:{' '}
              <span className="t-cell-num">{money(form.due || 0)}</span> ر.س
            </div>
          </div>
        </div>

        <div className="t-card-foot">
          <button type="submit" className="t-btn t-btn-primary" disabled={save.isPending}>
            {save.isPending ? 'جارٍ الحفظ…' : 'حفظ'}
          </button>
        </div>
      </form>
    </div>
  );
}
