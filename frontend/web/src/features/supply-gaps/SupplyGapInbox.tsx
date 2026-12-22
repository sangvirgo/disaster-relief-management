import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { itemUnitName } from '../../i18n/units';
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { fetchAll } from '../../api/fetchAll';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { roles, type Me } from '../../auth/session';
import { CommandForm, type CommandSpec } from '../../components/CommandForm';
import { DetailSurface } from '../../components/DetailSurface';
import { EmptyState } from '../../components/ui/EmptyState';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { ListNav } from '../../components/ui/Pager';
import { Skeleton } from '../../components/ui/Skeleton';
import { formatQuantity } from '../../i18n/quantity';
import { labelFor, supplyGapStatusLabels, supplyGapStatusOptions, supplyGapStatusTones } from '../../i18n/supplyLabels';
import {
  canDismissSupplyGap,
  type SupplyGap,
  type SupplyGapList,
} from './supplyModel';
import { SeverityBadge } from './SupplyBadges';
import { ListFilters } from '../../components/ui/ListFilters';
import { useSeenSupplyGaps } from '../../app/useSupplyGapCount';
import { markSupplyGapSeen } from '../../app/supplyGapSeen';
import { ApproveProposal, proposalText, ReplenishmentDetails, type Approval } from './ReplenishmentDetails';
import { SupplyGapAdvice } from './SupplyGapAdvice';

type Named = { id?: string; name?: string; title?: string; unit?: { display_name?: string } | null };
type Refs = {
  campaigns: Map<string, string>;
  warehouses: Map<string, string>;
  unitByItem: Map<string, string>;
};

const shortId = (id: string) => `…${id.slice(-8)}`;
const fallbackUnits: Record<string, string> = {
  CAI: 'cái', CHAI: 'chai', GOI: 'gói', KG: 'kg', LIT: 'lít', THUNG: 'thùng',
};
const quantityText = (value: unknown, unit: string) => `${formatQuantity(value)} ${unit || '(chưa rõ đơn vị)'}`;

