import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('opening the completion form does not create a draft', () => {
  assert.doesNotMatch(source('../src/features/volunteer/Volunteer.tsx'), /setOutcomeNote.*Đã hỗ trợ xong tại hiện trường/);
});

test('failed optional evidence warns without keeping completion busy', () => {
  const upload = source('../src/features/volunteer/MissionEvidenceUpload.tsx');
  assert.match(upload, /onBusyChange\(loading \|\| working\)/);
  assert.match(upload, /Có tệp minh chứng chưa được gửi\. Bạn vẫn có thể cập nhật nhiệm vụ/);
  assert.match(source('../src/features/volunteer/Volunteer.tsx'),
    /to === 'COMPLETED' && evidenceUnsent\) toast.warning\('Có tệp minh chứng chưa được gửi cùng báo cáo hoàn thành/);
});

test('storm loading uses a bounded signal and displays a Vietnamese unavailable state', () => {
  const layers = source('../src/maps/WeatherLayers.tsx');
  assert.match(layers, /AbortSignal\.any\(\[controller\.signal, AbortSignal\.timeout\(STORM_TIMEOUT_MS\)\]\)/);
  assert.match(layers, /status\.storm === 'error'[\s\S]*stormUnavailable && 'Chưa tải được dữ liệu bão/);
});

test('volunteer mission badge checks membership before requesting missions', () => {
  const count = source('../src/app/useVolunteerMissionCount.ts');
  assert.match(count, /if \(!await hasVolunteerTeam\(userId!?\)\) \{[\s\S]*?return;[\s\S]*?await Promise\.all/);
});

test('volunteer team readiness uses the team busy flag without loading mission history', () => {
  const volunteer = source('../src/features/volunteer/Volunteer.tsx');
  assert.doesNotMatch(volunteer, /fetchAll<Mission>/);
  assert.match(volunteer, /selectedTeam\.busy \? <p className="notice warning"/);
});

test('web delivery forms mark the note as required and explain when it is needed', () => {
  const settlement = source('../src/features/supply/MissionSupplyPanel.tsx');
  const route = source('../src/features/coordinator/RoutedMissionPanel.tsx');
  assert.match(settlement, /<textarea required[^>]*aria-describedby=\{deliveryNoteHint\}/);
  assert.match(route, /<textarea required=\{deliveryNoteRequired\}/);
  assert.match(route, /Ghi chú bàn giao \(bắt buộc để xác nhận giao hàng\)/);
});
