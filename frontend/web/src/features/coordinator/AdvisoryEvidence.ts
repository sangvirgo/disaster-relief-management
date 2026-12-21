import { createElement } from 'react';

type Evidence = { summary?: string; questions?: string[]; source?: string };

// Select display fields explicitly. Historic snapshots can still carry legacy numeric fields.
export function AdvisoryEvidence({ reasons, evidence }: { reasons: string[]; evidence?: Evidence | null }) {
  const lines = new Set([evidence?.summary, ...reasons, ...(evidence?.questions ?? [])]);
  return createElement('div', { className: 'sos-decision__ai-summary' },
    ...Array.from(lines, line => line && createElement('p', { key: line }, line)),
    evidence?.source && createElement('small', null, 'Nguồn tham khảo: ', evidence.source),
  );
}
