// Edge cases for public/amounts.js beyond amounts.test.mjs: signs, exponents, empty input, leading
// zeros, the u64 limit and too many decimals, for 6 token decimals (Devnet) and 9 (mainnet coins).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {ASSETS, parse, format, unitPrice, readQuote, writeQuote, legacyTotal, grouped} = createRequire(import.meta.url)('../public/amounts.js');
const U64 = 18446744073709551615n;
const units = (text, asset = 'SOL') => parse(text, asset).units;
const refused = (text, asset = 'SOL') => {
  const result = parse(text, asset);
  assert.equal(result.units, undefined, `${JSON.stringify(text)} gave ${result.units}`);
  assert.equal(result.text, undefined);
  assert.equal(typeof result.error, 'string');
  return result.error;
};
// Runs the body with the token at 9 decimals, as room.js sets it for the mainnet coins.
const withNineTokenDecimals = body => {
  const before = ASSETS.TECH.decimals;
  ASSETS.TECH.decimals = 9;
  try { body(); } finally { ASSETS.TECH.decimals = before; }
};

test('the token has six decimals by default and SOL nine', () => {
  assert.equal(ASSETS.TECH.decimals, 6);
  assert.equal(ASSETS.SOL.decimals, 9);
});

test('empty input asks for an amount', () => {
  for (const text of ['', ' ', '   ', '\t', '\n', ' ', '.', ',', ' . ', null, undefined])
    assert.match(refused(text), /^Enter an amount in SOL\.$/, JSON.stringify(text));
  assert.match(refused('', 'TECH'), /^Enter an amount in Test-TECH v2\.$/);
});

test('exponent notation is refused in every spelling', () => {
  for (const text of ['1e3', '1E3', '1e+3', '1e-3', '1.5e3', '1,5e3', '.5e1', '1e0', '0e0', '1e9', '+1e3', '-1e3', '1e00003'])
    assert.match(refused(text), /plain number/, text);
  // Numbers that JavaScript itself prints with an exponent are refused, not expanded.
  for (const value of [1e21, 1e-7, 1.5e-9, Number.MAX_VALUE, Number.MIN_VALUE]) assert.match(refused(value), /plain number/, String(value));
  for (const text of ['e', 'e5', '1e', '1e+', '1ee3', '1e3e3', 'E', '1e3.5', '0x1e3', '1 e3']) refused(text);
});

test('negative and signed amounts are refused', () => {
  for (const text of ['-1', '-0', '-0.035', '−1', '−0.5', '--1', '-.5', '-', '−', '- 1', -5, -0.5])
    assert.match(refused(text), /greater than zero/, String(text));
  for (const text of ['+1', '+0.035', '1-', '1-1', '1+1', '(1)', '0-', '–1', '—1', '~1', '1 -']) refused(text);
});

test('zero is refused in every spelling', () => {
  for (const text of ['0', '00', '000', '0.0', '0,0', '.0', '0.', '0,', '0.000000000', '0,000', '0.0000', 0])
    assert.match(refused(text), /greater than zero/, String(text));
  for (const text of ['0', '0.000000', '.0', '0,000']) assert.match(refused(text, 'TECH'), /greater than zero/, text);
});

test('leading zeros never change the value', () => {
  for (const [text, want] of [['1', 1_000_000_000n], ['01', 1_000_000_000n], ['007', 7_000_000_000n], ['0007.5', 7_500_000_000n],
    ['00.035', 35_000_000n], ['000000000000000000000000.1', 100_000_000n], ['010', 10_000_000_000n], ['0,5', 500_000_000n], ['00,5', 500_000_000n]])
    assert.equal(units(text), want, text);
  assert.equal(parse('007', 'SOL').text, '7', 'the canonical text drops them');
  assert.equal(units('007.10', 'TECH'), 7_100_000n);
  // A leading zero is not an octal or hex prefix.
  assert.equal(units('010'), 10_000_000_000n);
  for (const text of ['0x10', '0X10', '0b1', '0o7', '1n', '1_000', '1 000', '1 000', "1'000"]) refused(text);
});

test('only plain ASCII digits count', () => {
  for (const text of ['５', '١٢٣', '１.５', '१', '1٫5', 'NaN', 'Infinity', '-Infinity', 'abc', '1a', 'a1', '1 SOL', 'SOL', '$1', '1%', '½', '1/2', '1*2', '<1>', '1;2', '1\n2', '1\t2'])
    refused(text);
  for (const value of [NaN, Infinity, -Infinity, true, false, {}, () => 1, Symbol.iterator.description]) refused(value);
});

test('surrounding whitespace is ignored and inner whitespace is refused', () => {
  for (const text of [' 0.035', '0.035 ', '\t0.035\n', ' 0.035 ']) assert.equal(units(text), 35_000_000n, JSON.stringify(text));
  for (const text of ['0 .035', '0. 035', '0.0 35', '1 2']) refused(text);
});

