import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/** Only action triggers belong here; their dialogs are mounted outside the menu. */
export function SosMoreActions({ children, disabled }: { children: ReactNode; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  return <div className="sos-more-actions" ref={root}>
    <button ref={trigger} type="button" className="button secondary sos-more-actions__trigger" aria-label="Thao tác khác"
      title="Thao tác khác" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      disabled={disabled} onClick={() => setOpen(value => !value)}><span aria-hidden="true">⋯</span></button>
    {open && <div ref={menu} id={id} role="menu" aria-label="Thao tác khác" className="sos-more-actions__menu"
      onBlur={event => { if (!root.current?.contains(event.relatedTarget as Node | null)) setOpen(false); }}
      onClick={event => { if ((event.target as Element).closest('button:not(:disabled)')) { setOpen(false); trigger.current?.focus(); } }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
          const current = items.indexOf(document.activeElement as HTMLButtonElement);
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
          items[next]?.focus();
        }
      }}>{children}</div>}
  </div>;
}
