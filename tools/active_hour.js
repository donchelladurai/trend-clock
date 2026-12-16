#!/usr/bin/env node
// The most active hour (CLAUDE.md §14): the one hour of the cash session in which each index trends most, for each FX
// pair and for Spot Gold the one hour of the twenty-four, and for Chicago Wheat the one hour of its trading day.
//
//   node tools/active_hour.js [--jobs 5] [--dry] [--out dir]       data/hour_table.json and the ACTIVE literal in index.html
//   node tools/active_hour.js --sym "EUR/USD,FTSE 100" --dry       some rows only (with --dry or --out, or the table would lose the rest)
//   node tools/active_hour.js print [--out dir]                    the figures CLAUDE.md §14 cites, from data/hour_table.json
//
// The question (owner, 15 Dec 2026): "For every index, find the most active 1 hour window statistically in terms of a
// trend, within the respective cash session. For every FX pair, use 24 hours." Gold and wheat were added at the owner's
// request that evening (built on 16 Dec): gold round the clock, as a pair is, and wheat over the hours IG deals it, which
// are CBOT's.
//
// Definitions
//   trend      the board's: the 20SMA's move over fifteen minutes of clock time reaches TH x the daily ATR, and the trend
//              runs while that move keeps its sign and stays at half the level or more (tools/range_lib.js detect(), the
//              episodes of §13; TH from data/th_fit.json, sma20), on the owner's three day charts: 15-, 5- and 2-minute.
//   activity   how much ground the trends cover once the 20SMA has confirmed them: for every trend, each further wick
//              past the furthest so far, from the bar after the confirming one to the trend's last high or low, in daily
//              ATRs, credited to the quarter-hour the bar opened in. The ground a trend covered before the 20SMA
//              confirmed it is left out: it is the move nobody reading the average could have been told about. The share
//              of bars on which the 20SMA is trending is printed beside it and does not choose the hour, because it lags:
//              the average looks back twenty bars, 40 minutes on the 2-minute chart and five hours on the 15-minute, so
//              its share peaks within half an hour of the activity on the first (on most rows) and half an hour to four
//              hours after it on the last.
//   hour       sixty minutes, starting at every quarter-hour: 31 in the European cash session (08:00-16:30 UK), 23 in the
//              US one (09:30-16:00 New York), 96 round the clock for a pair and for gold (an hour from 23:15 on runs into
//              the next day), 64 in wheat's day: 01:00-13:45 and 14:30-19:20 UK as IG deals it, CBOT's 19:00-07:45 and
//              08:30-13:20 Chicago, with the quarter-hour of five minutes at the close left out and no hour across the
//              pause. Gold and wheat are read on New York's clock five hours on (ny5: London's but in the weeks the clocks
//              are out of step; clockOf() below). Every hour competes; none is excluded.
//   index      an hour's mean activity over an hour's worth of the whole session's (four times its mean quarter-hour), on
//              each chart, then the three charts' mean: "x1.7 an average hour". The most active hour is the one with the
//              highest index; the runner-up is the highest that does not overlap it.
//   day        Monday to Friday, without the market holidays (range_study.js holidayDay: 24-28 and 31 Dec, 1-2 Jan, Good
//              Friday, Easter Monday, 1 May, the US holidays), and for an index, gold and wheat the days its exchange was
//              shut or closed early (closedDay below). An hour counts on a day where nine tenths of its bars can be read,
//              and a day on a chart where three quarters of its hours can, so that the hours are compared on the same days.
//              An index's day counts only where the feed ran through the five hours before the open: a feed that wakes an hour before
//              London cannot show the trends of the first hours (with the nights cut out of FTSE 100's own feed the 08:00
//              hour reads x0.3 and 14:30 wins). Five hours is the least: a feed that wakes after midnight still loses
//              93-95% of the 15-minute chart's 08:00 hour after five hours of running, half after six and 13-17% after
//              eight, so a feed that sleeps past midnight must be lent its nights, not let in by this rule.
//   usual      the hour of an ordinary day: the days of a US payrolls release or a Fed decision are left out of it on every
//              row, and the days of any other scheduled release the table reads (releases() below) on the rows whose hour
//              it moves; each is measured on its own (events() below), so that a page can say which day it is speaking
//              of. Taken out of every row as well, the days of kinds that move neither would have taken the level tag
//              from USD/JPY (US CPI's) and from EUR/CHF (the Bank of England's); no hour moved.
//              New York's market holidays and Christmas Eve are no ordinary day
//              either, yet the pairs trade through them: too few and too quiet to be read pair by pair, they are read on
//              all the pairs together (poolOf() below), the holidays on which London is shut as well apart. Gold trades
//              them too, closing early, and is read on its own hour (rowOf()): it does not survive New York's holidays.
//   certainty  2,000 resamples of four-week blocks: the 95% interval of the lead over the runner-up, and the share of the
//              resamples each start won. They treat every year as alike, and on some pairs the years are not, so the lead is
//              taken year by year as well: in how many years the hour was ahead, and the 95% t interval of the yearly leads
//              (on their logarithms), a year counting from 60 ordinary days on the 15-minute chart. The two hours are
//              called level where either interval reaches 1.
//
// Bars: histdata's 1-minute history through the range study's audit (range_study.js histBars), from 2019, when its
// European indices began to run at night; Dukascopy's for Wall Street, from March 2020; and IG's own bars from
// TradingView (data/tv, tools/fetch_tv.js) wherever they reach, in place of the history; Dukascopy's minutes where the
// history fails (histOpt() below). histdata's France 40 has nights in full only from December 2018 to mid-February 2019
// (about thirty) and a fifth of their minutes to May 2019, so its nights are lent: FTSE 100's overnight bars, scaled to
// meet France 40's close and open (lend() below). Tested where the truth is known: Germany 40's nights cut out and lent
// from FTSE 100's over 1,069 days give every hour within 5% on every chart, and the same best hour and runner-up; FTSE
// 100's lent from Germany 40's, within 7%. On IG's own France 40, 47 days of September to November 2026, FTSE 100's
// nights put the 15-minute chart's 08:00 hour 24% low: if the loan leans, it leans against the hour the study names.
// Gold's history is histdata's, its 2023 hours filled from Dukascopy's like the pairs'. Wheat's is Dukascopy's CBOT wheat
// (WHEAT.CMD/USX, tools/fetch_duka_m1.js), from November 2018 to 5 July 2024, when Dukascopy stopped quoting it, its corn
// with it; IG's own wheat bars from TradingView stop at 17:20 UTC every day, the session TradingView declares for the
// symbol, an hour before IG's close in summer and two in winter, and are left out. IG's daily candles give the ATR: they
// ran to the close until September 2024 and stop at 17:20 UTC as well from October 2024 (a day's open lies a median of
// 1-5 cents a month from the previous close, where it had lain 0.1-0.2), after wheat's history ends. The breaks IG's
// chart has too, where ProRealTime's average runs on: wheat's nightly close, weekends and the exchange's holidays are
// bridged, not holes (bridgeFor() below); spot gold's daily pause, 17:00-18:00 New York, does not count against the
// history's density (pauseFor() below).
// Sources and traps: CLAUDE.md §13.2.
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const R = require('./range_lib.js'), S = require('./range_study.js'), RG = require('../ranges.js').Ranges;
const CHARTS = [15, 5, 2], STEP = 15, LEN = 4, FROM = '2019-01-01', EV_FROM = '2013-03-01';   // from March 2013 the Fed's statement is always out at 14:00 New York
const NEED = { 15: 4, 5: 11, 2: 27 }, NEEDQ = { 15: 1, 5: 3, 2: 7 };                            // readable bars of the 4 / 12 / 30 an hour holds, and of a quarter-hour's 1 / 3 / 7 or 8
const NIGHT = 300, FULL = 0.75, MIN_DAYS = 250, LEND = { 'France 40': 'FTSE 100' }, BLOCK = 28, SEED = 20261215, EV_DRAWS = 20000;
const US = ['Wall Street', 'US Tech 100', 'US 500'], EU = ['FTSE 100', 'Germany 40', 'France 40'], GOLD = 'Spot Gold', WHEAT = 'Chicago Wheat';
const LABELS = S.INSTRUMENTS.map(x => x[0]).filter(l => US.includes(l) || EU.includes(l) || l === GOLD || l === WHEAT || /^FX/.test(S.INSTRUMENTS.find(x => x[0] === l)[4]));
const args = process.argv.slice(2), flags = {}; for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) flags[args[i].slice(2)] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
const BOOT = +(flags.boot || 2000);
// The classes: Europe and US (an index's cash session), FX and Gold (round the clock), Wheat (its trading day). Their
// clocks: New York's for the US indices; New York's five hours on (ny5) for gold and wheat, which is London's but in the
// weeks the UK and US clocks are out of step, when their day lands an hour earlier on London's: wheat trades CBOT's hours
// (Chicago's clock six hours on is the same clock), and gold's hour is New York's too (in those weeks, 124 days, it read
// 13:30 UK x3.47 and 14:30 x2.20 on London's clock). The day still ends at midnight UK in ordinary weeks, so that a Friday,
// cut at New York's 17:00, keeps three quarters of its hours; on New York's own clock it would lose seven. London's for the rest.
const clsOf = l => US.includes(l) ? 'US' : EU.includes(l) ? 'Europe' : l === GOLD ? 'Gold' : l === WHEAT ? 'Wheat' : 'FX';
const clockOf = l => { const c = clsOf(l); return c === 'US' ? 'ny' : c === 'Wheat' || c === 'Gold' ? 'ny5' : 'uk'; }, round = cls => cls === 'FX' || cls === 'Gold';
const offOf = clock => clock === 'ny' ? u => -R.usOff(u) : clock === 'ny5' ? u => 300 - R.usOff(u) : u => R.ukOff(u);   // minutes from UTC to the clock at instant u
const SESSION = { Europe: [480, 990], US: [570, 960], FX: [0, 1440], Gold: [0, 1440], Wheat: [60, 1155] };   // minutes on the instrument's clock
const HOURS = { Wheat: [[60, 825], [870, 1160]] };                                           // IG's dealing hours where they are not the session's, for the page: wheat's night and day sessions
const PAUSE = { Wheat: [825, 870] };                                                            // CBOT's pause, 07:45-08:30 Chicago: no hour that straddles it competes
// The quarter-hours a market pauses in, on its clock: gold's daily break (17:00-18:00 New York) and CBOT's pause. They are
// no part of the session's average quarter-hour, whatever a feed prints in them (a quote at 07:45 Chicago, the minute CBOT's
// night session closes, put wheat's 13:45 quarter into the 15-minute chart's average on 271 days, and with it the
// pause's next two quarters on 9 and 110, and the multiple 0.05 high).
const SHUT = { Gold: [1320, 1380], Wheat: PAUSE.Wheat }, shut = (cls, i) => { const z = SHUT[cls]; return !!z && i * STEP >= z[0] && i * STEP < z[1]; };
const FIXED = { Europe: 480, US: 570, FX: 900, Gold: 810, Wheat: 870 };                         // one hour for the whole class, the yardstick of the walk-forward: the cash open, 15:00 UK for every pair, 13:30 for gold (the US data), CBOT's day session for wheat
const isoDay = d => { const c = R.civilFromDays(d); return `${c.y}-${String(c.m).padStart(2, '0')}-${String(c.d).padStart(2, '0')}`; };
const dayNum = s => { const [y, m, d] = s.split('-').map(Number); return R.daysFromCivil(y, m, d); }, yearOf = d => R.civilFromDays(d).y;
const hhmm = m => { m = ((m % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const rnd = (x, k) => x == null || !isFinite(x) ? null : +x.toFixed(k), sum = a => a.reduce((x, y) => x + y, 0);
const avg = a => { let s = 0, c = 0; for (const v of a) if (v === v){ s += v; c++; } return c ? s / c : NaN; };
const med = a => { if (!a.length) return NaN; const s = Array.from(a).sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pc = (a, p) => a[Math.min(a.length - 1, Math.max(0, Math.round(p * (a.length - 1))))];
// Starts of the hours that compete, in minutes on the instrument's clock.
const starts = cls => { const [a, b] = SESSION[cls], p = PAUSE[cls], o = []; for (let s = a; round(cls) ? s < b : s + 60 <= b; s += STEP) if (!p || s + 60 <= p[0] || s >= p[1]) o.push(s); return o; };

// ---- the calendar ------------------------------------------------------------------------------------------------------
// The days an index's exchange was shut or closed early, beyond range_study.js holidayDay. London: the early May and
// August bank holidays (the spring one falls on Memorial Day), moved in 2020 and 2022, the one-off closures, the Monday
// after a New Year's Day that fell on a Saturday, and the 12:30 closes of the last Friday before a Christmas or New Year's
// Eve that falls on a weekend. Frankfurt: Whit Monday and Unity Day, trading days since 2022, and the 14:00 close of the
// year's last session. New York: the national days of mourning, and the 13:00 closes of 3 July and the day after
// Thanksgiving, which have no last three hours. Checked day by day against the official index files for 2019 to 2026.
// Gold: the day after Thanksgiving, when its bars stop at 17:45 UK (2023) or 19:45 (2024-25); it trades its full day on
// 3 July and on the days of mourning. Wheat: the day after Thanksgiving, CBOT's day session alone to 12:05 Chicago (12:00
// in 2019), the eve of Independence Day in 2019 and 2020 (3 Jul 2019 and 2 Jul 2020, to 12:00 and 12:05: Dukascopy's
// minutes stop there, and on no other weekday of its file but Christmas Eve and in the limit days of March 2022), and
// 9 Jan 2025, to 12:15 (CBOT's calendar as TradingView carries it for CBOT:ZW1!; after the end of Dukascopy's file); its
// other short days, the day after Independence Day, Christmas or New Year with the day session alone, have too few hours
// to be read.
const thanksFri = (c, w) => w === 5 && c.m === 11 && c.d >= 23 && c.d <= 29;
function closedDay(label, d){
  const c = R.civilFromDays(d), w = R.weekdayOf(d), s = isoDay(d);
  if (label === 'FTSE 100') return (w === 1 && c.m === 5 && c.d <= 7 && c.y !== 2020) || (w === 1 && c.m === 5 && c.d >= 25 && c.y !== 2022) || (w === 1 && c.m === 8 && c.d >= 25) || ['2020-05-08', '2022-06-02', '2022-06-03', '2022-09-19', '2023-05-08'].includes(s)
    || (w === 1 && c.m === 1 && c.d === 3) || (w === 5 && c.m === 12 && [22, 23, 29, 30].includes(c.d));
  if (label === 'Germany 40') return (c.y <= 2021 && (d === S.easterOf(c.y) + 50 || (c.m === 10 && c.d === 3))) || (c.m === 12 && (c.d === 30 || (w === 5 && c.d >= 28 && c.d <= 29)));
  if (US.includes(label)) return ['2018-12-05', '2025-01-09'].includes(s) || (c.m === 7 && c.d === 3 && w <= 5) || thanksFri(c, w);
  if (label === GOLD) return thanksFri(c, w);
  if (label === WHEAT) return ['2019-07-03', '2020-07-02', '2025-01-09'].includes(s) || thanksFri(c, w);
  return false;
}
const clockGap = d => { const u = d * 1440 + 900; return R.ukOff(u) + R.usOff(u) !== 300; };   // New York not five hours behind London at 15:00 UTC
const weekday = d => { const w = R.weekdayOf(d); return w >= 1 && w <= 5; }, counts = (label, d) => weekday(d) && !S.holidayDay(d) && !closedDay(label, d);
const usHol = d => weekday(d) && !!RG.usHoliday(isoDay(d));   // New York's market holidays (ranges.js), Good Friday, Christmas and New Year not among them
const eveDay = d => { const c = R.civilFromDays(d); return weekday(d) && c.m === 12 && c.d === 24; };   // Christmas Eve on a weekday
const ukShut = d => closedDay('FTSE 100', d);   // London shut on a day New York's holidays share with it: its spring bank holiday, on Memorial Day
// The release days: the US payrolls and the Fed's decisions and minutes from data/us_events.json (the range study's file),
// every other scheduled release from data/release_days.json beside it, each list's dates to come in its Ahead list. An
// item is a date, or {date, time, tz} with the release's local time and zone, so that it lands on the UK clock by its own
// zone's clock changes (Wellington, Sydney and New York change on other dates than London); KIND gives the time and zone
// of the lists that carry none. Ahead dates count once they have passed, so a rebuild needs no editing for the dates
// already published; a release that a shutdown moved must be put right by hand. A payrolls or Fed day, the unscheduled
// ones included, is no ordinary day on any row; another release's day is none on a row whose hour it moves (rowOf() reads
// such a row again without them). Each is read on its own days (events() below), from the day its time last changed (UK
// CPI from 25 Mar 2020, the RBNZ from 2019, the Bank of Canada from 2024, the ECB from 21 Jul 2022, when its decision
// moved to 13:15 UK; the Bank of England's scheduled decisions from August 2015 at 12:00, three of 2020 that came at 07:00
// with the Monetary Policy Report saying so: "time"): the payrolls and the Fed on all theirs, any other on the days neither
// came out and no other listed release came out at the same minute (retail sales with producer prices, US CPI with
// Canada's), since two releases at one minute cannot be told apart. A list whose items carry no time (the Bank of
// Japan's, whose statement has no fixed minute) is not read.
const EVENTS = process.env.RANGE_EVENTS || path.join(R.ROOT, 'data', 'us_events.json'), RELEASES = path.join(path.dirname(EVENTS), 'release_days.json');
const NYZ = 'America/New_York', LDN = 'Europe/London', BIG = ['nfp', 'fomc'], onSched = x => typeof x === 'string' || x.scheduled !== false, hm = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const KIND = { nfp: { tz: NYZ, t: 510 }, fomc: { tz: NYZ, t: 840, keep: onSched }, minutes: { tz: NYZ, t: 840 }, cpi: { tz: NYZ, t: 510 },
  ecb: { tz: LDN, t: 795, from: '2022-07-21', keep: onSched }, boe: { tz: LDN, t: 720, from: '2015-08-01', keep: x => onSched(x) && !x.time } };
// wallOf(tz, ms): the day and minute of an instant on a zone's clock; instantOf(tz, ymd, t): the instant of minute t of
// that day there.
const WALL = new Map();
function wallOf(tz, ms){
  let f = WALL.get(tz); if (!f) WALL.set(tz, f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }));
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value])); return { d: dayNum(`${p.year}-${p.month}-${p.day}`), m: +p.hour * 60 + +p.minute };
}
function instantOf(tz, ymd, t){ const want = dayNum(ymd) * 1440 + t; let ms = want * 60000; for (let i = 0; i < 3; i++){ const w = wallOf(tz, ms); ms += (want - (w.d * 1440 + w.m)) * 60000; } return ms; }
// kinds[k]: its zone and minute (tz, t), the first day read (from: the day its time last changed), at (UK day -> instant,
// the items read), read (the days it is read on), all (every day it came out, whatever the era or schedule), dates (the
// items read, as [UK day, the release's own date]); any: the payrolls and every Fed decision.
function releases(){
  const rd = f => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}, A = rd(RELEASES), B = rd(EVENTS), src = {}, kinds = {}, byDay = new Map();
  for (const k of ['nfp', 'fomc', 'minutes']) if (Array.isArray(B[k])) src[k] = [...B[k], ...(B[k + 'Ahead'] || [])];
  for (const [k, v] of Object.entries(A)) if (Array.isArray(v) && !k.endsWith('Ahead') && !src[k]) src[k] = [...v, ...(A[k + 'Ahead'] || [])];
  for (const [k, list] of Object.entries(src)){
    const items = list.map(x => typeof x === 'string' ? { date: x } : x).filter(x => x.date >= EV_FROM); let K = KIND[k];
    if (!K){ const timed = items.filter(x => x.time && x.tz).sort((x, y) => x.date < y.date ? -1 : x.date > y.date ? 1 : 0); if (!timed.length) continue;
      const z = timed[timed.length - 1]; let i = timed.length - 1; while (i > 0 && timed[i - 1].time === z.time && timed[i - 1].tz === z.tz) i--; K = { tz: z.tz, t: hm(z.time), from: timed[i].date }; }
    const o = kinds[k] = { tz: K.tz, t: K.t, from: K.from || EV_FROM, at: new Map(), all: new Set(), dates: [] };
    for (const x of items){ if (!KIND[k] && !x.time) continue;
      const ms = instantOf(x.tz || K.tz, x.date, x.time ? hm(x.time) : K.t), d = wallOf(LDN, ms).d; o.all.add(d); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push([k, ms]);
      if ((K.keep ? K.keep(x) : true) && x.date >= o.from && (KIND[k] || (hm(x.time) === K.t && x.tz === K.tz))){ o.at.set(d, ms); o.dates.push([d, x.date]); } }
  }
  const any = new Set([...(kinds.nfp ? kinds.nfp.all : []), ...(kinds.fomc ? kinds.fomc.all : [])]);
  for (const [k, o] of Object.entries(kinds)){ o.read = new Set(); for (const [d, ms] of o.at) if (BIG.includes(k) || (!any.has(d) && !byDay.get(d).some(([j, t]) => j !== k && t === ms))) o.read.add(d); }
  return { kinds, any };
}
let REL0 = null; const rel = () => REL0 || (REL0 = releases()), KINDS = Object.keys(rel().kinds);
// The release days after the table's last day, for the page in the weeks the calendar feed does not cover (index.html
// hourKeys): the UK dates of the kinds given, each the release's own date as well (the page places it by that).
function ahead(after, keys){ const a = dayNum(after); return Object.fromEntries(keys.map(k => [k, [...new Set(rel().kinds[k].dates.filter(([d]) => d > a).map(([d, ymd]) => { if (isoDay(d) !== ymd) throw new Error(`${k} ${ymd}: another day in London, which the page cannot place`); return ymd; }))].sort()])); }

