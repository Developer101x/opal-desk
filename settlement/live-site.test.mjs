// scripts/check-live-site.mjs asks the deployed site what a visitor needs. Here a pretend site
// answers. These tests make no network calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkLiveSite, liveOrigin } from '../scripts/check-live-site.mjs';

const origin = 'https://desk.example';
const site = {
  'GET /desk.html': [200, '<title>Quote room · Opal Desk</title>'],
  'GET /devnet-room.mjs': [200, 'export{x as connectRoom};'],
  'GET /api/network': [200, 'window.OPAL_NETWORK="devnet";\nwindow.OPAL_SKEW=1798123456789-Date.now();\n'],
  'POST /api/rooms {"action":"settled"}': [200, '{"swaps":[]}'],
};
// `changes` replaces an answer: a status and body, an Error to throw, or a function of the try's number.
async function check(changes = {}) {
  const answers = { ...site, ...changes }, asked = {}, pauses = [];
  const fetch = async (url, { method = 'GET', body } = {}) => {
    assert.ok(url.startsWith(origin + '/'), url);
    const name = [method, url.slice(origin.length), body].filter(Boolean).join(' ');
    asked[name] = (asked[name] || 0) + 1;
    let answer = answers[name];
    if (typeof answer === 'function') answer = answer(asked[name]);
    if (answer instanceof Error) throw answer;
    return new Response(answer[1], { status: answer[0] });
  };
  return { problems: await checkLiveSite({ origin, fetch, sleep: async ms => { pauses.push(ms); } }), asked, pauses };
}

test('a site that answers everything has no problem and is asked once', async () => {
  const { problems, asked, pauses } = await check();
  assert.deepEqual(problems, []);
  assert.deepEqual(asked, Object.fromEntries(Object.keys(site).map(name => [name, 1])));
  assert.deepEqual(pauses, []);
});

test('each part that does not work is named, with what it answered', async () => {
  const { problems } = await check({
    'GET /desk.html': [404, 'NOT_FOUND'], 'GET /devnet-room.mjs': [200, '<html>'],
    'GET /api/network': Error('fetch failed'), 'POST /api/rooms {"action":"settled"}': [503, '{"error":"Room service unavailable."}'],
  });
  assert.deepEqual(problems, [
    'Room page (`/desk.html`): answered 404.',
    'Settlement code (`/devnet-room.mjs`): answered something else than expected.',
    'Network (`/api/network`): did not answer (fetch failed).',
    'Room service (`/api/rooms`): answered 503.',
  ]);
});

test('a site that no longer runs on Devnet is a problem', async () => {
  const { problems } = await check({ 'GET /api/network': [200, 'window.OPAL_NETWORK="mainnet";\n'] });
  assert.deepEqual(problems, ['Network (`/api/network`): answered something else than expected.']);
});

test('one failed answer is not a problem yet, three in a row are', async () => {
  const shaky = await check({ 'POST /api/rooms {"action":"settled"}': go => go < 3 ? [502, ''] : [200, '{"swaps":[]}'] });
  assert.deepEqual(shaky.problems, []);
  assert.equal(shaky.asked['POST /api/rooms {"action":"settled"}'], 3);
  assert.equal(shaky.pauses.length, 2);
  const down = await check({ 'POST /api/rooms {"action":"settled"}': [502, ''] });
  assert.equal(down.asked['POST /api/rooms {"action":"settled"}'], 3);
  assert.equal(down.problems.length, 1);
});

test('the address comes from the start page, so it follows a new domain', () => {
  assert.equal(liveOrigin('<link rel="canonical" href="https://desk.example/">'), 'https://desk.example');
  assert.throws(() => liveOrigin('<html>'), /canonical/);
});
