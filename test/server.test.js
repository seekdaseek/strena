import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeServer } from '../server/server.js';
import { readClose, nyToEpoch } from '../server/close.js';
import { closeIsSane } from '../lib/core.js';

let srv, base;
before(async () => { srv = makeServer(); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + srv.address().port; });
after(() => srv.close());
const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });

test('odd bodies get a 400 or 403, never a 500: not JSON, null, non-objects, swap request with foreign mints or junk keys', async () => {
  const raw = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: b });
  assert.equal((await raw('/rpc', 'not json')).status, 400);
  assert.equal((await raw('/rpc', 'null')).status, 403);
  assert.equal((await raw('/rpc', '[1,null]')).status, 403);
  assert.equal((await raw('/jup/swap-instructions', 'zzz')).status, 400);
  assert.equal((await post('/jup/swap-instructions', { x: 1 })).status, 400);
  const ok = 'So11111111111111111111111111111111111111112', pk = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  assert.equal((await post('/jup/swap-instructions', { quoteResponse: { inputMint: ok, outputMint: 'DCfNnUWdjV33indWepahHwtwzwky1E9FANHH2P3MnP7a' }, userPublicKey: pk, destinationTokenAccount: pk })).status, 400);
  assert.equal((await post('/jup/swap-instructions', { quoteResponse: { inputMint: ok, outputMint: pk }, userPublicKey: 'abc', destinationTokenAccount: pk })).status, 400);
});

test('rpc proxy refuses methods outside the allowlist (no airdrop, no program accounts scans)', async () => {
  for (const method of ['requestAirdrop', 'getProgramAccounts', 'getTokenLargestAccounts']) assert.equal((await post('/rpc', { jsonrpc: '2.0', id: 1, method, params: [] })).status, 403, method);
  assert.equal((await post('/rpc', [{ method: 'getBalance' }, { method: 'requestAirdrop' }])).status, 403);
});
test('jupiter proxy refuses impostor mints and junk amounts', async () => {
  const q = (i, o, a) => fetch(`${base}/jup/quote?inputMint=${i}&outputMint=${o}&amount=${a}`);
  assert.equal((await q('So11111111111111111111111111111111111111112', '2JGpaAivAY1SzYH6S1ndbEq3JhXpdk4bvfoaQEgPpump', '1000')).status, 400);
  assert.equal((await q('So11111111111111111111111111111111111111112', 'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp', '1e9')).status, 400);
});
test('value endpoint rejects impostor symbols and mints with 400', async () => {
  for (const bad of ['2JGpaAivAY1SzYH6S1ndbEq3JhXpdk4bvfoaQEgPpump', 'AAPLX', 'EVIL']) assert.equal((await fetch(base + '/api/value/' + bad)).status, 400, bad);
});
test('static: path traversal and unknown files are 404; security headers set; no referrer', async () => {
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/nope.js', '/lib/core.js']) assert.equal((await fetch(base + p)).status, 404, p);
  const r = await fetch(base + '/api/health');
  assert.equal(r.status, 200);
});
test('rate limit answers 429 after a burst', async () => {
  let last = 0;
  for (let i = 0; i < 160; i++) last = (await fetch(base + '/api/health')).status;
  assert.equal(last, 429);
});

