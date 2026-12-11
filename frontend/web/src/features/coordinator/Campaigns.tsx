import { campaignObjective } from './campaignObjective';
import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { useCursorNav, LIST_PAGE_SIZE } from '../../api/useCursorNav';
import { ListNav } from '../../components/ui/Pager';
import { CommandForm, type CommandSpec } from '../../components/CommandForm';
import { DetailSurface } from '../../components/DetailSurface';
import { Tabs } from '../../components/ui/Tabs';
import { StatusBadge } from '../../components/StatusBadge';
import { toast } from '../../components/toast';
import { label, timeLabel } from '../../i18n/labels';
import { CampaignWarehousePanel } from '../campaign-warehouses/CampaignWarehousePanel';
import { ListFilters } from '../../components/ui/ListFilters';
import { AuditDateRangePicker, type DateRangeValue } from '../admin/AuditDateRangePicker';
import '../admin/admin-audit.css';

function dayIso(day: string, after = false): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year!, month! - 1, date! + (after ? 1 : 0)).toISOString();
}

type Campaign = {
  id: string;
  name: string;
  objective: string | null;
  status: string;
  version: number;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
  center?: { lat: number; lng: number } | null;
  radius_m?: number | null;
};
// Location fields store "longitude,latitude" (see CommandForm pointValue); campaigns use {lat, lng}.
function centerFromValue(value: string | undefined): { lat: number; lng: number } | null {
  if (!value?.includes(',')) return null;
  const [lng, lat] = value.split(',').map(Number);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

// canSetup: create, activate, edit a draft and change the area (COORDINATOR only).
// canAssignWarehouse: choose the primary warehouse of a campaign (OPERATIONS_MANAGER only).
// canManage: pause, resume and close a live campaign (coordinators and operations managers).
const CAMPAIGN_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED', 'CLOSED'] as const;

export function Campaigns({ canManage = false, canSetup = false, canAssignWarehouse, canBrowseWarehouses = false, createRequest = 0 }: {
  canManage?: boolean; canSetup?: boolean; canAssignWarehouse?: (campaignId: string) => boolean; canBrowseWarehouses?: boolean; createRequest?: number;
}) {
  const [items, setItems] = useState<Campaign[]>([]);
  const [cursor, setCursor, prevPage, pageIndex] = useCursorNav<string>('');
  const [next, setNext] = useState('');
  const [selected, setSelected] = useState<Campaign | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  useEffect(() => { if (createRequest > 0) setShowCreate(true); }, [createRequest]);
  const [detailTab, setDetailTab] = useState('overview');
  const [error, setError] = useState('');
  const [conflictNotice, setConflictNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [dateDraft, setDateDraft] = useState<DateRangeValue>({ from: '', to: '' });
  const [dateFilter, setDateFilter] = useState<DateRangeValue>({ from: '', to: '' });
  const [dateError, setDateError] = useState('');
  useEffect(() => {
    let live = true;
    setError('');
    setLoading(true);
    const params = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
    if (statusFilter) params.set('status', statusFilter);
    if (search) params.set('q', search);
    if (dateFilter.from) params.set('from', dayIso(dateFilter.from));
    if (dateFilter.to) params.set('to', dayIso(dateFilter.to, true));
    if (cursor) params.set('cursor', cursor);
    api<{ items: Campaign[]; more: boolean; cursor?: string }>('response', `/campaigns?${params}`)
      .then((value) => {
        if (live) {
          setItems(value.items);
          setSelected(current => current ? value.items.find(item => item.id === current.id) || current : null);
          setNext(value.more ? value.cursor || '' : '');
        }
      })
      .catch((cause) => {
        if (live) setError(cause instanceof Error ? cause.message : 'Không thể tải chiến dịch.');
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [cursor, revision, statusFilter, search, dateFilter]);
  function done() {
    setCursor('');
    setRevision((value) => value + 1);
    if (selected) {
      void api<Campaign>('response', `/campaigns/${selected.id}`).then(setSelected).catch(() => {
        setConflictNotice('Chưa tải được trạng thái mới. Hãy bấm Làm mới trước khi tiếp tục.');
      });
    }
  }
  function changeStatusFilter(value: string) {
    setStatusFilter(value);
    setCursor('');
    setSelected(current => current && value && current.status !== value ? null : current);
  }
  function changeSearch(value: string) {
    setSearch(value);
    setCursor('');
  }
  // Other campaigns with a configured area are drawn as dashed context, so overlaps are visible while editing.
  const campaignOverlay = (radiusValue: string | undefined, exceptId?: string) => ({
    radiusM: radiusValue?.trim() ? Number(radiusValue) : null,
    areas: items.flatMap((item) => item.center && item.radius_m && item.id !== exceptId
      ? [{ id: item.id, label: item.name, latitude: item.center.lat, longitude: item.center.lng, radiusM: item.radius_m }]
      : []),
  });
  const create: CommandSpec = {
    title: 'Tạo chiến dịch',
    successMessage: null,
    service: 'response',
    path: '/campaigns',
    fields: [
      { name: 'name', label: 'Tên chiến dịch', required: true },
      { name: 'objective', label: 'Mục tiêu (nếu có)', type: 'textarea' },
      { name: 'starts_at', label: 'Thời điểm bắt đầu (nếu có)', type: 'datetime-local' },
      { name: 'ends_at', label: 'Thời điểm kết thúc (nếu có)', type: 'datetime-local' },
      { name: 'center', label: 'Tâm vùng (chạm lên bản đồ để chọn, để trống nếu chưa cần)', type: 'location', overlayFor: (values) => campaignOverlay(values.radius_m) },
      { name: 'radius_m', label: 'Bán kính tự động gắn (500–300.000 m)', type: 'number', min: 500, max: 300000, integer: true },
    ],
    build: (values) => {
      if (values.ends_at && new Date(values.ends_at).getTime() <= Date.now())
        throw new Error('Thời điểm kết thúc chiến dịch phải nằm trong tương lai.');
      if (values.starts_at && values.ends_at && new Date(values.ends_at) <= new Date(values.starts_at))
        throw new Error('Thời điểm kết thúc phải sau thời điểm bắt đầu.');
      const center = centerFromValue(values.center);
      const radius = values.radius_m?.trim() ? Number(values.radius_m) : null;
      if ((center && (!radius || !Number.isInteger(radius) || radius < 500 || radius > 300000)) || (!center && radius !== null))
        throw new Error('Tâm và bán kính phải cùng được nhập; bán kính từ 500 đến 300.000 mét.');
      return {
        name: values.name.trim().normalize('NFC'),
        ...(values.objective?.trim() ? { objective: values.objective.trim() } : {}),
        ...(values.starts_at ? { starts_at: new Date(values.starts_at).toISOString() } : {}),
        ...(values.ends_at ? { ends_at: new Date(values.ends_at).toISOString() } : {}),
        ...(center ? { center, radius_m: radius } : {}),
      };
    },
  };
  // Coordinators see the management tab only for actions they may perform in the campaign's current status.
  const canActOn = (status: string) =>
    (canSetup && ['DRAFT', 'ACTIVE', 'PAUSED'].includes(status)) || (canManage && ['ACTIVE', 'PAUSED'].includes(status));
  const id = selected?.id;
  const version = selected?.version;
  const visibleItems = items;
  const filtered = Boolean(statusFilter || search || dateFilter.from || dateFilter.to);
  const action = (title: string, suffix: string, reason = false) =>
    id &&
    version && (
      <CommandForm
        key={id + suffix + version}
        spec={{
          title,
          service: 'response',
          path: `/campaigns/${id}/${suffix}`,
          version,
          ...(suffix === 'close' ? { warning: `Xác nhận ${title.toLocaleLowerCase('vi-VN')}?` } : {}),
          fields: reason
            ? [{ name: 'reason', label: 'Lý do', type: 'textarea', required: true }]
            : [],
        }}
        onSuccess={() => { setConflictNotice(''); done(); }}
        onStale={() => {
          setConflictNotice('Dữ liệu đã thay đổi ở phiên làm việc khác. Hãy kiểm tra trạng thái mới trước khi thao tác tiếp.');
          done();
        }}
      />
    );
  const editSpatialAndDetails = id && version ? <CommandForm key={`${id}-edit-${version}`} spec={{
    title: 'Sửa thông tin chiến dịch', successMessage: 'Đã lưu thông tin chiến dịch.', service: 'response', method: 'PATCH', path: `/campaigns/${id}`, version,
    fields: [
      { name: 'name', label: 'Tên chiến dịch', required: true, initialValue: selected!.name },
      { name: 'objective', label: 'Mục tiêu', type: 'textarea', initialValue: selected!.objective ?? '' },
      { name: 'center', label: 'Tâm vùng (chạm lên bản đồ để chọn hoặc đổi)', type: 'location',
        initialValue: selected!.center ? `${selected!.center.lng},${selected!.center.lat}` : '',
        overlayFor: (values) => campaignOverlay(values.radius_m, selected!.id) },
      { name: 'radius_m', label: 'Bán kính tự động gắn (500–300.000 m)', type: 'number', min: 500, max: 300000, integer: true, initialValue: selected!.radius_m ? String(selected!.radius_m) : '' },
    ],
    build: (values) => {
      const center = centerFromValue(values.center);
      const radius = values.radius_m?.trim() ? Number(values.radius_m) : null;
      if (center ? (!radius || !Number.isInteger(radius) || radius < 500 || radius > 300000) : radius !== null)
        throw new Error('Tâm và bán kính phải cùng được nhập; bán kính từ 500 đến 300.000 mét.');
      return { name: values.name.trim().normalize('NFC'), objective: campaignObjective(values.objective),
        center, radius_m: radius };
    },
  }} onSuccess={() => done()} onStale={() => done()} /> : null;
  // Live campaigns keep their name and details, but their area can be changed; the server adopts unmatched SOS inside it.
  const changeArea = selected && id && version && ['ACTIVE', 'PAUSED'].includes(selected.status) ? <CommandForm key={`${id}-area-${version}`} spec={{
    title: 'Điều chỉnh vùng chiến dịch', successMessage: 'Đã cập nhật vùng chiến dịch.', service: 'response', method: 'POST', path: `/campaigns/${id}/area`, version,
    fields: [
      { name: 'center', label: 'Tâm vùng (chạm lên bản đồ để chọn)', type: 'location',
        initialValue: selected.center ? `${selected.center.lng},${selected.center.lat}` : '',
        overlayFor: (values) => campaignOverlay(values.radius_m, selected.id) },
      { name: 'radius_m', label: 'Bán kính tự động gắn (500–300.000 m)', type: 'number', min: 500, max: 300000, integer: true,
        initialValue: selected.radius_m ? String(selected.radius_m) : '' },
    ],
    build: (values) => {
      const center = centerFromValue(values.center);
      const radius = Number(values.radius_m);
      if (!center || !Number.isInteger(radius) || radius < 500 || radius > 300000)
        throw new Error('Hãy chọn tâm trên bản đồ và nhập bán kính từ 500 đến 300.000 mét.');
      return { center, radius_m: radius };
    },
  }} onSuccess={() => done()} onStale={() => done()} /> : null;
  return (
    <div className="campaign-layout campaign-table-layout">
      <section className="card campaign-list-panel">
        <ListFilters search={search} onSearch={changeSearch} searchLabel="Tìm chiến dịch theo tên hoặc mục tiêu"
          searchPlaceholder="Tên hoặc mục tiêu chiến dịch" status={statusFilter} onStatus={changeStatusFilter}
          statusLabel="Trạng thái chiến dịch" statuses={CAMPAIGN_STATUSES.map((status) => [status, label(status)] as const)}
          extraActive={Boolean(dateFilter.from || dateFilter.to)} onClear={() => { setDateDraft({ from: '', to: '' }); setDateFilter({ from: '', to: '' }); setDateError(''); setCursor(''); }}
          loading={loading} summary={<><strong>{items.length}</strong> chiến dịch trên trang</>}
          actions={<>
            <button type="button" className="button secondary refresh-action" disabled={loading} onClick={done}>Làm mới</button>
            {canSetup && <button type="button" className="button primary" onClick={() => setShowCreate(true)}>Tạo chiến dịch</button>}
          </>}>
          <div className="campaign-date-filter">
            <AuditDateRangePicker value={dateDraft} invalid={Boolean(dateError)} onChange={(range) => { setDateDraft(range); setDateError(''); }} />
            <button type="button" className="button secondary" onClick={() => {
              if (dateDraft.from && dateDraft.to && dateDraft.from > dateDraft.to) { setDateError('Ngày bắt đầu phải trước hoặc cùng ngày kết thúc.'); return; }
              setDateFilter(dateDraft); setCursor('');
            }}>Lọc ngày tạo</button>
          </div>
          {dateError && <small className="field-error" role="alert">{dateError}</small>}
        </ListFilters>
        {conflictNotice && <p className="notice warning" role="status">{conflictNotice}</p>}
        {loading && <p role="status">Đang tải chiến dịch…</p>}
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        {!loading && !error && !items.length && (
          <div className="empty">{filtered ? 'Không có chiến dịch phù hợp với bộ lọc.' : 'Chưa có chiến dịch trong phạm vi được cấp quyền.'}</div>
        )}
        {visibleItems.length > 0 && <div className="operations-table-scroll" role="region" aria-label="Bảng chiến dịch" tabIndex={0}>
          <ResponsiveTable compact={[0, 3]} className="operations-record-table">
            <thead><tr><th scope="col">Chiến dịch</th><th scope="col">Mục tiêu</th><th scope="col">Ngày tạo</th><th scope="col">Trạng thái</th></tr></thead>
            <tbody>{visibleItems.map((item) => <tr key={item.id}>
              <th scope="row"><button type="button" className="table-row-link" onClick={() => { setConflictNotice(''); setDetailTab('overview'); setSelected(item); }}>{item.name}</button></th>
              <td>{item.objective || 'Chưa ghi mục tiêu'}</td>
              <td>{timeLabel(item.created_at)}</td>
              <td><StatusBadge status={item.status} /></td>
            </tr>)}</tbody>
          </ResponsiveTable>
        </div>}
        {!loading && items.length > 0 && visibleItems.length === 0 && (
          <div className="empty">Không có chiến dịch ở trạng thái này trên trang hiện tại.</div>
        )}
        <ListNav page={pageIndex} hasNext={Boolean(next)} loading={loading} onPrev={prevPage} onNext={() => next && setCursor(next)} count={items.length} noun="chiến dịch" />
      </section>
      {selected && <DetailSurface key={selected.id} modal open onClose={() => setSelected(null)} label={`Chi tiết chiến dịch ${selected.name}`} heading={selected.name} className="campaign-management-dialog">
        <Tabs items={[{ id: 'overview', label: 'Thông tin' }, ...(canActOn(selected.status) ? [{ id: 'actions', label: 'Quản lý' }] : [])]} value={detailTab} onChange={setDetailTab} ariaLabel="Nội dung chiến dịch" idBase="campaign-detail" />
        <div role="tabpanel" id="campaign-detail-tabpanel" aria-labelledby={`campaign-detail-tab-${detailTab}`}>
          <div hidden={detailTab !== 'overview'}>
            <p className="campaign-objective">{selected.objective || 'Chưa ghi mục tiêu cho chiến dịch.'}</p>
            <dl className="fact-list">
              <div>
                <dt>Trạng thái</dt>
                <dd>
                  <StatusBadge status={selected.status} />
                </dd>
              </div>
              <div>
                <dt>Bắt đầu</dt>
                <dd>{selected.starts_at ? timeLabel(selected.starts_at) : 'Chưa đặt thời gian'}</dd>
              </div>
              <div>
                <dt>Kết thúc</dt>
                <dd>{selected.ends_at ? timeLabel(selected.ends_at) : 'Chưa đặt thời gian'}</dd>
              </div>
              <div><dt>Tâm vùng</dt><dd>{selected.center ? `${selected.center.lat}, ${selected.center.lng}` : 'Chưa cấu hình vùng tự động gắn'}</dd></div>
              <div><dt>Bán kính tự động gắn</dt><dd>{selected.radius_m ? `${selected.radius_m.toLocaleString('vi-VN')} m` : 'Chưa cấu hình'}</dd></div>
            </dl>
            <CampaignWarehousePanel campaignId={selected.id} canManage={canAssignWarehouse?.(selected.id) ?? false} canBrowseWarehouses={canBrowseWarehouses} />
          </div>
          <div hidden={detailTab !== 'actions'}>
            <p>Chọn thao tác phù hợp với trạng thái hiện tại của chiến dịch.</p>
            <div className="action-grid">
              {canSetup && selected.status === 'DRAFT' && editSpatialAndDetails}
              {canSetup && changeArea}
              {canSetup && selected.status === 'DRAFT' && action('Kích hoạt chiến dịch', 'activate')}
              {canManage && selected.status === 'ACTIVE' && (
                <>
                  {action('Tạm dừng chiến dịch', 'pause', true)}
                  {action('Kết thúc chiến dịch', 'close', true)}
                </>
              )}
              {canManage && selected.status === 'PAUSED' && (
                <>
                  {action('Tiếp tục chiến dịch', 'resume')}
                  {action('Kết thúc chiến dịch', 'close', true)}
                </>
              )}
              {!canManage && !canSetup && <p className="muted">Bạn có quyền xem chiến dịch nhưng không có quyền quản lý chiến dịch.</p>}
              {selected.status === 'DRAFT' && !canSetup && <p className="muted">Chiến dịch đang ở trạng thái nháp. Điều phối viên sẽ kích hoạt chiến dịch.</p>}
              {!['DRAFT', 'ACTIVE', 'PAUSED'].includes(selected.status) && (canManage || canSetup) && <p className="muted">Chiến dịch đã kết thúc, không còn thao tác quản lý.</p>}
            </div>
          </div>
        </div>
      </DetailSurface>}
      {canSetup && <DetailSurface modal open={showCreate} onClose={() => setShowCreate(false)} label="Tạo chiến dịch" heading="Tạo chiến dịch" className="campaign-management-dialog">
        {showCreate && <CommandForm key={revision} spec={create} onSuccess={(result) => { toast.success(`Chiến dịch “${(result as Campaign | undefined)?.name || 'mới'}” đã được lưu. Bạn có thể chọn trong danh sách để kích hoạt.`, { title: 'Đã tạo chiến dịch thành công' }); setShowCreate(false); done(); }} />}
      </DetailSurface>}
    </div>
  );
}
