// Real mainnet gift test with a disposable giver keypair. DRY RUN by default: quotes, builds and sizes every transaction,
// simulates only when the giver is funded. Spends real money ONLY with --execute.
//   node scripts/mainnet-gift.mjs --init                 create ~/.config/strena-test/giver.json (mode 600), print the public address to fund
//   node scripts/mainnet-gift.mjs                        dry run
//   node scripts/mainnet-gift.mjs --execute              fund + claim + refund for real (4 gifts of $5 by default)
//   options: --usd 5  --only send,keep,keepswap,swap,refund  --rpc <url>  --jup-extra '&dexes=Whirlpool'  --proof <file>  --label '<text>'
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import crypto from 'node:crypto';
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';
import { STOCKS, USDC_MINT, WSOL_MINT, MIN_GIFT_USD, MAX_LOSS_PCT, REFUND_DAYS, valueUsd, shares, fmtShares, buildFragment } from '../lib/core.js';
import { refundDecision, GIFT_KEY_MESSAGE, deriveMaster, deriveClaimKeypair, ataOf, buildFundTx, buildSendTx, buildSendUsdcTx, rentRecipient, buildKeepTx, buildSweepTx, buildSwapTx, buildRefundTx, jupLookupTables, holdings, sendAndConfirm, tokenAmountOf } from '../lib/tx.js';

const A = process.argv.slice(2), has = (f) => A.includes(f), opt = (f, d) => (A.includes(f) ? A[A.indexOf(f) + 1] : d);
const FILE = process.env.GIVER_KEYPAIR || path.join(os.homedir(), '.config', 'strena-test', 'giver.json');
const EXEC = has('--execute');
const USD = Number(opt('--usd', MIN_GIFT_USD)); if (USD < MIN_GIFT_USD) throw new Error('below the $5 gift minimum');
const ONLY = new Set(opt('--only', 'send,keep,keepswap,swap,refund').split(','));
const FORK = has('--fork'); // local fork only: its rent is the validator default (higher than mainnet), top-ups come from the fork airdrop
const EXTRA = opt('--jup-extra', ''), PROOF = opt('--proof', null);
const BASE = process.env.STRENA_BASE || 'https://strena.ochinimus.app';
const conn = new Connection(opt('--rpc', process.env.RPC || 'https://api.mainnet-beta.solana.com'), 'confirmed');
const JUP = 'https://lite-api.jup.ag/swap/v1';
const log = (...x) => console.log(...x);
const proofLines = [];
const P = (...x) => { const l = x.join(' '); proofLines.push(l); log(l); };
const NAMES = {}; // pubkey -> label
const MINTS = [...Object.entries(STOCKS).map(([k, v]) => [k, v.mint]), ['USDC', USDC_MINT]];
async function snap(keys) {
  const out = {};
  for (const k of keys) {
    const pk = new PublicKey(k);
    const infos = await conn.getMultipleAccountsInfo([pk, ...MINTS.map(([, m]) => ataOf(m, pk))]);
    out[k] = { sol: (infos[0]?.lamports ?? 0) / 1e9, tok: Object.fromEntries(MINTS.map(([n], i) => [n, infos[i + 1] ? Number(tokenAmountOf(infos[i + 1])) : null]).filter(([, v]) => v !== null)) };
  }
  return out;
}
const fmtSnap = (sn) => Object.entries(sn).map(([k, v]) => `      ${(NAMES[k] || k.slice(0, 6)).padEnd(10)} SOL ${v.sol.toFixed(6)}  tokens(raw) ${JSON.stringify(v.tok)}`).join('\n');
// send one transaction and record signature + balances before and after
async function sendP(label, b, kps, watch) {
  b.tx.sign(kps);
  const before = await snap(watch);
  const sig = EXEC ? await sendAndConfirm(conn, b.tx, b.lastValidBlockHeight) : null;
  const after = EXEC ? await snap(watch) : null;
  if (EXEC) { P(`  TX ${label}\n    signature ${sig}\n    before:\n${fmtSnap(before)}\n    after:\n${fmtSnap(after)}`); }
  return sig;
}
const retry = async (f, n = 5) => { for (let i = 0; ; i++) { try { return await f(); } catch (e) { if (i >= n) throw e; await new Promise((r) => setTimeout(r, 2000 * (i + 1))); } } };

