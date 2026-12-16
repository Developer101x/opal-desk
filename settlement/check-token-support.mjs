// Read-only check: can these mints settle through Privacy Rings on a given network?
//
//   node check-token-support.mjs <rpc-url> [mint ...]
//
// With no mints it checks the real tech.fun coins Opal lists. For each mint it reports the token
// program, decimals, whether the Privacy Rings SPL interface already exists, and if not, whether
// the first depositor may create it (the protocol config's permissionless flag). Sends nothing.
import {createSolanaRpc} from '@solana/kit';
import {getSplAssetRegistryAddress,getProtocolConfigAddress} from '@heliuslabs/spr/addresses';
import {decodeProtocolConfig,SPL_TOKEN_PROGRAM_ID,SPL_TOKEN_2022_PROGRAM_ID} from '@heliuslabs/spr/interface';
import {GENESIS} from './network.mjs';

const COINS={TECH:'7tbuLDPa5RFZcZDPRrJG3PaaDw2g5LEpiawkHhPDtech',BOPZOP:'2woXqTQ8GwzwRvheTKYpuJGHFfufxNm4sPDSg6UWyfoX',
  MER:'B7e4nEFFZcPj5i1E3pg8HNfm4LFucAUNVQZ82Yd3tech'};
const [url,...asked]=process.argv.slice(2);
if(!url){console.error('Usage: node check-token-support.mjs <rpc-url> [mint ...]');process.exit(2);}
const rpc=createSolanaRpc(url);
const account=async address=>{
  const {value}=await rpc.getAccountInfo(address,{encoding:'base64',commitment:'confirmed'}).send();
  return value&&{owner:value.owner,data:Uint8Array.from(Buffer.from(value.data[0],'base64'))};
};
const genesis=await rpc.getGenesisHash().send();
const network=Object.entries(GENESIS).find(([,hash])=>hash===genesis)?.[0]||'unknown ('+genesis+')';
const config=await account(await getProtocolConfigAddress());
const protocol=config&&decodeProtocolConfig(config.data);
console.log('Network:',network);
console.log('Privacy Rings protocol config:',protocol?'found':'missing');
if(protocol)console.log('New SPL interfaces permissionless:',protocol.splInterfaceCreationIsPermissionless,'· authority',protocol.authority);
const mints=asked.length?asked.map(m=>[m,m]):Object.entries(COINS);
for(const [name,mint] of mints){
  const info=await account(mint);
  if(!info){console.log(`\n${name} ${mint}\n  mint account: missing on this network`);continue;}
  const program=info.owner===SPL_TOKEN_PROGRAM_ID?'SPL Token':info.owner===SPL_TOKEN_2022_PROGRAM_ID?'Token-2022':'unknown ('+info.owner+')';
  // Mint layout: decimals at byte 44 for both token programs. Token-2022 extensions follow byte 165.
  const decimals=info.data[44],extensions=info.owner===SPL_TOKEN_2022_PROGRAM_ID&&info.data.length>165;
  const registry=await account(await getSplAssetRegistryAddress(mint));
  const registered=!!(registry&&registry.data.length>0);
  const verdict=registered?'ready: SPL interface exists'
    :protocol?.splInterfaceCreationIsPermissionless?'ready: the first deposit creates the SPL interface (one extra rent cost)'
    :'blocked: only the protocol authority can create the SPL interface';
  console.log(`\n${name} ${mint}\n  token program: ${program}${extensions?' with extensions (review them)':''}\n  decimals: ${decimals}${decimals===6?'':' (Opal Desk needs 6)'}\n  Privacy Rings: ${verdict}`);
}
