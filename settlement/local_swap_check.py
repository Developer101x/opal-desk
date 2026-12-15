"""Offline payment-versus-delivery regression using solders 0.26 and solana 0.36.6.
All accounts and balances are disposable. No network endpoint exists in this test.
"""
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.system_program import CreateAccountParams, TransferParams, create_account, transfer
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata
from spl.token.constants import TOKEN_PROGRAM_ID as token, MINT_LEN
from spl.token.instructions import (InitializeMintParams, MintToParams, TransferCheckedParams,
    create_associated_token_account, get_associated_token_address, initialize_mint, mint_to, transfer_checked)

vm = LiteSVM()
seller, buyer, mint = Keypair(), Keypair(), Keypair()
s, b, m = seller.pubkey(), buyer.pubkey(), mint.pubkey()
for wallet in (s,b):
    vm.airdrop(wallet,2_000_000_000)
def send(instructions, signers):
    transaction = Transaction.new_signed_with_payer(instructions,signers[0].pubkey(),signers,vm.latest_blockhash())
    return vm.send_transaction(transaction)
source, dest = [get_associated_token_address(w,m) for w in (s,b)]
units = 1000 * 10**6
setup = [create_account(CreateAccountParams(from_pubkey=s,to_pubkey=m,space=MINT_LEN,
    lamports=vm.minimum_balance_for_rent_exemption(MINT_LEN),owner=token)),
    initialize_mint(InitializeMintParams(program_id=token,mint=m,decimals=6,mint_authority=s,freeze_authority=None)),
    create_associated_token_account(s,s,m),create_associated_token_account(s,b,m),
    mint_to(MintToParams(program_id=token,mint=m,dest=source,mint_authority=s,amount=units))]
result = send(setup,[seller,mint])
assert not isinstance(result,FailedTransactionMetadata),result
def balance(account):
    return int.from_bytes(vm.get_account(account).data[64:72],"little")
def exchange(lamports):
    delivery=transfer_checked(TransferCheckedParams(program_id=token,source=source,mint=m,dest=dest,
        owner=s,amount=units,decimals=6,signers=[]))
    payment=transfer(TransferParams(from_pubkey=b,to_pubkey=s,lamports=lamports))
    return send([delivery,payment],[buyer,seller])
before=vm.get_balance(s)
assert isinstance(exchange(3_000_000_000),FailedTransactionMetadata)
assert (balance(source),balance(dest),vm.get_balance(s)) == (units,0,before)
result=exchange(35_000_000)
assert not isinstance(result,FailedTransactionMetadata),result
assert (balance(source),balance(dest),vm.get_balance(s)) == (0,units,before+35_000_000)
print("PASS: atomic rollback and two-signature exchange of 1000 test tokens for 0.035 local SOL")
