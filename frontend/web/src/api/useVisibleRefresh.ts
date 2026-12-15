import { useEffect, useRef } from 'react';

// Refresh a visible record without replacing the user's draft or starting overlapping reads.
export function useVisibleRefresh<T>(
  scope: string | null,
  read: () => Promise<T>,
  apply: (result: T) => void,
  failed?: () => void,
  interval = 12000,
) {
  const callbacks = useRef({ read, apply, failed });
  useEffect(() => { callbacks.current = { read, apply, failed }; });
  useEffect(() => {
    if (!scope) return;
    let live = true;
    let pending = false;
    const update = async () => {
      if (document.hidden || !navigator.onLine || pending) return;
      pending = true;
      try {
        const value = await callbacks.current.read();
        if (live) callbacks.current.apply(value);
      } catch {
        if (live) callbacks.current.failed?.();
      } finally {
        pending = false;
      }
    };
    const timer = window.setInterval(update, interval);
    window.addEventListener('focus', update);
    window.addEventListener('online', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
      window.removeEventListener('online', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [scope, interval]);
}
