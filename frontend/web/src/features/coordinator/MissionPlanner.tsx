import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, newCommandKey } from '../../api/client';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { Pager } from '../../components/ui/Pager';
import { DetailSurface } from '../../components/DetailSurface';
import { missionCode } from './missionCode';
import { StatusBadge } from '../../components/StatusBadge';
import { Badge } from '../../components/ui/Badge';
import { PriorityBadge } from '../../components/PriorityBadge';
import { Dropdown } from '../../components/ui/Dropdown';
import { rememberRouteDraft } from '../../app/routeDraftSession';
import { toast } from '../../components/toast';
import { RequestEvidencePanel } from './RequestEvidencePanel';
import { verifyAndPrioritize } from './verificationPriority';
import type { EvidenceMedia } from '../../components/EvidenceGallery';
import { MissionRouteMap } from '../../maps/MissionRouteMap';
import { DetailRecordTable } from '../../components/ui/DetailRecordTable';
import { HeatmapPanel } from './HeatmapPanel';
import { label, timeLabel } from '../../i18n/labels';
import { SosDrawer } from './SosDrawer';
import './mission-planner.css';
import { blockedBySecondP1, dispatchRefreshCodes, usesRoute } from './dispatchRules';

type Sos = {
  id: string;
  tracking_code: string;
  status: string;
  priority?: string | null;
  version?: number;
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
export type RoutePick<T> = { items: T[] | null; waiting: T[]; groupIds: string; referenceId: string; loading: boolean; teamId: string; busy: boolean; pick: (teamId: string) => void; selection: (teamId: string) => ReactNode };
const invalidP1Draft = (draft: PreparedMission) => draft.status === 'READY' &&
  draft.requests.filter(request => request.priority === 'P1').length > 1;

import { RescueTimingNote, type RescueTiming } from './RescueTimingNote';
export type PreparedMission = {
  id: string;
  status: string;
  version: number;
  anchor_request_id: string;
  campaign_id?: string;
  team_id: string;
  team_name?: string | null;
  mission_id?: string | null;
  auto_offer?: boolean;
  error_code?: string | null;
  requests: { id: string; tracking_code: string; priority: string }[];
  route?: {
    geometry: GeoJSON.LineString;
    stops: (RescueTiming & {
      id: string;
      kind: string;
      sequence: number;
      tracking_code?: string;
      deferred_supply?: boolean;
      priority?: string;
      latitude: number;
      longitude: number;
    })[];
    distance_m: number;
    duration_s: number;
    calculated_at: string;
  } | null;
};
function staleRoute(draft: PreparedMission) {
  return draft.status === 'READY' && !draft.auto_offer && !!draft.route &&
    !(Date.now() - Date.parse(draft.route.calculated_at) < 15 * 60_000);
}
const stateLabel: Record<string, string> = {
  QUEUED: 'Chờ tính tuyến',
  COMPUTING: 'Đang tính tuyến',
  READY: 'Sẵn sàng giao',
  FAILED: 'Chưa tính được tuyến',
  OFFERED: 'Đã giao nhiệm vụ',
  CANCELLED: 'Đã hủy',
};
const errors: Record<string, string> = {
  TEAM_BUSY: 'Đội vừa nhận nhiệm vụ khác. Vui lòng chọn đội còn sẵn sàng.',
  TEAM_NOT_ELIGIBLE: 'Đội đã chọn không còn đủ điều kiện nhận nhiệm vụ.',
  ROUTE_STALE: 'Vị trí đội, thông tin SOS hoặc phương án lấy hàng đã thay đổi. Vui lòng kiểm tra hồ sơ.',
  FORBIDDEN: 'Bạn không còn quyền giao nhiệm vụ cho SOS này.',
  ROUTE_REQUEST_NOT_READY: 'SOS đã thay đổi hoặc đã có nhiệm vụ. Vui lòng tải lại hồ sơ.',
  OVERRIDE_REASON_REQUIRED: 'Đề xuất đội đã thay đổi. Vui lòng kiểm tra lại danh sách đội.',
  ROUTE_NOT_FOUND: 'Không tìm được tuyến đường hợp lệ cho nhóm này.',
  ROUTING_UNAVAILABLE: 'Dịch vụ đường đi đang bận. Bạn có thể thử lại.',
  ROUTE_POINT_UNREACHABLE: 'Có vị trí cách đường ô tô quá 1,5 km. Vui lòng kiểm tra điểm tiếp cận.',
  ROUTE_GROUP_P1_LIMIT: 'Mỗi tuyến chỉ được có một SOS mức P1. Hãy chọn lại nhóm.',
  ROUTE_GROUP_TOO_WIDE: 'Khoảng cách đường chim bay giữa các SOS vượt giới hạn nhóm.',
  ROUTE_NEEDS_MIXED: 'Không gộp SOS cứu hộ với SOS cứu trợ nhu yếu phẩm trong cùng một tuyến.',
  SUPPLY_NEEDS_UNCONFIRMED:
    'Đang chuẩn bị đề xuất hàng cho SOS. Hãy tính lại tuyến sau ít phút.',
  SUPPLY_NO_STOCK: 'Chưa tìm được kho có hàng phù hợp cho nhóm SOS.',
  SUPPLY_PLAN_UNAVAILABLE: 'Chưa tải được phương án lấy hàng. Vui lòng thử lại.',
};

export function MissionPlanner<T extends RouteTeam>({
  anchor,
  deliveryPriority,
  candidates,
  onOffered,
  onRouteChange,
  onStale,
  step,
  onContinue,
  onEditSos,
  revision,
}: {
  onStale: () => void;
  anchor: Sos;
  deliveryPriority?: string | undefined;
  candidates: T[] | null;
  onOffered: () => void;
  onRouteChange: (route: RoutePick<T> | null) => void;
  step: 'sos' | 'team';
  onContinue: () => void;
  onEditSos: () => void;
  revision: number;
}) {
  const [cursor, setCursor, prev, page] = useCursorNav<string>('');
  const [nearby, setNearby] = useState<{ items: Sos[]; more: boolean; cursor?: string; grouping_reason?: string }>({
    items: [],
    more: false,
  });
  const routeAnchor = deliveryPriority ? { ...anchor, priority: deliveryPriority } : anchor;
  const [selected, setSelected] = useState<Sos[]>([routeAnchor]);
  const [teamId, setTeamId] = useState('');
  const [reason, setReason] = useState('');
  const [reviewId, setReviewId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [draftId, setDraftId] = useState('');
  const [grouping, setGrouping] = useState(false);
  const creating = useRef(false);
  const createAttempt = useRef<{ signature: string; key: string } | null>(null);
  const [drafts, setDrafts] = useState<PreparedMission[]>([]);
  const [draftCursor, setDraftCursor, draftPrev, draftPage] = useCursorNav<string>('');
  const [draftMore, setDraftMore] = useState(false);
  const [draftNext, setDraftNext] = useState('');
  useEffect(() => {
    setSelected([routeAnchor]);
    setForceDirect(false);
    setTeamId('');
    setReason('');
    setCursor('');
  }, [anchor.id, anchor.priority, deliveryPriority]);
  useEffect(() => {
    if (step !== 'sos' || !grouping || !anchor.campaign_id) return;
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
  }, [anchor.id, anchor.campaign_id, cursor, refresh, revision, step, grouping]);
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
  const routed = usesRoute(anchor, selected.length, forceDirect);
  const groupIds = selected.filter(sos => sos.id !== anchor.id).map(sos => sos.id).sort().join(',');
  const [groupTeams, setGroupTeams] = useState<{ ids: string; items: T[]; waiting: T[]; referenceId: string } | null>(null);
  const [groupError, setGroupError] = useState('');
  useEffect(() => {
    setGroupTeams(null);
    setGroupError('');
    if (!groupIds || step !== 'team') return;
    let live = true;
    api<{ items: T[]; unknown_position: T[]; parameters: { reference_request_id: string } }>(
      'response', `/requests/${anchor.id}/team-candidates?${new URLSearchParams({ group_ids: groupIds, ...(deliveryPriority ? { delivery_priority: deliveryPriority } : {}) })}`,
    )
      .then((value) => {
        if (live) setGroupTeams({ ids: groupIds, items: value.items, waiting: value.unknown_position, referenceId: value.parameters.reference_request_id });
      })
      .catch((cause) => {
        if (live) setGroupError(cause.message);
      });
    return () => {
      live = false;
    };
  }, [groupIds, refresh, revision, anchor.id, anchor.version, step, deliveryPriority]);
  const currentGroupTeams = groupIds && groupTeams?.ids === groupIds ? groupTeams : null;
  const teams = groupIds ? currentGroupTeams?.items ?? null : candidates;
  const referenceSos = selected.find(sos => sos.id === currentGroupTeams?.referenceId);
  const chosenTeam = teams?.find((t) => t.team.id === teamId);
  const requiresOverride = Boolean(chosenTeam && !chosenTeam.suggested);
  const overrideReason = requiresOverride ? reason.trim() : '';
  useLayoutEffect(() => () => onRouteChange(null), [onRouteChange]);
  const isPicked = (sos: Sos) => selected.some((s) => s.id === sos.id);
  // Why a SOS cannot join the group; empty when it can (or is already in it).
  const blockReason = (sos: Sos, group: Sos[] = selected) => {
    if (group.some((s) => s.id === sos.id)) return '';
    if (!sos.selectable) {
      if (sos.assigned) return 'Đã có nhiệm vụ';
      if (sos.pending_supplement) return 'Cần xem bổ sung';
      return ['SUBMITTED', 'VERIFYING', 'VERIFIED'].includes(sos.status) ? 'Cần xác minh và chọn ưu tiên' : 'Chưa gộp được';
    }
    if (blockedBySecondP1(group, sos)) return 'Tuyến đã có một SOS P1. Hãy giao điểm này cho đội khác.';
    return group.length >= 5 ? 'Nhóm đã đủ 5 SOS' : '';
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
  async function create(team: T, selectionReason = '') {
    if (creating.current) return;
    creating.current = true;
    setBusy(true);
    setError('');
    try {
      const signature = JSON.stringify({
        anchor: anchor.id, deliveryPriority,
        ids: selected.map((s) => s.id),
        team: team.team.id,
        reason: selectionReason,
      });
      if (createAttempt.current?.signature !== signature)
        createAttempt.current = { signature, key: newCommandKey() };
      const draft = await api<PreparedMission>('response', '/mission-drafts', {
        method: 'POST',
        idempotencyKey: createAttempt.current!.key,
        body: {
          anchor_request_id: anchor.id,
          request_ids: selected.map((s) => s.id),
          team_id: team.team.id,
          auto_offer: true,
          ...(deliveryPriority ? { delivery_priority: deliveryPriority } : {}),
          ...(selectionReason ? { override_reason: selectionReason } : {}),
        },
      });
      setRefresh((v) => v + 1);
      rememberRouteDraft(draft.id);
      setDraftId(draft.id);
      createAttempt.current = null;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa tạo được nhiệm vụ.');
      if (dispatchConflict(cause)) {
        createAttempt.current = null;
        setRefresh(value => value + 1);
        onStale();
      }
    } finally {
      creating.current = false;
      setBusy(false);
    }
  }
  useLayoutEffect(() => {
    onRouteChange(step === 'team' && routed ? {
      items: teams, waiting: currentGroupTeams?.waiting ?? [], groupIds, referenceId: currentGroupTeams?.referenceId ?? anchor.id,
      loading: Boolean(groupIds && !currentGroupTeams && !groupError), teamId, busy: busy || Boolean(draftId),
      selection: (id) => id === teamId && requiresOverride && chosenTeam ? <div className="form-stack">
        <label>Lý do chọn đội (bắt buộc)
          <textarea required autoFocus value={reason} maxLength={1000} onChange={(event) => setReason(event.target.value)} />
        </label>
        <button type="button" className="button primary" disabled={busy || Boolean(draftId) || !overrideReason}
          onClick={() => void create(chosenTeam, overrideReason)}>{busy ? 'Đang gửi…' : groupIds ? 'Tính tuyến và giao' : 'Giao nhiệm vụ'}</button>
      </div> : null,
      pick: (id) => {
        const team = teams?.find(item => item.team.id === id);
        if (!team || creating.current || draftId) return;
        if (id !== teamId) setReason('');
        setTeamId(id);
        if (team.suggested) void create(team);
      },
    } : null);
  }, [step, routed, teams, currentGroupTeams, groupIds, groupError, teamId, busy, draftId, selected, anchor.id, deliveryPriority, onRouteChange, reason]);
  return (
    <section className="mission-planner" aria-label="Chuẩn bị nhiệm vụ cứu hộ">
      {step === 'team' && groupError && <p className="notice error" role="alert">Không tải được đội cho tuyến đã chọn. {groupError}</p>}
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {step === 'sos' && <>
      <fieldset className="dispatch-options">
        <legend>Chọn cách điều phối cho {anchor.tracking_code}</legend>
        <label className="dispatch-option">
          <input type="radio" name="dispatch-mode" checked={!grouping} onChange={() => {
            setGrouping(false); setSelected([routeAnchor]); setTeamId(''); setReason(''); setError('');
          }} />
          <span><strong>Điều phối riêng</strong><small>Đội tập trung vào SOS này. Các SOS lân cận được điều phối riêng.</small></span>
        </label>
        <label className="dispatch-option">
          <input type="radio" name="dispatch-mode" checked={grouping} disabled={!anchor.campaign_id} onChange={() => {
            setGrouping(true); setForceDirect(false); setTeamId(''); setReason(''); setError('');
          }} />
          <span><strong>Gộp SOS vào một tuyến</strong><small>Một đội xử lý nhiều điểm gần nhau. Các điểm sau có thể chờ lâu hơn; hệ thống cần tính được tuyến trước khi giao.</small></span>
        </label>
      </fieldset>
      {!anchor.campaign_id && <p className="muted">SOS cần thuộc một chiến dịch để gộp tuyến.</p>}
      {!grouping && anchor.campaign_id && !deliveryPriority && (
        <label className="mission-planner__direct">
          <input type="checkbox" checked={forceDirect} onChange={(e) => setForceDirect(e.target.checked)} />
          Giao ngay, không tính tuyến (dùng khi không tính được tuyến)
        </label>
      )}
      {grouping && (
        <section className="dispatch-group">
          <h3>Chọn thêm SOS gần đây</h3>
          <p className="muted">Cùng chiến dịch, loại sự cố và cùng nhu cầu (cứu hộ hoặc cứu trợ), tối đa 5 SOS, trong đó chỉ một SOS mức P1. Danh sách xếp từ gần đến xa so với SOS đang xem.</p>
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
        <button type="button" className="button secondary small" disabled={busy || loading}
          onClick={() => setRefresh(value => value + 1)}>Làm mới SOS gần đây</button>
        <button type="button" className="button secondary small" disabled={busy || !canFill}
          onClick={() => setSelected(fillNearest)}>Chọn nhanh SOS gần nhất</button>
        <button type="button" className="button secondary small" disabled={busy || selected.length < 2}
          onClick={() => setSelected([routeAnchor])}>Bỏ chọn tất cả</button>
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
        </section>
      )}
      <button type="button" className="button primary" disabled={grouping && selected.length < 2}
        onClick={onContinue}>Tiếp tục chọn đội</button>
      </>}
      {step === 'team' && <p className="dispatch-selection-summary">
        <strong>{selected.length > 1 ? `Tuyến ${selected.length} SOS` : 'Điều phối riêng'}</strong>
        <span>{selected.map(sos => sos.tracking_code).join(' · ')}</span>
        {deliveryPriority && <small>Giao bổ sung cho {anchor.tracking_code} · {deliveryPriority}</small>}
        {referenceSos && <small>Khoảng cách đội tính đến {referenceSos.tracking_code}.</small>}
      </p>}
      {step === 'team' && !!drafts.length && (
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
                    <td>{invalidP1Draft(d) ? 'Cần chọn lại nhóm' : d.status === 'READY' ? 'Đã tính tuyến' : d.status === 'QUEUED' && d.error_code ? 'Đang thử lại tính tuyến' : stateLabel[d.status]}</td>
                    <td>
                      <button className="button secondary small" onClick={() => setDraftId(d.id)}>
                        {d.status === 'READY' && !invalidP1Draft(d) ? 'Kiểm tra tuyến' : 'Xem'}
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
          onClose={() => setReviewId('')}
          onReady={(sos) => {
            const candidate = { ...nearby.items.find(item => item.id === sos.id), ...sos };
            if (blockedBySecondP1(selected, candidate)) {
              toast.warning('Đã xác minh SOS. Tuyến đã có một điểm P1 nên SOS này chưa được thêm vào nhóm.');
            }
            setSelected((current) =>
              current.some((s) => s.id === sos.id) || current.length >= 5 || blockedBySecondP1(current, candidate)
                ? current
                : [...current, candidate]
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
          onEditSos={() => { setDraftId(''); onEditSos(); }}
          onStale={() => { setRefresh(value => value + 1); onStale(); }}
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
  onClose,
  onReady,
}: {
  id: string;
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
          {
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
                (!priority || !reason.trim()))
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

function dispatchConflict(cause: unknown): boolean {
  return cause instanceof ApiError && dispatchRefreshCodes.includes(cause.code);
}

export function PreparedMissionDialog({
  id,
  onClose,
  onOffered,
  onStale,
  onEditSos,
}: {
  id: string;
  onClose: () => void;
  onOffered: () => void;
  onStale?: () => void;
  onEditSos?: () => void;
}) {
  const [draft, setDraft] = useState<PreparedMission | null>(null);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const [invalidated, setInvalidated] = useState(false);
  const [, updateForecast] = useState(0);
  const stale = draft && (invalidated || staleRoute(draft));
  useEffect(() => {
    if (draft?.status !== 'READY' || !draft.route || draft.auto_offer || stale) return;
    const expiry = Date.parse(draft.route.calculated_at) + 15 * 60_000;
    const timer = window.setTimeout(() => setInvalidated(true), Math.max(0, expiry - Date.now()));
    const tick = window.setInterval(() => updateForecast(n => n + 1), 30_000);
    return () => { window.clearTimeout(timer); window.clearInterval(tick); };
  }, [draft, stale]);
  const openedMission = useRef('');
  const refreshedConflict = useRef('');
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const value = await api<PreparedMission>('response', '/mission-drafts/' + id);
        if (!live) return;
        setDraft(value);
        setLoadError('');
        if (['QUEUED', 'COMPUTING'].includes(value.status) || value.auto_offer && value.status === 'READY') {
          timer = setTimeout(load, 1000);
        }
      } catch (cause) {
        if (!live) return;
        setLoadError(cause instanceof Error ? cause.message : 'Chưa tải được tuyến nhiệm vụ.');
        if (!(cause instanceof ApiError) || cause.status >= 500) timer = setTimeout(load, 2500);
      }
    };
    void load();
    return () => { live = false; clearTimeout(timer); };
  }, [id, revision]);
  function openMission(missionId: string) {
    onOffered();
    const url = new URL(location.href);
    url.searchParams.delete('mission_draft');
    url.searchParams.set('mission_route', missionId);
    history.pushState(null, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }

  useEffect(() => {
    if (draft?.auto_offer && draft.status === 'OFFERED' && draft.mission_id && openedMission.current !== draft.mission_id) {
      openedMission.current = draft.mission_id;
      openMission(draft.mission_id);
    }
  }, [draft]);

  useEffect(() => {
    if (!draft?.auto_offer || draft.status !== 'FAILED' || !dispatchRefreshCodes.includes(draft.error_code ?? '')) return;
    const revision = `${draft.id}:${draft.version}`;
    if (refreshedConflict.current === revision) return;
    refreshedConflict.current = revision;
    onStale?.();
  }, [draft, onStale]);

  async function act(kind: 'offer' | 'retry') {
    if (!draft || busy) return;
    setBusy(true);
    setError('');
    try {
      const signature = `${id}:${draft.version}:${kind}`;
      if (attempt.current?.signature !== signature) attempt.current = { signature, key: newCommandKey() };
      const result=await api<{id?:string}>('response', `/mission-drafts/${id}/${kind === 'retry' ? 'retry-route' : kind}`,  {
        method: 'POST',
        body: { expected_version: draft.version },
        idempotencyKey: attempt.current.key,
      });
      if (kind === 'retry') {
        setDraft(null);
        setInvalidated(false);
        setRevision(v => v + 1);
        return;
      }
      toast.success('Đã giao nhiệm vụ cho đội.');
      if (result.id) openMission(result.id);
      else onOffered();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa thực hiện được thao tác.');
      if (cause instanceof ApiError && cause.code === 'ROUTE_STALE') setInvalidated(true);
      else if (cause instanceof ApiError && cause.code === 'VERSION_CONFLICT') setRevision(v => v + 1);
      else if (dispatchConflict(cause)) onStale?.();
    } finally {
      setBusy(false);
    }
  }
  return (
    <DetailSurface
      modal
      open
      onClose={onClose}
      heading={draft?.team_name ? `Tuyến của ${draft.team_name}` : 'Nhiệm vụ đã chuẩn bị'}
      scrollBody
      className="prepared-mission-dialog"
    >
      {draft && (
        <>
          <p role="status">
            <strong>{invalidP1Draft(draft) ? 'Cần chọn lại nhóm' : stale ? 'Cần tính lại tuyến' : draft.auto_offer && draft.status === 'READY' ? 'Đang giao nhiệm vụ' : stateLabel[draft.status]}</strong> · {draft.requests.length} SOS
          </p>
          {invalidP1Draft(draft) && <p role="alert" className="notice warning">{errors.ROUTE_GROUP_P1_LIMIT}</p>}
          {draft.status === 'FAILED' && (<>
            <p className="notice warning" role="alert">
              {draft.route && 'Đã lưu tuyến đường. '}
              {errors[draft.error_code || ''] ||
                'Chưa chuẩn bị được tuyến. Vui lòng kiểm tra hồ sơ và thử lại.'}
            </p>
            {draft.error_code === 'ROUTE_GROUP_TOO_WIDE' && <p>Bớt những SOS xa nhau hoặc chọn điều phối riêng cho SOS đang xem.</p>}
            <div className="prepared-mission-actions">
              <button type="button" className="button secondary" onClick={onEditSos ?? onClose}>{onEditSos ? 'Quay lại chọn SOS' : 'Về điều phối'}</button>
            </div>
          </>)}
          {(['QUEUED', 'COMPUTING'].includes(draft.status) || draft.auto_offer && draft.status === 'READY') && (
            <div className="route-wait" role="status">
              <span className="route-wait__spinner" aria-hidden="true" />
              <p>{draft.auto_offer ? 'Đang chuẩn bị tuyến và giao nhiệm vụ…' : 'Đang chuẩn bị tuyến nhiệm vụ…'}</p>
            </div>
          )}
          <div className="prepared-mission-workspace">
          <div className="mission-route-workspace">
            <section className="prepared-mission-requests">
              <h3 className="section-heading">SOS trong nhiệm vụ</h3>
              {draft.route?.stops.some(s => s.deferred_supply) && <p className="route-supply-note">
                <strong>Cứu người trước</strong> · Giao hàng sau cho {draft.route.stops.filter(s => s.deferred_supply).map(s => s.tracking_code).join(', ')}.
              </p>}
              <DetailRecordTable recordKey={draft.id} columns={['Mã SOS', 'Mức ưu tiên']} compact={[0, 1]} noun="SOS"
                empty="Chưa có SOS." rows={draft.requests.map(request => {
                  const stop = draft.route?.stops.find(s => s.id === request.id);
                  return { id: request.id, sequence: stop?.sequence ?? 0, cells: [
                    <div className="mission-stop-contact">{stop ? stop.sequence + '. ' : ''}{request.tracking_code}
                      {!stale && <RescueTimingNote stop={stop} previewAt={draft.route?.calculated_at} />}
                    </div>, request.priority || '—',
                  ] };
                }).sort((a, b) => a.sequence - b.sequence)} />
            {draft.route && <p>Tuyến tính lúc {new Date(draft.route.calculated_at).toLocaleString('vi-VN')}. {stale ? 'Tuyến đã cũ hoặc dữ liệu đã thay đổi. Hãy tính lại trước khi giao.' : 'Thời gian đến từng điểm gồm cả thời gian dừng dự kiến ở các điểm trước.'}</p>}
            </section>
            {!stale && draft.route && <section className="mission-route-map mission-map-details">
              <h4>Bản đồ tuyến dự kiến</h4>
              <p className="muted">
                {(draft.route.distance_m / 1000).toLocaleString('vi-VN', {
                  maximumFractionDigits: 1,
                })}{' '}
                km · khoảng {Math.ceil(draft.route.duration_s / 60)} phút di chuyển ·{' '}
                {draft.route.stops.some((s) => s.kind === 'WAREHOUSE')
                  ? 'Có ghé kho lấy hàng'
                  : 'Không có điểm lấy hàng'}
              </p>
              <MissionRouteMap route={draft.route} />
            </section>}
          </div>
          </div>
          <div className="prepared-mission-actions">
          {['READY', 'FAILED'].includes(draft.status) && !draft.auto_offer && !invalidP1Draft(draft) &&
            <button type="button" className="button secondary" disabled={busy} onClick={() => void act('retry')}>Tính lại tuyến</button>}
          {!stale && draft.status === 'READY' && !draft.auto_offer && !invalidP1Draft(draft) && (
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() => void act('offer')}
            >
              {busy ? 'Đang giao…' : 'Giao nhiệm vụ'}
            </button>
          )}
          </div>
          {draft.status === 'OFFERED' && (
            <button type="button" className="button secondary" onClick={() => draft.mission_id && openMission(draft.mission_id)}>
              Xem tiến độ nhiệm vụ
            </button>
          )}
        </>
      )}
      {(error || loadError) && (
        <p role="alert" className="notice error">
          {error || loadError}
        </p>
      )}
    </DetailSurface>
  );
}
