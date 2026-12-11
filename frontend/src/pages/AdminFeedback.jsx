import { useEffect, useState } from 'react';
import { MessageSquare, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState, LoadingState, Notice, panel, primaryButton, secondaryButton } from '../components/AccountControls.jsx';
import { complaintDate, complaintPath } from '../components/ComplaintControls.jsx';
import RatingStars from '../components/RatingStars.jsx';
import { useComplaintData } from '../hooks/useComplaintData.js';

const ratings = [5, 4, 3, 2, 1];
const defaultFilters = { search: '', rating: '', category: '', page: 1 };

function FeedbackSummary({ stats }) {
  return <section className={panel} aria-labelledby="rating-summary">
    <h2 id="rating-summary" className="text-xl font-bold">Rating summary</h2>
    <dl className="mt-3 grid gap-3 sm:grid-cols-2">
      <div className="rounded-xl bg-blue-50 p-3"><dt>Total submissions</dt><dd className="text-xl font-bold">{stats.total}</dd></div>
      <div className="rounded-xl bg-amber-50 p-3"><dt>Average rating</dt><dd className="text-xl font-bold">
        {stats.average === null ? 'No ratings yet' : `${stats.average.toFixed(2)} / 5`}
      </dd></div>
    </dl>
    <ol className="mt-4 space-y-2">
      {ratings.map((rating) => {
        const count = stats.distribution[rating];
        return <li key={rating} className="flex items-center gap-3 text-sm">
          <span className="w-14 shrink-0">{rating} {rating === 1 ? 'star' : 'stars'}</span>
          <div aria-hidden="true" className="h-2 grow overflow-hidden rounded-full bg-canvas">
            <div className="h-full rounded-full bg-amber-brand" style={{ width: `${stats.total ? count / stats.total * 100 : 0}%` }} />
          </div>
          <span className="min-w-6 text-right font-semibold">{count}</span>
        </li>;
      })}
    </ol>
  </section>;
}

export default function AdminFeedback() {
  const [text, setText] = useState('');
  const [filters, setFilters] = useState(defaultFilters);
  const [lastCategories, setLastCategories] = useState([]);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
  const { data, error, reload } = useComplaintData('/admin/feedback?' + query);
  const categories = data?.categories ?? lastCategories;

  useEffect(() => {
    if (data) setLastCategories(data.categories);
  }, [data]);

  function clear() {
    setText('');
    setFilters(defaultFilters);
  }

  return <>
    <h1 className="page-heading">Feedback and Ratings</h1>
    {data && <FeedbackSummary stats={data.stats} />}
    <form className={panel + ' grid gap-3 sm:grid-cols-2'} aria-label="Filter feedback" onSubmit={(event) => {
      event.preventDefault();
      setFilters({ ...filters, search: text.trim(), page: 1 });
    }}>
      <label className="grid min-w-0 gap-2 text-sm font-semibold sm:col-span-2">Search feedback
        <span className="relative">
          <Search size={18} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-royal" />
          <input className="control pl-10" type="search" maxLength={120} value={text}
            placeholder="Complaint ID or title" onChange={(event) => setText(event.target.value)} />
        </span>
      </label>
      <label className="grid gap-2 text-sm font-semibold">Star rating
        <select className="control" value={filters.rating} onChange={(event) => setFilters({ ...filters, rating: event.target.value, page: 1 })}>
          <option value="">All ratings</option>{ratings.map((value) => <option key={value} value={value}>{value} {value === 1 ? 'star' : 'stars'}</option>)}
        </select>
      </label>
      <label className="grid gap-2 text-sm font-semibold">Complaint category
        <select className="control" value={filters.category} onChange={(event) => setFilters({ ...filters, category: event.target.value, page: 1 })}>
          <option value="">All categories</option>
          {categories.map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button className={primaryButton}>Search</button>
        <button type="button" className={secondaryButton} onClick={clear}>Clear Filters</button>
      </div>
    </form>
    {error ? <><Notice error>{error}</Notice><button type="button" className={secondaryButton} onClick={reload}>Retry</button></>
      : !data ? <LoadingState>Loading feedback…</LoadingState>
      : !data.total ? <EmptyState icon={MessageSquare} title={data.stats.total ? 'No matching feedback.' : 'No feedback submitted yet.'} />
      : <>
        <p role="status" className="text-sm font-semibold text-muted">{data.total} matching {data.total === 1 ? 'submission' : 'submissions'}</p>
        <ul className="grid gap-4 lg:grid-cols-2">
          {data.items.map(({ id, complaint, student, rating, comment, createdAt }) => <li key={id} className={panel + ' min-w-0 space-y-3'}>
            <p className="text-sm font-bold text-blue-800">{complaint?.complaintId}</p>
            <h2 className="break-words text-lg font-bold">{complaint?.title ?? 'Complaint unavailable'}</h2>
            <RatingStars value={rating} />
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="font-semibold">Student</dt><dd className="break-words">{student?.fullName ?? 'Unavailable'}</dd></div>
              <div><dt className="font-semibold">Maintenance staff</dt><dd className="break-words">{complaint?.assignedStaff?.fullName ?? 'Unavailable'}</dd></div>
              <div><dt className="font-semibold">Category</dt><dd className="break-words">{complaint?.category?.name ?? 'Unavailable'}</dd></div>
              <div><dt className="font-semibold">Location</dt><dd className="break-words">{complaint?.location?.displayName ?? 'Unavailable'}</dd></div>
            </dl>
            <p className="break-words whitespace-pre-wrap text-sm text-muted">{comment || 'No comment provided.'}</p>
            <p className="text-xs text-muted"><time dateTime={createdAt}>{complaintDate(createdAt)}</time></p>
            {complaint && <Link className={secondaryButton} to={complaintPath('admin', complaint._id)}>View Complaint</Link>}
          </li>)}
        </ul>
        {data.total > data.limit && <nav aria-label="Feedback pages" className="flex flex-wrap items-center gap-3">
          <button type="button" className={secondaryButton} disabled={filters.page === 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</button>
          <span className="text-sm">Page {filters.page} of {Math.ceil(data.total / data.limit)}</span>
          <button type="button" className={secondaryButton} disabled={filters.page * data.limit >= data.total} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</button>
        </nav>}
      </>}
  </>;
}
