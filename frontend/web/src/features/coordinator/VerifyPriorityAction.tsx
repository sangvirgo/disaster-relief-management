import { useRef, useState, type FormEvent } from 'react';
import { api, newCommandKey } from '../../api/client';
import { DetailSurface } from '../../components/DetailSurface';
import { Dropdown } from '../../components/ui/Dropdown';
import { confirmAction } from '../../components/confirmAction';
import { verifyAndPrioritize } from './verificationPriority';

type Priority = 'P1' | 'P2' | 'P3' | 'P4';
export function VerifyPriorityAction({ requestId, suggested, basis, evidenceIds, proxy, concurrences, disabled, onSuccess }: {
  requestId: string; suggested?: Priority; basis: 'COMPLETE' | 'INCOMPLETE_INFO'; evidenceIds: string[];
  proxy: boolean; concurrences: { id: string; label: string }[]; disabled: boolean; onSuccess: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [priority, setPriority] = useState<Priority | ''>(suggested ?? '');
  const [priorityBasis, setPriorityBasis] = useState(basis);
  const [reason, setReason] = useState('');
  const [concurrence, setConcurrence] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const keys = useRef(new Map<string, { body: string; key: string }>());
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !priority || !reason.trim() || reason.length > 1000 || (proxy && !concurrence)) return;
    if (!await confirmAction(`Xác nhận đã đối chiếu hồ sơ và chọn mức ưu tiên ${priority}?`)) return;
    setBusy(true); setError('');
    try {
      const verification = proxy ? { basis: 'TWO_COORDINATOR_JUDGMENT', concurrence_event_id: concurrence, reason: reason.trim() }
        : { basis: 'EVIDENCE_REVIEWED', reason: reason.trim(), source_refs: { evidence_ids: evidenceIds } };
      await verifyAndPrioritize(async <T,>(path: string, body?: Record<string, unknown>, stage?: string) => {
        if (!body) return api<T>('response', path);
        const signature = JSON.stringify(body), previous = keys.current.get(stage!);
        const key = previous?.body === signature ? previous.key : newCommandKey();
        keys.current.set(stage!, { body: signature, key });
        return api<T>('response', path, { method: 'POST', body, idempotencyKey: key });
      }, requestId, verification, { priority, priority_basis: priorityBasis, reason: reason.trim() });
      setOpen(false); onSuccess();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Chưa xác nhận được mức ưu tiên. Hãy kiểm tra lại hồ sơ.'); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" className="button" disabled={disabled} onClick={() => { setPriority(suggested ?? ''); setOpen(true); }}>{suggested ? `Xác nhận ${suggested} và chọn đội` : 'Xác minh và chọn mức ưu tiên'}</button>
    {suggested && <button type="button" className="button secondary" disabled={disabled} onClick={() => setOpen(true)}>Chọn mức ưu tiên khác</button>}
    <DetailSurface modal open={open} heading="Xác minh và chọn mức ưu tiên" label="Xác minh và chọn mức ưu tiên" protectUnsaved canClose={() => !busy} onClose={() => setOpen(false)}>
      <form className="form-stack" onSubmit={submit} data-static-label>
        <p className="muted">Đối chiếu vị trí, tình trạng và ảnh SOS. Hệ thống chỉ ghi nhận mức ưu tiên sau khi xác minh thành công.</p>
        <div className="form-grid-2">
          <label><span>Mức ưu tiên *</span><Dropdown required value={priority} onChange={event => setPriority(event.target.value as Priority)}><option value="">Chọn mức ưu tiên</option>{(['P1', 'P2', 'P3', 'P4'] as const).map(value => <option key={value} value={value}>{value}{value === suggested ? ' · Gợi ý' : ''}</option>)}</Dropdown></label>
          <label><span>Căn cứ dữ kiện *</span><Dropdown value={priorityBasis} onChange={event => setPriorityBasis(event.target.value as typeof priorityBasis)}><option value="COMPLETE">Đã đủ thông tin</option><option value="INCOMPLETE_INFO">Thông tin còn thiếu</option></Dropdown></label>
        </div>
        {proxy && <label><span>Đồng xác nhận từ điều phối viên khác *</span><Dropdown value={concurrence} required onChange={event => setConcurrence(event.target.value)}><option value="">Chọn lần đồng xác nhận</option>{concurrences.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</Dropdown>{!concurrences.length && <small className="field-error">Cần điều phối viên khác đồng xác nhận trước khi hoàn tất xác minh báo hộ.</small>}</label>}
        <label><span>Nội dung đã đối chiếu và căn cứ chọn ưu tiên *</span><textarea required maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} rows={3} /></label>
        {error && <p className="notice error" role="alert">{error}</p>}
        <button className="button" disabled={busy || !priority || !reason.trim() || (proxy && !concurrence)}>{busy ? 'Đang xác minh và lưu ưu tiên…' : priority ? `Xác minh, chọn ${priority} và tiếp tục` : 'Xác minh và tiếp tục'}</button>
      </form>
    </DetailSurface>
  </>;
}
