import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { DetailRecordTable } from '../../components/ui/DetailRecordTable';
import { Dropdown } from '../../components/ui/Dropdown';
import { useEffect, useState } from 'react';
import { api, newCommandKey } from '../../api/client';
import { confirmAction } from '../../components/confirmAction';
import { toast } from '../../components/toast';
import { useCursorNav, LIST_PAGE_SIZE } from '../../api/useCursorNav';
import { ListNav } from '../../components/ui/Pager';
import { CommandForm, type CommandSpec } from '../../components/CommandForm';
import { DetailSurface } from '../../components/DetailSurface';
import { StatusBadge } from '../../components/StatusBadge';
import { displayHandle, displayUsername, isGoogleAutoUsername, label, timeLabel } from '../../i18n/labels';
import { useUrlView } from '../../app/useUrlView';
import { auditTypes } from '../../app/routeViews';
import { fetchAll } from '../../api/fetchAll';
import { AuditDateRangePicker, type DateRangeValue } from './AuditDateRangePicker';
import './admin-audit.css';
import { ListFilters } from '../../components/ui/ListFilters';

type Row = Record<string, unknown> & {
  id?: string;
  code?: string;
  name?: string;
  display_name?: string;
  username?: string;
  status?: string;
  version?: number;
  role_codes?: string[];
};
type Page = { items: Row[]; next_cursor?: string | null };
type Detail = Row & {
  grants?: {
    id: string;
    role_code: string;
    scope_type: string;
    warehouse_id?: string | null;
    campaign_id?: string | null;
    revoked_at: string | null;
  }[];
};
const roles = [
  'CITIZEN',
  'VOLUNTEER',
  'COORDINATOR',
  'WAREHOUSE_STAFF',
  'OPERATIONS_MANAGER',
  'REVIEWER',
  'ADMIN',
];
const SUB_COORDINATOR_SCOPE = 'SUB_COORDINATOR';
const subCoordinatorLabel = 'Điều phối viên phụ (tự chọn chiến dịch)';
const subCoordinatorHint = 'Điều phối viên phụ tự chọn chiến dịch đang hoạt động trên bản đồ điểm nóng rồi xử lý SOS trong chiến dịch đó. Không xử lý SOS chưa thuộc chiến dịch, không tạo hay quản lý chiến dịch.';
function grantScopeLabel(grant: { role_code: string; scope_type: string; campaign_id?: string | null }): string {
  return grant.role_code === 'COORDINATOR' && grant.scope_type === 'CAMPAIGN' && !grant.campaign_id ? subCoordinatorLabel : label(grant.scope_type);
}
const roleHints: Record<string, string> = {
  CITIZEN: 'Gửi SOS, theo dõi tiến độ và đóng góp hàng cứu trợ.',
  VOLUNTEER: 'Nhận nhiệm vụ cứu hộ; có thể được chọn làm đội trưởng khi tạo đội.',
  COORDINATOR: 'Xác minh, ưu tiên SOS và giao đội cứu hộ.',
  WAREHOUSE_STAFF: 'Chỉ thao tác tại kho được phân công.',
  OPERATIONS_MANAGER: 'Quản lý kho, đợt quyên góp và giao hàng cho đội.',
  REVIEWER: 'Duyệt độc lập biên nhận hàng quyên góp.',
  ADMIN: 'Quản lý người dùng, quyền truy cập và lịch sử thao tác.',
};
function roleFields(availableRoles: string[], required: boolean, warehouses: { value:string; label:string }[]): NonNullable<CommandSpec['fields']> {
  return [
    {
      name: 'role_code', label: 'Vai trò', type: 'select', required,
      options: availableRoles.map((value) => ({ value, label: label(value) })),
      emptyLabel: required ? 'Chọn vai trò' : 'Chưa cấp vai trò',
      hintFor: (values) => roleHints[values.role_code],
      resetOnChange: ['scope_type','warehouse_id'],
    },
    {
      name: 'warehouse_id', label: 'Kho phụ trách', type: 'select', required: true, options: warehouses,
      visibleWhen: { field: 'role_code', value: 'WAREHOUSE_STAFF' },
    },
    {
      name: 'scope_type', label: 'Phạm vi', type: 'select', required: true,
      visibleWhen: { field: 'role_code', value: 'COORDINATOR' },
      defaultFor: () => 'SYSTEM',
      options: [
        { value: 'SYSTEM', label: 'Toàn hệ thống (điều phối viên chính)' },
        { value: SUB_COORDINATOR_SCOPE, label: subCoordinatorLabel },
      ],
      hintFor: (values) => values.scope_type === SUB_COORDINATOR_SCOPE ? subCoordinatorHint : undefined,
    },
  ];
}
function roleGrantBody(values: Record<string, string>) {
  return {
    role_code: values.role_code,
    ...(values.role_code === 'WAREHOUSE_STAFF' ? { warehouse_id: values.warehouse_id } : {}),
    scope_type: values.role_code === 'WAREHOUSE_STAFF' ? 'WAREHOUSE' : values.role_code === 'COORDINATOR' && values.scope_type === SUB_COORDINATOR_SCOPE ? 'CAMPAIGN' : 'SYSTEM',
    reason: values.reason?.trim() || 'Cấp quyền theo thao tác của quản trị viên.',
  };
}
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).map(part => part.replace(/^[^\p{L}\p{N}]+/u, '')).filter(Boolean);
  return ((parts.at(-1)?.[0] ?? '') + (parts.length > 1 ? parts[0]![0] : '')).toUpperCase() || '?';
}
const types: Record<string, string> = {
  app_user: 'Người dùng',
  role_grant: 'Quyền truy cập',
};
const auditFieldLabels: Record<string, string> = {
  username: 'Tên đăng nhập',
  display_name: 'Tên hiển thị',
  status: 'Trạng thái',
  must_change_password: 'Bắt buộc đổi mật khẩu',
  version: 'Phiên bản',
  user_id: 'Mã người dùng',
  role_code: 'Vai trò',
  scope_type: 'Phạm vi quyền',
  campaign_id: 'Mã chiến dịch',
  created_at: 'Thời điểm cấp quyền',
  revoked_at: 'Thời điểm thu hồi',
};

