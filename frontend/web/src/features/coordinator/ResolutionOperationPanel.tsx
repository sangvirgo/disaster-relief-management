import { useEffect, useRef, useState } from 'react';
import { api, newCommandKey } from '../../api/client';
import { CommandForm } from '../../components/CommandForm';
import { closeResolvedRequest } from './verificationPriority';

type ResolutionOperation = {
  operation_id: string;
  kind: 'RESOLUTION' | 'CANCELLATION';
  state: 'PENDING' | 'ABORTING' | 'COMPLETED' | 'ABORTED';
  request_id: string;
  request_status: string;
  version: number;
};

const stateLabels: Record<ResolutionOperation['state'], string> = {
  PENDING: 'Đang chờ hoàn tất',
  ABORTING: 'Đang hủy thao tác',
  COMPLETED: 'Đã hoàn tất',
  ABORTED: 'Đã hủy thao tác',
};

export function operationIdFromTimeline(
  events: { event_type: string; payload?: Record<string, unknown> }[]
): string | undefined {
  const operationEvents = new Set([
    'RESOLUTION_INTENT_CREATED',
    'CANCELLATION_INTENT_CREATED',
    'RESOLUTION_INTENT_ADOPTED',
    'RESOLUTION_ABORT_REQUESTED',
    'CANCELLATION_ABORT_REQUESTED',
  ]);
  const latest = events.find((event) => operationEvents.has(event.event_type));
  const id = latest?.payload?.operation_id ?? latest?.payload?.intent_id;
  return typeof id === 'string' ? id : undefined;
}

export function ResolutionOperationPanel({
  operationId,
  requestVersion,
  onChanged,
  onStale,
}: {
  operationId: string;
  requestVersion: number;
  onChanged: () => void;
  onStale: () => void;
}) {
  const [operation, setOperation] = useState<ResolutionOperation | null>(null);
  const [error, setError] = useState('');
  const finished = useRef(false);
  const closeKey = useRef(newCommandKey());
  const [recovery, setRecovery] = useState<'adopt' | 'abort' | null>(null);

  useEffect(() => {
    let active = true;
    let checking = false;
    let timer: number | undefined;
    async function check() {
      if (!active || checking) return;
      checking = true;
      try {
        const result = await api<ResolutionOperation>('response', `/operations/${operationId}`);
        if (!active) return;
        setOperation(result);
        setError('');
        if (['COMPLETED', 'ABORTED'].includes(result.state)) {
          if (!finished.current) {
            if (result.state === 'COMPLETED' && result.kind === 'RESOLUTION') {
              await closeResolvedRequest(<T,>(path: string, body?: Record<string, unknown>) => api<T>('response', path,
                body ? { method: 'POST', body, idempotencyKey: closeKey.current } : undefined), result.request_id);
              if (!active) return;
            }
            finished.current = true;
            if (timer !== undefined) window.clearInterval(timer);
            if (result.state === 'ABORTED') onStale();
            else onChanged();
          }
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải trạng thái thao tác.');
      } finally {
        checking = false;
      }
    }
    timer = window.setInterval(() => void check(), 4000);
    void check();
    return () => {
      active = false;
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [operationId, onChanged, onStale]);

  const open = operation && ['PENDING', 'ABORTING'].includes(operation.state);
  return (
    <section className="notice resolution-operation-panel">
      <div className="resolution-operation-panel__status" role="status">
        <strong>{operation?.kind === 'CANCELLATION' ? 'Đang hủy yêu cầu SOS' : 'Đang hoàn tất SOS'}</strong>
        <span>{operation ? stateLabels[operation.state] : 'Đang tải trạng thái…'} · Tự cập nhật</span>
      </div>
      {open && <section className="resolution-operation-panel__recovery">
        <h3 className="section-heading">Xử lý khi chờ lâu</h3>
        <p>Chỉ tiếp tục hoặc hủy nếu đã kiểm tra hồ sơ.</p>
        <div className="resolution-operation-panel__choices">
          <button type="button" className="button secondary small" aria-pressed={recovery === 'adopt'} onClick={() => setRecovery('adopt')}>Tiếp tục hoàn tất</button>
          {operation.state === 'PENDING' && <button type="button" className="button secondary small" aria-pressed={recovery === 'abort'} onClick={() => setRecovery('abort')}>Hủy thao tác kết thúc</button>}
        </div>
        {recovery && (recovery === 'adopt' || operation.state === 'PENDING') && <CommandForm
          key={recovery + operationId + requestVersion + operation.state}
          spec={{
            title: recovery === 'adopt' ? 'Tiếp tục hoàn tất' : 'Hủy thao tác kết thúc',
            hideTitle: true,
            tone: 'secondary',
            service: 'response',
            path: '/operations/' + operationId + '/' + recovery,
            version: requestVersion,
            fields: [{ name: 'reason', label: recovery === 'adopt' ? 'Lý do tiếp nhận' : 'Lý do hủy thao tác', type: 'textarea', required: true }],
            warning: recovery === 'adopt' ? 'Tiếp tục hoàn tất thao tác sau khi kiểm tra hồ sơ?' : 'Hủy thao tác và đưa hồ sơ về trạng thái trước đó?',
          }} onSuccess={onChanged} onStale={onStale} />}
      </section>}
      {error && (
        <>
          <p className="notice error" role="alert">{error}</p>
          <button type="button" className="button secondary" onClick={onChanged}>Tải lại hồ sơ</button>
        </>
      )}
    </section>
  );
}
