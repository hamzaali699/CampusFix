import { useEffect, useRef, useState } from 'react';
import { UserRoundCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { LoadingState, Notice, panel, primaryButton, secondaryButton } from './AccountControls.jsx';
import { useComplaintData } from '../hooks/useComplaintData.js';
import { api, errorMessage } from '../services/api.js';

function AssignmentDialog({ complaint, staff, onCancel, onAssigned }) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { dialog.current.showModal(); }, []);

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await api.patch(`/complaints/${complaint.id}/assign`, { staffId: staff.id });
      onAssigned();
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return <dialog className="surface m-auto w-[min(27rem,calc(100%-2rem))] backdrop:bg-navy/60"
    ref={dialog} aria-labelledby="confirm-assignment-title" onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}>
    <h2 id="confirm-assignment-title" className="text-xl font-bold">Confirm assignment</h2>
    <p className="my-4 break-words text-sm text-muted">Assign {complaint.complaintId} to {staff.fullName}?</p>
    {error && <Notice error>{error}</Notice>}
    <div className="mt-4 flex flex-wrap justify-end gap-2">
      <button type="button" className={secondaryButton} onClick={onCancel} disabled={busy} autoFocus>Cancel</button>
      <button type="button" className={primaryButton} onClick={confirm} disabled={busy}>{busy ? 'Assigning…' : 'Confirm assignment'}</button>
    </div>
  </dialog>;
}

export default function ComplaintAssignment({ complaint, onAssigned }) {
  const { data, error, reload } = useComplaintData(`/complaints/${complaint.id}/eligible-staff`);
  const [staffId, setStaffId] = useState('');
  const [selected, setSelected] = useState(null);
  const eligibleStaff = data?.categoryActive ? data.items : [];
  const candidate = eligibleStaff.find((staff) => staff.id === staffId);
  const category = complaint.category?.name ? `the ${complaint.category.name} category` : 'this complaint category';

  return <section className={panel}>
    <h2 className="mb-4 flex items-center gap-2 text-xl font-bold"><UserRoundCheck size={21} className="text-teal-800" aria-hidden="true" /> Assign complaint</h2>
    {error ? <div className="space-y-3"><Notice error>{error}</Notice><button type="button" className={secondaryButton} onClick={reload}>Retry</button></div>
      : !data ? <LoadingState>Loading eligible staff…</LoadingState>
      : <form className="grid max-w-lg gap-4" onSubmit={(event) => {
        event.preventDefault();
        if (candidate) setSelected(candidate);
      }}>
        {eligibleStaff.length ? <label className="grid gap-2 text-sm font-semibold">Eligible maintenance staff
          <select className="control" value={candidate?.id ?? ''} onChange={(event) => setStaffId(event.target.value)} required>
            <option value="" disabled>Choose a staff member</option>
            {eligibleStaff.map((staff) => <option key={staff.id} value={staff.id}>{staff.fullName} · {staff.staffId} · {staff.specialization}</option>)}
          </select>
        </label> : <div className="space-y-3">
          <Notice>{data.categoryActive
            ? `No eligible maintenance staff is available for ${category}. Add or activate a staff member with the required specialization before assigning this complaint.`
            : `Activate ${category} before assigning this complaint.`}</Notice>
          <Link className={secondaryButton} to="/admin/staff">Manage Maintenance Staff</Link>
        </div>}
        <button type="submit" className={primaryButton + ' justify-self-start'} disabled={!candidate}>Assign complaint</button>
      </form>}
    {selected && <AssignmentDialog complaint={complaint} staff={selected} onCancel={() => setSelected(null)} onAssigned={onAssigned} />}
  </section>;
}
