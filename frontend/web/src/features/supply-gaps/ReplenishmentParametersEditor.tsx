import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../api/client';
import { sendRetryableCommand } from '../../api/retryableCommand';
import { timeLabel } from '../../i18n/labels';
import type { Me } from '../../auth/session';
import type { ReplenishmentParameters } from './supplyModel';

const path = '/supply-gaps/parameters';

export function ReplenishmentParametersEditor({ user }: { user: Me }) {
  const [value, setValue] = useState<ReplenishmentParameters | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let live = true;
    api<ReplenishmentParameters>('logistics', path).then(result => { if (live) setValue(result); })
      .catch(() => { if (live) setError('Không tải được tham số bổ sung.'); });
    return () => { live = false; };
  }, []);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!value) return;
    const form = new FormData(event.currentTarget);
    const minDays = Number(form.get('min_days'));
    const maxDays = Number(form.get('max_days'));
    setError(''); setNotice('');
    if (minDays >= maxDays) {
      setError('Số ngày tồn tối thiểu phải nhỏ hơn số ngày tồn tối đa.');
      return;
    }
    setBusy(true);
    try {
      const result = await sendRetryableCommand<ReplenishmentParameters>(path, 'logistics', path, {
        expected_version: value.version, min_days: minDays, max_days: maxDays, season_factor: String(form.get('season_factor')).replace(',', '.'),
      }, 'PUT');
      setValue(result);
      setNotice('Đã lưu tham số. Đang tính lại cảnh báo…');
      const refreshed = await api<{ failed: number }>('logistics', '/supply-gaps/refresh', { method: 'POST' })
        .catch(() => null);
      setNotice(refreshed && !refreshed.failed
        ? 'Đã lưu tham số và tính lại cảnh báo cho các kho.'
        : 'Đã lưu tham số. Một số kho chưa được tính lại, hãy chọn Cập nhật cảnh báo.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa lưu được tham số bổ sung.');
      if (cause instanceof ApiError && cause.code === 'VERSION_CONFLICT') {
        const latest = await api<ReplenishmentParameters>('logistics', path).catch(() => null);
        if (latest) setValue(latest);
      }
    } finally { setBusy(false); }
  }
  return <section className="card replenishment-settings">
    <h3>Tham số bổ sung tồn kho</h3>
    {error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {!value && !error && <p role="status">Đang tải tham số…</p>}
    {value && <form key={value.version} className="form-stack" onSubmit={save}>
      <p>Dựa trên lịch sử tiêu thụ trong {value.history_days} ngày qua.</p>
      <div className="replenishment-settings__fields">
        <label>Tồn tối thiểu (ngày)<input type="number" name="min_days" min={1} max={89} required defaultValue={value.min_days} /></label>
        <label>Tồn tối đa (ngày)<input type="number" name="max_days" min={2} max={90} required defaultValue={value.max_days} /></label>
        <label>Hệ số mùa lũ<input type="number" name="season_factor" min={1} max={3} step="0.01" required defaultValue={value.season_factor} /></label>
      </div>
      <div className="replenishment-settings__footer">
        <p>Cập nhật bởi {value.updated_by === user.id ? user.display_name : value.updated_by ? value.updated_by_name || `tài khoản …${value.updated_by.slice(-8)}` : 'hệ thống'} · {timeLabel(value.updated_at)}</p>
        <button className="button primary" type="submit" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu tham số'}</button>
      </div>
    </form>}
  </section>;
}
