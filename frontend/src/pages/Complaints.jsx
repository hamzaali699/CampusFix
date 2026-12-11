import { useEffect, useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { EmptyState, LoadingState, Notice, panel, primaryButton, secondaryButton } from '../components/AccountControls.jsx';
import { ComplaintDeleteDialog, ComplaintPhoto, ComplaintStatus, complaintDate, complaintPath } from '../components/ComplaintControls.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useComplaintData } from '../hooks/useComplaintData.js';
import ComplaintAssignment from '../components/ComplaintAssignment.jsx';
import ComplaintTimeline from '../components/ComplaintTimeline.jsx';
import ComplaintTracking from '../components/ComplaintTracking.jsx';
import ComplaintFilters from '../components/ComplaintFilters.jsx';
import StudentFeedback from '../components/StudentFeedback.jsx';

const emptyFilters = { category: '', status: '', building: '', room: '' };
const emptyMetadata = { categories: [], locations: [] };

export function ComplaintsPage() {
  const { role } = useAuth().user;
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [filters, setFilters] = useState(emptyFilters);
  const [metadata, setMetadata] = useState(emptyMetadata);
  const [deleting, setDeleting] = useState(null);
  const [message, setMessage] = useState('');
  const trimmedSearch = search.trim();
  const waiting = trimmedSearch !== appliedSearch;
  const query = new URLSearchParams({ page, includeFilters: '1' });
  for (const [key, value] of Object.entries({ ...filters, search: appliedSearch })) {
    if (value) query.set(key, value);
  }
  const { data, error, reload } = useComplaintData(waiting ? null : `/complaints?${query}`);
  const isFiltered = Boolean(appliedSearch || Object.values(filters).some(Boolean));

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      setAppliedSearch(trimmedSearch);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [trimmedSearch, waiting]);

  useEffect(() => {
    if (data?.filters) setMetadata(data.filters);
  }, [data]);

  function clearFilters() {
    setSearch('');
    setAppliedSearch('');
    setFilters(emptyFilters);
    setPage(1);
  }

  function deleted() {
    setDeleting(null);
    setMessage('Complaint deleted.');
    if (data?.items.length === 1 && page > 1) setPage(page - 1);
    else reload();
  }

  return <>
    <div className="surface flex flex-wrap items-center justify-between gap-3">
      <h1 className="page-heading">{role === 'admin' ? 'All complaints' : role === 'staff' ? 'Assigned complaints' : 'My complaints'}</h1>
      {role === 'student' && <Link className={primaryButton} to="/report">Report an issue</Link>}
    </div>
    <ComplaintFilters search={search} onSearch={setSearch} values={filters} onClear={clearFilters}
      metadata={data?.filters ?? metadata} role={role} onChange={(changes) => {
        setFilters((current) => ({ ...current, ...changes }));
        setPage(1);
      }} />
    {message && <Notice success>{message}</Notice>}
    <p role="status" className="text-sm font-semibold text-muted">
      {data && `${data.total} matching ${data.total === 1 ? 'complaint' : 'complaints'}`}
    </p>
    {error ? <><Notice error>{error}</Notice><button type="button" className={secondaryButton} onClick={reload}>Retry</button></>
      : !data ? <LoadingState>Loading complaints…</LoadingState>
      : !data.items.length ? <>
        <EmptyState icon={ClipboardList} title={isFiltered ? 'No matching complaints found.' : 'No complaints to display.'}>
          {isFiltered ? 'Try changing your search or clearing the filters.' : null}
        </EmptyState>
        {isFiltered && <button type="button" className={secondaryButton} onClick={clearFilters}>Clear Filters</button>}
      </>
      : <>
        <ul className="grid gap-4 md:grid-cols-2">
          {data.items.map((complaint) => <li key={complaint.id} className={panel}>
            <div className="flex flex-wrap justify-between gap-2">
              <p className="text-sm font-semibold text-blue-800">{complaint.complaintId}</p><ComplaintStatus status={complaint.status} />
            </div>
            <h2 className="mt-3 break-words text-xl font-bold">{complaint.title}</h2>
            <p className="mt-2 break-words text-sm text-muted">{complaint.category?.name} · {complaint.location?.displayName}</p>
            {complaint.student && <p className="mt-1 break-words text-sm text-muted">Reported by {complaint.student.fullName}</p>}
            <p className="mt-1 text-xs text-muted">{role === 'staff' && complaint.assignedAt
              ? `Assigned ${complaintDate(complaint.assignedAt)}` : complaintDate(complaint.createdAt)}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link className={secondaryButton} to={complaintPath(role, complaint.id)}>View details</Link>
              {role === 'student' && complaint.status === 'Resolved' && (
                complaint.feedbackSubmitted
                  ? <span className="button bg-emerald-50 text-emerald-900">Feedback Submitted</span>
                  : <Link className={primaryButton} to={complaintPath(role, complaint.id) + '#feedback'}>Give Feedback</Link>
              )}
              {role !== 'staff' && complaint.status === 'Pending' && <>
                <Link className={secondaryButton} to={complaintPath(role, complaint.id) + '/edit'}>Edit</Link>
                <button type="button" className="button text-red-800 hover:bg-red-50" onClick={() => setDeleting(complaint)}>Delete</button>
              </>}
            </div>
          </li>)}
        </ul>
        {data.total > data.limit && <nav aria-label="Complaint pages" className="flex flex-wrap items-center gap-3">
          <button type="button" className={secondaryButton} disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="text-sm">Page {page} of {Math.ceil(data.total / data.limit)}</span>
          <button type="button" className={secondaryButton} disabled={page * data.limit >= data.total} onClick={() => setPage(page + 1)}>Next</button>
        </nav>}
      </>}
    {deleting && <ComplaintDeleteDialog complaint={deleting} onCancel={() => setDeleting(null)} onDeleted={deleted} />}
  </>;
}

