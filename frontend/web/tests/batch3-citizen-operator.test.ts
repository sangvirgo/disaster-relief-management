import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('rescue-only supply action is collapsed and the web excludes external teams', () => {
  const volunteer = source('../src/features/volunteer/Volunteer.tsx');
  const supply = source('../src/features/supply/MissionSupplyPanel.tsx');
  const mobile = source('../../../mobile/src/features/volunteer/screens/MissionDetailScreen.tsx');
  assert.match(volunteer, /reporting_mode === 'APP'[\s\S]*?collapseOptionalRequest=\{activeMission\.mission_kind === 'RESCUE'\}/);
  assert.match(supply, /collapseOptionalRequest && canRequest && !open && !received && !composing[\s\S]*?variant="secondary"/);
  assert.match(mobile, /reporting_mode === 'APP'[\s\S]*?collapseOptionalRequest=\{mission\.mission_kind === 'RESCUE'\}/);
});

test('admin creates the account before calling the existing grant endpoint and reports a separate grant failure', () => {
  const admin = source('../src/features/admin/Admin.tsx');
  assert.match(admin, /path: '\/users',[\s\S]*?roleFields\(roles, false, warehouseOptions\)[\s\S]*?build: \(\{ username, display_name, temporary_password \}\)/);
  assert.match(admin, /async function finishUserCreate[\s\S]*?\/users\/\$\{created\.id\}\/grants[\s\S]*?catch[\s\S]*?Đã tạo người dùng.*Chưa xác nhận/);
});

test('countable donation quantities keep their specific error visible and the two codes have distinct purposes', () => {
  const donation = source('../src/features/citizen/Donations.tsx');
  const mobile = source('../../../mobile/src/features/donation/screens/DonationScreen.tsx');
  assert.match(donation, /Số lượng phải là số nguyên/);
  assert.match(donation, /aria-describedby=\{\[[\s\S]*?showQuantityError[\s\S]*?\]\./);
  assert.match(donation, /Mã phiếu đối chiếu tại kho/);
  assert.match(donation, /Mã để tra cứu tiến độ/);
  assert.match(mobile, /onBlur=\{\(\) => \{[\s\S]*?quantityFieldError\(value, it\.scale/);
  assert.match(mobile, /Mã phiếu đối chiếu tại kho/);
});

test('the engagement limit notice offers the same stop action as the work queue', () => {
  const subCoordinator = source('../src/features/coordinator/SubCoordination.tsx');
  const hotspots = source('../src/features/coordinator/CampaignHotspots.tsx');
  assert.match(subCoordinator, /limitAction=\{selected &&[\s\S]*?disengage\(selected\.campaign_id\)[\s\S]*?Dừng điều phối/);
  assert.match(hotspots, /limitReached &&[\s\S]*?Dừng một chiến dịch để nhận thêm\.[\s\S]*?\{limitAction\}/);
});

test('open SOS labels identify the scope of each total', () => {
  assert.match(source('../src/features/dashboard/RoleDashboard.tsx'), /Toàn hệ thống, gồm SOS chưa gắn chiến dịch/);
  assert.match(source('../src/features/coordinator/CampaignHotspots.tsx'), /SOS mở trong các chiến dịch hoạt động/);
  assert.match(source('../src/maps/CampaignAreaMap.tsx'), /SOS có vị trí trên bản đồ/);
});
