#!/usr/bin/env node
// The trend-range engine (CLAUDE.md §13), shared by tools/range_study.js (history) and tools/live.js
// (the run of the trend in progress).
//
// The question it answers: how far does price travel in a trend, wick to wick, in points?
//
//   trend    the board's "trending" rule turned into an episode: the 20SMA's 15-minute move
//            d[t] = MA[t] - MA[t-L] (L = round(15 / minutes), at least one bar) reaches the chart's trending level
//            |d| >= TH x ATR, and the episode lasts while d keeps its sign and |d| >= 0.5 TH x ATR.
//            It is the board's hysteresis with the entry at 1x instead of 2x: every stretch the
//            dashboard would have called "trending" or "forming" (owner's choice, 12 Dec 2026).
//   origin   the swing the move launched from: the lowest low (highest high for a falling trend)
//            from 19 bars before the last bar at which the 20SMA's 15-minute move was not with the
//            trend - the 20 bars that made up the average when it last ticked the other way -
//            up to the entry bar; never earlier than the bar after the furthest point of the
//            previous trend in the same direction, so two legs of one move are measured apart.
//            After a hole the moves seen before the state became known are forgotten: the window
//            opens 20 bars before the bar at which the move was first seen under the holding level
//            (on a feed with its nights cut out that reading sits nearer the whole feed's than
//            reaching back to the reopening does). Of equal wicks the earliest is the origin.
//   extreme  the furthest wick from the origin bar to the last bar of the episode; a later wick that
//            only equals it does not move it.
//   range    |extreme - origin|, in price units; the study divides it by the daily ATR at the entry.
//            Most of it lies behind the entry: at the entry bar's wick a median 86-88% of the final
//            range is already made (72% at its close), and on 15-22% of trends the extreme was made
//            before the entry bar. The range is the size of the leg, not the distance still to go:
//            for a trader already in the move the bar-level table is the one to read.
//   hole     HOLE_MIN minutes (three hours) or more without a bar: a close, a weekend, a dead feed. A
//            shorter daily break is not one: cut out of a round-the-clock feed (EUR/USD 2010-2019) a
//            one-hour break moves the worst hour of the trading day by 1.4% on the 15-minute chart, a
//            two-hour break by 2.2% and one of 2 h 45 by 3.8% (1.7% on the 5- and 2-minute charts). A
//            hole ends the trend in progress at the last bar before it (so does a bar with no ATR),
//            and no trend is read until the 20
//            bars of the average and its 15-minute move all lie after it and the move has been seen
//            under the holding level once (flat whatever came before: a trend already running when
//            the bars resume has no entry to measure from). A trend never straddles a hole, on either
//            side of its entry. A feed that sleeps overnight where IG's does not (histdata's FTSE 100
//            to 2018, its Germany 40 to 2018 and again from mid-2020 to 2023, its France 40 always but
//            for the first months of 2019) therefore shows no morning trends at all, rather
//            than trends built on yesterday's bars; elig[] says at which bars an entry could have
//            been read and since[] how many bars the feed has run since the hole, and the study
//            counts its days hour by hour from the two. The same feed cuts the trends of its last
//            hours at its close; the study leaves those hours out (RUNON in tools/range_study.js).
//   bridge   on the swing charts (30-minute, 1-hour, 4-hour) a break the owner's chart has too - a
//            weekend, a holiday, every break of IG's own feed - is not a hole: ProRealTime's average runs
//            on across it, and so do the state and the trend (detect's opts.bridge, chosen by
//            tools/range_study.js bridgeOf). Bars are cut on the UK clock: for an hour or less that is
//            UTC's own grid; the 4-hour candles open at 00:00, 04:00 ... 20:00 UK.
//
// Bars are the bars that exist: nothing is filled (ProRealTime draws no bar where there was no
// quote, and tools/live.js aggregates the same way). The daily ATR is the generator's: 14-day
// Wilder over UK-calendar trading days (Mon-Fri with at least six hours of bars), completed days only.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
// TRENDCLOCK_ROOT lets a copy of the tools kept elsewhere read this repo's data.
const ROOT = process.env.TRENDCLOCK_ROOT || path.join(__dirname, '..');
// ZERO: a 20SMA move smaller than this share of the average is no move. Where the closes entering and
// leaving the average cancel exactly, the running float sum leaves 1e-16 to 1e-13 of the average with either
// sign, and the sign decides where the origin is searched; the smallest real move is one tick in twenty
// closes, 1e-9 of the average or more on every instrument.
const MA_LEN = 20, ATR_DAYS = 14, ON = 1, OFF = 0.5, LOOK = 19, DAYMIN = 1440, HOLE_MIN = 180, ZERO = 1e-11;

