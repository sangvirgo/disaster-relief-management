import { useRef, useState, type FormEvent } from 'react';
import { api, newCommandKey } from '../../api/client';
import { DetailSurface } from '../../components/DetailSurface';
import { Dropdown } from '../../components/ui/Dropdown';
import { verifyAndPrioritize, verifyRequest } from './verificationPriority';

type Priority = 'P1' | 'P2' | 'P3' | 'P4';
export type SosNeed = 'RESCUE' | 'RELIEF' | 'BOTH';
export const SOS_NEED_OPTIONS: Array<{ value: SosNeed; label: string }> = [
  { value: 'RESCUE', label: 'Cứu hộ (cần đội đến tận nơi)' },
  { value: 'RELIEF', label: 'Cứu trợ nhu yếu phẩm' },
  { value: 'BOTH', label: 'Cả hai (tách thành 2 SOS)' },
];
export function sosNeed(needsRescue: boolean | null | undefined, needsRelief: boolean | null | undefined): SosNeed {
  return needsRescue && needsRelief ? 'BOTH' : needsRelief ? 'RELIEF' : 'RESCUE';
}
export function VerifyPriorityAction({ requestId, suggested, basis, evidenceIds, disabled, onSuccess, verificationOnly = false, need: reportedNeed }: {
  requestId: string; suggested?: Priority; basis: 'COMPLETE' | 'INCOMPLETE_INFO'; evidenceIds: string[];
  disabled: boolean; verificationOnly?: boolean; onSuccess: () => void; need: SosNeed;
}) {
  const [open, setOpen] = useState(false);
  const [priority, setPriority] = useState<Priority | ''>(suggested ?? '');
  const [priorityBasis, setPriorityBasis] = useState(basis);
  const [need, setNeed] = useState<SosNeed>(reportedNeed);
  const [reason, setReason] = useState('');
  const title = verificationOnly ? 'Xác minh SOS' : 'Xác minh và chọn mức ưu tiên';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const keys = useRef(new Map<string, { body: string; key: string }>());
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || (!verificationOnly && !priority) || !reason.trim() || reason.length > 1000) return;
    setBusy(true); setError('');
    try {
      const verification = { basis: 'EVIDENCE_REVIEWED', reason: reason.trim(), source_refs: { evidence_ids: evidenceIds },
        ...(need !== reportedNeed ? { need } : {}) };
      const send = async <T,>(path: string, body?: Record<string, unknown>, stage?: string) => {
        if (!body) return api<T>('response', path);
        const signature = JSON.stringify(body), previous = keys.current.get(stage!);
        const key = previous?.body === signature ? previous.key : newCommandKey();
        keys.current.set(stage!, { body: signature, key });
        return api<T>('response', path, { method: 'POST', body, idempotencyKey: key });
      };
      if (verificationOnly) await verifyRequest(send, requestId, verification);
      else await verifyAndPrioritize(send, requestId, verification, { priority, priority_basis: priorityBasis, reason: reason.trim() });
      setOpen(false); onSuccess();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Chưa lưu được kết quả. Hãy kiểm tra lại hồ sơ.'); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" className="button" disabled={disabled} onClick={() => { setPriority(suggested ?? ''); setNeed(reportedNeed); setOpen(true); }}>{title}</button>
    <DetailSurface modal open={open} heading={title} label={title} scrollBody protectUnsaved canClose={() => !busy} onClose={() => setOpen(false)}>
      <form className="form-stack" onSubmit={submit} data-static-label>
        <p className="muted">Đối chiếu vị trí, tình trạng và ảnh SOS nếu có. {verificationOnly ? 'Chọn mức ưu tiên sau khi xác minh.' : 'Hệ thống ghi nhận mức ưu tiên sau khi xác minh thành công.'}</p>
        {!verificationOnly && <div className="form-grid-2">
          <label><span>Mức ưu tiên *</span><Dropdown required value={priority} onChange={event => setPriority(event.target.value as Priority)}><option value="">Chọn mức ưu tiên</option>{(['P1', 'P2', 'P3', 'P4'] as const).map(value => <option key={value} value={value}>{value}{value === suggested ? ' · Gợi ý' : ''}</option>)}</Dropdown></label>
          <label><span>Căn cứ dữ kiện *</span><Dropdown value={priorityBasis} onChange={event => setPriorityBasis(event.target.value as typeof priorityBasis)}><option value="COMPLETE">Đã đủ thông tin</option><option value="INCOMPLETE_INFO">Thông tin còn thiếu</option></Dropdown></label>
        </div>}
        <label><span>Loại hỗ trợ *</span><Dropdown value={need} onChange={event => setNeed(event.target.value as SosNeed)}>{SOS_NEED_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</Dropdown></label>
        {need === 'BOTH' && <p className="muted" role="status">Phần nhu yếu phẩm sẽ được tách thành một SOS cứu trợ riêng. {!verificationOnly && 'Mức ưu tiên đang chọn áp dụng cho SOS cứu hộ này.'}</p>}
        <label><span>{verificationOnly ? 'Nội dung đã đối chiếu *' : 'Nội dung đã đối chiếu và căn cứ chọn ưu tiên *'}</span><textarea required maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} rows={3} /></label>
        {error && <p className="notice error" role="alert">{error}</p>}
        <button className="button" disabled={busy || (!verificationOnly && !priority) || !reason.trim()}>{busy ? 'Đang lưu…' : verificationOnly ? title : priority ? `Xác minh, chọn ${priority} và tiếp tục` : title}</button>
      </form>
    </DetailSurface>
  </>;
}