if (has('--init')) {
  if (fs.existsSync(FILE)) { log('exists already:', FILE); } else { fs.mkdirSync(path.dirname(FILE), { recursive: true, mode: 0o700 }); fs.writeFileSync(FILE, JSON.stringify([...Keypair.generate().secretKey]), { mode: 0o600 }); }
  log('test giver address (fund this from natX, then run the dry run):', Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(FILE)))).publicKey.toBase58());
  process.exit(0);
}
if (!fs.existsSync(FILE)) { console.error('no giver keypair; run with --init'); process.exit(2); }
const giver = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(FILE))));
const bal = await retry(() => conn.getBalance(giver.publicKey));
log(`mode: ${EXEC ? 'EXECUTE (real money)' : 'DRY RUN'}  giver ${giver.publicKey.toBase58()}  balance ${(bal / 1e9).toFixed(4)} SOL`);

// the same key derivation the giver page uses (domain-bound message), signed locally with the test keypair
const msg = GIFT_KEY_MESSAGE(giver.publicKey.toBase58());
const master = await deriveMaster(crypto.sign(null, Buffer.from(msg), crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(giver.secretKey.slice(0, 32))]), format: 'der', type: 'pkcs8' })), msg);
// first unused gift index
let index = 0; for (; index < 50; index++) { const k = await deriveClaimKeypair(master, index); const i = await retry(() => conn.getAccountInfo(k.publicKey)); if (!i) break; }

const ctx = await (await fetch(BASE + '/api/quote-ctx')).json(); const solUsd = ctx.solUsd;
const plan = [['send', 'AAPLx'], ['keep', 'NVDAx'], ['keepswap', 'SPYx'], ['swap', 'SPYx'], ['refund', 'AAPLx']].filter(([k]) => ONLY.has(k));
log(`plan: ${plan.map(([k, s]) => `${k}:${s}`).join(', ')}  each $${USD} paid in SOL (SOL $${solUsd})`);
const need = plan.length * ((USD / solUsd) * 1e9 + 4_600_000 + 2_100_000 + 50_000);
log(`estimated SOL needed ${(need / 1e9).toFixed(3)}, have ${(bal / 1e9).toFixed(3)} ${bal >= need ? '(enough)' : '(NOT ENOUGH: dry run will not simulate)'}`);

