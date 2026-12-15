#!/usr/bin/env node
// The trend-range study (CLAUDE.md §13): how far a trend travels, wick to wick, per instrument and chart.
//
//   node tools/range_study.js pass1 [--sym eurusd,grxeur] [--jobs 5]   episodes from the histdata history -> data/ranges/
//   node tools/range_study.js feeds                                    episodes from the IG feed (data/tv), Dukascopy and Yahoo
//   node tools/range_study.js table [--dry] [--out dir]                data/range_table.json and the RANGE_DATA literal in ranges.js
//   node tools/range_study.js atr                                      the current IG ATR alone, into both (after fetch_tv.js --res 60)
//   node tools/range_study.js thswing [--share 0.45] [--check] [--dry]  the swing charts' trending levels -> data/th_fit.json (swing20)
//
// pass1 streams every histdata zip on disk once per instrument, builds the 2-, 5- and 15-minute bars (and the
// swing charts' 30-minute, 1-hour and 4-hour bars once thswing has fitted their levels) as they
// exist (nothing filled) with the generator's daily ATR, runs tools/range_lib.js detect() at the board's
// thresholds (data/th_fit.json) and keeps every episode whose entry falls on a UK weekday. The episodes go to data/ranges/<key>_m<chart>.bin (+ .json meta), which is not committed; `table`
// reads them, so the definition of the table can change without touching the bars again.
// RANGE_OUT=<dir> keeps the episode files somewhere else and `table --out <dir>` writes the table there and
// leaves ranges.js alone: together they let a changed definition be tried beside the committed one.
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const R = require('./range_lib.js');
// The trending levels: the board's three charts from the 20SMA fit (tools/fit_th.js, key sma20), the swing
// charts' from thswing below (key swing20). A swing chart without a level is left out until it is fitted.
const FIT = JSON.parse(fs.readFileSync(path.join(R.ROOT, 'data', 'th_fit.json'), 'utf8')), TH = Object.assign({}, FIT.sma20.th, FIT.swing20 ? FIT.swing20.th : {});
const DAY_CHARTS = [15, 5, 2], SWING_CHARTS = [30, 60, 240], isSwing = ch => +ch >= 30;
const CHARTS = DAY_CHARTS.concat(SWING_CHARTS.filter(ch => TH[ch] > 0)), OUT = process.env.RANGE_OUT || path.join(R.ROOT, 'data', 'ranges'), TV = path.join(R.ROOT, 'data', 'tv');
// label, histdata symbol, IG symbol on TradingView, points per unit of price as ProRealTime shows it, group
const INSTRUMENTS = [
  ['FTSE 100', 'ukxgbp', 'IG:FTSE', 1, 'Indices'], ['Germany 40', 'grxeur', 'IG:DAX', 1, 'Indices'], ['France 40', 'frxeur', 'IG:CAC', 1, 'Indices'],
  ['Wall Street', null, 'IG:DOW', 1, 'Indices'], ['US Tech 100', 'nsxusd', 'IG:NASDAQ', 1, 'Indices'], ['US 500', 'spxusd', 'IG:SPTRD', 1, 'Indices'],
  ['EUR/USD', 'eurusd', 'IG:EURUSD', 10000, 'FX — USD pairs'], ['GBP/USD', 'gbpusd', 'IG:GBPUSD', 10000, 'FX — USD pairs'], ['AUD/USD', 'audusd', 'IG:AUDUSD', 10000, 'FX — USD pairs'],
  ['USD/CAD', 'usdcad', 'IG:USDCAD', 10000, 'FX — USD pairs'], ['USD/JPY', 'usdjpy', 'IG:USDJPY', 100, 'FX — USD pairs'], ['USD/CHF', 'usdchf', 'IG:USDCHF', 10000, 'FX — USD pairs'], ['NZD/USD', 'nzdusd', 'IG:NZDUSD', 10000, 'FX — USD pairs'],
  ['EUR/GBP', 'eurgbp', 'IG:EURGBP', 10000, 'FX — EUR crosses'], ['EUR/AUD', 'euraud', 'IG:EURAUD', 10000, 'FX — EUR crosses'], ['EUR/JPY', 'eurjpy', 'IG:EURJPY', 100, 'FX — EUR crosses'],
  ['EUR/CAD', 'eurcad', 'IG:EURCAD', 10000, 'FX — EUR crosses'], ['EUR/CHF', 'eurchf', 'IG:EURCHF', 10000, 'FX — EUR crosses'], ['EUR/NZD', 'eurnzd', 'IG:EURNZD', 10000, 'FX — EUR crosses'],
  ['AUD/JPY', 'audjpy', 'IG:AUDJPY', 100, 'FX — other crosses'], ['Spot Gold', 'xauusd', 'IG:SPOTGOLD', 1, 'Commodities'], ['Chicago Wheat', null, 'IG:CHICAGOWHEAT', 1, 'Commodities'],
];
const keyOf = label => label.toLowerCase().replace(/[^a-z0-9]+/g, '');
const args = require.main === module ? process.argv.slice(2) : [], cmd = args[0], flags = {};   // another tool's command line is not this one's: active_hour.js, range_stats.js load the file
for (let i = 1; i < args.length; i++) if (args[i].startsWith('--')){ flags[args[i].slice(2)] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
const q = (a, p) => { if (!a.length) return NaN; const i = p * (a.length - 1), f = Math.floor(i); return a[f] + (a[Math.min(a.length - 1, f + 1)] - a[f]) * (i - f); };

// The trading day is 08:00 to 21:00 UK (DAY0, DAY1) and the table's day figures are its hours'. The episodes of
// every hour of a weekday are kept all the same: a trend confirmed before 08:00 is still on the chart at the
// open (of the bars of a running trend inside the trading day 16 / 8 / 6% belong to one confirmed outside it
// on the 15- / 5- / 2-minute chart, 70 / 57 / 51% in the 08:00 hour) and such trends are 6-17% smaller, so
// they get cells of their own. An hour of a day is covered when an entry could have been
// read at every one of its bars (range_lib's elig[]) and the feed had by then run SETTLE bars since its last
// hole: the days behind an hour's figures are the days that cover it, so a feed that sleeps overnight
// contributes its afternoons and not its mornings. SETTLE is measured, not assumed: with 21:00-07:00 cut out
// of a round-the-clock feed the trends read after the reopening run 1-5% large until the trends of the
// morning are behind the average - about 40 bars on the 15-minute chart, 54 on the 5-minute, 60 on the
// 2-minute (10, 4.5 and 2 hours) - and match the uncut feed to under 1% after that.
// A feed marked native (IG's own bars, and the feeds that keep IG's hours: Dukascopy's Dow, the wheat future)
// needs no settling: its holes are on the owner's chart too, and a trend read after them is the trend the
// chart shows.
const HOURS = Array.from({ length: 24 }, (x, i) => i), DAY0 = 8, DAY1 = 21, inDay = h => h >= DAY0 && h < DAY1, MIN_DENS = 0.9, SETTLE = { 15: 40, 5: 54, 2: 60, 30: 40, 60: 40, 240: 40 };
// The evening side of the same thing. A history feed that sleeps at night where IG's does not ends the trends
// of its last hours at its close, and they would count as whole trends: with 21:00-07:00 cut out of the
// round-the-clock years the 20:00 hour reads 6-10% short on every chart and the 19:00 hour 2-7% on the
// 15-minute, 2-3% on the 5-minute and under 1% on the 2-minute (verified 12 Dec 2026). An hour of a day is
// therefore covered only when the feed runs on for RUNON minutes after it, unless the feed is native or it
// stops there for the weekend at the hour IG's does: 17:00 in New York (WEEK_END, with five minutes' grace),
// as histdata's FX, gold and US indices do. Its European indices close their week at 21:00 UK, an hour
// before IG's, so their Friday evenings need the run-on like any other.
const RUNON = { 15: 120, 5: 120, 2: 60, 30: 120, 60: 240, 240: 960 }, DAY_HOLE = 1440, WEEK_END = 1015;
const SESSIONS = [[8, 10, 'London open'], [10, 13, 'Late morning'], [13, 16, 'US open'], [16, 18, 'London close'], [18, 21, 'US afternoon']];
// The swing charts: 30-minute, 1-hour and 4-hour (owner, 12 Dec 2026). The same engine and rule at their own
// trending levels (thswing), with these differences. The owner's chart runs its average on across a weekend,
// so a break IG's chart has too is bridged, not a hole (bridgeOf): the average, the state and the trend run on
// across it, as they do in ProRealTime. A trend there lasts hours to days, so its figures are those of every
// weekday hour together (`all`) - no sessions, out-of-hours cells, hours, day types or regime, which were
// measured on the board's charts. SETTLE is 40 bars on each (twice the average, as on the 15-minute chart) and
// RUNON four bars: a feed that sleeps at night where IG's does not (histdata's France 40, and its other European
// indices in their night-less years) never settles on these charts, and its days stay out - its average is not
// IG's. What the bars of a trend in progress went on to do is read over the next four bars (EXT_BARS), not the hour.
// Which breaks are IG's (12 Dec 2026). A break of HOLE_MIN or more before bar i is bridged only where:
//  - it lasts BRIDGE_MAX or less (Easter's four-day close with a margin; the longest of IG's own feeds is the wheat's
//    3.31 days - IG's Dow lacks Mon 29 Jun 2026 in its 30-minute, hourly and daily files, a 3.79-day gap, made a hole
//    below because the other US indices traded that day);
//  - no day IG traded lies wholly inside it, and on a strict feed (the history, Dukascopy's Dow: `strict`, not
//    `cover`, which names the meta's hour masks) no ordinary one loses COVER_MAX or more, counted from the last
//    bar's open. A day IG traded (ig.trading): a weekday with a candle of its own in IG's daily file; for a pair, any
//    weekday but 25 Dec and 1 Jan; for a US index, also an ordinary weekday another US index has a candle for
//    (igBandOf), since TradingView's files lack some days IG traded; without the file, any weekday. The days are
//    counted on the band's clock, UTC plus six hours, on which the breaks bridged on the strict feeds lose 8 hours
//    of an ordinary traded day at most (gold's history) and a feed's lost day 16 or more: Dukascopy's Dow lost
//    eleven Fridays in 2020-25, bridged as weekends until this test, and the history lost days IG traded (German
//    Unity Day 2014 and 2018 and Reformation Day 2017 on Germany 40, 1 Nov 2024 on the US indices and FX, the days
//    of 2008 the audit drops on FX, single days on single pairs). The holidays (holidayDay) are held to the whole-day
//    test on every feed, and IG's own feeds and the wheat future on every day: their exchanges keep short holiday
//    sessions (the wheat's Thanksgiving Friday, 26 Dec and 2 Jan) that the 16-hour test would cut;
//  - on a native feed (IG's own bars, Dukascopy's Dow, the wheat future), a day IG did not trade lies inside it or
//    at either end, or it lasts NIGHT_MAX or less (the wheat future's nightly close, 7.5 hours): a break between
//    two days IG traded, longer than a night, is an outage of the feed - Dukascopy's ran from days to 133 days
//    and were bridged as weekends, carrying Wall Street's swing figures 1-6% high and all three of its records;
//  - on a history feed, which may sleep where IG's does not, it lasts a day or more and begins on a Friday from
//    20:00 UK (histdata's European indices close at 21:00) or after the New York close (16:55 there, any weekday):
//    with the test above, the week's close and the holidays. histdata's GRXEUR carried another index from June 2020
//    to December 2023, which the audit drops; the hole began on a Friday evening, and bridged it made a 3.5-year
//    trend Germany 40's 1-hour record.
const BRIDGE_MAX = 6480, NIGHT_MAX = 480, COVER_MAX = 960;
// The market holidays (band day d): 24-28 Dec, 31 Dec and 1-2 Jan (with the days the UK and the US observe them on),
// Good Friday, Easter Monday, 1 May and the US holidays (Ranges.usHoliday). IG keeps short sessions on many of them -
// the evening reopen on New Year's Day, a US holiday's morning, a payrolls Good Friday - so a break may cover most of
// such a day as IG's chart has it: they are held to the whole-day test.
const easterOf = y => { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31); return R.daysFromCivil(y, mo, ((h + l - 7 * m + 114) % 31) + 1); };
function holidayDay(d){ const c = R.civilFromDays(d); if (c.m === 12 && (c.d >= 24 && c.d <= 28 || c.d === 31) || c.m === 1 && c.d <= 2 || c.m === 5 && c.d === 1) return true;
  const e = easterOf(c.y); return d === e - 2 || d === e + 1 || !!RANGES.usHoliday(`${c.y}-${String(c.m).padStart(2, '0')}-${String(c.d).padStart(2, '0')}`); }
