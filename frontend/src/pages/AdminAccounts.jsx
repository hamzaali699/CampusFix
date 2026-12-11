import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, GraduationCap, Pencil, UserPlus, Wrench } from 'lucide-react';
import { AccountAvatar, EmptyState, Field, LoadingState, Notice, panel, PasswordField, primaryButton, secondaryButton } from '../components/AccountControls.jsx';
import { api, errorMessage } from '../services/api.js';
import { useComplaintData } from '../hooks/useComplaintData.js';

function AccountForm({ staff, user, onSaved, onCancel }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const idField = staff ? 'staffId' : 'studentId';
  const endpoint = staff ? '/admin/staff' : '/admin/students';
  const categories = useComplaintData(staff ? '/categories' : null);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if ('specialization' in values) values.specialization = values.specialization || null;
      if (user) {
        values.isActive = values.isActive === 'true';
        if (values.email === user.email) delete values.email;
        await api.patch(`${endpoint}/${user.id}`, values);
      } else {
        await api.post(endpoint, values);
      }
      onSaved(user ? 'Account updated.' : 'Maintenance staff account created.');
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return <form className={`${panel} grid gap-4`} onSubmit={submit}>
    <h2 className="text-xl font-semibold">{user ? 'Edit account' : 'Create staff account'}</h2>
    {error && <Notice error>{error}</Notice>}
    <Field label="Full name" name="fullName" maxLength={100} defaultValue={user?.fullName} />
    <Field label="Email address" name="email" type="email" maxLength={254} defaultValue={user?.email} />
    <Field label={staff ? 'Staff ID' : 'Student ID'} name={idField} maxLength={40} defaultValue={user?.[idField]} />
    {staff && (categories.error ? <div className="space-y-2">
      <Notice error>{categories.error}</Notice>
      <button type="button" className={secondaryButton} onClick={categories.reload}>Retry specializations</button>
    </div> : !categories.data ? <p role="status" className="text-sm text-muted">Loading specializations…</p>
      : <label className="grid gap-1.5 text-sm font-semibold">
        Specialization
        <select className="control" name="specialization" defaultValue={user?.specialization ?? ''}>
          <option value="">No specialization</option>
          {user?.specialization && !categories.data.some((category) => category._id === user.specialization) &&
            <option value={user.specialization}>{user.specializationName || 'Unavailable category'} (current)</option>}
          {categories.data.map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}
        </select>
      </label>)}
    {user ? <label className="grid gap-1.5 text-sm font-semibold">
      Account status
      <select name="isActive" defaultValue={String(user.isActive)} className="control">
        <option value="true">Active</option><option value="false">Inactive</option>
      </select>
    </label> : <>
      <PasswordField label="Initial password" name="password" minLength={12} autoComplete="new-password" />
      <p className="text-sm text-slate-600">Use at least 12 characters and share the password privately with the staff member.</p>
    </>}
    <div className="flex flex-wrap gap-3">
      <button type="submit" className={primaryButton} disabled={busy}>{busy ? 'Saving…' : 'Save account'}</button>
      <button type="button" className={secondaryButton} onClick={onCancel} disabled={busy}>Cancel</button>
    </div>
  </form>;
}

