// Connects the real settlement session to a pretend Solana endpoint, as far as the first checks.
import test from 'node:test';
import assert from 'node:assert/strict';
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
