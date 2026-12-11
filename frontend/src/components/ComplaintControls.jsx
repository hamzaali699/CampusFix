import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../services/api.js';
import { Notice, secondaryButton } from './AccountControls.jsx';

const tones = {
  Pending: 'bg-amber-100 text-amber-950',
  Assigned: 'bg-blue-100 text-blue-900',
  'In Progress': 'bg-violet-100 text-violet-900',
  Resolved: 'bg-emerald-100 text-emerald-900',
};

export function ComplaintStatus({ status }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${tones[status]}`}>{status}</span>;
}

export function complaintPath(role, id) {
  return `/${role}/complaints${id ? `/${id}` : ''}`;
}

export function complaintDate(value) {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function RecentComplaints({ items, role }) {
  if (!items.length) return <p className="text-sm text-muted">No complaints yet.</p>;
  return <ul className="divide-y divide-line">
    {items.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
      <div className="min-w-0">
        <Link className="font-semibold text-blue-800 break-words hover:underline" to={complaintPath(role, item.id)}>{item.title}</Link>
        <p className="mt-1 text-xs text-muted">{item.complaintId} · {complaintDate(
          role === 'admin' ? item.updatedAt : role === 'staff' ? item.assignedAt ?? item.createdAt : item.createdAt
        )}</p>
      </div>
      <ComplaintStatus status={item.status} />
    </li>)}
  </ul>;
}

export function ComplaintPhoto({ id, kind = 'complaint' }) {
  const [result, setResult] = useState({});
  useEffect(() => {
    const controller = new AbortController();
    let url;
    api.get(`/complaints/${id}/images/${kind}`, { responseType: 'blob', signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) {
        url = URL.createObjectURL(data);
        setResult({ id, url });
      }
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ id, error: true });
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, kind]);

  if (result.id !== id) return <p role="status">Loading photograph…</p>;
  if (result.error) return <Notice error>Could not load the photograph.</Notice>;
  return <img className="max-h-96 rounded-xl object-contain" src={result.url}
    alt={kind === 'repair' ? 'Maintenance completion photograph' : 'Photograph of the reported issue'} />;
}

export function ComplaintDeleteDialog({ complaint, onCancel, onDeleted }) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    dialog.current.showModal();
  }, []);

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await api.delete(`/complaints/${complaint.id}`);
      onDeleted();
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="delete-complaint-title"
    className="surface m-auto w-[min(27rem,calc(100%-2rem))] backdrop:bg-navy/60"
    onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}>
    <h2 id="delete-complaint-title" className="text-xl font-bold">Delete complaint?</h2>
    <p className="my-4 break-words text-sm text-muted">Delete {complaint.complaintId} and its photograph? This action is permanent.</p>
    {error && <Notice error>{error}</Notice>}
    <div className="mt-4 flex flex-wrap justify-end gap-2">
      <button type="button" className={secondaryButton} disabled={busy} onClick={onCancel} autoFocus>Cancel</button>
      <button type="button" disabled={busy} className="button bg-red-700 text-white hover:bg-red-800" onClick={remove}>
        {busy ? 'Deleting…' : 'Delete complaint'}
      </button>
    </div>
  </dialog>;
}
