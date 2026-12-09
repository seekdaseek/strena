# strena LOG
## Dec 7 2026 ~14:10-14:35 UTC, Step 1 gates (nothing built)
Evidence scripts here: g1.mjs (mint extensions), g2.mjs (Jupiter vs CoinGecko, ran on VPS with feriae env, key never printed), g3/g3b (RWA), g5/g5b (natX, rent). Raw RWA output: g3.out, g3b.out.
- G1 mints (jupiter search + feriae fixtures agree, Token-2022): AAPLx XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp, NVDAx Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh, SPYx XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W, 8 decimals. Impostor 6-decimal pump tokens share the symbols: pin by mint.
  Extensions (all 3 identical set): metadataPointer, permanentDelegate, defaultAccountState=initialized, scaledUiAmountConfig, pausableConfig(paused=false), confidentialTransferMint(autoApprove=false), transferHook(programId=null), tokenMetadata. freezeAuthority + mintAuthority set.
  Multiplier now (newMultiplier timestamps already passed): AAPLx 1.0038023, NVDAx 1.0028201, SPYx 1.0074741. Pegwatch open-session onchain/ref Dec 2-4 = 1.00417 / 1.00294 / 1.00761: price per RAW token = stock price x multiplier; shares = raw/1e8 x multiplier.
- G2 Jupiter lite-api quotes Mon Dec 7 14:09 UTC (premarket), 4 sizes x SOL/USDC x 3 stocks: loss vs CG onchain price -0.48% to +0.02% (never worse than ~0). None over 2%. Weekend untested (not reachable until Dec 12-13).
- G3 RWA: covers apple, nvidia, spdr-s-p-500-etf-trust (NOT id "spy"). Only tokenized prices; NO underlying close. Underlying close must come from elsewhere.
- G4 xstocks.fi live (home + /documents/xstocks-terms-of-service.pdf s1.3).
- G5 natX 0 SOL, 0 USDC. PENDING-HIM.

## Dec 7 2026 ~15:00-15:40 UTC, Step 2 build (approved with 7 conditions)
- Built lib/ (core, tx), server/ (CG proxy, RPC+Jupiter allowlists, close reader, rate limit), web/ (giver, claim), public/, ops/refresh-close.sh. Commit 1a9293c, pushed to private seekdaseek/strena.
- Tests: npm test 23/23; browser 30/30 (incl. wire-log secret check with positive control); localnet 12/12; mainnet fund simulation 3/3 (nothing sent).
- Deviations from the conditions (reported): (a) devnet faucet rate limited -> local validator with same extensions; (b) Keep migrates to a new key instead of leaving funds in the gift account, otherwise the giver could still refund a kept gift; old deposit returns to giver; (c) close label uses the listing exchange (SPY = NYSE Arca) instead of always "Nasdaq"; (d) 16:00 ET close = first pegwatch tick at/after 16:00 ET (pegwatch has no tick exactly at the official close), 0.05% from Yahoo on Dec 4.
- Not done: mainnet gifts (natX unfunded), weekend capture (Dec 12-13), deploy (Step 4), MWA on device.
- Housekeeping: killed local validator, removed ledger. One `pkill -f "node server/server.js"` was used on the Mac to free a port; it could have matched another local node process with the same command line (none seen running afterwards).

