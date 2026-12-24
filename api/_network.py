"""Which Solana network this deployment serves, and everything that differs per network.

The leading underscore keeps this helper from being routed as its own function.
Mirrors settlement/network.mjs. Keep the two in step.

One deployment serves one network, chosen by OPAL_NETWORK (default "devnet"). A mainnet
deployment needs its own database, its own Helius key and its own domain, so Devnet rooms,
sessions and signatures can never be replayed against it.

Mainnet is locked twice: MAINNET_RELEASE_APPROVED below must be True in a reviewed commit,
and the deployment must set OPAL_MAINNET_RELEASE=approved-real-funds. Both happen only after
the independent security review and the founder's written go-ahead (docs/mainnet/READINESS.md).
"""
import os

MAINNET_RELEASE_APPROVED = False

NETWORKS = {
    "devnet": {
        "name": "devnet",
        "label": "Devnet",
        "genesis": "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
        "helius": "https://devnet.helius-rpc.com",
        "key_env": "HELIUS_DEVNET_API_KEY",
        # The page asks the public Devnet endpoint itself. An open api/rpc.py would only give strangers
        # the key and the quota that the swaps need.
        "rpc_forwarder": False,
        # Decimals of the tradable tokens: the Devnet test tokens use 6.
        "token_decimals": 6,
        # Signed-message prefixes. Devnet keeps the strings already in use.
        "relay_domain": "opal-devnet-v1",
        "relay_grant": "Opal Desk | Devnet relay session | No transfer",
        "quote_domain": "Opal Desk | Devnet quote only | No transfer",
        # Disposable integration wallets that may use the relay without a room. Devnet only.
        "integration_wallets": frozenset({
            "ZJkXbhxpujfYk8efna5AXCMcxLG11dmPmm9zmyeNSET", "GkdJ1FDPjwwWpoz74GV22BiuujYG8ExZM5tdksCQWrqr",
            "HDztFeXQ88jiEiKgFnmc7XjiKsYjsmXJuwpHVSVjU3Cs", "CezetRQXpEeu5kU8zRyyxc6yfYKzBcvffb7DvJVkx2k5"}),
        # Coins a public offer may name, as the ids in public/room.js. Each has a Devnet test token.
        "coins": frozenset({"tech", "bopzop", "mermail", "digitaldon"}),
        # Relay requests one wallet may make per minute (api/devnet.py). A swap needs far fewer.
        "relay_requests_per_minute": 600,
        # Devnet is open to every wallet.
        "early_access_wallets": frozenset(),
        # No trade-size cap for test assets.
        "max_lamports": None,
    },
    "mainnet": {
        "name": "mainnet",
        "label": "mainnet",
        "genesis": "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
        "helius": "https://mainnet.helius-rpc.com",
        "key_env": "HELIUS_MAINNET_API_KEY",
        # The page has no endpoint of its own on mainnet and asks api/rpc.py.
        "rpc_forwarder": True,
        # The real TECH, BOPZOP and MER mints use 9 (read on chain 16 Dec 2026).
        "token_decimals": 9,
        "relay_domain": "opal-mainnet-v1",
        "relay_grant": "Opal Desk | Mainnet relay session | No transfer",
        "quote_domain": "Opal Desk | Mainnet quote | No transfer",
        # No room-less relay access on mainnet.
        "integration_wallets": frozenset(),
        # Only coins whose real mint is confirmed (public/room.js). DigitalDon has none yet.
        "coins": frozenset({"tech", "bopzop", "mermail"}),
        "relay_requests_per_minute": 600,
        # Early access: on mainnet only the wallets named in the deployment's
        # OPAL_EARLY_ACCESS_WALLETS (comma-separated addresses) may sign room actions (create, quote,
        # accept, claim). The addresses stay out of the repository. None means "nobody" until
        # active_network() has read the setting. Setting it to "open" admits every wallet, which is
        # a release decision like the two locks above.
        "early_access_wallets": None,
        # Largest SOL total per swap while mainnet is in early access (0.01 SOL), as maxLamports in
        # settlement/network.mjs and the mainnet NET in public/room.js. Raise all three together in a
        # reviewed commit. Quotes are end-to-end encrypted, so the browsers enforce it: the page
        # before a quote, an acceptance or an offer is sent, and both settlement bundles before any
        # wallet prompt. api/_network_tables_test.py keeps the three values in step.
        "max_lamports": 10_000_000,
    },
}


class NetworkLocked(Exception):
    pass


def active_network():
    """The network this deployment serves. Raises NetworkLocked for a locked or unknown network."""
    name = os.environ.get("OPAL_NETWORK", "devnet")
    config = NETWORKS.get(name)
    if config is None:
        raise NetworkLocked("Unknown OPAL_NETWORK")
    if name == "mainnet" and not (MAINNET_RELEASE_APPROVED
                                  and os.environ.get("OPAL_MAINNET_RELEASE") == "approved-real-funds"):
        raise NetworkLocked("Mainnet is not enabled for this deployment")
    if config["early_access_wallets"] is None:
        return dict(config, early_access_wallets=early_access_from_env())
    return config


def early_access_from_env():
    """The deployment's early-access list. An unset or empty setting locks the network."""
    raw = os.environ.get("OPAL_EARLY_ACCESS_WALLETS", "").strip()
    if raw == "open":
        return frozenset()
    wallets = frozenset(part.strip() for part in raw.split(",") if part.strip())
    if not wallets:
        raise NetworkLocked("No early-access wallets are configured for this deployment")
    return wallets


def helius_key(config):
    return os.environ.get(config["key_env"])
