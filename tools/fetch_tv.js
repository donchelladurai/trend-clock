#!/usr/bin/env node
// Download intraday history from TradingView's public websocket — no login — for any symbol it
// carries, IG's own feed included (IG:DAX, IG:DOW, IG:CHICAGOWHEAT, IG:EURUSD ...), which is the
// feed ProRealTime shows the owner.
//
//   node tools/fetch_tv.js --out data/tv --res 15,5,1 IG:DAX IG:DOW IG:CHICAGOWHEAT
//   node tools/fetch_tv.js --out data/tv --res 15,5,1 --board ig        # the 22 board instruments on IG's feed
//
// Writes <out>/<SYMBOL with ":" as "_">_<res>.json: { symbol, res, fetched, mode, bars: [[utc_ms, o, h, l, c, v], ...] },
// bar OPEN times, oldest first. A re-run MERGES into the file on disk (new bars replace old ones with the same
// stamp), so running it every few weeks accumulates a history the feed itself no longer serves.
//
// The protocol is the one tools/live.js documents (frames "~m~<len>~m~<json>", heartbeats echoed, one series per
// chart session). History without a login is capped by the server whatever is asked for — on 12 Dec 2026 about
// 7 days of 1-minute bars, 5 weeks of 5-minute bars and 100 days of 15-minute bars; resolution "2" is refused — so
// after the first batch this keeps sending request_more_data until a round adds nothing. Unofficial and
// undocumented: it may change or block at any time.
'use strict';
const fs = require('fs'), path = require('path');
const BOARD_IG = { 'FTSE 100': 'IG:FTSE', 'Germany 40': 'IG:DAX', 'France 40': 'IG:CAC', 'Wall Street': 'IG:DOW', 'US Tech 100': 'IG:NASDAQ', 'US 500': 'IG:SPTRD',
  'EUR/USD': 'IG:EURUSD', 'GBP/USD': 'IG:GBPUSD', 'AUD/USD': 'IG:AUDUSD', 'USD/CAD': 'IG:USDCAD', 'USD/JPY': 'IG:USDJPY', 'USD/CHF': 'IG:USDCHF', 'NZD/USD': 'IG:NZDUSD',
  'EUR/GBP': 'IG:EURGBP', 'EUR/AUD': 'IG:EURAUD', 'EUR/JPY': 'IG:EURJPY', 'EUR/CAD': 'IG:EURCAD', 'EUR/CHF': 'IG:EURCHF', 'EUR/NZD': 'IG:EURNZD', 'AUD/JPY': 'IG:AUDJPY',
  'Spot Gold': 'IG:SPOTGOLD', 'Chicago Wheat': 'IG:CHICAGOWHEAT' };
const args = process.argv.slice(2), flags = {}, symbols = [];
for (let i = 0; i < args.length; i++){ if (args[i].startsWith('--')){ flags[args[i].slice(2)] = args[i + 1]; i++; } else symbols.push(args[i]); }
if (flags.board === 'ig') symbols.push(...Object.values(BOARD_IG));
const OUT = flags.out || 'data/tv', RES = String(flags.res || '15').split(','), CONC = +(flags.conc || 4), ROUNDS = +(flags.rounds || 30);
if (!symbols.length){ console.error('usage: fetch_tv.js --out <dir> --res 15,5,1 [--board ig] [SYMBOL ...]'); process.exit(1); }
const URL = 'wss://data.tradingview.com/socket.io/websocket?from=chart%2F&type=chart', ORIGIN = 'https://www.tradingview.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';
const frame = p => `~m~${p.length}~m~${p}`;
function unframe(text){ const out = []; let i = 0; while (i < text.length){ const h = /^~m~(\d+)~m~/.exec(text.slice(i, i + 24)); if (!h) break; const s = i + h[0].length, n = +h[1]; out.push(text.slice(s, s + n)); i = s + n; } return out; }
const sid = () => { const a = 'abcdefghijklmnopqrstuvwxyz0123456789'; let s = 'cs_'; for (let i = 0; i < 12; i++) s += a[Math.floor(Math.random() * a.length)]; return s; };
const fileOf = (symbol, res) => path.join(OUT, `${symbol.replace(/[:!/]/g, '_')}_${res}.json`);

