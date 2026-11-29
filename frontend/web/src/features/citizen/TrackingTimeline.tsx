import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { Pager } from '../../components/ui/Pager';
import { label, timeLabel } from '../../i18n/labels';

type Entry = { id?: string; event_type: string; public_text_code?: string | null; occurred_at: string };
type Page = { items: Entry[]; more: boolean; cursor?: string | null };

/** Split the tracking response's bounded first window, then page older server events without accumulating rows. */
export function TrackingTimeline({ requestId, code, initial, olderCursor }: {
  requestId: string; code: string; initial: Entry[]; olderCursor?: string | null;
}) {
  const [cursor, setCursor, prev, page] = useCursorNav<string>('');
  const [remote, setRemote] = useState<{ key: string; data: Page } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const isRemote = cursor.startsWith('remote:');
  const offset = !cursor ? 0 : Number(cursor.slice(6));
  const sorted = [...initial].sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at));
  const loaded = remote?.key === cursor ? remote.data : null;
  const shown = isRemote ? loaded?.items ?? [] : sorted.slice(offset, offset + LIST_PAGE_SIZE);
  const next = isRemote ? loaded?.more && loaded.cursor ? `remote:${loaded.cursor}` : ''
    : offset + LIST_PAGE_SIZE < sorted.length ? `local:${offset + LIST_PAGE_SIZE}` : olderCursor ? `remote:${olderCursor}` : '';
  useEffect(() => { setCursor(''); setRemote(null); }, [requestId, code, initial, setCursor]);
  useEffect(() => {
    if (!isRemote) { setLoading(false); setError(''); return; }
    let live = true;
    setLoading(true); setError('');
    api<Page>('response', `/requests/${encodeURIComponent(requestId)}/events?limit=${LIST_PAGE_SIZE}&cursor=${encodeURIComponent(cursor.slice(7))}`, { headers: { 'X-Tracking-Code': code } })
      .then(data => { if (live) setRemote({ key: cursor, data }); })
      .catch(cause => { if (live) setError(cause instanceof Error ? cause.message : 'Không tải được lịch sử SOS.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [cursor, isRemote, requestId, code, revision]);
  return <div className="tracking-timeline">
    {error && <p className="notice error" role="alert">{error} <button type="button" className="button secondary" onClick={() => setRevision(value => value + 1)}>Thử lại</button></p>}
    {loading && <p role="status">Đang tải lịch sử…</p>}
    {!loading && !error && !shown.length && <p className="muted">Chưa có cập nhật xử lý.</p>}
    {shown.length > 0 && <div className="tracking-timeline__scroll"><table>
      <thead><tr><th scope="col">Diễn biến</th><th scope="col">Thời điểm</th></tr></thead>
      <tbody>{shown.map((entry, index) => <tr key={entry.id || `${entry.occurred_at}:${index}`}>
        <td>{label(entry.public_text_code || entry.event_type)}</td><td><time dateTime={entry.occurred_at}>{timeLabel(entry.occurred_at)}</time></td>
      </tr>)}</tbody>
    </table></div>}
    <Pager page={page} count={shown.length} noun="mốc xử lý" loading={loading} hasNext={Boolean(next)} onPrev={prev} onNext={() => { if (next) setCursor(next); }} />
  </div>;
}
