// Remembers who reported for an outside team so the coordinator types it once per mission.
type Reporter = { name: string; basis: string };
const key = (missionId: string) => `c48:team-reporter:${missionId}`;

export function loadTeamReporter(missionId: string): Reporter {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key(missionId)) || '{}') as Partial<Reporter>;
    return { name: saved.name || '', basis: saved.basis || 'PHONE' };
  } catch {
    return { name: '', basis: 'PHONE' };
  }
}

export function saveTeamReporter(missionId: string, reporter: Reporter): void {
  try {
    sessionStorage.setItem(key(missionId), JSON.stringify(reporter));
  } catch {
    // Storage can be blocked; the coordinator then types the name again.
  }
}
