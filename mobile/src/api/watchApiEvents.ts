const MIN_REFRESH_INTERVAL_MS = 5_000;
const MAX_RECONNECT_DELAY_MS = 60_000;

/** The stream carries invalidations; the regular API still supplies the authorized snapshot. */
export function watchApiEvents({ connect, refresh, retryUnauthorized = false }: {
  connect: (signal: AbortSignal) => Promise<Response | null>;
  refresh: () => Promise<void>;
  retryUnauthorized?: boolean;
}): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let refreshInProgress = false;
  let refreshPending = false;
  let nextRefreshAt = 0;
  let reconnectDelay = 1_000;

  function invalidate() {
    refreshPending = true;
    if (signal.aborted || refreshInProgress || refreshTimer) return;
    refreshTimer = setTimeout(async () => {
      refreshTimer = undefined;
      if (signal.aborted) return;
      refreshPending = false;
      refreshInProgress = true;
      nextRefreshAt = Date.now() + MIN_REFRESH_INTERVAL_MS;
      try {
        await refresh();
      } catch {
        // A later invalidation or the caller's fallback poll can retry the read.
      } finally {
        refreshInProgress = false;
        if (refreshPending) invalidate();
      }
    }, Math.max(0, nextRefreshAt - Date.now()));
  }

  async function run() {
    let retryAfter = 0;
    try {
      const response = await connect(signal);
      if (!response) return;
      const streamsEvents = response.ok && response.headers.get('content-type')?.startsWith('text/event-stream');
      if (!streamsEvents || !response.body) {
        await response.body?.cancel();
        if (response.status === 401 && retryUnauthorized) {
          // The normal API read handles token renewal. Reconnect with its next token.
          invalidate();
        } else if ([401, 403, 404, 405].includes(response.status) || response.ok) {
          // Manual refresh remains available on gateways without streaming support.
          invalidate();
          return;
        }
        retryAfter = (Number(response.headers.get('retry-after')) || 0) * 1_000;
      } else {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        try {
          while (!signal.aborted) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer = (buffer + decoder.decode(value, { stream: true })).replaceAll('\r\n', '\n');
            const frames = buffer.split('\n\n');
            buffer = frames.pop() ?? '';
            for (const frame of frames) {
              if (frame === 'data: ready' || frame === 'data: changed') {
                reconnectDelay = 1_000;
                invalidate();
              }
            }
          }
        } finally {
          reader.releaseLock();
        }
      }
    } catch {
      // A reconnect reads a fresh snapshot on the server's ready event.
    }
    if (signal.aborted) return;
    reconnectTimer = setTimeout(() => void run(), Math.max(reconnectDelay, retryAfter));
    reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY_MS);
  }

  void run();
  return () => {
    controller.abort();
    clearTimeout(reconnectTimer);
    clearTimeout(refreshTimer);
  };
}
