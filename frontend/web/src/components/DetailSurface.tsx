import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DetailCloseButton } from './DetailCloseButton';
import { confirmAction } from './confirmAction';
import { focusDialogAtTop } from './dialogFocus';
import { useModalScrollLock } from './modalScrollLock';

export function DetailSurface({ modal, open, onClose, children, label, className = '', heading, headerActions, explicitCloseOnly = false, protectUnsaved = false, hasUnsavedChanges, canClose, scrollBody = false }: {
  label?: string; className?: string; heading?: ReactNode; modal: boolean; open: boolean; onClose: () => void; children: ReactNode; explicitCloseOnly?: boolean; protectUnsaved?: boolean; hasUnsavedChanges?: boolean;
  canClose?: () => boolean | Promise<boolean>;
  headerActions?: ReactNode;
  scrollBody?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closePending = useRef(false);
  const [closing, setClosing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const unsaved = hasUnsavedChanges ?? dirty;
  useEffect(() => {
    if (!open) setDirty(false);
    if (!open || !protectUnsaved || !unsaved) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [open, protectUnsaved, unsaved]);
  useModalScrollLock(modal && open);
  useEffect(() => {
    if (!open) closePending.current = false;
    if (modal && open && ref.current) { setClosing(false); closePending.current = false; focusDialogAtTop(ref.current); }
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [modal, open]);
  async function close() {
    if (closePending.current) return;
    if (canClose && !(await canClose())) return;
    closePending.current = true;
    if (protectUnsaved && unsaved && !(await confirmAction('Bạn có thay đổi chưa lưu. Đóng và bỏ các thay đổi này?', { title: 'Bỏ thay đổi chưa lưu?', tone: 'warning' }))) {
      closePending.current = false;
      return;
    }
    if (!modal) { onClose(); return; }
    setClosing(true);
    timer.current = setTimeout(() => { ref.current?.close(); onClose(); }, 180);
  }
  const requestClose = () => { void close(); };
  const header = open && (heading ? <div className="detail-surface-header"><h2>{heading}</h2><div className="detail-surface-header__actions">{headerActions}<DetailCloseButton onClick={requestClose} /></div></div> : <DetailCloseButton onClick={requestClose} />);
  if (!modal) return <section className={`card detail-panel-card ${open ? 'is-open' : ''} ${className}`}>
    {header}{children}
  </section>;
  if (!open) return null;
  return <dialog ref={ref} tabIndex={-1} className={`record-detail-dialog ${className} ${scrollBody ? 'detail-surface--contained' : ''} ${closing ? 'is-closing' : ''}`}
    onChangeCapture={() => { if (protectUnsaved) setDirty(true); }}
    aria-label={label || (typeof heading === 'string' ? heading : 'Chi tiết')} onCancel={(event) => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      event.stopPropagation();
      if (!explicitCloseOnly) requestClose();
    }}>
    {header}{scrollBody ? <div className="detail-surface-body">{children}</div> : children}
  </dialog>;
}
