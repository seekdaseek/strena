// Hostile claim-link probe against a running site (default: live). No money: every link points at keys that hold nothing.
// Usage: node test/hostile-live.mjs [https://strena.ochinimus.app]
import puppeteer from 'puppeteer-core';
import { Keypair } from '@solana/web3.js';
import bs58 from 'bs58';
const BASE = process.argv[2] || 'https://strena.ochinimus.app';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const good = bs58.encode(Keypair.generate().secretKey), g = Keypair.generate().publicKey.toBase58();
const AAPL = 'AAPLx';
const cases = [
  ['key too short', `#k=abc&g=${g}&s=${AAPL}`],
  ['key valid base58 but not a keypair (60 chars)', `#k=${'2'.repeat(60)}&g=${g}&s=${AAPL}`],
  ['key 90 chars', `#k=${'z'.repeat(90)}&g=${g}&s=${AAPL}`],
  ['key 1 MB', `#k=${'z'.repeat(1_000_000)}&g=${g}&s=${AAPL}`],
  ['giver not an address', `#k=${good}&g=notanaddress&s=${AAPL}`],
  ['stock is a script tag', `#k=${good}&g=${g}&s=${encodeURIComponent('<img src=x onerror=window.__xss=1>')}`],
  ['stock is a foreign mint', `#k=${good}&g=${g}&s=2JGpaAivAY1SzYH6S1ndbEq3JhXpdk4bvfoaQEgPpump`],
  ['kind is junk', `#k=${good}&g=${g}&s=${AAPL}&t=%00%00`],
  ['duplicate params', `#k=${good}&k=abc&g=${g}&s=${AAPL}&s=NVDAx`],
  ['query string instead of fragment', `?k=${good}&g=${g}&s=${AAPL}`],
  ['wrong-domain look-alike path', `/../claim#k=${good}&g=${g}&s=${AAPL}`],
  ['valid shape, empty key', `#k=${good}&g=${g}&s=${AAPL}`],
];
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
let bad = 0;
for (const [name, f] of cases) {
  const p = await b.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e.message).slice(0, 80)));
  await p.goto(BASE + '/claim' + (f.startsWith('/') ? '' : '') + f.replace(/^\/\.\.\/claim/, ''), { waitUntil: 'networkidle2', timeout: 30000 }).catch((e) => errs.push('nav ' + e.message.slice(0, 60)));
  await new Promise((r) => setTimeout(r, 2500));
  const t = (await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 90);
  const xss = await p.evaluate(() => !!window.__xss);
  const good_ = !xss && errs.length === 0 && /does not work|already been opened|damaged|incomplete|taken back/i.test(t);
  if (!good_) bad++;
  console.log((good_ ? 'ok   ' : 'FAIL ') + name.padEnd(48) + ' -> ' + t + (errs.length ? '  ERR ' + errs.join('|') : '') + (xss ? ' XSS!' : ''));
  await p.close();
}
await b.close(); console.log(bad ? `${bad} FAILED` : 'ALL HOSTILE LINKS HANDLED'); process.exit(bad ? 1 : 0);