function bridgeOf(B, ch, native, ig, strict){
  const t = B.t, dayOf = u => Math.floor((u + 360) / R.DAYMIN), trading = ig ? ig.trading : d => { const w = R.weekdayOf(d); return w >= 1 && w <= 5; }, memo = new Map(), cut = [];
  let nB = 0, covMax = 0;
  const decide = i => { const stop = t[i - 1] + ch, len = t[i] - stop; if (len > BRIDGE_MAX) return false;
    // How much of each day IG traded the break covers, on the band's clock (day d runs from 18:00 UTC the day before):
    // a whole one refuses it, and on a strict feed COVER_MAX of an ordinary one, counted there from the last bar's open,
    // since the bar may hold a single minute (from its close, a Friday Dukascopy lost in summer covered 15 hours on the
    // 4-hour chart); cov, the most of an ordinary one.
    const d0 = dayOf(stop), d1 = dayOf(t[i]); let cov = 0, no = false;
    for (let d = dayOf(t[i - 1]); d <= d1; d++){ if (!trading(d)) continue; const a = d * R.DAYMIN - 360, z = Math.min(t[i], a + R.DAYMIN);
      if (z - Math.max(stop, a) >= R.DAYMIN) no = true; if (holidayDay(d)) continue;
      const c = z - Math.max(strict ? t[i - 1] : stop, a); if (c > cov) cov = c; if (strict && c >= COVER_MAX) no = true; }
    if (no){ cut.push([stop, len, cov]); return false; }
    let ok; if (native) ok = d1 - d0 > 1 || !trading(d0) || !trading(d1) || len <= NIGHT_MAX;
    else if (len < DAY_HOLE) ok = false;
    else { const loc = stop + R.ukOff(stop), wd = R.weekdayOf(Math.floor(loc / R.DAYMIN)), ukm = ((loc % R.DAYMIN) + R.DAYMIN) % R.DAYMIN, nym = (((stop - R.usOff(stop)) % R.DAYMIN) + R.DAYMIN) % R.DAYMIN;
      ok = (wd === 5 && ukm >= 1200) || nym >= WEEK_END; }
    if (ok){ nB++; if (cov > covMax) covMax = cov; } return ok; };
  const fn = i => { let v = memo.get(i); if (v === undefined){ v = decide(i); memo.set(i, v); } return v; };
  // For the episode files' meta: the breaks bridged, the most of a traded day one of them covered, and the breaks of
  // BRIDGE_MAX or less refused because they covered a traded day ([start, length, cover], UTC minutes).
  fn.report = () => ({ n: nB, covMax: Math.round(covMax), cut: cut.length ? cut.map(([s, l, c]) => [s, Math.round(l), Math.round(c)]) : undefined });
  return fn;
}
// The bar-level table (harvest). For every bar of a counted trend, from its entry to its end:
//   run    the run so far against the median final range of trends entered in that hour (lower edges EXT_RUN)
//   gb     how much of the run the bar's close has given back from the furthest wick (EXT_GB)
//   since  bars since that wick (EXT_SINCE)
//   ses    the session the bar itself falls in (SESSIONS, then one bin for bars outside 08:00-21:00)
//   slope  whether the 20SMA's move is still at the trending level
// kept in four slices - the years before EXT_FROM and from it, even and odd - so that `table` can build the
// page's table on the recent feed and score it out of sample without touching the bars again.
const EXT_RUN = [0, 0.8, 1, 1.3, 1.6, 2, 3], EXT_GB = [0, 0.1, 0.2, 0.35, 0.5], EXT_SINCE = [0, 1, 3, 6, 16], EXT_NSES = SESSIONS.length + 1, EXT_FROM = 2019, EXT_SLICES = 4, EXT_HOUR = 60, EXT_CAP = 0.999, EXT_BARS = 4;
const EXT_X = [[1.1, 'x10'], [1.25, 'x25'], [1.5, 'x50'], [2, 'x100'], [3, 'x200']], EXT_KEYS = ['n', 'done'].concat(EXT_X.map(x => x[1]), ['more', 'n60', 'p60']);
// The counts go to disk as one string each, an empty field for a zero (most cells are empty): a third of the space.
const packExt = a => Array.from(a, x => x ? String(+x.toFixed(3)) : '').join(','), unpackExt = s => typeof s === 'string' ? s.split(',').map(Number) : s;
const EXT_SIZE = EXT_SLICES * EXT_NSES * EXT_RUN.length * EXT_GB.length * EXT_SINCE.length * 2;
const extIdx = (sl, ses, rb, gb, sb, st) => ((((sl * EXT_NSES + ses) * EXT_RUN.length + rb) * EXT_GB.length + gb) * EXT_SINCE.length + sb) * 2 + st;
const binOf = (edges, v) => { let b = 0; for (let i = 1; i < edges.length; i++) if (v >= edges[i] - 1e-9) b = i; return b; };
const sesOfHour = h => { for (let i = 0; i < SESSIONS.length; i++) if (h >= SESSIONS[i][0] && h < SESSIONS[i][1]) return i; return SESSIONS.length; };
// The regime: how far the 14-day ATR has moved in REGIME_DAYS trading days (see regimeFit).
const REGIME_DAYS = 5;
// Episodes of one chart -> rows for disk, with the day index behind them. ig: the instrument's IG daily band
// (R.igBand), which says which breaks IG's chart has (bridgeOf).
function harvest(B, ch, extra, ig){
  const t = B.t, n = B.n, native = !!(extra && extra.native), swing = isSwing(ch), bridge = swing ? bridgeOf(B, ch, native, ig, !native || !!(extra && extra.strict)) : null, settle = native ? 0 : SETTLE[ch], runon = native ? 0 : RUNON[ch];
  const det = R.detect(B, ch, TH[ch], bridge ? { bridge } : {}), isHole = j => t[j] - t[j - 1] - ch >= R.HOLE_MIN && !(bridge && bridge(j));
  // stopAt[i]: the minute at which the feed next stops for a hole (the end of the last bar before it); longHole[i]: that hole lasts a day or more and
  // begins at the week's close on IG's chart, or the file ends first.
  const stopAt = new Int32Array(n), longHole = new Uint8Array(n);
  { let stop = n ? t[n - 1] + ch : 0, lg = 1; for (let i = n - 1; i >= 0; i--){ if (i + 1 < n && isHole(i + 1)){ stop = t[i] + ch; lg = t[i + 1] - t[i] - ch >= DAY_HOLE && (((stop - R.usOff(stop)) % R.DAYMIN) + R.DAYMIN) % R.DAYMIN >= WEEK_END ? 1 : 0; } stopAt[i] = stop; longHole[i] = lg; } }
  // Days: how many bars each UK weekday holds between 08:00 and 21:00, against what a full day of this feed holds. Hours: every hour of the day.
  const cnt = new Map(), atr0 = new Map(), hourN = new Map(), hourE = new Map();
  for (let i = 0; i < n; i++){ const m = B.ukMin[i], d = B.ukDay[i]; if (m >= DAY0 * 60 && m < DAY1 * 60){ cnt.set(d, (cnt.get(d) || 0) + 1); if (!atr0.has(d)) atr0.set(d, B.atr[i]); }
    const k = d * 32 + Math.floor(m / 60); hourN.set(k, (hourN.get(k) || 0) + 1);
    if (det.elig[i] && det.since[i] >= settle && (native || longHole[i] || stopAt[i] - (t[i] - m % 60 + 60) >= runon)) hourE.set(k, (hourE.get(k) || 0) + 1); }
  const dayList = Array.from(cnt.keys()).filter(d => { const w = R.weekdayOf(d); return w >= 1 && w <= 5; }).sort((a, b) => a - b);
  // What a full day holds. The history: the 95th percentile of the last 250 days, so that its thin early years fall short. A native feed: the median of the
  // 21 days around the day, because its session changes length with the season (IG's wheat bars end at 17:30 UTC all year: 39 bars a day in summer, 35 in winter).
  const cnts = dayList.map(d => cnt.get(d)), recent = cnts.slice(-250).sort((a, b) => a - b), expected = Math.min(780 / ch, recent.length ? q(recent, 0.95) : 780 / ch);
  const expOf = native ? k => Math.min(780 / ch, q(cnts.slice(Math.max(0, k - 10), k + 11).sort((a, b) => a - b), 0.5)) : () => expected;
  const valid = dayList.filter((d, k) => cnts[k] >= 0.9 * expOf(k) && atr0.get(d) > 0);
  const cover = valid.map(d => { let mask = 0; for (let b = 0; b < HOURS.length; b++){ const k = d * 32 + b, c = hourN.get(k); if (c && hourE.get(k) === c) mask |= 1 << b; } return mask; });
  const rows = [];
  for (const e of det.list){ const m = B.ukMin[e.iE], d = B.ukDay[e.iE], w = R.weekdayOf(d); if (w < 1 || w > 5) continue;
    rows.push([t[e.iE], t[e.iO], t[e.iX], t[e.iEnd], e.dir, e.pO, e.pX, e.cE, e.atr, e.reX, e.rMax, e.dens, m, d, e.iEnd - e.iE + 1]); }
  // The bars of a trend in progress (the bar-level table, above). Counted trends only: valid day, covered hour,
  // bars behind the entry present. What each bar's trend went on to do: no further extreme (done); a final range
  // 1.1, 1.25, 1.5, 2 or 3 times the run so far or more (x10 ... x200, the steps from which `table` reads the
  // median and the 75th percentile of the final range over the run); how much further (ATR units, the final range
  // capped at the instrument's 99.9th percentile as the cell statistics are); and whether price went beyond the
  // wick within EXT_HOUR minutes (EXT_BARS bars on a swing chart) whatever the trend state did (p60, of the n60
  // bars whose horizon is whole: no hole begins inside it and the feed does not end first). Whether a bar is scored
  // is decided before its outcome: a horizon cut short by a hole once counted only where price had passed already,
  // 2-5 points too high on a feed that sleeps at night (12 Dec 2026).
  const coverOf = new Map(valid.map((d, k) => [d, cover[k]])), sel = [], byH = HOURS.map(() => []);
  for (const e of det.list){ const m = B.ukMin[e.iE], d = B.ukDay[e.iE], b = Math.floor(m / 60), mk = coverOf.get(d); if (mk === undefined || b < 0 || b >= HOURS.length || !(mk & (1 << b))) continue; if (!native && e.dens < MIN_DENS) continue;
    sel.push(e); byH[b].push(Math.abs(e.pX - e.pO) / e.atr); }
  const allR = sel.map(e => Math.abs(e.pX - e.pO) / e.atr).sort((a, b) => a - b), hourMed = byH.map(v => !swing && v.length >= 20 ? q(v.sort((a, b) => a - b), 0.5) : (allR.length ? q(allR, 0.5) : NaN)), capR = allR.length ? q(allR, EXT_CAP) : Infinity;
  const ext = {}, extTr = new Array(EXT_SLICES).fill(0); for (const k of EXT_KEYS) ext[k] = new Float64Array(EXT_SIZE);
  const L = det.L, ma = det.ma, nextHole = new Int32Array(n);                    // nextHole[i]: the first bar after a hole that follows bar i, or n
  { let nh = n; for (let i = n - 1; i >= 0; i--){ nextHole[i] = nh; if (i > 0 && isHole(i)) nh = i; } }
  for (const e of sel){ const up = e.dir > 0, unit = hourMed[Math.floor(B.ukMin[e.iE] / 60)] * e.atr, Rf = Math.abs(e.pX - e.pO), RfW = Math.min(Rf, capR * e.atr); if (!(unit > 0)) continue;
    const y = R.civilFromDays(B.ukDay[e.iE]).y, sl = (y >= EXT_FROM ? 2 : 0) + (y & 1); extTr[sl]++;
    let px = up ? B.h[e.iO] : B.l[e.iO], ix = e.iO;
    for (let i = e.iO; i <= e.iEnd; i++){ if (i > e.iO && (up ? B.h[i] > px : B.l[i] < px)){ px = up ? B.h[i] : B.l[i]; ix = i; } if (i < e.iE) continue;
      const run = Math.abs(px - e.pO); if (!(run > 0)) continue;
      const c = extIdx(sl, sesOfHour(Math.floor(B.ukMin[i] / 60)), binOf(EXT_RUN, run / unit), binOf(EXT_GB, (up ? px - B.c[i] : B.c[i] - px) / run), binOf(EXT_SINCE, i - ix), Math.abs(ma[i] - ma[i - L]) >= TH[ch] * B.atr[i] ? 1 : 0);
      ext.n[c]++; if (px === e.pX) ext.done[c]++; const k = Rf / run; for (const [x, key] of EXT_X) if (k >= x) ext[key][c]++; ext.more[c] += Math.max(0, RfW - run) / e.atr;
      const jh = nextHole[i], whole = jh < n ? (swing ? jh - i > EXT_BARS : t[jh - 1] - t[i] >= EXT_HOUR) : (swing ? n - 1 - i >= EXT_BARS : t[n - 1] - t[i] >= EXT_HOUR);
      if (whole){ ext.n60[c]++; for (let j = i + 1; j < n && (swing ? j - i <= EXT_BARS : t[j] - t[i] <= EXT_HOUR); j++) if (up ? B.h[j] > px : B.l[j] < px){ ext.p60[c]++; break; } } } }
  const extOut = { run: EXT_RUN, gb: EXT_GB, since: EXT_SINCE, nses: EXT_NSES, from: EXT_FROM, slices: EXT_SLICES, hourMed: hourMed.map(x => isFinite(x) ? +x.toFixed(4) : null), trends: sel.length, tr: extTr }; for (const k of EXT_KEYS) extOut[k] = packExt(ext[k]);
  const years = {}; for (const d of dayList){ const y = R.civilFromDays(d).y; (years[y] = years[y] || { days: 0, valid: 0, cnt: [] }).days++; years[y].cnt.push(cnt.get(d)); }
  for (const d of valid) years[R.civilFromDays(d).y].valid++;
  for (const y of Object.keys(years)){ const c = years[y].cnt.sort((a, b) => a - b); years[y].medianBars = q(c, 0.5); delete years[y].cnt; }
  return { rows, meta: Object.assign({ th: TH[ch], bars: n, expected, validDays: valid, cover, years, ext: extOut, from: n ? t[0] : null, to: n ? t[n - 1] : null, bridges: bridge ? bridge.report() : undefined }, extra || {}) };
}
// ---- reading the episodes back: which count, and with what weight --------------------------------------
// A trend counts when its entry is on a valid day, in an hour that day covers, and at least MIN_DENS of the
// bars behind the entry exist (the history's thin early minutes; a feed marked native - IG's own bars, and
// the exchange's for wheat - is taken as it comes, its 45-minute breaks included, as the chart shows them). Each gets the weight 1 / (days covering its hour), so that the weights of an
// hour sum to that hour's trends per day and the whole describes a typical day on a feed that trades round
// the clock, whatever hours the history happens to cover. `days` restricts the days (a Set or a predicate on
// the UK day number), `cells` the hours of each day (a Map from the day to a mask of hours; a day not in it
// is left out), `hours` the hours (a predicate), `keep` the episodes (a predicate on the row index).
function select(T, opts = {}){
  const dayOk = opts.days ? (typeof opts.days === 'function' ? opts.days : d => opts.days.has(d)) : null, hourOk = opts.hours || null, keep = opts.keep || null, cells = opts.cells || null;
  const mask = new Map(), N = new Float64Array(HOURS.length); T.meta.validDays.forEach((d, k) => { if (dayOk && !dayOk(d)) return; let m = T.meta.cover[k]; if (cells){ if (!cells.has(d)) return; m &= cells.get(d); } mask.set(d, m); for (let b = 0; b < HOURS.length; b++) if (m & (1 << b)) N[b]++; });
  const idx = [], w = [], drop = { day: 0, hour: 0, dens: 0 };
  for (let i = 0; i < T.n; i++){ const m = mask.get(T.ukDay[i]); if (m === undefined){ drop.day++; continue; } const b = Math.floor(T.ukMin[i] / 60); if (hourOk && !hourOk(b)) continue; if (!(m & (1 << b))){ drop.hour++; continue; }
    if (!T.meta.native && T.dens[i] < MIN_DENS){ drop.dens++; continue; } if (keep && !keep(i)) continue; idx.push(i); w.push(1 / N[b]); }
  let perDay = 0; for (const x of w) perDay += x;
  return { idx, w, N: Array.from(N), days: mask.size, perDay, drop };
}
// Weighted quantile (linear between the weighted order statistics) and mean. v and w are parallel.
function wstats(v, w, ps){
  const o = v.map((x, i) => i).sort((a, b) => v[a] - v[b]), n = o.length; if (!n) return { n: 0, mean: NaN, q: ps.map(() => NaN) };
  let W = 0, S = 0; for (let i = 0; i < n; i++){ W += w[i]; S += v[i] * w[i]; }
  const cum = new Float64Array(n); let c = 0; for (let k = 0; k < n; k++){ const i = o[k]; cum[k] = (c + w[i] / 2) / W; c += w[i]; }
  const qs = ps.map(p => { if (p <= cum[0]) return v[o[0]]; if (p >= cum[n - 1]) return v[o[n - 1]]; let lo = 0, hi = n - 1; while (hi - lo > 1){ const m = (lo + hi) >> 1; if (cum[m] <= p) lo = m; else hi = m; } return v[o[lo]] + (v[o[hi]] - v[o[lo]]) * (p - cum[lo]) / (cum[hi] - cum[lo]); });
  return { n, mean: S / W, q: qs, W };
}
// The clock check: mean 15-minute range in ATR units by UK hour, per year.
function hourProfile(B){ const acc = {}; for (let i = 0; i < B.n; i++){ const a = B.atr[i]; if (!(a > 0)) continue; const y = R.civilFromDays(B.ukDay[i]).y, hr = Math.floor(B.ukMin[i] / 60); const e = acc[y] = acc[y] || { s: new Float64Array(24), n: new Float64Array(24) }; e.s[hr] += (B.h[i] - B.l[i]) / a; e.n[hr]++; }
  const out = {}; for (const y of Object.keys(acc)) out[y] = Array.from(acc[y].s, (s, k) => acc[y].n[k] ? +(s / acc[y].n[k]).toFixed(4) : null); return out; }

// The audit (CLAUDE.md §13): a histdata minute bar is kept only where IG's daily bars vouch for it - its
// high and low inside IG's three-day range, give or take AUDIT_TOL. histdata's index CFDs followed the
// futures until 2019 (up to 2.9% under IG's cash price in the dividend season), hence the wider index band;
// on FX and gold the two feeds agree to a few hundredths of a percent. Rows on days IG has no bar for are
// dropped too. What this removes is listed per instrument in the 15-minute meta file under `audit`.
// A lone wick is clipped: a minute whose high (low) lies beyond IG's three-day range itself and more than
// SPIKE of the daily ATR beyond its own open and close and both neighbouring minutes is a bad tick that the
// tolerance let through (EUR/USD carries some sixty in 2001-2004, a hundred pips at a time; Germany 40 one
// of a thousand points on 26 Mar 2025), and the wick is cut back to the neighbours'. A wick that IG's daily
// bars contain is left alone, however sharp: a flash crash is on the owner's chart too.
// A weekday with HOUR_HOLES or more hour-long holes between 08:00 and 21:00 UK is no trading day for the ATR:
// histdata's 2023 files have every other hour missing on some 113 weekdays from 20 Feb to 28 Jul (at the
// source: a second download on 12 Dec 2026 was byte for byte the same), and the range of what is left ran
// 3-6% under the day's. More than ten such days in a row restart the ATR, as any hole does.
const AUDIT_TOL = { Indices: 0.035, other: 0.005 }, SPIKE = 0.2, HOUR_HOLE = 55, HOUR_HOLES = 3;
// The scale. histdata's European index CFDs slept at night until 2019 (France 40 still does), so their own
// daily range ran 2-5% under IG's round-the-clock one (6% on France 40 in 2026); IG's daily index bars run
// midnight to midnight UK and match histdata's UK-day range to 1% from 2019, so for these three the ATR is
// the generator's recursion on IG's daily bars (atrFromIgDaily, as for Wall Street) through the whole history.
// FX, the US indices and gold keep their own ATR (their histdata feeds trade round the clock, as IG's do) and are
// rescaled in `table` by 1 / atrVsHist, the ratio of IG's ATR to theirs on the days both have (0.976-1.007);
// FTSE 100, Germany 40 and France 40 stand on IG's daily ATR and are not rescaled. histdata's GRXEUR carries
// another index, at about 0.27 times the DAX, from 15 Jun 2020 to 1 Dec 2023: the audit drops those 896 days.
const ATR_IG_DAILY = ['FTSE 100', 'Germany 40', 'France 40'];
const isoDay = d => { const c = R.civilFromDays(d); return `${c.y}-${String(c.m).padStart(2, '0')}-${String(c.d).padStart(2, '0')}`; };
const isoMin = m => { const d = Math.floor(m / R.DAYMIN), x = m - d * R.DAYMIN; return `${isoDay(d)} ${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
// The clock check. The last bar before each break of a day or more (a weekend, a holiday) is the week's close:
// 17:00 in New York on FX, gold and the US indices, a fixed UK time on histdata's European indices. In the weeks
// when the UK and US clocks are out of step the two readings of a stamp put it an hour apart, so those weeks say
// which clock the file is on: `ny` counts the closes that keep the New York time of the other weeks, `uk` those
// that keep the UK time. A file read on the wrong clock shows FX under `uk` (the fault of the first build, which
// read New York stamps as London's before 2019; a profile pooled over a year cannot see it).
function clockCheck(closes){
  const mod = x => ((x % R.DAYMIN) + R.DAYMIN) % R.DAYMIN, mode = v => { const c = new Map(); let best = null, bn = 0; for (const x of v){ const k = (c.get(x) || 0) + 1; c.set(x, k); if (k > bn){ bn = k; best = x; } } return best; }, out = {};
  for (const [era, ok] of [['to2018', y => y < R.NY_UNTIL], ['from2019', y => y >= R.NY_UNTIL]]){
    const rows = closes.filter(u => ok(R.civilFromDays(Math.floor(u / R.DAYMIN)).y)).map(u => { const uo = R.ukOff(u), so = R.usOff(u); return { ny: mod(u - so), uk: mod(u + uo), step: uo + so === 300 }; });
    const inStep = rows.filter(r => r.step), gap = rows.filter(r => !r.step); if (!inStep.length){ out[era] = null; continue; }
    const mNy = mode(inStep.map(r => r.ny)), mUk = mode(inStep.map(r => r.uk)); let ny = 0, uk = 0, other = 0;
    for (const r of gap){ if (Math.abs(r.ny - mNy) <= 3) ny++; else if (Math.abs(r.uk - mUk) <= 3) uk++; else other++; }
    out[era] = { closes: inStep.length, nyMin: mNy, ukMin: mUk, gap: gap.length, ny, uk, other };
  }
  return out;
}
// One instrument's history through the audit, as the bars of the charts asked for (A[ch], an R.Bars with the daily ATR
// in force on each bar) and the record of what the audit did. pass1Hist reads the trends from it and
// tools/active_hour.js the hours of the day, with opt (pass1Hist gives none, so the range study reads as it did):
//   fill   { rows: [[utc minute, o, h, l, c], ...] in time order, replace: [from, to) in UTC minutes, or null }: another
//          feed's minutes, taken where histdata has none, or inside replace in place of histdata's (Dukascopy's)
//   trust  a weekday without a candle of its own in IG's daily file, on which band.trading() says IG traded (the pairs'
//          calendar, a sibling US index's candle), is read unaudited instead of being dropped
//   clip   a lone wick past IG's band is clipped to IG's own candle of the minute (a pair's runs from 17:00 New York,
//          an index's from midnight UK) instead of being cut back to its neighbours, which cut real flash moves
function histBars(label, sym, charts = CHARTS, opt = {}){
  const A = {}; for (const ch of charts) A[ch] = new R.Bars(ch);
  const ins = INSTRUMENTS.find(x => x[0] === label), band = flags.noaudit ? null : igBandOf(ins[2]), tol = AUDIT_TOL[ins[4]] || AUDIT_TOL.other;
  if (!band && !flags.noaudit) throw new Error(`${label}: no IG daily file in data/tv to audit against (node tools/fetch_tv.js --out data/tv --res D --board ig)`);
  const D = new R.DailyAtr(15, 24), pst = {}, trustDays = new Set(); let rows = 0, last = -1, skipped = 0, noBand = 0, outside = 0, filled = 0; const dayAll = new Map(), dayBad = new Map(), holed = [], spikes = [], closes = [];
  const igDaily = ATR_IG_DAILY.includes(label) && !flags.ownatr ? atrFromIgDaily(ins[2]) : null;
  let gDay = -1, gLast = -1, gCnt = 0, pp = null, pend = null;
  // A kept row goes to the ATR and the three charts.
  const consume = r => { rows++; const own = D.add(r.day, r.loc, r.h, r.l, r.c), lm = r.loc - r.day * R.DAYMIN;
    if (r.day !== gDay){ gDay = r.day; gCnt = 0; gLast = -1; }
    if (lm >= 480 && lm < 1260 && gLast >= 480 && lm - gLast - 1 >= HOUR_HOLE && ++gCnt === HOUR_HOLES){ D.spoil(); holed.push(r.day); }
    gLast = lm;
    const ia = igDaily ? igDaily.get(r.day) : 0, atr = igDaily ? (ia > 0 ? ia : NaN) : own; for (const ch of charts) A[ch].add(r.u, r.off, r.h, r.l, r.c, atr); };
  // The lone-wick test on row C, between the row before it (pp) and the row after (N), then C is consumed.
  // opt.clip: IG's own candle of the minute, by the day it is dated to (band.dlo, band.dhi).
  const fxDay = /^FX/.test(ins[4] || ''), candle = C => { if (!fxDay) return C.day; const ny = C.u - R.usOff(C.u), d = Math.floor(ny / R.DAYMIN); return d + (ny - d * R.DAYMIN >= 1020 ? 1 : 0); };
  const ownHi = C => { const k = band && band.dhi ? candle(C) - band.d0 : -1; return k >= 0 && k < band.dhi.length ? band.dhi[k] : -Infinity; }, ownLo = C => { const k = band && band.dlo ? candle(C) - band.d0 : -1; return k >= 0 && k < band.dlo.length ? band.dlo[k] : Infinity; };
  const settle = (C, N) => { const a = igDaily ? igDaily.get(C.day) : D.atr;
    if (a > 0 && band){ let hiN = -Infinity, loN = Infinity; if (pp && C.u - pp.u <= 3){ hiN = pp.h; loN = pp.l; } if (N && N.u - C.u <= 3){ if (N.h > hiN) hiN = N.h; if (N.l < loN) loN = N.l; }
      if (hiN > -Infinity){ const i = C.day - band.d0, top = Math.max(C.o, C.c, hiN), bot = Math.min(C.o, C.c, loN);
        if (C.h > band.hi[i] && C.h - top > SPIKE * a){ spikes.push([C.loc, +((C.h - top) / a).toFixed(2)]); C.h = opt.clip ? Math.max(top, Math.min(C.h, ownHi(C))) : top; }
        if (C.l < band.lo[i] && bot - C.l > SPIKE * a){ spikes.push([C.loc, -((bot - C.l) / a).toFixed(2)]); C.l = opt.clip ? Math.min(bot, Math.max(C.l, ownLo(C))) : bot; } } }
    consume(C); pp = C; };
  // A row through the audit band, then the lone-wick test (one row behind) and on to the charts.
  const release = row => { const day = row.day;
    if (band){ dayAll.set(day, (dayAll.get(day) || 0) + 1); const i = day - band.d0, lo = i >= 0 && i < band.lo.length ? band.lo[i] : Infinity;
      if (lo === Infinity){ if (!(opt.trust && i >= 0 && i < band.lo.length && band.trading(day))){ noBand++; dayBad.set(day, (dayBad.get(day) || 0) + 1); return; } trustDays.add(day); }
      else if (row.l < lo * (1 - tol) || row.h > band.hi[i] * (1 + tol)){ outside++; dayBad.set(day, (dayBad.get(day) || 0) + 1); return; } }
    if (pend) settle(pend, row); pend = row; };
  // histdata repeats a minute now and then: from late June 2026 gold carries some two thousand, US Tech 100 six
  // hundred, at other prices and never more than a minute late - two feeds interleaved, one of them often flat
  // (12 Dec 2026). A row is held BUF_MIN minutes: a repeat of a held minute is merged into it (the first open, the
  // higher high, the lower low, the later close) and a late minute is put in its place; anything older is skipped.
  const buf = [], BUF_MIN = 3, mk = (u, off, o, h, l, c) => { const loc = u + off; return { u, off, loc, day: Math.floor(loc / R.DAYMIN), o, h, l, c }; }; let merged = 0, late = 0;
  // opt.fill: the other feed's minutes go in ahead of the histdata minute they precede; where both have a minute
  // histdata's stands, and inside replace the other feed's stand alone.
  const FR = opt.fill ? opt.fill.rows : null, rep = opt.fill && opt.fill.replace, inRep = u => !!rep && u >= rep[0] && u < rep[1]; let fi = 0;
  const feed = (utcMin, off, o, h, l, c) => {
    if (utcMin <= last){ const r = buf.find(x => x.u === utcMin);
      if (r){ if (h > r.h) r.h = h; if (l < r.l) r.l = l; r.c = c; merged++; return; }
      if (utcMin > last - BUF_MIN){ let k = buf.length; while (k > 0 && buf[k - 1].u > utcMin) k--; buf.splice(k, 0, mk(utcMin, off, o, h, l, c)); late++; return; }
      skipped++; return; }
    if (last >= 0 && utcMin - last >= R.DAYMIN) closes.push(last); last = utcMin;
    buf.push(mk(utcMin, off, o, h, l, c)); while (buf[0].u <= utcMin - BUF_MIN) release(buf.shift()); };
  const flush = u => { while (fi < FR.length && FR[fi][0] < u){ const x = FR[fi++]; if (!rep || inRep(x[0])){ feed(x[0], R.ukOff(x[0]), x[1], x[2], x[3], x[4]); filled++; } } };
  R.streamHistdata(sym, FR ? (utcMin, off, o, h, l, c) => { flush(utcMin); if (inRep(utcMin)) return; if (fi < FR.length && FR[fi][0] === utcMin) fi++; feed(utcMin, off, o, h, l, c); } : feed, { stats: pst });
  if (FR) flush(Infinity);
  while (buf.length) release(buf.shift());
  if (pend) settle(pend, null);
  D.close();
  // The audit record: weekdays that lost at least half their rows, weekdays that lost fewer, as runs of dates.
  const lostAll = [], lostSome = []; for (const [d, b] of dayBad){ const w = R.weekdayOf(d); if (w < 1 || w > 5) continue; (b >= 0.5 * dayAll.get(d) ? lostAll : lostSome).push(d); }
  const runs = list => { list.sort((a, b) => a - b); const out = []; let s = null, p = null; for (const d of list){ if (s === null){ s = p = d; continue; } if (d - p <= 4){ p = d; continue; } out.push(s === p ? isoDay(s) : isoDay(s) + '..' + isoDay(p)); s = p = d; } if (s !== null) out.push(s === p ? isoDay(s) : isoDay(s) + '..' + isoDay(p)); return out; };
  const holedWd = holed.filter(d => { const w = R.weekdayOf(d); return w >= 1 && w <= 5; });
  const audit = band ? { against: ins[2], tol, rowsKept: rows, rowsOutside: outside, rowsNoIgBar: noBand, rowsUnreadable: pst.dropped || 0, daysDropped: lostAll.length, daysTrimmed: lostSome.length, dropped: runs(lostAll), trimmed: runs(lostSome), atrRestarts: D.resets,
    wicksClipped: spikes.length, wicks: spikes.slice(0, 60).map(([m, s]) => [isoMin(m), s]), holedDays: holedWd.length, holed: runs(holedWd.slice()) } : null;
  return { A, D, band, igDaily, audit, clock: clockCheck(closes), filled, trusted: trustDays.size, rows, skipped, merged, late, unreadable: pst.dropped || 0, outside, noBand, daysLost: lostAll.length, daysTrimmed: lostSome.length, wicks: spikes.length, holed: holedWd.length };
}
function pass1Hist(label, sym){
  const t0 = Date.now(), X = histBars(label, sym), { A, D, band, igDaily, audit, clock, rows, skipped, merged, late } = X, key = keyOf(label);
  for (const ch of CHARTS){ const H = harvest(A[ch], ch, { label, source: 'histdata:' + sym, atrBasis: igDaily ? 'ig-daily' : 'own', m1rows: rows, skipped, merged, late, audit: ch === 15 ? audit : undefined, clock: ch === 15 ? clock : undefined, hourProf: ch === 15 ? hourProfile(A[15]) : undefined }, band); R.saveTrends(OUT, key, ch, H.rows, H.meta);
    console.log(`${label} ${ch}-minute: ${A[ch].n} bars, ${H.meta.validDays.length} valid days, ${H.rows.length} episodes in hours`); }
  fs.writeFileSync(path.join(OUT, `${key}_daily.json`), JSON.stringify({ label, source: 'histdata:' + sym, cols: ['ukDay', 'range', 'tr', 'atr', 'close'], days: D.days }));
  console.log(`${label}: ${rows} M1 rows kept (${merged} repeated minutes merged, ${late} late ones put in place, ${skipped} out of order, ${X.unreadable} unreadable${band ? `, ${X.outside} outside IG's range on ${X.daysLost} days dropped and ${X.daysTrimmed} trimmed, ${X.noBand} on days IG has no bar for, ${X.wicks} lone wicks clipped, ${X.holed} weekdays with hour-long holes left out of the ATR, ATR restarted ${D.resets} times` : ', no audit'}), ${D.days.length} trading days, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const cl = e => e ? `${e.ny} keep the New York time, ${e.uk} the UK time, ${e.other} neither (of ${e.gap})` : 'none';
  console.log(`   clock: week closes in the clock-gap weeks to 2018: ${cl(clock.to2018)}; from 2019: ${cl(clock.from2019)}`);
  if (audit && audit.dropped.length) console.log(`   dropped: ${audit.dropped.slice(0, 12).join(', ')}${audit.dropped.length > 12 ? ` and ${audit.dropped.length - 12} more runs` : ''}`);
}

