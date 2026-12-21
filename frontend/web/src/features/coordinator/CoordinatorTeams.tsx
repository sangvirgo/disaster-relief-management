import { TeamPlateForm } from '../TeamPlateForm';
import { normalizeTeamPhone, validTeamPhone } from '../teams/teamPhone';
import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { Tabs } from '../../components/ui/Tabs';
import { useApproximateAddress } from '../../maps/useApproximateAddress';
import { useEffect, useState } from 'react';
import { fetchAll } from '../../api/fetchAll';
import { useCursorPages } from '../../api/useCursorPages';
import { Pager } from '../../components/ui/Pager';
import { LIST_PAGE_SIZE } from '../../api/useCursorNav';
import { Dropdown } from '../../components/ui/Dropdown';
import { CommandForm } from '../../components/CommandForm';
import { CoordinatorTeamPositionForm } from './CoordinatorTeamPositionForm';
import { label } from '../../i18n/labels';
import type { Me } from '../../auth/session';
import { TeamMembers } from '../volunteer/TeamMembers';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Skeleton } from '../../components/ui/Skeleton';
import { TeamCreateForm, TeamSkillsForm, type Skill } from './TeamSetupForms';
import { DetailSurface } from '../../components/DetailSurface';
import './teams-page.css';
import { toast } from '../../components/toast';
import { ListFilters } from '../../components/ui/ListFilters';

const ignoreManageChange = () => {};

type Team = {
  vehicle_plates?: string[]; vehicle_plate?: string | null;
  id: string; name: string; availability: string; status: string; version: number; skills: string[];
  kind?: string; reporting_mode?: string; external_contact_note?: string | null; contact_phone?: string | null;
  leader_name?: string | null; has_leader?: boolean; leader_phone?: string | null;
  position: { age_s: number; accuracy_m?: number | null; source?: string; location?: { coordinates: [number, number] } } | null;
};
const TEAM_KIND: Record<string, string> = { VOLUNTEER: 'Đội tình nguyện', MILITARY: 'Lực lượng vũ trang', GOVERNMENT: 'Lực lượng chính quyền', OTHER: 'Đơn vị khác' };
const POSITION_SOURCE: Record<string, string> = { GPS: 'GPS của đội', MANUAL_PIN: 'Đội tự ghim', COORDINATOR_REPORTED: 'Điều phối viên cập nhật' };

/** At-a-glance facts for the team dialog. */
function TeamFacts({ team }: { team: Team }) {
  const address = useApproximateAddress(team.position?.location?.coordinates);
  const ready = team.status === 'ACTIVE' && team.availability === 'AVAILABLE';
  const fresh = team.position != null && team.position.age_s <= 1800;
  return <section className="team-facts" aria-label="Tình trạng đội">
    <div className="team-facts__badges">
      <span className={`team-chip ${ready ? 'team-chip--ok' : 'team-chip--off'}`}>{team.status === 'ACTIVE' ? label(team.availability) : label(team.status)}</span>
      {team.kind && <span className="team-chip">{TEAM_KIND[team.kind] ?? 'Đơn vị khác'}</span>}
    </div>
    <dl className="team-facts__grid">
      <div><dt>Vị trí gần nhất</dt><dd className={team.position ? (fresh ? 'is-fresh' : 'is-stale') : 'is-stale'}>
        {address}
        {team.position && <small>{positionAge(team.position.age_s)}</small>}
        {team.position?.source && <small>{POSITION_SOURCE[team.position.source] ?? 'Nguồn khác'}{team.position.accuracy_m ? ` · sai số ~${Math.round(team.position.accuracy_m)} m` : ''}</small>}
      </dd></div>
      {team.external_contact_note && <div className="team-facts__wide"><dt>Đầu mối liên lạc</dt><dd>{team.external_contact_note}</dd></div>}
      <div><dt>Biển số xe</dt><dd>{(team.vehicle_plates?.join(', ') || team.vehicle_plate) || 'Chưa nhập'}</dd></div>
      {team.leader_name && <div><dt>Đội trưởng</dt><dd>{team.leader_name}</dd></div>}
      <div><dt>Số điện thoại đội</dt><dd>{team.contact_phone ? <a href={`tel:${team.contact_phone}`}>{team.contact_phone}</a> : <span className="field-error">Chưa có số điện thoại</span>}</dd></div>
    </dl>
  </section>;
}


