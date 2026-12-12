#!/usr/bin/env node
// US market holidays on the day charts: how large and how many the trends were, against ordinary days.
//
//   node tools/range_holidays.js [--from 2019-01-01] [--check]
//
// The holidays are Ranges.usHoliday's (ranges.js): the NYSE's full-day holidays on which IG's index CFDs and FX
// still quote - Martin Luther King Day, Presidents' Day, Memorial Day, Juneteenth (from 2022), Independence Day,
// Labor Day, Thanksgiving. The trends are the study's own records (data/ranges/<key>_m<ch>.json and .bin, the
// history's files: histdata's, and Dukascopy's for Wall Street; IG's recent weeks are left out so that no day is
// counted twice), read only. For trends confirmed 08:00-21:00 UK:
//   size  - each holiday trend's range (wick to wick, in that day's ATRs) over the mean range of the trends
//           confirmed in the same UK hour on the ordinary valid days, averaged over the holiday trends;
//   a day - trends a holiday against trends an ordinary valid day, per instrument, averaged over the class.
// The pages print the two ratios per class (ranges.js HOLIDAY) and never apply them (CLAUDE.md section 13.4).
// --check compares the calendar rule with the dated list the figures of 12 Dec 2026 were first measured on.
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), DIR = path.join(ROOT, 'data', 'ranges');
const { Ranges } = require(path.join(ROOT, 'ranges.js'));
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const FROM = arg('--from') || '2019-01-01', CHS = ['15', '5', '2'];
const dayNo = iso => Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000), isoOf = d => new Date(d * 86400000).toISOString().slice(0, 10);

if (process.argv.includes('--check')){
  const LIST = ['2019-01-21', '2019-02-18', '2019-05-27', '2019-07-04', '2019-09-02', '2019-11-28', '2020-01-20', '2020-02-17', '2020-05-25', '2020-07-03', '2020-09-07', '2020-11-26',
    '2021-01-18', '2021-02-15', '2021-05-31', '2021-07-05', '2021-09-06', '2021-11-25', '2022-01-17', '2022-02-21', '2022-05-30', '2022-06-20', '2022-07-04', '2022-09-05', '2022-11-24',
    '2023-01-16', '2023-02-20', '2023-05-29', '2023-06-19', '2023-07-04', '2023-09-04', '2023-11-23', '2024-01-15', '2024-02-19', '2024-05-27', '2024-06-19', '2024-07-04', '2024-09-02', '2024-11-28',
    '2025-01-20', '2025-02-17', '2025-05-26', '2025-06-19', '2025-07-04', '2025-09-01', '2025-11-27', '2026-01-19', '2026-02-16', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26'];
  const rule = []; for (let d = dayNo('2019-01-01'); d <= dayNo('2026-12-31'); d++) if (Ranges.usHoliday(isoOf(d))) rule.push(isoOf(d));
  const miss = LIST.filter(x => !rule.includes(x)), extra = rule.filter(x => !LIST.includes(x));
  console.log(`calendar rule: ${rule.length} days 2019-2026 against the list's ${LIST.length}; missing ${miss.join(', ') || 'none'}; extra ${extra.join(', ') || 'none'}`);
  process.exit(miss.length || extra.length ? 1 : 0);
}

const rows = Ranges.D.rows.filter(r => r.cls), out = {};
for (const ch of CHS){
  const pooled = {};
  for (const f of fs.readdirSync(DIR).filter(f => f.endsWith(`_m${ch}.json`) && !/_(ig|yh)_m/.test(f))){
    const meta = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')), r = rows.find(x => x.label === meta.label);
    if (!r) continue;
    const buf = fs.readFileSync(path.join(DIR, f.replace(/\.json$/, '.bin'))), nc = meta.cols.length, n = buf.length / (8 * nc);
    const col = name => meta.cols.indexOf(name), get = (i, c) => buf.readDoubleLE((i * nc + c) * 8);
    const cPO = col('pO'), cPX = col('pX'), cATR = col('atr'), cMin = col('ukMin'), cDay = col('ukDay');
    const valid = new Set(meta.validDays), first = Math.max(dayNo(FROM), meta.validDays[0]), last = meta.validDays[meta.validDays.length - 1];
    const hol = new Set(); for (let d = first; d <= last; d++) if (Ranges.usHoliday(isoOf(d))) hol.add(d);
    const hs = new Float64Array(24), hn = new Float64Array(24), list = [];
    for (let i = 0; i < n; i++){
      const d = get(i, cDay), m = get(i, cMin), a = get(i, cATR);
      if (d < first || d > last || !(a > 0) || m < 480 || m >= 1260) continue;
      const h = Math.floor(m / 60), x = Math.abs(get(i, cPX) - get(i, cPO)) / a;
      list.push([d, h, x]);
      if (!hol.has(d) && valid.has(d)){ hs[h] += x; hn[h]++; }
    }
    let nh = 0, rel = 0, no = 0; const ordDays = meta.validDays.filter(d => d >= first && !hol.has(d)).length;
    for (const [d, h, x] of list){ if (hol.has(d)){ if (hn[h] > 0){ nh++; rel += x / (hs[h] / hn[h]); } } else if (valid.has(d)) no++; }
    if (!hol.size || !ordDays) continue;
    const P = pooled[r.cls] = pooled[r.cls] || { nh: 0, rel: 0, perH: 0, perO: 0, k: 0, days: hol.size, valid: 0, hd: 0 };
    P.nh += nh; P.rel += rel; P.perH += nh / hol.size; P.perO += no / ordDays; P.k++; P.hd += hol.size;
    P.valid += [...hol].filter(d => valid.has(d)).length;
  }
  for (const [cls, P] of Object.entries(pooled)){
    const size = P.rel / P.nh, perDay = (P.perH / P.k) / (P.perO / P.k);
    (out[cls] = out[cls] || {})[ch] = [+size.toFixed(2), +perDay.toFixed(2)];
    console.log(`${ch.padStart(2)}-minute ${cls.padEnd(6)}: size x${size.toFixed(2)} hour for hour (${P.nh} holiday trends, ${P.k} instruments); ${(P.perH / P.k).toFixed(2)} trends a holiday against ${(P.perO / P.k).toFixed(2)} an ordinary day = x${perDay.toFixed(2)}; holidays the study counts as valid days ${P.valid} of ${P.hd}`);
  }
}
console.log('\nranges.js HOLIDAY = ' + JSON.stringify(out) + ';');
