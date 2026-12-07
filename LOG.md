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
