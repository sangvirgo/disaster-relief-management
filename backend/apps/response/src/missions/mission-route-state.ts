export const finishedStop = (status: string) => ['COMPLETED', 'FAILED', 'CANCELLED'].includes(status);
export const finishedMission = (status: string) => ['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'CANCELLED', 'DECLINED'].includes(status);

/** Warehouse pickup is not an SOS rescue outcome. */
export function routedOutcome(stops: { kind: string; status: string }[]): string {
  const sos = stops.filter((s) => s.kind === 'SOS');
  if (sos.some((s) => !finishedStop(s.status))) return 'ACCEPTED';
  const completed = sos.filter((s) => s.status === 'COMPLETED').length;
  if (completed === sos.length && completed > 0) return 'COMPLETED';
  if (completed > 0) return 'PARTIALLY_COMPLETED';
  return sos.some((s) => s.status === 'FAILED') ? 'FAILED' : 'CANCELLED';
}
