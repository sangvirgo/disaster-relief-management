import { splitPlates } from '../TeamPlateForm';
import { normalizeTeamPhone, validTeamPhone } from '../teams/teamPhone';
import { Dropdown } from '../../components/ui/Dropdown';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, newCommandKey } from '../../api/client';
import { fetchAll } from '../../api/fetchAll';
import { useUnsavedWork } from '../../app/useUnsavedWork';
import { displayUsername } from '../../i18n/labels';

export type Skill = { code: string; display_name: string };
export type SelectOption = { value: string; label: string; disabled?: boolean };

function SkillChoices({ skills, selected, onChange }: { skills: Skill[]; selected: string[]; onChange: (codes: string[]) => void }) {
  return <fieldset className="team-skill-choices"><legend className="sr-only">Chọn kỹ năng cho đội</legend>
    {skills.length ? skills.map((skill) => <label className={`team-skill-option${selected.includes(skill.code) ? ' is-selected' : ''}`} key={skill.code}>
      <input type="checkbox" checked={selected.includes(skill.code)} onChange={(event) => onChange(event.target.checked
        ? [...selected, skill.code] : selected.filter((code) => code !== skill.code))} /><span>{skill.display_name}</span>
    </label>) : <p>Chưa có kỹ năng nào trong danh mục.</p>}
  </fieldset>;
}

export function TeamSkillsForm({ teamId, version, current, skills, onSuccess }: {
  teamId: string; version: number; current: string[]; skills: Skill[]; onSuccess: () => void;
}) {
  const [selected, setSelected] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<{ key: string; codes: string[] } | null>(null);
  const dirty = selected.slice().sort().join(',') !== current.slice().sort().join(',');
  useUnsavedWork(dirty, 'Có thay đổi kỹ năng chưa lưu. Bạn vẫn muốn rời trang?');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError('');
    if (!pending.current) pending.current = { key: newCommandKey(), codes: [...selected].sort() };
    try {
      await api('response', `/teams/${teamId}`, { method: 'PATCH', idempotencyKey: pending.current.key,
        body: { expected_version: version, skill_codes: pending.current.codes } });
      pending.current = null;
      onSuccess();
    } catch (cause) {
      setError(cause instanceof ApiError && cause.code === 'VERSION_CONFLICT'
        ? 'Đội đã thay đổi. Hãy cập nhật danh sách trước khi lưu kỹ năng.'
        : cause instanceof Error ? cause.message : 'Chưa lưu được kỹ năng.');
      if (cause instanceof ApiError && cause.code === 'VERSION_CONFLICT') pending.current = null;
    } finally { setBusy(false); }
  }
  return <form className="team-skills-panel" onSubmit={submit}>
    <div className="team-skills-heading"><div><h3>Kỹ năng của đội</h3><p>Dùng để xét đội có phù hợp với sự cố hay không.</p></div>
      <span className="team-skills-count">{selected.length}/{skills.length} đã chọn</span></div>
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}><SkillChoices skills={skills} selected={selected} onChange={(codes) => {
      setSelected(codes); setError(''); pending.current = null;
    }} /></fieldset>
    {error && <p className="notice error" role="alert">{error}</p>}
    <div className="team-skills-footer">
      {dirty && <span role="status">Có thay đổi chưa lưu</span>}
      {dirty && <button type="button" className="button secondary" disabled={busy} onClick={() => { setSelected(current); setError(''); pending.current = null; }}>Hoàn tác</button>}
      <button type="submit" className="button team-skills-save" disabled={busy || !skills.length || !dirty}>
        {busy ? 'Đang lưu…' : 'Lưu kỹ năng'}
      </button>
    </div>
  </form>;
}

type UserDetail = { must_change_password?: boolean; grants?: { role_code: string; scope_type: string; revoked_at: string | null }[] };

