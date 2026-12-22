// scripts/check-links.py must catch a Markdown link to a missing file or a missing heading.
// These tests run it against small throwaway folders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const script = join(repo, 'scripts', 'check-links.py');

function run(files) {
  const root = mkdtempSync(join(tmpdir(), 'opal-links-'));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return spawnSync('python3', ['-I', script, root], { encoding: 'utf8' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const passes = files => { const r = run(files); assert.equal(r.status, 0, r.stdout + r.stderr); };
const fails = (files, pattern) => { const r = run(files); assert.equal(r.status, 1, r.stdout + r.stderr); assert.match(r.stdout, pattern); };

const guide = '# Guide\n\n## Run it\n\n## What is private?\n\n## Run it\n\n### `npm test` and *more*\n\n<h2 align="center">Opal Desk</h2>\n<a name="custom"></a>\n';

test('the repository as committed has no broken link or anchor', () => {
  const result = spawnSync('python3', ['-I', script], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout);
});

test('links to existing files, web links and code blocks pass', () => {
  passes({
    'README.md': '[guide](docs/guide.md) [site](https://example.com/x.md) [mail](mailto:a@example.com)\n<img src="docs/pic.png">\n```\n[not a link](missing.md)\n```\n',
    'docs/guide.md': guide + '[up](../README.md) [root](/README.md)\n',
    'docs/pic.png': 'png',
  });
});

test('a link to a missing file is reported with its page', () => {
  fails({ 'README.md': '[guide](docs/gone.md)' }, /broken link in README\.md: docs\/gone\.md \(no such file\)/);
  fails({ 'README.md': '<img src="docs/gone.png">' }, /docs\/gone\.png/);
  fails({ 'docs/a.md': '[up](../gone.md)' }, /broken link in docs\/a\.md/);
});

test('heading anchors follow the rule GitHub uses', () => {
  passes({
    'README.md': '[a](docs/guide.md#run-it) [b](docs/guide.md#what-is-private) [c](docs/guide.md#run-it-1) '
      + '[d](docs/guide.md#npm-test-and-more) [e](docs/guide.md#opal-desk) [f](docs/guide.md#custom) [g](docs/guide.md#Run-It)\n',
    'docs/guide.md': guide + '[top](#guide) [same page](#run-it)\n',
  });
});

test('a link to a heading that does not exist is reported', () => {
  fails({ 'README.md': '[a](docs/guide.md#run-it-2)', 'docs/guide.md': guide }, /docs\/guide\.md#run-it-2 \(no such heading\)/);
  fails({ 'README.md': '[a](docs/guide.md#running)', 'docs/guide.md': guide }, /no such heading/);
  fails({ 'README.md': '# Title\n\n<a href="#gone">x</a>\n' }, /#gone \(no such heading\)/);
  // A heading inside a code block is not a heading.
  fails({ 'README.md': '[a](#hidden)\n\n```\n# Hidden\n```\n' }, /no such heading/);
});
