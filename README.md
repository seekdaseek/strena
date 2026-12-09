# strena

Give a friend $5 to $50 of Apple, Nvidia or an S&P 500 fund as a link. Your friend opens it in any browser, sees what it is worth checked against the real stock, and keeps it, moves it, or turns it into dollars. They need no app and no crypto knowledge to open it. Unclaimed gifts can be returned to the giver.

Built for the CoinGecko x Superteam Long Tail hackathon, Consumer Apps track. The gift is an xStock (a Solana token that tracks a US stock, issued by Backed).

> **Who may hold xStocks.** Not available to people in the United States, the United Kingdom, Canada or Australia, or in sanctioned places, and not to US persons. The issuer (Backed) can pause, freeze or take back tokens in any account, so a gift can be stopped by the issuer. Issuer terms apply. This is a gift of a digital token that tracks a stock, not the share, and not financial advice. Both the giver (before paying) and the receiver (before opening) must confirm this.

## Example gift (try it without money)
No real-money gift exists yet (see "Not proven yet"), so the live site has an **Example gift** button on the home page, which opens `/claim#example`. It shows a fixed gift (0.014 of an Apple share, taken from the fork lifecycle run) at today's live price, under a banner on every view: "Example gift, not real money". Keep it, Move it and Turn it into dollars build the same transactions as a real claim (the live Jupiter quote included), check them locally, and stop with "Example: nothing sent". No wallet is listed or connected, and the example connection refuses every send, simulate and airdrop call. The example account does not exist on mainnet, so the transactions are checked locally, not simulated on chain.

## Screenshots
None of these shows a real-money gift: none exists. What is live and what is not is stated under each.

![Claim card](docs/screenshots/claim-card-live.png)
*Claim card. The page, the CoinGecko value, the close and the chart are live from https://strena.ochinimus.app; the gift itself is mocked at /rpc. Not a mainnet gift.*

![Giver page](docs/screenshots/giver-quote.png)
*Giver page and price check. A local test server with a mocked chain and a test wallet; the CoinGecko price and the Jupiter quote are live. Not live mainnet, nothing was paid.*

![Claim page after Keep](docs/screenshots/claim-kept.png)
*Claim page after Keep. A local test server with a fully mocked chain. Not live mainnet.*

![Example gift](docs/screenshots/example-card.png)
*Example gift mode on a local test server: a fixed example under the banner "Example gift, not real money", with live CoinGecko data. Not a mainnet gift.*

## Built during the hackathon
The whole project is new. The first commit is dated 7 December 2026, after the 1 December start; nothing was carried over except the pattern of a server-side CoinGecko client.

## How it works
1. Giver connects a Solana wallet (Wallet Standard: Phantom, Solflare, Backpack; Seed Vault through Mobile Wallet Adapter on Android), picks a stock and $5 to $50, pays in SOL or USDC.
2. One transaction: Jupiter swaps the payment into the xStock, delivered straight into a fresh gift account, plus a small SOL budget so the receiver needs no SOL.
3. The gift key lives only in the link, after the `#`. Browsers never send the fragment, so the server never sees or stores it (tested, below).
4. Receiver sees "0.082 of an Apple share, worth $28.68, Apple closed at $345.71 on Nasdaq on Friday". They tick the eligibility box, then: **Keep it** (moves to a brand new key only they hold, so the giver can no longer reach it), **Move it to my own account**, or **Turn it into dollars**.
5. The giver's page rebuilds every gift key from one wallet signature (`signMessage`, deterministic), lists unclaimed gifts, and returns one after 14 days. Nothing is custodial and nothing is stored on the server.

## How CoinGecko API is used (server only, the key never reaches the browser)
- `/onchain/simple/networks/solana/token_price/{mints}`: the token price behind every value shown and the price check the giver sees before paying (quote vs CoinGecko price; refused above 2%).
- `/rwas/{id}/market_chart` (apple, nvidia, spdr-s-p-500-etf-trust): 30-day tokenized price chart on the claim card.
- `/simple/price` (SOL): converts SOL payments and costs to dollars.
- CoinGecko RWA does not carry the underlying stock's last close. The close comes from Alpaca prices logged by our own pegwatch collector (see below) and is labelled "Nasdaq close via Alpaca", never CoinGecko.
- "Data provided by CoinGecko", linked to https://www.coingecko.com, appears on the claim card, the quote, every page footer and in the `attribution` field of the API answers.

