import { useEffect, useRef, useState } from 'react';
import { ApiError, newCommandKey, upload, type RequestOptions, type Service } from '../api/client';
import { useUnsavedWork } from '../app/useUnsavedWork';
import { evidenceFileError } from '../i18n/evidence';
import { EvidenceGallery, type EvidenceMedia } from './EvidenceGallery';
import { LocalMediaPreview, MediaPicker } from './ui/MediaPicker';

/** For an existing record: selection uploads immediately; ambiguous retries retain the same command key. */
export function AutoEvidenceUpload({ service, path, title, requestOptions, items = [], disabled = false, onBusyChange }: {
  service: Service; path: string; title: string;
  requestOptions?: Pick<RequestOptions, 'headers' | 'credentials'>; items?: EvidenceMedia[];
  disabled?: boolean; onBusyChange?: (busy: boolean) => void;
}) {
  const [pending, setPending] = useState<{ file: File; key: string; error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<EvidenceMedia[]>([]);
  const mounted = useRef(true);
  const running = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useEffect(() => () => { onBusyChange?.(false); }, [onBusyChange]);
  useUnsavedWork(Boolean(pending), 'Có ảnh hoặc video chưa tải xong. Rời trang có thể mất tệp chưa gửi. Bạn vẫn muốn rời đi?');
  async function send(entry: NonNullable<typeof pending>) {
    if (running.current || disabled || evidenceFileError(entry.file)) return;
    running.current = true;
    setBusy(true);
    setPending({ ...entry, error: '' });
    try {
      const result = await upload<{ id: string; state: string }>(service, path, entry.file, { ...requestOptions, idempotencyKey: entry.key });
      if (!mounted.current) return;
      setSaved(current => [...current.filter(row => row.id !== result.id), {
        id: result.id, state: result.state, detected_mime: entry.file.type,
        size_bytes: entry.file.size, created_at: new Date().toISOString(),
      }]);
      setPending(null);
    } catch (error) {
      if (mounted.current) setPending({ ...entry,
        key: error instanceof ApiError && error.code === 'STORAGE_UNAVAILABLE' ? newCommandKey() : entry.key,
        error: error instanceof Error ? error.message : 'Chưa tải được tệp. Vui lòng thử lại.',
      });
    } finally { running.current = false; if (mounted.current) setBusy(false); }
  }
  const all = [...items, ...saved.filter(row => !items.some(item => item.id === row.id))];
  return <section className="auto-evidence">
    <div className="auto-evidence__head">
    <div><h3>{title}{all.length > 0 && <span className="auto-evidence__count">{all.length} tệp</span>}</h3>
    <p className="muted">Tự tải khi chọn · Ảnh ≤ 10 MB · Video ≤ 50 MB</p></div>
    <MediaPicker aria-label={title} accept="image/jpeg,image/png,video/mp4" disabled={disabled || busy || Boolean(pending)} onChange={event => {
      const file = event.currentTarget.files?.[0]; event.currentTarget.value = '';
      if (!file || running.current || pending) return;
      const entry = { file, key: newCommandKey(), error: evidenceFileError(file) || '' };
      setPending(entry);
      if (!entry.error) void send(entry);
    }} />
    </div>
    {pending && <div className="auto-evidence__selection">
      <LocalMediaPreview file={pending.file} />
      <div><strong>{pending.file.name}</strong><small role={pending.error ? 'alert' : 'status'} className={pending.error ? 'field-error' : 'muted'}>{busy ? 'Đang tải lên…' : pending.error}</small></div>
      {!busy && <>
        {!evidenceFileError(pending.file) && <button type="button" className="button secondary" disabled={disabled} onClick={() => void send(pending)}>Thử lại</button>}
        <button type="button" className="button secondary" onClick={() => setPending(null)}>Bỏ tệp</button>
      </>}
    </div>}
    {all.length > 0 && <EvidenceGallery items={all} service={service} requestOptions={requestOptions} />}
  </section>;
}
