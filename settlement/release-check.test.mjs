// scripts/check-release.py must catch version numbers that no longer agree: versions.json,
// the changelog and the pinned privacy SDK. These tests run it against small throwaway folders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const script = join(repo, 'scripts', 'check-release.py');

const changelog = '# Changelog\n\n## Unreleased\n\nNothing yet.\n\n## [0.5.0] - 2026-12-24\n\n### Added\n\n- A thing.\n\n## [0.4.0] - 2026-12-16\n\n## [0.3.0] - 2026-12-16\n';
const versions = {
  components: {
    site: { version: '0.5.0', path: 'public/' },
    settlement: { version: '0.5.0', path: 'settlement/', bundle: 'public/devnet-room.mjs' },
    rooms: { version: '0.5.0', path: 'api/' },
  },
  network: 'devnet',
  mainnet: 'locked',
  privacy_sdk: '@heliuslabs/spr 0.10.1-alpha',
};
const pkg = version => JSON.stringify({ dependencies: { '@heliuslabs/spr': version } });
const lock = version => JSON.stringify({ packages: { 'node_modules/@heliuslabs/spr': { version } } });
const good = {
  'CHANGELOG.md': changelog,
  'versions.json': JSON.stringify(versions),
  'settlement/package.json': pkg('0.10.1-alpha'),
  'settlement/package-lock.json': lock('0.10.1-alpha'),
  'public/devnet-room.mjs': '',
  'api/rooms.py': '',
};
const withVersions = change => { const copy = structuredClone(versions); change(copy); return { 'versions.json': JSON.stringify(copy) }; };

function run(changes = {}, today = '2026-12-25') {
  const root = mkdtempSync(join(tmpdir(), 'opal-release-'));
  try {
    for (const [path, text] of Object.entries({ ...good, ...changes })) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return spawnSync('python3', ['-I', script, root], { encoding: 'utf8', env: { ...process.env, OPAL_CHECK_TODAY: today } });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const fails = (changes, pattern, today) => { const r = run(changes, today); assert.equal(r.status, 1, r.stdout + r.stderr); assert.match(r.stdout, pattern); };

test('the repository as committed agrees with itself', () => {
  const result = spawnSync('python3', ['-I', script], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('matching files pass', () => {
  const result = run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /release 0\.5\.0, 0 problem\(s\)/);
});

test('every component must carry the newest release of the changelog', () => {
  fails(withVersions(v => { v.components.rooms.version = '0.4.0'; }), /versions\.json: rooms is at 0\.4\.0, but the newest release in CHANGELOG\.md is 0\.5\.0/);
  fails({ 'CHANGELOG.md': changelog.replace('## [0.5.0] - 2026-12-24', '## [0.6.0] - 2026-12-25') }, /site is at 0\.5\.0, but the newest release in CHANGELOG\.md is 0\.6\.0/);
  fails(withVersions(v => { v.components.site.path = 'site/'; }), /the path of site does not exist: site\//);
  fails(withVersions(v => { v.components.settlement.bundle = 'public/room.mjs'; }), /the bundle of settlement does not exist/);
});

test('the changelog must be in order, with real dates that are not in the future', () => {
  fails({ 'CHANGELOG.md': changelog.replace('## Unreleased\n\nNothing yet.\n\n', '') }, /the first section must be Unreleased/);
  fails({ 'CHANGELOG.md': changelog.replace('[0.4.0]', '[0.5.0]') }, /0\.5\.0 appears twice/);
  fails({ 'CHANGELOG.md': changelog.replace('[0.3.0]', '[0.4.1]') }, /0\.4\.1 is listed below 0\.4\.0/);
  fails({ 'CHANGELOG.md': changelog.replace('2026-12-16\n\n## [0.3.0]', '2026-12-10\n\n## [0.3.0]') }, /0\.3\.0 is dated after 0\.4\.0/);
  fails({ 'CHANGELOG.md': changelog.replace('2026-12-24', '2026-13-24') }, /0\.5\.0 has the date '2026-13-24', which is not a date/);
  fails({}, /0\.5\.0 is dated 2026-12-24, which is in the future/, '2026-12-20');
  fails({ 'CHANGELOG.md': changelog.replace('## [0.4.0] - 2026-12-16', '## 0.4.0 (16 December)') }, /cannot read the release heading '## 0\.4\.0 \(16 December\)'/);
});

test('the privacy SDK must be one exact version, the same in all three files', () => {
  fails({ 'settlement/package.json': pkg('0.11.0-alpha'), 'settlement/package-lock.json': lock('0.11.0-alpha') }, /privacy_sdk is '@heliuslabs\/spr 0\.10\.1-alpha', but settlement\/package\.json pins 0\.11\.0-alpha/);
  fails({ 'settlement/package-lock.json': lock('0.10.2-alpha') }, /package-lock\.json: installs @heliuslabs\/spr 0\.10\.2-alpha, but settlement\/package\.json pins 0\.10\.1-alpha/);
  fails({ 'settlement/package.json': pkg('^0.10.1-alpha') }, /must be pinned to one exact version, found \^0\.10\.1-alpha/);
});

test('versions.json must keep saying Devnet, with mainnet locked', () => {
  fails(withVersions(v => { v.network = 'mainnet'; }), /network must be devnet/);
  fails(withVersions(v => { v.mainnet = 'open'; }), /mainnet must be locked/);
});
