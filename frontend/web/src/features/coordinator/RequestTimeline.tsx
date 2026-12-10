import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { Pager } from '../../components/ui/Pager';
import { label, timeLabel } from '../../i18n/labels';
import { supplementChanges } from './supplementChanges';

type MissionContext = {
  team_name: string;
  mission_kind?: string | null;
  to_status?: string | null;
  reason?: string | null;
  outcome_note?: string | null;
  recorded_basis?: string | null;
  reported_by?: string | null;
};

type Event = {
  id: string;
  event_type: string;
  occurred_at: string;
  reason?: string | null;
  payload?: Record<string, unknown> | null;
  mission_context?: MissionContext;
};
type EventPage = { items: Event[]; more: boolean; cursor?: string };
type MissionLookupItem = { id: string; team_name: string };

const missionStatusEventType: Record<string, string> = {
  ACCEPTED: 'MISSION_ACCEPTED',
  DECLINED: 'MISSION_DECLINED',
  EN_ROUTE: 'MISSION_EN_ROUTE',
  ON_SCENE: 'MISSION_ON_SCENE',
  COMPLETED: 'MISSION_COMPLETED',
  FAILED: 'MISSION_FAILED',
  CANCELLED: 'MISSION_CANCELLED',
};

const recordedBasisLabel: Record<string, string> = {
  RADIO: 'Bộ đàm',
  PHONE: 'Điện thoại',
  IN_PERSON: 'Trao đổi trực tiếp',
  OTHER: 'Cách khác',
};

function formatTimelineEventTitle(event: Event, missionTeamById: Map<string, string>): string {
  const ctx = event.mission_context;
  const missionId = typeof event.payload?.mission_id === 'string' ? event.payload.mission_id : '';
  const teamName = ctx?.team_name || (missionId ? missionTeamById.get(missionId) : undefined);
  if (event.event_type === 'MISSION_PROGRESS_UPDATED') {
    const mappedType = ctx?.to_status ? missionStatusEventType[ctx.to_status] : undefined;
    const actionLabel = mappedType ? label(mappedType) : (ctx?.to_status ? label(ctx.to_status) : label(event.event_type));
    return teamName ? `${teamName} · ${actionLabel}` : actionLabel;
  }
  if ((event.event_type === 'MISSION_OFFERED' || event.event_type === 'MISSION_FAILURE_REVIEW') && teamName) {
    return `${label(event.event_type)} (${teamName})`;
  }
  return label(event.event_type);
}

function formatTimelineEventNote(event: Event): string {
  const ctx = event.mission_context;
  const offer = event.event_type === 'MISSION_OFFERED' || event.event_type === 'MISSION_ASSIGNED';
  const parts = [offer ? undefined : event.reason, offer ? undefined : ctx?.reason, ctx?.outcome_note]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter((value, index, list) => Boolean(value) && list.indexOf(value) === index);
  if (ctx?.recorded_basis) {
    const basis = recordedBasisLabel[ctx.recorded_basis] ?? 'Cách khác';
    parts.push(`Ghi nhận thay · ${basis}${ctx.reported_by ? ` · người báo: ${ctx.reported_by}` : ''}`);
  }
  return parts.length > 0 ? parts.join(' · ') : '—';
}

function eventCategory(eventType: string): { key: 'sos' | 'mission' | 'coordination'; label: string } {
  if (eventType.startsWith('MISSION_')) return { key: 'mission', label: 'Nhiệm vụ' };
  if (eventType.startsWith('COORDINATION_')) return { key: 'coordination', label: 'Điều phối' };
  return { key: 'sos', label: 'SOS' };
}

export function RequestTimeline({ requestId, initial, missions = [] }: { requestId: string; initial: EventPage; missions?: MissionLookupItem[] }) {
  const missionTeamById = new Map(missions.map((mission) => [mission.id, mission.team_name]));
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
    {events.length > 0 && <div className="workspace-table-scroll request-timeline__scroll"><ResponsiveTable compact={[0, 1]} className="workspace-table detail-record-table request-timeline__table">
      <thead><tr><th scope="col">Diễn biến</th><th scope="col">Thời điểm</th><th scope="col">Ghi nhận</th></tr></thead>
      <tbody>{events.map(event => {
        const kind = eventCategory(event.event_type);
        const note = formatTimelineEventNote(event);
        const changes = event.event_type === 'REPORTER_SUPPLEMENT' ? supplementChanges(event.payload) : [];
        return <tr key={event.id} className={'request-timeline__row request-timeline__row--' + kind.key}>
          <th scope="row"><div className="request-timeline__event">
            <span className="request-timeline__kind">{kind.label}</span>
            <strong>{formatTimelineEventTitle(event, missionTeamById)}</strong>
          </div></th>
          <td className="workspace-table__time"><time dateTime={event.occurred_at}>{timeLabel(event.occurred_at)}</time></td>
          <td className={note === '—' && !changes.length ? 'request-timeline__note request-timeline__note--empty' : 'request-timeline__note'}>
            {changes.length ? <dl className="fact-list">{changes.map(change => <div key={change.field}>
              <dt>{change.label}</dt>
              <dd>{change.previous !== undefined && <div><strong>Trước:</strong> {change.previous}</div>}
                <div><strong>Người báo gửi:</strong> {change.current}</div></dd>
            </div>)}</dl> : note}
          </td>
        </tr>;
      })}</tbody>
    </ResponsiveTable></div>}
    <Pager page={page} count={events.length} noun="sự kiện" loading={loading} hasNext={Boolean(data?.more && data.cursor)} onPrev={prev} onNext={() => { if (data?.cursor) setCursor(data.cursor); }} />
  </section>;
}
