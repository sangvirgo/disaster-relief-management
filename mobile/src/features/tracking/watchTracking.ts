import { fetch } from 'expo/fetch';
import { API_BASE_URL } from '../../api/client';
import { watchApiEvents } from '../../api/watchApiEvents';

export function watchTracking(trackingCode: string, refresh: () => Promise<void>): () => void {
  return watchApiEvents({
    connect: (signal) => fetch(`${API_BASE_URL}/response/requests/track/updates`, {
      headers: { Accept: 'text/event-stream', 'X-Tracking-Code': trackingCode },
      credentials: 'omit',
      signal,
    }),
    refresh,
  });
}