// ---- the UK clock, by rule (no zone database needed) -------------------------------------------
function daysFromCivil(y, m, d){ y -= m <= 2 ? 1 : 0; const era = Math.floor(y / 400), yoe = y - era * 400, doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1, doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy; return era * 146097 + doe - 719468; }
function civilFromDays(z){ z += 719468; const era = Math.floor(z / 146097), doe = z - era * 146097, yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365), y = yoe + era * 400, doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)), mp = Math.floor((5 * doy + 2) / 153), d = doy - Math.floor((153 * mp + 2) / 5) + 1, m = mp + (mp < 10 ? 3 : -9); return { y: y + (m <= 2 ? 1 : 0), m, d }; }
const weekdayOf = day => ((day % 7) + 11) % 7;                       // 0 Sunday .. 6 Saturday (day 0 = Thu 1 Jan 1970)
function lastSundayUtcMin(y, m){ let d = 31 - (m === 3 || m === 10 ? 0 : 1); for (;; d--){ const days = daysFromCivil(y, m, d); if (weekdayOf(days) === 0) return days * DAYMIN + 60; } }
const bstCache = new Map();
function bst(y){ let r = bstCache.get(y); if (!r){ r = [lastSundayUtcMin(y, 3), lastSundayUtcMin(y, 10)]; bstCache.set(y, r); } return r; }
// Minutes to add to a UTC minute to get the UK clock (0 or 60). Cached over the interval it holds.
let offLo = 1, offHi = 0, offVal = 0;
function ukOff(utcMin){
  if (utcMin >= offLo && utcMin < offHi) return offVal;
  const y = civilFromDays(Math.floor(utcMin / DAYMIN)).y, [a, b] = bst(y);
  if (utcMin < a){ offLo = bst(y - 1)[1]; offHi = a; offVal = 0; } else if (utcMin < b){ offLo = a; offHi = b; offVal = 60; } else { offLo = b; offHi = bst(y + 1)[0]; offVal = 0; }
  return offVal;
}
// The New York clock: summer time from the first Sunday of April to the last Sunday of October through
// 2006, from the second Sunday of March to the first Sunday of November since; the change is at 02:00 local
// (07:00 UTC in spring, 06:00 UTC in autumn). Minutes New York is behind UTC: 240 or 300.
function nthSunday(y, m, n){ const first = daysFromCivil(y, m, 1); return first + (7 - weekdayOf(first)) % 7 + 7 * (n - 1); }
function lastSunday(y, m){ let d = daysFromCivil(y, m + 1, 1) - 1; while (weekdayOf(d) !== 0) d--; return d; }
const usCache = new Map();
function usDst(y){ let r = usCache.get(y); if (!r){ r = y >= 2007 ? [nthSunday(y, 3, 2) * DAYMIN + 420, nthSunday(y, 11, 1) * DAYMIN + 360] : [nthSunday(y, 4, 1) * DAYMIN + 420, lastSunday(y, 10) * DAYMIN + 360]; usCache.set(y, r); } return r; }
function usOff(utcMin){ const [a, b] = usDst(civilFromDays(Math.floor(utcMin / DAYMIN)).y); return utcMin >= a && utcMin < b ? 240 : 300; }

