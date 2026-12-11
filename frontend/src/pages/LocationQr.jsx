import { useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Link, useParams } from 'react-router-dom';
import { LoadingState, Notice, panel, primaryButton, secondaryButton } from '../components/AccountControls.jsx';
import { useComplaintData } from '../hooks/useComplaintData.js';

function destination(code) {
  try {
    const base = new URL(import.meta.env.VITE_APP_URL || window.location.origin);
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) return null;
    if (base.pathname !== '/' || base.search || base.hash) return null;
    const loopbackHosts = ['localhost', '127.0.0.1', '[::1]'];
    const localPreview = loopbackHosts.includes(window.location.hostname) && loopbackHosts.includes(base.hostname);
    if (import.meta.env.PROD && base.protocol !== 'https:' && !localPreview) return null;
    const url = new URL('/report', base);
    url.searchParams.set('location', code);
    return url.href;
  } catch {
    return null;
  }
}

export default function LocationQr() {
  const { id } = useParams();
  const { data, error, reload } = useComplaintData('/admin/locations');
  const canvas = useRef(null);
  const location = data?.find((item) => item._id === id);
  const url = location?.isActive && destination(location.locationCode);

  function download() {
    const link = document.createElement('a');
    link.download = `CampusFix-${location.locationCode}.png`;
    link.href = canvas.current.toDataURL('image/png');
    link.click();
  }

  return <>
    <div className="flex flex-wrap items-center gap-3">
      <Link to="/admin/locations" className={secondaryButton}>Back to locations</Link>
      {url && <>
        <button type="button" className={primaryButton} onClick={download}>Download PNG</button>
        <button type="button" className={secondaryButton} onClick={() => window.print()}>Print QR code</button>
      </>}
    </div>
    {error ? <><Notice error>{error}</Notice><button type="button" className={secondaryButton} onClick={reload}>Retry</button></>
      : !data ? <LoadingState>Loading location…</LoadingState>
      : !location?.isActive ? <Notice error>QR codes are available only for active locations.</Notice>
      : !url ? <Notice error>Set VITE_APP_URL to a valid website origin. Public QR links require HTTPS.</Notice>
      : <section className={panel + ' campus-qr-print mx-auto w-full max-w-xl text-center'}>
        <p className="text-lg font-extrabold text-royal">CampusFix</p>
        <h1 className="page-heading mt-2 break-words">{location.displayName}</h1>
        <p className="mt-2 break-words text-muted">{location.building} · {location.floor || 'Floor not specified'} · {location.room}</p>
        <p className="mt-1 text-sm font-bold">{location.locationCode}</p>
        <QRCodeCanvas ref={canvas} size={320} marginSize={4} level="M" bgColor="#ffffff" fgColor="#000000" value={url}
          title={`CampusFix QR code for ${location.displayName}`} style={{ width: 'min(100%, 320px)', height: 'auto', margin: '1rem auto' }} />
        <p className="text-lg font-semibold">Scan to report a campus issue.</p>
        <a className="mt-2 inline-block break-all text-sm text-blue-800 underline" href={url}>{url}</a>
      </section>}
  </>;
}