async function fund(sym, i) {
  const st = STOCKS[sym], claim = await deriveClaimKeypair(master, i);
  NAMES[claim.publicKey.toBase58()] = `gift#${i}`;
  const amount = Math.round((USD / solUsd) * 1e9);
  let q, swapIx, built; // a route can make the transaction exceed 1232 bytes (e.g. an address lookup table missing); ask for another route
  for (let attempt = 1; ; attempt++) {
    q = await (await fetch(`${JUP}/quote?inputMint=${WSOL_MINT}&outputMint=${st.mint}&amount=${amount}&slippageBps=100${EXTRA}`)).json();
    const price0 = ctx.perRaw[st.mint], loss0 = (1 - valueUsd(BigInt(q.outAmount), price0) / USD) * 100;
    P(`  [${sym}] Jupiter quote ${q.outAmount} raw (route ${(q.routePlan || []).map((r) => r.swapInfo.label).join('>')}), price difference vs CoinGecko ${loss0.toFixed(2)}%`);
    if (loss0 > MAX_LOSS_PCT) throw new Error('loss above cap, refusing');
    swapIx = await (await fetch(`${JUP}/swap-instructions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: q, userPublicKey: giver.publicKey.toBase58(), destinationTokenAccount: ataOf(st.mint, claim.publicKey).toBase58(), wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }) })).json();
    if (swapIx.error) throw new Error('swap-instructions: ' + swapIx.error);
    built = await buildFundTx(conn, { giver: giver.publicKey, sym, claim: claim.publicKey, swapIx, lookups: await jupLookupTables(conn, swapIx.addressLookupTableAddresses) });
    const size = built.tx.serialize().length;
    if (size <= 1232) break;
    P(`  [${sym}] route gave a ${size}-byte transaction (limit 1232), asking Jupiter for another route (attempt ${attempt})`);
    if (attempt >= 6) throw new Error('no route small enough');
    await new Promise((r) => setTimeout(r, 800));
  }
  const price = ctx.perRaw[st.mint], loss = (1 - valueUsd(BigInt(q.outAmount), price) / USD) * 100;
  log(`  [${sym}] fund tx ${built.tx.serialize().length} bytes (signed below), gift key #${i}`);
  if (!EXEC) { built.tx.sign([giver]); if (bal >= need) { const sm = await conn.simulateTransaction(built.tx, { sigVerify: false, commitment: 'confirmed' }); log(`  [${sym}] simulation err=${JSON.stringify(sm.value.err)}`); } return { claim, st, sym, quote: q }; }
  await sendP(`fund ${sym}: giver pays ${USD} USD of SOL, Jupiter swaps into the gift account, gift account gets its SOL budget`, built, [giver], [giver.publicKey.toBase58(), claim.publicKey.toBase58()]);
  return { claim, st, sym, quote: q };
}
const rawOf = async (owner, mint) => tokenAmountOf(await conn.getAccountInfo(ataOf(mint, owner)));
const GK = giver.publicKey.toBase58(); NAMES[GK] = 'giver';
const expectFail = async (label, buildFn) => { // a transaction that MUST be rejected; record the chain's answer
  try { const b = await buildFn(); b.tx.sign(b.signers); const sig = await sendAndConfirm(conn, b.tx, b.lastValidBlockHeight); P(`  REFUSAL CHECK ${label}: UNEXPECTEDLY SUCCEEDED ${sig}`); return false; }
  catch (e) { P(`  REFUSAL CHECK ${label}: rejected as required -> ${String(e.message).split('\n')[0].slice(0, 160)}`); return true; }
};

let i = index; const results = [];
const T0 = new Date().toISOString();
P(`# strena gift lifecycle, ${T0}`); P(`# rpc ${conn.rpcEndpoint}  ${opt('--label', '')}`); P(`# giver ${GK}  jupiter extra "${EXTRA}"  usd/gift ${USD}  SOL $${solUsd}`);
for (const [kind, sym] of plan) {
  P(`\n== ${kind.toUpperCase()} (${sym})`);
  const g = await fund(sym, i++);
  if (!EXEC) { log('  dry run: claim steps not built (they need the funded account)'); continue; }
  const CK = g.claim.publicKey.toBase58();
  const raw = await retry(() => rawOf(g.claim.publicKey, g.st.mint));
  const card = await (await fetch(`${BASE}/api/value/${sym}`)).json();
  P(`  gift holds ${raw} raw = ${fmtShares(shares(raw, card.multiplier))} shares at multiplier ${card.multiplier}, worth $${valueUsd(raw, card.pricePerRaw).toFixed(2)} (CoinGecko, live)`);
  results.push([`${kind}: gift account holds the swapped ${sym}`, raw > 0n]);
  if (kind === 'send') {
    const dest = Keypair.generate().publicKey; NAMES[dest.toBase58()] = 'receiver';
    await sendP('claim: Send to a fresh receiver (gift key pays, destination account created, gift account closed, deposit to giver)', await buildSendTx(conn, { claim: g.claim.publicKey, sym, rawAmount: raw, dest, rentTo: giver.publicKey }), [g.claim], [GK, CK, dest.toBase58()]);
    const lam = await conn.getBalance(g.claim.publicKey); const sw = await buildSweepTx(conn, { from: g.claim.publicKey, to: giver.publicKey, lamports: lam });
    if (sw) await sendP('claim: sweep the rest of the gift key SOL to the giver', sw, [g.claim], [GK, CK]);
    results.push(['send: fresh receiver holds every raw unit', (await rawOf(dest, g.st.mint)) === raw], ['send: gift account closed', (await conn.getAccountInfo(ataOf(g.st.mint, g.claim.publicKey))) === null], ['send: gift key SOL is exactly 0', (await conn.getBalance(g.claim.publicKey)) === 0]);
    const d = refundDecision({ raw: await rawOf(g.claim.publicKey, g.st.mint), ageDays: 99, refundDays: REFUND_DAYS });
    P(`  refund decision after claim: ${d.ok ? 'ALLOWED' : 'REFUSED'} (${d.why || ''})`);
    results.push(['refund after claim: refused by the app rule', !d.ok]);
    results.push(['refund after claim: a forced refund transaction is rejected by the chain', await expectFail('forced refund of the claimed gift', async () => { const b = await buildRefundTx(conn, { giver: giver.publicKey, claim: g.claim.publicKey, sym, rawAmount: raw, claimLamports: 0 }); b.signers = [giver, g.claim]; return b; })]);
  }
  if (kind === 'keep' || kind === 'keepswap') {
    const k2 = Keypair.generate(); NAMES[k2.publicKey.toBase58()] = 'kept-key';
    await sendP('claim: Keep (move into a brand-new key only the receiver holds; old account closed, its deposit and the SOL buffer go to the kept key)', await buildKeepTx(conn, { claim: g.claim.publicKey, sym, rawAmount: raw, newOwner: k2.publicKey, rentTo: g.claim.publicKey }), [g.claim], [GK, CK, k2.publicKey.toBase58()]);
    await sendP('claim: sweep the rest of the old key SOL into the kept key (its fee money)', await buildSweepTx(conn, { from: g.claim.publicKey, to: k2.publicKey, lamports: await conn.getBalance(g.claim.publicKey) }), [g.claim], [CK, k2.publicKey.toBase58()]);
    results.push(['keep: new key holds every raw unit', (await rawOf(k2.publicKey, g.st.mint)) === raw], ['keep: old gift key holds nothing', (await rawOf(g.claim.publicKey, g.st.mint)) === null]);
    results.push(['refund after keep: refused by the app rule', !refundDecision({ raw: await rawOf(g.claim.publicKey, g.st.mint), ageDays: 99, refundDays: REFUND_DAYS }).ok]);
    results.push(['refund after keep: a forced refund transaction is rejected by the chain', await expectFail('forced refund of the kept gift', async () => { const b = await buildRefundTx(conn, { giver: giver.publicKey, claim: g.claim.publicKey, sym, rawAmount: raw, claimLamports: 0 }); b.signers = [giver, g.claim]; return b; })]);
    P(`  kept key holds ${(await conn.getBalance(k2.publicKey)) / 1e9} SOL as fee buffer; NO outside SOL is added from here on`);
    if (kind === 'keep') {
    const dest2 = Keypair.generate().publicKey; NAMES[dest2.toBase58()] = 'onward';
    await sendP('kept key sends onward on its own (deposit returns to the key itself, as in the app)', await buildSendTx(conn, { claim: k2.publicKey, sym, rawAmount: raw, dest: dest2, rentTo: rentRecipient('w', giver.publicKey, k2.publicKey) }), [k2], [k2.publicKey.toBase58(), dest2.toBase58()]);
    const lam2 = await conn.getBalance(k2.publicKey); const sw2 = await buildSweepTx(conn, { from: k2.publicKey, to: dest2, lamports: lam2 }); if (sw2) await sendP('kept key sweeps its remaining SOL to the destination', sw2, [k2], [k2.publicKey.toBase58(), dest2.toBase58()]);
    results.push(['keep: the kept key can send onward by itself, no outside SOL', (await rawOf(dest2, g.st.mint)) === raw]);
    } else {
      const nk = Keypair.generate(); NAMES[nk.publicKey.toBase58()] = 'kept-usdc-key';
      const q = await (await fetch(`${JUP}/quote?inputMint=${g.st.mint}&outputMint=${USDC_MINT}&amount=${raw}&slippageBps=100${EXTRA}`)).json();
      P(`  kept key swap-to-USDC quote: ${Number(q.outAmount) / 1e6} USDC (route ${(q.routePlan || []).map((r) => r.swapInfo.label).join('>')})`);
      const swapIx = await (await fetch(`${JUP}/swap-instructions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: q, userPublicKey: k2.publicKey.toBase58(), destinationTokenAccount: ataOf(USDC_MINT, nk.publicKey).toBase58(), wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }) })).json();
      if (swapIx.error) throw new Error('swap-instructions: ' + swapIx.error);
      await sendP('kept key: Turn it into dollars with no outside SOL (swap into a new key USDC account)', await buildSwapTx(conn, { claim: k2.publicKey, sym, swapIx, lookups: await jupLookupTables(conn, swapIx.addressLookupTableAddresses), rentTo: nk.publicKey, newOwner: nk.publicKey }), [k2], [k2.publicKey.toBase58(), nk.publicKey.toBase58()]);
      const l1 = await conn.getBalance(k2.publicKey); const sw1 = await buildSweepTx(conn, { from: k2.publicKey, to: nk.publicKey, lamports: l1 }); if (sw1) await sendP('kept key: sweep the rest of its SOL into the new key', sw1, [k2], [k2.publicKey.toBase58(), nk.publicKey.toBase58()]);
      const usd = await rawOf(nk.publicKey, USDC_MINT); const dest3 = Keypair.generate().publicKey; NAMES[dest3.toBase58()] = 'usdc-out';
      await sendP('new key sends the dollars out on its own (still no outside SOL)', await buildSendUsdcTx(conn, { owner: nk.publicKey, dest: dest3, rawAmount: usd, rentTo: nk.publicKey }), [nk], [nk.publicKey.toBase58(), dest3.toBase58()]);
      results.push(['keepswap: kept gift turned into USDC with no outside SOL', usd > 0n && Math.abs(Number(usd) / Number(q.outAmount) - 1) < 0.01], ['keepswap: USDC sent out with no outside SOL', (await rawOf(dest3, USDC_MINT)) === usd]);
    }
  }
  if (kind === 'swap') {
    const k2 = Keypair.generate(); NAMES[k2.publicKey.toBase58()] = 'usdc-key';
    const q = await (await fetch(`${JUP}/quote?inputMint=${g.st.mint}&outputMint=${USDC_MINT}&amount=${raw}&slippageBps=100${EXTRA}`)).json();
    P(`  swap-to-USDC quote: ${Number(q.outAmount) / 1e6} USDC for ${raw} raw ${sym} (route ${(q.routePlan || []).map((r) => r.swapInfo.label).join('>')})`);
    const swapIx = await (await fetch(`${JUP}/swap-instructions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: q, userPublicKey: g.claim.publicKey.toBase58(), destinationTokenAccount: ataOf(USDC_MINT, k2.publicKey).toBase58(), wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }) })).json();
    if (swapIx.error) throw new Error('swap-instructions: ' + swapIx.error);
    await sendP('claim: Turn it into dollars (gift key swaps all of it via Jupiter into a new key\'s USDC account, stock account closed)', await buildSwapTx(conn, { claim: g.claim.publicKey, sym, swapIx, lookups: await jupLookupTables(conn, swapIx.addressLookupTableAddresses), rentTo: giver.publicKey, newOwner: k2.publicKey }), [g.claim], [GK, CK, k2.publicKey.toBase58()]);
    const lam = await conn.getBalance(g.claim.publicKey); const sw = await buildSweepTx(conn, { from: g.claim.publicKey, to: k2.publicKey, lamports: lam }); if (sw) await sendP('claim: sweep the rest of the gift key SOL into the new key', sw, [g.claim], [CK, k2.publicKey.toBase58()]);
    const usdc = await rawOf(k2.publicKey, USDC_MINT);
    results.push([`swap: new key holds ${Number(usdc) / 1e6} USDC (quote ${Number(q.outAmount) / 1e6})`, usdc > 0n && Math.abs(Number(usdc) / Number(q.outAmount) - 1) < 0.01], ['swap: stock account closed', (await rawOf(g.claim.publicKey, g.st.mint)) === null]);
  }
  if (kind === 'refund') {
    const before = await rawOf(giver.publicKey, g.st.mint);
    await sendP('refund: giver pays the fee, gift key co-signs; stock, deposit and leftover SOL return to the giver', await buildRefundTx(conn, { giver: giver.publicKey, claim: g.claim.publicKey, sym, rawAmount: raw, claimLamports: await conn.getBalance(g.claim.publicKey) }), [g.claim, giver], [GK, CK]);
    results.push(['refund: giver holds the stock again', (await rawOf(giver.publicKey, g.st.mint)) === (before ?? 0n) + raw], ['refund: gift account closed and SOL emptied', (await rawOf(g.claim.publicKey, g.st.mint)) === null && (await conn.getBalance(g.claim.publicKey)) === 0]);
    const d = refundDecision({ raw: await rawOf(g.claim.publicKey, g.st.mint), ageDays: 99, refundDays: REFUND_DAYS });
    results.push(['second refund: refused', !d.ok]);
  }
}
if (EXEC) {
  P('\n# results');
  for (const [n, ok] of results) P(ok ? '  PASS' : '  FAIL', n);
  P(`# ${results.filter(([, ok]) => ok).length}/${results.length} passed. giver SOL left ${((await conn.getBalance(giver.publicKey)) / 1e9).toFixed(4)}`);
  if (PROOF) { fs.mkdirSync(path.dirname(PROOF), { recursive: true }); fs.writeFileSync(PROOF, proofLines.join('\n') + '\n'); log('proof written to', PROOF); }
  process.exit(results.every(([, ok]) => ok) ? 0 : 1);
}
log('\ndry run done, nothing spent. Re-run with --execute to spend for real.');
