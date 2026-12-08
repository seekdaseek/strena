import { STOCKS, USDC_MINT, WSOL_MINT, MIN_GIFT_USD, MAX_GIFT_USD, KEY_DOMAIN, hostAllowed, MAX_LOSS_PCT, REFUND_DAYS, CLAIM_LAMPORTS, shares, valueUsd, fmtShares, fmtUsd, buildFragment, symbolForMint } from '../lib/core.js';
import { GIFT_KEY_MESSAGE, deriveMaster, deriveClaimKeypair, ataOf, buildFundTx, buildRefundTx, jupLookupTables, holdings, refundDecision } from '../lib/tx.js';
import { $, el, conn, api, b58, jupQuote, jupSwapIx, listWallets, onWalletsChange, connectWallet, signMessage, walletSendTx, short, ELIGIBILITY_TEXT, PublicKey } from './common.js';

/* eslint-disable no-undef */
const DEV_HOSTS = typeof STRENA_DEV_HOSTS === 'undefined' ? [] : STRENA_DEV_HOSTS; // empty in the production build
const S = { session: null, master: null, sym: 'AAPLx', usd: 20, pay: 'USDC', ctx: null, quote: null, busy: false };
const ATA_RENT_LAMPORTS = 1_560_000; // Token-2022 account with the xStock extensions (about 179 bytes); shown as an estimate

const stockNames = { AAPLx: ['Apple', 'a slice of Apple'], NVDAx: ['Nvidia', 'a slice of Nvidia'], SPYx: ['S&P 500 fund', 'a slice of the S&P 500'] };

function render() {
  const root = $('#app'); root.replaceChildren();
  root.append(stepWallet(), stepPick(), stepCheck(), stepResult(), stepGifts());
}
const card = (n, title, ...kids) => el('section', { class: 'card' }, el('h2', {}, el('span', { class: 'n' }, n), title), ...kids);

function stepWallet() {
  const s = S.session;
  if (s) return card('1', 'Your wallet', el('p', { class: 'row' }, el('span', { class: 'pill ok' }, '● ' + s.wallet.name), el('code', {}, short(s.address)), el('button', { class: 'ghost', onclick: () => { S.session = null; S.master = null; render(); } }, 'Disconnect')));
  const ws = listWallets();
  return card('1', 'Connect your wallet',
    el('p', { class: 'muted' }, 'You pay from your Solana wallet. Your friend needs nothing.'),
    ws.length ? el('div', { class: 'wallets' }, ws.map((w) => el('button', { class: 'wallet', onclick: async () => { try { S.session = await connectWallet(w); render(); } catch (e) { toast(e.message); } } }, el('img', { src: w.icon, alt: '', width: 22, height: 22 }), w.name)))
      : el('p', { class: 'muted' }, 'No Solana wallet found in this browser. Install Phantom, Solflare or Backpack, or open this page on a Seeker or Android phone with a wallet app.'));
}

function stepPick() {
  const chips = [5, 10, 20, 50];
  return card('2', 'Pick the gift',
    el('div', { class: 'stocks' }, Object.keys(STOCKS).map((k) => el('button', { class: 'stock' + (S.sym === k ? ' on' : ''), onclick: () => { S.sym = k; S.quote = null; render(); } }, el('b', {}, stockNames[k][0]), el('small', {}, STOCKS[k].ticker + ' · ' + STOCKS[k].exchange)))),
    el('div', { class: 'row wrap' }, chips.map((c) => el('button', { class: 'chip' + (S.usd === c ? ' on' : ''), onclick: () => { S.usd = c; S.quote = null; render(); } }, '$' + c)),
      el('label', { class: 'amt' }, '$', el('input', { type: 'number', min: MIN_GIFT_USD, max: MAX_GIFT_USD, step: '1', value: S.usd, oninput: (e) => { S.usd = Number(e.target.value); S.quote = null; $('#quoteBtn').disabled = !validAmount(); } }))),
    el('p', { class: 'muted small' }, `$${MIN_GIFT_USD} to $${MAX_GIFT_USD}. Paid in`, ' ', ...['USDC', 'SOL'].map((p) => el('button', { class: 'chip sm' + (S.pay === p ? ' on' : ''), onclick: () => { S.pay = p; S.quote = null; render(); } }, p))),
    el('button', { id: 'quoteBtn', class: 'primary', disabled: !S.session || !validAmount(), onclick: getQuote }, S.session ? 'Check the price' : 'Connect a wallet first'));
}
const validAmount = () => Number.isFinite(S.usd) && S.usd >= MIN_GIFT_USD && S.usd <= MAX_GIFT_USD;

