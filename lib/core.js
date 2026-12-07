// strena core: pure functions shared by server, browser and tests. No network, no Solana SDK.

export const DECIMALS = 8;
export const RAW = 10n ** 8n;

// Pinned mints (Token-2022, 8 decimals). Same-symbol impostors exist; only these three are accepted.
export const STOCKS = {
  AAPLx: { mint: 'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp', name: 'Apple', ticker: 'AAPL', rwaId: 'apple', exchange: 'Nasdaq', kind: 'share' },
  NVDAx: { mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh', name: 'Nvidia', ticker: 'NVDA', rwaId: 'nvidia', exchange: 'Nasdaq', kind: 'share' },
  SPYx: { mint: 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W', name: 'S&P 500 fund', ticker: 'SPY', rwaId: 'spdr-s-p-500-etf-trust', exchange: 'NYSE Arca', kind: 'fund share' },
};
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const WSOL_MINT = 'So11111111111111111111111111111111111111112';
export const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

export const MIN_GIFT_USD = 5;
export const MAX_GIFT_USD = 50;
export const REFUND_DAYS = 14;
// SOL the gift account carries so the receiver can claim without owning any SOL. Found on the mainnet fork: Turn-into-USDC needs
// two token accounts at 2,039,280 lamports each (Jupiter creates one for the gift key, we create the receiver's) plus fees.
// Everything left over, and the closed accounts' deposits, goes back to the giver.
export const CLAIM_LAMPORTS = 4_600_000;
export const MAX_LOSS_PCT = 2; // refuse to fund a gift when the quote is worse than this vs the CoinGecko price
export const CLOSE_SANITY_PCT = 3;

// Gift keys are derived from a wallet signature over a domain-bound message. The giver page refuses to ask for it
// anywhere but the real domain, so a look-alike site cannot collect the signature that rebuilds the gift keys.
export const KEY_DOMAIN = 'strena.ochinimus.app';
export const KEY_VERSION = 1;
export function hostAllowed(host, { devHosts = [] } = {}) {
  return host === KEY_DOMAIN || devHosts.includes(host);
}

export function symbolForMint(mint) {
  for (const [sym, s] of Object.entries(STOCKS)) if (s.mint === mint) return sym;
  return null;
}
// Accept a pinned symbol OR a pinned mint, nothing else. A same-symbol impostor mint is rejected.
export function resolveStock(input) {
  if (typeof input !== 'string') throw new Error('unknown stock');
  if (Object.prototype.hasOwnProperty.call(STOCKS, input)) return { sym: input, ...STOCKS[input] };
  const sym = symbolForMint(input);
  if (sym) return { sym, ...STOCKS[sym] };
  throw new Error('unknown stock: only the three pinned xStock mints are accepted');
}

// ---- amounts -------------------------------------------------------------------------------
// Scaled UI amount: shares = raw / 1e8 * multiplier. CoinGecko/Jupiter price is per RAW token
// (= stock price * multiplier), so value = raw / 1e8 * pricePerRaw, equal to shares * stockPrice.
export function effectiveMultiplier(cfg, nowSec = Math.floor(Date.now() / 1000)) {
  const eff = Number(cfg.newMultiplierEffectiveTimestamp ?? 0);
  const m = nowSec >= eff && cfg.newMultiplier != null ? cfg.newMultiplier : cfg.multiplier;
  const v = Number(m);
  if (!(v > 0.5 && v < 2)) throw new Error('implausible multiplier');
  return v;
}
export function rawToUiRaw(raw) { return Number(BigInt(raw)) / 1e8; } // token units without the multiplier
export function shares(raw, multiplier) { return rawToUiRaw(raw) * multiplier; }
export function valueUsd(raw, pricePerRaw) { return rawToUiRaw(raw) * pricePerRaw; }
export function sharePriceUsd(pricePerRaw, multiplier) { return pricePerRaw / multiplier; }

// Decimal string -> base units without float drift. decimals 6 (USDC) or 8 (xStocks).
export function toBaseUnits(str, decimals) {
  const m = /^(\d+)(?:\.(\d*))?$/.exec(String(str).trim());
  if (!m) throw new Error('bad amount');
  const frac = (m[2] ?? '').padEnd(decimals, '0');
  if (frac.length > decimals && /[1-9]/.test(frac.slice(decimals))) throw new Error('too many decimals');
  return BigInt(m[1]) * 10n ** BigInt(decimals) + BigInt(frac.slice(0, decimals) || '0');
}
export function fromBaseUnits(base, decimals) {
  const b = BigInt(base), d = 10n ** BigInt(decimals);
  const frac = (b % d).toString().padStart(decimals, '0').replace(/0+$/, '');
  return `${b / d}${frac ? '.' + frac : ''}`;
}
export function fmtShares(x) {
  if (x >= 1) return String(Number(x.toFixed(3)));
  return String(Number(x.toPrecision(2)));
}
export const fmtUsd = (x) => '$' + x.toFixed(2);

// ---- close sanity (condition 1) --------------------------------------------------------------
// The Alpaca 16:00 ET close is shown only if it agrees within 3% with CoinGecko onchain price / multiplier.
export function closeIsSane(closeUsd, pricePerRaw, multiplier, tolPct = CLOSE_SANITY_PCT) {
  if (!(closeUsd > 0) || !(pricePerRaw > 0) || !(multiplier > 0)) return false;
  const ref = pricePerRaw / multiplier;
  return Math.abs(closeUsd / ref - 1) * 100 <= tolPct;
}

// ---- New York market clock ---------------------------------------------------------------------
const NY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });
export function nyParts(ms) {
  const o = {};
  for (const p of NY.formatToParts(new Date(ms))) o[p.type] = p.value;
  return { date: `${o.year}-${o.month}-${o.day}`, h: +o.hour, m: +o.minute, dow: o.weekday, mins: +o.hour * 60 + +o.minute };
}
// Full US market holidays and early closes in the judging window (NYSE/Nasdaq calendar, not exhaustive).
export const HOLIDAYS = new Set(['2026-12-25', '2027-01-01', '2027-01-18', '2027-02-15']);
export const EARLY_CLOSE = new Set(['2026-12-24']); // 13:00 ET
export function isTradingDay(date, dow) { return dow !== 'Sat' && dow !== 'Sun' && !HOLIDAYS.has(date); }
export function marketStatus(ms = Date.now()) {
  const n = nyParts(ms);
  const closeMin = EARLY_CLOSE.has(n.date) ? 13 * 60 : 16 * 60;
  const open = isTradingDay(n.date, n.dow) && n.mins >= 9 * 60 + 30 && n.mins < closeMin;
  return { open, ny: n };
}
// Calendar date (YYYY-MM-DD, New York) of the most recent regular-session close at or before ms.
export function lastCloseDate(ms = Date.now()) {
  let t = ms;
  for (let i = 0; i < 10; i++) {
    const n = nyParts(t);
    const closeMin = EARLY_CLOSE.has(n.date) ? 13 * 60 : 16 * 60;
    if (isTradingDay(n.date, n.dow) && n.mins >= closeMin) return n.date;
    // step back to 23:59 NY of the previous day
    t -= (n.mins + 1) * 60_000;
  }
  return null;
}

