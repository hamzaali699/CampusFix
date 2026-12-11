import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Field, LoadingState, Notice, panel, primaryButton, secondaryButton } from '../components/AccountControls.jsx';
import { ComplaintPhoto, complaintPath } from '../components/ComplaintControls.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useComplaintData } from '../hooks/useComplaintData.js';
import { api, errorMessage } from '../services/api.js';
import { preparePhoto } from '../services/photoUpload.js';

function CatalogField({ label, name, options, current, display }) {
  return <label className="grid gap-2 text-sm font-semibold text-navy">
    {label}
    <select className="control" name={name} required defaultValue={current?._id ?? ''}>
      <option value="" disabled>Select {label.toLowerCase()}</option>
      {current && !options.some((option) => option._id === current._id) &&
        <option value={current._id}>{display(current)} (current)</option>}
      {options.map((option) => <option key={option._id} value={option._id}>{display(option)}</option>)}
    </select>
  </label>;
}

function ReportFields({ complaint, categories, locations, role, scannedLocation }) {
  const navigate = useNavigate();
  const [preview, setPreview] = useState('');
  const [selected, setSelected] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const [imageError, setImageError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const preparingPhoto = useRef(false);
  const photoInput = useRef(null);
  const cancel = complaint ? complaintPath(role, complaint.id) : complaintPath(role);

  useEffect(() => {
    if (!selected) { setPreview(''); return; }
    const url = URL.createObjectURL(selected);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [selected]);

  async function chooseImage(event) {
    if (preparingPhoto.current) return;
    const input = event.currentTarget;
    setImageError('');
    setSelected(null);
    const file = input.files[0];
    if (!file) return;
    preparingPhoto.current = true;
    setPreparing(true);
    try {
      setSelected(await preparePhoto(file));
    } catch (problem) {
      setImageError(problem.message);
      input.value = '';
    } finally {
      preparingPhoto.current = false;
      setPreparing(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (sending.current || preparingPhoto.current || imageError) return;
    setError('');
    const values = new FormData(event.currentTarget);
    for (const key of ['title', 'description']) {
      const value = values.get(key).trim();
      if (!value) {
        setError('Enter a title and a description.');
        return;
      }
      values.set(key, value);
    }
    if (selected) values.set('image', selected);
    else values.delete('image');
    sending.current = true;
    setBusy(true);
    try {
      const result = complaint ? await api.patch(`/complaints/${complaint.id}`, values)
        : await api.post('/complaints', values);
      const { id, complaintId } = result.data.data;
      navigate(complaintPath(role, id), { replace: true, state: {
        message: complaint ? 'Complaint updated.' : `Complaint submitted. Your complaint ID is ${complaintId}.`,
      } });
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return <form className={panel + ' grid gap-5'} onSubmit={submit}>
    <Field label="Complaint title" name="title" maxLength={120} defaultValue={complaint?.title} />
    <div className="grid gap-4 sm:grid-cols-2">
      <CatalogField label="Category" name="category" options={categories} current={complaint?.category} display={(item) => item.name} />
      <CatalogField label="Campus location" name="location" options={locations} current={complaint?.location ?? scannedLocation} display={(item) => item.displayName} />
    </div>
    <label className="grid gap-2 text-sm font-semibold text-navy">Description
      <textarea className="control py-3" rows={5} name="description" required maxLength={2000} defaultValue={complaint?.description} />
    </label>
    {complaint && <section aria-labelledby="current-complaint-photo" className="space-y-3 rounded-xl border border-line bg-canvas p-4">
      <h2 id="current-complaint-photo" className="font-bold text-navy">Current photograph</h2>
      {complaint.hasImage ? <ComplaintPhoto id={complaint.id} />
        : <p className="text-sm text-muted">This complaint has no photograph attached.</p>}
    </section>}
    <label className="grid gap-2 text-sm font-semibold text-navy">
      {complaint?.hasImage ? 'Replace photograph (optional)' : 'Photograph (optional)'}
      <input ref={photoInput} className="control py-3" type="file" accept=".jpg,.jpeg,.png,.webp" name="image" disabled={preparing || busy} onChange={chooseImage} />
      {complaint?.hasImage && <span className="text-sm font-normal text-muted">Your existing photograph will be retained unless you select a new one.</span>}
      <span className="text-xs font-normal text-muted">JPEG, PNG or WebP, up to 5 MB.</span>
    </label>
    {imageError && <Notice error>{imageError} Choose another file or clear the selection.</Notice>}
    {(preview || imageError) && <button type="button" className={secondaryButton + ' justify-self-start'} onClick={() => {
      photoInput.current.value = '';
      setSelected(null);
      setImageError('');
    }}>Clear selection</button>}
    {preview && <section className="space-y-2">
      <h2 className="font-bold text-navy">{complaint?.hasImage ? 'Replacement preview' : 'Photograph preview'}</h2>
      <img className="max-h-64 rounded-xl object-contain" src={preview} alt="Selected photograph preview" />
    </section>}
    {error && <Notice error>{error}</Notice>}
    <div className="flex flex-wrap gap-3">
      <button className={primaryButton} disabled={busy || preparing || Boolean(imageError)}>{preparing ? 'Preparing photograph…' : busy ? 'Saving…' : complaint ? 'Save changes' : 'Submit complaint'}</button>
      {!busy && <Link className={secondaryButton} to={cancel}>Cancel</Link>}
    </div>
  </form>;
}

export default function ComplaintForm({ editing = false }) {
  const { role } = useAuth().user;
  const { id } = useParams();
  const [query] = useSearchParams();
  const codes = editing ? [] : query.getAll('location');
  const validCode = codes.length === 1 && /^[A-Z0-9][A-Z0-9_-]{0,39}$/i.test(codes[0]);
  const qr = useComplaintData(validCode ? `/locations/code/${encodeURIComponent(codes[0])}` : null);
  const complaint = useComplaintData(editing ? `/complaints/${id}` : null);
  const categories = useComplaintData('/categories');
  const locations = useComplaintData('/locations');
  const error = complaint.error || categories.error || locations.error;
  return <>
    <h1 className="page-heading">{editing ? 'Edit complaint' : 'Report an issue'}</h1>
    {codes.length > 0 && !validCode && <Notice error>The QR location code is malformed. Choose a location manually.</Notice>}
    {qr.error && <Notice error>{qr.error} Choose a location manually.</Notice>}
    {qr.data && <Notice success>Location selected from QR code: {qr.data.displayName}. You can change it below.</Notice>}
    {error ? <><Notice error>{error}</Notice><button type="button" className={secondaryButton} onClick={() => {
      if (complaint.error) complaint.reload();
      if (categories.error) categories.reload();
      if (locations.error) locations.reload();
    }}>Retry</button></>
      : !categories.data || !locations.data || (editing && !complaint.data) || (validCode && !qr.data && !qr.error) ? <LoadingState>Loading complaint form…</LoadingState>
      : editing && complaint.data.status !== 'Pending' ? <Notice error>Only Pending complaints can be edited.</Notice>
      : !editing && (!categories.data.length || !locations.data.length) ? <Notice>Reporting requires an active category and campus location. Contact your administrator.</Notice>
      : <ReportFields key={id || codes.join('|') || 'new'} complaint={complaint.data} categories={categories.data}
        locations={locations.data} role={role} scannedLocation={qr.data} />}
  </>;
}
