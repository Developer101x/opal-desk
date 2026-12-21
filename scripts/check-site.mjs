#!/usr/bin/env node
// Checks the static site in public/ without a browser or a network:
//   - every local href and src in the HTML pages points at a file that exists
//   - every image path named in the page scripts and stylesheets exists
//   - the web manifest icons, the sitemap entries and security.txt point at real pages
//   - security.txt has not expired and will not expire within 30 days
// Run with `node scripts/check-site.mjs`. An optional first argument names another checkout.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.argv[2] ? process.argv[2].replace(/\/?$/, '/') : fileURLToPath(new URL('..', import.meta.url));
const site = join(root, 'public');
const ORIGIN = 'https://opal-desk-preview.vercel.app';
const problems = [];

function walk(dir, found = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, found);
    else found.push(path);
  }
  return found;
}

// The file a site path is served from, or null when nothing serves it.
function served(path) {
  let clean = path.split('#')[0].split('?')[0];
  if (clean.startsWith(ORIGIN)) clean = clean.slice(ORIGIN.length) || '/';
  if (!clean.startsWith('/')) return undefined; // another site, mailto:, a relative fragment
  if (clean === '/') return existsSync(join(site, 'index.html')) ? 'index.html' : null;
  if (clean.startsWith('/api/')) {
    const fn = join(root, 'api', clean.slice(5) + '.py');
    return existsSync(fn) ? fn : null;
  }
  const file = join(site, decodeURIComponent(clean));
  return existsSync(file) && statSync(file).isFile() ? file : null;
}

function expect(source, target) {
  if (served(target) === null) problems.push(`${source}: ${target} does not exist`);
}

const files = walk(site);
const rel = file => file.slice(root.length);

for (const file of files.filter(f => f.endsWith('.html'))) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(/\b(?:href|src|content)="([^"]+)"/g)) {
    const target = match[1];
    if (target.startsWith('/') || target.startsWith(ORIGIN)) expect(rel(file), target);
  }
}

// Image paths written as text in scripts and stylesheets, such as '/brand/opal-mark.png'.
for (const file of files.filter(f => /\.(js|css)$/.test(f) && !f.endsWith('devnet-room.mjs'))) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(/["'(`](\/(?:brand|projects|walkthrough)\/[^"'()`\s?#]+\.(?:png|jpg|jpeg|webp|svg|webm))/g)) {
    if (!match[1].includes('${')) expect(rel(file), match[1]);
  }
}

// Two image paths in the home page script are built from lists: the recorded walk-through steps
// ('1-seller-offer', ...) and the project logos (third entry of each project). Check every name.
const preview = join(site, 'preview', 'preview.js');
if (existsSync(preview)) {
  const text = readFileSync(preview, 'utf8');
  if (text.includes('/walkthrough/${')) {
    const steps = [...text.matchAll(/\['(\d-[a-z-]+)'/g)].map(m => m[1]);
    if (!steps.length) problems.push('public/preview/preview.js: no walk-through step names found. Update scripts/check-site.mjs.');
    for (const step of steps) expect('public/preview/preview.js', `/walkthrough/${step}.png`);
  }
  if (text.includes('/projects/${')) {
    const list = (text.match(/const projects = (\[\[.*?\]\]);/s) || [])[1];
    const logos = list ? [...list.matchAll(/\[[^\]]*?'([a-z0-9-]+)'\]/g)].map(m => m[1]) : [];
    if (!logos.length) problems.push('public/preview/preview.js: no project logo names found. Update scripts/check-site.mjs.');
    for (const logo of logos) expect('public/preview/preview.js', `/projects/${logo}.png`);
  }
}

const manifest = join(site, 'site.webmanifest');
if (existsSync(manifest)) {
  const data = JSON.parse(readFileSync(manifest, 'utf8'));
  for (const icon of data.icons || []) expect('public/site.webmanifest', icon.src);
  expect('public/site.webmanifest', data.start_url || '/');
}

const sitemap = join(site, 'sitemap.xml');
if (existsSync(sitemap)) {
  for (const match of readFileSync(sitemap, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)) {
    if (!match[1].startsWith(ORIGIN)) problems.push(`public/sitemap.xml: ${match[1]} is not on ${ORIGIN}`);
    else expect('public/sitemap.xml', match[1]);
  }
}

const security = join(site, '.well-known', 'security.txt');
if (!existsSync(security)) {
  problems.push('public/.well-known/security.txt is missing');
} else {
  const text = readFileSync(security, 'utf8');
  const field = name => (text.match(new RegExp(`^${name}:\\s*(\\S+)\\s*$`, 'm')) || [])[1];
  if (!field('Contact')) problems.push('security.txt: no Contact field');
  for (const name of ['Policy', 'Canonical']) if (field(name)) expect('security.txt ' + name, field(name));
  const expires = Date.parse(field('Expires') || '');
  const now = process.env.OPAL_CHECK_NOW ? Date.parse(process.env.OPAL_CHECK_NOW) : Date.now();
  if (Number.isNaN(expires)) problems.push('security.txt: no valid Expires field');
  else if (expires < now) problems.push('security.txt: expired on ' + field('Expires'));
  else if (expires - now < 30 * 86400e3) problems.push('security.txt: expires within 30 days, on ' + field('Expires'));
}

for (const problem of problems) console.error(problem);
console.log(`${files.length} files checked, ${problems.length} problem(s)`);
process.exit(problems.length ? 1 : 0);
