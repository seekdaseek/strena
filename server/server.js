// strena server: CoinGecko proxy (key stays here), Jupiter + RPC pass-through allowlists, close reader, static files.
// It never stores or sees a claim key: gift links carry the key only in the URL fragment, which browsers do not send.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STOCKS, USDC_MINT, WSOL_MINT, effectiveMultiplier, closeIsSane, marketStatus, resolveStock } from '../lib/core.js';
import { readClose } from './close.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3050);
const CG = process.env.COINGECKO_BASE || 'https://pro-api.coingecko.com/api/v3';
const CG_KEY = process.env.COINGECKO_API_KEY || '';
const RPC = process.env.RPC_URL || 'https://api.mainnet-beta.solana.com';
const JUP = process.env.JUPITER_BASE || 'https://lite-api.jup.ag/swap/v1';
const CLOSE_DB = process.env.CLOSE_DB || path.join(ROOT, 'data', 'pegwatch.backup.db');
const MINTS = Object.values(STOCKS).map((s) => s.mint);
const RPC_ALLOW = new Set(['getAccountInfo', 'getMultipleAccounts', 'getBalance', 'getLatestBlockhash', 'getMinimumBalanceForRentExemption', 'sendTransaction', 'simulateTransaction', 'getSignatureStatuses', 'getSignaturesForAddress', 'getTransaction', 'getTokenAccountBalance', 'getFeeForMessage', 'getBlockHeight', 'isBlockhashValid']);

// ---- tiny rate limiter (per IP, token bucket) -----------------------------------------------------------
const buckets = new Map();
function allow(ip, cost = 1, cap = 120, perSec = 2) {
  const now = Date.now();
  const b = buckets.get(ip) || { t: now, n: cap };
  b.n = Math.min(cap, b.n + ((now - b.t) / 1000) * perSec); b.t = now;
  if (b.n < cost) { buckets.set(ip, b); return false; }
  b.n -= cost; buckets.set(ip, b); return true;
}
setInterval(() => { const cut = Date.now() - 600_000; for (const [k, v] of buckets) if (v.t < cut) buckets.delete(k); }, 60_000).unref();

// ---- cached upstream fetches ---------------------------------------------------------------------------
const cache = new Map();
async function cached(key, ttlMs, fn) {
  const h = cache.get(key);
  if (h && Date.now() - h.t < ttlMs) return h.v;
  if (h?.p) return h.p;
  const p = fn().then((v) => { cache.set(key, { t: Date.now(), v }); return v; }, (e) => { cache.delete(key); throw e; });
  cache.set(key, { t: h?.t ?? 0, v: h?.v, p });
  return p;
}
async function cg(p) {
  if (!CG_KEY) throw Object.assign(new Error('CoinGecko key not configured'), { status: 503 });
  const r = await fetch(CG + p, { headers: { 'x-cg-pro-api-key': CG_KEY, accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Object.assign(new Error('coingecko ' + r.status), { status: 502 });
  return r.json();
}
const rpc = async (method, params) => {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15000) });
  const j = await r.json();
  if (j.error) throw new Error('rpc ' + j.error.message);
  return j.result;
};

async function mintMultiplier(mint) {
  return cached('mult:' + mint, 60_000, async () => {
    const v = (await rpc('getAccountInfo', [mint, { encoding: 'jsonParsed' }])).value;
    const ext = v?.data?.parsed?.info?.extensions?.find((e) => e.extension === 'scaledUiAmountConfig');
    if (!ext) throw new Error('mint has no scaled UI config');
    return { ...ext.state, paused: v.data.parsed.info.extensions.find((e) => e.extension === 'pausableConfig')?.state?.paused ?? null };
  });
}
const prices = () => cached('prices', 30_000, async () => {
  const [onchain, sol] = await Promise.all([
    cg(`/onchain/simple/networks/solana/token_price/${MINTS.join(',')}`),
    cg('/simple/price?ids=solana&vs_currencies=usd'),
  ]);
  const tp = onchain.data?.attributes?.token_prices ?? {};
  return { at: Date.now(), perRaw: Object.fromEntries(MINTS.map((m) => [m, Number(tp[m])])), solUsd: sol.solana?.usd };
});
const chart30 = (rwaId) => cached('chart:' + rwaId, 600_000, async () => {
  const j = await cg(`/rwas/${encodeURIComponent(rwaId)}/market_chart?days=30&interval=daily`);
  return (j.tokenized_prices ?? []).map(([t, p]) => [t, p]);
});

