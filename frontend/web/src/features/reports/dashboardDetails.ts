import { label, displayUsername, requestStatusLabel, timeLabel } from '../../i18n/labels.ts';
import { formatQuantity } from '../../i18n/quantity.ts';
import { labelFor, needSourceLabels, severityLabels, supplyGapStatusLabels } from '../../i18n/supplyLabels.ts';
import { itemUnitName } from '../../i18n/units.ts';
import { ApiError, type Service } from '../../api/client.ts';
import { supplyStatusLabels } from '../supply/supplyModel.ts';
import { states as transferStates } from '../transfers/model.ts';
import { quantityCell, reportRows, type ReportSection } from './report.ts';

/**
 * Detail tables that accompany a dashboard export. The dashboards themselves only show counts, so the
 * lists are read when the user exports. Phone numbers, donor names and coordinates are never selected.
 */
type Row = Record<string, any>;
type Page = { items: Row[]; more?: boolean; cursor?: string | null; next_cursor?: string | null };
export type Load = (service: Service, path: string) => Promise<Page>;
export type Details = { sections: ReportSection[]; missing: string[] };

const closedStatuses = ['RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'];
const time = (value: unknown) => (value ? timeLabel(value) : '—');
const text = (value: unknown) => (value == null || value === '' ? '—' : String(value));
const yes = (value: unknown) => (value ? 'Có' : 'Không');
const by = (...keys: string[]) => (a: Row, b: Row) =>
  keys.reduce((order, key) => order || String(a[key] ?? '').localeCompare(String(b[key] ?? ''), 'vi'), 0);
// Quantities have at most three decimals; rounding removes binary addition noise.
const total = (rows: Row[], key: string) =>
  Math.round(rows.reduce((sum, row) => sum + Number(row[key] ?? 0), 0) * 1000) / 1000;

function reader(load: Load) {
  const missing: string[] = [];
  const all = (service: Service, path: string) =>
    reportRows<Row>((cursor) => {
      const query = new URLSearchParams({ limit: '100', ...(cursor ? { cursor } : {}) });
      return load(service, `${path}${path.includes('?') ? '&' : '?'}${query}`);
    });
  /** Null when the role may not read the list. Any other failure stops the export. */
  const list = async (name: string, service: Service, ...paths: string[]) => {
    try {
      return (await Promise.all(paths.map((path) => all(service, path)))).flat();
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 403) throw error;
      if (name) missing.push(name);
      return null;
    }
  };
  return { list, missing };
}

