import { Dropdown } from '../../components/ui/Dropdown';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, newCommandKey, upload } from '../../api/client';
import { evidenceFileError } from '../../i18n/evidence';
import { SelectedFiles } from '../../components/ui/SelectedFiles';
import type { Me } from '../../auth/session';
import { me } from '../../auth/session';
import type { components as ResponseComponents } from '../../api/generated/response';
import { requestStatusLabel, timeLabel } from '../../i18n/labels';
import { LocationPicker } from '../../maps/LocationPicker';
import { SosWeatherAlerts, type PointWeather } from './SosWeatherAlerts';
import { Button } from '../../components/ui/Button';
import { confirmAction } from '../../components/confirmAction';
import { Card } from '../../components/ui/Card';
import { clearSosDraft, readSosDraft, writeSosDraft, type SosDraft } from './sosDraft';
import { shouldShowClientValidation } from './sosFormValidation';
import { getPhoneFormatError } from './contactPhone';

import { useIncidentCategories } from '../IncidentCategories';
type Created = ResponseComponents['schemas']['CreatedSelfRequest'] & { repeat_sos_warning?: boolean };
type Pending = {
  key: string;
  secret: string;
  body: Record<string, unknown>;
  path: string;
};
function secret32(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}
const recentSosKey = 'c48-recent-sos-location';
function isRecentSamePlace(actor: string, longitude: number, latitude: number): boolean {
  try {
    const saved = JSON.parse(sessionStorage.getItem(recentSosKey) || 'null') as { actor?: string; longitude?: number; latitude?: number; at?: number } | null;
    return saved?.actor === actor && typeof saved.at === 'number' && Date.now() - saved.at < 3 * 60_000 &&
      Math.abs((saved.longitude ?? Infinity) - longitude) < 0.001 && Math.abs((saved.latitude ?? Infinity) - latitude) < 0.001;
  } catch { return false; }
}

/** Shown when the request never reached the server; the same idempotency key is reused on the next press. */
const OFFLINE_SUBMIT_MESSAGE = 'Mất kết nối, chưa xác nhận được kết quả gửi SOS. Nội dung đã được giữ lại. Khi có mạng, hãy bấm “Gửi yêu cầu SOS” để thử lại.';

