import { Check, Circle, Clock3 } from 'lucide-react';
import { panel } from './AccountControls.jsx';
import { complaintDate } from './ComplaintControls.jsx';

const stages = ['Pending', 'Assigned', 'In Progress', 'Resolved'];

export default function ComplaintTimeline({ status, history }) {
  const current = stages.indexOf(status);
  const lifecycleComplete = status === 'Resolved';
  return <section className={panel} aria-labelledby="complaint-timeline">
    <h2 id="complaint-timeline" className="mb-4 text-xl font-bold">Status history</h2>
    {lifecycleComplete && <p className="mb-4 flex items-center gap-2 text-sm font-semibold text-emerald-800">
      <Check size={18} aria-hidden="true" /> Complaint lifecycle complete
    </p>}
    <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {stages.map((stage, index) => {
        const entry = history.find((item) => item.toStatus === stage);
        const isCurrent = !lifecycleComplete && index === current;
        const isComplete = lifecycleComplete || index < current;
        const Icon = isCurrent ? Clock3 : isComplete ? Check : Circle;
        return <li key={stage} aria-current={isCurrent ? 'step' : undefined}
          className={`min-w-0 rounded-xl border p-3 ${isCurrent ? 'border-blue-300 bg-blue-50' : isComplete ? 'border-teal-200 bg-teal-50' : 'border-line bg-canvas'}`}>
          <div className="flex items-center gap-2 font-semibold">
            <Icon size={18} aria-hidden="true" className={isComplete ? 'text-emerald-700' : isCurrent ? 'text-blue-700' : 'text-slate-500'} />{stage}
          </div>
          <p className="mt-1 text-xs font-medium text-muted">{isCurrent ? 'Current' : isComplete ? 'Completed' : 'Upcoming'}</p>
          {entry?.createdAt && <time className="mt-2 block text-xs text-muted" dateTime={entry.createdAt}>{complaintDate(entry.createdAt)}</time>}
          {entry?.note && <p className="mt-1 break-words text-sm text-muted">{entry.note}</p>}
        </li>;
      })}
    </ol>
  </section>;
}
