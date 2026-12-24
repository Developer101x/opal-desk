// The public Solana endpoint limits how often one internet connection may ask, and two wallets in one
// household share that limit. When it refuses, all requests of this page wait together and then leave
// one after the other. If each asked again on its own, they would keep the limit exceeded. After
// `patience` milliseconds without an answer it gives up with `message`.
const BUSY = [429, 502, 503, 504];
const LONGEST = 8_000; // the longest pause between two tries, in milliseconds
const APART = 150; // between two requests that leave after a pause
const WINDOW = 10_000; // the endpoint counts the requests of the last ten seconds

export function patientFetch({ message, fetch, patience = 30_000, now = Date.now, sleep = ms => new Promise(wake => setTimeout(wake, ms)) }) {
  let pause = 1_000, closed = 0, gentle = 0, round = 0, line = Promise.resolve();
  const turn = () => line = line.then(async () => {
    if (now() >= gentle) return;
    await sleep(APART);
    while (now() < closed) await sleep(closed - now());
  });
  return async request => {
    const since = now(), { signal } = request;
    const stopped = new Promise((_, reject) => {
      if (signal?.aborted) reject(signal.reason);
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    stopped.catch(() => {});
    for (;;) {
      await Promise.race([turn(), stopped]);
      const left = round;
      const response = await fetch(request.clone()).catch(error => { if (signal?.aborted) throw error; });
      if (response && !BUSY.includes(response.status)) { pause = 1_000; return response; }
      // Requests that left together are refused together. That counts as one refusal.
      if (left === round) { round++; closed = now() + pause; gentle = closed + WINDOW; pause = Math.min(pause * 2, LONGEST); }
      if (closed - since > patience) throw Error(message);
    }
  };
}
