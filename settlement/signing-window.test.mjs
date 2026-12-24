import test from 'node:test';
import assert from 'node:assert/strict';
import { expiry, signingWindow } from './signing-window.mjs';

test('before the pace is known, the window assumes Solana’s target of 0.2 seconds a block', () => {
  const window = signingWindow();
  assert.equal(window.secondsLeft(1150n, 1000n, 0), 30);
});

test('the pace is measured from the heights the room has seen, not assumed', () => {
  // Devnet on 24 December 2026: about four blocks a second, so 150 blocks last 36 seconds.
  const window = signingWindow();
  window.saw(1000n, 0);
  window.saw(1100n, 24_000);
  assert.equal(window.secondsLeft(1250n, 1100n, 24_000), 36);
  // If Solana changes its block time, the same 150 blocks last a different time.
  const slower = signingWindow();
  slower.saw(1000n, 0);
  slower.saw(1100n, 40_000);
  assert.equal(slower.secondsLeft(1250n, 1100n, 40_000), 60);
});

test('two readings close together or a height that went back do not count as a measurement', () => {
  const window = signingWindow();
  window.saw(1000n, 0);
  window.saw(1001n, 900);
  assert.equal(window.secondsLeft(1101n, 1001n, 900), 20);
  window.saw(990n, 20_000);
  assert.equal(window.secondsLeft(1090n, 990n, 20_000), 20);
});

test('reading the height for the countdown is a measurement too', () => {
  const window = signingWindow();
  window.secondsLeft(1150n, 1000n, 0);
  assert.equal(window.secondsLeft(1150n, 1050n, 20_000), 40);
});

test('an expired window has nothing left, and never a negative time', () => {
  const window = signingWindow();
  assert.equal(window.secondsLeft(1000n, 1000n, 0), 0);
  assert.equal(window.secondsLeft(1000n, 1200n, 0), 0);
});

test('a signature that can still settle costs one question to Solana, not two', async () => {
  const asked = [], height = confirmed => async commitment => { asked.push(commitment); return commitment === 'confirmed' ? confirmed : confirmed - 32n; };
  assert.deepEqual(await expiry(1150, height(1150n)), { now: 1150n, dead: false });
  assert.deepEqual(asked, ['confirmed']);
});

test('a signature is expired only when a final block is past its end', async () => {
  const height = (confirmed, finalized) => async commitment => commitment === 'confirmed' ? confirmed : finalized;
  assert.deepEqual(await expiry(1150, height(1151n, 1120n)), { now: 1151n, dead: false });
  assert.deepEqual(await expiry(1150, height(1182n, 1150n)), { now: 1182n, dead: false });
  assert.deepEqual(await expiry(1150, height(1183n, 1151n)), { now: 1183n, dead: true });
});
