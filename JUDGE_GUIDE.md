# Judge guide

Live: https://strena.ochinimus.app · Repo: seekdaseek/strena · Track: Consumer Apps (Long Tail, CoinGecko x Superteam)

**Status (Dec 7): deployed and health-checked. No real-money mainnet gift has been made (NOT DONE: no funding).** The strongest proof without money is the full lifecycle on a mainnet fork, 26 of 26 checks: [docs/proof/fork-lifecycle.txt](docs/proof/fork-lifecycle.txt), with what it does and does not prove written at the top. Nothing here is claimed that has not been run.

**Please send a real $5 gift yourself** (step 2 below, from your own wallet to a friend or to a second wallet of yours) and open the link: that is the one test we could not run with real money. You can return it to yourself after 14 days.

## 3-minute path
1. **See a gift as the receiver.** Press **Example gift** on the home page (a fixed example, banner "Example gift, not real money", nothing is sent), or open a real gift link: make one yourself in step 2 (no sample real-money link exists; see the fork proof). You land on a plain card: "0.082 of an Apple share, worth $28.68", the stock's last close with its date, whether the market is open, a 30-day chart, "Data provided by CoinGecko". No crypto words, no wallet needed to look. Tick the eligibility box to enable Keep, Move it, or Turn it into dollars.
2. **Send one yourself.** Open https://strena.ochinimus.app with a Solana wallet (Phantom, Solflare, Backpack; Seed Vault on Android). Pick Apple, Nvidia or the S&P 500 fund, $5 to $50, press "Check the price". You see what your friend gets, the price difference against CoinGecko, the deposit and fee budget, and who may receive it (not US, UK, Canada, Australia, sanctioned places). Tick, sign, copy the link, open it in a private window.
3. **Get it back.** "My gifts" rebuilds your gift keys from one wallet signature (domain-bound to strena.ochinimus.app) and can return an unclaimed gift after 14 days.

## Where each judging criterion lives
- **CoinGecko at work:** token price behind every value and the pre-payment price check (`/onchain/simple/networks/solana/token_price`), 30-day RWA chart (`/rwas/{id}/market_chart`), SOL price. Key is server-side only. Attribution on every screen that shows data. Code: `server/server.js`.
- **Solana:** Token-2022 xStocks with scaled UI amounts (shares = raw x live multiplier), Jupiter swap straight into the gift account in one transaction, Wallet Standard + Mobile Wallet Adapter, account closing and rent return, key derived from a wallet signature. Code: `lib/tx.js`, `lib/core.js`.
- **Runs from README:** `npm install && npm run build && npm start` with your own CoinGecko key; `npm test` needs no network.
- **Newcomer lens:** the receiver needs no app and no sign-up; the first screen has no crypto words (asserted in a browser test).
- **Honesty:** the README lists what is not proven. The underlying close is Alpaca's 16:00 ET print, labelled as such, hidden when it disagrees with CoinGecko by more than 3%.

## Verify the claims yourself
- `npm test` (34), `npm run test:browser` (40, needs Chrome and a CoinGecko key), `node test/localnet.mjs` (12, local validator), `node test/simulate-fund.mjs` (mainnet simulation, nothing sent), `node ops/deploy-check.mjs` (live site).
- "The link never leaves the fragment": `test/browser.mjs` logs every raw request line, referer and header the server receives and asserts the key is absent, with a positive control that deliberately leaks one.

## Compliance
xStocks are not available to US persons or residents of the UK, Canada or Australia, or sanctioned places; the issuer (Backed) can pause, freeze or take back tokens; issuer terms apply. Both sender and receiver confirm this before the gift moves. Not financial advice.