function auditState(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : null;
    } catch {
      return null;
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function auditValue(field: string, value: unknown): string {
  if (value == null || value === '') return field === 'revoked_at' ? 'Chưa thu hồi' : 'Chưa có';
  if (field === 'status' || field === 'role_code' || field === 'scope_type') return label(value);
  if (field === 'must_change_password') return value === true ? 'Có' : 'Không';
  if (field.endsWith('_at')) return timeLabel(value);
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

type AuditChange = {
  field: string;
  before?: unknown;
  after?: unknown;
  hadBefore: boolean;
  hadAfter: boolean;
};

function auditChanges(beforeValue: unknown, afterValue: unknown): AuditChange[] {
  const before = auditState(beforeValue);
  const after = auditState(afterValue);
  const fields = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  return [...fields].flatMap((field) => {
    if (field === 'id' || field === 'reason' || field === 'created_at') return [];
    const hadBefore = Boolean(before && Object.hasOwn(before, field));
    const hadAfter = Boolean(after && Object.hasOwn(after, field));
    const previous = hadBefore ? before![field] : undefined;
    const next = hadAfter ? after![field] : undefined;
    if (hadBefore && hadAfter && JSON.stringify(previous) === JSON.stringify(next)) return [];
    if ((!hadBefore || previous == null) && (!hadAfter || next == null)) return [];
    return [{ field, before: previous, after: next, hadBefore, hadAfter }];
  });
}

function localDayStartIso(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year!, month! - 1, date!).toISOString();
}

function localDayAfterIso(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year!, month! - 1, date! + 1).toISOString();
}

type AuditDatePreset = 'today' | 'yesterday' | 'this_week' | 'last_week' | 'this_month' | 'last_month' | 'custom';
type AuditDateRange = DateRangeValue;

function localDateValue(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function auditPresetRange(preset: Exclude<AuditDatePreset, 'custom'>, now = new Date()): AuditDateRange {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let from = today;
  let to = today;
  if (preset === 'yesterday') {
    from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    to = from;
  } else if (preset === 'this_week') {
    from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  } else if (preset === 'last_week') {
    from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7) - 7);
    to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 6);
  } else if (preset === 'this_month') {
    from = new Date(today.getFullYear(), today.getMonth(), 1);
  } else if (preset === 'last_month') {
    from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    to = new Date(today.getFullYear(), today.getMonth(), 0);
  }
  return { from: localDateValue(from), to: localDateValue(to) };
}


