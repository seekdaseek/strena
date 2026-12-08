# strena demo video: shot list (record Dec 12 or 13, so the weekend card is real)

Target 2:40, hard limit 3:00. Voiceover: docs/VOICEOVER.md, timed to these shots. Screen only. Brave, window 1440 wide, zoom 110%, every other tab closed. Never show .env, a terminal with keys, or the VPS.

## Honesty rule for this video
No real-money mainnet gift exists unless funding appears before the recording (then scripts/mainnet-gift.mjs makes it, and the video may show it; update the voiceover). Without it the video shows the page, the receiver card on live prices, and the fork proof, and says so on screen and aloud. Never show a link or a transaction as a real gift when it is not.

## Before recording
1. https://strena.ochinimus.app/api/health: ok true, cgKey true, closeDb true, trace false. `node ops/deploy-check.mjs` passes.
2. Saturday Dec 12 or Sunday Dec 13: the market is shut, which is the shot that matters (Friday's close, "market is closed"). Read the numbers off the screen at recording time; use none from this file.
3. A claim link to open: make one at the giver page with a wallet that holds a little SOL (only if funded; otherwise open the receiver card with the test link from the browser test, labelled as a test fixture) and have it ready in a private window.
4. If a non-crypto friend agrees on camera, they open the link on a fresh phone browser. Their permission first. If nobody, open it yourself in a private window and say so.

## Shots
0:00 to 0:15 The idea. Home page, headline visible 3 seconds. Slow scroll to the three stocks and the $5 minimum.
0:15 to 0:50 The giver. Pick Apple, $5. Show the quote: shares received, value, price difference against CoinGecko, the refundable deposit, the fee budget, the eligibility line. Do not press pay unless funded.
0:50 to 1:35 The receiver. Private window, the link. The card: "worth $X", shares in plain words, the last close with its date and source, "market is closed" on the weekend, the 30-day chart, "Data provided by CoinGecko". Show the eligibility tick locking the buttons. Point out the address bar fragment (the key) and say it never reaches the server.
1:35 to 2:00 Three choices. Keep (the link becomes the receiver's own, with the save-this-link warning), Send to my wallet, Turn into dollars. Say each in one line; do not execute without funds.
2:00 to 2:30 The proof. Open docs/proof/fork-lifecycle.txt: the header (what it proves and does not), then scroll the PASS list, 19 of 19, and one transaction with balances before and after.
2:30 to 2:40 Close. The not-done list on screen: real mainnet gift, wallet signing on device. Repo and the live link.
