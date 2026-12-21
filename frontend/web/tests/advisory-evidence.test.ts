import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AdvisoryEvidence } from '../src/features/coordinator/AdvisoryEvidence.ts';

test('renders historical advice without its numeric score', () => {
  const evidence = { summary: 'Có người bị thương.', priority_score: 43, risk_score: 43 };
  const html = renderToStaticMarkup(createElement(AdvisoryEvidence, { reasons: [], evidence }));
  assert.match(html, /Có người bị thương/);
  assert.doesNotMatch(html, /43|100|Điểm nguy cơ/);
});

test('shows quoted reasons, questions and source once', () => {
  const summary = 'Có người mắc kẹt «không thể ra ngoài»';
  const evidence = { summary, questions: ['Có ai bị thương không?'], source: 'INSARAG Guidelines' };
  const html = renderToStaticMarkup(createElement(AdvisoryEvidence, { reasons: [summary], evidence }));
  assert.equal(html.split(summary).length, 2);
  assert.match(html, /Có ai bị thương không\?/);
  assert.match(html, /Nguồn tham khảo: INSARAG Guidelines/);
  assert.doesNotMatch(html, /Reliva|§/);
});
