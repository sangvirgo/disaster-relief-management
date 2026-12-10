import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shouldShowClientValidation } from '../src/features/citizen/sosFormValidation.ts';
import { getPhoneFormatError } from '../src/features/citizen/contactPhone.ts';

test('shows a client validation message after touch or submit, not on initial render', () => {
  assert.equal(shouldShowClientValidation(false, false), false);
  assert.equal(shouldShowClientValidation(true, false), true);
  assert.equal(shouldShowClientValidation(false, true), true);
});

test('rejects repeated digits after phone formatting is removed', () => {
  assert.equal(getPhoneFormatError('0000000000'), 'Số điện thoại không được chỉ gồm một chữ số lặp lại.');
  assert.equal(getPhoneFormatError(' +99 (99) 99-99 '), 'Số điện thoại không được chỉ gồm một chữ số lặp lại.');
  assert.equal(getPhoneFormatError('0901234567'), undefined);
  assert.equal(getPhoneFormatError('+84 912-345-678'), undefined);
});

test('the SOS receipt passes its tracking code to the guest tracking screen', () => {
  const form = readFileSync(new URL('../src/features/citizen/SosForm.tsx', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
  assert.match(form, /\{onTrack && \([\s\S]*?onTrack\(created\.tracking_code\)[\s\S]*?Theo dõi tiến độ/);
  assert.match(app, /if \(!initialCode\.trim\(\)\) return;[\s\S]*?headers: \{ 'X-Tracking-Code': credentials.code \}/);
});

test('SOS submission shows the first validation blocker and stays in normal document flow', () => {
  const form = readFileSync(new URL('../src/features/citizen/SosForm.tsx', import.meta.url), 'utf8');
  assert.match(form, /const submitHint = fieldError\?\.message \|\| Object\.values\(clientErrors\)\[0\]/);
  assert.match(form, /id="sos-submit-hint"[^>]*>\{submitHint\}/);
  assert.match(form, /aria-describedby=\{submitHint && !busy \? 'sos-submit-hint' : undefined\}/);
  for (const path of ['../src/features/citizen/sos-page.css', '../src/styles/current-refinement.css']) {
    const css = readFileSync(new URL(path, import.meta.url), 'utf8');
    assert.doesNotMatch(css, /\.sos-submit-bar[^{}]*\{[^}]*position:\s*(fixed|absolute)/);
  }
  // Phones only: the submit bar stays reachable while the long form scrolls; desktop keeps normal flow.
  const sosCss = readFileSync(new URL('../src/features/citizen/sos-page.css', import.meta.url), 'utf8');
  const phoneBlock = /@media \(max-width: 719px\) \{([\s\S]*)\}\s*$/.exec(sosCss)?.[1] ?? '';
  assert.match(phoneBlock, /\.sos-form \.sos-submit-bar \{[^}]*position: sticky/);
  assert.doesNotMatch(sosCss.replace(phoneBlock, ''), /\.sos-submit-bar[^{}]*\{[^}]*position:\s*sticky/);
});