// ---- the other feeds: IG's own bars (TradingView), Dukascopy for Wall Street, Yahoo's wheat future -----
const tvFile = (ig, res) => path.join(TV, ig.replace(':', '_') + '_' + res + '.json');
// An instrument's IG daily band (R.igBand), with what says IG traded on a day besides its own candle: for a pair, IG's
// FX calendar in place of the file (every weekday but Christmas Day and New Year's Day: the FX files lack no other
// holiday, carry a candle on most Christmas Days, and share their gaps - mid-2008 in every one, 1 Nov 2024 in most);
// for a US index, on an ordinary day (not holidayDay), a candle in the other US indices' files too, whose calendar is
// the same but for the holidays: Wall Street's file has candles on Labor Day 2011 and 2 Jan 2012 that the others lack. The European indices keep different holidays, gold closes on Good Friday where FX does not, and the
// wheat stands alone: each keeps its own file (FTSE 100 lacks 1 Nov 2024, gold 29-30 Sep 2025: bridged as closures).
const RANGES = require(path.join(R.ROOT, 'ranges.js')).Ranges;
const US_IDX = ['IG:DOW', 'IG:NASDAQ', 'IG:SPTRD'], fxOpen = d => { const c = R.civilFromDays(d); return !(c.m === 12 && c.d === 25) && !(c.m === 1 && c.d === 1); };
function igBandOf(ig){
  const g = (INSTRUMENTS.find(x => x[2] === ig) || [])[4] || '';
  return R.igBand(tvFile(ig, 'D'), /^FX/.test(g) ? { calendar: fxOpen } : { others: US_IDX.includes(ig) ? US_IDX.filter(s => s !== ig).map(s => tvFile(s, 'D')) : [], except: holidayDay });
}
// The generator's ATR on IG's daily index bars, which run midnight to midnight UK: the ATR in force on each
// UK day, for the days before IG's hourly bars begin. Weekend-dated bars (the Sunday evening session) are
// left out, as the generator leaves weekend days out.
function atrFromIgDaily(ig){
  const bars = JSON.parse(fs.readFileSync(tvFile(ig, 'D'), 'utf8')).bars, m = new Map(); let atr = NaN, cnt = 0, acc = 0, pc = NaN, prev = -1;
  for (const b of bars){ const u = Math.round(b[0] / 60000), day = Math.floor((u + R.ukOff(u) + 60) / R.DAYMIN), w = R.weekdayOf(day); if (w < 1 || w > 5 || !(b[3] > 0)) continue;
    for (let d = prev < 0 ? day : prev + 1; d <= day; d++) m.set(d, atr);                 // in force until this day closes
    const tr = Math.max(b[2] - b[3], isNaN(pc) ? 0 : Math.abs(b[2] - pc), isNaN(pc) ? 0 : Math.abs(b[3] - pc)); pc = b[4];
    if (cnt < R.ATR_DAYS){ acc += tr; cnt++; if (cnt === R.ATR_DAYS) atr = acc / R.ATR_DAYS; } else atr = (atr * (R.ATR_DAYS - 1) + tr) / R.ATR_DAYS; prev = day; }
  for (let d = prev + 1; d <= prev + 7; d++) m.set(d, atr);
  return m;
}
// The ATR(14) a daily chart of IG's shows: Wilder's average over IG's own daily candles, through the last completed
// day. Its FX candles open at 17:00 New York (stamped 21:00 or 22:00 UTC) and count for the next day, the band's clock
// (UTC plus six hours); its indices', gold's and wheat's open at midnight UK (stamped 23:00 or 00:00 UTC) and count
// for their UK date, so that the short candle of the indices' and gold's Sunday evening falls on a Sunday and is left
// out, as the generator leaves out the weekend (counted, it holds the ATR(14) about 10% lower on TradingView's daily
// chart of IG's indices, 12 Dec 2026). The table's ATR is the generator's, over UK days (the
// ranges were measured in it and the points stand on it); on FX it reads below this one - EUR/GBP 7%, the other
// pairs 0.3-3.5% on 11 Dec 2026, the indices, gold and wheat within 0.03% - so a page prints this one beside it, for
// the owner's ATR(14) on a daily chart (12 Dec 2026).
function igCandleAtr(ig, lastDay){
  const f = tvFile(ig, 'D'); if (!fs.existsSync(f)) return null; const bars = JSON.parse(fs.readFileSync(f, 'utf8')).bars.filter(b => b[3] > 0 && b[2] >= b[3]); if (!bars.length) return null;
  const hrs = bars.slice(-30).map(b => new Date(b[0]).getUTCHours()), uk = hrs.filter(h => h === 0 || h === 23).length * 2 > hrs.length, sh = uk ? 60 : 360;
  let atr = NaN, cnt = 0, acc = 0, pc = NaN;
  for (const b of bars){ const d = Math.floor((b[0] / 60000 + sh) / R.DAYMIN), w = R.weekdayOf(d); if (w < 1 || w > 5 || d > lastDay) continue;
    const tr = isNaN(pc) ? b[2] - b[3] : Math.max(b[2] - b[3], Math.abs(b[2] - pc), Math.abs(b[3] - pc)); pc = b[4];
    if (cnt < R.ATR_DAYS){ acc += tr; cnt++; if (cnt === R.ATR_DAYS) atr = acc / R.ATR_DAYS; } else atr = (atr * (R.ATR_DAYS - 1) + tr) / R.ATR_DAYS; }
  return atr > 0 ? { atr, open: uk ? 'uk' : 'ny' } : null;
}
// What a page needs of the ATR: the one in force after the last completed day, the one that was in force
// REGIME_DAYS trading days earlier, where the last 250 days put it, and the ATR(14) of IG's daily candles (dc).
function atrInfo(A, ig, mult){
  const days = A.daily.days, last = days[days.length - 1], hist = days.slice(-250).map(r => r[3]).filter(x => x > 0).sort((a, b) => a - b), back = days.length > REGIME_DAYS ? days[days.length - 1 - REGIME_DAYS] : null, dc = igCandleAtr(ig, A.lastDay);
  return { ig, atr: A.last, atr5: back && back[3] > 0 ? back[3] : null, asOf: isoDay(A.lastDay), days: days.length, close: last[4], mult, lo: q(hist, 0.1), med: q(hist, 0.5), hi: q(hist, 0.9), dc: dc ? dc.atr : null, dcOpen: dc ? dc.open : null };
}
function feeds(){
  const cur = {}, calib = [];
  // Calibration: the hours of the days two feeds both cover, read on each (ranges in price units, counted trends).
  const calibrate = (label, ch, key, src) => { const T = R.loadTrends(OUT, key, ch), G = R.loadTrends(OUT, keyOf(label) + '_ig', ch); if (!T || !G) return;
    const mt = new Map(T.meta.validDays.map((d, k) => [d, T.meta.cover[k]])), cells = new Map(); G.meta.validDays.forEach((d, k) => { const m = G.meta.cover[k] & (mt.get(d) || 0); if (m) cells.set(d, m); });
    if (cells.size < 5) return;
    const st = X => { const s = select(X, { cells, hours: inDay }), v = s.idx.map(i => Math.abs(X.pX[i] - X.pO[i])), a = wstats(v, s.w, [0.5, 0.75]); return { n: a.n, perDay: s.perDay, med: a.q[0], mean: a.mean, p75: a.q[1] }; };
    calib.push({ label, ch, src, days: cells.size, hist: st(T), ig: st(G) }); };
  for (const [label, sym, ig, mult] of INSTRUMENTS){
    const key = keyOf(label), f60 = tvFile(ig, '60'); if (!fs.existsSync(f60)){ console.log(`${label}: no IG hourly file in data/tv, skipped`); continue; }
    const A = R.atrByDay(R.readTv(f60), 60);
    cur[label] = atrInfo(A, ig, mult); cur[label].atrRatio5to95 = null;
    const line = [];
    const igB = igBandOf(ig);                                             // which breaks IG's chart has: its daily candles (bridgeOf)
    for (const ch of CHARTS){ const f = tvFile(ig, ch === 2 ? '1' : ch === 30 ? '15' : ch === 240 ? '60' : String(ch));   // the 30-minute chart from IG's 15-minute bars, the 4-hour from its hourly ones
      if (!fs.existsSync(f)){ line.push(`${ch}-minute: no ${path.basename(f)}`); continue; }
      const B = R.barsFromRows(R.readTv(f), ch, A.map).bars, H = harvest(B, ch, { label, source: 'ig:' + ig, native: true }, igB); R.saveTrends(OUT, key + '_ig', ch, H.rows, H.meta);
      line.push(`${ch}-minute ${H.meta.validDays.length} days ${H.rows.length} trends`);
      if (sym) calibrate(label, ch, key, 'histdata'); }
    // The ATR: IG's against histdata's on the days both have.
    let atrNote = '';
    if (sym){ const D = JSON.parse(fs.readFileSync(path.join(OUT, key + '_daily.json'), 'utf8')).days, hm = new Map(D.map(r => [r[0], r[3]])), rr = []; for (const r of A.daily.days){ const h = hm.get(r[0]); if (h > 0 && r[3] > 0) rr.push(r[3] / h); } rr.sort((a, b) => a - b);
      if (rr.length){ atrNote = ` | ATR IG/histdata on ${rr.length} days: median ${q(rr, 0.5).toFixed(3)} (5th-95th ${q(rr, 0.05).toFixed(3)}-${q(rr, 0.95).toFixed(3)})`; cur[label].atrVsHist = +q(rr, 0.5).toFixed(4); cur[label].atrRatio5to95 = [+q(rr, 0.05).toFixed(4), +q(rr, 0.95).toFixed(4)]; } }
    console.log(`${label} (IG): ATR ${(A.last * mult).toFixed(1)} points for the day after ${isoDay(A.lastDay)}; ${line.join(', ')}${atrNote}`);
  }
  // Wall Street: Dukascopy's minutes, the ATR from IG's daily bars (checked here against IG's hourly bars).
  const dk = path.join(R.ROOT, 'data', 'usa30_m1.json');
  if (fs.existsSync(dk)){ const rows = JSON.parse(fs.readFileSync(dk, 'utf8')), atr = atrFromIgDaily('IG:DOW'), A = R.atrByDay(R.readTv(tvFile('IG:DOW', '60')), 60), rr = [], dkB = igBandOf('IG:DOW');
    for (const [d, a] of A.map){ const b = atr.get(d); if (a > 0 && b > 0) rr.push(b / a); } rr.sort((a, b) => a - b);
    console.log(`Wall Street: the ATR from IG's daily bars against IG's hourly bars on ${rr.length} days: median ${q(rr, 0.5).toFixed(3)} (5th-95th ${q(rr, 0.05).toFixed(3)}-${q(rr, 0.95).toFixed(3)})`);
    for (const ch of CHARTS){ const B = R.barsFromRows(rows, ch, atr).bars, H = harvest(B, ch, { label: 'Wall Street', source: 'dukascopy:USA30IDXUSD', native: true, strict: true }, dkB); R.saveTrends(OUT, 'wallstreet_dk', ch, H.rows, H.meta);
      console.log(`Wall Street (Dukascopy) ${ch}-minute: ${B.n} bars, ${H.meta.validDays.length} valid days, ${H.rows.length} trends`); calibrate('Wall Street', ch, 'wallstreet_dk', 'dukascopy'); } }
  else console.log('Wall Street: no data/usa30_m1.json (py -I tools/duka2m1.py USA30IDXUSD data data/usa30_m1.json 1000)');
  // Chicago Wheat: Yahoo's front-month future for the hours and weeks IG's bars do not cover, on IG's ATR.
  const yh = path.join(R.ROOT, 'data', 'yahoo'), wA = fs.existsSync(tvFile('IG:CHICAGOWHEAT', '60')) ? R.atrByDay(R.readTv(tvFile('IG:CHICAGOWHEAT', '60')), 60) : null, wB = igBandOf('IG:CHICAGOWHEAT');
  // The front month's daily range runs larger than IG's wheat (about 4%, 12 Dec 2026): its trends are rescaled by
  // the median ratio of IG's daily range to Yahoo's on the days both cover (igVsYahoo; ownSample applies it).
  if (wA && fs.existsSync(yh) && cur['Chicago Wheat']){ const seen = new Map(), yd = new Map(), gd = new Map(), rr = [];
    const add = (m, r) => { const d = Math.floor((r[0] + R.ukOff(r[0])) / R.DAYMIN), e = m.get(d); if (!e) m.set(d, [r[2], r[3], 1]); else { if (r[2] > e[0]) e[0] = r[2]; if (r[3] < e[1]) e[1] = r[3]; e[2]++; } };
    for (const f of fs.readdirSync(yh).filter(f => f.startsWith('zw_15m_'))) for (const r of R.readYahoo(path.join(yh, f), 15)) seen.set(r[0], r);
    for (const r of seen.values()) add(yd, r); for (const r of R.readTv(tvFile('IG:CHICAGOWHEAT', '60'))) add(gd, r);
    for (const [d, y] of yd){ const g = gd.get(d), w = R.weekdayOf(d); if (w >= 1 && w <= 5 && g && y[2] >= 20 && g[2] >= 6 && y[0] > y[1]) rr.push((g[0] - g[1]) / (y[0] - y[1])); } rr.sort((a, b) => a - b);
    if (rr.length >= 10){ cur['Chicago Wheat'].igVsYahoo = +q(rr, 0.5).toFixed(4); console.log(`Chicago Wheat: IG's daily range against Yahoo's ZW=F on ${rr.length} days: median ${q(rr, 0.5).toFixed(3)} (quartiles ${q(rr, 0.25).toFixed(3)}-${q(rr, 0.75).toFixed(3)})`); } }
  if (wA && fs.existsSync(yh)) for (const ch of CHARTS){ const files = fs.readdirSync(yh).filter(f => f.startsWith(`zw_${ch}m_`)).map(f => path.join(yh, f)); if (!files.length) continue;
    const seen = new Map(); for (const f of files) for (const r of R.readYahoo(f, ch)) seen.set(r[0], r); const rows = Array.from(seen.values()).sort((a, b) => a[0] - b[0]);
    const B = R.barsFromRows(rows, ch, wA.map).bars, H = harvest(B, ch, { label: 'Chicago Wheat', source: 'yahoo:ZW=F', native: true }, wB); R.saveTrends(OUT, 'chicagowheat_yh', ch, H.rows, H.meta);
    console.log(`Chicago Wheat (Yahoo ZW=F) ${ch}-minute: ${B.n} bars, ${H.meta.validDays.length} valid days, ${H.rows.length} trends`); calibrate('Chicago Wheat', ch, 'chicagowheat_yh', 'yahoo'); }
  fs.writeFileSync(path.join(OUT, 'ig_atr.json'), JSON.stringify(cur, null, 1));
  fs.writeFileSync(path.join(OUT, 'calibration.json'), JSON.stringify(calib, null, 1));
  console.log('\nThe hours of the days both feeds cover (range in price units, counted trends):');
  for (const c of calib) console.log(`  ${c.label.padEnd(13)} ${String(c.ch).padStart(2)}-minute ${String(c.days).padStart(3)} days | ${c.src} n ${String(c.hist.n).padStart(4)} (${c.hist.perDay.toFixed(2)} a day) median ${c.hist.med.toPrecision(4)} mean ${c.hist.mean.toPrecision(4)} p75 ${c.hist.p75.toPrecision(4)} | IG n ${String(c.ig.n).padStart(4)} (${c.ig.perDay.toFixed(2)} a day) median ${c.ig.med.toPrecision(4)} mean ${c.ig.mean.toPrecision(4)} p75 ${c.ig.p75.toPrecision(4)} | IG/${c.src} per day ${(c.ig.perDay / c.hist.perDay).toFixed(2)} median ${(c.ig.med / c.hist.med).toFixed(3)} mean ${(c.ig.mean / c.hist.mean).toFixed(3)} p75 ${(c.ig.p75 / c.hist.p75).toFixed(3)}`);
}
if (cmd === 'feeds') feeds();

