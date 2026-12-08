import { useState } from 'react';
import { api } from '../../api/client';
import { DetailSurface } from '../../components/DetailSurface';
import { timeLabel } from '../../i18n/labels';
import { SupplyGapAdviceReport, type Advice } from './SupplyGapAdviceReport';

/** On-demand advice over the open gaps. Asking creates nothing; acting on a row goes through the normal gap dialog. */
export function SupplyGapAdvice({ canManage, campaignName, warehouses, onOpenGap, onAdded }: {
  canManage: boolean; campaignName: (id: string) => string; onOpenGap: (gapId: string, accept: boolean) => void;
  warehouses: [string, string][]; onAdded: () => void;
}) {
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function ask() {
    setBusy(true); setError('');
    try { setAdvice(await api<Advice>('logistics', '/supply-gaps/ai-advice', { method: 'POST' })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Chưa lấy được gợi ý.'); }
    finally { setBusy(false); }
  }
  async function addWarning(warehouseId: string, itemId: string) {
    const result = await api<{ added: boolean }>('logistics', '/supply-gaps/prepare', { method: 'POST', body: { warehouse_id: warehouseId, item_id: itemId } });
    if (result.added) onAdded();
    return result.added ? 'Đã thêm vào danh sách cảnh báo thiếu hàng.' : 'Kho này đã có cảnh báo đang mở cho vật phẩm này.';
  }
  return <>
    <button type="button" className="button secondary" disabled={busy} onClick={() => void ask()}>{busy ? 'AI đang phân tích…' : 'AI tư vấn'}</button>
    {error && <span className="notice error" role="alert">{error}</span>}
    {advice && <DetailSurface modal open scrollBody heading="Tư vấn bổ sung hàng cứu trợ" onClose={() => setAdvice(null)} className="campaign-management-dialog supply-advice-dialog">
      <SupplyGapAdviceReport advice={advice} generatedAt={timeLabel(advice.generated_at)} canManage={canManage} campaignName={campaignName}
        warehouses={warehouses} onAddWarning={addWarning}
        onOpenGap={(id, accept) => { setAdvice(null); onOpenGap(id, accept); }} />
    </DetailSurface>}
  </>;
}
