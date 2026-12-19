import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, newCommandKey, upload } from '../../api/client';
import { EvidenceGallery } from '../../components/EvidenceGallery';
import { DetailSurface } from '../../components/DetailSurface';
import { Tabs } from '../../components/ui/Tabs';
import { MediaPicker } from '../../components/ui/MediaPicker';
import { useUnsavedWork } from '../../app/useUnsavedWork';
import { TrackingTimeline } from './TrackingTimeline';
import { TrackingProgress } from './TrackingProgress';
import './tracking-workspace.css';
import { reporterEvidenceQuota } from '../../i18n/evidence';
import { SelectedFiles } from '../../components/ui/SelectedFiles';
import type { components as ResponseComponents } from '../../api/generated/response';
import { LocationPicker, type Point } from '../../maps/LocationPicker';
import { toast } from '../../components/toast';
import { trackingLocationChanged } from './trackingInput';
import { outcomeMessageForStatus, type ReporterOutcome } from './trackingOutcomeMessage';
import { confirmAction } from '../../components/confirmAction';

type Tracking = ResponseComponents['schemas']['ReporterTracking'] & {
  reporter_outcome?: { event_type: 'REPORTER_SENT_BY_MISTAKE' | 'REPORTER_SAFE'; occurred_at: string };
};
const OUTCOME_LABEL: Record<ReporterOutcome, string> = { SAFE: 'Đã an toàn', SENT_BY_MISTAKE: 'Tôi đã gửi nhầm' };
type Evidence = { id: string; state: string; size_bytes: number; created_at: string; detected_mime?: string };
type EditableReport = {
  description: string;
  people: number | null;
  children: number | null;
  elderly: number | null;
  danger: boolean;
  location: Point | null;
};

function editableReport(tracking: Tracking): EditableReport {
  const coordinates = tracking.current_location?.coordinates;
  const location = coordinates?.length === 2 && Number.isFinite(coordinates[0]) && Number.isFinite(coordinates[1])
    ? { longitude: coordinates[0]!, latitude: coordinates[1]! }
    : null;
  return {
    description: tracking.current_description ?? '',
    people: tracking.current_people_affected ?? null,
    children: tracking.current_children_count ?? null,
    elderly: tracking.current_elderly_count ?? null,
    danger: tracking.current_reporter_declared_danger ?? false,
    location,
  };
}

function countInput(value: number | null): string {
  return value == null ? '' : String(value);
}

function countChanged(value: string, current: number | null): boolean {
  const trimmed = value.trim();
  if (!trimmed) return current !== null;
  return current === null || Number(trimmed) !== current;
}

const headers = (code: string) => ({
  'X-Tracking-Code': code.trim(),
});