// ---- the table: how far a trend travels, per instrument, chart and session ---------------------------
// Everything is kept in units of the instrument's daily ATR on IG's scale; ranges.js turns it into points
// with the current IG ATR. A session is the hours of the entry - the bar the board first calls trending.
// The grid carries the quantiles a page reads: QI names the median, the best (top quarter) and the top tenth. It
// starts at the 1st percentile, so that a small run is placed (linear from zero below the 5th read a run under the
// 1st as the 2.5th, 12 Dec 2026); past the 99th a page reads a Pareto tail with the chart's index (tail, in table).
const GRID = [0.01, 0.025, 0.05, 0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.875, 0.9, 0.95, 0.975, 0.99];
const QI = { med: GRID.indexOf(0.5), best: GRID.indexOf(0.75), top10: GRID.indexOf(0.9), p95: GRID.indexOf(0.95), p99: GRID.indexOf(0.99) };
// The cells of a row and chart: the trading day (08:00-21:00 UK, `all`), its five sessions, its thirteen
// hours, and three cells outside it for the trend that is already on the chart at the open or still there
// after the close - night 00:00-06:00, early 06:00-08:00 (Frankfurt and London waking: trends entered there
// run 10-25% larger than the night's on every class) and late 21:00-24:00.
const OUT_CELLS = [['night', 0, 6, 'Night'], ['early', 6, 8, 'Early'], ['late', 21, 24, 'Late']];
const DAYMASK = ((1 << DAY1) - 1) & ~((1 << DAY0) - 1), DAY_HOURS = HOURS.filter(inDay);
// An instrument whose own days are short in an hour leans on its nearest relatives there, in ATR units: with
// N own days the hour's figures are N / (N + N_PRIOR) its own and the rest the relatives'. The relatives'
// share tapers to nothing between N_FULL and twice N_FULL days (a switch at N_FULL would move the figures by
// a step the day the count crossed it), and each relative gives in proportion to its own n / (n + N_PRIOR)
// from GIVE_MIN days in the hour. N_PRIOR = 600: with a long-history index cut down to 400 days and leant on
// its relatives the error against its own full history is 1.9-2.5% at 600-1000 against 2.9-3.4% at 250 on
// the 15-minute chart and within 0.4 points of the best on the other charts, and Wall Street's own split
// sample prefers 400-600 or more on every chart (verified 12 Dec 2026). France 40 has no night on histdata,
// so its mornings and its last two hours are IG's few weeks; Wall Street has no histdata at all. An hour
// with fewer than MIN_DAYS own days and no relative is left out; a cell with fewer than MIN_TRENDS trends
// is not printed, and neither is a part of the day (a session, an out-of-hours cell, an hour) whose average or
// best is not pinned down to SE_MAX of itself by the jackknife below: the page falls back to the whole day and
// says so. Measured 12 Dec 2026 over the 580 cells then printed: the median relative error 1.2% on the average
// and 1.3% on the best, the 95th percentile 3.2% and 4.8%; at 7.5% the rule took out 17 - the late evenings of
// the European indices (56-94 trends in their late hours: one or two large ones moved the average by a fifth),
// four night or early cells on the 15-minute chart, and six of Chicago Wheat's sessions.
const SIBLINGS = { 'France 40': ['Germany 40', 'FTSE 100'], 'Wall Street': ['US 500', 'US Tech 100'] };
const N_FULL = +(flags.nfull || 1000), N_PRIOR = +(flags.nprior || 600), GIVE_MIN = 250, MIN_DAYS = 10, MIN_TRENDS = 30, WINSOR = 0.999, JK = 31, NH = HOURS.length, SEG_MIN_DAYS = 500, SE_MAX = +(flags.semax || 0.075);
// A row with weeks of history and no relative (Chicago Wheat) is shrunk toward the other instruments, at the
// level of the whole day and in ATR units, where the long-history rows differ from one another by 4-5%: with
// N own days its all-day figures are N / (N + prior) its own and the rest those of the instruments that stand
// on their own long history, reweighted hour by hour to its own trends per day. Its sessions and hours keep
// their own proportions to its day (its intraday profile is its own). A stretch of 24-90 days of a
// long-history instrument misses that instrument's own long-run figure by 5-12%; shrunk this way by 2-6%
// (verified 12 Dec 2026).
const SHRINK = { 'Chicago Wheat': 150 };
// A day-type, month or direction multiplier counts as real where, on at least two of the three charts, it is
// WD_Z jackknife standard errors clear of 1 and on the same side of 1 by WD_HALF or more in each half of the
// history (sigOf), and its mean over the charts is WD_MIN or more from 1 (a threshold on each chart would
// switch a 5% effect on where the charts read 5.8, 5.1 and 4.7 and off where they read 4.8, 5.0 and 5.2).
// One chart alone switches nothing on.
const WD_MIN = 0.04, WD_Z = 3, WD_HALF = 0.025;
// The page's bar-level table: a cell under EXT_MIN bars falls back (ranges.js). Beyond the give-back, the age
// of the wick and the slope, an axis is kept on a chart where it adds EXT_GAIN of held-out Brier skill: the
// run so far (against the median final range of the entry's hour) first, then the session of the bar.
const EXT_MIN = 300, EXT_GAIN = 0.005;
const eachCell = f => { for (let ses = 0; ses < EXT_NSES; ses++) for (let rb = 0; rb < EXT_RUN.length; rb++) for (let gb = 0; gb < EXT_GB.length; gb++) for (let sb = 0; sb < EXT_SINCE.length; sb++) for (let st = 0; st < 2; st++) f(ses, rb, gb, sb, st); };
// The bar-level counts of every instrument with a long history (and Dukascopy's Wall Street), summed.
function extLoad(ch){
  const acc = {}, tr = new Array(EXT_SLICES).fill(0); let ins = 0;
  for (const [label, sym] of INSTRUMENTS){ const key = sym ? keyOf(label) : label === 'Wall Street' ? 'wallstreet_dk' : null; if (!key) continue; const T = R.loadTrends(OUT, key, ch); if (!T || !T.meta.ext || !T.meta.ext.n60) continue; const e = T.meta.ext; ins++;
    for (let s = 0; s < EXT_SLICES; s++) tr[s] += e.tr[s];
    for (const k of EXT_KEYS){ if (e[k] == null) throw new Error(`${key} ${ch}-minute: no ${k} among its bar-level counts: re-run pass1 and feeds`); const v = unpackExt(e[k]); if (!acc[k]) acc[k] = new Float64Array(EXT_SIZE); for (let i = 0; i < EXT_SIZE; i++) acc[k][i] += v[i]; } }
  return ins ? { acc, tr, ins } : null;
}
// Held-out Brier skill of a table over the base rate: the cells of `view` are filled from one slice and scored on
// another, both ways (even years on odd and back, from EXT_FROM on by default).
function extSkill(acc, view, num, den, pairs){
  const res = [];
  for (const [a, b] of pairs || [[2, 3], [3, 2]]){ const cn = new Map(), cd = new Map(); let bn = 0, bd = 0;
    eachCell((ses, rb, gb, sb, st) => { const i = extIdx(a, ses, rb, gb, sb, st), k = view(ses, rb, gb, sb, st); cn.set(k, (cn.get(k) || 0) + acc[num][i]); cd.set(k, (cd.get(k) || 0) + acc[den][i]); bn += acc[num][i]; bd += acc[den][i]; });
    const base = bn / bd; let sM = 0, sB = 0;
    eachCell((ses, rb, gb, sb, st) => { const i = extIdx(b, ses, rb, gb, sb, st), k = view(ses, rb, gb, sb, st), d = cd.get(k), p = d > 0 ? cn.get(k) / d : base, y = acc[num][i], n = acc[den][i];
      sM += y * (1 - p) * (1 - p) + (n - y) * p * p; sB += y * (1 - base) * (1 - base) + (n - y) * base * base; });
    res.push(1 - sM / sB); }
  return (res[0] + res[1]) / 2;
}
const EXT_VIEWS = {
  'wick age + slope': (ses, rb, gb, sb, st) => sb * 2 + st,
  '+ run so far': (ses, rb, gb, sb, st) => (rb * 8 + sb) * 2 + st,
  '+ session': (ses, rb, gb, sb, st) => (ses * 8 + sb) * 2 + st,
  '+ give-back': (ses, rb, gb, sb, st) => (gb * 8 + sb) * 2 + st,
  '+ give-back + run': (ses, rb, gb, sb, st) => ((gb * 8 + rb) * 8 + sb) * 2 + st,
  '+ give-back + session': (ses, rb, gb, sb, st) => ((gb * 8 + ses) * 8 + sb) * 2 + st,
  '+ give-back + run + session': (ses, rb, gb, sb, st) => (((gb * 8 + rb) * 8 + ses) * 8 + sb) * 2 + st,
};
// The table a page reads: from EXT_FROM on (the older years sit on a coarser price grid, where an equal high
// is not a further one, and say "in" 3-5 points more often on the day charts and the 30-minute, 1 on the 1-hour,
// under half a point on the 4-hour). Axes: session (index 0: all sessions together; the others only where the session is
// kept), run so far (the bins of EXT_RUN where the run is kept, then one last index for every run together),
// give-back, bars since the wick, slope state. Per cell: done, more and p60 (harvest), and k50 and k75, the median
// and the 75th percentile of the final range over the run so far - what the trends at bars like this went on to -
// read off the shares past 1.1, 1.25, 1.5, 2 and 3 times the run (x10 ... x200), linear between them, 1 where the
// high was already in on that share of bars, past 3 times a power law through the last two steps (at most 10). The
// page's forward reading takes them: a quantile of the cell's final ranges truncated at the run read 1.3-1.6 times
// the run where the trends at that point went on to 1.0-1.2 times it (12 Dec 2026).
function extTable(ch){
  const Ld = extLoad(ch); if (!Ld) return null; const a = Ld.acc, skill = {};
  for (const [name, v] of Object.entries(EXT_VIEWS)) skill[name] = { done: rnd(extSkill(a, v, 'done', 'n'), 4), p60: rnd(extSkill(a, v, 'p60', 'n60'), 4) };
  const useRun = skill['+ give-back + run'].done - skill['+ give-back'].done >= EXT_GAIN, useSes = !isSwing(ch) && (useRun ? skill['+ give-back + run + session'].done - skill['+ give-back + run'].done : skill['+ give-back + session'].done - skill['+ give-back'].done) >= EXT_GAIN;
  const nS = useSes ? EXT_NSES + 1 : 1, nR = useRun ? EXT_RUN.length + 1 : 1, RA = nR - 1;
  const mk = () => Array.from({ length: nS }, () => Array.from({ length: nR }, () => EXT_GB.map(() => EXT_SINCE.map(() => [0, 0])))), C = {}; for (const k of EXT_KEYS) C[k] = mk();
  let bars = 0, old = [0, 0], now = [0, 0];
  for (let sl = 0; sl < EXT_SLICES; sl++) eachCell((ses, rb, gb, sb, st) => { const i = extIdx(sl, ses, rb, gb, sb, st); if (sl < 2){ old[0] += a.done[i]; old[1] += a.n[i]; return; } now[0] += a.done[i]; now[1] += a.n[i]; bars += a.n[i];
    for (const k of EXT_KEYS) for (const s of useSes ? [0, ses + 1] : [0]) for (const r of useRun ? [rb, RA] : [RA]) C[k][s][r][gb][sb][st] += a[k][i]; });
  const ratio = (k, den) => C[k].map((A, s) => A.map((Rr, r) => Rr.map((G, g) => G.map((cell, j) => cell.map((x, st) => C[den][s][r][g][j][st] > 0 ? rnd(x / C[den][s][r][g][j][st], 3) : null)))));
  const kq = p => { const t = 1 - p; return C.n.map((A, s) => A.map((Rr, r) => Rr.map((G, g) => G.map((cell, j) => cell.map((nn, st) => { if (!(nn > 0)) return null;
    const S = [[1, 1 - C.done[s][r][g][j][st] / nn]].concat(EXT_X.map(([x, key]) => [x, C[key][s][r][g][j][st] / nn])); if (S[0][1] <= t) return 1;
    for (let i = 1; i < S.length; i++) if (S[i][1] <= t){ const [ka, sa] = S[i - 1], [kb, sb] = S[i]; return rnd(ka + (kb - ka) * (sa - t) / (sa - sb), 3); }
    const [ka, sa] = S[S.length - 2], [kb, sb] = S[S.length - 1], beta = sa > sb && sb > 0 ? Math.log(sa / sb) / Math.log(kb / ka) : 0; return rnd(beta > 0 ? Math.min(10, kb * Math.pow(sb / t, 1 / beta)) : 10, 3); }))))); };
  return { from: EXT_FROM, ses: useSes ? ['all'].concat(SESSIONS.map(s => s[2]), ['after hours']) : ['all'], run: useRun ? EXT_RUN : [], gb: EXT_GB, since: EXT_SINCE, min: EXT_MIN, hour: isSwing(ch) ? null : EXT_HOUR, hzBars: isSwing(ch) ? EXT_BARS : null, instruments: Ld.ins, trends: Ld.tr[2] + Ld.tr[3], bars: Math.round(bars),
    base: rnd(now[0] / now[1], 3), baseOld: old[1] > 0 ? rnd(old[0] / old[1], 3) : null, skill,
    n: C.n.map(A => A.map(Rr => Rr.map(G => G.map(cell => cell.map(x => Math.round(x)))))), done: ratio('done', 'n'), more: ratio('more', 'n'), p60: ratio('p60', 'n60'), k50: kq(0.5), k75: kq(0.75), ...Object.fromEntries(EXT_X.map(([, key]) => [key, ratio(key, 'n')])) };
}
const GROUPS = { week: { id: 'week', G: JK, of: d => Math.floor(d / 7) % JK }, month: { id: 'month', G: JK, of: d => Math.floor(d / 28) % JK }, year: { id: 'year', G: 45, of: d => R.civilFromDays(d).y - 1990 } };

