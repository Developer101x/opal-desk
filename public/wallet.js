// The wallet signs a domain-separated commitment to this encrypted RFQ action.
async function walletProof(action, payload) {
  // The room page sets window.opalWallet to the wallet the person chose.
  const provider = window.opalWallet || window.phantom?.solana || window.solflare || window.solana;
  if (!provider?.connect || !provider.signMessage) throw Error('No Solana wallet found. Connect Phantom or Solflare first.');
  if (!provider.publicKey) await provider.connect();
  const wallet = hex(provider.publicKey.toBytes());
  const timestamp = String(Math.floor(Date.now()/1000));
  const commitment = await digest(payload);
  const message = ['Opal Desk | Devnet quote only | No transfer',location.host,id,action,wallet,timestamp,commitment].join('\n');
  const signed = await provider.signMessage(ascii.encode(message),'utf8');
  return {wallet,timestamp,signature:hex(signed.signature || signed)};
}
