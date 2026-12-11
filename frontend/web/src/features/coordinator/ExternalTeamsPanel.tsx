import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { useState, type ReactNode } from 'react';
import { useCursorPages } from '../../api/useCursorPages';
import { LIST_PAGE_SIZE } from '../../api/useCursorNav';
import { DetailSurface } from '../../components/DetailSurface';
import { Pager } from '../../components/ui/Pager';
import { CoordinatorTeamPositionForm } from './CoordinatorTeamPositionForm';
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
 * Coordinator-reported teams are listed by distance from the current SOS. Mission controls reuse the dispatch tab's
 * action component so transitions keep their server-side guards.
 */
export function ExternalTeamsPanel({ requestId, canReportPosition, onChanged, sosMissions = [], renderMissionControl, renderAssign }: {
  requestId: string;
  canReportPosition: boolean;
  onChanged: () => void;
  sosMissions?: SosMission[];
  renderMissionControl?: (missionId: string, teamId: string, onSuccess: () => void) => ReactNode;
  /** The assign control of a team that is eligible for this SOS; nothing for the others. */
  renderAssign?: (teamId: string) => ReactNode;
}) {
  const [search, setSearch] = useState('');
  const [availability, setAvailability] = useState('');
  const [includeDistant, setIncludeDistant] = useState(false);
  const query = new URLSearchParams({ reporting_mode: 'COORDINATOR',
    ...(requestId ? { eligible_for_request_id: requestId, include_ineligible: 'true' } : {}),
    ...(requestId && !includeDistant ? { nearby_only: 'true' } : {}),
    ...(availability ? { availability } : {}), ...(search.trim() ? { q: search.trim() } : {}),
  });
  const list = useCursorPages<ExternalTeam>('response', `/teams?${query}`, LIST_PAGE_SIZE);
  const [open, setOpen] = useState<{ teamId: string; kind: 'position' | 'status' } | null>(null);
  const done = (text: string) => { setOpen(null); toast.success(text); list.first(); onChanged(); };
  const missionByTeam = new Map(sosMissions.map((mission) => [mission.team_id, mission]));
  // Teams busy on another SOS cannot be assigned, so they are not listed.
  const teams = list.items.filter((team) => !team.busy || missionByTeam.has(team.id));
  const positionTeam = open?.kind === 'position' ? teams.find((team) => team.id === open.teamId) : undefined;
  const hasMissions = missionByTeam.size > 0;
  const [expanded, setExpanded] = useState(false);
  const forced = list.items.some((team) => missionByTeam.has(team.id));
  const show = expanded || forced;

  if (!show) return <div className="external-teams-toggle">
    <button type="button" className="external-teams-toggle__button" aria-expanded={false} onClick={() => setExpanded(true)}>
      <strong>Hiện đội ngoài hệ thống</strong>
      <span>Quân đội, chính quyền và đội không dùng ứng dụng</span>
    </button>
  </div>;

  return <section className="external-teams" aria-labelledby="external-teams-title">
    <div className="external-teams__head">
      <div>
        <h3 id="external-teams-title">Đội ngoài hệ thống</h3>
        <p className="muted">Đội không có tài khoản trong hệ thống. Giao nhiệm vụ rồi ghi nhận vị trí và tiến độ giúp đội.</p>
      </div>
      <div className="external-teams__tools">
      {!forced && <button type="button" className="button secondary small" aria-expanded onClick={() => setExpanded(false)}>Ẩn</button>}
      <button type="button" className="icon-button" title="Tải lại" aria-label="Tải lại đội ngoài hệ thống" disabled={list.loading} onClick={() => { list.reload(); onChanged(); }}><span aria-hidden="true">↻</span></button>
      </div>
    </div>
    <ListFilters search={search} onSearch={setSearch} searchLabel="Tìm đội ngoài hệ thống" searchPlaceholder="Tên đội hoặc đầu mối liên hệ"
      status={availability} onStatus={setAvailability} statusLabel="Tình trạng đội" allLabel="Mọi tình trạng"
      statuses={[['AVAILABLE', 'Sẵn sàng'], ['UNAVAILABLE', 'Tạm ngưng']]} loading={list.loading} />
    {requestId && <label className="auto-reassign-switch">
      <input type="checkbox" checked={includeDistant} onChange={(event) => { setOpen(null); setIncludeDistant(event.target.checked); }} />
      Hiện cả đội cách SOS hơn 10 km
    </label>}
    {list.error && <p className="notice error" role="alert">{list.error}</p>}
    {list.loading && !list.items.length && <p role="status">Đang tải…</p>}
    {!list.loading && !list.error && !list.items.length && (search || availability) && <p className="external-teams__empty">Không có đội ngoài hệ thống phù hợp với bộ lọc.</p>}
    {!list.loading && !list.error && !list.items.length && !search && !availability && list.page === 0 && <p className="external-teams__empty">{requestId && !includeDistant ? 'Không có đội nào trong phạm vi đang hiển thị.' : 'Chưa có đội ngoài hệ thống để xét giao SOS này.'}</p>}
    {teams.length > 0 && <div className="external-teams__scroll" role="region" aria-label="Bảng đội ngoài hệ thống" tabIndex={0}>
      <ResponsiveTable compact={[0, 1, -1]} className="external-teams__table">
        <thead><tr><th scope="col">Đội</th><th scope="col">Sẵn sàng</th>{hasMissions && <th scope="col">Nhiệm vụ</th>}<th scope="col">Vị trí</th><th scope="col" className="numeric">Cách SOS (km)</th><th scope="col" className="external-teams__action-column">Thao tác</th></tr></thead>
        <tbody>{teams.map((team) => {
          const resting = team.status !== 'ACTIVE' || team.availability === 'UNAVAILABLE';
          const fresh = team.position !== null && team.position.age_s <= FRESH_S;
          const mission = missionByTeam.get(team.id);
          const positionOpen = open?.teamId === team.id && open.kind === 'position';
          const statusOpen = open?.teamId === team.id && open.kind === 'status';
          const canReportStatus = Boolean(mission && ['OFFERED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(mission.status) && renderMissionControl);
          const nearby = typeof team.distance_m === 'number' && team.distance_m <= 10_000;
          const canSetPosition = canReportPosition && team.status === 'ACTIVE';
          const assign = mission ? null : renderAssign?.(team.id);
          return [
            <tr key={team.id} className={assign ? 'is-assignable' : undefined}>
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
                : <span className={fresh ? 'external-teams__age' : 'external-teams__age external-teams__age--old'}>{ageText(team.position.age_s)}{fresh ? '' : ' · cũ'}</span>}</td>
              <td className="numeric">{team.distance_m == null ? '—' : <span className={nearby ? undefined : 'external-teams__age--old'}>{(team.distance_m / 1000).toFixed(1)}</span>}</td>
              <td className="external-teams__action-column"><div className="external-teams__actions">
                {assign}
                {canReportStatus && <button type="button" className="button small" aria-expanded={statusOpen}
                  onClick={() => setOpen(statusOpen ? null : { teamId: team.id, kind: 'status' })}>Báo tiến độ</button>}
                {canSetPosition && <button type="button" className="button small secondary" aria-expanded={positionOpen}
                  onClick={() => setOpen(positionOpen ? null : { teamId: team.id, kind: 'position' })}>Báo vị trí</button>}
                {!assign && !canReportStatus && !canSetPosition && <span className="external-teams__no-action" aria-label="Không có thao tác khả dụng">—</span>}
              </div></td>
            </tr>,
            statusOpen && mission && renderMissionControl && <tr key={`${team.id}-status`} className="external-teams__form-row"><td colSpan={hasMissions ? 6 : 5}>
              {renderMissionControl(mission.id, team.id, () => done(`Đã cập nhật tiến độ ${team.name}.`))}
            </td></tr>,
          ];
        })}</tbody>
      </ResponsiveTable>
    </div>}
    {positionTeam && <DetailSurface modal open label={`Báo vị trí đội ${positionTeam.name}`} heading={`Báo vị trí ${positionTeam.name}`}
      className="external-team-position-dialog" scrollBody onClose={() => setOpen(null)}>
      <CoordinatorTeamPositionForm teamId={positionTeam.id} teamName={positionTeam.name}
        onSuccess={() => done(`Đã cập nhật vị trí ${positionTeam.name}.`)} />
    </DetailSurface>}
    <Pager page={list.page} hasNext={list.hasNext} loading={list.loading} onPrev={list.prev} onNext={list.next} count={teams.length} noun="đội" />
  </section>;
}
