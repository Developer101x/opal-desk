// scripts/check-audit-scope.py must notice a function, page script or bundled module that the
// security review brief does not name. These tests run it against small throwaway folders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const script = join(repo, 'scripts', 'check-audit-scope.py');

const brief = rows => `# Scope\n\n## In scope\n\n| Area | Files |\n| --- | --- |\n${rows.map(row => `| x | ${row} |`).join('\n')}\n\n## Out of scope\n\n- \`settlement/capture.mjs\`\n`;
const rows = [
  '`api/rooms.py`, `api/_network.py`, `api/network.py`',
  '`public/room.js`, `public/tick.js`',
  '`settlement/browser-room.mjs` with `swap.mjs` (bundled to `public/devnet-room.mjs`)',
  '`public/settlement-signatures.mjs`',
];
const good = {
  'docs/mainnet/AUDIT-SCOPE.md': brief(rows),
  'api/rooms.py': 'from _network import x\n',
  'api/_network.py': 'x = 1\n',
  'api/network.py': 'x = 1\n',
  'api/_rooms_test.py': '',
  'api/_testkit.py': '',
  'public/desk.html': '<script defer src="/api/network"></script><script defer src="/room.js?v=3"></script>',
  'public/room.js': "new Worker('/tick.js'); await import('/devnet-room.mjs');\n",
  'public/tick.js': 'setInterval(() => postMessage(0), 3000);\n',
  'public/devnet-room.mjs': '',
  'public/settlement-signatures.mjs': '',
  'settlement/browser-room.mjs': "import {a} from '@heliuslabs/spr/client';\nimport {b} from './node_modules/x/y.js';\nimport {c} from './swap.mjs';\nimport {d} from '../public/settlement-signatures.mjs';\n",
  'settlement/swap.mjs': '',
  'settlement/swap.test.mjs': "import {c} from './swap.mjs';\n",
};

function run(changes = {}) {
  const root = mkdtempSync(join(tmpdir(), 'opal-scope-'));
  try {
    for (const [path, text] of Object.entries({ ...good, ...changes })) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return spawnSync('python3', ['-I', script, root], { encoding: 'utf8' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const fails = (changes, pattern) => { const r = run(changes); assert.equal(r.status, 1, r.stdout + r.stderr); assert.match(r.stdout, pattern); };

test('the brief as committed names every file that runs for a trader', () => {
  const result = spawnSync('python3', ['-I', script], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('a complete table passes; tests, packages and the generated bundle are not asked for', () => {
  const result = run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /lines in 8 file\(s\)\n0 problem\(s\)/);
});

test('a new function or helper in api/ must be in the table', () => {
  fails({ 'api/rpc.py': 'x = 1\n' }, /api\/rpc\.py is not in the scope table .* \(a function or its helper\)/);
  fails({ 'api/_keys.py': 'x = 1\n' }, /api\/_keys\.py is not in the scope table/);
});

test('what the room page loads must be in the table', () => {
  fails({ 'public/desk.html': good['public/desk.html'] + '<script src="/wallet.js?v=4"></script>', 'public/wallet.js': '' }, /public\/wallet\.js is not in the scope table .* \(loaded by public\/desk\.html\)/);
  fails({ 'public/room.js': good['public/room.js'] + "new Worker('/price.js');\n", 'public/price.js': '' }, /public\/price\.js is not in the scope table .* \(loaded by public\/room\.js\)/);
  fails({ 'docs/mainnet/AUDIT-SCOPE.md': brief(rows).replace(', `public/tick.js`', '') }, /public\/tick\.js is not in the scope table/);
});

test('what the bundle pulls in must be in the table, through more than one step', () => {
  fails({ 'settlement/swap.mjs': "import {w} from './withdrawal.mjs';\n", 'settlement/withdrawal.mjs': '' }, /settlement\/withdrawal\.mjs is not in the scope table .* \(bundled through settlement\/swap\.mjs\)/);
});

test('a file named only under another heading does not count', () => {
  fails({ 'settlement/browser-room.mjs': good['settlement/browser-room.mjs'] + "import {e} from './capture.mjs';\n", 'settlement/capture.mjs': '' }, /settlement\/capture\.mjs is not in the scope table/);
});

test('the table must not name a file that is gone, and the section must exist', () => {
  fails({ 'docs/mainnet/AUDIT-SCOPE.md': brief([...rows, '`api/old.py`']) }, /names api\/old\.py, which does not exist/);
  fails({ 'docs/mainnet/AUDIT-SCOPE.md': '# Scope\n\n## Files\n\n`api/rooms.py`\n' }, /no 'In scope' section/);
});
