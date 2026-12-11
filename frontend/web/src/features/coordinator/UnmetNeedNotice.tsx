import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { hasBlockingOpenNeed, type PanelNeedLine } from './sosProposalStatus';

/** Tells the coordinator why a finished mission did not close the SOS: recorded goods are still unmet. */
export function UnmetNeedNotice({ requestId, workCycle }: { requestId: string; workCycle: number }) {
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    let live = true;
    setBlocked(false);
    api<{ items: PanelNeedLine[] }>('logistics', `/needs?request_id=${encodeURIComponent(requestId)}&work_cycle=${workCycle}&limit=100`)
      .then((list) => { if (live) setBlocked(hasBlockingOpenNeed(list.items)); })
      .catch(() => undefined); // The notice is advisory; the SOS stays open either way.
    return () => { live = false; };
  }, [requestId, workCycle]);

  if (!blocked) return null;
  return <p className="notice warning" role="status">
    Còn nhu cầu đã ghi nhận chưa được đáp ứng nên SOS sẽ không tự đóng. Điều phối viên vẫn có thể bấm “Xác nhận kết quả SOS” để hoàn tất.
  </p>;
}
