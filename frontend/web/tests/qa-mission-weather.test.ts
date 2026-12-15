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
  assert.match(layers, /status\[layer\.key\] === 'error'[\s\S]*weather-chip__err/);
  assert.doesNotMatch(layers, /Chưa tải được dữ liệu bão/);
  assert.match(layers, /storm: false|stormOnStart = false/);
});

test('volunteer mission badge checks membership before requesting missions', () => {
  const count = source('../src/app/useVolunteerMissionCount.ts');
  assert.match(count, /if \(!await hasVolunteerTeam\(userId!?\)\) \{[\s\S]*?return;[\s\S]*?await Promise\.all/);
});

test('volunteer team readiness uses the team busy flag without loading mission history', () => {
  const volunteer = source('../src/features/volunteer/Volunteer.tsx');
  assert.doesNotMatch(volunteer, /fetchAll<Mission>/);
  assert.match(volunteer, /selectedTeamCanBeManaged && selectedTeam\.busy && <p[^>]+>Đội đang có nhiệm vụ/);
  assert.match(volunteer, /selectedTeam\.status === 'ACTIVE' && !selectedTeam\.busy && \([\s\S]*?toggleTeamAvailability\(selectedTeam\)/);
});

test('web delivery forms mark the note as required and explain when it is needed', () => {
  const settlement = source('../src/features/supply/MissionSupplyPanel.tsx');
  const route = source('../src/features/coordinator/RoutedMissionPanel.tsx');
  assert.match(settlement, /<textarea required[^>]*aria-describedby=\{deliveryNoteHint\}/);
  assert.match(route, /<textarea required=\{deliveryNoteRequired\}/);
  assert.match(route, /Ghi chú bàn giao \(bắt buộc để xác nhận giao hàng\)/);
});

test('mission work precedes visible context and only on-scene teams upload field evidence', () => {
  const volunteer = source('../src/features/volunteer/Volunteer.tsx');
  const map = volunteer.indexOf('<h3>Bản đồ hiện trường');
  const context = volunteer.indexOf('<h3>Thông tin nhiệm vụ và tình huống');
  assert.ok(context > volunteer.indexOf('ref={missionActionRef}') && context < map);
  assert.match(volunteer, /className="mission-route-workspace volunteer-single-workspace"[\s\S]*?<div className="volunteer-mission-work">[\s\S]*?<section className="mission-route-map mission-map-details">/u);
  assert.doesNotMatch(volunteer, /<summary>(Xem bản đồ hiện trường|Thông tin nhiệm vụ)/u);
  assert.match(volunteer, /activeMission.status === 'ON_SCENE' &&\s*<MissionEvidenceUpload/);
  assert.match(volunteer, /disabled=\{busy \|\| evidencePending \|\| missionLoading \|\| completionBlocked\}/);
  assert.match(volunteer, /onCompletionChange=\{setSupplyCompletion\}/);
});

test('supply delivery is hidden before arrival and zero goods do not hide shortages', () => {
  const supply = source('../src/features/supply/MissionSupplyPanel.tsx');
  assert.match(supply, /missionStatus === 'ON_SCENE' && <Button[^\n]*Xác nhận đã giao hàng/);
  assert.match(supply, /reserved_quantity\) > 0\)\.map/);
  assert.match(supply, /function ShortfallNotice[\s\S]*shortfall_quantity\) > 0/);
  const route = source('../src/features/coordinator/RoutedMissionPanel.tsx');
  assert.match(route, /current\?\.status === 'ON_SCENE' \? \(/);
  assert.match(route, /disabled=\{blocked \|\| deliveryNoteRequired \|\| Boolean\(loadError\)\}/);
});
