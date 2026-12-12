#!/usr/bin/env node
// Every figure CLAUDE.md section 13 cites about the trend-range table, printed from data/range_table.json (the
// RANGE_DATA literal in ranges.js plus the diagnostics only the record keeps) and the study's side files in
// data/ranges/. A refresh of the table is a diff against this output, as tools/board_stats.js is for the board.
//
//   node tools/range_stats.js [--ch 5] [--rows] [--deep]
//
// --ch     one chart (15, 5, 2, 30, 60 or 240) instead of all six
// --rows   the per-instrument lines (sources, cells, records, years) as well as the summaries
// --deep   the checks that need the episode files on disk (data/ranges/*.bin, written by pass1 and feeds):
//          whether a day type's effect is a change of scale, whether the day factor and the regime multiply,
//          the hours inside an event day, and which clock the US session follows in the clock-gap weeks.
//          Day charts only; a few minutes and a few GB of memory (node --max-old-space-size=6000).
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const argv = process.argv.slice(2), has = k => argv.includes('--' + k), val = k => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null; };
process.argv.length = 2;                                   // range_study.js reads its own command from argv when --deep loads it
const J = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'range_table.json'), 'utf8'));
const { Ranges: RG } = require(path.join(ROOT, 'ranges.js'));
const DEF = J.def, ALL = DEF.charts.map(String), DAYC = DEF.dayCharts.map(String), SWC = DEF.swingCharts.map(String);
const CH = val('ch') ? [String(val('ch'))] : ALL, ROWS = has('rows');
if (CH.some(ch => !ALL.includes(ch))) { console.error(`--ch must be one of ${ALL.join(', ')}`); process.exit(1); }
const QI = J.qi, NAMES = J.sessions.map(s => s[2]), MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const f = (x, d = 3) => x == null || !isFinite(x) ? '-' : (+x).toFixed(d), p = (x, d = 0) => x == null || !isFinite(x) ? '-' : (100 * x).toFixed(d) + '%';
const fin = v => v.filter(x => x != null && (typeof x === 'string' || isFinite(x))), med = v => { const s = fin(v).sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const lo = v => { const s = fin(v); return s.length ? s.reduce((a, b) => b < a ? b : a) : null; }, hi = v => { const s = fin(v); return s.length ? s.reduce((a, b) => b > a ? b : a) : null; };
const rng = (v, g = f) => `${g(lo(v))}-${g(hi(v))}`, id = x => x;
const chName = ch => +ch >= 60 ? (+ch === 60 ? '1-hour' : '4-hour') : ch + '-minute';
const head = t => console.log(`\n${'='.repeat(8)} ${t}`);
const diag = new Map((J.diag || []).map(d => [d.label, d]));
const THIN_DAYS = 250, isThin = c => c && c.days < THIN_DAYS && !(c.own < 0.995), isLent = c => c && c.lent > 0 && c.own < 0.995;   // as ranges.html

// ---- the table and its literal ---------------------------------------------------------------------------------------
head('the table');
console.log(`built ${J.built}, ATR as of ${J.atrAsOf}; ${J.rows.length} rows; best = the ${p(J.best)} quantile; grid of ${J.grid.length} quantiles (median ${J.grid[QI.med]}, best ${J.grid[QI.best]}, top tenth ${J.grid[QI.top10]})`);
console.log('trending levels (the 20SMA\'s move over 15 minutes, or one bar on the swing charts, in daily ATRs): ' + ALL.map(ch => `${chName(ch)} ${DEF.th[ch]}`).join(', '));
if (DEF.swingFit) console.log(`swing levels fitted to a pooled trending share of ${DEF.swingFit.share} over ${DEF.swingFit.from} - ${DEF.swingFit.to}`);
console.log(`entry at ${DEF.on} x the level, held to ${DEF.off} x; swing-low look-back ${DEF.look} bars; a hole over ${DEF.holeMin} min ends a trend; precision gate: se <= ${DEF.seMax} of the figure; ext horizon ${DEF.extBars} bars`);
console.log(`settle (min) ${JSON.stringify(DEF.settle)}; run-on (min) ${JSON.stringify(DEF.runon)}; full weight at ${DEF.nFull} trends, prior ${DEF.nPrior}; give-back table from ${DEF.giveMin}; min trends a cell ${DEF.minTrends}; winsor ${DEF.winsor}; shrink ${JSON.stringify(DEF.shrink)}; regime over ${DEF.regimeDays} trading days`);
{ const slim = D => { const S = JSON.parse(JSON.stringify(D)); delete S.diag;           // as range_study.js slim(): what the pages read
    for (const k of Object.keys(S.dayfx.cls)) delete S.dayfx.cls[k].c;
    for (const k of Object.keys(S.regime)) { const r = S.regime[k]; S.regime[k] = { x: r.x, f: r.f, on: r.on }; }
    for (const ch of Object.keys(S.ext)) if (S.ext[ch]) { for (const k of ['x10', 'x25', 'x50', 'x100', 'x200', 'skill']) delete S.ext[ch][k]; }
    for (const row of S.rows) for (const ch of Object.keys(row.c)) { const c = row.c[ch]; if (!c) continue; delete c.seg.mo.h; delete c.seg.mo.f; delete c.seg.dir.h; }
    return S; };
  const src = fs.readFileSync(path.join(ROOT, 'ranges.js'), 'utf8').replace(/\r\n/g, '\n'), m = src.match(/^const RANGE_DATA = (.*);$/m);
  console.log('ranges.js RANGE_DATA: ' + (!m ? 'MISSING' : m[1] === JSON.stringify(slim(J)) ? 'matches data/range_table.json' : 'DIFFERS from data/range_table.json: re-run `node tools/range_study.js table` (or `atr`)'));
  const n = J.rows.reduce((a, r) => a + ALL.reduce((b, ch) => b + ((r.c[ch] || {}).n || 0), 0), 0);
  const from = J.rows.reduce((a, r) => ALL.reduce((b, ch) => { const c = r.c[ch]; return c && c.from && c.from < b ? c.from : b; }, a), '9999');
  console.log(`trends behind the table: ${n.toLocaleString('en-GB')} over the six charts, from ${from}`);
  if (DEF.bridgeMax) console.log(`swing charts: a break of IG's own (from its daily candles) bridged up to ${DEF.bridgeMax} min; on a native feed a break between two days IG traded only up to ${DEF.nightMax} min`);
  if (J.tail) console.log(`the tail past a cell's 99th percentile, Pareto index by chart (Hill, the rows' own trends pooled): ${ALL.map(ch => `${chName(ch)} ${J.tail[ch]}`).join(', ')}`);
  for (const d of J.diag || []) { const l = ALL.filter(ch => d.c[ch] && d.c[ch].lam).map(ch => `${chName(ch)} x${d.c[ch].lam}${d.c[ch].lamFrom ? ` (the ${chName(d.c[ch].lamFrom)}'s)` : ''}`); if (l.length) console.log(`${d.label}: what its relatives lend, scaled to its own level: ${l.join(', ')}`); }
}

// ---- depth and sources -------------------------------------------------------------------------------------------------
head('depth: trends (thousands) and the first year, per row and chart (* shrunk toward its class)');
console.log('row'.padEnd(16) + CH.map(ch => chName(ch).padStart(14)).join(''));
for (const r of J.rows) console.log(r.label.padEnd(16) + CH.map(ch => { const c = r.c[ch]; return (c ? `${(c.n / 1000).toFixed(1)}k ${c.from.slice(0, 4)}${c.shrunk ? '*' : ''}` : '-').padStart(14); }).join(''));
for (const ch of CH) { const v = J.rows.map(r => r.c[ch]).filter(Boolean);
  console.log(`${chName(ch)}: ${v.length} rows, ${v.reduce((a, c) => a + c.n, 0).toLocaleString('en-GB')} trends, ${rng(v.map(c => c.days), id)} days, last day ${rng(v.map(c => c.to), id)}`); }
if (ROWS) { head('sources per row and chart (diag)');
  for (const r of J.rows) for (const ch of CH) { const d = diag.get(r.label), s = d && d.c[ch]; if (!s) continue;
    console.log(`${r.label.padEnd(14)} ${chName(ch).padEnd(9)} ` + s.srcs.map(x => `${x.source} ${x.days}d ${x.trends}t ${x.from}..${x.to}${x.atrFix !== 1 ? ' atr x' + x.atrFix : ''}`).join(' | ')); } }
{ const used = new Map(); for (const d of J.diag || []) for (const ch of Object.keys(d.c)) { if (!CH.includes(ch)) continue; for (const s of d.c[ch].srcs) { const k = s.source.split(':')[0]; const e = used.get(k) || { rows: new Set(), trends: 0 }; e.rows.add(d.label); e.trends += s.trends; used.set(k, e); } }
  console.log('sources: ' + Array.from(used.entries()).map(([k, e]) => `${k} (${e.rows.size} rows, ${e.trends.toLocaleString('en-GB')} trends)`).join('; ')); }

// ---- the trading day: the figures in ATR and in points ----------------------------------------------------------------
for (const ch of CH) {
  head(`${chName(ch)} chart: the ${SWC.includes(ch) ? 'whole chart (every weekday hour)' : 'trading day, 08:00-21:00 UK'}; ATR units, then points at the table's ATR`);
  const show = ROWS || CH.length === 1;
  if (show) console.log('row'.padEnd(15) + ' days  /day   mean   med  best top10 | pts avg   best | se mean/med/best  | made nomore  conf left p50/p75 | min conf/ext | marks');
  const ratio = [], made = [], nomore = [], perDay = [];
  for (const r of J.rows) { const c = r.c[ch]; if (!c || !c.all) continue; const a = c.all, F = RG.figures(r.label, +ch, { plain: true });
    ratio.push(a.q[QI.med] / a.mean); made.push(a.share); nomore.push(a.nomore); perDay.push(a.perDay);
    const marks = [isThin(a) ? 'thin' : '', isLent(a) ? `lent ${p(1 - a.own)}` : '', c.shrunk ? 'shrunk' : '', c.lean ? 'lean ' + c.lean.join('+') : ''].filter(Boolean).join(', ');
    if (show) console.log(`${r.label.padEnd(14)} ${String(a.days).padStart(5)} ${f(a.perDay, 2).padStart(5)} ${f(a.mean).padStart(6)} ${f(a.q[QI.med]).padStart(5)} ${f(a.q[QI.best]).padStart(5)} ${f(a.q[QI.top10]).padStart(5)} | ${(F ? RG.fmt(F.avg) : '-').padStart(7)} ${(F ? RG.fmt(F.best) : '-').padStart(6)} | ${a.se.map(x => f(x, 3)).join('/')} | ${p(a.share).padStart(4)} ${p(a.nomore).padStart(6)} ${f(a.conf).padStart(5)} ${f(a.left[1])}/${f(a.left[2])} | ${a.mins[0]}/${a.mins[1]} | ${marks}`); }
  console.log(`summary: median/mean ${rng(ratio)} (median row ${f(med(ratio))}: the typical trend runs ${p(1 - med(ratio))} short of the average); made by the confirming bar ${rng(made, x => p(x))}; high already in at confirmation ${rng(nomore, x => p(x))}; trends a day ${rng(perDay, x => f(x, 2))}`);
}

// ---- the cells and the precision gate ----------------------------------------------------------------------------------
head('cells and the precision gate (se of the mean, median and best over the figure, from the day-clustered resampling)');
{ const live = [], nul = [];
  for (const r of J.rows) for (const ch of CH) { const c = r.c[ch]; if (!c) continue;
    const cells = [['Trading day', c.all]].concat((c.ses || []).map((x, i) => [NAMES[i], x]), c.out ? J.out.map(o => [o[3], c.out[o[0]]]) : []);
    for (const [name, x] of cells) (x ? live : nul).push({ label: r.label, ch, name, x }); }
  console.log(`cells ${live.length + nul.length}: printed ${live.length}, suppressed by the gate ${nul.length} (the pages fall back to the trading day there)`);
  for (const ch of CH) { const a = live.filter(e => e.ch === ch), b = nul.filter(e => e.ch === ch); if (!a.length) continue;
    console.log(`  ${chName(ch).padEnd(9)} printed ${String(a.length).padStart(3)}, suppressed ${String(b.length).padStart(3)}; se(mean) median ${f(med(a.map(e => e.x.se[0])))} max ${f(hi(a.map(e => e.x.se[0])))}; se(best) median ${f(med(a.map(e => e.x.se[2])))} max ${f(hi(a.map(e => e.x.se[2])))}; thin ${a.filter(e => isThin(e.x)).length}, lent ${a.filter(e => isLent(e.x)).length}`); }
  const byName = new Map(); for (const e of nul) { const k = `${chName(e.ch)} ${e.name}`; byName.set(k, (byName.get(k) || []).concat(e.label)); }
  for (const [k, v] of byName) console.log(`  suppressed ${k}: ${v.length} rows${v.length <= 8 ? ' (' + v.join(', ') + ')' : ''}`);
  const close = live.filter(e => e.x.se[0] >= 0.05 || e.x.se[2] >= 0.05).sort((a, b) => Math.max(b.x.se[0], b.x.se[2]) - Math.max(a.x.se[0], a.x.se[2]));
  console.log(`  printed cells with se >= 0.05: ${close.length}` + (close.length ? ' - ' + close.slice(0, 12).map(e => `${e.label} ${e.ch} ${e.name} ${f(Math.max(e.x.se[0], e.x.se[2]))}`).join('; ') + (close.length > 12 ? '; ...' : '') : ''));
  const thin = live.filter(e => isThin(e.x)), lent = live.filter(e => isLent(e.x));
  if (thin.length) console.log(`  thin (under ${THIN_DAYS} days of its own): ` + Array.from(new Set(thin.map(e => e.label))).map(l => `${l} (${thin.filter(e => e.label === l).length})`).join(', '));
  if (lent.length) console.log(`  lent (part of the sample from a sibling): ` + Array.from(new Set(lent.map(e => e.label))).map(l => `${l} (${lent.filter(e => e.label === l).length})`).join(', ')); }

// ---- the hours ------------------------------------------------------------------------------------------------------------
const CLS = Array.from(new Set(J.rows.map(r => r.cls).filter(Boolean)));
for (const ch of CH.filter(ch => DAYC.includes(ch))) {
  head(`${chName(ch)} chart: the hours (mean size of the trends entered in the hour over the trading day's mean; median over the class)`);
  for (const k of CLS) { const rs = J.rows.filter(r => r.cls === k && r.c[ch] && r.c[ch].hr);
    const v = J.hours.map((h, i) => med(rs.map(r => r.c[ch].hr.mean[i] == null ? null : r.c[ch].hr.mean[i] / r.c[ch].all.mean)));
    console.log(`  ${k.padEnd(6)} ` + J.hours.map((h, i) => `${h}h ${f(v[i], 2)}`).join(' ')); } }

// ---- day types ------------------------------------------------------------------------------------------------------------
head('day types: the cells switched on per class, with the pooled factor');
{ const X = J.dayfx, cn = X.cells;
  for (const k of Object.keys(X.cls)) { const C = X.cls[k], on = [];
    C.on.forEach((row, t) => row.forEach((v, s) => { const m = C.pool[t][s], a = Array.isArray(m) ? m : [m, m, m, m]; if (v) on.push(`${X.types[t]} ${cn[s]} x${f(a[0], 2)} (median x${f(a[1], 2)}, best x${f(a[2], 2)}, top tenth x${f(a[3], 2)})`); }));
    console.log(`  ${k.padEnd(6)} ${on.length} on: ${on.join('; ')}`);
    if (C.c) console.log('         ' + DAYC.map(ch => { const c = C.c[ch]; return c ? `${ch}-minute ${c.ins} instruments, split ${c.split}, ${c.sig.flat().filter(Boolean).length} significant` : ''; }).filter(Boolean).join(' | ')); }
  for (const ch of CH.filter(ch => DAYC.includes(ch))) { const n = J.rows.map(r => r.c[ch] && r.c[ch].fx ? r.c[ch].fx.flat().filter(x => x != null).map(x => Array.isArray(x) ? x : [x, x, x, x]) : []), fig = k => n.flat().map(x => x[k]);
    console.log(`  ${chName(ch)}: per-row factors ${n.reduce((a, v) => a + v.length, 0)} over ${n.filter(v => v.length).length} rows: average ${rng(fig(0), x => f(x, 2))}, median ${rng(fig(1), x => f(x, 2))}, best ${rng(fig(2), x => f(x, 2))}, top tenth ${rng(fig(3), x => f(x, 2))}`); }
  const ev = J.events; console.log(`  dated events ahead (${ev.src}): payrolls ${ev.nfp.length}, Fed ${ev.fomc.length}, minutes ${ev.minutes.length} (${ev.est.length} dated by the three-week rule); payrolls ${ev.nfp[0]} .. ${ev.nfp[ev.nfp.length - 1]}`); }

// ---- the regime ------------------------------------------------------------------------------------------------------------
head('the regime: the multiplier by log(ATR now / ATR five trading days earlier), per class; tests: gain and slope in the two halves');
for (const k of Object.keys(J.regime)) { const g = J.regime[k];
  console.log(`  ${k.padEnd(6)} ${g.on ? 'on ' : 'off'} ${g.ins} instruments, split ${g.split}; ATR ratio ${f(Math.exp(g.x[0]), 2)}..${f(Math.exp(g.x[g.x.length - 1]), 2)} -> x${f(g.f[0], 2)}..x${f(g.f[g.f.length - 1], 2)}; ATR up 10% x${f(RG.lookup(g, Math.log(1.1)), 3)}, down 10% x${f(RG.lookup(g, Math.log(0.9)), 3)}; n ${g.n.reduce((a, b) => a + b, 0).toLocaleString('en-GB')}`);
  console.log('         ' + Object.keys(g.tests).map(ch => { const t = g.tests[ch]; return `${ch}-minute n ${t.n.toLocaleString('en-GB')} gain ${t.gain.map(x => p(x, 2)).join('/')} slope ${t.slope.map(x => f(x, 2)).join('/')} ${t.ok ? 'ok' : 'FAIL'}`; }).join(' | ')); }
{ const now = J.rows.filter(r => r.atr && r.cls).map(r => ({ label: r.label, ratio: r.atr.v / r.atr.v5, f: RG.regime(r.label).f, year: r.atr.v / r.atr.med }));
  console.log(`  today (ATR as of ${J.atrAsOf}): five-day ATR ratio ${rng(now.map(x => x.ratio))}, regime x${rng(now.map(x => x.f))}; ATR against the year's median x${rng(now.map(x => x.year), x => f(x, 2))}`);
  if (ROWS) for (const x of now) console.log(`    ${x.label.padEnd(14)} ATR x${f(x.ratio)} of five days earlier -> x${f(x.f)}; x${f(x.year, 2)} the year's median`); }

// ---- months, direction, the Christmas fortnight ---------------------------------------------------------------------------------
for (const ch of CH.filter(ch => J.cal[ch])) {
  head(`${chName(ch)} chart: months and the Christmas fortnight by class (notes, never applied)`);
  for (const k of Object.keys(J.cal[ch])) { const c = J.cal[ch][k], m = c.months, z = c.monthsZ, hiI = m.indexOf(hi(m)), loI = m.indexOf(lo(m));
    console.log(`  ${k.padEnd(6)} largest ${MON[hiI]} x${f(m[hiI], 2)} (z ${z[hiI]}), smallest ${MON[loI]} x${f(m[loI], 2)} (z ${z[loI]}); |z| >= 3: ${m.map((x, i) => Math.abs(z[i]) >= 3 ? `${MON[i]} x${f(x, 2)}` : '').filter(Boolean).join(', ') || 'none'}; Christmas fortnight x${f(c.holiday.m, 2)} +- ${f(c.holiday.se, 2)}, x${f(c.holiday.perDay, 2)} trends a day`); } }
head('months and direction per row: the readings the gate let through');
for (const ch of CH) { const mo = [], dir = [], ok = [];
  for (const r of J.rows) { const s = r.c[ch] && r.c[ch].seg; if (!s) continue; if (s.ok) ok.push(r.label);
    (s.mo.on || []).forEach((on, i) => { if (on) mo.push(`${r.label} ${MON[i]} x${f(s.mo.m[i], 2)}`); });
    (s.dir.on || []).forEach((on, i) => { if (on) dir.push(`${r.label} ${i ? 'falling' : 'rising'} x${f(s.dir.m[i], 2)} (rising share ${p(s.dir.up)})`); }); }
  console.log(`  ${chName(ch).padEnd(9)} ${ok.length} rows read; months: ${mo.join('; ') || 'none'}; direction: ${dir.join('; ') || 'none'}`); }

// ---- the bar-level table: is the high in? ---------------------------------------------------------------------------------------
for (const ch of CH) { const E = J.ext[ch]; if (!E) continue;
  head(`${chName(ch)} chart: the bar-level table (trends from ${E.from}, ${E.instruments} instruments, ${E.trends.toLocaleString('en-GB')} trends, ${E.bars.toLocaleString('en-GB')} bars; a cell needs ${E.min} bars)`);
  console.log(`  base: the furthest wick so far is the final one on ${p(E.base, 1)} of bars (${p(E.baseOld, 1)} in the years before ${E.from}); price past the wick within ${E.hzBars ? E.hzBars + ' bars' : E.hour + ' min'}`);
  // marginals over the other axes, all sessions together, weighted by bars: index [ses][run][gb][since][slope 0 off, 1 on];
  // the run axis carries one more bucket after its edges, every run together (the one a page reads with no run given)
  const RA = E.run.length, marg = (axis, nb) => { const out = Array.from({ length: nb }, () => [[0, 0], [0, 0]]);
    E.n[0].forEach((A, ri) => { if (axis === 'run' ? ri >= RA : ri !== RA) return; A.forEach((B, gi) => B.forEach((C, si) => C.forEach((n, sl) => { const i = axis === 'run' ? ri : axis === 'gb' ? gi : si, d = E.done[0][ri][gi][si][sl]; if (n > 0 && d != null) { out[i][sl][0] += n * d; out[i][sl][1] += n; } }))); });
    return out.map(o => o.map(([a, w]) => w > 0 ? a / w : null)); };
  const lab = { gb: E.gb.map(x => 'gave back >=' + p(x)), since: E.since.map(x => 'wick >=' + x + ' bars old'), run: E.run.map(x => 'run >=' + x + ' x median') };
  for (const ax of ['gb', 'since', 'run']) { if (!lab[ax].length) continue; const m = marg(ax, lab[ax].length);
    console.log(`  P(high in), 20SMA off / still trending: ` + lab[ax].map((l, i) => `${l} ${p(m[i][0])}/${p(m[i][1])}`).join(', ')); }
  if (E.skill) console.log('  skill (held out; Brier skill of P(high in) / of P(price past the wick)): ' + Object.keys(E.skill).map(k => `${k} ${f(E.skill[k].done, 3)}/${f(E.skill[k].p60, 3)}`).join('; '));
  if (E.k50) { const g3 = Math.max(0, E.gb.indexOf(0.35)), row = (st, g) => E.since.map((s, j) => E.k50[0][RA][g][j][st] == null ? '-' : `${f(E.k50[0][RA][g][j][st], 2)}/${f(E.k75[0][RA][g][j][st], 2)}`).join(' ');
    console.log(`  the final range over the run so far, median / 75th percentile, every session and run size, by bars since the wick (${E.since.join(', ')}+): nothing given back, 20SMA trending ${row(1, 0)} | fading ${row(0, 0)}; ${p(E.gb[g3])} given back, trending ${row(1, g3)}`); }
}

// ---- the records ------------------------------------------------------------------------------------------------------------
if (ROWS) { head('the largest trend per row and chart, in daily ATRs of its day');
  for (const r of J.rows) console.log(`${r.label.padEnd(14)} ` + CH.map(ch => { const c = r.c[ch]; return c && c.rec ? `${ch}: ${f(c.rec.r, 2)} ${c.rec.dir > 0 ? 'up' : 'dn'} ${c.rec.date}` : `${ch}: -`; }).join(' | ')); }

// ---- the ATR and IG against the history ----------------------------------------------------------------------------------------
head('the ATR: IG\'s daily ATR (data/ranges/ig_atr.json) against the history\'s, and its five-day moves over the year');
{ let A = null; try { A = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'ranges', 'ig_atr.json'), 'utf8')); } catch (e) { console.log('  data/ranges/ig_atr.json is not on disk'); }
  if (A) { const v = Object.keys(A).map(k => A[k]).filter(x => x && x.atrVsHist);
    console.log(`  ${v.length} rows, as of ${rng(v.map(x => x.asOf), id)}, ${rng(v.map(x => x.days), id)} trading days of IG bars; IG / history ATR ${rng(v.map(x => x.atrVsHist))} (median ${f(med(v.map(x => x.atrVsHist)))}); five-day ATR ratio, 5th-95th percentile over the year: ${f(med(v.map(x => x.atrRatio5to95[0])))}-${f(med(v.map(x => x.atrRatio5to95[1])))} (median row)`);
    if (ROWS) for (const k of Object.keys(A)) { const x = A[k]; if (x && x.atrVsHist) console.log(`    ${k.padEnd(14)} ${x.ig} ATR ${RG.fmt(x.atr * (x.mult || 1))} pts, IG / history x${f(x.atrVsHist)}; five-day ${x.atrRatio5to95.join('-')}`); }
    const dc = Object.keys(A).filter(k => A[k] && A[k].dc > 0 && A[k].atr > 0).map(k => [k, 100 * (A[k].dc / A[k].atr - 1), A[k].dcOpen]), ny = dc.filter(x => x[2] === 'ny').sort((a, b) => b[1] - a[1]), uk = dc.filter(x => x[2] !== 'ny');
    if (dc.length) console.log(`  the ATR(14) of IG's own daily candles against the table's: ${ny.length} rows on candles opening at 17:00 New York ${rng(ny.map(x => x[1]), x => f(x, 2) + '%')} (${ny.slice(0, 4).map(x => `${x[0]} ${f(x[1], 1)}%`).join(', ')}); ${uk.length} on candles opening at midnight UK ${rng(uk.map(x => x[1]), x => f(x, 2) + '%')}`);
    if (A['Chicago Wheat'] && A['Chicago Wheat'].igVsYahoo) console.log(`  Chicago Wheat: IG's daily range over Yahoo's ZW=F x${f(A['Chicago Wheat'].igVsYahoo)}, applied to the future's trends`); } }
{ let C = null; try { C = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'ranges', 'calibration.json'), 'utf8')); } catch (e) { /* written by `feeds` */ }
  if (C) { head('IG\'s own bars against the history on the days both cover (data/ranges/calibration.json)');
    for (const ch of CH) { const v = C.filter(x => String(x.ch) === ch && x.hist && x.ig && x.hist.n >= 30 && x.ig.n >= 30); if (!v.length) continue;
      const r = k => v.map(x => x.ig[k] / x.hist[k]);
      console.log(`  ${chName(ch).padEnd(9)} ${v.length} rows (${rng(v.map(x => x.days), id)} days): IG / history, median trend ${rng(r('med'), x => f(x, 2))} (median row ${f(med(r('med')))}), mean ${f(med(r('mean')))}, best ${f(med(r('p75')))}, trends a day ${f(med(r('perDay')))}`); } } }

