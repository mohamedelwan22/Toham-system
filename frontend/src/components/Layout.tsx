import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

type DashboardData = {
  notesDue: number;
};

// Two products in one shell. The rep's sidebar is the field tools he uses every
// day. The admin's is the control room: the company, its reps, the offers and
// the record. The admin never carries the rep's field screens, and a rep never
// sees a link the API refuses them.
const REP_NAV: Array<{ to: string; label: string }> = [
  { to: '/', label: 'لوحة التحكم' },
  { to: '/opportunities', label: 'الفرص' },
  { to: '/leads', label: 'العملاء المحتملون' },
  { to: '/offers', label: 'عروض السعر' },
  { to: '/approvals', label: 'المشاريع المعتمدة' },
  { to: '/payments', label: 'الدفعات' },
  { to: '/districts', label: 'الأحياء' },
  { to: '/plan-week', label: 'المهام الأسبوعية' },
  { to: '/notes', label: 'الملاحظات' },
  { to: '/custody', label: 'عهدة المناديب' },
  { to: '/commissions', label: 'عمولة المندوب' },
  { to: '/fire-commission', label: 'عمولة الطفايات' },
];

const ADMIN_NAV: Array<{ to: string; label: string }> = [
  { to: '/admin', label: 'لوحة الشركة' },
  { to: '/admin/reps', label: 'المناديب' },
  { to: '/admin/offers', label: 'العروض' },
  { to: '/admin/reports', label: 'الأرقام والتقارير' },
  { to: '/admin/commissions', label: 'عمولات المناديب' },
  { to: '/admin/fire-commission', label: 'عمولة الطفايات' },
  { to: '/admin/custody', label: 'عهدة المناديب' },
  { to: '/admin/audit', label: 'سجل الحركة' },
  { to: '/admin/settings', label: 'الإعدادات' },
];

