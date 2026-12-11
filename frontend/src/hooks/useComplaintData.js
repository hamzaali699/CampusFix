import { useEffect, useState } from 'react';
import { api, errorMessage } from '../services/api.js';

export function useComplaintData(path) {
  const [result, setResult] = useState({});
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api.get(path, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setResult({ path, data: data.data });
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ path, error: errorMessage(error) });
    });
    return () => controller.abort();
  }, [path, revision]);

  return {
    ...(result.path === path ? result : {}),
    reload() {
      setResult({});
      setRevision((value) => value + 1);
    },
  };
}
