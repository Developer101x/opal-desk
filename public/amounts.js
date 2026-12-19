// Exact amounts for Opal rooms. Everything is parsed from the typed text into integer base units
// (lamports for SOL; for the token, its mint's decimals: 6 for the Devnet test tokens, 9 for the real
// tech.fun coins on mainnet. room.js sets ASSETS.TECH.decimals for the network). Nothing is rounded.
'use strict';
const OpalAmounts = (() => {
  const ASSETS = {SOL: {decimals: 9, unit: 'lamport', name: 'SOL'}, TECH: {decimals: 6, unit: 'base unit', name: 'Test-TECH v2'}};
  const MAX = 18446744073709551615n; // u64, the largest amount a transfer can carry
  // Returns {units, text} or {error}. Accepts "0.035", ".035", "0.0350" and the German "0,035".
  function parse(input, asset) {
    const {decimals, unit, name} = ASSETS[asset];
    const typed = String(input ?? '').trim();
    if (!typed) return {error: 'Enter an amount in ' + name + '.'};
    if (/[eE]/.test(typed) && /^[-+]?[\d.,]+[eE][-+]?\d+$/.test(typed)) return {error: 'Write the amount as a plain number, for example 0.035.'};
    if (/^[-−]/.test(typed)) return {error: 'The amount must be greater than zero.'};
    if (!/^[\d.,]+$/.test(typed)) return {error: 'Use digits and one decimal separator only, for example 0.035.'};
    const dots = typed.split('.').length - 1, commas = typed.split(',').length - 1;
    if (dots + commas > 1) return {error: 'This amount has more than one separator, so it is unclear. Write it without thousands separators, for example 1000.5.'};
    const [whole = '', fraction = ''] = typed.split(/[.,]/);
    // "1,000" could mean one thousand or one. A lone comma is only read as a decimal comma when it cannot be a thousands group.
    if (commas === 1 && fraction.length === 3 && whole !== '' && !/^0+$/.test(whole)) return {error: 'Is ' + typed + ' one thousand or a decimal? Write ' + whole + fraction + ' or ' + whole + '.' + fraction + '.'};
    if (whole === '' && fraction === '') return {error: 'Enter an amount in ' + name + '.'};
    const kept = fraction.replace(/0+$/, '');
    if (kept.length > decimals) {
      const smallest = '0.' + '0'.repeat(decimals - 1) + '1';
      return {error: /^0*$/.test(whole) && /^0*$/.test(kept.slice(0, decimals))
        ? 'That is less than one ' + unit + '. The smallest ' + name + ' amount is ' + smallest + '.'
        : name + ' has ' + decimals + ' decimal places. This amount needs ' + kept.length + ', so it cannot be paid exactly.'};
    }
    const units = BigInt((whole || '0') + kept.padEnd(decimals, '0'));
    if (units === 0n) return {error: 'The amount must be greater than zero.'};
    if (units > MAX) return {error: 'This amount is too large.'};
    return {units, text: format(units, asset)};
  }
  // Canonical text for base units: no trailing zeros, always a leading digit.
  function format(units, asset) {
    const {decimals} = ASSETS[asset], digits = BigInt(units).toString().padStart(decimals + 1, '0');
    return (digits.slice(0, -decimals) + '.' + digits.slice(-decimals)).replace(/0+$/, '').replace(/\.$/, '');
  }
  const grouped = text => { const [whole, fraction] = text.split('.'); return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? '.' + fraction : ''); };
  // SOL per whole token for display only. `exact` is false when the decimal expansion is cut off.
  function unitPrice(lamports, tokenUnits, places = 9) {
    const scaled = BigInt(lamports) * 10n ** BigInt(ASSETS.TECH.decimals + places - ASSETS.SOL.decimals) * 1000n, divisor = BigInt(tokenUnits);
    const quotient = scaled / divisor, exact = scaled % divisor === 0n && quotient % 1000n === 0n;
    const digits = (quotient / 1000n).toString().padStart(places + 1, '0');
    return {text: (digits.slice(0, -places) + '.' + digits.slice(-places)).replace(/0+$/, '').replace(/\.$/, ''), exact};
  }
  // The legacy quote was a unit price. Its total is quantity × price, valid only on a whole lamport.
  function legacyTotal(quantityText, priceText) {
    const scale = v => { const [n, f = ''] = v.split('.'); return BigInt(n + f.padEnd(9, '0')); };
    const product = scale(quantityText) * scale(priceText);
    return product % 10n ** 9n === 0n ? product / 10n ** 9n : null;
  }
  // A quote as stored in the room: {v:2, lamports:"35000000"}, or the legacy unit-price string.
  function readQuote(stored, quantityText) {
    if (typeof stored === 'string') {
      if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,9})?$/.test(stored) || !/[1-9]/.test(stored)) return null;
      const lamports = legacyTotal(quantityText, stored);
      return lamports && lamports <= MAX ? {version: 1, lamports, unitText: stored} : null;
    }
    if (stored && stored.v === 2 && typeof stored.lamports === 'string' && /^[1-9]\d{0,19}$/.test(stored.lamports) && BigInt(stored.lamports) <= MAX) return {version: 2, lamports: BigInt(stored.lamports)};
    return null;
  }
  const writeQuote = lamports => ({v: 2, lamports: BigInt(lamports).toString()});
  return {ASSETS, parse, format, grouped, unitPrice, readQuote, writeQuote, legacyTotal};
})();
if (typeof module !== 'undefined') module.exports = OpalAmounts;
