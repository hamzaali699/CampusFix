import { useState } from 'react';
import { CheckCircle2, CircleAlert, Eye, EyeOff, LoaderCircle } from 'lucide-react';

export const primaryButton = 'button button-primary';
export const secondaryButton = 'button button-secondary';
export const panel = 'surface';
export const roleName = { student: 'Student', staff: 'Maintenance staff', admin: 'Administrator' };

export function Field({ label, ...props }) {
  return (
    <label className="grid min-w-0 gap-2 text-sm font-semibold text-navy">
      {label}
      <input className="control" required {...props} />
    </label>
  );
}

export function PasswordField({ label = 'Password', ...props }) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <Field label={label} type={visible ? 'text' : 'password'} {...props} />
      <button type="button" className={secondaryButton + ' min-h-12 px-3'}
        onClick={() => setVisible(!visible)} aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}>
        <Icon size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

export function Notice({ children, error = false, success = false }) {
  const Icon = success ? CheckCircle2 : CircleAlert;
  const tone = error ? 'border-red-200 bg-red-50 text-red-900'
    : success ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-blue-200 bg-blue-50 text-blue-900';
  return (
    <div role={error ? 'alert' : 'status'} className={`flex items-start gap-2.5 rounded-xl border p-3 text-sm font-medium ${tone}`}>
      <Icon size={17} aria-hidden="true" className="mt-0.5 shrink-0" /><span>{children}</span>
    </div>
  );
}

export function LoadingState({ children }) {
  return <div role="status" className="surface flex items-center gap-3 text-sm font-medium text-muted">
    <LoaderCircle size={19} aria-hidden="true" className="animate-spin text-royal" />{children}
  </div>;
}

export function EmptyState({ icon: Icon, title, children }) {
  return <section className="surface grid justify-items-center gap-3 py-10 text-center">
    <span className="grid size-12 place-items-center rounded-xl bg-blue-50 text-royal"><Icon size={23} aria-hidden="true" /></span>
    <h2 className="text-lg font-bold">{title}</h2>
    {children && <p className="max-w-sm text-sm text-muted">{children}</p>}
  </section>;
}

export function AccountAvatar({ name, className = '' }) {
  const initials = name.trim().split(/\s+/u).slice(0, 2).map((word) => [...word][0]).join('').toUpperCase();
  return <span aria-hidden="true" className={`grid size-10 shrink-0 place-items-center rounded-xl bg-blue-100 text-xs font-bold text-blue-900 ${className}`}>{initials}</span>;
}
