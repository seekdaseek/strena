// Real mainnet gift test with a disposable giver keypair. DRY RUN by default: quotes, builds and sizes every transaction,
// simulates only when the giver is funded. Spends real money ONLY with --execute.
//   node scripts/mainnet-gift.mjs --init                 create ~/.config/strena-test/giver.json (mode 600), print the public address to fund
//   node scripts/mainnet-gift.mjs                        dry run
//   node scripts/mainnet-gift.mjs --execute              fund + claim + refund for real (4 gifts of $5 by default)
//   options: --usd 5  --only send,keep,swap,refund  --rpc <url>
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import crypto from 'node:crypto';
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';
import { STOCKS, USDC_MINT, WSOL_MINT, MIN_GIFT_USD, MAX_LOSS_PCT, valueUsd, shares, fmtShares, buildFragment } from '../lib/core.js';
import { GIFT_KEY_MESSAGE, deriveMaster, deriveClaimKeypair, ataOf, buildFundTx, buildSendTx, buildKeepTx, buildSweepTx, buildSwapTx, buildRefundTx, jupLookupTables, holdings, sendAndConfirm, tokenAmountOf } from '../lib/tx.js';

const A = process.argv.slice(2), has = (f) => A.includes(f), opt = (f, d) => (A.includes(f) ? A[A.indexOf(f) + 1] : d);
const FILE = process.env.GIVER_KEYPAIR || path.join(os.homedir(), '.config', 'strena-test', 'giver.json');
const EXEC = has('--execute');
const USD = Number(opt('--usd', MIN_GIFT_USD)); if (USD < MIN_GIFT_USD) throw new Error('below the $5 gift minimum');
const ONLY = new Set(opt('--only', 'send,keep,swap,refund').split(','));
const BASE = process.env.STRENA_BASE || 'https://strena.ochinimus.app';
const conn = new Connection(opt('--rpc', process.env.RPC || 'https://api.mainnet-beta.solana.com'), 'confirmed');
const JUP = 'https://lite-api.jup.ag/swap/v1';
const log = (...x) => console.log(...x);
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
const plan = [['send', 'AAPLx'], ['keep', 'NVDAx'], ['swap', 'SPYx'], ['refund', 'AAPLx']].filter(([k]) => ONLY.has(k));
log(`plan: ${plan.map(([k, s]) => `${k}:${s}`).join(', ')}  each $${USD} paid in SOL (SOL $${solUsd})`);
const need = plan.length * ((USD / solUsd) * 1e9 + 3_500_000 + 1_560_000 + 50_000);
log(`estimated SOL needed ${(need / 1e9).toFixed(3)}, have ${(bal / 1e9).toFixed(3)} ${bal >= need ? '(enough)' : '(NOT ENOUGH: dry run will not simulate)'}`);

