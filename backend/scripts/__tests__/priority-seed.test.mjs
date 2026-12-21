import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('priority evaluation SQL matches the frozen report', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../db/emit-priority-seed.mjs', import.meta.url)), '--check']);
});
