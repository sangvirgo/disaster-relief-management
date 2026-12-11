import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { hasBlockingOpenNeed, type PanelNeedLine } from './sosProposalStatus';

/** Tells the coordinator why a finished mission did not close the SOS: recorded goods are still unmet. */
interface UnmetNeed extends PanelNeedLine {
  blocks_auto_resolution: boolean;
  item: { name: string };
  outstanding: string;
  unit: { display_name: string };
}

export function UnmetNeedNotice({ requestId, workCycle, statedCategories = [], onCloseout }: {
  requestId: string; workCycle: number; statedCategories?: readonly ('WATER' | 'FOOD')[]; onCloseout: () => void;
}) {
  const [missing, setMissing] = useState<UnmetNeed | null>(null);
  const categoryQuery = [...new Set(statedCategories)].sort().join(',');

  useEffect(() => {
    let live = true;
    setMissing(null);
    const query = new URLSearchParams({ work_cycle: String(workCycle) });
    if (categoryQuery) query.set('stated_categories', categoryQuery);
    api<{ needs: UnmetNeed[] }>('logistics', `/requests/${encodeURIComponent(requestId)}/fulfillment?${query}`)
      .then((list) => { if (live) setMissing(list.needs.find(line => hasBlockingOpenNeed([line])) ?? null); })
      .catch(() => undefined); // The notice is advisory; the SOS stays open either way.
    return () => { live = false; };
  }, [requestId, workCycle, categoryQuery]);

  if (!missing) return null;
  return <p className="notice warning" role="status">
    Còn thiếu {Number(missing.outstanding).toLocaleString('vi-VN')} {missing.unit.display_name} {missing.item.name}. SOS đang chờ điều phối viên xử lý. {' '}
    <button type="button" className="text-action" onClick={onCloseout}>Xác nhận kết quả SOS</button>
  </p>;
}