async function fund(sym, i) {
  const st = STOCKS[sym], claim = await deriveClaimKeypair(master, i);
  const amount = Math.round((USD / solUsd) * 1e9);
  const q = await (await fetch(`${JUP}/quote?inputMint=${WSOL_MINT}&outputMint=${st.mint}&amount=${amount}&slippageBps=100`)).json();
  const price = ctx.perRaw[st.mint], loss = (1 - valueUsd(BigInt(q.outAmount), price) / USD) * 100;
  log(`  [${sym}] quote ${q.outAmount} raw, price difference vs CoinGecko ${loss.toFixed(2)}%`);
  if (loss > MAX_LOSS_PCT) throw new Error('loss above cap, refusing');
  const swapIx = await (await fetch(`${JUP}/swap-instructions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: q, userPublicKey: giver.publicKey.toBase58(), destinationTokenAccount: ataOf(st.mint, claim.publicKey).toBase58(), wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }) })).json();
  if (swapIx.error) throw new Error('swap-instructions: ' + swapIx.error);
  const built = await buildFundTx(conn, { giver: giver.publicKey, sym, claim: claim.publicKey, swapIx, lookups: await jupLookupTables(conn, swapIx.addressLookupTableAddresses) });
  built.tx.sign([giver]);
  log(`  [${sym}] fund tx ${built.tx.serialize().length} bytes, gift key #${i}`);
  if (!EXEC) { if (bal >= need) { const s = await conn.simulateTransaction(built.tx, { sigVerify: false, commitment: 'confirmed' }); log(`  [${sym}] simulation err=${JSON.stringify(s.value.err)}`); } return { claim, st, sym }; }
  const sig = await sendAndConfirm(conn, built.tx, built.lastValidBlockHeight); log(`  [${sym}] FUNDED https://solscan.io/tx/${sig}`);
  return { claim, st, sym };
}
const rawOf = async (owner, mint) => tokenAmountOf(await conn.getAccountInfo(ataOf(mint, owner)));
const send = async (b, kps) => { b.tx.sign(kps); return EXEC ? sendAndConfirm(conn, b.tx, b.lastValidBlockHeight) : null; };

let i = index; const results = [];
for (const [kind, sym] of plan) {
  log(`\n== ${kind.toUpperCase()} (${sym})`);
  const g = await fund(sym, i++);
  if (!EXEC) { log('  dry run: claim steps not built (they need the funded account)'); continue; }
  const raw = await retry(() => rawOf(g.claim.publicKey, g.st.mint));
  const card = await (await fetch(`${BASE}/api/value/${sym}`)).json();
  log(`  gift holds ${raw} raw = ${fmtShares(shares(raw, card.multiplier))} shares, worth $${valueUsd(raw, card.pricePerRaw).toFixed(2)}; link ${BASE}/claim${buildFragment({ key: '<hidden>', giver: giver.publicKey.toBase58(), sym })}`);
  if (kind === 'send') {
    const dest = Keypair.generate().publicKey;
    await send(await buildSendTx(conn, { claim: g.claim.publicKey, sym, rawAmount: raw, dest, rentTo: giver.publicKey }), [g.claim]);
    const lam = await conn.getBalance(g.claim.publicKey); const sw = await buildSweepTx(conn, { from: g.claim.publicKey, to: giver.publicKey, lamports: lam }); if (sw) await send(sw, [g.claim]);
    results.push(['send: fresh receiver holds it', (await rawOf(dest, g.st.mint)) === raw], ['send: gift account closed', (await conn.getAccountInfo(ataOf(g.st.mint, g.claim.publicKey))) === null]);
  }
  if (kind === 'keep') {
    const k2 = Keypair.generate();
    await send(await buildKeepTx(conn, { claim: g.claim.publicKey, sym, rawAmount: raw, newOwner: k2.publicKey, rentTo: giver.publicKey }), [g.claim]);
    await send(await buildSweepTx(conn, { from: g.claim.publicKey, to: k2.publicKey, lamports: await conn.getBalance(g.claim.publicKey) }), [g.claim]);
    results.push(['keep: new key holds it', (await rawOf(k2.publicKey, g.st.mint)) === raw], ['keep: old key empty', (await rawOf(g.claim.publicKey, g.st.mint)) === null]);
    fs.writeFileSync(path.join(path.dirname(FILE), 'kept-key.json'), JSON.stringify([...k2.secretKey]), { mode: 0o600 }); log('  kept key saved next to the giver key (mode 600) so the stock can be recovered');
  }
  if (kind === 'swap') {
    const k2 = Keypair.generate();
    const q = await (await fetch(`${JUP}/quote?inputMint=${g.st.mint}&outputMint=${USDC_MINT}&amount=${raw}&slippageBps=100`)).json();
    const swapIx = await (await fetch(`${JUP}/swap-instructions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: q, userPublicKey: g.claim.publicKey.toBase58(), destinationTokenAccount: ataOf(USDC_MINT, k2.publicKey).toBase58(), wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }) })).json();
    if (swapIx.error) throw new Error('swap-instructions: ' + swapIx.error);
    await send(await buildSwapTx(conn, { claim: g.claim.publicKey, sym, swapIx, lookups: await jupLookupTables(conn, swapIx.addressLookupTableAddresses), rentTo: giver.publicKey, newOwner: k2.publicKey }), [g.claim]);
    const lam = await conn.getBalance(g.claim.publicKey); const sw = await buildSweepTx(conn, { from: g.claim.publicKey, to: k2.publicKey, lamports: lam }); if (sw) await send(sw, [g.claim]);
    const usdc = await rawOf(k2.publicKey, USDC_MINT);
    results.push([`swap: new key holds ${Number(usdc) / 1e6} USDC (quote ${Number(q.outAmount) / 1e6})`, usdc > 0n], ['swap: stock account closed', (await rawOf(g.claim.publicKey, g.st.mint)) === null]);
    fs.writeFileSync(path.join(path.dirname(FILE), 'swap-key.json'), JSON.stringify([...k2.secretKey]), { mode: 0o600 });
  }
  if (kind === 'refund') {
    const before = await rawOf(giver.publicKey, g.st.mint);
    await send(await buildRefundTx(conn, { giver: giver.publicKey, claim: g.claim.publicKey, sym, rawAmount: raw, claimLamports: await conn.getBalance(g.claim.publicKey) }), [g.claim, giver]);
    results.push(['refund: giver holds the stock again', (await rawOf(giver.publicKey, g.st.mint)) === (before ?? 0n) + raw], ['refund: gift account closed', (await rawOf(g.claim.publicKey, g.st.mint)) === null]);
  }
}
if (EXEC) { log('\nresults:'); for (const [n, ok] of results) log(ok ? '  PASS' : '  FAIL', n); log('giver SOL left', ((await conn.getBalance(giver.publicKey)) / 1e9).toFixed(4)); process.exit(results.every(([, ok]) => ok) ? 0 : 1); }
log('\ndry run done, nothing spent. Re-run with --execute to spend for real.');
