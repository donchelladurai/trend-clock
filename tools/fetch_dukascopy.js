#!/usr/bin/env node
// Download 1-minute BID candles from the Dukascopy datafeed, one file per weekday, newest first.
//
//   node tools/fetch_dukascopy.js USA30IDXUSD 2013-01-01 2026-12-11 data [--conc 2] [--rounds 40]
//
// The same files tools/fetch_dukascopy.py writes (data/duka_<SYMBOL>_<YYYY-MM-DD>.bi5, raw LZMA; an empty
// file marks a day the feed answered 404 for), so tools/duka2bars.py and tools/duka2m1.py read either.
// This one exists for long histories: it skips Saturdays and Sundays, runs a few requests at a time, walks
// from the newest missing day back to the oldest so that whatever a run manages is a contiguous recent
// history, and keeps going round the days that failed (Dukascopy answers long runs of 503s and timeouts,
// then recovers) until every day is on disk or the rounds are used up. Re-running skips what is on disk.
// The month in the URL is zero-based (January is 00).
'use strict';
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2), flags = {};
const pos = []; for (let i = 0; i < args.length; i++){ if (args[i].startsWith('--')){ flags[args[i].slice(2)] = args[i + 1]; i++; } else pos.push(args[i]); }
const [sym, from, to, dir = 'data'] = pos;
if (!sym || !from || !to){ console.error('usage: fetch_dukascopy.js <SYMBOL> <from YYYY-MM-DD> <to YYYY-MM-DD> [dir] [--conc 2] [--rounds 40]'); process.exit(1); }
const CONC = +(flags.conc || 2), ROUNDS = +(flags.rounds || 40), TIMEOUT = 30000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const DAY = 86400000, d0 = Date.parse(from + 'T00:00:00Z'), d1 = Date.parse(to + 'T00:00:00Z');
const fileOf = iso => path.join(dir, `duka_${sym}_${iso}.bi5`);
let days = [];
for (let t = d1; t >= d0; t -= DAY){ const wd = new Date(t).getUTCDay(); if (wd === 0 || wd === 6) continue; const iso = new Date(t).toISOString().slice(0, 10); if (!fs.existsSync(fileOf(iso))) days.push(iso); }
console.log(`${sym}: ${days.length} weekdays to fetch, ${to} back to ${from}`);
let got = 0, none = 0, slow = 0;
async function one(iso){
  const [y, m, d] = iso.split('-');
  const url = `https://datafeed.dukascopy.com/datafeed/${sym}/${y}/${String(+m - 1).padStart(2, '0')}/${d}/BID_candles_min_1.bi5`;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(TIMEOUT) });
    if (res.status === 404){ fs.writeFileSync(fileOf(iso), Buffer.alloc(0)); none++; return true; }
    if (res.status !== 200){ slow++; return false; }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(fileOf(iso), buf); got++; return true;
  } catch (e){ slow++; return false; }
}
(async () => {
  fs.mkdirSync(dir, { recursive: true });
  for (let round = 1; round <= ROUNDS && days.length; round++){
    const failed = []; let next = 0, streak = 0;
    const worker = async () => { while (next < days.length){ const iso = days[next++]; const ok = await one(iso);
      if (ok){ streak = 0; await sleep(700); } else { failed.push(iso); streak++; await sleep(Math.min(60000, 3000 * streak)); } } };
    await Promise.all(Array.from({ length: CONC }, worker));
    failed.sort().reverse();
    console.log(`round ${round}: ${got} files, ${none} empty days, ${failed.length} still missing` + (failed.length ? ` (${failed[failed.length - 1]} … ${failed[0]})` : ''));
    days = failed; if (days.length) await sleep(120000);
  }
  console.log(days.length ? `NOT FETCHED (re-run to retry): ${days.length} days, ${days[days.length - 1]} … ${days[0]}` : `DONE ${sym}`);
})();