test('one separator, and a lone comma only when it cannot be a thousands group', () => {
  for (const [text, want] of [['5.', 5_000_000_000n], ['5,', 5_000_000_000n], ['.5', 500_000_000n], [',5', 500_000_000n],
    ['1,5', 1_500_000_000n], ['1,00', 1_000_000_000n], ['1,0000', 1_000_000_000n], ['1,25', 1_250_000_000n],
    ['0,125', 125_000_000n], ['00,125', 125_000_000n], [',125', 125_000_000n], ['1.125', 1_125_000_000n]])
    assert.equal(units(text), want, text);
  for (const text of ['1,125', '12,125', '999,999', '1,000', '10,000'])
    assert.match(refused(text), /one thousand or a decimal/, text);
  for (const text of ['1.000.000', '1,000,000', '1.000,00', '1,000.00', '1..5', '1,,5', '1.,5', '.,', '..', '1.2.3', '1,2.3', '.5.', ',5,'])
    assert.match(refused(text), /more than one separator/, text);
});

test('the u64 limit in SOL: the largest amount is exact and one more lamport is refused', () => {
  const most = parse('18446744073.709551615', 'SOL');
  assert.equal(most.units, U64);
  assert.equal(most.text, '18446744073.709551615');
  assert.equal(units('018446744073.709551615000'), U64);
  for (const text of ['18446744073.709551616', '18446744073.70955162', '18446744073.71', '18446744074', '18446744074.000000000',
    '99999999999', '100000000000', '18446744073709551615', '18446744073709551616', '9'.repeat(40), '1' + '0'.repeat(400)])
    assert.match(refused(text), /too large/, text);
  assert.equal(units('18446744073.709551614'), U64 - 1n);
  assert.equal(units('18446744073'), 18446744073_000_000_000n);
});

test('the u64 limit with six token decimals', () => {
  const most = parse('18446744073709.551615', 'TECH');
  assert.equal(most.units, U64);
  assert.equal(most.text, '18446744073709.551615');
  for (const text of ['18446744073709.551616', '18446744073709.6', '18446744073710', '18446744073709551615', '9'.repeat(30)])
    assert.match(refused(text, 'TECH'), /too large/, text);
  assert.equal(units('18446744073709.551614', 'TECH'), U64 - 1n);
  // The same digits mean a thousand times more in SOL and are too large there.
  assert.match(refused('18446744073709.551615', 'SOL'), /too large/);
});

test('the u64 limit with nine token decimals', () => withNineTokenDecimals(() => {
  assert.equal(units('18446744073.709551615', 'TECH'), U64);
  assert.equal(parse('18446744073.709551615', 'TECH').text, '18446744073.709551615');
  for (const text of ['18446744073.709551616', '18446744074', '18446744073709.551615'])
    assert.match(refused(text, 'TECH'), /too large/, text);
}));

test('too many decimals for nine places are refused, never rounded', () => {
  assert.equal(units('0.000000001'), 1n);
  assert.equal(units('0.999999999'), 999_999_999n);
  assert.equal(units('1.000000001'), 1_000_000_001n);
  for (const text of ['0.0000000001', '0.0000000005', '0.0000000009', '0.00000000099999', ',0000000001', '0.' + '0'.repeat(30) + '1', '000.0000000004'])
    assert.match(refused(text), /less than one lamport\. The smallest SOL amount is 0\.000000001\./, text);
  for (const [text, needs] of [['0.0000000015', 10], ['0.9999999999', 10], ['0.9999999995', 10], ['1.0000000001', 10], ['0.0350000001', 10],
    ['0.12345678901', 11], ['5.000000000000000001', 18], ['1,0000000001', 10], ['0.1000000001', 10]])
    assert.match(refused(text), new RegExp('SOL has 9 decimal places\\. This amount needs ' + needs + ', so it cannot be paid exactly\\.'), text);
  // Trailing zeros are not decimals that need paying.
  assert.equal(units('0.0350000000000000000'), 35_000_000n);
  assert.equal(units('1.' + '0'.repeat(50)), 1_000_000_000n);
});

