import { useState, type ReactNode } from 'react';
import { useCursorPages } from '../../api/useCursorPages';
import { LIST_PAGE_SIZE } from '../../api/useCursorNav';
import { Pager } from '../../components/ui/Pager';
import { CoordinatorTeamPositionForm } from './CoordinatorTeamPositionForm';
import { toast } from '../../components/toast';
import { ListFilters } from '../../components/ui/ListFilters';
import { label } from '../../i18n/labels';

export type ExternalTeam = {
  id: string; name: string; version: number; status: 'ACTIVE' | 'INACTIVE'; availability: 'AVAILABLE' | 'UNAVAILABLE';
  reporting_mode: 'COORDINATOR'; external_contact_note?: string | null; position: { age_s: number } | null;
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
export function ExternalTeamsPanel({ canReportPosition, onChanged, sosMissions = [], renderMissionControl, renderAssign, eligibleTeamIds = [], unknownPositionTeamIds = [], candidatesLoading = false }: {
  eligibleTeamIds?: string[];
  unknownPositionTeamIds?: string[];
  candidatesLoading?: boolean;
  /** Only a system-wide coordinator may set a team position; everyone else sees the table read-only. */
  canReportPosition: boolean;
  onChanged: () => void;
  sosMissions?: SosMission[];
  renderMissionControl?: (missionId: string, teamId: string, onSuccess: () => void) => ReactNode;
  /** Assignment dialog for this SOS; shown only for a team with no mission here yet. */
  renderAssign?: (team: ExternalTeam, onSuccess: () => void) => ReactNode;
}) {
  const [search, setSearch] = useState('');
  const [availability, setAvailability] = useState('');
  const query = new URLSearchParams({ reporting_mode: 'COORDINATOR', ...(availability ? { availability } : {}), ...(search.trim() ? { q: search.trim() } : {}) });
  const list = useCursorPages<ExternalTeam>('response', `/teams?${query}`, LIST_PAGE_SIZE);
  const [open, setOpen] = useState<{ teamId: string; kind: 'position' | 'status' } | null>(null);
  const done = (text: string) => { setOpen(null); toast.success(text); list.reload(); onChanged(); };
  const missionByTeam = new Map(sosMissions.map((mission) => [mission.team_id, mission]));

  return <section className="external-teams" aria-labelledby="external-teams-title">
    <div className="external-teams__head">
      <div>
        <h3 id="external-teams-title">Đội ngoài hệ thống</h3>
        <p className="muted">Danh sách gồm mọi đội báo qua điều phối. Nhãn điều kiện cho biết đội có nằm trong nhóm đề xuất của SOS này hay cần kiểm tra thêm.</p>
      </div>
      <button type="button" className="icon-button" title="Tải lại" aria-label="Tải lại đội ngoài hệ thống" disabled={list.loading} onClick={() => { list.reload(); onChanged(); }}><span aria-hidden="true">↻</span></button>
    </div>
    <ListFilters search={search} onSearch={setSearch} searchLabel="Tìm đội ngoài hệ thống" searchPlaceholder="Tên đội hoặc đầu mối liên hệ"
      status={availability} onStatus={setAvailability} statusLabel="Tình trạng đội" allLabel="Mọi tình trạng"
      statuses={[['AVAILABLE', 'Sẵn sàng'], ['UNAVAILABLE', 'Tạm ngưng']]} loading={list.loading} />
    {list.error && <p className="notice error" role="alert">{list.error}</p>}
    {list.loading && !list.items.length && <p role="status">Đang tải…</p>}
    {!list.loading && !list.error && !list.items.length && (search || availability) && <p className="external-teams__empty">Không có đội ngoài hệ thống phù hợp với bộ lọc.</p>}
    {!list.loading && !list.error && !list.items.length && !search && !availability && list.page === 0 && <p className="external-teams__empty">Hệ thống chưa có đội nào được khai báo theo hình thức báo qua điều phối.</p>}
    {list.items.length > 0 && <div className="external-teams__scroll" role="region" aria-label="Bảng đội ngoài hệ thống" tabIndex={0}>
      <table className="external-teams__table">
        <thead><tr><th scope="col">Đội</th><th scope="col">Sẵn sàng</th><th scope="col">Điều kiện SOS</th><th scope="col">Nhiệm vụ trong SOS</th><th scope="col">Vị trí</th><th scope="col" className="external-teams__action-column">Thao tác</th></tr></thead>
        <tbody>{list.items.map((team) => {
          const resting = team.status !== 'ACTIVE' || team.availability === 'UNAVAILABLE';
          const fresh = team.position !== null && team.position.age_s <= FRESH_S;
          const mission = missionByTeam.get(team.id);
          const positionOpen = open?.teamId === team.id && open.kind === 'position';
          const statusOpen = open?.teamId === team.id && open.kind === 'status';
          const canReportStatus = Boolean(mission && ['OFFERED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(mission.status) && renderMissionControl);
          const canAssignMission = !mission && Boolean(renderAssign) && team.status === 'ACTIVE'
            && team.availability === 'AVAILABLE' && Boolean(team.external_contact_note?.trim());
          const canSetPosition = canReportPosition && team.status === 'ACTIVE';
          const actionHint = mission ? 'Đã có nhiệm vụ trong SOS này'
            : team.status !== 'ACTIVE' ? 'Đội ngừng sử dụng'
              : team.availability !== 'AVAILABLE' ? 'Đội đang tạm ngưng'
                : !team.external_contact_note?.trim() ? 'Thiếu đầu mối liên hệ'
                  : !renderAssign ? 'Bạn chưa có quyền giao nhiệm vụ' : 'Chưa có thao tác';
          const eligible = eligibleTeamIds.includes(team.id);
          const needsPosition = unknownPositionTeamIds.includes(team.id);
          const qualificationTitle = 'Đội chưa xuất hiện trong danh sách đề xuất. Có thể do trạng thái đội, nhiệm vụ đang mở, thiếu đầu mối/kỹ năng, vị trí ngoài phạm vi hoặc vị trí GPS chưa mới.';
          return [
            <tr key={team.id}>
              <th scope="row"><span className="external-teams__name">{team.name}</span>
                {team.external_contact_note ? <small>{team.external_contact_note}</small> : <small className="external-teams__missing">Chưa khai báo đầu mối liên hệ</small>}</th>
              <td>{team.status !== 'ACTIVE' ? <span className="ext-pill">Ngừng sử dụng</span>
                : resting ? <span className="ext-pill">Tạm ngưng</span> : <span className="ext-pill ext-pill--ok">Sẵn sàng</span>}</td>
              <td>{mission ? <span className="ext-pill ext-pill--info">Đang xử lý SOS này</span>
                : team.status !== 'ACTIVE' || team.availability !== 'AVAILABLE' ? <span className="ext-pill">Chưa sẵn sàng</span>
                  : candidatesLoading ? <span className="ext-pill">Đang kiểm tra</span>
                : eligible ? <span className="ext-pill ext-pill--ok">Đủ điều kiện</span>
                  : needsPosition ? <span className="ext-pill ext-pill--warn" title="Đội cần vị trí GPS mới trong vòng 30 phút để được đề xuất.">Cần GPS mới</span>
                    : <span className="ext-pill ext-pill--warn" title={qualificationTitle}>Cần kiểm tra</span>}</td>
              <td>{mission ? <span className="ext-pill ext-pill--info">{label(mission.status)}</span>
                : <span className="external-teams__none">Chưa giao</span>}</td>
              <td>{team.position === null ? <span className="ext-pill ext-pill--warn">Chưa có</span>
                : <span className={fresh ? 'external-teams__age' : 'external-teams__age external-teams__age--old'}>{ageText(team.position.age_s)}{fresh ? '' : ' · cũ'}</span>}</td>
              <td className="external-teams__action-column"><div className="external-teams__actions">
                {canAssignMission && renderAssign!(team, () => done(`Đã giao nhiệm vụ cho ${team.name}.`))}
                {canReportStatus && <button type="button" className="button small" aria-expanded={statusOpen}
                  onClick={() => setOpen(statusOpen ? null : { teamId: team.id, kind: 'status' })}>Báo tiến độ</button>}
                {canSetPosition && <button type="button" className={`button small${!fresh && !resting ? '' : ' secondary'}`} aria-expanded={positionOpen}
                  onClick={() => setOpen(positionOpen ? null : { teamId: team.id, kind: 'position' })}>Báo vị trí</button>}
                {!canAssignMission && !canReportStatus && !canSetPosition && <span className="external-teams__action-hint">{actionHint}</span>}
              </div></td>
            </tr>,
            positionOpen && <tr key={`${team.id}-position`} className="external-teams__form-row"><td colSpan={6}>
              <CoordinatorTeamPositionForm teamId={team.id} teamName={team.name} onSuccess={() => done(`Đã cập nhật vị trí ${team.name}.`)} />
            </td></tr>,
            statusOpen && mission && renderMissionControl && <tr key={`${team.id}-status`} className="external-teams__form-row"><td colSpan={6}>
              {renderMissionControl(mission.id, team.id, () => done(`Đã cập nhật tiến độ ${team.name}.`))}
            </td></tr>,
          ];
        })}</tbody>
      </table>
    </div>}
    <Pager page={list.page} hasNext={list.hasNext} loading={list.loading} onPrev={list.prev} onNext={list.next} count={list.items.length} noun="đội" />
  </section>;
}
