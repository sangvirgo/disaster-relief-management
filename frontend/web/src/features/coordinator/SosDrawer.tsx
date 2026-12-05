import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { DetailCloseButton } from '../../components/DetailCloseButton';

/** The SOS record over everything right of the sidebar. Not a modal dialog, so the sidebar menu stays usable. */
export function SosDrawer({ onClose, actions, children, title = 'Hồ sơ SOS', nested = false }: { onClose: () => void; actions?: ReactNode; children: ReactNode; title?: ReactNode; nested?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const [left, setLeft] = useState(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    const main = document.querySelector<HTMLElement>('.main');
    if (!main) return;
    // The page is CSS-zoomed on desktop: convert the measured offset back to layout pixels.
    const measure = () => {
      const box = main.getBoundingClientRect();
      const offset = box.left / (box.width / main.offsetWidth || 1);
      setLeft(offset);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented ||
        document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      // Escape closes only the topmost drawer.
      if (!nested && document.querySelector('.sos-drawer--nested')) return;
      // Escape while typing must not close the record and lose the text.
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      event.preventDefault();
      closeRef.current();
    };
    // Choosing the current page in the sidebar also returns to the list.
    const onMenu = (event: MouseEvent) => {
      if ((event.target as Element).closest('#primary-navigation .nav-item[aria-current="page"]')) closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('click', onMenu);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('click', onMenu); };
  }, [nested]);

  return createPortal(<section ref={ref} tabIndex={-1} className={`sos-drawer${nested ? ' sos-drawer--nested' : ''}`} style={{ left }} aria-label={typeof title === 'string' ? title : 'Xem nhanh SOS'}>
    <header className="sos-drawer__header">
      <h2>{title}</h2>
      <div className="sos-drawer__actions">{actions}<DetailCloseButton onClick={onClose} /></div>
    </header>
    <div className="sos-drawer__body">{children}</div>
  </section>, document.body);
}
