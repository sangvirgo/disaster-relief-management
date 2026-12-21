import { useId, useState } from 'react';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Dropdown } from '../../components/ui/Dropdown';
import { Pager } from '../../components/ui/Pager';
import { Tabs } from '../../components/ui/Tabs';
import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { formatQuantity } from '../../i18n/quantity';
import { AdviceAreas, ItemBasis, type AreaBasis } from './AdviceBasis';
import { SeverityBadge } from './SupplyBadges';
import type { SupplyGap } from './supplyModel';
import './supply-advice.css';

type Action = 'OPEN_DRIVE' | 'USE_BACKUP' | 'MONITOR';

export type Advice = {
  source: 'GEMINI' | 'OLLAMA' | 'RULES';
  items: {
    gap_id: string; item_name: string; warehouse_name: string; severity: SupplyGap['severity'];
    demand: string; free_stock: string; pledged: string; gap_qty: string; unit_name: string; days_of_stock: number | null;
    campaign_ids: string[]; backups: { warehouse_id: string; name: string; available: string }[];
    action: Action; reason: string; evidence: (AreaBasis & { area: string }) | null;
  }[];
  prepare_items: { item_id: string; name: string }[];
  areas: (AreaBasis & { name: string })[];
  generated_at: string;
};

const actions: Record<Action, { label: string; tone: BadgeTone }> = {
  OPEN_DRIVE: { label: 'Mở đợt quyên góp', tone: 'danger' },
  USE_BACKUP: { label: 'Lấy từ kho dự phòng', tone: 'warning' },
  MONITOR: { label: 'Theo dõi thêm', tone: 'neutral' },
};
const sourceText = {
  GEMINI: 'Gợi ý của AI (Gemini).',
  OLLAMA: 'Gợi ý của AI dự phòng (Ollama, mô hình nhỏ): hãy kiểm tra kỹ trước khi làm theo.',
  RULES: 'Hiện chưa gọi được AI; đây là gợi ý theo quy tắc tồn kho.',
};

