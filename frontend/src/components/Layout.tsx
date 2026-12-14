import { useQuery } from '@tanstack/react-query';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

type DashboardData = {
  notesDue: number;
};

const NAV = [
  { to: '/', label: 'لوحة التحكم' },
  { to: '/opportunities', label: 'الفرص' },
  { to: '/offers', label: 'عروض السعر' },
  { to: '/plan-week', label: 'التخطيط الأسبوعي' },
  { to: '/notes', label: 'ملاحظات' },
];

// The breadcrumb follows the same list as the sidebar, so a new screen shows
// its own label instead of a hardcoded one. Child routes (/offers/:id) resolve
// to their section.
function sectionLabel(pathname: string): string {
  const match = NAV.find((item) =>
    item.to === '/' ? pathname === '/' : pathname === item.to || pathname.startsWith(`${item.to}/`)
  );
  return match?.label ?? 'لوحة التحكم';
}

const TODAY = new Intl.DateTimeFormat('ar-SA', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
}).format(new Date());

export default function Layout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const { data: notesDue } = useQuery({
    queryKey: ['dashboard'],
    queryFn: async () => {
      const res = await api.get('/dashboard');
      return res.data.data as DashboardData;
    },
    select: (data) => data.notesDue,
  });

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
              {item.to === '/notes' && notesDue !== undefined && notesDue > 0 && (
                <span className="count" aria-label={`${notesDue} تذكيرات مستحقة`}>
                  {notesDue}
                </span>
              )}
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
            الرئيسية / <b>{sectionLabel(location.pathname)}</b>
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
