import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { errorMessage } from '../lib/api';
import PasswordField from '../components/PasswordField';
import '../styles/toham.css';

/** أيقونة الخطأ: دايرة وفيها علامة تعجب، زي التصميم. */
function ErrorMark(): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="2" />
      <path d="M12 7.5v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="16.8" r="1.2" fill="currentColor" />
    </svg>
  );
}

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(username.trim(), password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-split">
      <aside className="login-pane login-pane--brand">
        <div className="login-logo">
          {/* اللوجو الرسمي من public/brand. لونه أحمر على شفاف، وبيتحوّل أبيض
              هنا بالفلاتر عشان يبان على الأحمر زي التصميم. */}
          <img
            className="login-logo-img"
            src="/brand/logo-toham.png"
            alt="تُهام"
            width={801}
            height={396}
          />
          <span className="login-logo-latin">TOHAM SAFETY</span>
        </div>

        <div className="login-brandhero">
          <span className="login-dash" aria-hidden="true" />
          <p className="login-brandtitle">نظام تُهام</p>
          <p className="login-brandline">إدارة المتابعات والعروض والتحصيل في مكان واحد</p>
        </div>

        <p className="login-brandfoot">
          <span>TOHAM SAFETY</span>
          <span aria-hidden="true">•</span>
          <span>رحلة المندوب</span>
        </p>
      </aside>

      <main className="login-pane login-pane--form">
        <form className="login-card" onSubmit={onSubmit}>
          <div className="login-head">
            <p className="login-eyebrow">
              <span className="login-dash" aria-hidden="true" />
              رحلة المندوب
            </p>
            <h1 className="login-title">تسجيل الدخول</h1>
          </div>

          <div className="t-field">
            <label className="t-label" htmlFor="username">
              اسم الدخول
            </label>
            <input
              id="username"
              className="t-input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
            />
          </div>

          <div className="t-field">
            <label className="t-label" htmlFor="password">
              كلمة المرور
            </label>
            <PasswordField
              id="password"
              value={password}
              onChange={setPassword}
              onClear={() => setPassword('')}
              autoComplete="current-password"
              required
              invalid={Boolean(error)}
              describedBy={error ? 'login-password-error' : undefined}
            />
          </div>

          {error && (
            <p className="login-error" id="login-password-error" role="alert">
              <ErrorMark />
              {error}
            </p>
          )}

          <button className="t-btn t-btn-primary t-btn-block" type="submit" disabled={busy}>
            {busy ? 'جارٍ الدخول…' : 'دخول'}
          </button>
        </form>
      </main>
    </div>
  );
}
