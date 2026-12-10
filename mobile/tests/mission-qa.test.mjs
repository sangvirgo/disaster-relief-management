import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('completion continues after optional evidence fails and warns about the unsent file', () => {
  const screen = source('../src/features/volunteer/screens/MissionDetailScreen.tsx');
  const completion = screen.slice(screen.indexOf('const handleCompleteSubmit'), screen.indexOf('const completeSubmitDisabled'));
  assert.match(completion, /catch \(uploadError\)[\s\S]*?uploadWarning = .*Tệp minh chứng chưa được gửi/);
  assert.match(completion, /if \(!isNetworkAvailable\) \{\s*uploadWarning = 'Tệp minh chứng chưa được gửi vì thiết bị đang ngoại tuyến.'/);
  assert.doesNotMatch(completion.slice(completion.indexOf('catch (uploadError)'), completion.indexOf('const result = await submitMissionProgress')), /\breturn\b/);
  assert.match(completion, /Đã ghi nhận kết quả hoàn thành nhiệm vụ\.\$\{uploadWarning/);
});

test('mobile mission polling and actor probes check membership without probing the mission endpoint', () => {
  const missions = source('../src/features/volunteer/screens/MissionListScreen.tsx');
  assert.match(missions, /setInterval\([\s\S]*?getMyTeams\(userId, 1\)[\s\S]*?if \(!items.length\)[\s\S]*?return;[\s\S]*?getMyMissions/);
  const api = source('../src/api/responseApi.ts');
  assert.match(api, /getMyTeams\(userId: string[\s\S]*?member_user_id: userId/);
  for (const path of [
    '../src/components/common/AppBottomNav.tsx',
    '../src/features/auth/screens/LoginScreen.tsx',
    '../src/features/citizen/screens/EmergencyHomeScreen.tsx',
  ]) assert.doesNotMatch(source(path), /getMyMissions\(/);
});
