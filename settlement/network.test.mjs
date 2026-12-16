import test from 'node:test';
import assert from 'node:assert/strict';
import {network,networkForGenesis,describeNetwork,MAINNET_RELEASE_APPROVED,GENESIS} from './network.mjs';
import {combineSettlementSignatures} from '../public/settlement-signatures.mjs';

test('Devnet keeps the genesis, chain and signed-message prefixes already in use',()=>{
  const net=network();
  assert.equal(net.genesis,'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG');
  assert.equal(net.chain,'solana:devnet');
  assert.equal(net.relayDomain,'opal-devnet-v1');
  assert.equal(net.relayGrant,'Opal Desk | Devnet relay session | No transfer');
  assert.equal(net.quoteDomain,'Opal Desk | Devnet quote only | No transfer');
  assert.equal(networkForGenesis(net.genesis),net);
});

test('mainnet is described but locked in this build',{skip:MAINNET_RELEASE_APPROVED&&'team test build: mainnet unlocked'},async()=>{
  assert.equal(MAINNET_RELEASE_APPROVED,false);
  assert.throws(()=>network('mainnet'),/not enabled/);
  assert.throws(()=>networkForGenesis(GENESIS.mainnet),/not enabled/);
  await assert.rejects(combineSettlementSignatures({clusterGenesis:GENESIS.mainnet,compiledTransaction:new Uint8Array(200)}),/not enabled/);
});

test('unknown networks and genesis hashes are refused',()=>{
  assert.throws(()=>network('testnet'),/Unknown/);
  assert.throws(()=>networkForGenesis('4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY'),/Wrong Solana network/);
});

test('every signed-message prefix differs between networks',()=>{
  const d=describeNetwork('devnet'),m=describeNetwork('mainnet');
  for(const k of ['genesis','chain','relayDomain','relayGrant','quoteDomain','keyMessageNetwork','teePolicy'])
    assert.notEqual(d[k],m[k],k);
  assert.equal(m.genesis,'5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d');
});

test('mainnet browser RPC goes through the room service, never the public endpoint',()=>{
  assert.equal(describeNetwork('mainnet').rpcUrl,'/api/rpc');
  assert.equal(describeNetwork('mainnet').short,'mainnet');
  assert.equal(describeNetwork('mainnet').maxLamports,10_000_000n);
});
