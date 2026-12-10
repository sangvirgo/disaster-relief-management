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
