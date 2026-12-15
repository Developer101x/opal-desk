"""Sign locally with the two disposable v2 Devnet wallets."""
import base64, os, sys
from pathlib import Path
from solders.keypair import Keypair
role,action=sys.argv[1:]
assert role in ('buyer','seller') and action in ('init','sign','address')
directory=Path.home()/'.config'/'opal-devnet-v2'
directory.mkdir(mode=0o700,parents=True,exist_ok=True)
path=directory/role
if action=='init' and not path.exists():
    with os.fdopen(os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'wb') as f:
        f.write(bytes(Keypair()))
wallet=Keypair.from_bytes(path.read_bytes())
if action=='sign':
    message=sys.stdin.buffer.read(4097)
    if not 0<len(message)<=4096: raise ValueError('Invalid message length')
    print(base64.b64encode(bytes(wallet.sign_message(message))).decode())
else: print(wallet.pubkey())
