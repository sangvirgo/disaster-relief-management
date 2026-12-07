export function rescueNeedLabel(needsRescue: boolean | null | undefined): string {
  if (needsRescue === true) return 'Cần cứu hộ';
  if (needsRescue === false) return 'Không cần';
  return 'Chưa khai báo';
}

export function completedMissionNotice(missionKind: string | null | undefined, needsReliefSupplies: boolean): string {
  const completion = missionKind === 'DELIVERY'
    ? 'Đội đã hoàn thành nhiệm vụ giao hàng cứu trợ.'
    : missionKind === 'COMBINED'
      ? 'Đội đã hoàn thành nhiệm vụ cứu hộ và giao hàng cứu trợ.'
      : missionKind === 'RESCUE'
        ? 'Đội đã hoàn thành nhiệm vụ cứu hộ.'
        : 'Đội đã hoàn thành nhiệm vụ.';
  return `${completion} SOS chưa kết thúc${needsReliefSupplies ? '; nhu cầu vật tư được theo dõi riêng.' : '.'}`;
}
