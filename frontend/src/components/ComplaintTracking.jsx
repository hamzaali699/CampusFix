import { useEffect, useRef, useState } from 'react';
import { Wrench } from 'lucide-react';
import { api, errorMessage } from '../services/api.js';
import { preparePhoto } from '../services/photoUpload.js';
import { Notice, panel, primaryButton, secondaryButton } from './AccountControls.jsx';

export default function ComplaintTracking({ complaint, onChanged }) {
  const [selected, setSelected] = useState(null);
  const [preview, setPreview] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const dialog = useRef(null);
  const preparingPhoto = useRef(false);
  const starting = complaint.status === 'Assigned';
  const action = starting ? 'Start maintenance work' : 'Mark as resolved';

  useEffect(() => {
    if (confirming) dialog.current.showModal();
  }, [confirming]);

  useEffect(() => {
    if (!selected) { setPreview(''); return; }
    const url = URL.createObjectURL(selected);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [selected]);

  async function choosePhoto(event) {
    if (preparingPhoto.current) return;
    const input = event.currentTarget;
    const file = input.files[0];
    setError('');
    setSelected(null);
    if (!file) return;
    preparingPhoto.current = true;
    setBusy('prepare');
    try {
      setSelected(await preparePhoto(file));
    } catch (problem) {
      input.value = '';
      setError(problem.message);
    } finally {
      preparingPhoto.current = false;
      setBusy('');
    }
  }

  async function savePhoto(event) {
    event.preventDefault();
    if (!selected || busy || preparingPhoto.current) return;
    setBusy('photo');
    setError('');
    try {
      const values = new FormData();
      values.append('image', selected);
      await api.post(`/complaints/${complaint.id}/repair-image`, values);
      onChanged('Repair photograph saved.');
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy('');
    }
  }

  async function changeStatus() {
    if (busy) return;
    setBusy('status');
    setError('');
    try {
      await api.patch(`/complaints/${complaint.id}/status`, { status: starting ? 'In Progress' : 'Resolved' });
      onChanged(starting ? 'Maintenance work started.' : 'Complaint resolved.');
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy('');
    }
  }

  return <section className={panel}>
    <h2 className="mb-4 flex items-center gap-2 text-xl font-bold"><Wrench size={21} aria-hidden="true" className="text-teal-800" /> Maintenance actions</h2>
    {!confirming && error && <Notice error>{error}</Notice>}
    {!starting && <form className="mb-5 grid max-w-lg gap-3 border-b border-line pb-5" onSubmit={savePhoto}>
      <label className="grid gap-2 text-sm font-semibold">
        {complaint.hasRepairImage ? 'Replace after-repair photograph (optional)' : 'After-repair photograph (optional)'}
        <input className="control py-3" type="file" accept=".jpg,.jpeg,.png,.webp" disabled={Boolean(busy)} onChange={choosePhoto} />
        <span className="text-sm font-normal text-muted">JPEG, PNG or WebP, up to 5 MB.</span>
      </label>
      {preview && <img className="max-h-60 rounded-xl object-contain" src={preview} alt="Selected repair photograph preview" />}
      <button className={secondaryButton + ' justify-self-start'} disabled={!selected || Boolean(busy)}>
        {busy === 'prepare' ? 'Preparing photograph…' : busy === 'photo' ? 'Uploading…' : 'Save repair photograph'}
      </button>
    </form>}
    <button type="button" className={primaryButton} disabled={Boolean(busy)} onClick={() => { setError(''); setConfirming(true); }}>{action}</button>
    {confirming && <dialog ref={dialog} className="surface m-auto w-[min(27rem,calc(100%-2rem))] backdrop:bg-navy/60"
      aria-labelledby="confirm-tracking" onCancel={(event) => { event.preventDefault(); if (!busy) setConfirming(false); }}>
      <h3 id="confirm-tracking" className="text-xl font-bold">{action}?</h3>
      <p className="my-4 text-sm text-muted">{starting ? 'This will move the complaint to In Progress.'
        : selected ? 'The selected photograph has not been saved. Cancel to save it first, or resolve with the currently saved photographs.'
          : 'This will record the resolution date and close the complaint.'}</p>
      {error && <Notice error>{error}</Notice>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button autoFocus type="button" className={secondaryButton} disabled={Boolean(busy)} onClick={() => setConfirming(false)}>Cancel</button>
        <button type="button" className={primaryButton} disabled={Boolean(busy)} onClick={changeStatus}>{busy ? 'Saving…' : 'Confirm'}</button>
      </div>
    </dialog>}
  </section>;
}