export function stockSections(warehouses: Row[], balances: Row[], lowThreshold?: number): ReportSection[] {
  const state = (row: Row) => {
    const available = Number(row.available);
    if (available <= 0) return 'Hết hàng';
    return lowThreshold !== undefined && available <= lowThreshold ? 'Sắp hết hàng' : 'Còn hàng';
  };
  const unit = (row: Row) => itemUnitName(row.item_id, row.unit) || '—';
  const sorted = [...balances].sort(by('item_type', 'item_name'));
  const stores = [...warehouses].sort(by('name'));
  const inStore = (id: string) => sorted.filter((row) => row.warehouse_id === id);
  const byItem = new Map<string, Row[]>();
  for (const row of sorted) byItem.set(row.item_id, [...(byItem.get(row.item_id) ?? []), row]);
  return [
    {
      title: 'Danh sách kho',
      headers: ['Kho', 'Trạng thái', 'Số vật phẩm', 'Còn hàng', 'Sắp hết hàng', 'Hết hàng', 'Ngày tạo'],
      numericColumns: [2, 3, 4, 5],
      rows: stores.map((store) => {
        const rows = inStore(store.id);
        const count = (name: string) => rows.filter((row) => state(row) === name).length;
        return [store.name, label(store.status), rows.length, count('Còn hàng'), count('Sắp hết hàng'), count('Hết hàng'), time(store.created_at)];
      }),
    },
    {
      title: 'Tồn kho theo từng kho',
      note: 'Khả dụng bằng tồn thực tế trừ số lượng đã giữ.' +
        (lowThreshold === undefined ? '' : ` Sắp hết hàng khi khả dụng còn từ ${formatQuantity(lowThreshold)} đơn vị trở xuống.`),
      headers: ['Kho', 'Vật phẩm', 'Nhóm hàng', 'Đơn vị', 'Tồn thực tế', 'Đã giữ', 'Khả dụng', 'Tình trạng'],
      numericColumns: [4, 5, 6],
      unitColumn: 3,
      rows: stores.flatMap((store) => {
        const rows = inStore(store.id);
        if (!rows.length) return [[store.name, 'Chưa có vật phẩm', '—', '—', 0, 0, 0, '—']];
        return rows.map((row) => [store.name, row.item_name, text(row.item_type), unit(row),
          quantityCell(row.on_hand), quantityCell(row.reserved), quantityCell(row.available), state(row)]);
      }),
    },
    {
      title: 'Tổng tồn theo vật phẩm',
      note: 'Cộng tồn của cùng một vật phẩm ở tất cả kho trong phạm vi được cấp quyền.',
      headers: ['Vật phẩm', 'Nhóm hàng', 'Đơn vị', 'Số kho còn hàng', 'Tồn thực tế', 'Đã giữ', 'Khả dụng'],
      numericColumns: [3, 4, 5, 6],
      unitColumn: 2,
      rows: [...byItem.values()].map((rows) => [rows[0].item_name, text(rows[0].item_type), unit(rows[0]),
        rows.filter((row) => Number(row.on_hand) > 0).length,
        total(rows, 'on_hand'), total(rows, 'reserved'), total(rows, 'available')]),
    },
  ];
}

/** One row per item, matching what the donor declared with what was posted to stock. */
function deliveryRows(delivery: Row) {
  const names = [...new Set([...(delivery.declared_items ?? []), ...(delivery.accepted_items ?? [])].map((line: Row) => line.item_name))];
  const head = [delivery.public_code, delivery.drive_title, text(delivery.warehouse_name), label(delivery.status), time(delivery.created_at)];
  if (!names.length) return [[...head, '—', '—', '—', '—']];
  return names.map((name) => {
    const declared = delivery.declared_items?.find((line: Row) => line.item_name === name);
    const accepted = delivery.accepted_items?.find((line: Row) => line.item_name === name);
    return [...head, name, text((declared ?? accepted).unit_name), quantityCell(declared?.quantity), quantityCell(accepted?.quantity)];
  });
}

