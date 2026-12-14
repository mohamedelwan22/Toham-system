import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import DateField from '../components/DateField';
import '../styles/toham.css';

interface Note {
  id: string;
  clientName: string;
  phone: string;
  requiredAction: string;
  reminderDate: Date;
  offerId: string | null;
  status: string;
  /** upcoming / due / late / done, decided by the API on calendar days. */
  displayStatus?: string;
  createdBy: string;
  createdAt: Date;
}

interface NoteFormValues {
  clientName: string;
  phone: string;
  requiredAction: string;
  reminderDate: string;
}

const emptyForm = (): NoteFormValues => ({
  clientName: '',
  phone: '',
  requiredAction: '',
  reminderDate: new Date().toISOString().slice(0, 10),
});

const noteCount = (n: number) =>
  n === 1 ? 'ملاحظة واحدة' : n === 2 ? 'ملاحظتان' : `${n} ملاحظات`;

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

export default function NotesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const { data: notes, isLoading, error } = useQuery({
    queryKey: ['notes'],
    queryFn: async () => {
      const res = await api.get('/notes');
      return res.data.data as Note[];
    },
    // No !!repId gate - backend scopes by token automatically
  });

  const [formOpen, setFormOpen] = useState(false);
  const [formData, setFormData] = useState<NoteFormValues>(emptyForm());

  const handleInputChange = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  const handleAddNote = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/notes', {
        clientName: formData.clientName,
        phone: formData.phone,
        requiredAction: formData.requiredAction,
        reminderDate: formData.reminderDate,
        createdBy: user?.id || 'current-user',
      });
      queryClient.invalidateQueries({ queryKey: ['notes'] });
      setFormOpen(false);
      setFormData(emptyForm());
    } catch (err) {
      alert(serverError(err, 'تعذر إنشاء الملاحظة'));
    }
  };

  const handleMarkDone = async (noteId: string) => {
    try {
      await api.patch(`/notes/${noteId}/done`, {});
      queryClient.invalidateQueries({ queryKey: ['notes'] });
    } catch (err) {
      alert('تعذر تحديث الملاحظة');
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!confirm('هل تريد حذف هذه الملاحظة؟ لا يمكن التراجع عن الحذف.')) return;
    try {
      await api.delete(`/notes/${noteId}`);
      queryClient.invalidateQueries({ queryKey: ['notes'] });
    } catch (err) {
      alert('تعذر حذف الملاحظة');
    }
  };

  if (isLoading) {
    return (
      <div className="t-page" aria-busy="true">
        <div className="t-header">
          <div className="t-header-text">
            <h1 className="t-title">الملاحظات</h1>
            <p className="t-sub">متابعات العملاء وتواريخ تذكيرها.</p>
          </div>
        </div>

        <div className="t-card">
          <div className="t-card-head">
            <span className="t-skeleton t-skeleton-title" />
          </div>
          <div className="t-table-wrap">
            <table className="t-table">
              <tbody>
                {[0, 1, 2, 3, 4].map((row) => (
                  <tr key={row}>
                    {[0, 1, 2, 3, 4].map((cell) => (
                      <td key={cell}>
                        <span
                          className={`t-skeleton ${
                            cell > 2 ? 't-skeleton-cell-sm' : 't-skeleton-cell'
                          }`}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (error) return <p className="t-error">تعذر تحميل الملاحظات</p>;

  const safeNotes = notes ?? [];

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">الملاحظات</h1>
          <p className="t-sub">متابعات العملاء وتواريخ تذكيرها.</p>
        </div>
        {!formOpen && (
          <div className="t-actions">
            <button type="button" className="t-btn t-btn-primary" onClick={() => setFormOpen(true)}>
              <IconPlus />
              إضافة ملاحظة
            </button>
          </div>
        )}
      </div>

      {formOpen && (
        <form className="t-card t-reveal" onSubmit={handleAddNote}>
          <div className="t-card-head">
            <h2 className="t-card-title">ملاحظة جديدة</h2>
          </div>

          <div className="t-card-body">
            <div className="t-form-grid">
              <div className="t-field">
                <label className="t-label" htmlFor="note-client">
                  اسم العميل
                  <span className="t-required" aria-hidden="true">
                    *
                  </span>
                </label>
                <input
                  id="note-client"
                  className="t-input"
                  name="clientName"
                  value={formData.clientName}
                  onChange={handleInputChange}
                  required
                />
              </div>

              <div className="t-field">
                <label className="t-label" htmlFor="note-phone">
                  الجوال
                  <span className="t-required" aria-hidden="true">
                    *
                  </span>
                </label>
                <input
                  id="note-phone"
                  className="t-input"
                  name="phone"
                  type="tel"
                  minLength={9}
                  inputMode="tel"
                  dir="ltr"
                  value={formData.phone}
                  onChange={handleInputChange}
                  required
                />
              </div>

              <div className="t-field t-field-wide">
                <label className="t-label" htmlFor="note-action">
                  الإجراء المطلوب
                  <span className="t-required" aria-hidden="true">
                    *
                  </span>
                </label>
                <textarea
                  id="note-action"
                  className="t-input t-textarea"
                  name="requiredAction"
                  rows={4}
                  value={formData.requiredAction}
                  onChange={handleInputChange}
                  required
                />
              </div>

              <div className="t-field">
                <label className="t-label" htmlFor="note-date">
                  تاريخ التذكير
                  <span className="t-required" aria-hidden="true">
                    *
                  </span>
                </label>
                <DateField
                  id="note-date"
                  className="t-input"
                  name="reminderDate"
                  dir="ltr"
                  value={formData.reminderDate}
                  onChange={handleInputChange}
                  required
                />
              </div>
            </div>
          </div>

          <div className="t-card-foot">
            <button type="button" className="t-btn t-btn-ghost" onClick={() => setFormOpen(false)}>
              إلغاء
            </button>
            <button type="submit" className="t-btn t-btn-primary">
              حفظ
            </button>
          </div>
        </form>
      )}

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">قائمة الملاحظات</h2>
          <span className="t-card-meta">{noteCount(safeNotes.length)}</span>
        </div>

        {safeNotes.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا توجد ملاحظات بعد</div>
            <div>سجّل متابعة عميل مع تاريخ تذكير، وستظهر هنا مرتّبة بالأقرب موعدًا.</div>
            <div className="t-empty-action">
              <button type="button" className="t-btn" onClick={() => setFormOpen(true)}>
                <IconPlus />
                إضافة ملاحظة
              </button>
            </div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>العميل</th>
                  <th>الجوال</th>
                  <th>الإجراء المطلوب</th>
                  <th>تاريخ التذكير</th>
                  <th>الحالة</th>
                  <th className="t-col-actions">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {safeNotes.map((note) => {
                  // A note dated today is due today, not late: the day comes
                  // from the API, which compares calendar days, and the local
                  // fallback does the same instead of comparing against now.
                  const day = String(note.reminderDate).slice(0, 10);
                  const localToday = new Date();
                  const todayDay = `${localToday.getFullYear()}-${String(
                    localToday.getMonth() + 1
                  ).padStart(2, '0')}-${String(localToday.getDate()).padStart(2, '0')}`;
                  const state =
                    note.status === 'done'
                      ? 'done'
                      : note.displayStatus ??
                        (day < todayDay ? 'late' : day === todayDay ? 'due' : 'upcoming');
                  const isDone = state === 'done';
                  const isLate = state === 'late';
                  const badgeClass = isDone
                    ? 't-badge t-badge-done'
                    : isLate
                      ? 't-badge t-badge-late'
                      : 't-badge t-badge-upcoming';
                  const statusLabel = isDone
                    ? 'منتهي'
                    : isLate
                      ? 'متأخرة'
                      : state === 'due'
                        ? 'مستحقة'
                        : 'قادمة';

                  return (
                    <tr key={note.id}>
                      <td className="t-cell-strong" data-label="العميل">
                        {note.clientName}
                      </td>
                      <td className="t-cell-num" data-label="الجوال">
                        <span dir="ltr">{note.phone}</span>
                      </td>
                      <td className="t-cell-muted t-cell-block" data-label="الإجراء المطلوب">
                        {note.requiredAction}
                      </td>
                      <td className="t-cell-muted t-cell-nowrap" data-label="تاريخ التذكير">
                        {formatDate(note.reminderDate)}
                      </td>
                      <td data-label="الحالة">
                        <span className={badgeClass}>{statusLabel}</span>
                      </td>
                      <td>
                        <div className="t-row-actions">
                          <button
                            type="button"
                            className="t-btn t-btn-sm"
                            onClick={() => handleMarkDone(note.id)}
                            disabled={isDone}
                            aria-label={`تعليم ملاحظة ${note.clientName} كمنتهية`}
                          >
                            <IconCheck />
                            {isDone ? 'منتهي' : 'تعليم كمنتهي'}
                          </button>
                          <button
                            type="button"
                            className="t-btn t-btn-danger t-btn-sm"
                            onClick={() => handleDeleteNote(note.id)}
                            aria-label={`حذف ملاحظة ${note.clientName}`}
                          >
                            <IconTrash />
                            حذف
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
}
