import { useEffect, useState } from 'react';
import { api } from '../api/client';

export const NOTICES_UPDATED = 'c48:notices-updated';
type NoticePage = { items: { id: string }[]; more: boolean; cursor?: string; unread_count?: number };

/** Count unread pages without keeping notice payloads or downloading a displayed list. */
export function useUnreadNoticeCount(userId: string | null) {
  const [value, setValue] = useState<{ userId: string; count: number } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let live = true, running = false;
    async function refresh() {
      if (!live || running || document.visibilityState === 'hidden') return;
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
      finally { running = false; }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5_000);
    const update = () => void refresh();
    window.addEventListener('focus', update);
    window.addEventListener(NOTICES_UPDATED, update);
    document.addEventListener('visibilitychange', update);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener('focus', update); window.removeEventListener(NOTICES_UPDATED, update); document.removeEventListener('visibilitychange', update); };
  }, [userId]);
  return value?.userId === userId ? value.count : 0;
}
