import { Connection, PublicKey, VersionedTransaction, Keypair } from '@solana/web3.js';
import bs58 from 'bs58';
import { getWallets } from '@wallet-standard/app';
import { registerMwa, createDefaultAuthorizationCache, createDefaultChainSelector } from '@solana-mobile/wallet-standard-mobile';
import { sendAndConfirm } from '../lib/tx.js';

export const $ = (s, r = document) => r.querySelector(s);
export const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v); }
  for (const c of kids.flat()) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
};
export const conn = new Connection(location.origin + '/rpc', { commitment: 'confirmed', disableRetryOnRateLimit: false });
export const api = async (p, init) => {
  const r = await fetch(p, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'request failed (' + r.status + ')');
  return j;
};
export const b58 = bs58;
export const keypairFromSecret = (s) => Keypair.fromSecretKey(bs58.decode(s));

// ---- Jupiter via our proxy ------------------------------------------------------------------------------
export const jupQuote = (inputMint, outputMint, amount) => api(`/jup/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}`);
export const jupSwapIx = (quoteResponse, userPublicKey, destinationTokenAccount) =>
  api('/jup/swap-instructions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse, userPublicKey, destinationTokenAccount }) });

// ---- Wallet Standard ------------------------------------------------------------------------------------------
const CHAIN = 'solana:mainnet';
let mwaRegistered = false;
export function listWallets() {
  if (!mwaRegistered && /Android/i.test(navigator.userAgent)) {
    mwaRegistered = true;
    try {
      registerMwa({ appIdentity: { name: 'strena', uri: location.origin, icon: 'icon.svg' }, authorizationCache: createDefaultAuthorizationCache(), chains: [CHAIN], chainSelector: createDefaultChainSelector(), onWalletNotFound: async () => alert('No Solana wallet app found on this phone.') });
    } catch (e) { console.warn('MWA not registered', e); }
  }
  return getWallets().get().filter((w) => w.features['standard:connect'] && (w.features['solana:signTransaction'] || w.features['solana:signAndSendTransaction']) && w.chains.some((c) => c.startsWith('solana:')));
}
export function onWalletsChange(cb) { const w = getWallets(); const a = w.on('register', cb), b = w.on('unregister', cb); return () => { a(); b(); }; }

export async function connectWallet(wallet) {
  const r = await wallet.features['standard:connect'].connect();
  const account = (r.accounts?.[0] ?? wallet.accounts[0]);
  if (!account) throw new Error('The wallet did not share an account.');
  return { wallet, account, address: account.address };
}
export async function signMessage(session, text) {
  const f = session.wallet.features['solana:signMessage'];
  if (!f) throw new Error('This wallet cannot sign messages, which strena needs to create your gift keys. Try Phantom, Solflare or Backpack.');
  const [out] = await f.signMessage({ account: session.account, message: new TextEncoder().encode(text) });
  return out.signature;
}
// Sign with the wallet and send ourselves. The wallet keeps any signature already on the transaction.
export async function walletSendTx(session, tx, lastValidBlockHeight) {
  const f = session.wallet.features;
  if (f['solana:signTransaction']) {
    const [out] = await f['solana:signTransaction'].signTransaction({ account: session.account, transaction: tx.serialize(), chain: CHAIN });
    return sendAndConfirm(conn, VersionedTransaction.deserialize(out.signedTransaction), lastValidBlockHeight);
  }
  const [out] = await f['solana:signAndSendTransaction'].signAndSendTransaction({ account: session.account, transaction: tx.serialize(), chain: CHAIN });
  const sig = bs58.encode(out.signature);
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    const st = (await conn.getSignatureStatuses([sig])).value[0];
    if (st?.err) throw new Error('transaction failed');
    if (st?.confirmationStatus === 'confirmed' || st?.confirmationStatus === 'finalized') return sig;
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error('timed out waiting for confirmation');
}
export async function keySendTx(kp, built) { built.tx.sign([kp]); return sendAndConfirm(conn, built.tx, built.lastValidBlockHeight); }
export const short = (a) => a.slice(0, 4) + '…' + a.slice(-4);
export const ELIGIBILITY_TEXT = 'These tokenized stocks (xStocks, issued by Backed) are not available to people in the United States, the United Kingdom, Canada or Australia, or in sanctioned places. They are not registered in the US and may only be delivered to non-US persons. The issuer can pause, freeze or take back tokens held in any account, so a gift can be stopped by the issuer. This is a gift of a digital token that tracks a stock; it is not the share itself and not financial advice.';
export { PublicKey, VersionedTransaction };
