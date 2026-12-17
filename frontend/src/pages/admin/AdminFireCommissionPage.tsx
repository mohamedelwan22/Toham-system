import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { formatMoney, formatDate } from '../../lib/format';
import '../../styles/toham.css';

type FirePayload = {
  year: number;
  month: number;
  day: number | null;
  totalIncome: number;
  commission: number;
  due: number;
  saved: boolean;
  updatedAt: string | null;
};

type FireForm = { day: string; totalIncome: string; commission: string; due: string };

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

const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const MONTH_COUNT = (MAX_YEAR - MIN_YEAR + 1) * 12;
const LIST_KEY = ['fire-commission-months'];
const EMPTY_FORM: FireForm = { day: '', totalIncome: '', commission: '', due: '' };
const savedClock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function amounts(row: FirePayload | undefined): FireForm {
  return row?.saved
    ? {
        day: row.day == null ? '' : String(row.day),
        totalIncome: String(row.totalIncome),
        commission: String(row.commission),
        due: String(row.due),
      }
    : EMPTY_FORM;
}

function savedTime(value: string): JSX.Element {
  return (
    <time dateTime={value} dir="ltr">
      {formatDate(value)} · {savedClock.format(new Date(value))}
    </time>
  );
}

function periodIndex(year: number, month: number): number {
  return (year - MIN_YEAR) * 12 + month - 1;
}

