// scripts/check-doc-messages.py must notice a message the troubleshooting guide quotes that the
// code no longer shows. These tests run it against small throwaway folders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const script = join(repo, 'scripts', 'check-doc-messages.py');

const good = {
  'docs/troubleshooting.md': '# Guide\n\n> Room unavailable.\n\nThe link is old.\n\n> Opal Desk is paused by its operator. Nothing moved.\n\n> Sign again in your wallet.\n',
  'public/room.js': "show('Sign again in your wallet.');\n",
  'api/rooms.py': 'raise Problem(403, "Room unavailable.")\nPAUSED = ("Opal Desk is paused by its operator. "\n                  "Nothing moved.")\n',
  'settlement/browser-room.mjs': '',
  'settlement/refusal.mjs': '',
  'settlement/patient-fetch.mjs': '',
  'settlement/test-tokens.mjs': '',
};

function run(changes = {}) {
  const root = mkdtempSync(join(tmpdir(), 'opal-messages-'));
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

test('every message the guide quotes is still in the code as committed', () => {
  const result = spawnSync('python3', ['-I', script], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('messages found in any source pass, also one split over two indented Python lines', () => {
  const result = run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /3 quoted message\(s\), 0 missing/);
});

test('a reworded message in the page or the service is reported', () => {
  fails({ 'public/room.js': "show('Please sign again in your wallet.');\n" }, /not in the code any more: Sign again in your wallet\.\n3 quoted message\(s\), 1 missing/);
  fails({ 'api/rooms.py': good['api/rooms.py'].replace('Room unavailable.', 'Room not found.') }, /not in the code any more: Room unavailable\./);
  fails({ 'api/rooms.py': good['api/rooms.py'].replace('Nothing moved.', 'No funds moved.') }, /not in the code any more: Opal Desk is paused by its operator\. Nothing moved\./);
});

test('a message must match word for word, not only in part', () => {
  fails({ 'docs/troubleshooting.md': good['docs/troubleshooting.md'] + '\n> Room unavailable. Ask for a new link.\n' }, /not in the code any more: Room unavailable\. Ask for a new link\.\n4 quoted message\(s\), 1 missing/);
});

test('a guide without any quoted message fails, so the check cannot pass on nothing', () => {
  fails({ 'docs/troubleshooting.md': '# Guide\n\nNo quotes here.\n' }, /no quoted messages found in docs\/troubleshooting\.md/);
});
