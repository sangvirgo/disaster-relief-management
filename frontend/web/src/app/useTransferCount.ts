import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { TRANSFER_UPDATED_STORAGE_KEY } from '../features/transfers/model';

export function useTransferCount(userId: string | null) {
  const [count,setCount] = useState(0);
  useEffect(() => {
    setCount(0);
    if (!userId) return;
    let live=true, loading=false, queued=false;
    const refresh=async () => {
      if (!live || document.hidden) return;
      if (loading) { queued=true; return; }
      loading=true;
      try {
        const result=await api<{count:number}>('logistics','/transfers/pending/count');
        if (live) setCount(result.count);
      } catch { /* Retain the last known count during transient failures. */ }
      finally {
        loading=false;
        if (queued) { queued=false; void refresh(); }
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === TRANSFER_UPDATED_STORAGE_KEY) void refresh();
    };
    void refresh();
    const timer=window.setInterval(refresh,5000);
    document.addEventListener('visibilitychange',refresh);
    window.addEventListener('focus',refresh);
    window.addEventListener('transfer-updated',refresh);
    window.addEventListener('storage',onStorage);
    return () => {
      live=false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange',refresh);
      window.removeEventListener('focus',refresh);
      window.removeEventListener('transfer-updated',refresh);
      window.removeEventListener('storage',onStorage);
    };
  },[userId]);
  return count;
}
