// Signature determinism check (no money, no transaction). Asks the connected wallet for the same domain-bound gift-key message
// several times and shows ONLY short hashes of what was derived, so runs can be compared without ever showing a key.
import { KEY_DOMAIN, hostAllowed } from '../lib/core.js';
import { GIFT_KEY_MESSAGE, deriveMaster, deriveClaimKeypair, sha256 } from '../lib/tx.js';
import { $, el, listWallets, onWalletsChange, connectWallet, signMessage } from './common.js';

const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, '0')).join('');
const h16 = async (u8) => hex(await sha256(u8)).slice(0, 16);
const S = { session: null, runs: [], note: '' };
const out = $('#app');

async function derive(label) {
  if (!hostAllowed(location.host)) throw new Error(`Only on ${KEY_DOMAIN}. You are on ${location.host}.`);
  const msg = GIFT_KEY_MESSAGE(S.session.address);
  const sig = await signMessage(S.session, msg);
  const master = await deriveMaster(sig, msg);
  const k0 = await deriveClaimKeypair(master, 0), k1 = await deriveClaimKeypair(master, 1);
  S.runs.push({ label, account: await h16(new TextEncoder().encode(S.session.address)), sig: await h16(Uint8Array.from(sig)), key0: await h16(k0.secretKey), key1: await h16(k1.secretKey), at: new Date().toISOString() });
}
const act = (fn) => async () => { try { S.note = ''; await fn(); } catch (e) { S.note = 'Error: ' + (e?.message || e); } render(); };
function render() {
  const ws = listWallets();
  const real = S.runs.filter((r) => r.sig);
  const same = real.length > 1 && real.every((r) => r.sig === real[0].sig && r.key0 === real[0].key0 && r.key1 === real[0].key1);
  out.replaceChildren(el('section', { class: 'card' },
    el('h1', { style: 'font-family:Georgia,serif' }, 'Signature check'),
    el('p', { class: 'muted' }, 'No money, no transaction. Asks your wallet for the same message several times and shows short hashes only.'),
    S.session ? el('p', {}, 'Connected: ', el('code', {}, S.session.wallet.name + ' ' + S.session.address.slice(0, 4) + '…' + S.session.address.slice(-4)))
      : el('div', {}, ws.length ? ws.map((w) => el('button', { class: 'primary', onclick: act(async () => { S.session = await connectWallet(w); }) }, 'Connect ' + w.name)) : el('p', { class: 'warn' }, 'No wallet found on this device.')),
    S.session ? el('div', { class: 'acts' },
      el('button', { class: 'primary', id: 'sign', onclick: act(() => derive('sign #' + (S.runs.filter((r) => r.sig).length + 1))) }, 'Sign the key message'),
      el('button', { class: 'ghost', id: 'disc', onclick: act(async () => { await S.session.wallet.features['standard:disconnect']?.disconnect(); S.session = null; S.runs.push({ label: '--- disconnected, reconnecting ---' }); }) }, 'Disconnect (then reconnect)')) : '',
    S.note ? el('p', { class: 'warn', id: 'note' }, S.note) : '',
    el('pre', { id: 'runs', style: 'white-space:pre-wrap;word-break:break-all;font-size:13px' }, S.runs.map((r) => r.sig ? `${r.label}\n  signature ${r.sig}\n  key0 ${r.key0}\n  key1 ${r.key1}` : r.label).join('\n')),
    real.length > 1 ? el('p', { id: 'verdict', class: same ? 'ok' : 'warn' }, same ? 'ALL ' + real.length + ' SIGNATURES IDENTICAL' : 'SIGNATURES DIFFER') : ''));
}
onWalletsChange(render); render();