## How Solana is used
- Token-2022 xStock mints, pinned in `lib/core.js` (same-symbol impostor mints are rejected everywhere).
- Scaled UI amount: shown shares = raw / 1e8 x the mint's live multiplier, read from the mint on chain (today AAPLx 1.0038, NVDAx 1.0028, SPYx 1.0075). The CoinGecko/Jupiter price is per raw token, so value = raw x price.
- Jupiter swap straight into the gift account; Wallet Standard connect, `signMessage` and `signTransaction`; Mobile Wallet Adapter for Android/Seed Vault.
- Closing emptied token accounts returns the rent deposit; leftover SOL is swept; refunds are one transaction signed by the giver and the re-derived gift key.

## The underlying close
Rule (`server/close.js`): the first pegwatch tick at or after 16:00 ET (within 10 minutes) on a trading day whose previous tick is tagged `open`, source `alpaca`. It is read only from a `.backup` copy of the pegwatch database refreshed every 15 minutes (`ops/refresh-close.sh`); the server never opens the live DB. The close is shown only if it agrees within 3% with CoinGecko price / multiplier, otherwise the card says "Close unavailable". Early-close days return nothing. On Dec 4 it gave AAPL 345.71; Yahoo's regular-market price at the same second was 345.87 (0.05% apart).

## Run it
```
npm install
npm run build                     # bundles web/ into public/app
export COINGECKO_API_KEY=...      # your own key; see .env.example
export CLOSE_DB=/path/to/pegwatch.backup.db   # optional; without it the card says "Close unavailable"
npm start                         # http://127.0.0.1:3050 (set PORT to change)
npm test                          # 34 unit and server tests, no network needed
COINGECKO_API_KEY=... CLOSE_DB=... npm run test:browser   # 40 headless-Chrome checks (needs Google Chrome)
```
## Deploy (what runs at https://strena.ochinimus.app)
- The server needs no npm packages (Node 22+ built-ins only; `node:sqlite` for the close). Ship `server/`, `lib/core.js`, `public/` (built with `npm run build`, never `build:dev`), `ops/`, a `package.json` with `"type":"module"`.
- `/opt/strena/.env`: see `.env.example` (PORT 3049, key, `CLOSE_DB`, `RPC_URL` public). PM2 `strena` runs `server/main.js` with `--env-file`; PM2 `strena-tunnel` runs a dedicated cloudflared tunnel (`strena.yml`) to `127.0.0.1:3049`. Env changes: `pm2 delete` + `pm2 start` + `pm2 save`, never restart. Run the entry through `main.js`: under PM2 an "am I the main module" check never fires.
- cron `*/15 * * * * /opt/strena/ops/refresh-close.sh` writes the pegwatch `.backup` copy the server reads.
- Health: `node ops/deploy-check.mjs [url]` checks `/api/health`, three CoinGecko-backed value routes, the Jupiter proxy, the RPC allowlist, headers and that the bundle is the production one. It exits 1 and prints FAIL lines on any problem.
- Fork proof (no money): `node scripts/fork-prep.mjs <dir>/fork-accounts.json` then `scripts/fork-run.sh <dir> <dir>/proof.txt` (needs solana-test-validator, network for the snapshot and Jupiter quotes).
- Real-money test (not done): `node scripts/mainnet-gift.mjs --init`, fund the printed address, dry run, then `--execute` (4 gifts of $5: send, keep, swap, refund). Default is a dry run.

