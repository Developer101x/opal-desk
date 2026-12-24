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
