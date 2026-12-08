import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { SUPPLY_UPDATED } from '../features/supply/liveSupply';
import { markSupplyInboxSeen, readSupplyInboxSeen, SUPPLY_INBOX_SEEN, unreadSupplyInbox } from './supplyInboxSeen';

/** Retain only IDs for the badge; both visible queues keep their own pagination. */
export function useSupplyInbox(userId: string | null) {
  const [snapshot, setSnapshot] = useState<{ userId: string; ids: string[]; returns: number } | null>(null);
  const [, update] = useState(0);
  useEffect(() => {
    if (!userId) return;
    let live = true, running = false;
    async function collect(path: string, kind: string) {
      const ids = new Set<string>(), cursors = new Set<string>();
      let cursor = '';
      do {
        const params = new URLSearchParams({ limit: '100', ...(kind === 'request' ? { status: 'READY' } : {}), ...(cursor ? { cursor } : {}) });
        const page = await api<{ items: { id: string }[]; more?: boolean; cursor?: string }>('logistics', `${path}?${params}`);
        if (!live) throw new Error('Disposed');
        page.items.forEach(item => ids.add(`${kind}:${item.id}`));
        if (!page.more) break;
        if (!page.cursor || cursors.has(page.cursor)) throw new Error('Incomplete pagination');
        cursor = page.cursor;
        cursors.add(cursor);
      } while (cursor);
      return [...ids];
    }
    async function refresh() {
      if (!live || running || document.visibilityState === 'hidden') return;
      running = true;
      try {
        const [requests, returns] = await Promise.all([
          collect('/supply-requests/queue', 'request'), collect('/supply-requests/returns/queue', 'return'),
        ]);
        if (live) setSnapshot({ userId: userId!, ids: [...requests, ...returns], returns: returns.length });
      } catch { /* Preserve the last complete snapshot during a temporary failure. */ }
      finally { running = false; }
    }
    const refreshData = () => void refresh();
    const refreshSeen = () => update(value => value + 1);
    const onStorage = (event: StorageEvent) => {
      if (event.key === SUPPLY_UPDATED) refreshData();
      if (!event.key || event.key.startsWith(SUPPLY_INBOX_SEEN)) refreshSeen();
    };
    refreshData();
    const timer = window.setInterval(refreshData, 30_000);
    window.addEventListener('focus', refreshData);
    window.addEventListener(SUPPLY_UPDATED, refreshData);
    window.addEventListener(SUPPLY_INBOX_SEEN, refreshSeen);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', refreshData);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshData);
      window.removeEventListener(SUPPLY_UPDATED, refreshData);
      window.removeEventListener(SUPPLY_INBOX_SEEN, refreshSeen);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', refreshData);
    };
  }, [userId]);
  const current = snapshot?.userId === userId ? snapshot : null;
  return {
    count: unreadSupplyInbox(current?.ids ?? [], readSupplyInboxSeen(userId ?? '')),
    pendingReturns: current?.returns ?? 0,
    markRead: () => { if (userId && current) markSupplyInboxSeen(userId, current.ids); },
  };
}