test('too many decimals for six places are refused, never rounded', () => {
  assert.equal(units('0.000001', 'TECH'), 1n);
  assert.equal(units('0.999999', 'TECH'), 999_999n);
  assert.equal(units('1.000001', 'TECH'), 1_000_001n);
  for (const text of ['0.0000001', '0.0000005', '0.0000009', '0.00000099', '0.000000001', ',0000001'])
    assert.match(refused(text, 'TECH'), /less than one base unit\. The smallest Test-TECH v2 amount is 0\.000001\./, text);
  for (const [text, needs] of [['0.0000015', 7], ['0.0000019', 7], ['0.9999999', 7], ['0.9999995', 7], ['1.0000001', 7], ['0.1234567', 7],
    ['0.123456789', 9], ['12,3456789', 7]])
    assert.match(refused(text, 'TECH'), new RegExp('Test-TECH v2 has 6 decimal places\\. This amount needs ' + needs + ','), text);
  assert.equal(units('1.0000000', 'TECH'), 1_000_000n);
  assert.equal(units('0.1234560000', 'TECH'), 123_456n);
  // Seven to nine decimals are payable only for a nine-decimal token.
  withNineTokenDecimals(() => {
    assert.equal(units('0.1234567', 'TECH'), 123_456_700n);
    assert.equal(units('0.123456789', 'TECH'), 123_456_789n);
    assert.match(refused('0.0000000001', 'TECH'), /less than one base unit\. The smallest Test-TECH v2 amount is 0\.000000001\./);
    assert.match(refused('0.1234567891', 'TECH'), /has 9 decimal places\. This amount needs 10,/);
  });
});

test('text and units round-trip exactly at every scale', () => {
  // A fixed pseudo-random walk over the whole u64 range. No Math.random, so a failure repeats.
  let state = 0x9e3779b97f4a7c15n;
  const next = () => { state = (state * 6364136223846793005n + 1442695040888963407n) & U64; return state; };
  const samples = [1n, 9n, 10n, 999_999n, 1_000_000n, 1_000_001n, 999_999_999n, 1_000_000_000n, 1_000_000_001n, U64 - 1n, U64];
  for (let i = 0; i < 400; i++) samples.push(next() >> BigInt(i % 64) || 1n);
  const check = asset => {
    for (const value of samples) {
      const text = format(value, asset);
      assert.match(text, /^(?:0|[1-9]\d*)(?:\.\d*[1-9])?$/, 'canonical: ' + text);
      const back = parse(text, asset);
      assert.equal(back.units, value, text);
      assert.equal(back.text, text);
      assert.equal(parse(text.replace('.', ','), asset).units ?? value, value, 'a comma never changes the value');
    }
  };
  check('SOL'); check('TECH'); withNineTokenDecimals(() => check('TECH'));
});

test('format writes canonical text', () => {
  for (const [value, text] of [[0n, '0'], [1n, '0.000000001'], [10n, '0.00000001'], [1_000_000_000n, '1'], [1_000_000_001n, '1.000000001'],
    [1_500_000_000n, '1.5'], [10_000_000_000n, '10'], [U64, '18446744073.709551615']]) assert.equal(format(value, 'SOL'), text);
  for (const [value, text] of [[0n, '0'], [1n, '0.000001'], [1_000_000n, '1'], [1_000_001n, '1.000001'], [U64, '18446744073709.551615']])
    assert.equal(format(value, 'TECH'), text);
  assert.equal(format('35000000', 'SOL'), '0.035');
  assert.equal(format(35000000, 'SOL'), '0.035');
  for (const bad of [1.5, '1.5', 'abc', '1e3', NaN, undefined, null, {}]) assert.throws(() => format(bad, 'SOL'), String(bad));
  // NOTE: format is meant for amounts that passed parse. A negative value does not throw and gives
  // text that is not a number. Nothing in the page formats a negative amount today.
  assert.equal(format(-1n, 'SOL'), '0.0000000-1');
});

test('a stored v2 quote must be a canonical u64 in text', () => {
  assert.deepEqual(readQuote({v: 2, lamports: '1'}, '1'), {version: 2, lamports: 1n});
  assert.deepEqual(readQuote({v: 2, lamports: U64.toString()}, '1'), {version: 2, lamports: U64});
  assert.deepEqual(readQuote({v: 2, lamports: '1', note: 'ignored'}, 'not read for v2'), {version: 2, lamports: 1n});
  for (const lamports of ['18446744073709551616', '18446744073709551620', '99999999999999999999', '100000000000000000000', '9'.repeat(21),
    '0', '00', '01', '-1', '+1', ' 1', '1 ', '1\n', '1.0', '1,0', '1e3', '0x1', '1n', '１', '', 'abc', 1, 1n, 35000000, null, undefined, ['1'], {}, true])
    assert.equal(readQuote({v: 2, lamports}, '1'), null, String(lamports));
  for (const v of ['2', 2n, 1, 3, 2.5, null, undefined, true]) assert.equal(readQuote({v, lamports: '1'}, '1'), null, String(v));
  for (const stored of [undefined, 0, 1, 35000000, 35000000n, true, [], [{v: 2, lamports: '1'}], () => ({v: 2, lamports: '1'})])
    assert.equal(readQuote(stored, '1'), null, String(stored));
});

