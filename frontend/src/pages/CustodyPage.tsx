import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDate } from '../lib/format';
import '../styles/toham.css';

type CustodyItem = { id: string; text: string; note: string | null; createdAt: string };
type CustodyRep = { repId: string; name: string; status: string; items: CustodyItem[] };
type CustodyPayload = { role: 'admin' | 'rep'; reps: CustodyRep[] };

/**
 * عهدة المناديب.
 * المدير يضيف بند العهدة لأي مندوب ويشوف كل مندوب إدّاه إيه. المندوب يفتح
 * نفس الصفحة قراءة فقط، ولا تصله إلا عهدته هو.
 */
export default function CustodyPage(): JSX.Element {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const queryClient = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ repId: '', text: '', note: '' });
  const [error, setError] = useState<string | null>(null);

  const custody = useQuery({
    queryKey: ['custody'],
    queryFn: async () => (await api.get('/custody')).data.data as CustodyPayload,
  });

  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  const create = useMutation({
    mutationFn: async () =>
      api.post('/custody', {
        repId: form.repId,
        text: form.text,
        note: form.note.trim() ? form.note.trim() : null,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['custody'] });
      setForm({ repId: '', text: '', note: '' });
      setOpen(false);
    },
    onError: (err) => setError(errorMessage(err)),
  });

  const reps = custody.data?.reps ?? [];
  const itemCount = reps.reduce((sum, rep) => sum + rep.items.length, 0);

  const submit = (): void => {
    setError(null);
    if (!form.repId) {
      setError('اختر المندوب.');
      return;
    }
    if (!form.text.trim()) {
      setError('اكتب بند العهدة.');
      return;
    }
    create.mutate();
  };

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">عهدة المناديب</h1>
          <p className="t-sub">
            {isAdmin
              ? 'أضف بنود العهدة لكل مندوب، وستظهر له في شاشته للاطلاع فقط.'
              : 'بنود العهدة المسجلة باسمك. العرض للاطلاع فقط.'}
          </p>
        </div>
        {isAdmin && (
          <div className="t-actions">
            <button
              type="button"
              className="t-btn t-btn-primary"
              onClick={() => {
                setError(null);
                setOpen(true);
              }}
            >
              إضافة عهدة
            </button>
          </div>
        )}
      </div>

      {custody.isLoading ? (
        <div className="t-card">
          <div className="t-card-body">
            <div className="t-hint">جارٍ التحميل…</div>
          </div>
        </div>
      ) : custody.isError ? (
        <div className="t-card">
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              تعذر تحميل العهدة.
            </div>
          </div>
        </div>
      ) : itemCount === 0 ? (
        <div className="t-card">
          <div className="t-empty">
            <div className="t-empty-title">لا توجد بنود عهدة مسجلة</div>
            <div>
              {isAdmin
                ? 'استخدم زر «إضافة عهدة» لتسجيل أول بند لمندوب.'
                : 'لم يُسجّل لك أي بند عهدة حتى الآن.'}
            </div>
          </div>
        </div>
      ) : (
        reps
          .filter((rep) => isAdmin || rep.items.length > 0)
          .map((rep) => (
            <div className="t-card" key={rep.repId}>
              <div className="t-card-head">
                <h2 className="t-card-title">{rep.name}</h2>
                <span className="t-card-meta">
                  {rep.items.length === 0 ? 'لا بنود' : `${rep.items.length} بندًا`}
                </span>
              </div>
              {rep.items.length === 0 ? (
                <div className="t-card-body">
                  <div className="t-hint">لم يُسجَّل لهذا المندوب أي بند بعد.</div>
                </div>
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th scope="col">بند العهدة</th>
                        <th scope="col">ملاحظات</th>
                        <th scope="col">تاريخ التسجيل</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rep.items.map((item) => (
                        <tr key={item.id}>
                          <td className="t-cell-name" data-label="بند العهدة">
                            {item.text}
                          </td>
                          <td className="t-cell-meta" data-label="ملاحظات">
                            {item.note || '—'}
                          </td>
                          <td className="t-cell-date" data-label="تاريخ التسجيل">
                            {formatDate(item.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))
      )}

      {isAdmin && open && (
        <dialog
          className="t-native-dialog"
          ref={dialog}
          aria-labelledby="custody-dialog-title"
          onCancel={(event) => {
            event.preventDefault();
            if (!create.isPending) setOpen(false);
          }}
        >
          <form
            className="t-modal"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <div className="t-modal-head">
              <h2 className="t-modal-title" id="custody-dialog-title">
                إضافة عهدة
              </h2>
            </div>
            <div className="t-modal-body">
              <div className="t-stack">
                {error && (
                  <div className="t-alert" role="alert">
                    {error}
                  </div>
                )}

                <div className="t-field">
                  <label className="t-label" htmlFor="custody-rep">
                    المندوب
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <select
                    id="custody-rep"
                    className="t-input"
                    value={form.repId}
                    onChange={(event) => setForm({ ...form, repId: event.target.value })}
                  >
                    <option value="">اختر المندوب</option>
                    {reps.map((rep) => (
                      <option key={rep.repId} value={rep.repId}>
                        {rep.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="custody-text">
                    بند العهدة
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <textarea
                    id="custody-text"
                    className="t-input"
                    rows={3}
                    value={form.text}
                    onChange={(event) => setForm({ ...form, text: event.target.value })}
                  />
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="custody-note">
                    ملاحظات
                  </label>
                  <textarea
                    id="custody-note"
                    className="t-input"
                    rows={2}
                    value={form.note}
                    onChange={(event) => setForm({ ...form, note: event.target.value })}
                    placeholder="اختياري"
                  />
                </div>
              </div>
            </div>
            <div className="t-modal-foot">
              <button
                type="button"
                className="t-btn t-btn-ghost"
                onClick={() => setOpen(false)}
                disabled={create.isPending}
              >
                إلغاء
              </button>
              <button type="submit" className="t-btn t-btn-primary" disabled={create.isPending}>
                {create.isPending ? 'جارٍ الحفظ…' : 'حفظ'}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
