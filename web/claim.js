import { Keypair } from '@solana/web3.js';
import { STOCKS, USDC_MINT, parseFragment, buildFragment, shares, valueUsd, fmtShares, fmtUsd, REFUND_DAYS, toBaseUnits, fromBaseUnits, nyParts } from '../lib/core.js';
import { ataOf, holdings, buildSendTx, rentRecipient, buildKeepTx, buildSweepTx, buildSwapTx, buildSendUsdcTx, jupLookupTables } from '../lib/tx.js';
import { EXAMPLE_GIFT, EXAMPLE_BANNER, EXAMPLE_SENT, isExample, exampleConn, describeTx } from '../lib/example.js';
import { $, el, conn, api, b58, keypairFromSecret, jupQuote, jupSwapIx, keySendTx, listWallets, connectWallet, short, ELIGIBILITY_TEXT, PublicKey } from './common.js';

const root = $('#app');
let link, kp, sym, S = { ticked: false, busy: false };
const EX = isExample(location.hash);
const real = conn;
if (EX) {
  const b = document.createElement('div'); b.className = 'example-banner'; b.id = 'example-banner'; b.setAttribute('role', 'status'); b.textContent = EXAMPLE_BANNER;
  document.body.prepend(b); document.title = 'Example gift · strena';
}
const chain = EX ? exampleConn(real) : real;

const say = (...k) => { root.replaceChildren(...k); };
const err = (msg) => say(el('section', { class: 'card center' }, el('h1', {}, 'This link does not work'), el('p', {}, msg), el('p', { class: 'muted small' }, 'Ask the person who sent it to send the link again.')));

async function main() {
  if (EX) {
    const g = Keypair.generate(); // a fresh in-page key per visit: it holds nothing and is not a wallet
    kp = g; sym = EXAMPLE_GIFT.sym; link = { key: '', giver: Keypair.generate().publicKey.toBase58(), sym, kind: 'g' };
    try {
      S.val = await api('/api/value/' + sym);
      S.h = { lamports: EXAMPLE_GIFT.lamports, tokens: [] }; S.stock = { raw: EXAMPLE_GIFT.raw }; S.usdc = null;
      return view();
    } catch (e) { return err('We could not load the example just now (' + e.message + '). Reload in a minute.'); }
  }
  try { link = parseFragment(location.hash); kp = keypairFromSecret(link.key); } catch (e) { return err(/pinned xStock/.test(e.message) || /incomplete or damaged/.test(e.message) ? e.message : 'This link is incomplete or damaged.'); }
  sym = link.sym;
  // the secret never leaves this page: the server only ever sees /claim and /api and /rpc with public keys
  say(el('section', { class: 'card center' }, el('p', { class: 'muted' }, 'Opening your gift…')));
  try {
    const [val, h] = await Promise.all([api('/api/value/' + sym), holdings(conn, kp.publicKey)]);
    S.val = val; S.h = h;
    const stock = h.tokens.find((t) => t.mint === STOCKS[sym].mint);
    const usdc = h.tokens.find((t) => t.mint === USDC_MINT);
    S.stock = stock; S.usdc = usdc;
    if (stock?.raw > 0n || usdc?.raw > 0n) return view();
    return err('This gift has already been opened, or the sender took it back.');
  } catch (e) { err('We could not load the gift just now (' + e.message + '). Reload in a minute; nothing was lost.'); }
}

