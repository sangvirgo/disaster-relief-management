import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { useEffect, useState, type ReactNode } from 'react';
import { useCursorPages } from '../../api/useCursorPages';
import { LIST_PAGE_SIZE } from '../../api/useCursorNav';
import { DetailSurface } from '../../components/DetailSurface';
import { Pager } from '../../components/ui/Pager';
import { CoordinatorTeamPositionForm } from './CoordinatorTeamPositionForm';
import { canAssignExternalTeam, sortExternalTeams } from './dispatchRules';
import { toast } from '../../components/toast';
import { ListFilters } from '../../components/ui/ListFilters';
import { label } from '../../i18n/labels';

export type ExternalTeam = {
  id: string; name: string; version: number; status: 'ACTIVE' | 'INACTIVE'; availability: 'AVAILABLE' | 'UNAVAILABLE';
  reporting_mode: 'COORDINATOR'; external_contact_note?: string | null; busy?: boolean; distance_m?: number; skill_eligible?: boolean; position: { age_s: number } | null;
};

/** Missions of the SOS currently open in the coordinator's detail view. */
export type SosMission = { id: string; team_id: string; status: string };

const FRESH_S = 30 * 60;

function ageText(seconds: number): string {
  if (seconds < 60) return 'vừa xong';
  if (seconds < 3600) return `${Math.round(seconds / 60)} phút trước`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} giờ trước`;
  return `${Math.round(seconds / 86_400)} ngày trước`;
}

/**
 * Teams without accounts (police, army, local groups) report through a coordinator. Every such team is listed here with
 * its contact, availability, position age and — when it is working the open SOS — its mission status. The coordinator can
 * always report the position; the status action appears only for a team with an active mission in this SOS and reuses the
 * mission control that the dispatch tab uses, so transitions keep their server-side guards.
 */
export function ExternalTeamsPanel({ requestId, canReportPosition, onChanged, sosMissions = [], renderMissionControl, renderAssign, routing, onRouteRequest, onRouteCancel }: {
  /** Checks which visible teams have the skills this SOS requires. */
  requestId?: string;
  /** Present when this SOS can be routed: assigning then starts with the team position. */
  onRouteRequest?: () => void;
  /** Present when routing was started from this panel, so it can be left for a direct assignment. */
  onRouteCancel?: () => void;
  /** Set while a route is being prepared: a team is picked for the route instead of being assigned here. */
  routing?: { teamId: string; eligibleIds: string[]; pick: (teamId: string) => void };
  /** Coordinators may report where an external team is. */
  canReportPosition: boolean;
  onChanged: () => void;
  sosMissions?: SosMission[];
  renderMissionControl?: (missionId: string, teamId: string, onSuccess: () => void) => ReactNode;
  /** Assignment dialog for this SOS; shown only for a team with no mission here yet. */
  renderAssign?: (team: ExternalTeam, onSuccess: () => void) => ReactNode;
}) {
  const [search, setSearch] = useState('');
  const [availability, setAvailability] = useState('');
  const query = new URLSearchParams({ reporting_mode: 'COORDINATOR', ...(requestId ? { eligible_for_request_id: requestId, include_ineligible: 'true' } : {}), ...(availability ? { availability } : {}), ...(search.trim() ? { q: search.trim() } : {}) });
  const list = useCursorPages<ExternalTeam>('response', `/teams?${query}`, LIST_PAGE_SIZE);
  const [open, setOpen] = useState<{ teamId: string; kind: 'position' | 'status' } | null>(null);
  // Route preparation: after the coordinator places a team, pick it as soon as the server lists it as eligible.
  const [placed, setPlaced] = useState('');
  useEffect(() => {
    if (!placed || !routing?.eligibleIds.includes(placed)) return;
    routing.pick(placed);
    setPlaced('');
    toast.success('Đã chọn đội. Bấm “Xem tuyến” để hệ thống tính tuyến.');
    document.querySelector('.mission-planner__team')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [placed, routing]);
  const done = (text: string) => { setOpen(null); toast.success(text); list.reload(); onChanged(); };
  const missionByTeam = new Map(sosMissions.map((mission) => [mission.team_id, mission]));
  // Teams busy on another SOS cannot be assigned, so they are not listed.
  const teams = sortExternalTeams(list.items.filter((team) => !team.busy || missionByTeam.has(team.id)), new Set(missionByTeam.keys()));
  const positionTeam = open?.kind === 'position' ? teams.find((team) => team.id === open.teamId) : undefined;
  const positionCanAssign = Boolean(positionTeam && !routing && renderAssign
    && canAssignExternalTeam(positionTeam, missionByTeam.has(positionTeam.id)));
  const hasMissions = missionByTeam.size > 0;
  // Collapsed until asked for; route preparation and a mission already held by an external team open it.
  const [expanded, setExpanded] = useState(false);
  const forced = Boolean(routing) || list.items.some((team) => missionByTeam.has(team.id));
  const show = expanded || forced;

  if (!show) return <div className="external-teams-toggle">
    <button type="button" className="button secondary small" aria-expanded={false} onClick={() => setExpanded(true)}>Hiện đội ngoài hệ thống</button>
  </div>;

  return <section className="external-teams" aria-labelledby="external-teams-title">
    <div className="external-teams__head">
      <div>
        <h3 id="external-teams-title">Đội ngoài hệ thống</h3>
        <p className="muted">Xem kỹ năng, vị trí và đầu mối trước khi giao đội. Đội đang làm nhiệm vụ khác không có trong danh sách.</p>
      </div>
      <div className="external-teams__tools">
      {!forced && <button type="button" className="button secondary small" aria-expanded onClick={() => setExpanded(false)}>Ẩn</button>}
      <button type="button" className="icon-button" title="Tải lại" aria-label="Tải lại đội ngoài hệ thống" disabled={list.loading} onClick={() => { list.reload(); onChanged(); }}><span aria-hidden="true">↻</span></button>
      </div>
    </div>
    <ListFilters search={search} onSearch={setSearch} searchLabel="Tìm đội ngoài hệ thống" searchPlaceholder="Tên đội hoặc đầu mối liên hệ"
      status={availability} onStatus={setAvailability} statusLabel="Tình trạng đội" allLabel="Mọi tình trạng"
      statuses={[['AVAILABLE', 'Sẵn sàng'], ['UNAVAILABLE', 'Tạm ngưng']]} loading={list.loading} />
    {routing && <p className="notice" role="note">Đang chuẩn bị tuyến: bấm “Chọn vị trí đội” để đánh dấu nơi đội đang có mặt (trong 10 km quanh SOS), hệ thống sẽ chọn đội đó để tính tuyến.{onRouteCancel && <> <button type="button" className="button secondary small" onClick={() => { setPlaced(''); setOpen(null); onRouteCancel(); }}>Bỏ tính tuyến, giao ngay</button></>}</p>}
    {routing && placed && <p className="notice warning" role="status">Đã lưu vị trí. Nếu đội chưa được chọn, vị trí có thể cách SOS quá 10 km hoặc đội đang làm nhiệm vụ khác.</p>}
    {list.error && <p className="notice error" role="alert">{list.error}</p>}
    {list.loading && !list.items.length && <p role="status">Đang tải…</p>}
    {!list.loading && !list.error && !list.items.length && (search || availability) && <p className="external-teams__empty">Không có đội ngoài hệ thống phù hợp với bộ lọc.</p>}
    {!list.loading && !list.error && !list.items.length && !search && !availability && list.page === 0 && <p className="external-teams__empty">Chưa có đội báo qua điều phối nào để xét giao SOS này.</p>}
    {teams.length > 0 && <div className="external-teams__scroll" role="region" aria-label="Bảng đội ngoài hệ thống" tabIndex={0}>
      <ResponsiveTable compact={[0, 1, -1]} className="external-teams__table">
        <thead><tr><th scope="col">Đội</th><th scope="col">Sẵn sàng</th>{hasMissions && <th scope="col">Nhiệm vụ trong SOS</th>}<th scope="col">Vị trí</th><th scope="col" className="external-teams__action-column">Thao tác</th></tr></thead>
        <tbody>{teams.map((team) => {
          const resting = team.status !== 'ACTIVE' || team.availability === 'UNAVAILABLE';
          const fresh = team.position !== null && team.position.age_s <= FRESH_S;
          const mission = missionByTeam.get(team.id);
          const positionOpen = open?.teamId === team.id && open.kind === 'position';
          const statusOpen = open?.teamId === team.id && open.kind === 'status';
          const canReportStatus = Boolean(mission && ['OFFERED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(mission.status) && renderMissionControl);
          const nearby = typeof team.distance_m === 'number' && team.distance_m <= 10_000;
          const canAssignMission = !routing && Boolean(renderAssign) && canAssignExternalTeam(team, Boolean(mission));
          const canSetPosition = canReportPosition && team.status === 'ACTIVE';
          const canPick = !mission && Boolean(routing?.eligibleIds.includes(team.id));
          return [
            <tr key={team.id} className={routing?.teamId === team.id ? 'is-picked' : undefined}>
              <th scope="row"><span className="external-teams__name">{team.name}</span>
                {team.skill_eligible === false && <small className="external-teams__missing">Thiếu kỹ năng cho loại sự cố này</small>}
                {team.external_contact_note ? <small>{team.external_contact_note}</small> : team.external_contact_note !== undefined && <small className="external-teams__missing">Chưa khai báo đầu mối liên hệ</small>}</th>
              <td>{team.status !== 'ACTIVE' ? <span className="ext-pill">Ngừng sử dụng</span>
                : mission ? <span className="ext-pill ext-pill--info">Đang thực hiện</span>
                : resting ? <span className="ext-pill">Tạm ngưng</span>
                : team.skill_eligible === false ? <span className="ext-pill ext-pill--warn">Thiếu kỹ năng</span>
                : !fresh || !nearby ? <span className="ext-pill ext-pill--warn">Cần báo vị trí</span>
                : team.external_contact_note !== undefined && !team.external_contact_note?.trim() ? <span className="ext-pill ext-pill--warn">Thiếu đầu mối</span>
                : <span className="ext-pill ext-pill--ok">Sẵn sàng</span>}</td>
              {hasMissions && <td>{mission ? <span className="ext-pill ext-pill--info">{label(mission.status)}</span>
                : <span className="external-teams__none">Chưa giao</span>}</td>}
              <td>{team.position === null ? <span className="ext-pill ext-pill--warn">Chưa có</span>
                : <span className={fresh && nearby ? 'external-teams__age' : 'external-teams__age external-teams__age--old'}>{ageText(team.position.age_s)}{fresh ? '' : ' · cũ'}{typeof team.distance_m === 'number' ? ` · ${(team.distance_m / 1000).toFixed(1)} km` : ''}{fresh && !nearby ? ' · quá 10 km' : ''}</span>}</td>
              <td className="external-teams__action-column"><div className="external-teams__actions">
                {canPick && <button type="button" className="button small" aria-pressed={routing!.teamId === team.id}
                  onClick={() => routing!.pick(team.id)}>{routing!.teamId === team.id ? 'Đã chọn' : 'Chọn đội'}</button>}
                {routing && !mission && !canPick && !canSetPosition && <span className="external-teams__none">Không tính tuyến được</span>}
                {canAssignMission && (onRouteRequest
                  ? <><button type="button" className="button small" onClick={() => { setPlaced(team.id); onRouteRequest(); }}>Xem tuyến</button>
                      {renderAssign!(team, () => done(`Đã giao nhiệm vụ cho ${team.name}.`))}</>
                  : renderAssign!(team, () => done(`Đã giao nhiệm vụ cho ${team.name}.`)))}
                {canReportStatus && <button type="button" className="button small" aria-expanded={statusOpen}
                  onClick={() => setOpen(statusOpen ? null : { teamId: team.id, kind: 'status' })}>Báo tiến độ</button>}
                {canSetPosition && !(canAssignMission && onRouteRequest) && <button type="button" className={canPick ? 'text-action' : 'button small secondary'} aria-expanded={positionOpen}
                  onClick={() => setOpen(positionOpen ? null : { teamId: team.id, kind: 'position' })}>{canPick ? 'Đổi vị trí' : routing ? 'Chọn vị trí đội' : 'Báo vị trí'}</button>}
                {!routing && !canAssignMission && !canReportStatus && !canSetPosition && <span className="external-teams__no-action" aria-label="Không có thao tác khả dụng">—</span>}
              </div></td>
            </tr>,
            statusOpen && mission && renderMissionControl && <tr key={`${team.id}-status`} className="external-teams__form-row"><td colSpan={hasMissions ? 5 : 4}>
              {renderMissionControl(mission.id, team.id, () => done(`Đã cập nhật tiến độ ${team.name}.`))}
            </td></tr>,
          ];
        })}</tbody>
      </ResponsiveTable>
    </div>}
    {positionTeam && <DetailSurface modal open label={`Báo vị trí đội ${positionTeam.name}`} heading={`Báo vị trí ${positionTeam.name}`}
      className="external-team-position-dialog" scrollBody onClose={() => setOpen(null)}>
      {positionCanAssign && onRouteRequest && <div className="external-teams__step">
        <span className="muted">Đánh dấu nơi đội đang có mặt để hệ thống tính tuyến.</span>
        {renderAssign!(positionTeam, () => done(`Đã giao nhiệm vụ cho ${positionTeam.name}.`))}
        <small className="muted">Nút trên giao ngay, không tính tuyến.</small>
      </div>}
      <CoordinatorTeamPositionForm teamId={positionTeam.id} teamName={positionTeam.name}
        onSuccess={() => { if (routing || onRouteRequest) setPlaced(positionTeam.id); onRouteRequest?.(); done(`Đã cập nhật vị trí ${positionTeam.name}.`); }} />
    </DetailSurface>}
    <Pager page={list.page} hasNext={list.hasNext} loading={list.loading} onPrev={list.prev} onNext={list.next} count={teams.length} noun="đội" />
  </section>;
}
