import type { components } from '../../api/generated/response';
import { BackLink } from '../../components/BackLink';
import { useEffect, useState, type ReactNode } from 'react';
import { label, requestStatusLabel, timeLabel } from '../../i18n/labels';
import { rescueProgressMessage, type RescueProgress } from './rescueProgress';
import { requestStatusTone } from './CitizenAccount';
import { canNavigateAway } from '../../app/navigationGuard';
import './tracking-workspace.css';

type Event = { event_type: string; public_text_code?: string | null; occurred_at: string };
type Tracking = {
  tracking_code: string; status: string; received_at: string; timeline: Event[];
  current_description?: string | null; rejection_reason?: string; duplicate_of_code?: string; rescue_progress?: RescueProgress;
  original_description?: string | null;
  current_needs_rescue?: boolean;
  current_needs_relief_supplies?: boolean;
  supply_pending?: boolean;
  assigned_team?: { name: string; leader_name?: string | null; contact_phone: string | null };
  branch_progress?: components['schemas']['ReporterTracking']['branch_progress'];
  split_from?: SplitLink | null;
  split_requests?: SplitLink[];
};
type SplitLink = { tracking_code: string; status: string; need: 'RESCUE' | 'RELIEF' };
const SPLIT_NEED: Record<SplitLink['need'], string> = { RESCUE: 'Phần cứu hộ', RELIEF: 'Phần cứu trợ nhu yếu phẩm' };

const STEPS: Array<{ title: string; statuses: string[] }> = [
  { title: 'Đã tiếp nhận', statuses: ['SUBMITTED'] },
  { title: 'Đang xác minh', statuses: ['VERIFYING'] },
  { title: 'Đã xác minh', statuses: ['VERIFIED'] },
  { title: 'Đội cứu hộ', statuses: ['DISPATCHED', 'IN_PROGRESS', 'RESOLVING'] },
  { title: 'Hoàn tất', statuses: ['RESOLVED', 'CLOSED'] },
];
const STOPPED = ['REJECTED', 'DUPLICATE', 'CANCELLED'];

/** What the reporter can expect next, in plain words; never a promise of time or outcome. */
const NEXT_STEP: Record<string, string> = {
  SUBMITTED: 'Điều phối viên sẽ liên hệ để xác minh. Hãy giữ điện thoại mở và ở nơi an toàn nếu có thể.',
  VERIFYING: 'Điều phối viên đang kiểm tra thông tin. Nếu được gọi, hãy cho biết vị trí và số người cần hỗ trợ.',
  VERIFIED: 'Thông tin đã được xác minh. Điều phối viên đang chọn đội cứu hộ phù hợp.',
  TRIAGED: 'Yêu cầu đã được xếp mức ưu tiên và đang chờ giao đội cứu hộ.',
  DISPATCHED: 'Đã có đội cứu hộ được giao. Đội sẽ liên hệ hoặc đến vị trí đã báo.',
  IN_PROGRESS: 'Đội cứu hộ đang xử lý. Làm theo hướng dẫn của đội khi gặp.',
  RESOLVING: 'Nhiệm vụ sắp kết thúc, điều phối viên đang xác nhận kết quả.',
  RESOLVED: 'Yêu cầu đã được giải quyết. Nếu tình hình xấu đi, hãy gửi SOS mới.',
  CLOSED: 'Điều phối viên đã kết thúc xử lý hồ sơ. Trạng thái này không xác nhận đã nhận đủ mọi vật phẩm. Nếu vẫn còn nhu cầu hỗ trợ, hãy gửi SOS mới và nêu phần còn thiếu.',
  CANCELLED: 'Yêu cầu đã được hủy.',
};

const RELIEF_NEXT_STEP: Record<string, string> = {
  VERIFIED: 'Nhu cầu cứu trợ đã được xác minh. Điều phối viên sẽ xác định mức ưu tiên giao hàng.',
  TRIAGED: 'Yêu cầu cứu trợ đang chờ phân công đội giao hàng.',
  DISPATCHED: 'Đã phân công đội giao hàng cứu trợ. Hãy giữ điện thoại để đội có thể liên hệ.',
  IN_PROGRESS: 'Đội đang xử lý yêu cầu giao hàng cứu trợ. Hãy cập nhật nếu vị trí nhận hàng thay đổi.',
};