// ---- zip (stored or deflated entries; histdata's zips hold one .csv and one .txt) --------------
function zipOpen(file){
  const buf = fs.readFileSync(file); let i = buf.length - 22; while (i >= 0 && buf.readUInt32LE(i) !== 0x06054b50) i--;
  if (i < 0) throw new Error('not a zip: ' + file);
  const count = buf.readUInt16LE(i + 10); let p = buf.readUInt32LE(i + 16); const entries = [];
  for (let k = 0; k < count; k++){ const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
    entries.push({ name: buf.toString('utf8', p + 46, p + 46 + nl), method, csize, lho }); p += 46 + nl + el + cl; }
  return { buf, entries };
}
function zipRead(z, e){ const b = z.buf, start = e.lho + 30 + b.readUInt16LE(e.lho + 26) + b.readUInt16LE(e.lho + 28), raw = b.subarray(start, start + e.csize); return e.method === 0 ? raw : zlib.inflateRawSync(raw); }

// ---- histdata.com M1 rows ---------------------------------------------------------------------------
// The stamp is New York wall time (EST or EDT by the American rule) through 2018 and Europe/London local
// time minus five hours from 2019 (CLAUDE.md §1b). The two agree except in the weeks when the UK and US
// clocks are out of step, and there the files settle it: the week's last bar, 17:00 in New York, reads
// 22:00 UK in every clock-gap week to 2018 on the London reading (21:00 is true) and 21:00 from 2019;
// 1,764 of 1,821 such boundaries to 2018 follow New York and 1,247 of 1,446 from 2019 follow London
// (verified 12 Dec 2026). Any cut between 5 Nov 2018 and 9 Mar 2019 is the same. Calls
// row(utcMin, ukOffsetMin, o, h, l, c) in file order; years are read from the yearly zips and, where a
// year has none, from its monthly zips. A row with a price that is not positive, or a high under its low,
// is dropped and counted in opts.stats.dropped (EUR/USD carries one negative price, on 11 Sep 2001); the
// space-padded prices of March 2004 are read.
const NY_UNTIL = 2019;
function histFiles(sym, dir = path.join(ROOT, 'data')){
  const yearly = new Map(), monthly = new Map();
  for (const f of fs.readdirSync(dir)){ let m = new RegExp(`^hist_${sym}_(\\d{4})\\.zip$`).exec(f); if (m){ yearly.set(+m[1], path.join(dir, f)); continue; }
    m = new RegExp(`^hist_${sym}_(\\d{4})_(\\d{2})\\.zip$`).exec(f); if (m){ if (!monthly.has(+m[1])) monthly.set(+m[1], []); monthly.get(+m[1]).push([+m[2], path.join(dir, f)]); } }
  const years = Array.from(new Set([...yearly.keys(), ...monthly.keys()])).sort((a, b) => a - b), out = [];
  for (const y of years){ if (yearly.has(y)) out.push(yearly.get(y)); else for (const [, f] of monthly.get(y).sort((a, b) => a[0] - b[0])) out.push(f); }
  return out;
}
function streamHistdata(sym, row, opts = {}){
  const files = histFiles(sym, opts.dir).filter(f => { if (!opts.fromYear) return true; const y = +/_(\d{4})(_\d{2})?\.zip$/.exec(f)[1]; return y >= opts.fromYear && (!opts.toYear || y <= opts.toYear); });
  for (const f of files){
    const z = zipOpen(f); const e = z.entries.find(x => x.name.toLowerCase().endsWith('.csv')); if (!e) continue;
    const b = zipRead(z, e), n = b.length; let p = 0;
    const st = opts.stats || null;
    const num = () => { let v = 0, c = b[p], neg = false; if (c === 45){ neg = true; c = b[++p]; } while (c >= 48 && c <= 57){ v = v * 10 + c - 48; c = b[++p]; } if (c === 46){ let f = 1; c = b[++p]; while (c >= 48 && c <= 57){ f /= 10; v += (c - 48) * f; c = b[++p]; } } while (b[p] === 32) p++; return neg ? -v : v; };
    while (p + 20 < n){
      if (b[p] < 48 || b[p] > 57){ while (p < n && b[p] !== 10) p++; p++; continue; }
      const y = (b[p] - 48) * 1000 + (b[p + 1] - 48) * 100 + (b[p + 2] - 48) * 10 + b[p + 3] - 48, mo = (b[p + 4] - 48) * 10 + b[p + 5] - 48, d = (b[p + 6] - 48) * 10 + b[p + 7] - 48, hh = (b[p + 9] - 48) * 10 + b[p + 10] - 48, mi = (b[p + 11] - 48) * 10 + b[p + 12] - 48;
      p += 16; const o = num(); p++; const h = num(); p++; const l = num(); p++; const c = num();
      while (p < n && b[p] !== 10) p++; p++;
      const stamp = daysFromCivil(y, mo, d) * DAYMIN + hh * 60 + mi; let utc, off;
      if (y < NY_UNTIL){ utc = stamp + 240; if (usOff(utc) !== 240) utc = stamp + 300; off = ukOff(utc); }   // New York wall time: summer time if the instant, read as EDT, is inside it
      else { const uk = stamp + 300; off = ukOff(uk - 60) === 60 ? 60 : 0; utc = uk - off; }                  // the UK clock less five hours: summer time if the instant, read as BST, is inside BST
      if (o > 0 && l > 0 && c > 0 && h >= l){ if (st) st.rows = (st.rows || 0) + 1; row(utc, off, o, h, l, c); } else if (st) st.dropped = (st.dropped || 0) + 1;
    }
  }
}

