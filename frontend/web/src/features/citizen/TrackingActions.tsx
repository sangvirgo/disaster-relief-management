import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, newCommandKey, upload } from '../../api/client';
import { EvidenceGallery } from '../../components/EvidenceGallery';
import { DetailSurface } from '../../components/DetailSurface';
import { Tabs } from '../../components/ui/Tabs';
import { MediaPicker } from '../../components/ui/MediaPicker';
import { useUnsavedWork } from '../../app/useUnsavedWork';
import { TrackingTimeline } from './TrackingTimeline';
import './tracking-workspace.css';
import { evidenceFileError } from '../../i18n/evidence';
import { SelectedFiles } from '../../components/ui/SelectedFiles';
import type { components as ResponseComponents } from '../../api/generated/response';
import { LocationPicker, type Point } from '../../maps/LocationPicker';
import { confirmAction } from '../../components/confirmAction';

type Tracking = ResponseComponents['schemas']['ReporterTracking'];
type Evidence = { id: string; state: string; size_bytes: number; created_at: string; detected_mime?: string };
const headers = (code: string) => ({
  'X-Tracking-Code': code.trim(),
});

export function TrackingActions({
  tracking,
  updating,
  setUpdating,
  code,
  canClaim,
  onUpdated,
}: {
  tracking: Tracking;
  updating: boolean;
  setUpdating: (value: boolean) => void;
  code: string;
  canClaim: boolean;
  onUpdated: () => Promise<void>;
}) {
  const [locationOpen, setLocationOpen] = useState(false);
  const [activity, setActivity] = useState('history');
  const [descriptionDraft, setDescription] = useState<string | null>(null);
  const description = descriptionDraft ?? tracking.current_description ?? '';
  const [people, setPeople] = useState('');
  const [danger, setDanger] = useState(false);
  const [supplementPoint, setSupplementPoint] = useState<Point | null>(null);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [gpsCapturedAt, setGpsCapturedAt] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const fileError = file ? evidenceFileError(file) : null;
  const [evidence, setEvidence] = useState<Evidence[]>(() => tracking.evidence ?? []);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [supplementTouched, setSupplementTouched] = useState<Record<string, boolean>>({});
  const [supplementAttempted, setSupplementAttempted] = useState(false);
  const supplementKey = useRef<string | null>(null);
  const fileKey = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const locationAttempt = useRef(0);
  useEffect(() => () => { locationAttempt.current++; }, []);
  useEffect(() => { setEvidence(tracking.evidence ?? []); }, [tracking.evidence]);
  const descriptionError = description.length > 2000 ? 'Mô tả mới không được vượt quá 2.000 ký tự.'
    : tracking.current_description?.trim() && !description.trim() ? 'Mô tả tình hình không được để trống.' : '';
  const peopleError = people && (!Number.isInteger(Number(people)) || Number(people) < 1 || Number(people) > 10000)
    ? 'Số người cần hỗ trợ phải là số nguyên từ 1 đến 10.000.' : '';
  const descriptionChanged = Boolean(description.trim() && description.trim() !== tracking.current_description?.trim());
  const hasSupplementChanges = Boolean(descriptionChanged || people || danger || supplementPoint);
  const hasSubmission = hasSupplementChanges || Boolean(file);
  const supplementInvalid = Boolean(descriptionError || peopleError);
  const descriptionDirty = descriptionDraft !== null && description.trim() !== (tracking.current_description ?? '').trim();
  useUnsavedWork(hasSubmission || descriptionDirty, 'Có thông tin SOS chưa gửi. Rời trang có thể làm mất nội dung này. Bạn vẫn muốn rời đi?');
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
        await api('response', `/requests/${tracking.id}/supplements`, {
          method: 'POST',
          headers: headers(code),
          idempotencyKey: supplementKey.current,
          body: {
            expected_version: tracking.version,
            ...(descriptionChanged ? { description: description.trim() } : {}),
            ...(people ? { people_affected: Number(people) } : {}),
            ...(danger ? { reporter_declared_danger: true } : {}),
            ...(supplementPoint ? { location: {
              type: 'Point', coordinates: [supplementPoint.longitude, supplementPoint.latitude],
              source: gpsCapturedAt ? 'GPS' : 'MANUAL_PIN',
              ...(gpsCapturedAt ? { accuracy_m: gpsAccuracy, captured_at: gpsCapturedAt } : {}),
            } } : {}),
          },
        });
        informationSaved = true;
        supplementKey.current = null;
        setDescription(null);
        setPeople('');
        setDanger(false);
        locationAttempt.current++;
        setSupplementPoint(null);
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
      setMessage(hasSupplementChanges ? 'Thông tin bổ sung đã được máy chủ tiếp nhận.' : 'Ảnh hoặc video hiện trường đã được máy chủ tiếp nhận.');
      try {
        await onUpdated();
      } catch {
        setMessage(
          'Máy chủ đã tiếp nhận thông tin bổ sung. Hãy tra cứu lại để xem trạng thái mới.'
        );
      }
      setUpdating(false);
      setLocationOpen(false);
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
        setMessage('Đã lấy vị trí hiện tại. Hãy kiểm tra trước khi gửi.');
      },
      () => { if (attempt === locationAttempt.current) setMessage('Không thể lấy vị trí hiện tại. Hãy thử tìm trên bản đồ.'); },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }
  async function claim() {
    if (
      !(await confirmAction(
        'Gắn yêu cầu này với tài khoản đang đăng nhập?'
      ))
    )
      return;
    setBusy(true);
    setMessage('');
    try {
      await api('response', '/requests/claim', {
        method: 'POST',
        body: { tracking_code: code.trim() },
        idempotencyKey: newCommandKey(),
      });
      setMessage(
        'Yêu cầu đã được gắn với tài khoản. Từ lần tra cứu tiếp theo, hãy dùng tài khoản của bạn.'
      );
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Chưa gắn được yêu cầu với tài khoản.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card tracking-activity">
      <div className="tracking-activity__toolbar">
        <Tabs items={[{ id: 'history', label: 'Lịch sử xử lý' }, { id: 'media', label: `Ảnh và video (${evidence.length})` }]} value={activity} onChange={setActivity} ariaLabel="Thông tin theo dõi SOS" idBase="tracking-activity" />
        {tracking.can_supplement && <button type="button" className="button" disabled={busy} onClick={() => setUpdating(true)}>{hasSubmission ? 'Tiếp tục cập nhật' : 'Cập nhật tình hình'}</button>}
      </div>
      <div role="tabpanel" id="tracking-activity-tabpanel" aria-labelledby={`tracking-activity-tab-${activity}`}>
        {activity === 'history' && <TrackingTimeline requestId={tracking.id} code={code} initial={tracking.timeline} olderCursor={tracking.cursor} />}
        {activity === 'media' && (evidence.length ? <EvidenceGallery items={evidence} requestOptions={{ headers: headers(code) }} /> : <div className="tracking-media-empty"><p>Chưa có ảnh hoặc video hiện trường.</p>{tracking.can_supplement && <button type="button" className="button secondary" onClick={() => setUpdating(true)}>Bổ sung ảnh hoặc video</button>}</div>)}
      </div>
      {updating && <DetailSurface modal open heading="Cập nhật tình hình SOS" label="Bổ sung thông tin SOS" className="tracking-update-dialog" canClose={() => !busy} onClose={() => setUpdating(false)}>
      {tracking.can_supplement ? (
        <form className="form-stack tracking-update-form" onSubmit={supplement} noValidate><fieldset disabled={busy}>
          <p className="muted">Chỉnh sửa thông tin đang ghi nhận. Điều phối viên sẽ rà soát các thay đổi.</p>
          <label>
            Mô tả tình hình cập nhật
            <textarea rows={4}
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
            <small>Giữ lại các chi tiết còn đúng. Mô tả sau chỉnh sửa sẽ được áp dụng khi điều phối viên chấp nhận.</small>
            {(supplementAttempted || supplementTouched.description) && descriptionError && <small className="field-error" role="alert">{descriptionError}</small>}
          </label>
          <div className="tracking-update-facts"><label>
            Số người cần hỗ trợ
            <input
              type="number"
              min="1"
              max="10000"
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
          <label className="tracking-danger-toggle">
            <input
              type="checkbox"
              checked={danger}
              onChange={(event) => {
                setDanger(event.target.checked);
                supplementKey.current = null;
              }}
            />
            <span>Có nguy hiểm tính mạng cần báo ngay</span>
          </label>
          </div>
          <details className="tracking-location-edit" open={locationOpen} onToggle={event => setLocationOpen(event.currentTarget.open)}>
            <summary>Thay đổi vị trí cần hỗ trợ{supplementPoint ? ' · Đã chọn vị trí mới' : ''}</summary>
            <p>Chỉ dùng vị trí hiện tại nếu bạn đang ở nơi cần hỗ trợ. Khi báo hộ, chọn vị trí của người cần hỗ trợ trên bản đồ.</p>
            <button type="button" className="button secondary" onClick={locateSupplement}>
              Dùng vị trí hiện tại
            </button>
            {locationOpen && <LocationPicker
              initiallyOpen hideToggle
              value={supplementPoint}
              onSelect={(point) => {
                locationAttempt.current++;
                setSupplementPoint(point);
                setGpsAccuracy(null);
                setGpsCapturedAt(null);
                supplementKey.current = null;
              }}
            />}
            {supplementPoint && (
              <p role="status">
                Tọa độ đã chọn: {supplementPoint.latitude.toFixed(6)},{' '}
                {supplementPoint.longitude.toFixed(6)}
              </p>
            )}
          </details>
          <div className="tracking-evidence-section">
            <h3>Ảnh và video hiện trường (nếu có)</h3>
            <p>Chỉ điều phối viên và người có quyền theo dõi SOS được xem các tệp này.</p>
            <MediaPicker aria-label="Chọn ảnh hoặc video bổ sung"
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
            {fileError && <small className="field-error" id="sos-evidence-file-error" role="alert">{fileError}</small>}
          </div>
          </fieldset><div className="tracking-update-footer"><button
            className="button"
            disabled={busy || !hasSubmission || supplementInvalid || Boolean(fileError)}
          >
            {busy ? 'Đang gửi…' : 'Gửi thông tin bổ sung'}
          </button><button type="button" className="button secondary" disabled={busy} onClick={() => setUpdating(false)}>Để sau</button></div>
        </form>
      ) : (
        <p>Yêu cầu ở trạng thái hiện tại không nhận thông tin bổ sung.</p>
      )}
      {message && <p className="notice" role="status">{message}</p>}
      </DetailSurface>}
      {canClaim && (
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
  );
}