export function SupplyGapAdviceReport({ advice, generatedAt, canManage, campaignName, warehouses, onOpenGap, onAddWarning }: {
  advice: Advice; generatedAt: string; canManage: boolean; campaignName: (id: string) => string;
  onOpenGap: (gapId: string, accept: boolean) => void;
  warehouses: [string, string][];
  /** Resolves to a message to show; rejects with a Vietnamese API error. */
  onAddWarning: (warehouseId: string, itemId: string) => Promise<string>;
}) {
  const [warehouseId, setWarehouseId] = useState('');
  const [busyItem, setBusyItem] = useState('');
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState('advice');
  const tabsId = useId();
  const warehouseFieldId = useId();
  const [itemCursor, setItemCursor, prevItems, itemPage] = useCursorNav<string>('');
  const [prepareCursor, setPrepareCursor, prevPrepare, preparePage] = useCursorNav<string>('');
  const itemStart = Number(itemCursor || 0);
  const prepareStart = Number(prepareCursor || 0);
  const shownItems = advice.items.slice(itemStart, itemStart + LIST_PAGE_SIZE);
  const shownPrepare = advice.prepare_items.slice(prepareStart, prepareStart + LIST_PAGE_SIZE);
  async function add(itemId: string) {
    setBusyItem(itemId); setMessage('');
    try { setMessage(await onAddWarning(warehouseId, itemId)); }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Chưa thêm được cảnh báo.'); }
    finally { setBusyItem(''); }
  }
  return <div className="supply-advice">
    <p className="notice">{advice.source === 'RULES' && !advice.items.length && !advice.prepare_items.length ? 'Không có đề xuất thiếu hàng đang mở nên chưa cần hỏi AI.' : sourceText[advice.source]} Người quản lý quyết định. Lập lúc {generatedAt}.</p>
    <Tabs idBase={tabsId} ariaLabel="Nội dung tư vấn" value={tab} onChange={setTab}
      items={[{ id: 'advice', label: 'Đề xuất' }, { id: 'areas', label: 'Vùng thiên tai và thời tiết' }]} />
    <div className="supply-advice" role="tabpanel" id={`${tabsId}-tabpanel`} aria-labelledby={`${tabsId}-tab-${tab}`}>
    {tab === 'areas' ? <AdviceAreas areas={advice.areas ?? []} /> : <>
    {!advice.items.length ? <p>Hiện không có đề xuất thiếu hàng đang mở.</p> : <div className="operations-table-scroll">
      <ResponsiveTable compact={[0, 5, 7]} className="operations-record-table supply-advice-table">
        <thead><tr><th>Vật phẩm và kho</th><th>Nhu cầu</th><th>Còn trong kho</th><th>Đang kêu gọi</th><th>Còn thiếu</th><th>Căn cứ khu vực</th><th>AI khuyên</th><th>Thao tác</th></tr></thead>
        <tbody>{shownItems.map((item) => {
          const quantity = (value: string) => `${formatQuantity(value)} ${item.unit_name}`;
          const accept = canManage && item.action === 'OPEN_DRIVE' && item.severity === 'RED';
          return <tr key={item.gap_id}>
            <th scope="row">
              <strong>{item.item_name}</strong>
              <span>{item.warehouse_name}</span>
              {item.campaign_ids.length > 0 && <small>{item.campaign_ids.map(campaignName).join(', ')}</small>}
              <SeverityBadge severity={item.severity} />
            </th>
            <td>{quantity(item.demand)}</td>
            <td>{Number(item.free_stock) <= 0 ? <b className="supply-advice__alert">Đã hết</b> : <>{quantity(item.free_stock)}
              {item.days_of_stock !== null && <small>đủ khoảng {item.days_of_stock} ngày</small>}</>}</td>
            <td>{quantity(item.pledged)}</td>
            <td>{Number(item.gap_qty) > 0 ? <b className="supply-advice__alert">{quantity(item.gap_qty)}</b> : 'Đủ hàng'}</td>
            <td className="supply-advice__basis"><ItemBasis basis={item.evidence} /></td>
            <td className="supply-advice__advice">
              <Badge tone={actions[item.action].tone}>{actions[item.action].label}</Badge>
              <p>{item.reason}</p>
              {item.backups.map((backup) => <small key={backup.warehouse_id}>Kho dự phòng: {backup.name}, còn {quantity(backup.available)}</small>)}
            </td>
            <td><button type="button" className={accept ? 'button' : 'button secondary'} onClick={() => onOpenGap(item.gap_id, accept)}>
              {accept ? 'Xem đề xuất bổ sung' : 'Xem chi tiết'}</button></td>
          </tr>;
        })}</tbody>
      </ResponsiveTable>
      <Pager page={itemPage} count={shownItems.length} noun="đề xuất" hasNext={itemStart + LIST_PAGE_SIZE < advice.items.length}
        onPrev={prevItems} onNext={() => setItemCursor(String(itemStart + LIST_PAGE_SIZE))} />
    </div>}
    {advice.prepare_items.length > 0 && <section className="supply-advice__prepare">
      <h3>Gợi ý dự trữ trước mùa lũ</h3>
      <p className="muted">Vật phẩm AI cho là nên có sẵn khi mưa lũ, ngoài các mục trong bảng đề xuất. Đây chưa phải cảnh báo thiếu hàng và chưa kiểm tra tồn của từng kho. Muốn theo dõi ở kho nào thì chọn kho rồi bấm “Thêm vào cảnh báo”.</p>
      {canManage && <div className="supply-advice__warehouse" data-static-label>
        <label htmlFor={warehouseFieldId}>Kho cần chuẩn bị</label>
        <Dropdown id={warehouseFieldId} aria-label="Kho cần chuẩn bị" aria-describedby={`${warehouseFieldId}-hint`}
          value={warehouseId} onChange={(event) => { setWarehouseId(event.target.value); setMessage(''); }}>
          <option value="">Chọn kho để thêm cảnh báo</option>
          {warehouses.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </Dropdown>
        <p id={`${warehouseFieldId}-hint`} className="muted">Chọn kho trước khi thêm vật phẩm vào cảnh báo. Bạn vẫn có thể tạo đợt quyên góp riêng.</p>
      </div>}
      {message && <p className="notice" role="status">{message}</p>}
      <div className="operations-table-scroll">
        <ResponsiveTable compact={[0, 1]} className="operations-record-table supply-advice-prepare-table" aria-label="Vật phẩm nên chuẩn bị thêm">
          <thead><tr><th>Vật phẩm</th>{canManage && <th>Thao tác</th>}</tr></thead>
          <tbody>{shownPrepare.map((item) => <tr key={item.item_id}>
            <th scope="row">{item.name}</th>
            {canManage && <td><div className="supply-advice__prepare-actions">
              <button type="button" className="button" disabled={!warehouseId || Boolean(busyItem)} onClick={() => void add(item.item_id)}>
                {busyItem === item.item_id ? 'Đang thêm…' : 'Thêm vào cảnh báo'}
              </button>
              <a className="button secondary" href={`?workspace=operations&page=assets&view=warehouses&new_drive_item=${encodeURIComponent(item.item_id)}`}>Tạo đợt quyên góp</a>
            </div></td>}
          </tr>)}</tbody>
        </ResponsiveTable>
      </div>
      <Pager page={preparePage} count={shownPrepare.length} noun="vật phẩm" hasNext={prepareStart + LIST_PAGE_SIZE < advice.prepare_items.length}
        onPrev={prevPrepare} onNext={() => setPrepareCursor(String(prepareStart + LIST_PAGE_SIZE))} />
    </section>}
    <p className="muted">Số ngày còn đủ hàng là ước tính từ lượng xuất 30 ngày qua, không phải dự báo bão.</p>
    </>}
    </div>
  </div>;
}
