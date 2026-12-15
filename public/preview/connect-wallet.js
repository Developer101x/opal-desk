const trigger = document.querySelector('#wallet-trigger');
const panel = document.querySelector('#wallet-panel');
const status = document.querySelector('#wallet-status');
const actions = document.querySelector('#wallet-actions');
let active;
let pending = false;
let address = '';

function update(key) {
  address = key?.toString() || '';
  trigger.textContent = address ? address.slice(0, 4) + '…' + address.slice(-4) : 'Connect wallet';
  if (panel.open) render();
}

function clear() {
  active?.removeListener?.('accountChanged', update);
  active?.removeListener?.('disconnect', clear);
  active = undefined;
  update(null);
}

function button(label, run) {
  const item = document.createElement('button');
  item.textContent = label;
  item.disabled = pending;
  item.onclick = async () => {
    if (pending) return;
    pending = true;
    render();
    let message;
    try { await run(); }
    catch (error) { message = error.code === 4001 ? 'Request declined. You can try again.' : 'Wallet request failed. Unlock your wallet and try again.'; }
    finally { pending = false; render(); if (message) status.textContent = message; }
  };
  actions.append(item);
}

function render() {
  actions.replaceChildren();
  status.textContent = pending ? 'Waiting for wallet…' : address || 'Connecting shares your public address only. Signatures are requested inside a quote room.';
  if (active && address) {
    button('Disconnect', async () => { await active.disconnect(); clear(); });
    return;
  }
  const providers = [
    ['Phantom', window.phantom?.solana || (window.solana?.isPhantom && window.solana)],
    ['Solflare', window.solflare || (window.solana?.isSolflare && window.solana)]
  ];
  for (const [name, provider] of providers) {
    if (!provider?.connect) continue;
    button(name, async () => {
      const result = await provider.connect();
      const key = provider.publicKey || result?.publicKey;
      if (!key) throw Error('Missing account');
      clear();
      active = provider;
      provider.on?.('accountChanged', update);
      provider.on?.('disconnect', clear);
      update(key);
    });
  }
  if (!actions.childElementCount) status.textContent = 'Open this page in the Phantom or Solflare wallet browser, or enable its browser extension.';
}

trigger.onclick = () => { render(); panel.showModal(); };