export function TrackingActions({
  tracking,
  onBack,
  backLabel,
  code,
  canClaim,
  onUpdated,
}: {
  tracking: Tracking;
  onBack?: () => void;
  backLabel?: string;
  code: string;
  canClaim: boolean;
  onUpdated: () => Promise<void>;
}) {
  const [updating, setUpdating] = useState(false);
  const [activity, setActivity] = useState('history');
  const [baseline, setBaseline] = useState(() => editableReport(tracking));
  const [description, setDescription] = useState(baseline.description);
  const [people, setPeople] = useState(countInput(baseline.people));
  const [children, setChildren] = useState(countInput(baseline.children));
  const [elderly, setElderly] = useState(countInput(baseline.elderly));
  const [danger, setDanger] = useState(baseline.danger);
  const [supplementPoint, setSupplementPoint] = useState<Point | null>(baseline.location);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [gpsCapturedAt, setGpsCapturedAt] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [evidence, setEvidence] = useState<Evidence[]>(() => tracking.evidence ?? []);
  const { fileError, full } = reporterEvidenceQuota(evidence, file);
  const missionEvidence = tracking.mission_evidence ?? [];
  const mediaCount = evidence.length + missionEvidence.length;
  const [message, setMessage] = useState('');
  const [outcomeError, setOutcomeError] = useState('');
  const [sentOutcome, setSentOutcome] = useState<ReporterOutcome | null>(null);
  // The server keeps one outcome per work cycle; once one is recorded (here or earlier) the other is not offered.
  const recordedOutcome: ReporterOutcome | null = sentOutcome
    ?? (tracking.reporter_outcome?.event_type === 'REPORTER_SAFE' ? 'SAFE'
      : tracking.reporter_outcome?.event_type === 'REPORTER_SENT_BY_MISTAKE' ? 'SENT_BY_MISTAKE' : null);
  const [busy, setBusy] = useState(false);
  const [claimUnavailable, setClaimUnavailable] = useState(false);
  const [supplementTouched, setSupplementTouched] = useState<Record<string, boolean>>({});
  const [supplementAttempted, setSupplementAttempted] = useState(false);
  const [addNeed, setAddNeed] = useState(false);
  const [goods, setGoods] = useState('');
  const missing = tracking.current_needs_rescue && !tracking.current_needs_relief_supplies ? 'RELIEF'
    : tracking.current_needs_relief_supplies && !tracking.current_needs_rescue ? 'RESCUE' : null;
  const canAddNeed = missing && !tracking.branch_progress &&
    ![tracking.split_from, ...(tracking.split_requests ?? [])].some(link =>
      link?.need === missing && !['CLOSED', 'CANCELLED', 'REJECTED'].includes(link.status));
  const adding = Boolean(canAddNeed && addNeed);
  const supplementKey = useRef<string | null>(null);
  const outcomeKeys = useRef<Partial<Record<ReporterOutcome, string>>>({});
  const fileKey = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const locationAttempt = useRef(0);
  useEffect(() => () => { locationAttempt.current++; }, []);
  useEffect(() => { setEvidence(tracking.evidence ?? []); }, [tracking.evidence]);
  const descriptionError = description.length > 2000 ? 'Mô tả mới không được vượt quá 2.000 ký tự.'
    : baseline.description.trim() && !description.trim() ? 'Mô tả tình hình không được để trống.' : '';
  const peopleError = people && (!Number.isInteger(Number(people)) || Number(people) < 1 || Number(people) > 10000)
    ? 'Số người cần hỗ trợ phải là số nguyên từ 1 đến 10.000.' : '';
  const childrenError = children && (!Number.isInteger(Number(children)) || Number(children) < 0 || Number(children) > 10000)
    ? 'Số trẻ em phải là số nguyên từ 0 đến 10.000.' : '';
  const elderlyError = elderly && (!Number.isInteger(Number(elderly)) || Number(elderly) < 0 || Number(elderly) > 10000)
    ? 'Số người cao tuổi phải là số nguyên từ 0 đến 10.000.' : '';
  const nextPeople = people.trim() ? Number(people) : null;
  const nextChildren = children.trim() ? Number(children) : null;
  const nextElderly = elderly.trim() ? Number(elderly) : null;
  const vulnerableTotalError = nextPeople !== null && (nextChildren ?? 0) + (nextElderly ?? 0) > nextPeople
    ? 'Tổng số trẻ em và người cao tuổi không được lớn hơn tổng số người cần hỗ trợ.' : '';
  const descriptionChanged = Boolean(description.trim() && description.trim() !== baseline.description.trim());
  const peopleChanged = countChanged(people, baseline.people);
  const childrenChanged = countChanged(children, baseline.children);
  const elderlyChanged = countChanged(elderly, baseline.elderly);
  const dangerChanged = danger !== baseline.danger;
  const changedPoint = trackingLocationChanged(supplementPoint, baseline.location) ? supplementPoint : null;
  const hasSupplementChanges = adding || descriptionChanged || peopleChanged || childrenChanged || elderlyChanged || dangerChanged || Boolean(changedPoint);
  const hasSubmission = hasSupplementChanges || Boolean(file);
  const supplementInvalid = Boolean(descriptionError || peopleError || childrenError || elderlyError || vulnerableTotalError);
  useUnsavedWork(hasSubmission, 'Có thông tin SOS chưa gửi. Rời trang có thể làm mất nội dung này. Bạn vẫn muốn rời đi?');
  async function supplement(event: FormEvent) {
    event.preventDefault();
    setSupplementAttempted(true);
    if (supplementInvalid || fileError || !hasSubmission) return;
    setMessage('');
    setBusy(true);
    let informationSaved = false;
    try {
      if (hasSupplementChanges) {
        supplementKey.current ||= newCommandKey();
        await api<{ id: string; version: number }>('response', `/requests/${tracking.id}/report`, {
          method: 'PUT',
          headers: headers(code),
          idempotencyKey: supplementKey.current,
          body: {
            expected_version: tracking.version,
            ...(adding && missing === 'RESCUE' ? { needs_rescue: true } : {}),
            ...(adding && missing === 'RELIEF' ? {
              needs_relief_supplies: true, ...(goods.trim() ? { relief_items_text: goods.trim() } : {}),
            } : {}),
            ...(descriptionChanged ? { description: description.trim() } : {}),
            ...(peopleChanged ? { people_affected: nextPeople } : {}),
            ...(childrenChanged ? { children_count: nextChildren } : {}),
            ...(elderlyChanged ? { elderly_count: nextElderly } : {}),
            ...(dangerChanged ? { reporter_declared_danger: danger } : {}),
            ...(changedPoint ? { location: {
              type: 'Point', coordinates: [changedPoint.longitude, changedPoint.latitude],
              source: gpsCapturedAt ? 'GPS' : 'MANUAL_PIN',
              ...(gpsCapturedAt ? { accuracy_m: gpsAccuracy, captured_at: gpsCapturedAt } : {}),
            } } : {}),
          },
        });
        informationSaved = true;
        setAddNeed(false);
        setGoods('');
        supplementKey.current = null;
        setBaseline({
          description: descriptionChanged ? description.trim() : baseline.description,
          people: peopleChanged ? nextPeople : baseline.people,
          children: childrenChanged ? nextChildren : baseline.children,
          elderly: elderlyChanged ? nextElderly : baseline.elderly,
          danger,
          location: changedPoint ?? baseline.location,
        });
        locationAttempt.current++;
        setGpsAccuracy(null);
        setGpsCapturedAt(null);
      }
      if (file) {
        try {
          fileKey.current ||= newCommandKey();
          const uploaded = await upload<Evidence>('response', `/requests/${tracking.id}/evidence`, file,
            { headers: headers(code), idempotencyKey: fileKey.current });
          fileKey.current = null;
          setFile(null);
          if (fileInputRef.current) fileInputRef.current.value = '';
          if (uploaded?.id) setEvidence((current) => [uploaded, ...current]);
        } catch (cause) {
          if (cause instanceof ApiError && cause.code === 'STORAGE_UNAVAILABLE') fileKey.current = null;
          if (informationSaved) await onUpdated().catch(() => undefined);
          setMessage(`${informationSaved ? 'Thông tin bổ sung đã được tiếp nhận, nhưng ' : ''}Chưa tải được ảnh hoặc video. ${cause instanceof Error ? cause.message : 'Hãy thử gửi lại tệp.'}`);
          return;
        }
      }
      toast.success(hasSupplementChanges ? 'Đã gửi cập nhật để điều phối viên xem xét.' : 'Đã gửi ảnh hoặc video hiện trường.');
      try {
        await onUpdated();
      } catch {
        setMessage(
          'Máy chủ đã tiếp nhận thông tin bổ sung. Hãy tra cứu lại để xem trạng thái mới.'
        );
      }
      setUpdating(false);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Chưa xác nhận được thông tin bổ sung.');
    } finally {
      setBusy(false);
    }
  }
  function locateSupplement() {
    const attempt = ++locationAttempt.current;
    if (!navigator.geolocation) {
      setMessage('Trình duyệt không hỗ trợ xác định vị trí.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => {
        if (attempt !== locationAttempt.current) return;
        setSupplementPoint({ longitude: coords.longitude, latitude: coords.latitude });
        setGpsAccuracy(coords.accuracy);
        setGpsCapturedAt(new Date(timestamp).toISOString());
        supplementKey.current = null;
        toast.info('Đã lấy vị trí hiện tại. Hãy kiểm tra trước khi gửi.');
      },
      () => { if (attempt === locationAttempt.current) setMessage('Không thể lấy vị trí hiện tại. Hãy thử tìm trên bản đồ.'); },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }
  async function claim() {
    setBusy(true);
    setMessage('');
    try {
      await api('response', '/requests/claim', {
        method: 'POST',
        body: { tracking_code: code.trim() },
        idempotencyKey: newCommandKey(),
      });
      setClaimUnavailable(true);
      toast.success('Yêu cầu đã được gắn với tài khoản. Từ lần tra cứu tiếp theo, hãy dùng tài khoản của bạn.');
      await onUpdated().catch(() => undefined);
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'ALREADY_CLAIMED') {
        setClaimUnavailable(true);
        setMessage('Không thể gắn yêu cầu này vào tài khoản.');
      } else {
        setMessage(cause instanceof Error ? cause.message : 'Chưa gắn được yêu cầu với tài khoản.');
      }
    } finally {
      setBusy(false);
    }
  }
  async function reportOutcome(outcome: ReporterOutcome) {
    // "Đã an toàn" closes the SOS at once, so one accidental tap must not stop the rescue.
    if (outcome === 'SAFE') {
      const related = tracking.split_from || tracking.split_requests?.length;
      const scope = related ? ' Các SOS liên quan vẫn giữ trạng thái riêng. Hãy xem từng mã trong mục SOS liên quan.' : '';
      if (!await confirmAction(`Bạn đã an toàn? SOS ${tracking.tracking_code} sẽ đóng ngay. Hệ thống sẽ dừng hỗ trợ và trả hàng đang giữ cho riêng SOS này về kho.${scope}`)) return;
    }
    setBusy(true);
    setOutcomeError('');
    try {
      outcomeKeys.current[outcome] ||= newCommandKey();
      await api('response', `/requests/${tracking.id}/reporter-outcome`, {
        method: 'POST',
        headers: headers(code),
        idempotencyKey: outcomeKeys.current[outcome],
        body: { outcome },
      });
      delete outcomeKeys.current[outcome];
      setSentOutcome(outcome);
      await onUpdated().catch(() => undefined);
    } catch (cause) {
      setOutcomeError(cause instanceof Error ? cause.message : 'Chưa gửi được thông báo. Hãy thử lại.');
    } finally {
      setBusy(false);
    }
  }
  const canReport = !recordedOutcome && tracking.can_report_outcome;
  const actions = (tracking.can_supplement || canReport) && (
    <div className="tracking-head__actions">
      {tracking.can_supplement && (
        <button type="button" className="button tracking-quick-update" disabled={busy} onClick={() => setUpdating(true)}>
          Cập nhật tình hình
        </button>
      )}
      {canReport && <>
        <button type="button" className="button secondary tracking-mistake" onClick={() => void reportOutcome('SENT_BY_MISTAKE')} disabled={busy}>
          Tôi đã gửi nhầm
        </button>
        <button type="button" className="button tracking-safe" onClick={() => void reportOutcome('SAFE')} disabled={busy}>
          Đã an toàn
        </button>
      </>}
    </div>
  );
  const feedback = (
    <>
      {recordedOutcome && <p className="tracking-outcome__recorded" role="status">
        Bạn đã báo: <strong>{OUTCOME_LABEL[recordedOutcome]}</strong>. {outcomeMessageForStatus(tracking.status, recordedOutcome)}
      </p>}
      {outcomeError && !recordedOutcome && <p className="notice error" role="alert">{outcomeError}</p>}
    </>
  );
  return (
    <>
    <TrackingProgress data={tracking} onBack={onBack} backLabel={backLabel} actions={actions} feedback={feedback} />
    <section className="card tracking-activity">
      <div className="tracking-activity__toolbar">
        <Tabs items={[{ id: 'history', label: 'Lịch sử xử lý' }, { id: 'media', label: `Ảnh và video (${mediaCount})` }]} value={activity} onChange={setActivity} ariaLabel="Thông tin theo dõi SOS" idBase="tracking-activity" />
      </div>
      <div role="tabpanel" id="tracking-activity-tabpanel" aria-labelledby={`tracking-activity-tab-${activity}`}>
        {activity === 'history' && <TrackingTimeline requestId={tracking.id} code={code} initial={tracking.timeline} olderCursor={tracking.cursor} />}
        {activity === 'media' && (mediaCount ? <>
          {missionEvidence.length > 0 && <section>
            <h3>Minh chứng nhiệm vụ ({missionEvidence.length})</h3>
            <EvidenceGallery items={missionEvidence} requestOptions={{ headers: headers(code) }} />
          </section>}
          {evidence.length > 0 && <section>
            <h3>Ảnh và video do người báo gửi ({evidence.length})</h3>
            <EvidenceGallery items={evidence} requestOptions={{ headers: headers(code) }} />
          </section>}
        </> : <div className="tracking-media-empty"><p>Chưa có ảnh hoặc video hiện trường.</p>{tracking.can_supplement && <button type="button" className="button secondary" onClick={() => setUpdating(true)}>Bổ sung ảnh hoặc video</button>}</div>)}
      </div>
      {updating && <DetailSurface modal open heading="Cập nhật tình hình" label="Bổ sung thông tin SOS" className="tracking-update-dialog" canClose={() => !busy} onClose={() => setUpdating(false)}>
      {tracking.can_supplement ? (
        <form className="form-stack tracking-update-form" onSubmit={supplement} noValidate>
          {canAddNeed && <>
            <label><input type="checkbox" checked={addNeed} onChange={event => {
              setAddNeed(event.target.checked);
              supplementKey.current = null;
            }} /> {missing === 'RELIEF' ? 'Cần thêm nhu yếu phẩm' : 'Cần thêm đội cứu hộ'}</label>
            {adding && missing === 'RELIEF' && <label>Vật phẩm và số lượng cần thêm
              <textarea maxLength={500} value={goods} onChange={event => {
                setGoods(event.target.value);
                supplementKey.current = null;
              }} />
            </label>}
          </>}
          <div className="tracking-update-fields">
          <fieldset disabled={busy}>
          <label>
            Tình hình hiện tại
            <textarea rows={3} aria-label="Tình hình hiện tại"
              placeholder="Mô tả những thay đổi tại nơi cần hỗ trợ"
              maxLength={2001}
              aria-invalid={Boolean((supplementAttempted || supplementTouched.description) && descriptionError)}
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                setSupplementTouched((current) => ({ ...current, description: true }));
                supplementKey.current = null;
              }}
              onBlur={() => setSupplementTouched((current) => ({ ...current, description: true }))}
            />
            {(supplementAttempted || supplementTouched.description) && descriptionError && <small className="field-error" role="alert">{descriptionError}</small>}
          </label>
          <div className="sos-people-counts">
            <label className="sos-people-counts__total">
              Số người cần hỗ trợ
              <input
                type="number"
                inputMode="numeric"
                step="1"
                min="1"
                max="10000"
                onKeyDown={(event) => { if (['e', 'E', '+', '-', '.', ','].includes(event.key)) event.preventDefault(); }}
                aria-invalid={Boolean((supplementAttempted || supplementTouched.people) && peopleError)}
                value={people}
                onChange={(event) => {
                  setPeople(event.target.value);
                  setSupplementTouched((current) => ({ ...current, people: true }));
                  supplementKey.current = null;
                }}
                onBlur={() => setSupplementTouched((current) => ({ ...current, people: true }))}
              />
              {(supplementAttempted || supplementTouched.people) && peopleError && <small className="field-error" role="alert">{peopleError}</small>}
            </label>
            <div className="sos-demographic-counts">
              <label>
                Số trẻ em
                <input
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min="0"
                  max="10000"
                  onKeyDown={(event) => { if (['e', 'E', '+', '-', '.', ','].includes(event.key)) event.preventDefault(); }}
                  aria-invalid={Boolean((supplementAttempted || supplementTouched.children) && childrenError)}
                  value={children}
                  onChange={(event) => {
                    setChildren(event.target.value);
                    setSupplementTouched((current) => ({ ...current, children: true }));
                    supplementKey.current = null;
                  }}
                  onBlur={() => setSupplementTouched((current) => ({ ...current, children: true }))}
                />
                {(supplementAttempted || supplementTouched.children) && childrenError && <small className="field-error" role="alert">{childrenError}</small>}
              </label>
              <label>
                Người cao tuổi
                <input
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min="0"
                  max="10000"
                  onKeyDown={(event) => { if (['e', 'E', '+', '-', '.', ','].includes(event.key)) event.preventDefault(); }}
                  aria-invalid={Boolean((supplementAttempted || supplementTouched.elderly) && elderlyError)}
                  value={elderly}
                  onChange={(event) => {
                    setElderly(event.target.value);
                    setSupplementTouched((current) => ({ ...current, elderly: true }));
                    supplementKey.current = null;
                  }}
                  onBlur={() => setSupplementTouched((current) => ({ ...current, elderly: true }))}
                />
                {(supplementAttempted || supplementTouched.elderly) && elderlyError && <small className="field-error" role="alert">{elderlyError}</small>}
              </label>
            </div>
            <small>Xóa số trong ô nếu chưa rõ số lượng.</small>
            {(supplementAttempted || vulnerableTotalError) && vulnerableTotalError && <small className="field-error" role="alert">{vulnerableTotalError}</small>}
          </div>
          <label className="tracking-danger-toggle">
            <input
              type="checkbox"
              checked={danger}
              onChange={(event) => {
                setDanger(event.target.checked);
                supplementKey.current = null;
              }}
            />
            <span>Có nguy hiểm đến tính mạng</span>
          </label>
          <section className="tracking-location-edit">
            <h3 className="section-heading">Thay đổi vị trí cần hỗ trợ{changedPoint ? ' · Đã chọn vị trí mới' : ''}</h3>
            <p>Chỉ dùng vị trí hiện tại nếu bạn đang ở nơi cần hỗ trợ. Khi báo hộ, chọn vị trí của người cần hỗ trợ trên bản đồ.</p>
            <button type="button" className="button secondary" onClick={locateSupplement}>
              Dùng vị trí hiện tại
            </button>
            <LocationPicker
              initiallyOpen hideToggle
              value={supplementPoint}
              onSelect={(point) => {
                locationAttempt.current++;
                setSupplementPoint(point ?? baseline.location);
                setGpsAccuracy(null);
                setGpsCapturedAt(null);
                supplementKey.current = null;
              }}
            />
          </section>
          <section className="tracking-evidence-section" aria-label="Ảnh và video hiện trường">
            <h3>Ảnh và video đã gửi</h3>
            {evidence.length > 0
              ? <EvidenceGallery items={evidence} requestOptions={{ headers: headers(code) }} />
              : <p>Chưa có ảnh hoặc video hiện trường.</p>}
          </section>
          <div className="tracking-evidence-section">
            <h3>Bổ sung ảnh hoặc video · Người báo đã gửi {evidence.length}/5 tệp</h3>
            <p>Người báo được gửi tối đa 5 tệp với tổng dung lượng 100 MB. Minh chứng của đội được tính riêng.</p>
            {full && <p>Đã đạt giới hạn số tệp hoặc dung lượng của người báo.</p>}
            <MediaPicker aria-label="Chọn ảnh hoặc video bổ sung"
                disabled={full || busy}
                ref={fileInputRef}
                accept="image/jpeg,image/png,video/mp4"
                aria-invalid={Boolean(fileError)}
                aria-describedby={fileError ? 'sos-evidence-file-error' : undefined}
                onChange={(event) => {
                  setFile(event.target.files?.[0] || null);
                  fileKey.current = null;
                  setMessage('');
                }}
              />
            <SelectedFiles files={file ? [file] : []} onRemove={() => { setFile(null); if (fileInputRef.current) fileInputRef.current.value = ''; fileKey.current = null; }} />
            <p>Chỉ điều phối viên và người có quyền theo dõi SOS được xem tệp.</p>
            {fileError && <small className="field-error" id="sos-evidence-file-error" role="alert">{fileError}</small>}
          </div>
          </fieldset>
          </div>
          <div className="tracking-update-footer">
            {!hasSubmission && !busy && <small>Chưa có thay đổi để gửi.</small>}
            <button className="button" disabled={busy || !hasSubmission || supplementInvalid || Boolean(fileError)}>
              {busy ? 'Đang gửi…' : 'Gửi thông tin bổ sung'}
            </button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => setUpdating(false)}>Để sau</button>
          </div>
        </form>
      ) : (
        <p>Yêu cầu ở trạng thái hiện tại không nhận thông tin bổ sung.</p>
      )}
      {message && <p className="notice" role="status">{message}</p>}
      </DetailSurface>}
      {canClaim && !claimUnavailable && (
        <button className="button secondary" type="button" onClick={claim} disabled={busy}>
          Gắn yêu cầu với tài khoản
        </button>
      )}
      {message && !updating && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
    </section>
    </>
  );
}