const queue = []; for (const s of symbols) for (const r of RES) queue.push({ symbol: s, res: r });
const sessions = new Map(); let active = 0, finished = 0, ws;
function send(m, p){ ws.send(frame(JSON.stringify({ m, p }))); }
function start(job){
  const cs = sid(); job.cs = cs; job.bars = new Map(); job.size = 0; job.rounds = 0; job.mode = null; job.error = null; job.at = Date.now();
  sessions.set(cs, job); active++;
  send('chart_create_session', [cs, '']);
  send('resolve_symbol', [cs, 'sds_sym_1', '=' + JSON.stringify({ symbol: job.symbol, adjustment: 'splits' })]);
  send('create_series', [cs, 'sds_1', 's1', 'sds_sym_1', job.res, 10000, '']);
}
function finish(job){
  if (job.done) return; job.done = true; active--; finished++; sessions.delete(job.cs);
  try { send('chart_delete_session', [job.cs]); } catch (e){}
  const f = fileOf(job.symbol, job.res); let merged = new Map();
  if (fs.existsSync(f)){ try { for (const b of JSON.parse(fs.readFileSync(f, 'utf8')).bars) merged.set(b[0], b); } catch (e){} }
  const had = merged.size; for (const [t, b] of job.bars) merged.set(t, b);
  const bars = Array.from(merged.values()).sort((a, b) => a[0] - b[0]);
  if (bars.length) fs.writeFileSync(f, JSON.stringify({ symbol: job.symbol, res: job.res, fetched: new Date().toISOString(), mode: job.mode, bars }));
  const iso = t => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
  console.log(`${job.symbol} ${job.res}: ${job.bars.size} bars from the feed${had ? `, ${bars.length} after merging with ${had} on disk` : ''}` + (bars.length ? `, ${iso(bars[0][0])} -> ${iso(bars[bars.length - 1][0])}` : '') + ` (${job.mode || 'no mode'}${job.error ? '; ' + job.error : ''})`);
  pump();
}
function pump(){
  while (active < CONC && queue.length) start(queue.shift());
  if (!active && !queue.length){ console.log(`DONE ${finished} series`); try { ws.close(); } catch (e){} setTimeout(() => process.exit(0), 300); }
}
function onPayload(payload){
  if (/^~h~\d+$/.test(payload)){ ws.send(frame(payload)); return; }
  let msg; try { msg = JSON.parse(payload); } catch (e){ return; }
  if (!msg || typeof msg.m !== 'string' || !Array.isArray(msg.p)) return;
  const job = sessions.get(msg.p[0]); if (!job) return; job.at = Date.now();
  if (msg.m === 'timescale_update' || msg.m === 'du'){
    const data = msg.p[1] || {};
    for (const k of Object.keys(data)){ const items = data[k] && data[k].s; if (!Array.isArray(items)) continue;
      for (const it of items){ const v = it && it.v; if (Array.isArray(v) && v.length >= 5) job.bars.set(v[0] * 1000, [v[0] * 1000, v[1], v[2], v[3], v[4], v[5] == null ? 0 : v[5]]); } }
  } else if (msg.m === 'series_completed'){
    if (!job.mode) job.mode = String(msg.p[2]);
    if (job.bars.size > job.size && job.rounds < ROUNDS){ job.size = job.bars.size; job.rounds++; send('request_more_data', [job.cs, 'sds_1', 10000]); }
    else finish(job);
  } else if (msg.m === 'symbol_error' || msg.m === 'series_error' || msg.m === 'critical_error'){
    job.error = `${msg.m}: ${msg.p.slice(1).map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ')}`.slice(0, 160); finish(job);
  }
}
fs.mkdirSync(OUT, { recursive: true });
ws = new WebSocket(URL, { headers: { Origin: ORIGIN, 'User-Agent': UA } });
ws.addEventListener('open', () => { send('set_auth_token', ['unauthorized_user_token']); send('set_locale', ['en', 'US']); pump(); });
ws.addEventListener('message', ev => { if (typeof ev.data === 'string') for (const p of unframe(ev.data)) onPayload(p); });
ws.addEventListener('close', () => { for (const job of Array.from(sessions.values())){ job.error = job.error || 'socket closed'; finish(job); } });
ws.addEventListener('error', ev => { console.error('socket error', ev.message || ''); });
// A series that has said nothing for 15 s is finished with what it has.
setInterval(() => { const now = Date.now(); for (const job of Array.from(sessions.values())) if (now - job.at > 15000){ job.error = job.error || 'quiet for 15 s'; finish(job); } }, 2000);