// ---- bars and the daily ATR -----------------------------------------------------------------------
class Bars {
  constructor(minutes){ this.B = minutes; this.cap = 1 << 16; this.n = 0; this.cur = -1;
    this.t = new Int32Array(this.cap); this.h = new Float64Array(this.cap); this.l = new Float64Array(this.cap); this.c = new Float64Array(this.cap); this.atr = new Float64Array(this.cap); this.ukDay = new Int32Array(this.cap); this.ukMin = new Int16Array(this.cap); }
  grow(){ const cap = this.cap * 2; for (const k of ['t', 'h', 'l', 'c', 'atr', 'ukDay', 'ukMin']){ const a = new this[k].constructor(cap); a.set(this[k]); this[k] = a; } this.cap = cap; }
  add(utcMin, off, h, l, c, atr){
    const b = utcMin - ((utcMin + off) % this.B + this.B) % this.B;   // the UK clock's grid (UTC's for an hour or less; 00:00, 04:00 ... UK on the 4-hour chart)
    if (b !== this.cur){ if (b < this.cur) return; if (this.n === this.cap) this.grow(); const i = this.n++, loc = b + off, day = Math.floor(loc / DAYMIN);
      this.t[i] = b; this.h[i] = h; this.l[i] = l; this.c[i] = c; this.atr[i] = atr; this.ukDay[i] = day; this.ukMin[i] = loc - day * DAYMIN; this.cur = b; }
    else { const i = this.n - 1; if (h > this.h[i]) this.h[i] = h; if (l < this.l[i]) this.l[i] = l; this.c[i] = c; }
  }
}
// Streaming daily ATR by the generator's rule. add() returns the ATR in force for the row's UK day
// (NaN until 14 trading days have completed); days[] keeps every trading day for the record.
// A hole of more than HOLE_DAYS calendar days between trading days (a stretch of the history thrown out
// by the audit, or never served) starts the ATR again: the move across the hole is not a day's range.
// spoil() marks the day in progress as no trading day (a day the source has damaged: range_study.js pass1).
const HOLE_DAYS = 10;
class DailyAtr {
  constructor(bucketMin = 15, minBuckets = 24){ this.bm = bucketMin; this.minB = minBuckets; this.day = -1; this.atr = NaN; this.cnt = 0; this.acc = 0; this.pc = NaN; this.days = []; this.prev = -1; this.resets = 0; this.bad = false; this.spoiled = 0; }
  spoil(){ if (!this.bad){ this.bad = true; this.spoiled++; } }
  close(){ const wd = weekdayOf(this.day); if (this.day >= 0 && wd >= 1 && wd <= 5 && this.nb >= this.minB && !this.bad){
      if (this.prev >= 0 && this.day - this.prev > HOLE_DAYS){ this.cnt = 0; this.acc = 0; this.atr = NaN; this.pc = NaN; this.resets++; }
      this.prev = this.day;
      const tr = Math.max(this.hi - this.lo, isNaN(this.pc) ? 0 : Math.abs(this.hi - this.pc), isNaN(this.pc) ? 0 : Math.abs(this.lo - this.pc)); this.pc = this.cl;
      if (this.cnt < ATR_DAYS){ this.acc += tr; this.cnt++; if (this.cnt === ATR_DAYS) this.atr = this.acc / ATR_DAYS; } else this.atr = (this.atr * (ATR_DAYS - 1) + tr) / ATR_DAYS;
      this.days.push([this.day, this.hi - this.lo, tr, this.atr, this.cl]); } }
  add(day, locMin, h, l, c){
    if (day !== this.day){ this.close(); this.day = day; this.hi = h; this.lo = l; this.nb = 0; this.bk = -1; this.bad = false; }
    else { if (h > this.hi) this.hi = h; if (l < this.lo) this.lo = l; }
    this.cl = c; const bk = Math.floor(locMin / this.bm); if (bk !== this.bk){ this.bk = bk; this.nb++; }
    return this.prev >= 0 && day - this.prev > HOLE_DAYS ? NaN : this.atr;
  }
}

