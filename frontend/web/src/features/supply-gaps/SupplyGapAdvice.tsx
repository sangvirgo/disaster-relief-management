import { useState } from 'react';
import { api } from '../../api/client';
import { DetailSurface } from '../../components/DetailSurface';
import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { formatQuantity } from '../../i18n/quantity';
import { timeLabel } from '../../i18n/labels';
import { SeverityBadge } from './SupplyBadges';
import type { SupplyGap } from './supplyModel';

type Advice = {
  source: 'GEMINI' | 'OLLAMA' | 'RULES';
  items: {
    gap_id: string; item_name: string; warehouse_name: string; severity: SupplyGap['severity']; gap_qty: string;
    unit_name: string; days_of_stock: number | null; action: 'OPEN_DRIVE' | 'USE_BACKUP' | 'MONITOR'; reason: string;
  }[];
  prepare_items: string[];
  weather_warnings: string[];
  generated_at: string;
};

const actionText = { OPEN_DRIVE: 'Mở đợt quyên góp', USE_BACKUP: 'Lấy từ kho dự phòng', MONITOR: 'Theo dõi thêm' };
const sourceText = {
  GEMINI: 'Gợi ý của AI (Gemini).',
  OLLAMA: 'Gợi ý của AI dự phòng (Ollama, mô hình nhỏ): hãy kiểm tra kỹ trước khi làm theo.',
  RULES: 'Hiện chưa gọi được AI; đây là gợi ý theo quy tắc tồn kho.',
};

/** On-demand advice over the open gaps. Nothing here creates a drive or moves stock. */
export function SupplyGapAdvice() {
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function ask() {
    setBusy(true); setError('');
    try { setAdvice(await api<Advice>('logistics', '/supply-gaps/ai-advice', { method: 'POST' })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Chưa lấy được gợi ý.'); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" className="button secondary" disabled={busy} onClick={() => void ask()}>{busy ? 'AI đang phân tích…' : 'AI tư vấn'}</button>
    {error && <span className="notice error" role="alert">{error}</span>}
    {advice && <DetailSurface modal open scrollBody heading="Tư vấn bổ sung hàng cứu trợ" onClose={() => setAdvice(null)} className="campaign-management-dialog supply-detail-dialog">
      <p className="notice">{sourceText[advice.source]} Người quản lý quyết định. Lập lúc {timeLabel(advice.generated_at)}.</p>
      {!advice.items.length ? <p>Hiện không có đề xuất thiếu hàng đang mở.</p> : <div className="operations-table-scroll">
        <ResponsiveTable compact={[0, 1, 4]} className="operations-record-table">
          <thead><tr><th>Vật phẩm</th><th>Kho</th><th>Thiếu</th><th>Còn đủ khoảng</th><th>Nên làm</th><th>Lý do</th></tr></thead>
          <tbody>{advice.items.map((item) => <tr key={item.gap_id}>
            <td><strong>{item.item_name}</strong> <SeverityBadge severity={item.severity} /></td>
            <td>{item.warehouse_name}</td>
            <td>{formatQuantity(item.gap_qty)} {item.unit_name}</td>
            <td>{item.days_of_stock === null ? 'Chưa đủ dữ liệu' : `${item.days_of_stock} ngày`}</td>
            <td>{actionText[item.action]}</td>
            <td>{item.reason}</td>
          </tr>)}</tbody>
        </ResponsiveTable>
      </div>}
      {advice.prepare_items.length > 0 && <p><strong>Nên chuẩn bị thêm:</strong> {advice.prepare_items.join(', ')}.</p>}
      {advice.weather_warnings.length > 0 && <p className="muted">Đang có cảnh báo thời tiết: {advice.weather_warnings.join(', ')}.</p>}
      <p className="muted">Số ngày là ước tính từ lượng xuất 30 ngày qua, cộng thêm trong mùa bão; không phải dự báo bão.</p>
    </DetailSurface>}
  </>;
}
