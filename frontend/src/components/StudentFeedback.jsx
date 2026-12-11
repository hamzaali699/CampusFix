import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { LoadingState, Notice, panel, primaryButton, secondaryButton } from './AccountControls.jsx';
import { complaintDate } from './ComplaintControls.jsx';
import RatingStars from './RatingStars.jsx';
import { useComplaintData } from '../hooks/useComplaintData.js';
import { api, errorMessage } from '../services/api.js';

export default function StudentFeedback({ complaint }) {
  const path = `/complaints/${complaint.id}/feedback`;
  const { hash } = useLocation();
  const { data, error, reload } = useComplaintData(path);
  const [open, setOpen] = useState(hash === '#feedback');
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitted, setSubmitted] = useState(null);
  const [submitError, setSubmitError] = useState('');
  const [busy, setBusy] = useState(false);
  const record = submitted ?? data;

  async function submit(event) {
    event.preventDefault();
    if (!rating || busy) return;
    setBusy(true);
    setSubmitError('');
    try {
      const result = await api.post(path, { rating, comment: comment.trim() });
      setSubmitted(result.data.data);
    } catch (problem) {
      setSubmitError(errorMessage(problem));
      if (problem.response?.status === 409) reload();
    } finally {
      setBusy(false);
    }
  }

  return <section id="feedback" className={panel} aria-labelledby="student-feedback-title">
    <h2 id="student-feedback-title" className="mb-3 text-xl font-bold">Maintenance feedback</h2>
    {submitted && <Notice success>Thank you! Your feedback has been submitted successfully.</Notice>}
    {submitError && <Notice error>{submitError}</Notice>}
    {error ? <div className="space-y-3"><Notice error>{error}</Notice><button type="button" className={secondaryButton} onClick={reload}>Retry</button></div>
      : record === undefined ? <LoadingState>Loading feedback…</LoadingState>
      : record ? <div className="mt-3 space-y-3">
        <p className="w-fit rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-900">Feedback Submitted</p>
        <RatingStars value={record.rating} />
        {record.comment && <p className="break-words whitespace-pre-wrap text-muted">{record.comment}</p>}
        <p className="text-sm text-muted">Submitted <time dateTime={record.createdAt}>{complaintDate(record.createdAt)}</time></p>
      </div>
      : !open ? <button type="button" className={primaryButton} onClick={() => setOpen(true)}>Give Feedback</button>
      : <form className="grid max-w-xl gap-4" onSubmit={submit}>
        <dl className="grid gap-3 rounded-xl border border-line bg-canvas p-3 text-sm sm:grid-cols-2">
          <div><dt className="font-semibold">Complaint</dt><dd className="break-words">{complaint.complaintId} · {complaint.title}</dd></div>
          <div><dt className="font-semibold">Campus location</dt><dd className="break-words">{complaint.location?.displayName ?? 'Unavailable'}</dd></div>
          <div><dt className="font-semibold">Maintenance staff</dt><dd className="break-words">{complaint.assignedStaffName ?? 'Unavailable'}</dd></div>
          <div><dt className="font-semibold">Resolved on</dt><dd>{complaint.resolvedAt ? complaintDate(complaint.resolvedAt) : 'Unavailable'}</dd></div>
        </dl>
        <RatingStars value={rating} onChange={setRating} disabled={busy} />
        <label className="grid gap-2 text-sm font-semibold">
          Feedback comment (optional)
          <textarea className="control py-3" maxLength={500} rows={4} value={comment}
            onChange={(event) => setComment(event.target.value)} disabled={busy} aria-describedby="feedback-character-count" />
        </label>
        <p id="feedback-character-count" className="text-xs text-muted">{comment.length}/500 characters</p>
        <div className="flex flex-wrap gap-2">
          <button className={primaryButton} disabled={!rating || busy}>{busy ? 'Submitting…' : 'Submit Feedback'}</button>
          <button type="button" className={secondaryButton} disabled={busy} onClick={() => {
            setOpen(false); setRating(0); setComment(''); setSubmitError('');
          }}>Cancel</button>
        </div>
      </form>}
  </section>;
}
