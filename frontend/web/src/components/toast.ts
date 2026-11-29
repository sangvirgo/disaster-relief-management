import './toast.css';

export type ToastTone = 'success' | 'info' | 'warning' | 'error';
export type ToastOptions = { tone?: ToastTone; title?: string; duration?: number };

const MAX_VISIBLE = 4;
const defaultTitle: Record<ToastTone, string> = {
  success: 'Thành công',
  info: 'Thông báo',
  warning: 'Lưu ý',
  error: 'Chưa thực hiện được',
};
const icon: Record<ToastTone, string> = { success: '✓', info: 'i', warning: '!', error: '!' };

let region: HTMLElement | null = null;
function ensureRegion() {
  if (region && document.body.contains(region)) return region;
  region = document.createElement('div');
  region.className = 'toast-region';
  region.setAttribute('aria-live', 'polite');
  region.setAttribute('aria-label', 'Thông báo');
  document.body.append(region);
  return region;
}

/** Transient notification for a finished action (saved, completed, cancelled…). Errors that need user correction stay inline. */
export function showToast(message: string, options: ToastOptions = {}) {
  if (typeof document === 'undefined' || !message) return;
  const tone = options.tone ?? 'success';
  const host = ensureRegion();
  // The same text fired twice in a row (double callbacks) refreshes the existing toast instead of stacking.
  const duplicate = Array.from(host.children).find((node) => (node as HTMLElement).dataset.message === message) as HTMLElement | undefined;
  if (duplicate) duplicate.remove();

  const toast = document.createElement('div');
  toast.className = `toast toast--${tone}`;
  toast.dataset.message = message;
  toast.setAttribute('role', tone === 'error' || tone === 'warning' ? 'alert' : 'status');
  const mark = document.createElement('span');
  mark.className = 'toast__icon';
  mark.setAttribute('aria-hidden', 'true');
  mark.textContent = icon[tone];
  const body = document.createElement('div');
  body.className = 'toast__body';
  const title = document.createElement('strong');
  title.textContent = options.title ?? defaultTitle[tone];
  const text = document.createElement('p');
  text.textContent = message;
  body.append(title, text);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast__close';
  close.setAttribute('aria-label', 'Đóng thông báo');
  close.textContent = '×';
  toast.append(mark, body, close);
  host.append(toast);
  while (host.children.length > MAX_VISIBLE) host.firstElementChild?.remove();

  let timer = 0;
  let remaining = options.duration ?? (tone === 'error' || tone === 'warning' ? 7000 : 4500);
  let started = Date.now();
  const dismiss = () => {
    window.clearTimeout(timer);
    toast.classList.add('toast--leaving');
    window.setTimeout(() => toast.remove(), 180);
  };
  const start = () => { started = Date.now(); timer = window.setTimeout(dismiss, remaining); };
  const pause = () => { window.clearTimeout(timer); remaining = Math.max(1200, remaining - (Date.now() - started)); };
  close.addEventListener('click', dismiss);
  toast.addEventListener('mouseenter', pause);
  toast.addEventListener('mouseleave', start);
  toast.addEventListener('focusin', pause);
  toast.addEventListener('focusout', start);
  start();
}

export const toast = {
  success: (message: string, options: Omit<ToastOptions, 'tone'> = {}) => showToast(message, { ...options, tone: 'success' }),
  info: (message: string, options: Omit<ToastOptions, 'tone'> = {}) => showToast(message, { ...options, tone: 'info' }),
  warning: (message: string, options: Omit<ToastOptions, 'tone'> = {}) => showToast(message, { ...options, tone: 'warning' }),
  error: (message: string, options: Omit<ToastOptions, 'tone'> = {}) => showToast(message, { ...options, tone: 'error' }),
};
