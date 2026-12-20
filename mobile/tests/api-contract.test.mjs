import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const normalize = path => path.replace(/\{[^}]+\}/g, '{}');

for (const service of ['identity', 'response', 'logistics']) {
  test(`${service} Mobile HTTP methods and paths exist in OpenAPI`, () => {
    const { paths } = JSON.parse(read(`../../contracts/openapi/${service}.json`));
    const endpoints = new Set(Object.entries(paths).flatMap(([path, operations]) =>
      Object.keys(operations).map(method => method + ' /' + service + normalize(path))));
    const file = ts.createSourceFile('api.ts', read(`../src/api/${service}Api.ts`), ts.ScriptTarget.Latest);
    const calls = [];
    function visit(node) {
      if (ts.isCallExpression(node) && node.expression.getText(file).startsWith('apiClient.')) {
        const method = node.expression.name.text;
        const path = node.arguments[0].getText(file).slice(1, -1);
        const variants = path.includes('${action}') ? ['deliver', 'returns'] : [''];
        for (const action of variants) {
          calls.push(method + ' ' + normalize(path.replace('${action}', action).replace(/\$\{/g, '{')));
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
    assert.ok(calls.length > 0);
    assert.deepEqual(calls.filter(call => !endpoints.has(call)), []);
  });
}

test('both Mobile event streams are declared as SSE in the Response contract', () => {
  const { paths } = JSON.parse(read('../../contracts/openapi/response.json'));
  for (const [file, path] of [
    ['../src/features/tracking/watchTracking.ts', '/requests/track/updates'],
    ['../src/hooks/useNoticeUpdates.ts', '/notices/updates'],
  ]) {
    assert.ok(read(file).includes('/response' + path));
    assert.ok(paths[path].get.responses['200'].content['text/event-stream']);
  }
});
