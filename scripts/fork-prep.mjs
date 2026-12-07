// Collect every account the real swap legs touch (Jupiter, Whirlpool route restricted to the Whirlpool dex) so a local
// validator can clone them from mainnet. Writes a JSON clone list. usage: node scripts/fork-prep.mjs <out.json>
import fs from 'node:fs';
import { Keypair, PublicKey } from '@solana/web3.js';
import { STOCKS, USDC_MINT, WSOL_MINT } from '../lib/core.js';
import { ataOf } from '../lib/tx.js';
const OUT = process.argv[2] || 'fork-accounts.json';
const RPC = process.env.RPC || 'https://api.mainnet-beta.solana.com', JUP = 'https://lite-api.jup.ag/swap/v1';
const EXTRA = '&dexes=Whirlpool';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rpc = async (method, params) => { for (let i = 0; i < 8; i++) { const j = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json(); if (!j.error) return j.result; await sleep(1500 * (i + 1)); } throw new Error('rpc ' + method); };
const keys = new Set(), alts = new Set();
const legs = [];
const solUsd = (await (await fetch('https://strena.ochinimus.app/api/quote-ctx')).json()).solUsd;
for (const sym of ['AAPLx', 'NVDAx', 'SPYx']) for (const mult of [0.85, 1, 1.15, 2]) legs.push([WSOL_MINT, STOCKS[sym].mint, Math.round((5 * mult / solUsd) * 1e9)]);
// xStock -> USDC legs: sized by quoting USDC -> xStock first
for (const sym of ['AAPLx', 'NVDAx', 'SPYx']) { const q = await (await fetch(`${JUP}/quote?inputMint=${USDC_MINT}&outputMint=${STOCKS[sym].mint}&amount=5000000&slippageBps=100${EXTRA}`)).json(); for (const m of [0.85, 1, 1.15, 2]) legs.push([STOCKS[sym].mint, USDC_MINT, Math.round(Number(q.outAmount) * m)]); }
for (const [inM, outM, amt] of legs) for (let rep = 0; rep < Number(process.env.REPS || 6); rep++) {
  const q = await (await fetch(`${JUP}/quote?inputMint=${inM}&outputMint=${outM}&amount=${amt}&slippageBps=100${EXTRA}`)).json();
  if (!q.outAmount) { console.log('no route', inM.slice(0, 4), outM.slice(0, 4), amt, q.error); continue; }
  const user = Keypair.generate().publicKey, dest = Keypair.generate().publicKey;
  const si = await (await fetch(`${JUP}/swap-instructions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: q, userPublicKey: user.toBase58(), destinationTokenAccount: ataOf(outM, dest).toBase58(), wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }) })).json();
  if (si.error) { console.log('swap-ix error', si.error); continue; }
  for (const ix of [...(si.setupInstructions || []), si.swapInstruction, si.cleanupInstruction, ...(si.otherInstructions || [])].filter(Boolean)) { keys.add(ix.programId); for (const a of ix.accounts) keys.add(a.pubkey); }
  for (const a of si.addressLookupTableAddresses || []) { alts.add(a); keys.add(a); }
  await sleep(400);
}
for (const k of [...keys]) { /* placeholder users and their fresh token accounts do not exist on mainnet and are filtered below */ }
const list = [...keys], infos = [];
for (let i = 0; i < list.length; i += 50) { const r = await rpc('getMultipleAccounts', [list.slice(i, i + 50), { encoding: 'base64', dataSlice: { offset: 0, length: 0 } }]); infos.push(...r.value); await sleep(300); }
const BUILTIN = new Set(['11111111111111111111111111111111', 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL', 'ComputeBudget111111111111111111111111111111', WSOL_MINT]);
const out = { accounts: [], upgradeable: [], plainPrograms: [], skipped: [] };
list.forEach((k, i) => {
  const a = infos[i];
  if (!a) { out.skipped.push(k); return; }
  if (BUILTIN.has(k) || a.owner === 'NativeLoader1111111111111111111111111111111' || a.owner === 'Sysvar1111111111111111111111111111111111111' || k.startsWith('Sysvar')) return;
  if (a.executable) { (a.owner === 'BPFLoaderUpgradeab1e11111111111111111111111' ? out.upgradeable : out.plainPrograms).push(k); return; }
  out.accounts.push(k);
});
out.accounts.push(WSOL_MINT, USDC_MINT, ...Object.values(STOCKS).map((s) => s.mint)); out.accounts = [...new Set(out.accounts)];
if (fs.existsSync(OUT)) { const old = JSON.parse(fs.readFileSync(OUT)); for (const k of ['accounts', 'upgradeable', 'plainPrograms']) out[k] = [...new Set([...(old[k] || []), ...out[k]])]; } // union with earlier runs: Jupiter picks different pools run to run
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(`legs ${legs.length}, accounts ${out.accounts.length}, upgradeable programs ${out.upgradeable.length} (${out.upgradeable.map((p) => p.slice(0, 6)).join(',')}), plain programs ${out.plainPrograms.length}, nonexistent (fresh user accounts) ${out.skipped.length}, lookup tables ${alts.size}`);
