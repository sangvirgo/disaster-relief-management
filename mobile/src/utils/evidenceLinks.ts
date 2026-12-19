import type { EvidenceDownload } from '../types/api';

// One instance per tracked SOS. Never persist signed URLs or share them across lookups.
export function createEvidenceLinks(load: (id: string) => Promise<EvidenceDownload>, now = Date.now) {
  const links = new Map<string, { pending: Promise<EvidenceDownload>; validUntil: number }>();

  function get(id: string) {
    const started = now();
    const current = links.get(id);
    if (current && started < current.validUntil) return current.pending;

    const pending = load(id);
    const entry = { pending, validUntil: Infinity };
    links.set(id, entry);
    void pending.then(({ expires_in, url }) => {
      // Allow for transport time and clock skew before sending the URL to a viewer.
      entry.validUntil = url ? started + Math.min(expires_in, 60) * 1000 - 5000 : 0;
    }, () => {
      if (links.get(id) === entry) links.delete(id);
    });
    return pending;
  }

  return { get, discard: (id: string) => links.delete(id) };
}

export type EvidenceLinks = ReturnType<typeof createEvidenceLinks>;
