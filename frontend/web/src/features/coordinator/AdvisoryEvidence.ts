import { createElement } from 'react';

type Evidence = { summary?: string; questions?: string[]; source?: string | null };

// Select display fields explicitly. Historic snapshots can still carry legacy numeric fields.
// The source line is shown only when the rule has a published guideline; internal rule ids are never shown.
export function AdvisoryEvidence({ reasons, evidence }: { reasons: string[]; evidence?: Evidence | null }) {
  const questions = evidence?.questions ?? [];
  // A reason already shown as the summary is not repeated under "Căn cứ".
  const basis = reasons.filter(reason => reason && reason !== evidence?.summary);
  return createElement('div', { className: 'sos-decision__ai-summary' },
    evidence?.summary && createElement('p', null, evidence.summary),
    basis.length > 0 && createElement('p', { className: 'muted' }, 'Căn cứ: ', basis.join(' · ')),
    ...questions.map(question => createElement('p', { key: question }, question)),
    evidence?.source && createElement('small', null, 'Nguồn tham khảo: ', evidence.source),
  );
}
