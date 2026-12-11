import { ArrowRight, ClipboardList, GraduationCap, LayoutDashboard, MapPin, SearchX, ShieldCheck, ShieldOff, Wrench } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import HealthStatus from '../components/HealthStatus.jsx';
import { panel, primaryButton } from '../components/AccountControls.jsx';

export const campusPhoto = '/images/campus-building.webp';

const workflow = [
  { title: 'Report an issue', text: 'Students describe the issue and where it is on campus.', Icon: MapPin, tone: 'bg-blue-100 text-blue-800' },
  { title: 'Assign the work', text: 'Administrators review the report and choose the right maintenance team.', Icon: ClipboardList, tone: 'bg-violet-100 text-violet-800' },
  { title: 'Track the repair', text: 'Staff record their progress, and students can follow the update through resolution.', Icon: Wrench, tone: 'bg-teal-100 text-teal-800' },
];

function Workflow() {
  return <section aria-labelledby="workflow-title" className="py-11 sm:py-14">
    <h2 id="workflow-title" className="page-heading">How CampusFix works</h2>
    <ol className="mt-6 grid gap-4 md:grid-cols-3">
      {workflow.map(({ Icon, title, text, tone }) => <li key={title} className={panel}>
        <span className={`grid size-11 place-items-center rounded-xl ${tone}`}><Icon aria-hidden="true" size={22} /></span>
        <h3 className="mt-4 text-lg font-bold">{title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-muted">{text}</p>
      </li>)}
    </ol>
  </section>;
}

export function HomePage() {
  const { user } = useAuth();
  return (
    <div className="shell py-6 sm:py-9">
      <section className="brand-gradient grid overflow-hidden rounded-3xl text-white shadow-panel lg:grid-cols-[1.05fr_.95fr]">
        <div className="flex flex-col justify-center p-7 sm:p-12 lg:py-16">
          <p className="mb-4 text-sm font-semibold text-blue-200">Campus Issue Reporting and Tracking</p>
          <h1 className="max-w-2xl text-[clamp(2.65rem,6vw,5rem)] leading-[.99] font-extrabold tracking-[-.055em]">A better campus starts here.</h1>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-slate-200 sm:text-lg">CampusFix brings students, administrators and maintenance staff into one workspace for campus repairs.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link className={primaryButton} to={user ? `/${user.role}` : '/login'}>{user ? 'Open dashboard' : 'Sign in'}<ArrowRight size={17} aria-hidden="true" /></Link>
            {!user && <Link className="button border border-slate-400 text-white hover:bg-white/10" to="/register">Create a student account</Link>}
          </div>
        </div>
        <div className="relative min-h-48 overflow-hidden bg-[#244d73] sm:min-h-64">
          <img className="absolute inset-0 size-full object-cover" src={campusPhoto} alt="University academic building framed by trees and an open lawn" fetchPriority="high" />
        </div>
      </section>
      <Workflow />
      <section className="surface flex flex-wrap items-center justify-between gap-3" aria-label="Service status">
        <h2 className="text-base font-bold">Service status</h2><HealthStatus />
      </section>
    </div>
  );
}

const audiences = [
  { title: 'Students', text: 'Create a student account and sign in to your workspace.', Icon: GraduationCap, tone: 'bg-blue-100 text-blue-800' },
  { title: 'Maintenance staff', text: 'Sign in with the staff account issued by your administrator.', Icon: Wrench, tone: 'bg-teal-100 text-teal-800' },
  { title: 'Administrators', text: 'Create maintenance staff accounts and manage access for students and staff.', Icon: ShieldCheck, tone: 'bg-violet-100 text-violet-800' },
];

export function AboutPage() {
  return (
    <div className="shell py-6 sm:py-9">
      <section className="brand-gradient grid overflow-hidden rounded-3xl text-white md:grid-cols-[1.5fr_1fr]">
        <div className="p-7 sm:p-12">
          <h1 className="text-4xl font-extrabold tracking-[-.045em] sm:text-5xl">About CampusFix</h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-200 sm:text-lg">CampusFix is a university semester project designed to make it easier to report and coordinate maintenance in classrooms, labs and shared spaces.</p>
          <p className="mt-6 text-sm font-semibold text-blue-200">Project team · Hamza Ali and Ali Hassan</p>
        </div>
        <div className="relative min-h-40 bg-[#244d73]"><img className="absolute inset-0 size-full object-cover" src={campusPhoto} alt="" /></div>
      </section>
      <section aria-labelledby="audiences-title" className="pt-11 sm:pt-14">
        <h2 id="audiences-title" className="page-heading">Who uses CampusFix?</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {audiences.map(({ Icon, title, text, tone }) => <article key={title} className={panel}>
            <span className={`grid size-11 place-items-center rounded-xl ${tone}`}><Icon size={22} aria-hidden="true" /></span>
            <h3 className="mt-4 text-lg font-bold">{title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">{text}</p>
          </article>)}
        </div>
      </section>
      <Workflow />
    </div>
  );
}

export function MessagePage({ unavailable = false }) {
  const { user } = useAuth();
  const { state } = useLocation();
  const Icon = unavailable ? ShieldOff : SearchX;
  return (
    <section className="shell grid min-h-[55vh] place-items-center py-10">
      <div className="surface w-full max-w-lg text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-blue-100 text-blue-800"><Icon aria-hidden="true" size={28} /></span>
        <h1 className="page-heading mt-5">{unavailable ? 'Access restricted' : 'Page not found'}</h1>
        <p className="mx-auto mt-3 mb-6 max-w-sm text-muted">{unavailable
          ? state?.studentReport ? 'Only student accounts can submit campus reports.' : 'Your account role does not have access to this page.'
          : 'The address you opened does not match a CampusFix page.'}</p>
        <Link className={primaryButton} to={user ? `/${user.role}` : '/'}><LayoutDashboard size={17} aria-hidden="true" />{user ? 'Back to dashboard' : 'Back to home'}</Link>
      </div>
    </section>
  );
}
