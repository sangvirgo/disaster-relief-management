import { api, csrf, invalidateCsrf, newCommandKey } from '../api/client';
import type { components as IdentityComponents } from '../api/generated/identity';
import { isSubCoordinatorGrants } from './subCoordinator';

export type Grant = IdentityComponents['schemas']['MeGrant'];
export type Me = IdentityComponents['schemas']['MeResponse'];
/** Non-sensitive cookie set alongside the httpOnly session so guests skip redundant 401 checks on startup. */
export const hasSessionHint = (): boolean =>
  typeof document !== 'undefined' && /(?:^|;\s*)c48_has_session=1(?:;|$)/.test(document.cookie);
/** Remembers a successful sign-in after the server cookies expire. Contains no account data. */
export function rememberSignedInSession(signedIn: boolean) {
  try {
    if (signedIn) localStorage.setItem('c48:had-session', '1');
    else localStorage.removeItem('c48:had-session');
  } catch { /* Cookie-backed sessions still work when storage is unavailable. */ }
}
export function hadSignedInSession() {
  try { return localStorage.getItem('c48:had-session') === '1'; } catch { return false; }
}
export const me = () => api<Me>('identity', '/me');
export async function login(username: string, password: string): Promise<Me> {
  await csrf();
  await api('identity', '/auth/login', {
    method: 'POST',
    body: { username, password, client_kind: 'WEB' },
    retryAuth: false,
  });
  invalidateCsrf();
  return me();
}
export async function register(
  username: string,
  password: string,
  display_name: string,
  email: string
): Promise<{ verification: { challenge_id: string }; email_sent: boolean }> {
  return api('identity', '/auth/register', {
    method: 'POST',
    body: { username, password, display_name, email },
    idempotencyKey: newCommandKey(),
    retryAuth: false,
  });
}
export const verifyEmail = (challenge_id: string, code: string) =>
  api('identity', '/auth/email/verify', {
    method: 'POST',
    body: { challenge_id, code },
    retryAuth: false,
  });
export const resendEmailOtp = (challenge_id: string) =>
  api<{ challenge_id: string | null; email_sent: boolean }>('identity', '/auth/email/resend', {
    method: 'POST',
    body: { challenge_id },
    retryAuth: false,
  });
export const requestPasswordReset = (email: string) =>
  api<{ challenge_id: string }>('identity', '/auth/password-reset/request', {
    method: 'POST',
    body: { email: email.trim().toLowerCase() },
    idempotencyKey: newCommandKey(),
    retryAuth: false,
  });
export const confirmPasswordReset = (challenge_id: string, code: string, new_password: string) =>
  api<void>('identity', '/auth/password-reset/confirm', {
    method: 'POST',
    body: { challenge_id, code: code.trim(), new_password },
    idempotencyKey: newCommandKey(),
    retryAuth: false,
  });
export async function googleLogin(id_token: string): Promise<Me> {
  await csrf();
  await api('identity', '/auth/google', {
    method: 'POST',
    body: { id_token, client_kind: 'WEB' },
    retryAuth: false,
  });
  invalidateCsrf();
  return me();
}
export async function logout(): Promise<void> {
  try {
    await api<void>('identity', '/auth/logout', { method: 'POST' });
  } finally {
    invalidateCsrf();
  }
}
export const linkGoogle = (id_token: string) =>
  api<{ linked: true }>('identity', '/auth/google/link', {
    method: 'POST',
    body: { id_token },
  });
export async function changePassword(current_password: string, new_password: string): Promise<Me> {
  await api<void>('identity', '/auth/change-password', {
    method: 'POST',
    body: { current_password, new_password },
    idempotencyKey: newCommandKey(),
  });
  return me();
}
export const roles = (user: Me | null) =>
  new Set(user?.grants.map((grant) => grant.role_code) || []);
/** Sub-coordinator: see `isSubCoordinatorGrants`. */
export function isSubCoordinator(user: Me | null): boolean {
  return isSubCoordinatorGrants(user?.grants ?? []);
}
