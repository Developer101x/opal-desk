// The public Devnet endpoint refuses an internet address for a moment when it asks too often. These
// tests run on their own clock and a pretend endpoint. They make no network calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { patientFetch } from './patient-fetch.mjs';

// `answer(at, call)` says what the endpoint returns at that time: a status, or an Error to throw.
function endpoint(answer) {
  let time = 0; const calls = [], timers = [];
  const ask = patientFetch({ network: 'Devnet', now: () => time,
    fetch: async request => { const said = answer(time, calls.push([time, request.name]));
      if (said instanceof Error) throw said;
      return { status: said }; },
    sleep: ms => new Promise(wake => { timers.push({ at: time + ms, wake }); }) });
  // Lets the clock jump from timer to timer until everything asked for is settled.
  async function run(...asked) {
    let open = asked.length;
    const results = Promise.allSettled(asked.map(promise => promise.finally(() => { open--; })));
    while (open) {
      await new Promise(setImmediate);
      timers.sort((a, b) => a.at - b.at);
      const next = timers.shift();
      if (next) { time = Math.max(time, next.at); next.wake(); }
    }
    return (await results).map(result => result.status === 'fulfilled' ? result.value.status : result.reason.message);
  }
  const request = (name = 'request', signal) => ({ name, signal, clone() { return this; } });
  return { ask, run, request, calls, time: () => time };
}

test('an answer goes straight through', async () => {
  const { ask, run, request, calls, time } = endpoint(() => 200);
  assert.deepEqual(await run(ask(request()), ask(request())), [200, 200]);
  assert.equal(calls.length, 2);
  assert.equal(time(), 0);
});

test('an answer that is no refusal is not asked for again, also when it is an error', async () => {
  const { ask, run, request, calls } = endpoint(() => 400);
  assert.deepEqual(await run(ask(request())), [400]);
  assert.equal(calls.length, 1);
});

test('after a refusal everything on this page waits, and then goes out one after the other', async () => {
  const { ask, run, request, calls } = endpoint(at => at < 1000 ? 429 : 200);
  assert.deepEqual(await run(...['a', 'b', 'c', 'd'].map(name => ask(request(name)))), [200, 200, 200, 200]);
  const again = calls.filter(([at]) => at > 0);
  assert.deepEqual(again.map(([, name]) => name).sort(), ['a', 'b', 'c', 'd'], 'each request was asked once more, not several times');
  assert.ok(again[0][0] >= 1000, 'nothing was asked during the pause');
  for (let i = 1; i < 4; i++) assert.ok(again[i][0] - again[i - 1][0] >= 100, 'the requests left one after the other: ' + again);
});

test('a request that comes during the pause waits as well', async () => {
  const { ask, run, request, calls } = endpoint(at => at < 1000 ? 429 : 200);
  const first = ask(request('first'));
  await new Promise(setImmediate);
  assert.deepEqual(await run(first, ask(request('second'))), [200, 200]);
  assert.deepEqual(calls.filter(([, name]) => name === 'second').length, 1);
});

test('the pause grows while the endpoint keeps refusing, and starts small again after an answer', async () => {
  let refuse = 4;
  const { ask, run, request, calls } = endpoint(() => refuse-- > 0 ? 503 : 200);
  assert.deepEqual(await run(ask(request())), [200]);
  const gaps = calls.slice(1).map(([at], i) => at - calls[i][0]);
  assert.deepEqual(gaps, [1000, 2000, 4000, 8000]);
  refuse = 1; const before = calls.length;
  assert.deepEqual(await run(ask(request())), [200]);
  assert.equal(calls[before + 1][0] - calls[before][0], 1000);
});

test('a lost connection is tried again too', async () => {
  const { ask, run, request, calls } = endpoint((at, call) => call < 3 ? TypeError('Failed to fetch') : 200);
  assert.deepEqual(await run(ask(request())), [200]);
  assert.equal(calls.length, 3);
});

test('when the endpoint does not answer for half a minute, the person reads why in plain words', async () => {
  const { ask, run, request, time } = endpoint(() => 429);
  assert.deepEqual(await run(ask(request())), ['Solana Devnet does not answer right now. It limits how often one internet connection may ask. Try again in a few seconds, nothing is sent twice.']);
  assert.ok(time() <= 30_000, 'gave up after ' + time() + ' ms');
});

test('a request that is no longer needed stops waiting', async () => {
  const { ask, run, request, calls } = endpoint(() => 429), stop = new AbortController();
  const asked = ask(request('request', stop.signal));
  await new Promise(setImmediate);
  stop.abort(Error('too late'));
  assert.deepEqual(await run(asked), ['too late']);
  assert.equal(calls.length, 1);
});