// ---- the audit band: what IG's own daily bars say the price was ------------------------------------
// file: a daily file written by tools/fetch_tv.js. A daily bar belongs to the day its stamp plus six hours
// falls on (IG's FX day opens at 17:00 New York, its index day at midnight UK). The band of a UK day is
// the lowest low and the highest high of IG's bars for the day before, the day and the day after
// (Infinity / -Infinity where IG has none of the three): the range a minute bar has to sit in to be believed.
// A weekday without a candle of its own is a day IG did not trade, or one its daily file lacks: it gets no band,
// so the history's minutes on it are dropped rather than judged by the neighbours' range (gold's 30 Sep 2025
// lost 450 real minutes of a fall that way until 12 Dec 2026). A weekend day keeps the neighbours' band: IG's FX
// week opens on a Sunday evening under Monday's candle. own[i] marks the weekdays with a candle of their own;
// trading(d) says whether IG traded on weekday d: a weekday with a candle of its own or in one of opts.others, the
// files of siblings that keep the same calendar (TradingView's IG files lack some days IG traded, 1 Nov 2024 on most
// of them), but not on the days opts.except(d) names; or, where the caller gives one, opts.calendar(d) in place of
// the files. Outside the file any weekday is taken to be a trading day. The band stays the instrument's own: a
// sibling's candle or a calendar says the market was open, not where this instrument traded.
function igBand(file, opts){
  if (!fs.existsSync(file)) return null;
  const bars = JSON.parse(fs.readFileSync(file, 'utf8')).bars; if (!bars.length) return null;
  const dayOf = b => Math.floor((b[0] / 60000 + 360) / DAYMIN), d0 = dayOf(bars[0]) - 1, d1 = dayOf(bars[bars.length - 1]) + 1, n = d1 - d0 + 1;
  // dlo, dhi: each day's own candle alone (a day being the one its candle is dated to, as for own).
  const lo = new Float64Array(n).fill(Infinity), hi = new Float64Array(n).fill(-Infinity), own = new Uint8Array(n), dlo = new Float64Array(n).fill(Infinity), dhi = new Float64Array(n).fill(-Infinity);
  for (const b of bars){ if (!(b[3] > 0) || !(b[2] >= b[3])) continue; const d = dayOf(b), w = weekdayOf(d); if (w >= 1 && w <= 5) own[d - d0] = 1; if (b[3] < dlo[d - d0]) dlo[d - d0] = b[3]; if (b[2] > dhi[d - d0]) dhi[d - d0] = b[2]; for (let k = d - 1; k <= d + 1; k++){ const i = k - d0; if (b[3] < lo[i]) lo[i] = b[3]; if (b[2] > hi[i]) hi[i] = b[2]; } }
  const first = dayOf(bars[0]), last = dayOf(bars[bars.length - 1]);
  for (let i = 0; i < n; i++){ const w = weekdayOf(d0 + i); if (w >= 1 && w <= 5 && !own[i]){ lo[i] = Infinity; hi[i] = -Infinity; } }
  const alt = new Uint8Array(n), cal = opts && opts.calendar;
  for (const f of (opts && opts.others) || []){ if (!fs.existsSync(f)) continue;
    for (const b of JSON.parse(fs.readFileSync(f, 'utf8')).bars){ if (!(b[3] > 0) || !(b[2] >= b[3])) continue; const d = dayOf(b), w = weekdayOf(d); if (w >= 1 && w <= 5 && d >= d0 && d <= d1 && !(opts.except && opts.except(d))) alt[d - d0] = 1; } }
  const trading = d => { const w = weekdayOf(d); if (w < 1 || w > 5) return false; if (cal) return !!cal(d); return d < first || d > last ? true : !!(own[d - d0] || alt[d - d0]); };
  return { d0, d1, lo, hi, own, alt, dlo, dhi, first, last, trading, dayOf: u => Math.floor((u + 360) / DAYMIN) };
}
function sma(c, n, len = MA_LEN){ const e = new Float64Array(n).fill(NaN); let s = 0;
  for (let i = 0; i < n; i++){ s += c[i]; if (i >= len) s -= c[i - len]; if (i >= len - 1){ if ((i & 4095) === 0){ s = 0; for (let j = i - len + 1; j <= i; j++) s += c[j]; } e[i] = s / len; } } return e; }

