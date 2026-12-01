export function canRequestRouteSupply(
  missionStatus: string,
  routeState: string,
  currentKind?: string,
  targetStatus?: string
): boolean {
  return (
    ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(missionStatus) &&
    routeState === 'READY' &&
    currentKind === 'WAREHOUSE' &&
    targetStatus === 'PENDING'
  );
}
export function routeProgress(stops: { kind: string; status: string }[]) {
  const sos = stops.filter((s) => s.kind === 'SOS');
  const completed = sos.filter((s) => s.status === 'COMPLETED').length;
  const failed = sos.filter((s) => s.status === 'FAILED').length;
  const cancelled = sos.filter((s) => s.status === 'CANCELLED').length;
  return {
    total: sos.length,
    completed,
    failed,
    cancelled,
    processed: completed + failed + cancelled,
    remaining: sos.length - completed - failed - cancelled,
  };
}
