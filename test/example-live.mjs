// Live check of Example gift mode against the running site. Real /rpc and real Jupiter; asserts nothing is signed or sent.
// Usage: node test/example-live.mjs [https://strena.ochinimus.app]
import puppeteer from 'puppeteer-core';
const BASE = process.argv[2] || 'https://strena.ochinimus.app';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
let bad = 0; const ok = (n, c, x = '') => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : ' ' + x)); };
const p = await b.newPage(); await p.setViewport({ width: 430, height: 900, deviceScaleFactor: 2 });
const reqs = []; p.on('request', (r) => reqs.push({ u: r.url(), m: r.method(), body: r.postData() || '' })); p.on('pageerror', (e) => { bad++; console.log('FAIL pageerror ' + e.message); });
const T = () => p.evaluate(() => document.body.innerText); const banner = () => p.$eval('#example-banner', (e) => e.textContent).catch(() => null);
await p.goto(BASE + '/', { waitUntil: 'networkidle2' });
ok('home has the Example gift button', (await p.$eval('#example-link', (a) => a.textContent + '|' + a.getAttribute('href')).catch(() => '')) === 'Example gift|/claim#example');
await p.click('#example-link'); await p.waitForSelector('.gift-card', { timeout: 30000 });
ok('card opened with the banner', (await banner()) === 'Example gift, not real money' && /of an Apple share/.test(await T()), (await T()).slice(0, 120));
await p.screenshot({ path: process.env.OUT || '/private/tmp/claude-501/s/568039036791/scratchpad/example-live.png', fullPage: true });
const run = async (label, fn) => { await p.goto(BASE + '/claim#example', { waitUntil: 'networkidle2' }); await p.reload({ waitUntil: 'networkidle2' }); await p.waitForSelector('.gift-card'); await p.click('#tick'); await fn(); await p.waitForFunction(() => /Example: nothing sent|did not go through/.test(document.body.innerText), { timeout: 40000 }); const t = await T();
  ok(label + ' -> "Example: nothing sent", banner kept', /Example: nothing sent/.test(t) && (await banner()) === 'Example gift, not real money', t.slice(-250)); console.log('     ' + t.split('\n').filter((l) => /was built/.test(l)).join(' ').slice(0, 330)); };
const click = (txt) => p.evaluate((x) => [...document.querySelectorAll('.act')].find((e) => e.textContent === x).click(), txt);
await run('Keep it', () => click('Keep it'));
await run('Move it', async () => { await click('Move it to my own account'); await p.waitForSelector('.form input'); ok('no wallet buttons in Move form', (await p.$$('.form .ghost')).length === 0); await p.evaluate(() => [...document.querySelectorAll('.form button')].find((e) => e.textContent === 'Send it').click()); });
await run('Turn into dollars', () => click('Turn it into dollars'));
const rpc = reqs.filter((r) => r.u.endsWith('/rpc')).map((r) => { try { const j = JSON.parse(r.body); return (Array.isArray(j) ? j : [j]).map((c) => c.method); } catch { return []; } }).flat();
ok('chain methods used: ' + [...new Set(rpc)].join(','), !rpc.some((m) => /send|simulate|airdrop/i.test(m)) && rpc.length > 0);
ok('no wallet connection UI anywhere', (await p.$$('.wallet, .pill')).length === 0);
await b.close(); console.log(bad ? bad + ' FAILED' : 'EXAMPLE MODE LIVE CHECK PASSED'); process.exit(bad ? 1 : 0);
