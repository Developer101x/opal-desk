import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {parse, format, unitPrice, readQuote, writeQuote, grouped} = createRequire(import.meta.url)('../public/amounts.js');
const units = (text, asset = 'SOL') => parse(text, asset).units;

test('the same SOL amount in every accepted spelling', () => {
  for (const text of ['0.035', '.035', '0,035', '0.0350', '0.035000000', ' 0.035 ', '00.035']) assert.equal(units(text), 35_000_000n, text);
  assert.equal(parse('0,035', 'SOL').text, '0.035');
});
test('one lamport is accepted, less than one lamport is explained', () => {
  assert.equal(units('0.000000001'), 1n);
  assert.match(parse('0.0000000001', 'SOL').error, /less than one lamport/);
  assert.match(parse('0.0000000009', 'SOL').error, /less than one lamport/);
  assert.match(parse('0.0350000001', 'SOL').error, /SOL has 9 decimal places\. This amount needs 10/);
});
test('each asset has its own precision', () => {
  assert.equal(units('1000', 'TECH'), 1_000_000_000n);
  assert.equal(units('0.000001', 'TECH'), 1n);
  assert.match(parse('0.0000001', 'TECH').error, /less than one base unit/);
  assert.equal(units('0.1234567', 'SOL'), 123_456_700n);
  assert.match(parse('0.1234567', 'TECH').error, /6 decimal places/);
});
test('ambiguous or invalid input is rejected, never guessed', () => {
  for (const text of ['1,000', '1.000,5', '1,000.5', '1 000', '1e-3', '-1', '0', '0.0', '', 'abc', '0..1', '1,2,3', '12,345'])
    assert.ok(parse(text, 'SOL').error, text);
  assert.match(parse('1,000', 'TECH').error, /one thousand or a decimal/);
  assert.equal(units('1.000'), 1_000_000_000n, 'a dot is always the decimal point');
  assert.equal(units('0,350'), 350_000_000n, 'a comma after zero can only be a decimal');
  assert.equal(units('1,5'), 1_500_000_000n);
});
test('nothing is rounded and magnitude never changes', () => {
  for (const [text, want] of [['0.035', 35_000_000n], ['0.0035', 3_500_000n], ['3.5', 3_500_000_000n], ['0.1', 100_000_000n]]) {
    assert.equal(units(text), want); assert.equal(format(want, 'SOL'), text);
  }
  assert.equal(format(18446744073709551615n, 'SOL'), '18446744073.709551615');
  assert.ok(parse('18446744073.709551616', 'SOL').error);
});
test('unit price is display only', () => {
  assert.deepEqual(unitPrice(35_000_000n, 1_000_000_000n), {text: '0.000035', exact: true});
  const repeating = unitPrice(100_000_000n, 3_000_000n);
  assert.equal(repeating.text, '0.033333333'); assert.equal(repeating.exact, false);
  assert.deepEqual(unitPrice(1n, 1_000_000n), {text: '0.000000001', exact: true});
  assert.equal(unitPrice(1n, 1_000_000_000n).exact, false);
});
test('quote versions keep their meaning', () => {
  // v2 stores the exact total. 0.1 SOL for 3 TECH needs no unit price.
  assert.deepEqual(readQuote(writeQuote(100_000_000n), '3'), {version: 2, lamports: 100_000_000n});
  assert.deepEqual(writeQuote(35_000_000n), {v: 2, lamports: '35000000'});
  // v1 was a unit price: 1000 × 0.000035 = 0.035 SOL, and 1000 × 0.0035 = 3.5 SOL as the old room showed.
  assert.equal(readQuote('0.000035', '1000').lamports, 35_000_000n);
  assert.equal(readQuote('0.0035', '1000').lamports, 3_500_000_000n);
  assert.equal(readQuote('0.000000001', '0.5'), null, 'a legacy total off a whole lamport is invalid');
  for (const bad of [null, {}, {v: 2, lamports: 35}, {v: 2, lamports: '0'}, {v: 2, lamports: '035'}, {v: 3, lamports: '1'}, {v: 2, lamports: '1.5'}, '0,035', 'abc'])
    assert.equal(readQuote(bad, '1000'), null, JSON.stringify(bad));
});
test('grouping is only for display', () => { assert.equal(grouped('1000'), '1,000'); assert.equal(grouped('1234567.891'), '1,234,567.891'); });

test('the real mainnet coins use nine token decimals', () => {
  const {ASSETS} = createRequire(import.meta.url)('../public/amounts.js');
  const before = ASSETS.TECH.decimals;
  try {
    ASSETS.TECH.decimals = 9;
    assert.equal(units('1000', 'TECH'), 1_000_000_000_000n);
    assert.equal(units('0.000000001', 'TECH'), 1n);
    assert.match(parse('0.0000000001', 'TECH').error, /less than one base unit/);
    assert.equal(format(1_500_000_000n, 'TECH'), '1.5');
  } finally { ASSETS.TECH.decimals = before; }
});
