/** Fetch-based SSE keeps the tracking capability in the header and out of URLs. */
export function watchTracking<T>(
  read: () => Promise<T>,
  apply: (result: T) => void,
  trackingCode?: string,
  streamPath = '/api/v1/response/requests/track/updates',
) {
  let active = true;
  let connection: AbortController | undefined;
  let retry: number | undefined;
  let backoff = 1000;
  let reading = false;
  let changed = false;
  let streamUnavailable = false;

  // A commit during a snapshot read must lead to another read, never a stale final view.
  async function refresh() {
    changed = true;
    if (reading) return;
    reading = true;
    try {
      while (active && changed) {
        changed = false;
        const result = await read();
        if (active) {
          apply(result);
          backoff = 1000;
        }
      }
    } catch {
      // Reconnect to reconcile a missed change after a failed snapshot.
      if (active) connection?.abort();
    } finally {
      reading = false;
    }
  }

  async function connect() {
    if (!active || connection || document.hidden || !navigator.onLine) return;
    if (streamUnavailable) {
      await refresh();
      return;
    }
    window.clearTimeout(retry);
    const controller = new AbortController();
    connection = controller;
    try {
      const response = await fetch(streamPath, {
        headers: {
          Accept: 'text/event-stream',
          ...(trackingCode ? { 'X-Tracking-Code': trackingCode } : {}),
        },
        credentials: 'include',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (response.status === 401 && !trackingCode) {
        // Use the normal authenticated API client to renew an expired session.
        await refresh();
        return;
      }
      if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
        // Older ingress versions have no stream. Refresh only on returning to the view.
        streamUnavailable = response.status === 403 || response.status === 404 || response.ok;
        return;
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      while (active && !controller.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const frames = buffer.replaceAll('\r\n', '\n').split('\n\n');
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          if (frame === 'data: ready' || frame === 'data: changed') {
            void refresh();
          }
        }
      }
    } catch {
      // A closed stream is retried below unless the view was hidden or unmounted.
    } finally {
      if (connection === controller) {
        connection = undefined;
        if (active && !streamUnavailable && !document.hidden && navigator.onLine) {
          retry = window.setTimeout(connect, backoff);
          backoff = Math.min(backoff * 2, 30_000);
        }
      }
    }
  }

  function disconnect() {
    window.clearTimeout(retry);
    connection?.abort();
    connection = undefined;
  }
  function visibilityChanged() {
    if (document.hidden) disconnect();
    else void connect();
  }
  function focus() {
    if (streamUnavailable && !reading && !document.hidden && navigator.onLine) void refresh();
  }
  void connect();
  document.addEventListener('visibilitychange', visibilityChanged);
  window.addEventListener('focus', focus);
  window.addEventListener('online', connect);
  window.addEventListener('offline', disconnect);
  return () => {
    active = false;
    disconnect();
    document.removeEventListener('visibilitychange', visibilityChanged);
    window.removeEventListener('focus', focus);
    window.removeEventListener('online', connect);
    window.removeEventListener('offline', disconnect);
  };
}
