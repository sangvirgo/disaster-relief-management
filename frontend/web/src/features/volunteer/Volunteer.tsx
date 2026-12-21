import { TeamPlateForm } from '../TeamPlateForm';
import { useVisibleRefresh } from '../../api/useVisibleRefresh';
import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { Button } from '../../components/ui/Button';
import { BackLink } from '../../components/BackLink';
import { PriorityBadge } from '../../components/PriorityBadge';
import { RoutedMissionPanel } from '../coordinator/RoutedMissionPanel';
import { missionCode } from '../coordinator/missionCode';
import { noticeSubtitle, noticeTitle } from './noticeDisplay';
import { MissionQuickActions } from './MissionQuickActions';
import { NOTICES_UPDATED, useAccountChanges } from '../../app/useUnreadNoticeCount';
import { hasVolunteerTeam, MISSIONS_UPDATED } from '../../app/useVolunteerMissionCount';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { EvidenceGallery } from '../../components/EvidenceGallery';
import { api, ApiError, newCommandKey } from '../../api/client';
import { fetchAll } from '../../api/fetchAll';
import { useCursorNav, LIST_PAGE_SIZE } from '../../api/useCursorNav';
import { ListNav } from '../../components/ui/Pager';
import { DetailRecordTable } from '../../components/ui/DetailRecordTable';
import { label, timeLabel } from '../../i18n/labels';
import { MissionEvidenceUpload } from './MissionEvidenceUpload';
import type { components as ResponseComponents } from '../../api/generated/response';
import { googleMapsDirectionsUrl } from '../../maps/googleMaps';
import { MissionRouteMap } from '../../maps/MissionRouteMap';
import { LocationPicker, type Point } from '../../maps/LocationPicker';
import { confirmAction } from '../../components/confirmAction';
import { Tabs } from '../../components/ui/Tabs';
import { useUrlView } from '../../app/useUrlView';
import { useUrlRecord } from '../../app/useUrlRecord';
import { useUnsavedWork } from '../../app/useUnsavedWork';
import { readMissionDraft, writeMissionDraft, clearMissionDraft } from './missionDraft';
import { shouldPollMissionDetail } from './missionDetailPolling';
import { missionDetailViews, missionViews, noticeViews } from '../../app/routeViews';
import { TeamMembers } from './TeamMembers';
import { MissionSupplyPanel } from '../supply/MissionSupplyPanel';
import { TeamSkillsForm, type Skill } from '../coordinator/TeamSetupForms';
import { useApproximateAddress } from '../../maps/useApproximateAddress';
import '../coordinator/teams-page.css';
import './volunteer-missions.css';
import './mission-refinements.css';
import './mission-field-layout.css';
import './volunteer-team.css';
import './notices.css';
import { toast } from '../../components/toast';
import { ListFilters } from '../../components/ui/ListFilters';
import { AuditDateRangePicker, type DateRangeValue } from '../admin/AuditDateRangePicker';
import '../admin/admin-audit.css';

function missionDayIso(day: string, after = false): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year!, month! - 1, date! + (after ? 1 : 0)).toISOString();
}

type PriorityLevel = 'P1' | 'P2' | 'P3' | 'P4';
const priorityDescriptions: Record<PriorityLevel, string> = {
  P1: 'Rất khẩn cấp',
  P2: 'Nguy cơ cao',
  P3: 'Cần ưu tiên',
  P4: 'Theo dõi thông thường',
};

type Mission = ResponseComponents['schemas']['MissionView'] & {
  is_routed?: boolean;
  mission_kind?: string | null;
  priority?: PriorityLevel | null;
  tracking_code?: string | null;
  reporter_outcome?: { event_type: 'REPORTER_SENT_BY_MISTAKE' | 'REPORTER_SAFE'; occurred_at: string };
};
type MissionDetail = ResponseComponents['schemas']['MissionDetail'] & {
  is_routed?: boolean;
  mission_kind?: string | null;
  priority?: PriorityLevel | null;
  tracking_code?: string | null;
  reporter_outcome?: { event_type: 'REPORTER_SENT_BY_MISTAKE' | 'REPORTER_SAFE'; occurred_at: string };
};
type Team = {
  vehicle_plates?: string[]; vehicle_plate?: string | null;
  id: string;
  name: string;
  version: number;
  kind: string;
  reporting_mode: string;
  availability: string;
  status: string;
  busy: boolean;
  skills: string[];
  position: null | {
    age_s: number;
    accuracy_m: number | null;
    source: string;
    location?: { type: 'Point'; coordinates: [number, number] };
  };
};
type TeamDetailTab = 'overview' | 'members' | 'location';
const teamDetailViews = ['overview', 'members', 'location'] as const;
const teamDetailTabs: { id: TeamDetailTab; label: string }[] = [
  { id: 'overview', label: 'Tổng quan' },
  { id: 'members', label: 'Thành viên' },
  { id: 'location', label: 'Vị trí' },
];
type MissionDetailTab = typeof missionDetailViews[number];
const missionDetailTabs: { id: MissionDetailTab; label: string }[] = [
  { id: 'overview', label: 'Thực hiện' },
  { id: 'evidence', label: 'Ảnh và video' },
  { id: 'history', label: 'Lịch sử' },
];
type Notice = ResponseComponents['schemas']['Notice'];

function positionAge(ageSeconds: number): string {
  if (ageSeconds < 3600) return `${Math.max(1, Math.round(ageSeconds / 60))} phút`;
  if (ageSeconds < 86400) return `${Math.round(ageSeconds / 3600)} giờ`;
  return `${Math.round(ageSeconds / 86400)} ngày`;
}