export async function operationsDetails(
  load: Load,
  scope: { intake: boolean; reviews: boolean; lowThreshold?: number }
): Promise<Details> {
  const { list, missing } = reader(load);
  const none = Promise.resolve(null);
  const [warehouses, balances, adjustments, drives, deliveries, disputes, supplies, transfers, gaps, campaigns] = await Promise.all([
    list('danh sách kho và tồn kho', 'logistics', '/warehouses'),
    list('', 'logistics', '/stock'),
    list('điều chỉnh tồn kho', 'logistics', '/stock/adjustments'),
    scope.intake ? list('đợt quyên góp', 'logistics', '/donation-drives') : none,
    scope.intake ? list('hàng quyên góp', 'logistics', '/donation-deliveries') : none,
    scope.reviews ? list('khiếu nại quyên góp', 'logistics', '/donation-disputes') : none,
    list('giao hàng cho đội cứu hộ', 'logistics', ...Object.keys(supplyStatusLabels).map((status) => `/supply-requests/queue?status=${status}`)),
    list('điều chuyển giữa các kho', 'logistics', '/transfers'),
    list('cảnh báo thiếu hàng', 'logistics', '/supply-gaps'),
    list('', 'response', '/campaigns'),
  ]);
  const stores = new Map<string, string>();
  for (const drive of drives ?? []) stores.set(drive.intake_warehouse_id, drive.warehouse_name);
  for (const store of warehouses ?? []) stores.set(store.id, store.name);
  const campaignNames = new Map((campaigns ?? []).map((row) => [row.id, row.name]));
  const units = new Map((balances ?? []).map((row) => [row.item_id, itemUnitName(row.item_id, row.unit)]));

  const sections: ReportSection[] = [];
  if (warehouses && balances) sections.push(...stockSections(warehouses, balances, scope.lowThreshold));
  if (gaps) sections.push({
    title: 'Cảnh báo thiếu hàng',
    headers: ['Kho', 'Vật phẩm', 'Đơn vị', 'Nhu cầu', 'Khả dụng', 'Đang về', 'Còn thiếu', 'Mức độ', 'Trạng thái'],
    numericColumns: [3, 4, 5, 6],
    unitColumn: 2,
    rows: gaps.map((row) => [row.warehouse_name, row.item_name, units.get(row.item_id) || text(row.unit_code),
      quantityCell(row.demand), quantityCell(row.supply), quantityCell(row.pledged), quantityCell(row.gap_qty),
      labelFor(severityLabels, row.severity, '—'), labelFor(supplyGapStatusLabels, row.status, '—')]),
  });
  if (supplies) sections.push({
    title: 'Giao hàng cho đội cứu hộ',
    headers: ['Đội', 'Kho', 'Trạng thái', 'Tạo lúc', 'Hạn nhận', 'Giao lúc', 'Vật phẩm', 'Đơn vị', 'Số lượng'],
    numericColumns: [8],
    unitColumn: 7,
    rows: supplies.flatMap((row) => (row.lines.length ? row.lines : [{}]).map((line: Row) => [row.team_name, text(row.warehouse?.name),
      labelFor(supplyStatusLabels, row.status, '—'), time(row.created_at), time(row.expires_at), time(row.handed_over_at),
      text(line.item_name), itemUnitName(line.item_id, line.unit_name) || '—', quantityCell(line.quantity)])),
  });
  if (transfers) sections.push({
    title: 'Điều chuyển giữa các kho',
    headers: ['Mã phiếu', 'Kho xuất', 'Kho nhận', 'Trạng thái', 'Đơn vị vận chuyển', 'Tạo lúc', 'Vật phẩm', 'Đơn vị', 'Yêu cầu', 'Đã xuất', 'Đã nhận', 'Hư hỏng', 'Thất thoát'],
    numericColumns: [8, 9, 10, 11, 12],
    unitColumn: 7,
    rows: transfers.flatMap((row) => row.lines.map((line: Row) => [row.code, text(row.source_name), row.destination_name,
      labelFor(transferStates, row.status, '—'), text(row.team?.name || row.carrier_name), time(row.created_at),
      line.item_name, itemUnitName(line.item_id, line.unit_name) || text(line.unit_code), quantityCell(line.quantity),
      quantityCell(line.issued_quantity), quantityCell(line.received_quantity), quantityCell(line.damaged_quantity), quantityCell(line.lost_quantity)])),
  });
  if (adjustments) sections.push({
    title: 'Điều chỉnh tồn kho',
    headers: ['Kho', 'Vật phẩm', 'Đơn vị', 'Thay đổi', 'Trạng thái', 'Yêu cầu lúc', 'Duyệt lúc'],
    numericColumns: [3],
    unitColumn: 2,
    rows: adjustments.map((row) => [stores.get(row.warehouse_id) || 'Chưa rõ tên kho', row.item_name,
      units.get(row.item_id) || text(row.unit_code), quantityCell(row.delta_on_hand), label(row.status), time(row.requested_at), time(row.reviewed_at)]),
  });
  if (drives) sections.push({
    title: 'Đợt quyên góp',
    headers: ['Đợt quyên góp', 'Chiến dịch', 'Kho tiếp nhận', 'Trạng thái', 'Mở từ', 'Đến', 'Lượt giao', 'Vật phẩm', 'Đơn vị', 'Mục tiêu', 'Đã nhận'],
    numericColumns: [6, 9, 10],
    unitColumn: 8,
    rows: drives.flatMap((row) => (row.items.length ? row.items : [{}]).map((item: Row) => [row.title,
      row.campaign_id ? campaignNames.get(row.campaign_id) || 'Chưa rõ tên chiến dịch' : 'Không thuộc chiến dịch', row.warehouse_name,
      label(row.status), time(row.opens_at), time(row.closes_at), Number(row.delivery_count ?? 0),
      text(item.item_name), itemUnitName(item.item_id, item.unit_name) || '—', quantityCell(item.target_quantity), quantityCell(item.accepted_total)])),
  });
  if (deliveries) sections.push({
    title: 'Hàng quyên góp',
    headers: ['Mã bản khai', 'Đợt quyên góp', 'Kho tiếp nhận', 'Trạng thái', 'Khai báo lúc', 'Vật phẩm', 'Đơn vị', 'Khai báo', 'Đã nhập kho'],
    numericColumns: [7, 8],
    unitColumn: 6,
    rows: deliveries.flatMap(deliveryRows),
  });
  if (disputes) sections.push({
    title: 'Khiếu nại quyên góp',
    headers: ['Mã bản khai', 'Đợt quyên góp', 'Trạng thái', 'Lý do', 'Kết quả xử lý', 'Mở lúc', 'Xử lý lúc'],
    rows: disputes.map((row) => [row.public_code, row.drive_title, label(row.status), text(row.reason), text(row.resolution_note), time(row.opened_at), time(row.resolved_at)]),
  });
  return { sections, missing };
}

