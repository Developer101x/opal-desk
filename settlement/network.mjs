// One place for everything that differs between Solana Devnet and mainnet.
// Every module that signs, verifies or submits asks this file for its network instead of
// hard-coding a genesis hash, endpoint, wallet chain or signed-message prefix.
//
// Mainnet is described here so the code paths can be built and reviewed, but it is locked.
// `network('mainnet')` throws until MAINNET_RELEASE_APPROVED is true. Flip it only in a
// reviewed commit, after the independent security review and the founder's written go-ahead
// for a real-funds rollout (see docs/mainnet/READINESS.md). Nothing in this file moves funds.

export const MAINNET_RELEASE_APPROVED = false;

const NETWORKS = Object.freeze({
  devnet: Object.freeze({
    name: 'devnet',
    label: 'Solana Devnet',
    short: 'Devnet',
    genesis: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
    // Wallet Standard chain id passed to solana:signTransaction.
    chain: 'solana:devnet',
    // Browser RPC for reads, simulation and submission.
    rpcUrl: 'https://api.devnet.solana.com',
    // Signed TEE policy preset in @heliuslabs/spr (SignedTeePolicy.forNetwork).
    teePolicy: 'devnet',
    // Query suffix for Solscan links.
    explorerCluster: '?cluster=devnet',
    // Domain separation for every message a wallet or relay session signs. Devnet keeps the
    // strings already in use so existing rooms and sessions stay valid.
    relayDomain: 'opal-devnet-v1',
    relayGrant: 'Opal Desk | Devnet relay session | No transfer',
    quoteDomain: 'Opal Desk | Devnet quote only | No transfer',
    keyMessageNetwork: 'Solana Devnet. No transfer.',
    solSymbol: 'Test-SOL',
    testAssets: true,
  }),
  mainnet: Object.freeze({
    name: 'mainnet',
    label: 'Solana mainnet',
    short: 'mainnet',
    genesis: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
    chain: 'solana:mainnet',
    // The public mainnet endpoint rate limits browsers and is not meant for production traffic.
    // The room service proxies a keyed Helius endpoint with a method allowlist (api/rpc.py).
    // A relative URL is resolved against the page origin.
    rpcUrl: '/api/rpc',
    teePolicy: 'mainnet',
    explorerCluster: '',
    relayDomain: 'opal-mainnet-v1',
    relayGrant: 'Opal Desk | Mainnet relay session | No transfer',
    quoteDomain: 'Opal Desk | Mainnet quote | No transfer',
    keyMessageNetwork: 'Solana mainnet. Real funds. No transfer.',
    solSymbol: 'SOL',
    testAssets: false,
    // Largest SOL total per swap while mainnet is in early access (0.01 SOL). Raise it in a
    // reviewed commit as the rollout widens.
    maxLamports: 10_000_000n,
  }),
});

export const GENESIS = Object.freeze(Object.fromEntries(Object.values(NETWORKS).map(n => [n.name, n.genesis])));

// The active network for a name. Unknown names and a locked mainnet throw.
export function network(name = 'devnet') {
  const config = Object.hasOwn(NETWORKS, name) ? NETWORKS[name] : undefined;
  if (!config) throw Error('Unknown Solana network');
  if (config.name === 'mainnet' && !MAINNET_RELEASE_APPROVED)
    throw Error('Mainnet is not enabled in this build. Nothing was signed or sent.');
  if (!config.rpcUrl) throw Error(config.label + ' has no RPC endpoint configured');
  return config;
}

// The network a genesis hash belongs to, for checks on values that arrive from RPC or a peer.
// Returns the config only for an enabled network, so a locked mainnet is refused here too.
export function networkForGenesis(genesis) {
  const match = Object.values(NETWORKS).find(n => n.genesis === genesis);
  if (!match) throw Error('Wrong Solana network');
  return network(match.name);
}

// The raw description, locked or not. For tests, docs and readiness checks only; never use it
// to build, sign or submit a transaction.
export function describeNetwork(name) {
  if (!Object.hasOwn(NETWORKS, name)) throw Error('Unknown Solana network');
  return NETWORKS[name];
}
