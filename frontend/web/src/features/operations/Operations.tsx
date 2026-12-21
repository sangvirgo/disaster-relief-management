import { ReceiptRecount, type RecountLine } from '../../components/ReceiptRecount';
import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { ReportActions } from '../reports/ReportActions';
import { reportRows, quantityCell } from '../reports/report';
import { ReconciliationTable, reconciliationMetrics, reconciliationResult } from './ReconciliationTable';
import { Dropdown } from '../../components/ui/Dropdown';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../../api/client';
import { fetchAll } from '../../api/fetchAll';
import { useCursorNav, LIST_PAGE_SIZE } from '../../api/useCursorNav';
import { ListNav } from '../../components/ui/Pager';
import { DriveCreateForm, type DriveEdit, type WarehouseArea } from './DriveCreateForm';
import { WarehouseMapManager } from './WarehouseMapManager';
import { roles, type Me } from '../../auth/session';
import { canManageCampaignOperations, hasSystemOperationsGrant } from '../../auth/operationsScope';
import { CommandForm, type CommandSpec } from '../../components/CommandForm';
import { dateLabel, label, timeLabel } from '../../i18n/labels';
import { formatQuantity } from '../../i18n/quantity';
import { itemUnitName } from '../../i18n/units';
import { ReceiptCountForm } from './ReceiptCountForm';
import { toast } from '../../components/toast';
import { receiptReviewState } from './receiptReviewState';
import { donationDisputeView } from './donationDisputeState';
import { mergeReview } from './mergeReview';
import { operationRecordKey } from './recordKey';
import { DetailSurface } from '../../components/DetailSurface';
import { Tabs } from '../../components/ui/Tabs';
import { StatusBadge } from '../../components/StatusBadge';
import { useUrlView } from '../../app/useUrlView';
import { useUrlRecord } from '../../app/useUrlRecord';
import { canNavigateAway } from '../../app/navigationGuard';
import { assetViews, reportViews, reviewViews } from '../../app/routeViews';
import { ListFilters } from '../../components/ui/ListFilters';
import { AuditDateRangePicker, filterDayIso, type DateRangeValue } from '../admin/AuditDateRangePicker';
import '../admin/admin-audit.css';
import { DriveDonors, DriveStatusActions } from './DriveDetailParts';
import './report-toolbar.css';

type Row = Record<string, unknown> & {
  id?: string;
  status?: string;
  version?: number;
  title?: string;
  name?: string;
  public_code?: string;
  receipt_id?: string | null;
};

type List = {
  positions?: { at: string; cursor: string }[];
  items?: Row[];
  cursor?: string | null;
  next_cursor?: string | null;
  more?: boolean;
  generated_at?: string;
};
type ReferenceOptions = Record<string, { value: string; label: string }[]>;
const referenceCache = new Map<string, { expiresAt: number; options: ReferenceOptions }>();
const disputeStatuses = ['OPEN', 'RECOUNT_ALLOWED', 'RESOLVED'] as const;
const allReviewStatuses = ['', 'DECLARED', 'COUNTING', 'PENDING_REVIEW', 'APPROVED', 'POSTED', 'REJECTED', 'OPEN', 'RECOUNT_ALLOWED', 'RESOLVED'] as const;
const receiptStatusOptions = [
  ['DECLARED', 'Đã khai báo'],
  ['COUNTING', 'Đang kiểm đếm'],
  ['POSTED', 'Đã ghi sổ'],
  ['REJECTED', 'Bị từ chối'],
] as const;
const disputeStatusOptions = [
  ['OPEN', 'Khiếu nại · Đang mở'],
  ['RECOUNT_ALLOWED', 'Khiếu nại · Chờ đếm lại'],
  ['RESOLVED', 'Khiếu nại · Đã giải quyết'],
] as const;
const allReviewStatusOptions = [
  ...receiptStatusOptions,
  ...disputeStatusOptions,
] as const;
const disputeOpenerLabel = (kind: unknown): string => {
  const value = string(kind).toUpperCase();
  if (value === 'DONOR' || value === 'CITIZEN' || value === 'PUBLIC') return 'Người đóng góp';
  if (value === 'STAFF' || value === 'REVIEWER') return 'Nhân viên duyệt';
  return label(kind);
};
const routes: Record<string, string> = {
  overview: '/reports/stock-summary',
  drives: '/donation-drives',
  intake: '/donation-deliveries',
  review: '/donation-deliveries',
  stock: '/stock',
  assets: '/warehouses',
  reports: '/reports/stock-summary',
};
const headings: Record<string, string> = {
  overview: 'Tình hình vật tư',
  drives: 'Danh sách đợt quyên góp',
  intake: 'Tiếp nhận đóng góp',
  review: 'Duyệt biên nhận',
  stock: 'Tồn kho theo kho',
  assets: 'Kho',
  reports: 'Báo cáo vận hành',
};
const string = (value: unknown) => (typeof value === 'string' ? value : '');
function driveTime(value: unknown): string {
  const date = new Date(String(value));
  if (!Number.isFinite(date.getTime())) return 'Chưa đặt';
  const parts = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const part = (name: string) => parts.find(item => item.type === name)?.value || '';
  return `${part('hour')}:${part('minute')}:${part('second')} ${part('day')}/${part('month')}/${part('year')}`;
}
const number = (value: unknown) => (typeof value === 'number' ? value : undefined);
const quantity = formatQuantity;
function quantityWithUnit(item: Row, value: unknown, fallbackUnit = ''): string {
  const unit = itemUnitName(item.item_id || (item.item as Row | undefined)?.id, string((item.unit as Row | undefined)?.display_name) || string(item.unit_name) || fallbackUnit || string(item.unit_code));
  return `${quantity(value)}\u00a0${unit || '(chưa rõ đơn vị)'}`;
}
function recordTitle(page: string, item: Row): string {
  if (page === 'intake')
    return string(item.donor_name) ? `Đóng góp của ${item.donor_name}` : 'Đóng góp chờ tiếp nhận';
  return (
    item.title ||
    item.name ||
    item.public_code ||
    string(item.identifier) ||
    string(item.item_name) ||
    string((item.item as Row | undefined)?.name) ||
    item.id ||
    'Bản ghi'
  );
}
/** Compact target-versus-received view of a drive's item list: the three least-covered items plus an overall bar. */
function DriveNeedProgress({ items }: { items: Row[] }) {
  if (!items.length) return <span className="muted">Chưa khai báo vật phẩm</span>;
  const rows = items.map((item) => {
    const target = Number(item.target_quantity ?? 0);
    const received = Number(item.accepted_total ?? 0);
    return { item, target, received, ratio: target > 0 ? Math.min(1, received / target) : 0 };
  }).sort((a, b) => a.ratio - b.ratio);
  const overall = rows.reduce((total, row) => total + row.ratio, 0) / rows.length;
  return <div className="drive-need">
    <div className="drive-need__overall" title={`Đạt trung bình ${Math.round(overall * 100)}% mục tiêu`}>
      <span className="drive-need__track"><span className="drive-need__fill" style={{ width: `${Math.round(overall * 100)}%` }} /></span>
      <strong>{Math.round(overall * 100)}%</strong>
    </div>
    <ul className="drive-need__items">
      {rows.slice(0, 3).map(({ item, target, received }) => <li key={string(item.item_id)}>
        <span>{string(item.item_name) || 'Vật phẩm'}</span>
        <span className="muted">{quantity(received)}/{quantityWithUnit(item, target)}</span>
      </li>)}
      {rows.length > 3 && <li className="muted">+{rows.length - 3} vật phẩm khác</li>}
    </ul>
  </div>;
}
function readReportFilters(userId: string): { warehouse?: string } {
  try {
    const saved = JSON.parse(sessionStorage.getItem(`operations-filters:${userId}`) || '{}');
    return {
      warehouse: typeof saved?.warehouse === 'string' ? saved.warehouse : '',
    };
  } catch { return {}; }
}

function CountDisclosure({ held, children }: { held: boolean; children: ReactNode }) {
  return held ? <section className="receipt-count-disclosure"><h3 className="section-heading">Xem xét hàng đang tạm giữ</h3>{children}</section> : <>{children}</>;
}

type OperationListFilter = { label: string; placeholder: string; statusLabel?: string; statuses?: readonly (readonly [string, string])[] };
/** Server-side keyword (and, where the list has no other status control, status) filters per operations list. */
function operationListFilter(page: string, reviewTab: string): OperationListFilter | null {
  if (page === 'drives') return {
    label: 'Tìm đợt quyên góp theo tên, mô tả hoặc kho', placeholder: 'Tên đợt, mô tả hoặc kho', statusLabel: 'Trạng thái đợt',
    statuses: [['DRAFT', 'Bản nháp'], ['OPEN', 'Đang mở'], ['PAUSED', 'Tạm dừng'], ['CLOSED', 'Đã đóng']],
  };
  if (page === 'intake' || (page === 'review' && reviewTab === 'receipts')) return {
    label: 'Tìm phiếu theo mã phiếu, tên người gửi hoặc đợt',
    placeholder: 'Mã phiếu, tên người gửi hoặc đợt',
    statusLabel: 'Trạng thái phiếu',
    statuses: receiptStatusOptions,
  };
  if (page === 'review' && reviewTab === 'disputes') return {
    label: 'Tìm khiếu nại theo mã phiếu, đợt hoặc lý do', placeholder: 'Mã phiếu, đợt hoặc lý do', statusLabel: 'Trạng thái khiếu nại',
    statuses: [['OPEN', 'Đang mở'], ['RESOLVED', 'Đã giải quyết']],
  };
  if (page === 'review') return {
    label: 'Tìm phiếu hoặc khiếu nại theo mã phiếu, người gửi, đợt hoặc lý do',
    placeholder: 'Mã phiếu, người gửi, đợt hoặc lý do',
    statusLabel: 'Trạng thái',
    statuses: allReviewStatusOptions,
  };
  if (page === 'stock') return {
    label: 'Tìm tồn kho theo vật phẩm hoặc nhóm hàng', placeholder: 'Tên vật phẩm hoặc nhóm hàng', statusLabel: 'Tình trạng tồn',
    statuses: [['IN_STOCK', 'Còn hàng'], ['OUT_OF_STOCK', 'Hết hàng'], ['RESERVED', 'Có hàng đang giữ']],
  };
  return null;
}

