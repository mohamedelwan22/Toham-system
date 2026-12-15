import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import '../../styles/toham.css';

/**
 * الإعدادات — حساب المدير وقواعد الحسابات.
 *
 * لا تُعرض هنا إعدادات وهمية. ما يمكن تغييره فعلًا هو كلمة مرور صاحب الجلسة؛
 * والباقي قواعد يعمل بها النظام ويجب أن يعرفها من يديره.
 */
export default function AdminSettingsPage(): JSX.Element {
  const { user, refresh } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newUsername, setNewUsername] = useState(user?.username ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const changePassword = useMutation({
    mutationFn: async (requestedUsername: string) => {
      await api.post('/auth/password', {
        currentPassword,
        newPassword,
        ...(requestedUsername.trim() && requestedUsername.trim() !== user?.username
          ? { newUsername: requestedUsername.trim() }
          : {}),
      });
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

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">الإعدادات</h1>
          <p className="t-sub">حسابك أنت، وقواعد الحسابات التي يعمل بها النظام.</p>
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
                <span className="t-hint">حروف إنجليزية وأرقام ونقطة/شرطة، ٣ أحرف على الأقل.</span>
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
