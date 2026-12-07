import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, SystemProgram, PublicKey } from '@solana/web3.js';
import { TOKEN_2022_PROGRAM_ID } from '@solana/spl-token';
import { STOCKS, CLAIM_LAMPORTS, KEY_DOMAIN, hostAllowed } from '../lib/core.js';
import {
  deriveMaster, deriveClaimKeypair, buildSendTx, buildRefundTx, buildSweepTx, buildFundTx, rentRecipient, refundDecision, GIFT_KEY_MESSAGE, ataOf, tokenAmountOf, FEE_PER_SIG,
} from '../lib/tx.js';

const conn = { getLatestBlockhash: async () => ({ blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 1 }) };
const giver = Keypair.generate().publicKey, claim = Keypair.generate().publicKey, dest = Keypair.generate().publicKey;
const progs = (tx) => tx.message.compiledInstructions.map((i) => tx.message.staticAccountKeys[i.programIdIndex].toBase58());
const SYS = SystemProgram.programId.toBase58(), T22 = TOKEN_2022_PROGRAM_ID.toBase58(), ATA = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';

test('gift keys derive deterministically from one wallet signature; each index differs', async () => {
  const sig = new Uint8Array(64).map((_, i) => i * 3 + 1);
  const m1 = await deriveMaster(sig), m2 = await deriveMaster(sig);
  assert.deepEqual(m1, m2);
  const a = await deriveClaimKeypair(m1, 0), a2 = await deriveClaimKeypair(m2, 0), b = await deriveClaimKeypair(m1, 1);
  assert.equal(a.publicKey.toBase58(), a2.publicKey.toBase58());
  assert.notEqual(a.publicKey.toBase58(), b.publicKey.toBase58());
  const other = await deriveMaster(new Uint8Array(64).fill(9));
  assert.notEqual((await deriveClaimKeypair(other, 0)).publicKey.toBase58(), a.publicKey.toBase58());
});
test('keys are domain-bound: same signature under another domain or version derives different keys', async () => {
  const sig = new Uint8Array(64).map((_, i) => i + 5), w = 'ASCQRp616JVQKMpynYfcPVdKPext719WUf7CuFcnnatX';
  const real = await deriveMaster(sig, GIFT_KEY_MESSAGE(w));
  const fake = await deriveMaster(sig, GIFT_KEY_MESSAGE(w, 'strena-ochinimus.app'));
  const v2 = await deriveMaster(sig, GIFT_KEY_MESSAGE(w, KEY_DOMAIN, 2));
  const pub = async (m) => (await deriveClaimKeypair(m, 0)).publicKey.toBase58();
  assert.notEqual(await pub(real), await pub(fake));
  assert.notEqual(await pub(real), await pub(v2));
  assert.equal(await pub(real), await pub(await deriveMaster(sig, GIFT_KEY_MESSAGE(w))));
  const m = GIFT_KEY_MESSAGE(w);
  assert.ok(m.startsWith('strena.ochinimus.app wants you to sign') && m.includes('derive gift keys, never sign this anywhere else') && m.includes('Version: 1') && m.includes(w));
});
test('the giver page only asks for the signature on the real domain', () => {
  assert.equal(hostAllowed('strena.ochinimus.app'), true);
  for (const h of ['strena.ochinimus.app.evil.com', 'strena-ochinimus.app', 'evil.com', 'sub.strena.ochinimus.app', 'STRENA.ochinimus.app', 'localhost:3000', '']) assert.equal(hostAllowed(h), false, h);
  assert.equal(hostAllowed('127.0.0.1:3961', { devHosts: ['127.0.0.1:3961'] }), true); // dev builds only
});
test('send: gift key pays, creates the destination account, transfers, closes the gift account back to the giver', async () => {
  const { tx } = await buildSendTx(conn, { claim, sym: 'AAPLx', rawAmount: 14_334_000n, dest, rentTo: giver });
  assert.equal(tx.message.staticAccountKeys[0].toBase58(), claim.toBase58()); // fee payer is the gift key
  assert.deepEqual(progs(tx), [ATA, T22, T22]);
  const close = tx.message.compiledInstructions[2];
  const keys = close.accountKeyIndexes.map((i) => tx.message.staticAccountKeys[i].toBase58());
  assert.deepEqual(keys, [ataOf(STOCKS.AAPLx.mint, claim).toBase58(), giver.toBase58(), claim.toBase58()]); // account, rent destination, owner
  const xfer = tx.message.compiledInstructions[1];
  assert.equal(Buffer.from(xfer.data).readBigUInt64LE(1), 14_334_000n);
  assert.equal(Buffer.from(xfer.data)[9], 8); // decimals byte
});
test('refund: giver pays, gift key co-signs, stock + deposit + leftover SOL all go back to the giver', async () => {
  const { tx } = await buildRefundTx(conn, { giver, claim, sym: 'NVDAx', rawAmount: 38_000_000n, claimLamports: 1_900_000 });
  assert.equal(tx.message.staticAccountKeys[0].toBase58(), giver.toBase58());
  assert.deepEqual(progs(tx), [ATA, T22, T22, SYS]);
  assert.equal(tx.message.header.numRequiredSignatures, 2); // giver + gift key
  const sol = tx.message.compiledInstructions[3];
  assert.equal(Buffer.from(sol.data).readBigUInt64LE(4), 1_900_000n);
});
test('sweep leaves exactly zero in the gift key (balance - one signature fee)', async () => {
  const { tx } = await buildSweepTx(conn, { from: claim, to: dest, lamports: 1_234_567 });
  assert.equal(Buffer.from(tx.message.compiledInstructions[0].data).readBigUInt64LE(4), BigInt(1_234_567 - FEE_PER_SIG));
  assert.equal(await buildSweepTx(conn, { from: claim, to: dest, lamports: 4000 }), null);
});
test('fund: one tx = create gift account, fund its SOL, then the swap lands in the gift account', async () => {
  const swapIx = {
    computeBudgetInstructions: [],
    setupInstructions: [],
    swapInstruction: { programId: SYS, accounts: [{ pubkey: giver.toBase58(), isSigner: true, isWritable: true }], data: Buffer.from([2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]).toString('base64') },
  };
  const { tx } = await buildFundTx(conn, { giver, sym: 'SPYx', claim, swapIx, lookups: [] });
  assert.deepEqual(progs(tx), [ATA, SYS, SYS]);
  const fund = tx.message.compiledInstructions[1];
  assert.equal(Buffer.from(fund.data).readBigUInt64LE(4), BigInt(CLAIM_LAMPORTS));
  await assert.rejects(() => buildFundTx(conn, { giver, sym: 'EVIL', claim, swapIx }), /unknown stock/);
});
test('refund after claim is refused; young gifts are refused; funded + old is allowed', () => {
  assert.equal(refundDecision({ raw: null, ageDays: 99, refundDays: 14 }).ok, false); // account closed by a Send
  assert.equal(refundDecision({ raw: 0n, ageDays: 99, refundDays: 14 }).ok, false);
  assert.match(refundDecision({ raw: 5n, ageDays: 3, refundDays: 14 }).why, /11 to go/);
  assert.equal(refundDecision({ raw: 5n, ageDays: 14, refundDays: 14 }).ok, true);
});
test('token amount is read from the shared base layout (classic and Token-2022 alike)', () => {
  const d = Buffer.alloc(182); d.writeBigUInt64LE(123_456_789n, 64);
  assert.equal(tokenAmountOf({ data: d }), 123_456_789n);
  assert.equal(tokenAmountOf(null), null);
  assert.equal(tokenAmountOf({ data: Buffer.alloc(10) }), null);
});

test('deposit recipient: giver for a gift link, the link itself for a receiver-owned link (fork finding)', () => {
  assert.equal(rentRecipient('g', giver, claim).toBase58(), giver.toBase58());
  assert.equal(rentRecipient('w', giver, claim).toBase58(), claim.toBase58());
});
