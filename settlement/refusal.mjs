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

export const SILENT = 'The privacy service does not answer right now. Try again in a few seconds, nothing is sent twice.';

// The privacy SDK reports a failed step as a bare code and keeps the reasons inside the error. Solana
// Kit shortens its messages in a page to a number and a command to look it up. The person sees the
// message, so it has to say what happened and what to do. An error in plain words stays as it is.
export function explained(error) {
  const solana = ({ context }) => context.__code + (context.statusCode ? ', HTTP ' + context.statusCode : '');
  if (error?.name === 'SolanaError')
    return Error('Solana did not accept this step (error ' + solana(error) + '). Try it again in a few seconds, nothing is sent twice.', { cause: error });
  if (!/^[A-Z]+(_[A-Z0-9]+)+$/.test(error?.message || '')) return error;
  const said = [];
  for (let at = error; at?.message && said.length < 6; at = at.cause) {
    if (at.message === 'CLIENT_INDEXER_NOT_CAUGHT_UP')
      return Error('The privacy service has not caught up with your last transaction yet. Nothing is lost. Try again in a minute.', { cause: error });
    if (['CLIENT_REQUEST', 'CLIENT_INDEXER'].includes(at.message) && at.details?.retryable) return Error(SILENT, { cause: error });
    said.push(at.name === 'SolanaError' ? 'Solana error ' + solana(at) : String(at.message).slice(0, 200) + (at.details ? ' ' + JSON.stringify(at.details) : ''));
  }
  return Error('This step did not finish. Try it again, nothing is sent twice. The privacy SDK says: ' + said.join(' · '), { cause: error });
}
