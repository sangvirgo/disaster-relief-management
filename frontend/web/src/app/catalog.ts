import type { Me } from '../auth/session';
import { isSubCoordinator, roles } from '../auth/session';
import { SUB_COORDINATOR_PAGES } from '../auth/subCoordinator';
import { canOpenOperationsPage, hasSystemOperationsGrant } from '../auth/operationsScope';
import type { Service } from '../api/client';

export type Workspace = 'citizen' | 'volunteer' | 'coordinator' | 'operations' | 'admin';
export interface Page {
  id: string;
  title: string;
  icon: string;
  service?: Service;
  path?: string;
  note?: string;
}
export const pages: Record<Workspace, Page[]> = {
  citizen: [
    {
      id: 'sos',
      title: 'Gửi yêu cầu SOS',
      icon: 'sos',
      note: 'Cho biết tình huống và vị trí của người cần hỗ trợ để gửi yêu cầu.',
    },
    { id: 'track', title: 'Theo dõi SOS', icon: 'track', note: 'Xem các SOS của bạn và tiến độ xử lý.' },
    {
      id: 'drives',
      title: 'Đợt quyên góp',
      icon: 'drive',
      service: 'logistics',
      path: '/public/donation-drives',
    },
    { id: 'notices', title: 'Thông báo', icon: 'notice', service: 'response', path: '/notices' },
  ],
  volunteer: [
    {
      id: 'missions',
      title: 'Nhiệm vụ',
      icon: 'mission',
      service: 'response',
      path: '/missions/mine',
    },
    { id: 'team', title: 'Đội cứu hộ', icon: 'team', service: 'response', path: '/teams' },
    { id: 'transfers', title: 'Vận chuyển liên kho', icon: 'handoff' },
    { id: 'notices', title: 'Thông báo', icon: 'notice', service: 'response', path: '/notices' },
  ],
  coordinator: [
    { id: 'campaigns', title: 'Chiến dịch và điều phối', icon: 'campaign', service: 'response', path: '/campaigns/overview' },
    { id: 'dashboard', title: 'Bảng điều khiển', icon: 'home' },
    { id: 'incident-categories', title: 'Loại sự cố', icon: 'notice' },
    { id: 'teams', title: 'Đội cứu hộ', icon: 'team', service: 'response', path: '/teams' },
    { id: 'transfers', title: 'Điều chuyển kho', icon: 'handoff' },
    { id: 'notices', title: 'Thông báo', icon: 'notice', service: 'response', path: '/notices' },
  ],
  operations: [
    { id: 'overview', title: 'Tổng quan', icon: 'home', note: 'Việc cần làm ngay ở kho.' },
    { id: 'handover', title: 'Giao hàng cho đội', icon: 'handoff', note: 'Đội cứu hộ đọc mã nhận hàng để lấy hàng đã giữ.' },
    { id: 'transfers', title: 'Điều chuyển kho', icon: 'handoff' },
    { id: 'intake', title: 'Nhập kho quyên góp', icon: 'intake', service: 'logistics', path: '/donation-deliveries' },
    { id: 'assets', title: 'Kho và đợt quyên góp', icon: 'assets', service: 'logistics', path: '/warehouses' },
    { id: 'supply', title: 'Thiếu hàng và danh mục', icon: 'stock', note: 'Cảnh báo thiếu hàng, định mức và danh mục vật phẩm.' },
    { id: 'reports', title: 'Tồn kho & đối soát', icon: 'report', service: 'logistics', path: '/reconciliation' },
  ],
  admin: [
    { id: 'dashboard', title: 'Bảng điều khiển', icon: 'home' },
    { id: 'users', title: 'Người dùng', icon: 'users', service: 'identity', path: '/users' },
    { id: 'incident-categories', title: 'Loại sự cố', icon: 'notice' },
    { id: 'teams', title: 'Đội cứu hộ', icon: 'team', service: 'response', path: '/teams' },
    {
      id: 'audit',
      title: 'Lịch sử thao tác',
      icon: 'audit',
      note: 'Xem lịch sử thay đổi người dùng và quyền truy cập.',
    },
  ],
};
export const workspaceLabels: Record<Workspace, string> = {
  citizen: 'Người dân',
  volunteer: 'Tình nguyện và cứu hộ',
  coordinator: 'Điều phối',
  operations: 'Vận hành cứu trợ',
  admin: 'Quản trị',
};
const operationsRoles = ['OPERATIONS_MANAGER', 'REVIEWER', 'WAREHOUSE_STAFF'] as const;
export function allowedWorkspaces(user: Me | null): Workspace[] {
  const r: ReadonlySet<string> = roles(user);
  const result: Workspace[] = ['citizen'];
  if (r.has('VOLUNTEER')) result.push('volunteer');
  if (r.has('COORDINATOR')) result.push('coordinator');
  if (operationsRoles.some((role) => r.has(role))) result.push('operations');
  if (r.has('ADMIN')) result.push('admin');
  return result;
}
/** Role codes of the user that grant access to a workspace (for display only). */
export function workspaceRoleCodes(workspace: Workspace, user: Me | null): string[] {
  const r: ReadonlySet<string> = roles(user);
  if (workspace === 'citizen') return ['CITIZEN'];
  if (workspace === 'volunteer') return ['VOLUNTEER'];
  if (workspace === 'coordinator') return isSubCoordinator(user) ? ['SUB_COORDINATOR'] : ['COORDINATOR'].filter((role) => r.has(role));
  if (workspace === 'admin') return ['ADMIN'];
  return operationsRoles.filter((role) => r.has(role));
}
export function allowedPages(workspace: Workspace, user: Me | null): Page[] {
  const r: ReadonlySet<string> = roles(user);
  return pages[workspace].filter((page) => {
    if (workspace === 'citizen') return page.id === 'notices' ? Boolean(user) : true;
    if (workspace === 'volunteer') return r.has('VOLUNTEER');
    // A sub-coordinator only chooses campaigns and works their SOS; system dashboards, reports and teams stay primary.
    if (workspace === 'coordinator') return r.has('COORDINATOR') && (!isSubCoordinator(user) || SUB_COORDINATOR_PAGES.includes(page.id));
    if (workspace === 'admin') return r.has('ADMIN');
    return canOpenOperationsPage(user?.grants ?? [], page.id);
  }).map((page) => workspace === 'operations' && r.has('WAREHOUSE_STAFF') && page.id === 'reports' && !hasSystemOperationsGrant(user?.grants ?? [])
    ? { ...page, title: 'Tồn kho' }
    : workspace === 'operations' && page.id === 'intake' && r.has('REVIEWER') && !r.has('OPERATIONS_MANAGER')
    ? { ...page, title: 'Duyệt hàng quyên góp' }
    : workspace === 'operations' && page.id === 'assets' && !hasSystemOperationsGrant(user?.grants ?? [])
    ? { ...page, title: r.has('WAREHOUSE_STAFF') ? 'Đợt quyên góp' : 'Chiến dịch và đợt quyên góp' }
    : page);
}