// ---- the years ------------------------------------------------------------------------------------------------------------
head('the years: each year\'s median trend over the whole sample\'s, per row (years with 100 trends or more)');
for (const ch of CH) { const spans = [];
  for (const r of J.rows) { const d = diag.get(r.label), y = d && d.c[ch] && d.c[ch].years; if (!y || !r.c[ch]) continue; const ks = Object.keys(y).filter(k => y[k].n >= 100); if (ks.length < 3) continue;
    const all = r.c[ch].all.q[QI.med], v = ks.map(k => y[k].med / all), last = y[ks[ks.length - 1]].med / all; spans.push({ label: r.label, lo: lo(v), hi: hi(v), last, from: ks[0], to: ks[ks.length - 1] }); }
  if (!spans.length) { console.log(`  ${chName(ch).padEnd(9)} no row has three years of 100 trends or more`); continue; }
  console.log(`  ${chName(ch).padEnd(9)} ${spans.length} rows; the yearly medians run x${f(med(spans.map(s => s.lo)), 2)}..x${f(med(spans.map(s => s.hi)), 2)} of the whole (median row); the latest year x${rng(spans.map(s => s.last), x => f(x, 2))}`);
  if (ROWS) for (const s of spans) console.log(`    ${s.label.padEnd(14)} ${s.from}-${s.to} x${f(s.lo, 2)}..x${f(s.hi, 2)}, latest x${f(s.last, 2)}`); }

