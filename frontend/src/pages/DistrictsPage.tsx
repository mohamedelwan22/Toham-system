import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api';
import { formatDate } from '../lib/format';
import DateField from '../components/DateField';
import '../styles/toham.css';

type District = {
  id: string;
  name: string;
  city: string;
  targetDate: string | null;
  plannedVisitDate: string | null;
  details: string | null;
  reminderStatus?: string | null;
  _count?: { opportunities: number };
};

type FormState = { name: string; targetDate: string; details: string };

const emptyForm = (): FormState => ({ name: '', targetDate: '', details: '' });

const districtCount = (n: number): string =>
  n === 0 ? 'لا أحياء' : n === 1 ? 'حي واحد' : n === 2 ? 'حيان' : `${n} أحياء`;

/**
 * الأحياء: المندوب يضيف الحي بنفسه (اسم الحي + التاريخ + تفاصيل اختيارية)،
 * والحي يظهر فورًا في شاشة الفرص لأنه القائمة التي تُسجَّل عليها الزيارة.
 */
export default function DistrictsPage(): JSX.Element {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState>(emptyForm());
  const [errors, setErrors] = useState<{ name?: string; targetDate?: string }>({});
  const [rowError, setRowError] = useState<string | null>(null);

  const districts = useQuery({
    queryKey: ['districts'],
    queryFn: async () => (await api.get('/districts')).data.data as District[],
  });

  const create = useMutation({
    mutationFn: async (input: FormState) =>
      api.post('/districts', {
        name: input.name,
        targetDate: input.targetDate,
        details: input.details.trim() ? input.details.trim() : null,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['districts'] });
      setForm(emptyForm());
    },
  });

  const remove = useMutation({
    mutationFn: async (id: string) => api.delete(`/districts/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['districts'] });
    },
    onError: (error) => setRowError(errorMessage(error)),
  });

  const change = (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const next: { name?: string; targetDate?: string } = {};
    if (!form.name.trim()) next.name = 'اسم الحي مطلوب.';
    if (!form.targetDate) next.targetDate = 'التاريخ مطلوب.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    create.mutate({ ...form, name: form.name.trim() });
  };

  const rows = districts.data ?? [];

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">الأحياء</h1>
          <p className="t-sub">
            أضف أحياءك بتاريخها. الحي الجديد يظهر فورًا في شاشة الفرص عند تسجيل الزيارة.
          </p>
        </div>
        <div className="t-actions">
          <Link className="t-btn" to="/opportunities">
            الانتقال إلى الفرص
          </Link>
        </div>
      </div>

      <form className="t-card" onSubmit={submit} noValidate>
        <div className="t-card-head">
          <h2 className="t-card-title">إضافة حي</h2>
        </div>
        <div className="t-card-body">
          <div className="t-stack">
            {create.isError && (
              <div className="t-alert" role="alert">
                {errorMessage(create.error)}
              </div>
            )}
            <div className="t-form-grid">
              <div className="t-field">
                <label className="t-label" htmlFor="district-name">
                  اسم الحي
                  <span className="t-required" aria-hidden="true">
                    *
                  </span>
                </label>
                <input
                  id="district-name"
                  className={`t-input${errors.name ? ' t-input-invalid' : ''}`}
                  name="name"
                  value={form.name}
                  onChange={change}
                  aria-invalid={errors.name ? true : undefined}
                  aria-describedby={errors.name ? 'district-name-error' : undefined}
                />
                {errors.name && (
                  <span className="t-field-error" id="district-name-error">
                    {errors.name}
                  </span>
                )}
              </div>

              <div className="t-field">
                <label className="t-label" htmlFor="district-date">
                  التاريخ
                  <span className="t-required" aria-hidden="true">
                    *
                  </span>
                </label>
                <DateField
                  id="district-date"
                  className={`t-input${errors.targetDate ? ' t-input-invalid' : ''}`}
                  name="targetDate"
                  dir="ltr"
                  value={form.targetDate}
                  onChange={change}
                  aria-invalid={errors.targetDate ? true : undefined}
                  aria-describedby={errors.targetDate ? 'district-date-error' : undefined}
                />
                {errors.targetDate && (
                  <span className="t-field-error" id="district-date-error">
                    {errors.targetDate}
                  </span>
                )}
              </div>

              <div className="t-field">
                <label className="t-label" htmlFor="district-details">
                  تفاصيل
                </label>
                <input
                  id="district-details"
                  className="t-input"
                  name="details"
                  value={form.details}
                  onChange={change}
                  placeholder="اختياري: عنوان أو وصف مختصر للحي"
                />
              </div>
            </div>
          </div>
        </div>
        <div className="t-card-foot">
          <button type="submit" className="t-btn t-btn-primary" disabled={create.isPending}>
            {create.isPending ? 'جارٍ الإضافة…' : 'إضافة الحي'}
          </button>
        </div>
      </form>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">أحيائي</h2>
          <span className="t-card-meta">{districtCount(rows.length)}</span>
        </div>

        {rowError && (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              {rowError}
            </div>
          </div>
        )}

        {districts.isLoading ? (
          <div className="t-card-body">
            <div className="t-hint">جارٍ التحميل…</div>
          </div>
        ) : rows.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا توجد أحياء بعد</div>
            <div>أضف الحي الأول من النموذج أعلاه ليظهر في شاشة الفرص.</div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th scope="col">الحي</th>
                  <th scope="col">التاريخ</th>
                  <th scope="col">التفاصيل</th>
                  <th scope="col">الفرص</th>
                  <th scope="col">الزيارة المخططة</th>
                  <th scope="col" className="t-col-actions">
                    إجراءات
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((district) => (
                  <tr key={district.id}>
                    <td className="t-cell-name" data-label="الحي">
                      {district.name}
                      {district.city && <div className="t-hint">{district.city}</div>}
                    </td>
                    <td className="t-cell-date" data-label="التاريخ">
                      {formatDate(district.targetDate)}
                    </td>
                    <td className="t-cell-meta" data-label="التفاصيل">
                      {district.details || '—'}
                    </td>
                    <td className="t-cell-num" data-label="الفرص">
                      {district._count?.opportunities ?? 0}
                    </td>
                    <td className="t-cell-date" data-label="الزيارة المخططة">
                      {district.plannedVisitDate ? formatDate(district.plannedVisitDate) : '—'}
                    </td>
                    <td className="t-cell-actions">
                      <div className="t-row-actions">
                        <button
                          type="button"
                          className="t-btn t-btn-danger t-btn-sm"
                          onClick={() => {
                            if (window.confirm(`حذف الحي «${district.name}» من قائمتك؟`)) {
                              remove.mutate(district.id);
                            }
                          }}
                          disabled={remove.isPending}
                        >
                          حذف
                        </button>
                      </div>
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
