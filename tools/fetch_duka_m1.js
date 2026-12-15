#!/usr/bin/env node
// Dukascopy's 1-minute BID candles from the chart endpoint of its web charts, straight into a minute file of the layout
// tools/duka2m1.py writes ([utc minute, o, h, l, c] rows in time order), for the range study and the most active hours:
//
//   node tools/fetch_duka_m1.js USA30IDXUSD 2020-03-01 2026-12-15 data/usa30_m1.json
//   node tools/fetch_duka_m1.js DEUIDXEUR 2020-05-20 2023-12-11 data/deu40_m1.json
//   node tools/fetch_duka_m1.js EURUSD 2023-02-01 2023-08-12 data/eurusd_duka_m1.json
//
// The same minutes as the datafeed's day files (tools/fetch_dukascopy.js, then tools/duka2m1.py), about thirty thousand a
// request where the datafeed gives one day a request and throttles long runs: a history of years takes minutes. Checked
// on 15 Dec 2026 against the datafeed's files: EUR/USD, 104 days of 2023, all 145,177 minutes the same to the last digit;
// Wall Street, 43 days of 2020-22, one open of 56,693 minutes different by 0.004%; Germany 40, five days of November
// 2023, the same but for three minutes of the US CPI print of 14 Nov. The endpoint pads no closed market (a flat minute
// at zero volume would be dropped, as duka2m1.py drops the datafeed's). The symbol is the datafeed's (EURUSD,
// USA30IDXUSD, DEUIDXEUR) or the chart's own (EUR/USD, USA30.IDX/USD).
//
// The minutes are put together with the file's own, if it exists, and the file's stand where both have one: a run adds
// what the file lacks and never rewrites a minute (delete the file to fetch it afresh). A request that fails six times
// ends the run; what came before it is written, the minute it stopped at is named and the exit code is 1, so a re-run
// over the rest finishes the job. Unofficial and undocumented, like the datafeed: it may change or block at any time.
'use strict';
const fs = require('fs');
const [sym, from, to, out] = process.argv.slice(2);
if (!sym || !/^\d{4}-\d\d-\d\d$/.test(from || '') || !/^\d{4}-\d\d-\d\d$/.test(to || '') || !out){
  console.error('usage: fetch_duka_m1.js <SYMBOL> <from YYYY-MM-DD> <to YYYY-MM-DD, not included> <out.json>'); process.exit(2); }
const INS = sym.includes('/') ? sym : /^([A-Z0-9]+)IDX([A-Z]{3})$/.test(sym) ? sym.replace(/^([A-Z0-9]+)IDX([A-Z]{3})$/, '$1.IDX/$2') : /^[A-Z]{6}$/.test(sym) ? sym.slice(0, 3) + '/' + sym.slice(3) : null;
if (!INS){ console.error(`fetch_duka_m1.js: cannot read the symbol ${sym}`); process.exit(2); }
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';
const REF = 'https://freeserv.dukascopy.com/2.0/?path=chart/index&showUI=true', PAUSE = 2500, TRIES = 6, WEEK = 7 * 86400000;
const sleep = ms => new Promise(r => setTimeout(r, ms)), iso = ms => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
let requests = 0;
// Up to 30,000 candles from ts on, as [ms, o, h, l, c, volume]; null after six failures.
async function get(ts){
  const url = 'https://freeserv.dukascopy.com/2.0/index.php?path=chart%2Fjson3&splits=true&stocks=true&time_direction=N' +
    `&timestamp=${ts}&interval=1MIN&offer_side=B&instrument=${encodeURIComponent(INS)}&limit=30000&jsonp=_callbacks____1`;
  for (let k = 1; k <= TRIES; k++){
    requests++;
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Referer: REF }, signal: AbortSignal.timeout(60000) });
      if (res.status === 200){ const s = await res.text(), a = s.indexOf('('), b = s.lastIndexOf(')'); const v = JSON.parse(s.slice(a + 1, b)); if (Array.isArray(v)) return v; console.log(`${INS}: an answer that is not a list (${s.slice(0, 80)})`); }
      else console.log(`${INS}: status ${res.status} at ${iso(ts)}`);
    } catch (e){ console.log(`${INS}: ${e.message} at ${iso(ts)}`); }
    await sleep(8000 * k);
  }
  return null;
}
(async () => {
  const t0 = Date.parse(from + 'T00:00:00Z'), t1 = Date.parse(to + 'T00:00:00Z'), got = new Map(); let ts = t0, stopped = null, flat = 0;
  while (ts < t1){
    const a = await get(ts); if (!a){ stopped = ts; break; }
    let last = ts;
    for (const r of a){ const [ms, o, h, l, c, v] = r; if (!(ms >= t0 && ms < t1) || !(o > 0)) continue; if (v === 0 && o === h && h === l && l === c){ flat++; continue; } got.set(ms / 60000, [ms / 60000, o, h, l, c]); if (ms > last) last = ms; }
    ts = a.length < 2 || last <= ts ? ts + WEEK : last + 60000;   // nothing ahead within reach: a week on
    await sleep(PAUSE);
  }
  let had = 0, added = 0; const rows = new Map();
  if (fs.existsSync(out)){ for (const r of JSON.parse(fs.readFileSync(out, 'utf8'))){ rows.set(r[0], r.slice(0, 5)); had++; } }
  for (const [m, r] of got) if (!rows.has(m)){ rows.set(m, r); added++; }
  const all = [...rows.values()].sort((x, y) => x[0] - y[0]), days = new Set([...got.keys()].map(m => Math.floor(m / 1440)));
  fs.writeFileSync(out, JSON.stringify(all));
  console.log(`${INS}: ${got.size} minutes on ${days.size} days ${from} to ${to}` + (got.size ? ` (${iso([...got.keys()].reduce((x, y) => Math.min(x, y)) * 60000)} to ${iso([...got.keys()].reduce((x, y) => Math.max(x, y)) * 60000)})` : '') +
    `, ${flat} flat placeholders dropped, ${requests} requests; ${out}: ${had} minutes before, ${added} added, ${all.length} now`);
  if (stopped !== null){ console.log(`${INS}: stopped at ${iso(stopped)} after ${TRIES} failures; re-run from ${new Date(stopped).toISOString().slice(0, 10)} for the rest`); process.exit(1); }
})();
