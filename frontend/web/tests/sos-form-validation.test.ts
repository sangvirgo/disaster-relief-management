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

test('SOS phone errors stay with the inputs and the submit bar stays centered while scrolling', () => {
  const form = readFileSync(new URL('../src/features/citizen/SosForm.tsx', import.meta.url), 'utf8');
  for (const field of ['phone', 'beneficiaryPhone', 'alternatePhone']) {
    assert.ok(form.includes(`{fieldMessage('${field}')}`));
  }
  assert.match(form, /disabled=\{busy \|\| Object\.keys\(clientErrors\)\.length > 0\}/);
  assert.doesNotMatch(form, /sos-error-summary|Các mục cần kiểm tra/);
  assert.doesNotMatch(form, /sos-submit-hint/);
  const sosCss = readFileSync(new URL('../src/features/citizen/sos-page.css', import.meta.url), 'utf8');
  assert.match(sosCss, /\.sos-submit-bar\s*\{[^}]*position:\s*sticky;[^}]*justify-items:\s*center/);
  assert.ok(form.indexOf('data-sos-field="phone"') < form.indexOf('className="sos-submit-bar"'));
  assert.doesNotMatch(form, /Bạn chọn cả hai|tách thành 2 SOS/);
});
