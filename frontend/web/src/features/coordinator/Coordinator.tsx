import { useIncidentCategories } from '../IncidentCategories';
import { groupQueuePage } from './queueGroups';
import { SosMoreActions } from './SosMoreActions';
import { confirmAction } from '../../components/confirmAction';
import { toast } from '../../components/toast';
import { sendRetryableCommand } from '../../api/retryableCommand';
import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { isSubCoordinator } from '../../auth/session';
import { Fragment, useId } from 'react';
import { MissionPlanner, type RoutePick } from './MissionPlanner';
import { missionCode } from './missionCode';
import { missionSelectionReason } from './dispatchSelection';
import { dispatchRefreshCodes, hasCompletedMissionInCycle } from './dispatchRules';
import { hasCurrentFailureReview } from './missionFailureReview';
import { RoutedMissionPanel } from './RoutedMissionPanel';
import { MissionSupplyPanel } from '../supply/MissionSupplyPanel';
import { loadTeamReporter, saveTeamReporter } from './teamReporter';
import { Dropdown } from '../../components/ui/Dropdown';
import { useCursorNav, LIST_PAGE_SIZE } from '../../api/useCursorNav';
import { ListNav } from '../../components/ui/Pager';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, ApiError, newCommandKey } from '../../api/client';
import type { components } from '../../api/generated/response';
import { DetailSurface } from '../../components/DetailSurface';
import { CoordinatorTeamPositionForm } from './CoordinatorTeamPositionForm';
import { PriorityBadge } from '../../components/PriorityBadge';
import { StatusBadge } from '../../components/StatusBadge';
import { CommandForm, type CommandSpec } from '../../components/CommandForm';
import { label, requestStatusLabel, timeLabel } from '../../i18n/labels';
import { AsyncRequestForm } from './AsyncRequestForm';
import { HeatmapPanel } from './HeatmapPanel';
import { SosDrawer } from './SosDrawer';
import { ContactAttemptPanel } from './ContactAttemptPanel';
import { useExternalDispatchTeams } from './ExternalTeamsPanel';
import { operationIdFromTimeline, ResolutionOperationPanel } from './ResolutionOperationPanel';
import { RequestTimeline } from './RequestTimeline';
import { supplementChanges } from './supplementChanges';
import { RequestEvidencePanel } from './RequestEvidencePanel';
import { SOS_NEED_OPTIONS, sosNeed, VerifyPriorityAction } from './VerifyPriorityAction';
import { countNeedsReview, reportModeLabel, ruleSuggestedPriority } from './verificationDisplay';
import { AttachCampaignPopup } from './AttachCampaignPopup';
import { UnmetNeedNotice } from './UnmetNeedNotice';
import { dispatchLeadContact } from './dispatchLeadContact';
import { completedMissionNotice, rescueNeedLabel, resolutionBasisOptions } from './missionSummary';
import type { Me } from '../../auth/session';
import './coordinator-detail.css';
type QueueItem = Pick<components['schemas']['RequestQueueItem'], 'needs_rescue' | 'needs_relief_supplies'> & {
  reporter_outcome?: { event_type: 'REPORTER_SENT_BY_MISTAKE' | 'REPORTER_SAFE'; occurred_at: string };
  handled_by?: string | null;
  handled_at?: string | null;
  handled_by_name?: string | null;
  id: string;
  tracking_code: string;
  status: string;
  priority?: string | null;
  campaign_id?: string | null;
  campaign_match_state?: 'UNMATCHED' | 'AUTO_ATTACHED' | 'CONFLICT' | 'MANUAL';
  campaign_candidate_ids?: string[] | null;
  category: string;
  reported_incident?: string | null;
  supply_pending?: boolean;
  received_at: string;
  review_lane: string;
  declared_danger: boolean;
  people_affected?: number | null;
  priority_advisory?: {
    score: number | null;
    level: 'CRITICAL' | 'HIGH' | 'ELEVATED' | 'STANDARD' | null;
    outcome: 'SUGGESTION' | 'INSUFFICIENT_DATA';
    reason_codes: string[];
    source: 'BACKEND_RULES';
    rules_version: string;
    questions?: string[];
    reasons?: string[];
    rule_source?: string;
  };
  ai_priority_advisory?: AiPriorityAdvisory | null;
  relief_items_text?: string | null;
  fast_track?: FastTrack;
};
type FastTrack = {
  eligible: boolean;
  blockers: string[];
  suggested_priority: 'P1' | 'P2' | 'P3' | 'P4' | null;
  suggestion_confidence?: 'NORMAL' | 'LOW';
  suggested_priority_basis: 'COMPLETE' | 'INCOMPLETE_INFO';
  sources: Array<'BACKEND_RULES' | 'AI'>;
  reason_codes: string[];
};
const fastTrackBlockerLabels: Record<string, string> = {
  REVIEW_LANE: 'Đang nằm trong nhóm cần rà soát (báo lặp hoặc báo hộ)',
  PENDING_SUPPLEMENT: 'Người báo vừa bổ sung thông tin chưa được đối chiếu',
  POSSIBLE_DUPLICATE: 'Có SOS cùng loại ở gần — cần kiểm tra trùng',
  URGENT_MEDICAL_REVIEW: 'Có dấu hiệu cấp cứu — điều phối viên cần tự đánh giá ngay',
  INSUFFICIENT_DATA: 'Chưa đủ thông tin để hệ thống gợi ý mức ưu tiên',
  STATE_NOT_FAST_TRACKABLE: 'Trạng thái hiện tại không áp dụng xử lý nhanh',
};
const priorityMeaning: Record<string, string> = {
  P1: 'P1 · Rất khẩn cấp', P2: 'P2 · Nguy cơ cao', P3: 'P3 · Cần ưu tiên', P4: 'P4 · Theo dõi thông thường',
};
function reliefDescription(description: string | null | undefined) {
  const value = description ?? '';
  const match = value.match(/(?:^|\n)Hàng cứu trợ cần:\s*([^\n]+)\s*$/);
  return {
    narrative: match ? value.slice(0, match.index).trim() : value.trim(),
    items: match?.[1].trim() || '',
  };
}
function weatherImpactText(value: string | null | undefined) {
  return (value ?? '').replace(/(?:,\s*(?:đòi hỏi\s+)?|[.!?]\s*)(?:[Đđ]iều phối viên cần|[Cc]ần xác minh)[^.!?]*[.!?]?$/u, '.').trim();
}
type AiPriorityAdvisory = {
  status: string;
  suggested_priority?: 'P1' | 'P2' | 'P3' | 'P4' | null;
  score: number | null;
  level: 'CRITICAL' | 'HIGH' | 'ELEVATED' | 'STANDARD' | null;
  reasons: string[];
  confidence: number | null;
  source: 'GEMINI' | 'DEMO_FIXTURE';
  human_review_required: true;
  review_status: string | null;
};
function needKind(item: { supply_pending?: boolean; needs_rescue?: boolean | null; needs_relief_supplies?: boolean }) {
  if (item.supply_pending) return 'RELIEF';
  const rescue = Boolean(item.needs_rescue); const relief = Boolean(item.needs_relief_supplies);
  return rescue && relief ? 'BOTH' : relief ? 'RELIEF' : 'RESCUE';
}
const NEED_LABEL: Record<string, string> = { RESCUE: 'Cứu hộ', RELIEF: 'Cứu trợ', BOTH: 'Cả hai' };
type Queue = { items: Array<QueueItem & { groupPosition?: string }>; cursor?: string; more: boolean; generated_at: string };
type Event = {
  id: string;
  actor_user_id?: string | null;
  event_type: string;
  occurred_at: string;
  payload?: Record<string, unknown>;
};
type SplitLink = { id: string; tracking_code: string; status: string; need: 'RESCUE' | 'RELIEF' };
const SPLIT_NEED_LABEL: Record<SplitLink['need'], string> = { RESCUE: 'SOS cứu hộ', RELIEF: 'SOS cứu trợ' };
type Detail = QueueItem & {
  current_referral?: { id: string; occurred_at: string } | null;
  reporter_outcome?: { event_type: 'REPORTER_SENT_BY_MISTAKE' | 'REPORTER_SAFE'; occurred_at: string };
  priority_review_required?: boolean;
  campaign_match_state?: 'UNMATCHED' | 'AUTO_ATTACHED' | 'CONFLICT' | 'MANUAL';
  campaign_candidate_ids?: string[] | null;
  handled_by?: string | null;
  handled_at?: string | null;
  handled_by_name?: string | null;
  canonical?: { id: string; tracking_code: string; status: string } | null;
  split_from?: SplitLink | null;
  split_requests?: SplitLink[];
  version: number;
  work_cycle?: number;
  description?: string | null;
  supply_pending?: boolean;
  relief_items_text?: string | null;
  relief_items?: Array<{ name: string; quantity: string; unit: string }>;
  relief_priority_reasons?: string[];
  supply_categories?: Array<'WATER' | 'FOOD'>;
  report_mode: string;
  campaign_id?: string | null;
  needs_rescue: boolean | null;
  needs_relief_supplies: boolean;
  reporter: { user_id?: string | null; name?: string | null; contact_phone?: string | null };
  subject: {
    people_affected?: number | null;
    children_count?: number | null;
    elderly_count?: number | null;
    location?: { coordinates: [number, number]; source: string; accuracy_m?: number | string | null };
    reporter_relationship?: string | null;
    beneficiary_contact_phone?: string | null;
    alternate_contact?: { name?: string | null; phone?: string | null };
    information_source?: string | null;
    last_known_situation_at?: string | null;
    contactability?: string | null;
    household_reference_note?: string | null;
  };
  contact_attempts: {
    items: { id: string; contact_target: string; outcome: string; actor_user_id?: string | null; note?: string | null; attempted_at?: string }[];
    more: boolean;
  };
  timeline: { items: Event[]; more: boolean };
  proxy_activity_flags: unknown[];
  active_missions?: {
    items: { id: string; status: string; created_at: string; team_id: string;
      team_name?: string; team_contact_phone?: string | null; leader_name?: string | null }[];
  };
  mission_history?: {
    items: {
      id: string;
      is_routed?: boolean;
      work_cycle?: number;
      version?: number;
      status: string;
      mission_kind: string;
      created_at: string;
      team_id: string;
      team_name: string;
      leader_name?: string | null;
      team_contact_phone?: string | null;
      team_reporting_mode?: string;
      suggested_team_id?: string | null;
      override_reason?: string | null;
      last_status?: string | null;
      last_occurred_at?: string | null;
      last_reason?: string | null;
      last_outcome_note?: string | null;
      recorded_basis?: string | null;
      reported_by?: string | null;
    }[];
    has_completed_mission_in_current_cycle?: boolean;
  };
  ai_advisory?: {
    id: string;
    model: string;
    status: string;
    risk_score: number | null;
    reason_codes: string[];
    extracted_json?: {
      summary?: string;
      suggested_priority?: 'P1' | 'P2' | 'P3' | 'P4' | null;
      weather_impact?: string;
      indicators?: string[];
      facts?: Record<string, unknown> | Array<{ concept: string; quote: string; attribute?: string }>;
      confidence?: number;
      questions?: string[];
      source?: string;
      priority_reasons?: string[];
      /** Set by the backend when the local fallback model answered instead of Gemini. */
      ai_source?: 'FALLBACK';
    } | null;
    review_status?: string | null;
    review_note?: string | null;
    error_code?: string | null;
    human_review_required: boolean;
  } | null;
  evidence?: { items: { id: string; state: string; size_bytes: number; detected_mime?: string; created_at: string }[] };
};
type Candidate = {
  team: { id: string; name: string; version: number; availability: 'AVAILABLE' | 'UNAVAILABLE'; reporting_mode: 'APP' | 'COORDINATOR'; vehicle_plates?: string[]; vehicle_plate?: string | null; external_contact_note?: string | null; contact_phone?: string | null };
  distance_m: number | null;
  position_age_s: number | null;
  recent_missions_24h: number;
  recent_missions_7d: number;
  recent_history: {
    id: string;
    status: string;
    mission_kind: string;
    created_at: string;
    override_reason?: string | null;
    last_progress?: {
      status?: string;
      occurred_at?: string;
      recorded_basis?: string;
      reported_by?: string;
    } | null;
  }[];
  in_band: boolean;
  suggested: boolean;
  declined_for_request?: boolean;
  worked_hours_24h?: number;
  needs_rest?: boolean;
  leader_name?: string | null;
  leader_phone?: string | null;
  dispatch_note?: string;
};
type Candidates = { items: Candidate[]; unknown_position: Candidate[] };

function NearbyAddress({ coordinates, fallback }: { coordinates?: [number, number]; fallback?: React.ReactNode }) {
  const longitude = coordinates?.[0];
  const latitude = coordinates?.[1];
  const [address, setAddress] = useState<string | null>(null);
  useEffect(() => {
    if (longitude === undefined || latitude === undefined) return;
    const controller = new AbortController();
    setAddress(null);
    void fetch(`https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?location=${encodeURIComponent(`${longitude},${latitude}`)}&langCode=VI&featureTypes=Locality&forStorage=false&f=json`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((value: { address?: { Match_addr?: string; CountryCode?: string } } | null) => {
        if (!controller.signal.aborted) setAddress(value?.address?.CountryCode === 'VNM' ? value.address.Match_addr?.trim() || '' : '');
      })
      .catch(() => { if (!controller.signal.aborted) setAddress(''); });
    return () => controller.abort();
  }, [longitude, latitude]);
  if (longitude === undefined || latitude === undefined) return <>Chưa có vị trí</>;
  return <>{address === null ? 'Đang tìm khu vực gần vị trí SOS…' : address ? `Gần ${address}` : fallback ?? 'Chưa tìm được khu vực gần đúng; xem ghim trên bản đồ.'}</>;
}

type DuplicateCandidate = {
  id: string;
  tracking_code?: string;
  category: string;
  reported_incident?: string | null;
  status: string;
  received_at: string;
  distance_m: number;
};

function DuplicateComparison({ id, code }: { id: string; code: string }) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let live = true;
    setDetail(null);
    setError('');
    api<Detail>('response', `/requests/${id}`).then(value => {
      if (live) setDetail(value);
    }).catch(cause => {
      if (live) setError(cause instanceof Error ? cause.message : 'Không thể tải hồ sơ để đối chiếu.');
    });
    return () => { live = false; };
  }, [id, open]);
  return <div className="form-stack">
    <button type="button" className="button secondary" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      {open ? 'Ẩn thông tin đối chiếu' : `Xem hồ sơ ${code} để đối chiếu`}
    </button>
    {open && <section aria-label={`Thông tin đối chiếu ${code}`}>
      {error ? <p className="notice error" role="alert">{error}</p> : !detail ? <p role="status">Đang tải hồ sơ đối chiếu…</p> : <>
        <p><strong>{detail.tracking_code}</strong> · {requestStatusLabel(detail.status)}</p>
        <p>{detail.description || 'Chưa có mô tả tình huống.'}</p>
        <p>{detail.subject.people_affected == null ? 'Chưa rõ số người cần hỗ trợ' : `${detail.subject.people_affected} người cần hỗ trợ`}</p>
        <p>{detail.declared_danger ? 'Người báo có khai nguy hiểm tính mạng.' : 'Chưa khai báo nguy hiểm tính mạng.'}</p>
        {detail.subject.location && <p>Vị trí: {detail.subject.location.coordinates[1].toFixed(6)}, {detail.subject.location.coordinates[0].toFixed(6)}</p>}
        <p>Hai vị trí gần nhau chưa đủ để kết luận cùng một hộ hoặc cùng sự việc.</p>
      </>}
    </section>}
  </div>;
}

function MissionOutcomeNote({ id }: { id: string }) {
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<{ timeline: { items: { to_status?: string; reason?: string | null; outcome_note?: string | null }[] } }>('response', '/missions/' + id)
      .then((value) => {
        if (!live) return;
        const parts = value.timeline.items
          .flatMap((event) => [event.to_status === 'OFFERED' ? undefined : event.reason, event.outcome_note])
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter((item, index, list) => Boolean(item) && list.indexOf(item) === index);
        setNote(parts.length > 0 ? parts.join(' · ') : null);
      })
      .catch(() => { /* ignore fallback fetch failure */ });
    return () => { live = false; };
  }, [id]);
  return <>{note || '—'}</>;
}

function SosCommandPopup({ spec, onSuccess, onStale }: { spec: CommandSpec; onSuccess: () => void; onStale: () => void }) {
  const [open, setOpen] = useState(false);
  const isDetachCampaign = spec.path.endsWith('/detach-campaign');
  if (!spec.fields) return <CommandForm spec={spec} onSuccess={onSuccess} onStale={onStale} />;
  return <div className="sos-action-entry">
    <button type="button" className={`button${spec.tone === 'secondary' ? ' secondary' : spec.tone === 'danger' ? ' danger' : ''}`} onClick={() => setOpen(true)}>{spec.title}</button>
    <DetailSurface modal open={open} label={spec.title} heading={isDetachCampaign ? 'Gỡ SOS khỏi chiến dịch?' : spec.heading ?? spec.title}
      className={`sos-command-dialog${isDetachCampaign ? ' sos-command-dialog--detach' : ''}`} scrollBody={isDetachCampaign} onClose={() => setOpen(false)}>
      {isDetachCampaign && <p className="sos-command-dialog__question">Bạn có muốn gỡ SOS này khỏi chiến dịch không?</p>}
      <div className={isDetachCampaign ? 'sos-command-dialog__actions' : undefined}>
        {isDetachCampaign && <button type="button" className="button secondary sos-command-dialog__cancel" onClick={() => setOpen(false)}>Giữ trong chiến dịch</button>}
        <CommandForm spec={isDetachCampaign
          ? { ...spec, title: 'Xác nhận gỡ', hideTitle: true, warning: undefined, successMessage: 'Đã gỡ SOS khỏi chiến dịch.' }
          : { ...spec, hideTitle: true }} onSuccess={() => { setOpen(false); onSuccess(); }} onStale={onStale} />
      </div>
    </DetailSurface>
  </div>;
}

const recordedBasisLabel: Record<string, string> = {
  RADIO: 'Bộ đàm', PHONE: 'Điện thoại', IN_PERSON: 'Trao đổi trực tiếp', OTHER: 'Cách khác',
};
/** Who reported a coordinator-recorded update and over which channel; empty for updates the team sent itself. */
function recordedByLabel(basis?: string | null, reportedBy?: string | null): string {
  return basis ? `Ghi nhận thay · ${recordedBasisLabel[basis] ?? 'Cách khác'}${reportedBy ? ` · người báo: ${reportedBy}` : ''}` : '';
}

