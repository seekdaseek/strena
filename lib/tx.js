// Transaction builders. Everything the giver or receiver signs is built here; the server never sees any of it.
import {
  PublicKey, Keypair, SystemProgram, TransactionMessage, VersionedTransaction, TransactionInstruction, AddressLookupTableAccount,
} from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction, createCloseAccountInstruction,
} from '@solana/spl-token';
import { STOCKS, USDC_MINT, DECIMALS, resolveStock, CLAIM_LAMPORTS, KEY_DOMAIN, KEY_VERSION } from './core.js';

export const pk = (x) => (x instanceof PublicKey ? x : new PublicKey(x));
export const programFor = (mint) => (String(mint) === USDC_MINT ? TOKEN_PROGRAM_ID : TOKEN_2022_PROGRAM_ID);
export const ataOf = (mint, owner) => getAssociatedTokenAddressSync(pk(mint), pk(owner), true, programFor(String(mint)));
export const FEE_PER_SIG = 5000;

// ---- keys derived from the giver's wallet, so the giver can always re-derive and refund (nothing stored server-side) -------
export const GIFT_KEY_MESSAGE = (giver, domain = KEY_DOMAIN, version = KEY_VERSION) =>
  `${domain} wants you to sign this message with your Solana account:\n${giver}\n\n` +
  `Purpose: derive gift keys, never sign this anywhere else.\n` +
  `It costs nothing and moves nothing. Only ${domain} should ever ask for it.\n\n` +
  `Version: ${version}`;
export async function sha256(bytes) { return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)); }
// The message text is mixed into the master, so the same signature under a different domain or version gives different keys.
export async function deriveMaster(signature, message = GIFT_KEY_MESSAGE('')) {
  const m = new TextEncoder().encode('strena-master\n' + message + '\n'), sig = Uint8Array.from(signature);
  const b = new Uint8Array(m.length + sig.length); b.set(m); b.set(sig, m.length);
  return sha256(b);
}
export async function deriveClaimKeypair(master, index) {
  const b = new Uint8Array(master.length + 4); b.set(master); new DataView(b.buffer).setUint32(master.length, index, false);
  return Keypair.fromSeed(await sha256(b));
}

// ---- reading holdings ---------------------------------------------------------------------------------------------------------
export function tokenAmountOf(info) { // classic and Token-2022 token accounts share the base layout: amount u64 LE at offset 64
  if (!info || info.data.length < 72) return null;
  const d = info.data; const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  return dv.getBigUint64(64, true);
}
export async function holdings(conn, owner) {
  const mints = [...Object.values(STOCKS).map((s) => s.mint), USDC_MINT];
  const atas = mints.map((m) => ataOf(m, owner));
  const infos = await conn.getMultipleAccountsInfo([pk(owner), ...atas]);
  return { lamports: infos[0]?.lamports ?? 0, tokens: mints.map((m, i) => ({ mint: m, ata: atas[i], raw: tokenAmountOf(infos[i + 1]) })) };
}