// ---- the bars ----------------------------------------------------------------------------------------------------------
// T's nights from a relative: wherever T has no bar for three hours and D has, D's bars from outside the session are put
// in, multiplied by the price ratio of the two, which runs from its value at T's close to its value at T's next bar, so
// that nothing jumps.
function lend(T, D, ch, span){
  const o = { t: [], h: [], l: [], c: [], atr: [], ukDay: [], ukMin: [] }; let j = 0, lent = 0;
  const push = (t, h, l, c, a, d, m) => { o.t.push(t); o.h.push(h); o.l.push(l); o.c.push(c); o.atr.push(a); o.ukDay.push(d); o.ukMin.push(m); };
  for (let i = 0; i < T.n; i++){
    if (i && T.t[i] - T.t[i - 1] - ch >= R.HOLE_MIN){
      while (j < D.n && D.t[j] <= T.t[i - 1]) j++;
      const a = j - 1; let b = j; while (b < D.n && D.t[b] < T.t[i]) b++;
      if (a >= 0 && b < D.n && b > j && T.t[i - 1] - D.t[a] <= 60 && D.t[b] - T.t[i] <= 60){
        const r0 = Math.log(T.c[i - 1] / D.c[a]), r1 = Math.log(T.c[i] / D.c[b]);
        for (let k = j; k < b; k++){ if (D.ukMin[k] >= span[0] && D.ukMin[k] < span[1]) continue; const w = (k - j + 1) / (b - j + 1), r = Math.exp(r0 * (1 - w) + r1 * w); push(D.t[k], D.h[k] * r, D.l[k] * r, D.c[k] * r, D.ukDay[k] === T.ukDay[i - 1] ? T.atr[i - 1] : T.atr[i], D.ukDay[k], D.ukMin[k]); lent++; } } }
    push(T.t[i], T.h[i], T.l[i], T.c[i], T.atr[i], T.ukDay[i], T.ukMin[i]); }
  o.n = o.t.length; o.lent = lent; return o;
}
// What the history takes besides histdata's own minutes (range_study.js histBars' opt): Dukascopy's minutes where
// histdata fails - for the pairs and the four other indices histdata carries (FTSE 100, France 40, US Tech 100, US 500)
// the hours its 2023 files lack (20 Feb - 28 Jul 2023: histdata's own quotes are Dukascopy's, the same to the last digit
// but on 3-6 minutes an instrument, where histdata's minute stands), for Germany 40 every minute from 15 Jun 2020 to
// 3 Dec 2023, where histdata's GRXEUR carries another index - written by tools/fetch_duka_m1.js (CLAUDE.md §14.6); a weekday IG's daily file lacks a candle
// for, on a calendar that says it traded (the pairs': every weekday but 25 Dec and 1 Jan; the US indices': a sibling's
// candle), read unaudited rather than dropped; and a lone wick past IG's band clipped to IG's own candles of the day
// rather than cut back to its neighbours (9 Mar 2020's flash moves on AUD/USD, EUR/USD, EUR/AUD, EUR/NZD and EUR/CAD).
// A missing fill file is named and the history read without it.
const FILL = { 'Germany 40': { file: 'deu40_m1.json', replace: ['2020-06-15', '2023-12-04'] } }, fillFile = (label, sym) => FILL[label] ? FILL[label].file : `${sym}_duka_m1.json`;
function histOpt(label){
  const sym = S.INSTRUMENTS.find(x => x[0] === label)[1], o = { trust: true, clip: true }, f = fillFile(label, sym); if (!f) return o;
  const p = path.join(R.ROOT, 'data', f); if (!fs.existsSync(p)){ console.warn(`${label}: no data/${f}, so the history is read without Dukascopy's minutes (CLAUDE.md §14.6)`); return o; }
  const rep = FILL[label] && FILL[label].replace; o.fill = { rows: JSON.parse(fs.readFileSync(p, 'utf8')), replace: rep ? rep.map(d => dayNum(d) * R.DAYMIN) : null }; return o;
}
// IG's ATR over the history's own on the days both have (the range study's ig_atr.json), 1 where it has none.
const IG_ATR = (() => { const f = path.join(S.OUT, 'ig_atr.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}; })(), atrVsHist = l => IG_ATR[l] && IG_ATR[l].atrVsHist > 0 ? IG_ATR[l].atrVsHist : 1;
// The breaks IG's chart has too, where ProRealTime's average runs on. Wheat: CBOT's nightly close (19:20-01:00 UK), its
// weekends and the exchange's holidays are bridged, not holes (R.detect's bridge), where range_study.js bridgeOf takes
// the break for one of IG's (no day IG traded - a weekday with a candle of its own in IG's daily file - lies inside it,
// and on this native feed it is a night or touches a day IG did not trade) and it runs from a close (the last bar from
// 18:00 on wheat's clock, the early closes at 12:05 Chicago among them) to an open (a first bar by 02:44, or by 15:29
// where the day session opens the day): an outage of Dukascopy's feed stays a hole. Until March 2022 Dukascopy opened
// wheat at 01:00 UTC whatever the season (the last such night 16 Mar 2022; none from 17 to 28 Mar, then 19:00 Chicago):
// while New York keeps summer time that is 02:00 on wheat's clock, an hour after CBOT, and those nights lack the first
// hour, which the starts that need it read on the other days (cbotRows below takes the hour's move out of the reopen).
// Unbridged, the nightly close would restart the average every morning, and the 15-minute chart could read nothing
// before 06:00 (in the build before the window took 02:00 in, it read no year to 2021). Gold: the daily pause, 17:00-18:00 New York,
// is under three hours and no hole, but counted in the history's density as an hour of bars missing it would leave the
// next five hours unread on the 15-minute chart; its minutes are taken out of the window (pauseFor).
const ny5Min = u => ((u + 300 - R.usOff(u)) % 1440 + 1440) % 1440, nyMin = u => ((u - R.usOff(u)) % 1440 + 1440) % 1440;
const BAND = new Map(), bandOf = ig => { if (!BAND.has(ig)) BAND.set(ig, S.igBandOf(ig)); return BAND.get(ig); };
function bridgeFor(label){
  if (label !== WHEAT) return null; const ig = S.INSTRUMENTS.find(x => x[0] === label)[2];
  return (B, ch) => { const f = S.bridgeOf(B, ch, true, bandOf(ig), true); return i => { const a = ny5Min(B.t[i - 1]), b = ny5Min(B.t[i]); return a >= 1080 && ((b >= 60 && b < 165) || (b >= 870 && b < 930)) && f(i); }; };
}
// The break as histdata prints it: the last minute from 16:47 to 17:36 New York (16:59 or 17:00 from mid-2014; 17:14 or
// 17:15 in 2012-14, when its quotes ran on a quarter-hour longer), the next from 17:40 to 18:15. A gap of up to 75 minutes
// that lies within 16:45-18:20 is the break, on every chart. Until 16 Dec 2026 the last bar had to end by 17:05, and the
// 15-minute chart, whose bar holds a 17:00 minute until 17:15, missed the break on most days of 2013-14 and 2017-18 and
// on two of 2026 (21 Sep, 1 Oct): those days, unread, were left out.
function pauseFor(label){
  if (label !== GOLD) return null;
  return (B, ch) => i => { const g = B.t[i] - B.t[i - 1] - ch, a = nyMin(B.t[i - 1] + ch), b = nyMin(B.t[i]); return g > 0 && g <= 75 && a >= 1005 && b <= 1100 && b > a; };
}
// Dukascopy's CBOT wheat is the front contract run on as one series, as quoted: it rolls to the next contract at an
// evening reopen (once fourteen minutes into one, 19:14 Chicago on 27 Apr 2022), a step of 8 to 28 cents that IG's chart
// does not have; and until March 2022 it lacked an hour of CBOT's at one end of the day: the night session's first while
// New York keeps summer time (above) and, from November 2019, the day session's last in winter (its minutes stop at 12:19
// Chicago, not 13:20). Bridged, each puts its move into the reopen's quarter-hour (on the 146 winter weekdays the 01:00
// quarter read x7.3 against x2.5 on the others, 15-minute chart). So the minutes are back-adjusted: at each roll, and at
// each weeknight reopen whose break runs an hour long (370 minutes or more, CBOT's being 340), the gap is taken out and
// every earlier minute moved by it. A gap where nothing is missing stays: a cent or less on most nights (a median of 0.85
// cents from April 2022). The minutes it prints while CBOT is shut (16, from 19:21 to 00:59 on wheat's clock: a quote
// after the close or before the open, two of which, on 30 Mar and 22 Aug 2022, broke the night's bridge) are dropped.
// The rolls, by the Chicago date of the reopen, are where IG's close minus Dukascopy's moved by 6 to 21 cents across a
// reopen and stayed (the median of the seven sessions after against the seven before, against a scatter of 1-4 cents),
// August 2020's among them (8.6 cents: Dukascopy's day ran to CBOT's close then, and its night opened an hour late);
// November 2020's, when Dukascopy's day stopped an hour early and the closes cannot be compared, by its weekend gap
// against IG's (11.9 cents against 1.3; August's, 13.0 against 4.8, agrees). A roll that falls in the winters of the
// early close at a weeknight reopen goes with the hour; February 2022's, at none of them, is not placed.
const ROLLS = ['2019-02-27', '2020-08-30', '2020-11-29', '2022-06-28', '2022-08-17', '2022-11-16', '2023-02-14', '2023-04-16', '2023-08-17', '2023-11-16', '2024-04-16', '2024-06-16'], ROLL_AT = [Date.parse('2022-04-28T00:14Z') / 60000];
function cbotRows(raw){
  const chi = u => isoDay(Math.floor((u - R.usOff(u) - 60) / 1440)), rows = raw.filter(r => { const m = ny5Min(r[0]); return m >= 60 && m <= 1160; }), J = [], o = { dropped: raw.length - rows.length, lost: 0, roll: 0, cents: 0 };
  for (let i = 1; i < rows.length; i++){ const u = rows[i][0], g = u - rows[i - 1][0], b = ny5Min(u), reopen = g >= 180 && b >= 60 && b < 165;
    const k = (reopen && ROLLS.includes(chi(u))) || ROLL_AT.includes(u), l = !k && reopen && g >= 370 && g < 480 && ny5Min(rows[i - 1][0]) >= 1080;
    if (k || l){ const v = rows[i][1] - rows[i - 1][4]; J.push([i, v]); o[k ? 'roll' : 'lost']++; o.cents += Math.abs(v); } }
  const out = new Array(rows.length); let c = 0, j = J.length - 1;
  for (let i = rows.length - 1; i >= 0; i--){ const r = rows[i]; out[i] = c ? [r[0], r[1] + c, r[2] + c, r[3] + c, r[4] + c, ...r.slice(5)] : r; while (j >= 0 && J[j][0] === i){ c += J[j][1]; j--; } }
  out.adjusted = o; return out;
}
// The native feeds besides IG's own, each a minute file of Dukascopy's on the ATR of IG's daily candles: its Dow for Wall
// Street, its CBOT wheat for Chicago Wheat. IG's own bars from TradingView are left out where TradingView cuts IG's day.
const NATIVE = { 'Wall Street': 'usa30_m1.json', 'Chicago Wheat': 'wheat_m1.json' };
const NO_IG = { 'Chicago Wheat': 'TradingView serves IG:CHICAGOWHEAT to 17:20 UTC only, an hour (in winter two) before IG closes' };
// The bars of an instrument by source: the history (native: false: it may stop where IG does not), and IG's own, up to
// the day the older of the two files behind a chart was fetched on. A history that is not on disk stops the run: a few
// weeks of IG's bars would give a row of its own, and a wrong one.
function sources(label){
  const [, sym, ig] = S.INSTRUMENTS.find(x => x[0] === label), out = [], pick = (rows, atr) => Object.fromEntries(CHARTS.map(ch => [ch, R.barsFromRows(rows(ch), ch, atr).bars]));
  if (sym){ const X = S.histBars(label, sym, CHARTS, histOpt(label)); let A = X.A; const from = LEND[label];
    if (from){ const D = S.histBars(from, S.INSTRUMENTS.find(x => x[0] === from)[1], CHARTS, histOpt(from)).A; A = Object.fromEntries(CHARTS.map(ch => [ch, lend(A[ch], D[ch], ch, SESSION[clsOf(label)])])); }
    out.push({ src: 'histdata', native: false, A, until: () => Infinity, scale: X.igDaily ? 1 : atrVsHist(label), filled: X.filled, trusted: X.trusted, pause: pauseFor(label) }); }
  else { const n = NATIVE[label], f = path.join(R.ROOT, 'data', n || ''); if (!n || !fs.existsSync(f)) throw new Error(`${label}: no data/${n} (tools/fetch_duka_m1.js, CLAUDE.md §14.6)`);
    const raw = JSON.parse(fs.readFileSync(f, 'utf8')), rows = label === WHEAT ? cbotRows(raw) : raw; out.push({ src: 'dukascopy', native: true, A: pick(() => rows, S.atrFromIgDaily(ig)), until: () => Infinity, bridge: bridgeFor(label), adjusted: rows.adjusted }); }
  for (const ch of CHARTS) if (!(out[0].A[ch].n > 0)) throw new Error(`${label}: no ${ch}-minute history on disk (tools/fetch_histdata.js)`);
  if (!NO_IG[label] && fs.existsSync(S.tvFile(ig, '60'))){ const h = R.readTv(S.tvFile(ig, '60')), atr = R.atrByDay(h, 60).map, own = Object.fromEntries(CHARTS.map(ch => [ch, R.readTv(S.tvFile(ig, ch === 2 ? '1' : String(ch)))]));
    out.push({ src: 'ig', native: true, A: pick(ch => own[ch], atr), until: ch => Math.min(h.fetchedDay, own[ch].fetchedDay), bridge: bridgeFor(label) }); }
  return out;
}

// ---- what each quarter-hour of each day held, on the instrument's clock ------------------------------------------------
// One record a day: 96 quarter-hours by n (bars), nr (bars at which the 20SMA's state can be read), tr (of those, the
// trending ones), post (activity: ground covered after confirmation, daily ATRs), trav (all the ground of the trends,
// the part before confirmation included), hi and lo (prices), atr (the day's, in price units), conf (what the trends
// confirmed in it went on to cover, whenever) and p0 to p3 (the part of post that belongs to trends confirmed in the same
// quarter-hour, one, two and three before it); and night: the feed ran for NIGHT minutes before the open.
const F = ['n', 'nr', 'tr', 'post', 'trav', 'hi', 'lo', 'atr', 'conf', 'p0', 'p1', 'p2', 'p3'], W = F.length, GROUND = { post: 3, trav: 4, conf: 8 };
// sc: IG's ATR over the source's (ig_atr.json atrVsHist on a history that keeps its own ATR, else 1), so that the
// ground and the range come out in IG's ATR, as the range study's do; the trending rule keeps the source's own. opt: the
// source's bridge and pause (bridgeFor, pauseFor), each made for the bars of a chart.
function quarters(B, ch, label, native, sc = 1, opt = {}){
  const off = offOf(clockOf(label)), open = SESSION[clsOf(label)][0], days = new Map(), th = S.TH[ch];
  const day = d => { let a = days.get(d); if (!a){ a = { q: new Float32Array(96 * W), night: false }; for (let k = 0; k < 96; k++){ a.q[k * W + 5] = -Infinity; a.q[k * W + 6] = Infinity; } days.set(d, a); } return a; };
  const at = u => { const x = Math.floor((u + off(u)) / STEP), d = Math.floor(x / 96); return [day(d), (x - d * 96) * W, x]; };   // the day, the place of its quarter-hour, and the quarter-hour counted through
  const br = opt.bridge ? opt.bridge(B, ch) : null, pz = opt.pause ? opt.pause(B, ch) : null;
  const det = R.detect(B, ch, th, br ? { bridge: br } : {}), L = det.L, need = R.MA_LEN - 1 + L, ma = det.ma;
  // gone[i]: the minutes of the pauses up to bar i, which the density does not count as bars missing.
  let gone = null; if (pz){ gone = new Float64Array(B.n); for (let i = 1; i < B.n; i++) gone[i] = gone[i - 1] + (pz(i) ? B.t[i] - B.t[i - 1] - ch : 0); }
  for (const e of det.list.concat(det.open ? [det.open] : [])){ const up = e.dir > 0, [aE, pE, xE] = at(B.t[e.iE]); let px = up ? B.h[e.iO] : B.l[e.iO];
    { const [a, p] = at(B.t[e.iO]); a.q[p + 4] += Math.abs(px - e.pO) / (e.atr * sc); }
    for (let i = e.iO + 1; i <= e.iX; i++) if (up ? B.h[i] > px : B.l[i] < px){ const v = up ? B.h[i] : B.l[i], g = Math.abs(v - px) / (e.atr * sc), [a, p, x] = at(B.t[i]); a.q[p + 4] += g; px = v;
      if (i > e.iE){ a.q[p + 3] += g; aE.q[pE + 8] += g; if (x - xE < LEN) a.q[p + 9 + x - xE] += g; } } }
  for (let i = 0; i < B.n; i++){ const [a, p] = at(B.t[i]), q = a.q; q[p]++; const atr = B.atr[i]; if (!(atr > 0)) continue;
    if (B.h[i] > q[p + 5]) q[p + 5] = B.h[i]; if (B.l[i] < q[p + 6]) q[p + 6] = B.l[i]; q[p + 7] = atr * sc;
    if (p === open / STEP * W && det.since[i] * ch >= NIGHT) a.night = true;
    if (i >= need && det.since[i] >= need && (native || (need + 1) / ((B.t[i] - B.t[i - need] - (gone ? gone[i] - gone[i - need] : 0)) / ch + 1) >= 0.9)){ q[p + 1]++; if (Math.abs(ma[i] - ma[i - L]) >= th * atr) q[p + 2]++; } }
  return days;
}
// The hours of one day on one chart per start, NaN where too few bars can be read: post, trav and conf as above, own (the
// part of post that belongs to trends confirmed within the hour itself), share (of bars trending) and rng (high to low,
// daily ATRs); k the number read.
const HF = ['post', 'trav', 'conf', 'own', 'share', 'rng'];
function hoursOf(days, d, ch, st, cls){
  const a = days.get(d), z = days.get(d + 1), n = st.length, o = { k: 0 }; for (const f of HF) o[f] = new Float64Array(n).fill(NaN); if (!a || ((cls === 'Europe' || cls === 'US') && !a.night)) return o;
  for (let j = 0; j < n; j++){ let nr = 0, tr = 0, po = 0, tv = 0, cf = 0, ow = 0, hi = -Infinity, lo = Infinity, atr = 0;
    for (let k = 0; k < LEN; k++){ let x = st[j] / STEP + k, b = a; if (x >= 96){ x -= 96; b = z; if (!b) break; } const p = x * W, q = b.q; nr += q[p + 1]; tr += q[p + 2]; po += q[p + 3]; tv += q[p + 4]; cf += q[p + 8]; for (let g = 0; g <= k; g++) ow += q[p + 9 + g];
      if (q[p + 5] > hi) hi = q[p + 5]; if (q[p + 6] < lo) lo = q[p + 6]; if (!atr) atr = q[p + 7]; }
    if (nr >= NEED[ch]){ o.post[j] = po; o.trav[j] = tv; o.conf[j] = cf; o.own[j] = ow; o.share[j] = tr / nr; o.rng[j] = (hi - lo) / atr; o.k++; } }
  return o;
}
// Every day's hours per chart, IG's own bars taking the place of the history's wherever they read as many of the day's
// hours, and the days with fewer than FULL of them dropped; [{ d, src, post, ..., q (the day's quarter-hours) }], oldest
// first. both: the days each source reads. other: the same for the days that do not count but satisfy also(d), kept apart.
function dayHours(label, from, also){
  const cls = clsOf(label), st = starts(cls), src = sources(label), out = {}, other = {}, d0 = dayNum(from), both = {}, least = FULL * st.length, list = m => Array.from(m.values()).sort((a, b) => a.d - b.d);
  for (const ch of CHARTS){ const main = new Map(), side = new Map(), cmp = [];
    for (const s of src){ const Q = quarters(s.A[ch], ch, label, s.native, s.scale || 1, s), until = s.until(ch);
      for (const d of Q.keys()){ if (d < d0 || d >= until) continue; const c = counts(label, d); if (!c && !(also && also(d))) continue; const h = hoursOf(Q, d, ch, st, cls); h.full = h.k >= least; if (!h.full && c) continue; const by = c ? main : side, old = by.get(d);
        if (old){ if (c) cmp.push([d, old, h]); if (h.k < old.k) continue; }
        by.set(d, Object.assign(h, { d, src: s.src, q: Q.get(d).q })); } }
    out[ch] = list(main); other[ch] = list(side); both[ch] = cmp; }
  return { cls, clock: clockOf(label), st, span: SESSION[cls], days: out, both, other };
}

// ---- the index ---------------------------------------------------------------------------------------------------------
// Mean per start on one chart, and per quarter-hour of the session (fi: the field of its record); keep(d) picks the days.
function means(days, f, n, keep){ const s = new Float64Array(n), c = new Float64Array(n); for (const x of days){ if (keep && !keep(x.d)) continue; const a = x[f]; for (let j = 0; j < n; j++) if (a[j] === a[j]){ s[j] += a[j]; c[j]++; } } return { m: s.map((v, j) => c[j] ? v / c[j] : NaN), c }; }
function qmeans(days, ch, span, fi, keep, cls){ const s = new Float64Array(96), c = new Float64Array(96); for (const x of days){ if (keep && !keep(x.d)) continue; for (let i = span[0] / STEP; i < span[1] / STEP; i++){ const p = i * W; if (!shut(cls, i) && x.q[p + 1] >= NEEDQ[ch]){ s[i] += x.q[p + fi]; c[i]++; } } } return s.map((v, i) => c[i] ? v / c[i] : NaN); }
// The index per start: each chart's means over an hour's worth of the session (av), then the charts' mean. An hour's worth
// is four mean quarter-hours for the three measures of ground; for the share and the range, which are no sums, the mean of
// the hours. per: the charts' own.
function index(H, f, keep){ const n = H.st.length, per = {}, P = new Float64Array(n); for (const ch of CHARTS){ const { m, c } = means(H.days[ch], f, n, keep), av = GROUND[f] ? LEN * avg(qmeans(H.days[ch], ch, H.span, GROUND[f], keep, H.cls)) : avg(m); per[ch] = { m, c, av, x: m.map(v => v / av) }; for (let j = 0; j < n; j++) P[j] += per[ch].x[j] / CHARTS.length; } return { P, per }; }
const best = (P, ok) => { let b = -1; for (let j = 0; j < P.length; j++) if (P[j] === P[j] && (!ok || ok(j)) && (b < 0 || P[j] > P[b])) b = j; return b; };
const apart = (H, i, j) => { const g = Math.abs(H.st[i] - H.st[j]); return round(H.cls) ? Math.min(g, 1440 - g) : g; }, clear = (H, b) => j => apart(H, j, b) >= 60;

// ---- its uncertainty ---------------------------------------------------------------------------------------------------
let seed = SEED; const rand = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
// The index of the activity again on resampled four-week blocks, the same blocks on every chart: the lead of b over r, the
// share of the resamples won by each start.
// more: other rivals, whose leads are read on the same resamples ([lo, hi] each, in the order given).
function resample(H, b, r, more = []){
  const n = H.st.length, key = x => Math.floor((x.d + 3) / BLOCK), ids = [...new Set(CHARTS.flatMap(ch => H.days[ch].map(key)))].sort((a, c) => a - c), at = new Map(ids.map((x, i) => [x, i])), nb = ids.length, N = n + 96;
  const T = CHARTS.map(ch => { const s = new Float64Array(nb * N), c = new Float64Array(nb * N); for (const x of H.days[ch]){ const i = at.get(key(x)) * N, a = x.post; for (let j = 0; j < n; j++) if (a[j] === a[j]){ s[i + j] += a[j]; c[i + j]++; } for (let k = H.span[0] / STEP; k < H.span[1] / STEP; k++) if (!shut(H.cls, k) && x.q[k * W + 1] >= NEEDQ[ch]){ s[i + n + k] += x.q[k * W + 3]; c[i + n + k]++; } } return { s, c }; });
  const won = new Float64Array(n), lead = [], alt = more.map(() => []), w = new Uint16Array(nb), P = new Float64Array(n), S1 = new Float64Array(N), C1 = new Float64Array(N);
  for (let k = 0; k < BOOT; k++){ w.fill(0); for (let i = 0; i < nb; i++) w[Math.floor(rand() * nb)]++; P.fill(0);
    for (const t of T){ S1.fill(0); C1.fill(0); for (let i = 0; i < nb; i++) if (w[i]) for (let j = 0, p = i * N; j < N; j++, p++){ S1[j] += w[i] * t.s[p]; C1[j] += w[i] * t.c[p]; }
      let a = 0, c = 0; for (let j = n; j < N; j++) if (C1[j]){ a += S1[j] / C1[j]; c++; } a *= LEN / c; for (let j = 0; j < n; j++) P[j] += C1[j] ? S1[j] / C1[j] / a : NaN; }
    const l = P[b] / P[r]; if (!isFinite(l)) continue; won[best(P)]++; lead.push(l); more.forEach((j, i) => { const v = P[b] / P[j]; if (isFinite(v)) alt[i].push(v); }); }
  if (lead.length < BOOT) process.stderr.write(`${BOOT - lead.length} of ${BOOT} resamples had no readable hour and were dropped\n`);
  lead.sort((x, y) => x - y); for (const a of alt) a.sort((x, y) => x - y); return { won: won.map(x => x / lead.length), lo: pc(lead, 0.025), hi: pc(lead, 0.975), blocks: nb, more: alt.map(a => [pc(a, 0.025), pc(a, 0.975)]) };
}
// Student's t at 97.5% by degrees of freedom to 31, and past it 1.96 + 2.4 / df (within 0.002 of the exact value).
const T975 = [NaN, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074,
  2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042, 2.040], t975 = df => T975[df] ?? 1.96 + 2.4 / df;
// The 95% t interval of a set of yearly leads, on their logarithms.
const yearly = L => { const v = L.map(Math.log), k = v.length, m = avg(v), se = Math.sqrt(sum(v.map(x => (x - m) ** 2)) / (k - 1) / k), t = t975(k - 1); return k > 1 ? [Math.exp(m - t * se), Math.exp(m + t * se)] : [NaN, NaN]; };

// ---- the release days ---------------------------------------------------------------------------------------------------
// Each release is read on its own clock, the zone its list gives (New York's for the US data and the Fed, London's for the
// ECB and the Bank of England, Wellington's for the RBNZ, Sydney's for the RBA, Toronto's for Canada's), so a release in
// the weeks the clocks are out of step lands with the others. For a pair the hour is the release's own, from its minute
// taken down to the quarter-hour (08:30 New York for the payrolls, 14:00 for the Fed, 13:15 UK for the ECB, 14:00
// Wellington for the RBNZ): nothing has to be searched for. An index may answer at its own open or at the press
// conference instead, so there the hours that start on the half-hour from the release on compete, within the session on
// every such day (none in Europe, which shuts before the Fed speaks). The usual hour is moved where the release day's hour
// beats it on the same days with a 95% interval above 1 (20,000 resamples of the days), still does with the two days that
// weigh most on the ratio left out (the heavier first, then the heavier of the rest), and, where the hour was searched
// for, the odd and the even days both pick it, give or take thirty minutes.
const EV_SEED = { nfp: 510, fomc: 840, cpi: 511, ecb: 795, boe: 720, minutes: 841, retail: 512, ppi: 513, gdp: 514, calfs: 515, cacpi: 516, ismm: 600, isms: 601, boc: 585, snb: 570, ukcpi: 420, aulfs: 690, rbnz: 842, rba: 870, wasde: 721, grain: 722 };
// The fewest days a kind is read on, on each chart: twenty, but ten for USDA's end-of-quarter Grain Stocks report, whose
// days in wheat's history (November 2018 to July 2024) read 13, 11 and 10 on the 15-, 5- and 2-minute charts; drawn as such a
// kind's days at noon New York, ten ordinary days of wheat fired the rule on 1 of the 1,565 sets read in 2,000 draws
// (0.06%; the interval cleared 1 on 3). The other kinds' rates: CLAUDE.md 14.4.
const MIN_EV = { grain: 10 }, minEv = kind => MIN_EV[kind] || 20;
function events(H, I, usual, K, kind, from){
  // sh(d): from the release's clock to the row's (London's, New York's for the US indices, New York's five hours on for
  // wheat) on day d, the release's minute taken down to its quarter-hour; a release that falls on another day on the row's
  // clock reads nothing there. A start must be one of the row's on every such day (wheat has none across its pause).
  const zone = H.clock === 'uk' ? LDN : NYZ, plus = H.clock === 'ny5' ? 300 : 0, hi = H.st[H.st.length - 1], sh = new Map(), cand = [], jOf = new Map(H.st.map((s, j) => [s, j]));
  for (const d of K.read){ const w = wallOf(zone, K.at.get(d)); sh.set(d, Math.floor((w.m + plus) / STEP) * STEP + (w.d - d) * 1440 - K.t); }
  const on = d => sh.has(d), offs = [...new Set(CHARTS.flatMap(ch => H.days[ch].filter(x => on(x.d)).map(x => sh.get(x.d))))]; if (!offs.length) return null;
  const z = Math.max(...offs), every = m => offs.every(o => jOf.has(m + o));
  if (round(H.cls)){ if (every(K.t)) cand.push(K.t); } else for (let m = K.t; m + z <= hi; m += 30) if (every(m)) cand.push(m);
  if (!cand.length) return null;
  const D = CHARTS.map(ch => H.days[ch].filter(x => on(x.d)).map(x => ({ d: x.d, u: x.post[usual] / I.per[ch].av, v: cand.map(m => { const j = jOf.get(m + sh.get(x.d)); return j === undefined ? NaN : x.post[j] / I.per[ch].av; }) })));
  // The hour c against the usual one over the days on which a chart reads both; w(d): how often a day counts.
  const pair = (c, w) => { let X = 0, U = 0, n = Infinity; for (const L of D){ let x = 0, u = 0, k = 0; for (const r of L){ const q = w ? w(r.d) : 1; if (q && r.v[c] === r.v[c] && r.u === r.u){ x += q * r.v[c]; u += q * r.u; k += q; } } X += x / k / CHARTS.length; U += u / k / CHARTS.length; n = Math.min(n, k); } return { X, U, n, r: X / U }; };
  const pick = w => best(cand.map((m, c) => pair(c, w).X)), b = pick(), A = pair(b); if (!(A.n >= minEv(kind))) return null;
  const ds = [...new Set(D.flatMap(L => L.map(x => x.d)))].sort((x, y) => x - y), rank = new Map(ds.map((d, i) => [d, i]));
  const spread = keep => { const own = ds.filter(keep), at = new Map(own.map((d, i) => [d, i])), L = D.map(l => l.filter(x => at.has(x.d) && x.v[b] === x.v[b] && x.u === x.u).map(x => [at.get(x.d), x.v[b], x.u])), w = new Uint16Array(own.length), lead = []; seed = SEED + (EV_SEED[kind] ?? 1000 + KINDS.indexOf(kind));
    for (let k = 0; k < EV_DRAWS; k++){ w.fill(0); for (let i = 0; i < own.length; i++) w[Math.floor(rand() * own.length)]++; let X = 0, U = 0; for (const l of L){ let x = 0, u = 0; for (const [i, v, y] of l){ x += w[i] * v; u += w[i] * y; } let c = 0; for (const [i] of l) c += w[i]; X += x / c; U += u / c; } if (isFinite(X / U)) lead.push(X / U); } lead.sort((x, y) => x - y); return [pc(lead, 0.025), pc(lead, 0.975)]; };
  const ci = spread(() => true), half = cand.length > 1 ? [0, 1].map(h => pick(d => rank.get(d) % 2 === h ? 1 : 0)) : [], held = half.every(h => Math.abs(cand[h] - cand[b]) <= 30);
  const own = ds.filter(d => cand[b] + sh.get(d) === H.st[usual]).length * 2 >= ds.length;   // the release's hour is the row's own on most such days
  // The two days that weigh most on the ratio, taken out one after the other: without them it must still clear 1.
  const gone = new Set(); for (let k = 0; k < 2; k++){ let w = null, rw = Infinity; for (const d of ds) if (!gone.has(d)){ const r = pair(b, x => gone.has(x) || x === d ? 0 : 1).r; if (r < rw){ rw = r; w = d; } } if (w !== null) gone.add(w); }
  const G = pair(b, x => gone.has(x) ? 0 : 1), gi = spread(d => !gone.has(d));
  // The day-by-day count, the three charts together, and the same comparison on the years the usual hour rests on.
  const by = new Map(); for (const L of D) for (const r of L) if (r.v[b] === r.v[b] && r.u === r.u){ const o = by.get(r.d) || [0, 0, 0]; o[0] += r.v[b]; o[1] += r.u; o[2]++; by.set(r.d, o); } const full = Array.from(by.values()).filter(o => o[2] === CHARTS.length);
  // How often the release's hour was the busiest of such a day's whole hours counted from it, as the usual hour's busiest
  // share is counted (days read on all three charts, three quarters of the hours readable): top, the chance, the days.
  const tops = new Map(); for (const ch of CHARTS) for (const x of H.days[ch]) if (on(x.d)){ const o = tops.get(x.d) || { v: new Float64Array(H.st.length), k: 0 }; x.post.forEach((p, j) => o.v[j] += p / I.per[ch].av / CHARTS.length); o.k++; tops.set(x.d, o); }
  let top = 0, topN = 0, cells = 0; for (const [d, o] of tops){ if (o.k < CHARTS.length) continue; const s0 = cand[b] + sh.get(d), j0 = H.st.indexOf(s0), v = []; H.st.forEach((s, j) => { if ((s - s0) % 60 === 0 && CHARTS.every(c => I.per[c].c[j] > 0)) v.push(o.v[j]); }); cells = v.length; const me = j0 >= 0 ? o.v[j0] : NaN, ok = v.filter(x => x === x); if (me !== me || ok.length < FULL * v.length || !(Math.max(...ok) > 0)) continue; topN++; if (me >= Math.max(...ok)) top++; }
  const late = d => d >= from ? 1 : 0, Z = pair(b, late), zi = spread(d => d >= from);
  // Such a day by the quarter-hour, on the release's clock, over an ordinary day's average quarter-hour.
  const prof = new Float64Array(96); for (const ch of CHARTS){ const s = new Float64Array(96), c = new Float64Array(96); for (const x of H.days[ch]) if (on(x.d)) for (let i = H.span[0] / STEP; i < H.span[1] / STEP; i++){ const p = i * W; if (!shut(H.cls, i) && x.q[p + 1] >= NEEDQ[ch]){ const j =((i - sh.get(x.d) / STEP) % 96 + 96) % 96; s[j] += x.q[p + 3]; c[j]++; } } const top = Math.max(...c); for (let j = 0; j < 96; j++) prof[j] += (c[j] >= 0.5 * top ? s[j] / c[j] : 0) / (I.per[ch].av / LEN) / CHARTS.length; }
  return { at: cand[b], x: rnd(A.X, 2), usual: rnd(A.U, 2), r: rnd(A.r, 2), lo: rnd(ci[0], 2), hi: rnd(ci[1], 2), n: A.n, from: isoDay(ds[0]), busier: rnd(full.filter(o => o[0] > o[1]).length / full.length, 3), nb: full.length, top: topN ? [rnd(top / topN, 3), rnd(1 / cells, 3), topN] : null, tried: cand.length, halves: half.map(h => cand[h]),
    since: { n: Z.n, r: rnd(Z.r, 2), lo: rnd(zi[0], 2), hi: rnd(zi[1], 2) }, d2: { r: rnd(G.r, 2), lo: rnd(gi[0], 2), hi: rnd(gi[1], 2), days: [...gone].map(isoDay) }, own, held, moves: ci[0] > 1 && gi[0] > 1 && held && !own, prof: Array.from(prof, v => rnd(v, 2)) };
}

// ---- one instrument ----------------------------------------------------------------------------------------------------
// drop: the releases (other than the payrolls and the Fed, out of every row) whose days this reading leaves out of the
// row's ordinary days, because they move its hour; the row is read again, adding to them, until no other one does. all0:
// the bars the first reading read.
function rowOf(label, drop = [], all0 = null){
  const all = all0 || dayHours(label, EV_FROM, round(clsOf(label)) ? d => usHol(d) || eveDay(d) : null), f0 = dayNum(FROM), EV = rel(), cut = new Set(drop.flatMap(k => [...EV.kinds[k].all])), of = keep => ({ cls: all.cls, clock: all.clock, st: all.st, span: all.span, days: Object.fromEntries(CHARTS.map(ch => [ch, all.days[ch].filter(x => keep(x.d))])) });
  const H = of(d => d >= f0 && !EV.any.has(d) && !cut.has(d)), n = H.st.length, span = H.span; for (const c of CHARTS) if (H.days[c].length < MIN_DAYS) throw new Error(`${label}: ${H.days[c].length} days on the ${c}-minute chart, under ${MIN_DAYS}: the history is missing or damaged`);
  seed = SEED; const I = index(H, 'post'), b = best(I.P), r0 = best(I.P, clear(H, b)), read = (c, j) => I.per[c].c[j];
  // Every start clear of the hour that reads 90% of the runner-up or more is tried as the runner-up is, on the same
  // resamples and the same years: a start a little lower may be ahead of the hour in more years (EUR/JPY's London morning
  // against its 14:00 in the table of 15 Dec 2026, which tried the runner-up alone).
  const rv = [r0]; for (let j = 0; j < n; j++) if (j !== r0 && clear(H, b)(j) && I.P[j] >= 0.9 * I.P[r0]) rv.push(j);
  const B0 = resample(H, b, r0, rv.slice(1));
  const ch = {}; for (const c of CHARTS){ const D = H.days[c], sh = means(D, 'share', n).m, tv = index(H, 'trav').per[c], ow = means(D, 'own', n).m, o = I.per[c], rg = H.st.map((s, j) => med(D.map(x => x.rng[j]).filter(v => v === v)));
    ch[c] = { days: read(c, b), from: isoDay(D[0].d), to: isoDay(D[D.length - 1].d), ig: D.filter(x => x.src === 'ig').length, hour: H.st[best(o.x)], x: rnd(o.x[b], 2), post: rnd(o.m[b], 4), postAv: rnd(o.av, 4), trav: rnd(tv.m[b], 4), travAv: rnd(tv.av, 4),
      before: rnd(1 - ow[b] / o.m[b], 3), share: rnd(sh[b], 3), shareAv: rnd(avg(sh), 3), shareHour: H.st[best(sh)], shareTop: rnd(sh[best(sh)], 3), rng: rnd(rg[b], 4), rngAv: rnd(avg(rg), 4) }; }
  // The session by the quarter-hour, on the same scale (1 = the average), for the page's profile.
  const prof = new Float64Array(96); for (const c of CHARTS){ const m = qmeans(H.days[c], c, span, 3, null, H.cls); for (let i = 0; i < 96; i++) prof[i] += m[i] / (I.per[c].av / LEN) / CHARTS.length; }
  // How often the hour was the busiest of its day, against the session's other whole hours counted from it (an index's odd
  // half-hour is in none of them), those that can be read at all (not gold's two that straddle its daily break); and the
  // hour on the median day, which a few big days do not pull.
  const live = j => CHARTS.every(c => I.per[c].c[j] > 0), cells = []; for (let j = 0; j < n; j++) if ((H.st[j] - H.st[b]) % 60 === 0 && live(j)) cells.push(j);
  const byDay = new Map(); for (const c of CHARTS) for (const x of H.days[c]){ const o = byDay.get(x.d) || { v: new Float64Array(cells.length), k: 0 }; cells.forEach((j, i) => o.v[i] += x.post[j] / I.per[c].av / CHARTS.length); o.k++; byDay.set(x.d, o); }
  // rest: the other whole hours, each on its own median day.
  let hit = 0; const mine = [], rest = cells.map(() => []), wdays = [0, 0, 0, 0, 0]; for (const [d, o] of byDay){ if (o.k < CHARTS.length) continue; const me = o.v[cells.indexOf(b)], v = Array.from(o.v).filter(x => x === x); if (me !== me || v.length < FULL * cells.length || !(Math.max(...v) > 0)) continue; mine.push(me); o.v.forEach((x, i) => { if (x === x && cells[i] !== b) rest[i].push(x); }); wdays[R.weekdayOf(d) - 1]++; if (me >= Math.max(...v)) hit++; }
  // The best hour of each year, what the year gave the hour chosen over the whole sample against its own best, and the
  // hour's lead over the runner-up in it.
  const yp = {}; for (const y of [...new Set(H.days[15].map(x => yearOf(x.d)))]){ const k = H.days[15].filter(x => yearOf(x.d) === y).length; if (k >= 60) yp[y] = { k, P: index(H, 'post', d => yearOf(d) === y).P }; }
  // The runner-up shown: the first rival where it is level or none is, else the level rival that was ahead of the hour in
  // the most years (the higher reading on a tie). A rival is level where its resampled or its yearly interval reaches 1.
  const tried = rv.map((j, i) => { const L = Object.values(yp).map(o => rnd(o.P[b] / o.P[j], 3)).filter(x => x != null), Yj = yearly(L), [lo, hi] = i ? B0.more[i - 1] : [B0.lo, B0.hi]; return { j, lo, hi, ylo: Yj[0], level: lo <= 1 || Yj[0] <= 1, beat: L.filter(x => x <= 1).length, n: L.length }; });
  const lv = tried.filter(t => t.level), pick = tried[0].level || !lv.length ? tried[0] : lv.slice().sort((p, q) => q.beat - p.beat || I.P[q.j] - I.P[p.j])[0], r = pick.j, B = Object.assign({}, B0, { lo: pick.lo, hi: pick.hi });
  const years = {}; for (const [y, o] of Object.entries(yp)){ const P = o.P, t = best(P); years[y] = { hour: H.st[t], x: rnd(P[t], 2), kept: rnd(P[b] / P[t], 3), lead: rnd(P[b] / P[r], 3), days: o.k }; }
  const leads = Object.values(years).map(y => y.lead).filter(x => x != null), Y = yearly(leads);
  // The same test forwards: each year from the second on, the hour chosen on the years before it, and what that year gave it
  // against the year's own best hour; beside it what the runner-up, the class's one hour and an average hour would have got,
  // and whether the choice fell within thirty minutes of the best.
  const walk = [], fix = H.st.indexOf(FIXED[H.cls]); { const ys = Object.keys(years).map(Number).sort(); for (const y of ys.slice(1)){ const P = index(H, 'post', d => yearOf(d) < y).P, Q = index(H, 'post', d => yearOf(d) === y).P, c = best(P), t = best(Q); walk.push([y, H.st[c], rnd(Q[c] / Q[t], 3), rnd(Q[best(P, clear(H, c))] / Q[t], 3), rnd(Q[fix] / Q[t], 3), rnd(avg(Q) / Q[t], 3), apart(H, c, t) <= 30 ? 1 : 0]); } }
  // The weeks the UK and US clocks are out of step (two or three in March, one at the turn of October), on the UK clock.
  // win: each start over an ordinary day's average hour, the base of the row's own multiple; own: over such a week's.
  const gap = H.clock === 'ny' ? null : (() => { const G = index(H, 'post', clockGap); return { days: H.days[15].filter(x => clockGap(x.d)).length, win: H.st.map((s, j) => rnd(avg(CHARTS.map(c => G.per[c].m[j] / I.per[c].av)), 3)), own: Array.from(G.P, v => rnd(v, 3)) }; })();
  // New York's market holidays and Christmas Eve since March 2013, day by day, for poolOf(): a pair's starts over an
  // ordinary day's average hour, the three charts together.
  const byOf = keep => { const D = new Map(); for (const c of CHARTS) for (const x of all.other[c]){ if (!keep(x.d) || !x.full) continue; const o = D.get(x.d) || []; o.push(Array.from(x.post, v => v / I.per[c].av)); D.set(x.d, o); } return { by: Object.fromEntries(Array.from(D).filter(([, o]) => o.length === CHARTS.length).map(([d, o]) => [d, H.st.map((s, j) => rnd(avg(o.map(v => v[j] === v[j] ? v[j] : Infinity)), 4))])) }; };
  // Gold's own hour on such days, wherever it reads on all three charts, the rest of the day read or not: on most of them
  // histdata's gold is too thin overnight for the day to pass (7 of New York's 73 holidays with London open since 2013 did),
  // and the page needs only whether the hour holds. x and med over an ordinary day's average hour, with the 95% interval of
  // the mean (5,000 resamples of the days).
  const usual = keep => { const D = new Map(); for (const c of CHARTS) for (const x of all.other[c]) if (keep(x.d) && x.post[b] === x.post[b]){ const o = D.get(x.d) || []; o.push(x.post[b] / I.per[c].av); D.set(x.d, o); }
    const v = [...D.entries()].filter(([, o]) => o.length === CHARTS.length).sort((p, q) => p[0] - q[0]).map(([, o]) => avg(o)); if (v.length < 5) return null; seed = SEED; const m = []; for (let k = 0; k < 5000; k++){ let s = 0; for (let i = 0; i < v.length; i++) s += v[Math.floor(rand() * v.length)]; m.push(s / v.length); } m.sort((p, q) => p - q);
    return { days: v.length, from: isoDay([...D.keys()].filter(d => D.get(d).length === CHARTS.length).sort((p, q) => p - q)[0]), x: rnd(avg(v), 2), med: rnd(med(v), 2), lo: rnd(pc(m, 0.025), 2), hi: rnd(pc(m, 0.975), 2) }; };
  const hol = H.cls === 'FX' ? byOf(usHol) : H.cls === 'Gold' ? Object.assign(usual(d => usHol(d) && !ukShut(d)) || {}, { uk: usual(d => usHol(d) && ukShut(d)) }) : null, eve = H.cls === 'FX' ? byOf(eveDay) : H.cls === 'Gold' ? usual(eveDay) : null;
  // Other readings of the same question: the hour that the whole ground, the ground of the trends confirmed in it, the
  // trending share, the plain range and the activity with its biggest twentieth cut off would pick; and the activity with
  // the release days left in.
  const alt = {}, says = Z => { const t = best(Z.P); return { hour: H.st[t], x: rnd(Z.P[t], 2), here: rnd(Z.P[b], 2) }; }; for (const f of ['trav', 'conf', 'share', 'rng']) alt[f] = says(index(H, f));
  { const C = Object.assign({}, H, { days: {} }); for (const c of CHARTS){ const v = []; for (const x of H.days[c]) for (const y of x.post) if (y > 0) v.push(y); v.sort((p, q) => p - q); const cap = pc(v, 0.95); C.days[c] = H.days[c].map(x => ({ d: x.d, cap: x.post.map(y => Math.min(y, cap)) })); } alt.capped = says(index(C, 'cap')); }
  { const A = of(d => d >= f0), Z = index(A, 'post'); alt.every = Object.assign(says(Z), { next: H.st[best(Z.P, clear(H, best(Z.P)))], lead: rnd(Z.P[b] / Z.P[r], 2), days: A.days[15].length }); }
  // An index's hour against the whole 24, as a pair's is (the CFDs trade round the clock).
  let day24 = null; if (H.cls === 'Europe' || H.cls === 'US'){ const P = new Float64Array(93); for (const c of CHARTS){ const m = qmeans(H.days[c], c, [0, 1440], 3), av = LEN * avg(m); for (let i = 0; i < 93; i++) P[i] += (m[i] + m[i + 1] + m[i + 2] + m[i + 3]) / av / CHARTS.length; } const t = best(P); day24 = { hour: t * STEP, x: rnd(P[t], 2), here: rnd(P[H.st[b] / STEP], 2) }; }
  const wd = [1, 2, 3, 4, 5].map(w => says(index(H, 'post', d => R.weekdayOf(d) === w)));
  const ev = Object.fromEntries(KINDS.map(k => [k, events(all, I, b, EV.kinds[k], k, f0)]));
  // miss: per chart, the runs of three or more ordinary days it lacks while another chart reads them: a history not fetched
  // to date, IG's bars not reaching back to where it ends, or a hole in a feed.
  const miss = {}; { const have = CHARTS.map(c => new Set(H.days[c].map(x => x.d))), ds = [...new Set(CHARTS.flatMap(c => H.days[c].map(x => x.d)))].sort((x, y) => x - y);
    CHARTS.forEach((c, i) => { const runs = []; let a = null, z = null, k = 0; const end = () => { if (k >= 3) runs.push([isoDay(a), isoDay(z), k]); a = null; k = 0; }; for (const d of ds){ if (have[i].has(d)){ if (a !== null) end(); } else { if (a === null) a = d; z = d; k++; } } if (a !== null) end(); miss[c] = runs; }); }
  // IG's bars against the history's on the days both hold: the hours' index on each, and how large the trends are.
  const ig = {}; for (const c of CHARTS){ const P = all.both[c].filter(x => x[0] >= f0); if (P.length < 10) continue; const m = k => means(P.map(x => Object.assign({ d: x[0] }, x[k])), 'post', n).m, x = m(1), y = m(2), ax = avg(x), ay = avg(y), ok = []; for (let j = 0; j < n; j++) if (x[j] === x[j] && y[j] === y[j]) ok.push([x[j] / ax, y[j] / ay]);
    const mx = avg(ok.map(v => v[0])), my = avg(ok.map(v => v[1])); ig[c] = { days: P.length, level: rnd(ay / ax, 3), r: rnd(sum(ok.map(v => (v[0] - mx) * (v[1] - my))) / Math.sqrt(sum(ok.map(v => (v[0] - mx) ** 2)) * sum(ok.map(v => (v[1] - my) ** 2))), 3), hist: H.st[best(x)], ig: H.st[best(y)] }; }
  const won = Array.from(B.won), tw = best(won, j => j !== b && apart(H, j, b) < 60);   // the start beside it that comes out on top most often instead
  const row = { label, cls: H.cls, clock: clockOf(label), session: span, hours: HOURS[H.cls], hour: H.st[b], x: rnd(I.P[b], 2), days: read(15, b),
    next: { hour: H.st[r], x: rnd(I.P[r], 2), days: read(15, r), r: rnd(I.P[b] / I.P[r], 2), lo: rnd(B.lo, 2), hi: rnd(B.hi, 2), ylo: rnd(Y[0], 2), yhi: rnd(Y[1], 2), ahead: [leads.filter(x => x > 1).length, leads.length], lost: Object.keys(years).filter(y => years[y].lead <= 1).map(Number), level: B.lo <= 1 || Y[0] <= 1,
      // top: the runner-up by reading where another rival is shown in its place, with its lead and the years the hour beat it;
      // tried: every rival, with its two lower bounds and the years the hour beat it.
      top: r !== r0 ? [H.st[r0], rnd(I.P[r0], 2), rnd(I.P[b] / I.P[r0], 2), tried[0].n - tried[0].beat, tried[0].n] : undefined, tried: tried.map(t => [H.st[t.j], rnd(I.P[t.j], 2), rnd(t.lo, 2), rnd(t.ylo, 2), t.n - t.beat, t.n]) },
    beside: { hour: H.st[tw], x: rnd(I.P[tw], 2), won: rnd(won[tw], 3) }, sure: rnd(won[b], 3), near: rnd(sum(won.filter((w, j) => apart(H, j, b) <= 30)), 3), won: Object.fromEntries(won.map((w, j) => [H.st[j], rnd(w, 3)]).filter(x => x[1] >= 0.01)),
    ch, before: rnd(avg(CHARTS.map(c => ch[c].before)), 3), busiest: { p: rnd(hit / mine.length, 3), chance: rnd(1 / cells.length, 3), days: mine.length, wdays, med: rnd(med(mine), 2), rest: rnd(avg(rest.filter(a => a.length).map(med)), 2), under: rnd(mine.filter(x => x < 1).length / mine.length, 3) },
    years, walk, gap, hol, eve, miss, alt, wd, ev, ig, day24, blocks: B.blocks, win: Array.from(I.P, v => rnd(v, 3)), conf: Array.from(index(H, 'conf').P, v => rnd(v, 3)), prof: Array.from(prof.slice(span[0] / STEP, span[1] / STEP), v => rnd(v, 3)) };
  if (LEND[label]) row.lent = LEND[label];
  // A CPI, ECB or Bank of England decision that moves the hour: the row is read again without such days.
  const mv = KINDS.filter(k => !BIG.includes(k) && ev[k] && ev[k].moves); if (mv.some(k => !drop.includes(k))) return rowOf(label, [...new Set([...drop, ...mv])], all);
  if (drop.length) row.drop = drop;
  return row;
}
// The pairs together, an index on the UK clock from each row's own: f(row) its 96 starts. The best hour, and the best that
// does not overlap it.
function pooled(rows, f){ const fx = rows.filter(r => r.cls === 'FX'); if (!fx.length) return null; const H = { cls: 'FX', st: starts('FX') }, P = H.st.map((x, j) => avg(fx.map(r => f(r)[j]))), a = best(P), b = best(P, clear(H, a)); return { n: fx.length, P, a: [H.st[a], rnd(P[a], 2)], b: [H.st[b], rnd(P[b], 2)] }; }
// The weeks the UK and US clocks are out of step: fifteen to twenty weekdays a year, about fourteen of them ordinary days,
// too few for one pair.
const gapOf = rows => { const g = pooled(rows, r => r.gap.win); return g && { days: Math.min(...rows.filter(r => r.gap && r.cls === 'FX').map(r => r.gap.days)), a: g.a, b: g.b }; };
// Days the pairs are read on together (New York's market holidays, Christmas Eve), a day being the mean of the pairs read
// on it and a start's value its ground over an ordinary day's average hour. level: the ground such a day holds against an
// ordinary one; a: the best start and b the best that does not overlap the stretch about it, each over such a day's own
// average hour; sure: the share of 5,000 resamples of the days that a won; span: the first and the last start of the run
// about a that reads within a twentieth of it, and the lowest of them, the stretch the page names (until 15 Dec 2026 a
// start beside a was named where it won a fifth of the resamples, and New York's holidays' 08:15 passed at 21%); over: the ground in a against that in each pair's own usual hour on the same days, with the resamples' 95%
// interval (a was looked for, so the figure flatters it); usual: what the pairs' usual hours held on such days over an
// ordinary day's average hour, with its interval, against ordinary, what they hold on an ordinary day; keep: the pairs
// whose usual hour beat a, with what it held; rows: each pair's two hours. key: the rows' field (hol, eve); pick(d) the days.
function poolOf(rows, key, pick){
  const fx = rows.filter(r => r[key] && r[key].by), st = starts('FX'), H = { cls: 'FX', st }; if (!fx.length) return null;
  const ds = [...new Set(fx.flatMap(r => Object.keys(r[key].by).map(Number)))].filter(d => !pick || pick(d)).sort((x, y) => x - y); if (ds.length < 5) return null;
  const of = (r, d, j) => { const v = r[key].by[d] && r[key].by[d][j]; return v == null ? NaN : v; };
  const M = ds.map(d => st.map((s, j) => avg(fx.map(r => of(r, d, j))))), U = ds.map(d => avg(fx.map(r => of(r, d, r.hour / STEP)))), P = st.map((s, j) => avg(M.map(m => m[j])));
  // A start counts where its pair-days are at least three quarters of the best-read start's: on Christmas Eve the feeds stop
  // early, and an evening start read on a pair or two would otherwise win.
  const C = st.map((s, j) => { let k = 0; for (const d of ds) for (const r of fx) if (of(r, d, j) === of(r, d, j)) k++; return k; }), top = Math.max(...C), cov = j => C[j] >= 0.75 * top;
  const a = best(P, cov), b = best(P, j => cov(j) && clear(H, a)(j)), level = avg(P.filter((v, j) => cov(j)));
  const lead = [], mean = [], won = new Float64Array(st.length), Ps = new Float64Array(st.length), Cs = new Float64Array(st.length);
  seed = SEED; for (let k = 0; k < 5000; k++){ let x = 0, u = 0; Ps.fill(0); Cs.fill(0);
    let k2 = 0; for (let i = 0; i < ds.length; i++){ const q = Math.floor(rand() * ds.length), m = M[q]; if (m[a] === m[a] && U[q] === U[q]){ x += m[a]; u += U[q]; k2++; } for (let j = 0; j < st.length; j++) if (m[j] === m[j]){ Ps[j] += m[j]; Cs[j]++; } }
    if (u > 0) lead.push(x / u); if (k2) mean.push(u / k2); won[best(Array.from(Ps, (v, j) => Cs[j] ? v / Cs[j] : NaN), cov)]++; }
  lead.sort((x, y) => x - y); mean.sort((x, y) => x - y);
  let s0 = a, s1 = a; const near = j => j >= 0 && j < st.length && cov(j) && P[j] >= 0.95 * P[a]; while (near(s0 - 1)) s0--; while (near(s1 + 1)) s1++;
  const b2 = best(P, j => cov(j) && (j < s0 || j > s1) && apart(H, j, s0) >= 60 && apart(H, j, s1) >= 60), both = M.map((m, i) => m[a] === m[a] && U[i] === U[i]), R1 = Object.fromEntries(fx.map(r => { const at = j => avg(ds.map(d => of(r, d, j))); return [r.label, { days: ds.filter(d => r[key].by[d]).length, there: rnd(at(a), 2), usual: rnd(at(r.hour / STEP), 2) }]; }));
  return { days: ds.length, from: isoDay(ds[0]), level: rnd(level, 2), a: [st[a], rnd(P[a] / level, 2)], b: [st[b2], rnd(P[b2] / level, 2)], sure: rnd(won[a] / 5000, 3), span: [st[s0], st[s1], rnd(Math.min(...P.slice(s0, s1 + 1)) / level, 2)],
    over: [avg(M.filter((m, i) => both[i]).map(m => m[a])) / avg(U.filter((v, i) => both[i])), pc(lead, 0.025), pc(lead, 0.975)].map(x => rnd(x, 2)), usual: [avg(U), pc(mean, 0.025), pc(mean, 0.975)].map(x => rnd(x, 2)), ordinary: rnd(avg(fx.map(r => r.x)), 2),
    keep: fx.filter(r => R1[r.label].usual > R1[r.label].there).map(r => [r.label, R1[r.label].usual]), rows: R1 };
}
// The pooled readings: New York's holidays with London open, the same with London shut as well, and Christmas Eve; each
// pair then keeps its own two hours from the first and the last in place of the days.
// The pairs together on New York's holidays and Christmas Eve (gold, which is no pair, is read on its own in rowOf()).
function pools(rows){
  const fx = rows.filter(r => r.cls === 'FX'), hol = poolOf(fx, 'hol', d => !ukShut(d)), uk = poolOf(fx, 'hol', ukShut), eve = poolOf(fx, 'eve'), ukOf = p => p && { days: p.days, from: p.from, level: p.level, a: p.a, span: p.span, sure: p.sure, over: p.over, usual: p.usual };
  if (hol && uk) hol.uk = ukOf(uk);
  for (const r of fx){ if (r.hol) r.hol = hol ? hol.rows[r.label] : null; if (r.eve) r.eve = eve ? eve.rows[r.label] : null; }
  for (const p of [hol, eve]) if (p) delete p.rows;
  return { hol, eve };
}

// ---- the table ---------------------------------------------------------------------------------------------------------
// What the page reads. Hours are minutes on the row's own clock (New York's for the US indices), a release day's hour and
// profile on the release's own (at; rel gives each kind's zone and minute, dates its days to come); a start beside the
// hour is named only where it won a fifth of the resamples.
const slimRow = r => ({ label: r.label, cls: r.cls, clock: r.clock, session: r.session, hours: r.hours, hour: r.hour, x: r.x, days: r.days, since: r.ch[15].from, lent: r.lent,
  next: { hour: r.next.hour, x: r.next.x, r: r.next.r, ahead: r.next.ahead, lost: r.next.lost, level: r.next.level || undefined, top: r.next.top && [r.next.top[0], r.next.top[1], r.next.top[3], r.next.top[4]] }, beside: r.beside.won >= 0.2 ? [r.beside.hour, r.beside.x] : undefined,
  busiest: [r.busiest.p, r.busiest.chance], med: r.busiest.med, rest: r.busiest.rest, under: r.busiest.under, before: r.before, hol: r.cls === 'Gold' ? r.hol : undefined, eve: r.cls === 'Gold' ? r.eve : undefined, ch: Object.fromEntries(CHARTS.map(c => [c, [r.ch[c].x, r.ch[c].before]])), share: Object.fromEntries(CHARTS.map(c => [c, [r.ch[c].share, r.ch[c].shareAv]])), rng: [r.ch[2].rng, r.ch[2].rngAv], day24: r.day24 ? r.day24.here : undefined,
  ev: Object.fromEntries(Object.entries(r.ev).filter(([k, e]) => e && e.moves).map(([k, e]) => [k, { at: e.at, x: e.x, usual: e.usual, n: e.n, nb: e.nb, from: e.from, busier: e.busier, top: e.top, prof: e.prof.map(v => Math.round(v * 100)) }])), prof: r.prof.map(v => v == null ? null : Math.round(v * 100)) });
const slimPool = p => p && { days: p.days, from: p.from, level: p.level, a: p.a, b: p.b, span: p.span, over: p.over, usual: p.usual, ordinary: p.ordinary, keep: p.keep };
const slim = T => ({ built: T.built, from: T.from, to: T.to, rel: T.rel, dates: T.dates, rows: T.rows.map(slimRow), gap: T.gap, hol: T.hol && Object.assign(slimPool(T.hol), { uk: T.hol.uk && { days: T.hol.uk.days, from: T.hol.uk.from, level: T.hol.uk.level, a: T.hol.uk.a, span: T.hol.uk.span, over: T.hol.uk.over, usual: T.hol.uk.usual } }), eve: slimPool(T.eve) });
function writeLiteral(T){
  const file = path.join(R.ROOT, 'index.html'), html = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), line = 'const ACTIVE = ' + JSON.stringify(slim(T)) + ';', re = /^const ACTIVE = \{.*\};$/m;
  if (!re.test(html)){ console.log('index.html has no ACTIVE literal (a line "const ACTIVE = {...};"): left alone'); return 0; }
  fs.writeFileSync(file, html.replace(re, () => line)); return line.length;
}
async function build(){
  const list = flags.sym ? String(flags.sym).split(',').map(s => s.trim()) : LABELS, jobs = +(flags.jobs || 5), rows = new Map(), q = list.slice(), t0 = Date.now(), out = typeof flags.out === 'string' ? flags.out : null;
  for (const l of list) if (!LABELS.includes(l)) throw new Error(`no such index or pair: ${l} (${LABELS.join(', ')})`);
  if (flags.out === true) throw new Error('--out needs a folder'); if (flags.sym && !flags.dry && !out) throw new Error('--sym needs --dry or --out <dir>: data/hour_table.json would lose the other rows'); if (out) fs.mkdirSync(out, { recursive: true });
  await Promise.all(Array.from({ length: Math.min(jobs, q.length) }, async () => { while (q.length){ const label = q.shift(), t1 = Date.now();
    await new Promise((ok, no) => { const c = cp.spawn(process.execPath, ['--max-old-space-size=6000', __filename, 'row', '--label', label, '--boot', String(BOOT)], { stdio: ['ignore', 'pipe', 'inherit'] }); let s = ''; c.stdout.on('data', x => s += x);
      c.on('close', code => { if (code) return no(new Error(`${label}: exit ${code}`)); const r = JSON.parse(s.slice(s.indexOf('{'))); rows.set(label, r); console.log(`${line(r)} | ${((Date.now() - t1) / 1000).toFixed(0)} s`); ok(); }); }); } }));
  const T = { built: new Date().toISOString().slice(0, 10), ma: 'sma20', th: Object.fromEntries(CHARTS.map(c => [c, S.TH[c]])), from: FROM, to: list.map(l => rows.get(l).ch[15].to).sort().pop(), boot: BOOT, blockDays: BLOCK, rows: list.map(l => rows.get(l)) }; T.gap = gapOf(T.rows); Object.assign(T, pools(T.rows));
  const keys = KINDS.filter(k => T.rows.some(r => r.ev[k] && r.ev[k].moves)); T.rel = Object.fromEntries(keys.map(k => [k, { tz: rel().kinds[k].tz, t: rel().kinds[k].t }])); T.dates = ahead(T.to, keys);
  // Per kind its clock, its era and its days to the table's last day, and those read (the lists run on into the dates to come).
  { const end = dayNum(T.to), past = d => d <= end; T.kinds = Object.fromEntries(KINDS.map(k => { const o = rel().kinds[k]; return [k, { tz: o.tz, t: o.t, from: o.from, days: [...o.at.keys()].filter(past).length, read: [...o.read].filter(past).length }]; })); }
  console.log(`${list.length} instruments, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  // A chart that lacks a run of the last 120 days the other charts read has lost bars: a history not fetched to date, IG's
  // daily file behind the history (the audit reads it), or a hole in a feed (CLAUDE.md §14.6).
  { const last = dayNum(T.rows.flatMap(r => CHARTS.map(c => r.ch[c].to)).sort().pop()); for (const r of T.rows) for (const c of CHARTS){ const runs = (r.miss[c] || []).filter(x => last - dayNum(x[1]) <= 120); if (runs.length) console.log(`warning: ${r.label}'s ${c}-minute chart lacks ${runs.map(x => `${x[0]} to ${x[1]} (${x[2]} days)`).join(', ')}, which another chart reads`); } }
  if (flags.dry) return; fs.writeFileSync(path.join(out || path.join(R.ROOT, 'data'), 'hour_table.json'), JSON.stringify(T) + '\n');
  if (!out) console.log(`data/hour_table.json written; ACTIVE literal ${writeLiteral(T)} characters`);
}
const f2 = x => x == null ? '-' : x.toFixed(2), pct = x => x == null ? '-' : Math.round(x * 100) + '%';
const clk = r => r.clock === 'ny' ? ' NY' : r.clock === 'ny5' ? ' NY+5' : ' UK';
const line = r => `${r.label.padEnd(12)} ${hhmm(r.hour)}${clk(r)} x${f2(r.x)} | next ${hhmm(r.next.hour)} x${f2(r.next.x)}, lead ${f2(r.next.r)} (${f2(r.next.lo)}-${f2(r.next.hi)}; by year ${f2(r.next.ylo)}-${f2(r.next.yhi)}), ahead in ${r.next.ahead.join(' of ')} years${r.next.lost.length ? ` (not ${r.next.lost.join(', ')})` : ''}${r.next.level ? ' LEVEL' : ''}${r.next.top ? ` (in place of the runner-up by reading, ${hhmm(r.next.top[0])} x${f2(r.next.top[1])}, which it beat in ${r.next.top[3]} of ${r.next.top[4]} years)` : ''} | won by it ${pct(r.sure)}, within 30 min ${pct(r.near)}, beside it ${hhmm(r.beside.hour)} x${f2(r.beside.x)} ${pct(r.beside.won)} | busiest ${pct(r.busiest.p)} of days (chance ${pct(r.busiest.chance)}) | ${CHARTS.map(c => r.ch[c].days).join('/')} days`;
function print(){
  if (flags.out === true) throw new Error('--out needs a folder');
  const T = JSON.parse(fs.readFileSync(path.join(flags.out || path.join(R.ROOT, 'data'), 'hour_table.json'), 'utf8')), L = r => r.label.padEnd(12), head = s => console.log('\n' + s), of = c => T.rows.filter(r => r.cls === c), span = (a, f = f2) => `${f(Math.min(...a))} to ${f(Math.max(...a))}`, away = (r, m) => { const g = Math.abs(m - r.hour); return round(r.cls) ? Math.min(g, 1440 - g) : g; };
  console.log(`built ${T.built}, ${T.from} to ${T.to}, ${T.boot} resamples of ${T.blockDays}-day blocks; ordinary days; hours on the New York clock for the US indices, New York's five hours on (NY+5, London's in ordinary weeks) for gold and wheat, the UK clock for the rest`);
  for (const r of T.rows) console.log(line(r));
  head('the rivals tried: every start clear of the hour reading 90% of the runner-up or more; its multiple, the lower bounds of the hour\'s lead over it (resampled / by year), the years the hour beat it'); for (const r of T.rows) if (r.next.tried) console.log(L(r), r.next.tried.map(t => `${hhmm(t[0])} x${f2(t[1])} ${f2(t[2])}/${f2(t[3])} ${t[4]} of ${t[5]}${t[2] <= 1 || t[3] <= 1 ? ' level' : ''}`).join(' | '));
  head('by chart: the hour each picks by itself, and the chosen hour on it'); for (const r of T.rows) console.log(L(r), CHARTS.map(c => `${c}m ${hhmm(r.ch[c].hour)}, chosen x${f2(r.ch[c].x)}`).join(' | '));
  head('the trending share: in the hour / over the session, and how long after the hour it peaks'); for (const r of T.rows) console.log(L(r), CHARTS.map(c => `${c}m ${pct(r.ch[c].share)} / ${pct(r.ch[c].shareAv)}, peak ${pct(r.ch[c].shareTop)} at ${hhmm(r.ch[c].shareHour)} (${r.ch[c].shareHour - r.hour} min)`).join(' | '));
  head('the part of the hour\'s activity that belongs to trends confirmed before it began'); for (const c of ['Europe', 'US', 'FX', 'Gold', 'Wheat']) if (of(c).length) console.log(c.padEnd(12), `together ${pct(avg(of(c).map(r => r.before)))} (${span(of(c).map(r => r.before), pct)}) |`, CHARTS.map(k => `${k}m ${pct(avg(of(c).map(r => r.ch[k].before)))}`).join(', '));
  head('other readings: all the ground / what the trends confirmed in the hour go on to cover / trending share / plain range / capped at the 95th percentile'); for (const r of T.rows) console.log(L(r), ['trav', 'conf', 'share', 'rng', 'capped'].map(k => `${k} ${hhmm(r.alt[k].hour)} x${f2(r.alt[k].x)} (here x${f2(r.alt[k].here)})`).join(' | '));
  head('with the release days left in'); for (const r of T.rows) console.log(L(r), `${hhmm(r.alt.every.hour)} x${f2(r.alt.every.x)}, next ${hhmm(r.alt.every.next)}; the lead over ${hhmm(r.next.hour)} ${f2(r.alt.every.lead)} (ordinary days ${f2(r.next.r)}), ${r.alt.every.days} days`);
  { const p = pooled(T.rows, r => r.conf), q = pooled(T.rows, r => r.win); if (p) head(`the pairs together: activity ${hhmm(q.a[0])} x${f2(q.a[1])}, ${hhmm(q.b[0])} x${f2(q.b[1])}; the trends confirmed in an hour go furthest at ${hhmm(p.a[0])} x${f2(p.a[1])}, against x${f2(p.P[60])} at 15:00: ${f2(p.a[1] / p.P[60])} times`); }
  head('by year: the best hour (what the chosen one kept of it, its lead over the runner-up)'); for (const r of T.rows) console.log(L(r), Object.entries(r.years).map(([y, v]) => `${y} ${hhmm(v.hour)} (${pct(v.kept)}, ${f2(v.lead)})`).join('  '));
  head('the hour chosen on the years before, tried on the year after: its share of that year\'s best hour / the runner-up\'s / one hour for the class / an average hour\'s; how often it fell within 30 minutes of the best'); for (const c of [null, 'Europe', 'US', 'FX', 'Gold', 'Wheat']){ const w = (c ? of(c) : T.rows).flatMap(r => r.walk); if (w.length) console.log((c || 'all').padEnd(12), `${w.length} instrument-years: ${[2, 3, 4, 5].map(i => pct(avg(w.map(x => x[i])))).join(' / ')}; ${pct(avg(w.map(x => x[6])))}`); }
  if (T.gap){ const p = pooled(T.rows, r => r.gap.win), q = pooled(T.rows, r => r.win); head(`the clock-gap weeks (${T.gap.days} days), the pairs together on the UK clock: ${p.P.map((v, j) => [v, j]).sort((a, b) => b[0] - a[0]).slice(0, 6).map(([v, j]) => hhmm(j * STEP) + ' x' + f2(v)).join(', ')}; 12:30 x${f2(p.P[50])}, 13:30 x${f2(p.P[54])}, 14:00 x${f2(p.P[56])}, 15:00 x${f2(p.P[60])}; all weeks 13:30 x${f2(q.P[54])}, 15:00 x${f2(q.P[60])}`); }
  // Gold and wheat keep New York's clock five hours on, an hour ahead of London's in the clock-gap weeks: their hour there,
  // against the start an hour later on their clock, which is where London's clock would have put it.
  for (const r of T.rows.filter(r => r.clock === 'ny5' && r.gap)){ const st = starts(r.cls), w = r.gap.win, at = m => w[st.indexOf(m)], uk = m => hhmm((m + 1380) % 1440), b = best(w);
    head(`${r.label} in the clock-gap weeks (${r.gap.days} days), on its own clock, an hour ahead of London's then: best ${hhmm(st[b])} x${f2(w[b])} (${uk(st[b])} UK); its hour ${hhmm(r.hour)} x${f2(at(r.hour))} (${uk(r.hour)} UK), against ${hhmm(r.hour + 60)} x${f2(at(r.hour + 60))} (${uk(r.hour + 60)} UK), where London's clock would have put it`); }
  const pool = (name, h, who = 'the pairs together') => `${name} (${h.days} days since ${h.from}), ${who}: such a day holds x${f2(h.level)} of an ordinary day's ground; best ${hhmm(h.a[0])} x${f2(h.a[1])} of its own average hour (won ${pct(h.sure)} of the resamples${h.span && h.span[1] > h.span[0] ? `; every start from ${hhmm(h.span[0])} to ${hhmm(h.span[1])} within a twentieth of it, the lowest x${f2(h.span[2])}` : ''})${h.b ? `, then ${hhmm(h.b[0])} x${f2(h.b[1])}` : ''}; ${hhmm(h.a[0])} against the usual hour${who === 'the pairs together' ? 's' : ''} ${f2(h.over[0])} (${f2(h.over[1])}-${f2(h.over[2])}); the usual hours held x${f2(h.usual[0])} (${f2(h.usual[1])}-${f2(h.usual[2])}) of an ordinary day's average hour${h.ordinary ? `, against x${f2(h.ordinary)} on an ordinary day` : ''}${h.keep ? `; the usual hour keeps its place on ${h.keep.map(k => k[0] + ' x' + f2(k[1])).join(', ') || 'none'}` : ''}`;
  if (T.hol){ head(pool("New York's market holidays with London open", T.hol)); console.log(T.rows.filter(r => r.hol && r.cls === 'FX').map(r => `${r.label} ${hhmm(r.hour)} x${f2(r.hol.usual)}, ${hhmm(T.hol.a[0])} x${f2(r.hol.there)}`).join(' | ')); if (T.hol.uk) head(pool('and with London shut as well', T.hol.uk)); }
  if (T.eve){ head(pool('Christmas Eve', T.eve)); console.log(T.rows.filter(r => r.eve && r.cls === 'FX').map(r => `${r.label} ${hhmm(r.hour)} x${f2(r.eve.usual)}, ${hhmm(T.eve.a[0])} x${f2(r.eve.there)}`).join(' | ')); }
  for (const r of T.rows.filter(r => r.cls === 'Gold')){ const u = (name, o) => o && o.days ? `${name}: ${o.days} days since ${o.from}, ${hhmm(r.hour)} held x${f2(o.x)} (${f2(o.lo)}-${f2(o.hi)}), median x${f2(o.med)}, of an ordinary day's average hour, against x${f2(r.x)} on an ordinary day` : `${name}: too few days`;
    head(`${r.label}'s own hour on the days that differ, wherever it reads on all three charts`); console.log(u("New York's market holidays with London open", r.hol)); console.log(u('and with London shut as well', r.hol && r.hol.uk)); console.log(u('Christmas Eve', r.eve)); }
  head('by weekday: the best hour (and the chosen one)'); for (const r of T.rows) console.log(L(r), r.wd.map((v, i) => `${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'][i]} ${hhmm(v.hour)} x${f2(v.x)} (x${f2(v.here)})`).join('  '));
  // The release days: per kind its clock, the first day read and the days read, then every row it was read on; why: what
  // keeps a release hour that clears 1 from moving the row's (its own hour, the two heaviest days, the halves apart).
  { const kinds = T.kinds || Object.fromEntries([...new Set(T.rows.flatMap(r => Object.keys(r.ev)))].map(k => [k, null]));
    head(`release days: each kind on its own clock, read from the day its time last changed; per row the hour, its multiple against the usual hour's on the same days, the ratio with its 95% interval, the same without the two days that weigh most on it, the days and the share of them on which the release hour was the busier, and since ${T.from.slice(0, 4)}`);
    for (const [k, K] of Object.entries(kinds)){ const mv = T.rows.filter(r => r.ev[k] && r.ev[k].moves).map(r => r.label);
      console.log(`${k}${K ? ` (${hhmm(K.t)} ${K.tz}, from ${K.from}, ${K.read} of ${K.days} days read)` : ''}: ${mv.length ? 'moves ' + mv.join(', ') : 'moves no hour'}`);
      for (const r of T.rows){ const e = r.ev[k]; if (!e) continue; const why = e.moves ? 'MOVES' : e.own ? 'its own hour' : !(e.lo > 1) ? '' : !(e.d2.lo > 1) ? 'not without two days' : !e.held ? 'halves apart' : '';
        console.log(`   ${L(r)} ${hhmm(e.at)} x${f2(e.x)} / x${f2(e.usual)}, ${f2(e.r)} (${f2(e.lo)}-${f2(e.hi)}), without ${e.d2.days.join(' ')} ${f2(e.d2.r)} (${f2(e.d2.lo)}-${f2(e.d2.hi)}), ${pct(e.busier)} of ${e.nb} days since ${e.from.slice(0, 4)}${e.tried > 1 ? `, halves ${e.halves.map(hhmm).join(' ')}` : ''}; since ${T.from.slice(0, 4)} ${f2(e.since.r)} (${f2(e.since.lo)}-${f2(e.since.hi)})${why ? ' ' + why : ''}`); } }
    for (const r of T.rows) if (r.drop){ const still = r.drop.filter(k => !(r.ev[k] && r.ev[k].moves)); console.log(L(r), `its ordinary days without the ${r.drop.join(', ')} days${still.length ? ` (${still.join(', ')} no longer moving it)` : ''}`); } }
  head('the day behind the average: the hour on the median day (another whole hour on its own), and the share of days it held less than an average hour\'s worth; the days counted, Monday to Friday'); for (const r of T.rows) console.log(L(r), `x${f2(r.busiest.med)} (x${f2(r.busiest.rest)}) of x${f2(r.x)}, under x1 on ${pct(r.busiest.under)} of ${r.busiest.days} days (${r.busiest.wdays.join('/')})`);
  for (const c of ['Europe', 'US', 'FX', 'Gold', 'Wheat']) if (of(c).length) console.log(c.padEnd(12), `median day x${f2(avg(of(c).map(r => r.busiest.med)))}, another hour's x${f2(avg(of(c).map(r => r.busiest.rest)))}; under x1 on ${pct(avg(of(c).map(r => r.busiest.under)))} of days`);
  head('an index against the whole 24 hours'); for (const r of T.rows) if (r.day24) console.log(L(r), `best ${hhmm(r.day24.hour)} x${f2(r.day24.x)}, its cash hour x${f2(r.day24.here)}`);
  head('in daily ATRs, per hour and day: activity (average hour), all the ground (average hour), median range (average hour)'); for (const r of T.rows) console.log(L(r), CHARTS.map(c => { const v = r.ch[c]; return `${c}m ${v.post.toFixed(3)} (${v.postAv.toFixed(3)}), ${v.trav.toFixed(3)} (${v.travAv.toFixed(3)}), ${v.rng.toFixed(3)} (${v.rngAv.toFixed(3)})`; }).join(' | '));
  head("IG's bars against the history's on the days both hold"); for (const r of T.rows) console.log(L(r), Object.entries(r.ig).map(([c, v]) => `${c}m ${v.days} days, level x${v.level}, hours' correlation ${v.r}, best ${hhmm(v.hist)} / ${hhmm(v.ig)}`).join(' | ') || 'none', `| IG's days in the table ${CHARTS.map(c => r.ch[c].ig).join('/')}`);
  { const O = T.rows.filter(r => CHARTS.every(c => r.ch[c].hour === r.hour)), far = T.rows.flatMap(r => r.wd.map((v, i) => [r, v, i]).filter(([, v]) => away(r, v.hour) > 30)); head(`all three charts pick the same hour on ${O.length} of ${T.rows.length} rows; a weekday's best hour lies more than 30 minutes away on ${far.length}: ${far.map(([r, v, i]) => `${r.label} ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'][i]} ${hhmm(v.hour)}`).join(', ')}`); }
}
module.exports = { CHARTS, LABELS, SESSION, PAUSE, SHUT, shut, MIN_EV, EV_SEED, FIXED, GOLD, WHEAT, NATIVE, NO_IG, ROLLS, ROLL_AT, cbotRows, round, offOf, bridgeFor, pauseFor, LEND, NEED, NEEDQ, NIGHT, FULL, FROM, EV_FROM, HF, W, clockGap, clsOf, clockOf, starts, counts, closedDay, usHol, eveDay, ukShut, releases, rel, ahead, KINDS, KIND, wallOf, instantOf, lend, sources, quarters, hoursOf, dayHours, index, qmeans, best, resample, yearly, events, rowOf, poolOf, pools, slim, hhmm };
if (require.main === module){
  const go = async () => { if (args[0] === 'row') process.stdout.write(JSON.stringify(rowOf(flags.label))); else if (args[0] === 'print') print(); else if (args[0] && !args[0].startsWith('--')) throw new Error(`no such command: ${args[0]}`); else await build(); };
  go().catch(e => { console.error(e.message); process.exit(1); });
}
