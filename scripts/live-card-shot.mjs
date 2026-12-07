// Screenshot of the claim card on the LIVE site (https://strena.ochinimus.app): page, CoinGecko values, close and chart are live;
// the gift itself is mocked at /rpc (no real gift exists), so the screenshot is labelled as such. Usage: node scripts/live-card-shot.mjs <out.png>
import puppeteer from 'puppeteer-core';
import { Keypair } from '@solana/web3.js';
import bs58 from 'bs58';
const out = process.argv[2] || 'docs/screenshots/claim-card-live.png';
const b64 = (u8) => Buffer.from(u8).toString('base64');
const tok = (raw) => { const d = new Uint8Array(182); new DataView(d.buffer).setBigUint64(64, BigInt(raw), true); return d; };
const acct = (data, owner) => ({ data: [b64(data), 'base64'], executable: false, lamports: 2_100_000, owner, rentEpoch: 0, space: data.length });
const one = (c) => { const r = (result) => ({ jsonrpc: '2.0', id: c.id, result });
  if (c.method === 'getMultipleAccounts') { const v = new Array(c.params[0].length).fill(null);
    v[0] = { data: ['', 'base64'], executable: false, lamports: 4_600_000, owner: '11111111111111111111111111111111', rentEpoch: 0, space: 0 };
    v[1] = acct(tok(8_200_000), 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'); return r({ context: { slot: 1 }, value: v }); }
  if (c.method === 'getBalance') return r({ context: { slot: 1 }, value: 4_600_000 });
  return { jsonrpc: '2.0', id: c.id, error: { code: -32601, message: 'mock' } }; };
const kp = Keypair.generate();
const url = 'https://strena.ochinimus.app/claim#k=' + bs58.encode(kp.secretKey) + '&g=' + Keypair.generate().publicKey.toBase58() + '&s=AAPLx&t=g';
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' });
const p = await b.newPage(); await p.setViewport({ width: 430, height: 900, deviceScaleFactor: 2 });
await p.setRequestInterception(true);
p.on('request', (q) => { if (new URL(q.url()).pathname === '/rpc') { const body = JSON.parse(q.postData() || '{}'); return q.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(Array.isArray(body) ? body.map(one) : one(body)) }); } q.continue(); });
await p.goto(url, { waitUntil: 'networkidle0' }); await p.waitForSelector('.gift-card', { timeout: 20000 });
await new Promise((r) => setTimeout(r, 800));
await p.screenshot({ path: out, fullPage: true }); console.log((await p.evaluate(() => document.body.innerText)).match(/This link also carries[^\n]*/)?.[0]); await b.close();
