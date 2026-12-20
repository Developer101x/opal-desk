// The CI guard scripts/check-mainnet-lock.mjs must fail when either release flag is switched on,
// and when a flag can no longer be found. These tests run it against throwaway copies of the two
// files. The real files are only read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const script = join(repo, 'scripts', 'check-mainnet-lock.mjs');
const files = ['settlement/network.mjs', 'api/_network.py'];

function run(root) {
  return spawnSync(process.execPath, root ? [script, root] : [script], { encoding: 'utf8' });
}

// A copy of the two files, each passed through its own edit.
function copy(edits = {}) {
  const root = mkdtempSync(join(tmpdir(), 'opal-lock-'));
  for (const file of files) {
    mkdirSync(join(root, file, '..'), { recursive: true });
    const text = readFileSync(join(repo, file), 'utf8');
    writeFileSync(join(root, file), edits[file] ? edits[file](text) : text);
  }
  return root;
}

function check(edits, expectStatus, expectText) {
  const root = copy(edits);
  try {
    const result = run(root);
    assert.equal(result.status, expectStatus, result.stdout + result.stderr);
    if (expectText) assert.match(result.stderr, expectText);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('the repository as committed is locked', () => {
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /settlement\/network\.mjs: locked/);
  assert.match(result.stdout, /api\/_network\.py: locked/);
});

test('an untouched copy passes', () => check({}, 0));

test('switching on the browser flag fails the check', () => {
  check({ 'settlement/network.mjs': t => t.replace('MAINNET_RELEASE_APPROVED = false', 'MAINNET_RELEASE_APPROVED = true') },
    1, /settlement\/network\.mjs: MAINNET_RELEASE_APPROVED is true/);
});

test('switching on the service flag fails the check', () => {
  check({ 'api/_network.py': t => t.replace('MAINNET_RELEASE_APPROVED = False', 'MAINNET_RELEASE_APPROVED = True') },
    1, /api\/_network\.py: MAINNET_RELEASE_APPROVED is True/);
});

test('a flag that is renamed, removed or made dynamic fails the check', () => {
  check({ 'settlement/network.mjs': t => t.replace('export const MAINNET_RELEASE_APPROVED', 'export const RELEASE_OK') }, 1, /not found/);
  check({ 'api/_network.py': t => t.replace(/^MAINNET_RELEASE_APPROVED = False$/m, '') }, 1, /not found/);
  check({ 'api/_network.py': t => t.replace('MAINNET_RELEASE_APPROVED = False', 'MAINNET_RELEASE_APPROVED = os.environ.get("X") == "1"') }, 1);
  check({ 'settlement/network.mjs': t => t.replace('MAINNET_RELEASE_APPROVED = false;', 'MAINNET_RELEASE_APPROVED = !!globalThis.OPAL_UNLOCK;') }, 1);
});

test('a flag set to an expression that starts with the locked value fails the check', () => {
  check({ 'api/_network.py': t => t.replace('MAINNET_RELEASE_APPROVED = False', 'MAINNET_RELEASE_APPROVED = False or True') }, 1);
  check({ 'settlement/network.mjs': t => t.replace('MAINNET_RELEASE_APPROVED = false;', 'MAINNET_RELEASE_APPROVED = false || true;') }, 1);
});

test('a second assignment further down fails the check', () => {
  check({ 'api/_network.py': t => t + '\nMAINNET_RELEASE_APPROVED = True\n' }, 1, /assigned 2 times/);
  check({ 'api/_network.py': t => t + '\nimport _network\n_network.MAINNET_RELEASE_APPROVED |= True\n' }, 1, /assigned 2 times/);
});

test('a comparison or a comment after the flag does not trip the check', () => {
  check({ 'api/_network.py': t => t.replace('MAINNET_RELEASE_APPROVED = False', 'MAINNET_RELEASE_APPROVED = False  # locked')
    + '\nassert MAINNET_RELEASE_APPROVED == False\n' }, 0);
  check({ 'settlement/network.mjs': t => t.replace('MAINNET_RELEASE_APPROVED = false;', 'MAINNET_RELEASE_APPROVED = false; // locked')
    + '\nif (MAINNET_RELEASE_APPROVED === true) throw new Error();\n' }, 0);
});
