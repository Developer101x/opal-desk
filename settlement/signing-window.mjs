// How many seconds a swap signature stays valid. Solana takes a transaction until a fixed block
// height, 150 blocks after the blockhash in it. What that is in seconds depends on the block time,
// which Solana cut from 0.4 to 0.2 seconds during 2026: about a minute became about half a minute.
// So the pace is measured here and not written down.
const TARGET = 0.2; // seconds per block, only until there is a measurement
const ENOUGH = 20; // blocks between two readings that make a measurement

export function signingWindow() {
  let first, last;
  // The public endpoint answers from many nodes, so a height can be a little behind the one before.
  const saw = (height, at = Date.now()) => {
    first ??= { height, at };
    if (!last || height > last.height) last = { height, at };
  };
  return {
    saw,
    secondsLeft(lastValidBlockHeight, height, at) {
      saw(height, at);
      const left = Number(BigInt(lastValidBlockHeight) - height), blocks = Number(last.height - first.height);
      const seconds = blocks < ENOUGH ? left * TARGET : left * (last.at - first.at) / 1000 / blocks;
      return Math.max(0, Math.floor(seconds));
    },
  };
}

// Whether a signature can still settle, and the height that says how long. It is expired for good once
// a final block is past its end. The final height is behind the confirmed one, so it is asked for only
// when the confirmed one has passed the end. The public endpoint limits how often a page may ask.
export async function expiry(lastValidBlockHeight, height) {
  const last = BigInt(lastValidBlockHeight), now = await height('confirmed');
  return { now, dead: now > last && await height('finalized') > last };
}
