// Fresh-keypair transfer test on a local validator with a Token-2022 mint carrying the xStock extensions
// (permanent delegate, freeze authority, pausable, default state initialized, scaled UI amount). Devnet faucet was rate limited.
// usage: node test/localnet.mjs <payer.json> <mint>   (validator on 127.0.0.1:8899, mint created with spl-token)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { Connection, Keypair, SystemProgram, Transaction, sendAndConfirmTransaction } from '@solana/web3.js';
import { TOKEN_2022_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, createMintToInstruction } from '@solana/spl-token';
import { CLAIM_LAMPORTS, REFUND_DAYS } from '../lib/core.js';
import { ataOf, buildSendTx, buildKeepTx, buildSweepTx, buildRefundTx, refundDecision, tokenAmountOf } from '../lib/tx.js';
import { PublicKey } from '@solana/web3.js';

const [payerFile, mintStr] = process.argv.slice(2);
const conn = new Connection('http://127.0.0.1:8899', 'confirmed');
const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(payerFile))));
const mint = new PublicKey(mintStr), S = { mint: mintStr };
let n = 0; const ok = (m, c, x = '') => { assert.ok(c, m + ' ' + x); n++; console.log('✔', m); };
const sendBuilt = async (b, kps) => { b.tx.sign(kps); const sig = await conn.sendRawTransaction(b.tx.serialize()); await conn.confirmTransaction({ signature: sig, blockhash: b.tx.message.recentBlockhash, lastValidBlockHeight: b.lastValidBlockHeight }, 'confirmed'); return sig; };
const raw = async (owner) => tokenAmountOf(await conn.getAccountInfo(ataOf(mint, owner)));
const giverAta = ataOf(mint, payer.publicKey);
await sendAndConfirmTransaction(conn, new Transaction().add(
  createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, giverAta, payer.publicKey, mint, TOKEN_2022_PROGRAM_ID),
  createMintToInstruction(mint, giverAta, payer.publicKey, 1_000_000_000n, [], TOKEN_2022_PROGRAM_ID)), [payer]);

// What a funded gift looks like on chain: claim account created by the giver, SOL budget, tokens inside (stand-in for the swap).
async function fundGift(amountRaw) {
  const claim = Keypair.generate(); const ata = ataOf(mint, claim.publicKey);
  await sendAndConfirmTransaction(conn, new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata, claim.publicKey, mint, TOKEN_2022_PROGRAM_ID),
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: claim.publicKey, lamports: CLAIM_LAMPORTS }),
    createTransferCheckedInstruction(giverAta, mint, ata, payer.publicKey, amountRaw, 8, [], TOKEN_2022_PROGRAM_ID)), [payer]);
  return claim;
}
const giverLam = () => conn.getBalance(payer.publicKey);

// A. Send: a fresh keypair that never held SOL itself receives, holds and SENDS the token to a fresh receiver
{
  const claim = await fundGift(41_000_000n);
  ok('fresh keypair received and holds the gift', (await raw(claim.publicKey)) === 41_000_000n);
  const dest = Keypair.generate().publicKey;
  const g0 = await giverLam();
  await sendBuilt(await buildSendTx(conn, { claim: claim.publicKey, sym: 'AAPLx', rawAmount: 41_000_000n, dest, rentTo: payer.publicKey, stockOverride: S }), [claim]);
  ok('receiver (no SOL, no account before) got every raw unit', (await raw(dest)) === 41_000_000n);
  ok('gift token account is closed after Send', (await conn.getAccountInfo(ataOf(mint, claim.publicKey))) === null);
  ok('the deposit came back to the giver on Send', (await giverLam()) > g0, `${g0} -> ${await giverLam()}`);
  const lam = await conn.getBalance(claim.publicKey);
  await sendBuilt(await buildSweepTx(conn, { from: claim.publicKey, to: payer.publicKey, lamports: lam }), [claim]);
  ok('leftover SOL swept to exactly zero', (await conn.getBalance(claim.publicKey)) === 0);
  const d = refundDecision({ raw: await raw(claim.publicKey), ageDays: 99, refundDays: REFUND_DAYS });
  ok('refund after claim is refused (account gone)', !d.ok, d.why);
}
// B. Keep: migrate to a brand-new key; the giver can no longer reach it
{
  const claim = await fundGift(25_000_000n), k2 = Keypair.generate();
  await sendBuilt(await buildKeepTx(conn, { claim: claim.publicKey, sym: 'AAPLx', rawAmount: 25_000_000n, newOwner: k2.publicKey, rentTo: payer.publicKey, stockOverride: S }), [claim]);
  await sendBuilt(await buildSweepTx(conn, { from: claim.publicKey, to: k2.publicKey, lamports: await conn.getBalance(claim.publicKey) }), [claim]);
  ok('after Keep the new key holds the tokens and SOL for fees', (await raw(k2.publicKey)) === 25_000_000n && (await conn.getBalance(k2.publicKey)) > 800_000);
  ok('after Keep the old gift key holds nothing (giver cannot refund)', !refundDecision({ raw: await raw(claim.publicKey), ageDays: 99, refundDays: REFUND_DAYS }).ok);
  // localnet rent is higher than mainnet (mainnet leaves 1.93M after Keep vs 1.56M needed); top up to mainnet's ratio
  await sendAndConfirmTransaction(conn, new Transaction().add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: k2.publicKey, lamports: 2_000_000 })), [payer]);
  // and the new key can send onward
  const dest2 = Keypair.generate().publicKey;
  await sendBuilt(await buildSendTx(conn, { claim: k2.publicKey, sym: 'AAPLx', rawAmount: 25_000_000n, dest: dest2, rentTo: dest2, stockOverride: S }), [k2]);
  ok('the kept link can later send onward from its own key', (await raw(dest2)) === 25_000_000n);
}
// C. Refund: giver pulls an unclaimed gift back (giver pays fee, gift key co-signs)
{
  const claim = await fundGift(10_000_000n);
  const before = (await raw(payer.publicKey));
  const lam = await conn.getBalance(claim.publicKey);
  await sendBuilt(await buildRefundTx(conn, { giver: payer.publicKey, claim: claim.publicKey, sym: 'AAPLx', rawAmount: 10_000_000n, claimLamports: lam, stockOverride: S }), [claim, payer]);
  ok('refund returned the tokens to the giver', (await raw(payer.publicKey)) === before + 10_000_000n);
  ok('refund closed the gift account and emptied its SOL', (await conn.getAccountInfo(ataOf(mint, claim.publicKey))) === null && (await conn.getBalance(claim.publicKey)) === 0);
  ok('a second refund is refused', !refundDecision({ raw: await raw(claim.publicKey), ageDays: 99, refundDays: REFUND_DAYS }).ok);
}
console.log(`\n${n} localnet checks passed`);
