// What a block would do to a public pool. An estimate, never a quote.
//
// A constant-product pool holds `token` of the coin and `sol` of SOL and keeps token × sol the same
// through every trade. Its price is sol ÷ token. Whoever sells into it adds coins and takes SOL, so
// every further coin sells for less than the one before. The bigger the block against the pool, the
// more of its value stays in the pool. The numbers come out of the two reserves alone. The pool's
// own fee, other pools and routing are left out, and a pool with concentrated liquidity moves
// differently, so the page says "about".
'use strict';
const OpalImpact = (() => {
  const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;

  // side: 'Sell' or 'Buy', seen from the wallet that trades the block. qty: coins in the block.
  // Returns {error} or, in SOL: atPrice (the block at the pool's current price), onPool (what the pool
  // would pay or take for it), lost (the difference) and, as fractions of 1, lostShare and priceMove.
  function estimate(side, qty, pool) {
    if (!pool || !positive(pool.token) || !positive(pool.sol)) return {error: 'The depth of the pool is not known right now.'};
    if (!positive(qty)) return {error: 'Enter how many coins the block holds.'};
    const {token, sol} = pool, atPrice = qty * sol / token;
    if (side === 'Sell') {
      const onPool = sol * qty / (token + qty);
      return {atPrice, onPool, lost: atPrice - onPool, lostShare: qty / (token + qty), priceMove: (token / (token + qty)) ** 2 - 1};
    }
    if (side !== 'Buy') return {error: 'Choose to sell or to buy.'};
    // A pool never sells its last coin: the price runs away before that.
    if (qty >= token) return {error: 'The pool holds fewer coins than this block. It cannot be bought there at any price.'};
    const onPool = sol * qty / (token - qty);
    return {atPrice, onPool, lost: onPool - atPrice, lostShare: qty / token, priceMove: (token / (token - qty)) ** 2 - 1};
  }

  // The reserves out of the room service's reference price. The coin side falls back to the SOL side
  // divided by the price when the feed names only one of them.
  function pool(reference) {
    if (!reference) return null;
    const price = Number(reference.price), sol = reference.reserveSol;
    const token = positive(reference.reserveToken) ? reference.reserveToken : positive(sol) && positive(price) ? sol / price : null;
    return positive(sol) && positive(token) ? {token, sol} : null;
  }

  // "12.3%", "0.42%", "less than 0.01%". A share of 1 is 100%.
  function percent(share) {
    const value = Math.abs(share) * 100;
    if (value === 0) return '0%';
    if (value < 0.01) return 'less than 0.01%';
    return (value >= 10 ? value.toFixed(1) : value.toFixed(2)) + '%';
  }

  // SOL with four significant digits, and grouping for large amounts.
  function sol(value) {
    if (!positive(value)) return '0';
    if (value < 0.0001) return 'less than 0.0001';
    return value >= 1000 ? Math.round(value).toLocaleString('en-US') : Number(value.toPrecision(4)).toLocaleString('en-US', {maximumFractionDigits: 4});
  }

  return {estimate, pool, percent, sol};
})();
if (typeof module !== 'undefined') module.exports = OpalImpact;