export default function AdminAccounts({ staff = false }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({});
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState('');
  const endpoint = staff ? '/admin/staff' : '/admin/students';

  useEffect(() => {
    const controller = new AbortController();
    api.get(endpoint, { params: { page }, signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setResult({ accounts: data.data });
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ error: errorMessage(error) });
    });
    return () => controller.abort();
  }, [attempt, endpoint, page]);

  function reload() {
    setResult({});
    setAttempt((value) => value + 1);
  }

  function changePage(value) {
    setResult({});
    setPage(value);
  }

  const { accounts, error } = result;
  const DirectoryIcon = staff ? Wrench : GraduationCap;
  return <>
    <div className="surface flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${staff ? 'bg-teal-100 text-teal-900' : 'bg-blue-100 text-blue-900'}`}><DirectoryIcon size={21} aria-hidden="true" /></span>
        <div className="min-w-0"><h1 className="page-heading">{staff ? 'Maintenance staff' : 'Students'}</h1>
          {accounts && <p className="mt-1 text-sm text-muted">{accounts.total} {accounts.total === 1 ? 'account' : 'accounts'}</p>}</div>
      </div>
      {staff && !editing && <button type="button" className={primaryButton} onClick={() => { setMessage(''); setEditing('create'); }}><UserPlus size={17} aria-hidden="true" />Create staff account</button>}
    </div>
    {message && <Notice success>{message}</Notice>}
    {editing && <AccountForm key={editing.id || editing} staff={staff} user={editing === 'create' ? undefined : editing}
      onCancel={() => setEditing(null)} onSaved={(notice) => { setEditing(null); setMessage(notice); reload(); }} />}
    {error ? <div className="space-y-3"><Notice error>{error}</Notice><button type="button" className={secondaryButton} onClick={reload}>Retry</button></div>
      : !accounts ? <LoadingState>Loading accounts…</LoadingState>
      : !accounts.total ? <EmptyState icon={DirectoryIcon} title={staff ? 'No maintenance staff accounts yet.' : 'No students have registered yet.'} />
      : <section aria-label="Accounts" className="overflow-hidden rounded-2xl border border-line bg-white shadow-panel">
        <table role="table" className="block w-full text-left text-sm md:table md:table-fixed">
          <caption className="sr-only">{staff ? 'Maintenance staff accounts' : 'Student accounts'}</caption>
          <thead role="rowgroup" className="bg-slate-100 text-muted max-md:sr-only">
            <tr role="row">
              <th role="columnheader" scope="col" className="w-[43%] px-5 py-3">Account</th>
              <th role="columnheader" scope="col" className="w-[23%] px-3 py-3">{staff ? 'Staff ID' : 'Student ID'}</th>
              <th role="columnheader" scope="col" className="w-[17%] px-3 py-3">Status</th>
              <th role="columnheader" scope="col" className="px-3 py-3">Actions</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="block divide-y divide-line md:table-row-group">
            {accounts.users.map((user) => <tr role="row" key={user.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 p-4 md:table-row md:p-0">
              <td role="cell" className="col-span-2 min-w-0 md:px-5 md:py-4">
                <div className="flex min-w-0 items-center gap-3">
                  <AccountAvatar name={user.fullName} />
                  <div className="min-w-0 break-words"><p className="font-bold">{user.fullName}</p><p className="text-muted [overflow-wrap:anywhere]">{user.email}</p>
                    {staff && <p className="mt-1 text-xs font-semibold text-teal-800">{user.specializationName || 'No specialization'}</p>}
                  </div>
                </div>
              </td>
              <td role="cell" className="min-w-0 text-muted [overflow-wrap:anywhere] md:px-3 md:py-4"><span className="font-semibold md:hidden">{staff ? 'Staff ID' : 'Student ID'} · </span>{staff ? user.staffId : user.studentId}</td>
              <td role="cell" className="md:px-3 md:py-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${user.isActive ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-100 text-amber-950'}`}>{user.isActive ? 'Active' : 'Inactive'}</span></td>
              <td role="cell" className="col-span-2 md:px-3 md:py-4"><button type="button" className={secondaryButton + ' px-2.5'} onClick={() => { setMessage(''); setEditing(user); }}>
                <Pencil size={15} aria-hidden="true" />Edit<span className="sr-only"> {user.fullName}</span>
              </button></td>
            </tr>)}
          </tbody>
        </table>
        {accounts.total > accounts.limit && <nav aria-label="Account pages" className="flex flex-wrap items-center gap-3 border-t border-line p-4">
          <button type="button" className={secondaryButton} disabled={page === 1} onClick={() => changePage(page - 1)}><ChevronLeft size={16} aria-hidden="true" />Previous</button>
          <span className="text-sm">Page {page} of {Math.ceil(accounts.total / accounts.limit)}</span>
          <button type="button" className={secondaryButton} disabled={page * accounts.limit >= accounts.total} onClick={() => changePage(page + 1)}>Next<ChevronRight size={16} aria-hidden="true" /></button>
        </nav>}
      </section>}
  </>;
}