// ---- the trend episodes ---------------------------------------------------------------------------
// S: { n, t (UTC minutes), h, l, c, atr } as parallel arrays; atr may be one number for every bar.
// Returns { list, open, ma, state, elig, since, L }: finished episodes, the one still running at the last
// bar (or null), the per-bar state, elig[i] = 1 where an entry could be read at bar i (the average and its
// 15-minute move clear of any hole, the state known, the ATR defined) and since[i], the bars since the feed
// last resumed after a hole. Each episode: dir, iE (entry bar), iO/pO (origin),
// iX/pX (extreme), iEnd, cE (entry close), atr (at entry), reX (the extreme as it stood at the entry),
// rMax (the largest slope ratio), z, a0, dens (the share of the 20 + L bars behind the entry that exist).
// opts.bridge(i): true where the break before bar i is one the owner's chart has too (the swing charts'
// weekends): no hole there, and the bridged minutes do not count against dens.
function detect(S, B, th, opts = {}){
  const L = Math.max(1, Math.round(15 / B)), need = MA_LEN - 1 + L, n = S.n, t = S.t, h = S.h, l = S.l, c = S.c, atrArr = typeof S.atr === 'number' ? null : S.atr, atrConst = atrArr ? 0 : S.atr;
  const on = (opts.on == null ? ON : opts.on) * th, off = (opts.off == null ? OFF : opts.off) * th, look = opts.look == null ? LOOK : opts.look, hole = opts.hole == null ? HOLE_MIN : opts.hole, bridge = opts.bridge || null;
  const ma = sma(c, n), state = new Int8Array(n), elig = new Uint8Array(n), since = new Int32Array(n), list = [], lastExt = [-1, -1], brAt = bridge ? new Float64Array(n) : null;
  let st = 0, cur = null, zUp = -1, zDn = -1, start = 0, known = false;  // start: the first bar after the last hole; known: the state does not depend on what came before it
  const finish = (e, iEnd) => { e.iEnd = iEnd; lastExt[e.dir > 0 ? 1 : 0] = e.iX; e.dens = (need + 1) / ((t[e.iE] - t[e.iE - need] - (brAt ? brAt[e.iE] - brAt[e.iE - need] : 0)) / B + 1); list.push(e); };
  for (let i = 1; i < n; i++){
    const gap = t[i] - t[i - 1] - B; if (brAt) brAt[i] = brAt[i - 1] + (gap >= hole && bridge(i) ? gap : 0);
    if (gap >= hole && !(brAt && brAt[i] > brAt[i - 1])){ if (cur){ finish(cur, i - 1); cur = null; } st = 0; start = i; known = false; }
    since[i] = i - start;
    if (i - start < need) continue;                                      // the average, or its 15-minute move, still straddles the hole
    const a = atrArr ? atrArr[i] : atrConst, d0 = ma[i] - ma[i - L], d = Math.abs(d0) < ZERO * Math.abs(ma[i]) ? 0 : d0;
    if (!(a > 0)){ if (cur){ finish(cur, i - 1); cur = null; } st = 0; known = false; continue; }
    const sg = d > 0 ? 1 : d < 0 ? -1 : 0, ad = Math.abs(d), prev = st;
    if (!known){ if (ad >= off * a) continue; known = true; zUp = zDn = i - 1; }   // under the holding level: flat, whatever the bars before the hole were doing
    elig[i] = 1;
    st = (prev !== 0 && sg === prev && ad >= off * a) ? prev : (ad >= on * a ? sg : 0);
    if (st !== prev){
      if (cur){ finish(cur, i - 1); cur = null; }
      if (st !== 0){
        const up = st > 0, z = up ? zUp : zDn, a0 = Math.max(z - look, lastExt[up ? 1 : 0] + 1);   // z - look never reaches back past the hole, and the last extreme is behind this bar
        let iO = a0, pO = up ? l[a0] : h[a0]; for (let k = a0 + 1; k <= i; k++){ if (up ? l[k] < pO : h[k] > pO){ pO = up ? l[k] : h[k]; iO = k; } }
        let iX = iO, pX = up ? h[iO] : l[iO]; for (let k = iO + 1; k <= i; k++){ if (up ? h[k] > pX : l[k] < pX){ pX = up ? h[k] : l[k]; iX = k; } }
        cur = { dir: st, iE: i, iO, pO, iX, pX, cE: c[i], atr: a, reX: pX, rMax: ad / (th * a), z, a0 };
      }
    } else if (cur){
      if (cur.dir > 0 ? h[i] > cur.pX : l[i] < cur.pX){ cur.pX = cur.dir > 0 ? h[i] : l[i]; cur.iX = i; }
      const r = ad / (th * a); if (r > cur.rMax) cur.rMax = r;
    }
    state[i] = st;
    if (sg <= 0) zUp = i; if (sg >= 0) zDn = i;
  }
  return { list, open: cur, ma, state, elig, since, L };
}

