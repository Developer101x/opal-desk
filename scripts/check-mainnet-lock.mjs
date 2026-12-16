#!/usr/bin/env node
// Fails when either mainnet release flag is switched on. Runs in CI on every push and pull request,
// so real funds can't be unlocked by a change that slips through review. No dependencies.
// A deliberate release changes this check in the same reviewed commit (docs/mainnet/READINESS.md).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const checks = [
  ['settlement/network.mjs', /^export const MAINNET_RELEASE_APPROVED = (\w+);/m, 'false'],
  ['api/_network.py', /^MAINNET_RELEASE_APPROVED = (\w+)/m, 'False'],
];

let failed = false;
for (const [file, pattern, locked] of checks) {
  const match = readFileSync(root + file, 'utf8').match(pattern);
  if (!match) {
    console.error(`${file}: MAINNET_RELEASE_APPROVED not found. Update scripts/check-mainnet-lock.mjs if it moved.`);
    failed = true;
  } else if (match[1] !== locked) {
    console.error(`${file}: MAINNET_RELEASE_APPROVED is ${match[1]}. Mainnet must stay locked on this branch.`);
    failed = true;
  } else {
    console.log(`${file}: locked`);
  }
}
process.exit(failed ? 1 : 0);
