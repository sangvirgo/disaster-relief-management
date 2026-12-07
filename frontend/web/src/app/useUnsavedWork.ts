import { useEffect } from 'react';
import { registerNavigationGuard } from './navigationGuard';
import { confirmAction } from '../components/confirmAction';

export function useUnsavedWork(dirty: boolean, message: string) {
  useEffect(() => {
    if (!dirty) return;
    const unregister = registerNavigationGuard(() => confirmAction(message, {
      title: 'Rời trang khi chưa lưu?',
      tone: 'warning',
    }));
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => {
      unregister();
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty, message]);
}
