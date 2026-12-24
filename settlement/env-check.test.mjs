// scripts/check-env.py must catch an environment variable that the service reads but the
// docs do not list, and one the docs list but nothing reads. These tests run it against
// small throwaway folders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const script = join(repo, 'scripts', 'check-env.py');

const good = {
  'api/rooms.py': 'import os\ndb = os.environ["DATABASE_URL"]\npaused = os.environ.get("OPAL_PAUSE", "")\n',
  'api/_network.py': 'import os\nNETWORKS = {"devnet": {"key_env": "HELIUS_DEVNET_API_KEY"}, "mainnet": {"key_env": "HELIUS_MAINNET_API_KEY"}}\n'
    + 'name = os.environ.get("OPAL_NETWORK", "devnet")\nrelease = os.environ.get("OPAL_MAINNET_RELEASE")\n',
  'api/_rooms_test.py': 'import os\nos.environ.get("ONLY_IN_A_TEST")\n',
  '.env.example': '# database\nDATABASE_URL=\nHELIUS_DEVNET_API_KEY=\n# OPAL_NETWORK=devnet\n# OPAL_PAUSE=\n',
  'docs/development.md': '| Variable | Purpose |\n| --- | --- |\n| `DATABASE_URL` | db |\n| `HELIUS_DEVNET_API_KEY` | key |\n| `OPAL_NETWORK` | network |\n| `OPAL_PAUSE` | pause |\n',
  'docs/mainnet/READINESS.md': 'Needs `OPAL_MAINNET_RELEASE=approved-real-funds` and a key in `HELIUS_MAINNET_API_KEY`.\n',
};

function run(changes = {}) {
  const root = mkdtempSync(join(tmpdir(), 'opal-env-'));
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

test('the repository as committed lists exactly the variables the service reads', () => {
  const result = spawnSync('python3', ['-I', script], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('a matching example file and table pass, and test files are not counted', () => {
  const result = run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /6 variable\(s\) read by the service, 0 problem\(s\)/);
});

test('a variable the service reads must be in .env.example and in the table', () => {
  const extra = good['api/rooms.py'] + 'origin = os.getenv("OPAL_ORIGIN")\n';
  fails({ 'api/rooms.py': extra }, /OPAL_ORIGIN is read in api\/rooms\.py but missing from \.env\.example/);
  fails({ 'api/rooms.py': extra }, /OPAL_ORIGIN is read in api\/rooms\.py but missing from the table in docs\/development\.md/);
  fails({ '.env.example': good['.env.example'].replace('# OPAL_PAUSE=\n', '') }, /OPAL_PAUSE is read in api\/rooms\.py but missing from \.env\.example/);
});

test('a variable nothing reads must not stay in the docs', () => {
  fails({ '.env.example': good['.env.example'] + 'OPAL_OLD_SWITCH=\n' }, /OPAL_OLD_SWITCH is in \.env\.example but no function reads it/);
  fails({ 'docs/development.md': good['docs/development.md'] + '| `OPAL_OLD_SWITCH` | gone |\n' }, /OPAL_OLD_SWITCH is in the table in docs\/development\.md but no function reads it/);
});

test('the mainnet variables stay out of .env.example and are described under docs/mainnet', () => {
  fails({ '.env.example': good['.env.example'] + '# OPAL_MAINNET_RELEASE=\n' }, /OPAL_MAINNET_RELEASE must not appear in \.env\.example/);
  fails({ '.env.example': good['.env.example'] + 'HELIUS_MAINNET_API_KEY=\n' }, /HELIUS_MAINNET_API_KEY must not appear in \.env\.example/);
  fails({ 'docs/mainnet/READINESS.md': 'Needs a key in `HELIUS_MAINNET_API_KEY`.\n' }, /OPAL_MAINNET_RELEASE is read in api\/_network\.py but not described under docs\/mainnet\//);
});

test('.env.example carries no key, no database address and no risky default', () => {
  fails({ '.env.example': good['.env.example'].replace('HELIUS_DEVNET_API_KEY=', 'HELIUS_DEVNET_API_KEY=abc123') }, /HELIUS_DEVNET_API_KEY has a value in \.env\.example/);
  fails({ '.env.example': good['.env.example'].replace('DATABASE_URL=', 'DATABASE_URL=postgresql://localhost/opal') }, /DATABASE_URL has a value in \.env\.example/);
  fails({ '.env.example': good['.env.example'].replace('# OPAL_NETWORK=devnet', 'OPAL_NETWORK=mainnet') }, /OPAL_NETWORK in \.env\.example must be devnet or empty/);
  fails({ '.env.example': good['.env.example'].replace('# OPAL_PAUSE=', 'OPAL_PAUSE=1') }, /OPAL_PAUSE must not be switched on/);
});
