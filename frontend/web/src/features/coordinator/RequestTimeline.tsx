import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { Pager } from '../../components/ui/Pager';
import { label, timeLabel } from '../../i18n/labels';

type Event = { id: string; event_type: string; occurred_at: string; reason?: string | null };
type EventPage = { items: Event[]; more: boolean; cursor?: string };

export function RequestTimeline({ requestId, initial }: { requestId: string; initial: EventPage }) {
  const [cursor, setCursor, prev, page] = useCursorNav<string>('');
  const [result, setResult] = useState<{ key: string; data: EventPage } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const key = `${requestId}:${cursor}`;
  const useInitial = !cursor && !initial.more && initial.items.length <= LIST_PAGE_SIZE;
  const data = useInitial ? initial : result?.key === key ? result.data : null;
  const events = data?.items ?? [];

  useEffect(() => { setCursor(''); }, [requestId, setCursor]);
  useEffect(() => {
    if (useInitial) { setLoading(false); setError(''); return; }
    let live = true;
    setLoading(true); setError('');
    const query = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
    if (cursor) query.set('cursor', cursor);
    api<EventPage>('response', `/requests/${encodeURIComponent(requestId)}/events?${query}`)
      .then(value => { if (live) setResult({ key, data: value }); })
      .catch(cause => { if (live) setError(cause instanceof Error ? cause.message : 'Không thể tải lịch sử hồ sơ.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [requestId, cursor, key, useInitial, revision]);

  return <section className="request-timeline" aria-label="Diễn biến SOS">
    {loading && <p role="status">Đang tải lịch sử…</p>}
    {error && <p className="notice error" role="alert">{error} <button type="button" className="button secondary" onClick={() => setRevision(value => value + 1)}>Thử lại</button></p>}
    {!loading && !error && !events.length && <p className="muted">Chưa có sự kiện trong lịch sử.</p>}
    {events.length > 0 && <div className="workspace-table-scroll"><table className="workspace-table detail-record-table">
      <thead><tr><th scope="col">Diễn biến</th><th scope="col">Thời điểm</th><th scope="col">Ghi nhận</th></tr></thead>
      <tbody>{events.map(event => <tr key={event.id}><th scope="row">{label(event.event_type)}</th><td className="workspace-table__time">{timeLabel(event.occurred_at)}</td><td>{event.reason || '—'}</td></tr>)}</tbody>
    </table></div>}
    <Pager page={page} count={events.length} noun="sự kiện" loading={loading} hasNext={Boolean(data?.more && data.cursor)} onPrev={prev} onNext={() => { if (data?.cursor) setCursor(data.cursor); }} />
  </section>;
}