function CoordinatorMissionControl({ missionId, teamId, leaderName, revision, onSuccess, onStale }: {
  missionId: string; teamId: string; leaderName?: string | null; revision: number; onSuccess: () => void; onStale: () => void;
}) {
  const [mission, setMission] = useState<{ is_routed?: boolean; status: string; version: number; can_record_on_behalf: boolean; team: { reporting_mode: string; external_contact_note?: string | null } } | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loadRevision, setLoadRevision] = useState(0);
  const [progressOpen, setProgressOpen] = useState(false);
  const [dialogTo, setDialogTo] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState('');
  useEffect(() => {
    let live = true;
    // Keep the mounted form during polling; its version key resets stale drafts.
    api<NonNullable<typeof mission>>('response', `/missions/${missionId}`).then((value) => {
      if (!live) return;
      setMission(value); setLoadError('');
    }).catch((cause) => {
      if (live) { setMission(null); setLoadError(cause instanceof Error ? cause.message : 'Không thể tải nhiệm vụ.'); }
    });
    return () => { live = false; };
  }, [missionId, teamId, revision, loadRevision]);
  const retry = <button type="button" className="button secondary" onClick={() => setLoadRevision(value => value + 1)}>Thử tải lại điều khiển nhiệm vụ</button>;
  if (loadError) return <><p role="alert" className="notice error">Không tải được trạng thái nhiệm vụ: {loadError}</p>{retry}</>;
  if (!mission) return <p role="status">Đang tải nhiệm vụ…</p>;
  if (mission.is_routed) return <button className="button secondary" type="button" onClick={()=>{const url=new URL(location.href);url.searchParams.set('mission_route',missionId);history.pushState(null,'',url);window.dispatchEvent(new PopStateEvent('popstate'));}}>Xem tuyến và cập nhật</button>;
  if (!['OFFERED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(mission.status)) return <p className="notice">Nhiệm vụ đã chuyển sang {label(mission.status)}. Bấm Làm mới SOS để tải lại hồ sơ.</p>;
  const cancel = <SosCommandPopup
    key={`${missionId}-${mission.version}-cancel`}
    spec={{ title: 'Hủy giao nhiệm vụ', successMessage: 'Đã hủy nhiệm vụ.', tone: 'danger', service: 'response', path: `/missions/${missionId}/cancel`,
      version: mission.version, warning: 'Xác nhận hủy nhiệm vụ này? Đội sẽ không tiếp tục xử lý nhiệm vụ đã hủy.',
      fields: [{ name: 'reason', label: 'Lý do hủy nhiệm vụ', type: 'textarea', required: true, maxLength: 2000, initialValue: 'Đội không thực hiện được nhiệm vụ này; giao lại đội khác.' }] }}
    onSuccess={onSuccess} onStale={onStale}
  />;
  if (!mission.can_record_on_behalf || (mission.team.reporting_mode === 'APP' && mission.status === 'OFFERED')) return cancel;
  const contactNote = mission.team.external_contact_note?.trim();
  const next = { OFFERED: 'ACCEPTED', ACCEPTED: 'EN_ROUTE', EN_ROUTE: 'ON_SCENE', ON_SCENE: 'COMPLETED' }[mission.status];
  if (!next) return cancel;
  const saved = loadTeamReporter(missionId);
  // One click per routine milestone: reuse the last reporter and channel; the default note says what happened.
  const milestoneLabel: Record<string, string> = { ACCEPTED: 'Đội đã nhận', EN_ROUTE: 'Đội đang di chuyển', ON_SCENE: 'Đội đã đến nơi' };
  const milestoneNote: Record<string, string> = {
    ACCEPTED: 'Đội đã nhận nhiệm vụ qua liên lạc.', EN_ROUTE: 'Đội đang di chuyển đến hiện trường.', ON_SCENE: 'Đội đã đến hiện trường.',
  };
  const quickMilestone = async (to: string) => {
    setQuickBusy(true);
    setQuickError('');
    try {
      await api('response', `/missions/${missionId}/record-on-behalf`, {
        method: 'POST',
        idempotencyKey: newCommandKey(),
        body: {
          expected_version: mission.version, to, recorded_basis: saved.basis, reported_by: saved.name || 'Đầu mối của đội',
          reason: milestoneNote[to] ?? 'Điều phối viên ghi nhận theo thông tin đội báo.', occurred_at: new Date().toISOString(),
        },
      });
      onSuccess();
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'VERSION_CONFLICT') onStale();
      else setQuickError(cause instanceof Error ? cause.message : 'Chưa ghi nhận được tiến độ. Hãy thử lại.');
    } finally {
      setQuickBusy(false);
    }
  };
  const openDialog = (to: string) => { setDialogTo(to); setProgressOpen(true); };
  return <>
    {quickError && <p className="notice error" role="alert">{quickError}</p>}
    {next === 'COMPLETED'
      ? <button type="button" className="button primary" disabled={quickBusy} onClick={() => openDialog('COMPLETED')}>Đội đã hoàn thành…</button>
      : <button type="button" className="button primary" disabled={quickBusy} onClick={() => void quickMilestone(next)}>{milestoneLabel[next]}</button>}
    <button type="button" className="button secondary" disabled={quickBusy} onClick={() => openDialog(next)}>Đổi người báo, kênh hoặc báo thất bại</button>
    <DetailSurface modal open={progressOpen} heading="Cập nhật tiến độ qua liên lạc" label="Ghi tiến độ thay đội" className="mission-progress-dialog" protectUnsaved onClose={() => setProgressOpen(false)}>
    {contactNote && <p className="notice"><strong>Đầu mối liên hệ của đội:</strong> {contactNote}</p>}<CommandForm
    key={`${missionId}-${mission.version}-${dialogTo || next}`}
    spec={{
      title: 'Lưu tiến độ',
      hideTitle: true,
      service: 'response', path: `/missions/${missionId}/record-on-behalf`, version: mission.version,
      fields: [
        { name: 'to', label: 'Đội báo gì?', type: 'select', required: true, initialValue: dialogTo || next,
          options: [
            { value: next, label: { ACCEPTED: 'Đội đã nhận', EN_ROUTE: 'Đội đang di chuyển', ON_SCENE: 'Đội đã đến nơi', COMPLETED: 'Đội đã hoàn thành' }[next] || 'Tiến độ tiếp theo' },
            ...(mission.status === 'OFFERED' ? [{ value: 'DECLINED', label: 'Đội từ chối nhiệm vụ' }] : []),
            { value: 'FAILED', label: 'Nhiệm vụ thất bại' },
          ] },
        { name: 'recorded_basis', label: 'Nhận qua', type: 'select', required: true, initialValue: saved.basis,
          options: [{ value: 'RADIO', label: 'Bộ đàm' }, { value: 'PHONE', label: 'Điện thoại' },
            { value: 'IN_PERSON', label: 'Trao đổi trực tiếp' }, { value: 'OTHER', label: 'Cách khác' }] },
        { name: 'reported_by', label: 'Người báo', required: true, maxLength: 200, initialValue: saved.name || 'Đầu mối của đội',
          hintFor: () => leaderName ? `Đội trưởng ${leaderName}` : '' },
        { name: 'reason', label: 'Lý do hoặc ghi chú', type: 'textarea', maxLength: 2000, requiredWhen: { field: 'to', values: ['FAILED'] } },
        { name: 'outcome_note', label: 'Kết quả nhiệm vụ', required: true, type: 'textarea', maxLength: 2000, initialValue: 'Đã hoàn thành hỗ trợ tại hiện trường.',
          visibleWhen: { field: 'to', value: 'COMPLETED' } },
      ],
      build: (values) => {
        saveTeamReporter(missionId, { name: values.reported_by, basis: values.recorded_basis });
        return { to: values.to, recorded_basis: values.recorded_basis, reported_by: values.reported_by,
          reason: values.reason?.trim() || 'Điều phối viên ghi nhận theo thông tin đội báo.', occurred_at: new Date().toISOString(),
          ...(values.to === 'COMPLETED' ? { result: { outcome_note: values.outcome_note } } : {}) };
      },
    }}
    onSuccess={() => { setProgressOpen(false); onSuccess(); }} onStale={() => { setProgressOpen(false); onStale(); }}
  /></DetailSurface>{cancel}
  </>;
}
const priorities = ['P1', 'P2', 'P3', 'P4'].map((value) => ({ value, label: value }));
const stateFilter: Record<string, string> = {
  verify: '',
  triage: 'VERIFIED',
  assign: 'TRIAGED',
};
const attentionFilters = [
  ['DANGER_WAITING', 'Nguy hiểm chờ xác minh'],
  ['VERIFY_OVERDUE', 'Quá hạn xác minh'],
  ['AWAITING_TEAM', 'Chờ giao đội'],
  ['OFFER_OVERDUE', 'Đề nghị quá hạn nhận'],
] as const;
const statusOptions = [
  ['ALL', 'Tất cả trạng thái'],
  ['SUBMITTED', 'Chờ xác minh'],
  ['VERIFYING', 'Đang xác minh'],
  ['VERIFIED', 'Đã xác minh'],
  ['TRIAGED', 'Đã quyết định ưu tiên'],
  ['DISPATCHED', 'Đã giao đội'],
  ['IN_PROGRESS', 'Đang thực hiện'],
  ['RESOLVING', 'Đang kết thúc'],
  ['RESOLVED', 'Đã giải quyết'],
  ['CLOSED', 'Đã đóng'],
  ['REJECTED', 'Đã từ chối'],
  ['DUPLICATE', 'Trùng yêu cầu'],
  ['CANCELLED', 'Đã hủy'],
] as const;
const queueStatuses = [...attentionFilters, ...statusOptions] as const;
const reviewLanes = ['NORMAL', 'RATE_LIMITED_REVIEW', 'PROXY_QUOTA_REVIEW', 'ALL'] as const;
type QueueView = { status: string; reviewLane: string; overdue: boolean };
function defaultQueueView(page: string): QueueView {
  return page === 'queue'
    ? { status: 'ALL', reviewLane: 'ALL', overdue: false }
    : { status: stateFilter[page] || '', reviewLane: 'NORMAL', overdue: false };
}
const sosTabs = ['overview', 'dispatch', 'history'] as const;
type SosTab = typeof sosTabs[number];

function sosRoute(page: string): { id: string | null; tab: SosTab } {
  const params = new URL(window.location.href).searchParams;
  const id = ['queue', 'verify', 'triage', 'assign'].includes(page) ? params.get('sos_id') : null;
  const rawTab = params.get('sos_tab');
  return {
    id: id && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) ? id : null,
    tab: rawTab === 'review' || rawTab === 'ai' ? 'overview' : sosTabs.find((tab) => tab === rawTab) ?? 'overview',
  };
}

function queueViewKey(userId: string, page: string): string {
  return `c48:coordinator-queue:${userId}:${page}`;
}

function readQueueView(userId: string, page: string): QueueView {
  const fallback = defaultQueueView(page);
  const query = new URL(window.location.href).searchParams;
  if (query.has('queue_status') || query.has('overdue')) {
    const status = queueStatuses.some(([value]) => value === query.get('queue_status')) ? query.get('queue_status')! : fallback.status;
    return {
      status,
      reviewLane: status === 'ALL' ? 'ALL' : fallback.reviewLane,
      overdue: query.get('overdue') === 'true',
    };
  }
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(queueViewKey(userId, page)) || 'null') as Partial<QueueView> | null;
    if (!stored || typeof stored !== 'object') return fallback;
    if (!queueStatuses.some(([value]) => value === stored.status)) return { ...fallback, overdue: stored.overdue === true };
    return {
      status: stored.status!,
      reviewLane: reviewLanes.some((value) => value === stored.reviewLane) ? stored.reviewLane! : fallback.reviewLane,
      overdue: stored.overdue === true,
    };
  } catch {
    return fallback;
  }
}
const title: Record<string, string> = {
  queue: 'Danh sách SOS',
  verify: 'Xác minh yêu cầu',
  triage: 'Quyết định ưu tiên',
  assign: 'Chọn đội cứu hộ',
};
const advisoryFactLabels: Record<string, string> = {
  people_affected: 'Tổng số người cần hỗ trợ',
  children_count: 'Số trẻ em',
  elderly_count: 'Số người cao tuổi',
  life_threat: 'Có nguy cơ tính mạng',
  needs_rescue: 'Cần đội cứu hộ',
  needs_relief_supplies: 'Cần hàng cứu trợ',
};
const advisoryReasonLabels: Record<string, string> = {
  CATASTROPHIC_TRAPPING: 'Có người mắc kẹt sau nổ hoặc sập',
  FIRE_SMOKE_ENTRAPMENT: 'Có người kẹt trong khói lửa hoặc thiếu oxy',
  DECLARED_LIFE_DANGER: 'Người báo khai có nguy hiểm tính mạng',
  FLOOD_OR_TRAPPED: 'Có dấu hiệu ngập lụt hoặc mắc kẹt',
  CHILDREN_PRESENT: 'Có trẻ em',
  ELDERLY_PRESENT: 'Có người cao tuổi',
  LARGE_GROUP_AFFECTED: 'Có nhiều người cần hỗ trợ',
  INJURY_OR_MEDICAL: 'Có dấu hiệu chấn thương hoặc cần cấp cứu',
  URGENT_MEDICAL_REVIEW_REQUIRED: 'Có dấu hiệu cấp cứu cần điều phối viên rà soát ngay',
  RESCUE_REQUESTED: 'Có yêu cầu cứu hộ',
  RELIEF_SUPPLIES_ONLY: 'Chỉ yêu cầu hàng cứu trợ',
};
const advisoryLevelLabels: Record<string, string> = {
  CRITICAL: 'Rất khẩn cấp',
  HIGH: 'Nguy cơ cao',
  ELEVATED: 'Cần ưu tiên rà soát',
  STANDARD: 'Theo dõi thông thường',
};
const advisoryStatusLabels: Record<string, string> = {
  QUEUED: 'Đang chờ AI đánh giá',
  PROCESSING: 'AI đang đánh giá',
  COMPLETED: 'Đã có kết quả AI',
  STALE: 'Kết quả AI cũ; cần đánh giá lại',
  SKIPPED: 'Chưa thực hiện đánh giá AI',
  FAILED: 'Chưa có kết quả AI dùng được',
  UNKNOWN: 'Chưa rõ trạng thái đánh giá AI',
};
const advisoryFailureLabels: Record<string, string> = {
  AI_PROVIDER_ERROR: 'Dịch vụ AI tạm thời không phản hồi. Lượt đánh giá này đã thất bại; không còn chờ kết quả.',
  AI_DAILY_LIMIT: 'Đã hết lượt gọi AI trong ngày. Hãy tiếp tục xác minh thủ công.',
  AI_INVALID_OUTPUT: 'AI đã trả dữ liệu không hợp lệ nên hệ thống không sử dụng kết quả.',
  AI_DISABLED: 'Chức năng AI hiện chưa được bật.',
};

/** Claim window mirrored from the server (CLAIM_TTL_MINUTES = 15); the server remains the authority. */
const CLAIM_WINDOW_MS = 15 * 60_000;

/** SOS statuses after which no coordinator holds the claim. */
const showDanger = (sos: { status: string; declared_danger?: boolean }) =>
  sos.declared_danger && !TERMINAL_SOS_STATUSES.includes(sos.status);
const TERMINAL_SOS_STATUSES = ['CLOSED', 'RESOLVED', 'CANCELLED', 'REJECTED', 'DUPLICATE'];

function claimActive(detail: Pick<Detail, 'handled_at'>): boolean {
  return Boolean(detail.handled_at) && Date.now() - Date.parse(detail.handled_at as string) < CLAIM_WINDOW_MS;
}

function claimBlockedBy(detail: Pick<Detail, 'handled_by' | 'handled_at'>, currentUserId: string): boolean {
  return Boolean(detail.handled_by) && detail.handled_by !== currentUserId && claimActive(detail);
}

/** The rescue team's line, so a coordinator can call them from the SOS. */
function TeamPhone({ phone, leader }: { phone?: string | null; leader?: string | null }) {
  return <>{leader && <small>Đội trưởng {leader}</small>}<small>{phone ? <a href={`tel:${phone}`}>Gọi đội {phone}</a> : <span className="field-error">Đội chưa có số điện thoại</span>}</small></>;
}