export function SosForm({
  user,
  onConfirmed,
  onTrack,
}: {
  user: Me | null;
  onConfirmed?: (receipt: Created) => void;
  onTrack?: (code: string) => void;
}) {
  const [copyMessage, setCopyMessage] = useState('');
  async function copyReceipt(value: string) {
    try { await navigator.clipboard.writeText(value); setCopyMessage('Đã sao chép. Hãy lưu ở nơi riêng tư.'); }
    catch { setCopyMessage('Không sao chép được. Hãy chọn và sao chép mã bằng tay.'); }
  }
  const [initialDraft] = useState(() => readSosDraft(user?.id));
  const [restored, setRestored] = useState(Boolean(initialDraft));
  const [mode, setMode] = useState<'SELF' | 'PROXY'>(initialDraft?.mode ?? 'SELF');
  const catalog = useIncidentCategories();
  const [category, setCategory] = useState(initialDraft?.category === 'UNKNOWN' ? 'OTHER' : initialDraft?.category ?? '');
  const [reportedIncident, setReportedIncident] = useState('');
  const [description, setDescription] = useState(initialDraft?.description ?? '');
  const [people, setPeople] = useState(initialDraft?.people ?? '');
  const [children, setChildren] = useState(initialDraft?.children ?? '');
  const [elderly, setElderly] = useState(initialDraft?.elderly ?? '');
  const [name, setName] = useState(initialDraft?.name ?? user?.display_name ?? '');
  const [phone, setPhone] = useState(initialDraft?.phone ?? '');
  const [beneficiaryPhone, setBeneficiaryPhone] = useState(initialDraft?.beneficiaryPhone ?? '');
  const [alternateName, setAlternateName] = useState(initialDraft?.alternateName ?? '');
  const [alternatePhone, setAlternatePhone] = useState(initialDraft?.alternatePhone ?? '');
  const [danger, setDanger] = useState(initialDraft?.danger ?? false);
  const [needsRescue, setNeedsRescue] = useState(initialDraft?.needsRescue ?? true);
  const [needsRelief, setNeedsRelief] = useState(initialDraft?.needsRelief ?? false);
  const [reliefItems, setReliefItems] = useState(initialDraft?.reliefItems ?? '');
  const [longitude, setLongitude] = useState(initialDraft?.longitude ?? '');
  const [latitude, setLatitude] = useState(initialDraft?.latitude ?? '');
  const [mapWeather, setMapWeather] = useState<PointWeather | null>(null);
  const [source, setSource] = useState<'MANUAL_PIN' | 'GPS'>('MANUAL_PIN');
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [captured, setCaptured] = useState<string | null>(null);
  const [relationship, setRelationship] = useState(initialDraft?.relationship ?? '');
  const [informationSource, setInformationSource] = useState(initialDraft?.informationSource ?? '');
  const [situationAt, setSituationAt] = useState(initialDraft?.situationAt ?? '');
  const [contactability, setContactability] = useState(initialDraft?.contactability ?? 'UNKNOWN');
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [attempted, setAttempted] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [fileMessage, setFileMessage] = useState('');
  const [uploadReport, setUploadReport] = useState('');
  const pending = useRef<Pending | null>(null);
  const locationAttempt = useRef(0);
  useEffect(() => () => { locationAttempt.current += 1; }, []);

  useEffect(() => {
    if (created) return;
    const draft: SosDraft = {
      mode, category, description, people, children, elderly, name, phone,
      beneficiaryPhone, alternateName, alternatePhone, danger, needsRescue, needsRelief, reliefItems,
      longitude, latitude, relationship, informationSource, situationAt, contactability,
    };
    const hasInput = Object.entries(draft).some(([field, value]) =>
      !['mode', 'danger', 'needsRescue', 'needsRelief', 'contactability'].includes(field) && Boolean(value)) ||
      mode === 'PROXY' || danger || !needsRescue || needsRelief || contactability !== 'UNKNOWN';
    if (hasInput) writeSosDraft(user?.id, draft);
    else clearSosDraft(user?.id);
  }, [user?.id, created, mode, category, description, people, children, elderly, name, phone,
    beneficiaryPhone, alternateName, alternatePhone, danger, needsRescue, needsRelief, reliefItems,
    longitude, latitude, relationship, informationSource, situationAt, contactability]);

  function discardDraft() {
    locationAttempt.current += 1;
    setLocating(false);
    clearSosDraft(user?.id);
    setRestored(false);
    setMode('SELF'); setCategory(''); setReportedIncident(''); setDescription(''); setPeople(''); setChildren('');
    setElderly(''); setName(user?.display_name ?? ''); setPhone(''); setBeneficiaryPhone('');
    setAlternateName(''); setAlternatePhone(''); setDanger(false); setNeedsRescue(true);
    setNeedsRelief(false); setReliefItems(''); setLongitude(''); setLatitude(''); setSource('MANUAL_PIN');
    setMapWeather(null);
    setAccuracy(null); setCaptured(null); setRelationship(''); setInformationSource('');
    setSituationAt(''); setContactability('UNKNOWN');
    setError(''); setFieldError(null); setTouched({}); setAttempted(false);
    pending.current = null;
  }

  function locate() {
    const attempt = ++locationAttempt.current;
    if (!navigator.geolocation) {
      setError('Trình duyệt không hỗ trợ xác định vị trí. Hãy chọn vị trí cần hỗ trợ trên bản đồ.');
      return;
    }
    setLocating(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => {
        if (attempt !== locationAttempt.current) return;
        setLocating(false);
        setTouched((current) => ({ ...current, location: true }));
        setLongitude(String(coords.longitude));
        setLatitude(String(coords.latitude));
        setMapWeather(null);
        setAccuracy(coords.accuracy);
        setCaptured(new Date(timestamp).toISOString());
        setSource('GPS');
        setFieldError(null);
        setError('');
        pending.current = null;
      },
      () => {
        if (attempt !== locationAttempt.current) return;
        setLocating(false);
        setError('Không thể lấy vị trí. Hãy chọn vị trí cần hỗ trợ trên bản đồ.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }
  function chooseMapPoint(point: { longitude: number; latitude: number } | null) {
    locationAttempt.current += 1;
    setTouched((current) => ({ ...current, location: true }));
    setLongitude(point ? String(point.longitude) : '');
    setLatitude(point ? String(point.latitude) : '');
    setMapWeather(null);
    setSource('MANUAL_PIN');
    setAccuracy(null);
    setCaptured(null);
    setFieldError(null);
    setError('');
    pending.current = null;
  }
  function getClientErrors(): Record<string, string> {
    const errors: Record<string, string> = {};
    if (category === 'OTHER' && !/[\p{L}\p{N}]/u.test(reportedIncident)) errors.reportedIncident = 'Hãy nhập tên sự cố.';
    if (!category) errors.category = 'Loại sự cố là bắt buộc.';
    if (description.trim().length > 2000) errors.description = 'Mô tả tình huống không được vượt quá 2.000 ký tự.';
    if (needsRelief && reliefItems.trim().length > 500) errors.reliefItems = 'Vật phẩm cần hỗ trợ không được vượt quá 500 ký tự.';
    if (name.length > 200) errors.name = 'Họ tên người báo không được vượt quá 200 ký tự.';
    if (mode === 'SELF' && !user && !phone.trim())
      errors.phone = 'Số điện thoại liên hệ là bắt buộc khi gửi SOS ẩn danh.';
    const contactPhones = mode === 'PROXY' ? { phone, beneficiaryPhone, alternatePhone } : { phone };
    for (const [field, value] of Object.entries(contactPhones)) {
      if (!value.trim()) continue;
      const error = value.length > 32 ? 'Số điện thoại không được vượt quá 32 ký tự.' : getPhoneFormatError(value);
      if (error) errors[field] = error;
    }
    const lon = Number(longitude), lat = Number(latitude);
    if (!longitude || !latitude) errors.location = mode === 'PROXY'
      ? 'Chọn địa chỉ hoặc đặt ghim tại nơi người thân cần hỗ trợ.'
      : 'Vui lòng chọn vị trí cần hỗ trợ trên bản đồ hoặc bấm GPS của tôi.';
    else if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)
      errors.location = 'Vị trí cần hỗ trợ không hợp lệ.';
    if (people && Number(people) < 0) errors.people = 'Số người không được là số âm.';
    else if (people && (!Number.isInteger(Number(people)) || Number(people) < 1 || Number(people) > 10000))
      errors.people = 'Số người cần hỗ trợ phải từ 1 đến 10.000.';
    if (children && (!Number.isInteger(Number(children)) || Number(children) < 0 || Number(children) > 10000))
      errors.children = 'Số trẻ em phải từ 0 đến 10.000.';
    if (elderly && (!Number.isInteger(Number(elderly)) || Number(elderly) < 0 || Number(elderly) > 10000))
      errors.elderly = 'Số người cao tuổi phải từ 0 đến 10.000.';
    if (people && Number(children || 0) + Number(elderly || 0) > Number(people))
      errors.people = 'Tổng số trẻ em và người cao tuổi không được lớn hơn tổng số người.';
    if (!needsRescue && !needsRelief) errors.needs = 'Nhu cầu cần hỗ trợ là bắt buộc.';
    if (mode === 'PROXY') {
      if (!user) errors.mode = 'Vui lòng đăng nhập để báo hộ.';
      if (relationship.length > 100) errors.relationship = 'Quan hệ không được vượt quá 100 ký tự.';
      if (informationSource.length > 500) errors.informationSource = 'Nguồn thông tin không được vượt quá 500 ký tự.';
      if (situationAt && !Number.isFinite(new Date(situationAt).getTime()))
        errors.situationAt = 'Thời điểm biết tình hình không hợp lệ.';
      else if (situationAt && new Date(situationAt).getTime() > Date.now())
        errors.situationAt = 'Thời điểm biết tình hình không được ở trong tương lai.';
      if (alternateName.length > 200) errors.alternateName = 'Tên người liên hệ thay thế không được vượt quá 200 ký tự.';
      if (alternatePhone.trim() && !alternateName.trim()) errors.alternateName = 'Tên người liên hệ thay thế là bắt buộc.';
    }
    return errors;
  }
  const clientErrors = getClientErrors();
  const reporterPhoneRequired = mode === 'SELF' && !user;
  /** Counts are whole people: keep exponent, sign and decimal keys out of the number inputs. */
  const blockNonInteger = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (['e', 'E', '+', '-', '.', ','].includes(event.key)) event.preventDefault();
  };
  function build(): Pending {
    const invalid = (field: string, message: string): never => {
      throw Object.assign(new Error(message), { field });
    };
    const lon = Number(longitude),
      lat = Number(latitude);
    const errors = getClientErrors();
    const firstError = Object.entries(errors)[0];
    if (firstError) invalid(firstError[0], firstError[1]);
    const location = {
      type: 'Point',
      coordinates: [lon, lat],
      source,
      ...(source === 'GPS' ? { accuracy_m: accuracy, captured_at: captured } : {}),
    };
    const body: Record<string, unknown> = {
      incident_category_code: category,
      ...(category === 'OTHER' ? { reported_incident: reportedIncident.trim() } : {}),
      location,
      reporter_declared_danger: danger,
      needs_rescue: needsRescue,
      needs_relief_supplies: needsRelief,
      ...(needsRelief && reliefItems.trim() ? { relief_items_text: reliefItems.trim() } : {}),
      ...(description.trim() ? { description: description.trim() } : {}),
      ...(people ? { people_affected: Number(people) } : {}),
      ...(children ? { children_count: Number(children) } : {}),
      ...(elderly ? { elderly_count: Number(elderly) } : {}),
      ...(name.trim() ? { reporter_name: name.trim() } : {}),
      ...(phone.trim() ? { reporter_contact_phone: phone.trim() } : {}),
    };
    if (mode === 'PROXY')
      Object.assign(body, {
        ...(relationship.trim() ? { relationship: relationship.trim() } : {}),
        ...(informationSource.trim() ? { information_source: informationSource.trim() } : {}),
        ...(situationAt ? { last_known_situation_at: new Date(situationAt).toISOString() } : {}),
        contactability,
        ...(beneficiaryPhone.trim() ? { beneficiary_contact_phone: beneficiaryPhone.trim() } : {}),
        ...(alternateName.trim() ? { alternate_contact: {
          name: alternateName.trim(),
          ...(alternatePhone.trim() ? { phone: alternatePhone.trim() } : {}),
        } } : {}),
      });
    return {
      key: newCommandKey(),
      secret: mode === 'SELF' && !user ? secret32() : '',
      body,
      path: mode === 'PROXY' ? '/requests/proxy' : '/requests',
    };
  }
  function focusField(field: string) {
    requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(`[data-sos-field="${field}"]`);
      target?.scrollIntoView({ block: 'center' });
      target?.focus({ preventScroll: true });
    });
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setAttempted(true);
    setError('');
    setFieldError(null);
    const errors = getClientErrors();
    if (Object.keys(errors).length) {
      const [field, message] = Object.entries(errors)[0];
      setFieldError({ field, message });
      focusField(field);
      return;
    }
    if (mode === 'SELF' && isRecentSamePlace(user?.id ?? 'guest', Number(longitude), Number(latitude)) &&
      !await confirmAction('Bạn vừa gửi một SOS gần vị trí này. Nếu là cùng tình huống, hãy dùng mã theo dõi đã nhận. Chỉ gửi tiếp khi có tình huống mới.', { title: 'Kiểm tra SOS vừa gửi', tone: 'warning' })) return;
    setBusy(true);
    try {
      const command = pending.current || build();
      pending.current = command;
      // A web session can expire while the citizen is filling in the form.
      // Response otherwise sees an anonymous SELF request without a guest secret
      // and returns TRACKING_SECRET_INVALID, which obscures the real problem.
      if (user) {
        const activeUser = await me();
        if (activeUser.id !== user.id) {
          throw new Error('Tài khoản đăng nhập đã thay đổi. Vui lòng tải lại trang và kiểm tra yêu cầu trước khi gửi.');
        }
      }
      const result = await api<Created>('response', command.path, {
        method: 'POST',
        body: command.body,
        idempotencyKey: command.key,
        headers: command.secret ? { 'X-Tracking-Secret': command.secret } : {},
      });
      clearSosDraft(user?.id);
      if (mode === 'SELF') {
        try { sessionStorage.setItem(recentSosKey, JSON.stringify({ actor: user?.id ?? 'guest', longitude: Number(longitude), latitude: Number(latitude), at: Date.now() })); } catch { /* Private browsing can disable session storage. */ }
      }
      setCreated(result);
      if (files.length) {
        let failed = 0;
        for (const file of files) {
          try {
            await upload('response', `/requests/${result.id}/evidence`, file, {
              headers: { 'X-Tracking-Code': result.tracking_code },
              idempotencyKey: newCommandKey(),
            });
          } catch { failed += 1; }
        }
        setUploadReport(failed
          ? `Đã gửi SOS nhưng ${failed}/${files.length} tệp chưa tải lên được. Bạn có thể bổ sung tệp trong mục Theo dõi SOS.`
          : `Đã tải lên ${files.length} tệp minh chứng.`);
        setFiles([]);
      }
      onConfirmed?.(result);
      pending.current = null;
    } catch (cause) {
      if (cause instanceof Error && 'field' in cause && typeof cause.field === 'string') {
        setFieldError({ field: cause.field, message: cause.message });
        focusField(cause.field);
      } else if (cause instanceof ApiError && cause.fieldErrors.reporter_contact_phone?.includes('PHONE_REQUIRED_FOR_GUEST')) {
        const message = 'Số điện thoại liên hệ là bắt buộc khi gửi SOS ẩn danh.';
        setFieldError({ field: 'phone', message });
        focusField('phone');
      } else {
        const offline = cause instanceof ApiError && cause.code === 'NETWORK_UNAVAILABLE';
        setError(offline ? OFFLINE_SUBMIT_MESSAGE : cause instanceof ApiError && cause.code === 'TRACKING_SECRET_INVALID'
          ? user
            ? 'Phiên đăng nhập có thể đã hết hạn. Vui lòng đăng nhập lại rồi gửi yêu cầu.'
            : 'Không thể xác nhận yêu cầu gửi SOS. Vui lòng tải lại trang rồi thử lại.'
          : cause instanceof Error ? cause.message : 'Chưa gửi được yêu cầu. Vui lòng thử lại.');
      }
    } finally {
      setBusy(false);
    }
  }
  const fieldMessage = (field: string) => {
    const message = fieldError?.field === field ? fieldError.message : clientErrors[field];
    return message && shouldShowClientValidation(attempted, Boolean(touched[field]))
      ? <span className="sos-field-error" role="alert">{message}</span>
      : null;
  };
  const fieldInvalid = (field: string) =>
    fieldError?.field === field || Boolean(shouldShowClientValidation(attempted, Boolean(touched[field])) && clientErrors[field]);
  if (created)
    return (
      <section className="card confirmation sos-confirmation" role="status">
        <div className="sos-confirmation-heading">
          <span className="sos-confirmation-icon" aria-hidden="true">✓</span>
          <h2>Yêu cầu đã được tiếp nhận</h2>
        </div>
        <div className="sos-tracking-receipt"><div><span>Mã theo dõi</span><strong>{created.tracking_code}</strong></div><button type="button" className="button secondary" onClick={() => copyReceipt(created.tracking_code)}>Sao chép mã</button></div>
        <p className="sos-confirmation-meta"><span>Trạng thái: <strong>{requestStatusLabel(created.status)}</strong></span><span>Tiếp nhận lúc {timeLabel(created.received_at)}</span></p>
        {created.repeat_sos_warning && <p className="notice warning">Số điện thoại này vừa gửi một SOS gần vị trí trên. Nếu cùng tình huống, hãy cập nhật yêu cầu đã gửi để tránh trùng lặp.</p>}
        <p>
          Lưu mã để theo dõi và cập nhật tình hình. Nếu cần công an hỗ trợ khẩn cấp, hãy <a href="tel:113">gọi 113</a>.
        </p>
        {copyMessage && <p role="status">{copyMessage}</p>}
        {busy && files.length > 0 && <p role="status" className="notice">SOS đã được tiếp nhận. Đang tải tệp minh chứng…</p>}
        {uploadReport && <p role="status" className="notice">{uploadReport}</p>}
        <div className="sos-confirmation-actions">
          {onTrack && (
            <button type="button" className="button" disabled={busy} onClick={() => onTrack(created.tracking_code)}>
              Theo dõi tiến độ
            </button>
          )}
          <button type="button" className="button secondary" disabled={busy} onClick={() => {
            discardDraft(); setCreated(null); setUploadReport(''); setCopyMessage('');
          }}>Gửi SOS khác</button>
        </div>
      </section>
    );
  return (
    <form className="form-stack sos-form" onSubmit={submit} onBlurCapture={(event) => {
      const field = (event.target as HTMLElement).dataset.sosField;
      // The category list is a custom dropdown: its focus moves while it opens, which is not a skipped field.
      if (field && field !== 'category') setTouched((current) => ({ ...current, [field]: true }));
    }} onChange={(event) => {
      const field = (event.target as HTMLElement).dataset.sosField;
      if (field) setTouched((current) => ({ ...current, [field]: true }));
      setFieldError(null);
      setError('');
      pending.current = null;
    }} noValidate>
      {restored && <div className="notice warning sos-draft-banner">
        <span role="status"><strong>Đã khôi phục bản nháp chưa gửi.</strong> Kiểm tra lại tình huống và vị trí trước khi gửi.</span>
        <button type="button" className="button secondary" onClick={discardDraft}>Bỏ bản nháp</button>
      </div>}
      <div className="sos-layout">
        <div className="sos-col-map">
          <Card className="sos-location-card" id="sos-location" aria-labelledby="sos-location-title" data-sos-field="location" tabIndex={-1}>
            <h2 id="sos-location-title" className="visually-hidden">Vị trí cần hỗ trợ</h2>
            {fieldMessage('location')}
            {mode === 'PROXY' && <p className="sos-field-help">Đặt ghim tại vị trí của gia đình cần hỗ trợ.</p>}
            <LocationPicker
              selectOnPick
              initiallyOpen
              onLocate={mode === 'SELF' ? locate : undefined}
              locating={locating}
              value={longitude && latitude ? { longitude: Number(longitude), latitude: Number(latitude) } : null}
              onSelect={chooseMapPoint}
              weather={mapWeather ? {
                rain24hMm: mapWeather.rain_24h_mm,
                maxGustKmh: mapWeather.max_gust_kmh,
              } : null}
            />
            {longitude && latitude && Number.isFinite(Number(longitude)) && Number.isFinite(Number(latitude)) && (
              <SosWeatherAlerts point={{ longitude: Number(longitude), latitude: Number(latitude) }} onWeatherChange={setMapWeather} />
            )}
          </Card>
        </div>
        <div className="sos-col-form">
          <Card className="sos-step-card" aria-labelledby="sos-situation-title">
            <h2 id="sos-situation-title" className="visually-hidden">Tình huống</h2>
            {user && (
              <fieldset className="sos-request-mode">
                <legend>Bạn gửi SOS cho ai?</legend>
                <label className="radio">
                  <input
                    type="radio"
                    checked={mode === 'SELF'}
                    onChange={() => {
                      setMode('SELF');
                      pending.current = null;
                    }}
                  />
                  <span><strong>Chính tôi</strong><small>Tôi ở hiện trường</small></span>
                </label>
                <label className="radio">
                  <input
                    type="radio"
                    checked={mode === 'PROXY'}
                    onChange={() => {
                      setMode('PROXY');
                      locationAttempt.current += 1;
                      if (source === 'GPS') {
                        setLongitude(''); setLatitude(''); setAccuracy(null); setCaptured(null); setSource('MANUAL_PIN');
                      }
                      pending.current = null;
                    }}
                  />
                  <span><strong>Người thân</strong><small>Tôi không ở đó</small></span>
                </label>
              </fieldset>
            )}
              <label>
                <span>Loại sự cố <span className="required-mark" aria-hidden="true">*</span></span>
                <Dropdown
                  data-sos-field="category"
                  aria-invalid={fieldInvalid('category')}
                  required
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    if (e.target.value !== 'OTHER') setReportedIncident('');
                    setTouched((current) => ({ ...current, category: true }));
                    pending.current = null;
                  }}
                >
                  <option value="">Chọn loại sự cố</option>
                  {catalog.items.map(({ code, display_name: title }) => (
                    <option key={code} value={code}>
                      {title}
                    </option>
                  ))}
                  <option value="OTHER">+ Nhập loại sự cố</option>
                </Dropdown>
                {fieldMessage('category')}
              </label>
            {catalog.failed && <small role="alert">Chưa tải được danh mục. Bạn có thể nhập tên sự cố trực tiếp.</small>}
            {category === 'OTHER' && <label>Tên sự cố *
              <input required maxLength={60} autoComplete="off" placeholder="Ví dụ: Vỡ đê" value={reportedIncident}
                data-sos-field="reportedIncident" aria-invalid={fieldInvalid('reportedIncident')}
                onChange={e => { setReportedIncident(e.target.value); pending.current = null; }} />
              <small>Tên này chỉ dùng cho SOS hiện tại.</small>
              <small className="sos-char-count">{reportedIncident.length}/60 ký tự</small>
              {fieldMessage('reportedIncident')}
            </label>}
            <label className="sos-danger-check">
              <span className="sos-danger-symbol" aria-hidden="true">!</span>
              <span className="sos-danger-copy"><strong>Có ai đang bị đe dọa tính mạng?</strong></span>
              <input
                type="checkbox"
                checked={danger}
                onChange={(e) => {
                  setDanger(e.target.checked);
                  pending.current = null;
                }}
              />
            </label>
            <fieldset className="sos-needs" aria-invalid={fieldInvalid('needs')}>
              <legend>Bạn cần hỗ trợ gì? <span className="required-mark" aria-hidden="true">*</span></legend>
              <label className="radio">
                <input
                  type="checkbox"
                  data-sos-field="needs"
                  checked={needsRescue}
                  onChange={(e) => {
                    setNeedsRescue(e.target.checked);
                    pending.current = null;
                  }}
                />{' '}
                Đội cứu hộ đến tận nơi
              </label>
              <label className="radio">
                <input
                  type="checkbox"
                  data-sos-field="needs"
                  checked={needsRelief}
                  onChange={(e) => {
                    setNeedsRelief(e.target.checked);
                    pending.current = null;
                  }}
                />{' '}
                Nhu yếu phẩm
              </label>
              {fieldMessage('needs')}
            </fieldset>
            <label>
              <span>Mô tả tình hình</span>
              <textarea
                data-sos-field="description"
                maxLength={2000}
                rows={2}
                aria-invalid={fieldInvalid('description')}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  pending.current = null;
                }}
                placeholder="Mô tả ngắn tình trạng và điều cần hỗ trợ"
              />
              {description && <small className="sos-char-count">{description.trim().length.toLocaleString('vi-VN')}/2.000 ký tự</small>}
              {fieldMessage('description')}
            </label>
            {needsRelief && <label className="sos-relief-items">
              Vật phẩm cần hỗ trợ
              <textarea
                data-sos-field="reliefItems"
                rows={2}
                maxLength={501}
                value={reliefItems}
                aria-invalid={fieldInvalid('reliefItems')}
                aria-describedby="sos-relief-items-help"
                onChange={(event) => { setReliefItems(event.target.value); pending.current = null; }}
                placeholder="Ví dụ: nước uống, mì gói, chăn, thuốc"
              />
              <small id="sos-relief-items-help" className={reliefItems ? 'visually-hidden' : 'sos-field-help'}>
                Ví dụ: nước uống, mì gói, chăn.
              </small>
              {reliefItems.length > 0 && <small className={`sos-char-count${reliefItems.trim().length > 500 ? ' is-over' : ''}`}>{reliefItems.trim().length}/500 ký tự</small>}
              {!description.trim() && reliefItems.trim().length >= 50 && (
                <small className="sos-field-help" role="status">Nếu có người gặp nguy hiểm, hãy mô tả tình hình ở ô phía trên.</small>
              )}
              {fieldMessage('reliefItems')}
            </label>}
            <label key={mode}>
              {mode === 'PROXY' ? 'Số điện thoại người báo hộ' : 'Số điện thoại liên hệ'}
              {reporterPhoneRequired && <span className="required-mark" aria-hidden="true"> *</span>}
              <input
                data-sos-field="phone"
                aria-invalid={fieldInvalid('phone')}
                required={reporterPhoneRequired}
                type="tel"
                maxLength={33}
                inputMode="tel"
                title="Nhập 8–15 chữ số; có thể thêm dấu + ở đầu"
                placeholder="Ví dụ: 0912345678"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  pending.current = null;
                }}
              />
              {fieldMessage('phone')}
            </label>
          </Card>
          <section className="sos-optional">
            <h3 className="section-heading">Thông tin bổ sung <span>Không bắt buộc</span></h3>
            <div className="sos-optional-content">
              <label>
                Họ tên người báo
                <input
                  data-sos-field="name"
                  aria-invalid={fieldInvalid('name')}
                  value={name}
                  maxLength={201}
                  onChange={(e) => {
                    setName(e.target.value);
                    pending.current = null;
                  }}
                />
                {fieldMessage('name')}
              </label>
              <div className="sos-people-counts">
                <label className="sos-people-counts__total">
                  Số người cần hỗ trợ
                  <input
                    data-sos-field="people"
                    aria-label="Số người cần hỗ trợ"
                    aria-invalid={fieldInvalid('people')}
                    inputMode="numeric"
                    step="1"
                    onKeyDown={blockNonInteger}
                    type="number"
                    min="1"
                    max="10000"
                    placeholder="Từ 1 đến 10.000"
                    value={people}
                    onChange={(e) => {
                      setPeople(e.target.value);
                      pending.current = null;
                    }}
                  />
                  {fieldMessage('people')}
                </label>
                <div className="sos-demographic-counts">
                  <label>
                    Trẻ em
                    <input
                      data-sos-field="children"
                      aria-invalid={fieldInvalid('children')}
                      inputMode="numeric"
                      step="1"
                      onKeyDown={blockNonInteger}
                      type="number"
                      min="0"
                      max="10000"
                      placeholder="Từ 0 đến 10.000"
                      value={children}
                      onChange={(e) => {
                        setChildren(e.target.value);
                        pending.current = null;
                      }}
                    />
                    {fieldMessage('children')}
                  </label>
                  <label>
                    Người cao tuổi
                    <input
                      data-sos-field="elderly"
                      aria-invalid={fieldInvalid('elderly')}
                      inputMode="numeric"
                      step="1"
                      onKeyDown={blockNonInteger}
                      type="number"
                      min="0"
                      max="10000"
                      placeholder="Từ 0 đến 10.000"
                      value={elderly}
                      onChange={(e) => {
                        setElderly(e.target.value);
                        pending.current = null;
                      }}
                    />
                    {fieldMessage('elderly')}
                  </label>
                </div>
              </div>
              <label className="sos-upload-field">
                Ảnh hoặc video hiện trường (tối đa 5 tệp)
                <span className="sos-upload-control">
                  <input type="file" multiple accept="image/jpeg,image/png,video/mp4"
                    onChange={(e) => {
                      const incoming = Array.from(e.target.files ?? []);
                      const unique = incoming.filter(file => !files.some(old => old.name === file.name && old.size === file.size && old.lastModified === file.lastModified));
                      const chosen = [...files, ...unique].slice(0, 5);
                      const problem = chosen.map(evidenceFileError).find(Boolean) ?? '';
                      setFileMessage(problem || (files.length + unique.length > 5 ? 'Chỉ nhận tối đa 5 tệp; các tệp thừa đã bị bỏ qua.' : ''));
                      if (!problem) setFiles(chosen);
                      e.target.value = '';
                    }} />
                  <span className="sos-upload-button"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4m0 0-4 4m4-4 4 4" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>Chọn tệp</span>
                  <span className="sos-upload-status" aria-live="polite">{files.length ? `Đã chọn ${files.length}/5 tệp` : 'Chưa chọn tệp'}</span>
                </span>
                {fileMessage && <span className="sos-field-error" role="alert">{fileMessage}</span>}
              </label>
              {files.length > 0 && <SelectedFiles files={files} onRemove={(index) => { setFiles((current) => current.filter((_, position) => position !== index)); setFileMessage(''); }} />}
            </div>
          </section>
          {mode === 'PROXY' && (
            <section className="sos-optional">
              <h3 className="section-heading">Thông tin báo hộ và liên hệ bổ sung <span>Không bắt buộc</span></h3>
              <div className="sos-optional-content sos-proxy-fields" data-static-label>
                <label>
                  <span>Quan hệ với người cần giúp</span>
                  <input data-sos-field="relationship" maxLength={101} aria-invalid={fieldInvalid('relationship')} value={relationship}
                    onChange={(e) => { setRelationship(e.target.value); pending.current = null; }} />
                  {fieldMessage('relationship')}
                </label>
                <label>
                  <span>Nguồn thông tin</span>
                  <input data-sos-field="informationSource" maxLength={501} aria-invalid={fieldInvalid('informationSource')} value={informationSource}
                    onChange={(e) => { setInformationSource(e.target.value); pending.current = null; }} />
                  {fieldMessage('informationSource')}
                </label>
                <label>
                  <span>Thời điểm biết tình hình</span>
                  <input data-sos-field="situationAt" aria-invalid={fieldInvalid('situationAt')} type="datetime-local" value={situationAt}
                    onChange={(e) => { setSituationAt(e.target.value); pending.current = null; }} />
                  {fieldMessage('situationAt')}
                </label>
                <label>
                  <span>Khả năng liên hệ</span>
                  <Dropdown aria-label="Khả năng liên hệ" value={contactability} onChange={(e) => { setContactability(e.target.value); pending.current = null; }}>
                    <option value="UNKNOWN">Chưa rõ</option>
                    <option value="REACHABLE">Có thể liên hệ</option>
                    <option value="UNREACHABLE">Không thể liên hệ</option>
                  </Dropdown>
                </label>
                <label className="sos-proxy-family">
                  <span>Số điện thoại gia đình cần hỗ trợ</span>
                  <input data-sos-field="beneficiaryPhone" aria-invalid={fieldInvalid('beneficiaryPhone')}
                    type="tel" inputMode="tel" maxLength={33} value={beneficiaryPhone}
                    onChange={(e) => { setBeneficiaryPhone(e.target.value); pending.current = null; }}
                    placeholder="Ví dụ: 0912345678" />
                  {fieldMessage('beneficiaryPhone')}
                </label>
                <label>
                  <span>Người liên hệ thay thế{Boolean(alternatePhone.trim()) && <> <span className="required-mark" aria-hidden="true">*</span></>}</span>
                  <input data-sos-field="alternateName" aria-invalid={fieldInvalid('alternateName')}
                    maxLength={201} value={alternateName}
                    onChange={(e) => { setAlternateName(e.target.value); pending.current = null; }} />
                  {fieldMessage('alternateName')}
                </label>
                <label>
                  <span>Số điện thoại thay thế</span>
                  <input data-sos-field="alternatePhone" aria-invalid={fieldInvalid('alternatePhone')}
                    type="tel" inputMode="tel" maxLength={33} value={alternatePhone}
                    onChange={(e) => { setAlternatePhone(e.target.value); pending.current = null; }}
                    placeholder="Ví dụ: 0912345678" />
                  {fieldMessage('alternatePhone')}
                </label>
              </div>
            </section>
          )}
          {error && (
            <p role="alert" className="notice error">{error}</p>
          )}
        </div>
      </div>
      <div className="sos-submit-bar">
        <Button
          type="submit"
          variant="emergency"
          size="lg"
          disabled={busy || Object.keys(clientErrors).length > 0}
          loading={busy}
        >
          {busy ? 'Đang gửi…' : 'Gửi yêu cầu SOS'}
        </Button>
      </div>
    </form>
  );
}
