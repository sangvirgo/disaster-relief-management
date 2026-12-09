import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { useEffect, useRef, useState } from 'react';
import { api, newCommandKey } from '../../api/client';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { Pager } from '../../components/ui/Pager';
import { DetailSurface } from '../../components/DetailSurface';
import { missionCode } from './missionCode';
import { StatusBadge } from '../../components/StatusBadge';
import { Badge } from '../../components/ui/Badge';
import { PriorityBadge } from '../../components/PriorityBadge';
import { Dropdown } from '../../components/ui/Dropdown';
import { toast } from '../../components/toast';
import { RequestEvidencePanel } from './RequestEvidencePanel';
import { verifyAndPrioritize } from './verificationPriority';
import type { EvidenceMedia } from '../../components/EvidenceGallery';
import { MissionRouteMap } from '../../maps/MissionRouteMap';
import { HeatmapPanel } from './HeatmapPanel';
import { label, timeLabel } from '../../i18n/labels';
import { SosDrawer } from './SosDrawer';
import './mission-planner.css';
import { blockedBySecondP1, tooFarToGroup, usesRoute } from './dispatchRules';

type Sos = {
  id: string;
  tracking_code: string;
  status: string;
  priority?: string | null;
  distance_m?: number;
  selectable?: boolean;
  assigned?: boolean;
  pending_supplement?: boolean;
  people_affected?: number | null;
  campaign_id?: string | null;
  needs_rescue?: boolean | null;
  needs_relief_supplies?: boolean;
  approx_location?: { latitude: number; longitude: number };
};
type RouteTeam = { team: { id: string; name: string; reporting_mode?: string }; suggested?: boolean };
/** Set while the dispatch needs a computed route; the shared team table then picks a team instead of assigning at once. */
export type RoutePick<T> = { items: T[] | null; teamId: string; pick: (teamId: string) => void };
export type PreparedMission = {
  id: string;
  status: string;
  version: number;
  anchor_request_id: string;
  campaign_id?: string;
  team_id: string;
  mission_id?: string | null;
  error_code?: string | null;
  requests: { id: string; tracking_code: string; priority: string }[];
  route?: {
    geometry: GeoJSON.LineString;
    stops: {
      id: string;
      kind: string;
      sequence: number;
      tracking_code?: string;
      priority?: string;
      latitude: number;
      longitude: number;
    }[];
    distance_m: number;
    duration_s: number;
    calculated_at: string;
  } | null;
};
const stateLabel: Record<string, string> = {
  QUEUED: 'Chờ tính tuyến',
  COMPUTING: 'Đang tính tuyến',
  READY: 'Sẵn sàng giao',
  FAILED: 'Chưa tính được tuyến',
  OFFERED: 'Đã giao nhiệm vụ',
  CANCELLED: 'Đã hủy',
};
const errors: Record<string, string> = {
  ROUTE_NOT_FOUND: 'Không tìm được tuyến đường hợp lệ cho nhóm này.',
  ROUTING_UNAVAILABLE: 'Dịch vụ đường đi đang bận. Bạn có thể thử lại.',
  ROUTE_POINT_UNREACHABLE: 'Có vị trí cách đường ô tô quá 1,5 km. Vui lòng kiểm tra điểm tiếp cận.',
  ROUTE_GROUP_TOO_WIDE: 'Khoảng cách đường bộ giữa các SOS vượt giới hạn nhóm.',
  SUPPLY_NEEDS_UNCONFIRMED:
    'Đang chuẩn bị đề xuất hàng cho SOS. Hãy tính lại tuyến sau ít phút.',
  SUPPLY_NO_STOCK: 'Chưa tìm được kho có hàng phù hợp cho nhóm SOS.',
  SUPPLY_PLAN_UNAVAILABLE: 'Chưa tải được phương án lấy hàng. Vui lòng thử lại.',
};

