import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STOCKS, resolveStock, effectiveMultiplier, shares, valueUsd, sharePriceUsd, toBaseUnits, fromBaseUnits, fmtShares,
  closeIsSane, marketStatus, lastCloseDate, buildFragment, parseFragment, MIN_GIFT_USD,
} from '../lib/core.js';

// Mint configs as read from mainnet on Dec 7 2026 (scaledUiAmountConfig); both timestamps in the past => newMultiplier is live.
const CFG = {
  AAPLx: { multiplier: '1.0032690125398187', newMultiplier: '1.0038023030588032', newMultiplierEffectiveTimestamp: 1794447000 },
  NVDAx: { multiplier: '1.001701196801074', newMultiplier: '1.0028200945446666', newMultiplierEffectiveTimestamp: 1796175000 },
  SPYx: { multiplier: '1.0057321559499792', newMultiplier: '1.007474126658766', newMultiplierEffectiveTimestamp: 1793454300 },
};
const DEC7 = Date.parse('2026-12-07T14:00:00Z') / 1000;

test('scaled UI multiplier matches today\'s values (AAPLx 1.0038, NVDAx 1.0028, SPYx 1.0075)', () => {
  assert.equal(effectiveMultiplier(CFG.AAPLx, DEC7).toFixed(4), '1.0038');
  assert.equal(effectiveMultiplier(CFG.NVDAx, DEC7).toFixed(4), '1.0028');
  assert.equal(effectiveMultiplier(CFG.SPYx, DEC7).toFixed(4), '1.0075');
});
test('multiplier before its effective timestamp uses the old value', () => {
  assert.equal(effectiveMultiplier(CFG.NVDAx, 1796175000 - 1).toFixed(4), '1.0017');
  assert.equal(effectiveMultiplier(CFG.NVDAx, 1796175000).toFixed(4), '1.0028');
});
test('implausible multiplier is refused', () => {
  assert.throws(() => effectiveMultiplier({ multiplier: '0' }), /implausible/);
  assert.throws(() => effectiveMultiplier({ multiplier: '7' }), /implausible/);
});
test('displayed shares = raw/1e8 x multiplier; value = raw/1e8 x price-per-raw = shares x share price', () => {
  const m = effectiveMultiplier(CFG.AAPLx, DEC7), perRaw = 348.8004; // CoinGecko onchain price, per raw token
  const raw = 14_334_000n; // what $50 of USDC bought on Dec 7 14:09Z (0.14334 raw tokens)
  const sh = shares(raw, m);
  assert.equal(sh.toFixed(5), (0.14334 * 1.0038023030588032).toFixed(5));
  assert.ok(Math.abs(valueUsd(raw, perRaw) - sh * sharePriceUsd(perRaw, m)) < 1e-9);
  assert.equal(valueUsd(raw, perRaw).toFixed(2), '50.00');
  assert.equal(fmtShares(0.0820123), '0.082');
  assert.equal(fmtShares(1.23456), '1.235');
});
test('amounts at 6 decimals (USDC) and 8 decimals (xStocks)', () => {
  assert.equal(toBaseUnits('5', 6), 5_000_000n);
  assert.equal(toBaseUnits('5.123456', 6), 5_123_456n);
  assert.equal(toBaseUnits('0.00000001', 8), 1n);
  assert.equal(toBaseUnits('123.45678901', 8), 12_345_678_901n);
  assert.equal(toBaseUnits('1.50000000', 8), 150_000_000n);
  assert.equal(fromBaseUnits(5_123_456n, 6), '5.123456');
  assert.equal(fromBaseUnits(1n, 8), '0.00000001');
  assert.equal(fromBaseUnits(150_000_000n, 8), '1.5');
  assert.throws(() => toBaseUnits('1.1234567', 6), /decimals/);
  assert.throws(() => toBaseUnits('1e3', 8), /bad amount/);
  assert.throws(() => toBaseUnits('-1', 8), /bad amount/);
  for (const d of [6, 8]) for (const v of ['0', '7', '0.1', '99.999999']) assert.equal(fromBaseUnits(toBaseUnits(v, d), d), v);
});
test('only the three pinned mints are accepted; same-symbol impostors are rejected', () => {
  assert.equal(resolveStock('AAPLx').mint, 'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp');
  assert.equal(resolveStock('XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W').sym, 'SPYx');
  // Real impostors seen on Jupiter search Dec 7 (6 decimals, pump tokens carrying the same symbols)
  for (const bad of ['2JGpaAivAY1SzYH6S1ndbEq3JhXpdk4bvfoaQEgPpump', 'De6AWUU6PDL5yr1QQ5YqEUMzJ9iJHpEgLbQg9jrCXPFU', 'DCfNnUWdjV33indWepahHwtwzwky1E9FANHH2P3MnP7a', 'E65CoK961Rs5LzKhGZxbKsB7xpFhYhXogH8nhr8zamTK', 'NVDAX', 'aaplx', '__proto__', 'constructor', '', null, undefined])
    assert.throws(() => resolveStock(bad), /unknown stock/, String(bad));
  assert.equal(Object.keys(STOCKS).length, 3);
});
test('minimum gift is $5', () => assert.equal(MIN_GIFT_USD, 5));
test('close sanity: shown within 3% of CoinGecko price / multiplier, hidden beyond', () => {
  const perRaw = 348.8, m = 1.0038, ref = perRaw / m; // 347.48
  assert.ok(closeIsSane(345.71, perRaw, m));
  assert.ok(closeIsSane(ref * 1.0299, perRaw, m));
  assert.ok(!closeIsSane(ref * 1.0301, perRaw, m));
  assert.ok(!closeIsSane(ref * 0.9699 - 0.01, perRaw, m));
  assert.ok(!closeIsSane(NaN, perRaw, m));
  assert.ok(!closeIsSane(0, perRaw, m));
  // the multiplier matters: a close equal to the RAW price is still inside 3% today, but a stale 5% multiplier would not be
  assert.ok(!closeIsSane(perRaw, perRaw, 1.05));
});
test('market clock: weekend shut, weekday session open, last close date', () => {
  assert.equal(marketStatus(Date.parse('2026-12-12T15:00:00Z')).open, false); // Saturday
  assert.equal(marketStatus(Date.parse('2026-12-13T18:00:00Z')).open, false); // Sunday
  assert.equal(marketStatus(Date.parse('2026-12-11T15:00:00Z')).open, true); // Fri 10:00 ET
  assert.equal(marketStatus(Date.parse('2026-12-11T21:30:00Z')).open, false); // Fri 16:30 ET
  assert.equal(marketStatus(Date.parse('2026-12-07T14:09:00Z')).open, false); // Mon 09:09 ET premarket
  assert.equal(lastCloseDate(Date.parse('2026-12-13T18:00:00Z')), '2026-12-11'); // Sunday shows Friday
  assert.equal(lastCloseDate(Date.parse('2026-12-12T12:00:00Z')), '2026-12-11');
  assert.equal(lastCloseDate(Date.parse('2026-12-07T14:09:00Z')), '2026-12-04'); // Monday premarket shows Friday
  assert.equal(lastCloseDate(Date.parse('2026-12-14T22:00:00Z')), '2026-12-14'); // Monday after close
  assert.equal(lastCloseDate(Date.parse('2026-12-26T15:00:00Z')), '2026-12-24'); // after Christmas
});
test('fragment round trip and damaged links', () => {
  const key = '5'.repeat(88).replace(/5/g, 'z'), giver = 'ASCQRp616JVQKMpynYfcPVdKPext719WUf7CuFcnnatX';
  const h = buildFragment({ key, giver, sym: 'NVDAx' });
  assert.deepEqual(parseFragment(h), { key, giver, sym: 'NVDAx', kind: 'g' });
  assert.equal(parseFragment(buildFragment({ key, giver, sym: 'SPYx', kind: 'w' })).kind, 'w');
  for (const bad of ['', '#', '#k=abc', `#k=${key}`, `#k=${key}&g=${giver}&s=AAPLX`, `#k=0OIl&g=${giver}&s=AAPLx`, `#k=${key}&g=${giver}&s=2JGpaAivAY1SzYH6S1ndbEq3JhXpdk4bvfoaQEgPpump`])
    assert.throws(() => parseFragment(bad), /incomplete|damaged|unknown stock/, bad);
});
