// Connects the real settlement session to a pretend Solana endpoint and a pretend privacy indexer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getAddressDecoder, getAddressEncoder } from '@solana/kit';
import { connectRoom } from './browser-room.mjs';
import { GENESIS, network } from './network.mjs';

const hex = byte => byte.toString(16).padStart(2, '0').repeat(32);
// Answers `genesis`, after refusing the first `refusals` requests. Returns what was asked.
async function connect(t, { refusals = 0, status = 429, genesis = GENESIS.mainnet } = {}) {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async request => {
    assert.equal(request.url, network('devnet').rpcUrl.replace(/\/?$/, '/'));
    const { id, method } = await request.json();
    asked.push(method);
    return asked.length <= refusals ? new Response('{}', { status })
      : Response.json({ jsonrpc: '2.0', id: Number(id), result: genesis });
  });
  const signed = [], provider = { publicKey: 'unused', signMessage: async message => { signed.push(message); } };
  const error = await connectRoom({ provider, role: 'owner', ownerSells: true, roomId: 'a', roomCredential: 'b', quantity: '10', payment: '0.002',
    wallets: () => [], read: async () => ({ owner: hex(1), guest: hex(2), parts: [] }) }).then(() => assert.fail('connected'), error => error);
  return { asked, signed, message: error.message };
}

test('a session on another network than the room stops before the wallet is asked', async t => {
  assert.deepEqual(await connect(t), { asked: ['getGenesisHash'], signed: [], message: 'Wrong Solana network' });
});

test('when Solana refuses a request, the session waits and asks again', async t => {
  assert.deepEqual(await connect(t, { refusals: 1 }), { asked: ['getGenesisHash', 'getGenesisHash'], signed: [], message: 'Wrong Solana network' });
});

test('an error while connecting is told in words', async t => {
  const { message } = await connect(t, { refusals: 1, status: 400 });
  assert.equal(message, 'Solana did not accept this step (error 8100002, HTTP 400). Try it again in a few seconds, nothing is sent twice.');
});

// A connected session. The endpoint knows the coin of the room and reports every swap as final in
// slot `final`. The indexer knows this wallet, without any private funds: each answer is as of the next
// slot in `reached`, and the last one stays. Before that, the relay refuses one request with each status in
// `refusals`. `parts` is what the room holds. `prompt` runs each time the wallet is asked to sign.
async function connected(t, { parts = [], final = 100, reached = [100], refusals = [], now, prompt = () => {} } = {}) {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
  const key = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)), me = getAddressDecoder().decode(key);
  const mint = Buffer.alloc(82);
  mint[44] = 6; // decimals
  mint[45] = 1; // initialized
  const context = { slot: 100, blockTime: 0 }, relayed = [];
  t.mock.method(globalThis, 'fetch', async (request, init) => {
    if (typeof request === 'string') {
      assert.match(request, /^\/api\/devnet\?/);
      relayed.push(init.headers);
      if (refusals.length) return new Response('', { status: refusals.shift() });
      const slot = reached.length > 1 ? reached.shift() : reached[0];
      return Response.json({ jsonrpc: '2.0', id: JSON.parse(Buffer.from(init.body)).id, result: { context: { slot, blockTime: 0 }, data: [], paginationToken: null } });
    }
    const { id, method } = await request.json();
    const result = { getGenesisHash: GENESIS.devnet, getBlockHeight: 90,
      getSignatureStatuses: { context, value: [{ slot: final, err: null, confirmations: null, confirmationStatus: 'finalized', status: { Ok: null } }] },
      getAccountInfo: { context, value: { data: [mint.toString('base64'), 'base64'], executable: false, lamports: 1, owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', rentEpoch: 0, space: 82 } } }[method];
    assert.notEqual(result, undefined, 'not expected: ' + method);
    return Response.json({ jsonrpc: '2.0', id: Number(id), result });
  });
  const session = await connectRoom({ role: 'owner', ownerSells: true, roomId: 'a', roomCredential: 'b', quantity: '10', payment: '0.002', wallets: () => [], now,
    provider: { publicKey: me, signMessage: async message => { prompt(); return new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, message)); } },
    read: async () => ({ owner: Buffer.from(getAddressEncoder().encode(me)).toString('hex'), guest: hex(2), parts }) });
  t.after(() => session.disconnect());
  return { session, reached, relayed };
}