function when(val) {
  const d = val.close ? new Date(val.close.date + 'T12:00:00Z') : null;
  return d ? d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';
}
function chartSvg(points) {
  if (!points?.length) return '';
  const w = 320, h = 70, xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${(((p[0] - x0) / (x1 - x0 || 1)) * w).toFixed(1)},${(h - 6 - ((p[1] - y0) / (y1 - y0 || 1)) * (h - 12)).toFixed(1)}`).join(' ');
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', `0 0 ${w} ${h}`); s.setAttribute('class', 'spark'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', '30 day price');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p);
  return s;
}

function view() {
  const v = S.val, st = STOCKS[sym];
  const raw = S.stock?.raw ?? 0n;
  const kids = [];
  if (raw > 0n) {
    const sh = shares(raw, v.multiplier), usd = valueUsd(raw, v.pricePerRaw);
    kids.push(
      el('section', { class: 'card gift-card' },
        el('p', { class: 'eyebrow' }, link.kind === 'g' ? 'A gift for you' : 'Your holding'),
        el('h1', {}, `${fmtShares(sh)} of ${st.kind === 'fund share' ? 'an S&P 500 fund share' : (/^[AEIOU]/i.test(st.name) ? 'an ' : 'a ') + st.name + ' share'}`),
        el('p', { class: 'worth' }, 'worth ', el('b', {}, fmtUsd(usd))),
        v.close ? el('p', {}, `${st.name === 'S&P 500 fund' ? 'The fund (SPY)' : st.name} closed at `, el('b', {}, fmtUsd(v.close.price)), ` on ${st.exchange} on ${when(v)}.`, el('span', { class: 'muted small' }, ' ' + v.close.label)) : el('p', { class: 'muted' }, 'Close unavailable right now.'),
        el('p', { class: 'market ' + v.market }, v.market === 'open' ? 'The stock market is open now.' : `The stock market is shut right now. The value above is the latest price of this digital version, which trades all weekend and will move when Wall Street opens${v.close ? ' (last close shown above)' : ''}.`),
        chartSvg(v.chart30), v.chart30?.length ? el('p', { class: 'muted small' }, '30 days') : '',
        el('p', { class: 'muted small' }, 'Data provided by ', el('a', { href: 'https://www.coingecko.com', target: '_blank', rel: 'noopener noreferrer' }, 'CoinGecko')),
      ));
  }
  if (S.usdc?.raw > 0n) kids.push(el('section', { class: 'card' }, el('h2', {}, 'Dollars: ' + fromBaseUnits(S.usdc.raw, 6) + ' USDC'), el('p', { class: 'muted small' }, 'A digital dollar that always equals one US dollar.')));
  kids.push(el('section', { class: 'card' },
    el('div', { class: 'elig' }, el('b', {}, 'Before you open it'), el('p', {}, ELIGIBILITY_TEXT),
      el('label', { class: 'tick' }, el('input', { type: 'checkbox', id: 'tick', onchange: (e) => { S.ticked = e.target.checked; document.querySelectorAll('.act').forEach((b) => (b.disabled = !S.ticked)); } }), 'I am not in the United States, United Kingdom, Canada or Australia, or a sanctioned place, and I understand the issuer can pause, freeze or take back this token.')),
    el('div', { class: 'acts' },
      raw > 0n && link.kind === 'g' ? el('button', { class: 'act primary', disabled: true, onclick: keep }, 'Keep it') : '',
      raw > 0n ? el('button', { class: 'act', disabled: true, onclick: () => sendForm('stock') }, 'Move it to my own account') : '',
      raw > 0n ? el('button', { class: 'act', disabled: true, onclick: swap }, 'Turn it into dollars') : '',
      S.usdc?.raw > 0n ? el('button', { class: 'act', disabled: true, onclick: () => sendForm('usdc') }, 'Send the dollars out') : ''),
    el('p', { class: 'muted small', id: 'buffer' }, `This link also carries about ${fmtUsd((S.h.lamports / 1e9) * (v.solUsd || 0))} for fees, so you can move it to your own wallet, or sell it and send the dollars, without buying anything.`),
    el('p', { class: 'muted small' }, link.kind === 'g' ? `If nobody opens it, the sender can take it back after ${REFUND_DAYS} days. “Keep it” creates a new private link that only you hold; the sender can no longer reach it. The fee money in the link moves with it.` : 'This link is your account. Anyone who has it can spend what is in it. Keep it private.'),
    el('div', { id: 'out' })));
  say(...kids);
}
const out = (...k) => { const o = $('#out'); o.replaceChildren(...k); o.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
const busy = (m) => out(el('p', { class: 'muted' }, m));

function newLinkPanel(newKp, kind = 'w') {
  const l = location.origin + '/claim' + buildFragment({ key: b58.encode(newKp.secretKey), giver: newKp.publicKey.toBase58(), sym, kind });
  return { l, node: el('div', { class: 'newlink' }, el('b', {}, 'Your new private link'), el('p', {}, 'Save this link now. It is the only way back in: anyone who has it can spend what is in it, and if you lose it nobody can recover it.'),
    el('input', { class: 'link', readonly: true, value: l, onfocus: (e) => e.target.select() }),
    el('button', { class: 'primary', onclick: async () => { await navigator.clipboard.writeText(l); } }, 'Copy link')) };
}
// The one place a built transaction leaves the page. In example mode it is checked locally and stops here.
async function dispatch(built, what) {
  if (!EX) return keySendTx(kp, built);
  const d = describeTx(built, kp.publicKey);
  S.exampleLog = [...(S.exampleLog || []), { what, ...d }];
  return { example: true, ...d };
}
const exampleReport = (what) => el('div', { class: 'example-result' }, el('p', { class: 'ok' }, EXAMPLE_SENT + '.'),
  el('p', { class: 'muted small' }, `"${what}" was built as a real transaction: ` + (S.exampleLog || []).map((x) => `${x.instructions.length} steps (${[...new Set(x.instructions)].join(', ')}), ${x.bytes} bytes, ${x.signers} signer${x.signers === 1 ? '' : 's'}, ${x.fits ? 'fits' : 'too big for'} one transaction`).join('; ') + '. It was checked here, not simulated on the chain (the example account does not exist on mainnet), and never signed by a wallet or sent.'));
const rentTo = () => (link.kind === 'g' ? new PublicKey(link.giver) : null);
const leftoverTo = async (to) => { const lam = await chain.getBalance(kp.publicKey); const b = await buildSweepTx(chain, { from: kp.publicKey, to, lamports: lam }); if (b) await dispatch(b, 'Move leftover fee money'); };

async function keep() {
  try {
    const nk = Keypair.generate(); const { l, node } = newLinkPanel(nk);
    if (EX) busy('Building…'); else out(node, el('p', { class: 'muted', id: 'st' }, 'Moving it to your new link… do not close this page.'));
    document.querySelectorAll('.act').forEach((b) => (b.disabled = true));
    const built = await buildKeepTx(chain, { claim: kp.publicKey, sym, rawAmount: S.stock.raw, newOwner: nk.publicKey, rentTo: kp.publicKey });
    await dispatch(built, 'Keep it');
    await leftoverTo(nk.publicKey);
    if (EX) return out(exampleReport('Keep it'));
    $('#st').textContent = 'Done. It is yours now. Only the new link opens it.';
    history.replaceState(null, '', l.slice(l.indexOf('/claim')));
  } catch (e) { out(el('p', { class: 'warn' }, 'That did not go through: ' + e.message + ' Your gift is still in the original link; nothing was lost.')); document.querySelectorAll('.act').forEach((b) => (b.disabled = !S.ticked)); }
}

function sendForm(kind) {
  const inp = el('input', { class: 'link', placeholder: 'Paste the address of your account', value: EX ? Keypair.generate().publicKey.toBase58() : '', spellcheck: 'false', autocomplete: 'off' });
  const wallets = EX ? [] : listWallets(); // example mode never lists or connects a wallet
  out(el('div', { class: 'form' }, el('b', {}, kind === 'usdc' ? 'Send the dollars to' : 'Move it to'), inp,
    wallets.length ? el('div', { class: 'row wrap' }, wallets.map((w) => el('button', { class: 'ghost', onclick: async () => { try { inp.value = (await connectWallet(w)).address; } catch (e) { inp.value = ''; } } }, 'Use ' + w.name))) : '',
    el('button', { class: 'primary', onclick: () => doSend(kind, inp.value.trim()) }, 'Send it')));
}
async function doSend(kind, addr) {
  try {
    let dest; try { dest = new PublicKey(addr); if (!PublicKey.isOnCurve(dest.toBytes())) throw 0; } catch { throw new Error('That does not look like an account address. Use the button for your wallet, or paste the address.'); }
    if (dest.equals(kp.publicKey)) throw new Error('That is this link itself.');
    busy('Sending…');
    const rt = rentRecipient(link.kind, link.giver, kp.publicKey);
    const built = kind === 'usdc' ? await buildSendUsdcTx(chain, { owner: kp.publicKey, dest, rawAmount: S.usdc.raw, rentTo: rt }) : await buildSendTx(chain, { claim: kp.publicKey, sym, rawAmount: S.stock.raw, dest, rentTo: rt });
    await dispatch(built, kind === 'usdc' ? 'Send the dollars out' : 'Move it to my own account');
    await leftoverTo(link.kind === 'g' ? new PublicKey(link.giver) : dest).catch((e) => { if (EX) throw e; });
    if (EX) { document.querySelectorAll('.act').forEach((b) => (b.disabled = true)); return out(exampleReport('Move it to my own account')); }
    out(el('p', { class: 'ok' }, 'Sent to ' + short(dest.toBase58()) + '. It is in your account now.'));
    document.querySelectorAll('.act').forEach((b) => (b.disabled = true));
  } catch (e) { out(el('p', { class: 'warn' }, e.message)); }
}

async function swap() {
  try {
    const nk = Keypair.generate(); const { node } = newLinkPanel(nk);
    const q = await jupQuote(STOCKS[sym].mint, USDC_MINT, S.stock.raw.toString());
    const usd = Number(q.outAmount) / 1e6;
    const lossPct = (1 - usd / valueUsd(S.stock.raw, S.val.pricePerRaw)) * 100;
    if (lossPct > 3) throw new Error(`The dollar price is ${lossPct.toFixed(1)}% under the market price right now. Try again in a minute.`);
    if (EX) busy(`Building the swap to about ${fmtUsd(usd)}…`); else out(node, el('p', { class: 'muted', id: 'st' }, `Turning it into about ${fmtUsd(usd)}… do not close this page.`));
    document.querySelectorAll('.act').forEach((b) => (b.disabled = true));
    const swapIx = await jupSwapIx(q, kp.publicKey.toBase58(), ataOf(USDC_MINT, nk.publicKey).toBase58());
    if (swapIx.error) throw new Error('swap route: ' + swapIx.error);
    const built = await buildSwapTx(chain, { claim: kp.publicKey, sym, swapIx, lookups: await jupLookupTables(chain, swapIx.addressLookupTableAddresses), rentTo: rentTo() ?? nk.publicKey, newOwner: nk.publicKey });
    await dispatch(built, 'Turn it into dollars');
    await leftoverTo(nk.publicKey).catch((e) => { if (EX) throw e; });
    if (EX) { document.querySelectorAll('.act').forEach((b) => (b.disabled = true)); return out(exampleReport('Turn it into dollars')); }
    $('#st').textContent = `Done: about ${fmtUsd(usd)} in dollars (USDC), held by the new link. Save it.`;
    history.replaceState(null, '', node.querySelector('input').value.slice(location.origin.length));
  } catch (e) { out(el('p', { class: 'warn' }, 'That did not go through: ' + e.message + ' Your gift is still in the original link.')); document.querySelectorAll('.act').forEach((b) => (b.disabled = !S.ticked)); }
}

main();