// ---- the checks on the episode files ---------------------------------------------------------------------------------------------
if (has('deep')) deep();
function deep() {
  const S = require('./range_study.js'), L = require('./range_lib.js');
  let igAtr; try { igAtr = JSON.parse(fs.readFileSync(path.join(S.OUT, 'ig_atr.json'), 'utf8')); } catch (e) { console.log('\n--deep needs data/ranges/ig_atr.json and the episode files'); return; }
  const E = S.loadEvents(), DAYCELL = S.FX_CELLS.length - 1;
  head("--deep the history's minutes: repeated minutes merged, late ones put in place, older ones skipped (pass1, the 15-minute episode files)");
  for (const [label, sym] of S.INSTRUMENTS) { if (!sym) continue; const T = L.loadTrends(S.OUT, S.keyOf(label), 15); if (!T) continue; const m = T.meta;
    console.log(`  ${label.padEnd(14)} merged ${m.merged != null ? m.merged : '-'}, late ${m.late != null ? m.late : '-'}, skipped ${m.skipped != null ? (typeof m.skipped === 'object' ? JSON.stringify(m.skipped) : m.skipped) : '-'}`); }
  const cellOfHour = h => { for (let s = 0; s < DAYCELL; s++) if (h >= S.FX_CELLS[s][0] && h < S.FX_CELLS[s][1]) return s; return -1; };
  const wq = (v, w, ps) => { const o = v.map((x, i) => i).sort((a, b) => v[a] - v[b]); let W = 0; for (const i of o) W += w[i]; let c = 0, k = 0; const out = ps.map(() => NaN); for (const i of o) { c += w[i]; while (k < ps.length && c >= ps[k] * W) out[k++] = v[i]; } return out; };
  const wmean = (v, w) => { let t = 0, W = 0; for (let i = 0; i < v.length; i++) { t += v[i] * w[i]; W += w[i]; } return t / W; };
  const iso = d => { const c = L.civilFromDays(d); return `${c.y}-${String(c.m).padStart(2, '0')}-${String(c.d).padStart(2, '0')}`; };
  const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const nthSunday = (y, m, n) => { const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); return ymd(y, m, 1 + (7 - first) % 7 + 7 * (n - 1)); };
  const lastSunday = (y, m) => { const last = new Date(Date.UTC(y, m, 0)); return ymd(y, m, last.getUTCDate() - last.getUTCDay()); };
  const gapMemo = new Map(), gap = d => { if (gapMemo.has(d)) return gapMemo.get(d); const s = iso(d), y = +s.slice(0, 4);     // the US rule since 2007
    const g = y >= 2007 && ((s >= nthSunday(y, 3, 2) && s < lastSunday(y, 3)) || (s >= lastSunday(y, 10) && s < nthSunday(y, 11, 1))); gapMemo.set(d, g); return g; };
  for (const ch of CH.filter(ch => DAYC.includes(ch)).map(Number)) {
    const by = S.classSamples(ch, igAtr);
    for (const k of Object.keys(by)) {
      const C = J.dayfx.cls[k]; if (!C) continue; const on = C.on, pool = C.pool;
      const rt = [], w = [], g = [], s = [], hr = [], x = [];
      for (const X of by[k]) { const std = S.hourStd(X); for (let i = 0; i < X.n; i++) { if (!(std.rt[i] >= 0)) continue; rt.push(std.rt[i]); w.push(std.w[i]); g.push(E.of(X.day[i])); s.push(cellOfHour(X.b[i])); hr.push(X.b[i]); x.push(X.x[i]); } }
      const n = rt.length;
      head(`--deep ${ch}-minute ${k}: is a day type's effect a change of scale? ratio of means | of the median, best (p75) and top tenth | share past the usual best (25% on a usual day)`);
      for (let gi = 0; gi < E.types.length; gi++) for (let si = 0; si < DAYCELL; si++) { if (!on[gi][si]) continue;
        const a = [], aw = [], b = [], bw = []; for (let i = 0; i < n; i++) { if (s[i] !== si) continue; a.push(rt[i]); aw.push(w[i]); if (g[i] === gi) { b.push(rt[i]); bw.push(w[i]); } }
        if (b.length < 100) continue; const qa = wq(a, aw, [0.5, 0.75, 0.9]), qb = wq(b, bw, [0.5, 0.75, 0.9]); let pw = 0, W = 0; for (let i = 0; i < b.length; i++) { W += bw[i]; if (b[i] > qa[1]) pw += bw[i]; }
        console.log(`  ${E.types[gi].padEnd(11)} ${S.FX_CELLS[si][2].padEnd(13)} n ${String(b.length).padStart(6)} | mean x${f(wmean(b, bw) / wmean(a, aw))} | median x${f(qb[0] / qa[0])} best x${f(qb[1] / qa[1])} top10 x${f(qb[2] / qa[2])} | past the usual best ${p(pw / W, 1)}`); }
      const reg = J.regime[k]; if (reg) {
        const P = { day: [], reg: [], both: [] }, Y = [], Wt = [];
        for (let i = 0; i < n; i++) { if (s[i] < 0 || s[i] >= 5 || !isFinite(x[i])) continue; const pv = pool[g[i]][s[i]], fd = on[g[i]][s[i]] ? (Array.isArray(pv) ? pv[0] : pv) : 1, fr = reg.on ? RG.lookup(reg, x[i]) : 1; P.day.push(fd); P.reg.push(fr); P.both.push(fd * fr); Y.push(rt[i]); Wt.push(w[i]); }
        const cal = q => { let W = 0, my = 0, mp = 0; for (let i = 0; i < Y.length; i++) { W += Wt[i]; my += Wt[i] * Y[i]; mp += Wt[i] * q[i]; } my /= W; mp /= W; let e0 = 0, e1 = 0, cpp = 0, cpy = 0;
          for (let i = 0; i < Y.length; i++) { const y = Y[i] / my, z = q[i] / mp; e0 += Wt[i] * (y - 1) * (y - 1); e1 += Wt[i] * (y - z) * (y - z); cpp += Wt[i] * (z - 1) * (z - 1); cpy += Wt[i] * (z - 1) * (y - 1); } return { gain: 1 - e1 / e0, slope: cpy / cpp }; };
        const a = cal(P.day), b = cal(P.reg), c = cal(P.both);
        console.log(`  do the two multiply? (session trends, in sample) day factor alone gain ${p(a.gain, 2)} slope ${f(a.slope)} | regime alone ${p(b.gain, 2)} slope ${f(b.slope)} | product ${p(c.gain, 2)} slope ${f(c.slope)}`); }
      console.log('  the hours inside an event day (size against the same hour on all days; trends):');
      for (const [gi, hs] of [[5, [12, 13, 14, 15, 16, 17]], [6, [16, 17, 18, 19, 20, 21]], [7, [17, 18, 19, 20, 21]]]) { if (gi >= E.types.length) continue;
        console.log(`    ${E.types[gi].padEnd(11)} ` + hs.map(h => { let a = 0, aw = 0, b = 0, bw = 0, nb = 0; for (let i = 0; i < n; i++) { if (hr[i] !== h) continue; a += w[i] * rt[i]; aw += w[i]; if (g[i] === gi) { b += w[i] * rt[i]; bw += w[i]; nb++; } } return `${h}:00 x${f(b / bw / (a / aw))} (${nb})`; }).join('  ')); }
      // The clock-gap weeks (US on summer time, the UK not): does the size by UK entry hour follow the usual profile, or the usual profile an hour later?
      const NH = 24, obsS = new Float64Array(NH), obsW = new Float64Array(NH), cnt = new Float64Array(NH), prS = new Float64Array(NH), prW = new Float64Array(NH);
      for (const X of by[k]) { const std = S.hourStd(X), hs = new Float64Array(NH), hn = new Float64Array(NH);
        for (let i = 0; i < X.n; i++) { const b = X.b[i]; if (!(std.rt[i] >= 0)) continue; hs[b] += Math.min(X.r[i], std.cap); hn[b]++; }
        for (let i = 0; i < X.n; i++) { const b = X.b[i], r = std.rt[i]; if (!(r >= 0) || !gap(X.day[i])) continue; obsS[b] += std.w[i] * r; obsW[b] += std.w[i]; cnt[b]++; }
        for (let b = 0; b + 1 < NH; b++) if (hn[b] >= 30 && hn[b + 1] >= 30) { prS[b] += (hs[b + 1] / hn[b + 1]) / (hs[b] / hn[b]); prW[b]++; } }
      let e0 = 0, e1 = 0; const lines = [];
      for (let b = 7; b <= 21; b++) { if (!(obsW[b] > 0) || !(prW[b] > 0)) continue; const o = obsS[b] / obsW[b], q = prS[b] / prW[b]; if (b >= 12 && b <= 20) { e0 += cnt[b] * (o - 1) ** 2; e1 += cnt[b] * (o - q) ** 2; } lines.push(`${b}h ${f(o, 2)}/${f(q, 2)} (${cnt[b]})`); }
      console.log(`  clock-gap weeks, 12:00-20:00 UK: squared error with no shift ${f(e0, 2)}, with the profile an hour later ${f(e1, 2)} -> ${e1 < e0 ? 'follows New York' : 'follows London'}; by hour observed/shifted: ${lines.join(' ')}`);
    }
  }
}
