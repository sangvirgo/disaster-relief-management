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
import { dateLabel, timeLabel } from '../../i18n/labels';
import { formatQuantity } from '../../i18n/quantity';
import { labelFor, severityDescriptions, supplyGapStatusLabels, supplyGapStatusOptions, supplyGapStatusTones } from '../../i18n/supplyLabels';
import {
  canAcceptSupplyGap,
  canDismissSupplyGap,
  canManageSupplyGaps,
  isoToLocalInput,
  type SupplyGap,
  type SupplyGapList,
} from './supplyModel';
import { SeverityBadge } from './SupplyBadges';
import { ListFilters } from '../../components/ui/ListFilters';
import { useSeenSupplyGaps } from '../../app/useSupplyGapCount';
import { markSupplyGapSeen } from '../../app/supplyGapSeen';
import { SupplyGapAdvice } from './SupplyGapAdvice';

type Named = { id?: string; name?: string; title?: string; unit?: { display_name?: string } | null };
type StockRow = { item_id?: string; available?: string; warehouse_id?: string };
type Refs = {
  campaigns: Map<string, string>;
  warehouses: Map<string, string>;
  unitByItem: Map<string, string>;
};

const shortId = (id: string) => `…${id.slice(-8)}`;
const quantityText = (value: unknown, unit: string) => `${formatQuantity(value)} ${unit || '(chưa rõ đơn vị)'}`;