## Tests
- `npm test`: multiplier display against today's values, amounts at 6 and 8 decimals, impostor rejection, close sanity band at 3%, market clock (weekend shows Friday), fragment parsing, transaction shapes (fee payer, account closing, rent to giver), refund refused after claim or while young, RPC and Jupiter proxy allowlists, rate limit, close reader.
- `npm run test:browser`: damaged, impostor and used links; value card; eligibility gating; Keep flow; **the link never leaves the fragment**: the server logs every raw request line, referer and header and the test asserts neither the old nor the new key appears (a positive control deliberately leaks a key and proves the check catches it); no third-party requests; nothing in local storage; minimum $5; quote, price difference and eligibility shown before paying.
- `node test/localnet.mjs`: fresh-keypair transfer on a local validator with a Token-2022 mint carrying the xStock extensions (permanent delegate, freeze authority, pausable, default state initialized, scaled UI amount 1.0038): receive, hold, Send, Keep, refund, refund-after-claim refused, 12 checks.
- `node test/simulate-fund.mjs`: the real fund transaction simulated on mainnet (nothing signed) with a stand-in account: swap delivers the quoted amount into a fresh key's account, 3 of 3.

## Security notes
- **Gift key derivation is domain-bound.** The giver signs one SIWS-style message: `strena.ochinimus.app wants you to sign this message ... Purpose: derive gift keys, never sign this anywhere else ... Version: 1`. The master key is `sha256("strena-master" + message + signature)`, so the same signature under another domain or version derives different keys (tested). The giver page refuses to request the signature unless `location.host` is exactly `strena.ochinimus.app` (the production bundle has no dev hosts; `npm run build:dev` is for tests only and must not be deployed).
- **Phishing risk, stated plainly.** That signature is the master secret for every gift link you have sent. A look-alike site that gets you to sign the same message text (with the real domain in it) and keeps the signature can rebuild your gift keys and take unclaimed gifts. Check the address bar says `strena.ochinimus.app`, and never sign this message anywhere else. A signed gift link is bearer money: whoever holds the link owns the gift.
- The link key lives only in the URL fragment; the server, its logs and referrers never see it (tested with a positive control). A browser extension or a shared screen can still read it.
- The issuer (Backed) holds pause, freeze and permanent-delegate powers over every xStock.

## Not proven yet
- **The real mainnet gift is NOT DONE.** No real gift has been funded, claimed, kept, swapped or refunded with real money: the test giver is unfunded and no funding is available. `scripts/mainnet-gift.mjs` stays ready (dry run by default, `--execute` spends) in case funding appears before Dec 15.
- What was run instead: the full lifecycle on a mainnet fork, 26 of 26 checks, every transaction with balances before and after in [docs/proof/fork-lifecycle.txt](docs/proof/fork-lifecycle.txt) (fund by swap, claim, Keep, Send, Turn into USDC, Refund, refund after claim and after Keep refused). The proof file states what a fork does and does not prove: it is real instruction logic against real cloned mint and route state, not real wallets, live liquidity, issuer pauses or a real person claiming.
- Close sanity (fixed): the close is compared with the onchain price at the close time, so a real Monday move (NVDAx on Dec 7) is shown.
- Wallet determinism: proven on Seed Vault (natX on a Seeker, Brave, 6 signings across reconnects, a page reload and a browser restart, all identical; [docs/proof/seeker-signmessage.txt](docs/proof/seeker-signmessage.txt)). Still untested: Phantom, Solflare, Backpack, and a real transaction signed on the device. The Android connect path also exposed and fixed a CSP bug that blocked the wallet connection.
- The 14-day return rule is enforced by this site, not on chain: the giver's wallet can always rebuild the key. A modified client could return earlier. After Keep, Send or Swap the gift key no longer holds anything.
- Weekend behaviour on the claim card is tested by unit tests of the clock and by the closed-market text on a Monday premarket, not yet captured on a real weekend.
- xStocks can be paused or frozen by the issuer; a gift would then be stuck until the issuer lifts it.
- Underlying close is Alpaca's last print at 16:00 ET, not the official exchange closing auction (0.05% apart on one day checked).

## Layout
`lib/` pure logic and transaction builders (shared by browser, server, tests) · `server/` CoinGecko proxy, RPC and Jupiter allowlists, close reader · `web/` giver and claim pages · `public/` static files · `gates/` the Step 1 evidence scripts · `ops/` backup refresh · `test/`.
