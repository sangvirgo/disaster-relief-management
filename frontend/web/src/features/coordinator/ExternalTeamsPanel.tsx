import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../../api/client';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { ListNav } from '../../components/ui/Pager';
import { CoordinatorTeamPositionForm } from './CoordinatorTeamPositionForm';
import { toast } from '../../components/toast';
import { ListFilters } from '../../components/ui/ListFilters';
import { label } from '../../i18n/labels';

export type ExternalTeam = {
  id: string; name: string; version: number; availability: 'AVAILABLE' | 'UNAVAILABLE';
  reporting_mode?: string; external_contact_note?: string | null; position: { age_s: number } | null;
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
export function ExternalTeamsPanel({ canReportPosition, onChanged, sosMissions = [], renderMissionControl, renderAssign, eligibleTeams = [], candidatesLoading = false }: {
  eligibleTeams?: ExternalTeam[];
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
  const [cursor, setCursor, prev, page] = useCursorNav<string>('');
  const [assigned, setAssigned] = useState<{ key: string; items: ExternalTeam[] }>({ key: '', items: [] });
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const missionTeamKey = [...new Set(sosMissions.map(mission => mission.team_id))].sort().join(',');
  useEffect(() => {
    let live = true;
    const ids = missionTeamKey ? missionTeamKey.split(',') : [];
    void Promise.all(ids.map(id => api<ExternalTeam>('response', '/teams/' + id))).then(teams => {
      if (live) { setAssigned({ key: missionTeamKey, items: teams.filter(team => team.reporting_mode === 'COORDINATOR') }); setError(''); }
    }).catch(cause => { if (live) setError(cause instanceof Error ? cause.message : 'Chưa tải được đội đang làm nhiệm vụ.'); });
    return () => { live = false; };
  }, [missionTeamKey, revision]);
  const all = [...new Map([...eligibleTeams, ...(assigned.key === missionTeamKey ? assigned.items : [])].map(team => [team.id, team])).values()];
  const filtered = all.filter(team => (!availability || team.availability === availability) &&
    (!search || (team.name + ' ' + (team.external_contact_note ?? '')).toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi'))));
  const start = Number(cursor || 0);
  useEffect(() => { setCursor(''); }, [search, availability, missionTeamKey, setCursor]);
  const list = { items: filtered.slice(start, start + LIST_PAGE_SIZE), loading: candidatesLoading, error, page,
    hasNext: start + LIST_PAGE_SIZE < filtered.length, prev, next: () => setCursor(String(start + LIST_PAGE_SIZE)),
    reload: () => { setRevision(value => value + 1); onChanged(); } };
  const [open, setOpen] = useState<{ teamId: string; kind: 'position' | 'status' } | null>(null);
  const done = (text: string) => { setOpen(null); toast.success(text); list.reload(); };
  const missionByTeam = new Map(sosMissions.map((mission) => [mission.team_id, mission]));

  return <section className="external-teams" aria-labelledby="external-teams-title">
    <div className="external-teams__head">
      <div>
        <h3 id="external-teams-title">Đội ngoài hệ thống</h3>
        <p className="muted">Đội không có tài khoản (công an, quân đội, đội địa phương). Bạn báo vị trí và tiến độ thay đội.</p>
      </div>
      <button type="button" className="icon-button" title="Tải lại" aria-label="Tải lại đội ngoài hệ thống" disabled={list.loading} onClick={list.reload}><span aria-hidden="true">↻</span></button>
    </div>
    <ListFilters search={search} onSearch={setSearch} searchLabel="Tìm đội ngoài hệ thống" searchPlaceholder="Tên đội hoặc đầu mối liên hệ"
      status={availability} onStatus={setAvailability} statusLabel="Tình trạng đội" allLabel="Mọi tình trạng"
      statuses={[['AVAILABLE', 'Sẵn sàng'], ['UNAVAILABLE', 'Tạm ngưng']]} loading={list.loading} />
    {list.error && <p className="notice error" role="alert">{list.error}</p>}
    {list.loading && !list.items.length && <p role="status">Đang tải…</p>}
    {!list.loading && !list.error && !list.items.length && (search || availability) && <p className="external-teams__empty">Không có đội ngoài hệ thống phù hợp với bộ lọc.</p>}
    {!list.loading && !list.error && !list.items.length && !search && !availability && <p className="external-teams__empty">Không có đội ngoài hệ thống đủ điều kiện cho SOS này.</p>}
    {list.items.length > 0 && <div className="external-teams__scroll" role="region" aria-label="Bảng đội ngoài hệ thống" tabIndex={0}>
      <table className="external-teams__table">
        <thead><tr><th scope="col">Đội</th><th scope="col">Sẵn sàng</th><th scope="col">Nhiệm vụ trong SOS</th><th scope="col">Vị trí</th><th scope="col">Thao tác</th></tr></thead>
        <tbody>{list.items.map((team) => {
          const resting = team.availability === 'UNAVAILABLE';
          const fresh = team.position !== null && team.position.age_s <= FRESH_S;
          const mission = missionByTeam.get(team.id);
          const positionOpen = open?.teamId === team.id && open.kind === 'position';
          const statusOpen = open?.teamId === team.id && open.kind === 'status';
          const canReportStatus = Boolean(mission && renderMissionControl);
          return [
            <tr key={team.id}>
              <th scope="row"><span className="external-teams__name">{team.name}</span>
                {team.external_contact_note && <small>{team.external_contact_note}</small>}</th>
              <td>{resting ? <span className="ext-pill">Tạm ngưng</span> : <span className="ext-pill ext-pill--ok">Sẵn sàng</span>}</td>
              <td>{mission ? <span className="ext-pill ext-pill--info">{label(mission.status)}</span>
                : <span className="external-teams__none">Chưa giao</span>}</td>
              <td>{team.position === null ? <span className="ext-pill ext-pill--warn">Chưa có</span>
                : <span className={fresh ? 'external-teams__age' : 'external-teams__age external-teams__age--old'}>{ageText(team.position.age_s)}{fresh ? '' : ' · cũ'}</span>}</td>
              <td><div className="external-teams__actions">
                {!mission && renderAssign && team.availability === 'AVAILABLE' && renderAssign(team, () => done(`Đã giao nhiệm vụ cho ${team.name}.`))}
                {canReportStatus && <button type="button" className="button small" aria-expanded={statusOpen}
                  onClick={() => setOpen(statusOpen ? null : { teamId: team.id, kind: 'status' })}>Báo tiến độ</button>}
                {canReportPosition && <button type="button" className={`button small${!fresh && !resting ? '' : ' secondary'}`} aria-expanded={positionOpen}
                  onClick={() => setOpen(positionOpen ? null : { teamId: team.id, kind: 'position' })}>Báo vị trí</button>}
              </div></td>
            </tr>,
            positionOpen && <tr key={`${team.id}-position`} className="external-teams__form-row"><td colSpan={5}>
              <CoordinatorTeamPositionForm teamId={team.id} teamName={team.name} onSuccess={() => done(`Đã cập nhật vị trí ${team.name}.`)} />
            </td></tr>,
            statusOpen && mission && renderMissionControl && <tr key={`${team.id}-status`} className="external-teams__form-row"><td colSpan={5}>
              {renderMissionControl(mission.id, team.id, () => done(`Đã cập nhật tiến độ ${team.name}.`))}
            </td></tr>,
          ];
        })}</tbody>
      </table>
    </div>}
    <ListNav page={list.page} hasNext={list.hasNext} loading={list.loading} onPrev={list.prev} onNext={list.next} count={list.items.length} noun="đội" />
  </section>;
}
