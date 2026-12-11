const activeMissionStatuses = new Set(['OFFERED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE']);

export function shouldPollMissionDetail(isRouted: boolean | undefined, status: string): boolean {
  return !isRouted && activeMissionStatuses.has(status);
}
