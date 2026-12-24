// A wallet for browser tests, put into a page before its scripts run. It has what the room page
// uses of a wallet extension: connect, publicKey, signMessage and events. The key is made in the
// page with WebCrypto, stays in that tab and holds nothing.
export function installTestWallet() {
  const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const base58 = bytes => {
    let number = bytes.reduce((sum, byte) => sum * 256n + BigInt(byte), 0n), text = '';
    for (; number; number /= 58n) text = ALPHABET[Number(number % 58n)] + text;
    return '1'.repeat(bytes.findIndex(Boolean)) + text;
  };
  // A reload keeps the wallet, as an extension does.
  const load = async () => {
    const saved = JSON.parse(sessionStorage.getItem('test-wallet'));
    if (saved) return { key: await crypto.subtle.importKey('jwk', saved.key, 'Ed25519', false, ['sign']), pub: Uint8Array.from(saved.pub) };
    const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
    const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    sessionStorage.setItem('test-wallet', JSON.stringify({ key: await crypto.subtle.exportKey('jwk', pair.privateKey), pub: [...pub] }));
    return { key: pair.privateKey, pub };
  };
  const provider = {
    publicKey: null,
    async connect() { const { pub } = await load(); provider.publicKey = { toBytes: () => pub, toString: () => base58(pub) }; },
    async disconnect() { provider.publicKey = null; },
    async signMessage(message) {
      const { key } = await load();
      await window.walletAsked?.(new TextDecoder().decode(message));
      return { signature: new Uint8Array(await crypto.subtle.sign('Ed25519', key, message)) };
    },
    on() {},
  };
  window.phantom = { solana: provider };
}
