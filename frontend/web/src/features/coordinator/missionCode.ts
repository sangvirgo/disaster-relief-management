/** The same short code is shown to coordinators and rescue teams. */
export function missionCode(id: string): string {
  return `NV-${id.replaceAll('-', '').slice(-8).toUpperCase()}`;
}
