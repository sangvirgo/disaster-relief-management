import { useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './back-link.css';

/** The one "back to list" control: it lives in the top bar beside the breadcrumb, not inside the page content. */
export function BackLink({ children, onClick, href, disabled, title, shortcut }: {
  children: ReactNode; onClick?: () => void; href?: string; disabled?: boolean; title?: string; shortcut?: string;
}) {
  const [slot, setSlot] = useState<Element | null>(null);
  useLayoutEffect(() => setSlot(document.querySelector('.topbar-left')), []);
  const content = <><span aria-hidden="true">←</span>{children}</>;
  const link = href
    ? <a className="back-link" href={href} title={title}>{content}</a>
    : <button type="button" className="back-link" onClick={onClick} disabled={disabled} title={title} aria-keyshortcuts={shortcut}>{content}</button>;
  return slot ? createPortal(link, slot) : link;
}
