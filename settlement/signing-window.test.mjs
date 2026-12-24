import test from 'node:test';
import assert from 'node:assert/strict';
import { signingWindow } from './signing-window.mjs';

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
