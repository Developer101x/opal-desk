import { getAssociatedTokenAddress } from '@heliuslabs/spr/addresses';
import { SOL_MINT } from '@heliuslabs/spr/transaction';
import { approveIntent } from '@heliuslabs/spr/wallet';

// Right before it proves a withdrawal, the privacy SDK shows what it is about to prove. It has to be
// exactly what the person confirmed. SOL goes to the wallet itself. A token goes to the token
// account that belongs to this wallet and mint, and that account is what the SDK names.
export const approveWithdrawal = ({ owner, asset, amount }) => async ({ intent }) => {
  const recipient = asset === SOL_MINT ? owner : await getAssociatedTokenAddress(owner, asset);
  if (intent.kind !== 'withdrawal' || intent.asset !== asset || intent.amount !== amount || intent.recipient !== recipient)
    throw Error('Withdrawal changed');
  return approveIntent(intent);
};
