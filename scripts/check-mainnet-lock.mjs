#!/usr/bin/env node
// Fails when either mainnet release flag is switched on. Runs in CI on every push and pull request,
// so real funds can't be unlocked by a change that slips through review. No dependencies.
// A deliberate release changes this check in the same reviewed commit (docs/mainnet/READINESS.md).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// An optional first argument names another checkout to check. The tests use it.
const root = process.argv[2] ? process.argv[2].replace(/\/?$/, '/') : fileURLToPath(new URL('..', import.meta.url));
// Each flag must be one plain literal on its own line, optionally followed by a comment, and must be
// assigned exactly once in its file. Anything else (an expression, a second assignment further
// down, a rename) fails, because this check could no longer tell what the value is.
const checks = [
  ['settlement/network.mjs', /^export const MAINNET_RELEASE_APPROVED = (.*?);?[ \t]*(?:\/\/.*)?$/m, 'false'],
  ['api/_network.py', /^MAINNET_RELEASE_APPROVED = (.*?)[ \t]*(?:#.*)?$/m, 'False'],
];
const assignment = /MAINNET_RELEASE_APPROVED\s*(?:[-+*|&^]|\|\||&&|\?\?)?=(?!=)/g;

let failed = false;
for (const [file, pattern, locked] of checks) {
  const text = readFileSync(root + file, 'utf8');
  const match = text.match(pattern);
  const assignments = (text.match(assignment) || []).length;
  if (!match) {
    console.error(`${file}: MAINNET_RELEASE_APPROVED not found. Update scripts/check-mainnet-lock.mjs if it moved.`);
    failed = true;
  } else if (match[1] !== locked) {
    console.error(`${file}: MAINNET_RELEASE_APPROVED is ${match[1]}. Mainnet must stay locked on this branch.`);
    failed = true;
  } else if (assignments !== 1) {
    console.error(`${file}: MAINNET_RELEASE_APPROVED is assigned ${assignments} times. It must be set once, to ${locked}.`);
    failed = true;
  } else {
    console.log(`${file}: locked`);
  }
}
process.exit(failed ? 1 : 0);
