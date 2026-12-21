import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { CommandForm } from '../components/CommandForm';
import { Dropdown } from '../components/ui/Dropdown';
import { label } from '../i18n/labels';

type Category = { code: string; display_name: string; version: number };

export function useIncidentCategories() {
  const [items, setItems] = useState<Category[]>([]);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision(n => n + 1);
  useEffect(() => {
    let live = true;
    const refresh = () => setRevision(n => n + 1);
    window.addEventListener('focus', refresh);
    api<{ items: Category[] }>('response', '/incident-categories').then(data => {
      if (live) { setItems(data.items); setFailed(false); }
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; window.removeEventListener('focus', refresh); };
  }, [revision]);
  const name = (code: string, reported?: string | null) =>
    code === 'OTHER' && reported ? reported : items.find(item => item.code === code)?.display_name ?? label(code);
  return { items, failed, reload, name };
}

export function IncidentCategories() {
  const { items, failed, reload } = useIncidentCategories();
  const [code, setCode] = useState('');
  const current = items.find(item => item.code === code);
  return <section className="card">
    <h2>Danh mục loại sự cố</h2>
    <p>Tên đã lưu sẽ hiển thị khi người dân gửi SOS. Chỉ dùng tên sự cố chung, tránh đưa thông tin cá nhân vào danh mục.</p>
    {failed && <p role="alert">Chưa tải được danh mục. <button type="button" onClick={reload}>Thử lại</button></p>}
    <label>Thêm mới hoặc chọn loại cần sửa
      <Dropdown value={code} onChange={e => setCode(e.target.value)}>
        <option value="">+ Thêm loại sự cố</option>
        {items.map(item => <option key={item.code} value={item.code}>{item.display_name}</option>)}
      </Dropdown>
    </label>
    <CommandForm key={code + ':' + (current?.version ?? items.length)} spec={{
      title: current ? 'Đổi tên loại sự cố' : 'Thêm loại sự cố',
      service: 'response', path: '/incident-categories', successMessage: 'Đã lưu loại sự cố.',
      fields: [{ name: 'display_name', label: 'Tên loại sự cố', required: true, maxLength: 120, initialValue: current?.display_name }],
      build: values => ({ display_name: values.display_name, ...(current ? { code, expected_version: current.version } : {}) }),
    }} onSuccess={reload} onStale={reload} />
  </section>;
}
