// Underlying "Nasdaq close via Alpaca", read ONLY from a .backup copy of the pegwatch DB (never the live DB).
// Rule: the regular-session 16:00 ET close is the first pegwatch tick at/after 16:00 ET (within 10 min) on a
// trading day whose previous tick is tagged session=open. Early-close days (13:00 ET) are not supported -> null.
import { DatabaseSync } from 'node:sqlite';
import { lastCloseDate, nyParts, EARLY_CLOSE, isTradingDay } from '../lib/core.js';

const SYMS = new Set(['AAPLx', 'NVDAx', 'SPYx']);

// Convert an NY wall-clock (date, minutes since midnight) to epoch seconds, DST-safe by search.
export function nyToEpoch(date, mins) {
  const [y, mo, d] = date.split('-').map(Number);
  for (const off of [5, 4]) {
    const ms = Date.UTC(y, mo - 1, d, 0, mins + off * 60);
    const n = nyParts(ms);
    if (n.date === date && n.mins === mins) return ms / 1000;
  }
  return null;
}

export function readClose(dbPath, sym, nowMs = Date.now()) {
  if (!SYMS.has(sym)) throw new Error('bad symbol');
  const date = lastCloseDate(nowMs);
  if (!date || EARLY_CLOSE.has(date)) return null;
  const t0 = nyToEpoch(date, 16 * 60);
  if (!t0) return null;
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const tick = db.prepare(
      `SELECT ts, ref, onchain, ref_source FROM ticks WHERE symbol = ? AND ts >= ? AND ts < ? AND ref_source = 'alpaca' ORDER BY ts LIMIT 1`
    ).get(sym, t0, t0 + 600);
    if (!tick) return null;
    const prev = db.prepare(`SELECT session FROM ticks WHERE symbol = ? AND ts < ? ORDER BY ts DESC LIMIT 1`).get(sym, tick.ts);
    if (!prev || prev.session !== 'open') return null;
    if (!(tick.ref > 0)) return null;
    return { price: tick.ref, date, at: tick.ts, onchain: tick.onchain > 0 ? tick.onchain : null, label: 'close via Alpaca' };
  } finally { db.close(); }
}