export function MissionPlanner<T extends RouteTeam>({
  anchor,
  candidates,
  currentUserId,
  onOffered,
  onRouteChange,
  forceRoute = false,
}: {
  forceRoute?: boolean;
  anchor: Sos;
  candidates: T[] | null;
  currentUserId: string;
  onOffered: () => void;
  onRouteChange: (route: RoutePick<T> | null) => void;
}) {
  const [cursor, setCursor, prev, page] = useCursorNav<string>('');
  const [nearby, setNearby] = useState<{ items: Sos[]; more: boolean; cursor?: string; grouping_reason?: string }>({
    items: [],
    more: false,
  });
  const [selected, setSelected] = useState<Sos[]>([anchor]);
  const [teamId, setTeamId] = useState('');
  const [reason, setReason] = useState('');
  const [reviewId, setReviewId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [draftId, setDraftId] = useState('');
  const [draftsFor, setDraftsFor] = useState('');
  const [groupOpen, setGroupOpen] = useState(false);
  const autoComputed = useRef(new Set<string>());
  const createAttempt = useRef<{ signature: string; key: string } | null>(null);
  const [drafts, setDrafts] = useState<PreparedMission[]>([]);
  const [draftCursor, setDraftCursor, draftPrev, draftPage] = useCursorNav<string>('');
  const [draftMore, setDraftMore] = useState(false);
  const [draftNext, setDraftNext] = useState('');
  useEffect(() => {
    setSelected([anchor]);
    setForceDirect(false);
    setTeamId('');
    setReason('');
    setCursor('');
  }, [anchor.id]);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    api<typeof nearby>(
      'response',
      `/requests/${anchor.id}/nearby-suggestions?limit=${LIST_PAGE_SIZE}${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`
    )
      .then((value) => {
        if (live) setNearby(value);
      })
      .catch((cause) => {
        if (live) setError(cause.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [anchor.id, cursor, refresh]);
  useEffect(() => {
    let live = true;
    const load = () => {
      if (document.hidden) return;
      void api<{ items: PreparedMission[]; more: boolean; cursor?: string }>(
        'response',
        `/mission-drafts?anchor_request_id=${anchor.id}&limit=${LIST_PAGE_SIZE}${draftCursor ? '&cursor=' + encodeURIComponent(draftCursor) : ''}`
      )
        .then((value) => {
          if (live) {
            setDrafts(value.items);
            setDraftMore(value.more);
            setDraftNext(value.cursor || '');
            setDraftsFor(anchor.id);
          }
        })
        .catch(() => undefined);
    };
    load();
    const timer = setInterval(load, 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [anchor.id, draftCursor, refresh]);
  const [forceDirect, setForceDirect] = useState(false);
  const routed = usesRoute(anchor, selected.length, forceDirect) || (forceRoute && Boolean(anchor.campaign_id));
  // Teams are ranked for the most urgent SOS in the group, matching the server.
  const urgentId = selected.find((s) => s.priority === 'P1')?.id;
  const rankId = urgentId && urgentId !== anchor.id ? urgentId : '';
  const [urgentTeams, setUrgentTeams] = useState<{ id: string; items: T[] } | null>(null);
  useEffect(() => {
    if (!rankId) return;
    let live = true;
    api<{ items: T[] }>('response', `/requests/${rankId}/team-candidates`)
      .then((value) => {
        if (live) setUrgentTeams({ id: rankId, items: value.items });
      })
      .catch((cause) => {
        if (live) setError(cause.message);
      });
    return () => {
      live = false;
    };
  }, [rankId, refresh]);
  const teams = rankId ? (urgentTeams?.id === rankId ? urgentTeams.items : null) : candidates;
  const chosenTeam = teams?.find((t) => t.team.id === teamId);
  // A team other than the suggested one needs a reason; a default sentence is used when none is typed, so choosing a team is one tap.
  const overrideReason = chosenTeam && !chosenTeam.suggested
    ? reason.trim() || `Điều phối viên chủ động chọn đội ${chosenTeam.team.name} thay cho đội được gợi ý.` : '';
  useEffect(() => {
    onRouteChange(routed ? { items: teams, teamId, pick: setTeamId } : null);
  }, [routed, teams, teamId, onRouteChange]);
  useEffect(() => () => onRouteChange(null), [onRouteChange]);
  const isPicked = (sos: Sos) => selected.some((s) => s.id === sos.id);
  // Why a SOS cannot join the group; empty when it can (or is already in it).
  const blockReason = (sos: Sos, group: Sos[] = selected) => {
    if (group.some((s) => s.id === sos.id)) return '';
    if (!sos.selectable) {
      if (sos.assigned) return 'Đã có nhiệm vụ';
      if (sos.pending_supplement) return 'Cần xem bổ sung';
      return ['SUBMITTED', 'VERIFYING', 'VERIFIED'].includes(sos.status) ? 'Cần xác minh và chọn ưu tiên' : 'Chưa gộp được';
    }
    if (group.length >= 5) return 'Nhóm đã đủ 5 SOS';
    if (blockedBySecondP1(group, sos)) return 'Nhóm đã có SOS P1';
    return tooFarToGroup(group, sos) ? 'Quá xa SOS đã chọn' : '';
  };
  const toggle = (sos: Sos) => {
    if (busy) return;
    setSelected((current) => current.some((s) => s.id === sos.id)
      ? current.filter((s) => s.id !== sos.id)
      : blockReason(sos, current) ? current : [...current, sos]);
  };
  // Fill the group with the nearest eligible SOS on this page; the coordinator still reviews before offering.
  const fillNearest = (current: Sos[]) => [...nearby.items]
    .sort((a, b) => (a.distance_m || 0) - (b.distance_m || 0))
    .reduce((group, sos) => group.some((s) => s.id === sos.id) || blockReason(sos, group) ? group : [...group, sos], current);
  const canFill = fillNearest(selected).length > selected.length;
  async function create(openDialog = true) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const signature = JSON.stringify({
        anchor: anchor.id,
        ids: selected.map((s) => s.id),
        team: teamId,
        reason: overrideReason,
      });
      if (createAttempt.current?.signature !== signature)
        createAttempt.current = { signature, key: newCommandKey() };
      const draft = await api<PreparedMission>('response', '/mission-drafts', {
        method: 'POST',
        idempotencyKey: createAttempt.current!.key,
        body: {
          anchor_request_id: anchor.id,
          request_ids: selected.map((s) => s.id),
          team_id: teamId,
          ...(overrideReason ? { override_reason: overrideReason } : {}),
        },
      });
      setRefresh((v) => v + 1);
      if (openDialog) setDraftId(draft.id);
      createAttempt.current = null;
      toast.info('Đang chuẩn bị tuyến. Bạn có thể tiếp tục xử lý hồ sơ khác.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa tạo được nhiệm vụ.');
    } finally {
      setBusy(false);
    }
  }
  // A route already prepared for this team and these SOS is reused instead of being computed again.
  const routeKey = `${teamId}:${selected.map((s) => s.id).sort().join(',')}`;
  const prepared = drafts.find((d) => ['QUEUED', 'COMPUTING', 'READY'].includes(d.status)
    && `${d.team_id}:${d.requests.map((r) => r.id).sort().join(',')}` === routeKey);
  // Picking a team computes its route right away; a non-suggested team still needs its reason first.
  useEffect(() => {
    if (!routed || !chosenTeam || draftsFor !== anchor.id || prepared || busy || autoComputed.current.has(routeKey)) return;
    autoComputed.current.add(routeKey);
    void create(false);
  }, [routed, chosenTeam?.team.id, chosenTeam?.suggested, draftsFor, prepared?.id, busy, routeKey]);
  // Choosing a team is the decision: once its route is ready the mission is offered at once (no review step).
  const autoOffered = useRef(new Set<string>());
  useEffect(() => {
    if (!routed || !prepared || prepared.status !== 'READY' || autoOffered.current.has(prepared.id)) return;
    autoOffered.current.add(prepared.id);
    void api<{ id?: string }>('response', `/mission-drafts/${prepared.id}/offer`, {
      method: 'POST', body: { expected_version: prepared.version }, idempotencyKey: newCommandKey(),
    }).then((result) => {
      if (result.id) { const url = new URL(location.href); url.searchParams.set('mission_route', result.id); history.pushState(null, '', url); window.dispatchEvent(new PopStateEvent('popstate')); }
      toast.success('Đã giao nhiệm vụ cho đội.');
      setRefresh((v) => v + 1);
      onOffered();
    }).catch((cause) => {
      autoOffered.current.delete(prepared.id);
      setError(cause instanceof Error ? cause.message : 'Chưa giao được nhiệm vụ.');
    });
  }, [routed, prepared?.id, prepared?.status, prepared?.version]);
  useEffect(() => {
    if (teamId) setGroupOpen(false);
  }, [teamId]);
  return (
    <section className="mission-planner" aria-label="Chuẩn bị nhiệm vụ cứu hộ">
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {anchor.needs_relief_supplies && !routed && (
        <p className="notice" role="note">
          SOS cần hàng cứu trợ. Đội dùng ứng dụng gửi yêu cầu và lấy hàng tại kho sau khi nhận; đội ngoài hệ thống tự lo vật tư.
        </p>
      )}
      {anchor.needs_relief_supplies && !anchor.needs_rescue && selected.length === 1 && anchor.campaign_id && (
        <label className="mission-planner__direct">
          <input type="checkbox" checked={forceDirect} onChange={(e) => setForceDirect(e.target.checked)} />
          Giao ngay, không tính tuyến (dùng khi không tính được tuyến)
        </label>
      )}
      {!anchor.campaign_id ? (
        // The campaign banner above already says this SOS has no campaign; only a paused campaign needs a note here.
        nearby.grouping_reason === 'CAMPAIGN_PAUSED' && <p className="muted">Chiến dịch trong khu vực đang tạm dừng nên chưa thể gộp SOS.</p>
      ) : (
        <details className="mission-planner__group" open={groupOpen} onToggle={(e) => setGroupOpen(e.currentTarget.open)}>
          <summary>
            <span className="mission-planner__group-icon" aria-hidden="true">⧉</span>
            <span className="mission-planner__group-title">Gộp thêm SOS gần đây
              <small>Cùng loại sự cố, tối đa 5 SOS, hai SOS xa nhất không quá 2 km, mỗi nhiệm vụ chỉ một SOS mức P1.</small>
            </span>
            <span className="mission-planner__count">{loading ? 'Đang tìm…' : `${nearby.items.length}${nearby.more ? '+' : ''} SOS gần đây`}</span>
            <span className="mission-planner__count mission-planner__count--picked">Đã chọn {selected.length}/5</span>
          </summary>
      {selected.length > 1 && (
        <ul className="mission-planner__picked" aria-label="Các SOS đã chọn">
          {selected.map((s) => (
            <li key={s.id}>
              <strong>{s.tracking_code}</strong>
              {s.priority ? <PriorityBadge priority={s.priority as 'P1' | 'P2' | 'P3' | 'P4'} /> : <span>Chưa đặt</span>}
              {s.id === anchor.id ? <em>Đang xem</em> : (
                <button type="button" disabled={busy} aria-label={`Bỏ ${s.tracking_code} khỏi nhóm`} title="Bỏ khỏi nhóm"
                  onClick={() => setSelected((rows) => rows.filter((row) => row.id !== s.id))}>✕</button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mission-planner__quick">
        <span className="muted">Bấm vào dòng để chọn hoặc bỏ chọn.</span>
        <button type="button" className="button secondary small" disabled={busy || !canFill}
          onClick={() => setSelected(fillNearest)}>Chọn nhanh SOS gần nhất</button>
        <button type="button" className="button secondary small" disabled={busy || selected.length < 2}
          onClick={() => setSelected([anchor])}>Bỏ chọn tất cả</button>
      </div>
      <div className="workspace-table-scroll">
        <ResponsiveTable compact={[0, 1, 2, 5]} className="workspace-table mission-planner__sos">
          <thead>
            <tr>
              <th>Chọn</th>
              <th>Mã SOS</th>
              <th>Trạng thái</th>
              <th>Ưu tiên</th>
              <th>Cách SOS gốc</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {nearby.items.map((sos) => (
              <tr key={sos.id} className={isPicked(sos) ? 'is-picked' : blockReason(sos) ? 'is-blocked' : 'is-open'}
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest('button, input, a')) toggle(sos);
                }}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Chọn SOS ${sos.tracking_code}`}
                    checked={isPicked(sos)}
                    disabled={busy || Boolean(blockReason(sos))}
                    onChange={() => toggle(sos)}
                  />
                </td>
                <th scope="row">{sos.tracking_code}</th>
                <td>
                  <StatusBadge status={sos.status} context="sos" />
                  {blockReason(sos) && <small>{blockReason(sos)}</small>}
                </td>
                <td>{sos.priority ? <PriorityBadge priority={sos.priority as 'P1' | 'P2' | 'P3' | 'P4'} /> : 'Chưa đặt'}</td>
                <td>
                  {Math.round(sos.distance_m || 0).toLocaleString('vi-VN')} m
                </td>
                <td>
                  <button
                    type="button"
                    className="button secondary small"
                    onClick={() => setReviewId(sos.id)}
                  >
                    {['SUBMITTED', 'VERIFYING', 'VERIFIED'].includes(sos.status)
                      ? 'Xác minh / chọn mức ưu tiên'
                      : 'Xem SOS'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </ResponsiveTable>
      </div>
      {!loading && !nearby.items.length && (
        <p className="empty">
          Không có SOS cùng loại ở gần. Bạn vẫn có thể tạo nhiệm vụ cho SOS đang xem.
        </p>
      )}
      <Pager
        page={page}
        count={nearby.items.length}
        hasNext={nearby.more}
        loading={loading}
        onPrev={prev}
        onNext={() => setCursor(nearby.cursor || '')}
        noun="SOS"
      />
        </details>
      )}
      {routed && (
        <div className="mission-planner__team">
          <p className="muted">
            {teams && !teams.length ? 'Chưa có đội đủ điều kiện để tính tuyến.'
              : !chosenTeam ? 'Chọn đội để tính tuyến.'
              : chosenTeam.team.reporting_mode === 'COORDINATOR' ? 'Đội ngoài hệ thống tự lo vật tư: tuyến đi thẳng tới SOS, không ghé kho.'
              : 'SOS mức P1 được đến trước; các SOS còn lại xếp theo thời gian di chuyển.'}
          </p>
          {chosenTeam && !chosenTeam.suggested && !prepared && (
            <label>
              Lý do chọn đội khác
              <textarea value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />
            </label>
          )}
          <button
            type="button"
            className="button primary"
            disabled={busy || !chosenTeam}
            onClick={() => (prepared ? setDraftId(prepared.id) : void create())}
          >
            {busy ? 'Đang tạo…' : !chosenTeam ? 'Xem tuyến (chưa chọn đội)' : prepared?.status === 'READY' ? `Xem tuyến và giao cho ${chosenTeam.team.name}`
              : prepared ? 'Đang tính tuyến…' : `Tính tuyến cho ${chosenTeam.team.name}`}
          </button>
        </div>
      )}
      {!!drafts.length && (
        <section>
          <h3>Nhiệm vụ đã chuẩn bị</h3>
          <div className="workspace-table-scroll">
            <ResponsiveTable compact={[0, 2, 3]} className="workspace-table">
              <thead>
                <tr>
                  <th>Nhiệm vụ</th>
                  <th>SOS</th>
                  <th>Trạng thái</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {drafts.map((d) => (
                  <tr key={d.id}>
                    <th scope="row" title={`Mã nhiệm vụ đầy đủ: ${d.id}`}>{missionCode(d.id)}</th>
                    <td>{d.requests.length}</td>
                    <td>{d.status === 'QUEUED' && d.error_code ? 'Đang thử lại tính tuyến' : stateLabel[d.status]}</td>
                    <td>
                      <button className="button secondary small" onClick={() => setDraftId(d.id)}>
                        {d.status === 'READY' ? 'Mở để giao' : 'Xem'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable>
          </div>
          <Pager
            page={draftPage}
            count={drafts.length}
            hasNext={draftMore}
            onPrev={draftPrev}
            onNext={() => setDraftCursor(draftNext)}
            noun="nhiệm vụ"
          />
        </section>
      )}
      {reviewId && (
        <QuickSosReview
          id={reviewId}
          userId={currentUserId}
          onClose={() => setReviewId('')}
          onReady={(sos) => {
            setSelected((current) =>
              current.some((s) => s.id === sos.id) || current.length >= 5 || blockedBySecondP1(current, sos)
                ? current
                : [...current, sos]
            );
            setReviewId('');
            setRefresh((v) => v + 1);
          }}
        />
      )}
      {draftId && (
        <PreparedMissionDialog
          id={draftId}
          onClose={() => setDraftId('')}
          onOffered={() => {
            setDraftId('');
            setRefresh((v) => v + 1);
            onOffered();
          }}
        />
      )}
    </section>
  );
}

function QuickSosReview({
  id,
  userId,
  onClose,
  onReady,
}: {
  id: string;
  userId: string;
  onClose: () => void;
  onReady: (s: Sos) => void;
}) {
  type Detail = Sos & {
    description: string;
    report_mode: string;
    subject: { people_affected: number; children_count?: number | null; elderly_count?: number | null; location: { coordinates: number[] } };
    evidence: { items: EvidenceMedia[] };
    timeline: { items: { id: string; event_type: string; actor_user_id: string }[] };
    fast_track?: { suggested_priority?: string };
    version: number;
    category?: string;
    received_at?: string;
    declared_danger?: boolean;
    needs_rescue?: boolean;
    needs_relief_supplies?: boolean;
    reporter?: { name?: string | null; contact_phone?: string | null };
    ai_priority_advisory?: { status: string; suggested_priority: string | null; score: number | null; reasons: string[]; review_status: string | null } | null;
    ai_advisory?: { id: string; status: string; extracted_json?: { summary?: string } | null; review_status?: string | null } | null;
  };
  const [detail, setDetail] = useState<Detail | null>(null);
  const [priority, setPriority] = useState('');
  const [reason, setReason] = useState('');
  const [concurrence, setConcurrence] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const keys = useRef(new Map<string, { body: string; key: string }>());
  useEffect(() => {
    let live = true;
    api<Detail>('response', '/requests/' + id)
      .then((d) => {
        if (live) {
          setDetail(d);
          setPriority(d.priority || d.fast_track?.suggested_priority || '');
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [id]);
  const aiStatus = detail?.ai_priority_advisory?.status ?? detail?.ai_advisory?.status;
  const aiPending = aiStatus === 'QUEUED' || aiStatus === 'PROCESSING';
  // Pick up the result while the assessment is running.
  useEffect(() => {
    if (!aiPending) return;
    const timer = window.setInterval(() => {
      api<Detail>('response', '/requests/' + id).then(setDetail).catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [aiPending, id]);
  async function requestAi() {
    if (!detail) return;
    setBusy(true);
    setError('');
    try {
      const failed = aiStatus === 'FAILED' && detail.ai_advisory && !detail.ai_advisory.review_status;
      await api('response', failed ? `/requests/${id}/ai-advisories/${detail.ai_advisory!.id}/retry` : `/requests/${id}/ai-advisories`,
        { method: 'POST', body: { expected_version: detail.version }, idempotencyKey: newCommandKey() });
      setDetail(await api<Detail>('response', '/requests/' + id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa gửi được yêu cầu đánh giá AI.');
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!detail) return;
    setBusy(true);
    setError('');
    try {
      if (detail.status !== 'TRIAGED')
        await verifyAndPrioritize(
          async <T,>(path: string, body?: Record<string, unknown>, stage?: string) => {
            if (!body) return api<T>('response', path);
            const signature = JSON.stringify(body);
            const old = keys.current.get(stage || path);
            const key = old?.body === signature ? old.key : newCommandKey();
            keys.current.set(stage || path, { body: signature, key });
            return api<T>('response', path, { method: 'POST', body, idempotencyKey: key });
          },
          id,
          detail.report_mode === 'PROXY'
            ? {
                basis: 'TWO_COORDINATOR_JUDGMENT',
                concurrence_event_id: concurrence,
                reason: reason.trim(),
              }
            : {
                basis: 'EVIDENCE_REVIEWED',
                reason: reason.trim(),
                source_refs: {
                  evidence_ids: detail.evidence.items
                    .filter((e) => e.state === 'READY')
                    .map((e) => e.id),
                },
              },
          { priority, priority_basis: 'COMPLETE', reason: reason.trim() }
        );
      const fresh = await api<Detail>('response', '/requests/' + id);
      if (fresh.status !== 'TRIAGED') throw new Error('SOS chưa sẵn sàng để giao nhiệm vụ.');
      onReady(fresh);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa lưu được kết quả.');
    } finally {
      setBusy(false);
    }
  }
  const concurrences =
    detail?.timeline.items.filter(
      (e) => e.event_type === 'CONCURRENCE' && e.actor_user_id !== userId
    ) || [];
  return (
    <SosDrawer
      nested
      onClose={onClose}
      title={detail ? <>
        <span className="quick-sos-review__code">{detail.tracking_code}</span>
        <span className="quick-sos-review__tags">
          <StatusBadge status={detail.status} context="sos" />
          {detail.priority
            ? <PriorityBadge priority={detail.priority as 'P1' | 'P2' | 'P3' | 'P4'} />
            : <Badge tone="neutral" kind="meta">Chưa chọn ưu tiên</Badge>}
          {detail.fast_track?.suggested_priority &&
            <Badge tone="warning" kind="meta">Gợi ý {detail.fast_track.suggested_priority}</Badge>}
        </span>
      </> : 'Đang tải SOS…'}
    >
      <div className="quick-sos-review">
      {detail && (
        <div className="quick-sos-review__layout">
          <div className="quick-sos-review__info">
          {detail.declared_danger && <p className="notice error" role="alert">Người báo cho biết có nguy hiểm tính mạng — kiểm tra ngay.</p>}
          <p className="quick-sos-review__story">{detail.description || 'Chưa có mô tả tình huống.'}</p>
          <dl className="quick-sos-review__facts">
            <div><dt>Sự cố</dt><dd>{detail.category ? label(detail.category) : 'Chưa rõ'}</dd></div>
            <div><dt>Tiếp nhận</dt><dd>{detail.received_at ? timeLabel(detail.received_at) : 'Chưa rõ'}</dd></div>
            <div><dt>Số người</dt><dd>
              {detail.subject.people_affected == null ? 'Chưa rõ' : `${detail.subject.people_affected} người`}
              {detail.subject.children_count ? ` · ${detail.subject.children_count} trẻ em` : ''}
              {detail.subject.elderly_count ? ` · ${detail.subject.elderly_count} người cao tuổi` : ''}
            </dd></div>
            <div><dt>Nhu cầu</dt><dd>{[detail.needs_rescue && 'Cứu hộ', detail.needs_relief_supplies && 'Hàng cứu trợ'].filter(Boolean).join(' · ') || 'Chưa khai báo'}</dd></div>
            <div><dt>Người báo</dt><dd>{detail.reporter?.name || 'Chưa có tên'}{detail.report_mode === 'PROXY' ? ' · Báo hộ' : ''}</dd></div>
            <div><dt>Liên hệ</dt><dd>{detail.reporter?.contact_phone ? <a href={`tel:${detail.reporter.contact_phone}`}>{detail.reporter.contact_phone}</a> : 'Chưa có số liên hệ'}</dd></div>
          </dl>
          {(() => {
            const ai = detail.ai_priority_advisory;
            const done = ai?.status === 'COMPLETED' && ai.review_status !== 'REJECTED';
            return <section className="quick-sos-review__ai" aria-label="Đánh giá của AI">
              <h3><span aria-hidden="true">✦</span> Đánh giá của AI
                {done && ai.suggested_priority && <PriorityBadge priority={ai.suggested_priority as 'P1' | 'P2' | 'P3' | 'P4'} />}
                {done && ai.score != null && <span>Điểm nguy cơ {ai.score}/100</span>}
              </h3>
              {done ? <>
                {detail.ai_advisory?.extracted_json?.summary && <p>{detail.ai_advisory.extracted_json.summary}</p>}
                {ai.reasons.length > 0 && <p className="muted">Căn cứ: {ai.reasons.join(' · ')}</p>}
                <p className="muted"><small>AI có thể thiếu hoặc sai chi tiết. Đối chiếu trước khi quyết định.</small></p>
              </> : <>
                <p className="muted" role="status">{aiPending ? 'AI đang đánh giá, kết quả tự cập nhật sau ít phút.' : 'Chưa có đánh giá AI dùng được cho SOS này.'}</p>
                {!aiPending && aiStatus !== 'COMPLETED' && <button type="button" className="button secondary small" disabled={busy} onClick={() => void requestAi()}>
                  {aiStatus === 'FAILED' ? 'Gửi lại cho AI đánh giá' : 'Yêu cầu AI đánh giá'}
                </button>}
              </>}
            </section>;
          })()}
          <RequestEvidencePanel items={detail.evidence.items.filter((e) => e.state === 'READY')} />
          {detail.status !== 'TRIAGED' && (
            <div className="form-stack">
              <label>
                Mức ưu tiên
                <Dropdown value={priority} onChange={(e) => setPriority(e.target.value)}>
                  <option value="">Chọn mức ưu tiên</option>
                  {['P1', 'P2', 'P3', 'P4']
                    .sort((a, b) => Number(b === detail.fast_track?.suggested_priority) - Number(a === detail.fast_track?.suggested_priority))
                    .map((p) => (
                    <option key={p} value={p}>{p}{p === detail.fast_track?.suggested_priority ? ' · Gợi ý' : ''}</option>
                  ))}
                </Dropdown>
              </label>
              {detail.report_mode === 'PROXY' &&
                ['SUBMITTED', 'VERIFYING'].includes(detail.status) && (
                  <label>
                    Đồng xác nhận của điều phối viên khác
                    <Dropdown value={concurrence} onChange={(e) => setConcurrence(e.target.value)}>
                      <option value="">Chọn đồng xác nhận</option>
                      {concurrences.map((c, i) => (
                        <option key={c.id} value={c.id}>
                          Đồng xác nhận {i + 1}
                        </option>
                      ))}
                    </Dropdown>
                    {!concurrences.length && (
                      <small>
                        Cần điều phối viên khác đồng xác nhận trước. Mở hồ sơ đầy đủ để xử lý.
                      </small>
                    )}
                  </label>
                )}
              <label>
                Nội dung đã đối chiếu và lý do chọn ưu tiên
                <textarea
                  required
                  maxLength={1000}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
            </div>
          )}
          <button
            type="button"
            className="button primary"
            disabled={
              busy ||
              (detail.status !== 'TRIAGED' &&
                (!priority ||
                  !reason.trim() ||
                  (detail.report_mode === 'PROXY' &&
                    ['SUBMITTED', 'VERIFYING'].includes(detail.status) &&
                    !concurrence)))
            }
            onClick={() => void save()}
          >
            {busy
              ? 'Đang lưu…'
              : detail.status === 'TRIAGED'
                ? 'Thêm vào nhóm'
                : 'Lưu và thêm vào nhóm'}
          </button>
          </div>
          <section className="quick-sos-review__map" aria-label="Vị trí SOS và thời tiết">
            <h3>Vị trí SOS và thời tiết</h3>
            <p className="muted">{detail.subject.location.coordinates[1].toFixed(5)}, {detail.subject.location.coordinates[0].toFixed(5)}</p>
            <HeatmapPanel compact showLayers={false} weatherLayers focusZoom={15} selected={{
              id: detail.id,
              trackingCode: detail.tracking_code,
              status: detail.status,
              longitude: detail.subject.location.coordinates[0],
              latitude: detail.subject.location.coordinates[1],
            }} />
          </section>
        </div>
      )}
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {!detail && !error && <p role="status">Đang tải SOS…</p>}
      </div>
    </SosDrawer>
  );
}

export function PreparedMissionDialog({
  id,
  onClose,
  onOffered,
}: {
  id: string;
  onClose: () => void;
  onOffered: () => void;
}) {
  const [draft, setDraft] = useState<PreparedMission | null>(null);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => {
      void api<PreparedMission>('response', '/mission-drafts/' + id)
        .then((d) => {
          if (live) { setDraft(d); setLoadError(''); }
        })
        .catch((e) => {
          if (live) setLoadError(e.message);
        });
    };
    load();
    const timer = setInterval(load, 4000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [id]);
  async function act(kind: 'offer' | 'retry-route') {
    if (!draft || busy) return;
    setBusy(true);
    setError('');
    try {
      const result=await api<{id?:string}>('response', `/mission-drafts/${id}/${kind}`,  {
        method: 'POST',
        body: { expected_version: draft.version },
        idempotencyKey: newCommandKey(),
      });
      if (kind === 'offer') {
        if(result.id){const url=new URL(location.href);url.searchParams.set('mission_route',result.id);history.pushState(null,'',url);window.dispatchEvent(new PopStateEvent('popstate'));}
        toast.success('Đã giao nhiệm vụ cho đội.');
        onOffered();
      } else setDraft(await api<PreparedMission>('response', '/mission-drafts/' + id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa thực hiện được thao tác.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <DetailSurface
      modal
      open
      onClose={onClose}
      heading="Nhiệm vụ đã chuẩn bị"
      scrollBody
      className="prepared-mission-dialog"
    >
      {draft && (
        <>
          <p role="status">
            <strong>{stateLabel[draft.status]}</strong> · {draft.requests.length} SOS
          </p>
          {draft.status === 'FAILED' && (
            <p className="notice warning">
              {errors[draft.error_code || ''] ||
                'Chưa chuẩn bị được tuyến. Vui lòng kiểm tra hồ sơ và thử lại.'}
            </p>
          )}
          {['QUEUED', 'COMPUTING'].includes(draft.status) && (
            <p>
              {draft.error_code === 'ROUTE_NOT_FOUND' || draft.error_code === 'ROUTING_UNAVAILABLE'
                ? 'Dịch vụ đường đi chưa trả được tuyến. Hệ thống đang tự thử lại; nếu vẫn thất bại, mã lỗi và nút Tính lại tuyến sẽ hiện ở đây.'
                : 'Bạn có thể đóng cửa sổ và tiếp tục công việc khác. Hệ thống sẽ thông báo khi tuyến sẵn sàng.'}
            </p>
          )}
          {draft.route && (
            <>
              <MissionRouteMap route={draft.route} />
              <p>
                {(draft.route.distance_m / 1000).toLocaleString('vi-VN', {
                  maximumFractionDigits: 1,
                })}{' '}
                km · khoảng {Math.ceil(draft.route.duration_s / 60)} phút di chuyển ·{' '}
                {draft.route.stops.some((s) => s.kind === 'WAREHOUSE')
                  ? 'Có ghé kho lấy hàng'
                  : 'Không có điểm lấy hàng'}
              </p>
            </>
          )}
          <div className="prepared-mission-actions">
          {draft.status === 'READY' && (
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() => void act('offer')}
            >
              {busy ? 'Đang giao…' : 'Giao nhiệm vụ'}
            </button>
          )}
          {['FAILED', 'READY'].includes(draft.status) && (
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => void act('retry-route')}
            >
              Tính lại tuyến
            </button>
          )}
          </div>
          {draft.status === 'OFFERED' && (
            <p className="notice">Nhiệm vụ đã được giao. Theo dõi tiến độ trong hồ sơ SOS.</p>
          )}
        </>
      )}
      {(error || (!draft && loadError)) && (
        <p role="alert" className="notice error">
          {error || `${loadError} Hệ thống đang tự tải lại.`}
        </p>
      )}
    </DetailSurface>
  );
}
