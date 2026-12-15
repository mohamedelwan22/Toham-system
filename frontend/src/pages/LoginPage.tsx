import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { errorMessage } from '../lib/api';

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
    <div className="login-wrap">
      <form className="login-card t-card" onSubmit={onSubmit}>
        <div className="login-brand">
          <img className="brand-logo brand-logo--login" src="/brand/logo-toham.png" alt="تُهام" />
          <div>
            <h1 className="t-title">نظام تُهام</h1>
            <p className="t-sub">رحلة المندوب — تسجيل الدخول</p>
          </div>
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
          <input
            id="password"
            className="t-input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </div>

        {error && <p className="t-error">{error}</p>}

        <button className="t-btn t-btn-primary t-btn-block" type="submit" disabled={busy}>
          {busy ? 'جارٍ الدخول…' : 'دخول'}
        </button>
      </form>
    </div>
  );
}