function AuditChanges({ changes }: { changes: AuditChange[] }) {
  if (!changes.length) return <p className="admin-audit-entry__empty-state">Không ghi nhận trường nào thay đổi.</p>;
  return (
    <dl className="admin-audit-entry__fields">
      {changes.map(({ field, before, after, hadBefore, hadAfter }) => (
        <div className="admin-audit-entry__field" key={field}>
          <dt>{auditFieldLabels[field] || 'Thông tin khác'}</dt>
          <dd>
            {hadBefore && <span>{auditValue(field, before)}</span>}
            {hadBefore && hadAfter && <span className="admin-audit-entry__arrow" aria-label="thành">→</span>}
            {hadAfter
              ? <strong>{auditValue(field, after)}</strong>
              : <strong>Đã xóa</strong>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Admin({ page }: { page: string }) {
  const [items, setItems] = useState<Row[]>([]);
  const [cursor, setCursor, prevPage, pageIndex] = useCursorNav<string>('');
  const [next, setNext] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedAudit, setSelectedAudit] = useState<Row | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [grantNotice, setGrantNotice] = useState<{ userId: string; message: string } | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [memberTeam, setMemberTeam] = useState<{ status: 'idle' | 'loading' | 'loaded' | 'error'; team: { id: string; name: string; status: string } | null }>({ status: 'idle', team: null });
  const [userAction, setUserAction] = useState<'disable' | 'enable' | 'reset' | 'grant' | null>(null);
  const [revokeBusy, setRevokeBusy] = useState<string | null>(null);
  const [warehouseOptions, setWarehouseOptions] = useState<{value:string;label:string}[]>([]);
  const [campaignOptions, setCampaignOptions] = useState<{ value: string; label: string }[]>([]);
  useEffect(() => { setUserAction(null); }, [selected]);
  // Campaign names for grant scopes: a bounded lookup so admins pick a campaign by name instead of pasting its id.
  useEffect(() => {
    if (page !== 'users') return;
    let live = true;
    void fetchAll<{id:string;name:string}>('logistics','/warehouses?status=ACTIVE')
      .then(rows => { if (live) setWarehouseOptions(rows.map(row => ({ value: row.id, label: row.name }))); })
      .catch(() => undefined);
    void fetchAll<{ id: string; name?: string }>('response', '/public/campaigns')
      .then((items) => { if (live) setCampaignOptions(items.filter((item) => item.id && item.name).map((item) => ({ value: item.id, label: item.name! }))); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [page]);
  const campaignName = (id?: string | null) => (id ? campaignOptions.find((option) => option.value === id)?.label ?? `mã …${id.slice(-8)}` : '');
  useEffect(() => {
    if (!userAction) return;
    const frame = requestAnimationFrame(() => document.querySelector<HTMLElement>('.admin-user-actions')?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [userAction]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [auditType, setAuditType] = useUrlView('audit_type', auditTypes, 'app_user');
  const [auditDatePreset, setAuditDatePreset] = useState<AuditDatePreset>('this_week');
  const [auditDateDraft, setAuditDateDraft] = useState<AuditDateRange>(() => auditPresetRange('this_week'));
  const [auditDateFilter, setAuditDateFilter] = useState<AuditDateRange>(() => auditPresetRange('this_week'));
  const [auditDateError, setAuditDateError] = useState('');
  useEffect(() => { setCursor(''); }, [auditType]);
  const [query, setQuery] = useState('');
  const [userStatus, setUserStatus] = useState('');
  const [userDateDraft, setUserDateDraft] = useState<AuditDateRange>({ from: '', to: '' });
  const [userDateFilter, setUserDateFilter] = useState<AuditDateRange>({ from: '', to: '' });
  const [userDateError, setUserDateError] = useState('');
  const searchTerm = query.trim();
  const queryError = page === 'users' && searchTerm.length > 64 ? 'Từ khóa tìm kiếm không được vượt quá 64 ký tự.' : '';
  const auditParams = new URLSearchParams({ entity_type: auditType });
  if (auditDateFilter.from) auditParams.set('from', localDayStartIso(auditDateFilter.from));
  if (auditDateFilter.to) auditParams.set('to', localDayAfterIso(auditDateFilter.to));
  const listPath = page === 'audit' ? `/audit-logs?${auditParams}` : '/users';
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    if (!cursor) { setItems([]); setNext(null); }
    if (queryError) {
      setLoading(false);
      return;
    }
    const params = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
    if (cursor) params.set('cursor', cursor);
    if (searchTerm && listPath === '/users') params.set('query', searchTerm);
    if (userStatus && listPath === '/users') params.set('status', userStatus);
    if (listPath === '/users' && userDateFilter.from) params.set('from', localDayStartIso(userDateFilter.from));
    if (listPath === '/users' && userDateFilter.to) params.set('to', localDayAfterIso(userDateFilter.to));
    const path = listPath + (params.size ? `${listPath.includes('?') ? '&' : '?'}${params}` : '');
    api<Page>('identity', path)
      .then((value) => {
        if (live) {
          setItems(value.items);
          setNext(value.next_cursor || null);
        }
      })
      .catch((cause) => {
        if (live) setError(cause instanceof Error ? cause.message : 'Không thể tải danh sách.');
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [listPath, cursor, searchTerm, userStatus, userDateFilter, queryError, revision]);
  useEffect(() => {
    if (!selected) return;
    if (!['users', 'grants', 'overview'].includes(page)) {
      setDetail(items.find((item) => item.id === selected) || null);
      return;
    }
    let live = true;
    setDetail(null);
    api<Detail>('identity', `/users/${selected}`)
      .then((value) => {
        if (live) setDetail(value);
      })
      .catch((cause) => {
        if (live) setError(cause instanceof Error ? cause.message : 'Không thể tải người dùng.');
      });
    return () => {
      live = false;
    };
  }, [selected, revision, page, items]);
  const hasVolunteerGrant = Boolean(detail?.grants?.some((grant) => !grant.revoked_at && grant.role_code === 'VOLUNTEER'));
  useEffect(() => {
    const userId = detail?.id;
    if (!userId || !['users', 'grants', 'overview'].includes(page) || !hasVolunteerGrant) {
      setMemberTeam({ status: 'idle', team: null });
      return;
    }
    let live = true;
    setMemberTeam({ status: 'loading', team: null });
    api<{ items: Array<{ id: string; name: string; status: string }> }>('response', `/teams?${new URLSearchParams({ member_user_id: userId, limit: '1' })}`)
      .then((value) => {
        if (live) setMemberTeam({ status: 'loaded', team: value.items[0] ?? null });
      })
      .catch(() => {
        if (live) setMemberTeam({ status: 'error', team: null });
      });
    return () => {
      live = false;
    };
  }, [detail?.id, page, hasVolunteerGrant, revision]);
  function success() {
    setGrantNotice(null);
    setShowCreate(false);
    setDetail(null);
    setUserAction(null);
    setRevision((value) => value + 1);
  }
  async function revokeGrant(grant: NonNullable<Detail['grants']>[number]) {
    if (revokeBusy || !detail) return;
    const title = `${label(grant.role_code)} · ${grantScopeLabel(grant)}${grant.campaign_id ? ` · ${campaignName(grant.campaign_id)}` : ''}`;
    if (!await confirmAction(`Xóa quyền ${title} của ${detail.display_name || detail.username}?`, { title: 'Xác nhận xóa quyền', tone: 'warning' })) return;
    setRevokeBusy(grant.id);
    try {
      await api('identity', `/grants/${grant.id}/revoke`, { method: 'POST', body: { reason: `Thu hồi theo xác nhận của quản trị viên · ${crypto.randomUUID().slice(0, 8)}` }, idempotencyKey: newCommandKey() });
      toast.success('Đã thu hồi quyền.');
      success();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Chưa thu hồi được quyền.');
    } finally { setRevokeBusy(null); }
  }
  const userCreate: CommandSpec = {
    title: 'Tạo người dùng',
    service: 'identity',
    path: '/users',
    successMessage: null,
    fields: [
      { name: 'username', label: 'Tên đăng nhập', required: true, minLength: 3, maxLength: 64,
        pattern: /^[A-Za-z0-9._-]{3,64}$/,
        patternMessage: 'Tên đăng nhập cần 3–64 ký tự, chỉ gồm chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.' },
      { name: 'display_name', label: 'Tên hiển thị', required: true },
      { name: 'temporary_password', label: 'Mật khẩu tạm', type: 'password', required: true, minLength: 10 },
      ...roleFields(roles, false, warehouseOptions),
    ],
    build: ({ username, display_name, temporary_password }) => ({ username, display_name, temporary_password }),
  };
  async function finishUserCreate(result: unknown, values: Record<string, string>) {
    const created = result as { id: string };
    let notice = '';
    if (values.role_code) {
      try {
        await api('identity', `/users/${created.id}/grants`, {
          method: 'POST', body: roleGrantBody(values), idempotencyKey: newCommandKey(),
        });
        toast.success('Đã tạo người dùng và cấp vai trò.');
      } catch (cause) {
        const detail = cause instanceof Error ? ` ${cause.message}` : '';
        notice = `Đã tạo người dùng. Chưa xác nhận được việc cấp vai trò ${label(values.role_code)}.${detail} Kiểm tra quyền hiện có trước khi cấp lại.`;
      }
    } else {
      toast.success('Đã tạo người dùng.');
    }
    success();
    setSelected(created.id);
    if (notice) setGrantNotice({ userId: created.id, message: notice });
  }
  const createTitle = 'Thêm người dùng';
  useEffect(() => {
    setShowCreate(false);
    setSelected(null);
    setSelectedAudit(null);
    const today = auditPresetRange('today');
    setAuditDatePreset('today');
    setAuditDateDraft(today);
    setAuditDateFilter(today);
    setAuditDateError('');
  }, [page]);
  return (
    <div className="grid-two admin-list-layout">
      <section className="card">
        {page === 'audit' && (
          <ListFilters>
            <div className="admin-audit-filters">
            <label className="filter admin-audit-type-filter">
              Loại đối tượng
              <Dropdown
                value={auditType}
                onChange={(event) => {
                  setAuditType(event.target.value as typeof auditTypes[number]);
                  setCursor('');
                }}
              >
                <option value="app_user">Người dùng</option>
                <option value="role_grant">Quyền truy cập</option>
              </Dropdown>
            </label>
            <div className="admin-audit-period-filter">
              <label className="filter">
                Khoảng thời gian
                <Dropdown
                  value={auditDatePreset}
                  onChange={(event) => {
                    const preset = event.target.value as AuditDatePreset;
                    setAuditDatePreset(preset);
                    setAuditDateError('');
                    if (preset !== 'custom') {
                      const range = auditPresetRange(preset);
                      setAuditDateDraft(range);
                      setAuditDateFilter(range);
                      setCursor('');
                    }
                  }}
                >
                  <option value="today">Hôm nay</option>
                  <option value="yesterday">Hôm qua</option>
                  <option value="this_week">Tuần này</option>
                  <option value="last_week">Tuần trước</option>
                  <option value="this_month">Tháng này</option>
                  <option value="last_month">Tháng trước</option>
                  <option value="custom">Tùy chỉnh</option>
                </Dropdown>
              </label>
              <AuditDateRangePicker
                value={auditDateDraft}
                disabled={auditDatePreset !== 'custom'}
                invalid={Boolean(auditDateError)}
                describedBy={auditDateError ? 'admin-audit-date-error' : undefined}
                onChange={(range) => { setAuditDateDraft(range); setAuditDateError(''); }}
              />
              {auditDatePreset === 'custom' && <button type="button" className="button primary admin-audit-apply" onClick={() => {
                if (!auditDateDraft.from || !auditDateDraft.to) { setAuditDateError('Vui lòng chọn ngày bắt đầu và ngày kết thúc.'); return; }
                if (auditDateDraft.from > auditDateDraft.to) { setAuditDateError('Ngày bắt đầu phải trước hoặc cùng ngày kết thúc.'); return; }
                setAuditDateError(''); setAuditDateFilter(auditDateDraft); setCursor('');
              }}>Áp dụng</button>}
              {auditDateError && <p className="field-error admin-audit-date-error" id="admin-audit-date-error" role="alert">{auditDateError}</p>}
            </div>
            </div>
          </ListFilters>
        )}
        {['users', 'grants'].includes(page) && <>
          <ListFilters search={query} onSearch={(value) => { setQuery(value); setCursor(''); }} maxLength={65}
            searchLabel="Tìm người dùng theo tiền tố tên đăng nhập hoặc tên hiển thị" searchPlaceholder="Tên đăng nhập hoặc tên hiển thị"
            status={userStatus} onStatus={(value) => { setUserStatus(value); setCursor(''); }} statusLabel="Trạng thái tài khoản"
            statuses={[['ACTIVE', 'Đang hoạt động'], ['DISABLED', 'Đã vô hiệu hóa']]} loading={loading}
            extraActive={Boolean(userDateFilter.from || userDateFilter.to)} onClear={() => { setUserDateDraft({ from: '', to: '' }); setUserDateFilter({ from: '', to: '' }); setUserDateError(''); setCursor(''); }}
            summary={<><strong>{items.length}</strong> người dùng trên trang</>}
            actions={page === 'users' && <button type="button" className="button primary list-create-button" onClick={() => { setSelected(null); setShowCreate(true); }}>
              <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M10 3v14M3 10h14" /></svg>
              {createTitle}
            </button>}>
            <div className="campaign-date-filter">
              <AuditDateRangePicker value={userDateDraft} invalid={Boolean(userDateError)} onChange={(range) => { setUserDateDraft(range); setUserDateError(''); }} />
              <button type="button" className="button secondary" onClick={() => {
                if (userDateDraft.from && userDateDraft.to && userDateDraft.from > userDateDraft.to) { setUserDateError('Ngày bắt đầu phải trước hoặc cùng ngày kết thúc.'); return; }
                setUserDateFilter(userDateDraft); setCursor('');
              }}>Lọc ngày tạo</button>
              {userDateError && <small className="field-error" role="alert">{userDateError}</small>}
            </div>
          </ListFilters>
          {queryError && <small className="field-error" id="admin-search-error" role="alert">{queryError}</small>}
        </>}
        {loading && <p role="status">Đang tải…</p>}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        {!loading && !items.length && !error && !queryError && <div className="empty">{page === 'audit' ? 'Chưa có thay đổi nào thuộc loại đã chọn.' : searchTerm || userStatus ? 'Không có người dùng phù hợp với bộ lọc.' : 'Chưa có dữ liệu để hiển thị.'}</div>}
        {items.length > 0 && page === 'audit' && (
          <div className="workspace-table-scroll"><ResponsiveTable compact={[1, 2, 4]} className="workspace-table">
            <thead><tr><th>Thời điểm</th><th>Thay đổi</th><th>Đối tượng</th><th>Người thực hiện</th><th>Thao tác</th></tr></thead>
            <tbody>{items.map((item, index) => <tr key={item.id || index}>
              <td>{timeLabel(item.created_at)}</td><td>{label(item.action)}</td>
              <td>{types[String(item.entity_type)] || 'Đối tượng'}: {String(item.subject_display_name || auditState(item.after_state)?.display_name || auditState(item.before_state)?.display_name || 'Bản ghi đã lưu')}</td>
              <td>{String(item.actor_display_name || (item.actor_user_id ? 'Tài khoản đã lưu' : 'Hệ thống'))}</td>
              <td><button className="button secondary" onClick={() => setSelectedAudit(item)}>Chi tiết</button></td>
            </tr>)}</tbody>
          </ResponsiveTable></div>
        )}
        {items.length > 0 && page !== 'audit' && <div className="workspace-table-scroll"><ResponsiveTable compact={[0, 2, 3, 5]} className="workspace-table">
          <thead><tr><th scope="col">Người dùng</th><th scope="col">Tên đăng nhập</th><th scope="col">Vai trò</th><th scope="col">Trạng thái</th><th scope="col">Tạo lúc</th><th scope="col">Thao tác</th></tr></thead>
          <tbody>{items.map((item, index) => <tr key={item.id || index}>
            <th scope="row">{String(item.display_name || item.name || displayUsername(item.username, 'Người dùng'))}</th>
            <td>{displayUsername(item.username)}</td>
            <td>{Array.isArray(item.role_codes) && item.role_codes.length > 0
              ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>{item.role_codes.map((code) => <span key={code} className="chip">{label(code)}</span>)}</div>
              : <span className="muted">Chưa cấp</span>}</td>
            <td>{item.status && <StatusBadge status={item.status} />}</td>
            <td className="workspace-table__time">{item.created_at ? timeLabel(item.created_at) : '—'}</td>
            <td><button type="button" className="button secondary" disabled={!item.id} onClick={() => setSelected(item.id || null)} aria-label={'Xem người dùng ' + String(item.display_name || displayUsername(item.username, 'người dùng'))}>Chi tiết</button></td>
          </tr>)}</tbody>
        </ResponsiveTable></div>}
        <ListNav page={pageIndex} hasNext={Boolean(next)} loading={loading} onPrev={prevPage} onNext={() => next && setCursor(next)} count={items.length} />
      </section>
      {page === 'audit' && selectedAudit && (
        <DetailSurface
          modal
          open
          label="Nội dung thay đổi"
          heading={label(selectedAudit.action)}
          className="admin-audit-dialog"
          onClose={() => setSelectedAudit(null)}
        >
          <div className="admin-audit-dialog__body">
            <AuditChanges changes={auditChanges(selectedAudit.before_state, selectedAudit.after_state)} />
          </div>
        </DetailSurface>
      )}
      <DetailSurface modal open={Boolean(selected) || showCreate} scrollBody={Boolean(selected)} onClose={() => { setSelected(null); setDetail(null); setShowCreate(false); setUserAction(null); }} heading={selected ? (['users', 'grants', 'overview'].includes(page) ? 'Chi tiết người dùng' : 'Thông tin quản trị') : undefined}
        headerActions={selected && ['users', 'grants', 'overview'].includes(page) && detail ? (<details className="admin-action-menu" key={detail.id}>
          <summary aria-label="Tác vụ người dùng" title="Tác vụ người dùng">⋯</summary>
          <div className="admin-action-options">
            <button type="button" onClick={event => { setUserAction(detail.status === 'ACTIVE' ? 'disable' : 'enable'); event.currentTarget.closest('details')?.removeAttribute('open'); }}>{detail.status === 'ACTIVE' ? 'Vô hiệu hóa người dùng' : 'Kích hoạt người dùng'}</button>
            {page === 'users' && <button type="button" onClick={event => { setUserAction('reset'); event.currentTarget.closest('details')?.removeAttribute('open'); }}>Đặt lại mật khẩu tạm</button>}
          </div>
        </details>) : undefined}
        label={selected ? 'Chi tiết bản ghi' : createTitle} className={showCreate && page === 'users' ? 'admin-create-dialog' : ''}>
        {showCreate && page === 'users' && (
          <div className="admin-create-brand">
            <span className="auth-logo-frame"><img src="/reliva-logo.png" alt="" /></span>
            <span className="admin-create-brand-copy"><strong>Reliva</strong><small>QUẢN TRỊ NGƯỜI DÙNG</small></span>
          </div>
        )}
        {showCreate && page === 'users' && <p className="notice">Chọn vai trò Tình nguyện viên. Sau khi người này đăng nhập và đổi mật khẩu tạm, bạn có thể chọn họ làm đội trưởng.</p>}

        {grantNotice && selected === grantNotice.userId && <p className="notice warning" role="alert">{grantNotice.message}</p>}
        {selected && !detail && <p role="status">Đang tải chi tiết…</p>}
        {detail && (
          <>
            <div className="admin-profile">
              <span className="admin-profile__avatar" aria-hidden="true">{initials(String(detail.display_name || detail.name || detail.username || ''))}</span>
              <div className="admin-profile__body">
                <strong className="admin-profile__name">{detail.display_name || detail.name}</strong>
                {detail.username && <span className="muted">{displayHandle(detail.username)}</span>}
                <div className="admin-record-meta">
                  {detail.status && <StatusBadge status={detail.status} />}
                  {detail.must_change_password === true && <span className="admin-flag">Chờ đổi mật khẩu tạm</span>}
                </div>
                {typeof detail.created_at === 'string' && <small className="muted">Tạo lúc {timeLabel(detail.created_at)}</small>}
                {hasVolunteerGrant && (
                  <small className="muted">
                    Đội cứu hộ hiện tại:{' '}
                    {memberTeam.status === 'loading'
                      ? 'Đang tải…'
                      : memberTeam.status === 'error'
                        ? 'Không tải được thông tin đội'
                        : memberTeam.team
                          ? <><strong>{memberTeam.team.name}</strong> ({label(memberTeam.team.status)})</>
                          : 'Chưa tham gia đội nào'}
                  </small>
                )}
              </div>
            </div>
            <section className="admin-grants" aria-labelledby="admin-grants-title">
                <div className="admin-grants-heading">
                  <h3 id="admin-grants-title">Quyền hiện có</h3>
                  {page === 'users' && <button type="button" className={`button ${userAction === 'grant' ? 'secondary' : 'primary'}`} aria-expanded={userAction === 'grant'} onClick={() => { setUserAction(current => current === 'grant' ? null : 'grant'); }}>{userAction === 'grant' ? 'Hủy cấp quyền' : '＋ Cấp quyền'}</button>}
                </div>
                <DetailRecordTable recordKey={detail.id || selected || ''} compact={page === 'users' ? [0, 2, 3] : [0, 2]} columns={page === 'users' ? ['Vai trò', 'Phạm vi', 'Hiệu lực', ''] : ['Vai trò', 'Phạm vi', 'Hiệu lực']} noun="quyền" empty="Chưa có quyền được cấp."
                  rows={(detail.grants || []).map(grant => ({ id: grant.id, cells: [
                    <span>{label(grant.role_code)}</span>,
                    <span>{grant.warehouse_id ? warehouseOptions.find(w => w.value === grant.warehouse_id)?.label || grant.warehouse_id : grantScopeLabel(grant)}{grant.campaign_id ? ` · ${campaignName(grant.campaign_id)}` : ''}</span>,
                    grant.revoked_at ? <span className="muted">Đã thu hồi {timeLabel(grant.revoked_at)}</span> : <span className="admin-grant__active">Đang hiệu lực</span>,
                    ...(page === 'users' ? [
                      !grant.revoked_at ? (
                        <div className="admin-grant-role__actions">
                          <button type="button" className="admin-grant-role__revoke"
                            title={`Thu hồi quyền ${label(grant.role_code)}`} aria-label={`Thu hồi quyền ${label(grant.role_code)} · ${grantScopeLabel(grant)}${grant.campaign_id ? ` · ${campaignName(grant.campaign_id)}` : ''}`}
                            disabled={revokeBusy === grant.id} onClick={() => void revokeGrant(grant)}>Xóa</button>
                        </div>
                      ) : <span />
                    ] : []),
                  ] }))} />
            </section>
            <div className="action-grid admin-user-actions">
              {['users', 'grants', 'overview'].includes(page) && userAction === 'disable' && detail.status === 'ACTIVE' && (
                <CommandForm
                  spec={{
                    title: 'Vô hiệu hóa người dùng',
                    service: 'identity',
                    path: `/users/${detail.id}/disable`,
                    version: detail.version,
                    warning: `Vô hiệu hóa tài khoản ${isGoogleAutoUsername(detail.username) ? (detail.display_name || 'người dùng này') : detail.username}? Các phiên sẽ bị thu hồi.`,
                    fields: [{ name: 'reason', label: 'Lý do', type: 'textarea', required: true, maxLength: 500 }],
                  }}
                  onSuccess={success}
                />
              )}
              {['users', 'grants', 'overview'].includes(page) && userAction === 'enable' && detail.status === 'DISABLED' && (
                <CommandForm
                  spec={{
                    title: 'Kích hoạt người dùng',
                    service: 'identity',
                    path: `/users/${detail.id}/enable`,
                    version: detail.version,
                    fields: [{ name: 'reason', label: 'Lý do', type: 'textarea', required: true, maxLength: 500 }],
                  }}
                  onSuccess={success}
                />
              )}
              {page === 'users' && userAction === 'reset' && (
                <CommandForm
                  spec={{
                    title: 'Đặt lại mật khẩu tạm',
                    service: 'identity',
                    path: `/users/${detail.id}/reset-password`,
                    version: detail.version,
                    warning: `Đặt lại mật khẩu của ${isGoogleAutoUsername(detail.username) ? (detail.display_name || 'người dùng này') : detail.username}? Phiên hiện tại của người này sẽ bị thu hồi.`,
                    fields: [
                      {
                        name: 'temporary_password',
                        label: 'Mật khẩu tạm mới',
                        type: 'password',
                        required: true,
                        minLength: 10,
                      },
                      { name: 'reason', label: 'Lý do', type: 'textarea', required: true, maxLength: 500 },
                    ],
                  }}
                  onSuccess={success}
                />
              )}
              {page === 'users' && userAction === 'grant' && (
                <div className="admin-grant-form">
                <p className="admin-grant-form__intro">Chọn vai trò và phạm vi. Người dùng sẽ cần đăng nhập lại để nhận quyền mới.</p>
                <CommandForm
                  spec={{
                    title: 'Cấp quyền',
                    service: 'identity',
                    path: `/users/${detail.id}/grants`,
                    hideTitle: true,
                    warningFor: (values) => {
                      const effectiveScope = values.role_code === 'COORDINATOR' ? (values.scope_type || 'SYSTEM') : 'SYSTEM';
                      const scopeName = values.role_code === 'WAREHOUSE_STAFF' ? warehouseOptions.find(w => w.value === values.warehouse_id)?.label : effectiveScope === SUB_COORDINATOR_SCOPE ? subCoordinatorLabel : label('SYSTEM');
                      return `Cấp quyền ${label(values.role_code)} · ${scopeName} cho ${isGoogleAutoUsername(detail.username) ? (detail.display_name || 'người dùng này') : detail.username}? Phiên hiện tại của người này sẽ bị thu hồi.`;
                    },
                    fields: [
                      ...roleFields(roles.filter((value) => !detail.grants?.some((grant) => !grant.revoked_at && grant.role_code === value && (grant.scope_type === 'SYSTEM' || grant.scope_type === 'WAREHOUSE'))), true, warehouseOptions),
                      { name: 'reason', label: 'Ghi chú (không bắt buộc)', type: 'textarea', maxLength: 500,
                        placeholder: 'Ghi thêm thông tin nếu cần' },
                    ],
                    build: roleGrantBody,
                  }}
                  onSuccess={success}
                />
                </div>
              )}
            </div>
          </>
        )}
        {!selected && page === 'users' && <CommandForm spec={userCreate} onSuccess={finishUserCreate} />}
        {!selected && page === 'grants' && <p>Chọn người dùng để xem và cấp quyền theo phạm vi.</p>}
        {!selected && page === 'audit' && (
          <p>
            Chỉ tài khoản được cấp quyền mới xem được lý do và nội dung thay đổi.
          </p>
        )}
        {!selected && page === 'overview' && (
          <p>
            Danh sách người dùng trong phạm vi được cấp quyền. Chọn một tài khoản để xem trạng thái
            và quyền hiện tại.
          </p>
        )}
      </DetailSurface>
    </div>
  );
}
