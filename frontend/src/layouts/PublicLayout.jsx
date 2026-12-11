import { useState } from 'react';
import { ArrowUpRight, Building2, Menu, X } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { primaryButton, secondaryButton } from '../components/AccountControls.jsx';

export function Wordmark() {
  return <Link className="inline-flex shrink-0 items-center gap-2.5 rounded-lg font-display text-[1.35rem] font-extrabold tracking-[-.045em]" to="/">
    <span className="grid size-10 place-items-center rounded-xl bg-royal text-white shadow-md shadow-blue-950/10">
      <Building2 size={22} aria-hidden="true" />
    </span>
    CampusFix
  </Link>;
}

function PublicNav() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const MenuIcon = open ? X : Menu;
  return <header className="border-b border-line bg-white">
    <div className="shell flex min-h-[4.5rem] flex-wrap items-center justify-between gap-x-6 py-3 text-navy">
      <Wordmark />
      <button type="button" className={secondaryButton + ' sm:hidden'} aria-controls="site-navigation" aria-expanded={open}
        onClick={() => setOpen(!open)}><MenuIcon size={19} aria-hidden="true" />{open ? 'Close menu' : 'Menu'}</button>
      <nav id="site-navigation" aria-label="Main navigation"
        className={`${open ? 'flex' : 'hidden'} w-full flex-wrap items-center gap-2 pt-3 sm:flex sm:w-auto sm:gap-4 sm:pt-0`}>
        <NavLink className="button aria-[current=page]:bg-blue-50 aria-[current=page]:text-blue-800" to="/" end onClick={() => setOpen(false)}>Home</NavLink>
        <NavLink className="button aria-[current=page]:bg-blue-50 aria-[current=page]:text-blue-800" to="/about" onClick={() => setOpen(false)}>About</NavLink>
        {user ? <Link className={primaryButton} to={`/${user.role}`}>Dashboard <ArrowUpRight size={16} aria-hidden="true" /></Link>
          : <><NavLink className="button aria-[current=page]:text-blue-800" to="/login" onClick={() => setOpen(false)}>Sign in</NavLink>
            <Link className={primaryButton} to="/register" onClick={() => setOpen(false)}>Register</Link></>}
      </nav>
    </div>
  </header>;
}

export default function PublicLayout() {
  const location = useLocation();
  const { user } = useAuth();
  return (
    <div className="flex min-h-screen flex-col">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <PublicNav key={location.pathname} />
      <main id="main-content" tabIndex={-1} className="flex-1"><Outlet /></main>
      <footer className="border-t border-slate-700 bg-navy text-slate-200">
        <div className="shell flex flex-wrap items-center justify-between gap-x-8 gap-y-5 py-7">
          <div className="space-y-2"><Wordmark /><p className="text-sm text-slate-300">Campus Issue Reporting and Tracking</p></div>
          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-5 text-sm font-semibold">
            <Link className="py-3 hover:text-white hover:underline" to="/about">About the project</Link>
            <Link className="py-3 hover:text-white hover:underline" to={user ? `/${user.role}` : '/login'}>{user ? 'Dashboard' : 'Sign in'}</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
