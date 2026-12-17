import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import '../../styles/toham.css';

type RepCredentialRow = {
  id: string;
  name: string;
  username: string;
  status: 'active' | 'disabled';
};

type RepsPayload = { reps: RepCredentialRow[] };

type Generated = { id: string; name: string; username: string; password: string };

const StatusPill = ({ status }: { status: RepCredentialRow['status'] }): JSX.Element =>
  status === 'active' ? (
    <span className="t-badge t-badge-done">نشط</span>
  ) : (
    <span className="t-badge t-badge-late">موقوف</span>
  );

/** نسخ نص من غير ما نفترض إن `navigator.clipboard` متاح (بيغيب على http). */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  }
}

/**
 * الإعدادات — حساب المدير، وقواعد الحسابات، وحسابات المناديب.
 *
 * لا تُعرض هنا إعدادات وهمية. ما يمكن تغييره فعلًا: كلمة مرور صاحب الجلسة،
 * واسم دخول أي مندوب وكلمة مروره وحالته. كلمات المرور مشفّرة ولا تُقرأ من أي
 * مكان؛ اللي بيتعرض مرة واحدة هو الباسورد الجديد اللي النظام يولّده وقت الطلب.
 */
export default function AdminSettingsPage(): JSX.Element {
  const { user, refresh, replaceToken } = useAuth();
  const queryClient = useQueryClient();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newUsername, setNewUsername] = useState(user?.username ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const [generated, setGenerated] = useState<Generated | null>(null);
  const revealRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftUsername, setDraftUsername] = useState('');
  const [usernameError, setUsernameError] = useState<string | null>(null);

  const changePassword = useMutation({
    mutationFn: async (requestedUsername: string) => {
      const res = await api.post('/auth/password', {
        currentPassword,
        newPassword,
        ...(requestedUsername.trim() &&
        requestedUsername.trim().toLowerCase() !== (user?.username ?? '').toLowerCase()
          ? { newUsername: requestedUsername.trim() }
          : {}),
      });
      // تغيير الباسورد بيلغي كل التوكنات القديمة، والتوكن اللي في المتصفح ده
      // واحد منها. الخادم بيبعت توكنًا جديدًا لنفس الجلسة، وبيتحفظ قبل أي طلب
      // تاني (زي /auth/me اللي جوه refresh).
      const data = res.data.data as { id: string; username: string; token?: string };
      if (data.token) replaceToken(data.token);
    },
    onSuccess: async (_data, requestedUsername) => {
      setSaved(true);
      setError(null);
      setCurrentPassword('');
      setNewPassword('');
      // الاسم الجديد لازم يبان في كارت «حسابي» فورًا، مش بعد خروج ودخول.
      await refresh();
      setNewUsername(requestedUsername);
    },
    onError: (mutationError) => {
      setSaved(false);
      setError(errorMessage(mutationError));
    },
  });

  // الباسورد بيظهر فوق الجدول: لو القايمة طويلة، الصفحة بتتحرك له بدل ما
  // الأدمن يدوّر عليه وهو لسه واقف عند الصف اللي ضغط فيه.
  useEffect(() => {
    if (generated) revealRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [generated]);

  const reps = useQuery({
    queryKey: ['reps'],
    queryFn: async () => {
      const res = await api.get('/reps');
      return res.data.data as RepsPayload;
    },
  });

  const generatePassword = useMutation({
    mutationFn: async (rep: RepCredentialRow) => {
      const res = await api.post(`/reps/${rep.id}/password/generate`);
      return res.data.data as Generated;
    },
    onSuccess: (data) => {
      setGenerated(data);
      setCopied(false);
      setCopyNote(null);
      setRowError(null);
      void queryClient.invalidateQueries({ queryKey: ['reps'] });
    },
    onError: (mutationError) => setRowError(errorMessage(mutationError)),
  });

  const changeUsername = useMutation({
    mutationFn: async ({ rep, username }: { rep: RepCredentialRow; username: string }) => {
      const res = await api.patch(`/reps/${rep.id}/username`, { username });
      return res.data.data as { id: string; username: string };
    },
    onSuccess: () => {
      setEditingId(null);
      setUsernameError(null);
      setRowError(null);
      void queryClient.invalidateQueries({ queryKey: ['reps'] });
    },
    onError: (mutationError) => setUsernameError(errorMessage(mutationError)),
  });

  const setStatus = useMutation({
    mutationFn: async ({ rep, status }: { rep: RepCredentialRow; status: RepCredentialRow['status'] }) => {
      const res = await api.patch(`/reps/${rep.id}/status`, { status });
      return res.data.data as { id: string; status: RepCredentialRow['status'] };
    },
    onSuccess: () => {
      setRowError(null);
      void queryClient.invalidateQueries({ queryKey: ['reps'] });
    },
    onError: (mutationError) => setRowError(errorMessage(mutationError)),
  });

  const startEditing = (rep: RepCredentialRow): void => {
    setEditingId(rep.id);
    setDraftUsername(rep.username);
    setUsernameError(null);
  };

  const saveUsername = (rep: RepCredentialRow): void => {
    const value = draftUsername.trim();
    if (!/^[A-Za-z0-9._-]{3,32}$/.test(value)) {
      setUsernameError('اسم الدخول بحروف إنجليزية أو أرقام أو . _ - فقط، من ٣ إلى ٣٢ حرفًا');
      return;
    }
    if (value.toLowerCase() === rep.username) {
      setEditingId(null);
      setUsernameError(null);
      return;
    }
    setUsernameError(null);
    changeUsername.mutate({ rep, username: value });
  };

  const toggleStatus = (rep: RepCredentialRow): void => {
    const next = rep.status === 'active' ? 'disabled' : 'active';
    if (next === 'disabled') {
      const ok = window.confirm(
        `إيقاف حساب «${rep.name}»؟ لن يستطيع الدخول بعدها، وبياناته تبقى محفوظة وتظهر لك.`
      );
      if (!ok) return;
    }
    setStatus.mutate({ rep, status: next });
  };

  const rows = reps.data?.reps ?? [];

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">الإعدادات</h1>
          <p className="t-sub">حسابك أنت، وحسابات المناديب، وقواعد الحسابات التي يعمل بها النظام.</p>
        </div>
      </div>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">حسابي</h2>
        </div>
        <div className="t-card-body">
          <div className="t-def">
            <div className="t-def-item">
              <span className="t-def-label">الاسم</span>
              <span className="t-def-value">{user?.name ?? '—'}</span>
            </div>
            <div className="t-def-item">
              <span className="t-def-label">اسم المستخدم</span>
              <span className="t-def-value" dir="ltr">
                {user?.username ?? '—'}
              </span>
            </div>
            <div className="t-def-item">
              <span className="t-def-label">الدور</span>
              <span className="t-def-value">{user?.role === 'admin' ? 'مدير' : 'مندوب'}</span>
            </div>
          </div>
        </div>
      </div>

      <form
        className="t-card"
        onSubmit={(event) => {
          event.preventDefault();
          setSaved(false);
          if (newPassword.length < 8) {
            setError('كلمة المرور الجديدة لازم ٨ أحرف على الأقل');
            return;
          }
          setError(null);
          changePassword.mutate(newUsername);
        }}
      >
        <div className="t-card-head">
          <h2 className="t-card-title">تغيير اسم المستخدم وكلمة المرور</h2>
          <span className="t-card-meta">لا تُعرض بعد الحفظ</span>
        </div>
        <div className="t-card-body">
          <div className="t-stack">
            {error && (
              <div className="t-alert" role="alert">
                {error}
              </div>
            )}
            {saved && (
              <div className="t-badge t-badge-done" role="status">
                تم الحفظ
              </div>
            )}
            <div className="t-form-grid">
              <div className="t-field">
                <label className="t-label" htmlFor="settings-username">
                  اسم المستخدم
                </label>
                <input
                  id="settings-username"
                  className="t-input"
                  dir="ltr"
                  autoComplete="username"
                  value={newUsername}
                  onChange={(event) => setNewUsername(event.target.value)}
                />
                <span className="t-hint">حروف إنجليزية وأرقام ونقطة/شرطة، ٣ أحرف على الأقل. الحروف الكبيرة والصغيرة واحد.</span>
              </div>
              <div className="t-field">
                <label className="t-label" htmlFor="settings-current">
                  كلمة المرور الحالية
                </label>
                <input
                  id="settings-current"
                  className="t-input"
                  type="password"
                  dir="ltr"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                />
              </div>
              <div className="t-field">
                <label className="t-label" htmlFor="settings-new">
                  كلمة المرور الجديدة
                </label>
                <input
                  id="settings-new"
                  className="t-input"
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                />
                <span className="t-hint">٨ أحرف على الأقل.</span>
              </div>
            </div>
          </div>
        </div>
        <div className="t-card-foot">
          <button type="submit" className="t-btn t-btn-primary" disabled={changePassword.isPending}>
            {changePassword.isPending ? 'جارٍ الحفظ…' : 'حفظ'}
          </button>
        </div>
      </form>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">حسابات المناديب</h2>
          <span className="t-card-meta">
            {rows.length > 0 ? `${rows.length} حسابًا` : 'اسم الدخول وكلمة المرور لكل مندوب'}
          </span>
        </div>

        {generated && (
          <div className="t-card-section" role="status" aria-live="polite" ref={revealRef}>
            <div className="t-card-section-head">
              <h3 className="t-card-section-title">كلمة مرور جديدة لـ {generated.name}</h3>
              <span className="t-card-meta">تظهر مرة واحدة فقط</span>
            </div>
            <div className="t-def">
              <div className="t-def-item">
                <span className="t-def-label">اسم الدخول</span>
                <span className="t-def-value" dir="ltr">
                  {generated.username}
                </span>
              </div>
              <div className="t-def-item">
                <span className="t-def-label">كلمة المرور</span>
                <span className="t-def-value">
                  <code className="t-cred-code" dir="ltr">
                    {generated.password}
                  </code>
                </span>
              </div>
            </div>
            <div className="t-actions">
              <button
                type="button"
                className="t-btn t-btn-primary"
                onClick={async () => {
                  const ok = await copyText(generated.password);
                  setCopied(ok);
                  setCopyNote(ok ? null : 'المتصفح منع النسخ — انسخ الكلمة بيدك');
                }}
              >
                {copied ? 'تم النسخ' : 'نسخ كلمة المرور'}
              </button>
              <button
                type="button"
                className="t-btn t-btn-ghost"
                onClick={() => {
                  setGenerated(null);
                  setCopied(false);
                  setCopyNote(null);
                }}
              >
                إخفاء
              </button>
            </div>
            <div className="t-alert">
              انسخها الآن وسلّمها للمندوب. مش هتظهر تاني، والنظام مش بيقدر يقرأها بعد الحفظ.
              {copyNote ? ` — ${copyNote}` : ''}
            </div>
          </div>
        )}

        {rowError && (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              {rowError}
            </div>
          </div>
        )}

        {reps.isError && (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              {errorMessage(reps.error)}
            </div>
          </div>
        )}

        {reps.isLoading ? (
          <div className="t-table-wrap">
            <table className="t-table">
              <tbody>
                {[0, 1, 2].map((row) => (
                  <tr key={row}>
                    {[0, 1, 2, 3].map((cell) => (
                      <td key={cell}>
                        <span className="t-skeleton t-skeleton-cell" />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : rows.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا يوجد مناديب بعد</div>
            <div>الحسابات تُنشأ من شاشة المناديب، وبعدها تظهر هنا لإدارة بيانات الدخول.</div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table t-table-labelled">
              <thead>
                <tr>
                  <th scope="col">المندوب</th>
                  <th scope="col">اسم الدخول</th>
                  <th scope="col">الحالة</th>
                  <th scope="col">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((rep) => {
                  const editing = editingId === rep.id;
                  return (
                    <tr key={rep.id}>
                      <td className="t-cell-name" data-label="المندوب">
                        {rep.name}
                      </td>
                      <td data-label="اسم الدخول">
                        {editing ? (
                          <div className="t-stack">
                            <input
                              className={`t-input${usernameError ? ' t-input-invalid' : ''}`}
                              dir="ltr"
                              autoFocus
                              aria-label={`اسم الدخول الجديد لـ ${rep.name}`}
                              value={draftUsername}
                              onChange={(event) => {
                                setDraftUsername(event.target.value);
                                setUsernameError(null);
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  saveUsername(rep);
                                }
                                if (event.key === 'Escape') setEditingId(null);
                              }}
                            />
                            {usernameError && (
                              <span className="t-field-error" role="alert">
                                {usernameError}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span dir="ltr">{rep.username}</span>
                        )}
                      </td>
                      <td className="t-cell-status" data-label="الحالة">
                        <StatusPill status={rep.status} />
                      </td>
                      <td className="t-cell-actions" data-label="إجراءات">
                        <div className="t-row-actions">
                          {editing ? (
                            <>
                              <button
                                type="button"
                                className="t-btn t-btn-sm t-btn-primary"
                                onClick={() => saveUsername(rep)}
                                disabled={changeUsername.isPending}
                                aria-label={`حفظ اسم الدخول لـ ${rep.name}`}
                              >
                                حفظ
                              </button>
                              <button
                                type="button"
                                className="t-btn t-btn-ghost t-btn-sm"
                                onClick={() => {
                                  setEditingId(null);
                                  setUsernameError(null);
                                }}
                              >
                                إلغاء
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="t-btn t-btn-sm"
                              onClick={() => startEditing(rep)}
                              aria-label={`تعديل اسم الدخول لـ ${rep.name}`}
                            >
                              تعديل الاسم
                            </button>
                          )}
                          <button
                            type="button"
                            className="t-btn t-btn-ghost t-btn-sm"
                            onClick={() => generatePassword.mutate(rep)}
                            disabled={generatePassword.isPending}
                            aria-label={`كلمة مرور جديدة لـ ${rep.name}`}
                          >
                            {generatePassword.isPending && generatePassword.variables?.id === rep.id
                              ? 'جارٍ التوليد…'
                              : 'كلمة مرور جديدة'}
                          </button>
                          <button
                            type="button"
                            className={`t-btn t-btn-sm${rep.status === 'active' ? ' t-btn-danger' : ''}`}
                            onClick={() => toggleStatus(rep)}
                            disabled={setStatus.isPending && setStatus.variables?.rep.id === rep.id}
                            aria-label={`${rep.status === 'active' ? 'إيقاف' : 'تفعيل'} حساب ${rep.name}`}
                          >
                            {rep.status === 'active' ? 'إيقاف' : 'تفعيل'}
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

        <div className="t-card-body">
          <p className="t-hint">
            مندوب نسي كلمة مروره؟ اضغط «كلمة مرور جديدة» وابعتله اللي يظهر. كلمات المرور محفوظة
            مشفّرة، فالنظام ما يقدرش يعرض القديمة — بيولّد واحدة جديدة مكانها.
          </p>
        </div>
      </div>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">قواعد الحسابات</h2>
        </div>
        <div className="t-card-body">
          <div className="t-def">
            <div className="t-def-item">
              <span className="t-def-label">إنشاء الحسابات</span>
              <span className="t-def-value">من شاشة المناديب فقط</span>
            </div>
            <div className="t-def-item">
              <span className="t-def-label">التسجيل الذاتي</span>
              <span className="t-def-value">غير موجود</span>
            </div>
            <div className="t-def-item">
              <span className="t-def-label">الحساب الموقوف</span>
              <span className="t-def-value">لا يدخل، وبياناته تبقى</span>
            </div>
            <div className="t-def-item">
              <span className="t-def-label">كلمة المرور</span>
              <span className="t-def-value">مشفّرة، لا تُعرض ولا تُرسل</span>
            </div>
          </div>
          <p className="t-hint" style={{ marginBlockStart: 'var(--space-3)' }}>
            المندوب لا يرى إلا بياناته، ولا يصل إلى أي شاشة إدارة. كل فعل إداري يُسجَّل في سجل
            الحركة باسم صاحبه.
          </p>
        </div>
      </div>
    </div>
  );
}
