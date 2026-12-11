import { useState } from 'react';
import { Bell } from 'lucide-react';
import { Link, useOutletContext } from 'react-router-dom';
import { EmptyState, LoadingState, Notice, panel, secondaryButton } from '../components/AccountControls.jsx';
import NotificationList from '../components/NotificationList.jsx';
import { useNotifications } from '../hooks/useNotifications.js';
import { api, errorMessage } from '../services/api.js';

export function RecentNotifications() {
  const [revision, setRevision] = useState(0);
  const { data, error } = useNotifications('/notifications?limit=5', revision, true);

  return <section className={panel}>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-xl font-bold"><Bell size={20} aria-hidden="true" className="text-teal-800" /> Recent notifications</h2>
      <Link className={secondaryButton} to="/student/notifications">View history</Link>
    </div>
    {error ? <div className="space-y-3"><Notice error>{error}</Notice>
      <button className={secondaryButton} type="button" onClick={() => setRevision(revision + 1)}>Retry</button></div>
      : !data ? <LoadingState>Loading recent notifications…</LoadingState>
      : data.items.length ? <NotificationList items={data.items} />
      : <p className="text-sm text-muted">You have no notifications yet.</p>}
  </section>;
}

export default function StudentNotifications() {
  const { notificationRevision, refreshNotifications } = useOutletContext();
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const { data, error } = useNotifications(`/notifications?page=${page}`, notificationRevision, true);

  async function markRead(id) {
    setBusy(true);
    setActionError('');
    try {
      await api.patch(id ? `/notifications/${id}/read` : '/notifications/read-all');
      refreshNotifications();
    } catch (problem) {
      setActionError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <div className="surface flex flex-wrap items-center justify-between gap-3">
      <h1 className="page-heading">Notifications</h1>
      {data?.total > 0 && <button type="button" className={secondaryButton} disabled={busy} onClick={() => markRead()}>
        Mark all as read
      </button>}
    </div>
    {actionError && <Notice error>{actionError}</Notice>}
    {error ? <div className="space-y-3"><Notice error>{error}</Notice>
      <button type="button" className={secondaryButton} onClick={refreshNotifications}>Retry</button></div>
      : !data ? <LoadingState>Loading notifications…</LoadingState>
      : !data.total ? <EmptyState icon={Bell} title="You have no notifications yet." />
      : <section className={panel} aria-label="Notification history">
        <NotificationList items={data.items} pending={busy} onRead={markRead} />
        {data.total > data.limit && <nav aria-label="Notification pages" className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <button type="button" className={secondaryButton} disabled={page === 1 || busy} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="text-sm">Page {page} of {Math.ceil(data.total / data.limit)}</span>
          <button type="button" className={secondaryButton} disabled={page * data.limit >= data.total || busy} onClick={() => setPage(page + 1)}>Next</button>
        </nav>}
      </section>}
  </>;
}
