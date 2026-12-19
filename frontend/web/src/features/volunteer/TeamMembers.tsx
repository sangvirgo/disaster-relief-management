import { useAccountChanges } from '../../app/useUnreadNoticeCount';
import { normalizeTeamPhone, validTeamPhone } from '../teams/teamPhone';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, newCommandKey } from '../../api/client';
import { useCursorNav, LIST_PAGE_SIZE } from '../../api/useCursorNav';
import { ListNav } from '../../components/ui/Pager';
import { confirmAction } from '../../components/confirmAction';
import { DetailSurface } from '../../components/DetailSurface';
import './team-members.css';
import { toast } from '../../components/toast';
import { displayHandle } from '../../i18n/labels';

type Member = { user_id: string; display_name: string; member_role: 'LEADER' | 'MEMBER' };
type MemberPage = { items: Member[]; can_manage_members: boolean; cursor?: string; more: boolean };
type Candidate = {
  user_id: string;
  username: string;
  display_name: string;
  candidate_kind?: 'VOLUNTEER' | 'CITIZEN';
  pending_invitation?: boolean;
};
type CandidatePage = { items: Candidate[]; cursor?: string; more: boolean };

export function TeamMembers({ teamId, onManageChange, addOpen, onOpenAdd, onCloseAdd, readOnly = false, canTransferLeader = false, teamVersion = 0, onTeamChanged }: { readOnly?: boolean; canTransferLeader?: boolean; teamId: string; teamVersion?: number; onManageChange: (allowed: boolean) => void; addOpen: boolean; onOpenAdd: () => void; onCloseAdd: () => void; onTeamChanged?: (version?: number) => void }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [leaderPhone, setLeaderPhone] = useState('');
  const [currentTeamVersion, setCurrentTeamVersion] = useState(teamVersion);
  const [memberCursor, setMemberCursor, prevMembers, memberPage] = useCursorNav<string>('');
  const [memberNext, setMemberNext] = useState('');
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState(false);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState<Candidate | null>(null);
  const [candidateNext, setCandidateNext] = useState('');
  const [candidateCursor, setCandidateCursor, prevCandidates, candidatePage] = useCursorNav<string>('');
  const [busyId, setBusyId] = useState('');
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [searchError, setSearchError] = useState('');
  const [revision, setRevision] = useState(0);
  useAccountChanges(setRevision);
  const pendingAdd = useRef<{ userId: string; key: string } | null>(null);
  const pendingLeaderTransfer = useRef<{ userId: string; version: number; key: string } | null>(null);
  const searchGeneration = useRef(0);
  const searchDebounce = useRef<number | null>(null);
  const searchTerm = query.trim();
  const queryInvalid = searchTerm.length > 64;

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    api<MemberPage>('response', `/teams/${teamId}/members?limit=${LIST_PAGE_SIZE}${memberCursor ? `&cursor=${encodeURIComponent(memberCursor)}` : ''}`)
      .then((page) => {
        if (!live) return;
        setMembers(page.items);
        setCanManage(!readOnly && page.can_manage_members);
        onManageChange(!readOnly && page.can_manage_members);
        setMemberNext(page.cursor || '');
      })
      .catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'Không thể tải thành viên đội.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [teamId, memberCursor, revision, onManageChange, readOnly]);

  useEffect(() => {
    setMembers([]);
    setMemberCursor('');
    setMemberNext('');
    setCanManage(false);
    setQuery('');
    setSearched(false);
    setCandidates([]);
    setSelectedCandidate(null);
    setCandidateNext('');
    setCandidateCursor('');
    setSearchError('');
    pendingAdd.current = null;
    pendingLeaderTransfer.current = null;
  }, [teamId]);

  useEffect(() => {
    setCurrentTeamVersion(teamVersion);
    if (pendingLeaderTransfer.current?.version !== teamVersion) pendingLeaderTransfer.current = null;
  }, [teamVersion]);

  async function loadCandidates(term: string, nextCursor: string, generation: number) {
    setSearching(true);
    setSearchError('');
    try {
      const params = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
      if (term) params.set('query', term);
      if (nextCursor) params.set('cursor', nextCursor);
      const page = await api<CandidatePage>('response', `/teams/${teamId}/member-candidates?${params}`);
      if (generation !== searchGeneration.current) return;
      setCandidates(page.items);
      setSelectedCandidate(null);
      setCandidateNext(page.more ? page.cursor || '' : '');
      setSearched(true);
    } catch (cause) {
      if (generation === searchGeneration.current)
        setSearchError(cause instanceof Error ? cause.message : 'Không thể tìm người tham gia.');
    } finally {
      if (generation === searchGeneration.current) setSearching(false);
    }
  }

  async function search(event?: FormEvent) {
    event?.preventDefault();
    if (queryInvalid) return;
    if (searchDebounce.current !== null) {
      window.clearTimeout(searchDebounce.current);
      searchDebounce.current = null;
    }
    if (candidateCursor) { setCandidateCursor(''); return; }
    const generation = ++searchGeneration.current;
    await loadCandidates(searchTerm, '', generation);
  }

  useEffect(() => {
    if (searchDebounce.current !== null) {
      window.clearTimeout(searchDebounce.current);
      searchDebounce.current = null;
    }
    const generation = ++searchGeneration.current;
    if (!addOpen || searchTerm.length > 64) {
      setSearching(false);
      if (!addOpen) {
        setCandidates([]);
        setSelectedCandidate(null);
        setCandidateNext('');
        setSearched(false);
        setSearchError('');
      }
      return () => { searchGeneration.current += 1; };
    }

    setSearching(true);
    setSearchError('');
    setCandidates([]);
    setSelectedCandidate(null);
    const delay = searchTerm.length === 0 ? 0 : 300;
    const timer = window.setTimeout(() => {
      searchDebounce.current = null;
      void loadCandidates(searchTerm, candidateCursor, generation);
    }, delay);
    searchDebounce.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (searchDebounce.current === timer) searchDebounce.current = null;
      searchGeneration.current += 1;
    };
  }, [teamId, searchTerm, addOpen, candidateCursor, revision]);

  function closeAddDialog(force = false) {
    if (busyId && !force) return;
    if (searchDebounce.current !== null) {
      window.clearTimeout(searchDebounce.current);
      searchDebounce.current = null;
    }
    searchGeneration.current += 1;
    setQuery('');
    setSearched(false);
    setCandidates([]);
    setSelectedCandidate(null);
    setCandidateNext('');
    setCandidateCursor('');
    setSearchError('');
    setSearching(false);
    onCloseAdd();
  }

  async function add(candidate: Candidate) {
    setBusyId(candidate.user_id);
    setSearchError('');
    if (pendingAdd.current?.userId !== candidate.user_id)
      pendingAdd.current = { userId: candidate.user_id, key: newCommandKey() };
    try {
      const result = await api<{ outcome?: 'ADDED' | 'INVITED' }>('response', `/teams/${teamId}/members`, {
        method: 'POST', idempotencyKey: pendingAdd.current.key, body: { user_id: candidate.user_id },
      });
      pendingAdd.current = null;
      if (result?.outcome === 'INVITED' || candidate.candidate_kind === 'CITIZEN') {
        setCandidates((current) =>
          current.map((item) => item.user_id === candidate.user_id ? { ...item, pending_invitation: true } : item),
        );
        setSelectedCandidate(null);
        toast.success(`Đã gửi lời mời gia nhập đội tới ${candidate.display_name}. Khi họ đồng ý, tài khoản sẽ tự động nhận quyền Tình nguyện viên và vào đội.`);
      } else {
        setCandidates((current) => current.filter((item) => item.user_id !== candidate.user_id));
        toast.success(`Đã thêm ${candidate.display_name} vào đội.`);
        setMemberCursor('');
        setRevision((value) => value + 1);
        closeAddDialog(true);
      }
    } catch (cause) {
      setSearchError(cause instanceof Error ? cause.message : 'Chưa thể thêm thành viên.');
    } finally {
      setBusyId('');
    }
  }

  async function remove(member: Member) {
    if (!(await confirmAction(`Đưa ${member.display_name} ra khỏi đội?`))) return;
    setBusyId(member.user_id);
    setError('');
    try {
      await api('response', `/teams/${teamId}/members/${member.user_id}/remove`, {
        method: 'POST', idempotencyKey: newCommandKey(),
      });
      toast.success(`Đã đưa ${member.display_name} ra khỏi đội.`);
      setMemberCursor('');
      setRevision((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa thể đưa thành viên ra khỏi đội.');
    } finally {
      setBusyId('');
    }
  }

  async function transferLeader(member: Member) {
    if (!canTransferLeader || !canManage || member.member_role !== 'MEMBER' || busyId) return;
    if (leaderPhone.trim() && !validTeamPhone(leaderPhone)) {
      setError('Số điện thoại đội trưởng mới phải có 8 đến 15 chữ số.');
      return;
    }
    if (!(await confirmAction(`Đặt ${member.display_name} làm trưởng đội? Trưởng đội hiện tại sẽ trở thành thành viên thường; sau đó bạn có thể đưa người đó ra khỏi đội.`))) return;
    if (!Number.isInteger(currentTeamVersion) || currentTeamVersion < 1) {
      setError('Chưa tải được phiên bản đội. Hãy làm mới danh sách đội rồi thử lại.');
      return;
    }
    let pending = pendingLeaderTransfer.current;
    if (!pending || pending.userId !== member.user_id || pending.version !== currentTeamVersion) {
      pending = { userId: member.user_id, version: currentTeamVersion, key: newCommandKey() };
      pendingLeaderTransfer.current = pending;
    }
    setBusyId(member.user_id);
    setError('');
    try {
      const result = await api<{ team_id: string; leader_user_id: string; version: number }>(
        'response', `/teams/${teamId}/leader`, {
          method: 'POST',
          idempotencyKey: pending.key,
          body: { user_id: member.user_id, expected_version: currentTeamVersion, ...(leaderPhone.trim() ? { contact_phone: normalizeTeamPhone(leaderPhone) } : {}) },
        }
      );
      pendingLeaderTransfer.current = null;
      setLeaderPhone('');
      setCurrentTeamVersion(result.version);
      setMemberCursor('');
      setRevision((value) => value + 1);
      toast.success(`Đã chuyển quyền trưởng đội cho ${member.display_name}. Trưởng đội cũ giờ là thành viên thường và có thể được đưa ra khỏi đội.`);
      onTeamChanged?.(result.version);
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'VERSION_CONFLICT') {
        pendingLeaderTransfer.current = null;
        toast.warning('Đội đã được cập nhật ở phiên khác. Đang tải lại dữ liệu; hãy kiểm tra rồi thử lại.');
        onTeamChanged?.();
        setError('');
        return;
      }
      if (cause instanceof ApiError && cause.code === 'STATE_TRANSITION_INVALID') {
        pendingLeaderTransfer.current = null;
        setError('Thành viên này chưa đủ điều kiện làm trưởng đội. Hãy chọn người có quyền Tình nguyện viên đang hoạt động.');
        return;
      }
      setError(cause instanceof Error ? cause.message : 'Chưa chuyển được quyền trưởng đội.');
    } finally {
      setBusyId('');
    }
  }

  return <section className="team-members" aria-label="Thành viên đội">
    <div className="team-members-heading">
      <div><h3>Thành viên đội</h3><p className="muted">{canManage ? 'Bạn có thể thêm hoặc đưa thành viên ra khỏi đội.' : 'Danh sách người đang tham gia đội.'}</p>
        {canTransferLeader && <p className="muted">Để đưa trưởng đội hiện tại ra khỏi đội, hãy đặt một thành viên đủ điều kiện làm trưởng đội trước.</p>}
      </div>
      <div className="team-members-heading-actions">
        {members.length > 0 && <span className="chip">{members.length}{memberNext ? '+' : ''} người</span>}
        {canManage && <button type="button" className="button team-member-open-add" onClick={onOpenAdd}>Thêm thành viên</button>}
      </div>
    </div>
    {loading && <p role="status">Đang tải thành viên…</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {!loading && !error && members.length === 0 && <p className="empty">Đội chưa có thành viên trong danh sách.</p>}
    {canManage && canTransferLeader && members.some((member) => member.member_role === 'MEMBER') && <label>Số điện thoại đội trưởng mới
      <input type="tel" value={leaderPhone} onChange={(event) => { setLeaderPhone(event.target.value); pendingLeaderTransfer.current = null; setError(''); }} />
      <small>Nhập trước khi bấm “Đặt làm trưởng đội”. Số này thay số đang chia sẻ của đội.</small>
      {!leaderPhone.trim() && <small className="field-error">Chưa nhập số mới: đội vẫn hiển thị số của đội trưởng cũ.</small>}
    </label>}
    <div className="team-member-list">
      {members.map((member) => <article className="team-member-row" key={member.user_id}>
        <div className="team-member-avatar" aria-hidden="true">{member.display_name.trim().charAt(0).toLocaleUpperCase('vi')}</div>
        <div className="team-member-identity"><strong>{member.display_name}</strong><span>{member.member_role === 'LEADER' ? 'Trưởng đội' : 'Thành viên'}</span></div>
        {canManage && member.member_role === 'MEMBER' && <div className="team-member-actions">
          {canTransferLeader && <button type="button" className="button secondary team-member-transfer" aria-label={`Đặt ${member.display_name} làm trưởng đội`} disabled={Boolean(busyId)} onClick={() => void transferLeader(member)}>Đặt làm trưởng đội</button>}
          <button type="button" className="button secondary team-member-remove" aria-label={`Đưa ${member.display_name} ra khỏi đội`} disabled={Boolean(busyId)} onClick={() => void remove(member)}>Đưa ra khỏi đội</button>
        </div>}
      </article>)}
    </div>
    <ListNav page={memberPage} hasNext={Boolean(memberNext)} loading={loading} onPrev={prevMembers} onNext={() => memberNext && setMemberCursor(memberNext)} count={members.length} noun="thành viên" />
    {addOpen && <DetailSurface modal open canClose={() => !busyId} onClose={closeAddDialog} label="Thêm thành viên vào đội" heading="Thêm thành viên" className="team-member-dialog"><div className="team-member-add">
      {!loading && !canManage && <p className="notice error" role="alert">Bạn không có quyền thêm thành viên vào đội này.</p>}
      {canManage && <>
      <p className="muted team-member-add__intro">Hiển thị danh sách Tình nguyện viên và Công dân đang hoạt động chưa tham gia đội nào. Tình nguyện viên sẽ được thêm trực tiếp; Công dân sẽ nhận lời mời trong mục Thông báo và được cấp quyền Tình nguyện viên ngay khi đồng ý.</p>
      <form className="team-member-search" noValidate onSubmit={(event) => void search(event)}>
        <label htmlFor="team-member-query">Tìm người tham gia</label>
        <div className="team-member-search-row">
          <input id="team-member-query" autoFocus value={query} disabled={Boolean(busyId)} maxLength={65} placeholder="Tìm theo tên hoặc tên đăng nhập (để trống để xem tất cả)" aria-invalid={Boolean(query.trim() && queryInvalid)}
            onChange={(event) => {
              if (searchDebounce.current !== null) {
                window.clearTimeout(searchDebounce.current);
                searchDebounce.current = null;
              }
              searchGeneration.current += 1;
              setQuery(event.target.value); setCandidateCursor(''); setCandidates([]); setSelectedCandidate(null); setSearched(false); setCandidateNext(''); setSearchError(''); pendingAdd.current = null;
              setSearching(false);
            }} />
        </div>
      </form>
      {searchTerm.length <= 64 && <div className="team-member-search-results" aria-busy={searching}>
      {searchError && <p className="notice error" role="alert">{searchError}</p>}
      {searching && <p className="team-member-search-status" role="status">Đang tải danh sách người phù hợp…</p>}
      {searched && !searching && !searchError && candidates.length === 0 && <p className="empty" role="status">{candidatePage === 0 ? 'Không tìm thấy tình nguyện viên hoặc công dân chưa tham gia đội nào.' : 'Không còn người phù hợp trên trang này. Hãy quay lại trang trước hoặc tìm tên khác.'}</p>}
      {candidates.length > 0 && <div className="team-member-results-heading"><strong>{searchTerm ? 'Kết quả phù hợp' : 'Danh sách chưa tham gia đội'}</strong><span>{candidates.length}{candidateNext ? '+' : ''} người</span></div>}
      <div className="team-member-candidates">
        {candidates.map((candidate) => {
          const isCitizen = candidate.candidate_kind === 'CITIZEN';
          const invited = Boolean(candidate.pending_invitation);
          return <button type="button" className={`team-member-row team-member-candidate-choice${selectedCandidate?.user_id === candidate.user_id ? ' is-selected' : ''}`}
            key={candidate.user_id} aria-pressed={selectedCandidate?.user_id === candidate.user_id} disabled={Boolean(busyId) || invited}
            onClick={() => !invited && setSelectedCandidate((current) => current?.user_id === candidate.user_id ? null : candidate)}>
            <span className="team-member-avatar" aria-hidden="true">{candidate.display_name.trim().charAt(0).toLocaleUpperCase('vi')}</span>
            <span className="team-member-identity">
              <strong>{candidate.display_name}</strong>
              <span>{displayHandle(candidate.username)} · {isCitizen ? 'Công dân' : 'Tình nguyện viên'}{invited ? ' · Đã gửi lời mời' : ''}</span>
            </span>
            <span className="team-member-candidate-check" aria-hidden="true">{invited ? 'Chờ' : selectedCandidate?.user_id === candidate.user_id ? '✓' : ''}</span>
          </button>;
        })}
      </div>
      {!searching && !searchError && (candidates.length > 0 || candidatePage > 0) && <ListNav page={candidatePage} hasNext={Boolean(candidateNext) && candidates.length > 0} loading={Boolean(busyId)} onPrev={prevCandidates} onNext={() => candidateNext && setCandidateCursor(candidateNext)} count={candidates.length} noun="kết quả" />}
      {selectedCandidate && <button type="button" className="button team-member-confirm-add" disabled={Boolean(busyId)}
        onClick={() => void add(selectedCandidate)}>
        {busyId
          ? (selectedCandidate.candidate_kind === 'CITIZEN' ? 'Đang gửi lời mời…' : 'Đang thêm…')
          : (selectedCandidate.candidate_kind === 'CITIZEN'
            ? `Gửi lời mời gia nhập tới ${selectedCandidate.display_name}`
            : `Thêm ${selectedCandidate.display_name} vào đội`)}
      </button>}
      </div>}
      </>}
    </div></DetailSurface>}
  </section>;
}
