import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import DateField from '../components/DateField';
import { formatDate } from '../lib/format';
import '../styles/toham.css';

interface Note {
  id: string;
  clientName: string;
  phone: string;
  requiredAction: string;
  reminderDate: Date;
  offerId: string | null;
  /** اسم الفرصة المرتبطة بالعرض، لو التذكرة جاية من عرض. */
  opportunityName?: string | null;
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

  // الترقيم على الخادم: صفحة واحدة في المرة، والملخص بيقول كام صفحة.
  const [page, setPage] = useState(1);
  const { data: notes, isLoading, error } = useQuery({
    queryKey: ['notes', page],
    queryFn: async () => {
      const res = await api.get('/notes', { params: { page, pageSize: 50 } });
      const payload = res.data as { data: Note[]; pages?: number; total?: number };
      return { rows: payload.data, pages: payload.pages ?? 1, total: payload.total ?? payload.data.length };
    },
    // No !!repId gate - backend scopes by token automatically
  });

  const [formOpen, setFormOpen] = useState(false);
  const [formData, setFormData] = useState<NoteFormValues>(emptyForm());

  // The note opens in its own panel: the full text is readable there and every
  // field is editable, which the row alone never allowed.
  const [openNote, setOpenNote] = useState<Note | null>(null);
  const [draft, setDraft] = useState<NoteFormValues>(emptyForm());
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  // رسالة خطأ في الصفحة بدل alert()، وتأكيد حذف داخل الصفحة بدل confirm().
  const [pageError, setPageError] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const openNotePanel = (note: Note) => {
    setDraftError(null);
    setOpenNote(note);
    setDraft({
      clientName: note.clientName,
      phone: note.phone,
      requiredAction: note.requiredAction,
      reminderDate: String(note.reminderDate).slice(0, 10),
    });
  };

