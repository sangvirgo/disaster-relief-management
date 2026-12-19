import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { watchTracking } from '../features/citizen/watchTracking';

export const ACCOUNT_CHANGED = 'c48:account-changed';
export function useAccountChanges(reload: React.Dispatch<React.SetStateAction<number>>) {
  useEffect(() => {
    const refresh = () => reload(value => value + 1);
    window.addEventListener(ACCOUNT_CHANGED, refresh);
    return () => window.removeEventListener(ACCOUNT_CHANGED, refresh);
  }, [reload]);
}

export const NOTICES_UPDATED = 'c48:notices-updated';
type NoticePage = { items: { id: string }[]; more: boolean; cursor?: string; unread_count?: number };

/** Count unread pages without keeping notice payloads or downloading a displayed list. */
export function useUnreadNoticeCount(userId: string | null) {
  const [value, setValue] = useState<{ userId: string; count: number } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let live = true, running = false, pending = false;
    async function refresh() {
      if (running) { pending = true; return; }
      if (!live || document.visibilityState === 'hidden') return;
      running = true;
      try {
        let count = 0, cursor = '';
        const seen = new Set<string>();
        do {
          const query = new URLSearchParams({ unread: 'true', limit: '100', ...(cursor ? { cursor } : {}) });
          const page = await api<NoticePage>('response', `/notices?${query}`);
          if (!live) return;
          if (Number.isSafeInteger(page.unread_count) && page.unread_count! >= 0) { count = page.unread_count!; break; }
          count += page.items.length;
          cursor = page.more && page.cursor ? page.cursor : '';
          if (cursor && seen.has(cursor)) return;
          seen.add(cursor);
        } while (cursor);
        if (live) setValue({ userId: userId!, count });
      } catch { /* Keep the last successful count; a temporary error must not announce zero. */ }
      finally { running = false; if (pending && live) { pending = false; void refresh(); } }
    }
    void refresh();
    const stop = watchTracking(refresh, () => window.dispatchEvent(new Event(ACCOUNT_CHANGED)),
      undefined, '/api/v1/response/notices/updates');
    // Reconcile even if a proxy silently drops the stream.
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void refresh();
      window.dispatchEvent(new Event(ACCOUNT_CHANGED));
    }, 30_000);
    const update = () => void refresh();
    window.addEventListener('focus', update);
    window.addEventListener(NOTICES_UPDATED, update);
    document.addEventListener('visibilitychange', update);
    return () => {
      live = false;
      stop();
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
      window.removeEventListener(NOTICES_UPDATED, update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [userId]);
  return value?.userId === userId ? value.count : 0;
}
