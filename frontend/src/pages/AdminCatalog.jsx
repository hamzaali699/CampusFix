import { useEffect, useRef, useState } from 'react';
import { MapPin, Tags } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState, Field, LoadingState, Notice, panel, primaryButton, secondaryButton } from '../components/AccountControls.jsx';
import { useComplaintData } from '../hooks/useComplaintData.js';
import { api, errorMessage } from '../services/api.js';

function CatalogForm({ item, location, path, onDone, onCancel }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    const values = Object.fromEntries(new FormData(event.currentTarget));
    values.isActive = values.isActive === 'true';
    try {
      if (item) await api.patch(path + '/' + item._id, values);
      else await api.post(path, values);
      onDone(item ? 'Changes saved.' : 'Catalog entry added.');
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={save} className={panel + ' grid gap-4'}>
    <h2 className="text-xl font-bold">{item ? 'Edit' : 'Add'} {location ? 'campus location' : 'complaint category'}</h2>
    {location ? <>
      {item ? <p className="text-sm text-muted">Location code: <strong>{item.locationCode}</strong></p>
        : <Field label="Location code" name="locationCode" maxLength={40} pattern="[A-Za-z0-9](?:[A-Za-z0-9_]|-){0,39}"
          title="Use letters, numbers, hyphens or underscores." />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Building" name="building" maxLength={100} defaultValue={item?.building} />
        <Field label="Floor" name="floor" maxLength={40} defaultValue={item ? item.floor || 'Not specified' : ''} />
        <Field label="Room or area" name="room" maxLength={100} defaultValue={item?.room} />
        <Field label="Display name" name="displayName" maxLength={160} defaultValue={item?.displayName} />
      </div>
    </> : <>
      <Field label="Category name" name="name" maxLength={100} defaultValue={item?.name} />
      <label className="grid gap-2 text-sm font-semibold">Description (optional)
        <textarea className="control py-3" name="description" rows={3} maxLength={300} defaultValue={item?.description} />
      </label>
    </>}
    <label className="grid gap-2 text-sm font-semibold">Status
      <select className="control" name="isActive" defaultValue={String(item?.isActive ?? true)}>
        <option value="true">Active</option><option value="false">Inactive</option>
      </select>
    </label>
    {error && <Notice error>{error}</Notice>}
    <div className="flex flex-wrap gap-2">
      <button className={primaryButton} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      <button className={secondaryButton} type="button" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}

function CatalogDelete({ item, path, onCancel, onDone }) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { dialog.current.showModal(); }, []);

  async function remove() {
    setBusy(true);
    try {
      await api.delete(path + '/' + item._id);
      onDone('Catalog entry deleted.');
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="catalog-delete-title" className="surface m-auto w-[min(27rem,calc(100%-2rem))] backdrop:bg-navy/60"
    onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}>
    <h2 className="text-xl font-bold" id="catalog-delete-title">Delete catalog entry?</h2>
    <p className="my-4 break-words text-sm text-muted">Delete {item.displayName ?? item.name}? This action is permanent.</p>
    {error && <Notice error>{error}</Notice>}
    <div className="mt-4 flex flex-wrap justify-end gap-2">
      <button type="button" autoFocus className={secondaryButton} disabled={busy} onClick={onCancel}>Cancel</button>
      <button type="button" className="button bg-red-700 text-white hover:bg-red-800" disabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Confirm delete'}</button>
    </div>
  </dialog>;
}

export default function AdminCatalog({ location = false }) {
  const path = location ? '/locations' : '/categories';
  const { data, error, reload } = useComplaintData('/admin' + path);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [message, setMessage] = useState('');
  const Icon = location ? MapPin : Tags;
  function done(text) {
    setEditing(null);
    setDeleting(null);
    setMessage(text);
    reload();
  }

  return <>
    <div className="surface flex flex-wrap items-center justify-between gap-3">
      <h1 className="page-heading">{location ? 'Campus locations' : 'Complaint categories'}</h1>
      {!editing && <button className={primaryButton} type="button" onClick={() => { setMessage(''); setEditing('new'); }}>
        {location ? 'Add location' : 'Add category'}
      </button>}
    </div>
    {message && <Notice success>{message}</Notice>}
    {editing && <CatalogForm key={editing._id ?? 'new'} item={editing === 'new' ? null : editing} location={location} path={path}
      onDone={done} onCancel={() => setEditing(null)} />}
    {error ? <><Notice error>{error}</Notice><button className={secondaryButton} type="button" onClick={reload}>Retry</button></>
      : !data ? <LoadingState>Loading catalog…</LoadingState>
        : !data.length ? <EmptyState icon={Icon} title={location ? 'No campus locations yet.' : 'No complaint categories yet.'} />
          : <ul className="grid gap-4 md:grid-cols-2">
            {data.map((item) => <li key={item._id} className={panel + ' min-w-0'}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="min-w-0 break-words text-lg font-bold">{item.displayName ?? item.name}</h2>
                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${item.isActive ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-100 text-amber-950'}`}>
                  {item.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>
              <p className="mt-2 break-words text-sm text-muted">{location
                ? `${item.locationCode} · ${item.building} · ${item.floor || 'Floor not specified'} · ${item.room}`
                : item.description}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {location && item.isActive && <Link to={`/admin/locations/${item._id}/qr`} className={primaryButton}>View QR code</Link>}
                <button className={secondaryButton} type="button" onClick={() => { setMessage(''); setEditing(item); }}>Edit</button>
                <button className="button text-red-800 hover:bg-red-50" type="button" onClick={() => setDeleting(item)}>Delete</button>
              </div>
            </li>)}
          </ul>}
    {deleting && <CatalogDelete item={deleting} path={path} onCancel={() => setDeleting(null)} onDone={done} />}
  </>;
}