// ---- helpers ---------------------------------------------------------------------------------------------------------------------
function jupIx(ix) {
  if (!ix) return null;
  return new TransactionInstruction({ programId: new PublicKey(ix.programId), keys: ix.accounts.map((a) => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })), data: Buffer.from(ix.data, 'base64') });
}
export async function jupLookupTables(conn, addrs) {
  const out = [];
  for (const a of addrs ?? []) { const r = await conn.getAddressLookupTable(new PublicKey(a)); if (r.value) out.push(r.value); }
  return out;
}
export async function compile(conn, payer, ixs, lookups = []) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
  const msg = new TransactionMessage({ payerKey: pk(payer), recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(lookups);
  return { tx: new VersionedTransaction(msg), lastValidBlockHeight };
}

// ---- giver: one transaction that swaps and funds the gift account ------------------------------------------------------
// swapIx = response of Jupiter /swap-instructions computed with userPublicKey=giver and destinationTokenAccount=claimAta.
export async function buildFundTx(conn, { giver, sym, claim, swapIx, lookups }) {
  const s = resolveStock(sym);
  const claimAta = ataOf(s.mint, claim);
  const ixs = [
    ...(swapIx.computeBudgetInstructions ?? []).map(jupIx),
    createAssociatedTokenAccountIdempotentInstruction(pk(giver), claimAta, pk(claim), pk(s.mint), TOKEN_2022_PROGRAM_ID),
    SystemProgram.transfer({ fromPubkey: pk(giver), toPubkey: pk(claim), lamports: CLAIM_LAMPORTS }),
    ...(swapIx.setupInstructions ?? []).map(jupIx),
    jupIx(swapIx.swapInstruction),
    ...(swapIx.cleanupInstruction ? [jupIx(swapIx.cleanupInstruction)] : []),
  ];
  return compile(conn, giver, ixs, lookups);
}

// ---- receiver: move out to any wallet ("Send to my wallet") --------------------------------------------------------------
// Fee payer = the gift key (it carries SOL for this). The emptied token account is closed and its deposit goes to `rentTo`.
export async function buildSendTx(conn, { claim, sym, rawAmount, dest, rentTo, stockOverride }) { // stockOverride: devnet tests only
  const s = stockOverride ?? resolveStock(sym);
  const from = ataOf(s.mint, claim), to = ataOf(s.mint, dest);
  return compile(conn, claim, [
    createAssociatedTokenAccountIdempotentInstruction(pk(claim), to, pk(dest), pk(s.mint), TOKEN_2022_PROGRAM_ID),
    createTransferCheckedInstruction(from, pk(s.mint), to, pk(claim), rawAmount, DECIMALS, [], TOKEN_2022_PROGRAM_ID),
    createCloseAccountInstruction(from, pk(rentTo), pk(claim), [], TOKEN_2022_PROGRAM_ID),
  ]);
}
// "Keep": move the stock into a brand-new key that only the receiver holds, so the giver can no longer reach it.
export const buildKeepTx = (conn, { claim, sym, rawAmount, newOwner, rentTo, stockOverride }) => buildSendTx(conn, { claim, sym, rawAmount, dest: newOwner, rentTo, stockOverride });

// Sweep every remaining lamport of the gift key to `to` (fee payer = the gift key, 1 signature).
export async function buildSweepTx(conn, { from, to, lamports }) {
  const amt = lamports - FEE_PER_SIG;
  if (amt <= 0) return null;
  return compile(conn, from, [SystemProgram.transfer({ fromPubkey: pk(from), toPubkey: pk(to), lamports: amt })]);
}

// "Swap to USDC": the gift key swaps all its stock, output lands in a USDC account of a brand-new key (newOwner).
export async function buildSwapTx(conn, { claim, sym, swapIx, lookups, rentTo, newOwner }) {
  const s = resolveStock(sym);
  const from = ataOf(s.mint, claim);
  const outAta = ataOf(USDC_MINT, newOwner);
  const ixs = [
    ...(swapIx.computeBudgetInstructions ?? []).map(jupIx),
    createAssociatedTokenAccountIdempotentInstruction(pk(claim), outAta, pk(newOwner), pk(USDC_MINT), TOKEN_PROGRAM_ID),
    ...(swapIx.setupInstructions ?? []).map(jupIx),
    jupIx(swapIx.swapInstruction),
    ...(swapIx.cleanupInstruction ? [jupIx(swapIx.cleanupInstruction)] : []),
    createCloseAccountInstruction(from, pk(rentTo), pk(claim), [], TOKEN_2022_PROGRAM_ID),
  ];
  // Jupiter opens a USDC account for the gift key itself; it stays empty (output goes to newOwner), so close it; the deposit returns to the gift key (not the giver) so the key never ends between 0 and the rent minimum, and the later sweep sends it on.
  const own = ataOf(USDC_MINT, claim).toBase58();
  if ((swapIx.setupInstructions ?? []).some((i) => i.accounts.some((a) => a.pubkey === own))) ixs.push(createCloseAccountInstruction(ataOf(USDC_MINT, claim), pk(claim), pk(claim), [], TOKEN_PROGRAM_ID));
  return compile(conn, claim, ixs, lookups);
}

// ---- giver: refund (giver pays the fee, gift key co-signs; everything returns to the giver) ------------------------------
export async function buildRefundTx(conn, { giver, claim, sym, rawAmount, claimLamports, stockOverride }) {
  const s = stockOverride ?? resolveStock(sym);
  const from = ataOf(s.mint, claim), to = ataOf(s.mint, giver);
  const ixs = [createAssociatedTokenAccountIdempotentInstruction(pk(giver), to, pk(giver), pk(s.mint), TOKEN_2022_PROGRAM_ID)];
  if (rawAmount > 0n) ixs.push(createTransferCheckedInstruction(from, pk(s.mint), to, pk(claim), rawAmount, DECIMALS, [], TOKEN_2022_PROGRAM_ID));
  ixs.push(createCloseAccountInstruction(from, pk(giver), pk(claim), [], TOKEN_2022_PROGRAM_ID));
  if (claimLamports > 0) ixs.push(SystemProgram.transfer({ fromPubkey: pk(claim), toPubkey: pk(giver), lamports: claimLamports }));
  return compile(conn, giver, ixs);
}

// Refund is refused when the gift account holds nothing (claimed, kept, already refunded) or the gift is too young.
export function refundDecision({ raw, ageDays, refundDays }) {
  if (raw == null) return { ok: false, why: 'This gift is gone: it was claimed or already returned.' };
  if (raw === 0n) return { ok: false, why: 'This gift is empty: it was claimed or already returned.' };
  if (ageDays < refundDays) return { ok: false, why: `Can be returned after ${refundDays} days (${Math.ceil(refundDays - ageDays)} to go).` };
  return { ok: true };
}

// ---- send + confirm by polling (no websocket behind the proxy) ----------------------------------------------------------------
export async function sendAndConfirm(conn, tx, lastValidBlockHeight, { timeoutMs = 60_000 } = {}) {
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false, maxRetries: 3 });
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const st = (await conn.getSignatureStatuses([sig])).value[0];
    if (st?.err) throw new Error('transaction failed: ' + JSON.stringify(st.err));
    if (st && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) return sig;
    if ((await conn.getBlockHeight('confirmed')) > lastValidBlockHeight) throw new Error('transaction expired, nothing was spent');
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error('timed out waiting for confirmation: ' + sig);
}

// Move dollars (USDC, classic token program, 6 decimals) out of a wallet-link; closes the emptied account.
export async function buildSendUsdcTx(conn, { owner, dest, rawAmount, rentTo }) {
  const from = ataOf(USDC_MINT, owner), to = ataOf(USDC_MINT, dest);
  return compile(conn, owner, [
    createAssociatedTokenAccountIdempotentInstruction(pk(owner), to, pk(dest), pk(USDC_MINT), TOKEN_PROGRAM_ID),
    createTransferCheckedInstruction(from, pk(USDC_MINT), to, pk(owner), rawAmount, 6, [], TOKEN_PROGRAM_ID),
    createCloseAccountInstruction(from, pk(rentTo), pk(owner), [], TOKEN_PROGRAM_ID),
  ]);
}

// Who gets the closed account's deposit back. For a gift (kind g) the giver; for a receiver's own link (kind w) the link itself,
// so the key is not left holding a balance between 0 and the rent-exempt minimum (found on the mainnet fork: sending onward
// with the deposit routed to the destination left the key below rent exemption and the chain refused the transaction).
export const rentRecipient = (kind, giver, self) => (kind === 'g' ? pk(giver) : pk(self));