// log(ATR in force / ATR in force REGIME_DAYS trading days earlier) by UK day, from a source's episodes on
// the three charts (seven trends a day on the 2-minute chart: nearly every trading day carries one, and with
// it the day's ATR). A day whose fifth day back is more than nine calendar days away has none.
const _reg = new Map();
function regimeOf(key){
  if (_reg.has(key)) return _reg.get(key); const m = new Map(), atr = new Map();
  for (const ch of [2, 5, 15]){ const T = R.loadTrends(OUT, key, ch); if (!T) continue; for (let i = 0; i < T.n; i++){ const d = T.ukDay[i]; if (!atr.has(d) && T.atr[i] > 0) atr.set(d, T.atr[i]); } }
  const days = Array.from(atr.keys()).sort((a, b) => a - b);
  for (let k = REGIME_DAYS; k < days.length; k++){ const d = days[k], e = days[k - REGIME_DAYS]; if (d - e <= REGIME_DAYS + 4) m.set(d, Math.log(atr.get(d) / atr.get(e))); }
  _reg.set(key, m); return m;
}
// One instrument's own trends on one chart: IG's bars where they exist, the long history for every other
// (day, hour). pre: the range already on the chart at the confirming bar; post: how far beyond that bar's
// close the trend still went - nothing when its furthest wick was already made (counting the gap back to a
// wick the trend never traded beyond as "left" overstated it, 12 Dec 2026). Ranges come out in IG ATR units: FX,
// the US indices and gold keep their history's own ATR and are divided by its ratio to IG's on the days both feeds
// have (ig_atr.json atrVsHist, 0.976-1.007); FTSE 100, Germany 40 and France 40 stand on IG's daily ATR (atrBasis
// ig-daily), as Wall Street does, and are not rescaled; the wheat future's trends are multiplied by the median ratio
// of IG's daily range to its own (igVsYahoo, feeds). hm: the primary source's median final range by entry hour
// (harvest's hourMed) on the same scale, the unit of the bar-level table's run axis.
const _own = new Map();
function ownSample(label, ch, igAtr){
  const ck = label + '|' + ch; if (_own.has(ck)) return _own.get(ck);
  const key = keyOf(label), ins = INSTRUMENTS.find(x => x[0] === label), prim = ins[1] ? key : label === 'Wall Street' ? 'wallstreet_dk' : label === 'Chicago Wheat' ? 'chicagowheat_yh' : null;
  const A = igAtr[label] || {}, fix = flags.nofix ? 1 : ins[1] ? (A.atrVsHist > 0 ? 1 / A.atrVsHist : 1) : prim === 'chicagowheat_yh' && A.igVsYahoo > 0 ? A.igVsYahoo : 1;
  const S = { label, ch, mult: ins[3], n: 0, r: [], pre: [], post: [], b: [], day: [], dir: [], tO: [], tE: [], tX: [], tEnd: [], price: [], x: [], cells: new Map(), N: new Float64Array(NH), srcs: [], hm: null };
  for (const [k, f0] of [[flags.noig ? null : key + '_ig', 1], [prim, fix]]){ if (!k) continue; const T = R.loadTrends(OUT, k, ch); if (!T) continue; const mine = new Map(), f = T.meta.atrBasis === 'ig-daily' ? 1 : f0, xm = regimeOf(k); let used = 0;
    T.meta.validDays.forEach((d, i) => { const have = S.cells.get(d) || 0, add = T.meta.cover[i] & ~have; if (add){ mine.set(d, add); S.cells.set(d, have | add); } });
    for (let i = 0; i < T.n; i++){ const m = mine.get(T.ukDay[i]); if (m === undefined) continue; const b = Math.floor(T.ukMin[i] / 60); if (!(m & (1 << b))) continue; if (!T.meta.native && T.dens[i] < MIN_DENS) continue;
      const a = T.atr[i], R0 = Math.abs(T.pX[i] - T.pO[i]), xv = xm.get(T.ukDay[i]);
      S.r.push(R0 / a * f); S.pre.push(Math.abs(T.pXe[i] - T.pO[i]) / a * f); S.post.push(T.tX[i] > T.tE[i] ? Math.max(0, T.dir[i] * (T.pX[i] - T.cE[i])) / a * f : 0); S.b.push(b); S.day.push(T.ukDay[i]); S.dir.push(T.dir[i]);
      S.tO.push(T.tO[i]); S.tE.push(T.tE[i]); S.tX.push(T.tX[i]); S.tEnd.push(T.tEnd[i]); S.price.push(R0); S.x.push(xv === undefined ? NaN : xv); used++; }
    const dl = Array.from(mine.keys()).sort((x, y) => x - y);
    if (k === prim && T.meta.ext && T.meta.ext.hourMed) S.hm = T.meta.ext.hourMed.map(x => x == null ? null : x * f);
    S.srcs.push({ key: k, source: T.meta.source, days: mine.size, trends: used, from: dl.length ? isoDay(dl[0]) : null, to: dl.length ? isoDay(dl[dl.length - 1]) : null, atrFix: +f.toFixed(4) }); }
  S.n = S.r.length; for (const m of S.cells.values()) for (let b = 0; b < NH; b++) if (m & (1 << b)) S.N[b]++;
  _own.set(ck, S); return S;
}
// The pool behind one instrument and chart: its own sample and, hour by hour, what it leans on. Flat arrays;
// w[k] is the weight of trend k - its part's share of the hour over the days of that part covering the hour -
// so the weights of an hour sum to the hour's trends per day.
function poolOf(label, ch, igAtr, lamBack){
  const S = ownSample(label, ch, igAtr), parts = [{ S, c: new Float64Array(NH) }], sib = flags.nolean ? [] : (SIBLINGS[label] || []).map(l => ownSample(l, ch, igAtr));
  for (let b = 0; b < NH; b++){ const N = S.N[b]; parts[0].c[b] = N >= MIN_DAYS ? 1 : 0; if (!sib.length || N >= 2 * N_FULL) continue; const give = sib.filter(X => X.N[b] >= GIVE_MIN); if (!give.length) continue;
    const lent = (1 - N / (N + N_PRIOR)) * (N <= N_FULL ? 1 : (2 * N_FULL - N) / N_FULL), gw = give.map(X => X.N[b] / (X.N[b] + N_PRIOR)), gs = gw.reduce((a, x) => a + x, 0); parts[0].c[b] = 1 - lent;
    give.forEach((X, j) => { let p = parts.find(q => q.S === X); if (!p){ p = { S: X, c: new Float64Array(NH) }; parts.push(p); } p.c[b] = lent * gw[j] / gs; }); }
  // The relatives' level: where the row and a relative both stand on GIVE_MIN days of an hour, the row's median range
  // there over the relatives' (each relative's trends weighted 1 / its days, as they are lent); lam, the geometric mean
  // of the hours weighted by the row's own trends, scales everything the relatives lend. France 40's relatives ran
  // 2-4% larger than it in ATR units where both have trends (lam x0.96-0.98 by chart), and its lent hours took on their
  // level (12 Dec 2026). On a swing chart no hour may hold MIN_TRENDS of the row's own trends (France 40: 3-26 an hour on
  // the 1-hour chart, 0-22 on the 4-hour): there the level measured on the 30-minute chart is taken (lamBack), a row's
  // level against its relatives being much the same from chart to chart (France 40's 1-hour trends against its relatives'
  // reweighted to its own hours: median 0.96); unscaled, its 1-hour figures ran about 3% high.
  let lam = 1, lamFrom; if (parts.length > 1 && !flags.nolam){ const byB = X => { const a = HOURS.map(() => []); for (let i = 0; i < X.n; i++) a[X.b[i]].push(X.r[i]); return a; }, own = byB(S), rel = sib.map(byB); let sl = 0, sw = 0;
    for (let b = 0; b < NH; b++){ if (S.N[b] < GIVE_MIN || own[b].length < MIN_TRENDS) continue; const v = [], w = []; sib.forEach((X, j) => { if (X.N[b] < GIVE_MIN) return; for (const x of rel[j][b]){ v.push(x); w.push(1 / X.N[b]); } }); if (v.length < MIN_TRENDS) continue;
      const mo = own[b].slice().sort((a, c) => a - c), o = v.map((x, i) => i).sort((a, c) => v[a] - v[c]), mr = wquant(o, v, w, [0.5])[0]; if (!(mr > 0)) continue; sl += mo.length * Math.log(q(mo, 0.5) / mr); sw += mo.length; }
    if (sw > 0) lam = Math.exp(sl / sw); else if (isSwing(ch) && lamBack && lamBack.lam > 0){ lam = lamBack.lam; lamFrom = lamBack.ch; } }
  let cap = 0; for (const p of parts) cap += p.S.n;
  const P = { label, ch, parts, lam, lamFrom, n: 0, _g: {} }; for (const f of ['r', 'pre', 'post', 'sh', 'mC', 'mX', 'mO', 'mEnd', 'w']) P[f] = new Float64Array(cap);
  P.b = new Int8Array(cap); P.day = new Int32Array(cap); P.dir = new Int8Array(cap); P.part = new Uint8Array(cap); P.ix = new Int32Array(cap);
  parts.forEach((p, pi) => { const X = p.S, f = pi ? lam : 1; for (let i = 0; i < X.n; i++){ const b = X.b[i], c = p.c[b]; if (!(c > 0) || !(X.N[b] > 0)) continue; const k = P.n++;
    P.r[k] = X.r[i] * f; P.pre[k] = X.pre[i] * f; P.post[k] = X.post[i] * f; P.sh[k] = X.r[i] > 0 ? X.pre[i] / X.r[i] : 1; P.mC[k] = X.tE[i] - X.tO[i]; P.mX[k] = Math.max(0, X.tX[i] - X.tE[i]); P.mO[k] = X.tX[i] - X.tO[i]; P.mEnd[k] = X.tEnd[i] - X.tX[i] + ch;
    P.b[k] = b; P.day[k] = X.day[i]; P.dir[k] = X.dir[i]; P.w[k] = c / X.N[b]; P.part[k] = pi; P.ix[k] = i; } });
  const oAll = Array.from({ length: P.n }, (x, k) => k).sort((a, b) => P.r[a] - P.r[b]); P.cap = P.n ? wquant(oAll, P.r, P.w, [WINSOR])[0] : Infinity;   // the whole pool's 99.9th percentile: no cell's mean reaches past it
  return P;
}
// Weighted quantiles (linear between the weighted order statistics, as wstats) over an order sorted by v;
// zero weights are skipped; ps ascending.
function wquant(o, v, w, ps){ let W = 0; for (const i of o) W += w[i]; const out = ps.map(() => NaN); if (!(W > 0)) return out;
  let c = 0, pc = NaN, pv = NaN, k = 0;
  for (const i of o){ const wi = w[i]; if (!(wi > 0)) continue; const cm = (c + wi / 2) / W; c += wi;
    while (k < ps.length && ps[k] <= cm){ out[k] = isNaN(pc) ? v[i] : pv + (v[i] - pv) * (ps[k] - pc) / (cm - pc); k++; }
    pc = cm; pv = v[i]; }
  while (k < ps.length) out[k++] = pv; return out; }
function wmean(o, v, w, cap){ let W = 0, s = 0; for (const i of o){ W += w[i]; s += w[i] * (v[i] > cap ? cap : v[i]); } return W > 0 ? s / W : NaN; }
// Delete-a-group jackknife: the days of group g leave every part at once (the relatives trade the same days),
// the weights of what is left are rescaled to the days left, and theta(w) is recomputed. Returns the standard
// error of each component of theta. Two groupings are used and the larger error kept (seOf): single weeks
// dealt round JK groups, and four-week blocks dealt the same way, because the sizes of neighbouring weeks
// move together and single weeks understate the error by 15-25% against a block bootstrap.
function jackknife(P, scheme, theta){
  let G = P._g[scheme.id]; if (!G){ G = P._g[scheme.id] = { of: new Int16Array(P.n), Ng: P.parts.map(p => { const Ng = Array.from({ length: scheme.G }, () => new Float64Array(NH)); for (const [d, m] of p.S.cells){ const g = scheme.of(d); for (let b = 0; b < NH; b++) if (m & (1 << b)) Ng[g][b]++; } return Ng; }) }; for (let k = 0; k < P.n; k++) G.of[k] = scheme.of(P.day[k]); }
  const w2 = new Float64Array(P.n), reps = [];
  for (let g = 0; g < scheme.G; g++){ let any = false; for (const Ng of G.Ng) for (let b = 0; b < NH && !any; b++) if (Ng[g][b]) any = true; if (!any) continue;
    for (let k = 0; k < P.n; k++){ if (G.of[k] === g){ w2[k] = 0; continue; } const p = P.part[k], b = P.b[k], N = P.parts[p].S.N[b], left = N - G.Ng[p][g][b]; w2[k] = left > 0 ? P.w[k] * N / left : 0; }
    reps.push(theta(w2)); }
  const m = reps.length ? reps[0].length : 0, se = new Array(m).fill(NaN);
  for (let j = 0; j < m; j++){ let s = 0, c = 0; for (const r of reps) if (isFinite(r[j])){ s += r[j]; c++; } if (c < 2) continue; const mu = s / c; let v = 0; for (const r of reps) if (isFinite(r[j])) v += (r[j] - mu) * (r[j] - mu); se[j] = Math.sqrt((c - 1) / c * v); }
  return se;
}
function seOf(P, theta){ const a = jackknife(P, GROUPS.week, theta), b = jackknife(P, GROUPS.month, theta); return a.map((x, j) => isFinite(b[j]) && !(x >= b[j]) ? b[j] : x); }
const rnd = (x, dp) => x == null || !isFinite(x) ? null : +x.toFixed(dp);
// The figures of one cell: the trends of the pool whose entry hour passes hourOk. n: its own trends; lent:
// the relatives'; own: the share of the weight that is its own; days and dmin: the most and the fewest own days
// among the cell's hours; lean: the relatives that give in those hours.
function cellStats(P, hourOk, light, whole){
  const idx = []; let nOwn = 0, wOwn = 0, W = 0, days = 0, dmin = Infinity; const seen = new Uint8Array(NH), lean = new Set();
  for (let k = 0; k < P.n; k++) if (hourOk(P.b[k])){ idx.push(k); W += P.w[k]; seen[P.b[k]] = 1; if (P.part[k] === 0){ nOwn++; wOwn += P.w[k]; } else lean.add(P.part[k]); }
  if (idx.length < MIN_TRENDS) return null;
  for (let b = 0; b < NH; b++) if (seen[b]){ const N = P.parts[0].S.N[b]; if (N > days) days = N; if (N < dmin) dmin = N; }
  const by = v => idx.slice().sort((a, b) => v[a] - v[b]), oR = by(P.r), capOf = w => Math.min(P.cap, wquant(oR, P.r, w, [WINSOR])[0]), qs = wquant(oR, P.r, P.w, GRID), mean = wmean(oR, P.r, P.w, capOf(P.w));
  const se = seOf(P, w2 => [wmean(oR, P.r, w2, capOf(w2))].concat(wquant(oR, P.r, w2, [0.5, 0.75])));
  const out = { n: nOwn, lent: idx.length - nOwn, own: rnd(wOwn / W, 3), days, dmin: dmin < days ? dmin : undefined, lean: lean.size ? Array.from(lean).sort((a, b) => a - b).map(pi => P.parts[pi].S.label) : undefined, perDay: rnd(W, 3), mean: rnd(mean, 4), q: qs.map(x => rnd(x, 4)), se: [rnd(se[0] / mean, 4), rnd(se[1] / qs[QI.med], 4), rnd(se[2] / qs[QI.best], 4)] };
  if (!whole && !(out.se[0] <= SE_MAX && out.se[2] <= SE_MAX)) return null;      // the precision rule (above); the whole day, or the whole swing chart, is always printed
  if (light) return out;
  const med = v => wquant(by(v), v, P.w, [0.5])[0], oPost = by(P.post), capPost = wquant(oPost, P.post, P.w, [WINSOR])[0];
  out.conf = rnd(med(P.pre), 4); out.share = rnd(med(P.sh), 3);
  out.left = wquant(oPost, P.post, P.w, [0.25, 0.5, 0.75, 0.9]).map(x => rnd(x, 4)).concat(rnd(wmean(oPost, P.post, P.w, capPost), 4));
  let w0 = 0; for (const k of idx) if (!(P.post[k] > 0)) w0 += P.w[k]; out.nomore = rnd(w0 / W, 3);                 // the furthest wick was already made at the confirming bar
  out.mins = [med(P.mC), med(P.mX), med(P.mO), med(P.mEnd)].map(x => rnd(x, 0));
  return out;
}
// Does the size of a trend depend on the month or the direction once the hour is allowed for? Trading-day
// hours only. m: the segment's mean range over the mean of the same entry hours on all days; z: (m - 1) over
// its jackknife standard error (years for months, weeks and four-week blocks for direction); f: trends per
// day against all days; h: m in the first and the second half of the days; on: set by segGate.
function segStats(P, hourOk = inDay){
  const day = []; for (let k = 0; k < P.n; k++) if (hourOk(P.b[k])) day.push(k);
  const ratios = (w, segOf, nSeg) => { const hs = new Float64Array(NH), hw = new Float64Array(NH); for (const k of day){ hs[P.b[k]] += w[k] * Math.min(P.r[k], P.cap); hw[P.b[k]] += w[k]; }
    const s = new Float64Array(nSeg), sw = new Float64Array(nSeg); for (const k of day){ if (!(w[k] > 0)) continue; const g = segOf[k]; s[g] += w[k] * Math.min(P.r[k], P.cap) / (hs[P.b[k]] / hw[P.b[k]]); sw[g] += w[k]; }
    return Array.from(s, (x, g) => sw[g] > 0 ? x / sw[g] : NaN); };
  const one = (segOfDay, nSeg, scheme) => { const segOf = new Int8Array(P.n); for (const k of day) segOf[k] = segOfDay(P.day[k], k);
    const th = w2 => ratios(w2, segOf, nSeg), m = ratios(P.w, segOf, nSeg), se = scheme ? jackknife(P, scheme, th) : seOf(P, th);
    // trends per day in the segment: each part's trends of the hour over that part's days of the hour in the segment
    const f = new Array(nSeg).fill(null); if (segOfDay.length === 1){ const num = new Float64Array(nSeg); let tot = 0; for (const k of day) tot += P.w[k];
      const Ns = P.parts.map(p => { const N = Array.from({ length: nSeg }, () => new Float64Array(NH)); for (const [d, mk] of p.S.cells){ const g = segOfDay(d); for (let b = 0; b < NH; b++) if (hourOk(b) && (mk & (1 << b))) N[g][b]++; } return N; });
      for (const k of day){ const p = P.parts[P.part[k]], b = P.b[k], g = segOf[k], N = Ns[P.part[k]][g][b]; if (N > 0) num[g] += p.c[b] / N; }
      for (let g = 0; g < nSeg; g++) f[g] = rnd(num[g] / tot, 3); }
    const ds = Array.from(new Set(day.map(k => P.day[k]))).sort((a, b) => a - b), mid = ds[ds.length >> 1], wA = new Float64Array(P.n), wB = new Float64Array(P.n);
    for (const k of day){ if (P.day[k] < mid) wA[k] = P.w[k]; else wB[k] = P.w[k]; }
    const h = [ratios(wA, segOf, nSeg), ratios(wB, segOf, nSeg)];
    return { m: m.map(x => rnd(x, 3)), z: m.map((x, g) => se[g] > 0 ? rnd((x - 1) / se[g], 1) : null), f, h: h.map(v => v.map(x => rnd(x, 3))), _m: m, _z: m.map((x, g) => se[g] > 0 ? (x - 1) / se[g] : NaN), _h: h }; };
  const mo = one(d => R.civilFromDays(d).m - 1, 12, GROUPS.year), dir = one((d, k) => P.dir[k] > 0 ? 0 : 1, 2, null);
  let up = 0, tot = 0; for (const k of day){ tot += P.w[k]; if (P.dir[k] > 0) up += P.w[k]; }
  delete dir.f; dir.up = rnd(up / tot, 3);
  return { mo, dir };
}
const sigOf = (m, z, a, b) => isFinite(m) && isFinite(z) && Math.abs(z) >= WD_Z && (a - 1) * (m - 1) > 0 && (b - 1) * (m - 1) > 0 && Math.abs(a - 1) >= WD_HALF && Math.abs(b - 1) >= WD_HALF;
// The rule over the charts: est = [{ m, sig }] for the charts that have an estimate.
const gateOf = est => { if (!est.length) return false; const mag = est.reduce((a, e) => a + e.m - 1, 0) / est.length, sig = est.filter(e => e.sig && (e.m - 1) * mag > 0).length; return Math.abs(mag) >= WD_MIN && sig >= Math.min(2, est.length); };
// Which month and direction multipliers a page shows (the rule at WD_MIN): decided once, here, over the row's charts
// (the board's three together, and the swing charts' three together).
// A chart shows its own value.
function segGate(row, key, nSeg, charts){
  const chs = charts.filter(ch => row.c[ch] && row.c[ch].seg.ok), need = Math.min(2, chs.length);
  for (let g = 0; g < nSeg; g++){ const est = chs.map(ch => row.c[ch].seg[key]).filter(w => isFinite(w._m[g])).map(w => ({ m: w._m[g], sig: sigOf(w._m[g], w._z[g], w._h[0][g], w._h[1][g]) })), ok = need > 0 && est.length >= need && gateOf(est);
    for (const ch of charts) if (row.c[ch]){ const w = row.c[ch].seg[key]; (w.on = w.on || [])[g] = row.c[ch].seg.ok && ok ? 1 : 0; } }
  for (const ch of charts) if (row.c[ch]){ const w = row.c[ch].seg[key]; delete w._m; delete w._z; delete w._h; }
}

