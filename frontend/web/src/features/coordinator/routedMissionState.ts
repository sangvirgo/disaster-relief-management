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

export function routeTravelAction(status: string, sequence: number): string | undefined {
  if (status === 'PENDING') return `Đi đến điểm ${sequence}`;
  if (status === 'EN_ROUTE') return `Đã đến điểm ${sequence}`;
  return undefined;
}

export function partialCloseoutMessage(closed: number, total: number, failed: number, cancelled: number): string {
  const summary = [`Đã đóng ${closed}/${total} SOS.`];
  if (cancelled) summary.push(`${cancelled} điểm SOS đã hủy.`);
  if (failed) summary.push(`Cần rà soát kết quả thất bại tại ${failed} điểm SOS.`);
  if (closed + failed + cancelled < total) summary.push('Các SOS còn lại cần xử lý riêng.');
  return summary.join(' ');
}

export function cancelledPickupNotice(reason: string): string {
  const detail = reason.trim().replace(/[.!?]+$/u, '');
  return `${detail || 'Phiếu lấy hàng đã hủy'}.`;
}