export function Operations({ page, user }: { page: string; user: Me }) {
  const rights = roles(user);
  const assignedWarehouse = user.grants.find(grant => grant.role_code === 'WAREHOUSE_STAFF')?.warehouse_id;
  const warehouseStaff = Boolean(assignedWarehouse) && !hasSystemOperationsGrant(user.grants);
  const [localArea, setLocalArea] = useState<WarehouseArea | null>(null);
  const [localEdit, setLocalEdit] = useState<DriveEdit>();
  useEffect(() => {
    if (!warehouseStaff || page !== 'drives') return;
    let live = true;
    void api<{name: string; location?: {coordinates: [number, number]}; service_radius_m?: number}>('logistics', '/warehouses/' + assignedWarehouse)
      .then(row => {
        if (!live || !row.location || !row.service_radius_m) return;
        const [longitude, latitude] = row.location.coordinates;
        setLocalArea({name: row.name, longitude, latitude, radiusM: row.service_radius_m});
      })
      .catch(() => { if (live) setError('Không tải được thông tin kho tiếp nhận.'); });
    return () => { live = false; };
  }, [warehouseStaff, assignedWarehouse, page]);
  const canBrowseWarehouses = warehouseStaff || hasSystemOperationsGrant(user.grants);
  const [asset] = useUrlView('view', assetViews, 'warehouses');
  const [reviewTab, setReviewTab] = useUrlView('view', reviewViews, 'all');
  const [report, setReport] = useUrlView('view', reportViews, 'stock-summary');
  const [warehouse, setWarehouse] = useState(() => readReportFilters(user.id).warehouse || '');
  const [receiptCampaign, setReceiptCampaign] = useUrlRecord('receipt_campaign');
  const [receiptWarehouse, setReceiptWarehouse] = useUrlRecord('receipt_warehouse');
  const [receiptStatus, setReceiptStatus] = useUrlView<string>('receipt_status', allReviewStatuses, '');
  const [seenFilters, setSeenFilters] = useState<{ campaigns: Record<string, string>; warehouses: Record<string, string> }>({ campaigns: {}, warehouses: {} });
  const initialReportFilters = useRef({ warehouse: false });
  const [items, setItems] = useState<Row[]>([]);
  const [cursor, setCursor, prevPage, pageIndex] = useCursorNav<string>('');
  // Keyword and status filters for the record lists; reset whenever the list itself changes.
  const [listSearch, setListSearch] = useState('');
  const [listStatus, setListStatus] = useState('');
  const [driveDateDraft, setDriveDateDraft] = useState<DateRangeValue>({ from: '', to: '' });
  const [driveDateFilter, setDriveDateFilter] = useState<DateRangeValue>({ from: '', to: '' });
  const [driveDateError, setDriveDateError] = useState('');
  const [receiptDateDraft, setReceiptDateDraft] = useState<DateRangeValue>({ from: '', to: '' });
  const [receiptDateFilter, setReceiptDateFilter] = useState<DateRangeValue>({ from: '', to: '' });
  const [receiptDateError, setReceiptDateError] = useState('');
  const listKey = `${page}:${reviewTab}:${report}`;
  const previousListKey = useRef(listKey);
  if (previousListKey.current !== listKey) {
    previousListKey.current = listKey;
    if (listSearch) setListSearch('');
    if (listStatus) setListStatus('');
  }
  useEffect(() => {
    try { sessionStorage.setItem(`operations-filters:${user.id}`, JSON.stringify({ warehouse })); }
    catch { /* Filtering remains available when browser storage is disabled. */ }
  }, [user.id, warehouse]);
  const [next, setNext] = useState<string | null>(null);
  const [generatedAt, setGeneratedAt] = useState('');
  const [selected, setSelected] = useState<Row | null>(null);
  const [driveItemPage, setDriveItemPage] = useState(0);
  const [detailTab, setDetailTab] = useState('overview');
  const [showCreate, setShowCreate] = useState(false);
  const [detail, setDetail] = useState<Row | null>(null);
  const [refreshDisputesOnClose, setRefreshDisputesOnClose] = useState(false);
  const driveItems = Array.isArray(detail?.items) ? detail.items as Row[] : [];
  const driveItemPageSize = 5;
  const driveItemPageCount = Math.max(1, Math.ceil(driveItems.length / driveItemPageSize));
  const visibleDriveItemPage = Math.min(driveItemPage, driveItemPageCount - 1);
  useEffect(() => setDriveItemPage(0), [selected?.id]);
  const [error, setError] = useState('');
  const [workflowNotice, setWorkflowNotice] = useState('');
  const [workflowNextQueue, setWorkflowNextQueue] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [references, setReferences] = useState<ReferenceOptions>({});
  useEffect(() => { setCursor(''); setSelected(null); setDetail(null); }, [receiptStatus, receiptCampaign, receiptWarehouse]);
  useEffect(() => {
    if (page !== 'intake' && page !== 'review') return;
    setSeenFilters((current) => {
      const next = { campaigns: { ...current.campaigns }, warehouses: { ...current.warehouses } };
      const campaignName = (id: string) => (references.campaignNames || []).find((option) => option.value === id)?.label;
      for (const campaignId of Object.keys(next.campaigns)) {
        const resolved = campaignName(campaignId);
        if (resolved) next.campaigns[campaignId] = resolved;
      }
      for (const item of items) {
        const campaignId = string(item.campaign_id);
        if (campaignId) next.campaigns[campaignId] = campaignName(campaignId) || `Chiến dịch …${campaignId.slice(-6)}`;
        const warehouseId = string(item.intake_warehouse_id);
        if (warehouseId) next.warehouses[warehouseId] = string(item.warehouse_name) || `Kho …${warehouseId.slice(-6)}`;
      }
      return JSON.stringify(next) === JSON.stringify(current) ? current : next;
    });
  }, [items, page, references.campaignNames]);
  useEffect(() => {
    const cacheKey = `${user.id}:${canBrowseWarehouses}`;
    const cached = referenceCache.get(cacheKey);
    if (revision === 0 && cached && cached.expiresAt > Date.now()) {
      setReferences(cached.options);
      return;
    }
    let live = true;
    const sources = [
      ['warehouses', 'logistics', '/warehouses'],
      ['drives', 'logistics', '/donation-drives'],
      ['items', 'logistics', '/items'],
      ['campaigns', 'response', '/campaigns'],
      ['publicCampaigns', 'response', '/public/campaigns'],
    ] as const;
    void Promise.allSettled(sources.map(([key, service, path]) =>
      (!canBrowseWarehouses && key === 'warehouses') || (warehouseStaff && key === 'campaigns') ? Promise.resolve([] as Row[]) : fetchAll<Row>(service, path))).then((results) => {
      if (!live) return;
      const options: Record<string, { value: string; label: string }[]> = {};
      results.forEach((result, index) => {
        if (result.status !== 'fulfilled') return;
        const key = sources[index][0];
        if (key === 'campaigns' || key === 'publicCampaigns') {
          const names = new Map((options.campaignNames || []).map((option) => [option.value, option.label]));
          const statuses = new Map((options.campaignStatuses || []).map((option) => [option.value, option.label]));
          for (const item of result.value) {
            if (!item.id) continue;
            const title = string(item.name) || string(item.title);
            if (title && !names.has(item.id)) names.set(item.id, title);
            if (item.status && !statuses.has(item.id)) statuses.set(item.id, string(item.status));
          }
          options.campaignNames = [...names].map(([value, label]) => ({ value, label }));
          options.campaignStatuses = [...statuses].map(([value, label]) => ({ value, label }));
        }
        if (key === 'items') options.itemScales = result.value.filter(item => item.id && Number.isInteger(Number((item.unit as Row | undefined)?.scale)))
          .map(item => ({ value: item.id!, label: String((item.unit as Row).scale) }));
        if (key === 'items') options.itemUnits = result.value.filter(item => item.id && string((item.unit as Row | undefined)?.display_name))
          .map(item => ({ value: item.id!, label: string((item.unit as Row).display_name) }));
        if (key !== 'publicCampaigns') {
          options[key] = result.value
            .filter((item) => (item.id || item.code) && (!['campaigns', 'warehouses', 'items'].includes(key) || item.status === 'ACTIVE'))
            .map((item) => ({
              value: item.id!,
              label: string(item.name) || string(item.title) || string(item.identifier) ||
                  string(item.item_name) || `Mã …${item.id!.slice(-8)}`,
            }));
        }
      });
      if (!options.warehouses?.length) {
        const driveResult = results[1];
        if (driveResult.status === 'fulfilled') {
          options.driveWarehouses = driveResult.value
            .filter((drive) => drive.id && string(drive.intake_warehouse_id))
            .map((drive) => ({ value: drive.id!, label: string(drive.intake_warehouse_id) }));
          const byWarehouse = new Map<string, string>();
          for (const drive of driveResult.value) {
            const warehouseId = string(drive.intake_warehouse_id);
            if (warehouseId && !byWarehouse.has(warehouseId)) {
              byWarehouse.set(warehouseId, string(drive.warehouse_name) || `Kho tiếp nhận · …${warehouseId.slice(-8)}`);
            }
          }
          options.warehouses = [...byWarehouse].map(([value, label]) => ({ value, label }));
        }
      }
      setReferences(options);
      referenceCache.set(cacheKey, { expiresAt: Date.now() + 30_000, options });
    });
    return () => { live = false; };
  }, [revision, user.id, canBrowseWarehouses]);
  const warehouseOptions = [...(references.warehouses || [])];
  useEffect(() => {
    if (!initialReportFilters.current.warehouse && warehouseOptions.length) {
      initialReportFilters.current.warehouse = true;
      if (!warehouseOptions.some(option => option.value === warehouse)) setWarehouse(warehouseOptions[0].value);
    }
  }, [references]);
  for (const item of items) {
    const id = string(item.warehouse_id);
    if (id && !warehouseOptions.some((option) => option.value === id))
      warehouseOptions.push({ value: id, label: `Kho đang sử dụng · …${id.slice(-8)}` });
  }
  const warehouseName = (id: unknown) =>
    warehouseOptions.find((warehouse) => warehouse.value === id)?.label ||
    (typeof id === 'string' ? `Kho mã …${id.slice(-8)}` : 'Chưa rõ kho');
  const lineQuantity = (item: Row, value: unknown) => quantityWithUnit(item, value, references.itemUnits?.find(unit => unit.value === item.item_id)?.label);
  const route =
    page === 'assets'
      ? `/${asset}`
      : page === 'reports'
        ? report === 'reconciliation'
          ? '/reconciliation'
          : `/reports/${report}`
        : page === 'review' && reviewTab === 'disputes'
          ? '/donation-disputes'
          : routes[page];
  const params = new URLSearchParams();
  params.set('limit', String(LIST_PAGE_SIZE));
  if ((page === 'stock' || (page === 'reports' && report === 'stock-summary')) && warehouse)
    params.set('warehouse_id', warehouse);
  if (cursor) params.set('cursor', cursor);
  const isDisputeStatus = (disputeStatuses as readonly string[]).includes(receiptStatus);
  const isMergedReview = page === 'review' && reviewTab === 'all';
  const isReceiptList = page === 'intake' || (page === 'review' && reviewTab === 'receipts');
  const isDisputeList = page === 'review' && reviewTab === 'disputes';
  const showReceiptDateFilter = page === 'intake' || page === 'review';
  const isDisputeItem = (item: Row | null | undefined) =>
    Boolean(item && (item._recordKind === 'dispute' || isDisputeList || (item.opened_at != null && item.delivery_id != null)));
  const isDisputeSelected = isDisputeItem(selected);
  const showReceiptScopeFilters = isReceiptList || (isMergedReview && !isDisputeStatus);
  const listFilter = operationListFilter(page, reviewTab);
  if (listFilter && listSearch) params.set('q', listSearch);
  if (page === 'drives' && driveDateFilter.from) params.set('from', filterDayIso(driveDateFilter.from));
  if (page === 'drives' && driveDateFilter.to) params.set('to', filterDayIso(driveDateFilter.to, true));
  if (showReceiptDateFilter && receiptDateFilter.from) params.set('from', filterDayIso(receiptDateFilter.from));
  if (showReceiptDateFilter && receiptDateFilter.to) params.set('to', filterDayIso(receiptDateFilter.to, true));
  if (listFilter?.statuses && page !== 'review' && !isReceiptList && listStatus) params.set('status', listStatus);
  if (isDisputeList && receiptStatus) params.set('status', receiptStatus);
  if (isReceiptList) {
    if (receiptCampaign) params.set('campaign_id', receiptCampaign);
    if (receiptWarehouse) params.set('warehouse_id', receiptWarehouse);
    if (receiptStatus) params.set('status', receiptStatus);
  }
  if (page === 'reports' && report === 'reconciliation' && warehouse)
    params.set('warehouse_id', warehouse);
  const path = route + (params.size ? `?${params}` : '');
  const ready = !(page === 'reports' && report === 'reconciliation' && !warehouse);
  useEffect(() => {
    if (!route || !ready) {
      setItems([]);
      setNext(null);
      setGeneratedAt('');
      setSelected(null);
      setError('');
      setLoading(false);
      return;
    }
    let live = true;
    setLoading(true);
    setError('');
    if (!cursor) setItems([]);
    const loadList = async () => {
      if (isMergedReview) {
        const parsedCursor = (() => {
          if (!cursor) return { r: '', d: '' };
          try {
            const parsed = JSON.parse(cursor) as { r?: string | null; d?: string | null };
            return { r: parsed.r ?? null, d: parsed.d ?? null };
          } catch {
            return { r: '', d: '' };
          }
        })();
        const needReceipts = !isDisputeStatus && parsedCursor.r !== null;
        const needDisputes = !receiptCampaign && !receiptWarehouse && (!receiptStatus || isDisputeStatus) && parsedCursor.d !== null;
        const receiptParams = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
        if (listSearch) receiptParams.set('q', listSearch);
        if (receiptCampaign) receiptParams.set('campaign_id', receiptCampaign);
        if (receiptWarehouse) receiptParams.set('warehouse_id', receiptWarehouse);
        if (receiptStatus && !isDisputeStatus) receiptParams.set('status', receiptStatus);
        if (receiptDateFilter.from) receiptParams.set('from', filterDayIso(receiptDateFilter.from));
        if (receiptDateFilter.to) receiptParams.set('to', filterDayIso(receiptDateFilter.to, true));
        if (parsedCursor.r) receiptParams.set('cursor', parsedCursor.r);
        const disputeParams = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
        if (listSearch) disputeParams.set('q', listSearch);
        if (isDisputeStatus) disputeParams.set('status', receiptStatus);
        if (receiptDateFilter.from) disputeParams.set('from', filterDayIso(receiptDateFilter.from));
        if (receiptDateFilter.to) disputeParams.set('to', filterDayIso(receiptDateFilter.to, true));
        if (parsedCursor.d) disputeParams.set('cursor', parsedCursor.d);
        const [receiptRes, disputeRes] = await Promise.all([
          needReceipts ? api<List>('logistics', `/donation-deliveries?${receiptParams}`) : Promise.resolve<List>({ items: [] }),
          needDisputes ? api<List>('logistics', `/donation-disputes?${disputeParams}`) : Promise.resolve<List>({ items: [] }),
        ]);
        return {
          ...mergeReview<Row>(receiptRes, disputeRes, parsedCursor, LIST_PAGE_SIZE),
          generatedAt: receiptRes.generated_at || disputeRes.generated_at || '',
        };
      }
      const value = await api<List>('logistics', path);
      return {
        items: value.items || [],
        nextCursor: value.next_cursor || (value.more ? value.cursor || null : null),
        generatedAt: value.generated_at || '',
      };
    };
    loadList()
      .then((value) => {
        if (live) {
          setItems(value.items);
          setSelected(current => current
            ? value.items.find(item => operationRecordKey(item) === operationRecordKey(current)) || (cursor ? current : null)
            : null);
          setNext(value.nextCursor);
          setGeneratedAt(value.generatedAt);
        }
      })
      .catch((cause) => {
        if (live) setError(cause instanceof Error ? cause.message : 'Không thể tải dữ liệu.');
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [path, ready, revision, isMergedReview, isDisputeStatus, receiptCampaign, receiptWarehouse, receiptStatus, listSearch, cursor]);
  useEffect(() => {
    if (!selected) {
      setDetail(null);
      return;
    }
    let live = true;
    setDetail(null);
    const detailPath =
      page === 'intake' || (page === 'review' && !isDisputeItem(selected))
        ? selected.receipt_id
          ? `/donation-receipts/${selected.receipt_id}`
          : ''
        : '';
    if (!detailPath) {
      setDetail(selected);
      return;
    }
    api<Row>('logistics', detailPath)
      .then((value) => {
        if (live) setDetail(value);
      })
      .catch((cause) => {
        if (live) setError(cause instanceof Error ? cause.message : 'Không thể tải chi tiết.');
      });
    return () => {
      live = false;
    };
  }, [selected, revision, page, reviewTab, asset]);
  function done() {
    // Keep workflow records open so staff can follow the next processing step.
    const keepDetail = ((page === 'intake' || page === 'review') && selected?.receipt_id)
      || ((page === 'assets' || page === 'drives' || isDisputeSelected) && selected?.id);
    if (!keepDetail) setSelected(null);
    setDetail(null);
    setDetailTab('overview');
    setShowCreate(false);
    setRevision((value) => value + 1);
  }
  function closeDetail() {
    const refreshDisputes = refreshDisputesOnClose;
    setSelected(null);
    setDetail(null);
    setShowCreate(false);
    setRefreshDisputesOnClose(false);
    if (refreshDisputes) setRevision((value) => value + 1);
  }
  function command(spec: CommandSpec) {
    return (
      <CommandForm key={spec.path + String(spec.version ?? '')} spec={spec} onSuccess={() => done()} onStale={() => setRevision((value) => value + 1)} />
    );
  }
  function reloadReceipt() {
    setWorkflowNotice('Phiếu đã được cập nhật ở phiên khác. Hãy kiểm tra số lượng mới nhất trước khi thao tác tiếp.');
    done();
  }
  function counted(result?: { delivery?: { status?: string }; confirmation?: { matched: boolean; posted?: boolean } }) {
    const confirmation = result?.confirmation;
    const nextStatus = result?.delivery?.status;
    setWorkflowNextQueue(confirmation ? (confirmation.matched ? null : 'COUNTING') : null);
    setWorkflowNotice(confirmation
      ? confirmation.matched ? confirmation.posted ? 'Hai lượt kiểm đếm khớp nhau. Biên nhận đã ghi sổ kho.' : 'Hai lượt kiểm đếm khớp nhau. Kiểm tra trạng thái biên nhận để theo dõi ghi sổ.'
        : 'Hai lượt kiểm đếm chưa khớp. Hàng chưa được ghi sổ; mở mục “Cần đếm lại” để xử lý.'
      : nextStatus === 'REJECTED'
        ? 'Đã kiểm đếm và từ chối tiếp nhận toàn bộ hàng quyên góp (không nhập kho).'
        : nextStatus === 'POSTED' ? 'Đã kiểm đếm và ghi nhận vào tồn kho thành công.'
        : nextStatus === 'PENDING_REVIEW' ? 'Đã kiểm đếm. Biên nhận đang chờ duyệt, hàng chưa được nhập kho.'
        : 'Chưa xác nhận được việc nhập kho. Vui lòng xem trạng thái biên nhận.');
    done();
  }
  const id = detail?.id;
  const version = number(detail?.version);
  const status = string(detail?.delivery_status || detail?.status);
  const disputeView = donationDisputeView({
    status,
    canReview: rights.has('REVIEWER'),
    recountAllowedByCurrentUser: detail?.recount_allowed_by_me === true,
    resolutionNote: string(detail?.resolution_note),
  });
  const canManageDrive = warehouseStaff || canManageCampaignOperations(user.grants, string(detail?.campaign_id) || null);
  const showActionsTab = page === 'drives'
    ? ['DRAFT', 'OPEN', 'PAUSED'].includes(status) && canManageDrive
    : page === 'intake' ? rights.has('REVIEWER')
      : page === 'review' ? rights.has('REVIEWER') : false;
  const inlineActions = page === 'intake' || page === 'review';
  const stockDetail = page === 'stock' || (page === 'reports' && report === 'stock-summary');
  const receiptId =
    page === 'intake' || (page === 'review' && !isDisputeSelected)
      ? string(selected?.receipt_id)
      : '';
  const count = detail?.count as Row | null | undefined;
  const recount = Array.isArray(detail?.recount) ? detail.recount as RecountLine[] : [];
  const ownPendingCount = count?.is_own_count === true;
  const countedBefore = count?.is_count_author === true;
  const waitingOriginalCounterRecount =
    status === 'COUNTING' &&
    (detail?.review as Row | null | undefined)?.decision === 'REQUEST_RECOUNT' &&
    !countedBefore;
  const receiptReview = receiptReviewState({ page, isDispute: isDisputeSelected, status,
    canReview: rights.has('REVIEWER'), hasReview: Boolean(detail?.review), isOwnCount: ownPendingCount,
    isCountAuthor: countedBefore });
  const canCount = rights.has('REVIEWER') && (page === 'intake' || (page === 'review' && !isDisputeSelected));
  const canCreatePage = page === 'drives' && canBrowseWarehouses;
  function clearReceiptFilters() {
    const url = new URL(window.location.href);
    url.searchParams.delete('receipt_campaign');
    url.searchParams.delete('receipt_warehouse');
    url.searchParams.set('receipt_status', '');
    if (page === 'review') url.searchParams.set('view', 'all');
    window.history.pushState(null, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
  const createTitle = page === 'drives' ? 'Tạo đợt quyên góp' : 'Thêm kho';
  useEffect(() => { setShowCreate(false); }, [page, asset]);
  const pageActions = <>
    <button type="button" className="button secondary refresh-action" disabled={loading} onClick={() => { setCursor(''); setRevision((value) => value + 1); }}>Làm mới</button>
    {canCreatePage && <button type="button" className="button primary list-create-button" onClick={() => {
      setLocalEdit(undefined);
      if (page === 'drives' && !warehouseStaff) {
        const url = new URL(window.location.href);
        url.search = new URLSearchParams({ workspace: 'operations', page: 'assets', view: 'warehouses', create: 'drive' }).toString();
        window.history.pushState(null, '', url);
        window.dispatchEvent(new PopStateEvent('popstate'));
        return;
      }
      setSelected(null); setDetail(null); setShowCreate(true);
    }}>{createTitle}</button>}
  </>;
  return (
    <div className={`operations-workspace${page === 'assets' && asset === 'warehouses' ? ' operations-workspace--warehouse-map' : ''}`}>
      <section className="card">
        {listFilter && <ListFilters search={listSearch} onSearch={(value) => { setListSearch(value); setCursor(''); setSelected(null); setDetail(null); }}
          searchLabel={listFilter.label} searchPlaceholder={listFilter.placeholder} loading={loading}
          {...(listFilter.statuses ? {
            status: page === 'review' || isReceiptList ? receiptStatus : listStatus,
            statuses: listFilter.statuses,
            statusLabel: listFilter.statusLabel,
            onStatus: (value: string) => {
              if (page === 'review' || isReceiptList) setReceiptStatus(value);
              else setListStatus(value);
              setCursor(''); setSelected(null); setDetail(null);
            },
          } : {})}
          extraActive={Boolean(
            (showReceiptScopeFilters && (receiptCampaign || receiptWarehouse)) ||
            (page === 'review' && reviewTab !== 'all') ||
            (page === 'drives' && (driveDateFilter.from || driveDateFilter.to)) ||
            (showReceiptDateFilter && (receiptDateFilter.from || receiptDateFilter.to))
          )}
          onClear={() => { if (page === 'review' || isReceiptList) clearReceiptFilters(); if (page === 'drives') { setDriveDateDraft({ from: '', to: '' }); setDriveDateFilter({ from: '', to: '' }); setDriveDateError(''); setCursor(''); } if (showReceiptDateFilter) { setReceiptDateDraft({ from: '', to: '' }); setReceiptDateFilter({ from: '', to: '' }); setReceiptDateError(''); setCursor(''); } }}
          summary={<><strong>{items.length}</strong> mục trên trang</>} actions={pageActions}>
          {page === 'drives' && <div className="campaign-date-filter">
            <AuditDateRangePicker value={driveDateDraft} invalid={Boolean(driveDateError)} onChange={(range) => { setDriveDateDraft(range); setDriveDateError(''); }} />
            <button type="button" className="button secondary" onClick={() => {
              if (driveDateDraft.from && driveDateDraft.to && driveDateDraft.from > driveDateDraft.to) { setDriveDateError('Ngày bắt đầu phải trước hoặc cùng ngày kết thúc.'); return; }
              setDriveDateFilter(driveDateDraft); setCursor('');
            }}>Lọc ngày mở</button>
            {driveDateError && <small className="field-error" role="alert">{driveDateError}</small>}
          </div>}
          {showReceiptDateFilter && <div className="campaign-date-filter">
            <AuditDateRangePicker value={receiptDateDraft} invalid={Boolean(receiptDateError)} onChange={(range) => { setReceiptDateDraft(range); setReceiptDateError(''); }} />
            <button type="button" className="button secondary" onClick={() => {
              if (receiptDateDraft.from && receiptDateDraft.to && receiptDateDraft.from > receiptDateDraft.to) { setReceiptDateError('Ngày bắt đầu phải trước hoặc cùng ngày kết thúc.'); return; }
              setReceiptDateFilter(receiptDateDraft); setCursor('');
            }}>{isDisputeList ? 'Lọc ngày mở' : 'Lọc ngày tiếp nhận'}</button>
            {receiptDateError && <small className="field-error" role="alert">{receiptDateError}</small>}
          </div>}
          {page === 'review' && (
            <span className="filter-bar__select" data-static-label>
              <Dropdown aria-label="Loại hồ sơ" value={reviewTab} onChange={(event) => {
                const nextTab = event.target.value as (typeof reviewViews)[number];
                setReviewTab(nextTab);
                if (nextTab === 'disputes' && receiptStatus && !(disputeStatuses as readonly string[]).includes(receiptStatus)) setReceiptStatus('');
                if (nextTab === 'receipts' && (disputeStatuses as readonly string[]).includes(receiptStatus)) setReceiptStatus('');
                setCursor(''); setSelected(null); setDetail(null);
              }}>
                <option value="all">Tất cả (Biên nhận & Khiếu nại)</option>
                <option value="receipts">Biên nhận</option>
                <option value="disputes">Khiếu nại</option>
              </Dropdown>
            </span>
          )}
          {showReceiptScopeFilters && <>
            <span className="filter-bar__select" data-static-label>
              <Dropdown aria-label="Chiến dịch" value={receiptCampaign} onChange={(event) => { setReceiptCampaign(event.target.value); setCursor(''); setSelected(null); setDetail(null); }}>
                <option value="">Tất cả chiến dịch</option>
                {Object.entries(seenFilters.campaigns).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
              </Dropdown>
            </span>
            <span className="filter-bar__select" data-static-label>
              <Dropdown aria-label="Kho" value={receiptWarehouse} onChange={(event) => { setReceiptWarehouse(event.target.value); setCursor(''); setSelected(null); setDetail(null); }}>
                <option value="">Tất cả kho</option>
                {Object.entries(seenFilters.warehouses).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
              </Dropdown>
            </span>
          </>}
        </ListFilters>}
        {!listFilter && page !== 'reports' && !(page === 'assets' && asset === 'warehouses') && <div className="list-toolbar" aria-label={page === 'review' && reviewTab === 'disputes' ? 'Xử lý khiếu nại' : headings[page]}>
          <div className="list-toolbar__actions">{pageActions}</div>
        </div>}
        {page === 'assets' && asset === 'warehouses' && <WarehouseMapManager
          canManage={rights.has('OPERATIONS_MANAGER')} canManageDrives={rights.has('OPERATIONS_MANAGER') || rights.has('COORDINATOR')}
          warehouseOptions={warehouseOptions} campaigns={references.campaigns || []} items={references.items || []} itemScales={references.itemScales || []} itemUnits={references.itemUnits || []}
          refreshKey={revision} onChanged={() => setRevision((value) => value + 1)} onRefresh={() => { setCursor(''); setRevision(value => value + 1); }} />}
        {page === 'reports' && <div className="report-toolbar">
          <Tabs idBase="operations-report" ariaLabel="Loại báo cáo" value={report}
            items={[{ id: 'stock-summary', label: 'Tồn kho' }, { id: 'reconciliation', label: 'Kiểm tra số liệu' }]}
            onChange={(value) => { setReport(value as typeof report); setCursor(''); setSelected(null); }} />
          <div className="report-toolbar__row">
            <span data-static-label>
              <Dropdown aria-label={report === 'reconciliation' ? 'Kho cần đối soát' : 'Kho cần xem tồn'} value={warehouse} onChange={(event) => {
                setWarehouse(event.target.value);
                setCursor(''); setSelected(null); setDetail(null);
              }}>
                <option value="">{report === 'reconciliation' ? 'Chọn kho cần đối soát' : 'Tất cả kho được cấp quyền'}</option>
                {warehouseOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </Dropdown>
            </span>
            {generatedAt && <small>Cập nhật lúc {timeLabel(generatedAt)}</small>}
            <div className="list-toolbar__actions">{pageActions}</div>
          </div>
        </div>}
        {page === 'stock' && <label className="filter">
          Kho cần xem tồn
          <Dropdown value={warehouse} onChange={(event) => {
            setWarehouse(event.target.value);
            setCursor(''); setSelected(null); setDetail(null);
          }}>
            <option value="">Tất cả kho được cấp quyền</option>
            {warehouseOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </Dropdown>
        </label>}
        {!ready && <p>Chọn kho hoặc chiến dịch để tải báo cáo theo phạm vi được cấp quyền.</p>}
        {workflowNotice && <p className="notice" role="status">{workflowNotice}</p>}
        {page === 'review' && workflowNextQueue && receiptStatus !== workflowNextQueue && <button type="button" className="button secondary" onClick={() => { setReceiptStatus(workflowNextQueue); setCursor(''); setSelected(null); setDetail(null); }}>{workflowNextQueue === 'COUNTING' ? 'Xem phiếu cần đếm lại' : 'Xem phiếu cần xác nhận'}</button>}
        {loading && <p role="status">Đang tải dữ liệu…</p>}
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        {page === 'reports' && <ReportActions key={path}
          disabled={loading || !!error || !ready || !items.length}
          build={async () => {
            const check = report === 'reconciliation';
            const query = new URLSearchParams(params);
            const records = await reportRows<Row>((after) => {
              if (after) query.set('cursor', after);
              else query.delete('cursor');
              return api<List & {items: Row[]}>('logistics', route + '?' + query);
            });
            return {
              title: check ? 'Báo cáo đối soát kho' : 'Báo cáo tồn kho',
              subtitle: warehouse ? warehouseName(warehouse) : 'Tất cả kho được cấp quyền',
              note: check ? 'Dấu “—” thể hiện số liệu chưa có. Số 0 thể hiện số lượng bằng không.'
                : 'Số lượng khả dụng bằng tồn thực tế trừ số lượng đã giữ.',
              numericColumns: check ? reconciliationMetrics.map((_, index) => index + 2) : [3, 4, 5],
              headers: check ? ['Vật phẩm', 'Đơn vị', ...reconciliationMetrics.map(([, title]) => title), 'Kết quả kiểm tra']
                : ['Vật phẩm', 'Đơn vị', 'Kho', 'Khả dụng', 'Đã giữ', 'Tồn thực tế'],
              rows: records.map(row => {
                const item = row.item as Row | undefined;
                const name = string(item?.name) || string(row.item_name) || row.name || 'Vật phẩm';
                const unit = itemUnitName(row.item_id || item?.id, string((row.unit as Row)?.display_name) || string(row.unit) || string(row.unit_name)) || '—';
                return check ? [name, unit, ...reconciliationMetrics.map(([key]) => quantityCell(row[key])), reconciliationResult(row.flags).text]
                  : [name, unit, string(row.warehouse_name) || warehouseName(row.warehouse_id || warehouse),
                    quantityCell(row.available), quantityCell(row.reserved), quantityCell(row.on_hand)];
              }),
            };
          }} />}
        {generatedAt && page !== 'reports' && <p className="muted">Dữ liệu tạo lúc {timeLabel(generatedAt)}</p>}
        {!loading && ready && !error && !items.length && (
          <div className="empty">{page === 'review' && receiptStatus === 'COUNTING' ? 'Không có phiếu cần đếm lại theo bộ lọc đang chọn.' : 'Không có kết quả theo bộ lọc đang chọn.'}</div>
        )}
        {page === 'stock' || (page === 'reports' && report === 'stock-summary') ? (
          <>
            <p className="table-swipe-hint">Vuốt ngang bảng để xem các cột số lượng.</p>
            <div className="stock-table-scroll" role="region" aria-label="Tồn kho và lượng hàng có thể giao" tabIndex={0}>
              <ResponsiveTable compact={[0, -3]} className="stock-table stock-table--summary">
                <thead>
                  <tr>
                    <th>Vật phẩm</th>
                    {!warehouse && <th>Kho</th>}
                    <th className="numeric">Khả dụng</th>
                    <th className="numeric">Đã giữ</th>
                    <th className="numeric">Tồn thực tế</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr
                      key={operationRecordKey(item)}
                      className={selected && operationRecordKey(selected) === operationRecordKey(item) ? 'selected' : ''}
                    >
                      <th scope="row">
                        <button
                          type="button"
                          className="table-row-link"
                          onClick={() => setSelected(item)}
                        >
                          {string((item.item as Row | undefined)?.name) ||
                            string(item.item_name) ||
                            item.name ||
                            'Vật phẩm'}
                        </button>
                        <small className="stock-unit">{itemUnitName(item.item_id || (item.item as Row | undefined)?.id, string((item.unit as Row | undefined)?.display_name) || string(item.unit) || string(item.unit_name)) || 'Chưa rõ đơn vị'}</small>
                      </th>
                      {!warehouse && <td>
                        {string(item.warehouse_name) ||
                          (item.warehouse_id ? warehouseName(item.warehouse_id) : '—')}
                      </td>}
                      <td className="numeric">
                        <strong className={`available-value${Number(item.available) === 0 ? ' available-value--empty' : ''}`}>{quantity(item.available)}</strong>
                      </td>
                      <td className="numeric">{quantity(item.reserved)}</td>
                      <td className="numeric">{quantity(item.on_hand)}</td>
                    </tr>
                  ))}
                </tbody>
              </ResponsiveTable>
            </div>
          </>
        ) : page === 'reports' && report === 'reconciliation' ? (
          <ReconciliationTable rows={items} />
        ) : page === 'assets' ? null : (
          <div className="operations-table-scroll" role="region" aria-label={`Bảng ${headings[page] || 'bản ghi'}`} tabIndex={0}>
            <ResponsiveTable compact={[0, -2, -1]} className={`operations-record-table${page === 'drives' ? ' operations-record-table--drives' : ''}`}>
              <thead><tr><th scope="col">{page === 'assets' ? 'Kho' : page === 'intake' ? 'Người đóng góp' : page === 'review' ? 'Mã phiếu' : page === 'drives' ? 'Đợt quyên góp' : 'Vật phẩm'}</th>
                {page === 'review' && <th scope="col">Loại</th>}
                {page !== 'assets' && page !== 'drives' && <th scope="col">{page === 'intake' || page === 'review' ? 'Đợt quyên góp' : 'Nhu cầu và kết quả'}</th>}
                {page === 'drives' && <><th scope="col">Nhu cầu và tiến độ</th><th scope="col">Lượt đóng góp</th></>}
                <th scope="col">{page === 'drives' ? 'Thời gian' : isDisputeList ? 'Mở lúc' : isMergedReview ? 'Thời gian' : 'Tiếp nhận lúc'}</th><th scope="col">Trạng thái</th><th scope="col">Thao tác</th></tr></thead>
              <tbody>{items.map((item) => <tr key={operationRecordKey(item)}>
                <th scope="row" className={page === 'review' && !isDisputeItem(item) ? 'operations-record-table__receipt-code' : undefined}>{page === 'review' && !isDisputeItem(item) ? <button type="button" className="table-row-link" onClick={() => { setDetailTab('overview'); setSelected(item); }}>{recordTitle(page, item)}</button> : page === 'assets' && asset === 'warehouses' && item.id
                  ? <a className="table-row-link" href={`?workspace=operations&page=assets&view=warehouses&warehouse_id=${encodeURIComponent(item.id)}&warehouse_name=${encodeURIComponent(recordTitle(page, item))}`} aria-label={`Xem tồn kho ${recordTitle(page, item)}`}>{recordTitle(page, item)}</a>
                  : recordTitle(page, item)}
                  {page === 'drives' && <small className="drive-row__meta">
                    {string(item.warehouse_name) || 'Kho tiếp nhận chưa rõ'}
                    {' · '}{item.campaign_id ? references.campaignNames?.find((option) => option.value === item.campaign_id)?.label || 'Có chiến dịch liên kết' : 'Không liên kết chiến dịch'}
                  </small>}</th>
                {page === 'review' && <td>{isDisputeItem(item) ? <span className="chip">Khiếu nại</span> : <span className="chip">Biên nhận</span>}</td>}
                {page === 'drives' && <td><DriveNeedProgress items={Array.isArray(item.items) ? item.items as Row[] : []} /></td>}
                {page === 'drives' && <td className="drive-row__donations">
                  <strong>{Number(item.delivery_count ?? 0)}</strong> lượt
                  <small>{Number(item.posted_delivery_count ?? 0)} đã nhập kho</small>
                </td>}
                {page !== 'assets' && page !== 'drives' && <td>{item.requested != null ? `Cần ${quantityWithUnit(item, item.requested)} · Đã giao ${quantityWithUnit(item, item.delivered)}`
                  : item.active_requested != null ? `Cần ${quantityWithUnit(item, item.active_requested)} · Đã giao ${quantityWithUnit(item, item.delivered)}`
                  : item.drive_title ? string(item.drive_title)
                  : item.warehouse_name ? string(item.warehouse_name)
                  : item.donor_name ? `Người đóng góp: ${string(item.donor_name)}`
                  : item.receipt_id ? 'Đã lập biên nhận' : '—'}</td>}
                <td>{page === 'drives' ? <>{item.opens_at ? driveTime(item.opens_at) : 'Không đặt giờ bắt đầu'}{item.closes_at && ` → ${driveTime(item.closes_at)}`}</>
                  : (item.created_at || item.opened_at) ? timeLabel(item.created_at || item.opened_at) : '—'}</td>
                <td>{item.status ? <StatusBadge status={item.status} /> : '—'}</td>
                <td><button type="button" className="button secondary" aria-label={`Xem chi tiết ${recordTitle(page, item)}`} onClick={() => { setDetailTab('overview'); setSelected(item); }}>Chi tiết</button></td>
              </tr>)}</tbody>
            </ResponsiveTable>
          </div>
        )}
        {page !== 'assets' && <ListNav page={pageIndex} hasNext={Boolean(next)} loading={loading} onPrev={prevPage} onNext={() => next && setCursor(next)} count={items.length} />}
      </section>
      {(selected || showCreate) && <DetailSurface canClose={canNavigateAway} key={selected?.id || 'create'} className={`operations-detail-transition operations-management-dialog${page === 'drives' && selected ? ' drive-detail-dialog' : ''}${isDisputeSelected ? ' dispute-detail-dialog' : ''}`} heading={selected ? recordTitle(page, selected) : createTitle} modal open={Boolean(selected) || showCreate} onClose={closeDetail} label={selected ? `Chi tiết ${recordTitle(page, selected)}` : createTitle}>
        <div className="operations-management-dialog__body">
        {warehouseStaff && showCreate && !selected && assignedWarehouse && (
          <DriveCreateForm warehouses={warehouseOptions} campaigns={[]} items={references.items || []}
            itemScales={references.itemScales || []} lockedWarehouseId={assignedWarehouse}
            initialLocation={localArea} areaFor={() => localArea} edit={localEdit} onSuccess={done} />
        )}
        {selected && !detail && <p role="status">Đang tải chi tiết…</p>}
        {selected && detail && isDisputeSelected ? (
          <div className="dispute-detail">
            <div className="dispute-detail__meta-bar">
              <span className="dispute-detail__drive">{string(detail.drive_title) || string(selected.drive_title) || 'Đợt quyên góp'}</span>
              {Boolean(detail.opened_at) && <span className="dispute-detail__time">Mở lúc {timeLabel(detail.opened_at)}</span>}
            </div>
            <section className={`dispute-detail__status${status === 'RESOLVED' ? ' is-resolved' : ' is-open'}`} role="status" aria-label="Trạng thái khiếu nại">
              <div className="dispute-detail__status-head"><strong>Trạng thái khiếu nại</strong><StatusBadge status={status} /></div>
              <p>{status === 'RESOLVED'
                ? `Đã xử lý${detail.resolved_at ? ` lúc ${timeLabel(detail.resolved_at)}` : ''}. Kết quả xác minh được lưu bên dưới.`
                : status === 'RECOUNT_ALLOWED'
                  ? 'Đã cho phép đếm lại · chờ một người không liên quan đếm lại hàng một lần.'
                  : 'Đang mở · chờ một người không liên quan đến biên nhận xác minh và xử lý.'}</p>
            </section>
            <section className={`dispute-detail__callout${status === 'OPEN' ? ' is-open' : ''}`} aria-label="Nội dung khiếu nại">
              <span className="dispute-detail__eyebrow">Nội dung khiếu nại</span>
              <p className="dispute-detail__body">{string(detail.reason) || 'Chưa có nội dung khiếu nại.'}</p>
            </section>
            <dl className="dispute-detail__facts">
              <div>
                <dt>Đợt quyên góp</dt>
                <dd>{string(detail.drive_title) || string(selected.drive_title) || 'Chưa rõ'}</dd>
              </div>
              {Boolean(detail.public_code || selected.public_code) && (
                <div>
                  <dt>Mã phiếu</dt>
                  <dd className="dispute-detail__code">{string(detail.public_code) || string(selected.public_code)}</dd>
                </div>
              )}
              {Boolean(detail.donor_name || detail.donor_phone) && (
                <div>
                  <dt>{detail.donor_name ? 'Người đóng góp' : 'Liên hệ người gửi'}</dt>
                  <dd>{string(detail.donor_name) || string(detail.donor_phone)}</dd>
                </div>
              )}
              {Boolean(detail.opened_by_kind) && (
                <div>
                  <dt>Nguồn mở khiếu nại</dt>
                  <dd>{disputeOpenerLabel(detail.opened_by_kind)}</dd>
                </div>
              )}
              {Boolean(detail.opened_at) && (
                <div>
                  <dt>Thời điểm mở</dt>
                  <dd>{timeLabel(detail.opened_at)}</dd>
                </div>
              )}
              {Boolean(detail.resolved_at) && (
                <div>
                  <dt>Thời điểm xử lý</dt>
                  <dd>{timeLabel(detail.resolved_at)}</dd>
                </div>
              )}
            </dl>
            {Boolean(disputeView.resolutionNote) && (status === 'RESOLVED' || status === 'RECOUNT_ALLOWED') && (
              <section className="dispute-detail__resolution" aria-label={disputeView.resolutionNoteLabel}>
                <span className="dispute-detail__eyebrow">{disputeView.resolutionNoteLabel}</span>
                <p className="dispute-detail__body">{disputeView.resolutionNote}</p>
              </section>
            )}
            {id && disputeView.showRecountForm && (
              <section className="dispute-detail__resolve" aria-label="Đếm lại theo khiếu nại">
                <ReceiptCountForm
                  userId={user.id}
                  key={`recount-${id}`}
                  receiptId=""
                  deliveryId={string(detail.delivery_id) || string(selected.delivery_id)}
                  driveId={string(detail.drive_id) || string(selected.drive_id)}
                  driveTitle={string(detail.drive_title) || string(selected.drive_title)}
                  version={0}
                  existing={null}
                  recount={{ disputeId: id }}
                  onSuccess={() => {
                    setDetail(null);
                    setSelected(null);
                    setRevision((value) => value + 1);
                    toast.success('Đã ghi nhận kết quả đếm lại. Khiếu nại được đóng.');
                  }}
                />
              </section>
            )}
            {id && status === 'OPEN' && rights.has('REVIEWER') && (
              <section className="dispute-detail__resolve" aria-label="Giải quyết khiếu nại">
                <div className="dispute-detail__resolve-head">
                  <h3>Giải quyết khiếu nại</h3>
                  <p>Chỉ người chưa từng đếm, duyệt hoặc ghi sổ quyên góp này mới xử lý được. Chọn đã giải quyết xong, hoặc cho phép đếm lại: người duyệt độc lập (kể cả người cho phép) đếm lại một lần, số đếm lại là số chính thức và tồn kho được điều chỉnh theo.</p>
                </div>
                <CommandForm key={`resolve-dispute-${id}`} spec={{
                  title: 'Xác nhận giải quyết',
                  hideTitle: true,
                  service: 'logistics',
                  path: `/donation-disputes/${id}/resolve`,
                  successMessage: 'Đã ghi nhận kết quả xử lý khiếu nại.',
                  fields: [
                    { name: 'decision', label: 'Hướng xử lý', type: 'select', required: true, initialValue: 'CLOSE', options: [
                      { value: 'CLOSE', label: 'Đã giải quyết xong' },
                      { value: 'ALLOW_RECOUNT', label: 'Cho phép đếm lại (một lần)' },
                    ] },
                    { name: 'resolution_note', label: 'Ghi chú và căn cứ xử lý', type: 'textarea', required: true, maxLength: 2000, initialValue: 'Đã xem xét khiếu nại theo hướng xử lý đã chọn.' },
                  ],
                }} onSuccess={(result) => {
                  const resolved = result && typeof result === 'object' ? result as Row : {};
                  const resolvedAt = string(resolved.resolved_at) || new Date().toISOString();
                  const recountAllowed = string(resolved.status) === 'RECOUNT_ALLOWED';
                  const updated = recountAllowed
                    ? { ...resolved, status: 'RECOUNT_ALLOWED', resolved_at: null, recount_allowed_by_me: true }
                    : { ...resolved, status: 'RESOLVED', resolved_at: resolvedAt };
                  setDetail(current => current ? { ...current, ...updated } : current);
                  setSelected(current => current ? { ...current, ...updated } : current);
                  setRefreshDisputesOnClose(true);
                }} onStale={() => setRevision((value) => value + 1)} />
              </section>
            )}
          </div>
        ) : (
        <>
        {selected && inlineActions && <p style={{ margin: '0 0 12px' }}>
          {string(selected.drive_title) || 'Đợt quyên góp'}{selected.donor_name ? ` · ${string(selected.donor_name)}` : ''}{selected.warehouse_name ? ` · ${string(selected.warehouse_name)}` : ''} · <StatusBadge status={string(selected.status)} />
        </p>}
        {selected && detail && !['stock', 'assets', 'drives'].includes(page) && !stockDetail && !inlineActions && <Tabs items={[
          { id: 'overview', label: 'Thông tin' },
          { id: 'details', label: page === 'reports' ? 'Số liệu' : page === 'drives' ? 'Vật phẩm tiếp nhận' : 'Chi tiết' },
          ...(showActionsTab && !inlineActions ? [{ id: 'actions', label: 'Thao tác' }] : []),
        ]} value={detailTab} onChange={setDetailTab} ariaLabel="Nội dung bản ghi" idBase="operations-detail" />}
        {selected && <div id="operations-detail-tabpanel" style={page === 'review' ? { display: 'flex', flexDirection: 'column' } : undefined}>
        {detail && (
          <>
            <div hidden={page === 'drives' || inlineActions || detailTab !== 'overview'} role="tabpanel" aria-labelledby="operations-detail-tab-overview">
            <div className="detail-grid">
              {page === 'drives' && <>
                <p><strong>Tên đợt quyên góp</strong><span className="detail-value">{string(detail.title) || 'Chưa có tên'}</span></p>
                <p><strong>Mô tả</strong><span className="detail-value">{string(detail.description) || 'Chưa có mô tả'}</span></p>
                <p><strong>Chiến dịch liên kết</strong><span className="detail-value">{detail.campaign_id ? references.campaignNames?.find(item => item.value === detail.campaign_id)?.label || `Chiến dịch mã …${string(detail.campaign_id).slice(-8)}` : 'Không liên kết chiến dịch'}{detail.campaign_id ? (() => {
                  const currentStatus = references.campaignStatuses?.find(item => item.value === detail.campaign_id)?.label;
                  return currentStatus ? ` · ${label(currentStatus)}` : detail.campaign_status ? ` · Trạng thái được ghi nhận gần nhất: ${label(detail.campaign_status)}` : '';
                })() : ''}</span></p>
                <p><strong>Thời gian dự kiến</strong><span className="detail-value">Mở: {detail.opens_at ? timeLabel(detail.opens_at) : 'Chưa đặt'} · Đóng: {detail.closes_at ? timeLabel(detail.closes_at) : 'Chưa đặt'}</span></p>
              </>}
              {page === 'assets' && <>
                {<p><strong>Tên kho</strong><span className="detail-value">{string(detail.name) || 'Chưa có tên'}</span></p>}
                {asset === 'warehouses' && <p><strong>Bán kính phục vụ</strong><span className="detail-value">{detail.service_radius_m == null ? 'Chưa khai báo' : `${Number(detail.service_radius_m).toLocaleString('vi-VN')} m`}</span></p>}
                {['address_note', 'contact_note', 'operating_note'].map(field => string(detail[field]) && <p key={field}><strong>{{ address_note: 'Ghi chú địa chỉ', contact_note: 'Thông tin liên hệ', operating_note: 'Hướng dẫn hoạt động' }[field]}</strong><span className="detail-value">{string(detail[field])}</span></p>)}
                {<p><strong>Vị trí</strong><span className="detail-value">{(() => {
                  const coordinates = (detail.location as { coordinates?: unknown[] } | null)?.coordinates;
                  return coordinates?.length === 2 && coordinates.every(value => typeof value === 'number' && Number.isFinite(value))
                    ? `Vĩ độ ${coordinates[1]} · Kinh độ ${coordinates[0]}` : 'Chưa khai báo vị trí';
                })()}</span></p>}
              </>}
              {page === 'review' && isDisputeSelected && (
                <>
                  <p>
                    <strong>Đợt quyên góp</strong>
                    <span className="detail-value">{string(detail.drive_title) || 'Chưa rõ'}</span>
                  </p>
                  <p>
                    <strong>Nội dung cần rà soát</strong>
                    <span className="detail-value">{string(detail.reason) || 'Chưa có nội dung'}</span>
                  </p>
                  {Boolean(detail.resolution_note) && (
                    <p>
                      <strong>Kết quả xử lý</strong>
                      <span className="detail-value">{string(detail.resolution_note)}</span>
                    </p>
                  )}
                </>
              )}
              {(stockDetail || page === 'reports') && (
                <>
                  <p>
                    <strong>Vật phẩm</strong>
                    <span className="detail-value">
                      {string(detail.item_name) || string((detail.item as Row | undefined)?.name) || 'Chưa có tên'}
                    </span>
                  </p>
                  <p>
                    <strong>Đơn vị</strong>
                    <span className="detail-value">
                      {itemUnitName(detail.item_id || (detail.item as Row | undefined)?.id, string(detail.unit) || string((detail.unit as Row | undefined)?.display_name) || string(detail.unit_code)) || 'Chưa có'}
                    </span>
                  </p>
                </>
              )}
              <p>
                <strong>
                  {page === 'stock'
                      ? 'Mã dòng tồn kho'
                    : page === 'intake'
                      ? 'Mã tiếp nhận'
                      : 'Mã bản ghi'}
                </strong>
                <span className="detail-value">
                  {string(selected?.id || selected?.balance_id || selected?.warehouse_id) ||
                    'Không có mã riêng'}
                </span>
              </p>
              {status && (
                <p>
                  <strong>Trạng thái</strong>
                  <span className="detail-value">
                    {label(status)}
                  </span>
                </p>
              )}
              {version != null && (
                <p>
                  <strong>Phiên bản</strong>
                  <span className="detail-value">
                    {version}
                  </span>
                </p>
              )}
              {Boolean(detail.intake_warehouse_id) && (
                <p>
                  <strong>Kho tiếp nhận</strong>
                  <span className="detail-value">
                    {warehouseName(detail.intake_warehouse_id)}
                  </span>
                </p>
              )}
              {Boolean(detail.warehouse_id) && (
                <p>
                  <strong>Kho</strong>
                  <span className="detail-value">
                    {string(detail.warehouse_name) || warehouseName(detail.warehouse_id)}
                  </span>
                </p>
              )}
              {Boolean(detail.public_code) && (
                <p>
                  <strong>Mã công khai</strong>
                  <span className="detail-value">
                    {string(detail.public_code)}
                  </span>
                </p>
              )}
              {stockDetail && detail.on_hand != null && (
                <>
                  <p>
                    <strong>Tồn thực tế</strong>
                    <span className="detail-value">
                      {quantity(detail.on_hand)}
                    </span>
                  </p>
                  <p>
                    <strong>Đã giữ</strong>
                    <span className="detail-value">
                      {quantity(detail.reserved)}
                    </span>
                  </p>
                  <p>
                    <strong>Khả dụng</strong>
                    <span className="detail-value">
                      {quantity(detail.available)}
                    </span>
                  </p>
                </>
              )}
              {!stockDetail && detail.on_hand != null && (
                <p>
                  <strong>Tồn khả dụng</strong>
                  <span className="detail-value">
                    {quantity(detail.available)} / {quantity(detail.on_hand)}
                  </span>
                </p>
              )}
              {detail.held != null && (
                <p>
                  <strong>Tạm giữ</strong>
                  <span className="detail-value">
                    {quantity(detail.held)}
                  </span>
                </p>
              )}
              {detail.delivered != null && (
                <p>
                  <strong>Đã giao</strong>
                  <span className="detail-value">
                    {quantity(detail.delivered)}
                  </span>
                </p>
              )}
            </div>
            {page === 'assets' && id && version != null && status === 'ACTIVE' && rights.has('OPERATIONS_MANAGER') &&
              command({ title: 'Ngừng sử dụng', service: 'logistics', path: `/${asset}/${id}/deactivate`, version,
                warning: 'Ngừng sử dụng tài sản hoặc địa điểm này? Các phiếu đang liên quan có thể cần xử lý trước.' })}
            </div>
            <div hidden={page !== 'drives' && !inlineActions && detailTab !== 'details'} role={page === 'drives' ? undefined : 'tabpanel'} aria-labelledby={page === 'drives' || inlineActions ? undefined : 'operations-detail-tab-details'}>
            {inlineActions && <div className="receipt-detail-summary">
              <h3>Thông tin đóng góp</h3>
              <p><strong>Đợt quyên góp:</strong> {string(detail.drive_title) || string(selected.drive_title) || 'Chưa rõ'}</p>
              <p><strong>Người đóng góp:</strong> {string(detail.donor_name) || string(selected.donor_name) || 'Chưa rõ'}</p>
              <p><strong>Kho tiếp nhận:</strong> {string(detail.warehouse_name) || string(selected.warehouse_name) || 'Chưa rõ'}</p>
              <p><strong>Trạng thái:</strong> {label(status)}</p>
            </div>}
            {page === 'drives' && <section aria-label="Vật phẩm cần tiếp nhận">
              <h3>Vật phẩm cần tiếp nhận</h3>
              {status === 'DRAFT' && id && warehouseStaff && !detail.campaign_id && <button type="button" className="button secondary" onClick={() => {
                const coords = (detail.location as {coordinates?: [number, number]} | null)?.coordinates;
                setLocalEdit({id, version: Number(detail.version), initial: {
                  title: string(detail.title), description: string(detail.description), campaignId: '',
                  opensAt: string(detail.opens_at) || null, closesAt: string(detail.closes_at) || null,
                  location: coords ? { longitude: coords[0], latitude: coords[1] } : null, locationNote: string(detail.location_note),
                  lines: driveItems.map(item => ({ item_id: string(item.item_id), target_quantity: string(item.target_quantity), acceptance_note: string(item.acceptance_note) })),
                }});
                setSelected(null); setDetail(null); setShowCreate(true);
              }}>Chỉnh sửa bản nháp</button>}
              {status === 'DRAFT' && id && canCreatePage && !warehouseStaff && <a className="button secondary" href={`?workspace=operations&page=assets&view=warehouses&edit_drive=${encodeURIComponent(id)}`}>Chỉnh sửa bản nháp</a>}
              {driveItems.length > 0 ? <>
                <div className="operations-table-scroll" role="region" aria-label="Bảng vật phẩm cần tiếp nhận" tabIndex={0}>
                  <ResponsiveTable compact={[0, 1, 2]} className="drive-items-table">
                    <thead><tr><th scope="col">Vật phẩm</th><th scope="col">Số lượng mục tiêu</th><th scope="col">Số lượng tiếp nhận</th></tr></thead>
                    <tbody>{driveItems.slice(visibleDriveItemPage * driveItemPageSize, (visibleDriveItemPage + 1) * driveItemPageSize).map((item, index) => <tr key={string(item.item_id) || `${visibleDriveItemPage}-${index}`}>
                      <th scope="row">{string(item.item_name) || 'Vật phẩm chưa có tên'}</th>
                      <td>{quantityWithUnit(item, item.target_quantity)}</td>
                      <td>{quantityWithUnit(item, item.accepted_total ?? '0')}</td>
                    </tr>)}</tbody>
                  </ResponsiveTable>
                </div>
                {driveItems.length > driveItemPageSize && <nav className="pager drive-items-pager" aria-label="Phân trang vật phẩm tiếp nhận">
                  <span className="pager__info">{visibleDriveItemPage * driveItemPageSize + 1}–{Math.min((visibleDriveItemPage + 1) * driveItemPageSize, driveItems.length)} / {driveItems.length} vật phẩm · Trang {visibleDriveItemPage + 1}/{driveItemPageCount}</span>
                  <div className="pager__buttons">
                    <button type="button" className="pager__btn" disabled={visibleDriveItemPage === 0} onClick={() => setDriveItemPage(visibleDriveItemPage - 1)}>‹ Trang trước</button>
                    <button type="button" className="pager__btn" disabled={visibleDriveItemPage >= driveItemPageCount - 1} onClick={() => setDriveItemPage(visibleDriveItemPage + 1)}>Trang sau ›</button>
                  </div>
                </nav>}
              </> : <div className="empty drive-items-empty"><p>Đợt này chưa khai báo danh sách vật phẩm tiếp nhận.</p>{string(detail.description) && <p>Mô tả: {string(detail.description)}</p>}</div>}
            </section>}
            {page === 'drives' && id && status !== 'DRAFT' && (rights.has('OPERATIONS_MANAGER') || rights.has('REVIEWER')) && <DriveDonors key={id} driveId={id} />}
            {Array.isArray(detail.lines) && (
              <div>
                <h3>Vật phẩm và số lượng</h3>
                {(detail.lines as Row[]).map((line, index) => (
                  <div className="candidate" key={string(line.id) || index}>
                    <strong>{string(line.item_name) || string(line.item_id) || 'Vật phẩm'}</strong>
                    <p>Số lượng: {lineQuantity(line, line.quantity)}</p>
                  </div>
                ))}
              </div>
            )}
            {receiptId && recount.length > 0 && <ReceiptRecount recordKey={receiptId} lines={recount} />}
            {!recount.length && Boolean((detail.review as Row | undefined)?.reason) && <div className={`notice ${(detail.review as Row).decision === 'REQUEST_RECOUNT' ? 'warning' : 'success'}`}>
              <strong>{(detail.review as Row).decision === 'REQUEST_RECOUNT' ? 'Cần kiểm đếm lại' : 'Kết quả duyệt kiểm đếm'}</strong>
              <p>{string((detail.review as Row).reason)}</p>
            </div>}
            {page === 'reports' && report === 'reconciliation' && <section className="reconciliation-section"><h3>Đối soát {string((detail.item as Row)?.name)}</h3>
              <div className="operations-table-scroll" role="region" aria-label="Bảng đối soát vật phẩm" tabIndex={0}>
                <ResponsiveTable compact={[0, 1]} className="reconciliation-table"><thead><tr><th scope="col">Chỉ tiêu</th><th scope="col">Số lượng ({itemUnitName((detail.item as Row)?.id, (detail.unit as Row)?.display_name)})</th></tr></thead><tbody>
                  {reconciliationMetrics.map(([key, title]) => <tr key={key}><th scope="row">{title}</th><td>{quantity(detail[key])}</td></tr>)}
                </tbody></ResponsiveTable>
              </div><p className="reconciliation-result">{reconciliationResult(detail.flags).text}</p>
            </section>}

            {count && receiptReview.showCountResult && (
              <div className="candidate">
                <h3>{recount.length ? 'Biên nhận ban đầu' : ownPendingCount && status === 'PENDING_REVIEW' ? 'Kết quả bạn đã kiểm đếm · chờ người thứ hai xác nhận' : ['APPROVED', 'POSTED'].includes(status) ? 'Kết quả kiểm đếm' : `Kết quả kiểm đếm lần ${quantity(count.revision)}`}</h3>
                {Boolean(count.note) && <p><strong>Ghi chú kiểm đếm:</strong> {string(count.note)}</p>}
                {Array.isArray(count.lines) && count.lines.length > 0 ? (
                  <>
                    <p className="receipt-count-scroll-hint">Cuộn ngang bảng để xem đủ các cột số lượng.</p>
                    <div className="stock-table-scroll receipt-count-scroll" role="region" aria-label="Bảng kết quả kiểm đếm vật phẩm" tabIndex={0}>
                      <ResponsiveTable compact={[0, 2, 3]} className="stock-table receipt-count-table">
                        <caption>{['APPROVED', 'POSTED'].includes(status) ? 'Số lượng từng vật phẩm đã kiểm đếm' : `Số lượng từng vật phẩm trong lần kiểm đếm ${quantity(count.revision)}`}</caption>
                        <thead><tr>
                          <th scope="col">Vật phẩm</th>
                          <th scope="col" className="numeric">Khai báo</th>
                          <th scope="col" className="numeric">Kiểm đếm</th>
                          <th scope="col" className="numeric">Tiếp nhận</th>
                          <th scope="col" className="numeric">Tạm giữ</th>
                          <th scope="col" className="numeric">Từ chối</th>
                        </tr></thead>
                        <tbody>{(count.lines as Row[]).filter(line => {
                          if (ownPendingCount && line.has_count_line === false) return false;
                          const hasDeclared = line.declared_quantity != null && Number(line.declared_quantity) > 0;
                          const hasCounted = Number(line.counted_quantity ?? 0) > 0 || Number(line.accepted_quantity ?? 0) > 0 || Number(line.held_quantity ?? 0) > 0 || Number(line.rejected_quantity ?? 0) > 0;
                          return hasDeclared || hasCounted;
                        }).sort((a, b) => {
                          const aOutside = Array.isArray(a.flags) && a.flags.includes('UNEXPECTED_ITEM') ? 1 : 0;
                          const bOutside = Array.isArray(b.flags) && b.flags.includes('UNEXPECTED_ITEM') ? 1 : 0;
                          return aOutside - bOutside;
                        }).map((line, index) => (
                          <tr key={string(line.item_id) || index}>
                            <th scope="row">
                              {string(line.item_name) || string(line.item_id)}
                              {Array.isArray(line.flags) && line.flags.includes('UNEXPECTED_ITEM') && <small className="receipt-unexpected-item">Ngoài bản khai · cần rà soát</small>}
                              {Boolean(line.condition_note) && <small>Tình trạng: {string(line.condition_note)}</small>}
                              {Boolean(line.expiry_date) && <small>Hạn sử dụng: {dateLabel(line.expiry_date)}</small>}
                            </th>
                            <td className="numeric">{lineQuantity(line, line.declared_quantity)}</td>
                            <td className="numeric">{lineQuantity(line, line.counted_quantity)}</td>
                            <td className="numeric">{lineQuantity(line, line.accepted_quantity)}</td>
                            <td className="numeric">{lineQuantity(line, line.held_quantity)}</td>
                            <td className="numeric">{lineQuantity(line, line.rejected_quantity)}</td>
                          </tr>
                        ))}</tbody>
                      </ResponsiveTable>
                    </div>
                  </>
                ) : <p>Chưa có dòng vật phẩm trong lần kiểm đếm này.</p>}
              </div>
            )}
            {!['drives', 'reports', 'intake', 'review'].includes(page) && !Array.isArray(detail.lines) && !count && <p className="muted">Thông tin chi tiết của bản ghi được hiển thị trong tab Thông tin.</p>}
            </div>
            <div style={page === 'review' ? { order: -1 } : undefined} hidden={page === 'drives' || inlineActions ? !showActionsTab : detailTab !== 'actions'} role={page === 'drives' || inlineActions ? undefined : 'tabpanel'} aria-labelledby={page === 'drives' || inlineActions ? undefined : 'operations-detail-tab-actions'}>
            <div className="action-grid">
              {receiptReview.awaitingOtherCounter &&
                <p className="notice" role="status">Bạn đã tham gia kiểm đếm biên nhận này. Biên nhận đang chờ một người khác xác nhận độc lập; bạn không thể xác nhận, từ chối hoặc duyệt lượt kiểm đếm.</p>}
              {page === 'drives' &&
                id &&
                version != null &&
                canManageDrive &&
                (status === 'DRAFT' ? (
                  command({
                    title: 'Mở đợt quyên góp',
                    service: 'logistics',
                    path: `/donation-drives/${id}/open`,
                    version,
                  })
                ) : status === 'OPEN' ? (
                  <DriveStatusActions key={id} id={id} version={version} command={command} />
                ) : status === 'PAUSED' ? (
                  command({
                    title: 'Tiếp tục đợt',
                    service: 'logistics',
                    path: `/donation-drives/${id}/resume`,
                    version,
                  })
                ) : null)}
              {canCount && selected?.id && !selected.receipt_id && selected.status === 'DECLARED' && (
                <ReceiptCountForm
                  userId={user.id}
                  key={`first-${selected.id}`}
                  receiptId=""
                  deliveryId={selected.id}
                  create={{ deliveryId: selected.id, warehouseId: string(selected.intake_warehouse_id) }}
                  driveId={string(selected.drive_id)}
                  driveTitle={string(selected.drive_title)}
                  version={0}
                  existing={null}
                  onConflict={reloadReceipt} onSuccess={counted}
                />
              )}
              {waitingOriginalCounterRecount && receiptId && (
                <p className="notice">Biên nhận đang chờ người kiểm đếm lần 1 thực hiện đếm lại. Tài khoản đã tham gia đối soát/duyệt độc lập biên nhận này không thể tự kiểm đếm lại.</p>
              )}
              {canCount &&
                !waitingOriginalCounterRecount &&
                receiptId &&
                version != null &&
                (page === 'intake' || ['COUNTING', 'POSTED'].includes(status)) &&
                !['REJECTED', 'CANCELLED'].includes(status) &&
                (status !== 'POSTED' || (Array.isArray(count?.lines) && (count.lines as Row[]).some(line => Number(line.held_quantity) > 0))) && (
                  <CountDisclosure held={status === 'POSTED'}>
                  <ReceiptCountForm
                    userId={user.id}
                    key={receiptId + version}
                    receiptId={receiptId}
                    deliveryId={string(selected.id)}
                    driveId={string(detail.drive_id)}
                    driveTitle={string(detail.drive_title)}
                    version={version}
                    heldRelease={status === 'POSTED'}
                    existing={
                      count as {
                        lines?: {
                          item_id: string;
                          counted_quantity: string;
                          accepted_quantity: string;
                          held_quantity: string;
                          rejected_quantity: string;
                        }[];
                      } | null
                    }
                    onConflict={reloadReceipt} onSuccess={counted}
                  />
                  </CountDisclosure>
                )}
              {page === 'intake' && receiptId && ['REJECTED', 'CANCELLED'].includes(status) && (
                <p className="notice">Đóng góp đã {status === 'REJECTED' ? 'bị từ chối' : 'hủy'}, không thể gửi kiểm đếm mới hoặc ghi sổ.</p>
              )}
              {receiptReview.canConfirm && receiptId && count && version != null && (
                  <ReceiptCountForm
                    userId={user.id}
                    key={`confirm-${receiptId}-${version}`}
                    receiptId={receiptId}
                    deliveryId={string(selected.id)}
                    driveId={string(detail.drive_id)}
                    driveTitle={string(detail.drive_title)}
                    version={version}
                    existing={null}
                    initialItems={Array.isArray(count.lines) ? (count.lines as Row[]).filter(line => string(line.item_id) && line.has_count_line !== false).map(line => ({
                      id: string(line.item_id), name: string(line.item_name) || string(line.item_id),
                      unit: { display_name: itemUnitName(line.item_id, line.unit_name), scale: Number(line.unit_scale ?? 0) },
                    })) : []}
                    confirm={{ countRevision: Number(count.revision), declarationRevision: Number(count.declaration_revision) }}
                    onConflict={reloadReceipt} onSuccess={counted}
                  />
                )}
              {page === 'review' &&
                receiptId &&
                count &&
                version != null &&
                ['PENDING_REVIEW', 'APPROVED'].includes(status) &&
                rights.has('REVIEWER') && !(status === 'PENDING_REVIEW' && countedBefore) && (
                  <>
                    {status === 'PENDING_REVIEW' && <section><h3 className="section-heading">Từ chối hoặc yêu cầu đếm lại</h3>{command({
                      title: 'Duyệt kiểm đếm',
                      hideTitle: true,
                      service: 'logistics',
                      path: `/donation-receipts/${receiptId}/review`,
                      version,
                      fields: [
                        {
                          name: 'decision',
                          label: 'Quyết định',
                          type: 'select',
                          required: true,
                          options: [
                            ['REJECT', 'Từ chối'],
                            ['REQUEST_RECOUNT', 'Yêu cầu đếm lại'],
                          ].map(([value, title]) => ({ value, label: title })),
                        },
                        { name: 'reason', label: 'Lý do', type: 'textarea', required: true, maxLength: 1000 },
                      ],
                      build: (values) => ({
                        count_revision: count.revision,
                        declaration_revision: count.declaration_revision,
                        decision: values.decision,
                        reason: values.reason,
                      }),
                    })}</section>}
                    {status === 'APPROVED' &&
                      command({
                        title: 'Ghi sổ tiếp nhận',
                        service: 'logistics',
                        path: `/donation-receipts/${receiptId}/post`,
                        version,
                      })}
                  </>
                )}
            </div>
            </div>
          </>
        )}
        </div>}
        </>
        )}
        {!selected && ['intake', 'review'].includes(page) && (
          <p>Chọn bản ghi trong danh sách để xem trạng thái và thao tác thuộc quyền của bạn.</p>
        )}
        {!selected && ['overview', 'stock', 'reports'].includes(page) && (
          <p>
            Chọn một dòng để xem số liệu trả về trong phạm vi kho hoặc chiến dịch được cấp quyền. Số
            lượng được giữ theo từng đơn vị vật phẩm.
          </p>
        )}
        </div>
      </DetailSurface>}
    </div>
  );
}
