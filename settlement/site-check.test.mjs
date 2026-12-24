// scripts/check-site.mjs must catch a page that points at a missing file, a stale sitemap entry
// and an expired security.txt. These tests run it against small throwaway sites.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const script = join(repo, 'scripts', 'check-site.mjs');
const ORIGIN = 'https://opal-desk-preview.vercel.app';

const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'">`;
const HEADERS = [['X-Content-Type-Options', 'nosniff'], ['X-Frame-Options', 'DENY'], ['Content-Security-Policy', "frame-ancestors 'none'"],
  ['Referrer-Policy', 'no-referrer'], ['Strict-Transport-Security', 'max-age=63072000; includeSubDomains']];
const vercel = (headers, regions = ['fra1']) => JSON.stringify({ outputDirectory: 'public', regions, headers: [{ source: '/(.*)', headers: headers.map(([key, value]) => ({ key, value })) }] });

const good = {
  'vercel.json': vercel(HEADERS),
  'public/index.html': CSP + '<link rel="icon" href="/brand/mark.png"><script src="/app.js?v=3"></script>'
    + '<a href="/desk.html">room</a><a href="/#/docs">docs</a><a href="https://x.com/OpalDeskApp">x</a>'
    + `<meta property="og:image" content="${ORIGIN}/brand/mark.png"><script src="/api/network"></script>`,
  'public/desk.html': CSP + '<a href="/">home</a>',
  'public/security.html': CSP + '<p>report privately</p>',
  'public/app.js': "const logo = '/brand/mark.png';",
  'public/brand/mark.png': 'png',
  'public/site.webmanifest': '{"start_url":"/","icons":[{"src":"/brand/mark.png"}]}',
  'public/sitemap.xml': `<urlset><url><loc>${ORIGIN}/</loc></url><url><loc>${ORIGIN}/security.html</loc></url></urlset>`,
  'public/.well-known/security.txt': `Contact: https://x.com/OpalDeskApp\nExpires: 2027-12-16T00:00:00.000Z\nPolicy: ${ORIGIN}/security.html\n`,
  'api/network.py': '# function',
};

function run(changes = {}, now = '2026-12-21T00:00:00Z') {
  const root = mkdtempSync(join(tmpdir(), 'opal-site-'));
  try {
    for (const [path, text] of Object.entries({ ...good, ...changes })) {
      if (text === null) continue;
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return spawnSync(process.execPath, [script, root], { encoding: 'utf8', env: { ...process.env, OPAL_CHECK_NOW: now } });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function fails(changes, pattern, now) {
  const result = run(changes, now);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, pattern);
}

test('the site as committed has no broken local link', () => {
  const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('a complete small site passes', () => {
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /0 problem/);
});

test('a missing image, script or page is reported with the page that names it', () => {
  fails({ 'public/brand/mark.png': null }, /public\/index\.html: \/brand\/mark\.png does not exist/);
  fails({ 'public/app.js': null }, /public\/index\.html: \/app\.js\?v=3 does not exist/);
  fails({ 'public/desk.html': null }, /\/desk\.html does not exist/);
  fails({ 'api/network.py': null }, /\/api\/network does not exist/);
});

test('an image path inside a script or stylesheet is checked too', () => {
  fails({ 'public/app.js': "const logo = '/brand/gone.png';" }, /public\/app\.js: \/brand\/gone\.png does not exist/);
  fails({ 'public/site.css': '.a{background:url(/brand/gone.webp)}' }, /public\/site\.css: \/brand\/gone\.webp does not exist/);
});

test('manifest icons and sitemap entries must exist', () => {
  fails({ 'public/site.webmanifest': '{"icons":[{"src":"/brand/icon-512.png"}]}' }, /site\.webmanifest: \/brand\/icon-512\.png does not exist/);
  fails({ 'public/sitemap.xml': `<urlset><url><loc>${ORIGIN}/old.html</loc></url></urlset>` }, /sitemap\.xml: .*old\.html does not exist/);
  fails({ 'public/sitemap.xml': '<urlset><url><loc>https://example.com/</loc></url></urlset>' }, /is not on/);
});

test('security.txt must exist, name a contact and a real policy page, and not be near expiry', () => {
  fails({ 'public/.well-known/security.txt': null }, /security\.txt is missing/);
  fails({ 'public/.well-known/security.txt': 'Expires: 2027-12-16T00:00:00.000Z\n' }, /no Contact field/);
  fails({ 'public/.well-known/security.txt': 'Contact: https://x.com/OpalDeskApp\n' }, /no valid Expires field/);
  fails({ 'public/security.html': null }, /security\.txt Policy: .*security\.html does not exist/);
  fails({}, /expired on/, '2028-01-01T00:00:00Z');
  fails({}, /expires within 30 days/, '2027-12-01T00:00:00Z');
  assert.equal(run({}, '2027-11-01T00:00:00Z').status, 0);
});

test('every page needs a strict Content-Security-Policy and no inline code', () => {
  const page = policy => ({ 'public/desk.html': `<meta http-equiv="Content-Security-Policy" content="${policy}"><a href="/">home</a>` });
  const strict = "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";
  assert.equal(run(page(strict + "; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https://api.devnet.solana.com")).status, 0);
  fails({ 'public/desk.html': '<a href="/">home</a>' }, /public\/desk\.html: no Content-Security-Policy/);
  fails(page("default-src 'self' https://cdn.example.com; object-src 'none'; base-uri 'none'; form-action 'none'"), /default-src must be 'self' only/);
  fails(page("default-src 'self'; base-uri 'none'; form-action 'none'"), /object-src must be 'none'/);
  fails(page(strict + "; script-src 'self' 'unsafe-inline'"), /script-src allows 'unsafe-inline'/);
  fails(page(strict + "; script-src 'self' 'unsafe-eval'"), /script-src allows 'unsafe-eval'/);
  fails(page(strict + '; img-src *'), /img-src allows \*/);
  fails(page(strict + '; connect-src https:'), /connect-src allows https:/);
  fails({ 'public/desk.html': CSP + '<script>alert(1)</script>' }, /inline <script>/);
  fails({ 'public/desk.html': CSP + '<style>a{}</style>' }, /inline <style>/);
  fails({ 'public/desk.html': CSP + '<a href="/" onclick="go()">home</a>' }, /inline event handler/);
});

test('vercel.json must keep the security headers on every route', () => {
  for (const [name] of HEADERS) {
    fails({ 'vercel.json': vercel(HEADERS.filter(([key]) => key !== name)) }, new RegExp(`vercel\\.json: ${name} is missing or weakened`));
  }
  const swap = (name, value) => vercel(HEADERS.map(([key, old]) => [key, key === name ? value : old]));
  fails({ 'vercel.json': swap('X-Frame-Options', 'SAMEORIGIN') }, /X-Frame-Options is missing or weakened/);
  fails({ 'vercel.json': swap('Referrer-Policy', 'unsafe-url') }, /Referrer-Policy is missing or weakened/);
  fails({ 'vercel.json': swap('Strict-Transport-Security', 'max-age=3600') }, /shorter than one year/);
  fails({ 'vercel.json': JSON.stringify({ ...JSON.parse(vercel(HEADERS)), outputDirectory: '.' }) }, /outputDirectory must be public/);
  fails({ 'vercel.json': null }, /vercel\.json is missing/);
});

test('vercel.json must say where the functions run, or they end up an ocean away from the database', () => {
  for (const regions of [null, [], ['fra1', 'iad1'], 'fra1']) fails({ 'vercel.json': vercel(HEADERS, regions) }, /vercel\.json: regions must name the one region the database is in/);
});
