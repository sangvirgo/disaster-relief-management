import { create } from 'zustand';
import { ResponseApi } from '../api/responseApi';
import { useAuthStore } from './authStore';

type NoticeCount = { userId?: string; count: number };
const useCount = create<NoticeCount>(() => ({ count: 0 }));
let generation = 0;

export function useUnreadCount(userId?: string) {
  return useCount(state => userId && state.userId === userId ? state.count : 0);
}

export function updateUnreadCount(userId: string | undefined, value: number | ((count: number) => number)) {
  if (!userId || useAuthStore.getState().user?.id !== userId) return;
  generation++;
  useCount.setState(state => ({
    userId,
    count: typeof value === 'number' ? value : value(state.userId === userId ? state.count : 0),
  }));
}

export async function refreshUnreadCount(userId: string) {
  const request = ++generation;
  try {
    const { unread_count } = await ResponseApi.getNotices(true, 1);
    if (request === generation && typeof unread_count === 'number') {
      updateUnreadCount(userId, unread_count);
    }
  } catch {
    // Keep the last known count while offline.
  }
}