/** Manager inbox for supply gap suggestions. Accept and dismiss are shown only to OPERATIONS_MANAGER. */
export function SupplyGapInbox({ user }: { user: Me }) {
  const seenProposals = useSeenSupplyGaps(user.id);
  const staff = roles(user).has('WAREHOUSE_STAFF');
  const canManage = canManageSupplyGaps(roles(user));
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
  const [createdDriveId, setCreatedDriveId] = useState('');
  const [refs, setRefs] = useState<Refs>({ campaigns: new Map(), warehouses: new Map(), unitByItem: new Map() });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SupplyGap | null>(null);
  const [detailError, setDetailError] = useState('');
  const [backupStock, setBackupStock] = useState<Map<string, string>>(new Map());
  const [action, setAction] = useState<'accept' | 'dismiss' | null>(null);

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
      .catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'Không thể tải đề xuất quyên góp.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [status, search, cursor, revision]);

  // The detail is re-read so accept and dismiss always use the current version.
  useEffect(() => {
    if (!selectedId) { setDetail(null); setBackupStock(new Map()); return; }
    let live = true;
    setDetail(null);
    setDetailError('');
    api<SupplyGap>('logistics', `/supply-gaps/${selectedId}`)
      .then((value) => { if (live) { setDetail(value); markSupplyGapSeen(user.id, value.id); } })
      .catch((cause) => { if (live) setDetailError(cause instanceof Error ? cause.message : 'Không thể tải chi tiết đề xuất.'); });
    return () => { live = false; };
  }, [selectedId, revision, user.id]);

  // Backup stock is informational. Nothing is transferred from a backup warehouse automatically.
  useEffect(() => {
    if (!detail?.backup_warehouse_ids.length) { setBackupStock(new Map()); return; }
    let live = true;
    void Promise.allSettled(detail.backup_warehouse_ids.map((warehouseId) =>
      fetchAll<StockRow>('logistics', `/stock?warehouse_id=${encodeURIComponent(warehouseId)}`)
        .then((rows) => [warehouseId, rows.find((row) => row.item_id === detail.item_id)?.available ?? '0'] as const))
    ).then((results) => {
      if (!live) return;
      setBackupStock(new Map(results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : [])));
    });
    return () => { live = false; };
  }, [detail?.id, detail?.backup_warehouse_ids.join(','), detail?.item_id]);

  function reloadAfterChange(message: string) {
    setAction(null);
    setNotice(message);
    setRevision((value) => value + 1);
  }

  function changeStatus(value: string) {
    setStatus(value);
    setCursor('');
    setNotice('');
  }

  const unitFor = (gap: SupplyGap) => refs.unitByItem.get(gap.item_id) || '';
  const campaignName = (id: string) => refs.campaigns.get(id) || `Chiến dịch mã ${shortId(id)}`;
  const warehouseName = (id: string) => refs.warehouses.get(id) || `Kho mã ${shortId(id)}`;

  const acceptSpec = (gap: SupplyGap): CommandSpec => {
    const draft = gap.draft || {};
    const draftItem = draft.items?.find((line) => line.item_id === gap.item_id) ?? draft.items?.[0];
    const unit = unitFor(gap);
    return {
      title: 'Tạo đợt quyên góp từ đề xuất',
      service: 'logistics',
      path: `/supply-gaps/${gap.id}/accept`,
      version: gap.version,
      fields: [
        { name: 'title', label: 'Tên đợt quyên góp', required: true, maxLength: 200, initialValue: draft.title ?? '' },
        { name: 'description', label: 'Mô tả đợt quyên góp (nếu có)', type: 'textarea', initialValue: draft.description ?? '' },
        {
          name: 'target_quantity',
          label: `Số lượng mục tiêu${unit ? ` (${unit})` : ''}`,
          type: 'number',
          required: true,
          scaleFor: () => gap.scale,
          initialValue: draftItem?.target_quantity ?? '',
        },
        { name: 'opens_at', label: 'Thời điểm mở (nếu có)', type: 'datetime-local', initialValue: isoToLocalInput(draft.opens_at) },
        { name: 'closes_at', label: 'Thời điểm đóng (nếu có)', type: 'datetime-local', initialValue: isoToLocalInput(draft.closes_at) },
      ],
      build: (values) => {
        const opensAt = values.opens_at ? new Date(values.opens_at) : null;
        const closesAt = values.closes_at ? new Date(values.closes_at) : null;
        if (opensAt && closesAt && closesAt <= opensAt) throw new Error('Thời điểm đóng phải sau thời điểm mở.');
        return {
          overrides: {
            title: values.title,
            description: values.description?.trim() ? values.description : null,
            items: [{
              item_id: gap.item_id,
              target_quantity: values.target_quantity,
              ...(draftItem?.acceptance_note ? { acceptance_note: draftItem.acceptance_note } : {}),
            }],
            ...(opensAt ? { opens_at: opensAt.toISOString() } : {}),
            ...(closesAt ? { closes_at: closesAt.toISOString() } : {}),
          },
        };
      },
    };
  };

  const dismissSpec = (gap: SupplyGap): CommandSpec => ({
    title: 'Bỏ qua đề xuất',
    service: 'logistics',
    path: `/supply-gaps/${gap.id}/dismiss`,
    version: gap.version,
    warningFor: () => gap.severity === 'RED'
      ? 'Bỏ qua đề xuất thiếu hàng này? Đề xuất sẽ không hiện lại trong thời gian làm nguội, trừ khi tình trạng thiếu hàng nặng thêm.'
      : 'Bỏ qua cảnh báo sắp thiếu này? Cảnh báo chỉ hiện lại khi chuyển thành thiếu hàng.',
    fields: [
      { name: 'reason', label: 'Lý do bỏ qua', type: 'textarea', required: true, maxLength: 500 },
      { name: 'dismissed_days', label: 'Số ngày không hiện lại (1–90, mặc định 7)', type: 'number', integer: true, min: 1, max: 90, initialValue: '7' },
    ],
    build: (values) => ({
      reason: values.reason,
      ...(values.dismissed_days?.trim() ? { dismissed_days: Number(values.dismissed_days) } : {}),
    }),
  });

  const selectedRow = detail;
  const canAccept = Boolean(selectedRow && (staff || canManage) && canAcceptSupplyGap(selectedRow));
  const canDismiss = Boolean(selectedRow && canManage && canDismissSupplyGap(selectedRow));
  const yellowOpen = Boolean(selectedRow && selectedRow.status === 'OPEN' && selectedRow.severity === 'YELLOW');

  return (
    <section className="card supply-inbox" aria-label="Đề xuất bổ sung vật tư">
      <ListFilters search={search} onSearch={(value) => { setSearch(value); setCursor(''); setNotice(''); }} searchLabel="Tìm đề xuất theo vật phẩm hoặc kho"
        searchPlaceholder="Tên vật phẩm hoặc kho" status={status} onStatus={changeStatus} statusLabel="Trạng thái đề xuất"
        statuses={supplyGapStatusOptions.map((option) => [option.value, option.label] as const)} loading={loading}
        summary={<><strong>{items.length}</strong> đề xuất trên trang</>}
        actions={<>{!staff && <SupplyGapAdvice canManage={canManage} campaignName={campaignName}
          warehouses={[...refs.warehouses]} onAdded={() => setRevision((value) => value + 1)}
          onOpenGap={(id, accept) => { setNotice(''); setAction(accept ? 'accept' : null); setSelectedId(id); }} />}{canManage && <button type="button" className="button secondary" disabled={refreshing || loading} title="Tính lại cảnh báo thiếu hàng theo tồn kho hiện tại" onClick={()=>void refreshGaps()}>
          <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M16 10a6 6 0 1 1-1.8-4.3M16 3v3.5h-3.5" /></svg>
          {refreshing ? 'Đang cập nhật…' : 'Cập nhật cảnh báo'}</button>}</>} />
      <p className="notice">Số còn thiếu được tổng hợp theo kho, có thể khác số thiếu của từng phiếu.{canManage && ' Bấm “Cập nhật cảnh báo” để tính lại theo tồn kho hiện tại.'}</p>
      {notice && <div className="notice" role="status"><p>{notice}</p>{createdDriveId && <a className="button" href={`?workspace=operations&page=assets&view=warehouses&edit_drive=${encodeURIComponent(createdDriveId)}`}>Mở và chỉnh sửa bản nháp</a>}</div>}
      {error && <p className="notice error" role="alert">{error}</p>}
      {loading && <Skeleton rows={3} label="Đang tải đề xuất quyên góp…" />}
      {!loading && !error && !items.length && (
        <EmptyState title="Chưa có đề xuất nào" description={search ? 'Không có đề xuất phù hợp với từ khóa đã nhập.'
          : status ? `Không có đề xuất ở trạng thái “${labelFor(supplyGapStatusLabels, status, 'đã chọn')}”.` : staff ? 'Bạn vẫn có thể yêu cầu bổ sung tại mục Điều chuyển kho.' : 'Chưa có đề xuất bổ sung vật tư.'} />
      )}
      {items.length > 0 && (
        <div className="operations-table-scroll" role="region" aria-label="Bảng đề xuất quyên góp" tabIndex={0}>
          <ResponsiveTable compact={[0, 5, 7]} className={'operations-record-table supply-gap-table' + (staff ? ' supply-gap-local' : '')}>
            <thead>
              <tr>
                <th scope="col">Kho và vật phẩm</th>
                <th scope="col">Mức</th>
                <th scope="col">Nhu cầu</th>
                <th scope="col">Nguồn hàng</th>
                <th scope="col">Đang kêu gọi</th>
                <th scope="col">Còn thiếu</th>
                <th scope="col">Trạng thái</th>
                <th scope="col">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.map((gap) => {
                const unit = unitFor(gap);
                return (
                  <tr key={gap.id} className={gap.status === 'OPEN' && !seenProposals.has(gap.id) ? 'supply-gap-row--new' : undefined}>
                    <th scope="row">
                      <span className="supply-gap-table__warehouse">{gap.warehouse_name}</span>
                      <strong className="supply-gap-table__item">{gap.item_name}</strong>
                      {gap.status === 'OPEN' && !seenProposals.has(gap.id) && <span className="supply-gap-new-label">Mới</span>}
                    </th>
                    <td><SeverityBadge severity={gap.severity} /></td>
                    <td>{quantityText(gap.demand, unit)}</td>
                    <td>{quantityText(gap.supply, unit)}</td>
                    <td>{quantityText(gap.pledged, unit)}</td>
                    <td><strong>{Number(gap.gap_qty) <= 0 ? 'Đủ hàng' : quantityText(gap.gap_qty, unit)}</strong></td>
                    <td>
                      <Badge tone={labelFor(supplyGapStatusTones, gap.status, 'neutral') as BadgeTone}>
                        {labelFor(supplyGapStatusLabels, gap.status, 'Chưa rõ trạng thái')}
                      </Badge>
                    </td>
                    <td><div className="workspace-table__actions"><button type="button" className="button secondary" aria-label={`Xem đề xuất ${gap.item_name} tại ${gap.warehouse_name}`} onClick={() => { setAction(null); setNotice(''); setSelectedId(gap.id); }}>Chi tiết</button>
                      {staff && canAcceptSupplyGap(gap) && <button type="button" className="button secondary" onClick={() => { setNotice(''); setAction('accept'); setSelectedId(gap.id); }}>Tạo đợt quyên góp</button>}
                      {gap.status === 'OPEN' && Number(gap.gap_qty) > 0 && staff &&
                        <a className="button" href={`?workspace=operations&page=transfers&request_item=${gap.item_id}&request_qty=${encodeURIComponent(gap.gap_qty)}&request_warehouse=${gap.warehouse_id}`}>Yêu cầu bổ sung</a>}
                    </div></td>
                  </tr>
                );
              })}
            </tbody>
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
          onClose={() => { setSelectedId(null); setAction(null); setNotice(''); }}
          label={detail ? `Chi tiết đề xuất ${detail.warehouse_name} ${detail.item_name}` : 'Chi tiết đề xuất quyên góp'}
          heading={detail ? `${detail.warehouse_name} · ${detail.item_name}` : 'Chi tiết đề xuất'}
          className="campaign-management-dialog supply-detail-dialog"
        >
          {detailError && <p className="notice error" role="alert">{detailError}</p>}
          {!detail && !detailError && <p role="status">Đang tải chi tiết…</p>}
          {detail && (
            <SupplyGapDetail
              gap={detail}
              unit={unitFor(detail)}
              campaignName={campaignName}
              warehouseName={warehouseName}
              backupStock={backupStock}
              canAccept={canAccept}
              canDismiss={canDismiss}
              yellowOpen={yellowOpen}
              canManage={canManage || staff}
              action={action}
              onAction={setAction}
              acceptSpec={acceptSpec(detail)}
              dismissSpec={dismissSpec(detail)}
              onAccepted={(result) => {
                const driveId = (result as SupplyGap | undefined)?.drive_id;
                setCreatedDriveId(driveId || '');
                reloadAfterChange(driveId ? `Đã tạo đợt quyên góp nháp (mã ${shortId(driveId)}). Đề xuất đã được chuyển sang trạng thái đã tạo đợt quyên góp.` : 'Đã tạo đợt quyên góp nháp.');
                if (driveId) window.location.assign(`?workspace=operations&page=assets&view=${staff?'drives':'warehouses'}&focus_drive=${encodeURIComponent(driveId)}`);
              }}
              onDismissed={() => reloadAfterChange('Đã bỏ qua đề xuất. Đề xuất sẽ không hiện lại trong thời gian làm nguội.')}
              onStale={() => reloadAfterChange('Đề xuất đã thay đổi hoặc không còn mở. Dữ liệu đã được tải lại; hãy kiểm tra trạng thái mới trước khi thao tác tiếp.')}
            />
          )}
        </DetailSurface>
      )}
    </section>
  );
}

