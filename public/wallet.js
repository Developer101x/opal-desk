// The wallet signs a domain-separated commitment to this encrypted RFQ action.
async function walletProof(action, payload) {
  // The room page sets window.opalWallet to the wallet the person chose.
  const provider = window.opalWallet || window.phantom?.solana || window.solflare || window.solana;
  if (!provider?.connect || !provider.signMessage) throw Error('No Solana wallet found. Connect Phantom or Solflare first.');
  if (!provider.publicKey) await provider.connect();
  const wallet = hex(provider.publicKey.toBytes());
  const timestamp = String(Math.floor(serviceNow()/1000));
  const commitment = await digest(payload);
  // Domain-separated per network, matching api/_network.py. /api/network sets OPAL_NETWORK.
  const domain = window.OPAL_NETWORK === 'mainnet' ? 'Opal Desk | Mainnet quote | No transfer' : 'Opal Desk | Devnet quote only | No transfer';
  const message = [domain,location.host,id,action,wallet,timestamp,commitment].join('\n');
  const signed = await provider.signMessage(ascii.encode(message),'utf8');
  return {wallet,timestamp,signature:hex(signed.signature || signed)};
}