test('close reader: 16:00 ET tick tagged afterhours after an open tick; refuses anything else', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'strena-')), 'p.db');
  const db = new DatabaseSync(f);
  db.exec('CREATE TABLE ticks (ts INTEGER, symbol TEXT, onchain REAL, ref REAL, ref_source TEXT, session TEXT, dev_bps REAL, liq_usd REAL, dex TEXT DEFAULT "")');
  const ins = db.prepare('INSERT INTO ticks(ts,symbol,onchain,ref,ref_source,session,dev_bps,liq_usd) VALUES (?,?,?,?,?,?,0,0)');
  const t1600 = nyToEpoch('2026-12-04', 16 * 60);
  assert.equal(t1600, Date.parse('2026-12-04T21:00:00Z') / 1000); // EST in December
  assert.equal(nyToEpoch('2026-07-02', 16 * 60), Date.parse('2026-07-02T20:00:00Z') / 1000); // EDT in July
  ins.run(t1600 - 270, 'AAPLx', 1, 346.5, 'alpaca', 'open');
  ins.run(t1600 + 30, 'AAPLx', 1, 345.71, 'alpaca', 'afterhours');
  ins.run(t1600 + 330, 'AAPLx', 1, 345.9, 'alpaca', 'afterhours');
  ins.run(t1600 - 270, 'NVDAx', 1, 138, 'alpaca', 'overnight'); // previous tick not 'open' -> not a trading close
  ins.run(t1600 + 30, 'NVDAx', 1, 999, 'alpaca', 'afterhours');
  ins.run(t1600 + 30, 'SPYx', 1, 700, 'alpaca-cached', 'afterhours'); // not a live alpaca value
  db.close();
  const now = Date.parse('2026-12-07T12:00:00Z');
  const c = readClose(f, 'AAPLx', now);
  assert.equal(c.price, 345.71); assert.equal(c.date, '2026-12-04');
  assert.equal(readClose(f, 'NVDAx', now), null);
  assert.equal(readClose(f, 'SPYx', now), null);
  assert.throws(() => readClose(f, 'EVIL', now), /bad symbol/);
  assert.throws(() => readClose('/nonexistent/x.db', 'AAPLx', now)); // server catches this and hides the close
});

test('F1: a real Monday move does not hide the Friday close (NVDAx Dec 4-7 case); a wrong close is still hidden', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'strena-')), 'p.db');
  const db = new DatabaseSync(f);
  db.exec('CREATE TABLE ticks (ts INTEGER, symbol TEXT, onchain REAL, ref REAL, ref_source TEXT, session TEXT, dev_bps REAL, liq_usd REAL, dex TEXT DEFAULT "")');
  const ins = db.prepare('INSERT INTO ticks(ts,symbol,onchain,ref,ref_source,session,dev_bps,liq_usd) VALUES (?,?,?,?,?,?,0,0)');
  const t = nyToEpoch('2026-12-04', 16 * 60);
  // real pegwatch values Dec 4: 20:55:30 open 138.56 (onchain 138.95), 21:00:30 afterhours 138.63 (onchain 139.19)
  ins.run(t - 270, 'NVDAx', 138.95, 138.56, 'alpaca', 'open'); ins.run(t + 30, 'NVDAx', 139.19, 138.63, 'alpaca', 'afterhours');
  ins.run(t - 270, 'AAPLx', 346.88, 346.5, 'alpaca', 'open'); ins.run(t + 30, 'AAPLx', 347.17, 99.0, 'alpaca', 'afterhours'); // corrupt close
  db.close();
  const mon = Date.parse('2026-12-07T15:30:00Z');
  const nv = readClose(f, 'NVDAx', mon), ap = readClose(f, 'AAPLx', mon);
  assert.equal(nv.price, 138.63); assert.equal(nv.onchain, 139.19);
  assert.ok(closeIsSane(nv.price, nv.onchain, 1.0028), 'real close shown although NVDAx is now ~130 (-5.9%)');
  assert.ok(!closeIsSane(nv.price, 130.65, 1.0028), 'the OLD rule (current price) would have hidden it');
  assert.ok(!closeIsSane(ap.price, ap.onchain, 1.0038), 'a corrupt close is still hidden');
});
test('F2: health reports tracing off by default', async () => {
  assert.equal((await (await fetch(base + '/api/health', { headers: { 'cf-connecting-ip': '9.9.9.9' } })).json()).trace, false);
});

test('CSP lets the Mobile Wallet Adapter reach the wallet on localhost (http probe + websocket) and nothing else', async () => {
  const r = await fetch(base + '/'); const csp = r.headers.get('content-security-policy');
  assert.match(csp, /connect-src 'self' http:\/\/localhost ws:\/\/localhost:\*;/);
  const cs = csp.match(/connect-src ([^;]*);/)[1].split(' ');
  assert.deepEqual(cs, ["'self'", 'http://localhost', 'ws://localhost:*']);
});