test('writeQuote stores whole lamports only and reads back unchanged', () => {
  for (const value of [1n, 35_000_000n, U64]) assert.deepEqual(readQuote(writeQuote(value), '1'), {version: 2, lamports: value});
  assert.deepEqual(writeQuote('35000000'), {v: 2, lamports: '35000000'});
  assert.deepEqual(writeQuote(35000000), {v: 2, lamports: '35000000'});
  for (const bad of [1.5, '1.5', '1e3', 'abc', NaN, Infinity, undefined, null]) assert.throws(() => writeQuote(bad), String(bad));
  // A value that parse would refuse can be written, but it does not read back as a quote.
  for (const value of [0n, U64 + 1n, -1n]) assert.equal(readQuote(writeQuote(value), '1'), null, String(value));
});

test('a legacy unit-price quote must be a plain decimal on a whole lamport', () => {
  assert.deepEqual(readQuote('0.5', '3'), {version: 1, lamports: 1_500_000_000n, unitText: '0.5'});
  assert.equal(readQuote('0.000000001', '1').lamports, 1n);
  assert.equal(readQuote('999999999999', '1').lamports, 999_999_999_999_000_000_000n);
  for (const stored of ['0', '0.0', '0.000000000', '00', '01', '007', '1.', '.5', '1,5', '1e3', '1E-3', '-1', '+1', ' 1', '1 ', '1\n', '0x1',
    '1234567890123', '0.0000000001', '1.0000000000', '１', 'NaN', 'Infinity', ''])
    assert.equal(readQuote(stored, '1'), null, JSON.stringify(stored));
  // Off a whole lamport there is no total, in either direction of rounding.
  for (const [price, quantity] of [['0.000000001', '0.5'], ['0.000000001', '0.999999'], ['0.000000003', '0.333333'], ['0.1', '0.000000001'], ['0.000000001', '0.000001']])
    assert.equal(readQuote(price, quantity), null, price + ' x ' + quantity);
  assert.equal(legacyTotal('3', '0.5'), 1_500_000_000n);
  assert.equal(legacyTotal('0.5', '0.000000001'), null);
});

test('a legacy quote total is not held to the u64 limit', () => {
  // FINDING (low): public/amounts.js:55-58. A v2 quote above u64 is refused, but a legacy unit
  // price is only checked for its shape, so quantity x price can be far above anything a transfer
  // can carry and still reads as a payable quote. The counterparty chooses the stored quote. The
  // page then shows a total that cannot be paid, and the refusal is left to the transaction
  // encoder further down. On mainnet the early-access cap in room.js refuses it earlier.
  const quote = readQuote('999999999999.999999999', '999999999999');
  assert.equal(quote.version, 1);
  assert.ok(quote.lamports > U64);
  assert.equal(readQuote('18446744073.709551616', '1').lamports, U64 + 1n);
});

test('unit price is cut, never rounded up, and says when it is cut', () => {
  assert.deepEqual(unitPrice(2n, 3_000_000n), {text: '0', exact: false});
  assert.deepEqual(unitPrice(2_000_000_000n, 3_000_000n), {text: '0.666666666', exact: false});
  assert.deepEqual(unitPrice(999_999_999n, 1_000_000_000n), {text: '0.000999999', exact: false});
  assert.deepEqual(unitPrice(1_000_000_000n, 1_000_000n), {text: '1', exact: true});
  assert.deepEqual(unitPrice(U64, 1n), {text: '18446744073709551.615', exact: true});
  assert.deepEqual(unitPrice(1n, U64), {text: '0', exact: false});
  assert.deepEqual(unitPrice(35_000_000n, 1_000_000_000n, 4), {text: '0', exact: false});
  assert.deepEqual(unitPrice('35000000', '1000000000'), {text: '0.000035', exact: true});
  assert.throws(() => unitPrice(1n, 0n), RangeError);
  withNineTokenDecimals(() => {
    assert.deepEqual(unitPrice(35_000_000n, 1_000_000_000_000n), {text: '0.000035', exact: true});
    assert.deepEqual(unitPrice(1n, 1_000_000_000n), {text: '0.000000001', exact: true});
    assert.deepEqual(unitPrice(1n, 3_000_000_000n), {text: '0', exact: false});
  });
});

test('grouping leaves the digits and the fraction alone', () => {
  for (const [text, want] of [['0', '0'], ['999', '999'], ['1000', '1,000'], ['1000000', '1,000,000'], ['0.0001', '0.0001'], ['1234.5678', '1,234.5678'],
    ['18446744073.709551615', '18,446,744,073.709551615'], ['1000.000001', '1,000.000001']]) {
    assert.equal(grouped(text), want);
    assert.equal(grouped(text).replaceAll(',', ''), text);
  }
  // Grouped text is for reading only: typed back in, it is refused rather than guessed.
  for (const text of ['1,000', '1,000,000', '1,234.5678']) refused(text);
});