/** Build the selector from active volunteer grants and current team memberships. */
function useLeaderCandidates(enabled = true) {
  const [options, setOptions] = useState<SelectOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) { setLoading(false); return; }
    let live = true;
    setLoading(true);
    setError('');
    setOptions([]);
    void (async () => {
      try {
        const [users, teams] = await Promise.all([
          fetchAll<{ id: string; username: string; display_name: string }>('identity', '/users?status=ACTIVE'),
          fetchAll<{ id: string }>('response', '/teams'),
        ]);
        const memberPages = await Promise.all(teams.map((team) =>
          fetchAll<{ user_id: string }>('response', `/teams/${team.id}/members`)));
        const assignedIds = new Set(memberPages.flat().map((member) => member.user_id));
        const available = users.filter((user) => !assignedIds.has(user.id));
        const eligible: SelectOption[] = [];
        for (let index = 0; index < available.length; index += 8) {
          const batch = available.slice(index, index + 8);
          const details = await Promise.all(batch.map((user) => api<UserDetail>('identity', `/users/${user.id}`)));
          if (!live) return;
          batch.forEach((user, offset) => {
            if (details[offset]?.grants?.some((grant) => !grant.revoked_at && grant.role_code === 'VOLUNTEER' && grant.scope_type === 'SYSTEM'))
              eligible.push({ value: user.id, disabled: details[offset]?.must_change_password === true,
                label: `${user.display_name} · ${displayUsername(user.username)}${details[offset]?.must_change_password ? ' · Chờ đổi mật khẩu tạm' : ''}` });
          });
        }
        if (live) setOptions(eligible.sort((a, b) => a.label.localeCompare(b.label, 'vi')));
      } catch {
        if (live) setError('Không tải được danh sách đội trưởng đủ điều kiện.');
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [revision, enabled]);
  return { options, loading, error, reload: () => setRevision((value) => value + 1) };
}

export function TeamCreateForm({ skills, onSuccess, externalOnly = false }: {
  skills: Skill[];
  onSuccess: (id: string) => void;
  externalOnly?: boolean;
}) {
  const [name, setName] = useState('');
  const [teamKind, setTeamKind] = useState(externalOnly ? 'GOVERNMENT' : 'VOLUNTEER');
  const [reportingMode, setReportingMode] = useState(externalOnly ? 'COORDINATOR' : 'APP');
  const [leaderId, setLeaderId] = useState('');
  const leaders = useLeaderCandidates(!externalOnly);
  const [contactNote, setContactNote] = useState('');
  const [plate, setPlate] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ key: string; body: Record<string, unknown> } | null>(null);
  const changed = () => { pending.current = null; setError(''); setFieldErrors({}); };
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setFieldErrors({});
    if (reportingMode === 'APP' && !leaderId) { setError('Hãy chọn tài khoản đội trưởng.'); return; }
    if (reportingMode === 'COORDINATOR' && !contactNote.trim()) { setError('Hãy nhập đầu mối liên hệ của đội.'); return; }
    if (!pending.current) pending.current = { key: newCommandKey(), body: {
      name: name.trim().normalize('NFC'),
      team_kind: teamKind, reporting_mode: reportingMode, skill_codes: [...selectedSkills].sort(),
      vehicle_plates: splitPlates(plate),
      ...(contactPhone.trim() ? { contact_phone: normalizeTeamPhone(contactPhone) } : {}),
      ...(reportingMode === 'APP' ? { leader_user_id: leaderId } : { external_contact_note: contactNote.trim().normalize('NFC') }),
    } };
    setBusy(true);
    try {
      const team = await api<{ id: string }>('response', '/teams', { method: 'POST', idempotencyKey: pending.current.key, body: pending.current.body });
      pending.current = null; onSuccess(team.id);
    } catch (cause) {
      if (cause instanceof ApiError) setFieldErrors(cause.fieldErrors);
      setError(cause instanceof Error ? cause.message : 'Chưa tạo được đội cứu hộ.');
    } finally { setBusy(false); }
  }
  const fieldError = (name: string) => fieldErrors[name]?.join(' ');
  const phoneError = contactPhone.trim() && !validTeamPhone(contactPhone)
    ? 'Nhập từ 8 đến 15 chữ số, có thể bắt đầu bằng dấu +.' : fieldError('contact_phone');
  const hasInvalidFields = !name.trim() || name.length > 200
    || (reportingMode === 'APP'
      ? !leaderId
      : !contactNote.trim() || contactNote.length > 1000)
    || Boolean(phoneError) || Object.keys(fieldErrors).length > 0;
  return <form className="form-stack command-form" onSubmit={submit}>
    <h3>{externalOnly ? 'Thêm đội ngoài hệ thống' : 'Tạo đội cứu hộ'}</h3>
    {externalOnly && <p>Đội liên lạc qua điện thoại, bộ đàm hoặc trực tiếp. Điều phối viên ghi vị trí và tiến độ thay đội.</p>}
    <label>Tên đội *<input required maxLength={200} value={name} onChange={(e) => { setName(e.target.value); changed(); }} />{fieldError('name') && <small className="field-error">{fieldError('name')}</small>}</label>
    <label>Biển số xe (mỗi dòng một xe)<textarea maxLength={1100} placeholder="43A-123.45" value={plate} onChange={(e) => { setPlate(e.target.value); changed(); }} />
      {fieldError('vehicle_plates') && <small className="field-error">{fieldError('vehicle_plates')}</small>}</label>
    <label>Loại đội *<Dropdown value={teamKind} onChange={(e) => { setTeamKind(e.target.value); changed(); }}><option value="VOLUNTEER">Tình nguyện</option>
      <option value="MILITARY">Lực lượng vũ trang</option><option value="GOVERNMENT">Cơ quan nhà nước</option><option value="OTHER">Khác</option></Dropdown></label>
    {!externalOnly && <label>Chế độ báo cáo *<Dropdown value={reportingMode} onChange={(e) => { setReportingMode(e.target.value); changed(); }}><option value="APP">Qua ứng dụng</option>
      <option value="COORDINATOR">Điều phối viên ghi nhận</option></Dropdown></label>}
    {reportingMode === 'APP' ? <label>Đội trưởng *
      <Dropdown required value={leaderId} disabled={leaders.loading || Boolean(leaders.error)} onChange={(event) => { setLeaderId(event.target.value); changed(); }}>
        <option value="">{leaders.loading ? 'Đang tải tình nguyện viên…' : 'Chọn tình nguyện viên'}</option>
        {leaders.options.map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
      </Dropdown>
      {leaders.error && <span className="notice error" role="alert">{leaders.error} <button type="button" className="button secondary" onClick={leaders.reload}>Tải lại</button></span>}
      {leaders.options.some(option => option.disabled) && <small>Đội trưởng cần đăng nhập và đổi mật khẩu tạm trước khi được chọn.</small>}
      {!leaders.loading && !leaders.error && leaders.options.length === 0 && <small>Chưa có tình nguyện viên đủ điều kiện và chưa thuộc đội.</small>}
      {fieldError('leader_user_id') && <small className="field-error">{fieldError('leader_user_id')}</small>}
    </label>
      : <label>Đầu mối liên hệ *<textarea required maxLength={1000} value={contactNote} onChange={(e) => { setContactNote(e.target.value); changed(); }} />{fieldError('external_contact_note') && <small className="field-error">{fieldError('external_contact_note')}</small>}</label>}
    <label>{reportingMode === 'APP' ? 'Số điện thoại đội trưởng' : 'Số điện thoại đội'}
      <input type="tel" value={contactPhone} aria-invalid={Boolean(phoneError)} onChange={(e) => { setContactPhone(e.target.value); changed(); }} />
      <small>Điều phối viên và người theo dõi SOS dùng số này để gọi đội.</small>
      {!contactPhone.trim() && <small className="field-error">Chưa có số điện thoại: người dân và điều phối viên sẽ không gọi được đội.</small>}
      {phoneError && <small className="field-error" role="alert">{phoneError}</small>}
    </label>
    <div className="team-create-skills"><h4>Kỹ năng của đội</h4>
      <SkillChoices skills={skills} selected={selectedSkills} onChange={(codes) => { setSelectedSkills(codes); changed(); }} />
    </div>
    {fieldError('skill_codes') && <p className="field-error">{fieldError('skill_codes')}</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    <button type="submit" className="button" disabled={busy || hasInvalidFields}>{busy ? 'Đang tạo…' : externalOnly ? 'Thêm đội ngoài hệ thống' : 'Tạo đội cứu hộ'}</button>
  </form>;
}
