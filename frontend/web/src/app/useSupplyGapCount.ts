import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { readSeenSupplyGaps, SUPPLY_GAPS_SEEN } from './supplyGapSeen';

export function useSeenSupplyGaps(userId: string) {
  const [, update] = useState(0);
  useEffect(() => {
    const refresh = () => update(value => value + 1);
    window.addEventListener(SUPPLY_GAPS_SEEN, refresh);
    window.addEventListener('storage', refresh);
    return () => { window.removeEventListener(SUPPLY_GAPS_SEEN, refresh); window.removeEventListener('storage', refresh); };
  }, []);
  return readSeenSupplyGaps(userId);
}

/** Aggregate unseen proposals without retaining their payloads; the displayed table keeps its own pagination. */
export function useSupplyGapCount(userId: string | null) {
  const [value, setValue] = useState<{ userId: string; ids: string[] } | null>(null);
  const seen = useSeenSupplyGaps(userId || '');
  useEffect(() => {
    if (!userId) return;
    let live = true, running = false;
    async function refresh() {
      if (!live || running || document.visibilityState === 'hidden') return;
      running = true;
      try {
        let cursor = '';
        const ids: string[] = [], cursors = new Set<string>();
        do {
          const params = new URLSearchParams({ status: 'OPEN', limit: '100', ...(cursor ? { cursor } : {}) });
          const page = await api<{ items: { id: string }[]; more?: boolean; cursor?: string }>('logistics', `/supply-gaps?${params}`);
          if (!live) return;
          ids.push(...page.items.map(item => item.id));
          if (!page.more) break;
          if (!page.cursor || cursors.has(page.cursor)) return;
          cursor = page.cursor;
          cursors.add(cursor);
        } while (cursor);
        if (live) setValue({ userId: userId!, ids });
      } catch { /* Keep the last successful aggregate during a temporary failure. */ }
      finally { running = false; }
    }
    void refresh();
    const update = () => void refresh();
    const timer = window.setInterval(update, 30_000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update); };
  }, [userId]);
  return value?.userId === userId ? value.ids.filter(id => !seen.has(id)).length : 0;
}
