#!/bin/sh
# Full gift lifecycle against a local mainnet fork (solana-test-validator cloning the exact mainnet accounts the routes touch).
# Money-free: only airdropped SOL on the fork. Usage: scripts/fork-run.sh <workdir> [proof-file]
#   1. node scripts/fork-prep.mjs <workdir>/fork-accounts.json   (run it a few times first: Jupiter picks different pools run to run, results are merged)
#   2. this script starts the validator (killed by PID at the end), airdrops, runs scripts/mainnet-gift.mjs --execute against it.
set -eu
W="${1:?workdir}"; PROOF="${2:-docs/proof/fork-lifecycle.txt}"
mkdir -p "$W"; rm -rf "$W/ledger"
node -e "
const j=require('$W/fork-accounts.json');
const a=['--reset','--ledger','$W/ledger','--rpc-port','8899','--url','https://api.mainnet-beta.solana.com','--warp-slot','480000000','--quiet'];
for(const p of j.upgradeable)a.push('--clone-upgradeable-program',p);
for(const p of j.plainPrograms)a.push('--clone',p);
for(const k of j.accounts)a.push('--clone',k);
require('fs').writeFileSync('$W/args.txt',a.join('\n'));"
solana-test-validator $(tr '\n' ' ' < "$W/args.txt") > "$W/validator.log" 2>&1 &
VP=$!; trap 'kill $VP 2>/dev/null || true' EXIT INT TERM
until solana slot --url http://127.0.0.1:8899 >/dev/null 2>&1; do sleep 2; done; sleep 8
solana-keygen new --no-bip39-passphrase -s -o "$W/giver.json" -f >/dev/null 2>&1; chmod 600 "$W/giver.json"
solana airdrop 5 -k "$W/giver.json" --url http://127.0.0.1:8899 >/dev/null
GIVER_KEYPAIR="$W/giver.json" node scripts/mainnet-gift.mjs --rpc http://127.0.0.1:8899 --execute --fork --jup-extra '&dexes=Whirlpool' \
  --label "FORK: solana-test-validator, mainnet accounts cloned, airdropped SOL only, slot warped to 480000000" --proof "$PROOF" > "$W/run.out" 2>&1 && echo "lifecycle: ALL PASS" || echo "lifecycle: FAILED, see $W/run.out"