// ---- gift link fragment ----------------------------------------------------------------------------
// #k=<secret key base58>&g=<giver pubkey>&s=<AAPLx|...>&t=<g|w>   (never sent to a server: fragments are not)
export function buildFragment({ key, giver, sym, kind = 'g' }) {
  resolveStock(sym);
  return `#k=${key}&g=${giver}&s=${sym}&t=${kind}`;
}
export function parseFragment(hash) {
  const h = String(hash || '').replace(/^#/, '');
  const p = Object.fromEntries(new URLSearchParams(h));
  const b58 = /^[1-9A-HJ-NP-Za-km-z]{32,90}$/;
  if (!p.k || !b58.test(p.k)) throw new Error('This link is incomplete or damaged.');
  if (!p.g || !b58.test(p.g) || p.g.length > 44) throw new Error('This link is incomplete or damaged.');
  const stock = resolveStock(p.s); // throws on impostor
  const kind = p.t === 'w' ? 'w' : 'g';
  return { key: p.k, giver: p.g, sym: stock.sym, kind };
}

// ---- cost preview (giver side) ------------------------------------------------------------------------
export function giftCosts({ amountUsd, lossPct, solUsd, ataRentLamports }) {
  const claimSol = CLAIM_LAMPORTS / 1e9;
  const rentSol = ataRentLamports / 1e9;
  return {
    stockUsd: amountUsd,
    lossUsd: Math.max(0, (amountUsd * lossPct) / 100),
    refundableDepositUsd: rentSol * solUsd,
    claimBudgetUsd: claimSol * solUsd,
    totalUsd: amountUsd + (rentSol + claimSol) * solUsd,
  };
}