// ---- what kind of day it is ----------------------------------------------------------------------------
// The size of a trend depends on the day, and where it does the dependence sits in a session, not in the day:
// Mondays run small from the US open on and not at the London open, the Friday of the US payrolls runs large
// through the US open and other Fridays do not, and the evening of a Federal Reserve decision is not an
// ordinary Wednesday evening (verified 12 Dec 2026: one multiplier a weekday misprinted the London open by
// 4-9% on Mondays). A day is therefore one of the five weekdays or, where the dates are on disk, an event day
// - payrolls (the Employment Situation, 08:30 New York), a scheduled Federal Reserve decision (14:00 or 14:15
// New York), the Fed's minutes - and an event day is not counted in its weekday. data/us_events.json carries
// the dates ({ nfp, fomc, minutes }: lists of { date: 'YYYY-MM-DD' }; fomc entries with scheduled: false are
// the emergency moves and are left in their weekday). Without the file payrolls are the first Friday of the
// month, which is the release day about nine times in ten.
const EVENT_TYPES = [['Payrolls', 'nfp'], ['Fed', 'fomc'], ['Fed minutes', 'minutes']];
const EVENTS_FILE = process.env.RANGE_EVENTS || path.join(R.ROOT, 'data', 'us_events.json');
let _events = null;
function loadEvents(){
  if (_events) return _events;
  const E = { types: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], keys: [], sets: [], src: null, dates: {} };
  const dayOf = s => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(s)); return m ? R.daysFromCivil(+m[1], +m[2], +m[3]) : NaN; };
  if (fs.existsSync(EVENTS_FILE) && !flags.noevents){ const J = JSON.parse(fs.readFileSync(EVENTS_FILE, 'utf8')); E.src = 'data/us_events.json';
    for (const [name, key] of EVENT_TYPES){ const list = (J[key] || []).filter(e => e && e.scheduled !== false).map(e => dayOf(typeof e === 'string' ? e : e.date)).filter(d => isFinite(d) && R.weekdayOf(d) >= 1 && R.weekdayOf(d) <= 5).sort((a, b) => a - b);
      if (list.length < 30 || (flags.types && !String(flags.types).split(',').includes(key))) continue; E.types.push(name); E.keys.push(key); E.sets.push(new Set(list));
      E.dates[key] = Array.from(new Set(list.concat((J[key + 'Ahead'] || []).map(e => dayOf(typeof e === 'string' ? e : e.date)).filter(isFinite)))).sort((a, b) => a - b); } }
  else { E.types.push('Payrolls'); E.keys.push('nfp'); E.sets.push({ has: d => R.weekdayOf(d) === 5 && R.civilFromDays(d).d <= 7 }); E.src = 'first Friday of the month'; }
  // The minutes of a scheduled meeting come out three weeks after its decision (160 of 174 since 2005, the
  // others a day or two either side). A decision whose minutes the Fed has not dated yet gets that date in
  // the list a page reads (E.dates, marked in E.est), never in the study's own days (E.sets).
  if (E.dates.fomc && E.dates.minutes && E.dates.minutes.length){ const have = E.dates.minutes, lastM = have[have.length - 1]; E.est = [];
    for (const d of E.dates.fomc){ const m = d + 21; if (m > lastM + 3 && !have.some(x => Math.abs(x - m) <= 3)) E.est.push(m); }
    E.dates.minutes = have.concat(E.est).sort((a, b) => a - b); }
  E.of = d => { for (let j = 0; j < E.sets.length; j++) if (E.sets[j].has(d)) return 5 + j; return R.weekdayOf(d) - 1; };
  return _events = E;
}
// The cells a day type's multiplier is measured on: the five sessions, the three cells outside the trading
// day, and the trading day as a whole (for the all-day figure, when the hour is not yet known).
const FX_CELLS = SESSIONS.map(s => [s[0], s[1], s[2]]).concat(OUT_CELLS.map(c => [c[1], c[2], c[3]]), [[DAY0, DAY1, 'Trading day']]), NC = FX_CELLS.length, DAYCELL = NC - 1;
const cellOfHour = h => { for (let s = 0; s < DAYCELL; s++) if (h >= FX_CELLS[s][0] && h < FX_CELLS[s][1]) return s; return -1; };
const FX_MIN_N = 30, FX_HOUR_DAYS = 100;
const REGIME_CLASS = l => ['FTSE 100', 'Germany 40', 'France 40'].includes(l) ? 'Europe' : ['Wall Street', 'US Tech 100', 'US 500'].includes(l) ? 'US' : l === 'Spot Gold' ? 'Gold' : l === 'Chicago Wheat' ? null : 'FX';
// An instrument's trends against the mean of their own entry hour (the range capped at its 99.9th percentile),
// with the weight 1 / (days covering the hour): hours with under FX_HOUR_DAYS days or FX_MIN_N trends are out.
function hourStd(S){
  if (S._std) return S._std; const o = Float64Array.from(S.r).sort(), cap = o.length ? o[Math.floor(WINSOR * (o.length - 1))] : Infinity, hs = new Float64Array(NH), hn = new Float64Array(NH);
  for (let i = 0; i < S.n; i++){ hs[S.b[i]] += Math.min(S.r[i], cap); hn[S.b[i]]++; }
  const rt = new Float64Array(S.n), w = new Float64Array(S.n);
  for (let i = 0; i < S.n; i++){ const b = S.b[i]; if (S.N[b] < FX_HOUR_DAYS || hn[b] < FX_MIN_N){ rt[i] = NaN; continue; } rt[i] = Math.min(S.r[i], cap) / (hs[b] / hn[b]); w[i] = 1 / S.N[b]; }
  return S._std = { rt, w, cap };
}
// The instruments of each class that stand on SEG_MIN_DAYS days of their own.
function classSamples(ch, igAtr){
  const by = {}; for (const [label] of INSTRUMENTS){ const k = REGIME_CLASS(label); if (!k) continue; const S = ownSample(label, ch, igAtr); if (S.cells.size < SEG_MIN_DAYS) continue; (by[k] = by[k] || []).push(S); }
  return by;
}
// The figures a page multiplies are a cell's raw mean, median, best and top tenth, and a day type does not move
// them alike: Fed-day trends crowd into the release hour, so the event cell is a mixture whose upper quantiles move
// more than its mean - one hour-standardised mean ratio printed the best and the top tenth 10-25% short on Fed
// evenings and payroll US opens (EUR/USD, 5-minute, Fed evening: x2.03 against a best of x2.47; 12 Dec 2026). rawFx
// measures each figure's own multiplier: the day type's weighted mean (capped as hourStd caps), median, 75th and
// 90th percentile of the raw range in the cell over all days', with the weights 1 / (days covering the hour), the
// hours hourStd keeps and the delete-a-block jackknife of m. Whether a cell applies at all is still decided on m.
const FIG = 4, FIG_P = [0.5, 0.75, 0.9];
function rawFx(S, E){
  const std = hourStd(S), G = E.types.length, sz = G * NC, idx = FX_CELLS.map(() => []), typ = new Int8Array(S.n), grp = new Int16Array(S.n), v = new Float64Array(S.n);
  for (let i = 0; i < S.n; i++){ typ[i] = E.of(S.day[i]); grp[i] = GROUPS.month.of(S.day[i]); v[i] = Math.min(S.r[i], std.cap); if (!(std.rt[i] >= 0)) continue; const b = S.b[i], s = cellOfHour(b); if (s >= 0) idx[s].push(i); if (inDay(b)) idx[DAYCELL].push(i); }
  // per type (0 .. G-1) and all days together (G): [mean, p50, p75, p90] over the trends of o (sorted by v) outside group `drop`
  const stats = (o, drop) => { const W = new Float64Array(G + 1), M = new Float64Array(G + 1);
    for (const i of o){ if (grp[i] === drop) continue; const w = std.w[i]; W[typ[i]] += w; W[G] += w; M[typ[i]] += w * v[i]; M[G] += w * v[i]; }
    const Q = Array.from({ length: G + 1 }, () => [NaN, NaN, NaN]), c = new Float64Array(G + 1), pc = new Float64Array(G + 1).fill(NaN), pv = new Float64Array(G + 1).fill(NaN), k = new Int8Array(G + 1);
    const step = (g, x, wi) => { const cm = (c[g] + wi / 2) / W[g]; c[g] += wi; while (k[g] < 3 && FIG_P[k[g]] <= cm){ Q[g][k[g]] = isNaN(pc[g]) ? x : pv[g] + (x - pv[g]) * (FIG_P[k[g]] - pc[g]) / (cm - pc[g]); k[g]++; } pc[g] = cm; pv[g] = x; };
    for (const i of o){ if (grp[i] === drop) continue; const wi = std.w[i]; if (!(wi > 0)) continue; step(typ[i], v[i], wi); step(G, v[i], wi); }
    return Q.map((q3, g) => { if (!(W[g] > 0)) return [NaN, NaN, NaN, NaN]; for (let j = k[g]; j < 3; j++) q3[j] = pv[g]; return [M[g] / W[g]].concat(q3); }); };
  const val = new Float64Array(FIG * sz).fill(NaN), reps = Array.from({ length: JK }, () => new Float64Array(FIG * sz).fill(NaN)), se = new Float64Array(FIG * sz).fill(NaN);
  const put = (dst, st, s) => { for (let g = 0; g < G; g++) for (let f = 0; f < FIG; f++){ const base = st[G][f], e = st[g][f]; if (base > 0 && isFinite(e)) dst[f * sz + g * NC + s] = e / base; } };
  for (let s = 0; s < NC; s++){ const o = idx[s].sort((a, b) => v[a] - v[b]); put(val, stats(o, -1), s); for (let j = 0; j < JK; j++) put(reps[j], stats(o, j), s); }
  for (let c = 0; c < FIG * sz; c++){ let sm = 0, cnt = 0; for (const r of reps) if (isFinite(r[c])){ sm += r[c]; cnt++; } if (cnt < 2) continue; const mu = sm / cnt; let vv = 0; for (const r of reps) if (isFinite(r[c])) vv += (r[c] - mu) * (r[c] - mu); se[c] = Math.sqrt((cnt - 1) / cnt * vv); }
  return { val, reps, se };
}
// DerSimonian and Laird over instruments, as dayFx combines m: xs = [{ y, se, reps }] -> the combined value, its
// jackknife error (each block leaving every instrument at once), tau^2, and an instrument's value shrunk toward it.
function combineDL(xs){
  let tau2 = 0; if (xs.length > 1){ let sw = 0, sw2 = 0, swm = 0; for (const x of xs){ const w = 1 / (x.se * x.se); sw += w; sw2 += w * w; swm += w * x.y; } const mf = swm / sw; let Q = 0; for (const x of xs){ const w = 1 / (x.se * x.se); Q += w * (x.y - mf) * (x.y - mf); } tau2 = Math.max(0, (Q - (xs.length - 1)) / (sw - sw2 / sw)); }
  const vw = xs.map(x => 1 / (x.se * x.se + tau2)), comb = f => { let s = 0, t = 0; xs.forEach((x, i) => { const y = f(x); if (isFinite(y)){ s += vw[i] * y; t += vw[i]; } }); return t > 0 ? s / t : NaN; };
  const m = comb(x => x.y), reps = []; for (let j = 0; j < JK; j++){ const r = comb(x => x.reps[j]); if (isFinite(r)) reps.push(r); }
  const mu = reps.reduce((a, x) => a + x, 0) / reps.length, se = reps.length > 1 ? Math.sqrt((reps.length - 1) / reps.length * reps.reduce((a, x) => a + (x - mu) * (x - mu), 0)) : NaN;
  return { m, se, tau2, shrink: x => xs.length > 1 ? m + tau2 / (tau2 + x.se * x.se) * (x.y - m) : x.y };
}
// Day type x cell multipliers on one chart. Per instrument: m = the mean hour-standardised size of the day
// type's trends in the cell over that of every day's, with a delete-a-block jackknife error (four-week blocks
// dealt round JK groups). Per class: the instruments' m combined with the weights 1 / (se^2 + tau^2), tau the
// spread between instruments beyond their errors (DerSimonian and Laird); its error from the same jackknife
// with each block leaving every instrument at once, because the instruments of a class trade the same days;
// its value in each half of the class's history. An instrument applies m shrunk toward its class by
// tau^2 / (tau^2 + se^2), or the class's own where it has no estimate; whether a cell is applied at all is
// decided for the class, over the charts (gateDayFx). The figures' own multipliers (rawFx) go through the same
// combination and shrinkage, figure by figure: out.raw[label][figure][cell], K.raw, K.rawSe, K.rawTau.
function dayFx(ch, igAtr){
  const E = loadEvents(), G = E.types.length, sz = G * NC, out = { cls: {}, ins: {}, raw: {} }, by = classSamples(ch, igAtr);
  const ratio = (a, w) => { const m = new Float64Array(sz); for (let s = 0; s < NC; s++){ let ta = 0, tw = 0; for (let g = 0; g < G; g++){ ta += a[g * NC + s]; tw += w[g * NC + s]; } const base = tw > 0 ? ta / tw : NaN; for (let g = 0; g < G; g++){ const c = g * NC + s; m[c] = w[c] > 0 && base > 0 ? a[c] / w[c] / base : NaN; } } return m; };
  for (const k of Object.keys(by)){
    const alld = []; for (const S of by[k]) for (let i = 0; i < S.n; i++) alld.push(S.day[i]); alld.sort((a, b) => a - b); const mid = alld[alld.length >> 1];
    const I = by[k].map(S => { const std = hourStd(S), A = Array.from({ length: JK }, () => new Float64Array(sz)), W = Array.from({ length: JK }, () => new Float64Array(sz)), Ah = [new Float64Array(sz), new Float64Array(sz)], Wh = [new Float64Array(sz), new Float64Array(sz)], At = new Float64Array(sz), Wt = new Float64Array(sz), n = new Float64Array(sz);
      const add = (c, j, h, v, w) => { A[j][c] += v; W[j][c] += w; Ah[h][c] += v; Wh[h][c] += w; At[c] += v; Wt[c] += w; n[c]++; };
      for (let i = 0; i < S.n; i++){ const rt = std.rt[i]; if (!(rt >= 0)) continue; const b = S.b[i], d = S.day[i], g = E.of(d), j = GROUPS.month.of(d), h = d < mid ? 0 : 1, w = std.w[i], s = cellOfHour(b);
        if (s >= 0) add(g * NC + s, j, h, w * rt, w); if (inDay(b)) add(g * NC + DAYCELL, j, h, w * rt, w); }
      const m = ratio(At, Wt), reps = A.map((a, j) => ratio(At.map((x, c) => x - a[c]), Wt.map((x, c) => x - W[j][c]))), se = new Float64Array(sz);
      for (let c = 0; c < sz; c++){ let s = 0, cnt = 0; for (const r of reps) if (isFinite(r[c])){ s += r[c]; cnt++; } if (cnt < 2){ se[c] = NaN; continue; } const mu = s / cnt; let v = 0; for (const r of reps) if (isFinite(r[c])) v += (r[c] - mu) * (r[c] - mu); se[c] = Math.sqrt((cnt - 1) / cnt * v); }
      return { label: S.label, m, se, reps, h: [ratio(Ah[0], Wh[0]), ratio(Ah[1], Wh[1])], n, raw: rawFx(S, E) }; });
    const K = out.cls[k] = { split: isoDay(mid), ins: I.length }; for (const f of ['m', 'se', 'z', 'h0', 'h1', 'tau', 'k', 'n']) K[f] = new Float64Array(sz).fill(NaN); K.pass = new Uint8Array(sz);
    for (const x of I) out.ins[x.label] = new Float64Array(sz).fill(NaN);
    for (let c = 0; c < sz; c++){
      const use = I.filter(x => x.n[c] >= FX_MIN_N && isFinite(x.m[c]) && x.se[c] > 0); if (!use.length) continue;
      let tau2 = 0; if (use.length > 1){ let sw = 0, sw2 = 0, swm = 0; for (const x of use){ const w = 1 / (x.se[c] * x.se[c]); sw += w; sw2 += w * w; swm += w * x.m[c]; } const mf = swm / sw; let Q = 0; for (const x of use){ const w = 1 / (x.se[c] * x.se[c]); Q += w * (x.m[c] - mf) * (x.m[c] - mf); } tau2 = Math.max(0, (Q - (use.length - 1)) / (sw - sw2 / sw)); }
      const v = use.map(x => 1 / (x.se[c] * x.se[c] + tau2)), comb = f => { let s = 0, t = 0; use.forEach((x, i) => { const y = f(x); if (isFinite(y)){ s += v[i] * y; t += v[i]; } }); return t > 0 ? s / t : NaN; };
      const m = comb(x => x.m[c]), reps = []; for (let j = 0; j < JK; j++){ const r = comb(x => x.reps[j][c]); if (isFinite(r)) reps.push(r); }
      const mu = reps.reduce((a, x) => a + x, 0) / reps.length, se = Math.sqrt((reps.length - 1) / reps.length * reps.reduce((a, x) => a + (x - mu) * (x - mu), 0));
      K.m[c] = m; K.se[c] = se; K.z[c] = se > 0 ? (m - 1) / se : NaN; K.h0[c] = comb(x => x.h[0][c]); K.h1[c] = comb(x => x.h[1][c]); K.tau[c] = Math.sqrt(tau2); K.k[c] = use.length; K.n[c] = use.reduce((a, x) => a + x.n[c], 0);
      K.pass[c] = sigOf(m, K.z[c], K.h0[c], K.h1[c]) ? 1 : 0;
      for (const x of I) out.ins[x.label][c] = !use.includes(x) ? m : use.length > 1 ? m + tau2 / (tau2 + x.se[c] * x.se[c]) * (x.m[c] - m) : x.m[c]; }
    K.raw = []; K.rawSe = []; K.rawTau = []; for (const x of I) out.raw[x.label] = [];
    for (let f = 0; f < FIG; f++){ const blank = () => new Float64Array(sz).fill(NaN); K.raw.push(blank()); K.rawSe.push(blank()); K.rawTau.push(blank()); for (const x of I) out.raw[x.label].push(blank());
      for (let c = 0; c < sz; c++){ const j = f * sz + c, xs = I.filter(x => x.n[c] >= FX_MIN_N && isFinite(x.raw.val[j]) && x.raw.se[j] > 0).map(x => ({ x, y: x.raw.val[j], se: x.raw.se[j], reps: x.raw.reps.map(r => r[j]) })); if (!xs.length) continue;
        const D = combineDL(xs); K.raw[f][c] = D.m; K.rawSe[f][c] = D.se; K.rawTau[f][c] = Math.sqrt(D.tau2); for (const x of I){ const it = xs.find(e => e.x === x); out.raw[x.label][f][c] = it ? D.shrink(it) : D.m; } } }
  }
  return out;
}
// A class's cell is applied where the rule at WD_MIN holds over the charts that have it. A chart whose own
// estimate is significant applies it (each instrument its shrunk value); a chart whose estimate is not - the
// 15-minute chart, mostly, with a fifth of the trends - applies to every instrument the class's value on that
// chart drawn toward the three charts' DerSimonian-Laird mean as far as they agree (chRaw, figure by figure): the
// charts measure the same days, and where one cannot tell 1.02 from 1.06 the other two can, but an event day need
// not size the trends of every chart alike. Until 12 Dec 2026 such a chart took the charts' mean outright, and the
// 15-minute chart printed the faster charts' event days: its best and top tenth 11-19% off what its own event days
// delivered (the US indices at the US open on a Fed day: x0.80 printed, x0.97 delivered). pool (the gate's mean)
// and poolRaw (each figure's, the charts weighted 1 / se^2) remain the class's figures the sheet and range_stats print.
function gateDayFx(FX){
  const on = {}, pool = {}, poolRaw = {}, chRaw = {}, sz = loadEvents().types.length * NC, classes = new Set(); for (const ch of DAY_CHARTS) for (const k of Object.keys(FX[ch].cls)) classes.add(k);
  for (const k of classes){ on[k] = new Uint8Array(sz); pool[k] = new Float64Array(sz).fill(NaN); poolRaw[k] = Array.from({ length: FIG }, () => new Float64Array(sz).fill(NaN));
    chRaw[k] = Object.fromEntries(DAY_CHARTS.map(ch => [ch, Array.from({ length: FIG }, () => new Float64Array(sz).fill(NaN))]));
    for (let c = 0; c < sz; c++){ const est = []; let s = 0, t = 0; for (const ch of DAY_CHARTS){ const K = FX[ch].cls[k]; if (!K || !isFinite(K.m[c]) || !(K.se[c] > 0)) continue; est.push({ m: K.m[c], sig: !!K.pass[c] }); s += K.m[c] / (K.se[c] * K.se[c]); t += 1 / (K.se[c] * K.se[c]); }
      on[k][c] = gateOf(est) ? 1 : 0; if (t > 0) pool[k][c] = s / t;
      for (let f = 0; f < FIG; f++){ let s2 = 0, t2 = 0; const xs = []; for (const ch of DAY_CHARTS){ const K = FX[ch].cls[k]; if (!K || !K.raw || !isFinite(K.raw[f][c]) || !(K.rawSe[f][c] > 0)) continue; const w = 1 / (K.rawSe[f][c] * K.rawSe[f][c]); s2 += w * K.raw[f][c]; t2 += w; xs.push({ ch, y: K.raw[f][c], se: K.rawSe[f][c], reps: [] }); } if (t2 > 0) poolRaw[k][f][c] = s2 / t2;
        if (xs.length){ const D = combineDL(xs); for (const x of xs) chRaw[k][x.ch][f][c] = D.shrink(x); } } } }
  return { on, pool, poolRaw, chRaw };
}
// A thin row with no relative, shrunk toward the others (SHRINK): the reference is the trends of every
// instrument that stands on its own long history, reweighted hour by hour to the row's own trends per day
// in the trading day, so that it has the row's intraday profile and the others' sizes. Each all-day figure
// moves to N / (N + prior) its own; every cell of the row is multiplied by the factor its all-day figure moved by.
function shrinkRow(row, ch, P, igAtr){
  const prior = SHRINK[row.label], c = row.c[ch]; if (!prior || !c) return;
  const S = P.parts[0].S, pdW = new Float64Array(NH); for (let i = 0; i < S.n; i++) if (inDay(S.b[i]) && P.parts[0].c[S.b[i]] > 0) pdW[S.b[i]] += 1 / S.N[S.b[i]];
  const lenders = INSTRUMENTS.map(x => x[0]).filter(l => l !== row.label && !SIBLINGS[l] && !SHRINK[l]).map(l => ownSample(l, ch, igAtr)).filter(X => X.cells.size >= N_FULL), v = [], w = [];
  if (!lenders.length) return;
  for (const X of lenders){ const pdX = new Float64Array(NH); for (let i = 0; i < X.n; i++) pdX[X.b[i]] += 1 / X.N[X.b[i]];
    for (let i = 0; i < X.n; i++){ const b = X.b[i]; if (!(pdW[b] > 0) || !(pdX[b] > 0)) continue; v.push(X.r[i]); w.push(pdW[b] / pdX[b] / X.N[b] / lenders.length); } }
  const o = v.map((x, i) => i).sort((a, b) => v[a] - v[b]), ref = { mean: wmean(o, v, w, wquant(o, v, w, [WINSOR])[0]), q: wquant(o, v, w, GRID) };
  let N = 0; for (const m of S.cells.values()) if (m & DAYMASK) N++;
  const a = N / (N + prior), mix = (own, r) => a * own + (1 - a) * r, fM = mix(c.all.mean, ref.mean) / c.all.mean, fQ = c.all.q.map((x, i) => mix(x, ref.q[i]) / x);
  const apply = cell => { if (!cell) return; cell.mean = rnd(cell.mean * fM, 4); let prev = 0; cell.q = cell.q.map((x, i) => { const y = Math.max(prev, x * fQ[i]); prev = y; return rnd(y, 4); });
    if (cell.conf != null) cell.conf = rnd(cell.conf * fQ[QI.med], 4); if (cell.left) cell.left = cell.left.map(x => rnd(x * fM, 4)); };
  const own = { mean: c.all.mean, med: c.all.q[QI.med], best: c.all.q[QI.best], top10: c.all.q[QI.top10] };
  apply(c.all); c.ses.forEach(apply); for (const id of Object.keys(c.out)) apply(c.out[id]);
  const mul = (arr, f) => arr.map(x => x == null ? null : rnd(x * f, 4)); c.hr.mean = mul(c.hr.mean, fM); c.hr.p50 = mul(c.hr.p50, fQ[QI.med]); c.hr.p75 = mul(c.hr.p75, fQ[QI.best]); c.hr.p90 = mul(c.hr.p90, fQ[QI.top10]);
  c.shrunk = { prior, days: N, own: rnd(a, 3), lenders: lenders.length, was: own, ref: { mean: rnd(ref.mean, 4), med: rnd(ref.q[QI.med], 4), best: rnd(ref.q[QI.best], 4), top10: rnd(ref.q[QI.top10], 4) } };
}
// Weighted isotonic regression (pool adjacent violators), non-decreasing.
function pava(v, w){
  const bl = []; for (let i = 0; i < v.length; i++){ bl.push({ s: v[i] * w[i], w: w[i], n: 1 }); while (bl.length > 1 && bl[bl.length - 2].s / bl[bl.length - 2].w > bl[bl.length - 1].s / bl[bl.length - 1].w){ const b = bl.pop(), a = bl[bl.length - 1]; a.s += b.s; a.w += b.w; a.n += b.n; } }
  const out = []; for (const b of bl) for (let j = 0; j < b.n; j++) out.push(b.s / b.w); return out;
}
const lookup = (T, x) => { const X = T.x, F = T.f, m = X.length - 1; if (!(x > X[0])) return F[0]; if (x >= X[m]) return F[m]; let j = 1; while (X[j] < x) j++; return F[j - 1] + (F[j] - F[j - 1]) * (x - X[j - 1]) / (X[j] - X[j - 1]); };
// The regime. The 14-day ATR lags the volatility that sizes a trend: after it has risen trends run larger in
// ATR units than the table says, after it has fallen smaller - on the indices in both directions, on FX and
// gold mostly after a rise. Per class, over the trading day's trends of the three charts together (they
// measure the same days, and one chart of a small class is too few trends for the outer bins): x = log(ATR /
// ATR REGIME_DAYS trading days earlier) is cut at the quantiles REG_Q of the 2-minute chart's trends, each
// bin's mean hour-standardised size is taken against its chart's whole sample, the charts' bins are averaged
// with their trend counts, and the bins are made non-decreasing (pava): the lookup a page reads, linear
// between the bins' mean x and flat beyond the outer ones. Held out, both ways, chart by chart: the lookup of
// one half of the days scored on the other - gain, the share of the squared error of "no correction" that it
// removes, and slope, the regression of the realised size on the predicted one (1 = neither too much nor too
// little). A page multiplies its figures by the lookup where `on` is set: on at least two of the three
// charts both gains positive and both slopes within REG_SLOPE.
const REG_Q = [0.05, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 0.95, 0.975], REG_SLOPE = [0.5, 1.5], REG_MIN = 2000;
function regimeFit(igAtr){
  const out = {}, data = {};
  for (const ch of DAY_CHARTS){ const by = classSamples(ch, igAtr);
    for (const k of Object.keys(by)){ const d = { X: [], Y: [], W: [], D: [], ins: by[k].length };
      for (const S of by[k]){ const std = hourStd(S); for (let i = 0; i < S.n; i++){ if (!(std.rt[i] >= 0) || !inDay(S.b[i]) || !isFinite(S.x[i])) continue; d.X.push(S.x[i]); d.Y.push(std.rt[i]); d.W.push(std.w[i]); d.D.push(S.day[i]); } }
      (data[k] = data[k] || {})[ch] = d; } }
  for (const k of Object.keys(data)){
    const chs = DAY_CHARTS.filter(ch => data[k][ch] && data[k][ch].X.length >= REG_MIN); if (!chs.length) continue;
    const fine = data[k][chs[chs.length - 1]], xs = Float64Array.from(fine.X).sort(), edges = REG_Q.map(p => xs[Math.floor(p * (xs.length - 1))]), nb = edges.length + 1, binOf = x => { let b = 0; while (b < edges.length && x >= edges[b]) b++; return b; };
    const alld = []; for (const ch of chs) for (const d of data[k][ch].D) alld.push(d); alld.sort((a, b) => a - b); const mid = alld[alld.length >> 1];
    // the bins of one chart over the trends ok() keeps: mean x, size against the chart's mean, trend count
    const bins = (d, ok) => { const sx = new Float64Array(nb), sy = new Float64Array(nb), sw = new Float64Array(nb), cnt = new Float64Array(nb); let ty = 0, tw = 0;
      for (let i = 0; i < d.X.length; i++){ if (ok && !ok(d.D[i])) continue; const b = binOf(d.X[i]); sx[b] += d.W[i] * d.X[i]; sy[b] += d.W[i] * d.Y[i]; sw[b] += d.W[i]; cnt[b]++; ty += d.W[i] * d.Y[i]; tw += d.W[i]; }
      return { x: Array.from(sx, (v, b) => sw[b] > 0 ? v / sw[b] : NaN), f: Array.from(sy, (v, b) => sw[b] > 0 ? v / sw[b] / (ty / tw) : NaN), n: Array.from(cnt) }; };
    const build = ok => { const per = chs.map(ch => bins(data[k][ch], ok)), x = [], f = [], w = [];
      for (let b = 0; b < nb; b++){ let sx = 0, sf = 0, sn = 0; for (const p of per) if (p.n[b] > 0 && isFinite(p.f[b])){ sx += p.n[b] * p.x[b]; sf += p.n[b] * p.f[b]; sn += p.n[b]; } if (sn > 0){ x.push(sx / sn); f.push(sf / sn); w.push(sn); } }
      return { x, f: pava(f, w), raw: f, n: w, per }; };
    const test = (d, fitOk, testOk) => { const T = build(fitOk); let sw = 0, sy = 0, sp = 0; for (let i = 0; i < d.X.length; i++) if (testOk(d.D[i])){ sw += d.W[i]; sy += d.W[i] * d.Y[i]; sp += d.W[i] * lookup(T, d.X[i]); }
      const my = sy / sw, mp = sp / sw; let e0 = 0, e1 = 0, cpp = 0, cpy = 0; for (let i = 0; i < d.X.length; i++) if (testOk(d.D[i])){ const y = d.Y[i] / my, p = lookup(T, d.X[i]) / mp; e0 += d.W[i] * (y - 1) * (y - 1); e1 += d.W[i] * (y - p) * (y - p); cpp += d.W[i] * (p - 1) * (p - 1); cpy += d.W[i] * (p - 1) * (y - 1); }
      return { gain: 1 - e1 / e0, slope: cpp > 0 ? cpy / cpp : NaN }; };
    const early = d => d < mid, late = d => d >= mid, okT = t => t.gain > 0 && t.slope >= REG_SLOPE[0] && t.slope <= REG_SLOPE[1], full = build(), tests = {}; let pass = 0;
    for (const ch of chs){ const a = test(data[k][ch], early, late), b = test(data[k][ch], late, early), ok = okT(a) && okT(b); if (ok) pass++; tests[ch] = { n: data[k][ch].X.length, gain: [rnd(a.gain, 5), rnd(b.gain, 5)], slope: [rnd(a.slope, 3), rnd(b.slope, 3)], ok: ok ? 1 : 0, f: full.per[chs.indexOf(ch)].f.map(v => rnd(v, 3)) }; }
    out[k] = { x: full.x.map(v => rnd(v, 4)), f: full.f.map(v => rnd(v, 4)), raw: full.raw.map(v => rnd(v, 4)), n: full.n, ins: fine.ins, split: isoDay(mid), tests, on: pass >= Math.min(2, chs.length) ? 1 : 0 };
  }
  return out;
}
// What the calendar does at the level of a class, for the notes a page prints: the Christmas fortnight
// (22 December - 2 January) and each month, as the mean hour-standardised size of the trading day's trends in
// the period over the whole sample's (se: four-week blocks, every instrument leaving at once), and for the
// fortnight the trends per day against the year's.
function calendarNotes(ch, igAtr){
  const out = {}, by = classSamples(ch, igAtr), hol = d => { const c = R.civilFromDays(d); return (c.m === 12 && c.d >= 22) || (c.m === 1 && c.d <= 2); };
  for (const k of Object.keys(by)){
    const NS = 13, A = Array.from({ length: JK }, () => new Float64Array(NS + 1)), W = Array.from({ length: JK }, () => new Float64Array(NS + 1)), At = new Float64Array(NS + 1), Wt = new Float64Array(NS + 1); let fr = 0, fn = 0;
    for (const S of by[k]){ const std = hourStd(S), nh = new Float64Array(NH), nAll = new Float64Array(NH), Nh = new Float64Array(NH);
      for (const [d, m] of S.cells) if (hol(d)) for (const b of DAY_HOURS) if (m & (1 << b)) Nh[b]++;
      for (let i = 0; i < S.n; i++){ const rt = std.rt[i], b = S.b[i]; if (!(rt >= 0) || !inDay(b)) continue; const d = S.day[i], j = GROUPS.month.of(d), w = std.w[i], mo = R.civilFromDays(d).m - 1;
        for (const s of hol(d) ? [mo, 12, NS] : [mo, NS]){ A[j][s] += w * rt; W[j][s] += w; At[s] += w * rt; Wt[s] += w; } nAll[b]++; if (hol(d)) nh[b]++; }
      let ph = 0, pa = 0; for (const b of DAY_HOURS) if (S.N[b] >= FX_HOUR_DAYS && Nh[b] >= MIN_DAYS){ ph += nh[b] / Nh[b]; pa += nAll[b] / S.N[b]; } if (pa > 0){ fr += ph / pa; fn++; } }
    const val = (a, w, s) => w[s] > 0 ? a[s] / w[s] / (a[NS] / w[NS]) : NaN, m = [], se = [];
    for (let s = 0; s < NS; s++){ m.push(val(At, Wt, s)); const reps = []; for (let j = 0; j < JK; j++){ const r = val(At.map((x, c) => x - A[j][c]), Wt.map((x, c) => x - W[j][c]), s); if (isFinite(r)) reps.push(r); }
      const mu = reps.reduce((a, x) => a + x, 0) / reps.length; se.push(Math.sqrt((reps.length - 1) / reps.length * reps.reduce((a, x) => a + (x - mu) * (x - mu), 0))); }
    out[k] = { months: m.slice(0, 12).map(x => rnd(x, 3)), monthsZ: m.slice(0, 12).map((x, s) => se[s] > 0 ? rnd((x - 1) / se[s], 1) : null), holiday: { m: rnd(m[12], 3), se: rnd(se[12], 3), perDay: fn ? rnd(fr / fn, 3) : null } };
  }
  return out;
}
function tableRow(ins, igAtr, FX, gate){
  const [label, sym, ig, mult, group] = ins, A = igAtr[label], cls = REGIME_CLASS(label), E = loadEvents(), row = { label, group, cls: cls || undefined, ig, mult, atr: A ? atrOut(A, mult) : null, c: {} }, diag = { label, c: {} }, pools = {};
  let lamBack = null;
  for (const ch of CHARTS){ const P = poolOf(label, ch, igAtr, lamBack); if (+ch === 30 && P.lam !== 1 && !P.lamFrom) lamBack = { lam: P.lam, ch: 30 };
    const S = P.parts[0].S, sw = isSwing(ch), hrs = sw ? () => true : inDay, all = P.n ? cellStats(P, hrs, false, true) : null; if (!all){ row.c[ch] = null; continue; }
    pools[ch] = P;
    let tw = 0, tl = 0; { const q99 = all.q[QI.p99]; if (q99 > 0) for (let k = 0; k < P.n; k++) if (P.part[k] === 0 && hrs(P.b[k]) && P.r[k] > q99){ tw += P.w[k]; tl += P.w[k] * Math.log(P.r[k] / q99); } }   // the tail past the 99th percentile (table: tail)
    const hr = sw ? [] : DAY_HOURS.map(h => cellStats(P, x => x === h, true)), pick = f => hr.map(c => c ? f(c) : null), mine = i => hrs(S.b[i]) && P.parts[0].c[S.b[i]] > 0;
    let rk = -1; for (let i = 0; i < S.n; i++) if (mine(i) && (rk < 0 || S.r[i] > S.r[rk])) rk = i;
    const dl = []; for (const [d, m] of S.cells) if (m & (sw ? 0xffffff : DAYMASK)) dl.push(d); dl.sort((a, b) => a - b);
    const lean = P.parts.slice(1).map(p => p.S.label), out = {}; if (!sw) for (const [id, a, z] of OUT_CELLS) out[id] = cellStats(P, h => h >= a && h < z);
    // A day type's multipliers of a cell, one per figure (mean, median, best, top tenth: FIG): the row's own shrunk
    // value where the class's estimate on this chart is significant, else the class's on this chart, drawn toward the
    // other charts' as far as they agree (gateDayFx chRaw).
    const fxI = !sw && cls && FX[ch].ins[label], fxR = !sw && cls && FX[ch].raw[label], fxK = !sw && cls && FX[ch].cls[cls];
    const fxOf = c => !gate.on[cls][c] ? null : Array.from({ length: FIG }, (x, f) => rnd(fxK && fxK.pass[c] && fxR && isFinite(fxR[f][c]) ? fxR[f][c] : isFinite(gate.chRaw[cls][ch][f][c]) ? gate.chRaw[cls][ch][f][c] : isFinite(gate.poolRaw[cls][f][c]) ? gate.poolRaw[cls][f][c] : gate.pool[cls][c], 3));
    const fx = fxI ? E.types.map((t, g) => FX_CELLS.map((x, s) => fxOf(g * NC + s))) : null;
    row.c[ch] = { n: all.n, days: dl.length, from: isoDay(dl[0]), to: isoDay(dl[dl.length - 1]), lean: lean.length ? lean : undefined, hm: S.hm ? (sw ? rnd(S.hm[0], 4) : S.hm.map(x => rnd(x, 4))) : null, all, ses: sw ? null : SESSIONS.map(([a, z]) => cellStats(P, h => h >= a && h < z)), out: sw ? null : out,
      hr: sw ? null : { days: DAY_HOURS.map(h => S.N[h]), own: P.parts.length > 1 ? DAY_HOURS.map(h => rnd(P.parts[0].c[h], 2)) : undefined, perDay: pick(c => c.perDay), mean: pick(c => c.mean), p50: pick(c => c.q[QI.med]), p75: pick(c => c.q[QI.best]), p90: pick(c => c.q[QI.top10]) },
      fx: fx && fx.some(r => r.some(x => x != null)) ? fx : null,
      seg: Object.assign(segStats(P, hrs), { ok: dl.length >= SEG_MIN_DAYS }), rec: rk >= 0 ? { r: rnd(S.r[rk], 3), pts: +(S.price[rk] * mult).toPrecision(5), date: isoDay(Math.floor((S.tO[rk] + R.ukOff(S.tO[rk])) / R.DAYMIN)), dir: S.dir[rk] } : null };
    const yrs = {}; for (let i = 0; i < S.n; i++){ if (!mine(i)) continue; const y = R.civilFromDays(S.day[i]).y; (yrs[y] = yrs[y] || []).push(S.r[i]); }
    diag.c[ch] = { srcs: S.srcs, lam: P.lam !== 1 ? rnd(P.lam, 4) : undefined, lamFrom: P.lamFrom, tail: [tw, tl], years: Object.fromEntries(Object.entries(yrs).map(([y, v]) => { v.sort((a, b) => a - b); return [y, { n: v.length, med: rnd(q(v, 0.5), 4), p75: rnd(q(v, 0.75), 4), mean: rnd(v.reduce((a, x) => a + Math.min(x, 5), 0) / v.length, 4) }]; })) };
  }
  for (const cs of [DAY_CHARTS, SWING_CHARTS]){ const list = cs.filter(ch => CHARTS.includes(ch)); segGate(row, 'mo', 12, list); segGate(row, 'dir', 2, list); }
  for (const ch of DAY_CHARTS) if (row.c[ch]) shrinkRow(row, ch, pools[ch], igAtr);         // on the swing charts wheat stands on its own IG bars, marked thin by its days
  return { row, diag };
}
const atrOut = (A, mult) => ({ v: +(A.atr * mult).toPrecision(5), v5: A.atr5 > 0 ? +(A.atr5 * mult).toPrecision(5) : null, asOf: A.asOf, lo: A.lo ? +(A.lo * mult).toPrecision(4) : null, med: A.med ? +(A.med * mult).toPrecision(4) : null, hi: A.hi ? +(A.hi * mult).toPrecision(4) : null, dc: A.dc > 0 ? +(A.dc * mult).toPrecision(5) : null, dcOpen: A.dcOpen || null });
// The IG ATR of every instrument as of the last completed trading day in data/tv's hourly files.
function igAtrNow(prev){
  const cur = {}; for (const [label, sym, ig, mult] of INSTRUMENTS){ const f60 = tvFile(ig, '60'); if (!fs.existsSync(f60)) continue;
    cur[label] = atrInfo(R.atrByDay(R.readTv(f60), 60), ig, mult);
    if (prev && prev[label]){ if (prev[label].atrVsHist) cur[label].atrVsHist = prev[label].atrVsHist; if (prev[label].atrRatio5to95) cur[label].atrRatio5to95 = prev[label].atrRatio5to95; if (prev[label].igVsYahoo) cur[label].igVsYahoo = prev[label].igVsYahoo; } }
  return cur;
}
const RANGES_JS = path.join(R.ROOT, 'ranges.js'), TABLE_JSON = path.join(flags.out && flags.out !== true ? String(flags.out) : path.join(R.ROOT, 'data'), 'range_table.json'), LIT = /^const RANGE_DATA = .*;$/m;
// What a page reads: the table without the figures only the record needs (data/range_table.json keeps them
// all) - the class estimates behind the day types, the regime's tests, the halves of the month and direction
// readings, and the bar-level table's shares past 1.1 to 3 times the run (the page reads k50 and k75, made from them).
function slim(D){
  const S = JSON.parse(JSON.stringify(D)); delete S.diag;
  for (const k of Object.keys(S.dayfx.cls)) delete S.dayfx.cls[k].c;
  for (const k of Object.keys(S.regime)){ const r = S.regime[k]; S.regime[k] = { x: r.x, f: r.f, on: r.on }; }
  for (const ch of Object.keys(S.ext)) if (S.ext[ch]){ for (const [, key] of EXT_X) delete S.ext[ch][key]; delete S.ext[ch].skill; }
  for (const row of S.rows) for (const ch of Object.keys(row.c)){ const c = row.c[ch]; if (!c) continue; delete c.seg.mo.h; delete c.seg.mo.f; delete c.seg.dir.h; }
  return S;
}
function writeLiteral(D0){
  if (flags.out) return;                                                       // a trial table: ranges.js is left alone
  const D = slim(D0);
  if (!fs.existsSync(RANGES_JS)) throw new Error('ranges.js is missing: it carries the RANGE_DATA literal on one line');
  const src = fs.readFileSync(RANGES_JS, 'utf8').replace(/\r\n/g, '\n'); if (!LIT.test(src)) throw new Error('ranges.js: no line matching ^const RANGE_DATA = ...;$');
  fs.writeFileSync(RANGES_JS, src.replace(LIT, () => 'const RANGE_DATA = ' + JSON.stringify(D) + ';'));
}
const pts = (x, row) => { const v = x * row.atr.v; return v >= 100 ? v.toFixed(0) : v.toFixed(1); };
function table(){
  const igAtr = JSON.parse(fs.readFileSync(path.join(OUT, 'ig_atr.json'), 'utf8')), rows = [], diag = [], E = loadEvents(), G = E.types.length;
  const FX = Object.fromEntries(DAY_CHARTS.map(ch => [ch, dayFx(ch, igAtr)])), gate = gateDayFx(FX), on = gate.on, regime = regimeFit(igAtr), cal = Object.fromEntries(DAY_CHARTS.map(ch => [ch, calendarNotes(ch, igAtr)]));
  for (const ins of INSTRUMENTS){ const t = tableRow(ins, igAtr, FX, gate); rows.push(t.row); diag.push(t.diag); }
  const asOf = rows.map(r => r.atr && r.atr.asOf).filter(Boolean).sort().pop(), built = new Date().toISOString().slice(0, 10), today = R.daysFromCivil(+built.slice(0, 4), +built.slice(5, 7), +built.slice(8, 10));
  const grid = (K, f, dp) => E.types.map((t, g) => FX_CELLS.map((x, s) => rnd(K[f][g * NC + s], dp))), rg = a => E.types.map((t, g) => FX_CELLS.map((x, s) => rnd(a[g * NC + s], 3)));
  const dayfx = { types: E.types, keys: E.keys, cells: FX_CELLS.map(c => c[2]), src: E.src, cls: Object.fromEntries(Object.keys(on).map(k => [k, { on: E.types.map((t, g) => FX_CELLS.map((x, s) => on[k][g * NC + s])), pool: E.types.map((t, g) => FX_CELLS.map((x, s) => { const c = g * NC + s; return on[k][c] ? Array.from({ length: FIG }, (y, f) => rnd(isFinite(gate.poolRaw[k][f][c]) ? gate.poolRaw[k][f][c] : gate.pool[k][c], 3)) : null; })),
    c: Object.fromEntries(DAY_CHARTS.filter(ch => FX[ch].cls[k]).map(ch => { const K = FX[ch].cls[k]; return [ch, { ins: K.ins, split: K.split, sig: E.types.map((t, g) => FX_CELLS.map((x, s) => K.pass[g * NC + s])), m: grid(K, 'm', 3), z: grid(K, 'z', 1), h0: grid(K, 'h0', 3), h1: grid(K, 'h1', 3), tau: grid(K, 'tau', 3), k: grid(K, 'k', 0), n: grid(K, 'n', 0), raw: K.raw.map(rg), rawSe: K.rawSe.map(rg) }]; })) }])) };
  const events = { src: E.src }; for (const key of E.keys) if (E.dates[key]) events[key] = E.dates[key].filter(d => d >= today - 7).map(isoDay);
  if (E.est && E.est.length) events.est = E.est.filter(d => d >= today - 7).map(isoDay);                                  // minutes dates filled in by the three-week rule
  // The tail past a cell's 99th percentile: Hill's index over the rows' own trends beyond it, pooled. The records grow
  // in proportion to the run, as a Pareto tail's do; the exponential tail before it read them 4-20% short (12 Dec 2026).
  const tail = Object.fromEntries(CHARTS.map(ch => { let w = 0, l = 0; for (const d of diag) if (d.c[ch] && d.c[ch].tail){ w += d.c[ch].tail[0]; l += d.c[ch].tail[1]; } return [ch, l > 0 ? rnd(w / l, 3) : null]; }));
  for (const d of diag) for (const ch of CHARTS) if (d.c[ch] && d.c[ch].tail){ const [w, l] = d.c[ch].tail; d.c[ch].tail = l > 0 ? rnd(w / l, 3) : null; }
  const D = { built, atrAsOf: asOf, best: 0.75, tail,
    def: { ma: 'sma20', th: TH, charts: CHARTS, dayCharts: DAY_CHARTS, swingCharts: SWING_CHARTS.filter(ch => CHARTS.includes(ch)), swingFit: FIT.swing20 ? { share: FIT.swing20.share, from: FIT.swing20.from, to: FIT.swing20.to } : null, seMax: SE_MAX, extBars: EXT_BARS, on: R.ON, off: R.OFF, look: R.LOOK, holeMin: R.HOLE_MIN, bridgeMax: BRIDGE_MAX, nightMax: NIGHT_MAX, settle: SETTLE, runon: RUNON, day: [DAY0, DAY1], nFull: N_FULL, nPrior: N_PRIOR, giveMin: GIVE_MIN, minTrends: MIN_TRENDS, winsor: WINSOR, wd: { min: WD_MIN, z: WD_Z, half: WD_HALF }, shrink: SHRINK, regimeDays: REGIME_DAYS },
    grid: GRID, qi: QI, sessions: SESSIONS, out: OUT_CELLS, hours: DAY_HOURS, dayfx, events, regime, cal, ext: Object.fromEntries(CHARTS.map(ch => [ch, extTable(ch)])), rows };
  if (!flags.dry){ fs.mkdirSync(path.dirname(TABLE_JSON), { recursive: true }); fs.writeFileSync(TABLE_JSON, JSON.stringify(Object.assign({}, D, { diag }), null, 1)); writeLiteral(D); }
  for (const ch of CHARTS){ console.log(`\n===== ${ch}-minute chart: trends (own days) | a day | average, median, best (top 25%), top 10% in ATR -> points today | sessions: average/best in points | night, early, late`);
    for (const row of rows){ const c = row.c[ch]; if (!c){ console.log(`${row.label.padEnd(13)} no data`); continue; } const a = c.all, flag = [];
      if (c.shrunk) flag.push(`shrunk: ${Math.round(100 * c.shrunk.own)}% its own (average was ${c.shrunk.was.mean}, best ${c.shrunk.was.best})`);
      const mo = c.seg.mo.on.map((x, i) => x ? `${'JFMAMJJASOND'[i]}${i + 1} x${c.seg.mo.m[i]}` : null).filter(Boolean); if (mo.length) flag.push('months ' + mo.join(' ')); if (c.seg.dir.on[0] || c.seg.dir.on[1]) flag.push(`rising x${c.seg.dir.m[0]} falling x${c.seg.dir.m[1]}`);
      console.log(`${row.label.padEnd(13)} ${String(a.n).padStart(6)}${a.lent ? '+' + a.lent : ''} (${String(c.days).padStart(4)} d) | ${a.perDay.toFixed(2)} | ${a.mean.toFixed(3)} ${a.q[QI.med].toFixed(3)} ${a.q[QI.best].toFixed(3)} ${a.q[QI.top10].toFixed(3)} -> ${pts(a.mean, row)} ${pts(a.q[QI.med], row)} ${pts(a.q[QI.best], row)} ${pts(a.q[QI.top10], row)} (se ${(100 * a.se[0]).toFixed(1)}/${(100 * a.se[2]).toFixed(1)}%) | ` +
        (c.ses || []).map(s => s ? `${pts(s.mean, row)}/${pts(s.q[QI.best], row)}` : '-').join(' ') + ' | ' + OUT_CELLS.map(o => c.out && c.out[o[0]] ? `${pts(c.out[o[0]].mean, row)}/${pts(c.out[o[0]].q[QI.best], row)} (${c.out[o[0]].days}d)` : '-').join(' ') + (flag.length ? ' | ' + flag.join(', ') : '')); } }
  console.log(`\nDay types (${E.src}): ${E.types.join(', ')}. Cells applied, class value on the 15- / 5- / 2-minute chart (? = not significant on that chart: the pooled value is applied there) (z; spread between instruments tau; halves) | pooled | the figures' own multipliers, pooled: mean/median/best/top tenth`);
  for (const k of Object.keys(on)){ console.log(`  ${k}`);
    for (let g = 0; g < G; g++) for (let s = 0; s < NC; s++){ const c = g * NC + s; const any = DAY_CHARTS.some(ch => FX[ch].cls[k] && FX[ch].cls[k].pass[c]); if (!on[k][c] && !any) continue;
      const cell = ch => { const K = FX[ch].cls[k]; return K && isFinite(K.m[c]) ? `${K.m[c].toFixed(3)}${K.pass[c] ? '' : '?'} (z ${K.z[c].toFixed(1)}, tau ${K.tau[c].toFixed(3)}, ${K.h0[c].toFixed(2)}/${K.h1[c].toFixed(2)}, k ${K.k[c]}, n ${K.n[c]})` : '-'; };
      console.log(`    ${on[k][c] ? 'ON ' : 'off'} ${E.types[g].padEnd(11)} ${FX_CELLS[s][2].padEnd(13)} ${DAY_CHARTS.map(cell).join(' | ')} | pooled ${gate.pool[k][c].toFixed(3)} | figures ${gate.poolRaw[k].map(a => isFinite(a[c]) ? a[c].toFixed(3) : '-').join('/')}`); } }
  console.log(`\nThe regime: size against the ATR's ${REGIME_DAYS}-day change, the three charts together (ATR ratio: multiplier, raw in brackets)`);
  for (const [k, r] of Object.entries(regime)){ console.log(`  ${k.padEnd(7)} ${r.x.map((x, i) => `${Math.exp(x).toFixed(3)}: ${r.f[i].toFixed(3)} [${r.raw[i].toFixed(3)}]`).join('  ')} | ${r.ins} instruments, split ${r.split} | ${r.on ? 'applied' : 'not applied'}`);
    for (const [ch, t] of Object.entries(r.tests)) console.log(`     ${ch}-minute (${t.n} trends): held out gain ${t.gain.map(g => (100 * g).toFixed(2) + '%').join(' / ')}, slope ${t.slope.join(' / ')} ${t.ok ? 'ok' : 'FAILS'} | its own bins ${t.f.join(' ')}`); }
  for (const ch of DAY_CHARTS){ console.log(`\n${ch}-minute, the calendar by class: months (z), then the Christmas fortnight`);
    for (const [k, c] of Object.entries(cal[ch])) console.log(`  ${k.padEnd(7)} ${c.months.map((m, i) => `${m.toFixed(2)}(${c.monthsZ[i]})`).join(' ')} | 22 Dec - 2 Jan x${c.holiday.m} (se ${c.holiday.se}), trends a day x${c.holiday.perDay}`); }
  for (const ch of CHARTS){ const e = D.ext[ch]; if (!e) continue; console.log(`\n${ch}-minute, bars of a trend in progress from ${e.from} (${e.instruments} instruments, ${e.trends} trends, ${e.bars} bars; the high already in on ${Math.round(100 * e.base)}% of them, ${e.baseOld == null ? '-' : Math.round(100 * e.baseOld)}% before ${e.from})`);
    console.log('  held-out Brier skill, high in | price past the wick within the hour: ' + Object.entries(e.skill).map(([k, v]) => `${k} ${v.done} | ${v.p60}`).join('; ') + ` -> run axis ${e.run.length ? 'kept' : 'not kept'}, session axis ${e.ses.length > 1 ? 'kept' : 'not kept'}`);
    if (e.run.length){ const RA = e.run.length; console.log('  P(the high is in) % by run so far (x the hour\'s median range, from ' + e.run.join(', ') + '), no give-back yet, slope at the level; columns bars since the wick: ' + e.run.map((r0, r) => e.since.map((x, j) => e.done[0][r][0][j][1] == null ? '-' : Math.round(100 * e.done[0][r][0][j][1])).join(' ')).join(' | ')); }
    console.log(`  P(the high is in) %, all sessions; rows: give-back from ${e.gb.join(', ')}; columns: bars since the wick ${e.since.join(', ')}+ | slope at the level, then fading | then P(price past the wick within the hour)`);
    const RA = e.run.length; e.gb.forEach((g0, g) => console.log(`  give-back ${g0.toFixed(2)}+ | ` + [1, 0].map(st => e.since.map((x, j) => e.done[0][RA][g][j][st] == null ? '  -' : String(Math.round(100 * e.done[0][RA][g][j][st])).padStart(3)).join(' ')).join('  |  ') + '   ||   ' + [1, 0].map(st => e.since.map((x, j) => e.p60[0][RA][g][j][st] == null ? '  -' : String(Math.round(100 * e.p60[0][RA][g][j][st])).padStart(3)).join(' ')).join('  |  ')));
    console.log('  the final range over the run so far, median / 75th percentile (k50 / k75), all sessions and runs, slope at the level; rows give-back, columns bars since the wick:');
    e.gb.forEach((g0, g) => console.log(`  give-back ${g0.toFixed(2)}+ | ` + e.since.map((x, j) => e.k50[0][RA][g][j][1] == null ? '     -     ' : `${e.k50[0][RA][g][j][1].toFixed(2)}/${e.k75[0][RA][g][j][1].toFixed(2)}`).join('  '))); }
  console.log(`\nThe tail past a cell's 99th percentile (Hill's index, the rows' own trends pooled): ${CHARTS.map(ch => `${ch}-minute ${tail[ch]}`).join(', ')}`);
  for (const d of diag){ const l = CHARTS.filter(ch => d.c[ch] && d.c[ch].lam).map(ch => `${ch}-minute x${d.c[ch].lam}`); if (l.length) console.log(`${d.label}: what its relatives lend, scaled to its level: ${l.join(', ')}`); }
  console.log(flags.dry ? '\n(dry run: nothing written)' : `\nwrote ${TABLE_JSON}${flags.out ? '' : ' and the RANGE_DATA literal in ranges.js'} (ATR as of ${asOf})`);
  return D;
}
// Refresh the ATR alone (after `node tools/fetch_tv.js --out data/tv --res 60 --board ig`): the table's
// figures are in ATR units and do not move; the points do.
function atrOnly(){
  const f = path.join(OUT, 'ig_atr.json'), prev = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null, cur = igAtrNow(prev);
  if (prev) fs.writeFileSync(f, JSON.stringify(cur, null, 1));
  const J = JSON.parse(fs.readFileSync(TABLE_JSON, 'utf8')); let asOf = null;
  for (const row of J.rows){ const A = cur[row.label]; if (!A) continue; row.atr = atrOut(A, row.mult); if (!asOf || A.asOf > asOf) asOf = A.asOf;
    console.log(`${row.label.padEnd(13)} ATR ${row.atr.v} points as of ${A.asOf}${row.atr.v5 ? ` (${row.atr.v5} ${REGIME_DAYS} trading days earlier)` : ''}`); }
  J.atrAsOf = asOf; fs.writeFileSync(TABLE_JSON, JSON.stringify(J, null, 1)); writeLiteral(J);
  console.log(`ATR refreshed in ${TABLE_JSON}${flags.out ? '' : ' and ranges.js'} (as of ${asOf})`);
}
// ---- the swing charts' trending levels -------------------------------------------------------------------
// The board's levels hold one intensity: a pooled 45% of the 08:00-21:00 windows trending (tools/fit_th.js).
// The swing charts get the same intensity on their own bars: the level at which 45% of the bars of every weekday
// hour are trending, |MA[t] - MA[t-1]| >= TH x ATR (L = 1: a bar of these charts is longer than the board's
// fifteen minutes), pooled over the twenty histdata instruments on the board's sample (26 Jan - 9 Oct 2026, the
// board's 15-minute bar files, real bars only, the generator's ATR). A bar fewer than SETTLE bars after a hole
// the owner's chart does not have is left out, as the study leaves it out (France 40's nights). --check fits the 15-minute chart the same way over
// 08:00-21:00, which should land near the board's own level. Written to data/th_fit.json under swing20
// (fit_th.js rewrites sma20 whole, so the swing fit keeps a key of its own; the board never reads it).
function thSwing(){
  const share = +(flags.share || 0.45), from = String(flags.from || '2026-01-26'), to = String(flags.to || '2026-10-09');
  const dOf = s => R.daysFromCivil(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10)), d0 = dOf(from), d1 = dOf(to), chs = SWING_CHARTS.concat(flags.check ? [15] : []), pool = {}, per = {};
  for (const ch of chs) pool[ch] = [];
  let ins = 0;
  for (const [label, sym, ig] of INSTRUMENTS){ if (!sym) continue; const f = path.join(R.ROOT, 'data', sym + '_m15.json'); if (!fs.existsSync(f)){ console.log(label + ': no ' + f); continue; } ins++; const band = igBandOf(ig);
    const rows = JSON.parse(fs.readFileSync(f, 'utf8')).filter(r => r[5] === 1).map(r => [Math.round(r[0] / 60000), r[1], r[2], r[3], r[4]]); per[label] = {};
    for (const ch of chs){ const B = R.barsFromRows(rows, ch).bars, n = B.n, ma = R.sma(B.c, n), bridge = isSwing(ch) ? bridgeOf(B, ch, false, band, true) : null, v = []; let start = 0;
      for (let i = 1; i < n; i++){ if (B.t[i] - B.t[i - 1] - ch >= R.HOLE_MIN && !(bridge && bridge(i))) start = i; if (i - start < (isSwing(ch) ? SETTLE[ch] : R.MA_LEN)) continue;   // the study's settling rule on the swing charts: a feed that sleeps at night drops out
        const a = B.atr[i], d = B.ukDay[i], wd = R.weekdayOf(d); if (!(a > 0) || d < d0 || d > d1 || wd < 1 || wd > 5 || (!isSwing(ch) && !inDay(Math.floor(B.ukMin[i] / 60)))) continue;
        v.push(Math.abs(ma[i] - ma[i - 1]) / a); }
      for (const x of v) pool[ch].push(x); per[label][ch] = v; } }
  const out = {};
  for (const ch of chs){ const s = Float64Array.from(pool[ch]).sort(); out[ch] = +q(s, 1 - share).toPrecision(3);
    const sh = Object.entries(per).map(([l, v]) => [l, v[ch].length ? v[ch].filter(x => x >= out[ch]).length / v[ch].length : NaN, v[ch].length]).filter(x => x[2] > 0).sort((a, b) => a[1] - b[1]);
    console.log(ch + '-minute: TH ' + out[ch] + ' of the daily ATR (' + s.length + ' bars, ' + sh.length + ' instruments); per-instrument shares at it: ' + sh.map(([l, x, k]) => l + ' ' + x.toFixed(2) + ' (' + k + ')').join(', ')); }
  if (flags.check) console.log('check: the 15-minute chart fitted this way lands on ' + out[15] + ' against the board\'s ' + FIT.sma20.th[15]);
  if (flags.dry) return;
  const J = JSON.parse(fs.readFileSync(path.join(R.ROOT, 'data', 'th_fit.json'), 'utf8'));
  J.swing20 = { th: Object.fromEntries(SWING_CHARTS.map(ch => [ch, out[ch]])), share, from, to, hours: 'every weekday hour', L: 1, ma: 'sma', maLen: 20, instruments: ins, fitted: new Date().toISOString().slice(0, 10) };
  fs.writeFileSync(path.join(R.ROOT, 'data', 'th_fit.json'), JSON.stringify(J, null, 1) + '\n');
  console.log('wrote data/th_fit.json (swing20)');
}
if (cmd === 'thswing') thSwing();
if (cmd === 'table') table();
if (cmd === 'atr') atrOnly();