async function getQuote() {
  try {
    setBusy(true);
    const st = STOCKS[S.sym];
    const ctx = await api('/api/quote-ctx');
    const price = ctx.perRaw[st.mint];
    const inMint = S.pay === 'SOL' ? WSOL_MINT : USDC_MINT;
    const amount = S.pay === 'SOL' ? Math.round((S.usd / ctx.solUsd) * 1e9) : S.usd * 1e6;
    const quote = await jupQuote(inMint, st.mint, amount);
    const out = BigInt(quote.outAmount);
    const got = valueUsd(out, price); // value of what arrives at the CoinGecko price
    const paidUsd = S.pay === 'SOL' ? (amount / 1e9) * ctx.solUsd : S.usd;
    const lossPct = (1 - got / paidUsd) * 100;
    const val = await api('/api/value/' + S.sym);
    S.ctx = ctx; S.val = val; S.quote = { quote, out, got, paidUsd, lossPct, amount, inMint };
    setBusy(false); render();
  } catch (e) { setBusy(false); toast(e.message); }
}

function stepCheck() {
  const q = S.quote;
  if (!q) return card('3', 'Check and pay', el('p', { class: 'muted' }, 'Pick a gift and check the price first.'));
  const sh = shares(q.out, S.val.multiplier);
  const dep = (ATA_RENT_LAMPORTS / 1e9) * S.ctx.solUsd, bud = (CLAIM_LAMPORTS / 1e9) * S.ctx.solUsd;
  const tooLossy = q.lossPct > MAX_LOSS_PCT;
  const row = (a, b, cls = '') => el('div', { class: 'line ' + cls }, el('span', {}, a), el('b', {}, b));
  return card('3', 'Check and pay',
    el('div', { class: 'quote' },
      row('Your friend gets', `${fmtShares(sh)} of ${STOCKS[S.sym].name === 'S&P 500 fund' ? 'an S&P 500 fund share' : (/^[AEIOU]/i.test(STOCKS[S.sym].name) ? 'an ' : 'a ') + STOCKS[S.sym].name + ' share'}`),
      row('Worth at today’s price', fmtUsd(q.got)),
      row('You pay', `${S.pay === 'SOL' ? (q.amount / 1e9).toFixed(4) + ' SOL' : S.usd + ' USDC'} (${fmtUsd(q.paidUsd)})`),
      row('Price difference vs CoinGecko', (q.lossPct <= 0 ? 'none (' + (-q.lossPct).toFixed(2) + '% better)' : q.lossPct.toFixed(2) + '% (' + fmtUsd(q.paidUsd - q.got) + ')'), tooLossy ? 'bad' : ''),
      row('Gift account deposit, returned on refund or send', '≈ ' + fmtUsd(dep)),
      row('Fees budget inside the gift, leftover goes back to you', '≈ ' + fmtUsd(bud)),
      el('p', { class: 'muted small' }, 'Data provided by ', el('a', { href: 'https://www.coingecko.com', target: '_blank', rel: 'noopener noreferrer' }, 'CoinGecko'), '. Price per share ', fmtUsd(S.val.sharePrice), '. Unclaimed gifts can be returned to you after ', REFUND_DAYS, ' days.')),
    tooLossy ? el('p', { class: 'warn' }, `This price is more than ${MAX_LOSS_PCT}% worse than the market price, so strena will not fund it. Try again in a minute or pick a smaller amount.`) : '',
    el('div', { class: 'elig' }, el('b', {}, 'Who may receive this'), el('p', {}, ELIGIBILITY_TEXT),
      el('label', { class: 'tick' }, el('input', { type: 'checkbox', id: 'eligGiver', onchange: (e) => { $('#payBtn').disabled = !e.target.checked || tooLossy; } }), 'I confirm my friend is not in one of those places and I accept that the issuer can pause, freeze or take back the token.')),
    el('button', { id: 'payBtn', class: 'primary', disabled: true, onclick: fund }, 'Sign and create the gift link'));
}