export function Notices({ onOpenMission, onOpenRequest, onTrackCode, onRoleGranted }: {
  onOpenMission?: (missionId: string) => void;
  onOpenRequest?: (requestId: string) => void;
  onTrackCode?: (trackingCode: string) => void;
  onRoleGranted?: () => void;
}) {
  const [items, setItems] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(true);
  const [cursor, setCursor, prevPage, pageIndex] = useCursorNav<string>('');
  const [next, setNext] = useState('');
  const [error, setError] = useState('');
  const [filter, setFilter] = useUrlView('view', noticeViews, 'unread');
  const [noticeSearch, setNoticeSearch] = useState('');
  const activeFilter = useRef(filter);
  activeFilter.current = filter;
  const [revision, setRevision] = useState(0);
  useAccountChanges(setRevision);
  const [markingAll, setMarkingAll] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const pendingReads = useRef(new Set<string>());
  const [readingIds, setReadingIds] = useState<string[]>([]);
  const [invitationBusyId, setInvitationBusyId] = useState('');

  useEffect(() => {
    const resetPage = () => setCursor('');
    window.addEventListener('popstate', resetPage);
    return () => window.removeEventListener('popstate', resetPage);
  }, [setCursor]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
    if (cursor) params.set('cursor', cursor);
    if (filter !== 'all') params.set('unread', filter === 'unread' ? 'true' : 'false');
    if (noticeSearch) params.set('q', noticeSearch);
    const path = `/notices${params.size ? `?${params}` : ''}`;

    api<{ items: Notice[]; cursor?: string; unread_count: number }>('response', path)
      .then((value) => {
        if (live) {
          setUnreadCount(value.unread_count);
          setItems([...value.items].sort((a, b) => Number(Boolean(a.read_at)) - Number(Boolean(b.read_at)) || Date.parse(b.created_at) - Date.parse(a.created_at) || b.id.localeCompare(a.id)));
          setNext(value.cursor || '');
        }
      })
      .catch((cause) => {
        if (live) setError(cause instanceof Error ? cause.message : 'Không thể tải thông báo.');
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [cursor, filter, noticeSearch, revision]);

  async function markRead(id: string) {
    if (pendingReads.current.has(id)) return false;
    pendingReads.current.add(id);
    setReadingIds(current => [...current, id]);
    setError('');
    try {
      const result = await api<{ id: string; read_at: string }>('response', `/notices/${id}/read`, {
        method: 'POST',
        idempotencyKey: newCommandKey(),
      });
      window.dispatchEvent(new Event(NOTICES_UPDATED));
      setUnreadCount(count => Math.max(0, count - 1));
      setItems(current => activeFilter.current === 'unread'
        ? current.filter(item => item.id !== result.id)
        : current.map(item => item.id === result.id ? { ...item, read_at: result.read_at } : item)
          .sort((a, b) => Number(Boolean(a.read_at)) - Number(Boolean(b.read_at)) || Date.parse(b.created_at) - Date.parse(a.created_at)));
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể đánh dấu đã đọc.');
      return false;
    } finally {
      pendingReads.current.delete(id);
      setReadingIds(current => current.filter(value => value !== id));
    }
  }

  async function openNotice(item: Notice, open: () => void) {
    if (item.read_at || await markRead(item.id)) open();
  }

  async function respondInvitation(item: Notice, action: 'accept' | 'decline') {
    const invitationId = typeof item.payload.invitation_id === 'string' ? item.payload.invitation_id : '';
    if (!invitationId || invitationBusyId) return;
    setInvitationBusyId(invitationId);
    setError('');
    try {
      await api('response', `/teams/invitations/${invitationId}/${action}`, {
        method: 'POST',
        idempotencyKey: newCommandKey(),
      });
      const nextStatus = action === 'accept' ? 'ACCEPTED' : 'DECLINED';
      const nowIso = new Date().toISOString();
      if (!item.read_at) setUnreadCount(count => Math.max(0, count - 1));
      setItems((current) =>
        activeFilter.current === 'unread'
          ? current.filter((entry) => entry.id !== item.id)
          : current.map((entry) =>
              entry.id === item.id
                ? { ...entry, read_at: entry.read_at || nowIso, payload: { ...entry.payload, status: nextStatus } }
                : entry,
            ).sort((a, b) => Number(Boolean(a.read_at)) - Number(Boolean(b.read_at)) || Date.parse(b.created_at) - Date.parse(a.created_at)),
      );
      window.dispatchEvent(new Event(NOTICES_UPDATED));
      if (action === 'accept') {
        const teamName = typeof item.payload.team_name === 'string' ? item.payload.team_name : 'đội cứu hộ';
        toast.success(`Đã gia nhập đội cứu hộ ${teamName} và được cấp quyền Tình nguyện viên.`);
        onRoleGranted?.();
      } else {
        toast.info('Đã từ chối lời mời gia nhập đội cứu hộ.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa thể phản hồi lời mời gia nhập đội.');
    } finally {
      setInvitationBusyId('');
    }
  }

  function noticeDestination(item: Notice): { label: string; open: () => void } | null {
    if (onOpenMission && typeof item.payload.mission_id === 'string') return { label: 'Xem nhiệm vụ', open: () => onOpenMission(item.payload.mission_id as string) };
    if (typeof item.payload.draft_id === 'string') return { label: 'Mở nhiệm vụ đã chuẩn bị', open: () => {
      const url = new URL(location.href); url.searchParams.set('mission_draft', String(item.payload.draft_id)); location.assign(url.toString());
    } };
    if (onOpenRequest && typeof item.payload.request_id === 'string') return { label: 'Mở hồ sơ SOS', open: () => onOpenRequest(item.payload.request_id as string) };
    if (onTrackCode && typeof item.payload.tracking_code === 'string') return { label: 'Xem tiến độ SOS', open: () => onTrackCode(item.payload.tracking_code as string) };
    return null;
  }

  async function markAllRead() {
    setError('');
    setMarkingAll(true);
    try {
      const { count } = await api<{ count: number }>('response', '/notices/read-all', {
        method: 'POST', idempotencyKey: newCommandKey(),
      });
      setUnreadCount(0);
      if (count) toast.success(`Đã đánh dấu đã đọc ${count} thông báo.`);
      else toast.info('Không còn thông báo chưa đọc.');
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Chưa thể đánh dấu tất cả đã đọc.');
    } finally {
      window.dispatchEvent(new Event(NOTICES_UPDATED));
      setMarkingAll(false);
      setCursor('');
      setRevision((value) => value + 1);
    }
  }

  return (
    <section className="card volunteer-notices">
      <ListFilters search={noticeSearch} onSearch={(value) => { setNoticeSearch(value); setCursor(''); }} searchLabel="Tìm thông báo theo mã SOS"
        searchPlaceholder="Mã SOS liên quan" loading={loading || markingAll || readingIds.length > 0}
        status={filter === 'all' ? '' : filter} statusLabel="Trạng thái đọc" allLabel="Tất cả trạng thái"
        statuses={[['unread', 'Chưa đọc'], ['read', 'Đã đọc']]}
        onStatus={(value) => { setFilter(value === 'read' || value === 'unread' ? value : 'all'); setCursor(''); }}
        actions={unreadCount > 0 && <Button type="button" variant="secondary" size="sm"
          loading={markingAll} disabled={loading || readingIds.length > 0} onClick={markAllRead}>
          {markingAll ? 'Đang đánh dấu…' : 'Đánh dấu tất cả đã đọc'}
        </Button>} />
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {loading && <p role="status">Đang tải thông báo…</p>}
      {!loading && !items.length && !error && (
        <div className="empty">Chưa có thông báo trong mục này.</div>
      )}
      {items.length > 0 && <div className="workspace-table-scroll"><ResponsiveTable compact={[0, 1, 3]} className="workspace-table notice-table">
        <thead><tr><th scope="col">Thông báo</th><th scope="col">Trạng thái</th><th scope="col">Thời điểm</th><th scope="col">Thao tác</th></tr></thead>
        <tbody>{items.map((item) => {
          const destination = noticeDestination(item);
          return <tr className={item.read_at ? '' : 'workspace-table__unread'} key={item.id}>
          <th scope="row">{noticeTitle(item.notice_type, typeof item.payload.text_code === 'string' ? item.payload.text_code : undefined)}
            <small>{noticeSubtitle(item.payload, missionCode)}</small></th>
          <td><span className={`notice-read-status ${item.read_at ? 'notice-read-status--read' : 'notice-read-status--unread'}`}>{item.read_at ? 'Đã đọc' : 'Chưa đọc'}</span></td>
          <td className="workspace-table__time"><time dateTime={item.created_at}>{timeLabel(item.created_at)}</time></td>
          <td><div className="workspace-table__actions">
            {item.notice_type === 'TEAM_INVITATION' && typeof item.payload.invitation_id === 'string' && (item.payload.status === 'PENDING' || !item.payload.status) && (
              <div style={{ display: 'inline-flex', alignItems: 'stretch', gap: 8, flexWrap: 'nowrap' }}>
                <button type="button" className="button primary" style={{ whiteSpace: 'nowrap', minHeight: 38, padding: '8px 14px', fontSize: 13 }} disabled={Boolean(invitationBusyId) || markingAll} onClick={() => void respondInvitation(item, 'accept')}>
                  {invitationBusyId === item.payload.invitation_id ? 'Đang xử lý…' : 'Đồng ý gia nhập'}
                </button>
                <button type="button" className="button danger" style={{ whiteSpace: 'nowrap', minHeight: 38, padding: '8px 14px', fontSize: 13 }} disabled={Boolean(invitationBusyId) || markingAll} onClick={() => void respondInvitation(item, 'decline')}>
                  Từ chối
                </button>
              </div>
            )}
            {destination && <button type="button" className="button secondary" disabled={markingAll || readingIds.includes(item.id)} onClick={() => void openNotice(item, destination.open)}>{destination.label}</button>}
            {!destination && !item.read_at && item.notice_type !== 'TEAM_INVITATION' && <button type="button" className="button secondary" disabled={loading || markingAll || readingIds.includes(item.id)} onClick={() => markRead(item.id)}>Đánh dấu đã đọc</button>}
          </div></td>
        </tr>; })}</tbody>
      </ResponsiveTable></div>}
      <ListNav page={pageIndex} hasNext={Boolean(next)} loading={loading || markingAll || readingIds.length > 0} onPrev={prevPage} onNext={() => next && setCursor(next)} count={items.length} noun="thông báo" />
    </section>
  );
}

const noTeamMessage = 'Bạn chưa thuộc đội cứu hộ. Hãy liên hệ đội trưởng hoặc điều phối viên và cung cấp tên đăng nhập để được thêm vào đội.';

export function Volunteer({ page, currentUserId, currentUsername = '', sharingTeamId = '', sharingMessage = '', onToggleSharing }: {
  page: string; currentUserId: string; currentUsername?: string; sharingTeamId?: string; sharingMessage?: string;
  onToggleSharing?: (teamId: string) => void;
}) {
  const isTeam = page === 'team';
  const [items, setItems] = useState<Mission[] | Team[]>([]);
  const [loading, setLoading] = useState(true);
  const [cursor, setCursor, prevPage, pageIndex] = useCursorNav<string>('');
  const [next, setNext] = useState('');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  // Selected mission and detailed state
  const [selectedMission, setSelectedMission] = useState<Mission | null>(null);
  const [missionId, selectMissionId] = useUrlRecord('mission_id');
  const [missionDetailTab, setMissionDetailTab] = useUrlView('mission_tab', missionDetailViews, 'overview');
  const [missionSelectionRevision, setMissionSelectionRevision] = useState(0);
  const [missionDetail, setMissionDetail] = useState<MissionDetail | null>(null);
  const missionSupplyRef = useRef<HTMLDivElement | null>(null);
  const missionActionRef = useRef<HTMLDivElement | null>(null);
  const missionCardRef = useRef<HTMLElement | null>(null);
  const missionListRef = useRef<HTMLElement | null>(null);
  const missionHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const teamHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const [missionLoading, setMissionLoading] = useState(false);
  const [actionMessage, setActionMessage] = useState('');
  const [supplyCompletion, setSupplyCompletion] = useState<{ missionId: string; blocked: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  // Form states for mission actions
  const [declineReason, setDeclineReason] = useState('');
  const [showDeclineForm, setShowDeclineForm] = useState(false);
  const [progressNote, setProgressNote] = useState('');
  const [outcomeNote, setOutcomeNote] = useState('');
  const [missionFormTouched, setMissionFormTouched] = useState<Record<string, boolean>>({});
  const [missionFormAttempted, setMissionFormAttempted] = useState<Record<string, boolean>>({});
  const declineReasonError = !declineReason.trim() ? 'Lý do từ chối nhiệm vụ là bắt buộc.'
    : declineReason.length > 2000 ? 'Lý do từ chối không được vượt quá 2.000 ký tự.' : '';
  const outcomeNoteError = !outcomeNote.trim() ? 'Ghi chú kết quả nhiệm vụ là bắt buộc.'
    : outcomeNote.length > 2000 ? 'Ghi chú kết quả không được vượt quá 2.000 ký tự.' : '';
  const progressNoteError = !progressNote.trim() ? 'Lý do không thể tiếp cận hoặc thất bại là bắt buộc.'
    : progressNote.length > 2000 ? 'Lý do không được vượt quá 2.000 ký tự.' : '';
  const [showCompleteForm, setShowCompleteForm] = useState(false);
  const [showFailForm, setShowFailForm] = useState(false);
  const [draftScope, setDraftScope] = useState('');
  const [draftRestored, setDraftRestored] = useState(false);
  const [draftSaved, setDraftSaved] = useState(true);
  useEffect(() => {
    setDeclineReason('');
    setMissionFormTouched({});
    setMissionFormAttempted({});
  }, [selectedMission?.id, missionSelectionRevision]);
  const [evidencePending, setEvidencePending] = useState(false);
  const [evidenceUnsent, setEvidenceUnsent] = useState(false);

  const [noTeam, setNoTeam] = useState<boolean | null>(null);
  // Team management state
  const [selectedTeam, setSelectedTeam] = useState<Team | null>(null);
  const [teamSelectionRevision, setTeamSelectionRevision] = useState(0);
  const [teamRevision, refreshTeam] = useState(0);
  useAccountChanges(refreshTeam);
  const [teamLoading, setTeamLoading] = useState(false);
  const [canManageTeam, setCanManageTeam] = useState(false);
  const [manageableTeamIds, setManageableTeamIds] = useState<Set<string>>(new Set());
  const [teamSkillsCatalog, setTeamSkillsCatalog] = useState<Skill[]>([]);
  const [teamSkillsError, setTeamSkillsError] = useState('');
  useEffect(() => {
    if (!isTeam) return;
    let live = true;
    setTeamSkillsError('');
    fetchAll<Skill>('response', '/skills').then(skills => { if (live) setTeamSkillsCatalog(skills); })
      .catch(cause => { if (live) setTeamSkillsError(cause instanceof Error ? cause.message : 'Chưa tải được danh mục kỹ năng.'); });
    return () => { live = false; };
  }, [isTeam, revision]);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [teamPoint, setTeamPoint] = useState<Point | null>(null);
  const [teamAccuracy, setTeamAccuracy] = useState<number | null>(null);
  const [teamMessage, setTeamMessage] = useState('');
  const [teamDetailTab, setTeamDetailTab] = useUrlView('team_tab', teamDetailViews, 'overview');
  const [missionFilter, setMissionFilter] = useUrlView('view', missionViews, 'all');
  const [listSearch, setListSearch] = useState('');
  const [missionDateDraft, setMissionDateDraft] = useState<DateRangeValue>({ from: '', to: '' });
  const [missionDateFilter, setMissionDateFilter] = useState<DateRangeValue>({ from: '', to: '' });
  const [missionDateError, setMissionDateError] = useState('');

  useEffect(() => {
    if (!isTeam || !selectedTeam?.id) return;
    const teamId = selectedTeam.id;
    let live = true;
    setTeamLoading(true);
    api<Team>('response', `/teams/${teamId}`).then((team) => {
      if (live) setSelectedTeam(current => current?.id === teamId ? { ...current, ...team } : current);
    }).catch((cause) => {
      if (live) {
        setCanManageTeam(false);
        setTeamMessage(cause instanceof Error ? cause.message : 'Không thể tải trạng thái mới nhất của đội.');
      }
    }).finally(() => { if (live) setTeamLoading(false); });
    return () => { live = false; };
  }, [isTeam, selectedTeam?.id, revision, teamSelectionRevision, teamRevision]);

  const commandKeyRef = useRef<string | null>(null);
  useEffect(() => {
    setDraftScope('');
    commandKeyRef.current = null;
    setShowDeclineForm(false);
    setShowCompleteForm(false);
    setShowFailForm(false);
    setDeclineReason('');
    setProgressNote('');
    setOutcomeNote('');
    setEvidencePending(false);
    setEvidenceUnsent(false);
  }, [missionId]);

  useVisibleRefresh(
    !busy && !loading && !missionId && (isTeam || noTeam === true) && !listSearch && !cursor
      ? [currentUserId, page, selectedTeam?.id, revision].join(':') : null,
    () => api<{ items: Team[] }>('response', '/teams?' + new URLSearchParams({
      limit: String(LIST_PAGE_SIZE), member_user_id: currentUserId,
    })),
    ({ items: teams }) => {
      const current = teams.find(team => team.id === selectedTeam?.id);
      if (selectedTeam && !current) {
        if (sharingTeamId === selectedTeam.id) onToggleSharing?.(selectedTeam.id);
        setSelectedTeam(null);
        setAddMemberOpen(false);
        setCanManageTeam(false);
        setManageableTeamIds(new Set());
        setTeamPoint(null);
      }
      if (noTeam !== !teams.length || (selectedTeam && !current) ||
          (current && current.version !== selectedTeam?.version)) {
        setRevision(value => value + 1);
      }
    },
  );

  // Load list of missions or teams
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    if (!cursor) setItems([]);
    const path = isTeam ? '/teams' : '/missions/mine';
    const params = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
    if (!isTeam && missionFilter !== 'all') params.set('view', missionFilter);
    if (!isTeam && missionDateFilter.from) params.set('from', missionDayIso(missionDateFilter.from));
    if (!isTeam && missionDateFilter.to) params.set('to', missionDayIso(missionDateFilter.to, true));
    if (isTeam) params.set('member_user_id', currentUserId);
    if (listSearch) params.set('q', listSearch);
    if (cursor) params.set('cursor', cursor);
    (async () => {
      if (!isTeam) {
        const hasTeam = await hasVolunteerTeam(currentUserId);
        if (!live || !hasTeam) { if (live) setNoTeam(true); return { items: [] as Mission[], cursor: '' }; }
        if (live) setNoTeam(false);
      }
      return api<{ items: Mission[] | Team[]; cursor?: string }>('response', `${path}?${params}`);
    })()
      .then((value) => {
        if (live) {
          if (isTeam) {
            const teams = value.items as Team[];
            if (!listSearch && !cursor) setNoTeam(!teams.length);
            setItems(teams);
            if (!cursor && teams.length === 1 && !value.cursor) {
              setSelectedTeam(current => current?.id === teams[0].id ? current : teams[0]);
            }
          }
          else setItems((value.items as Mission[]).sort((a, b) =>
            Date.parse(b.created_at) - Date.parse(a.created_at)
          ));
          setNext(value.cursor || '');
        }
      })
      .catch((cause) => {
        if (live) {
          const message = cause instanceof Error ? cause.message : 'Không thể tải dữ liệu.';
          if (!isTeam && cause instanceof ApiError && cause.code === 'FORBIDDEN') {
            setNoTeam(true);
            setItems([]);
            setNext('');
          } else setError(message);
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [isTeam, cursor, revision, missionFilter, listSearch, missionDateFilter, currentUserId]);

  // A newly assigned mission appears on its own: quietly re-read the first page while the list is showing.
  useEffect(() => {
    if (isTeam || missionId || cursor || noTeam !== false) return;
    let live = true;
    const params = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
    if (missionFilter !== 'all') params.set('view', missionFilter);
    if (missionDateFilter.from) params.set('from', missionDayIso(missionDateFilter.from));
    if (missionDateFilter.to) params.set('to', missionDayIso(missionDateFilter.to, true));
    if (listSearch) params.set('q', listSearch);
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      hasVolunteerTeam(currentUserId).then(hasTeam => {
        if (!live) return;
        if (!hasTeam) {
          setNoTeam(true);
          setItems([]);
          setNext('');
          return;
        }
        return api<{ items: Mission[]; cursor?: string }>('response', `/missions/mine?${params}`);
      })
        .then((value) => {
          if (!live || !value) return;
          setItems(value.items.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));
          setNext(value.cursor || '');
        })
        .catch(() => undefined);
    }, 8000);
    return () => { live = false; window.clearInterval(timer); };
  }, [isTeam, missionId, cursor, noTeam, missionFilter, listSearch, missionDateFilter, currentUserId]);

  useEffect(() => {
    if (!isTeam) return;
    let live = true;
    const teams = items as Team[];
    Promise.all(teams.map(async (team) => {
      try {
        const page = await api<{ can_manage_members: boolean }>('response', `/teams/${team.id}/members?limit=1`);
        return page.can_manage_members ? team.id : null;
      } catch { return null; }
    })).then((ids) => { if (live) setManageableTeamIds(new Set(ids.filter((id): id is string => Boolean(id)))); });
    return () => { live = false; };
  }, [isTeam, items]);

  // Load mission details on selection
  useEffect(() => {
    if (isTeam || !missionId) {
      setMissionDetail(null);
      return;
    }
    let live = true;
    setMissionLoading(true);
    setActionMessage('');
    let timer: number | undefined;
    const reload = async (initial: boolean) => {
      let keepPolling = true;
      try {
        if (!initial && document.hidden) return;
        const detail = await api<MissionDetail>('response', `/missions/${encodeURIComponent(missionId)}`);
        if (!live) return;
        setMissionDetail(detail);
        setSelectedMission(detail);
        keepPolling = shouldPollMissionDetail(detail.is_routed, detail.status);
        if (!initial && !keepPolling) setRevision(value => value + 1);
      } catch (cause) {
        if (live && initial) setActionMessage(cause instanceof Error ? cause.message : 'Không thể tải chi tiết nhiệm vụ.');
      } finally {
        if (live && initial) setMissionLoading(false);
        if (live && keepPolling) timer = window.setTimeout(() => void reload(false), 8000);
      }
    };
    void reload(true);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [isTeam, missionId, revision, missionSelectionRevision]);

  useEffect(() => {
    if (isTeam || !selectedMission?.id) return;
    missionCardRef.current?.scrollIntoView({ behavior: 'instant', block: 'start' });
    missionHeadingRef.current?.focus({ preventScroll: true });
  }, [isTeam, selectedMission?.id, missionSelectionRevision]);

  function refreshAll() {
    setRevision((val) => val + 1);
    commandKeyRef.current = null;
    window.dispatchEvent(new Event(MISSIONS_UPDATED));
    window.dispatchEvent(new Event(NOTICES_UPDATED));
  }

  function clearMissionForm() {
    if (missionId) clearMissionDraft(currentUserId, missionId);
    setDraftRestored(false);
    setShowDeclineForm(false);
    setShowCompleteForm(false);
    setShowFailForm(false);
    setDeclineReason('');
    setMissionFormTouched({});
    setMissionFormAttempted({});
    setProgressNote('');
    setOutcomeNote('');
  }

  function selectMission(mission: Mission) {
    selectMissionId(mission.id, { mission_tab: 'overview' });
    setMissionDetailTab('overview');
    if (selectedMission?.id === mission.id) {
      window.requestAnimationFrame(() => {
        if (window.matchMedia('(max-width: 1180px)').matches) {
          missionCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        document.getElementById('volunteer-mission-tab-overview')?.focus();
      });
      return;
    }
    setSelectedMission(mission);
    setMissionSelectionRevision(value => value + 1);
    setMissionDetail(null);
    setActionMessage('');
    setShowDeclineForm(false);
    setShowCompleteForm(false);
    setShowFailForm(false);
    setProgressNote('');
    setOutcomeNote('');
    commandKeyRef.current = null;
  }

  function returnToMissionList() {
    selectMissionId('', { mission_tab: 'overview' });
    setSelectedMission(null);
    setMissionDetail(null);
    setMissionDetailTab('overview');
    setActionMessage('');
    setShowDeclineForm(false);
    setShowCompleteForm(false);
    setShowFailForm(false);
    setDeclineReason('');
    setProgressNote('');
    setOutcomeNote('');
    setMissionFormTouched({});
    setMissionFormAttempted({});
    commandKeyRef.current = null;
    window.requestAnimationFrame(() => {
      const firstMission = missionListRef.current?.querySelector<HTMLElement>('.mission-table-open');
      if (firstMission) firstMission.focus();
      else missionListRef.current?.querySelector<HTMLElement>('.list-toolbar__actions button')?.focus();
    });
  }

  // --- Mission Actions ---
  async function acceptMission(mission: Mission | MissionDetail) {
    setBusy(true);
    setActionMessage('');
    try {
      commandKeyRef.current ||= newCommandKey();
      await api('response', `/missions/${mission.id}/accept`, {
        method: 'POST',
        body: { expected_version: mission.version },
        idempotencyKey: commandKeyRef.current,
      });
      toast.success('Đã tiếp nhận nhiệm vụ thành công.');
      clearMissionForm();
      refreshAll();
    } catch (cause) {
      setActionMessage(cause instanceof Error ? cause.message : 'Không thể tiếp nhận nhiệm vụ.');
    } finally {
      setBusy(false);
    }
  }

  async function declineMission(event: FormEvent, mission: Mission | MissionDetail) {
    event.preventDefault();
    setMissionFormAttempted((current) => ({ ...current, decline: true }));
    if (declineReasonError) return;
    setBusy(true);
    setActionMessage('');
    try {
      commandKeyRef.current ||= newCommandKey();
      await api('response', `/missions/${mission.id}/decline`, {
        method: 'POST',
        body: { expected_version: mission.version, reason: declineReason.trim() },
        idempotencyKey: commandKeyRef.current,
      });
      toast.success('Đã từ chối nhiệm vụ.');
      clearMissionForm();
      refreshAll();
    } catch (cause) {
      setActionMessage(cause instanceof Error ? cause.message : 'Không thể từ chối nhiệm vụ.');
    } finally {
      setBusy(false);
    }
  }

  async function transitionMission(
    mission: Mission | MissionDetail,
    to: 'EN_ROUTE' | 'ON_SCENE' | 'COMPLETED' | 'FAILED',
    extra?: { note?: string; outcome_note?: string }
  ) {
    if (busy || evidencePending || missionLoading) return;
    setBusy(true);
    setActionMessage('');
    try {
      commandKeyRef.current ||= newCommandKey();
      const body: Record<string, unknown> = {
        expected_version: mission.version,
        to,
      };
      if (extra?.note?.trim()) body.note = extra.note.trim();
      if (to === 'COMPLETED' && extra?.outcome_note?.trim()) {
        body.result = { outcome_note: extra.outcome_note.trim() };
      }
      await api('response', `/missions/${mission.id}/transition`, {
        method: 'POST',
        body,
        idempotencyKey: commandKeyRef.current,
      });
      toast.success(`Đã cập nhật tiến độ: ${label(to)}.`);
      if (to === 'COMPLETED' && evidenceUnsent) toast.warning('Có tệp minh chứng chưa được gửi cùng báo cáo hoàn thành.');
      clearMissionForm();
      refreshAll();
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'VERSION_CONFLICT') {
        commandKeyRef.current = null;
        setRevision((value) => value + 1);
      }
      if (cause instanceof ApiError && ['ROUTE_DELIVERY_REQUIRED', 'UNSETTLED_ISSUED_GOODS', 'ROUTE_PICKUP_REQUIRED'].includes(cause.code)) {
        missionSupplyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        missionSupplyRef.current?.focus({ preventScroll: true });
      } else {
        missionActionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      setActionMessage(
        cause instanceof Error
          ? cause.message
          : 'Không thể cập nhật tiến độ nhiệm vụ.'
      );
    } finally {
      setBusy(false);
    }
  }

  // --- Team Actions ---
  async function toggleTeamAvailability(team: Team) {
    const nextAvailability = team.availability === 'AVAILABLE' ? 'UNAVAILABLE' : 'AVAILABLE';
    setBusy(true);
    setTeamMessage('');
    try {
      await api('response', `/teams/${team.id}`, {
        method: 'PATCH',
        body: { expected_version: team.version, availability: nextAvailability },
        idempotencyKey: newCommandKey(),
      });
      toast.success(`${team.name} đã chuyển sang ${label(nextAvailability)}.`);
      refreshAll();
    } catch (cause) {
      setTeamMessage(cause instanceof ApiError && cause.code === 'TEAM_NOT_ELIGIBLE' && nextAvailability === 'AVAILABLE'
        ? 'Đội chưa thể chuyển sang sẵn sàng vì còn nhiệm vụ đang hoạt động. Hãy xử lý nhiệm vụ đó trước.'
        : cause instanceof Error ? cause.message : 'Không thể cập nhật trạng thái đội.');
      refreshAll();
    } finally {
      setBusy(false);
    }
  }

  function getTeamDeviceLocation() {
    if (!navigator.geolocation) {
      setTeamMessage('Trình duyệt không hỗ trợ xác định vị trí GPS.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setTeamPoint({ longitude: coords.longitude, latitude: coords.latitude });
        setTeamAccuracy(coords.accuracy);
        toast.info('Đã lấy vị trí hiện tại của thiết bị. Bấm "Cập nhật vị trí" để lưu.');
      },
      () => setTeamMessage('Không thể lấy vị trí hiện tại. Hãy chọn trực tiếp trên bản đồ.'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function updateTeamPosition(team: Team) {
    if (!teamPoint) {
      setTeamMessage('Vui lòng chọn vị trí hoặc lấy GPS trước khi cập nhật.');
      return;
    }
    setBusy(true);
    setTeamMessage('');
    try {
      await api('response', `/teams/${team.id}/position`, {
        method: 'PUT',
        body: {
          location: {
            type: 'Point',
            coordinates: [teamPoint.longitude, teamPoint.latitude],
            source: teamAccuracy !== null ? 'GPS' : 'MANUAL_PIN',
          },
          captured_at: new Date().toISOString(),
          accuracy_m: teamAccuracy,
        },
      });
      toast.success(`Đã cập nhật vị trí của ${team.name} lúc ${timeLabel(new Date().toISOString())}.`);
      setTeamPoint(null);
      setTeamAccuracy(null);
      refreshAll();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Không thể cập nhật vị trí của đội.';
      setTeamMessage(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  const matchesMissionFilter = (mission: Pick<Mission, 'status'>, filter: string) => filter === 'all' || (filter === 'new'
    ? mission.status === 'OFFERED' : filter === 'active'
      ? ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(mission.status)
      : ['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'DECLINED', 'CANCELLED'].includes(mission.status));
  const visibleMissions = items as Mission[];
  const previousMissionFilter = useRef(missionFilter);
  useEffect(() => {
    if (previousMissionFilter.current === missionFilter) return;
    previousMissionFilter.current = missionFilter;
    const current = missionDetail || selectedMission;
    if (current && !matchesMissionFilter(current, missionFilter)) {
      selectMissionId('');
      setSelectedMission(null);
      setMissionDetail(null);
      setActionMessage('');
    }
  }, [missionFilter, missionDetail, selectedMission]);
  function changeMissionFilter(value: typeof missionViews[number]) {
    setMissionFilter(value);
    setCursor('');
  }
  const activeMission = !missionId ? null : missionDetail?.id === missionId ? missionDetail : selectedMission?.id === missionId ? selectedMission : null;
  const canManageMission = activeMission?.can_manage_mission === true;
  const appMission = missionDetail?.id === activeMission?.id && missionDetail?.team.reporting_mode === 'APP';
  const completionBlocked = Boolean(appMission && (supplyCompletion?.missionId !== activeMission?.id || supplyCompletion?.blocked));
  const missionStageHint = activeMission?.status === 'OFFERED' ? 'Kiểm tra điểm đến và liên hệ người báo, sau đó tiếp nhận hoặc từ chối nhiệm vụ.'
    : activeMission?.status === 'ACCEPTED' ? appMission && ['COMBINED', 'DELIVERY'].includes(activeMission.mission_kind || '')
      ? 'Chuẩn bị xuất phát. Gửi yêu cầu hàng và kiểm tra kho nhận hàng bên dưới.'
      : 'Chuẩn bị xuất phát đến điểm SOS. Đội tự chuẩn bị phương tiện và vật tư cần thiết.'
      : activeMission?.status === 'EN_ROUTE' ? 'Di chuyển an toàn đến điểm SOS. Khi đã đến nơi, bấm “Đã tới hiện trường”.'
        : 'Hỗ trợ người dân tại hiện trường, xác nhận giao hàng nếu có, rồi báo cáo kết quả.';
  const currentDraftScope = activeMission && canManageMission ? JSON.stringify([currentUserId, activeMission.id, activeMission.status]) : '';
  useEffect(() => {
    if (!activeMission || !canManageMission || draftScope === currentDraftScope) return;
    const draft = readMissionDraft(currentUserId, activeMission.id, activeMission.status);
    setOutcomeNote(draft?.outcome ?? '');
    setProgressNote(draft?.progress ?? '');
    setDeclineReason(draft?.decline ?? '');
    setShowCompleteForm(draft?.action === 'complete');
    setShowFailForm(draft?.action === 'fail');
    setShowDeclineForm(draft?.action === 'decline');
    setDraftRestored(Boolean(draft));
    setDraftScope(currentDraftScope);
  }, [currentDraftScope, draftScope, currentUserId, activeMission?.id, activeMission?.status, canManageMission]);
  const hasMissionDraft = Boolean(outcomeNote.trim() || progressNote.trim() || declineReason.trim());
  useEffect(() => {
    if (!activeMission || !canManageMission || draftScope !== currentDraftScope) return;
    const save = () => setDraftSaved(writeMissionDraft(currentUserId, activeMission.id, {
      status: activeMission.status, action: showCompleteForm ? 'complete' : showFailForm ? 'fail' : 'decline',
      outcome: outcomeNote, progress: progressNote, decline: declineReason,
    }));
    save();
    const timer = window.setInterval(save, 60_000);
    return () => window.clearInterval(timer);
  }, [draftScope, currentDraftScope, currentUserId, activeMission?.id, activeMission?.status, canManageMission, outcomeNote, progressNote, declineReason, showCompleteForm, showFailForm]);
  useUnsavedWork(hasMissionDraft && !draftSaved, 'Trình duyệt chưa lưu được ghi chú nhiệm vụ. Rời trang sẽ mất nội dung chưa gửi. Bạn vẫn muốn rời đi?');
  const currentSituation = activeMission?.current_situation;
  const rawMissionDescription = (currentSituation ? currentSituation.description : activeMission?.description)?.trim() || '';
  const missionDescription = rawMissionDescription || 'Chưa có mô tả tình huống được cung cấp.';
  const hasUpdateMarker = /Cập nhật\s*:/iu.test(missionDescription);
  // Mission destination remains the approved assignment; a later SOS location needs coordinator review.
  const situationLocation = activeMission?.location;
  const situationLocationChanged = Boolean(currentSituation && JSON.stringify(currentSituation.location?.coordinates) !== JSON.stringify(activeMission?.location?.coordinates));
  const directionsUrl = activeMission && googleMapsDirectionsUrl(situationLocation);
  const missionTerminalEvent = [...(missionDetail?.timeline.items || [])].reverse().find(event => event.to_status === activeMission?.status);
  const missionResultNote = typeof missionTerminalEvent?.outcome_note === 'string' ? missionTerminalEvent.outcome_note
    : typeof missionTerminalEvent?.reason === 'string' ? missionTerminalEvent.reason : '';
  const requestEvidence = missionDetail?.request_evidence?.items || [];
  const missionEvidence = missionDetail?.evidence?.items ?? [];
  const missionTabs = <Tabs items={missionDetailTabs} value={missionDetailTab}
    onChange={(value) => setMissionDetailTab(value as MissionDetailTab)}
    ariaLabel="Chi tiết nhiệm vụ" idBase="volunteer-mission" className="volunteer-mission-tabs" />;
  const missionArchive = missionDetailTab !== 'overview' && <div className="volunteer-mission-tab-content volunteer-mission-history">
    {!missionDetail ? (actionMessage
      ? <p className="notice error" role="alert">{actionMessage}</p>
      : <p role="status">Đang tải chi tiết nhiệm vụ…</p>) : missionDetailTab === 'evidence' ? (
      <div className="volunteer-mission-evidence">
        <section className="volunteer-mission-history-section">
          <h3>Minh chứng của đội</h3>
          {missionEvidence.length ? <EvidenceGallery items={missionEvidence} /> : <p className="muted">Đội chưa gửi minh chứng.</p>}
        </section>
        {requestEvidence.length > 0 && <section className="volunteer-mission-history-section">
          <h3>Ảnh và video từ SOS</h3>
          <EvidenceGallery items={requestEvidence} />
        </section>}
      </div>
    ) : (
      <section className="volunteer-mission-history-section">
        <h3>Lịch sử tiến trình</h3>
        <DetailRecordTable recordKey={missionDetail.id} compact={[0, 1, 2]} columns={['Tiến trình', 'Thời điểm', 'Ghi nhận']}
          noun="mốc xử lý" empty="Chưa có cập nhật tiến trình."
          rows={(missionDetail.timeline?.items ?? []).map((entry, index) => ({
            id: String(entry.id || index),
            cells: [label(String(entry.to_status || '')), timeLabel(String(entry.occurred_at || '')), String(entry.outcome_note || entry.reason || '—')],
          }))} />
      </section>
    )}
  </div>;
  const selectedTeamCanBeManaged = Boolean(selectedTeam &&
    (canManageTeam || manageableTeamIds.has(selectedTeam.id)));
  const selectedTeamAddress = useApproximateAddress(selectedTeam?.position?.location?.coordinates);
  const hasSingleTeam = isTeam && items.length === 1 && !next;

  function selectTeam(team: Team, tab: TeamDetailTab = 'overview', openAdd = false) {
    setCanManageTeam(false);
    setSelectedTeam(team);
    setTeamSelectionRevision(value => value + 1);
    setTeamDetailTab(tab);
    setAddMemberOpen(openAdd);
    setTeamPoint(null);
    setTeamMessage('');
    window.requestAnimationFrame(() => {
      missionCardRef.current?.scrollIntoView({ behavior: 'instant', block: 'start' });
      teamHeadingRef.current?.focus({ preventScroll: true });
    });
  }

  function returnToTeamList() {
    setSelectedTeam(null);
    setCanManageTeam(false);
    setAddMemberOpen(false);
    setTeamPoint(null);
    setTeamAccuracy(null);
    setTeamMessage('');
    setTeamDetailTab('overview');
    window.requestAnimationFrame(() => {
      const firstTeam = missionListRef.current?.querySelector<HTMLElement>('.volunteer-team-table-open');
      if (firstTeam) firstTeam.focus();
      else missionListRef.current?.querySelector<HTMLElement>('.list-toolbar__actions button')?.focus();
    });
  }

  return (
    <div className={`grid-two ${isTeam ? 'volunteer-teams-layout volunteer-team-workspace' : 'volunteer-missions-layout'}`}>
      {/* Danh sách nhiệm vụ hoặc đội */}
      {isTeam && loading && !selectedTeam && <section className="card volunteer-team-detail-card" role="status">Đang tải thông tin đội cứu hộ…</section>}
      {!isTeam && missionId && !activeMission && <section className="card" aria-label="Chi tiết nhiệm vụ">
        {actionMessage ? <p role="alert" className="notice error">{actionMessage}</p> : <p role="status">Đang mở nhiệm vụ…</p>}
        <button type="button" className="button secondary" onClick={returnToMissionList}>Danh sách nhiệm vụ</button>
        {actionMessage && <button type="button" className="button" disabled={missionLoading} onClick={() => setRevision(value => value + 1)}>Thử tải lại</button>}
      </section>}
      {(isTeam ? !selectedTeam && !loading : !missionId) && <section className={`card ${isTeam ? 'volunteer-team-list-card' : 'mission-list-panel'}`} ref={missionListRef}>
        {!noTeam && <ListFilters search={listSearch} onSearch={(value) => { setListSearch(value); setCursor(''); }}
          searchLabel={isTeam ? 'Tìm đội theo tên' : 'Tìm nhiệm vụ theo mã SOS hoặc tên đội'}
          searchPlaceholder={isTeam ? 'Tên đội' : 'Mã SOS hoặc tên đội'} loading={loading}
          {...(!isTeam ? { status: missionFilter === 'all' ? '' : missionFilter,
            onStatus: (value: string) => changeMissionFilter((value || 'all') as typeof missionFilter),
            statuses: [['new', 'Mới nhận'], ['active', 'Đang thực hiện'], ['history', 'Lịch sử']] as const,
            statusLabel: 'Trạng thái nhiệm vụ', allLabel: 'Tất cả trạng thái' } : {})}
          extraActive={!isTeam && Boolean(missionDateFilter.from || missionDateFilter.to)}
          onClear={() => { setMissionDateDraft({ from: '', to: '' }); setMissionDateFilter({ from: '', to: '' }); setMissionDateError(''); setCursor(''); }}
          actions={<button type="button" className="button secondary refresh-action" disabled={loading || busy} onClick={() => { setCursor(''); refreshAll(); }}>Làm mới</button>}>
          {!isTeam && <div className="campaign-date-filter">
            <AuditDateRangePicker value={missionDateDraft} invalid={Boolean(missionDateError)} onChange={(range) => { setMissionDateDraft(range); setMissionDateError(''); }} />
            <button type="button" className="button secondary" onClick={() => {
              if (missionDateDraft.from && missionDateDraft.to && missionDateDraft.from > missionDateDraft.to) { setMissionDateError('Ngày bắt đầu phải trước hoặc cùng ngày kết thúc.'); return; }
              setMissionDateFilter(missionDateDraft); setCursor('');
            }}>Lọc ngày giao</button>
            {missionDateError && <small className="field-error" role="alert">{missionDateError}</small>}
          </div>}
        </ListFilters>}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        {loading && <p role="status">Đang tải dữ liệu…</p>}
        {!loading && !items.length && !error && (
          <div className="empty">
            <p>{noTeam ? noTeamMessage : listSearch || (!isTeam && missionFilter !== 'all') ? 'Không có dữ liệu phù hợp với bộ lọc.' : 'Chưa có dữ liệu trong phạm vi của bạn.'}</p>
            {noTeam && currentUsername && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                <span>Tên đăng nhập của bạn: <code>{currentUsername}</code></span>
                <button type="button" className="button secondary" onClick={() => {
                  void navigator.clipboard?.writeText(currentUsername).then(() => toast.success('Đã sao chép tên đăng nhập.'))
                    .catch(() => toast.warning('Không sao chép được. Hãy chọn và sao chép thủ công.'));
                }}>Sao chép</button>
              </div>
            )}
          </div>
        )}
        {isTeam ? (
          (items as Team[]).length > 0 &&
          <div className="mission-table-scroll">
            <ResponsiveTable compact={[1, 2, 4]} className="mission-table volunteer-team-table">
              <thead>
                <tr>
                  <th scope="col">Mã đội</th>
                  <th scope="col">Đội cứu hộ</th>
                  <th scope="col">Tình trạng đội</th>
                  <th scope="col">Vị trí gần nhất</th>
                  <th scope="col" aria-label="Tùy chọn" />
                </tr>
              </thead>
              <tbody>
                {(items as Team[]).map((team) => (
                  <tr
                    className={selectedTeam?.id === team.id ? 'is-selected' : ''}
                    key={team.id}
                    onClick={() => selectTeam(team)}
                  >
                    <td><code className="mission-table-code" title={team.id}>ĐỘI-{team.id.slice(-6).toUpperCase()}</code></td>
                    <td>
                      <button type="button" className="mission-table-open volunteer-team-table-open" aria-pressed={selectedTeam?.id === team.id} onClick={(event) => { event.stopPropagation(); selectTeam(team); }}>
                        <strong>{team.name}</strong>
                        <small>{label(team.kind)} · {team.skills.length ? `${team.skills.length} kỹ năng` : 'Chưa khai báo kỹ năng'}</small>
                      </button>
                    </td>
                    <td>
                      <span className={`chip team-availability-status ${team.availability === 'AVAILABLE' && team.status === 'ACTIVE' && !team.busy ? 'is-ready' : ''}`}>
                        <span className="team-availability-dot" aria-hidden="true" />
                        {team.status !== 'ACTIVE' ? label(team.status) : team.busy ? 'Đang có nhiệm vụ' : label(team.availability)}
                      </span>
                    </td>
                    <td><span className="team-table-position">{team.position ? `Cập nhật ${positionAge(team.position.age_s)} trước · ${label(team.position.source)}` : 'Chưa có dữ liệu tọa độ'}</span></td>
                    <td>
                      {manageableTeamIds.has(team.id)
                        ? <button type="button" className="button secondary team-table-add" aria-label={`Thêm thành viên vào đội ${team.name}`} onClick={(event) => { event.stopPropagation(); selectTeam(team, 'members', true); }}>Thêm thành viên</button>
                        : <span className="muted">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable>
          </div>
        ) : (
          visibleMissions.length > 0 &&
          <div className="mission-table-scroll">
            <ResponsiveTable compact={[0, 1, 4, 6]} className="mission-table">
              <thead>
                <tr>
                  <th scope="col">Mã nhiệm vụ</th>
                  <th scope="col" title="Mức cao nhất trong các điểm SOS còn lại. Khi kết thúc, dùng mức cao nhất của cả tuyến.">Ưu tiên nhiệm vụ</th>
                  <th scope="col">Nhiệm vụ</th>
                  <th scope="col">Đội cứu hộ</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col">Thời điểm giao</th>
                  <th scope="col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {visibleMissions.map((mission) => (
                  <tr
                    className={selectedMission?.id === mission.id ? 'is-selected' : ''}
                    key={mission.id}
                    onClick={() => selectMission(mission)}
                  >
                    <td>
                      <code className="mission-table-code" title={mission.id}>{missionCode(mission.id)}</code>
                      {mission.tracking_code && <small className="mission-table-sos-code">SOS: {mission.tracking_code}</small>}
                    </td>
                    <td>{mission.priority ? <PriorityBadge priority={mission.priority} /> : <span className="muted">—</span>}</td>
                    <td>
                      <strong>{mission.category ? mission.category_label || label(mission.category) : 'Chưa có loại sự cố'}</strong>
                      {mission.mission_kind && <small className="mission-table-kind">{label(mission.mission_kind)}</small>}
                      {mission.mission_kind !== 'DELIVERY' && ['OFFERED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(mission.status) &&
                        (mission.current_situation ? mission.current_situation.declared_danger : mission.declared_danger) && <span className="mission-table-danger">Cần hỗ trợ khẩn cấp</span>}
                    </td>
                    <td><span className="mission-table-team">{mission.team.name}</span></td>
                    <td className="mission-status-cell"><span className={`chip mission-status mission-status-${mission.status.toLowerCase()}`}>{label(mission.status)}</span></td>
                    <td><time className="mission-table-time" dateTime={mission.created_at}>{timeLabel(mission.created_at)}</time></td>
                    <td><button type="button" className="button secondary" aria-label={`Xem nhiệm vụ ${missionCode(mission.id)}`} onClick={event => { event.stopPropagation(); selectMission(mission); }}>Chi tiết</button></td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable>
          </div>
        )}
        <ListNav page={pageIndex} hasNext={Boolean(next)} loading={loading} onPrev={prevPage} onNext={() => next && setCursor(next)} count={items.length} noun={isTeam ? 'đội' : 'nhiệm vụ'} />
      </section>}

      {/* Hồ sơ chi tiết */}
      {(isTeam ? Boolean(selectedTeam) : Boolean(activeMission)) && <section className={`card mission-detail-card ${isTeam ? 'volunteer-team-detail-card' : 'mission-emergency-view'}`} id={isTeam ? 'volunteer-team-detail' : undefined} ref={missionCardRef}>
        {isTeam ? (
          <>
            <div className="volunteer-team-detail-heading">
              <h2 className="visually-hidden" ref={teamHeadingRef} tabIndex={-1}>Thông tin đội</h2>
              {selectedTeam && <div className="mission-detail-heading__actions">
                <button type="button" className="button secondary refresh-action" disabled={loading || teamLoading || busy} onClick={() => { setCursor(''); setRevision(value => value + 1); }}>Làm mới</button>
                {!hasSingleTeam && <BackLink onClick={returnToTeamList}>Danh sách đội</BackLink>}
              </div>}
            </div>
            {!selectedTeam && (
              <div className="empty">
                Chọn một đội cứu hộ để xem thông tin và thành viên.
              </div>
            )}
            {selectedTeam && (
              <div className="volunteer-team-detail">
                <div className="volunteer-team-profile team-profile-header">
                  <div>
                    <div className="team-profile-meta">
                      <span className="volunteer-team-kind">{label(selectedTeam.kind)}</span>
                    </div>
                    <div className="volunteer-team-title-row">
                      <h3>{selectedTeam.name}</h3>
                      <span className={`chip team-availability-status team-header-status ${selectedTeam.availability === 'AVAILABLE' && selectedTeam.status === 'ACTIVE' && !selectedTeam.busy ? 'is-ready' : ''}`}>
                          <span className="team-availability-dot" aria-hidden="true" />
                          {selectedTeam.busy ? 'Đang có nhiệm vụ' : label(selectedTeam.availability)}
                      </span>
                      {selectedTeamCanBeManaged && <div className="team-header-actions">
                        <span className="chip team-leader-badge">Bạn đang quản lý đội này</span>
                      {selectedTeam.status === 'ACTIVE' && !selectedTeam.busy && (
                        <button
                          type="button"
                          className={selectedTeam.availability === 'AVAILABLE' ? 'button danger team-header-pause' : 'button primary'}
                          disabled={busy || teamLoading}
                          onClick={() => toggleTeamAvailability(selectedTeam)}
                        >
                          {selectedTeam.availability === 'AVAILABLE' ? 'Chuyển sang Tạm ngưng' : 'Chuyển sang Sẵn sàng'}
                        </button>
                      )}
                      </div>}
                    </div>
                  </div>
                </div>
                {teamMessage && <p className="notice error" role="alert">{teamMessage}</p>}
                <Tabs
                  items={teamDetailTabs}
                  value={teamDetailTab}
                  onChange={(value) => setTeamDetailTab(value as TeamDetailTab)}
                  ariaLabel="Thông tin đội cứu hộ"
                  idBase="volunteer-team"
                  className="volunteer-team-tabs"
                />
                <section
                  className="volunteer-team-panel"
                  id="volunteer-team-tabpanel"
                  role="tabpanel"
                  aria-labelledby={`volunteer-team-tab-${teamDetailTab}`}
                  tabIndex={0}
                >
                  {teamDetailTab === 'overview' && (
                    <div className="volunteer-team-overview">
                      <dl className="volunteer-team-facts">
                        <div><dt>Tình trạng nhiệm vụ</dt><dd>{selectedTeam.busy ? 'Đang có nhiệm vụ' : 'Không có nhiệm vụ đang hoạt động'}</dd></div>
                        <div><dt>Biển số xe</dt><dd>{(selectedTeam.vehicle_plates?.join(', ') || selectedTeam.vehicle_plate) || 'Chưa nhập'}</dd></div>
                        <div><dt>Chế độ báo cáo</dt><dd>{label(selectedTeam.reporting_mode)}</dd></div>
                        <div><dt>Trạng thái hồ sơ</dt><dd>{selectedTeam.status === 'ACTIVE' ? 'Đang hoạt động' : label(selectedTeam.status)}</dd></div>
                        <div><dt>Vị trí gần nhất</dt><dd>{selectedTeamAddress}{selectedTeam.position && <small style={{ display: 'block', fontWeight: 400, marginTop: 4 }}>Cập nhật {positionAge(selectedTeam.position.age_s)} trước · {label(selectedTeam.position.source)}</small>}</dd></div>
                      </dl>
                      <div className="volunteer-team-skills">
                        {selectedTeamCanBeManaged ? <>
                          <TeamPlateForm team={selectedTeam} version={selectedTeam.version} refresh={refreshAll} />
                          {teamSkillsError && <p className="notice error" role="alert">{teamSkillsError} <button type="button" className="button secondary" onClick={refreshAll}>Thử lại</button></p>}
                          <TeamSkillsForm key={`skills-${selectedTeam.id}-${selectedTeam.version}`} teamId={selectedTeam.id} version={selectedTeam.version} current={selectedTeam.skills} skills={teamSkillsCatalog}
                            onSuccess={() => { toast.success('Đã cập nhật kỹ năng của đội.'); refreshAll(); }} />
                        </> : <>
                        <h4>Kỹ năng chuyên môn</h4>
                        {selectedTeam.skills.length ? (
                          <div className="volunteer-team-skill-list">
                            {selectedTeam.skills.map(skill => <span className="chip" key={skill}>{label(skill)}</span>)}
                          </div>
                        ) : <p className="muted">Đội chưa khai báo kỹ năng.</p>}
                        </>}
                      </div>
                      <p className="muted team-availability-help">Để nhận nhiệm vụ, đội cần đang sẵn sàng, không có nhiệm vụ đang hoạt động và có vị trí đủ mới. Điều phối viên còn kiểm tra khu vực và kỹ năng phù hợp.</p>
                    </div>
                  )}
                  {teamDetailTab === 'members' && (
                    <TeamMembers
                      key={`${selectedTeam.id}-${teamSelectionRevision}`}
                      teamId={selectedTeam.id}
                      onManageChange={setCanManageTeam}
                      addOpen={addMemberOpen}
                      onOpenAdd={() => setAddMemberOpen(true)}
                      onCloseAdd={() => setAddMemberOpen(false)}
                    />
                  )}
                  {teamDetailTab === 'overview' && (
                    <div className="volunteer-team-panel-content">
                      {selectedTeamCanBeManaged && selectedTeam.busy && <p className="muted team-availability-help">Đội đang có nhiệm vụ. Hãy hoàn thành nhiệm vụ trước khi thay đổi trạng thái.</p>}
                      {!selectedTeamCanBeManaged && <p className="muted">Chỉ trưởng đội mới có thể thay đổi trạng thái sẵn sàng.</p>}
                    </div>
                  )}
                  {teamDetailTab === 'location' && (
                    <div className="volunteer-team-panel-content volunteer-team-location">
                      <div className="volunteer-team-section-heading">
                        <div><h4>Vị trí đội cứu hộ</h4><p>Cập nhật vị trí để điều phối viên tìm đội phù hợp.</p></div>
                        <span className="volunteer-team-location-status">{selectedTeam.position ? `Cập nhật ${positionAge(selectedTeam.position.age_s)} trước · ${label(selectedTeam.position.source)}` : 'Chưa có vị trí'}</span>
                      </div>
                      {selectedTeamCanBeManaged && selectedTeam.reporting_mode === 'APP' && selectedTeam.status === 'ACTIVE' ? <>
                        {onToggleSharing && <div className="team-sharing-control">
                          <div className="team-sharing-control__intro"><strong>{sharingTeamId === selectedTeam.id ? 'Đã bật tự động cập nhật GPS' : 'Chia sẻ GPS tự động'}</strong><small>Gửi mỗi 2 phút khi bật và giữ tab này mở. Có thể dừng bất kỳ lúc nào.</small></div>
                          <button type="button" className={`button ${sharingTeamId === selectedTeam.id ? 'secondary' : ''}`}
                            onClick={() => onToggleSharing(selectedTeam.id)}>
                            {sharingTeamId === selectedTeam.id ? 'Dừng chia sẻ vị trí' : 'Bắt đầu chia sẻ vị trí'}
                          </button>
                          {sharingTeamId === selectedTeam.id && sharingMessage && <p role="status" className="notice">{sharingMessage}</p>}
                        </div>}
                        <div className="volunteer-team-manual-location">
                          <div className="volunteer-team-section-heading">
                            <div><h4>Đặt vị trí trên bản đồ</h4><p>Tìm địa chỉ, bấm ghim hoặc lấy GPS rồi lưu vị trí.</p></div>
                            <button type="button" className="button secondary" onClick={getTeamDeviceLocation} disabled={busy || evidencePending || missionLoading}>
                              Lấy vị trí GPS
                            </button>
                          </div>
                          <LocationPicker
                            value={teamPoint ?? (selectedTeam.position?.location ? {
                              longitude: selectedTeam.position.location.coordinates[0], latitude: selectedTeam.position.location.coordinates[1],
                            } : null)}
                            initiallyOpen hideToggle selectOnPick
                            onSelect={(point) => { setTeamPoint(point); setTeamAccuracy(null); }}
                          />
                          {teamPoint && <div className="team-location-save">
                            <p role="status">
                              Tọa độ đã chọn: <strong>{teamPoint.latitude.toFixed(6)}, {teamPoint.longitude.toFixed(6)}</strong>
                              {teamAccuracy ? ` (độ chính xác ~${Math.round(teamAccuracy)}m)` : ''}
                            </p>
                            <button type="button" className="button" disabled={busy || evidencePending || missionLoading} onClick={() => updateTeamPosition(selectedTeam)}>Lưu vị trí mới</button>
                          </div>}
                        </div>
                      </> : <p className="muted">Vị trí chỉ có thể cập nhật bởi trưởng đội dùng ứng dụng.</p>}
                    </div>
                  )}
                </section>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="mission-detail-heading"><div><h2 className="visually-hidden" ref={missionHeadingRef} tabIndex={-1}>Chi tiết nhiệm vụ</h2></div>
              {activeMission && <div className="mission-detail-heading__actions">
                <button type="button" className="button secondary refresh-action" disabled={loading || missionLoading || busy || evidencePending} onClick={() => { setCursor(''); refreshAll(); }}>Làm mới</button>
                <BackLink disabled={busy || evidencePending || missionLoading} onClick={returnToMissionList}>Danh sách nhiệm vụ</BackLink>
              </div>}
            </div>
            {!activeMission && (
              <div className="empty">
                Chọn một nhiệm vụ để xem thông tin và tiến độ.
              </div>
            )}
            {missionLoading && <p role="status">Đang tải hồ sơ nhiệm vụ…</p>}
            {activeMission?.is_routed && <div className="volunteer-routed-mission">
              {missionTabs}
              <section id="volunteer-mission-tabpanel" role="tabpanel" tabIndex={0}
                aria-labelledby={`volunteer-mission-tab-${missionDetailTab}`}>
                <div hidden={missionDetailTab !== 'overview'}>
                  <RoutedMissionPanel key={activeMission.id} missionId={activeMission.id} refreshRevision={revision}
                    onChange={() => setRevision(v => v + 1)} />
                </div>
                {missionArchive}
              </section>
            </div>}
            {activeMission && !activeMission.is_routed && (
              <div className="volunteer-mission-detail">
                <div className="volunteer-mission-hero">
                  <div className="volunteer-mission-summary">
                    <div className="volunteer-mission-summary__identity">
                      <small>{missionCode(activeMission.id)}{activeMission.tracking_code ? ` · Mã SOS: ${activeMission.tracking_code}` : ''} · Giao {timeLabel(activeMission.created_at)}</small>
                      <h3>{activeMission.category ? activeMission.category_label || label(activeMission.category) : `Nhiệm vụ ${missionCode(activeMission.id)}`}</h3>
                      <p>{activeMission.team.name}{activeMission.mission_kind ? ` · ${label(activeMission.mission_kind)}` : ''}</p>
                    </div>
                    <div className="volunteer-mission-summary__badges">
                      {activeMission.priority && <PriorityBadge priority={activeMission.priority} />}
                      <span className={`chip mission-status mission-status-${activeMission.status.toLowerCase()}`}>{label(activeMission.status)}</span>
                    </div>
                  </div>
                  <MissionQuickActions coordinates={situationLocation?.coordinates as [number, number] | undefined} directionsUrl={directionsUrl}
                    reporterPhone={activeMission.reporter_contact_phone} beneficiaryPhone={activeMission.beneficiary_contact_phone} />
                </div>
                {canManageMission && hasMissionDraft && <div className="mission-draft-notice" role="status">
                  <span>{draftSaved ? draftRestored ? 'Đã khôi phục ghi chú chưa gửi. Hãy kiểm tra trước khi gửi báo cáo.' : 'Đã lưu nháp ghi chú trong phiên này. Nội dung chưa được gửi.' : 'Chưa lưu được bản nháp. Giữ trang này mở cho đến khi gửi xong.'}</span>
                  <button type="button" className="button secondary small" disabled={busy} onClick={async () => { if (await confirmAction('Bỏ ghi chú nhiệm vụ chưa gửi?')) clearMissionForm(); }}>Bỏ bản nháp</button>
                </div>}
                {missionTabs}
                <section
                  className="volunteer-mission-panel volunteer-single-mission-panel"
                  id="volunteer-mission-tabpanel"
                  role="tabpanel"
                  aria-labelledby={`volunteer-mission-tab-${missionDetailTab}`}
                  tabIndex={0}
                >
                <div className="mission-route-workspace volunteer-single-workspace" hidden={missionDetailTab !== 'overview'}>
                <div className="volunteer-mission-work">
                {['OFFERED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(activeMission.status) ? (
                <div ref={missionActionRef} hidden={missionDetailTab !== 'overview'} className="volunteer-mission-tab-content volunteer-mission-progress">
                  <h3>{label(activeMission.status)} · {canManageMission ? 'Việc cần làm' : 'Tiến độ nhiệm vụ'}</h3>
                  <p className="mission-stage-hint">{missionStageHint}</p>
                  {actionMessage && <p className="notice error" role="alert">{actionMessage}</p>}
                {!canManageMission && ['OFFERED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(activeMission.status) && (
                  <p className="notice">
                    Bạn có thể xem nhiệm vụ và minh chứng. Đội trưởng phụ trách tiếp nhận, cập nhật tiến độ và báo cáo kết quả.
                  </p>
                )}

                {/* 1. Trạng thái OFFERED: Tiếp nhận hoặc Từ chối */}
                {canManageMission && activeMission.status === 'OFFERED' && (
                  <div className="action-grid">
                    <button
                      className="button"
                      disabled={busy || evidencePending || missionLoading}
                      onClick={() => acceptMission(activeMission)}
                    >
                      Tiếp nhận nhiệm vụ
                    </button>
                    <button
                      className="button secondary"
                      aria-expanded={showDeclineForm}
                      disabled={busy || evidencePending || missionLoading}
                      onClick={() => setShowDeclineForm(!showDeclineForm)}
                    >
                      Từ chối nhiệm vụ
                    </button>
                  </div>
                )}

                {canManageMission && showDeclineForm && activeMission.status === 'OFFERED' && (
                  <form
                    className="form-stack command-form"
                    noValidate
                    onSubmit={(e) => declineMission(e, activeMission)}
                  >
                    <label>
                      <span>Lý do từ chối nhiệm vụ: <span className="required-mark" aria-hidden="true">*</span></span>
                      <textarea
                        required
                        maxLength={2001}
                        aria-invalid={Boolean((missionFormAttempted.decline || missionFormTouched.decline) && declineReasonError)}
                        aria-label="Lý do từ chối nhiệm vụ"
                        aria-describedby={(missionFormAttempted.decline || missionFormTouched.decline) && declineReasonError ? 'mission-decline-reason-error' : undefined}
                        value={declineReason}
                        onChange={(e) => {
                          setDeclineReason(e.target.value);
                          setMissionFormTouched((current) => ({ ...current, decline: true }));
                        }}
                        onBlur={() => setMissionFormTouched((current) => ({ ...current, decline: true }))}
                        placeholder="Nhập lý do (ví dụ: đang bận cứu nạn ca khác, thiếu phương tiện chuyên dụng...)"
                      />
                      {(missionFormAttempted.decline || missionFormTouched.decline) && declineReasonError && <small id="mission-decline-reason-error" className="field-error" role="alert">{declineReasonError}</small>}
                    </label>
                    <button className="button" disabled={busy || Boolean(declineReasonError)}>
                      Xác nhận từ chối
                    </button>
                  </form>
                )}

                {/* 2. Trạng thái ACCEPTED: Bắt đầu di chuyển */}
                {canManageMission && ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(activeMission.status) && <div className="mission-progress-buttons">
                {canManageMission && activeMission.status === 'ACCEPTED' && (
                  <div className="action-grid">
                    <button
                      className="button"
                      disabled={busy || evidencePending || missionLoading}
                      onClick={() => transitionMission(activeMission, 'EN_ROUTE')}
                    >
                      Bắt đầu di chuyển tới hiện trường
                    </button>
                  </div>
                )}

                {/* 3. Trạng thái EN_ROUTE: Đã tới hiện trường */}
                {canManageMission && activeMission.status === 'EN_ROUTE' && (
                  <div className="action-grid">
                    <button
                      className="button"
                      disabled={busy || evidencePending || missionLoading}
                      onClick={() => transitionMission(activeMission, 'ON_SCENE')}
                    >
                      Đã tới hiện trường
                    </button>
                  </div>
                )}

                {/* 4. Hoàn thành chỉ sau khi tới hiện trường; thất bại có thể báo khi đang di chuyển. */}
                {canManageMission && ['EN_ROUTE', 'ON_SCENE'].includes(activeMission.status) && (
                  <div className="action-grid">
                    {activeMission.status === 'ON_SCENE' && (
                      <button
                        className="button"
                        disabled={busy || evidencePending || missionLoading || completionBlocked}
                        aria-describedby={completionBlocked ? 'mission-delivery-required' : undefined}
                        onClick={() => {
                          setShowCompleteForm(true);
                          setShowFailForm(false);
                        }}
                      >
                        Báo cáo hoàn thành nhiệm vụ
                      </button>
                    )}
                    <button
                      className="button secondary"
                      disabled={busy || evidencePending || missionLoading}
                      onClick={() => {
                        setShowFailForm(true);
                        setShowCompleteForm(false);
                      }}
                    >
                      Báo cáo gặp trở ngại / Thất bại
                    </button>
                  </div>
                )}

                </div>}
                {canManageMission && activeMission.status === 'ON_SCENE' && completionBlocked && <p id="mission-delivery-required" className="notice warning" role="status">Chưa thể báo hoàn thành. Kiểm tra hàng cứu trợ ngay bên dưới: nếu đã nhận hàng, hãy ghi chú và bấm “Xác nhận đã giao hàng”. Nếu không thể giao, yêu cầu trả hàng và chờ kho xác nhận.
                  {' '}<button type="button" className="text-action" onClick={() => {
                    missionSupplyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    missionSupplyRef.current?.focus({ preventScroll: true });
                  }}>Đến phần hàng cứu trợ</button>
                </p>}
                {missionDetailTab === 'overview' && (activeMission.status !== 'OFFERED' || (!directionsUrl && !['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'CANCELLED', 'DECLINED'].includes(activeMission.status))) && (
                  <div ref={missionSupplyRef} tabIndex={-1} className="volunteer-mission-tab-content volunteer-mission-sidebar">
                    {activeMission.status !== 'OFFERED' && missionDetail?.id === activeMission.id && missionDetail.team.reporting_mode === 'APP' && (
                      <MissionSupplyPanel key={`${currentUserId}:${activeMission.id}`} userId={currentUserId} missionId={activeMission.id}
                        missionStatus={activeMission.status} showDeliverySteps={activeMission.mission_kind === 'COMBINED' || activeMission.mission_kind === 'DELIVERY'} onCompletionChange={setSupplyCompletion} collapseOptionalRequest={activeMission.mission_kind === 'RESCUE'} />
                    )}
                    {!directionsUrl && !['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'CANCELLED', 'DECLINED'].includes(activeMission.status) && <p className="notice warning">Chưa có vị trí hiện trường. Liên hệ điều phối viên trước khi di chuyển.</p>}
                  </div>
                )}

                {canManageMission && showCompleteForm && activeMission.status === 'ON_SCENE' && !completionBlocked && (
                  <form
                    className="form-stack command-form"
                    noValidate
                    onSubmit={(e) => {
                      e.preventDefault();
                      setMissionFormAttempted((current) => ({ ...current, outcome: true }));
                      if (outcomeNoteError || completionBlocked) return;
                      transitionMission(activeMission, 'COMPLETED', { outcome_note: outcomeNote });
                    }}
                  >
                    <label>
                      <span>Ghi chú kết quả nhiệm vụ (bắt buộc): <span className="required-mark" aria-hidden="true">*</span></span>
                      <textarea
                        required
                        maxLength={2001}
                        aria-invalid={Boolean((missionFormAttempted.outcome || missionFormTouched.outcome) && outcomeNoteError)}
                        aria-label="Ghi chú kết quả nhiệm vụ"
                        aria-describedby={(missionFormAttempted.outcome || missionFormTouched.outcome) && outcomeNoteError ? 'mission-outcome-note-error' : undefined}
                        value={outcomeNote}
                        onChange={(e) => {
                          setOutcomeNote(e.target.value);
                          setMissionFormTouched((current) => ({ ...current, outcome: true }));
                        }}
                        onBlur={() => setMissionFormTouched((current) => ({ ...current, outcome: true }))}
                        placeholder="Mô tả kết quả hỗ trợ, số người hoặc vật tư đã bàn giao, và tình hình sau xử lý..."
                      />
                      {(missionFormAttempted.outcome || missionFormTouched.outcome) && outcomeNoteError && <small id="mission-outcome-note-error" className="field-error" role="alert">{outcomeNoteError}</small>}
                    </label>
                    <button className="button" disabled={busy || evidencePending || Boolean(outcomeNoteError) || completionBlocked}>
                      Xác nhận hoàn thành nhiệm vụ
                    </button>
                  </form>
                )}

                {canManageMission && showFailForm && ['EN_ROUTE', 'ON_SCENE'].includes(activeMission.status) && (
                  <form
                    className="form-stack command-form"
                    noValidate
                    onSubmit={(e) => {
                      e.preventDefault();
                      setMissionFormAttempted((current) => ({ ...current, failed: true }));
                      if (progressNoteError) return;
                      transitionMission(activeMission, 'FAILED', { note: progressNote });
                    }}
                  >
                    <label>
                      <span>Lý do không thể tiếp cận / Thất bại (bắt buộc): <span className="required-mark" aria-hidden="true">*</span></span>
                      <textarea
                        required
                        maxLength={2001}
                        aria-invalid={Boolean((missionFormAttempted.failed || missionFormTouched.failed) && progressNoteError)}
                        aria-label="Lý do không thể tiếp cận hoặc thất bại"
                        aria-describedby={(missionFormAttempted.failed || missionFormTouched.failed) && progressNoteError ? 'mission-failure-reason-error' : undefined}
                        value={progressNote}
                        onChange={(e) => {
                          setProgressNote(e.target.value);
                          setMissionFormTouched((current) => ({ ...current, failed: true }));
                        }}
                        onBlur={() => setMissionFormTouched((current) => ({ ...current, failed: true }))}
                        placeholder="Mô tả trở ngại (nước lũ chảy quá xiết, sạt lở chia cắt đường bộ, không tìm thấy người...)"
                      />
                      {(missionFormAttempted.failed || missionFormTouched.failed) && progressNoteError && <small id="mission-failure-reason-error" className="field-error" role="alert">{progressNoteError}</small>}
                    </label>
                    <button className="button" disabled={busy || evidencePending || Boolean(progressNoteError)}>
                      Xác nhận báo cáo thất bại
                    </button>
                  </form>
                )}

                {canManageMission && activeMission.status === 'ON_SCENE' &&
                  <MissionEvidenceUpload key={`${currentUserId}:${activeMission.id}`} userId={currentUserId} missionId={activeMission.id} disabled={busy}
                    onBusyChange={setEvidencePending} onUnsentChange={setEvidenceUnsent} onSaved={() => setRevision(value => value + 1)} />}

                </div>
                ) : (
                  <section className={`mission-result-summary${activeMission.status === 'COMPLETED' ? '' : ' mission-result-summary--neutral'}`} aria-label="Kết quả nhiệm vụ">
                    <span className="mission-result-summary__icon" aria-hidden="true">{activeMission.status === 'COMPLETED' ? '✓' : '–'}</span>
                    <div>
                      <h3>{activeMission.status === 'COMPLETED' ? 'Đội đã hoàn thành nhiệm vụ' : 'Nhiệm vụ đã kết thúc'}</h3>
                      {missionResultNote && <p>{missionResultNote}</p>}
                    </div>
                  </section>
                )}

                {['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'CANCELLED', 'DECLINED'].includes(activeMission.status) && (
                  <div ref={missionSupplyRef} tabIndex={-1}>
                    {actionMessage && <p className="notice error" role="alert">{actionMessage}</p>}
                    {missionDetail?.team.reporting_mode === 'APP' && <MissionSupplyPanel key={`${currentUserId}:${activeMission.id}`} userId={currentUserId} missionId={activeMission.id} missionStatus={activeMission.status} />}
                  </div>
                )}
                {missionDetailTab === 'overview' && (
                <div className="volunteer-mission-tab-content volunteer-mission-main">
                <section className="volunteer-mission-context">
                  <h3>Thông tin nhiệm vụ và tình huống</h3>
                  <div className="mission-brief-heading">
                  {currentSituation && <small>Đã duyệt · {timeLabel(currentSituation.approved_at)}{currentSituation.changed_since_assignment ? ' · Có cập nhật mới' : ''}</small>}</div>
                  <dl className="volunteer-team-facts volunteer-mission-overview-grid">
                    <div>
                      <dt>Mức ưu tiên SOS</dt>
                      <dd className="volunteer-mission-priority-cell">
                        {activeMission.priority ? (
                          <><PriorityBadge priority={activeMission.priority} /> <span>{priorityDescriptions[activeMission.priority]}</span></>
                        ) : 'Chưa xác định'}
                      </dd>
                    </div>
                    <div><dt>Mã SOS liên quan</dt><dd>{activeMission.tracking_code ? <code>{activeMission.tracking_code}</code> : 'Chưa có'}</dd></div>
                    {activeMission.reporter_outcome && <div><dt>Phản hồi của người báo</dt><dd>{label(activeMission.reporter_outcome.event_type)}</dd></div>}
                    <div><dt>Loại sự cố</dt><dd>{activeMission.category ? activeMission.category_label || label(activeMission.category) : 'Chưa xác định'}</dd></div>
                    <div><dt>Loại nhiệm vụ</dt><dd>{activeMission.mission_kind ? label(activeMission.mission_kind) : 'Chưa xác định'}</dd></div>
                    <div><dt>Đội thực hiện</dt><dd>{activeMission.team.name}</dd></div>
                    <div>
                      <dt>Số người cần hỗ trợ</dt>
                      <dd>
                        {(currentSituation ? currentSituation.people_affected : activeMission.people_affected) != null
                          ? `${currentSituation ? currentSituation.people_affected : activeMission.people_affected} người`
                          : 'Chưa ghi nhận'}
                        {currentSituation?.children_count != null && ` · ${currentSituation.children_count} trẻ em`}
                        {currentSituation?.elderly_count != null && ` · ${currentSituation.elderly_count} người cao tuổi`}
                      </dd>
                    </div>
                  </dl>
                  {(currentSituation ? currentSituation.declared_danger : activeMission.declared_danger) && (
                    <p className="notice warning volunteer-mission-danger">
                      Người báo cho biết có nguy hiểm tính mạng cần hỗ trợ khẩn cấp.
                    </p>
                  )}
                  <div className="volunteer-mission-description">
                    <h4>Mô tả hiện trường</h4>
                    {missionDescription.split(/(?=Cập nhật\s*:)/iu).map((part, index) => {
                      const update = part.match(/^(Cập nhật\s*:)([\s\S]*)$/iu);
                      return <p key={index}>{update ? <><strong>Cập nhật:</strong>{update[2]}</> : currentSituation?.changed_since_assignment && !hasUpdateMarker && index === 0 ? <><strong>Cập nhật:</strong> {part}</> : part}</p>;
                    })}
                    {!currentSituation && activeMission.description && <small>Thông tin tại thời điểm giao việc.</small>}
                  </div>
                  {situationLocationChanged && <p className="notice warning">SOS có vị trí cập nhật. Liên hệ điều phối viên xác nhận điểm đến; chỉ đường dùng vị trí lúc giao nhiệm vụ.</p>}
                </section>
                </div>
                )}

                </div>

                {missionDetailTab === 'overview' && directionsUrl && <section className="mission-route-map mission-map-details"><h3>Bản đồ hiện trường</h3><MissionRouteMap route={{ stops: [{
                  longitude: Number((situationLocation as { coordinates: number[] }).coordinates[0]),
                  latitude: Number((situationLocation as { coordinates: number[] }).coordinates[1]), kind: 'SOS', sequence: 1,
                }] }} /></section>}
                </div>

                {missionArchive}
                </section>
              </div>
            )}
          </>
        )}
      </section>}
    </div>
  );
}