if (cmd === 'pass1'){
  const want = flags.sym ? String(flags.sym).split(',') : INSTRUMENTS.filter(x => x[1]).map(x => x[1]);
  const jobs = +(flags.jobs || 1);
  if (jobs > 1 && want.length > 1){
    let next = 0, running = 0, failed = 0; const t0 = Date.now();
    const pump = () => { while (running < jobs && next < want.length){ const s = want[next++]; running++;
      const p = cp.spawn(process.execPath, ['--max-old-space-size=6000', __filename, 'pass1', '--sym', s].concat(flags.noaudit ? ['--noaudit'] : []), { stdio: ['ignore', 'pipe', 'pipe'] }); let out = '';
      p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
      p.on('close', code => { running--; if (code) failed++; process.stdout.write(out + (code ? `FAILED ${s} (exit ${code})\n` : '')); if (next < want.length) pump(); else if (!running) console.log(`pass1 done: ${want.length} instruments, ${failed} failed, ${((Date.now() - t0) / 1000).toFixed(0)} s`); }); } };
    pump();
  } else for (const s of want){ const ins = INSTRUMENTS.find(x => x[1] === s); if (!ins){ console.error('unknown histdata symbol ' + s); continue; } pass1Hist(ins[0], s); }
}

module.exports = { INSTRUMENTS, CHARTS, DAY_CHARTS, SWING_CHARTS, isSwing, bridgeOf, SE_MAX, EXT_BARS, FIT, TH, OUT, TV, HOURS, DAY0, DAY1, inDay, DAY_HOURS, DAYMASK, MIN_DENS, SETTLE, RUNON, SESSIONS, OUT_CELLS, FX_CELLS, GRID, QI, SIBLINGS, SHRINK, N_FULL, N_PRIOR, GIVE_MIN, MIN_DAYS, MIN_TRENDS, WINSOR, WD_MIN, WD_Z, WD_HALF,
  EXT_RUN, EXT_GB, EXT_SINCE, EXT_KEYS, EXT_NSES, EXT_SLICES, EXT_FROM, EXT_SIZE, EXT_MIN, EXT_VIEWS, REGIME_DAYS, REGIME_CLASS, REG_Q, GROUPS, keyOf, isoDay, tvFile, igBandOf, atrFromIgDaily, histBars, holidayDay, easterOf, harvest, select, wstats, q, clockCheck,
  ownSample, poolOf, wquant, wmean, cellStats, segStats, segGate, shrinkRow, regimeOf, regimeFit, calendarNotes, loadEvents, hourStd, classSamples, dayFx, gateDayFx, pava, lookup, jackknife, seOf, extIdx, extLoad, extSkill, extTable, atrInfo, igCandleAtr, rawFx, combineDL, FIG, tableRow, table };