async function ensureMaster() {
  if (S.master) return S.master;
  if (!hostAllowed(location.host, { devHosts: DEV_HOSTS })) throw new Error(`For your safety strena only asks for this signature on ${KEY_DOMAIN}. You are on ${location.host}. Go to https://${KEY_DOMAIN}.`);
  const msg = GIFT_KEY_MESSAGE(S.session.address);
  const sig = await signMessage(S.session, msg);
  S.master = await deriveMaster(sig, msg);
  return S.master;
}
const nextIndex = () => Number(localStorage.getItem('strena:next:' + S.session.address) || 0);

async function fund() {
  try {
    setBusy(true);
    const master = await ensureMaster();
    const used = await scanGifts(master); // never reuse an index that already holds a gift
    const index = Math.max(nextIndex(), used.length ? Math.max(...used.map((g) => g.index)) + 1 : 0);
    const claim = await deriveClaimKeypair(master, index);
    const st = STOCKS[S.sym], q = S.quote;
    // re-quote right before signing so the price is fresh
    const fresh = await jupQuote(q.inMint, st.mint, q.amount);
    const lossFresh = (1 - valueUsd(BigInt(fresh.outAmount), S.ctx.perRaw[st.mint]) / q.paidUsd) * 100;
    if (lossFresh > MAX_LOSS_PCT) throw new Error(`The price moved: now ${lossFresh.toFixed(2)}% worse than market. Nothing was spent. Check the price again.`);
    const swapIx = await jupSwapIx(fresh, S.session.address, ataOf(st.mint, claim.publicKey).toBase58());
    if (swapIx.error) throw new Error('swap route: ' + swapIx.error);
    const lookups = await jupLookupTables(conn, swapIx.addressLookupTableAddresses);
    const built = await buildFundTx(conn, { giver: S.session.address, sym: S.sym, claim: claim.publicKey, swapIx, lookups });
    const sig = await walletSendTx(S.session, built.tx, built.lastValidBlockHeight);
    localStorage.setItem('strena:next:' + S.session.address, String(index + 1));
    const link = location.origin + '/claim' + buildFragment({ key: b58.encode(claim.secretKey), giver: S.session.address, sym: S.sym });
    S.result = { link, sig, sym: S.sym, usd: q.paidUsd };
    S.quote = null; setBusy(false); render();
  } catch (e) { setBusy(false); toast(e.message); }
}

function stepResult() {
  const r = S.result; if (!r) return '';
  return el('section', { class: 'card done' }, el('h2', {}, 'Your gift is ready'),
    el('p', {}, 'Send this link to your friend. Anyone with the link can open the gift, so send it only to them.'),
    el('input', { class: 'link', readonly: true, value: r.link, onfocus: (e) => e.target.select() }),
    el('div', { class: 'row' }, el('button', { class: 'primary', onclick: async () => { await navigator.clipboard.writeText(r.link); toast('Copied'); } }, 'Copy link'),
      el('a', { class: 'ghost', href: 'https://solscan.io/tx/' + r.sig, target: '_blank', rel: 'noopener noreferrer' }, 'See the transaction')),
    el('p', { class: 'muted small' }, 'You can find this gift again under My gifts below, even if you lose the link: it is rebuilt from your wallet.'));
}

// ---- my gifts -----------------------------------------------------------------------------------------------------------
async function scanGifts(master) {
  const found = []; let miss = 0;
  const hint = nextIndex();
  for (let i = 0; miss < 6 || i < hint; i++) {
    const kp = await deriveClaimKeypair(master, i);
    const infos = await conn.getMultipleAccountsInfo([kp.publicKey, ...Object.values(STOCKS).map((s) => ataOf(s.mint, kp.publicKey))]);
    const idx = infos.slice(1).findIndex((x) => x);
    if (idx >= 0) {
      const sym = Object.keys(STOCKS)[idx]; const data = infos[idx + 1].data;
      const raw = new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(64, true);
      found.push({ index: i, sym, raw, lamports: infos[0]?.lamports ?? 0, kp });
      miss = 0;
    } else if (infos[0]) { found.push({ index: i, sym: null, raw: null, lamports: infos[0].lamports, kp }); miss = 0; } else miss++;
    if (i > 200) break;
  }
  return found;
}
async function giftAgeDays(kp, sym) {
  const ata = ataOf(STOCKS[sym].mint, kp.publicKey);
  const sigs = await conn.getSignaturesForAddress(ata, { limit: 1000 });
  const oldest = sigs[sigs.length - 1];
  return oldest?.blockTime ? (Date.now() / 1000 - oldest.blockTime) / 86400 : 0;
}

