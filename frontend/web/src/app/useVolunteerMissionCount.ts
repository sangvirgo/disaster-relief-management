import { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';

export const MISSIONS_UPDATED = 'c48:missions-updated';
type MissionPage = { items: { id: string }[]; more?: boolean; cursor?: string };

export async function hasVolunteerTeam(userId: string): Promise<boolean> {
  const query = new URLSearchParams({ limit: '1', member_user_id: userId });
  const page = await api<{ items: { id: string }[] }>('response', `/teams?${query}`);
  return page.items.length > 0;
}

/** Count pending/active missions for the volunteer's teams without retaining mission payloads. */
export function useVolunteerMissionCount(userId: string | null) {
  const [value, setValue] = useState<{ userId: string; count: number } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let live = true, running = false;
    async function countView(view: 'new' | 'active') {
      let count = 0, cursor = '';
      const seen = new Set<string>();
      do {
        const query = new URLSearchParams({ view, limit: '100', ...(cursor ? { cursor } : {}) });
        const page = await api<MissionPage>('response', `/missions/mine?${query}`);
        if (!live) return 0;
        count += page.items.length;
        cursor = page.more && page.cursor ? page.cursor : '';
        if (cursor && seen.has(cursor)) return count;
        seen.add(cursor);
      } while (cursor);
      return count;
    }
    async function refresh() {
      if (!live || running || document.visibilityState === 'hidden') return;
      running = true;
      try {
        if (!await hasVolunteerTeam(userId!)) {
          if (live) setValue({ userId: userId!, count: 0 });
          return;
        }
        if (!live) return;
        const [offered, active] = await Promise.all([countView('new'), countView('active')]);
        if (live) setValue({ userId: userId!, count: offered + active });
      } catch (cause) {
        if (live && cause instanceof ApiError && cause.status === 403) {
          setValue({ userId: userId!, count: 0 });
        }
        /* Keep the last successful count on transient errors. */
      } finally {
        running = false;
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5_000);
    const update = () => void refresh();
    window.addEventListener('focus', update);
    window.addEventListener(MISSIONS_UPDATED, update);
    document.addEventListener('visibilitychange', update);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
      window.removeEventListener(MISSIONS_UPDATED, update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [userId]);
  return value?.userId === userId ? value.count : 0;
}
