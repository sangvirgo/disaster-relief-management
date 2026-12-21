import { useEffect, useState } from 'react';
import { ResponseApi } from '../../api/responseApi';

export function useIncidentCategories() {
  const [items, setItems] = useState<{ value: string; label: string }[]>([]);
  useEffect(() => {
    let live = true;
    ResponseApi.incidentCategories().then(data => {
      if (live) setItems(data.items.map(item => ({ value: item.code, label: item.display_name })));
    }).catch(() => { if (live) setItems([]); });
    return () => { live = false; };
  }, []);
  return [...items, { value: 'OTHER', label: '+ Nhập loại sự cố' }];
}
