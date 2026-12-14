import { useState, useEffect, type ChangeEvent, type CSSProperties, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import DateField from '../DateField';
import '../../styles/toham.css';

interface District {
  id: string;
  name: string;
  city: string;
  targetDate: string | null;
  plannedVisitDate: string | null;
  repId: string | null;
  /** upcoming / due / late / done, decided by the API from the reminder. */
  reminderStatus?: string | null;
  reminder?: { scheduledFor: string; doneAt: string | null } | null;
}

// T019: every row shows where its reminder stands, always with a text label.
const REMINDER_STATE: Record<string, { label: string; className: string; style?: CSSProperties }> =
  {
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
    done: { label: 'تمت', className: 't-badge t-badge-done' },
  };

const REMINDER_HINT = 'تذكير الساعة ٦ صباحًا يوم الزيارة';

interface PlanWeekScreenProps {
  districts: District[];
}

interface NewDistrictForm {
  name: string;
  city: string;
  targetDate: string;
  plannedVisitDate: string;
}

interface DistrictFormErrors {
  name?: string;
  city?: string;
  targetDate?: string;
}

const emptyDistrict = (): NewDistrictForm => ({
  name: '',
  city: '',
  targetDate: '',
  plannedVisitDate: '',
});

const toDay = (value: string | null) => (value ? String(value).slice(0, 10) : '');

// Dates are shown Gregorian, Latin digits, dd/MM/yyyy, matching the date inputs.
const formatDate = (value: string | Date) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${date.getFullYear()}`;
};

function serverError(err: unknown, fallback: string): string {
  const e = err as { response?: { data?: { error?: string } } };
  return e?.response?.data?.error ?? fallback;
}

const districtCount = (n: number) =>
  n === 1 ? 'مقاطعة واحدة' : n === 2 ? 'مقاطعتان' : `${n} مقاطعات`;

const IconPlus = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 5v14M5 12h14" />
  </svg>
);

const IconCheck = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

const IconPencil = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M4 20h4L20 8l-4-4L4 16v4z" />
  </svg>
);

const IconTrash = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
  </svg>
);

const IconX = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);

export const PlanWeekScreen = ({ districts }: PlanWeekScreenProps) => {
  const queryClient = useQueryClient();

  const [selectedDates, setSelectedDates] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [reminderBusyId, setReminderBusyId] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState<NewDistrictForm>(emptyDistrict());
  const [fieldErrors, setFieldErrors] = useState<DistrictFormErrors>({});
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<NewDistrictForm>(emptyDistrict());
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  useEffect(() => {
    if (districts) {
      const acc: Record<string, string> = {};
      districts.forEach((district) => {
        acc[district.id] = toDay(district.plannedVisitDate);
      });
      setSelectedDates(acc);
    }
  }, [districts]);

  const handleDateChange = (districtId: string, date: string) => {
    setSelectedDates((prev) => ({
      ...prev,
      [districtId]: date,
    }));
  };

  const handleSavePlannedVisit = async (districtId: string) => {
    setSavingId(districtId);
    try {
      await api.patch(`/districts/${districtId}/plan`, {
        plannedVisitDate: selectedDates[districtId] ?? '',
      });
      await queryClient.invalidateQueries({ queryKey: ['districts'] });
    } catch (err) {
      alert(serverError(err, 'تعذر حفظ تاريخ الزيارة'));
    } finally {
      setSavingId(null);
    }
  };

  // T019: the rep can close a reminder without touching the planned date.
  const handleReminderDone = async (districtId: string) => {
    setReminderBusyId(districtId);
    setRowError(null);
    try {
      await api.patch(`/districts/${districtId}/reminder/done`, {});
      await queryClient.invalidateQueries({ queryKey: ['districts'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err) {
      setRowError(serverError(err, 'تعذر تعليم التذكير كمنتهٍ'));
    } finally {
      setReminderBusyId(null);
    }
  };

  const handleAddChange = (e: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setAddForm({
      ...addForm,
      [name]: value,
    });
    setFieldErrors((prev) => ({ ...prev, [name]: undefined }));
  };

  const closeAdd = () => {
    setAddOpen(false);
    setAddError(null);
    setFieldErrors({});
    setAddForm(emptyDistrict());
  };

  const handleAddDistrict = async (e: FormEvent) => {
    e.preventDefault();
    setAddError(null);

    const errors: DistrictFormErrors = {};
    if (!addForm.city.trim()) errors.city = 'اكتب المدينة.';
    if (!addForm.name.trim()) errors.name = 'اكتب اسم المقاطعة.';
    if (!addForm.targetDate) errors.targetDate = 'اختر التاريخ المستهدف.';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setAdding(true);
    try {
      await api.post('/districts', {
        name: addForm.name.trim(),
        city: addForm.city.trim(),
        targetDate: addForm.targetDate,
        plannedVisitDate: addForm.plannedVisitDate || null,
      });
      await queryClient.invalidateQueries({ queryKey: ['districts'] });
      setAddOpen(false);
      setAddForm(emptyDistrict());
    } catch (err) {
      setAddError(serverError(err, 'تعذر إضافة المقاطعة'));
    } finally {
      setAdding(false);
    }
  };

  const startEdit = (district: District) => {
    if (savingEdit) return;
    setRowError(null);
    setEditError(null);
    setEditingId(district.id);
    setEditForm({
      name: district.name,
      city: district.city,
      targetDate: toDay(district.targetDate),
      plannedVisitDate: toDay(district.plannedVisitDate),
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditError(null);
    setEditForm(emptyDistrict());
  };

  const handleEditChange = (e: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setEditForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSaveEdit = async (e: FormEvent, districtId: string) => {
    e.preventDefault();
    setEditError(null);
    if (!editForm.name.trim() || !editForm.city.trim() || !editForm.targetDate) {
      setEditError('اسم المقاطعة والمدينة والتاريخ المستهدف مطلوبة.');
      return;
    }

    setSavingEdit(true);
    try {
      await api.patch(`/districts/${districtId}`, {
        name: editForm.name.trim(),
        city: editForm.city.trim(),
        targetDate: editForm.targetDate,
        plannedVisitDate: editForm.plannedVisitDate || null,
      });
      await queryClient.invalidateQueries({ queryKey: ['districts'] });
      setEditingId(null);
      setEditForm(emptyDistrict());
    } catch (err) {
      setEditError(serverError(err, 'تعذر حفظ بيانات المقاطعة'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteDistrict = async (district: District) => {
    const ok = window.confirm(
      `حذف مقاطعة «${district.name}» من ${district.city}؟ لا يمكن التراجع عن الحذف.`
    );
    if (!ok) return;

    setRowError(null);
    setDeletingId(district.id);
    try {
      await api.delete(`/districts/${district.id}`);
      await queryClient.invalidateQueries({ queryKey: ['districts'] });
    } catch (err) {
      setRowError(serverError(err, 'تعذر حذف المقاطعة'));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">خطة الأسبوع</h1>
          <p className="t-sub">
            حدّد تاريخ الزيارة المخططة لكل مقاطعة، وأضف مقاطعة جديدة عند الحاجة.
          </p>
        </div>
        {!addOpen && (
          <div className="t-actions">
            <button type="button" className="t-btn t-btn-primary" onClick={() => setAddOpen(true)}>
              <IconPlus />
              إضافة مقاطعة
            </button>
          </div>
        )}
      </div>

      {addOpen && (
        <form className="t-card t-reveal" onSubmit={handleAddDistrict} noValidate>
          <div className="t-card-head">
            <h2 className="t-card-title">مقاطعة جديدة</h2>
          </div>

          <div className="t-card-body">
            <div className="t-stack">
              {addError && (
                <div className="t-alert" role="alert">
                  {addError}
                </div>
              )}

              <div className="t-form-grid">
                <div className="t-field">
                  <label className="t-label" htmlFor="district-city">
                    المدينة
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="district-city"
                    className={`t-input ${fieldErrors.city ? 't-input-invalid' : ''}`}
                    name="city"
                    value={addForm.city}
                    onChange={handleAddChange}
                    aria-invalid={fieldErrors.city ? true : undefined}
                    aria-describedby={fieldErrors.city ? 'district-city-error' : undefined}
                    autoFocus
                  />
                  {fieldErrors.city && (
                    <span className="t-field-error" id="district-city-error">
                      {fieldErrors.city}
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="district-name">
                    المقاطعة
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="district-name"
                    className={`t-input ${fieldErrors.name ? 't-input-invalid' : ''}`}
                    name="name"
                    value={addForm.name}
                    onChange={handleAddChange}
                    aria-invalid={fieldErrors.name ? true : undefined}
                    aria-describedby={fieldErrors.name ? 'district-name-error' : undefined}
                  />
                  {fieldErrors.name && (
                    <span className="t-field-error" id="district-name-error">
                      {fieldErrors.name}
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="district-target">
                    التاريخ المستهدف
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <DateField
                    id="district-target"
                    className={`t-input ${fieldErrors.targetDate ? 't-input-invalid' : ''}`}
                    name="targetDate"
                    dir="ltr"
                    value={addForm.targetDate}
                    onChange={handleAddChange}
                    aria-invalid={fieldErrors.targetDate ? true : undefined}
                    aria-describedby={fieldErrors.targetDate ? 'district-target-error' : undefined}
                  />
                  {fieldErrors.targetDate && (
                    <span className="t-field-error" id="district-target-error">
                      {fieldErrors.targetDate}
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="district-planned">
                    تاريخ الزيارة المخططة
                  </label>
                  <DateField
                    id="district-planned"
                    className="t-input"
                    name="plannedVisitDate"
                    dir="ltr"
                    value={addForm.plannedVisitDate}
                    onChange={handleAddChange}
                  />
                  <span className="t-hint">اختياري</span>
                </div>
              </div>
            </div>
          </div>

          <div className="t-card-foot">
            <button type="button" className="t-btn t-btn-ghost" onClick={closeAdd}>
              <IconX />
              إلغاء
            </button>
            <button type="submit" className="t-btn t-btn-primary" disabled={adding}>
              <IconPlus />
              {adding ? 'جارٍ الإضافة…' : 'إضافة'}
            </button>
          </div>
        </form>
      )}

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">المقاطعات</h2>
          <span className="t-card-meta">{districtCount(districts.length)}</span>
        </div>

        {rowError && (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              {rowError}
            </div>
          </div>
        )}

        {districts.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا توجد مقاطعات بعد</div>
            <div>أضف المقاطعة الأولى لتظهر هنا وتحدّد تاريخ زيارتها.</div>
            <div className="t-empty-action">
              <button type="button" className="t-btn" onClick={() => setAddOpen(true)}>
                <IconPlus />
                إضافة مقاطعة
              </button>
            </div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>المقاطعة</th>
                  <th>المدينة</th>
                  <th>التاريخ المستهدف</th>
                  <th>تاريخ الزيارة المخططة</th>
                  <th>التذكير</th>
                  <th className="t-col-actions">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {districts.map((district) => {
                  const savedDate = toDay(district.plannedVisitDate);
                  const value = selectedDates[district.id] ?? savedDate;
                  const dirty = value !== savedDate;
                  const saving = savingId === district.id;
                  const editing = editingId === district.id;
                  const deleting = deletingId === district.id;
                  const state = district.reminderStatus ?? null;
                  const meta =
                    (state ? REMINDER_STATE[state] : undefined) ?? {
                      label: state ?? '—',
                      className: 't-badge',
                    };

                  if (editing) {
                    return (
                      <tr key={district.id}>
                        <td data-label="المقاطعة">
                          <input
                            className="t-input"
                            name="name"
                            value={editForm.name}
                            onChange={handleEditChange}
                            aria-label={`اسم المقاطعة — ${district.name}`}
                          />
                        </td>
                        <td data-label="المدينة">
                          <input
                            className="t-input"
                            name="city"
                            value={editForm.city}
                            onChange={handleEditChange}
                            aria-label={`مدينة ${district.name}`}
                          />
                        </td>
                        <td data-label="التاريخ المستهدف">
                          <DateField
                            className="t-input"
                            name="targetDate"
                            dir="ltr"
                            value={editForm.targetDate}
                            onChange={handleEditChange}
                            aria-label={`التاريخ المستهدف — ${district.name}`}
                          />
                        </td>
                        <td data-label="تاريخ الزيارة المخططة">
                          <DateField
                            className="t-input"
                            name="plannedVisitDate"
                            dir="ltr"
                            value={editForm.plannedVisitDate}
                            onChange={handleEditChange}
                            aria-label={`تاريخ الزيارة المخططة — ${district.name}`}
                          />
                        </td>
                        <td data-label="التذكير">
                          <span className="t-hint">—</span>
                        </td>
                        <td>
                          <div className="t-row-actions">
                            <button
                              type="button"
                              className="t-btn t-btn-accent t-btn-sm"
                              onClick={(e) => handleSaveEdit(e, district.id)}
                              disabled={savingEdit}
                              aria-label={`حفظ تعديلات ${district.name}`}
                            >
                              <IconCheck />
                              {savingEdit ? 'جارٍ الحفظ…' : 'حفظ'}
                            </button>
                            <button
                              type="button"
                              className="t-btn t-btn-ghost t-btn-sm"
                              onClick={cancelEdit}
                              disabled={savingEdit}
                              aria-label={`إلغاء تعديل ${district.name}`}
                            >
                              <IconX />
                              إلغاء
                            </button>
                          </div>
                          {editError && (
                            <div className="t-alert" role="alert">
                              {editError}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr key={district.id}>
                      <td className="t-cell-strong" data-label="المقاطعة">
                        {district.name}
                      </td>
                      <td className="t-cell-muted" data-label="المدينة">
                        {district.city}
                      </td>
                      <td className="t-cell-muted t-cell-nowrap" data-label="التاريخ المستهدف">
                        {district.targetDate ? formatDate(district.targetDate) : '—'}
                      </td>
                      <td data-label="تاريخ الزيارة المخططة">
                        <DateField
                          className="t-input"
                          dir="ltr"
                          value={value}
                          onChange={(e) => handleDateChange(district.id, e.target.value)}
                          aria-label={`تاريخ الزيارة المخططة — ${district.name}`}
                        />
                      </td>
                      <td data-label="التذكير">
                        {state ? (
                          <div style={{ display: 'grid', gap: 4 }}>
                            <span className={meta.className} style={meta.style}>
                              {meta.label}
                            </span>
                            <span className="t-hint">{REMINDER_HINT}</span>
                            {state !== 'done' && (
                              <button
                                type="button"
                                className="t-btn t-btn-ghost t-btn-sm"
                                onClick={() => handleReminderDone(district.id)}
                                disabled={reminderBusyId === district.id}
                                aria-label={`تعليم تذكير ${district.name} كمنتهٍ`}
                              >
                                <IconCheck />
                                {reminderBusyId === district.id ? 'جارٍ…' : 'تم'}
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="t-hint">لا تذكير — حدّد تاريخ الزيارة</span>
                        )}
                      </td>
                      <td>
                        <div className="t-row-actions">
                          <button
                            type="button"
                            className={`t-btn t-btn-sm ${dirty ? 't-btn-accent' : ''}`}
                            onClick={() => handleSavePlannedVisit(district.id)}
                            disabled={!dirty || saving}
                            aria-label={`حفظ تاريخ زيارة ${district.name}`}
                          >
                            <IconCheck />
                            {saving ? 'جارٍ الحفظ…' : 'حفظ'}
                          </button>
                          <button
                            type="button"
                            className="t-btn t-btn-sm"
                            onClick={() => startEdit(district)}
                            disabled={deleting}
                            aria-label={`تعديل بيانات مقاطعة ${district.name}`}
                          >
                            <IconPencil />
                            تعديل
                          </button>
                          <button
                            type="button"
                            className="t-btn t-btn-danger t-btn-sm"
                            onClick={() => handleDeleteDistrict(district)}
                            disabled={deleting}
                            aria-label={`حذف مقاطعة ${district.name}`}
                          >
                            <IconTrash />
                            {deleting ? 'جارٍ الحذف…' : 'حذف'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
