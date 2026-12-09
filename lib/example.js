// "Example gift" mode. No real gift exists (the giver is unfunded), so the claim page can open a fixed example
// that builds the SAME transactions as a real claim and then stops. Nothing here can sign with a wallet or send.
import { CLAIM_LAMPORTS } from './core.js';

export const EXAMPLE_HASH = '#example';
export const EXAMPLE_BANNER = 'Example gift, not real money';
export const EXAMPLE_SENT = 'Example: nothing sent';
// Fixed gift, taken from the fork lifecycle run (docs/proof/fork-lifecycle.txt, AAPLx gift: 1,441,114 raw, 0.014 shares)
// with the real gift budget. The dollar value shown is live (CoinGecko), the holding itself is fixed.
export const EXAMPLE_GIFT = { sym: 'AAPLx', raw: 1441114n, lamports: CLAIM_LAMPORTS };
export const isExample = (hash) => String(hash || '').replace(/^#/, '').split(/[&=]/)[0] === 'example';

// The only chain methods example mode may touch: read-only. Anything else (sendRawTransaction, sendTransaction,
// simulateTransaction, requestAirdrop, ...) throws, so no code path in this mode can move money.
const READ_ONLY = ['getLatestBlockhash', 'getAddressLookupTable'];
export function exampleConn(real, lamports = EXAMPLE_GIFT.lamports) {
  const ok = {
    getLatestBlockhash: (...a) => real.getLatestBlockhash(...a),
    getAddressLookupTable: (...a) => real.getAddressLookupTable(...a),
    getBalance: async () => lamports,
  };
  return new Proxy(ok, { get(t, k) { if (k in t) return t[k]; if (k === 'then') return undefined; throw new Error('blocked in example mode: ' + String(k)); } });
}
export { READ_ONLY };

const NAMES = {
  '11111111111111111111111111111111': 'move SOL',
  TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: 'stock token program (close or transfer)',
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: 'dollar token program',
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: 'open a token account',
  ComputeBudget111111111111111111111111111111: 'compute budget',
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: 'Jupiter swap',
};
// Local check of a built transaction: what it does, how big, who signs. It is not a chain simulation: the example
// account does not exist on mainnet, so a chain simulation could only report "account not found".
export function describeTx(built, exampleKey) {
  const m = built.tx.message;
  const instructions = m.compiledInstructions.map((i) => { const p = m.staticAccountKeys[i.programIdIndex].toBase58(); return NAMES[p] || 'other program ' + p.slice(0, 4); });
  const bytes = built.tx.serialize().length;
  return {
    instructions, bytes, fits: bytes <= 1232,
    signers: m.header.numRequiredSignatures,
    payerIsExampleKey: m.staticAccountKeys[0].toBase58() === exampleKey.toBase58(),
  };
}
