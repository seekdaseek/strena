import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@solana/web3.js';
import { CLAIM_LAMPORTS } from '../lib/core.js';
import { buildSendTx, buildSweepTx, buildSwapTx, rentRecipient } from '../lib/tx.js';
import { isExample, exampleConn, describeTx, EXAMPLE_GIFT, EXAMPLE_BANNER, EXAMPLE_SENT } from '../lib/example.js';

const real = { getLatestBlockhash: async () => ({ blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 1 }), getAddressLookupTable: async () => ({ value: null }),
  sendRawTransaction: async () => { throw new Error('REAL SEND REACHED'); } };

test('example hash detection is exact', () => {
  assert.ok(isExample('#example')); assert.ok(isExample('example'));
  for (const h of ['', '#', '#k=abc', '#examples', '#x=example', '#EXAMPLE', null, undefined]) assert.ok(!isExample(h), String(h));
});

test('the example gift is fixed, from the fork lifecycle run, with the real budget', () => {
  assert.equal(EXAMPLE_GIFT.sym, 'AAPLx'); assert.equal(EXAMPLE_GIFT.raw, 1441114n); assert.equal(EXAMPLE_GIFT.lamports, CLAIM_LAMPORTS);
  assert.equal(EXAMPLE_BANNER, 'Example gift, not real money'); assert.equal(EXAMPLE_SENT, 'Example: nothing sent');
});

test('example connection allows reads and refuses every way of sending or simulating', async () => {
  const c = exampleConn(real);
  assert.equal((await c.getLatestBlockhash('confirmed')).lastValidBlockHeight, 1);
  assert.equal(await c.getBalance(), CLAIM_LAMPORTS);
  for (const m of ['sendRawTransaction', 'sendTransaction', 'simulateTransaction', 'requestAirdrop', 'getSignatureStatuses', 'confirmTransaction']) assert.throws(() => c[m](), /blocked in example mode/, m);
});

test('the real Keep, Send and sweep builders run on the example connection and are described locally', async () => {
  const c = exampleConn(real), claim = Keypair.generate(), nk = Keypair.generate().publicKey, giver = Keypair.generate().publicKey;
  const keep = await buildSendTx(c, { claim: claim.publicKey, sym: 'AAPLx', rawAmount: EXAMPLE_GIFT.raw, dest: nk, rentTo: claim.publicKey });
  const d = describeTx(keep, claim.publicKey);
  assert.equal(d.signers, 1); assert.ok(d.payerIsExampleKey); assert.ok(d.fits); assert.equal(d.instructions.length, 3);
  const send = await buildSendTx(c, { claim: claim.publicKey, sym: 'AAPLx', rawAmount: EXAMPLE_GIFT.raw, dest: nk, rentTo: rentRecipient('g', giver, claim.publicKey) });
  assert.ok(describeTx(send, claim.publicKey).fits);
  const sweep = await buildSweepTx(c, { from: claim.publicKey, to: nk, lamports: await c.getBalance() });
  assert.deepEqual(describeTx(sweep, claim.publicKey).instructions, ['move SOL']);
  assert.equal(describeTx(sweep, Keypair.generate().publicKey).payerIsExampleKey, false);
});