// ---- other bar sources ------------------------------------------------------------------------------
// TradingView files written by tools/fetch_tv.js: { fetched, bars: [[utc_ms, o, h, l, c, v], ...] }. The rows carry
// fetchedDay, the UK day of the fetch: that day was still in progress when the file was written.
function readTv(file){ const j = JSON.parse(fs.readFileSync(file, 'utf8')), rows = j.bars.filter(b => b[4] > 0).map(b => [Math.round(b[0] / 60000), b[1], b[2], b[3], b[4]]);
  const u = Math.floor((Date.parse(j.fetched || '') || fs.statSync(file).mtimeMs) / 60000); rows.fetchedDay = Math.floor((u + ukOff(u)) / DAYMIN); return rows; }
// Yahoo v8 chart responses saved to disk. Null entries are skipped; a stamp off the bar grid is the closing snapshot and is dropped.
function readYahoo(file, minutes){ const j = JSON.parse(fs.readFileSync(file, 'utf8')), r = j.chart.result[0], ts = r.timestamp || [], q = r.indicators.quote[0], out = [];
  for (let i = 0; i < ts.length; i++){ const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i]; if (o == null || h == null || l == null || c == null) continue; if (ts[i] % (minutes * 60) !== 0) continue; out.push([Math.round(ts[i] / 60), o, h, l, c]); }
  return out.sort((a, b) => a[0] - b[0]); }