  useEffect(() => {
    if (!openNote) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenNote(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openNote]);

  const saveDraft = async () => {
    if (!openNote) return;
    setSavingDraft(true);
    setDraftError(null);
    try {
      await api.patch(`/notes/${openNote.id}`, draft);
      await queryClient.invalidateQueries({ queryKey: ['notes'] });
      setOpenNote(null);
    } catch (err) {
      setDraftError(serverError(err, 'تعذر حفظ التعديل'));
    } finally {
      setSavingDraft(false);
    }
  };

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
      setPageError(null);
    } catch (err) {
      setPageError(serverError(err, 'تعذر إنشاء الملاحظة'));
    }
  };

  const handleMarkDone = async (noteId: string) => {
    try {
      await api.patch(`/notes/${noteId}/done`, {});
      queryClient.invalidateQueries({ queryKey: ['notes'] });
      setPageError(null);
    } catch (err) {
      setPageError(serverError(err, 'تعذر تحديث الملاحظة'));
    }
  };

  /**
   * الحذف بخطوتين بدل confirm(): أول ضغطة بتسلّح الزر وبتقول «تأكيد الحذف»،
   * والتانية بتحذف. بيرجّع true لو الحذف تم فعلًا.
   */
  const handleDeleteNote = async (noteId: string): Promise<boolean> => {
    if (pendingDeleteId !== noteId) {
      setPendingDeleteId(noteId);
      setPageError(null);
      return false;
    }
    try {
      await api.delete(`/notes/${noteId}`);
      setPendingDeleteId(null);
      setPageError(null);
      queryClient.invalidateQueries({ queryKey: ['notes'] });
      return true;
    } catch (err) {
      setPendingDeleteId(null);
      setPageError(serverError(err, 'تعذر حذف الملاحظة'));
      return false;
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

  const safeNotes = notes?.rows ?? [];
  const totalPages = notes?.pages ?? 1;
  const totalNotes = notes?.total ?? safeNotes.length;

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

      {pageError && (
        <p className="t-error" role="alert">
          {pageError}
        </p>
      )}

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
          <span className="t-card-meta">{noteCount(totalNotes)}</span>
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
                  <th scope="col">العميل</th>
                  <th scope="col">الجوال</th>
                  <th scope="col">الإجراء المطلوب</th>
                  <th scope="col">تاريخ التذكير</th>
                  <th scope="col" className="t-col-status">الحالة</th>
                  <th scope="col" className="t-col-actions">إجراءات</th>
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
                      <td className="t-cell-name" data-label="العميل">
                        {note.opportunityName ?? note.clientName}
                        {note.opportunityName && note.opportunityName !== note.clientName && (
                          <div className="t-hint">{note.clientName}</div>
                        )}
                      </td>
                      <td className="t-cell-meta" data-label="الجوال">
                        <span dir="ltr">{note.phone}</span>
                      </td>
                      <td className="t-cell-meta" data-label="الإجراء المطلوب">
                        {note.requiredAction}
                      </td>
                      <td className="t-cell-date" data-label="تاريخ التذكير">
                        {formatDate(note.reminderDate)}
                      </td>
                      <td className="t-cell-status" data-label="الحالة">
                        <span className={badgeClass}>{statusLabel}</span>
                      </td>
                      <td className="t-cell-actions">
                        <div className="t-row-actions">
                          <button
                            type="button"
                            className="t-btn t-btn-sm"
                            onClick={() => openNotePanel(note)}
                            aria-label={`فتح ملاحظة ${note.clientName}`}
                          >
                            فتح
                          </button>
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
                            className={
                              pendingDeleteId === note.id
                                ? 't-btn t-btn-danger t-btn-sm'
                                : 't-btn t-btn-sm'
                            }
                            onClick={() => handleDeleteNote(note.id)}
                            aria-label={
                              pendingDeleteId === note.id
                                ? `تأكيد حذف ملاحظة ${note.clientName}`
                                : `حذف ملاحظة ${note.clientName}`
                            }
                          >
                            <IconTrash />
                            {pendingDeleteId === note.id ? 'تأكيد الحذف' : 'حذف'}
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

        {totalPages > 1 && (
          <div className="t-pager" role="navigation" aria-label="صفحات الملاحظات">
            <button
              type="button"
              className="t-btn t-btn-sm"
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              disabled={page <= 1}
            >
              السابق
            </button>
            <span className="t-hint">
              صفحة {page} من {totalPages}
            </span>
            <button
              type="button"
              className="t-btn t-btn-sm"
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
              disabled={page >= totalPages}
            >
              التالي
            </button>
          </div>
        )}
      </div>
      {openNote && (
        <div
          className="t-modal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpenNote(null);
          }}
        >
          <div className="t-modal" role="dialog" aria-modal="true" aria-labelledby="note-panel-title">
            <div className="t-modal-head">
              <div>
                <h2 className="t-modal-title" id="note-panel-title">
                  {openNote.clientName}
                </h2>
                <span className="t-card-meta">
                  أُنشئت {formatDate(openNote.createdAt)} · الحالة{' '}
                  {openNote.status === 'done' ? 'منتهية' : 'مفتوحة'}
                </span>
              </div>
              <button
                type="button"
                className="t-btn t-btn-ghost t-btn-sm"
                onClick={() => setOpenNote(null)}
                aria-label="إغلاق الملاحظة"
              >
                إغلاق
              </button>
            </div>

            <div className="t-modal-body">
              <div className="t-form-grid">
                <div className="t-field">
                  <label className="t-label" htmlFor="note-panel-client">
                    اسم العميل
                  </label>
                  <input
                    id="note-panel-client"
                    className="t-input"
                    value={draft.clientName}
                    onChange={(event) => setDraft({ ...draft, clientName: event.target.value })}
                  />
                </div>
                <div className="t-field">
                  <label className="t-label" htmlFor="note-panel-phone">
                    الجوال
                  </label>
                  <input
                    id="note-panel-phone"
                    className="t-input t-num"
                    dir="ltr"
                    inputMode="tel"
                    value={draft.phone}
                    onChange={(event) => setDraft({ ...draft, phone: event.target.value })}
                  />
                </div>
                <div className="t-field t-field-wide">
                  <label className="t-label" htmlFor="note-panel-action">
                    الإجراء المطلوب
                  </label>
                  <textarea
                    id="note-panel-action"
                    className="t-input t-textarea"
                    rows={6}
                    value={draft.requiredAction}
                    onChange={(event) => setDraft({ ...draft, requiredAction: event.target.value })}
                  />
                </div>
                <div className="t-field">
                  <label className="t-label" htmlFor="note-panel-date">
                    تاريخ التذكير
                  </label>
                  <DateField
                    id="note-panel-date"
                    className="t-input"
                    dir="ltr"
                    value={draft.reminderDate}
                    onChange={(event) => setDraft({ ...draft, reminderDate: event.target.value })}
                  />
                </div>
              </div>
              {draftError && <p className="t-error">{draftError}</p>}
            </div>

            <div className="t-modal-foot">
              <button
                type="button"
                className="t-btn t-btn-danger"
                onClick={async () => {
                  const deleted = await handleDeleteNote(openNote.id);
                  if (deleted) setOpenNote(null);
                }}
              >
                حذف
              </button>
              <button
                type="button"
                className="t-btn"
                disabled={openNote.status === 'done'}
                onClick={async () => {
                  await handleMarkDone(openNote.id);
                  setOpenNote(null);
                }}
              >
                تعليم كمنتهي
              </button>
              <button
                type="button"
                className="t-btn t-btn-primary"
                disabled={savingDraft || draft.requiredAction.trim().length === 0}
                onClick={saveDraft}
              >
                {savingDraft ? 'جارٍ الحفظ…' : 'حفظ التعديل'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