const requestHeaders = ['Mã SOS', 'Tiếp nhận lúc', 'Loại sự cố', 'Nhu cầu', 'Số người', 'Nguy hiểm tính mạng', 'Ưu tiên', 'Trạng thái', 'Chiến dịch', 'Người xử lý'];
function requestSection(title: string, requests: Row[], categories: Map<string, string>, campaigns: Map<string, string>): ReportSection {
  const need = (row: Row) => [row.needs_rescue && 'Cứu hộ', row.needs_relief_supplies && 'Cứu trợ'].filter(Boolean).join(', ') || 'Chưa xác định';
  return {
    title,
    headers: requestHeaders,
    numericColumns: [4],
    rows: requests.map((row) => [row.tracking_code, time(row.received_at), categories.get(row.category) || label(row.category), need(row),
      quantityCell(row.people_affected), yes(row.declared_danger), row.priority || 'Chưa quyết định', requestStatusLabel(row.status),
      row.campaign_id ? campaigns.get(row.campaign_id) || 'Chưa rõ tên chiến dịch' : 'Chưa gắn chiến dịch', text(row.handled_by_name)]),
  };
}
const names = (rows: Row[] | null, key: string, value: string) => new Map((rows ?? []).map((row) => [row[key], row[value]]));

/** Administrators have no permission to read individual SOS or campaigns, so their file lists the teams only. */
export async function responseDetails(load: Load, systemWide: boolean): Promise<Details> {
  const { list, missing } = reader(load);
  const none = Promise.resolve(null);
  const [requests, campaigns, categories, needs, teams, skills] = await Promise.all([
    systemWide ? none : list('danh sách SOS', 'response', '/requests?review_lane=ALL'),
    systemWide ? none : list('chiến dịch', 'response', '/campaigns'),
    systemWide ? none : list('', 'response', '/incident-categories'),
    systemWide ? none : list('nhu cầu vật tư', 'logistics', '/needs'),
    list('đội cứu hộ', 'response', '/teams'),
    list('', 'response', '/skills'),
  ]);
  const sections: ReportSection[] = [];
  const open = (row: Row) => !closedStatuses.includes(row.status);
  if (requests) {
    const categoryNames = names(categories, 'code', 'display_name');
    const campaignNames = names(campaigns, 'id', 'name');
    sections.push(
      requestSection('SOS đang mở', requests.filter(open), categoryNames, campaignNames),
      requestSection('SOS đã kết thúc', requests.filter((row) => !open(row)), categoryNames, campaignNames)
    );
  }
  if (needs) {
    const codes = names(requests, 'id', 'tracking_code');
    sections.push({
      title: 'Nhu cầu vật tư của SOS',
      headers: ['Mã SOS', 'Vật phẩm', 'Đơn vị', 'Cần', 'Đã giữ', 'Đang giao', 'Đã giao', 'Còn thiếu', 'Nguồn', 'Trạng thái'],
      numericColumns: [3, 4, 5, 6, 7],
      unitColumn: 2,
      rows: needs.map((row) => [codes.get(row.request_id) || '—', row.item.name, itemUnitName(row.item.id, row.unit.display_name) || '—',
        quantityCell(row.requested), quantityCell(row.committed_reserved), quantityCell(row.issued_unsettled), quantityCell(row.delivered),
        quantityCell(row.outstanding), labelFor(needSourceLabels, row.source, '—'), label(row.status)]),
    });
  }
  if (teams) {
    const skillNames = names(skills, 'code', 'display_name');
    sections.push({
      title: 'Đội cứu hộ',
      headers: ['Đội', 'Loại đội', 'Cách báo cáo', 'Trạng thái', 'Sẵn sàng', 'Đang làm nhiệm vụ', 'Đội trưởng', 'Kỹ năng', 'Biển số xe'],
      rows: [...teams].sort(by('name')).map((row) => [row.name, row.kind === 'VOLUNTEER' ? 'Đội tình nguyện' : label(row.kind),
        row.reporting_mode === 'COORDINATOR' ? 'Điều phối viên báo cáo' : label(row.reporting_mode), label(row.status), label(row.availability),
        yes(row.busy), text(row.leader_name), text((row.skills ?? []).map((code: string) => skillNames.get(code) || label(code)).join(', ')),
        text((row.vehicle_plates ?? []).join(', '))]),
    });
  }
  if (campaigns) sections.push({
    title: 'Chiến dịch',
    headers: ['Chiến dịch', 'Trạng thái', 'Bắt đầu', 'Kết thúc', 'SOS đang mở', 'Tổng SOS', 'Mục tiêu'],
    numericColumns: [4, 5],
    rows: campaigns.map((row) => {
      const own = requests?.filter((request) => request.campaign_id === row.id);
      return [row.name, label(row.status), time(row.starts_at), time(row.ends_at), own ? own.filter(open).length : '—', own ? own.length : '—', text(row.objective)];
    }),
  });
  return { sections, missing };
}

