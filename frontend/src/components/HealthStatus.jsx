import { useEffect, useState } from 'react';
import { api } from '../services/api.js';
import { secondaryButton } from './AccountControls.jsx';

export default function HealthStatus() {
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState('checking');

  useEffect(() => {
    const controller = new AbortController();
    api.get('/health', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setStatus(data.data?.database === 'connected' ? 'connected' : 'unavailable');
    }).catch(() => {
      if (!controller.signal.aborted) setStatus('unavailable');
    });
    return () => controller.abort();
  }, [attempt]);

  const messages = {
    checking: 'Checking the API and database…',
    connected: 'The API and MongoDB are connected.',
    unavailable: 'The API or database is unavailable.',
  };

  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span aria-hidden="true" className={`size-2.5 rounded-full ${status === 'connected' ? 'bg-emerald-600' : 'bg-amber-500'}`} />
      <p role="status">{messages[status]}</p>
      {status === 'unavailable' && (
        <button className={secondaryButton} type="button" onClick={() => { setStatus('checking'); setAttempt(attempt + 1); }}>
          Retry connection
        </button>
      )}
    </div>
  );
}
