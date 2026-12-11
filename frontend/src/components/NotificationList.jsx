import { Bell } from 'lucide-react';
import { Link } from 'react-router-dom';
import { complaintPath } from './ComplaintControls.jsx';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function NotificationList({ items, onRead, pending }) {
  return <ul className="divide-y divide-line">
    {items.map((item) => (
      <li key={item._id} className="flex flex-wrap gap-3 py-4 first:pt-0 last:pb-0">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-800"><Bell size={18} aria-hidden="true" /></span>
        <div className="min-w-0 flex-[1_1_12rem] [overflow-wrap:anywhere]">
          <h3 className="font-bold">{item.title}</h3>
          <p className="mt-1 text-sm text-muted">{item.message}</p>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
            <time dateTime={item.createdAt}>{dateTime.format(new Date(item.createdAt))}</time>
            <span className={`rounded-full px-2 py-1 font-semibold ${item.isRead ? 'bg-slate-100 text-slate-700' : 'bg-teal-100 text-teal-900'}`}>
              {item.isRead ? 'Read' : 'Unread'}
            </span>
            {item.complaint && <Link className="font-semibold text-blue-800 hover:underline"
              to={complaintPath('student', item.complaint)}>View complaint</Link>}
          </p>
        </div>
        {onRead && !item.isRead && <button type="button" className="button button-secondary self-start"
          aria-label={`Mark as read: ${item.title}`} disabled={pending} onClick={() => onRead(item._id)}>Mark as read</button>}
      </li>
    ))}
  </ul>;
}