function stepGifts() {
  const box = el('section', { class: 'card', id: 'gifts' }, el('h2', {}, 'My gifts'));
  if (!S.session) { box.append(el('p', { class: 'muted' }, 'Connect a wallet to see gifts you sent that are still waiting.')); return box; }
  box.append(el('button', { class: 'ghost', onclick: loadGifts }, S.gifts ? 'Refresh' : 'Find my gifts'));
  if (S.gifts) {
    if (!S.gifts.length) box.append(el('p', { class: 'muted' }, 'No gifts found.'));
    for (const g of S.gifts) {
      const live = g.raw && g.raw > 0n;
      box.append(el('div', { class: 'gift' }, el('div', {}, el('b', {}, g.sym ? (live ? `${fmtShares(shares(g.raw, g.mult ?? 1))} ${STOCKS[g.sym].name}` : STOCKS[g.sym].name + ' (empty)') : 'Gift account (empty)'),
        el('small', { class: 'muted' }, live ? ` unclaimed · ${g.age.toFixed(1)} days old` : ' already claimed or returned')),
        el('div', { class: 'row' },
          live ? el('button', { class: 'ghost', onclick: async () => { const c = location.origin + '/claim' + buildFragment({ key: b58.encode(g.kp.secretKey), giver: S.session.address, sym: g.sym }); await navigator.clipboard.writeText(c); toast('Link copied'); } }, 'Copy link') : '',
          el('button', { class: 'ghost', onclick: () => refund(g) }, 'Return to me'))));
    }
  }
  return box;
}
async function loadGifts() {
  try {
    setBusy(true);
    const master = await ensureMaster();
    const gifts = await scanGifts(master);
    for (const g of gifts) {
      if (g.sym) { g.mult = (await api('/api/value/' + g.sym)).multiplier; if (g.raw > 0n) g.age = await giftAgeDays(g.kp, g.sym); }
    }
    S.gifts = gifts; setBusy(false); render();
  } catch (e) { setBusy(false); toast(e.message); }
}
async function refund(g) {
  try {
    setBusy(true);
    // re-read from the chain right now: a claim that happened since the list was loaded must stop the refund
    const infos = g.sym ? await conn.getMultipleAccountsInfo([ataOf(STOCKS[g.sym].mint, g.kp.publicKey)]) : [null];
    const d = infos[0]?.data;
    const raw = d ? new DataView(d.buffer, d.byteOffset, d.byteLength).getBigUint64(64, true) : null;
    const age = raw && raw > 0n ? await giftAgeDays(g.kp, g.sym) : 0;
    const dec = refundDecision({ raw, ageDays: age, refundDays: REFUND_DAYS });
    if (!dec.ok) throw new Error(dec.why);
    const lam = await conn.getBalance(g.kp.publicKey);
    const built = await buildRefundTx(conn, { giver: S.session.address, claim: g.kp.publicKey, sym: g.sym, rawAmount: raw, claimLamports: lam });
    built.tx.sign([g.kp]);
    await walletSendTx(S.session, built.tx, built.lastValidBlockHeight);
    toast('Returned to your wallet'); S.gifts = null; setBusy(false); await loadGifts();
  } catch (e) { setBusy(false); toast(e.message); }
}

// ---- ui bits ------------------------------------------------------------------------------------------------------------------
function setBusy(b) { S.busy = b; document.body.classList.toggle('busy', b); }
let tt; function toast(m) { let t = $('#toast'); if (!t) { t = el('div', { id: 'toast', role: 'status' }); document.body.append(t); } t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 7000); }

onWalletsChange(() => { if (!S.session) render(); });
render();
