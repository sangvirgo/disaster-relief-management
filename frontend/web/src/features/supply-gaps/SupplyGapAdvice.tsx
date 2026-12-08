import { useState } from 'react';
import { api } from '../../api/client';
import { DetailSurface } from '../../components/DetailSurface';
import { timeLabel } from '../../i18n/labels';
import { SupplyGapAdviceReport, type Advice } from './SupplyGapAdviceReport';

/** On-demand advice over the open gaps. Asking creates nothing; acting on a row goes through the normal gap dialog. */
export function SupplyGapAdvice({ canManage, campaignName, onOpenGap }: {
  canManage: boolean; campaignName: (id: string) => string; onOpenGap: (gapId: string, accept: boolean) => void;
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
  return <>
    <button type="button" className="button secondary" disabled={busy} onClick={() => void ask()}>{busy ? 'AI đang phân tích…' : 'AI tư vấn'}</button>
    {error && <span className="notice error" role="alert">{error}</span>}
    {advice && <DetailSurface modal open scrollBody heading="Tư vấn bổ sung hàng cứu trợ" onClose={() => setAdvice(null)} className="campaign-management-dialog supply-advice-dialog">
      <SupplyGapAdviceReport advice={advice} generatedAt={timeLabel(advice.generated_at)} canManage={canManage} campaignName={campaignName}
        onOpenGap={(id, accept) => { setAdvice(null); onOpenGap(id, accept); }} />
    </DetailSurface>}
  </>;
}
