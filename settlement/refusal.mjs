// Why a transaction this wallet has just signed was not sent, in words the person can act on. `err`
// and `logs` come from the simulation. `refreshed` means the wallet changed the blockhash or added
// its own fee instructions, which it does for the network it is set to.
export function refusal({ label, err, logs = [], refreshed = false, net }) {
  if (err === 'BlockhashNotFound' && !refreshed)
    return label + ' was approved too late, so it was not sent. A transaction is valid for about 30 seconds after your wallet shows it. Start it again and approve it in that time.';
  const why = JSON.stringify(err, (_, value) => typeof value === 'bigint' ? Number(value) : value);
  const useful = logs.filter(line => /failed|error|insufficient|assert/i.test(line)).slice(-2).join(' / ');
  const advice = !refreshed ? ' Check your public balance and SOL for fees.'
    : ' Your wallet added its own checks to the transaction.' + (net.testAssets
      ? ' Set the wallet to Solana ' + net.short + ' (in Phantom: Settings, Developer Settings, Testnet Mode) and try again.'
      : ' Set the wallet to Solana mainnet and try again.');
  return label + ' would fail on ' + net.short + ', so it was not sent.' + advice + ' ' + net.short + ' says: ' + why + (useful ? ' · ' + useful : '');
}