## Dec 7 2026 ~15:40-16:20 UTC, fixes + Step 4 deploy
- Fix 1: key message is SIWS-style, domain strena.ochinimus.app, purpose line, version 1; master = sha256("strena-master"+message+signature); giver page refuses the request unless location.host is exactly the domain (production bundle has no dev hosts; build:dev for tests only). Tests: other domain/version -> different keys; host allowlist; browser test off-domain refusal. README security section with the phishing note. Commit bcae925.
- Fix 2: no pkill by pattern; the one local test server was started and killed by PID.
- Deploy: /opt/strena (server/, lib/core.js, public/, ops/), .env 600 (key + plan from him, I appended PORT=3049, CLOSE_DB, RPC_URL public). PM2 strena (server/main.js, --env-file, heap 128) + strena-tunnel (own tunnel, strena.yml, DNS by tunnel UUID) saved. Cron */15 refresh-close.sh. 3049 chosen: not listening, not in any .env/nginx/yml.
- Trap found: first deploy ran server/server.js with an "is main" check; under PM2 argv[1] is PM2's container so it never listened (process online, port closed). Fixed with server/main.js.
- deploy-check.mjs passes live (26 checks) and FAILS (exit 1) against a keyless local server (positive control).
- Observed: NVDAx close hidden Dec 7 because it moved >3% from Friday (138.63 -> ~130.4); legit move hidden by the approved rule. Proposed: compare the close with the onchain tick AT close time instead. Not changed.
- Mainnet test: scripts/mainnet-gift.mjs, dry run only. natX is a Seed Vault wallet (no key on disk), so funding goes to a disposable giver address (~/.config/strena-test/giver.json, mode 600), needs ~0.35 SOL.

## Dec 7 2026 ~16:30 UTC, AUDIT F1/F2 fixed, fork lifecycle, real gift marked NOT DONE
- F1 close sanity vs onchain price at close time; F2 health reports trace, deploy check asserts it off (pushed earlier, deployed).
- Real mainnet gift: NOT DONE, no funding (cj7 and service wallets off-limits). Replaced by fork proof: solana-test-validator with cloned mainnet accounts (surfpool not installed, no third-party download), slot warped to 480000000, Whirlpool-only routes, airdropped SOL only. 26/26 PASS, docs/proof/fork-lifecycle.txt.
- Real bugs the fork found: (1) CLAIM_LAMPORTS 3.5M too small for Turn into USDC (Jupiter creates a USDC account for the gift key + ours): now 4.6M; (2) that Jupiter account is closed back to the gift key in the same tx; (3) receiver-owned link must take its deposit back itself (rentRecipient), else the key ends under rent exemption.
- Fork-only: kept key airdropped SOL before sending onward (a real receiver must add SOL).
- Housekeeping: disk hit 98%; deleted only my own scratch fork ledger in the session scratchpad.
- 

## Dec 7 2026 ~17:30 UTC, kept gifts need no outside SOL
- Keep now sends the old account's deposit to the gift key, then sweeps everything into the kept key (fee buffer ~0.0046 SOL, 4.59M lamports on the fork). Card shows the buffer in plain words.
- Fork-only airdrop after Keep removed. Fork run 26/26: kept NVDAx sends onward; kept SPYx turns into USDC and the USDC is sent out; no SOL added after the giver's airdrop.
- Consumer listing form read live via Earn API: same 7 fields/order as Agents; SUBMISSION-consumer.md matches. VOICEOVER trimmed to ~300 words.

## Dec 8 2026 ~16:15 UTC, Seeker signMessage test
- Added /selftest.html (hashes only). Seeker + Seed Vault (natX) via MWA in Brave: 6 signings, all identical (signature 75ec1e59500da283, key0 12cda50dd6e6b699, key1 4541b28045aecf02 as sha256 prefixes), across reconnect, reload and browser restart. Proof + recording in docs/proof/seeker-signmessage.*
- Bug found on the device: CSP connect-src 'self' blocked the MWA localhost probe and websocket (Chrome 158 prompt dead). Fixed (connect-src adds http://localhost ws://localhost:*), test added, pm2 delete/start/save, deploy check passed.
- Unplayable first recordings (SIGTERM on screenrecord, no moov): redone with a clean stop.
- Seed Vault asked Approve only, no fingerprint. The connect sheet offers several accounts; only the natX card was used, never the treasury card.
- Dec 8 submission prep: audit recheck (N1-N6 fixed), attribution, .env.example, scrub clean, voiceover 347 words, SUBMISSION rewritten. Commits 7e0b182, b1e4d1a.
- Dec 9: Example gift mode live (lib/example.js, claim#example), test/example-live.mjs passes, VOICEOVER 340 words, README captions say what is live.