export function ComplaintDetailsPage() {
  const { id } = useParams();
  const { role } = useAuth().user;
  const location = useLocation();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const [updatedMessage, setUpdatedMessage] = useState('');
  const { data, error, reload } = useComplaintData(`/complaints/${id}`);

  function changed(message) {
    setUpdatedMessage(message);
    reload();
  }

  return <>
    <Link className={secondaryButton} to={complaintPath(role)}>Back to complaints</Link>
    {error ? <><Notice error>{error}</Notice><button type="button" className={secondaryButton} onClick={reload}>Retry</button></>
      : !data ? <LoadingState>Loading complaint…</LoadingState>
      : <>
        {location.state?.message && <Notice success>{location.state.message}</Notice>}
        {updatedMessage && <Notice success>{updatedMessage}</Notice>}
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-semibold text-blue-800">{data.complaintId}</p><ComplaintStatus status={data.status} />
          </div>
          <h1 className="page-heading my-4 break-words">{data.title}</h1>
          <p className="break-words whitespace-pre-wrap text-muted">{data.description}</p>
          <dl className="my-6 grid gap-4 border-t border-line pt-5 text-sm sm:grid-cols-2">
            <div><dt className="font-semibold">Category</dt><dd>{data.category?.name}</dd></div>
            <div><dt className="font-semibold">Campus location</dt><dd>{data.location?.displayName}</dd></div>
            <div><dt className="font-semibold">Submitted</dt><dd>{complaintDate(data.createdAt)}</dd></div>
            <div><dt className="font-semibold">Last updated</dt><dd>{complaintDate(data.updatedAt)}</dd></div>
            {data.assignedAt && <div><dt className="font-semibold">Assigned on</dt><dd>{complaintDate(data.assignedAt)}</dd></div>}
            {data.resolvedAt && <div><dt className="font-semibold">Resolved on</dt><dd>{complaintDate(data.resolvedAt)}</dd></div>}
            {data.assignedStaffName && <div><dt className="font-semibold">Assigned maintenance staff</dt><dd className="break-words">{data.assignedStaffName}</dd></div>}
            {data.student && <div className="min-w-0 [overflow-wrap:anywhere]"><dt className="font-semibold">Reporting student</dt>
              <dd>{data.student.fullName} · {data.student.studentId}<br />{data.student.email}</dd></div>}
          </dl>
          {role !== 'staff' && data.status === 'Pending' && <div className="flex flex-wrap gap-2">
            <Link className={secondaryButton} to={complaintPath(role, id) + '/edit'}>Edit complaint</Link>
            <button type="button" className="button text-red-800 hover:bg-red-50" onClick={() => setDeleting(true)}>Delete complaint</button>
          </div>}
        </section>
        <ComplaintTimeline status={data.status} history={data.statusHistory ?? []} />
        {role === 'student' && data.status === 'Resolved' && <StudentFeedback key={id} complaint={data} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <section className={panel}>
            <h2 className="mb-3 font-bold">Before repair — Original complaint photograph</h2>
            {data.hasImage ? <ComplaintPhoto id={id} /> : <p className="text-sm text-muted">No original photograph attached.</p>}
          </section>
          <section className={panel}>
            <h2 className="mb-3 font-bold">After repair — Maintenance completion photograph</h2>
            {data.hasRepairImage ? <ComplaintPhoto id={id} kind="repair" /> : <p className="text-sm text-muted">No repair photograph attached.</p>}
          </section>
        </div>
        {role === 'staff' && ['Assigned', 'In Progress'].includes(data.status) && <ComplaintTracking complaint={data} onChanged={changed} />}
        {role === 'admin' && data.status === 'Pending' && <ComplaintAssignment key={id} complaint={data}
          onAssigned={() => changed('Complaint assigned.')} />}
        {deleting && <ComplaintDeleteDialog complaint={data} onCancel={() => setDeleting(false)} onDeleted={() => navigate(complaintPath(role))} />}
      </>}
  </>;
}