test('the balance after a swap is read as soon as the indexer has the swap', async t => {
  const { session } = await connected(t);
  // Solana's endpoint names the slot of a swap as a BigInt, the room service as a number.
  for (const slot of [100n, 100]) assert.equal(await session.balance(slot), '0 Test-TECH v2 · 0 Test-SOL');
});

test('a cancelled swap names who ended it, and says nothing about a deposit that may be back already', async t => {
  const ended = role => [{ role, phase: 'cancel', value: 'cancelled' }];
  assert.deepEqual(await (await connected(t, { parts: ended('owner') })).session.next(), { stage: 'cancelled', text: 'You cancelled this swap. Nothing was exchanged.' });
  assert.deepEqual(await (await connected(t, { parts: ended('guest') })).session.next(), { stage: 'cancelled', text: 'The other wallet cancelled this swap. Nothing was exchanged.' });
});

test('right after a swap, a withdrawal waits until the indexer has that swap', async t => {
  const signed = JSON.stringify({ signed: { bytes: '07'.repeat(200) }, lifetime: { lastValidBlockHeight: { int: '95' } } });
  const parts = [{ role: 'guest', phase: 'signature', value: signed }, { role: 'owner', phase: 'signature', value: signed }];
  const { session, reached } = await connected(t, { parts, final: 120, reached: [100, 100, 100, 120] });
  // Before the indexer has the swap, the balance is the old one. This wallet would hear that it has nothing.
  await assert.rejects(session.withdraw(), /^Error: Your private Test-SOL balance is empty/);
  assert.deepEqual(reached, [120], 'the indexer was asked until it had the swap');
});

test('after a withdrawal, the balance is read again once the indexer has it', async t => {
  // This browser had sent a withdrawal before a reload, so the session only waits until it is confirmed.
  const pending = JSON.stringify({ signature: '4'.repeat(88), wire: 'AA==', lastValidBlockHeight: { int: '95' } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: { setItem() {}, removeItem() {},
    getItem: key => key.endsWith(':Withdrawal') ? pending : null } });
  t.after(() => { delete globalThis.localStorage; });
  const { session, reached } = await connected(t, { final: 120, reached: [100, 100, 100, 120] });
  assert.equal(await session.withdraw(), 'Withdrawal confirmed · ' + '4'.repeat(88));
  await session.balance();
  assert.deepEqual(reached, [120], 'the indexer was asked until it had the withdrawal');
});

test('requests to the privacy service carry the time the page names, not the clock of this device', async t => {
  const ahead = 600_000, { session, relayed } = await connected(t, { now: () => Date.now() + ahead });
  await session.balance();
  const seconds = Math.floor((Date.now() + ahead) / 1000);
  assert.ok(relayed.length);
  for (const headers of relayed) {
    assert.ok(Math.abs(headers.get('X-Opal-Time') - seconds) < 5, 'sent at ' + headers.get('X-Opal-Time') + ', not ' + seconds);
    assert.ok(Math.abs(headers.get('X-Opal-Expires') - seconds - 3600) < 5);
  }
});

test('a request that the privacy service refuses for a moment is asked again', async t => {
  for (const status of [429, 502, 503]) {
    const { session, relayed } = await connected(t, { refusals: [status] });
    assert.equal(await session.balance(), '0 Test-TECH v2 · 0 Test-SOL');
    assert.ok(relayed.length > 1);
  }
});

test('a wallet that declines to connect to the privacy service is asked once, and says so itself', async t => {
  let asked = 0;
  const { session, relayed } = await connected(t, { prompt: () => { if (++asked > 1) throw Error('User rejected the request.'); } });
  await assert.rejects(session.balance(), { message: 'User rejected the request.' });
  assert.equal(asked, 2, 'once for the keys of the private balance and once for the connection');
  assert.equal(relayed.length, 0);
});

test('two steps that start together ask the wallet once to connect to the privacy service', async t => {
  let asked = 0;
  const { session } = await connected(t, { prompt: () => { asked++; } });
  await Promise.all([session.balance(), session.balance()]);
  assert.equal(asked, 2, 'once for the keys of the private balance and once for the connection');
});
