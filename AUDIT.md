# AUDIT strena, recheck Dec 8 2026 (evening, UTC+2)

Method: fresh clone of origin/main at 7e0b182 (npm ci, npm test, npm run build), every live endpoint fetched, hostile inputs sent at https://strena.ochinimus.app, repo and full git history (11 commits) searched. Scratch commands and outputs were kept out of the repo except test/hostile-live.mjs.

## Earlier findings
- F1 close sanity hid real Monday moves: PASS (fixed in 3f5f6cf). The close is compared with the onchain price at the close time (server/server.js uses the tick's `onchain` value). test/server.test.js asserts the NVDAx Dec 4-7 case shows (138.63 vs ~130 now), that the old rule would have hidden it, and that a corrupt close is still hidden. Live today: /api/value/NVDAx returns the Dec 8 close 129.89 with its date and label, AAPLx 354.085, SPYx 724.57.
- F2 STRENA_TRACE on: PASS. /opt/strena/.env has no STRENA_TRACE line (0 matches); /api/health returns `"trace":false`; ops/deploy-check.mjs asserts it ("request tracing (STRENA_TRACE) is OFF in production") and passed against the live site.

## New findings this pass
- N1 FAIL, fixed: POST /rpc with a body that was not JSON, or `null`, returned 500 "upstream error". Now 400 (not JSON) and 403 (null, non-object entries). Test added.
- N2 FAIL, fixed: POST /jup/swap-instructions forwarded any body to Jupiter, so strena was an open proxy for any mint and any extra field. Now it accepts only quoteResponse with pinned-mint input and output, plus userPublicKey and destinationTokenAccount as base58, and forwards only those fields. A real SOL to AAPLx instruction set still comes back 200 from the live site after the change. Test added.
- N3 FAIL, fixed: a claim link with a 60 or 90 character base58 key that is not a keypair showed the raw library text "bad secret key size". It now says "This link is incomplete or damaged."
- N4 FAIL, fixed: test/browser.mjs hard-coded Friday Dec 4 and a $345.71 close, so it failed on any later day. It now checks the shape of the line.
- N5 FAIL, fixed: attribution read "Data by CoinGecko" without a link. Now "Data provided by CoinGecko" linked to https://www.coingecko.com on the claim card, the quote, every page footer, the about page, and `attribution` plus `attributionUrl` in /api/value and /api/quote-ctx. 0 hits of the old string in the repo (outside this file) and in /opt/strena.
- N6 FAIL, fixed: the listing asks for `.env.example`; the file was env.example.txt. Renamed with git mv, references fixed.

## Hostile inputs against the live site (all handled, no 500 left)
- Symbols: unknown, 5000 characters, quote-and-OR, `..%2f`: 400 or 404.
- Static paths: `../`, `%2e%2e`, `/app/../../server/server.js`, `..%5c`, null byte, `/.env`, `//etc/passwd`: 400 (nginx/Cloudflare) or 404. No file outside public/ is served.
- /jup/quote: amount -5, 1.5, 30 digits, `&x=1` injected into a mint, bad mint, duplicate params: 400. 18 digits: 200 (Jupiter answers; accepted, bounded).
- /rpc: not JSON 400; requestAirdrop 403; batch of 6 403; null and `[1,2]` 403; 2 MB body 413.
- /jup/swap-instructions: junk 400, foreign mint 400, 2 MB body 413.
- Verbs and hosts: TRACE 405, POST on /api/health 200 (harmless), Host header other than the site 403.
- Claim links (test/hostile-live.mjs, headless Chrome, 12 cases): key too short, not a keypair, 90 characters, 1 MB key, giver not an address, a script tag as stock, foreign mint, junk kind, duplicate params, query string instead of fragment, a look-alike path, valid shape with an empty key. All end on a plain-words error page, no page error, no script ran.
- Wrong-domain gift links: the gift key is derived from a signed message bound to strena.ochinimus.app with a host check (tests in test/core.test.js and test/server.test.js, 30 pass). A link on another domain is a different site holding its own page; it cannot read the fragment of ours. Not re-run on a device here.

## Tests
- Fresh clone: npm ci, npm test 30 pass 0 fail, npm run build ok. npm run test:browser 32 pass (with a key and a copy of the close DB). ops/deploy-check.mjs passes against the live site.

## PASS (unchanged)
- Server binds 127.0.0.1 only. RPC is a method allowlist, batches of at most 5. CSP strict (self, plus the localhost wallet connection). Gift key derivation domain-bound.
- All 11 commits authored seekdaseek with the noreply address. No third-party wallet address, no legal or first name, no key, no .env in the tree or in history (see README "Not proven yet" and the report).

## PENDING
- Real mainnet gift: NOT DONE, unfunded, stated plainly in the README. The fork run (26 of 26) is not a mainnet gift.
- Weekend card capture Dec 12-13. Phantom, Solflare, Backpack signMessage determinism. A real transaction signed on a device.
- Repo is private until Dec 15; open it logged out after making it public. Video not recorded yet.
- Attribution wording: the guide also lists "On-chain data provided by GeckoTerminal" for onchain endpoints. We use the wording asked for ("Data provided by CoinGecko", linked); add the GeckoTerminal line if wanted.
