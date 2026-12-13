import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (relativePath: string) => readFileSync(new URL(relativePath, import.meta.url), 'utf8');

test('registration and password changes require a matching confirmation before submission', () => {
  const auth = source('../src/main.tsx');
  assert.match(auth, /mode === 'register' \? \['email', 'display_name', 'username', 'password', 'password_confirm'\]/);
  assert.match(auth, /\(mode === 'register' \|\| mode === 'reset-confirm'\) && \(\s*<label className="auth-field">\s*<span>Nhập lại mật khẩu/);
  assert.match(auth, /confirmPasswordError = getPasswordConfirmationError\(newPassword, confirmPassword\)/);
  assert.match(auth, /hasInvalidFields = Boolean\(oldPasswordError \|\| newPasswordError \|\| confirmPasswordError\)/);
});

test('every submitted SOS offers manual verification, alongside fast-track when available', () => {
  const coordinator = source('../src/features/coordinator/Coordinator.tsx');
  assert.match(coordinator, /const startVerification = detail\?\.status === 'SUBMITTED' \? secondaryCommand\(\{[^}]*title: 'Bắt đầu xác minh',[\s\S]*?\/start-verification/);
  assert.match(coordinator, /!detail\.fast_track && startVerification/);
  assert.match(coordinator, /className="sos-decision__actions"[\s\S]*?\/fast-track[\s\S]*?\{startVerification\}/);
  assert.match(coordinator, /\['SUBMITTED', 'VERIFYING'\]\.includes\(detail\.status\)[\s\S]*?title: 'Từ chối yêu cầu',[\s\S]*?\/reject`[\s\S]*?name: 'reason'[^}]*required: true/);
});

test('verify and campaign attach submit actions do not repeat confirmation after form submission', () => {
  assert.doesNotMatch(source('../src/features/coordinator/VerifyPriorityAction.tsx'), /confirmAction/);
  assert.doesNotMatch(source('../src/features/coordinator/AttachCampaignPopup.tsx'), /confirmAction/);
});

test('shared detail dialogs use the focus reset and unsaved navigation uses the warning dialog', () => {
  assert.match(source('../src/components/DetailSurface.tsx'), /focusDialogAtTop\(ref\.current\)/);
  const unsavedWork = source('../src/app/useUnsavedWork.ts');
  assert.match(unsavedWork, /registerNavigationGuard\(\(\) => confirmAction\(message/);
  assert.match(unsavedWork, /tone:\s*'warning'/);
  assert.match(unsavedWork, /addEventListener\('beforeunload', warn\)/);
});

test('campaign continue uses the existing coordinator claim request shape', () => {
  assert.match(source('../src/features/coordinator/AttachCampaignPopup.tsx'),
    /`\/requests\/\$\{requestId\}\/claim`,\s*\{\s*method:\s*'POST',\s*idempotencyKey:\s*newCommandKey\(\),\s*\}\)/);
});

test('cancelling an SOS names the consequence and offers a back button and solid danger action', () => {
  const form = source('../src/features/coordinator/AsyncRequestForm.tsx');
  const styles = source('../src/features/coordinator/coordinator-detail.css');
  const commandForm = source('../src/components/CommandForm.tsx');
  const coordinator = source('../src/features/coordinator/Coordinator.tsx');
  assert.match(form, /Hủy yêu cầu sẽ dừng xử lý/);
  assert.match(form, /Quay lại/);
  assert.match(form, /button danger/);
  assert.match(styles, /async-request-form__actions[^}]*justify-content:\s*flex-end/s);
  assert.match(commandForm, /spec\.tone === 'danger' \? ' danger'/);
  assert.match(coordinator, /spec\.tone === 'danger' \? ' danger'/);
});

test('the norm editor hides the repeated title and renders helper notes in muted text', () => {
  assert.match(source('../src/features/supply-gaps/NormEditor.tsx'), /hideTitle:\s*true/);
  assert.match(source('../src/features/supply-gaps/supply-gaps.css'), /\.norm-editor-dialog \.command-form \.field-hint[^}]*color:\s*var\(--color-text-muted\)/s);
});

test('a new SOS drawer command clears the previous status notice', () => {
  const coordinator = source('../src/features/coordinator/Coordinator.tsx');
  assert.match(coordinator, /onClickCapture=\{\(event\) => \{/);
  assert.match(coordinator, /closest\('button\.button, button\.secondary-action-button'\)\) setUpdateMessage\(''\)/);
  assert.match(coordinator, /onSubmitCapture=\{\(\) => setUpdateMessage\(''\)\}/);
});

test('routed SOS stops and the next-stop card show only route API data for reporter calls and affected people', () => {
  const panel = source('../src/features/coordinator/RoutedMissionPanel.tsx');
  const styles = source('../src/features/coordinator/mission-planner.css');
  assert.match(panel, /reporter_contact_phone\?: string \| null/);
  assert.match(panel, /people_affected\?: number \| null/);
  assert.match(panel, /href=\{`tel:\$\{s\.reporter_contact_phone\}`\}[^>]*>Gọi người báo<\/a>/);
  assert.match(panel, /s\.reporter_contact_phone && <a href=/);
  assert.match(panel, /s\.kind === 'SOS'\s*\? <div[\s\S]*?typeof s\.people_affected === 'number'/);
  assert.ok(panel.includes("current.kind === 'SOS' && current.reporter_contact_phone && ("), 'the current SOS stop condition guards the call link');
  assert.ok(panel.includes('href={`tel:${current.reporter_contact_phone}`}'), 'the next-stop call link uses the API phone');
  assert.ok(panel.includes('Gọi người báo {current.reporter_contact_phone}'), 'the next-stop call link shows the phone');
  assert.ok(panel.includes("current.kind === 'SOS' && typeof current.people_affected === 'number'"), 'the people count is SOS-only and omitted when absent');
  assert.ok(panel.includes('Số người bị ảnh hưởng: <strong>{current.people_affected}</strong>'));
  assert.match(panel, /className="mission-route-toolbar"[\s\S]*?Gọi người báo \{current\.reporter_contact_phone\}[\s\S]*?Chỉ đường đến đây[\s\S]*?className="mission-route-workspace"/u);
  assert.match(styles, /\.mission-route-toolbar\s*\{\s*display: flex;\s*flex-wrap: wrap;/u);
  assert.match(styles, /\.mission-route-workspace:has\(> \.mission-route-map:nth-child\(2\)\)[\s\S]*?grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/u);
});

test('routed missions keep their work panel mounted while browsing evidence and history', () => {
  const volunteer = source('../src/features/volunteer/Volunteer.tsx');
  const routeViews = source('../src/app/routeViews.ts');
  assert.match(volunteer, /activeMission\?\.is_routed && <div className="volunteer-routed-mission">\s*\{missionTabs\}[\s\S]*?<div hidden=\{missionDetailTab !== 'overview'\}>\s*<RoutedMissionPanel[\s\S]*?\{missionArchive\}/u);
  assert.match(volunteer, /<EvidenceGallery items=\{missionEvidence\}/u);
  assert.match(volunteer, /rows=\{\(missionDetail\.timeline\?\.items \?\? \[\]\)\.map/u);
  assert.match(routeViews, /missionDetailViews = \['overview', 'evidence', 'history'\]/u);
});

test('guest donation capability uses persistent browser storage, warns about shared devices and clears on claim', () => {
  const donations = source('../src/features/citizen/Donations.tsx');
  assert.ok(donations.includes('saveDonationCapability(window.localStorage, created.id, createdSecret)'));
  assert.ok(donations.includes('readDonationCapability(window.localStorage, id)'));
  assert.ok(donations.includes('clearDonationCapability(window.localStorage, tracking.id)'));
  assert.ok(!/(?:save|read|clear)DonationCapability\(window\.sessionStorage/.test(donations), 'capabilities must not be stored in sessionStorage');
  assert.ok(donations.includes('Chỉ bật trên thiết bị riêng; người dùng chung thiết bị cũng có thể gửi khiếu nại hoặc bổ sung minh chứng.'));
  assert.ok(!donations.includes('trong phiên trình duyệt này'));
});

test('the second-best dispatch banner is gated by a completed mission in the current cycle', () => {
  const coordinator = source('../src/features/coordinator/Coordinator.tsx');
  assert.match(coordinator, /hasCompletedMissionInCycle\(/);
  assert.match(coordinator, /detail\?\.mission_history\?\.items \?\? \[\], detail\?\.work_cycle/);
  assert.match(coordinator, /const nextTeam = detail && detail\.status === 'TRIAGED' && !detail\.active_missions\?\.items\.length &&\s*!hasCompletedMissionInCurrentCycle/);
});

test('volunteer mission status stays on one line inside the compact mobile table', () => {
  const volunteer = source('../src/features/volunteer/Volunteer.tsx');
  const styles = source('../src/features/volunteer/volunteer-missions.css');
  assert.match(volunteer, /className="mission-status-cell"/);
  assert.match(styles, /\.mission-status-cell[^}]*width:\s*140px/s);
  assert.match(styles, /\.mission-status[^}]*white-space:\s*nowrap/s);
  assert.match(styles, /\.mission-status[^}]*overflow-wrap:\s*normal/s);
});

test('recorded reporter outcomes use final-state wording once the SOS is closed', () => {
  const actions = source('../src/features/citizen/TrackingActions.tsx');
  assert.match(actions, /recordedOutcome && <p className="tracking-outcome__recorded" role="status">\s*Bạn đã báo: <strong>\{OUTCOME_LABEL\[recordedOutcome\]\}<\/strong>\. \{outcomeMessageForStatus\(tracking\.status, recordedOutcome\)\}/);
  assert.match(actions, /outcomeError && !recordedOutcome/);
  assert.doesNotMatch(actions, /setOutcomeError\(outcome ===/);
});

test('the SOS receipt waits for evidence uploads before opening tracking', () => {
  const sos = source('../src/features/citizen/SosForm.tsx');
  assert.match(sos, /busy && files\.length > 0 && <p[^>]*>[^<]*Đang tải tệp minh chứng/);
  assert.match(sos, /disabled=\{busy\} onClick=\{\(\) => onTrack\(created\.tracking_code\)\}/);
});

test('the SOS update form previews previously sent evidence separately from the new file', () => {
  const actions = source('../src/features/citizen/TrackingActions.tsx');
  const form = actions.slice(actions.indexOf('<form className="form-stack tracking-update-form"'));
  assert.match(form, /Ảnh và video đã gửi[\s\S]*?<EvidenceGallery items=\{evidence\} requestOptions=\{\{ headers: headers\(code\) \}\}/);
  assert.match(form, /Bổ sung ảnh hoặc video[\s\S]*?<SelectedFiles files=\{file \? \[file\] : \[\]\}/);
});

test('an active mission shows delivery at the SOS even when the team can still request more goods', () => {
  const panel = source('../src/features/supply/MissionSupplyPanel.tsx');
  assert.match(panel, /!open && received && \(\s*<div className="supply-received"[\s\S]*?received\.delivered_at\s*\? '✓ Đội đã xác nhận giao hàng cho người cần hỗ trợ'/);
  assert.match(panel, /item\.delivered_at && <div[^>]*>Đội đã giao tại điểm SOS/);
});