// Everything the drawer can hold focus on, in document order.
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// The breadcrumb follows the same list as the sidebar, so a new screen shows
// its own label instead of a hardcoded one. Child routes (/offers/:id) resolve
// to their section.
function sectionLabel(pathname: string, nav: Array<{ to: string; label: string }>): string {
  // Exact match first, then the longest section prefix: /admin/reps belongs to
  // المناديب, not to /admin which is only a prefix of every admin screen.
  const exact = nav.find((item) => item.to === pathname);
  if (exact) return exact.label;
  const parent = nav
    .filter((item) => item.to !== '/' && pathname.startsWith(`${item.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return parent?.label ?? nav[0]?.label ?? 'لوحة التحكم';
}

// نفس صيغة باقي الشاشات (15/12/2026): التقويم الميلادي والأرقام اللاتينية.
// الحساب جوه المكوّن، وإلا التاريخ بيفضل زي ما هو بعد نص الليل.
const DATE_FORMAT = new Intl.DateTimeFormat('ar-SA', {
  calendar: 'gregory',
  numberingSystem: 'latn',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

// The phone-width top bar holds one line with the weekday and the year dropped.
const DATE_FORMAT_SHORT = new Intl.DateTimeFormat('ar-SA', {
  calendar: 'gregory',
  numberingSystem: 'latn',
  day: 'numeric',
  month: 'long',
});

export default function Layout(): JSX.Element {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navItems = user?.role === 'admin' ? ADMIN_NAV : REP_NAV;
  const today = new Date();
  const TODAY = DATE_FORMAT.format(today);
  const TODAY_SHORT = DATE_FORMAT_SHORT.format(today);
  const [navOpen, setNavOpen] = useState(false);
  const burgerRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const { data: notesDue } = useQuery({
    queryKey: ['dashboard'],
    queryFn: async () => {
      const res = await api.get('/dashboard');
      return res.data.data as DashboardData;
    },
    select: (data) => data.notesDue,
  });

  // Below 900px the sidebar is an off-canvas drawer, so closing it hands focus
  // back to the button that opened it.
  const closeNav = useCallback((): void => {
    setNavOpen(false);
    burgerRef.current?.focus();
  }, []);

  // A route change always closes the drawer, including navigation that did not
  // come from a link inside it.
  useEffect(() => {
    setNavOpen(false);
  }, [location.pathname]);

  // While the drawer covers the page, the page behind must not scroll.
  useEffect(() => {
    if (!navOpen) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return (): void => {
      document.body.style.overflow = previous;
    };
  }, [navOpen]);

  // Escape closes the drawer from anywhere.
  useEffect(() => {
    if (!navOpen) return undefined;
    function onKeyDown(event: globalThis.KeyboardEvent): void {
      if (event.key === 'Escape') closeNav();
    }
    document.addEventListener('keydown', onKeyDown);
    return (): void => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [navOpen, closeNav]);

  // Opening moves focus into the drawer, starting on the current screen.
  useEffect(() => {
    if (!navOpen) return;
    const drawer = sidebarRef.current;
    if (!drawer) return;
    const active = drawer.querySelector<HTMLElement>('.nav a.active');
    const first = drawer.querySelector<HTMLElement>(FOCUSABLE);
    (active ?? first)?.focus();
  }, [navOpen]);

  // Tab and Shift+Tab stay inside the drawer while it is open.
  function trapFocus(event: KeyboardEvent<HTMLElement>): void {
    if (event.key !== 'Tab') return;
    const drawer = sidebarRef.current;
    if (!drawer) return;
    const items = Array.from(drawer.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    const current = document.activeElement;
    if (event.shiftKey && (current === first || !drawer.contains(current))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (current === last || !drawer.contains(current))) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div className="layout">
      <div
        className="nav-backdrop"
        data-open={navOpen ? 'true' : 'false'}
        onClick={closeNav}
        aria-hidden="true"
      />
      <aside
        id="app-sidebar"
        ref={sidebarRef}
        className="sidebar"
        data-open={navOpen ? 'true' : 'false'}
        aria-label="التنقل الرئيسي"
        onKeyDown={trapFocus}
      >
        {/* زرار إغلاق جوّه الدرج نفسه: على الموبايل الدرج بيغطي زرار القائمة
            في الشريط العلوي، فلازم يبقى فيه زرار إغلاق ظاهر فوق الدرج. */}
        <button
          type="button"
          className="sidebar-close"
          aria-label="إغلاق القائمة"
          onClick={closeNav}
        >
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <path
              d="M5 5l10 10M15 5L5 15"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </button>
        <div className="brand">
          <img className="brand-logo" src="/brand/logo-toham.png" alt="تُهام" width={104} height={52} />
          <span className="brand-sub">TOHAM SAFETY</span>
        </div>
        <nav className="nav">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/' || item.to === '/admin'}
              className={({ isActive }) => (isActive ? 'active' : '')}
              onClick={closeNav}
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
        {/* هيدر الترحيب: أهلاً باسم المستخدم وجنبه دعوة، للمندوب والمدير. */}
        <div className="greet-bar">
          <span className="greet-hello">
            أهلاً <b>{user?.name ?? ''}</b>
          </span>
          <span className="greet-dua">نسأل الله لك الرزق الوفير</span>
        </div>
        <div className="topbar">
          <button
            ref={burgerRef}
            type="button"
            className="burger"
            aria-label={navOpen ? 'إغلاق القائمة' : 'فتح القائمة'}
            aria-expanded={navOpen}
            aria-controls="app-sidebar"
            onClick={() => setNavOpen((open) => !open)}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              <path
                d="M3 5h14M3 10h14M3 15h14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
          <div className="crumbs">
            <span className="crumbs-root">الرئيسية / </span>
            <b>{sectionLabel(location.pathname, navItems)}</b>
          </div>
          <div className="right">
            <span className="chip">
              <span className="chip-full">{TODAY}</span>
              <span className="chip-short">{TODAY_SHORT}</span>
            </span>
            <div className="avatar">{user?.name?.slice(0, 1) ?? 'م'}</div>
          </div>
        </div>
        <Outlet />
      </main>
    </div>
  );
}