export function TrackingProgress({ data, onBack, actions, feedback, backLabel = 'Quay lại danh sách' }: {
  data: Tracking;
  onBack?: () => void;
  backLabel?: string;
  actions: ReactNode;
  feedback: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setExpanded(false), [data.tracking_code]);
  const pair = data.branch_progress;
  const stopped = STOPPED.includes(data.status);
  const current = data.status === 'TRIAGED' ? 3 : STEPS.findIndex((step) => step.statuses.includes(data.status));
  const visibleCurrent = data.rescue_progress?.completed && current >= 3 ? Math.max(current, 3) : current;
  const reliefOnly = data.current_needs_relief_supplies === true && data.current_needs_rescue === false;
  const pendingSupply = data.supply_pending && data.status === 'TRIAGED';
  const progress = pendingSupply ? 'Đang chờ giao hàng bổ sung'
    : data.supply_pending && data.status === 'IN_PROGRESS' ? 'Đội đang giao hàng bổ sung'
    : reliefOnly ? null : rescueProgressMessage(data.status, data.rescue_progress);
  const nextStep = pendingSupply
    ? 'Hồ sơ vẫn mở. Nếu bạn đã di chuyển, hãy cập nhật vị trí nhận hàng.'
    : progress ? (data.rescue_progress!.active > 0
    ? 'Làm theo hướng dẫn của đội khi gặp. Nếu tình huống thay đổi, hãy bổ sung thông tin.'
    : 'Điều phối viên đang đối chiếu kết quả trước khi kết thúc SOS.')
    : data.status === 'CLOSED' && data.current_needs_relief_supplies === false
      ? 'Điều phối viên đã kết thúc xử lý hồ sơ. Nếu vẫn còn nhu cầu hỗ trợ, hãy gửi SOS mới và nêu phần còn thiếu.'
      : (reliefOnly && RELIEF_NEXT_STEP[data.status]) || NEXT_STEP[data.status];
  const eventRank: Record<string, number> = {
    REQUEST_VERIFYING: 1, REQUEST_VERIFIED: 2, REQUEST_TRIAGED: 3, PRIORITY_CHANGED: 3,
    REQUEST_RESOLVED: 4, REQUEST_CLOSED: 5,
  };
  const events = [...data.timeline].sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at) || (eventRank[b.event_type] || 0) - (eventRank[a.event_type] || 0));
  const latest = events[0];
  const original = data.original_description !== data.current_description ? data.original_description : null;
  async function copy() {
    try { await navigator.clipboard.writeText(data.tracking_code); setCopied(true); window.setTimeout(() => setCopied(false), 2000); }
    catch { setCopied(false); }
  }
  return <section className="card tracking-progress-card tracking-page">
    {onBack && <BackLink onClick={async () => { if (await canNavigateAway()) onBack(); }}>{backLabel}</BackLink>}
    <header className="tracking-head">
      <div className="tracking-head__identity">
        <span className="eyebrow">Mã theo dõi SOS</span>
        <h2 className="tracking-head__code">{data.tracking_code}
          <button type="button" className="tracking-copy" onClick={() => void copy()} aria-label="Sao chép mã theo dõi">{copied ? 'Đã sao chép' : 'Sao chép'}</button>
        </h2>
        <p className="muted">Tiếp nhận lúc {timeLabel(data.received_at)}</p>
      </div>
      <span className={`chip request-status request-status--${requestStatusTone(data.status)}`}>{pair?.summary ?? (pendingSupply ? 'Chờ giao bổ sung' : requestStatusLabel(data.status))}</span>
      {actions}
    </header>

    {feedback}
    {pair ? <div className="tracking-pair" role="status" aria-live="polite" aria-atomic="true">
      {(['rescue', 'relief'] as const).map(need => {
        const { stage, label, status } = pair[need];
        const title = need === 'rescue' ? 'Cứu hộ' : 'Cứu trợ';
        const steps = ['Tiếp nhận', 'Xác minh', need === 'rescue' ? 'Đội cứu hộ' : 'Giao hàng', 'Hoàn tất'];
        // Verification can finish before a team is assigned. Leave the third step pending in that gap.
        const done = stage === 5 ? 4 : stage >= 3 ? 2 : stage === 2 ? 1 : 0;
        const current = stage === 4 ? 3 : stage <= 2 ? stage : 0;
        const tone = stage === 5 ? 'complete' : status === 'REJECTED' ? 'rejected' : !stage ? 'stopped' : 'active';
        return <section key={need} className="tracking-pair__half" data-tone={tone} aria-label={title}>
          <h3>{title}</h3>
          <ol className="tracking-steps" aria-label={`Tiến trình ${title.toLowerCase()}`}>
            {steps.map((text, index) => {
              const finished = index < done;
              const active = index + 1 === current;
              return <li key={text} className={finished ? 'is-done' : active ? 'is-current' : ''}
                aria-current={active ? 'step' : undefined}>
                <span className="tracking-steps__dot" aria-hidden="true">{finished ? '✓' : index + 1}</span>
                <span>{text}</span>
              </li>;
            })}
          </ol>
          <p>{label}</p>
        </section>;
      })}
    </div> : !stopped && <ol className="tracking-steps" aria-label="Các bước xử lý">
      {STEPS.map((step, index) => <li key={step.title} className={index < visibleCurrent || (index === visibleCurrent && ['RESOLVED', 'CLOSED'].includes(data.status)) ? 'is-done' : index === visibleCurrent ? 'is-current' : ''}
        aria-current={index === visibleCurrent ? 'step' : undefined}>
        <span className="tracking-steps__dot" aria-hidden="true">{index < visibleCurrent || (index === visibleCurrent && ['RESOLVED', 'CLOSED'].includes(data.status)) ? '✓' : index + 1}</span>
        <span>{index === 3 && data.supply_pending ? 'Giao bổ sung' : index === 3 && reliefOnly ? 'Giao hàng cứu trợ' : step.title}</span>
      </li>)}
    </ol>}

    {!pair && (progress || NEXT_STEP[data.status]) && <div className="tracking-next" role="status">
      <strong>{progress ?? 'Bước tiếp theo'}</strong>
      {nextStep && <p>{nextStep}</p>}
    </div>}
    {(data.split_from || data.split_requests?.length) ? <div className="tracking-next">
      <strong>SOS liên quan</strong>
      {data.split_from && <p>SOS này được tách từ SOS mã <b>{data.split_from.tracking_code}</b> ({requestStatusLabel(data.split_from.status)}).</p>}
      {data.split_requests?.map((link) => <p key={link.tracking_code}>
        {SPLIT_NEED[link.need]} được xử lý ở SOS mã <b>{link.tracking_code}</b> ({requestStatusLabel(link.status)}).</p>)}
    </div> : null}
    {data.assigned_team && <div className="tracking-next">
      <strong>Đội đã nhận nhiệm vụ</strong>
      <p>{data.assigned_team.name}</p>
      {data.assigned_team.leader_name && <p>Đội trưởng {data.assigned_team.leader_name}</p>}
      {data.assigned_team.contact_phone
        ? <a href={`tel:${data.assigned_team.contact_phone}`}>{data.assigned_team.contact_phone}</a>
        : <p>Đội chưa cung cấp số điện thoại liên hệ.</p>}
    </div>}
    {data.status === 'DUPLICATE' && data.duplicate_of_code && <p className="notice">Yêu cầu này trùng với hồ sơ {data.duplicate_of_code}. Nếu hồ sơ gốc thuộc tài khoản của bạn, hãy quay lại danh sách để xem tiến độ hồ sơ đó.</p>}
    {data.status === 'REJECTED' && data.rejection_reason && <p className="notice">Lý do từ chối: {data.rejection_reason}</p>}

    <div className="tracking-columns">
      {(data.current_description || original) && <div className="tracking-situation">
        {data.current_description && <>
          <h3>Tình huống đang ghi nhận</h3>
          <div id="tracking-current-description" className={expanded ? '' : 'tracking-description-clamp'}>{data.current_description.split(/(?=Cập nhật\s*:)/iu).map((part, index) => {
            const update = part.match(/^(Cập nhật\s*:)([\s\S]*)$/iu);
            return <p key={index}>{update ? <><strong>Cập nhật:</strong>{update[2]}</> : part}</p>;
          })}</div>
          {(data.current_description.length > 100 || /\n/.test(data.current_description)) && <button type="button" className="tracking-text-action" aria-expanded={expanded} aria-controls="tracking-current-description" onClick={() => setExpanded(value => !value)}>{expanded ? 'Thu gọn' : 'Xem đầy đủ'}</button>}
        </>}
        {original && <section><h3 className="section-heading">Mô tả khi gửi SOS</h3><p>{original}</p></section>}
      </div>}
      {latest && <div className="tracking-latest"><h3>{pair ? 'Cập nhật cứu hộ' : 'Cập nhật mới nhất'}</h3><strong>{label(latest.public_text_code || latest.event_type)}</strong><time dateTime={latest.occurred_at}>{timeLabel(latest.occurred_at)}</time></div>}
    </div>
  </section>;
}
