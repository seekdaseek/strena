// Deploy health check. Fails loudly (exit 1, FAIL lines) if anything is off.  usage: node ops/deploy-check.mjs [base-url]
const BASE = (process.argv[2] || process.env.BASE || 'https://strena.ochinimus.app').replace(/\/$/, '');
let fails = 0;
const check = (name, cond, detail = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : '  -> ' + detail)); if (!cond) fails++; };
const get = async (p) => { try { const r = await fetch(BASE + p, { signal: AbortSignal.timeout(25000) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { r, t, j }; } catch (e) { return { err: e.message }; } };

const h = await get('/api/health');
check('GET /api/health 200 ok:true', h.r?.status === 200 && h.j?.ok === true, h.err || h.t?.slice(0, 120));
check('CoinGecko key is configured on the server', h.j?.cgKey === true, JSON.stringify(h.j));
check('request tracing (STRENA_TRACE) is OFF in production', h.j?.trace === false, JSON.stringify(h.j));
check('close backup DB is present', h.j?.closeDb === true, JSON.stringify(h.j));
for (const sym of ['AAPLx', 'NVDAx', 'SPYx']) {
  const v = await get('/api/value/' + sym);
  const j = v.j;
  check(`GET /api/value/${sym} (CoinGecko-backed) returns a sane price`, v.r?.status === 200 && j?.pricePerRaw > 1 && j?.sharePrice > 1 && j?.multiplier > 0.99 && j?.multiplier < 1.1, v.err || v.t?.slice(0, 160));
  check(`${sym} carries attribution, a 30-day chart and a market state`, j?.attribution === 'Data provided by CoinGecko' && j?.attributionUrl === 'https://www.coingecko.com' && Array.isArray(j?.chart30) && j.chart30.length >= 20 && ['open', 'closed'].includes(j?.market), JSON.stringify({ a: j?.attribution, n: j?.chart30?.length, m: j?.market }));
  check(`${sym} price is fresh (< 5 min old)`, j?.priceAt && Date.now() - j.priceAt < 300_000, String(j?.priceAt));
  if (j?.close) check(`${sym} close is dated and labelled via Alpaca`, /^\d{4}-\d\d-\d\d$/.test(j.close.date) && /via Alpaca$/.test(j.close.label), JSON.stringify(j.close));
  else console.log(`note ${sym}: close hidden (${j?.closeNote}) - acceptable only if the backup is stale or the market just opened`);
}
const bad = await get('/api/value/2JGpaAivAY1SzYH6S1ndbEq3JhXpdk4bvfoaQEgPpump');
check('impostor mint is rejected with 400', bad.r?.status === 400, String(bad.r?.status));
const q = await get('/jup/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp&amount=100000000');
check('Jupiter proxy quotes SOL -> AAPLx', q.r?.status === 200 && Number(q.j?.outAmount) > 0, q.err || q.t?.slice(0, 120));
const rpc = await fetch(BASE + '/rpc', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'requestAirdrop', params: [] }) }).catch(() => null);
check('RPC proxy refuses non-allowlisted methods', rpc?.status === 403, String(rpc?.status));
for (const p of ['/', '/claim', '/about.html', '/app/giver.js', '/app/claim.js', '/style.css']) {
  const g = await get(p); check(`GET ${p} 200`, g.r?.status === 200, g.err || String(g.r?.status));
  if (p === '/') { check('security headers on pages (CSP, no-referrer)', /default-src 'self'/.test(g.r?.headers.get('content-security-policy') || '') && g.r?.headers.get('referrer-policy') === 'no-referrer', ''); }
  if (p === '/app/giver.js') check('production bundle has no dev hosts and pins the real key domain', !g.t.includes('127.0.0.1') && g.t.includes('strena.ochinimus.app'), 'dev build deployed?');
}
console.log(fails ? `\nDEPLOY CHECK FAILED: ${fails} problem(s) against ${BASE}` : `\nDEPLOY CHECK PASSED against ${BASE}`);
process.exit(fails ? 1 : 0);