/** عمولة الطفايات: سجل واحد لكل شهر، مع قائمة الشهور المحفوظة. */
export default function AdminFireCommissionPage(): JSX.Element {
  const queryClient = useQueryClient();
  const editor = useRef<HTMLFormElement>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const monthInput = useRef<HTMLSelectElement>(null);
  const incomeInput = useRef<HTMLInputElement>(null);
  const today = new Date();
  const [yearText, setYearText] = useState(String(today.getFullYear()));
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [form, setForm] = useState<FireForm>(EMPTY_FORM);
  const year = Number(yearText);
  const yearValid = Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR;
  const lastDay = yearValid ? new Date(Date.UTC(year, month, 0)).getUTCDate() : 0;
  const periodKey = ['fire-commission', year, month];

  const fire = useQuery({
    queryKey: periodKey,
    queryFn: async () =>
      (await api.get('/commissions/fire', { params: { year, month } })).data.data as FirePayload,
    enabled: editorOpen && yearValid,
  });
  const months = useQuery({
    queryKey: LIST_KEY,
    queryFn: async () =>
      (await api.get('/commissions/fire/months')).data.data.rows as FirePayload[],
  });

  useEffect(() => {
    setForm(amounts(fire.data));
  }, [fire.data]);

  const save = useMutation({
    mutationFn: async () =>
      (
        await api.put('/commissions/fire', {
          year,
          month,
          day: form.day === '' ? null : Number(form.day),
          totalIncome: Number(form.totalIncome || 0),
          commission: Number(form.commission || 0),
          due: Number(form.due || 0),
        })
      ).data.data as FirePayload,
    onSuccess: async (saved) => {
      queryClient.setQueryData(periodKey, saved);
      queryClient.setQueryData<FirePayload[]>(
        LIST_KEY,
        (current) =>
          current &&
          [
            ...current.filter((row) => row.year !== saved.year || row.month !== saved.month),
            saved,
          ].sort((a, b) => b.year - a.year || b.month - a.month)
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: periodKey }),
        queryClient.invalidateQueries({ queryKey: LIST_KEY }),
      ]);
    },
  });

  const rows = months.data ?? [];
  const occupied = new Set(rows.map((row) => periodIndex(row.year, row.month)));
  const start = yearValid
    ? periodIndex(year, month)
    : periodIndex(today.getFullYear(), today.getMonth() + 1);
  let nextPeriod: number | undefined;
  for (let step = editorOpen ? 1 : 0; step < MONTH_COUNT; step += 1) {
    const candidate = (start + step) % MONTH_COUNT;
    if (!occupied.has(candidate)) {
      nextPeriod = candidate;
      break;
    }
  }

  const clearDraft = (): void => {
    setForm(EMPTY_FORM);
    save.reset();
  };

  const showEditor = (mode: 'add' | 'edit'): void => {
    setEditorOpen(true);
    requestAnimationFrame(() => {
      editor.current?.scrollIntoView({ block: 'nearest' });
      const target = mode === 'add' ? monthInput.current : incomeInput.current;
      (target?.disabled ? monthInput.current : target)?.focus({ preventScroll: true });
    });
  };

  const addCommission = (): void => {
    if (nextPeriod === undefined || save.isPending) return;
    clearDraft();
    setYearText(String(MIN_YEAR + Math.floor(nextPeriod / 12)));
    setMonth((nextPeriod % 12) + 1);
    showEditor('add');
  };

  const editCommission = (row: FirePayload): void => {
    if (save.isPending) return;
    save.reset();
    setForm(amounts(row));
    setYearText(String(row.year));
    setMonth(row.month);
    showEditor('edit');
  };

  const field = (key: Exclude<keyof FireForm, 'day'>, label: string, id: string): JSX.Element => (
    <div className="t-field">
      <label className="t-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        ref={key === 'totalIncome' ? incomeInput : undefined}
        className="t-input"
        type="number"
        min={0}
        step="0.01"
        value={form[key]}
        disabled={save.isPending || !yearValid || !fire.data}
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
          <p className="t-sub">أضف أرقام العمولة أو عدّل سجلًا محفوظًا.</p>
        </div>
      </div>

      <section className="t-card" aria-labelledby="fire-months-title">
        <div className="t-card-head">
          <h2 id="fire-months-title" className="t-card-title">
            العمولات المحفوظة
          </h2>
          <button
            type="button"
            className="t-btn t-btn-primary"
            onClick={addCommission}
            disabled={save.isPending || !months.data || nextPeriod === undefined}
          >
            إضافة عمولة
          </button>
        </div>
        {months.isPending ? (
          <div className="t-card-body">
            <p className="t-hint">جارٍ تحميل الشهور المحفوظة…</p>
          </div>
        ) : months.isError && !months.data ? (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              تعذّر تحميل الشهور المحفوظة.
            </div>
            <button
              type="button"
              className="t-btn t-btn-ghost"
              onClick={() => void months.refetch()}
            >
              إعادة المحاولة
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="t-empty">
            <p className="t-empty-title">لا توجد عمولات محفوظة</p>
            <p>اضغط على «إضافة عمولة» لتسجيل أرقام شهر جديد.</p>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table t-table-labelled" aria-labelledby="fire-months-title">
              <thead>
                <tr>
                  <th scope="col">الشهر</th>
                  <th scope="col">اليوم</th>
                  <th scope="col">إجمالي الدخل</th>
                  <th scope="col">العمولة</th>
                  <th scope="col">المستحق</th>
                  <th scope="col">آخر حفظ</th>
                  <th scope="col">الإجراء</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={`${row.year}-${row.month}`}
                    onClick={() => editCommission(row)}
                    style={{
                      cursor: save.isPending ? 'default' : 'pointer',
                      backgroundColor:
                        editorOpen && row.year === year && row.month === month
                          ? 'var(--brand-soft)'
                          : undefined,
                    }}
                  >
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
                    <td className="t-cell-date" data-label="آخر حفظ">
                      {row.updatedAt ? savedTime(row.updatedAt) : null}
                    </td>
                    <td className="t-cell-actions" data-label="الإجراء">
                      <button
                        type="button"
                        className="t-btn t-btn-ghost"
                        aria-label={`تعديل عمولة ${MONTHS[row.month - 1]} ${row.year}`}
                        disabled={save.isPending}
                        onClick={(event) => {
                          event.stopPropagation();
                          editCommission(row);
                        }}
                      >
                        تعديل
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editorOpen && (
        <form
          className="t-card"
          ref={editor}
          aria-label="أرقام الشهر"
          onSubmit={(event) => {
            event.preventDefault();
            if (yearValid && fire.data && !save.isPending) save.mutate();
          }}
        >
          <div className="t-card-head">
            <h2 className="t-card-title">
              {yearValid
                ? `${fire.data?.saved ? 'تعديل' : 'إضافة'} عمولة ${MONTHS[month - 1]} ${year}`
                : 'اختر سنة صالحة'}
            </h2>
            <span className="t-card-meta">
              {!yearValid ? null : fire.data?.updatedAt ? (
                <>آخر حفظ: {savedTime(fire.data.updatedAt)}</>
              ) : fire.isPending ? (
                'جارٍ تحميل أرقام الشهر…'
              ) : fire.data ? (
                'لم يُحفظ هذا الشهر بعد'
              ) : null}
            </span>
          </div>

          <div className="t-card-body">
            <div className="t-stack">
              {fire.isError && (
                <div className="t-alert" role="alert">
                  تعذّر تحميل أرقام الشهر.
                </div>
              )}
              {save.isError && (
                <div className="t-alert" role="alert">
                  {errorMessage(save.error)}
                </div>
              )}
              {save.isSuccess && (
                <div>
                  <span className="t-badge t-badge-done" role="status">
                    تم حفظ أرقام الشهر.
                  </span>
                </div>
              )}

              <div className="t-actions" style={{ justifyContent: 'flex-start' }}>
                <div className="t-field" style={{ width: '168px' }}>
                  <label className="t-label" htmlFor="fire-month">
                    الشهر
                  </label>
                  <select
                    id="fire-month"
                    ref={monthInput}
                    className="t-input"
                    value={month}
                    disabled={save.isPending}
                    onChange={(event) => {
                      clearDraft();
                      setMonth(Number(event.target.value));
                    }}
                  >
                    {MONTHS.map((name, index) => (
                      <option key={name} value={index + 1}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="t-field" style={{ width: '110px' }}>
                  <label className="t-label" htmlFor="fire-year">
                    السنة
                  </label>
                  <input
                    id="fire-year"
                    className="t-input"
                    type="number"
                    min={MIN_YEAR}
                    max={MAX_YEAR}
                    value={yearText}
                    disabled={save.isPending}
                    onChange={(event) => {
                      if (Number(event.target.value) !== year) clearDraft();
                      setYearText(event.target.value);
                    }}
                  />
                </div>
                <div className="t-field" style={{ width: '144px' }}>
                  <label className="t-label" htmlFor="fire-day">
                    اليوم (اختياري)
                  </label>
                  <select
                    id="fire-day"
                    className="t-input"
                    value={form.day}
                    disabled={save.isPending || !yearValid || !fire.data}
                    onChange={(event) => {
                      setForm((current) => ({ ...current, day: event.target.value }));
                      save.reset();
                    }}
                  >
                    <option value="">غير محدّد</option>
                    {Array.from({ length: lastDay }, (_, index) => index + 1).map((day) => (
                      <option key={day} value={day}>
                        {day}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="t-form-grid">
                {field('totalIncome', 'إجمالي الدخل', 'fire-total-income')}
                {field('commission', 'العمولة', 'fire-commission')}
                {field('due', 'المستحق', 'fire-due')}
              </div>
              <div className="t-hint">
                إجمالي الدخل المحصّل:{' '}
                <span className="t-cell-num">{formatMoney(form.totalIncome || 0)}</span> ر.س ·
                العمولة: <span className="t-cell-num">{formatMoney(form.commission || 0)}</span> ر.س
                · المستحق: <span className="t-cell-num">{formatMoney(form.due || 0)}</span> ر.س
              </div>
            </div>
          </div>

          <div className="t-card-foot">
            <button
              type="submit"
              className="t-btn t-btn-primary"
              disabled={save.isPending || !yearValid || !fire.data}
            >
              {save.isPending ? 'جارٍ الحفظ…' : 'حفظ'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