function positionAge(ageSeconds: number): string {
  const minutes = Math.max(0, Math.round(ageSeconds / 60));
  const age = minutes < 60 ? `${minutes} phút` : minutes < 1440 ? `${Math.round(minutes / 60)} giờ` : `${Math.round(minutes / 1440)} ngày`;
  return `${ageSeconds > 1800 ? 'Vị trí cũ' : 'Vị trí mới cập nhật'} · ${age} trước`;
}

export function CoordinatorTeams({ user }: { user: Me }) {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [detailTab, setDetailTab] = useState('overview');
  useEffect(() => setDetailTab('overview'), [selectedId]);
  const [mode, setMode] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [externalCreate, setExternalCreate] = useState(false);
  const teamPages = useCursorPages<Team>('response', `/teams?${new URLSearchParams({ ...(status ? { status } : {}), ...(mode ? { reporting_mode: mode } : {}), ...(search ? { q: search } : {}) })}`, LIST_PAGE_SIZE);
  const teams = teamPages.items;

  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [leaderVersionOverride, setLeaderVersionOverride] = useState<{ teamId: string; version: number } | null>(null);
  const [lookupError, setLookupError] = useState('');
  const loading = teamPages.loading;
  const error = teamPages.error || lookupError;
  const selected = teams.find((team) => team.id === selectedId);
  const selectedTeamVersion = selected
    ? Math.max(selected.version, leaderVersionOverride?.teamId === selected.id ? leaderVersionOverride.version : selected.version)
    : 0;
  const visibleTeams = teams;
  const isAdmin = user.grants.some((grant) => grant.role_code === 'ADMIN');
  const canManageExternal = isAdmin || user.grants.some((grant) => grant.role_code === 'COORDINATOR' && grant.scope_type === 'SYSTEM');
  const canReportPosition = user.grants.some((grant) => grant.role_code === 'COORDINATOR' && grant.scope_type === 'SYSTEM');
  const external = selected?.reporting_mode === 'COORDINATOR';

  useEffect(() => {
    let live = true;
    setLookupError('');
    void fetchAll<Skill>('response', '/skills')
      .then((skillRows) => { if (live) setSkills(skillRows); })
      .catch((cause) => { if (live) setLookupError(cause instanceof Error ? cause.message : 'Không tải được danh mục kỹ năng.'); });
    return () => { live = false; };
  }, [revision]);

  const refresh = () => {
    setRevision((current) => current + 1);
    teamPages.reload();
  };
  const refreshAfterTeamChange = (updatedTeamVersion?: number) => {
    if (updatedTeamVersion !== undefined && selected) setLeaderVersionOverride({ teamId: selected.id, version: updatedTeamVersion });
    refresh();
  };
  const closeDetail = () => { setSelectedId(''); setAddMemberOpen(false); };
  return <div className="admin-team-management">
    <Card id="coordinator-team-list" className="coordinator-team-list-card">
      <ListFilters search={search} onSearch={(value) => { setSearch(value); closeDetail(); }} searchLabel="Tìm đội theo tên, đầu mối hoặc thành viên"
        searchPlaceholder="Tên đội, biển số, đầu mối liên hệ hoặc tên/tài khoản thành viên" status={status} onStatus={(value) => { setStatus(value); closeDetail(); }}
        statusLabel="Trạng thái đội" statuses={[['ACTIVE', 'Đang hoạt động'], ['INACTIVE', 'Ngừng sử dụng']]} loading={loading}
        extraActive={Boolean(mode)} onClear={() => setMode('')}
        actions={<>
          <Button type="button" variant="secondary" className="refresh-action" onClick={refresh}>Làm mới</Button>
          {canManageExternal && <Button type="button" variant={isAdmin ? 'secondary' : 'primary'} onClick={() => { setExternalCreate(true); setShowCreate(true); }}>Thêm đội ngoài hệ thống</Button>}
          {isAdmin && <Button type="button" onClick={() => { setExternalCreate(false); setShowCreate(true); }}>Tạo đội</Button>}
        </>}>
        <span className="filter-bar__select" data-static-label>
          <Dropdown value={mode} aria-label="Loại đội" onChange={(event) => { setMode(event.target.value); closeDetail(); }}>
            <option value="">Tất cả loại đội</option><option value="COORDINATOR">Đội báo qua điều phối</option><option value="APP">Đội dùng ứng dụng</option>
          </Dropdown>
        </span>
      </ListFilters>
      <p className="team-list-intro muted"><span><strong>{teams.length}</strong> đội trên trang</span> Hệ thống xét trạng thái sẵn sàng, kỹ năng, khoảng cách và độ mới của GPS khi đề xuất đội xử lý SOS.</p>
      {loading && <Skeleton label="Đang tải đội cứu hộ…" />}
      {error && <div className="notice error" role="alert">{error} <Button type="button" variant="secondary" onClick={refresh}>Thử lại</Button></div>}
      {!loading && teams.length > 0 && <><div className="team-table-scroll"><ResponsiveTable compact={[0, 1, 3, 5]} className="team-table">
        <thead><tr><th scope="col">Tên đội</th><th scope="col">Tình trạng</th><th scope="col">Vị trí</th><th scope="col">Liên hệ</th><th scope="col">Kỹ năng</th><th scope="col" className="team-table-action-head">Thao tác</th></tr></thead>
        <tbody>{visibleTeams.map((team) => <tr key={team.id} className="team-table-row">
          <th scope="row">{team.name}{(team.vehicle_plates?.join(', ') || team.vehicle_plate) && <small>{(team.vehicle_plates?.join(', ') || team.vehicle_plate)}</small>}<small>{team.reporting_mode === 'COORDINATOR' ? 'Đội ngoài hệ thống' : 'Đội dùng ứng dụng'}</small></th>
          <td><span className={`team-status-dot${team.status !== 'ACTIVE' || team.availability !== 'AVAILABLE' ? ' is-inactive' : ''}`} />{team.status === 'ACTIVE' ? label(team.availability) : label(team.status)}</td>
          <td>{team.position ? positionAge(team.position.age_s) : 'Chưa có vị trí'}</td>
          <td>{team.leader_name && <small>Đội trưởng {team.leader_name}</small>}
            {(team.contact_phone || team.leader_phone) ? <a href={`tel:${team.contact_phone || team.leader_phone}`}>{team.contact_phone || team.leader_phone}</a> : 'Chưa có số'}</td>
          <td><div className="team-skill-tags">{skills.length > 0 && skills.every(skill => team.skills.includes(skill.code))
            ? 'Đủ kỹ năng'
            : skills.length > 0 ? skills.filter(skill => !team.skills.includes(skill.code)).map(skill => <span className="chip" key={skill.code}>Thiếu {skill.display_name || label(skill.code)}</span>) : 'Chưa tải được kỹ năng'}</div></td>
          <td><Button type="button" variant="secondary" aria-label={`Xem chi tiết ${team.name}`} onClick={() => setSelectedId(team.id)}>Chi tiết</Button></td>
        </tr>)}</tbody>
      </ResponsiveTable></div><Pager page={teamPages.page} hasNext={teamPages.hasNext} loading={teamPages.loading} onPrev={teamPages.prev} onNext={teamPages.next} count={teams.length} noun="đội" /></>}
      {!loading && !teams.length && !error && teamPages.page === 0 && (search || mode || status
        ? <EmptyState title="Không có đội phù hợp" description="Không có đội nào khớp với bộ lọc hiện tại." />
        : <EmptyState title="Chưa có đội cứu hộ" description="Hiện chưa có đội trong phạm vi quản lý của bạn." />)}
    </Card>
    {canManageExternal && <DetailSurface modal open={showCreate} onClose={() => setShowCreate(false)} label={externalCreate ? 'Thêm đội ngoài hệ thống' : 'Tạo đội cứu hộ'} className="team-create-dialog">
      {showCreate && <TeamCreateForm externalOnly={externalCreate || !isAdmin} skills={skills} onSuccess={() => { setShowCreate(false); toast.success('Đã thêm đội.'); refresh(); }} />}
    </DetailSurface>}
    {selected && <DetailSurface key={`${selected.id}:${selectedTeamVersion}`} modal open protectUnsaved scrollBody onClose={closeDetail} label={`Chi tiết đội ${selected.name}`} heading={selected.name} className="team-detail-dialog">
      <Tabs items={[{id: 'overview', label: 'Tổng quan'}, ...((isAdmin || (external && (canManageExternal || canReportPosition))) ? [{id: 'manage', label: 'Cập nhật đội'}] : []), ...(isAdmin ? [{id: 'members', label: 'Thành viên'}] : [])]} value={detailTab} onChange={setDetailTab} ariaLabel="Chi tiết đội cứu hộ" idBase="team-detail" />
      <div hidden={detailTab !== 'overview'} role="tabpanel" aria-labelledby="team-detail-tab-overview">
      <TeamFacts team={selected} />
      <section><h3>Kỹ năng chuyên môn</h3><div className="team-skill-tags">{selected.skills.length ? selected.skills.map(code => <span className="chip" key={code}>{skills.find(skill => skill.code === code)?.display_name || label(code)}</span>) : 'Chưa khai báo kỹ năng'}</div></section>
      </div>
      <div hidden={detailTab !== 'manage'} role="tabpanel" aria-labelledby="team-detail-tab-manage">
      {external && canManageExternal && <CommandForm key={`profile-${selected.id}-${selectedTeamVersion}`} spec={{
        title: 'Cập nhật đội ngoài hệ thống', successMessage: 'Đã cập nhật thông tin đội ngoài hệ thống.', service: 'response', path: `/teams/${selected.id}`, method: 'PATCH', version: selectedTeamVersion,
        fields: [
          { name: 'name', label: 'Tên đội', required: true, maxLength: 200, initialValue: selected.name },
          { name: 'external_contact_note', label: 'Đầu mối liên hệ', type: 'textarea', required: true, maxLength: 1000, initialValue: selected.external_contact_note ?? '' },
          { name: 'availability', label: 'Khả năng nhận nhiệm vụ', type: 'select', required: true, initialValue: selected.availability,
            options: [{ value: 'AVAILABLE', label: 'Sẵn sàng' }, { value: 'UNAVAILABLE', label: 'Tạm ngưng nhận nhiệm vụ' }] },
        ], 
        build: (values) => ({ name: values.name.trim().normalize('NFC'), external_contact_note: values.external_contact_note.trim().normalize('NFC'),
          ...(values.availability !== selected.availability ? { availability: values.availability } : {}),
        }),
      }} onSuccess={refresh} onStale={refresh} />}
      {(isAdmin || (external && canManageExternal)) && <TeamPlateForm team={selected} version={selectedTeamVersion} refresh={refresh} />}
      {(external ? isAdmin || canManageExternal : isAdmin && !selected.leader_phone) && <CommandForm key={`contact-${selected.id}-${selectedTeamVersion}`} spec={{
        title: 'Số điện thoại đội cứu hộ', successMessage: 'Đã cập nhật số điện thoại của đội.', service: 'response',
        path: `/teams/${selected.id}`, method: 'PATCH', version: selectedTeamVersion,
        fields: [{
          name: 'contact_phone', label: 'Số điện thoại chia sẻ khi theo dõi SOS', initialValue: selected.contact_phone ?? '',
          validate: validTeamPhone, patternMessage: 'Nhập từ 8 đến 15 chữ số, có thể bắt đầu bằng dấu +.',
          hintFor: () => 'Người theo dõi SOS thấy số này sau khi đội nhận nhiệm vụ. Để trống để gỡ số đang chia sẻ.',
        }],
        build: (values) => ({ contact_phone: normalizeTeamPhone(values.contact_phone) || null }),
      }} onSuccess={refresh} onStale={refresh} />}
      {selected.has_leader && (isAdmin || (external && canManageExternal)) && <CommandForm key={`leader-phone-${selected.id}-${selectedTeamVersion}`} spec={{
        title: 'Số điện thoại đội trưởng', successMessage: 'Đã cập nhật số điện thoại đội trưởng.', service: 'response',
        path: `/teams/${selected.id}`, method: 'PATCH', version: selectedTeamVersion,
        fields: [{
          name: 'leader_phone', label: 'Số điện thoại đội trưởng', initialValue: selected.leader_phone ?? '',
          validate: validTeamPhone, patternMessage: 'Nhập từ 8 đến 15 chữ số, có thể bắt đầu bằng dấu +.',
          hintFor: () => external ? 'Số này hiển thị cho điều phối viên khi chọn đội. Để trống để gỡ số.'
            : 'Đây cũng là số của đội: điều phối viên và người theo dõi SOS nhìn thấy số này.',
        }],
        build: (values) => ({ leader_phone: normalizeTeamPhone(values.leader_phone) || null }),
      }} onSuccess={refresh} onStale={refresh} />}
      {(isAdmin || (external && canManageExternal)) ? <TeamSkillsForm key={`skills-${selected.id}-${selectedTeamVersion}`} teamId={selected.id} version={selectedTeamVersion} current={selected.skills} skills={skills} onSuccess={refresh} /> : <section><h3>Kỹ năng của đội</h3><div className="team-skill-tags">{selected.skills.length ? selected.skills.map(code => <span className="chip" key={code}>{skills.find(skill => skill.code === code)?.display_name || label(code)}</span>) : 'Chưa khai báo kỹ năng'}</div></section>}
      {external && canReportPosition && selected.status === 'ACTIVE' && <section className="team-member-section"><h3 className="section-heading">Báo vị trí đội</h3>
        <CoordinatorTeamPositionForm teamId={selected.id} teamName={selected.name} onSuccess={refresh} />
      </section>}
      {external && canManageExternal && <section className="team-member-section">
        <p>Ngừng sử dụng sẽ gỡ đội khỏi danh sách giao mới và giữ nguyên lịch sử. Đội còn nhiệm vụ đang mở phải được xử lý trước.</p>
        <CommandForm key={`status-${selected.id}-${selectedTeamVersion}`} spec={{
          title: selected.status === 'ACTIVE' ? 'Ngừng sử dụng đội' : 'Khôi phục đội', successMessage: null,
          tone: selected.status === 'ACTIVE' ? 'danger' : 'secondary', hideTitle: true,
          service: 'response', path: `/teams/${selected.id}`, method: 'PATCH', version: selectedTeamVersion,
          warning: selected.status === 'ACTIVE' ? `Ngừng sử dụng đội ${selected.name}? Lịch sử vẫn được giữ lại.` : `Khôi phục đội ${selected.name}?`,
          build: () => ({ status: selected.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }),
        }} onSuccess={() => { toast.success('Đã cập nhật trạng thái đội.'); closeDetail(); refresh(); }} onStale={refresh} />
      </section>}
      </div>
      {isAdmin && <section hidden={detailTab !== 'members'} role="tabpanel" aria-labelledby="team-detail-tab-members" className="team-member-section" aria-label="Thành viên đội">
        <TeamMembers key={`${selected.id}-${revision}`} teamId={selected.id} teamVersion={selectedTeamVersion} canTransferLeader={isAdmin} readOnly={!isAdmin} onManageChange={ignoreManageChange} addOpen={addMemberOpen}
          onOpenAdd={() => setAddMemberOpen(true)} onCloseAdd={() => { setAddMemberOpen(false); refresh(); }} onTeamChanged={(version) => refreshAfterTeamChange(version)} />
      </section>}
    </DetailSurface>}
  </div>;
}
