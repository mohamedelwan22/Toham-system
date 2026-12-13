import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';

const NAV = [
  { to: '/', label: 'لوحة التحكم' },
  { to: '/opportunities', label: 'الفرص' },
  { to: '/plan-week', label: 'التخطيط الأسبوعي' },
  { to: '/notes', label: 'ملاحظات' },
];

const TODAY = new Intl.DateTimeFormat('ar-SA', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
}).format(new Date());

export default function Layout() {
  const { user, logout } = useAuth();
  const location = useLocation();

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">ت</div>
          <div>
            <b>تُهام</b>
            <span>TOHAM SAFETY</span>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <button className="btn btn-ghost" style={{ marginTop: 'auto' }} onClick={logout}>
          خروج
        </button>
      </aside>

      <main className="main">
        <div className="topbar">
          <div className="crumbs">
            الرئيسية / <b>{location.pathname === '/' ? 'لوحة التحكم' : 'الفرص'}</b>
          </div>
          <div className="right">
            <span className="chip">{TODAY}</span>
            <div className="avatar">{user?.name?.slice(0, 1) ?? 'م'}</div>
          </div>
        </div>
        <Outlet />
      </main>
    </div>
  );
}