export function Coordinator({ page, initialRequestId, currentUserId, canSeeUnassigned = false,
  campaignId, campaignMatchState, initialUnassignedOnly = false, user, onRequestClosed }: {
  page: string; initialRequestId?: string; currentUserId: string; canSeeUnassigned?: boolean;
  campaignId?: string; campaignMatchState?: 'UNMATCHED' | 'CONFLICT'; initialUnassignedOnly?: boolean;
  user?: Me;
  onRequestClosed?: () => void;
}) {
  const incidentCatalog = useIncidentCategories();
  // Reporting a team position for a team without GPS needs a system-wide coordinator grant (TEAM_POSITION_SET_ANY).
  const canReportTeamPosition = Boolean(user?.grants.some((grant) => grant.scope_type === 'SYSTEM'
    && grant.role_code === 'COORDINATOR'));
  const restoredView = useRef<QueueView | null>(null);
  if (!restoredView.current) restoredView.current = readQueueView(currentUserId, page);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [queueStatus, setQueueStatus] = useState(restoredView.current.status);
  const attention = attentionFilters.some(([value]) => value === queueStatus);
  const defaultView = defaultQueueView(page);
  const [cursor, setCursor, prevPage, pageIndex] = useCursorNav<string>('');
  const [selected, setSelected] = useState<string | null>(() => initialRequestId || sosRoute(page).id);
  const [activeTab, setActiveTab] = useState<SosTab>(() => sosRoute(page).tab);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [positionTeam, setPositionTeam] = useState<{ id: string; name: string } | null>(null);
  const [directTeamId, setDirectTeamId] = useState('');
  useEffect(() => setDirectTeamId(''), [selected, detail?.version]);
  useEffect(() => setPositionTeam(null), [selected]);
  const [candidateOffset, setCandidateOffset, previousCandidates, candidatePage] = useCursorNav<string>('');
  const [activeOffset, setActiveOffset, previousActive, activePage] = useCursorNav<string>('');
  const [expandedCandidateHistory, setExpandedCandidateHistory] = useState<string | null>(null);
  useEffect(() => { setCandidateOffset(''); setActiveOffset(''); setExpandedCandidateHistory(null); }, [selected, setCandidateOffset, setActiveOffset]);
  const [candidates, setCandidates] = useState<Candidates | null>(null);
  const [candidateError, setCandidateError] = useState('');
  const [routePick, setRoutePick] = useState<RoutePick<Candidate> | null>(null);
  const [dispatchStep, setDispatchStep] = useState<'sos' | 'team'>('sos');
  const dispatchStepsRef = useRef<HTMLElement>(null);
  function changeDispatchStep(step: 'sos' | 'team') {
    setDirectTeamId('');
    setDispatchStep(step);
    requestAnimationFrame(() => dispatchStepsRef.current?.focus());
  }
  const [teamFilter, setTeamFilter] = useState('all');
  const [teamSearch, setTeamSearch] = useState('');
  const dispatchFieldsId = useId();
  const [includeDistant, setIncludeDistant] = useState(false);
  useLayoutEffect(() => {
    setDispatchStep('sos');
    setTeamFilter('all');
    setTeamSearch('');
    setIncludeDistant(false);
  }, [selected]);
  useLayoutEffect(() => {
    setCandidateOffset('');
    setExpandedCandidateHistory(null);
  }, [detail?.status, routePick?.groupIds, teamFilter, teamSearch, setCandidateOffset]);
  const [candidateLoading, setCandidateLoading] = useState(false);
  const [duplicates, setDuplicates] = useState<DuplicateCandidate[]>([]);
  const [duplicateError, setDuplicateError] = useState('');
  const [duplicateOffset, setDuplicateOffset, previousDuplicates, duplicatePage] = useCursorNav<string>('');
  const [reviewLane, setReviewLane] = useState(restoredView.current.reviewLane);
  const [overdue, setOverdue] = useState(restoredView.current.overdue);
  const [unassignedOnly, setUnassignedOnly] = useState(initialUnassignedOnly);
  const [needFilter, setNeedFilter] = useState('');
  const [queueSearch, setQueueSearch] = useState('');
  const [queueSearchTerm, setQueueSearchTerm] = useState('');
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [updateMessage, setUpdateMessage] = useState('');
  const referralPending = useRef(false);
  const [referralBusy, setReferralBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [detailRevision, setDetailRevision] = useState(0);
  useEffect(() => { const update = () => { setDetailRevision(v => v + 1); setRevision(v => v + 1); }; window.addEventListener('c48:mission-offered', update); return () => window.removeEventListener('c48:mission-offered', update); }, []);
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimError, setClaimError] = useState('');
  const [completedMissionCycle, setCompletedMissionCycle] = useState<{
    requestId: string; missionId: string; cycle: number | null; error: boolean
  } | null>(null);
  const [deliveryPriority, setDeliveryPriority] = useState('');
  const [showAdditionalDispatch, setShowAdditionalDispatch] = useState(false);
  const [closeoutOpen, setCloseoutOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [extraCommand, setExtraCommand] = useState<{ spec: CommandSpec; onSuccess: () => void } | null>(null);
  const extraActionPending = useRef(false);
  const [extraActionBusy, setExtraActionBusy] = useState(false);
  useEffect(() => { setExtraCommand(null); setCancelOpen(false); }, [selected]);
  const [supplyMissionId, setSupplyMissionId] = useState<string | null>(null);
  // Per-viewer convenience: hide the map column (button or the M key) to give the record the full width.
  const [mapHidden, setMapHidden] = useState(() => { try { return window.localStorage.getItem('c48:sos-map-hidden') === '1'; } catch { return false; } });
  const toggleMap = useCallback(() => setMapHidden((value) => {
    try { window.localStorage.setItem('c48:sos-map-hidden', value ? '0' : '1'); } catch { /* storage unavailable */ }
    return !value;
  }), []);
  useEffect(() => {
    if (!selected) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'm' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      toggleMap();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, toggleMap]);
  const [attachedCampaign, setAttachedCampaign] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    const id = detail?.campaign_id;
    if (!id) return;
    let live = true;
    api<{ id: string; name: string }>('response', `/campaigns/${id}`)
      .then((campaign) => { if (live) setAttachedCampaign(campaign); })
      .catch(() => { if (live) setAttachedCampaign(null); });
    return () => { live = false; };
  }, [detail?.campaign_id]);
  const refreshReasonRef = useRef<'success' | 'stale' | null>(null);
  const detailPanelRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const restored = readQueueView(currentUserId, page);
    setQueueStatus(restored.status);
    setCursor('');
    const route = sosRoute(page);
    const requestId = initialRequestId || route.id;
    setSelected(requestId);
    setActiveTab(route.tab);
    if (initialRequestId && route.id !== initialRequestId) {
      const url = new URL(window.location.href);
      url.searchParams.set('sos_id', initialRequestId);
      url.searchParams.delete('sos_tab');
      window.history.replaceState(null, '', url);
    }
    setReviewLane(restored.reviewLane);
    setOverdue(restored.overdue);
    setDetail(null);
    setUpdateMessage('');
    refreshReasonRef.current = null;
  }, [page, initialRequestId, currentUserId]);
  useEffect(() => {
    const restore = () => {
      const route = sosRoute(page);
      setSelected(route.id);
      setActiveTab(route.tab);
      setDetail(null);
      setDetailError('');
      setUpdateMessage('');
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [page]);
  useEffect(() => {
    try {
      window.sessionStorage.setItem(queueViewKey(currentUserId, page), JSON.stringify({
        status: queueStatus, reviewLane, overdue,
      } satisfies QueueView));
      const url = new URL(window.location.href);
      if (url.searchParams.has('queue_status') || url.searchParams.has('overdue')) {
        url.searchParams.set('queue_status', queueStatus);
        url.searchParams.set('overdue', String(overdue));
        window.history.replaceState(null, '', url);
      }
    } catch {
      // The queue remains usable when session storage is unavailable.
    }
  }, [currentUserId, page, queueStatus, reviewLane, overdue]);
  useEffect(() => {
    if (!selected) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setRevision((value) => value + 1);
    }, 20000);
    return () => window.clearInterval(timer);
  }, [selected]);
  const hasActiveMissions = Boolean(detail?.active_missions?.items.length);
  const assignedContact = detail?.active_missions?.items.find(m => ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(m.status));
  const hasPendingAi = [detail?.ai_advisory?.status, detail?.ai_priority_advisory?.status]
    .some((status) => status === 'QUEUED' || status === 'PROCESSING');
  // A completed rescue closes on the server right after the team's commit; keep the open detail in step until it does.
  const awaitingAutoClose = Boolean(detail && (detail.status === 'RESOLVING' || (['TRIAGED', 'DISPATCHED', 'IN_PROGRESS'].includes(detail.status)
    && detail.mission_history?.items.some((mission) => mission.status === 'COMPLETED' && mission.work_cycle === detail.work_cycle))));
  useEffect(() => {
    if (!selected) return;
    const refreshActiveMissionDetail = () => {
      if (document.visibilityState === 'visible') setDetailRevision((value) => value + 1);
    };
    const timer = hasActiveMissions || hasPendingAi || awaitingAutoClose ? window.setInterval(refreshActiveMissionDetail, 5000) : null;
    window.addEventListener('focus', refreshActiveMissionDetail);
    document.addEventListener('visibilitychange', refreshActiveMissionDetail);
    return () => {
      if (timer !== null) window.clearInterval(timer);
      window.removeEventListener('focus', refreshActiveMissionDetail);
      document.removeEventListener('visibilitychange', refreshActiveMissionDetail);
    };
  }, [selected, hasActiveMissions, hasPendingAi, awaitingAutoClose]);
  useEffect(() => {
    // The server closed this SOS while the close-out form was open: close the form and say why.
    if (!closeoutOpen || !detail || !['RESOLVING', 'RESOLVED', 'CLOSED'].includes(detail.status)) return;
    setCloseoutOpen(false);
    toast.warning('Hệ thống vừa tự động kết thúc xử lý SOS này nên form đã đóng. Hồ sơ đã được cập nhật theo trạng thái mới.');
  }, [closeoutOpen, detail?.status]);
  const latestCompletedMissionId = detail?.id === selected && ['TRIAGED', 'DISPATCHED', 'IN_PROGRESS'].includes(detail.status)
    ? detail.mission_history?.items.find((mission) => mission.status === 'COMPLETED' && mission.work_cycle === detail.work_cycle)?.id
    : undefined;
  useEffect(() => {
    setShowAdditionalDispatch(false);
    setDeliveryPriority('');
  }, [selected, detail?.work_cycle, latestCompletedMissionId]);
  useEffect(() => {
    if (!selected || !latestCompletedMissionId) return;
    let live = true;
    api<{ work_cycle: number }>('response', `/missions/${latestCompletedMissionId}`)
      .then((mission) => {
        if (live) setCompletedMissionCycle({ requestId: selected, missionId: latestCompletedMissionId,
          cycle: mission.work_cycle, error: false });
      })
      .catch(() => {
        if (live) setCompletedMissionCycle({ requestId: selected, missionId: latestCompletedMissionId,
          cycle: null, error: true });
      });
    return () => { live = false; };
  }, [selected, latestCompletedMissionId]);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
    if (queueStatus && queueStatus !== 'ALL') params.set(attention ? 'attention' : 'status', queueStatus);
    if (page === 'queue' && !queueStatus) params.set('open_only', 'true');
    if (cursor) params.set('cursor', cursor);
    if (!attention && reviewLane) params.set('review_lane', reviewLane);
    if (overdue) params.set('overdue', 'true');
    if (needFilter) params.set('need', needFilter);
    if (unassignedOnly && canSeeUnassigned) params.set('unassigned', 'true');
    if (campaignId) params.set('campaign_id', campaignId);
    if (campaignMatchState && canSeeUnassigned) params.set('campaign_match_state', campaignMatchState);
    let pending = false;
    async function refreshQueue() {
      if (pending) return;
      pending = true;
      try {
        const value = queueSearchTerm
          ? await api<Queue>('response', '/requests/search', {
            method: 'POST',
            body: { ...Object.fromEntries(params.entries()), q: queueSearchTerm },
          })
          : await api<Queue>('response', `/requests?${params}`);
        if (!live) return;
        setError('');
        setQueue({ ...value, items: groupQueuePage(value.items.filter((item) => !claimBlockedBy(item, currentUserId))) });
      } catch (cause) {
        if (live) setError(cause instanceof Error ? cause.message : 'Không thể tải hàng đợi.');
      } finally {
        pending = false;
        if (live) setLoading(false);
      }
    }
    void refreshQueue();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshQueue();
    }, 3000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [page, queueStatus, attention, cursor, revision, reviewLane, overdue, needFilter, unassignedOnly, canSeeUnassigned, campaignId, campaignMatchState, currentUserId, queueSearchTerm]);
  useEffect(() => {
    if (!selected) return;
    let live = true;
    setDetailError('');
    setCandidateError('');
    api<Detail>('response', `/requests/${selected}`)
      .then((value) => {
        if (live) {
          setDetail(value);
          if (refreshReasonRef.current) {
            const reason = refreshReasonRef.current;
            refreshReasonRef.current = null;
            if (reason === 'success' && value.status === 'TRIAGED') {
              setActiveTab('dispatch');
              const url = new URL(window.location.href);
              url.searchParams.set('sos_tab', 'dispatch');
              window.history.replaceState(null, '', url);
            }
            // Keep the work queue searchable after a transition; narrowing to the just-saved
            // status hides the next SOS and makes an exact-code search appear to fail.
            setQueueStatus('');
            setCursor('');
            setUpdateMessage(reason === 'success'
                ? 'Đã cập nhật.'
                : 'Đã tải lại hồ sơ.');
          }
        }
      })
      .catch((cause) => {
        if (live) {
          refreshReasonRef.current = null;
          setUpdateMessage('');
          setDetail(null);
          if (cause instanceof ApiError && (cause.status === 403 || cause.status === 404)) {
            setDetailError('Hồ sơ này không còn trong phạm vi được phép xem. Quay về Danh sách SOS để chọn hồ sơ khác.');
          } else {
            setDetailError(cause instanceof Error ? cause.message : 'Không thể tải lại hồ sơ.');
          }
        }
      });
    return () => {
      live = false;
    };
  }, [selected, revision, detailRevision]);
  useEffect(() => { setCandidates(null); }, [selected]);
  useEffect(() => {
    if (!selected || !detail || detail.status !== 'TRIAGED') return;
    let live = true;
    setCandidateLoading(true);
    setCandidateError('');
    const deliveryQuery = detail.supply_pending && deliveryPriority ? '?delivery_priority=' + deliveryPriority : '';
    api<Candidates>('response', `/requests/${selected}/team-candidates${deliveryQuery}`)
      .then((value) => {
        if (live) setCandidates(value);
      })
      .catch((cause) => {
        if (live)
          setCandidateError(cause instanceof Error ? cause.message : 'Không thể tải đội phù hợp.');
      }).finally(() => { if (live) setCandidateLoading(false); });
    return () => {
      live = false;
    };
  }, [selected, detail, detailRevision, revision, deliveryPriority]);
  useEffect(() => {
    setDuplicateOffset('');
    if (!selected || detail?.status !== 'VERIFYING') {
      setDuplicates([]);
      setDuplicateError('');
      return;
    }
    let live = true;
    setDuplicateError('');
    api<{ items: DuplicateCandidate[] }>('response', `/requests/${selected}/duplicate-candidates`)
      .then((value) => {
        if (live) setDuplicates(value.items);
      })
      .catch((cause) => {
        if (live)
          setDuplicateError(
            cause instanceof Error ? cause.message : 'Không thể kiểm tra yêu cầu có thể trùng.'
          );
      });
    return () => {
      live = false;
    };
  }, [selected, detail?.status, revision, setDuplicateOffset]);
  const done = useCallback(() => {
    refreshReasonRef.current = 'success';
    setUpdateMessage('Đã lưu thay đổi. Đang tải trạng thái mới từ máy chủ…');
    setRevision((value) => value + 1);
  }, []);
  const referralDone = useCallback(() => {
    if (!detail || referralPending.current) return;
    referralPending.current = true;
    setReferralBusy(true);
    const requestId = detail.id;
    void (async () => {
      setUpdateMessage('Đã ghi nhận chuyển cơ quan chức năng. Đang kiểm tra điều kiện đóng SOS…');
      try {
        let current = await api<Detail>('response', `/requests/${requestId}`);
        if (!['TRIAGED', 'DISPATCHED', 'IN_PROGRESS'].includes(current.status)) {
          setUpdateMessage('Đã ghi nhận chuyển cơ quan. SOS cần được xác minh và đặt ưu tiên trước khi kết thúc.');
          return;
        }
        if (!current.current_referral) {
          setUpdateMessage('Cần ghi nhận chuyển cơ quan trong đợt xử lý hiện tại trước khi kết thúc.');
          return;
        }
        const resolution = await api<{ operation_id: string }>('response', `/requests/${requestId}/resolve`, {
          method: 'POST', idempotencyKey: newCommandKey(),
          body: { expected_version: current.version, outcome_basis: 'NO_ACTION_REQUIRED', referral_event_id: current.current_referral.id,
            resolution_reason: 'Đã chuyển thông tin cho cơ quan chức năng tiếp nhận; Reliva không tiếp tục điều đội hoặc cấp phát cho yêu cầu này.' },
        });
        for (let attempt = 0; attempt < 6; attempt++) {
          const operation = await api<{ state: string }>('response', `/operations/${resolution.operation_id}`);
          if (operation.state === 'ABORTED') throw new Error('Thao tác kết thúc đã bị hủy. Hãy kiểm tra lịch sử SOS.');
          if (operation.state === 'COMPLETED') break;
          if (attempt === 5) {
            setUpdateMessage('Đã ghi nhận chuyển cơ quan. Thao tác kết thúc đang chờ; xem trạng thái trong hồ sơ trước khi đóng.');
            return;
          }
          await new Promise((resolve) => window.setTimeout(resolve, 2000));
        }
        current = await api<Detail>('response', `/requests/${requestId}`);
        if (current.status !== 'RESOLVED') throw new Error('SOS chưa ở trạng thái đã xử lý. Hãy kiểm tra lịch sử trước khi đóng.');
        await api('response', `/requests/${requestId}/close`, {
          method: 'POST', idempotencyKey: newCommandKey(), body: { expected_version: current.version },
        });
        setUpdateMessage('Đã ghi nhận chuyển cơ quan chức năng và đóng SOS.');
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : 'Không thể tự đóng SOS.';
        setUpdateMessage(`Đã ghi nhận chuyển cơ quan. Chưa thể đóng SOS: ${reason} Kiểm tra điều kiện kết thúc trong hồ sơ.`);
      } finally {
        referralPending.current = false;
        setReferralBusy(false);
        setRevision((value) => value + 1);
      }
    })();
  }, [detail]);
  const runClaim = useCallback(async (action: 'claim' | 'release') => {
    if (!detail) return;
    setClaimBusy(true);
    setClaimError('');
    try {
      await api('response', `/requests/${detail.id}/${action}`, {
        method: 'POST',
        idempotencyKey: crypto.randomUUID(),
      });
    } catch (cause) {
      setClaimError(cause instanceof Error ? cause.message : 'Không thể cập nhật trạng thái nhận xử lý.');
    } finally {
      setClaimBusy(false);
      setDetailRevision((value) => value + 1);
    }
  }, [detail]);
  const refreshAfterConflict = useCallback(() => {
    refreshReasonRef.current = 'stale';
    setUpdateMessage('Đang tải lại hồ sơ để kiểm tra trạng thái.');
    setRevision((value) => value + 1);
  }, []);
  function command(spec: CommandSpec, onSuccess = done) {
    return (
      <SosCommandPopup
        key={spec.path + spec.title + detail?.version}
        spec={spec}
        onSuccess={onSuccess}
        onStale={refreshAfterConflict}
      />
    );
  }
  function teamOfferSpec(candidate: Candidate): CommandSpec {
    return {
      title: 'Giao nhiệm vụ',
      heading: `Giao nhiệm vụ cho ${candidate.team.name}`,
      hideTitle: true,
      service: 'response',
      path: `/requests/${detail!.id}/missions`,
      version: detail!.version,
      staleCodes: dispatchRefreshCodes,
      ...(!candidate.suggested ? {
        fields: [{ name: 'override_reason', label: candidate.needs_rest ? 'Lý do chọn đội (đội đã làm ít nhất 16 giờ trong 24 giờ qua)' : 'Lý do chọn đội', type: 'textarea', required: true, maxLength: 2000 }],
      } : {}),
      build: (values) => ({
        team_id: candidate.team.id,
        ...(!candidate.suggested ? { override_reason: values.override_reason } : {}),
      }),
    };
  }
  function offerTeam(candidate: Candidate) {
    if (!detail) return null;
    if (!candidate.suggested) return <button type="button" className="button secondary small" aria-expanded={directTeamId === candidate.team.id}
      onClick={() => setDirectTeamId(current => current === candidate.team.id ? '' : candidate.team.id)}>Giao nhiệm vụ</button>;
    return command(teamOfferSpec(candidate));
  }
  function assignTeam(candidate: Candidate) {
    if (!routePick) return offerTeam(candidate);
    return <button type="button" className="button secondary small" disabled={routePick.busy}
      aria-pressed={routePick.teamId === candidate.team.id} onClick={() => routePick.pick(candidate.team.id)}>
      {routePick.busy && routePick.teamId === candidate.team.id ? 'Đang gửi…' : routePick.groupIds ? 'Tính tuyến và giao' : 'Giao nhiệm vụ'}
    </button>;
  }
  function extraAction(spec: CommandSpec, onSuccess = done) {
    return <button type="button" role="menuitem" onClick={() => {
      if (spec.fields?.length || spec.uploadPath) setExtraCommand({ spec, onSuccess });
      else void runExtraAction(spec, onSuccess);
    }}>{spec.title}</button>;
  }
  async function runExtraAction(spec: CommandSpec, onSuccess: () => void) {
    if (extraActionPending.current) return;
    extraActionPending.current = true;
    setExtraActionBusy(true);
    try {
      if (spec.warning && !(await confirmAction(spec.warning, spec.confirmOptions))) return;
      const body = spec.build ? await spec.build({}, []) : {};
      if (spec.version !== undefined) body.expected_version = spec.version;
      await sendRetryableCommand(`sos-extra:${spec.path}`, spec.service, spec.path, body, spec.method);
      toast.success(spec.successMessage ?? `Đã hoàn tất: ${spec.title}.`);
      onSuccess();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Thao tác chưa được xác nhận.');
      if (cause instanceof ApiError && ['VERSION_CONFLICT', 'STATE_TRANSITION_INVALID'].includes(cause.code)) refreshAfterConflict();
    } finally {
      extraActionPending.current = false;
      setExtraActionBusy(false);
    }
  }
  function secondaryCommand(spec: CommandSpec, tone?: 'danger', onSuccess = done) {
    return (
      <div className={`secondary-command${tone ? ` secondary-command--${tone}` : ''}`}>
        {command({ ...spec, tone: tone === 'danger' ? 'danger' : spec.tone ?? 'secondary' }, onSuccess)}
      </div>
    );
  }
  /** The one AI advice card: same layout for every SOS status and advisory state. */
  function aiAdviceCard() {
    if (!detail) return null;
    const ai = detail.ai_priority_advisory;
    const relief = needKind(detail) === 'RELIEF';
    const extracted = detail.ai_advisory?.extracted_json;
    const status = ai?.status ?? detail.ai_advisory?.status;
    const rejected = status === 'COMPLETED' && ai?.review_status === 'REJECTED';
    const done = ai?.status === 'COMPLETED' && !rejected;
    const pending = status === 'QUEUED' || status === 'PROCESSING';
    const weather = done ? weatherImpactText(extracted?.weather_impact) : null;
    const emptyMessage = pending ? 'AI đang đánh giá, kết quả tự cập nhật sau ít phút.'
      : status === 'FAILED' || status === 'SKIPPED'
        ? `${advisoryFailureLabels[detail.ai_advisory?.error_code ?? ''] ?? 'Chưa có kết quả AI dùng được.'} Hãy xác minh thủ công.`
        : 'Chưa có đánh giá AI dùng được cho SOS này. Hãy xác minh thủ công.';
    return (
      <section className="sos-decision__ai" data-state={done ? 'done' : pending ? 'pending' : 'none'} aria-label="Đánh giá của AI">
        <div className="sos-decision__ai-head">
          <span className="sos-decision__ai-title"><span aria-hidden="true">✦</span> {done && ai.suggested_priority ? 'Gợi ý của AI' : 'Đánh giá của AI'}</span>
          {done && ai.suggested_priority && <PriorityBadge priority={ai.suggested_priority} />}
          {done && ai.source === 'DEMO_FIXTURE' && <span className="sos-decision__ai-tag">Dữ liệu mẫu</span>}
          {done && extracted?.ai_source === 'FALLBACK' && <span className="sos-decision__ai-tag">Mô hình dự phòng</span>}
          <span className="sos-decision__ai-status">{done ? 'Đã đánh giá' : rejected ? 'Đã loại kết quả AI' : (advisoryStatusLabels[status ?? ''] ?? 'Chưa có đánh giá')}</span>
        </div>
        {done ? <>
          {extracted?.summary && <p className="sos-decision__ai-summary">{extracted.summary}</p>}
          {!relief && ai.reasons.length > 0 && <p className="sos-decision__ai-summary muted">Căn cứ: {ai.reasons.join(' · ')}</p>}
          {weather && <p className="sos-decision__ai-weather">
            <span aria-hidden="true">🌧</span><span><strong>Thời tiết:</strong> {weather}</span>
          </p>}
          {extracted?.source && <small className="sos-decision__ai-source">Nguồn tham khảo: {extracted.source}</small>}
          {extracted?.ai_source === 'FALLBACK' && <p className="sos-decision__ai-summary muted">
            Kết quả từ mô hình dự phòng chạy nội bộ do mô hình chính không phản hồi. Mô hình nhỏ nên độ chính xác thấp hơn; hãy đối chiếu kỹ với lời kể trước khi quyết định.
          </p>}
          {aiNeedsMismatch && <p className="sos-alert sos-alert--warning" role="status">AI ghi nhận nhu cầu cứu hộ khác với hồ sơ. Hãy đối chiếu thông tin người báo trước khi quyết định.</p>}
          {aiCountMismatches.length > 0 && <div className="sos-alert sos-alert--warning" role="status">
            <strong>Cần đối chiếu số người:</strong>
            {aiCountMismatches.map(key => <p key={key}>{advisoryFactLabels[key]} — hồ sơ: {detail.subject[key] ?? 'Chưa rõ'}; AI: {String(aiFacts?.[key])}.</p>)}
          </div>}
          <p className="sos-decision__ai-summary muted"><small>AI chỉ hỗ trợ trích dữ kiện. Điều phối viên xác minh, quyết định mức ưu tiên và giao đội.</small></p>
        </> : <p className="sos-decision__ai-summary muted">{emptyMessage}</p>}
        {!['RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(detail.status) && aiResubmitAction(status)}
        {relief && !!detail.relief_priority_reasons?.length && (
          <div className="sos-decision__relief-reasons">
            {detail.relief_priority_reasons.map((reason, index) => <p key={index}>{reason}</p>)}
          </div>
        )}
      </section>
    );
  }
  function aiResubmitAction(status: string | undefined) {
    const action = aiResubmitControl(status);
    return action && <div className="sos-ai-resubmit-row">{action}</div>;
  }
  function aiResubmitControl(status: string | undefined) {
    if (!detail) return null;
    if (status === 'COMPLETED' || status === 'QUEUED' || status === 'PROCESSING') return null;
    const title = status === 'SKIPPED' || status === 'STALE' || !detail.ai_advisory
      ? 'Yêu cầu AI đánh giá' : 'Gửi lại cho AI đánh giá';
    if (status === 'FAILED' && detail.ai_advisory && !detail.ai_advisory.review_status) {
      return command({
        title, hideTitle: true, service: 'response', tone: 'secondary',
        path: `/requests/${detail.id}/ai-advisories/${detail.ai_advisory.id}/retry`,
        version: detail.version,
      });
    }
    if (!detail.ai_advisory || status === 'STALE' || status === 'SKIPPED') {
      return command({
        title, hideTitle: true, service: 'response', tone: 'secondary',
        path: `/requests/${detail.id}/ai-advisories`,
        version: detail.version,
      });
    }
    const reason = status === 'QUEUED' || status === 'PROCESSING'
      ? 'AI đang đánh giá; kết quả tự cập nhật.'
      : 'AI đã đánh giá thông tin hiện tại. Gửi lại được khi thông tin SOS thay đổi hoặc lượt đánh giá bị lỗi.';
    return <div className="sos-ai-resubmit sos-ai-resubmit--idle">
      <button type="button" className="button secondary small" disabled title={reason} aria-describedby={`sos-ai-resubmit-reason-${detail.id}`}>{title}</button>
      <small id={`sos-ai-resubmit-reason-${detail.id}`}>{reason}</small>
    </div>;
  }
  const storedFacts = detail?.ai_advisory?.extracted_json?.facts;
  const aiFacts = Array.isArray(storedFacts) ? undefined : storedFacts;
  const hasReadyEvidence = Boolean(detail?.evidence?.items.some((item) => item.state === 'READY'));
  const aiCountMismatches = detail
    ? (['people_affected', 'children_count', 'elderly_count'] as const).filter(key =>
      countNeedsReview(detail.subject[key], aiFacts?.[key]))
    : [];
  const aiNeedsMismatch = Boolean(detail && typeof aiFacts?.needs_rescue === 'boolean' &&
    aiFacts.needs_rescue !== detail.needs_rescue);
  const reviewedSupplementIds = new Set(
    detail?.timeline.items.filter((event) => event.event_type === 'SUPPLEMENT_REVIEW')
      .map((event) => event.payload?.reviewed_event_id).filter((id): id is string => typeof id === 'string') ?? []
  );
  const previousApprovedSituation = detail?.timeline.items.flatMap(event => {
    const facts = event.payload?.approved_facts;
    const description = facts && typeof facts === 'object' ? (facts as Record<string, unknown>).description : undefined;
    return typeof description === 'string' && description.trim() && description !== detail.description
      ? [{ description, approvedAt: event.occurred_at }] : [];
  })[0];
  const pendingSupplements = detail?.timeline.items.filter((event) =>
    event.event_type === 'REPORTER_SUPPLEMENT' && event.payload?.pending_review === true && !reviewedSupplementIds.has(event.id)
  ) ?? [];
  const reporterOutcome = detail?.reporter_outcome && !['RESOLVED', 'CLOSED', 'REJECTED', 'DUPLICATE', 'CANCELLED'].includes(detail.status)
    ? detail.reporter_outcome : undefined;
  const pendingOperationId = detail?.status === 'RESOLVING'
    ? operationIdFromTimeline(detail.timeline.items)
    : undefined;
  const completionCheck = latestCompletedMissionId && completedMissionCycle?.requestId === selected &&
    completedMissionCycle.missionId === latestCompletedMissionId ? completedMissionCycle : null;
  const pendingDelivery = detail?.status === 'TRIAGED' && detail.supply_pending === true;
  const completedInCurrentCycle = pendingDelivery || Boolean(detail && completionCheck &&
    completionCheck.cycle === detail.work_cycle);
  const resolutionOptions = resolutionBasisOptions(detail?.mission_history?.items ?? [], detail?.work_cycle);
  const suggestedBasis = completedInCurrentCycle ? resolutionOptions.suggestedBasis : undefined;
  const routedMissionId = detail?.mission_history?.items.find(m => m.is_routed && m.work_cycle === detail.work_cycle &&
    !['CANCELLED', 'DECLINED'].includes(m.status))?.id;
  const supplyMission = detail?.mission_history?.items.find(mission => mission.id === supplyMissionId);
  const dispatchCandidates = routePick ? routePick.items : candidates?.items;
  const rankedCandidates = dispatchCandidates ?? [];
  const eligibleTeamIds = new Set(rankedCandidates.map(({ team }) => team.id));
  const waiting = routePick?.groupIds ? routePick.waiting : candidates?.unknown_position ?? [];
  const browseExternal = teamFilter === 'external-directory';
  const dispatchListLoading = routePick?.groupIds ? routePick.loading : candidateLoading;
  const externalDirectory = useExternalDispatchTeams(routePick?.referenceId ?? selected ?? '',
    activeTab === 'dispatch' && detail?.status === 'TRIAGED' && browseExternal &&
    (dispatchStep === 'team' || Boolean(detail.active_missions?.items.length)), includeDistant, teamSearch);
  const teamListLoading = browseExternal ? externalDirectory.loading : dispatchListLoading;
  const canReportDispatchPosition = canReportTeamPosition || Boolean(user && isSubCoordinator(user));
  const listedCandidates: Candidate[] = browseExternal
    ? externalDirectory.items.filter(team => !team.busy && !eligibleTeamIds.has(team.id)).map(team => ({
      team, distance_m: team.distance_m ?? null, position_age_s: team.position?.age_s ?? null,
      recent_missions_24h: 0, recent_missions_7d: 0, recent_history: [], in_band: false, suggested: false,
      dispatch_note: team.status !== 'ACTIVE' || team.availability !== 'AVAILABLE' ? 'Chưa sẵn sàng'
        : team.skill_eligible === false ? 'Thiếu kỹ năng'
        : !team.position || team.position.age_s > 1800 ? 'Cần báo vị trí'
        : (team.distance_m ?? Infinity) > 10_000 ? 'Ngoài phạm vi 10 km' : 'Chưa đủ điều kiện giao',
    }))
    : [...rankedCandidates, ...waiting]
      .filter(({ team }) => teamFilter === 'all' || team.reporting_mode === teamFilter)
      .filter(({ team }) => [team.name, (team.vehicle_plates?.join(', ') || team.vehicle_plate), team.external_contact_note, team.contact_phone].some(
        value => value?.toLocaleLowerCase('vi-VN').includes(teamSearch.trim().toLocaleLowerCase('vi-VN')),
      ));
  useEffect(() => {
    if (candidateOffset && dispatchCandidates && !browseExternal && Number(candidateOffset) >= listedCandidates.length)
      setCandidateOffset('');
  }, [candidateOffset, dispatchCandidates, listedCandidates.length, browseExternal, setCandidateOffset]);
  const hadDecline = rankedCandidates.some(candidate => candidate.declined_for_request) ||
    detail?.mission_history?.items.some(mission => mission.work_cycle === detail.work_cycle && mission.status === 'DECLINED');
  const hasCompletedMissionInCurrentCycle = hasCompletedMissionInCycle(
    detail?.mission_history?.items ?? [], detail?.work_cycle,
    detail?.mission_history?.has_completed_mission_in_current_cycle ?? false,
  );
  const nextTeam = detail && detail.status === 'TRIAGED' && !detail.active_missions?.items.length &&
    !hasCompletedMissionInCurrentCycle && !pendingSupplements.length && hadDecline
    ? rankedCandidates.find(candidate => candidate.suggested)
    : undefined;
  const unreviewedFailures = detail?.mission_history?.items.filter(m => m.status === 'FAILED' &&
    m.work_cycle === detail.work_cycle && !hasCurrentFailureReview(m, detail.timeline.items)) ?? [];
  const showTeamCandidates = pendingDelivery ? showAdditionalDispatch : !latestCompletedMissionId ||
    (completionCheck && !completionCheck.error && (!completedInCurrentCycle || showAdditionalDispatch));
  function openRequest(id: string) {
    if (selected === id) { if (detailError) setDetailRevision(value => value + 1); return; }
    const url = new URL(window.location.href);
    url.searchParams.set('sos_id', id);
    url.searchParams.delete('sos_tab');
    window.history.pushState(null, '', url);
    setSelected(id);
    setActiveTab('overview');
    setDetail(null);
    setDetailError('');
    setUpdateMessage('');
  }
  function submitQueueSearch(event: React.FormEvent) {
    event.preventDefault();
    const nextTerm = queueSearch.trim();
    setCursor('');
    setSelected(null);
    setDetail(null);
    if (nextTerm === queueSearchTerm) setRevision((value) => value + 1);
    else setQueueSearchTerm(nextTerm);
  }
  const returnToList = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete('sos_id');
    url.searchParams.delete('sos_tab');
    window.history.replaceState(null, '', url);
    setSelected(null);
    setDetail(null);
    setDetailError('');
    setUpdateMessage('');
    onRequestClosed?.();
  }, [onRequestClosed]);
  useEffect(() => { if (activeTab === 'dispatch') setMapHidden(true); }, [activeTab]);
  function changeTab(tab: SosTab) {
    setActiveTab(tab);
    const url = new URL(window.location.href);
    if (tab === 'overview') url.searchParams.delete('sos_tab');
    else url.searchParams.set('sos_tab', tab);
    window.history.replaceState(null, '', url);
    requestAnimationFrame(() => document.getElementById('sos-detail-content')?.scrollIntoView({ block: 'start' }));
  }
  const startVerification = detail?.status === 'SUBMITTED' ? secondaryCommand({
    title: 'Bắt đầu xác minh',
    hideTitle: true,
    service: 'response',
    path: `/requests/${detail.id}/start-verification`,
    version: detail.version,
  }) : null;
  const verificationOnly: CommandSpec | null = detail?.status === 'VERIFYING' ? {
    title: 'Chỉ xác minh SOS',
    service: 'response',
    path: `/requests/${detail.id}/verify`,
    uploadPath: `/requests/${detail.id}/staff-evidence`,
    version: detail.version,
    fields: [{
      name: 'reason',
      label: hasReadyEvidence ? 'Nội dung đã đối chiếu (vị trí, thông tin, tệp minh chứng)' : 'Nội dung đã đối chiếu (vị trí, thông tin)',
      type: 'textarea',
      required: true,
      maxLength: 1000,
      initialValue: 'Đã xác nhận vị trí, tình trạng và số người cần hỗ trợ.',
    }, {
      name: 'need',
      label: 'Loại hỗ trợ',
      type: 'select',
      required: true,
      options: SOS_NEED_OPTIONS,
      initialValue: sosNeed(detail.needs_rescue, detail.needs_relief_supplies),
    }],
    build: (values, uploadedIds) => ({
      basis: 'EVIDENCE_REVIEWED',
      reason: values.reason,
      ...(values.need && values.need !== sosNeed(detail.needs_rescue, detail.needs_relief_supplies) ? { need: values.need } : {}),
      source_refs: {
        evidence_ids: [...(detail.evidence?.items ?? []).filter((item) => item.state === 'READY').map((item) => item.id), ...uploadedIds],
      },
    }),
  } : null;
  return (
    <div className="coordinator-layout coordinator-sos-layout">
      <section className="card">
        <form className="filter-bar queue-filter-bar queue-filter-bar--row" onSubmit={submitQueueSearch} role="search" aria-label={`Tìm và lọc ${title[page] || title.queue}`}>
          <span className="filter-search">
            <span className="filter-search__icon" aria-hidden="true">⌕</span>
            <input id="coordinator-sos-search" type="search" value={queueSearch} maxLength={32} autoComplete="off"
              aria-label="Tìm SOS theo mã SOS hoặc số điện thoại" placeholder="Mã SOS hoặc số điện thoại"
              onChange={(event) => setQueueSearch(event.target.value)} />
            <button type="submit" disabled={loading}>Tìm</button>
          </span>
          <span className="filter-bar__select" data-static-label>
            <Dropdown value={queueStatus} aria-label="Trạng thái yêu cầu" onChange={(event) => {
              setQueueStatus(event.target.value);
              if (event.target.value === 'ALL') setReviewLane('ALL');
              setCursor('');
            }}>
              {attention && !statusOptions.some(([value]) => value === queueStatus) && (
                <option value={queueStatus} hidden>{attentionFilters.find(([value]) => value === queueStatus)?.[1]}</option>
              )}
              {statusOptions.map(([status, name]) => <option key={status} value={status}>{name}</option>)}
            </Dropdown>
          </span>
          {!attention && <span className="filter-bar__select" data-static-label>
            <Dropdown value={reviewLane} aria-label="Nhóm rà soát" onChange={(event) => { setReviewLane(event.target.value); setCursor(''); }}>
              {[
                ['NORMAL', 'SOS thông thường'],
                ['RATE_LIMITED_REVIEW', 'Báo lặp cần rà soát'],
                ['PROXY_QUOTA_REVIEW', 'Báo hộ cần rà soát'],
                ['ALL', 'Tất cả nhóm rà soát'],
              ].map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </Dropdown>
          </span>}
          <span className="filter-bar__select" data-static-label>
            <Dropdown value={needFilter} aria-label="Nhu cầu hỗ trợ" onChange={(event) => { setNeedFilter(event.target.value as typeof needFilter); setCursor(''); }}>
              <option value="">Mọi nhu cầu</option>
              {(['RESCUE', 'RELIEF', 'BOTH'] as const).map((kind) => <option key={kind} value={kind}>{NEED_LABEL[kind]}</option>)}
            </Dropdown>
          </span>
          <button type="button" className="filter-chip" aria-pressed={overdue} title="Chỉ hiện SOS đã quá thời hạn xử lý"
            onClick={() => { setOverdue(!overdue); setCursor(''); }}>Quá hạn</button>
          {canSeeUnassigned && <button type="button" className="filter-chip" aria-pressed={unassignedOnly}
            title="SOS chưa gắn chiến dịch" onClick={() => { setUnassignedOnly(!unassignedOnly); setCursor(''); setSelected(null); }}>Chưa có chiến dịch</button>}
          {(queueSearchTerm || queueStatus !== defaultView.status || reviewLane !== defaultView.reviewLane || overdue || needFilter || unassignedOnly) && <button type="button" className="filter-bar__clear" disabled={loading}
            onClick={() => {
              setQueueSearch(''); setQueueSearchTerm(''); setQueueStatus(defaultView.status); setReviewLane(defaultView.reviewLane); setOverdue(false); setNeedFilter(''); setUnassignedOnly(false);
              setCursor(''); setSelected(null); setDetail(null);
            }}>Xóa bộ lọc</button>}
          <span className="filter-bar__summary" role="status">{queue ? <><strong>{queue.items.length}</strong> SOS trên trang</> : 'Đang tải…'}</span>
          <button type="button" className="icon-button" title="Làm mới danh sách SOS" aria-label="Làm mới danh sách SOS" disabled={loading}
            onClick={() => setRevision((value) => value + 1)}><span aria-hidden="true">↻</span></button>
        </form>
        {loading && <p role="status">Đang cập nhật danh sách…</p>}
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        {queue && (
          <>
            {queue.items.length === 0 && (
              <div className="empty">{queueSearchTerm
                ? 'Không tìm thấy SOS phù hợp với mã hoặc số điện thoại đã nhập.'
                : 'Không có SOS nào khả dụng trên trang này. Những SOS đang do điều phối viên khác tiếp nhận đã được ẩn.'}</div>
            )}
            {queue.items.length > 0 && <div className="sos-table-scroll" role="region" aria-label="Bảng danh sách SOS" tabIndex={0}>
              <ResponsiveTable compact={[0, 5]} className="sos-table">
                <thead><tr><th scope="col">Mã SOS</th><th scope="col">Tín hiệu cần chú ý</th><th scope="col">Loại sự cố</th><th scope="col">Nhu cầu</th><th scope="col">Số người</th><th scope="col">Ưu tiên</th><th scope="col">Trạng thái</th><th scope="col">Tiếp nhận</th></tr></thead>
                <tbody>{queue.items.map((item) => <tr key={item.id} data-sos-group={item.groupPosition} className={selected === item.id ? 'is-selected' : ''}
                  onClick={() => openRequest(item.id)}>
                  <td><button type="button" className="sos-table-open" onClick={(event) => { event.stopPropagation(); openRequest(item.id); }}
                    aria-label={`Mở hồ sơ SOS ${item.tracking_code}`}>{item.tracking_code}</button></td>
                  <td><div className="sos-table-signals">
                    {showDanger(item) && <span className="queue-danger-chip">Nguy hiểm tính mạng</span>}
                    {item.review_lane === 'RATE_LIMITED_REVIEW' && <span className="chip chip--review">Báo lặp cần rà soát</span>}
                    {item.review_lane === 'PROXY_QUOTA_REVIEW' && <span className="chip chip--review">Báo hộ cần rà soát</span>}
                    {item.tracking_code.startsWith('C48HM') && <span className="chip">Mô phỏng</span>}
                    {item.campaign_match_state === 'CONFLICT' && <span className="chip chip--review">Trùng nhiều vùng chiến dịch</span>}
                    {item.campaign_match_state === 'UNMATCHED' && <span className="chip chip--outside">Ngoài mọi vùng chiến dịch</span>}
                    {item.campaign_match_state === 'AUTO_ATTACHED' && <span className="chip chip--quiet">Tự động gắn theo vị trí</span>}
                    {item.handled_by_name && claimActive(item) && !TERMINAL_SOS_STATUSES.includes(item.status) && <span className="chip chip--handler">Đang do {item.handled_by_name} xử lý</span>}
                    {item.reporter_outcome && <span className="chip chip--review" data-outcome={item.reporter_outcome.event_type}>
                      {item.reporter_outcome.event_type === 'REPORTER_SAFE' ? 'Người báo: đã an toàn' : 'Người báo: đã gửi nhầm'}
                    </span>}
                    {['SUBMITTED', 'VERIFYING'].includes(item.status) && item.fast_track && <>
                      {item.fast_track.suggestion_confidence === 'LOW'
                        ? <span className="chip chip--review">Chưa đủ dữ kiện chọn P</span>
                        : <span className="chip chip--suggest" data-priority={item.fast_track.suggested_priority}>Gợi ý {item.fast_track.suggested_priority}</span>}
                      {!item.fast_track.eligible && <span className="chip chip--review">Cần rà soát kỹ</span>}
                    </>}
                    {!['SUBMITTED', 'VERIFYING'].includes(item.status) && item.priority_advisory?.level &&
                      <span className="muted">Đánh giá: {item.priority_advisory.level ? advisoryLevelLabels[item.priority_advisory.level] : 'Chưa đủ thông tin'}</span>}
                    {!showDanger(item) && item.review_lane === 'NORMAL' && !item.fast_track && !item.priority_advisory?.level && !item.tracking_code.startsWith('C48HM') && <span className="muted">—</span>}
                  </div></td>
                  <td>{incidentCatalog.name(item.category, item.reported_incident)}</td><td><span className={`chip chip--need chip--need-${needKind(item).toLowerCase()}`}>{item.supply_pending ? 'Giao bổ sung' : NEED_LABEL[needKind(item)]}</span>
                    {item.relief_items_text && <div className="muted" title={item.relief_items_text}>
                      {[...item.relief_items_text].length > 40 ? `${[...item.relief_items_text].slice(0, 40).join('')}…` : item.relief_items_text}
                    </div>}
                  </td><td>{item.people_affected == null ? 'Chưa rõ' : item.people_affected}</td>
                  <td><PriorityBadge priority={item.priority as 'P1' | 'P2' | 'P3' | 'P4' | null | undefined} /></td>
                  <td>{item.supply_pending && item.status === 'TRIAGED' ? <span className="chip chip--review">Chờ giao bổ sung</span> : <StatusBadge status={item.status} context="sos" />}</td><td><time dateTime={item.received_at}>{timeLabel(item.received_at)}</time></td>
                </tr>)}</tbody>
              </ResponsiveTable>
            </div>}
            <ListNav page={pageIndex} hasNext={Boolean(queue.more && queue.cursor)} loading={loading} onPrev={prevPage} onNext={() => queue.cursor && setCursor(queue.cursor)} count={queue.items.length} noun="SOS" />
          </>
        )}
      </section>
      {selected && <SosDrawer key="sos-drawer" onClose={returnToList} actions={(() => {
          const rows = queue?.items ?? [];
          const index = rows.findIndex((item) => item.id === selected);
          if (index < 0) return null;
          return <div className="sos-drawer__nav">
            <button type="button" className="icon-button" disabled={index === 0} title="SOS phía trên" aria-label="SOS phía trên trong danh sách" onClick={() => openRequest(rows[index - 1]!.id)}>‹</button>
            <span>{index + 1}/{rows.length}</span>
            <button type="button" className="icon-button" disabled={index === rows.length - 1} title="SOS tiếp theo" aria-label="SOS tiếp theo trong danh sách" onClick={() => openRequest(rows[index + 1]!.id)}>›</button>
          </div>;
        })()}><div className="coordinator-detail-surface sos-detail-page"><section
        className="queue-detail-card"
        ref={detailPanelRef}
        onClickCapture={(event) => {
          if (event.target instanceof Element && event.target.closest('button.button, button.secondary-action-button')) setUpdateMessage('');
        }}
        onSubmitCapture={() => setUpdateMessage('')}
      >
        {!detail && <h2 className="sos-head__fallback">Hồ sơ yêu cầu</h2>}
        {updateMessage && (
          <p className="notice" role="status">
            {updateMessage}
          </p>
        )}
        {detailError && (
          <p className="notice error" role="alert">
            {detailError}{' '}
            <button
              type="button"
              className="button secondary"
              onClick={() => setRevision((value) => value + 1)}
            >
              Tải lại hồ sơ
            </button>
          </p>
        )}
        {!selected && (
          <div className="empty">Chọn một yêu cầu để xem thông tin được cấp quyền.</div>
        )}
        {selected && !detail && !detailError && <p role="status">Đang tải hồ sơ…</p>}
        {detail && (
          <div className={`sos-detail-split${detail.subject.location ? '' : ' sos-detail-split--nomap'}${mapHidden ? ' sos-detail-split--map-hidden' : ''}${activeTab === 'dispatch' ? ' sos-detail-split--dispatch' : ''}`}>
          <div className="sos-detail-split__main">
            <header className="sos-head" data-danger={showDanger(detail) ? 'true' : undefined}>
              <div className="sos-head__title">
                <h2>{detail.tracking_code}</h2>
                {pendingDelivery ? <span className="chip chip--review">Chờ giao bổ sung</span> : <StatusBadge status={detail.status} context="sos" />}
                {detail.priority
                  ? <PriorityBadge priority={detail.priority as 'P1' | 'P2' | 'P3' | 'P4'} />
                  : <span className="sos-head__nopriority">Chưa chọn ưu tiên</span>}
              </div>
              {completedInCurrentCycle && !detail.active_missions?.items.length && detail.needs_relief_supplies &&
                !['RESOLVING', 'RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(detail.status) && (
                  <UnmetNeedNotice requestId={detail.id} workCycle={detail.work_cycle ?? 1}
                    statedCategories={detail.supply_categories} onCloseout={() => setCloseoutOpen(true)} />
                )}
              <div className="sos-head__buttons">
              {activeTab !== (detail.status === 'VERIFIED' ? 'overview' : 'dispatch') && !['SUBMITTED', 'VERIFYING', 'RESOLVING', 'RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(detail.status) && <button type="button" className="button primary sos-head__next"
                onClick={() => { const target = ['SUBMITTED', 'VERIFYING', 'VERIFIED'].includes(detail.status) ? 'overview' : 'dispatch'; changeTab(target); window.requestAnimationFrame(() => document.getElementById('sos-detail-content')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); }}>
                {detail.status === 'VERIFIED' ? 'Chọn mức ưu tiên' : pendingDelivery ? 'Giao hàng bổ sung' : completedInCurrentCycle && !detail.active_missions?.items.length ? 'Xác nhận kết quả SOS' : 'Giao đội và theo dõi'} <span aria-hidden="true">→</span>
              </button>}
              {!['RESOLVING', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(detail.status) && <SosMoreActions key={detail.id} disabled={extraActionBusy || claimBlockedBy(detail, currentUserId)}>
              {verificationOnly && detail.fast_track && needKind(detail) !== 'RELIEF' && extraAction(verificationOnly)}
              {['SUBMITTED', 'VERIFYING'].includes(detail.status) && extraAction({
                title: 'Từ chối yêu cầu',
                successMessage: 'Đã từ chối yêu cầu.',
                service: 'response',
                path: `/requests/${detail.id}/reject`,
                version: detail.version,
                tone: 'danger',
                warning: 'Bạn có chắc muốn từ chối yêu cầu này? Lý do sẽ được lưu trong lịch sử.',
                fields: [{ name: 'reason', label: 'Lý do', type: 'textarea', required: true, maxLength: 1000 }],
              })}
              {!['RESOLVING', 'RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(detail.status) && (detail.current_referral
                ? <button type="button" role="menuitem" disabled={referralBusy} onClick={referralDone}>{referralBusy ? 'Đang hoàn tất…' : 'Hoàn tất chuyển giao'}</button>
                :
                extraAction({
                  title: 'Chuyển cơ quan chức năng',
                  hideTitle: true,
                  service: 'response',
                  path: `/requests/${detail.id}/authority-referrals`,
                  build: () => ({
                    referred_body: 'Cơ quan chức năng',
                    note: 'Điều phối viên xác nhận đã chuyển thông tin yêu cầu cho cơ quan chức năng.',
                    expected_version: detail.version,
                  }),
                  confirmOptions: { title: 'Xác nhận chuyển giao', tone: 'warning' },
                  warning: 'Cơ quan tiếp nhận cần chịu trách nhiệm xử lý toàn bộ, Reliva sẽ không tiếp tục theo dõi tín hiệu này',
                }, referralDone))}
              {['TRIAGED', 'DISPATCHED', 'IN_PROGRESS'].includes(detail.status) && <>
                  {(!routedMissionId || reporterOutcome || (completedInCurrentCycle && !detail.active_missions?.items.length)) && <button type="button" role="menuitem" onClick={() => setCloseoutOpen(true)}>Kết thúc xử lý SOS</button>}
                  <button type="button" role="menuitem" className="sos-more-actions__danger" onClick={() => setCancelOpen(true)}>Hủy yêu cầu</button>
              </>}
              {reporterOutcome && ['SUBMITTED', 'VERIFYING', 'VERIFIED'].includes(detail.status) && !detail.active_missions?.items.length &&
                <button type="button" role="menuitem" className="sos-more-actions__danger" onClick={() => setCancelOpen(true)}>Hủy yêu cầu</button>}
              {['RESOLVED', 'CLOSED'].includes(detail.status) && <>
              {detail.status === 'RESOLVED' &&
                extraAction({
                  title: 'Đóng yêu cầu',
                  successMessage: 'Đã đóng yêu cầu.',
                  hideTitle: true,
                  service: 'response',
                  path: `/requests/${detail.id}/close`,
                  version: detail.version,
                })}
              {['RESOLVED', 'CLOSED'].includes(detail.status) &&
                extraAction({
                  title: 'Mở lại yêu cầu',
                  successMessage: 'Đã mở lại yêu cầu.',
                  tone: 'secondary',
                  service: 'response',
                  path: `/requests/${detail.id}/reopen`,
                  version: detail.version,
                  fields: [
                    { name: 'reason', label: 'Lý do mở lại', type: 'textarea', required: true, maxLength: 2000 },
                  ],
                })}
              </>}
                  {detail.campaign_id && canSeeUnassigned && !['RESOLVING', 'RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(detail.status) &&
                    extraAction({
                        title: 'Gỡ khỏi chiến dịch',
                        hideTitle: true,
                        service: 'response',
                        path: `/requests/${detail.id}/detach-campaign`,
                        version: detail.version,
                        fields: [],
                        warning: 'Xác nhận gỡ yêu cầu này khỏi chiến dịch?',
                      })}
              {!['RESOLVING', 'RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(detail.status) && detail.handled_by === currentUserId && claimActive(detail) && <button type="button" role="menuitem" disabled={claimBusy} onClick={() => void runClaim('release')}>Trả về hàng đợi</button>}
              </SosMoreActions>}
              {mapHidden && detail.subject.location && <button type="button" className="sos-map-show" onClick={toggleMap} title="Hiện bản đồ (phím M)">
                <span aria-hidden="true">🗺</span> Hiện bản đồ <kbd>M</kbd></button>}
              </div>
              {/* One meta line replaces the boxed strip: category, time, campaign and who handles the SOS. */}
              <div className="sos-head__sub sos-head__meta">
                <div className="sos-head__fact"><small>Sự cố · Tiếp nhận</small><strong>{incidentCatalog.name(detail.category, detail.reported_incident)}</strong><time dateTime={detail.received_at}>{timeLabel(detail.received_at)}</time></div>
                <div className="sos-head__fact"><small>Chiến dịch</small><strong>{detail.campaign_id ? (attachedCampaign?.id === detail.campaign_id ? attachedCampaign.name : 'Chiến dịch đã gắn') : 'Chưa có chiến dịch'}</strong></div>
                {!['RESOLVING', 'RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(detail.status) && <div className="sos-head__fact" aria-label="Người xử lý hồ sơ" role="status"><small>Người xử lý</small><strong>{detail.handled_by && claimActive(detail)
                  ? detail.handled_by === currentUserId ? 'Bạn' : detail.handled_by_name || 'Điều phối viên khác'
                  : 'Chưa có'}</strong>
                  {!(detail.handled_by === currentUserId && claimActive(detail)) && !claimBlockedBy(detail, currentUserId) && <button type="button" className="button secondary small sos-head__meta-action sos-head__meta-action--claim" disabled={claimBusy}
                      title="Bạn cũng tự được ghi nhận khi xác minh, đặt ưu tiên hoặc giao đội." onClick={() => void runClaim('claim')}>Nhận xử lý</button>}
                  {claimBlockedBy(detail, currentUserId) && <em> (bạn chỉ xem)</em>}
                </div>}
              </div>
              {activeTab !== 'dispatch' && completedInCurrentCycle && !detail.active_missions?.items.length &&
                !['RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(detail.status) && (
                  <p className="notice" role="status">{completedMissionNotice(
                    detail.mission_history?.items.find((mission) => mission.id === completionCheck?.missionId)?.mission_kind,
                    detail.needs_relief_supplies,
                  )}</p>
                )}
              {activeTab !== 'dispatch' && unreviewedFailures.length > 0 && <p className="notice warning" role="status">
                Có {unreviewedFailures.length} nhiệm vụ thất bại cần rà soát trước khi kết thúc SOS. Mở tab “Điều phối”, chọn “Rà soát thất bại” trong lịch sử nhiệm vụ.
              </p>}
            </header>
            {positionTeam && <DetailSurface modal open scrollBody heading={`Báo vị trí ${positionTeam.name}`} label={`Báo vị trí đội ${positionTeam.name}`} onClose={() => setPositionTeam(null)}>
              <CoordinatorTeamPositionForm teamId={positionTeam.id} teamName={positionTeam.name} onSuccess={() => {
                setPositionTeam(null); toast.success('Đã cập nhật vị trí đội.'); setDetailRevision(value => value + 1);
                externalDirectory.reload();
              }} />
            </DetailSurface>}
            <DetailSurface modal open={Boolean(extraCommand)} label={extraCommand?.spec.title} heading={extraCommand?.spec.title} scrollBody onClose={() => setExtraCommand(null)}>
              {extraCommand && <CommandForm key={extraCommand.spec.path + detail.version} spec={{ ...extraCommand.spec, hideTitle: true }} onSuccess={() => { const finish = extraCommand.onSuccess; setExtraCommand(null); finish(); }} onStale={() => { setExtraCommand(null); refreshAfterConflict(); }} />}
            </DetailSurface>
            <DetailSurface modal open={cancelOpen} label="Hủy yêu cầu" heading="Hủy yêu cầu" className="sos-cancel-dialog" scrollBody onClose={() => setCancelOpen(false)}>
              <AsyncRequestForm key={detail.id + detail.version} requestId={detail.id} version={detail.version} kind="cancel" hideTitle onCancel={() => setCancelOpen(false)} onCompleted={() => { setCancelOpen(false); done(); }} onStale={() => { setCancelOpen(false); refreshAfterConflict(); }} />
            </DetailSurface>
            {['TRIAGED', 'DISPATCHED', 'IN_PROGRESS'].includes(detail.status) &&
                  <DetailSurface modal open={closeoutOpen} label="Kết thúc xử lý SOS" heading="Kết thúc xử lý SOS" className="sos-closeout-dialog" scrollBody onClose={() => setCloseoutOpen(false)}>
                  <div className="sos-closeout">
                  <AsyncRequestForm
                  key={`resolve-${detail.id}-${detail.version}`}
                  requestId={detail.id}
                  version={detail.version}
                  kind="resolve"
                  blockers={(detail.active_missions?.items || []).map(mission => ({
                    text: `${detail.mission_history?.items.find(row => row.id === mission.id)?.team_name || 'Đội cứu hộ'}: ${label(mission.status)} — mở nhiệm vụ để xử lý`,
                    href: `#active-mission-${mission.id}`,
                  }))}
                  hideTitle
                  suggestedBasis={suggestedBasis}
                  disabledBases={completedInCurrentCycle
                    ? resolutionOptions.disabledBases
                    : { RESCUE_COMPLETED: 'Cần có nhiệm vụ cứu hộ đã hoàn thành trong chu kỳ SOS hiện tại.' }}
                  onCompleted={() => { setCloseoutOpen(false); done(); }}
                  onStale={() => { setCloseoutOpen(false); refreshAfterConflict(); }}
                />
                  </div>
                  </DetailSurface>}
            {claimError && <p role="alert" className="notice warning">{claimError}</p>}
            <div className="sos-detail-tabs" role="tablist" aria-label="Thông tin hồ sơ SOS" onKeyDown={(event) => {
              const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
              const current = tabs.indexOf(document.activeElement as HTMLButtonElement);
              const next = event.key === 'ArrowRight' ? (current + 1) % tabs.length
                : event.key === 'ArrowLeft' ? (current - 1 + tabs.length) % tabs.length
                  : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
              if (next >= 0) { event.preventDefault(); tabs[next].focus(); tabs[next].click(); }
            }}>
              {([['overview', 'Tổng quan & xác minh'], ['dispatch', 'Điều phối'], ['history', 'Lịch sử SOS']] as const).map(([id, name]) =>
                <button key={id} id={`sos-tab-${id}`} type="button" role="tab" aria-selected={activeTab === id}
                  aria-controls="sos-detail-content" tabIndex={activeTab === id ? 0 : -1} onClick={() => changeTab(id)}>{name}</button>)}
            </div>
            <div id="sos-detail-content" role="tabpanel" aria-labelledby={`sos-tab-${activeTab}`} className="sos-detail-content" data-tab={activeTab} tabIndex={0}>
            <div className="sos-tab-group" hidden={activeTab !== 'overview'}>
            {(reporterOutcome || showDanger(detail) || detail.proxy_activity_flags.length > 0 || detail.tracking_code.startsWith('C48HM')) && (
              <div className="sos-alerts">
                {reporterOutcome && <p className="sos-alert sos-alert--warning" role="status">
                  {label(reporterOutcome.event_type)} lúc {timeLabel(reporterOutcome.occurred_at)}. Hãy kiểm tra tình hình và các nhiệm vụ trước khi kết thúc hoặc hủy SOS.
                </p>}
                {showDanger(detail) && <p className="sos-alert sos-alert--danger" role="alert">Người báo cho biết có nguy hiểm tính mạng — kiểm tra ngay.</p>}
                {detail.proxy_activity_flags.length > 0 && <p className="sos-alert sos-alert--warning">Có tín hiệu báo hộ cần rà soát (không phải kết luận gian lận).</p>}
                {detail.tracking_code.startsWith('C48HM') && <p className="sos-alert sos-alert--info">SOS mô phỏng để hiển thị bản đồ nhiệt, không phải tín hiệu cứu hộ thực tế.</p>}
              </div>
            )}
            <section className="sos-profile" id="request-full-detail" aria-labelledby="request-profile-heading">
              <div className="sos-profile__head">
                <h3 id="request-profile-heading">Thông tin hồ sơ SOS</h3>
              </div>
              <p className="sos-profile__description">{reliefDescription(detail.description).narrative || 'Chưa có mô tả tình huống.'}</p>
              {needKind(detail) === 'RELIEF' && (detail.relief_items_text || !!detail.relief_items?.length) && (
                <section className="sos-profile__relief" aria-labelledby="sos-relief-items-heading">
                  <h3 id="sos-relief-items-heading">Hàng người dân yêu cầu</h3>
                  {detail.relief_items_text && <p className="sos-profile__relief-quote">{detail.relief_items_text}</p>}
                  {!!detail.relief_items?.length && <p className="muted">Hàng nhận diện được: {[...new Set(detail.relief_items.map(item => item.name))].join(', ')}</p>}
                </section>
              )}
              {detail.priority_review_required && !['RESOLVED','CLOSED','CANCELLED','REJECTED','DUPLICATE'].includes(detail.status) &&
                <p className="notice warning" role="status">Cần rà soát lại ưu tiên: thông tin số người hoặc nhu cầu vừa được bổ sung.</p>}
              {previousApprovedSituation && <section className="tracking-situation">
                <h3 className="section-heading">Tình huống đã duyệt trước đó · {timeLabel(previousApprovedSituation.approvedAt)}</h3>
                <p>{reliefDescription(previousApprovedSituation.description).narrative}</p>
                <small>Thông tin lịch sử để đối chiếu với mô tả hiện tại. Kiểm tra các chi tiết còn hiệu lực trước khi quyết định.</small>
              </section>}
              <RequestEvidencePanel key={detail.id} items={detail.evidence?.items ?? []} />
              <dl className="sos-profile__facts">
                <div><dt>Sự cố</dt><dd>{incidentCatalog.name(detail.category, detail.reported_incident)}</dd></div>
                {detail.reported_incident && detail.category !== 'OTHER' && <div><dt>Người dân nhập</dt><dd>{detail.reported_incident}</dd></div>}
                <div><dt>Cần hỗ trợ</dt><dd>
                  {detail.subject.people_affected == null ? 'Chưa rõ số người' : `${detail.subject.people_affected} người`}
                  {detail.subject.children_count != null && detail.subject.children_count > 0 ? ` · ${detail.subject.children_count} trẻ em` : ''}
                  {detail.subject.elderly_count != null && detail.subject.elderly_count > 0 ? ` · ${detail.subject.elderly_count} người cao tuổi` : ''}
                </dd></div>
                <div><dt>Cứu hộ</dt><dd>{rescueNeedLabel(detail.needs_rescue)}</dd></div>
                {detail.split_from && <div><dt>Tách từ</dt><dd>
                  <button type="button" className="table-row-link" onClick={() => { setUpdateMessage(''); openRequest(detail.split_from!.id); }}>
                    SOS {detail.split_from.tracking_code}</button> · {requestStatusLabel(detail.split_from.status)}
                </dd></div>}
                {(detail.split_requests ?? []).map((link) => <div key={link.id}><dt>Đã tách ra</dt><dd>
                  <button type="button" className="table-row-link" onClick={() => { setUpdateMessage(''); openRequest(link.id); }}>
                    {SPLIT_NEED_LABEL[link.need]} {link.tracking_code}</button> · {requestStatusLabel(link.status)}
                </dd></div>)}
                <div><dt>Hình thức</dt><dd>{reportModeLabel(detail.report_mode)}</dd></div>
                {assignedContact && <div><dt>Đội đã nhận nhiệm vụ</dt><dd>
                  {assignedContact.team_name}
                  {assignedContact.leader_name && <> · Đội trưởng {assignedContact.leader_name}</>}
                  {assignedContact.team_contact_phone && <> · <a href={`tel:${assignedContact.team_contact_phone}`}>{assignedContact.team_contact_phone}</a></>}
                </dd></div>}
                <div><dt>Người báo</dt><dd>{detail.reporter.name || 'Chưa có tên'}{detail.reporter.contact_phone ? ` · ${detail.reporter.contact_phone}` : ' · Chưa có số liên hệ'}</dd></div>
                <div><dt>Khu vực</dt><dd><NearbyAddress coordinates={detail.subject.location?.coordinates} /></dd></div>
                {detail.report_mode === 'PROXY' && <div><dt>Báo hộ</dt><dd>{detail.subject.reporter_relationship || 'Chưa rõ quan hệ'}{detail.subject.beneficiary_contact_phone ? ` · ${detail.subject.beneficiary_contact_phone}` : ''}</dd></div>}
                {detail.subject.alternate_contact?.phone && <div><dt>Liên hệ khác</dt><dd>{[detail.subject.alternate_contact.name, detail.subject.alternate_contact.phone].filter(Boolean).join(' · ')}</dd></div>}
                {detail.campaign_id && <div><dt>Chiến dịch</dt><dd>{attachedCampaign?.id === detail.campaign_id ? attachedCampaign.name : 'Chiến dịch đã gắn'}</dd></div>}
              </dl>
              {detail.status === 'DUPLICATE' && <div className="sos-profile__duplicate">{detail.canonical ? (
                <>
                  <p>Hồ sơ gốc: {detail.canonical.tracking_code} · {requestStatusLabel(detail.canonical.status)}. Theo dõi việc xử lý tại hồ sơ gốc.</p>
                  <button type="button" className="button secondary" onClick={() => {
                    setUpdateMessage('');
                    openRequest(detail.canonical!.id);
                  }}>Mở hồ sơ gốc {detail.canonical.tracking_code}</button>
                </>
              ) : <p>Không có thông tin hồ sơ gốc trong phạm vi truy cập hiện tại.</p>}</div>}
              {detail.subject.household_reference_note && <p className="sos-profile__note"><strong>Ghi chú nhận diện nơi ở:</strong> {detail.subject.household_reference_note}</p>}
            </section>
            {!detail.fast_track && startVerification}
            </div>
            <div className="sos-tab-group" hidden={activeTab !== 'overview'}>
            {['SUBMITTED', 'VERIFYING'].includes(detail.status) && !claimBlockedBy(detail, currentUserId) &&
              <details><summary>Chỉnh loại sự cố</summary>
                <CommandForm key={detail.id + '-' + detail.version} spec={{
                  title: 'Cập nhật loại sự cố', service: 'response', path: `/requests/${detail.id}/category`,
                  version: detail.version, successMessage: 'Đã cập nhật loại sự cố.',
                  fields: [{ name: 'incident_category_code', type: 'select', label: 'Loại sự cố', required: true,
                    options: incidentCatalog.items.map(item => ({ value: item.code, label: item.display_name })),
                    initialValue: incidentCatalog.items.some(item => item.code === detail.category) ? detail.category : '' }],
                }} onSuccess={done} onStale={done} />
              </details>}
            {detail.fast_track && ['SUBMITTED', 'VERIFYING'].includes(detail.status) && (() => {
              const ft = detail.fast_track;
              const relief = needKind(detail) === 'RELIEF';
              const visibleBlockers = relief && ft.suggestion_confidence === 'LOW'
                ? ft.blockers.filter(blocker => blocker !== 'INSUFFICIENT_DATA')
                : ft.blockers;
              const rule = detail.priority_advisory;
              const rulePriority = ruleSuggestedPriority(rule?.level);
              const ai = detail.ai_priority_advisory;
              const aiDone = ai?.status === 'COMPLETED' && ai.review_status !== 'REJECTED';
              const aiStatus = ai?.status ?? detail.ai_advisory?.status;
              const urgentMedicalReview = ft.reason_codes.includes('URGENT_MEDICAL_REVIEW_REQUIRED');
              const suggestedPriority = ft.suggestion_confidence !== 'LOW' && ft.sources.length > 0 ? ft.suggested_priority : null;
              return (
              <section className="sos-decision" data-tone={ft.eligible ? 'ready' : 'review'} aria-label="Quyết định xử lý">
                <div className="sos-decision__head">
                  <div>
                    <p className="sos-decision__eyebrow">{suggestedPriority ? 'Mức ưu tiên gợi ý để xử lý' : 'Chưa đủ căn cứ gợi ý mức ưu tiên'}</p>
                    {suggestedPriority && <p className="sos-decision__priority"><PriorityBadge priority={suggestedPriority} /> <span>{priorityMeaning[suggestedPriority].split(' · ')[1]}</span></p>}
                  </div>
                  {ft.sources.length > 0 && <p className="sos-decision__basis">
                    {ft.sources.includes('AI') ? 'Tổng hợp quy tắc và AI' : 'Quy tắc nghiệp vụ'}
                  </p>}
                </div>
                {ft.reason_codes.length > 0 && (
                  <ul className="sos-decision__chips">
                    {ft.reason_codes.map((code) => <li key={code}>{advisoryReasonLabels[code] ?? 'Có yếu tố cần chú ý'}</li>)}
                  </ul>
                )}
                {!ft.eligible && visibleBlockers.length > 0 && (
                  <ul className="sos-decision__chips sos-decision__chips--warn">
                    {visibleBlockers.slice(0, 1).map((code) => <li key={code}>{fastTrackBlockerLabels[code] ?? 'Cần điều phối viên kiểm tra thêm'}</li>)}
                  </ul>
                )}
                {rulePriority && <p className="sos-decision__meta">
                  <span>Gợi ý theo quy tắc <b>{rulePriority}</b></span>
                </p>}
                {(!aiDone || !detail.ai_advisory?.extracted_json?.source) && <>
                  {rule?.reasons?.map(reason => <p key={reason}>{reason}</p>)}
                  {rule?.questions?.map(question => <p key={question}>{question}</p>)}
                  {rule?.rule_source && <small>Nguồn tham khảo: {rule.rule_source}</small>}
                </>}
                {aiAdviceCard()}
                {rulePriority && aiDone && ai.suggested_priority && ai.suggested_priority !== rulePriority && <p className="notice warning" role="status">
                  Theo từ khóa: {rulePriority}. Sau khi đối chiếu dữ kiện: {ai.suggested_priority}. Đối chiếu lời kể trước khi quyết định mức ưu tiên.
                </p>}
                <div className="sos-decision__actions" key={`${aiStatus ?? 'NONE'}:${detail.ai_advisory?.id ?? ''}`}>
                  {ft.eligible ? command({
                      title: `Xác nhận ${ft.suggested_priority} và chọn đội`,
                      service: 'response',
                      path: `/requests/${detail.id}/fast-track`,
                      version: detail.version,
                      hideTitle: true,
                      fields: urgentMedicalReview ? [{
                        name: 'note', label: 'Nội dung đã đối chiếu và căn cứ xác minh',
                        type: 'textarea', required: true, maxLength: 1000,
                      }] : undefined,
                      build: (values) => ({ confirmed: true, ...(urgentMedicalReview ? { note: values.note } : {}) }),
                    }, () => { done(); changeTab('dispatch'); }) : <VerifyPriorityAction requestId={detail.id} suggested={suggestedPriority ?? undefined}
                      need={sosNeed(detail.needs_rescue, detail.needs_relief_supplies)}
                      basis={ft.suggested_priority_basis} evidenceIds={(detail.evidence?.items ?? []).filter(item => item.state === 'READY').map(item => item.id)}
                      disabled={claimBlockedBy(detail, currentUserId)}
                      onSuccess={() => { done(); changeTab('dispatch'); }} />}
                  {startVerification}
                  {ft.eligible && secondaryCommand({
                      title: 'Chọn mức ưu tiên khác',
                      service: 'response',
                      path: `/requests/${detail.id}/fast-track`,
                      version: detail.version,
                      fields: [
                        { name: 'priority', label: 'Mức ưu tiên', type: 'select', required: true, options: priorities },
                        { name: 'note', label: 'Lý do chọn khác gợi ý', type: 'textarea', required: true, maxLength: 1000 },
                      ],
                      build: (values) => ({ confirmed: true, priority: values.priority, note: values.note }),
                    })}
                </div>
              </section>
              );
            })()}
            {!(detail.fast_track && ['SUBMITTED', 'VERIFYING'].includes(detail.status)) && aiAdviceCard()}
            </div>
            <div className="sos-tab-group" hidden={activeTab !== 'overview'}>
            {pendingSupplements.map((event) => {
              const changes = supplementChanges(event.payload);
              return (
                <section className="notice warning" key={event.id}>
                  <h3>Thông tin mới cần đối chiếu</h3>
                  <p>Người báo đã bổ sung thông tin lúc {timeLabel(event.occurred_at)}. Hãy so sánh với hồ sơ và xác minh trước khi quyết định.</p>
                  <dl className="fact-list">
                    {changes.map(change => <div key={change.field}><dt>{change.label}</dt>
                      <dd>{change.previous !== undefined && <div><strong>Trước:</strong> {change.previous}</div>}
                        <div><strong>Người báo gửi:</strong> {change.current}</div></dd></div>)}
                  </dl>
                  {(['ACCEPT', 'REJECT'] as const).map((decision) => command({
                    title: decision === 'ACCEPT' ? 'Chấp nhận thông tin bổ sung' : 'Không chấp nhận thông tin bổ sung',
                    service: 'response',
                    path: `/requests/${detail.id}/supplements/${event.id}/review`,
                    version: detail.version,
                    fields: [{ name: 'reason', label: 'Lý do quyết định', type: 'textarea', required: true, maxLength: 1000 }],
                    build: (values) => ({ decision, reason: values.reason }),
                  }))}
                </section>
              );
            })}
            </div>
            <div className="sos-tab-group" hidden={activeTab !== 'dispatch'}>
            {unreviewedFailures.length > 0 && <section className="notice warning dispatch-failure-warning" role="status">
              <strong>Còn {unreviewedFailures.length} nhiệm vụ thất bại chưa được rà soát</strong>
              <p>Bạn vẫn có thể giao đội khác để tiếp tục hỗ trợ. Trước khi kết thúc SOS, cần rà soát kết quả nhiệm vụ cũ; nếu chọn nhiệm vụ thay thế, hãy chờ nhiệm vụ đó hoàn thành.</p>
              <button type="button" className="button secondary" onClick={() => {
                const history = document.getElementById('sos-mission-history');
                const heading = history?.querySelector<HTMLElement>('.section-heading');
                heading?.focus();
                heading?.scrollIntoView({ block: 'center', behavior: 'smooth' });
              }}>Xem nhiệm vụ cần rà soát</button>
            </section>}
            {detail.needs_relief_supplies && detail.needs_rescue && ['SUBMITTED', 'VERIFYING'].includes(detail.status) && <p className="notice" role="status">SOS cần cả cứu hộ và nhu yếu phẩm. Khi xác minh, phần nhu yếu phẩm sẽ được tách thành một SOS cứu trợ riêng; SOS này chỉ còn phần cứu hộ.</p>}
            {detail.needs_relief_supplies && !detail.needs_rescue && <p className="notice" role="status">SOS chỉ cần hàng cứu trợ. Nếu giao đội, hãy chọn đội có thể nhận hàng tại kho và bàn giao cho người cần hỗ trợ; không cần thao tác cứu hộ tại hiện trường.</p>}
            {detail.status === 'RESOLVING' && (pendingOperationId ? (
              <ResolutionOperationPanel
                key={pendingOperationId}
                operationId={pendingOperationId}
                requestVersion={detail.version}
                onChanged={done}
                onStale={refreshAfterConflict}
              />
            ) : (
              <section className="notice warning">
                <h3>Thao tác kết thúc đang chờ</h3>
                <p>Chưa tìm thấy mã thao tác trong lịch sử tải về. Tải lại hồ sơ để đồng bộ trạng thái mới nhất.</p>
                <button type="button" className="button secondary" onClick={refreshAfterConflict}>Tải lại hồ sơ</button>
              </section>
            ))}
            </div>
            <fieldset className="claim-guard sos-actions-guard" disabled={claimBlockedBy(detail, currentUserId)} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <div className="action-grid sos-actions" id="request-actions" tabIndex={-1} hidden={activeTab !== 'overview' && activeTab !== 'dispatch'}>
              <div className="sos-tab-group sos-action-row" hidden={activeTab !== 'dispatch'}>
              {canSeeUnassigned && !detail.campaign_id && !['RESOLVING', 'RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(detail.status) && <div className="dispatch-campaign-bar">
                <span><span aria-hidden="true">⚑</span> SOS chưa thuộc chiến dịch nào</span>
                <AttachCampaignPopup requestId={detail.id} version={detail.version}
                  location={detail.subject.location?.coordinates} candidateIds={detail.campaign_candidate_ids}
                  onSuccess={done} onStale={refreshAfterConflict} />
              </div>}
              {detail.current_referral && (
                <p className="notice sos-referral-status" role="status">
                  Đã ghi nhận chuyển cơ quan chức năng lúc {timeLabel(detail.current_referral.occurred_at)}. Xem chi tiết trong tab Lịch sử.
                </p>
              )}
              </div>
              <div className="sos-tab-group sos-action-row" hidden={activeTab !== 'overview' || !['VERIFYING', 'VERIFIED'].includes(detail.status)}>
              {detail.status === 'VERIFYING' && (
                <>
                  {verificationOnly && !detail.fast_track && command(verificationOnly)}
                  {duplicateError && (
                    <p role="alert" className="notice error">
                      Kiểm tra yêu cầu trùng: {duplicateError}
                    </p>
                  )}
                  {duplicates.length > 0 && (
                    <section className="secondary-command">
                      <h3 className="section-heading">Kiểm tra {duplicates.length} yêu cầu có thể trùng</h3>
                      <p>
                        Hai yêu cầu ở gần nhau vẫn có thể thuộc hai hộ khác nhau. Hãy đối chiếu
                        trước khi đánh dấu trùng.
                      </p>
                      <div className="workspace-table-scroll"><ResponsiveTable compact={[0, -1]} className="workspace-table">
                        <thead><tr><th scope="col">SOS</th><th scope="col">Sự cố</th><th scope="col" className="numeric">Khoảng cách (m)</th><th scope="col">Tiếp nhận</th><th scope="col">Thao tác</th></tr></thead>
                        <tbody>{duplicates.slice(Number(duplicateOffset), Number(duplicateOffset) + LIST_PAGE_SIZE).map((candidate) => (
                          <tr key={candidate.id}>
                            <th scope="row">{candidate.tracking_code || candidate.id}</th>
                            <td>{incidentCatalog.name(candidate.category, candidate.reported_incident)}</td>
                            <td className="numeric">{Math.round(candidate.distance_m)}</td>
                            <td>{timeLabel(candidate.received_at)}</td>
                            <td><DuplicateComparison id={candidate.id} code={candidate.tracking_code || candidate.id.slice(0, 8)} />
                              {command({
                                title: 'Xác nhận đánh dấu trùng',
                                heading: `Đánh dấu SOS ${detail.tracking_code} trùng với ${candidate.tracking_code || candidate.id}?`,
                                tone: 'secondary',
                                service: 'response',
                                path: `/requests/${detail.id}/duplicate`,
                                version: detail.version,
                                fields: [{
                                  name: 'reason',
                                  label: 'Căn cứ xác nhận trùng',
                                  type: 'textarea',
                                  required: true,
                                  maxLength: 1000,
                                  initialValue: 'Cùng một sự việc: cùng loại sự cố, vị trí gần nhau và nội dung tương tự.',
                                }],
                                build: (values) => ({ canonical_request_id: candidate.id, reason: values.reason }),
                              })}
                            </td>
                          </tr>
                        ))}</tbody>
                      </ResponsiveTable></div>
                      <ListNav page={duplicatePage} count={Math.min(LIST_PAGE_SIZE, duplicates.length - Number(duplicateOffset))}
                        hasNext={Number(duplicateOffset) + LIST_PAGE_SIZE < duplicates.length} onPrev={previousDuplicates}
                        onNext={() => setDuplicateOffset(String(Number(duplicateOffset) + LIST_PAGE_SIZE))} noun="SOS" />
                    </section>
                  )}
                </>
              )}
              {detail.status === 'VERIFIED' && (detail.fast_track?.suggested_priority || detail.ai_priority_advisory?.suggested_priority) && command({
                title: `Xác nhận ${detail.fast_track?.suggested_priority ?? detail.ai_priority_advisory?.suggested_priority} và chọn đội`,
                hideTitle: true, service: 'response', path: `/requests/${detail.id}/triage`, version: detail.version,
                build: () => ({ priority: detail.fast_track?.suggested_priority ?? detail.ai_priority_advisory?.suggested_priority,
                  priority_basis: detail.fast_track?.suggested_priority_basis ?? 'COMPLETE',
                  reason: 'Điều phối viên đã xem thông tin SOS đã xác minh và xác nhận mức ưu tiên được gợi ý.' }),
              }, () => { done(); changeTab('dispatch'); })}
              {detail.status === 'VERIFIED' && (() => {
                const suggested = detail.fast_track?.suggested_priority ?? detail.ai_priority_advisory?.suggested_priority;
                const spec: CommandSpec = {
                  title: suggested ? 'Chọn mức ưu tiên khác' : 'Chọn mức ưu tiên',
                  service: 'response',
                  path: `/requests/${detail.id}/triage`,
                  version: detail.version,
                  fields: [
                    {
                      name: 'priority',
                      label: 'Mức ưu tiên',
                      type: 'select',
                      required: true,
                      initialValue: suggested ?? undefined,
                      options: [...priorities].sort((a, b) => Number(b.value === detail.fast_track?.suggested_priority) - Number(a.value === detail.fast_track?.suggested_priority))
                        .map((item) => ({ value: item.value, label: item.value === detail.fast_track?.suggested_priority ? `${item.value} (hệ thống gợi ý)` : item.label })),
                    },
                    {
                      name: 'priority_basis',
                      label: 'Mức độ đầy đủ thông tin',
                      type: 'select',
                      required: true,
                      initialValue: detail.fast_track?.suggested_priority_basis ?? 'COMPLETE',
                      options: [
                        { value: 'COMPLETE', label: 'Đủ thông tin' },
                        { value: 'INCOMPLETE_INFO', label: 'Còn thiếu thông tin' },
                      ],
                    },
                    { name: 'reason', label: 'Lý do quyết định', type: 'textarea', required: true, maxLength: 1000 },
                  ],
                };
                return suggested ? secondaryCommand(spec) : command(spec);
              })()}
              </div>
              <div className="sos-tab-group" hidden={activeTab !== 'dispatch'}>
              {detail.status !== 'TRIAGED' && !routedMissionId && !nextTeam && !detail.active_missions?.items.length && (
                <div className="empty" role="status">
                  <p>
                    {['SUBMITTED', 'VERIFYING', 'VERIFIED'].includes(detail.status)
                      ? 'Cần nhận xử lý, xác minh và chọn mức ưu tiên ở tab “Tổng quan & xác minh” trước khi phân công đội cứu hộ.'
                      : 'SOS hiện không ở trạng thái chờ phân công đội cứu hộ.'}
                  </p>
                  {['SUBMITTED', 'VERIFYING', 'VERIFIED'].includes(detail.status) && (
                    <button type="button" className="button primary" onClick={() => setActiveTab('overview')}>
                      Về Tổng quan & xác minh
                    </button>
                  )}
                </div>
              )}
              {nextTeam && dispatchStep === 'team' && showTeamCandidates && <div className="notice warning next-team-banner" role="status">
                <span>Đội trước đã từ chối. Đội đề xuất tiếp theo: <strong>{nextTeam.team.name}</strong></span>
                {routePick
                  ? <button type="button" className="button secondary small" disabled={routePick.busy} onClick={() => routePick.pick(nextTeam.team.id)}>{routePick.groupIds ? 'Tính tuyến và giao' : 'Giao nhiệm vụ'}</button>
                  : offerTeam(nextTeam)}
              </div>}
              {routedMissionId && !pendingDelivery && <RoutedMissionPanel key={routedMissionId} missionId={routedMissionId} onChange={done} />}
              {detail.status === 'TRIAGED' && (
                <section className="dispatch-candidates">
                  {latestCompletedMissionId && !completionCheck && <p role="status">Đang đối chiếu nhiệm vụ đã hoàn thành với chu kỳ xử lý hiện tại…</p>}
                  {completionCheck?.error && <p className="notice warning" role="alert">Chưa đối chiếu được nhiệm vụ đã hoàn thành. Hãy bấm “Làm mới SOS” trước khi giao thêm đội.</p>}
                  {pendingDelivery && <div className="route-followup">
                    <div><strong>Còn thiếu hàng cứu trợ</strong>
                      <p><NearbyAddress coordinates={detail.subject.location?.coordinates}
                        fallback={<button className="route-followup__location" type="button" onClick={() => { changeTab('overview'); setMapHidden(false); }}>Kiểm tra vị trí trên bản đồ SOS</button>} /></p>
                    </div>
                    <label>Ưu tiên giao hàng
                      <select value={deliveryPriority} onChange={e => {setDeliveryPriority(e.target.value); setShowAdditionalDispatch(false); setDispatchStep('sos');}}>
                        <option value="">Chọn để tiếp tục</option>
                        {['P1','P2','P3','P4'].map(p => <option key={p}>{p}</option>)}
                      </select>
                    </label>
                    <div className="route-followup__actions">
                      <button type="button" className="button primary" disabled={!deliveryPriority}
                        aria-expanded={showAdditionalDispatch} onClick={() => setShowAdditionalDispatch(v => !v)}>
                        {showAdditionalDispatch ? 'Thu gọn' : 'Giao hàng bổ sung'}
                      </button>
                      <button type="button" className="button secondary" onClick={() => setCloseoutOpen(true)}>Không còn nhu cầu</button>
                    </div>
                  </div>}
                  {completedInCurrentCycle && !pendingDelivery && !routedMissionId && <div className="mission-done-card" role="status">
                    <span className="mission-done-card__icon" aria-hidden="true">✓</span>
                    <div className="mission-done-card__body">
                      <strong>Đội đã hoàn thành nhiệm vụ trong chu kỳ này</strong>
                      <p>Kiểm tra minh chứng rồi kết thúc, hoặc giao thêm đội.</p>
                    </div>
                    <div className="mission-done-card__actions">
                      <button type="button" className="button primary" onClick={() => setCloseoutOpen(true)}>Kết thúc xử lý SOS</button>
                      <button type="button" className="button secondary" aria-expanded={showAdditionalDispatch} onClick={() => setShowAdditionalDispatch((value) => !value)}>
                        {showAdditionalDispatch ? 'Ẩn danh sách đội' : 'Vẫn cần giao thêm đội'}
                      </button>
                    </div>
                  </div>}
                  {pendingSupplements.length > 0 && <p className="notice warning" role="status">
                    Vui lòng xem nội dung bổ sung trong “Tổng quan & xác minh” trước khi giao nhiệm vụ.
                  </p>}
                  {showTeamCandidates && !pendingSupplements.length && <>
                  {!detail.active_missions?.items.length && <>
                    <nav ref={dispatchStepsRef} tabIndex={-1} className="dispatch-steps" aria-label="Các bước điều phối SOS">
                      <button type="button" aria-current={dispatchStep === 'sos' ? 'step' : undefined}
                        disabled={dispatchStep === 'sos' || routePick?.busy} onClick={() => changeDispatchStep('sos')}>
                        <span>1</span> Chọn SOS
                      </button>
                      <span aria-current={dispatchStep === 'team' ? 'step' : undefined}><b>2</b> Chọn đội</span>
                    </nav>
                    <MissionPlanner key={detail.id} anchor={detail} deliveryPriority={pendingDelivery ? deliveryPriority : undefined}
                      step={dispatchStep} revision={dispatchStep === 'sos' ? revision : detailRevision}
                      onContinue={() => changeDispatchStep('team')} onEditSos={() => changeDispatchStep('sos')} candidates={candidates?.items ?? null}
                      onOffered={done} onRouteChange={setRoutePick} onStale={refreshAfterConflict} />
                  </>}
                  {(dispatchStep === 'team' || Boolean(detail.active_missions?.items.length)) && <section className="dispatch-team-selection" aria-labelledby={`${dispatchFieldsId}-heading`}>
                  <div className="dispatch-section-heading"><div><h3 id={`${dispatchFieldsId}-heading`}>Chọn đội cứu hộ</h3>
                  <p className="muted">Ưu tiên hiển thị đội trong hệ thống. Đội ngoài hệ thống tự lo vật tư.</p></div>
                  <button type="button" className="button secondary small" disabled={teamListLoading} onClick={() => {
                    externalDirectory.reload(); setDetailRevision(value => value + 1);
                  }}>Làm mới danh sách</button></div>
                  <div className="dispatch-team-filters">
                    <div className="dispatch-team-field">
                      <label htmlFor={`${dispatchFieldsId}-type`}>Loại đội</label>
                      <Dropdown id={`${dispatchFieldsId}-type`} value={teamFilter} onChange={event => setTeamFilter(event.target.value)}>
                        <option value="all">Tất cả đội</option>
                        <option value="APP">Trong hệ thống</option>
                        <option value="COORDINATOR">Ngoài hệ thống</option>
                        <option value="external-directory">Đội ngoài cần kiểm tra</option>
                      </Dropdown>
                    </div>
                    <div className="dispatch-team-field">
                      <label htmlFor={`${dispatchFieldsId}-search`}>Tìm đội</label>
                      <div className="dispatch-team-search">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
                          <circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" />
                        </svg>
                        <input id={`${dispatchFieldsId}-search`} type="search" value={teamSearch} onChange={event => setTeamSearch(event.target.value)} placeholder="Tên đội hoặc số điện thoại" />
                      </div>
                    </div>
                    {browseExternal && <label className="auto-reassign-switch">
                      <input type="checkbox" checked={includeDistant} onChange={event => setIncludeDistant(event.target.checked)} />
                      Hiện cả đội cách SOS hơn 10 km
                    </label>}
                  </div>
                  {!browseExternal && !routePick?.groupIds && candidateError && (
                    <p role="alert" className="notice error">
                      Tải đội phù hợp: {candidateError}
                    </p>
                  )}
                  {browseExternal && externalDirectory.error && <p className="notice error" role="alert">{externalDirectory.error}</p>}
                  {teamListLoading && <p role="status">Đang tải đội…</p>}
                  {dispatchCandidates && !rankedCandidates.length && !browseExternal && <p className="notice warning">Chưa có đội đủ điều kiện. Đội cần sẵn sàng, đủ kỹ năng và có vị trí mới trong phạm vi 10 km.</p>}
                  {!dispatchListLoading && rankedCandidates.length > 0 && rankedCandidates.every(candidate => candidate.declined_for_request || candidate.needs_rest) &&
                    <p className="notice warning" role="status">Chưa có đội thay thế phù hợp. Tất cả đội đủ điều kiện đều cần nghỉ hoặc đã từ chối. Hãy ghi lý do nếu vẫn chọn đội.</p>}
                  {!teamListLoading && (browseExternal ? !externalDirectory.error : Boolean(dispatchCandidates)) && !listedCandidates.length && <p className="empty">Không có đội phù hợp với bộ lọc này.</p>}
                  {listedCandidates.length > 0 && <>
                  <div className="workspace-table-scroll dispatch-table-scroll"><ResponsiveTable compact={[0, 1, 2, 7]} className="workspace-table dispatch-table">
                    <thead><tr><th scope="col">Đội cứu hộ</th><th scope="col">Liên hệ</th><th scope="col">Điều kiện</th><th scope="col" className="numeric">Giờ làm 24h</th><th scope="col" className="numeric">Cách SOS / GPS</th><th scope="col" className="numeric">Nhiệm vụ<small>24 giờ qua</small></th><th scope="col" className="numeric">Nhiệm vụ<small>7 ngày qua</small></th><th scope="col">Thao tác</th></tr></thead>
                    <tbody>{(browseExternal ? listedCandidates : listedCandidates.slice(Number(candidateOffset || 0), Number(candidateOffset || 0) + LIST_PAGE_SIZE)).map((candidate) => {
                      const eligible = eligibleTeamIds.has(candidate.team.id);
                      const failedHistory = detail.mission_history?.items.some(mission => mission.team_id === candidate.team.id &&
                        mission.work_cycle === detail.work_cycle && mission.status === 'FAILED');
                      const historyExpanded = expandedCandidateHistory === candidate.team.id;
                      const leadContact = dispatchLeadContact(candidate.team.reporting_mode, candidate.leader_name,
                        candidate.leader_phone, candidate.team.contact_phone);
                      return <Fragment key={candidate.team.id}>
                      <tr className={candidate.suggested ? 'dispatch-suggested' : ''}>
                      <th scope="row">
                        <strong>{candidate.team.name}</strong>
                        {(candidate.team.vehicle_plates?.join(', ') || candidate.team.vehicle_plate) && <small>Biển số xe {(candidate.team.vehicle_plates?.join(', ') || candidate.team.vehicle_plate)}</small>}
                        <small>{candidate.team.reporting_mode === 'COORDINATOR' ? 'Đội ngoài hệ thống · tự lo vật tư' : 'Đội dùng ứng dụng'}</small>
                        {!candidate.leader_phone && <TeamPhone phone={candidate.team.contact_phone} />}
                        {candidate.declined_for_request && <small className="dispatch-team-warning">{routePick?.groupIds
                          ? 'Đã từ chối một SOS trong tuyến này' : 'Đã từ chối SOS này'}</small>}
                        {failedHistory && <small className="dispatch-team-warning">Chưa hoàn thành nhiệm vụ trong SOS này</small>}
                        {candidate.recent_history.length > 0 && <button type="button" className="dispatch-history-toggle"
                          aria-expanded={historyExpanded} onClick={() => setExpandedCandidateHistory(historyExpanded ? null : candidate.team.id)}>
                          {historyExpanded ? 'Ẩn lịch sử đội' : 'Xem ' + candidate.recent_history.length + ' nhiệm vụ gần đây'}
                        </button>}
                      </th>
                      <td className="dispatch-leader">
                        <span>{leadContact.label}</span>
                        {leadContact.leaderPhone
                          ? <a href={`tel:${leadContact.leaderPhone}`}>{leadContact.leaderPhone}</a>
                          : leadContact.showMissingLeaderPhone && <small>Chưa có số điện thoại</small>}
                        {leadContact.showTeamPhone && <TeamPhone phone={leadContact.teamPhone} />}
                      </td>
                      <td>{eligible ? <span className={`badge ${candidate.suggested ? 'badge--success' : ''}`}>
                        {candidate.suggested ? 'Đề xuất' : 'Đủ điều kiện'}
                      </span> : <span className="muted">{candidate.dispatch_note ?? 'Cần cập nhật vị trí'}</span>}</td>
                      <td className="numeric">
                        {candidate.worked_hours_24h == null ? '—' : `${candidate.worked_hours_24h.toLocaleString('vi-VN')} giờ`}
                        {candidate.needs_rest && <span className="dispatch-rest">Cần nghỉ</span>}
                      </td>
                      <td className="numeric">
                        <div>{candidate.distance_m === null ? 'Chưa rõ' : candidate.distance_m < 1000 ? Math.round(candidate.distance_m) + ' m' : (candidate.distance_m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' km'}</div>
                        <small>{candidate.position_age_s === null ? 'Chưa có vị trí' : Math.round(candidate.position_age_s / 60) + ' phút trước'}</small>
                      </td>
                      <td className="numeric">{browseExternal ? '—' : candidate.recent_missions_24h}</td>
                      <td className="numeric">{browseExternal ? '—' : candidate.recent_missions_7d}</td>
                      <td className="dispatch-table__action"><div className="workspace-table__actions">
                        {eligible && assignTeam(candidate)}
                        {candidate.team.reporting_mode === 'COORDINATOR' && canReportDispatchPosition
                          ? <button type="button" className="button secondary small" onClick={() => setPositionTeam({ id: candidate.team.id, name: candidate.team.name })}>Báo vị trí</button>
                          : !eligible ? <span className="muted">Đội cập nhật vị trí</span> : null}
                      </div></td>
                      </tr>
                      {((routePick?.teamId === candidate.team.id) || (!routePick && directTeamId === candidate.team.id)) && <tr className="dispatch-selection-row"><td colSpan={8}>
                        {routePick ? routePick.selection(candidate.team.id) : <CommandForm spec={teamOfferSpec(candidate)} onSuccess={done} onStale={refreshAfterConflict} />}
                      </td></tr>}
                      {historyExpanded && <tr className="dispatch-history-row"><td colSpan={8}>
                        <div className="dispatch-history-row__heading"><strong>Lịch sử nhiệm vụ gần đây</strong><span>{candidate.team.name}</span></div>
                        <div className="workspace-table-scroll"><ResponsiveTable compact={[0, 1]} className="dispatch-history-table">
                          <thead><tr><th scope="col">Nhiệm vụ</th><th scope="col">Trạng thái</th><th scope="col">Thời điểm</th><th scope="col">Ghi nhận</th></tr></thead>
                          <tbody>{candidate.recent_history.map((mission) => {
                            const notes = [
                              mission.last_progress?.status && mission.last_progress.status !== mission.status ? 'Cập nhật gần nhất: ' + label(mission.last_progress.status) : '',
                              mission.last_progress?.recorded_basis ? recordedByLabel(mission.last_progress.recorded_basis, mission.last_progress.reported_by) : '',
                            ].filter(Boolean);
                            return <tr key={mission.id}>
                              <th scope="row">{label(mission.mission_kind)}</th>
                              <td><span className={'dispatch-recent-history__status dispatch-recent-history__status--' + mission.status.toLowerCase()}>{label(mission.status)}</span></td>
                              <td><time dateTime={mission.created_at}>{timeLabel(mission.created_at)}</time></td>
                              <td>{notes.length ? notes.join(' · ') : '—'}</td>
                            </tr>;
                          })}</tbody>
                        </ResponsiveTable></div>
                      </td></tr>}
                      </Fragment>;
                    })}</tbody>
                  </ResponsiveTable></div>
                  </>}
                  {browseExternal ? <ListNav page={externalDirectory.page} count={listedCandidates.length}
                    hasNext={externalDirectory.hasNext} loading={externalDirectory.loading} onPrev={externalDirectory.prev} onNext={externalDirectory.next} noun="đội" />
                    : <ListNav page={candidatePage} count={Math.min(LIST_PAGE_SIZE, Math.max(0, listedCandidates.length - Number(candidateOffset || 0)))} hasNext={Number(candidateOffset || 0) + LIST_PAGE_SIZE < listedCandidates.length} loading={teamListLoading} onPrev={previousCandidates} onNext={() => setCandidateOffset(String(Number(candidateOffset || 0) + LIST_PAGE_SIZE))} noun="đội" />}
                  </section>}
                  </>}
                </section>
              )}
              </div>
            </div>
            </fieldset>
            <div className="sos-tab-group" hidden={activeTab !== 'overview'}>
            {['SUBMITTED', 'VERIFYING'].includes(detail.status) && <>
              <ContactAttemptPanel
                key={`contacts-${detail.id}-${detail.version}`}
                requestId={detail.id}
                status={detail.status}
                version={detail.version}
                currentUserId={currentUserId}
                reporterUserId={detail.reporter.user_id}
                initial={detail.contact_attempts}
                onSuccess={done}
                onStale={refreshAfterConflict}
              />
            </>}
            </div>
            <div className="sos-tab-group" hidden={activeTab !== 'dispatch'}>
            {completedInCurrentCycle && Boolean(detail.active_missions?.items.length) &&
              <p className="notice warning" role="status">
                SOS này đã có nhiệm vụ hoàn thành nhưng vẫn còn nhiệm vụ đang giao. Hãy đối chiếu nhu cầu còn lại và trạng thái đội bên dưới. Nếu lần giao thêm là nhầm, dùng “Hủy giao nhiệm vụ” cho nhiệm vụ đang chờ trước khi kết thúc SOS.
              </p>}
            {detail.active_missions && detail.active_missions.items.length > 0 && (
              <section>
                <h3>Nhiệm vụ đang giao</h3>
                <div className="workspace-table-scroll"><ResponsiveTable compact={[0, 1, 3]} className="workspace-table dispatch-missions">
                  <thead><tr><th scope="col">Đội / nhiệm vụ</th><th scope="col">Trạng thái</th><th scope="col">Thời điểm giao</th><th scope="col">Thao tác</th></tr></thead>
                  <tbody>{detail.active_missions.items.slice(Number(activeOffset || 0), Number(activeOffset || 0) + LIST_PAGE_SIZE).map(m => <Fragment key={m.id}>
                    <tr id={`active-mission-${m.id}`}>
                      <th scope="row">{m.team_name ?? 'Đội cứu hộ'}<small>{missionCode(m.id)}</small>
                        <TeamPhone phone={m.team_contact_phone} leader={m.leader_name} /></th>
                      <td><StatusBadge status={m.status} /></td><td>{timeLabel(m.created_at)}</td>
                      <td><div className="dispatch-mission-controls"><CoordinatorMissionControl missionId={m.id} teamId={m.team_id} leaderName={m.leader_name} revision={revision} onSuccess={done} onStale={refreshAfterConflict} />
                        {canReportDispatchPosition && detail.mission_history?.items.some(mission => mission.id === m.id && mission.team_reporting_mode === 'COORDINATOR') &&
                          <button type="button" className="button secondary small" onClick={() => setPositionTeam({
                            id: m.team_id, name: detail.mission_history?.items.find(mission => mission.id === m.id)?.team_name ?? 'Đội ngoài hệ thống',
                          })}>Báo vị trí</button>}
                      </div></td>
                    </tr>
                  </Fragment>)}</tbody>
                </ResponsiveTable></div>
                <ListNav page={activePage} count={Math.min(LIST_PAGE_SIZE, Math.max(0, detail.active_missions.items.length - Number(activeOffset || 0)))} hasNext={Number(activeOffset || 0) + LIST_PAGE_SIZE < detail.active_missions.items.length} onPrev={previousActive} onNext={() => setActiveOffset(String(Number(activeOffset || 0) + LIST_PAGE_SIZE))} noun="nhiệm vụ" />
              </section>
            )}
            {detail.mission_history && detail.mission_history.items.length > 0 && (
              <section className="sos-fold" id="sos-mission-history"><h3 className="section-heading" tabIndex={-1}>Nhiệm vụ đã giao trong SOS này ({detail.mission_history.items.length})</h3>
              <section>
                <div className="workspace-table-scroll">
                  <ResponsiveTable compact={[0, 1, 4]} className="workspace-table detail-record-table">
                    <thead>
                      <tr>
                        <th scope="col">Đội / Nhiệm vụ</th>
                        <th scope="col">Trạng thái</th>
                        <th scope="col">Thời điểm</th>
                        <th scope="col">Ghi nhận / Lý do</th>
                        <th scope="col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.mission_history.items.map((mission) => {
                        const selectionReason = missionSelectionReason(mission.override_reason);
                        const progressReason = mission.last_status === 'OFFERED' ? undefined : mission.last_reason;
                        const notes = [
                          progressReason ? (mission.status === 'DECLINED' ? `Lý do từ chối: ${progressReason}` : progressReason) : '',
                          mission.last_outcome_note ?? '',
                          selectionReason ? `Lý do chọn đội: ${selectionReason}` : '',
                        ]
                          .map((value) => value.trim())
                          .filter((value, index, list) => Boolean(value) && list.indexOf(value) === index);
                        const recordedBy = recordedByLabel(mission.recorded_basis, mission.reported_by);
                        const needFallbackNote = notes.length === 0 && mission.last_outcome_note === undefined;
                        return (
                          <tr key={mission.id}>
                            <th scope="row">
                              {mission.team_name}
                              <small>{missionCode(mission.id)} · {label(mission.mission_kind)}</small>
                              <TeamPhone phone={mission.team_contact_phone} leader={mission.leader_name} />
                            </th>
                            <td>
                              {label(mission.status)}
                              {recordedBy && <small>{recordedBy}</small>}
                            </td>
                            <td className="workspace-table__time">
                              <span>Giao nhiệm vụ: {timeLabel(mission.created_at)}</span>
                              {mission.last_occurred_at && <small>Cập nhật: {timeLabel(mission.last_occurred_at)}</small>}
                            </td>
                            <td>{notes.length > 0 ? <div className="mission-history-notes">{notes.map(note => <p key={note}>{note}</p>)}</div> : (needFallbackNote ? <MissionOutcomeNote id={mission.id} /> : '—')}</td>
                            <td className="mission-history-action">{unreviewedFailures.some(row => row.id === mission.id) ? command({
                              title: 'Rà soát thất bại', heading: `Rà soát ${missionCode(mission.id)}`,
                              service: 'response', path: `/missions/${mission.id}/review-failure`,
                              fields: [
                                { name: 'disposition', label: 'Kết luận rà soát', type: 'select', required: true,
                                  options: [
                                    { value: 'NO_FURTHER_ACTION', label: 'Không cần hành động thêm' },
                                    { value: 'REPLACED', label: 'Đã có nhiệm vụ thay thế hoàn thành' },
                                    { value: 'REFERRED', label: 'Đã chuyển cơ quan chức năng' },
                                  ] },
                                { name: 'replacement_mission_id', label: 'Nhiệm vụ thay thế', type: 'select', searchable: true,
                                  requiredWhen: { field: 'disposition', values: ['REPLACED'] },
                                  visibleWhen: { field: 'disposition', value: 'REPLACED' },
                                  options: detail.mission_history!.items.filter(row => row.id !== mission.id && row.status === 'COMPLETED' && row.work_cycle === detail.work_cycle)
                                    .map(row => ({ value: row.id, label: `${missionCode(row.id)} · ${row.team_name}` })) },
                                { name: 'reason', label: 'Lý do kết luận', type: 'textarea', required: true, maxLength: 2000 },
                              ],
                              build: values => ({ expected_version: detail.version, request_id: detail.id,
                                disposition: values.disposition, reason: values.reason,
                                ...(values.disposition === 'REPLACED' ? { replacement_mission_id: values.replacement_mission_id } : {}) }),
                            }) : null}
                            {!mission.is_routed && ['FAILED', 'CANCELLED'].includes(mission.status) && mission.team_reporting_mode === 'APP' && (
                              <button type="button" className="button secondary small" onClick={() => setSupplyMissionId(mission.id)}>Xem hàng cứu trợ</button>
                            )}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </ResponsiveTable>
                </div>
              </section></section>
            )}
            </div>
            {supplyMission && (
              <DetailSurface modal open scrollBody heading={`Hàng cứu trợ · ${missionCode(supplyMission.id)}`} onClose={() => setSupplyMissionId(null)}>
                <MissionSupplyPanel key={supplyMission.id} userId={currentUserId} missionId={supplyMission.id} missionStatus={supplyMission.status} onBehalf />
              </DetailSurface>
            )}
            <div className="sos-tab-group" hidden={activeTab !== 'history'}>
            <h3>Diễn biến SOS</h3>
            <p className="muted sos-history-description">Nhật ký xác minh, điều phối và cập nhật trạng thái của SOS này.</p>
            <RequestTimeline
              key={`timeline-${detail.id}-${detail.version}-${detail.timeline.items[0]?.id ?? 'empty'}`}
              requestId={detail.id}
              initial={detail.timeline}
              missions={detail.mission_history?.items}
            />
            </div>
            </div>
          </div>
          <aside className="sos-detail-split__map" hidden={mapHidden}>
              {/* Sticky map column beside the record (like the citizen SOS form), the same for main and sub coordinators. */}
              <section className="sos-location-map" aria-labelledby="sos-location-map-title">
                <div className="sos-location-map__head">
                  <h3 id="sos-location-map-title">Vị trí SOS và thời tiết</h3>
                <button type="button" className="sos-map-hide" onClick={toggleMap} title="Ẩn bản đồ (phím M)" aria-label="Ẩn bản đồ (phím M)">Ẩn <kbd>M</kbd></button>
                  {detail.subject.location && <span className="muted">
                    {detail.subject.location.coordinates[1].toFixed(5)}, {detail.subject.location.coordinates[0].toFixed(5)}
                  </span>}
                </div>
                {detail.subject.location
                  ? <HeatmapPanel compact showLayers={false} weatherLayers selected={{
                    id: detail.id,
                    trackingCode: detail.tracking_code,
                    status: detail.status,
                    longitude: detail.subject.location.coordinates[0],
                    latitude: detail.subject.location.coordinates[1],
                  }} />
                  : <p className="notice">Hồ sơ chưa có tọa độ nên không thể hiển thị trên bản đồ. Liên hệ người báo để xác nhận vị trí.</p>}
              </section>
          </aside>
          </div>
        )}
      </section></div></SosDrawer>}
    </div>
  );
}

export function CoordinatorMap() {
  return (
    <section className="card">
      <h2>Bản đồ nhiệt SOS</h2>
      <p>
        Bản đồ mở ở tầm nhìn Việt Nam. Chấm tròn cho biết vị trí có SOS; phóng gần bằng chuột hoặc nút + để xem vùng nhiệt.
      </p>
      <HeatmapPanel weatherLayers />
    </section>
  );
}