// ---- routes ---------------------------------------------------------------------------------------------------
async function valueCard(sym) {
  const s = resolveStock(sym);
  const [pr, mc] = await Promise.all([prices(), mintMultiplier(s.mint)]);
  const mult = effectiveMultiplier(mc);
  const perRaw = pr.perRaw[s.mint];
  if (!(perRaw > 0)) throw Object.assign(new Error('no price'), { status: 502 });
  let close = null, closeNote = 'close unavailable';
  try {
    const c = readClose(CLOSE_DB, s.sym);
    // sanity: the close must agree with the onchain price AT the close (same pegwatch tick) / multiplier, so a real Monday move never hides it
    if (c && c.onchain && closeIsSane(c.price, c.onchain, mult)) { close = { price: c.price, date: c.date, at: c.at, label: `${s.exchange === 'Nasdaq' ? 'Nasdaq' : s.exchange} close via Alpaca` }; closeNote = null; }
  } catch { /* backup missing or unreadable: hide the close */ }
  let chart = [];
  try { chart = await chart30(s.rwaId); } catch { /* optional */ }
  return {
    sym: s.sym, mint: s.mint, name: s.name, ticker: s.ticker, exchange: s.exchange, kind: s.kind,
    multiplier: mult, paused: mc.paused, pricePerRaw: perRaw, sharePrice: perRaw / mult, solUsd: pr.solUsd,
    close, closeNote, market: marketStatus().open ? 'open' : 'closed', chart30: chart,
    attribution: 'Data provided by CoinGecko', attributionUrl: 'https://www.coingecko.com', priceAt: pr.at,
  };
}

async function readBody(req, max = 200_000) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw Object.assign(new Error('too large'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}
const okMint = (x) => x === USDC_MINT || x === WSOL_MINT || MINTS.includes(x);
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
async function readJson(req) {
  let v; try { v = JSON.parse(await readBody(req)); } catch (e) { if (e.status) throw e; throw Object.assign(new Error('body is not valid JSON'), { status: 400 }); }
  return v;
}
const send = (res, code, obj, extra = {}) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra }); res.end(JSON.stringify(obj)); };

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const SEC = {
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' http://localhost ws://localhost:*; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

export function makeServer() {
  return http.createServer(async (req, res) => {
    const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '?';
    const url = new URL(req.url, 'http://x');
    if (process.env.STRENA_TRACE === '1') console.log('TRACE ' + JSON.stringify({ m: req.method, u: req.url, ref: req.headers.referer || '', h: req.headers }));
    try {
      if (url.pathname.startsWith('/api/') || url.pathname === '/rpc') {
        if (!allow(ip)) return send(res, 429, { error: 'slow down' }, { 'retry-after': '5' });
      }
      if (url.pathname === '/api/health') return send(res, 200, { ok: true, cgKey: !!CG_KEY, closeDb: fs.existsSync(CLOSE_DB), trace: process.env.STRENA_TRACE === '1' });
      let m;
      if ((m = /^\/api\/value\/([A-Za-z0-9]+)$/.exec(url.pathname))) return send(res, 200, await valueCard(m[1]));
      if (url.pathname === '/api/quote-ctx') { const pr = await prices(); return send(res, 200, { solUsd: pr.solUsd, perRaw: pr.perRaw, attribution: 'Data provided by CoinGecko', attributionUrl: 'https://www.coingecko.com' }); }
      if (url.pathname === '/rpc' && req.method === 'POST') {
        const body = await readJson(req);
        const calls = Array.isArray(body) ? body : [body];
        if (calls.length > 5 || calls.some((c) => !c || typeof c !== 'object' || !RPC_ALLOW.has(c.method))) return send(res, 403, { error: 'method not allowed' });
        const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
        res.writeHead(r.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        return res.end(await r.text());
      }
      if (url.pathname === '/jup/quote' && req.method === 'GET') {
        const q = url.searchParams;
        if (!okMint(q.get('inputMint')) || !okMint(q.get('outputMint')) || !/^\d{1,18}$/.test(q.get('amount') || '')) return send(res, 400, { error: 'bad quote request' });
        const r = await fetch(`${JUP}/quote?inputMint=${q.get('inputMint')}&outputMint=${q.get('outputMint')}&amount=${q.get('amount')}&slippageBps=100`, { signal: AbortSignal.timeout(15000) });
        res.writeHead(r.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        return res.end(await r.text());
      }
      if (url.pathname === '/jup/swap-instructions' && req.method === 'POST') {
        const body = await readJson(req);
        const qr = body?.quoteResponse;
        if (!qr || typeof qr !== 'object' || !okMint(qr.inputMint) || !okMint(qr.outputMint) || !B58.test(body.userPublicKey || '') || !B58.test(body.destinationTokenAccount || ''))
          return send(res, 400, { error: 'bad swap request' });
        const r = await fetch(`${JUP}/swap-instructions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: qr, userPublicKey: body.userPublicKey, destinationTokenAccount: body.destinationTokenAccount, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }), signal: AbortSignal.timeout(20000) });
        res.writeHead(r.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        return res.end(await r.text());
      }
      // static
      let rel = url.pathname === '/' ? '/index.html' : url.pathname === '/claim' ? '/claim.html' : url.pathname;
      const file = path.normalize(path.join(PUB, rel));
      if (!file.startsWith(PUB + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404, SEC); return res.end('not found'); }
      res.writeHead(200, { ...SEC, 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      if (/^unknown stock/.test(e.message)) e.status = 400;
      send(res, e.status || 500, { error: e.status && e.status < 500 ? e.message : 'upstream error' });
    }
  });
}
export { PORT };
