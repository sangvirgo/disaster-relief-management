import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { ResponseApi } from '../../api/responseApi';

export function useIncidentCategories() {
  const [items, setItems] = useState<{ value: string; label: string }[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [revision, setRevision] = useState(0);
  useFocusEffect(useCallback(() => {
    let live = true;
    setStatus('loading');
    ResponseApi.incidentCategories().then(data => {
      if (!live) return;
      setItems(data.items.map(item => ({ value: item.code, label: item.display_name })));
      setStatus('ready');
    }).catch(() => { if (live) setStatus('failed'); });
    return () => { live = false; };
    // An explicit retry starts a fresh read even if the screen remains focused.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision]));
  return { items, status, retry: () => setRevision(n => n + 1) };
}
