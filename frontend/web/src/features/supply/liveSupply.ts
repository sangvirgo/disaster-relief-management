/** Same-origin tabs receive an immediate hint; other browsers are covered by the regular server refresh. */
export const SUPPLY_UPDATED = 'c48:supply-updated';
export function announceSupplyUpdate() {
  window.dispatchEvent(new Event(SUPPLY_UPDATED));
  try { localStorage.setItem(SUPPLY_UPDATED, `${Date.now()}:${Math.random()}`); } catch { /* Polling remains available. */ }
}