function SupplyGapDetail({
  gap, unit, campaignName, warehouseName, backupStock, canAccept, canDismiss, yellowOpen, canManage, action, onAction,
  acceptSpec, dismissSpec, onAccepted, onDismissed, onStale,
}: {
  gap: SupplyGap;
  unit: string;
  campaignName: (id: string) => string;
  warehouseName: (id: string) => string;
  backupStock: Map<string, string>;
  canAccept: boolean;
  canDismiss: boolean;
  yellowOpen: boolean;
  canManage: boolean;
  action: 'accept' | 'dismiss' | null;
  onAction: (value: 'accept' | 'dismiss' | null) => void;
  acceptSpec: CommandSpec;
  dismissSpec: CommandSpec;
  onAccepted: (result?: unknown) => void;
  onDismissed: (result?: unknown) => void;
  onStale: () => void;
}) {
  const draft = gap.draft || {};
  const draftItem = draft.items?.find((line) => line.item_id === gap.item_id) ?? draft.items?.[0];
  return (
    <div className="supply-detail">
      <div className="supply-action-row" aria-label="Trạng thái đề xuất">
        <SeverityBadge severity={gap.severity} />
        <Badge tone={labelFor(supplyGapStatusTones, gap.status, 'neutral') as BadgeTone}>
          {labelFor(supplyGapStatusLabels, gap.status, 'Chưa rõ trạng thái')}
        </Badge>
      </div>
      <p>{labelFor(severityDescriptions, gap.severity, '')}</p>

      {gap.reasons.length > 0 && (
        <section aria-label="Lý giải đề xuất">
          <h3>Lý giải</h3>
          <ul>{gap.reasons.map((reason) => <li key={reason.code}>{reason.message}</li>)}</ul>
        </section>
      )}

      <dl className="supply-facts">
        <div><dt>Nhu cầu đang chờ</dt><dd>{quantityText(gap.demand, unit)}</dd></div>
        <div><dt>Nguồn hàng khả dụng</dt><dd>{quantityText(gap.supply, unit)}</dd></div>
        <div><dt>Đã có đợt quyên góp</dt><dd>{quantityText(gap.pledged, unit)}</dd></div>
        <div><dt>Còn thiếu</dt><dd>{Number(gap.gap_qty) <= 0 ? 'Đủ hàng' : quantityText(gap.gap_qty, unit)}</dd></div>
        <div><dt>Nhu cầu ước tính (chưa tính vào thiếu hàng)</dt><dd>{quantityText(gap.forecast_demand, unit)}</dd></div>
        <div><dt>Cập nhật lúc</dt><dd>{gap.computed_at ? timeLabel(gap.computed_at) : 'Chưa rõ'}</dd></div>
      </dl>

      <section aria-label="Chiến dịch liên quan">
        <h3>Chiến dịch dùng kho này</h3>
        {gap.campaign_ids.length
          ? <ul>{gap.campaign_ids.map((id) => <li key={id}>{campaignName(id)}</li>)}</ul>
          : <p className="muted">Không có chiến dịch nào đang dùng kho này cho vật phẩm này.</p>}
      </section>

      <section aria-label="Kho dự phòng">
        <h3>Kho dự phòng có tồn kho</h3>
        {gap.backup_warehouse_ids.length
          ? <ul>{gap.backup_warehouse_ids.map((id) => (
            <li key={id}>{warehouseName(id)}: tồn khả dụng {quantityText(backupStock.get(id) ?? '0', unit)}</li>
          ))}</ul>
          : <p className="muted">Chưa có kho dự phòng nào. Hệ thống không tự chuyển hàng giữa các kho.</p>}
      </section>

      <section aria-label="Bản nháp đợt quyên góp">
        <h3>Bản nháp đợt quyên góp</h3>
        {gap.status === 'ACCEPTED' && gap.drive_id && <div><p>Đợt quyên góp đã được tạo ở trạng thái nháp.</p><a className="button" href={`?workspace=operations&page=assets&view=warehouses&edit_drive=${encodeURIComponent(gap.drive_id)}`}>Mở và chỉnh sửa bản nháp</a></div>}
        {gap.status === 'DISMISSED' && (
          <p>Đã bỏ qua{gap.dismissed_reason ? `: ${gap.dismissed_reason}` : '.'}{gap.dismissed_until ? ` Không hiện lại đến ${dateLabel(gap.dismissed_until.slice(0, 10))}.` : ''}</p>
        )}
        {draft.title && (
          <dl className="fact-list">
            <div><dt>Tên đề xuất</dt><dd>{draft.title}</dd></div>
            <div><dt>Kho tiếp nhận</dt><dd>{draft.intake_warehouse_id ? warehouseName(draft.intake_warehouse_id) : 'Chưa rõ'}</dd></div>
            <div><dt>Chiến dịch đích</dt><dd>{draft.campaign_id ? campaignName(draft.campaign_id) : 'Không gắn chiến dịch'}</dd></div>
            <div><dt>Số lượng mục tiêu</dt><dd>{draftItem ? quantityText(draftItem.target_quantity, unit) : 'Chưa có'}</dd></div>
            <div><dt>Thời gian dự kiến</dt><dd>Mở: {draft.opens_at ? timeLabel(draft.opens_at) : 'Chưa đặt'} · Đóng: {draft.closes_at ? timeLabel(draft.closes_at) : 'Chưa đặt'}</dd></div>
          </dl>
        )}
      </section>

      {yellowOpen && (
        <p className="notice warning supply-yellow-note" role="note">
          Mức vàng chỉ là cảnh báo. Hệ thống không tạo đợt quyên góp từ mức này. Hãy theo dõi kho, hoặc bỏ qua cảnh báo nếu không cần xử lý.
        </p>
      )}

      {!canManage && <p className="muted">Chỉ quản lý vận hành mới được tạo đợt quyên góp hoặc bỏ qua đề xuất.</p>}

      {canManage && (canAccept || canDismiss) && (
        <div className="supply-action-row">
          {canAccept && <button type="button" className="button primary" aria-expanded={action === 'accept'} onClick={() => onAction(action === 'accept' ? null : 'accept')}>Tạo đợt quyên góp</button>}
          {canDismiss && <button type="button" className="button secondary" aria-expanded={action === 'dismiss'} onClick={() => onAction(action === 'dismiss' ? null : 'dismiss')}>Bỏ qua</button>}
        </div>
      )}
      {canManage && action === 'accept' && canAccept && (
        <CommandForm key={`accept-${gap.id}-${gap.version}`} spec={acceptSpec} onSuccess={onAccepted} onStale={onStale} />
      )}
      {canManage && action === 'dismiss' && canDismiss && (
        <CommandForm key={`dismiss-${gap.id}-${gap.version}`} spec={dismissSpec} onSuccess={onDismissed} onStale={onStale} />
      )}
    </div>
  );
}