/** Manager inbox for supply gap suggestions. Accept and dismiss are shown only to OPERATIONS_MANAGER. */
export function SupplyGapInbox({ user }: { user: Me }) {
  const seenProposals = useSeenSupplyGaps(user.id);
  const staff = roles(user).has('WAREHOUSE_STAFF');
  const canManage = user.grants.some(grant => grant.role_code === 'OPERATIONS_MANAGER' && grant.scope_type === 'SYSTEM');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<SupplyGap[]>([]);
  const [cursor, setCursor, prevPage, pageIndex] = useCursorNav<string>('');
  const [next, setNext] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  async function refreshGaps() {
    setRefreshing(true); setError(''); setNotice('');
    try {
      const result = await api<{warehouses:number;failed:number}>('logistics', '/supply-gaps/refresh', {method:'POST'});
      setNotice(result.failed ? 'Đã cập nhật một phần cảnh báo. Một số kho chưa tải được dữ liệu, vui lòng thử lại.' : 'Đã cập nhật cảnh báo theo nhu cầu và tồn kho hiện tại.');
      setCursor(''); setRevision(value=>value+1);
    } catch(cause) { setError(cause instanceof Error ? cause.message : 'Chưa cập nhật được cảnh báo thiếu hàng.'); }
    finally {setRefreshing(false);}
  }
  const [approval, setApproval] = useState<Approval | null>(null);
  const [refs, setRefs] = useState<Refs>({ campaigns: new Map(), warehouses: new Map(), unitByItem: new Map() });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SupplyGap | null>(null);
  const [detailError, setDetailError] = useState('');
  const [dismiss, setDismiss] = useState(false);
  const [detailNotice, setDetailNotice] = useState('');

  useEffect(() => {
    if (selectedId) return;
    const update = () => { if (document.visibilityState !== 'hidden') setRevision(value => value + 1); };
    const timer = window.setInterval(update, 30_000);
    window.addEventListener('focus', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); };
  }, [selectedId]);

  // Catalog names are bounded lookups. A failed lookup only changes the display text, never the data.
  useEffect(() => {
    let live = true;
    void Promise.allSettled([
      fetchAll<Named>('response', '/campaigns'),
      fetchAll<Named>('logistics', '/warehouses'),
      fetchAll<Named>('logistics', '/items'),
    ]).then(([campaigns, warehouses, itemList]) => {
      if (!live) return;
      const named = (result: PromiseSettledResult<Named[]>, pick: (row: Named) => string) =>
        result.status === 'fulfilled' ? new Map(result.value.filter((row) => row.id).map((row) => [row.id!, pick(row)])) : new Map<string, string>();
      setRefs({
        campaigns: named(campaigns, (row) => row.name || row.title || ''),
        warehouses: named(warehouses, (row) => row.name || ''),
        unitByItem: itemList.status === 'fulfilled'
          ? new Map(itemList.value.filter((row) => row.id).map((row) => [row.id!, itemUnitName(row.id, row.unit?.display_name)]))
          : new Map(),
      });
    });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
    if (status) params.set('status', status);
    if (search) params.set('q', search);
    if (cursor) params.set('cursor', cursor);
    api<SupplyGapList>('logistics', `/supply-gaps?${params}`)
      .then((value) => {
        if (!live) return;
        setItems(value.items || []);
        setNext(value.more ? value.cursor || '' : '');
      })
      .catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'Không thể tải đề xuất bổ sung.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [status, search, cursor, revision]);

  // The detail is re-read before approval or dismissal.
  useEffect(() => {
    if (!selectedId) { setDetail(null); return; }
    let live = true;
    setDetail(null);
    setDetailError('');
    api<SupplyGap>('logistics', `/supply-gaps/${selectedId}`)
      .then((value) => { if (live) { setDetail(value); markSupplyGapSeen(user.id, value.id); } })
      .catch((cause) => { if (live) setDetailError(cause instanceof Error ? cause.message : 'Không thể tải chi tiết đề xuất.'); });
    return () => { live = false; };
  }, [selectedId, revision, user.id]);

  function openGap(id: string) {
    setDismiss(false);
    setDetailNotice('');
    setNotice('');
    setApproval(null);
    setSelectedId(id);
  }

  function changeStatus(value: string) {
    setStatus(value);
    setCursor('');
    setNotice('');
  }

  const unitFor = (gap: SupplyGap) => refs.unitByItem.get(gap.item_id) ||
    itemUnitName(gap.item_id, fallbackUnits[gap.unit_code]);
  const campaignName = (id: string) => refs.campaigns.get(id) || `Chiến dịch mã ${shortId(id)}`;
  const dismissSpec = (gap: SupplyGap): CommandSpec => ({
    title: 'Bỏ qua đề xuất',
    service: 'logistics',
    path: `/supply-gaps/${gap.id}/dismiss`,
    version: gap.version,
    fields: [
      { name: 'reason', label: 'Lý do bỏ qua', type: 'textarea', required: true, maxLength: 500 },
      { name: 'dismissed_days', label: 'Số ngày không hiện lại (1–90, mặc định 7)', type: 'number', integer: true, min: 1, max: 90, initialValue: '7' },
    ],
    build: (values) => ({
      reason: values.reason,
      ...(values.dismissed_days?.trim() ? { dismissed_days: Number(values.dismissed_days) } : {}),
    }),
  });

  return (
    <section className="card supply-inbox" aria-label="Đề xuất bổ sung vật tư">
      <ListFilters search={search} onSearch={(value) => { setSearch(value); setCursor(''); setNotice(''); }} searchLabel="Tìm đề xuất theo vật phẩm hoặc kho"
        searchPlaceholder="Tên vật phẩm hoặc kho" status={status} onStatus={changeStatus} statusLabel="Trạng thái đề xuất"
        statuses={supplyGapStatusOptions.map((option) => [option.value, option.label] as const)} loading={loading}
        summary={<><strong>{items.length}</strong> đề xuất trên trang</>}
        actions={<>{!staff && <SupplyGapAdvice canManage={canManage} campaignName={campaignName}
          warehouses={[...refs.warehouses]} onAdded={() => setRevision((value) => value + 1)}
          onOpenGap={openGap} />}{canManage && <button type="button" className="button secondary" disabled={refreshing || loading} title="Tính lại cảnh báo thiếu hàng theo tồn kho hiện tại" onClick={()=>void refreshGaps()}>
          <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M16 10a6 6 0 1 1-1.8-4.3M16 3v3.5h-3.5" /></svg>
          {refreshing ? 'Đang cập nhật…' : 'Cập nhật cảnh báo'}</button>}</>} />
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="notice error" role="alert">{error}</p>}
      {loading && <Skeleton rows={3} label="Đang tải đề xuất bổ sung…" />}
      {!loading && !error && !items.length && (
        <EmptyState title="Chưa có đề xuất nào" description={search ? 'Không có đề xuất phù hợp với từ khóa đã nhập.'
          : status ? `Không có đề xuất ở trạng thái “${labelFor(supplyGapStatusLabels, status, 'đã chọn')}”.` : staff ? 'Bạn vẫn có thể yêu cầu bổ sung tại mục Điều chuyển kho.' : 'Chưa có đề xuất bổ sung vật tư.'} />
      )}
      {items.length > 0 && (
        <div className="operations-table-scroll" role="region" aria-label="Bảng đề xuất bổ sung" tabIndex={0}>
          <ResponsiveTable compact={[0, 3, 5, 6]} className="operations-record-table supply-gap-table">
            <thead><tr>
              <th scope="col">Mặt hàng</th><th scope="col">Kho</th><th scope="col">Mức</th>
              <th scope="col">Cần bổ sung</th><th scope="col">Phương án</th><th scope="col">Trạng thái</th><th scope="col">Thao tác</th>
            </tr></thead>
            <tbody>{items.map(gap => <tr key={gap.id} className={gap.status === 'OPEN' && !seenProposals.has(gap.id) ? 'supply-gap-row--new' : undefined}>
              <th scope="row">{gap.item_name}</th><td>{gap.warehouse_name}</td><td><SeverityBadge severity={gap.severity} /></td>
              <td>{quantityText(gap.gap_qty, unitFor(gap))}</td><td>{proposalText(gap.plan ?? null, true)}</td>
              <td><Badge tone={labelFor(supplyGapStatusTones, gap.status, 'neutral') as BadgeTone}>
                {labelFor(supplyGapStatusLabels, gap.status, 'Chưa rõ trạng thái')}
              </Badge></td>
              <td><button className="button secondary" type="button" onClick={() => openGap(gap.id)}
                aria-label={`Xem đề xuất ${gap.item_name} tại ${gap.warehouse_name}`}>Chi tiết</button></td>
            </tr>)}</tbody>
          </ResponsiveTable>
        </div>
      )}
      <ListNav page={pageIndex} hasNext={Boolean(next)} loading={loading} onPrev={prevPage} onNext={() => next && setCursor(next)} count={items.length} noun="đề xuất" />

      {selectedId && (
        <DetailSurface
          key={selectedId}
          modal
          open
          scrollBody
          onClose={() => { setSelectedId(null); setDismiss(false); }}
          label={detail ? `Chi tiết đề xuất ${detail.warehouse_name} ${detail.item_name}` : 'Chi tiết đề xuất bổ sung'}
          heading={detail ? `${detail.warehouse_name} · ${detail.item_name}` : 'Chi tiết đề xuất'}
          className="campaign-management-dialog supply-detail-dialog"
        >
          {detailError && <p className="notice error" role="alert">{detailError}</p>}
          {!detail && !detailError && <p role="status">Đang tải chi tiết…</p>}
          {detailNotice && <p className="notice" role="status">{detailNotice}</p>}
          {detail && <div className="supply-detail">
            <SeverityBadge severity={detail.severity} />
            <ReplenishmentDetails key={`${detail.id}:${detail.version}`} gap={detail} unit={unitFor(detail)} />
            {detail.transfer_id && <p><a href={`?workspace=operations&page=transfers${approval?.transfer_code ? `&q=${encodeURIComponent(approval.transfer_code)}` : ''}`}>
              {approval?.transfer_code ? `Phiếu điều chuyển ${approval.transfer_code}` : 'Xem điều chuyển kho'}
            </a></p>}
            {detail.drive_id && <p><a href={`?workspace=operations&page=assets&view=${staff ? 'drives' : 'warehouses'}&focus_drive=${encodeURIComponent(detail.drive_id)}`}>Mở đợt quyên góp</a></p>}
            {canManage && detail.status === 'OPEN' && detail.plan && /[1-9]/u.test(detail.plan.quantity) &&
              <ApproveProposal unit={unitFor(detail)} key={`${detail.id}:${detail.version}`} gap={{ ...detail, plan: detail.plan }}
                onApproved={result => {
                  setApproval(result); setDetail(result.gap); setDismiss(false);
                  setDetailNotice('Đã duyệt đề xuất bổ sung.'); setRevision(value => value + 1);
                }}
                onStale={message => { setDetailNotice(message); setRevision(value => value + 1); }} />}
            {canManage && canDismissSupplyGap(detail) && <button type="button" className="button secondary"
              aria-expanded={dismiss} onClick={() => setDismiss(value => !value)}>Bỏ qua</button>}
            {canManage && dismiss && canDismissSupplyGap(detail) && <CommandForm spec={dismissSpec(detail)}
              onSuccess={() => { setDismiss(false); setDetailNotice('Đã bỏ qua đề xuất.'); setRevision(value => value + 1); }}
              onStale={() => { setDismiss(false); setDetailNotice('Dữ liệu đã thay đổi. Vui lòng kiểm tra lại đề xuất.'); setRevision(value => value + 1); }} />}
          </div>}
        </DetailSurface>
      )}
    </section>
  );
}
