import { useEffect, useState } from 'react';
import { api, errorMessage } from '../services/api.js';

export function useNotifications(path, revision = 0, poll = false) {
  const [result, setResult] = useState({});

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    let timer;

    async function load() {
      try {
        const { data } = await api.get(path, { signal: controller.signal });
        if (!controller.signal.aborted) setResult({ path, data: data.data });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ path, error: errorMessage(error) });
      } finally {
        // Schedule after completion so interval requests never overlap.
        if (poll && !controller.signal.aborted) timer = setTimeout(load, 30000);
      }
    }

    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [path, poll, revision]);

  return result.path === path ? result : {};
}
