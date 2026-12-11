import { useState } from 'react';
import { Bell, ClipboardList, ClipboardPlus, GraduationCap, House, LayoutDashboard, LogOut, MapPin, Menu, MessageSquare, Tags, UserRound, Wrench, X } from 'lucide-react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { reportLoginQuery } from '../services/reportDestination.js';
import { AccountAvatar, LoadingState, Notice, roleName, secondaryButton } from '../components/AccountControls.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { errorMessage } from '../services/api.js';
import { Wordmark } from './PublicLayout.jsx';
import { useNotifications } from '../hooks/useNotifications.js';

export function ProtectedRole({ role }) {
  const auth = useAuth();
  const location = useLocation();
  const reporting = location.pathname === '/report';
  if (auth.status === 'loading') return <main className="mx-auto max-w-lg p-6"><LoadingState>Checking your session…</LoadingState></main>;
  if (auth.status === 'error') return (
    <main className="mx-auto max-w-lg space-y-4 p-6">
      <Notice error>{auth.message}</Notice>
      <button className={secondaryButton} onClick={auth.retrySession}>Retry connection</button>
    </main>
  );
  if (!auth.user) {
    const preserveReport = reporting && auth.signedOutFrom !== location.key;
    return <Navigate to={preserveReport ? '/login' + reportLoginQuery(location.search) : '/login'} replace />;
  }
  if (auth.user.role !== role) return <Navigate to="/unauthorized" replace state={{ studentReport: reporting }} />;
  return <Outlet />;
}

const linksByRole = {
  student: [['Dashboard', '/student', LayoutDashboard], ['Report an issue', '/report', ClipboardPlus], ['My complaints', '/student/complaints', ClipboardList], ['Profile', '/student/profile', UserRound], ['Notifications', '/student/notifications', Bell]],
  staff: [['Dashboard', '/staff', LayoutDashboard], ['Assigned complaints', '/staff/complaints', ClipboardList]],
  admin: [['Dashboard', '/admin', LayoutDashboard], ['All complaints', '/admin/complaints', ClipboardList], ['Students', '/admin/students', GraduationCap],
    ['Maintenance staff', '/admin/staff', Wrench], ['Complaint categories', '/admin/categories', Tags], ['Campus locations', '/admin/locations', MapPin],
    ['Feedback and Ratings', '/admin/feedback', MessageSquare]],
};

export default function DashboardLayout() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notificationRevision, setNotificationRevision] = useState(0);
  const isStudent = user.role === 'student';
  const { data: unread } = useNotifications(isStudent ? '/notifications/unread-count' : null, notificationRevision, true);
  const MenuIcon = menu ? X : Menu;

  function refreshNotifications() {
    setNotificationRevision((value) => value + 1);
  }

  async function logout() {
    setBusy(true);
    setError('');
    try {
      await signOut(location.key);
      navigate('/login', { replace: true, state: null });
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <aside className="brand-gradient px-5 py-4 text-white lg:sticky lg:top-0 lg:h-screen lg:overflow-auto lg:py-7">
        <div className="flex items-center justify-between gap-3">
          <Wordmark />
          <button type="button" className="button border border-slate-500 lg:hidden" aria-expanded={menu} aria-controls="workspace-navigation" onClick={() => setMenu(!menu)}>
            <MenuIcon size={18} aria-hidden="true" />{menu ? 'Close menu' : 'Menu'}
          </button>
        </div>
        <nav id="workspace-navigation" aria-label={`${roleName[user.role]} workspace`} className={`mt-5 space-y-2 lg:mt-9 lg:block ${menu ? 'block' : 'hidden'}`}>
          {linksByRole[user.role].map(([label, path, Icon]) => (
            <NavLink key={path} to={path} end onClick={() => setMenu(false)}
              className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold transition-colors ${isActive ? 'bg-royal text-white' : 'text-slate-200 hover:bg-white/10'}`}>
              <Icon size={18} aria-hidden="true" />{label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-white px-5 py-3 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <AccountAvatar name={user.fullName} />
            <div className="min-w-0"><p className="break-words text-sm font-bold">{user.fullName}</p><p className="text-xs text-muted">{roleName[user.role]}</p></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isStudent && <Link to="/student/notifications" className="button text-blue-800 hover:bg-blue-50"
              aria-label={unread ? `Notifications, ${unread.count} unread` : 'Notifications'}>
              <Bell size={18} aria-hidden="true" />
              {unread?.count > 0 && <span aria-hidden="true" className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-bold text-teal-900">{unread.count}</span>}
            </Link>}
            <Link className="button text-blue-800 hover:bg-blue-50" to="/"><House size={16} aria-hidden="true" />Home</Link>
            <button type="button" className={secondaryButton} onClick={logout} disabled={busy}><LogOut size={16} aria-hidden="true" />{busy ? 'Signing out…' : 'Sign out'}</button>
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="mx-auto max-w-6xl space-y-5 px-5 py-6 sm:px-8 sm:py-9">
          {error && <Notice error>{error}</Notice>}
          <Outlet context={{ notificationRevision, refreshNotifications }} />
        </main>
      </div>
    </div>
  );
}
