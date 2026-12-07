export function focusDialogAtTop(dialog: HTMLDialogElement) {
  dialog.showModal();
  const activeElement = dialog.ownerDocument.activeElement;
  const currentFocus = activeElement && activeElement !== dialog && dialog.contains(activeElement)
    ? activeElement as HTMLElement
    : null;
  const focusedElement = currentFocus ?? dialog.querySelector<HTMLElement>('[autofocus]') ?? dialog;
  focusedElement.focus({ preventScroll: true });
  resetScrollTop(dialog, focusedElement);
  const body = dialog.querySelector<HTMLElement>('.detail-surface-body');
  if (body) resetScrollTop(body, focusedElement);
}

function resetScrollTop(container: HTMLElement, focusedElement: HTMLElement) {
  const previousScrollTop = container.scrollTop;
  container.scrollTop = 0;
  if (focusedElement === container || !container.contains(focusedElement)) return;

  const containerRect = container.getBoundingClientRect();
  const focusedRect = focusedElement.getBoundingClientRect();
  const viewportTop = containerRect.top + container.clientTop;
  const viewportBottom = viewportTop + container.clientHeight;
  if (focusedRect.top < viewportTop || focusedRect.bottom > viewportBottom) {
    container.scrollTop = previousScrollTop;
  }
}
