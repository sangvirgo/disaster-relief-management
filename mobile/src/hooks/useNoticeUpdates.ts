import { useEffect } from 'react';
import { AppState } from 'react-native';
import { fetch } from 'expo/fetch';
import { API_BASE_URL, getNativeStreamToken } from '../api/client';
import { watchApiEvents } from '../api/watchApiEvents';
import { useAuthStore } from '../store/authStore';
import { invalidateNotices, refreshUnreadCount } from '../store/noticeCount';

export function useNoticeUpdates(userId: string | undefined) {
  useEffect(() => {
    if (!userId) return;
    let disconnect: (() => void) | undefined;
    const activeAccount = () => {
      const auth = useAuthStore.getState();
      return auth.isAuthenticated && auth.user?.id === userId && AppState.currentState === 'active';
    };
    const refresh = async () => {
      if (!activeAccount()) return;
      await refreshUnreadCount(userId);
    };
    const sync = (state: typeof AppState.currentState) => {
      if (state !== 'active') {
        disconnect?.();
        disconnect = undefined;
        return;
      }
      if (disconnect) return;
      void refresh();
      disconnect = watchApiEvents({
        connect: async (signal) => {
          if (signal.aborted || !activeAccount()) return null;
          const token = await getNativeStreamToken();
          if (!token || signal.aborted || !activeAccount()) return null;
          return fetch(`${API_BASE_URL}/response/notices/updates`, {
            headers: { Accept: 'text/event-stream', Authorization: `Bearer ${token}` },
            credentials: 'omit',
            signal,
          });
        },
        refresh: async () => {
          if (!activeAccount()) return;
          invalidateNotices(userId);
          await refresh();
        },
        retryUnauthorized: true,
      });
    };
    sync(AppState.currentState);
    const subscription = AppState.addEventListener('change', sync);
    const fallback = setInterval(() => { void refresh(); }, 30_000);
    return () => {
      disconnect?.();
      subscription.remove();
      clearInterval(fallback);
    };
  }, [userId]);
}