/** SOS received in the same window as the seven-day summary. */
export async function weekDetails(load: Load, window: string): Promise<Details> {
  const { list, missing } = reader(load);
  const [requests, campaigns, categories] = await Promise.all([
    list('danh sách SOS', 'response', `/requests?review_lane=ALL&${window}`),
    list('', 'response', '/campaigns'),
    list('', 'response', '/incident-categories'),
  ]);
  return {
    sections: requests ? [requestSection('SOS nhận trong kỳ', requests, names(categories, 'code', 'display_name'), names(campaigns, 'id', 'name'))] : [],
    missing,
  };
}

export async function accountDetails(load: Load): Promise<Details> {
  const { list, missing } = reader(load);
  const users = await list('danh sách tài khoản', 'identity', '/users');
  return {
    sections: users ? [{
      title: 'Danh sách tài khoản',
      headers: ['Họ và tên', 'Tên đăng nhập', 'Vai trò', 'Trạng thái', 'Phải đổi mật khẩu', 'Ngày tạo'],
      rows: users.map((row) => [row.display_name, displayUsername(row.username), (row.role_codes ?? []).map(label).join(', ') || 'Chưa có vai trò',
        label(row.status), yes(row.must_change_password), time(row.created_at)]),
    }] : [],
    missing,
  };
}

export function withDetails(note: string, details: Details) {
  return {
    sections: details.sections,
    note: [note, details.sections.length ? 'Các danh sách chi tiết được đọc tại thời điểm xuất.' : '',
      details.missing.length ? `Không kèm do tài khoản không có quyền xem: ${details.missing.join(', ')}.` : ''].filter(Boolean).join(' '),
  };
}