// Rows [utcMin, o, h, l, c] -> Bars at `minutes`, with the ATR from atrOf(ukDay) (a Map or a function) or, when absent, from the rows themselves.
function barsFromRows(rows, minutes, atrOf){
  const B = new Bars(minutes), D = atrOf ? null : new DailyAtr(15, 24); let last = -1;
  const get = atrOf ? (typeof atrOf === 'function' ? atrOf : d => { const v = atrOf.get(d); return v === undefined ? NaN : v; }) : null;
  for (const r of rows){ if (r[0] <= last) continue; last = r[0]; const off = ukOff(r[0]), loc = r[0] + off, day = Math.floor(loc / DAYMIN);
    const atr = D ? D.add(day, loc, r[2], r[3], r[4]) : get(day); B.add(r[0], off, r[2], r[3], r[4], atr); }
  return { bars: B, daily: D };
}
// The ATR in force on each UK day, from rows of any bar length (bucketMin = that length; six hours of buckets make a trading day).
// Rows on or after untilDay are left out: the day a file was fetched on is a day in progress, and counted as a
// completed one it wrote an ATR 3-4% low through the morning under that day's date (measured 12 Dec 2026).
function atrByDay(rows, bucketMin, untilDay = rows.fetchedDay === undefined ? Infinity : rows.fetchedDay){ const D = new DailyAtr(bucketMin, Math.ceil(360 / bucketMin)), m = new Map(); let last = -1;
  for (const r of rows){ if (r[0] <= last) continue; last = r[0]; const loc = r[0] + ukOff(r[0]), day = Math.floor(loc / DAYMIN); if (day >= untilDay) break; const a = D.add(day, loc, r[2], r[3], r[4]); if (!m.has(day)) m.set(day, a); }
  D.close(); const lastDay = D.days.length ? D.days[D.days.length - 1][0] : null;
  if (untilDay !== Infinity && lastDay !== null) for (let d = lastDay + 1; d <= untilDay; d++) if (!m.has(d) || d === untilDay) m.set(d, D.atr);   // in force until the next day completes
  return { map: m, daily: D, last: D.atr, lastDay }; }

// ---- episodes on disk (data/ranges/<key>_m<chart>.bin + .json) ---------------------------------------
const COLS = ['tE', 'tO', 'tX', 'tEnd', 'dir', 'pO', 'pX', 'cE', 'atr', 'pXe', 'rMax', 'dens', 'ukMin', 'ukDay', 'bars'];
function saveTrends(dir, key, ch, rows, meta){ fs.mkdirSync(dir, { recursive: true }); const a = new Float64Array(rows.length * COLS.length); rows.forEach((r, i) => a.set(r, i * COLS.length));
  fs.writeFileSync(path.join(dir, `${key}_m${ch}.bin`), Buffer.from(a.buffer)); fs.writeFileSync(path.join(dir, `${key}_m${ch}.json`), JSON.stringify(Object.assign({ key, chart: ch, cols: COLS, n: rows.length }, meta))); }
function loadTrends(dir, key, ch){ const f = path.join(dir, `${key}_m${ch}.bin`); if (!fs.existsSync(f)) return null; const meta = JSON.parse(fs.readFileSync(path.join(dir, `${key}_m${ch}.json`), 'utf8')), buf = fs.readFileSync(f), a = new Float64Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length)), nc = meta.cols.length, n = a.length / nc, T = { n, meta };
  meta.cols.forEach((name, j) => { const col = new Float64Array(n); for (let i = 0; i < n; i++) col[i] = a[i * nc + j]; T[name] = col; }); return T; }

module.exports = { ROOT, MA_LEN, ATR_DAYS, ON, OFF, LOOK, DAYMIN, HOLE_MIN, HOLE_DAYS, ZERO, NY_UNTIL, COLS, daysFromCivil, civilFromDays, weekdayOf, ukOff, usOff, zipOpen, zipRead, histFiles, streamHistdata, Bars, DailyAtr, igBand, sma, detect, readTv, readYahoo, barsFromRows, atrByDay, saveTrends, loadTrends };
