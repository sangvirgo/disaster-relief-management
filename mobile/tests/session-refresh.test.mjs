import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { AxiosError, create } from 'axios';
import ts from 'typescript';

const source = readFileSync(new URL('../src/api/client.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
});

function sessionFixture(adapter, refresh) {
  let accessToken = 'old-access';
  let refreshToken = 'old-refresh';
  const module = { exports: {} };
  const dependencies = {
    axios: { create: options => create({ ...options, adapter }), post: refresh },
    'react-native': {},
    'expo-constants': {},
    '../utils/secureStore': {
      generateUUID: () => 'generated-key',
      StorageService: {
        getAccessToken: async () => accessToken,
        getRefreshToken: async () => refreshToken,
        async saveTokens(access, nextRefresh) {
          accessToken = access;
          refreshToken = nextRefresh;
        },
        async clearTokens() {
          accessToken = null;
          refreshToken = null;
        },
      },
    },
  };
  runInNewContext(outputText, {
    exports: module.exports,
    require: name => dependencies[name],
    process: { env: { EXPO_PUBLIC_API_BASE_URL: 'https://api.example.test' } },
    __DEV__: false,
  });
  return module.exports;
}

test('Google email conflicts direct the user to password login without linking instructions', async () => {
  const { apiClient } = sessionFixture(async config => {
    throw new AxiosError('conflict', 'ERR_BAD_REQUEST', config, undefined, {
      status: 409, data: { code: 'GOOGLE_ACCOUNT_LINK_REQUIRED', message: 'Liên kết Google' },
    });
  });
  await assert.rejects(apiClient.post('/identity/auth/google', {}), error => {
    assert.equal(error.code, 'GOOGLE_ACCOUNT_LINK_REQUIRED');
    assert.match(error.message, /tên đăng nhập và mật khẩu/);
    assert.doesNotMatch(error.message, /liên kết/i);
    return true;
  });
});

test('concurrent 401 responses share one rotation and keep their command keys', async () => {
  let refreshCount = 0;
  const attempts = [];
  const { apiClient } = sessionFixture(async config => {
    const authorization = config.headers.get('Authorization');
    attempts.push({ url: config.url, authorization, key: config.headers.get('Idempotency-Key') });
    if (authorization === 'Bearer old-access') {
      throw new AxiosError('expired', 'ERR_BAD_REQUEST', config, undefined, {
        status: 401, data: { code: 'SESSION_EXPIRED' },
      });
    }
    return { data: { ok: true }, status: 200, config };
  }, async (_url, body) => {
    refreshCount += 1;
    assert.equal(body.refresh_token, 'old-refresh');
    return { data: { access_token: 'new-access', refresh_token: 'new-refresh' } };
  });

  await Promise.all([
    apiClient.post('/one', {}, { headers: { 'Idempotency-Key': 'one' } }),
    apiClient.post('/two', {}, { headers: { 'Idempotency-Key': 'two' } }),
  ]);

  assert.equal(refreshCount, 1);
  for (const key of ['one', 'two']) {
    assert.deepEqual(attempts.filter(attempt => attempt.url === `/${key}`).map(attempt => [
      attempt.authorization, attempt.key,
    ]), [['Bearer old-access', key], ['Bearer new-access', key]]);
  }
});

test('a suspended session sends guest calls without its stored bearer token', async () => {
  const { apiClient, setNativeSessionSuspended } = sessionFixture(async config => ({
    data: config.headers.get('Authorization'), status: 200, config,
  }), () => assert.fail('a guest call should never rotate the stored session'));

  setNativeSessionSuspended(true);
  const response = await apiClient.get('/public');
  assert.equal(response.data, undefined);
});

test('a delayed refresh cannot replay an old command after a new account signs in', async () => {
  let startRefresh;
  let finishRefresh;
  const started = new Promise(resolve => { startRefresh = resolve; });
  const refreshResponse = new Promise(resolve => { finishRefresh = resolve; });
  const attempts = [];
  const { apiClient, saveNativeSession } = sessionFixture(async config => {
    const authorization = config.headers.get('Authorization');
    attempts.push([config.url, authorization]);
    if (authorization === 'Bearer old-access') {
      throw new AxiosError('expired', 'ERR_BAD_REQUEST', config, undefined, {
        status: 401, data: { code: 'SESSION_EXPIRED' },
      });
    }
    return { data: { ok: true }, status: 200, config };
  }, () => {
    startRefresh();
    return refreshResponse;
  });

  const command = apiClient.post('/old-command', {});
  const rejected = assert.rejects(command, { code: 'SESSION_EXPIRED' });
  await started;
  await saveNativeSession('other-account-access', 'other-account-refresh');
  finishRefresh({ data: { access_token: 'rotated-old-access', refresh_token: 'rotated-old-refresh' } });
  await rejected;
  await apiClient.get('/new-account');

  assert.deepEqual(attempts, [
    ['/old-command', 'Bearer old-access'],
    ['/new-account', 'Bearer other-account-access'],
  ]);
});
