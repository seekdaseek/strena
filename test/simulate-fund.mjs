// Mainnet SIMULATION (nothing signed, nothing sent): builds the real fund transaction with the lib and simulates it
// with a rich third-party account standing in as giver (sigVerify off). Proves the swap-into-gift-account path and
// that a fresh key can receive the real xStock. The stand-in address is looked up at run time and never printed.
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import { STOCKS, USDC_MINT, WSOL_MINT, CLAIM_LAMPORTS } from '../lib/core.js';
import { buildFundTx, ataOf, jupLookupTables, tokenAmountOf } from '../lib/tx.js';
const conn = new Connection(process.env.RPC || 'https://api.mainnet-beta.solana.com', 'confirmed');
const JUP = 'https://lite-api.jup.ag/swap/v1';
const retry = async (f, n = 6) => { for (let i = 0; ; i++) { try { return await f(); } catch (e) { if (i >= n) throw e; await new Promise((r) => setTimeout(r, 2500 * (i + 1))); } } };
// stand-in giver: an owner with both USDC and lots of SOL, from CoinGecko's top USDC holders, looked up now and never printed
const th = await (await fetch('https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/' + USDC_MINT + '/top_holders?holders=20', { headers: { 'x-cg-pro-api-key': process.env.COINGECKO_API_KEY } })).json();
let giver = null;
for (const h of th.data.attributes.holders) { const lam = await retry(() => conn.getBalance(new PublicKey(h.address))); if (lam > 1000e9) { giver = new PublicKey(h.address); break; } }
if (!giver) throw new Error('no stand-in giver found');
let pass = 0;
for (const [sym, pay] of [['AAPLx', 'SOL'], ['NVDAx', 'USDC'], ['SPYx', 'SOL']]) {
  const claim = Keypair.generate().publicKey, st = STOCKS[sym];
  const solUsd = 61, usd = 20;
  const inMint = pay === 'SOL' ? WSOL_MINT : USDC_MINT, amount = pay === 'SOL' ? Math.round((usd / solUsd) * 1e9) : usd * 1e6;
  const q = await (await fetch(`${JUP}/quote?inputMint=${inMint}&outputMint=${st.mint}&amount=${amount}&slippageBps=100`)).json();
  const swapIx = await (await fetch(`${JUP}/swap-instructions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: q, userPublicKey: giver.toBase58(), destinationTokenAccount: ataOf(st.mint, claim).toBase58(), wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }) })).json();
  if (swapIx.error) { console.log(sym, pay, 'swap-instructions error:', swapIx.error); continue; }
  const lookups = await jupLookupTables(conn, swapIx.addressLookupTableAddresses);
  const { tx } = await buildFundTx(conn, { giver, sym, claim, swapIx, lookups });
  const size = tx.serialize().length;
  const claimAta = ataOf(st.mint, claim);
  const sim = await retry(() => conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed', accounts: { encoding: 'base64', addresses: [claimAta.toBase58(), claim.toBase58()] } }));
  const v = sim.value; const acc = v.accounts?.[0], sol = v.accounts?.[1];
  const raw = acc ? tokenAmountOf({ data: Buffer.from(acc.data[0], 'base64') }) : null;
  console.log(`${sym} paid in ${pay}: tx ${size} bytes, err=${JSON.stringify(v.err)}, units=${v.unitsConsumed}, claim account raw=${raw} (quote said ${q.outAmount}), claim SOL=${sol?.lamports} (budget ${CLAIM_LAMPORTS})`);
  if (!v.err && raw && Math.abs(Number(raw) / Number(q.outAmount) - 1) < 0.01 && sol?.lamports === CLAIM_LAMPORTS) pass++; // re-priced at simulation time, within the 1% slippage bound of the quote
  else console.log((v.logs || []).slice(-6).join('\n'));
  await new Promise((r) => setTimeout(r, 1500));
}
console.log(pass === 3 ? 'ALL 3 fund simulations delivered the quoted amount (within the 1% slippage bound) into a fresh key\'s account' : `only ${pass}/3 simulations clean`);
