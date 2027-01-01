// public/impact.js estimates what a block would move a public pool. These tests pin the arithmetic
// against numbers worked out by hand, and the cases where the page must say it does not know.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { estimate, pool, percent, sol } = createRequire(import.meta.url)('../public/impact.js');

const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) <= Math.abs(expected) * 1e-9 + 1e-12, `${label}: ${actual} is not ${expected}`);
// 1,000,000 coins and 100 SOL: one coin costs 0.0001 SOL.
const POOL = { token: 1_000_000, sol: 100 };

test('selling a tenth of the pool loses an eleventh of the value', () => {
  const r = estimate('Sell', 100_000, POOL);
  near(r.atPrice, 10, 'at the price');
  near(r.onPool, 100 * 100_000 / 1_100_000, 'from the pool'); // 9.0909…
  near(r.lost, 10 - 100 / 11, 'lost');
  near(r.lostShare, 1 / 11, 'share lost');
  near(r.priceMove, (1 / 1.1) ** 2 - 1, 'price move'); // about -17.4%
});

test('buying a tenth of the pool costs a ninth more', () => {
  const r = estimate('Buy', 100_000, POOL);
  near(r.atPrice, 10, 'at the price');
  near(r.onPool, 100 * 100_000 / 900_000, 'to the pool'); // 11.111…
  near(r.lost, 100 / 9 - 10, 'paid on top');
  near(r.lostShare, 0.1, 'share of what was paid');
  near(r.priceMove, (1 / 0.9) ** 2 - 1, 'price move'); // about +23.5%
});

test('the pool keeps its product: what goes in and what comes out match', () => {
  for (const qty of [1, 5_000, 250_000, 3_000_000]) {
    const r = estimate('Sell', qty, POOL);
    near((POOL.token + qty) * (POOL.sol - r.onPool), POOL.token * POOL.sol, 'product after selling ' + qty);
  }
  for (const qty of [1, 5_000, 250_000, 999_999]) {
    const r = estimate('Buy', qty, POOL);
    near((POOL.token - qty) * (POOL.sol + r.onPool), POOL.token * POOL.sol, 'product after buying ' + qty);
  }
});

test('a small block loses little, a larger one always loses more', () => {
  assert.ok(estimate('Sell', 100, POOL).lostShare < 0.0002);
  let last = 0;
  for (const qty of [10, 1_000, 100_000, 1_000_000, 50_000_000]) {
    const r = estimate('Sell', qty, POOL);
    assert.ok(r.lostShare > last && r.lostShare < 1 && r.onPool < POOL.sol && r.priceMove < 0 && r.priceMove > -1, 'selling ' + qty);
    last = r.lostShare;
  }
  assert.equal(estimate('Sell', 1_000_000, POOL).lostShare, 0.5); // a block as large as the pool sells for half
});

test('a block the pool cannot fill is said so, not priced', () => {
  for (const qty of [1_000_000, 1_000_001, 1e12]) assert.match(estimate('Buy', qty, POOL).error, /holds fewer coins than this block/);
});

test('without a usable pool or amount there is an explanation and no number', () => {
  for (const bad of [null, undefined, {}, { token: 0, sol: 100 }, { token: 1e6, sol: -1 }, { token: NaN, sol: 100 }, { token: Infinity, sol: 100 }, { token: '1000000', sol: 100 }]) {
    assert.deepEqual(estimate('Sell', 1000, bad), { error: 'The depth of the pool is not known right now.' });
  }
  for (const bad of [0, -1, NaN, Infinity, '1000', null, undefined]) {
    assert.deepEqual(estimate('Sell', bad, POOL), { error: 'Enter how many coins the block holds.' });
  }
  assert.deepEqual(estimate('Swap', 1000, POOL), { error: 'Choose to sell or to buy.' });
});

test('the reserves are read from the reference price, with the coin side worked out when it is missing', () => {
  assert.deepEqual(pool({ price: '0.0001', reserveToken: 1_000_000, reserveSol: 100 }), POOL);
  near(pool({ price: '0.0001', reserveToken: null, reserveSol: 100 }).token, 1_000_000, 'coins from SOL and price');
  for (const bad of [null, {}, { price: '0.0001' }, { price: '0.0001', reserveToken: 1e6, reserveSol: null }, { price: '0', reserveSol: 100 }, { price: 'x', reserveToken: null, reserveSol: 100 },
    { price: '0.0001', reserveToken: 1e6, reserveSol: '100' }]) {
    assert.equal(pool(bad), null, JSON.stringify(bad));
  }
});

test('shares and SOL amounts are written the way the page shows them', () => {
  assert.deepEqual([0, 0.00001, 0.0042, 0.0909, 0.174, -0.174, 0.5, 1].map(percent), ['0%', 'less than 0.01%', '0.42%', '9.09%', '17.4%', '17.4%', '50.0%', '100.0%']);
  assert.deepEqual([0, 0.00001, 0.00012345, 0.9091, 9.0909, 1234.5678, 1234567.8].map(sol), ['0', 'less than 0.0001', '0.0001', '0.9091', '9.091', '1,235', '1,234,568']);
});
