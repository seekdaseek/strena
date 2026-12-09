// Browser tests (headless Chrome via puppeteer-core). Needs COINGECKO_API_KEY in the environment and CLOSE_DB for the close line.
// The chain is mocked at /rpc (a gift holding that does not exist on mainnet); CoinGecko values and Jupiter quotes are live.
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { Keypair } from '@solana/web3.js';
import bs58 from 'bs58';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOTS = new URL('../shots/', import.meta.url).pathname;
let pass = 0; const ok = (name, cond, extra = '') => { assert.ok(cond, name + ' ' + extra); pass++; console.log('✔', name); };

function startServer(port, env) {
  const p = spawn('node', ['server/main.js'], { env: { ...process.env, PORT: String(port), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.trace = ''; p.stdout.on('data', (d) => { p.trace += d; });
  return new Promise((res, rej) => { p.stdout.on('data', (d) => /listening/.test(d) && res(p)); p.on('exit', (c) => rej(new Error('server exit ' + c))); setTimeout(() => rej(new Error('server start timeout')), 8000); });
}
const b64 = (u8) => Buffer.from(u8).toString('base64');
function tokenAcct(rawAmount) { const d = new Uint8Array(182); new DataView(d.buffer).setBigUint64(64, BigInt(rawAmount), true); return d; }
const acct = (data, lamports = 1_559_560) => ({ data: [b64(data), 'base64'], executable: false, lamports, owner: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', rentEpoch: 0, space: data.length });

// Mock chain: claim key holds `rawStock` of the stock at index `symIdx` (0 AAPLx,1 NVDAx,2 SPYx), 3.5M lamports.
function mockRpc(state) {
  return (req) => {
    const body = JSON.parse(req.postData() || '{}'); const calls = Array.isArray(body) ? body : [body];
    const one = (c) => {
      const r = (result) => ({ jsonrpc: '2.0', id: c.id, result });
      switch (c.method) {
        case 'getMultipleAccounts': {
          const n = c.params[0].length; const vals = new Array(n).fill(null);
          vals[0] = { data: ['', 'base64'], executable: false, lamports: state.lamports, owner: '11111111111111111111111111111111', rentEpoch: 0, space: 0 };
          if (state.raw > 0n) vals[1 + state.symIdx] = acct(tokenAcct(state.raw));
          if (state.usdc > 0n) vals[4] = { ...acct(tokenAcct(state.usdc)), owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' };
          return r({ context: { slot: 1 }, value: vals });
        }
        case 'getBalance': return r({ context: { slot: 1 }, value: state.lamports });
        case 'getLatestBlockhash': return r({ context: { slot: 1 }, value: { blockhash: '4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi', lastValidBlockHeight: 999999 } });
        case 'getBlockHeight': return r(1000);
        case 'sendTransaction': state.sent.push(c.params[0]); return r(bs58.encode(new Uint8Array(64).fill(7)));
        case 'getSignatureStatuses': return r({ context: { slot: 1 }, value: [{ slot: 1, confirmations: 1, err: null, confirmationStatus: 'confirmed' }] });
        default: return { jsonrpc: '2.0', id: c.id, error: { code: -32601, message: 'mock: ' + c.method } };
      }
    };
    return JSON.stringify(Array.isArray(body) ? calls.map(one) : one(body));
  };
}

async function newPage(browser, state, log) {
  const page = await browser.newPage();
  await page.setViewport({ width: 430, height: 900, deviceScaleFactor: 2 });
  await page.setRequestInterception(true);
  const handler = state ? mockRpc(state) : null;
  page.on('request', (req) => {
    log?.push({ url: req.url().split('#')[0], method: req.method(), post: req.postData() || '', referer: req.headers().referer || '' });
    if (state?.passthrough && new URL(req.url()).pathname === '/rpc' && state.passthrough.includes(JSON.parse(req.postData() || '{}').method)) return req.continue();
    if (handler && new URL(req.url()).pathname === '/rpc') return req.respond({ status: 200, contentType: 'application/json', body: handler(req) });
    req.continue();
  });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  return page;
}
const text = (page) => page.evaluate(() => document.body.innerText);

const KEY = process.env.COINGECKO_API_KEY;
if (!KEY) { console.error('COINGECKO_API_KEY missing'); process.exit(2); }
const s1 = await startServer(3961, { CLOSE_DB: process.env.CLOSE_DB, STRENA_TRACE: '1' });
const s2 = await startServer(3962, { CLOSE_DB: '/nonexistent/none.db' });
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
try {
  const claimKp = Keypair.generate(); const secret = bs58.encode(claimKp.secretKey); const giver = Keypair.generate().publicKey.toBase58();
  const frag = (sym, k = secret, t = 'g') => `#k=${k}&g=${giver}&s=${sym}&t=${t}`;

  // 1. damaged / impostor / empty links
  for (const [name, f, expect] of [['damaged link', '#k=abc', /does not work/], ['impostor mint link', frag('2JGpaAivAY1SzYH6S1ndbEq3JhXpdk4bvfoaQEgPpump'), /does not work/], ['no fragment', '', /does not work/]]) {
    const p = await newPage(browser, { lamports: 0, raw: 0n, usdc: 0n, sent: [] }, []);
    await p.goto('http://127.0.0.1:3961/claim.html' + f); await p.waitForFunction(() => /does not work/.test(document.body.innerText), { timeout: 8000 });
    ok(name + ' shows a plain-words error', expect.test(await text(p))); await p.close();
  }
  { const p = await newPage(browser, { lamports: 0, raw: 0n, usdc: 0n, sent: [] }, []);
    await p.goto('http://127.0.0.1:3961/claim.html' + frag('AAPLx')); await p.waitForFunction(() => /already been opened/.test(document.body.innerText), { timeout: 15000 });
    ok('used/empty link says it was opened or taken back', true); await p.close(); }

  // 2. funded gift: card, close line, market state, eligibility gate, network log
  const state = { lamports: 4_600_000, raw: 8_200_000n, usdc: 0n, symIdx: 0, sent: [] }; const log = [];
  const p = await newPage(browser, state, log);
  await p.goto('http://127.0.0.1:3961/claim.html' + frag('AAPLx')); await p.waitForSelector('.gift-card', { timeout: 20000 });
  const t = await text(p);
  ok('card shows share count with scaled-UI multiplier (0.082 raw x 1.0038 -> 0.082)', /0\.082 of an Apple share/.test(t), t.slice(0, 200));
  ok('card shows dollar value', /worth\s*\$\d+\.\d\d/.test(t));
  ok('card shows the Nasdaq close with its date and source', /closed at \$\d+\.\d\d on Nasdaq on (today|yesterday|\w+day, \w+ \d+)/.test(t) && /Nasdaq close via Alpaca/.test(t));
  ok('card shows CoinGecko attribution', /Data provided by CoinGecko/.test(t) && !!(await p.$('.gift-card a[href="https://www.coingecko.com"]')));
  ok('buffer line is worded exactly, with a dollar amount, and never says twice', /This link also carries about \$\d+\.\d\d for fees, so you can move it to your own wallet, or sell it and send the dollars, without buying anything\./.test(t) && !/twice/.test(t));
  ok('card has a 30-day chart', (await p.$$('svg.spark path')).length === 1);
  ok('first screen has no crypto words', !/\b(wallet|token|blockchain|crypto|solana|SOL|USDC|mint)\b/i.test((await p.evaluate(() => document.querySelector('.gift-card').innerText))));
  ok('actions are disabled until the eligibility tick', await p.$$eval('.act', (bs) => bs.every((b) => b.disabled)));
  await p.screenshot({ path: SHOTS + 'claim-card.png', fullPage: true });
  await p.click('#tick');
  ok('ticking enables the actions', await p.$$eval('.act', (bs) => bs.every((b) => !b.disabled)));
  // Keep: builds a new link, sends two txs (migrate + sweep) to the mocked RPC
  const before = state.sent.length;
  await p.evaluate(() => [...document.querySelectorAll('.act')].find((b) => b.textContent === 'Keep it').click());
  await p.waitForFunction(() => /Only the new link opens it/.test(document.body.innerText), { timeout: 20000 });
  ok('Keep creates a new private link and sends 2 transactions', state.sent.length - before === 2, String(state.sent.length - before));
  ok('browser address bar now holds the new link, not the old key', !(await p.url()).includes(secret) && /#k=/.test(await p.url()));
  await p.screenshot({ path: SHOTS + 'claim-kept.png', fullPage: true });
  const sk = (await p.$eval('.newlink input', (i) => i.value)).match(/#k=([^&]+)/)[1];
  const all = log.map((l) => l.url + '\n' + l.post + '\n' + l.referer).join('\n');
  const secBytes = Buffer.from(claimKp.secretKey); const bits = [secret, secBytes.toString('base64'), secBytes.toString('hex'), encodeURIComponent(secret), secret.slice(0, 16), claimKp.publicKey.toBase58() === '' ? 'x' : secret.slice(-16), sk, sk.slice(0, 16), 'k=' + secret.slice(0, 8)];
  const hit = bits.filter((b) => all.includes(b)); const where = hit.length ? log.filter((l) => hit.some((h) => (l.url + l.post + l.referer).includes(h))).map((l) => l.method + ' ' + l.url + ' ' + l.post.slice(0, 120)) : [];
  ok('no request URL, body or referrer contains the old or new secret (' + log.length + ' requests checked)', hit.length === 0, JSON.stringify({ hit: hit.map((h) => h.slice(0, 6) + '…' + h.length), where }));
  const ctl = await p.evaluate(async (k) => (await fetch('/api/health?leak=' + k)).status, secret); await new Promise((r) => setTimeout(r, 200));
  ok('POSITIVE CONTROL: a deliberate leak of the secret in a URL IS detected by the wire check', ctl === 200 && s1.trace.includes(secret));
  s1.trace = s1.trace.replace(secret, 'CONTROL-REMOVED');
  const wire = s1.trace; const wireHits = bits.filter((b) => wire.includes(b));
  ok('server-side wire log (' + (wire.match(/TRACE/g) || []).length + ' requests: raw request lines, referers, all headers) never contained the old or new secret', wire.includes('TRACE') && wireHits.length === 0, JSON.stringify(wireHits.map((h) => h.slice(0, 6))));
  ok('wire log has no "#" and no cookie header', !/#k=/.test(wire) && !/"cookie"/.test(wire));
  ok('every request stays on our own origin (no third-party calls)', log.every((l) => l.url.startsWith('http://127.0.0.1:3961/')));
  ok('no request carries a referrer header with a fragment', log.every((l) => !l.referer.includes('#k=')));
  ok('no request URL contains "#" or "k="', log.every((l) => !l.url.includes('#') && !/[?&]k=/.test(l.url)));
  const stored = await p.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  ok('nothing is written to local/session storage', !stored.includes(secret) && !stored.includes(sk));
  await p.close();

  // 3. close hidden when the backup is missing (or disagrees), market closed text
  const p2 = await newPage(browser, { lamports: 4_600_000, raw: 8_200_000n, usdc: 0n, symIdx: 0, sent: [] }, []);
  await p2.goto('http://127.0.0.1:3962/claim.html' + frag('AAPLx')); await p2.waitForSelector('.gift-card', { timeout: 20000 });
  const t2 = await text(p2);
  ok('close is hidden with "Close unavailable" when the backup copy is missing', /Close unavailable/.test(t2) && !/closed at/.test(t2));
  await p2.screenshot({ path: SHOTS + 'claim-no-close.png', fullPage: true }); await p2.close();

  // 4. S&P fund link
  const p3 = await newPage(browser, { lamports: 4_600_000, raw: 5_000_000n, usdc: 0n, symIdx: 2, sent: [] }, []);
  await p3.goto('http://127.0.0.1:3961/claim.html' + frag('SPYx')); await p3.waitForSelector('.gift-card', { timeout: 20000 });
  ok('S&P fund card renders with its own name', /S&P 500 fund share/.test(await text(p3))); await p3.close();

  // 5. giver page with a fake Wallet Standard wallet: min $5, quote, loss line, eligibility gate before paying
  const g = await newPage(browser, null, []);
  const fake = Keypair.generate().publicKey.toBase58();
  await g.evaluateOnNewDocument((addr) => {
    const account = { address: addr, publicKey: new Uint8Array(32), chains: ['solana:mainnet'], features: [] };
    const wallet = { version: '1.0.0', name: 'Test Wallet', icon: 'data:image/svg+xml;base64,PHN2Zy8+', chains: ['solana:mainnet'], accounts: [],
      features: { 'standard:connect': { version: '1.0.0', connect: async () => ({ accounts: [account] }) }, 'solana:signTransaction': { version: '1.0.0', supportedTransactionVersions: ['legacy', 0], signTransaction: async () => { throw new Error('test wallet does not sign'); } } } };
    const reg = (api) => api.register(wallet);
    window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: reg }));
    window.addEventListener('wallet-standard:app-ready', (e) => reg(e.detail));
  }, fake);
  await g.goto('http://127.0.0.1:3961/'); await g.waitForSelector('.wallet', { timeout: 8000 });
  await g.click('.wallet'); await g.waitForSelector('.pill.ok');
  await g.$eval('.amt input', (i) => { i.value = '4'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  ok('a $4 gift is refused (minimum $5)', await g.$eval('#quoteBtn', (b) => b.disabled));
  await g.$eval('.amt input', (i) => { i.value = '5'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  ok('a $5 gift is allowed', !(await g.$eval('#quoteBtn', (b) => b.disabled)));
  await g.click('#quoteBtn'); await g.waitForSelector('.quote', { timeout: 25000 });
  const gt = await text(g);
  ok('quote shows shares, value, price difference, deposit and fee budget', /Your friend gets/.test(gt) && /Price difference vs CoinGecko/.test(gt) && /Gift account deposit/.test(gt) && /Fees budget/.test(gt), gt.slice(gt.indexOf('Your friend gets'), gt.indexOf('Your friend gets') + 400));
  ok('eligibility is shown to the giver before paying', /not available to people in the United States/.test(gt) && /pause, freeze or take back/.test(gt));
  ok('pay button is locked until the giver ticks', await g.$eval('#payBtn', (b) => b.disabled));
  await g.click('#eligGiver');
  ok('ticking unlocks the pay button (loss is under the 2% cap)', !(await g.$eval('#payBtn', (b) => b.disabled)));
  await g.screenshot({ path: SHOTS + 'giver-quote.png', fullPage: true });
  // wrong domain (3962 is not a dev host and not strena.ochinimus.app): the key signature must not even be requested
  await g.goto('http://127.0.0.1:3962/'); await g.waitForSelector('.wallet'); await g.click('.wallet'); await g.waitForSelector('.pill.ok');
  await g.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Find my gifts').click());
  await g.waitForFunction(() => /only asks for this signature on strena\.ochinimus\.app/.test(document.querySelector('#toast')?.textContent || ''), { timeout: 8000 });
  ok('giver page refuses to request the key signature off the real domain', true);
  await g.close();

  // 5. Example gift mode: a fixed example, same builders, stops before anything is sent
  {
    const L = []; const st = { lamports: 0, raw: 0n, usdc: 0n, symIdx: 0, sent: [], passthrough: ['getAccountInfo'] }; // Jupiter's lookup tables are read from the real chain through the local server
    const h = await newPage(browser, st, []);
    await h.goto('http://127.0.0.1:3961/'); await h.waitForSelector('#example-link');
    ok('home page has an "Example gift" button that opens /claim#example', (await h.$eval('#example-link', (a) => a.textContent + '|' + a.getAttribute('href'))) === 'Example gift|/claim#example');
    await h.close();
    const p = await newPage(browser, st, L);
    const banner = () => p.$eval('#example-banner', (b) => b.textContent).catch(() => null);
    await p.goto('http://127.0.0.1:3961/claim.html#example'); await p.waitForSelector('.gift-card', { timeout: 20000 });
    ok('example claim card shows the fixed gift with a live value and the banner', /of an Apple share/.test(await text(p)) && /worth\s*\$\d+\.\d\d/.test(await text(p)) && (await banner()) === 'Example gift, not real money');
    await p.screenshot({ path: SHOTS + 'example-card.png', fullPage: true });
    await p.click('#tick');
    await p.evaluate(() => [...document.querySelectorAll('.act')].find((b) => b.textContent === 'Keep it').click());
    await p.waitForFunction(() => /Example: nothing sent/.test(document.body.innerText), { timeout: 20000 });
    ok('Keep builds the real transaction and says "Example: nothing sent", banner still shown', (await banner()) === 'Example gift, not real money' && /3 steps/.test(await text(p)) && !/Your new private link/.test(await text(p)), (await text(p)).slice(-300));
    await p.reload(); await p.waitForSelector('.gift-card'); await p.click('#tick');
    await p.evaluate(() => [...document.querySelectorAll('.act')].find((b) => b.textContent === 'Move it to my own account').click());
    await p.waitForSelector('.form input');
    ok('Move form lists no wallet and offers an example address', (await p.$$('.form .ghost')).length === 0 && (await p.$eval('.form input', (i) => i.value.length)) >= 32);
    await p.evaluate(() => [...document.querySelectorAll('.form button')].find((b) => b.textContent === 'Send it').click());
    await p.waitForFunction(() => /Example: nothing sent/.test(document.body.innerText), { timeout: 20000 });
    ok('Move says "Example: nothing sent", banner still shown', (await banner()) === 'Example gift, not real money');
    await p.reload(); await p.waitForSelector('.gift-card'); await p.click('#tick');
    await p.evaluate(() => [...document.querySelectorAll('.act')].find((b) => b.textContent === 'Turn it into dollars').click());
    await p.waitForFunction(() => /Example: nothing sent|did not go through/.test(document.body.innerText), { timeout: 40000 });
    ok('Turn into dollars runs the live Jupiter quote and swap build and says "Example: nothing sent"', /Example: nothing sent/.test(await text(p)) && /Jupiter swap/.test(await text(p)), (await text(p)).slice(-300));
    const sends = L.filter((l) => l.url.endsWith('/rpc') && /sendTransaction|simulateTransaction|requestAirdrop/.test(l.post));
    ok('example mode sent no sendTransaction, simulateTransaction or airdrop to the chain, and the mock saw no sent transaction (' + L.length + ' requests)', sends.length === 0 && st.sent.length === 0);
    ok('example mode made no wallet or connection UI', (await p.$$('.wallet, .pill')).length === 0);
    await p.close();
  }
} finally { await browser.close(); s1.kill(); s2.kill(); }
console.log(`\n${pass} browser checks passed`);
