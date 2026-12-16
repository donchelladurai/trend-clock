# TrendClock

Static files, no build, no dependencies on the page: `index.html` (the board), `brief.html` (news
spikes), `swing.html` (the overnight session), `ranges.html` and `ranges-print.html` (the trend-range
lookup and its A4 sheet), `news.js` and `ranges.js` (shared feed and range logic). One optional local
process, `tools/live.js`, feeds the board live bars; without it the board is a climatology.

Since 13 Oct 2026 the board answers three questions about 21 instruments (and four composites) on
each of the three charts the owner day-trades — **15-, 5- and 2-minute** — across the 08:00–21:00 UK
trading day cut into 52 fifteen-minute windows:

- **Blue heat strip** — on what share of days was the 20-period SMA *trending* in this window?
- **Orange bar strip** — how often did a trend *start or stop* here (a "turn"), and is that more
  than ordinary variation for this row?
- **Live state** (dashboard, with the helper running) — is the 20SMA moving *now*, on which chart,
  and what did bars in this state do next: a turn within 15 or 30 minutes, a trend starting, the
  next window trending.
- **Market Close** (since 22 Oct 2026) — on the day being traded, how often did the last 90 and the
  final 15 minutes of the cash session follow or reverse the day's 20SMA trend, on the six index
  rows (§12).
- **Most active hour** (since 15 Dec 2026) — for each index the hour of its cash session, for each FX pair and Spot
  Gold the hour of the twenty-four, and for Chicago Wheat the hour of IG's trading day (gold and wheat since 16 Dec
  2026), in which trends cover the most ground, the three day charts together; on the day of a release that moves it
  (payrolls, the Fed, the ECB, the RBNZ, USDA's WASDE and Grain Stocks reports and six more), the release's hour (§14).
- **Trend range** (since 12 Dec 2026) — how far a trend travels from its swing low to its high (or
  high to low), wick to wick, in the points ProRealTime shows: the average, the best quarter and the
  top tenth per instrument on all six charts the owner trades (15-, 5- and 2-minute for day trading;
  30-minute, 1-hour and 4-hour for swing trading), and for a trend in progress how far it has run and
  how often bars like its last one had already seen the high (§13).

**The average is the simple one.** The owner's charts carry the 200, 20 and 8 SMA and never an EMA;
every trending flag, turn, tier, live state and table on the board is the 20SMA's since 22 Oct
2026. The board reads the 20 alone: the 8 is the owner's power-trend average and the 200 a bias, and
neither predicts trends (owner, 22 Oct 2026). From 16 Sep to 22 Oct 2026 it was a 20EMA, inherited from the pre-repo generator the first
pipeline was calibrated against and never chosen against the SMA. At a matched threshold the two
states never oppose each other and coincide on about three quarters of state bars; the SMA turns
15–25% less often (§1b). Figures in this file dated before 22 Oct 2026 were measured on the EMA and
say so where it matters.

Everything on the climatology side is precomputed into four literals near the top of the
`<script>` — `BOARDS` (three boards) and `LIVE` (the live layer's constants and lookup tables),
written by `tools/build_board.js` from 1-minute data (§1b), `CLOSE` (the Market Close table),
written by `tools/close_study.js` (§12), and `ACTIVE` (the most active hours), written by
`tools/active_hour.js` (§14). The page derives every statistic from them at load. The
trend ranges are a fifth literal, `RANGE_DATA` in `ranges.js`, written by `tools/range_study.js`
from 26 years of 1-minute history and IG's own bars (§13), and shared by the board, the overnight
page and the range pages.

**What the board is worth was measured, not assumed (§7).** On a held-out day the climatology has
small skill on any chart (Brier skill 0.06–0.11, AUC 0.65–0.72 on the 2-minute chart; about 0.01
on the 15-minute), a solid-orange turn window holds a turn on about one day in three, and nothing
on the board says which way price goes next. The live 20MA state carries three to five times the
information. That is why the dashboard leads with the live state and the climatology is context.
(Measured on the 20EMA on 13 Oct 2026; the weekday-pooled checks were re-run on the 20SMA on 22
Oct and agree, the forward-in-time study has not been re-run.)

---

## 1. Data contract

### `BOARDS` — `{ "15": board, "5": board, "2": board }`, each `{ ROWS, TURNC, GROUPS, from, to, th }`

`ROWS` — 25 entries per board, one per row:

```js
{
  group: "Indices" | "FX — USD pairs" | "FX — EUR crosses" | "FX — other crosses" | "Commodities",
  label: "EUR/USD",
  big:   true,            // drawn larger. NOT the same as "is a composite" — see §4
  closed: [bool × 52],    // true where this instrument is not trading in window k
  days:  { "0".."4": n, all: n },   // valid days behind each profile
  data:  { "0".."4": {s,t}, all: {s,t} }
}
```

- `s[k]` — share of days the 20SMA was trending in window `k`. A proportion, 2 decimal places.
- `t[k]` — **turn ratio**, normalised so its mean over that row's *open* windows is exactly 1.0.
  2 decimal places. It is a ratio to the row's own day, never a comparison between instruments.
- Profile keys: `"0"`–`"4"` are Mon–Fri, `"all"` is the row's whole sample. On this board the
  all-days profile holds 125–129 weekdays (Wall Street 95, §1b) and a weekday profile 24–26
  (Wall Street 17–20). **Only the all-days profile carries turn statistics on the page** (§3.3).

`GROUPS` — 5 entries `[name, guideLines, minutesPerBar]`; the guide lines are minutes from 08:00
and the third element is the board's chart, printed in each section heading ("5-minute chart").

`TURNC` — 25 × 6 integers: total turn count per row per profile, `[Mon, Tue, Wed, Thu, Fri, all]`.
`t` alone is a ratio and carries no sample size; `TURNC` is what makes the significance layer
possible (§2).

### `LIVE` — the live layer's constants (`data/live_tables.json` is the same object)

```js
{ built, ma: "sma20", th: {15, 5, 2}, L: {15: 1, 5: 3, 2: 8}, def: {agg, side, horizon},
  atr: { "EUR/USD": {atr, asOf}, ... },      // 14-day daily ATR at the end of the sample: the fallback scale
  regime: { "2": { "EUR/USD": {turns, share, days}, ... }, ... },   // last 4 weeks of the sample over the window, as ratios
  tables: { "2": { rEdges, ageEdges, r5Edges, turn, start, next, turnMarg, startMarg }, ... } }
```

- `turn[r][age][side]` = `{n, p15, p30}`: P(turn within 15 / 30 minutes | in a trend state), by
  slope-ratio bucket `r` (edges `[0, .5, .75, 1, 1.5, 2, 3)`), age in bars (`[1, 3, 6, 11, 21)`)
  and whether the close sits on the trend's side of the 20SMA (`side` 1) or against it (0).
- `start[r5][dir][age]`: P(a trend state starts within 15 / 30 minutes | flat), by `r` (edges
  `[0, .5, .75, 1, 1.5)`; a flat state has `r < 2` by construction), slope rising (1) or falling (0),
  and age.
- `next[r][tertile]` = `{n, p}`: P(the next window is trending | r now, the next window's all-days
  share tertile within the row).
- `turnMarg[r][side]`, `startMarg[r5][dir]`: the same pooled over age; the page falls back to them
  where a cell holds fewer than 300 bars (§4).

Pooled over the 20 histdata instruments and every valid day from 26 Jan 2026 to the end of the
sample: the tables describe the chart rule, not the quarter (the two halves of the year agree to
0.013 on average, §7).

### `CLOSE` — the Market Close table (`data/close_table.json` is the same object)

```js
{ built, sample: {from, to}, windows: [90, 15], ma: "sma20", th: {2, 5}, def: {...},
  rows: [ { label: "Europe", market: "Europe", pooled: 3, data: { "2": { "90": { all: cell, "0".."4": cell }, "15": {...} }, "5": {...} } },
          { label: "FTSE 100", market: "Europe", data: {...} }, ... ] }   // cell = [follow, reverse, closeFlat, noDayTrend, lo95, hi95]
```

Eight rows: the Europe and US pools, each followed by its three indices. A cell counts, over all
days or one weekday, the days on which the window's net price move had the sign of the day's 20SMA
trend-state balance (follow) or the opposite (reverse); the interval is Wilson for one index and
date-clustered for a pool (§12). Written by `tools/close_study.js`, which also keeps the per-day
records in `data/close_study.json`.

### `ACTIVE` — the most active hours (`data/hour_table.json` is the full table)

```js
{ built, from, to,
  rel: { nfp: { tz: "America/New_York", t: 510 }, ... },   // each release kind that moves a row: its zone and its minute there
  dates: { nfp: ["2027-01-08", ...], ... },               // its UK days to come
  rows: [ { label, cls: "Europe" | "US" | "FX" | "Gold" | "Wheat", clock: "uk" | "ny" | "ny5", session: [from, to],   // minutes on the row's clock, as every hour below
            hours,                                 // wheat: IG's dealing hours, [[from, to], ...], where they are not the session
            hour, x, days, since, lent,            // the hour's start and its multiple; the days behind it (15-minute chart) and the first; whose nights are lent
            next: { hour, x, r, ahead: [k, n], lost: [years], level, top },   // the best hour that does not overlap it; the lead; the years it led; level where they are;
                                                   // top [hour, x, years, n]: the best, where a rival level with the hour is shown in its place
            beside: [hour, x],                     // a start beside the hour, where it won a fifth of the resamples or more
            busiest: [share, chance], med, rest, under, before,   // of its day; the median day, and another whole hour's; days under x1; the part of earlier trends
            ch: { "2": [x, before], "5": ..., "15": ... },   // each chart's multiple and earlier part
            share: { "2": [hour, session], "5": ..., "15": ... }, rng: [hour, average hour], day24,   // trending share; high to low in ATRs; x over 24 hours (indices)
            ev: { nfp: { at, x, usual, n, nb, from, busier, top: [share, chance, days], prof }, ... },   // the kinds that move the hour; at and prof (96) on the release's clock; nb the days behind busier
            hol: { days, from, x, med, lo, hi, uk }, eve: { ... },   // gold only: its own hour on New York's holidays (uk: with London shut too) and on Christmas Eve
            prof: [...] } ],                       // the session by the quarter-hour, x 100; null where the market pauses (gold's daily break, wheat's midday one)
  gap: { days, a: [start, x], b: [start, x] },     // all pairs together in the clock-gap weeks, UK clock
  hol: { days, from, level, a, b, span, over, usual, ordinary, keep: [[label, x]], uk },   // New York's market holidays with London open, below
  eve: { days, from, level, a, b, span, over, usual, ordinary, keep } }                   // and Christmas Eve
```

`hol` and `eve` read the pairs together: the ground of such a day over an ordinary day's (`level`), its two best hours
against its own average hour, the run of starts level with the first (`span`: from, to, the least), the first over the
pairs' usual hours on the same days and the usual hours against an ordinary day's average hour (each with its 95%
interval), an ordinary day's usual hour (`ordinary`), and the pairs whose own hour still beats the pooled one (`keep`, with its multiple of an ordinary day's average hour);
`hol.uk` reads the days with London shut as well, and carries `days`, `from`, `level`, `a`, `span`, `over` and `usual` only.

A row's `hol` and `eve` (gold's only) give its own hour's ground on such days against an ordinary day's average hour, the
median day's and the 95% interval: the pairs' pooled reading does not apply to gold, which hardly trades on them.

Twenty-two rows, six indices, fourteen pairs, Spot Gold and Chicago Wheat, in the order the page draws them; written by
`tools/active_hour.js` (§14). `ny5` is New York's clock five hours on: London's in ordinary weeks, an hour later in the
clock-gap weeks.

### Invariants — all hold on every board; a rebuild must preserve them

| # | Invariant | Status (22 Oct 2026, 20SMA) |
|---|---|---|
| 1 | `TURNC[i][5] === sum(TURNC[i][0..4])` | 25/25 on each board (`build_board.js` checks it) |
| 2 | Composite `TURNC` == sum of its constituents, in all 6 profiles | exact by construction |
| 3 | `sum(t[k])` over open windows == number of open windows | worst deviation 0.13 against a 2dp rounding budget of 0.26 |
| 4 | Open windows: 52 on every row | derived from the feed by the generator |
| 5 | `lambda < 100` on every row (count recovery exact, §2) | largest USD pairs 82.3 (2-minute); 54.8 (5-minute); 28.5 (15-minute) — recovered counts match `meta.counts` in all 7800 cells of each board (on the EMA they were 87.9 / 67.4 / 45.2) |

**Composite membership** (used by invariant 2, and derived at runtime — §3.5):

- `Europe` = FTSE 100 + Germany 40 + France 40
- `US` = Wall Street + US Tech 100 + US 500
- `USD pairs` = EUR/USD, GBP/USD, AUD/USD, USD/CAD, USD/JPY, USD/CHF, NZD/USD
- `EUR crosses` = EUR/GBP, EUR/AUD, EUR/JPY, EUR/CAD, EUR/CHF, EUR/NZD

A composite's `s` is the mean of its constituents' `s` (2dp), its counts are their **sum**, its
`days` is the **rounded mean** of their day counts, and it is closed only where every constituent
is. So `TURNC / days` for a composite is turns per day *across several instruments* and can
exceed 1 — USD pairs reaches 1.34 on the 2-minute chart, EUR crosses 1.21, US 0.90. Never read it as
a probability. See §3.6.

### 1b. The generator in `tools/`

**Sources.** histdata.com 1-minute bid bars for the 14 FX pairs, the five European and US index
CFDs (UKXGBP, GRXEUR, FRXEUR, NSXUSD, SPXUSD) and Spot Gold (XAUUSD). Dukascopy's datafeed for
**Wall Street** (USA30IDXUSD, 1-minute BID candles, UTC, prices ×1000), because histdata has no
Dow. Both are free and unauthenticated; Dukascopy is slow and unreliable (one day file per
request, long runs of 503s and handshake timeouts — a day range needs several resumable runs) and
pads closed markets with placeholder minutes, which `duka2bars.py` drops.

**histdata's clock — the trap that cost the first build.** The site calls its stamps EST, but
from 2019 the offset follows the UK/European clock change, not the American one: a stamp is
**Europe/London local time minus five hours**. A fixed +5 h lands every summer bar an hour late;
the first build (22 Sep 2026) was caught by review. `hist2bars.py` converts raw + 5 h as London
time with the UK rule written out (Windows Python ships no zone database); `gen_swing.py` has the
same fix. **The files to 2018 are New York's wall time** (EST or EDT by the American rule), which
differs only in the clock-gap weeks; `tools/range_lib.js` reads both (`NY_UNTIL = 2019`), and the
trend-range and most-active-hour studies, which reach back past 2019, read through it (found by the
review of 15 Dec 2026). Check any new converter against NFP (12:30 UTC) or the London open.

**histdata's partial month — the trap that cost the second build.** A month zip fetched mid-month
stays partial on disk, and until 13 Oct 2026 the fetcher refetched only the last month of its plan;
every bar file lacked 21–30 Sep 2026 and the first October study ran on 27 test days instead of 35.
`fetch_histdata.js` now refetches the **last two months** of its plan on every run (an older zip is
kept only when histdata has nothing larger). Fri 25 Sep 2026 is absent from histdata itself.

**Missing instruments.** `build_board.js` names an instrument whose bar file is absent and leaves
it off that board; a composite then sums the constituents it has.

- **Chicago Wheat** — no free intraday source reaches back six months. The manifest entry points
  at `data/wheat_m{15,5,2}.json`; drop bar files of the same shape there and the row returns.
- **Wall Street** — on the board with 95 days (26 May – 9 Oct 2026) against the others' 125–129,
  because Dukascopy's feed starts on 25 May in this repo. Its server refused most of 21 Sep – 12 Oct
  for an hour on 13 Oct 2026; a loop of resumable re-runs with two-minute pauses got every weekday
  in the end. Expect the same on the next refresh. Re-run `tools/fetch_dukascopy.py` (it skips what is on disk and names what it
  could not get), convert, and rebuild.

**Bars.** `tools/hist2bars.py` and `tools/duka2bars.py` write `[utc_ms, o, h, l, c, real]` at 2, 5
or 15 minutes, buckets aligned to the UTC clock, gaps of up to 20 hours inside a trading week
filled flat at the previous close with `real = 0`.

**Definitions** (`tools/gen_row.js`; constants at its top, thresholds per chart in
`tools/build_board.js`). One rule for every chart, in units of the instrument's own daily range:

| Term | Rule |
|---|---|
| MA | 20-period **simple** moving average of the bar closes, on the continuous series (weekend gaps ignored). Never an EMA: the owner's charts carry the 200, 20 and 8 SMA (22 Oct 2026); the 20EMA of 16 Sep – 22 Oct 2026 was inherited, not chosen |
| scale | 14-day Wilder ATR of UK-calendar-day bars, from completed **trading** days only: Mon–Fri with at least six hours of real bars; the previous close in the true range is the previous *trading* day's |
| move | `d[t] = MA[t] − MA[t−L]`, the MA's move over the last 15 minutes of clock time: `L = round(15 / minutes)` — 1 bar on the 15-minute chart, 3 on the 5-minute, 8 (16 min) on the 2-minute |
| trending | bar: `abs(d) ≥ TH × scale`; window: any of its bars is trending (`agg: any`) |
| TH | **0.0105 on the 15-minute chart, 0.0204 on the 5-minute, 0.0365 on the 2-minute** — fitted, see below (the EMA's were 0.0101 / 0.0204 / 0.0357) |
| trend state | +1 / 0 / −1 with hysteresis: enter at `abs(d) ≥ 2 TH × scale`, hold while the sign is unchanged and `abs(d) ≥ 0.5 TH × scale`; a ±1 → ∓1 flip in one bar is one turn |
| turn | every bar at which the state differs from the bar before, counted in that bar's window |
| open window | at least half of the window's bars are real on at least half of the Mon–Fri days in range |
| valid day | Mon–Fri UK; every board bar on the grid; at least 90% of the bars in open windows real; at least half of those bars move |

`gen_row.js` also accepts `agg: majority | all`, `side` (close on the slope's side) and
`horizon` (the move over 2 × 15 minutes); the study measured them and the board uses none (§6).

**The thresholds are fitted to one intensity, and the intensity is a product choice.** `tools/fit_th.js`
solves, per chart, the threshold at which the chart calls a given pooled share of windows trending
over the 20 histdata instruments and every valid day from 26 Jan 2026 (the first 14 trading days of
the files have no ATR and must be excluded, or they deflate every share). The board ran at the
5-minute chart's share at 0.015 — about 0.59 on live days — until 13 Oct 2026; it now runs at
**0.45** (`node tools/fit_th.js --share 0.45`, which records the fit in **`data/th_fit.json`** under
`sma20`, where `build_board.js` and `close_study.js` read it; `--maLen` fits another length for
research only), so "trending" means a 20SMA move of 3.7%
of a day's range in 16 minutes on the 2-minute chart, 2.0% in 15 minutes on the 5-minute, 1.1% in a
bar on the 15-minute. The study found skill unchanged between shares 0.55 and 0.35 (§7); the rarer
definition was chosen so that a lit cell and a live "trending" mean a move worth the name, at the
cost of fewer cells at the 65–75% control and a lower absolute chance behind each orange bar (the
critic's reservation, §7). Per-instrument shares at the pooled threshold run 0.35–0.53 (USD/JPY,
EUR/JPY, AUD/JPY and Spot Gold lowest; FTSE 100, France 40, USD/CAD, EUR/CAD, EUR/GBP highest);
ratios 2-minute/5-minute 1.79, 15-minute/5-minute 0.51.

**Sample.** **13 Apr – 9 Oct 2026, 26 weeks**, on every row (Wall Street from 26 May, 95 days). 125–129
weekdays per histdata row (holidays and dead-feed days removed by the validity rule; Fri 25 Sep is
missing from histdata; US rows lose 3 Jul and 7 Sep), 24–26 per weekday. Twenty-six weeks because
the study found the profiles stationary across 2026 and skill still rising, slightly, from 13 to 26
weeks (§7); the rarer definition keeps every composite's `lambda` under 100 at this length
(USD pairs 82.3 on the 2-minute chart with the 20SMA, 87.9 with the EMA — at the old intensity it
would have been 119 and broken §2).

**Pipeline** — from the repo root, node ≥ 18 and python 3:

```bash
for s in ukxgbp grxeur frxeur nsxusd spxusd xauusd eurusd gbpusd audusd usdcad usdjpy usdchf \
         nzdusd eurgbp euraud eurjpy eurcad eurchf eurnzd audjpy; do
  node tools/fetch_histdata.js $s 2026 2026 10 data        # yearly/monthly zips; refetches the last two months
  for m in 15 5 2; do python tools/hist2bars.py $s data data/${s}_m$m.json $m 2026; done
done
python tools/fetch_dukascopy.py USA30IDXUSD 2026-05-25 2026-10-12 data   # hours; resumable; re-run until it names nothing
for m in 15 5 2; do python tools/duka2bars.py USA30IDXUSD data data/usa30_m$m.json $m 1000; done
node tools/fit_th.js --share 0.45 --from 2026-01-26 --to 2026-10-09      # only if the intensity or the sample changes materially; writes data/th_fit.json (sma20)
node tools/build_board.js [--from 2026-04-13 --to 2026-10-09]             # thresholds from data/th_fit.json unless --th15/--th5/--th2 override
node tools/close_study.js                                                 # the Market Close table (CLOSE literal, data/close_table.json) and data/close_study.json
node tools/active_hour.js                                                 # the most active hours (ACTIVE literal, data/hour_table.json); its own sample, from 2019: run the fetches of §14.6 first
node tools/board_stats.js                                                 # every board-level figure the comments cite, per chart
node tools/loo_harness.js                                                 # leave-one-weekday-out and null simulation, per chart
```

`build_board.js` writes `data/rows/m{15,5,2}/<slug>.json` (the committed record of every row, with
the exact per-window counts under `meta.counts`), `data/rows/_board.json`, `data/live_tables.json`,
and the `BOARDS` and `LIVE` literals; `close_study.js` writes the `CLOSE` literal, `active_hour.js`
the `ACTIVE` one. The zips, `.bi5`
files and bar files are not committed (`.gitignore`).

The trend-range study reads the same histdata zips over their whole length (from 2000), not this
26-week window, plus IG's own bars, Dukascopy's Wall Street minutes and Yahoo's wheat future; its
pipeline, sources and traps are in §13.

---

## 2. Counts are recovered, not stored per window

```js
lambda = TURNC[i][mode] / openWindows        // expected turns per window if the day were flat
c[k]   = Math.round(t[k] * lambda)           // the integer count behind the window
```

Exact wherever one count moves `t` by more than the 0.01 rounding step, i.e. `lambda < 100`.
Every row on every board is below that (invariant 5) and the recovered counts match the generator's
`meta.counts` in all 7800 cells per board (`board_stats.js` checks it). If a longer sample or a
busier definition ever pushes a composite past 100, shorten the window or raise the threshold:
the 12-month board once ran USD pairs at 258 and 57 of 7746 windows came back one turn off.

---

## 3. The algorithm, in order

The statistics layer is `analyse(ROWS, TURNC)` in `index.html`, run once per board; `B[ch]` holds
each board with its `TURN`, `COMPOSITE`, `AGG_CUT`, `ROW_INS` and `index` (label → row).

### 3.1 Dispersion `phi` — `dispersion(r, idx, TURNC)`

Pearson chi-square of the row's counts split across the five weekday columns, over
`4 × (used − 1)` degrees of freedom. Windows whose 5-weekday total is under 5 are skipped.

**It is not a dispersion estimator, despite the name.** It is a weekday × slot *interaction*
statistic: it diverges with sample length under fixed weekday structure (1.23 / 2.16 / 6.99 at
10 / 52 / 260 days per weekday on simulated data with a 15% pattern) and is blind to whole-day
clustering (0.96–1.01 against true dispersion 1.4–6.8). It survives in the significance tests only
because both errors push the same way there: a too-large `phi` widens the tail and under-flags.
**Do not reuse it anywhere that direction is not safe** — it was in `pTurn` once and understated
the printed figure by up to 17.9 points. Returns `phi` (clamped `>= 1`, for the per-window tail) and
`raw` + `dfPhi` (unclamped, for the omnibus); they are not interchangeable.

Observed on this board (26 weeks, 20SMA): singles 1.00–1.32 on the 15-minute chart (14 of 21 at
1.00), 1.00–1.18 on the 5-minute (14 at 1.00), 1.00–1.14 on the 2-minute (13 at 1.00); composites
Europe 1.12 / 1.34 / 1.40, US 1.45 / 1.32 / 1.53, USD pairs 1.57 / 1.69 / 2.47, EUR crosses 1.00 /
1.02 / 1.47 (15- / 5- / 2-minute). The longer history has inflated the composite values as §3.1
predicts (USD pairs was 1.68 on the 13-week board), which makes the composite tiers more
conservative; the critic of the October study flagged it, and it is accepted as the price of 26
weeks.

### 3.2 Per-window p-value — `poisUpper(c, lam, phi)`

`P(X >= c)` for a quasi-Poisson with `Var = phi·mu`, computed as `gammp(c/phi, lam/phi)` — the
regularized lower incomplete gamma, series below the crossover and continued fraction above.
Verified against direct tail summation to a relative error of 1.6e-10 (study F).

**Two bugs lived here historically; do not reintroduce either.** Summing the CDF and returning
`1 − s` loses the far tail to cancellation, and for integer `c` silently computes `P(X > c)`.

### 3.3 Tiers — the bar colours, on the all-days profile only

Within each **row** family (52 windows), on the all-days profile:

| Tier | Rule | Constant | Appearance |
|---|---|---|---|
| 2 | `p <= ` BH cutoff at 10% FDR | `FDR = 0.10` | solid bright orange |
| 1 | `p <= ` BH cutoff at 40% FDR, not tier 2 | `MID_FDR = 0.40` | dim bar with a light cap |
| 0 | neither | — | plain brown |
| — | `lambda < MIN_LAM` → no tier at all | `MIN_LAM = 1` | hatched, "too few to read" |

`bhCutoff` returns **−1** when nothing passes, so a legitimate cutoff of exactly 0 stays
distinguishable from "no rejections". Do not restore a `cut > 0` guard.

**Weekday profiles carry no tiers and no printed turn figure (13 Oct 2026).** The page computes them
(`TURN[i]["0".."4"]`, used by `board_stats.js` and `loo_harness.js`) but `applyMode` draws a weekday
profile's bars hatched, at their ratio height, with no tier colour and no figure; the chips, the
dashboard and the readout take their turn statistics from `TURN[i].all` whatever heat profile is
shown, and the "Turn spike now" row says "(all-days tiers)" on a weekday profile. The reason is
measured (§7): at 13 days per weekday the weekday tiers fired 0.29 windows per instrument-day
printing a 0.48 chance and delivering 0.33, with no lift at all on FX, and at 24–26 days they are
still a sparse, over-printed subset of the all-days tiers. The all-days profile is where the
statistics live; the weekday heat strip is an overlay with its ±17pp interval.

Current board (20SMA), all six profiles computed, all-days drawn: **15-minute 36 red / 54 capped
on all-days (48 / 101 over all profiles), 5-minute 77 / 95 (122 / 226), 2-minute 191 / 124 (336 /
439)**; every row marked on the 5- and 2-minute boards, 22 of 25 on the 15-minute (AUD/USD, EUR/AUD
and EUR/NZD blank). The FDR bound `sum(m × cut)` over firing families is 4.6% / 5.3% / 6.3% of the
red marks. The EMA board had more of everything (68 / 71, 131 / 99, 195 / 108 on all-days) because
the EMA turned 15–25% more often.

`MIN_LAM = 1` now guards only the all-days profiles, where the smallest `lambda` is 3.1 (Spot Gold,
15-minute), so it never fires there; the weekday families under it are hatched anyway — 74 of 105
single-instrument ones on the 15-minute chart, where a weekday column holds 0.4–1.3 turns per
window on the SMA, 9 on the 5-minute, 1 on the 2-minute. The null simulation (§7) shows the
false-mark rate under flat noise does not move with `lambda` (3.2–6.2 red marks per board across
all six profiles against 48–336 real).

`MID_FDR = 0.40` is kept for coverage of the summary chips: the 40% tier is what lets USD/CHF-type
rows, whose evidence is spread thinly, reach the chips at all.

### 3.4 Row-level structure — `omnibusP(c, open, lam, phiRaw, dfPhi)`

Pearson chi-square of the counts against a flat `lambda`, referred to **F(df, dfPhi)** with
`df = openWindows − 1`. The F reference and the unclamped `phi` are a matched pair (clamping drags a
nominal 0.10 test to 0.076; unclamping alone overshoots to 0.13). Only `out.all.omni` is read;
`out.flat = out.all.omni > OMNIBUS` (`OMNIBUS = 0.10`) feeds tooltip prose **only** — it must
never gate which windows get marked (§6). On this board eight rows are flat on the 15-minute chart
(AUD/USD 0.64, EUR/NZD 0.36, EUR/AUD 0.18, AUD/JPY 0.16, USD/JPY 0.14, EUR/GBP 0.13, Spot Gold 0.13,
EUR/CAD 0.10 — the SMA turns less, and the 15-minute chart has the fewest turns to begin with), one
on the 5-minute (AUD/JPY 0.13) and none on the 2-minute; on the EMA none was flat anywhere.

### 3.4b The summary chips

The three lists at the top follow **both** marked tiers of the **selected panel's chart**, sorted
strongest-first, tier 1 drawn as an outlined chip. They read `tier[k] > 0` on the all-days
profile. 25 of 25 rows can reach the chips on the 5- and 2-minute boards, 21 on the 15-minute. The
header's other rows are not tier lists: **Most active hour**, what is in its hour now and what comes
next (§14.5), **Market close**, the heads-up for the cash closes (§4), and the news now and next.

### 3.5 Composite detection — `COMPOSITE`

Derived, not hardcoded: a `big` row is a composite exactly when the shortest run of non-`big`
rows following it in its group has turn totals summing to its own. This excludes **Spot Gold**,
which is drawn `big` but is a real instrument. It depends on invariant 2 and on constituents
immediately following their composite in `ROWS` order, which `build_board.js` guarantees. All four
composites are complete on every board (3× / 3× / 7× / 6×).

### 3.6 The printed percentage — chance of at least one turn

The figure on each bar is `P(at least one turn in this window on a given day)`, with
`mu = c[k] / days`:

```js
pTurn = 1 - Math.exp(-mu)     // Poisson; deliberately does NOT use phi
```

**It is not `c/days`** — that is a rate and exceeds 1 on the busiest composite windows.

**Why no `phi`.** See §3.1. `1 − exp(−mu)` is by Jensen an **upper bound** on P(at least one) for
any mixed-Poisson day model. The study measured it held out: on flagged all-days windows of single
rows it is on or slightly above the observed rate (printed 0.30 against 0.30 observed at 13 weeks,
0.27 against 0.29 at 26 — slightly conservative), on the composites it is visibly a bound (USD
pairs printed 0.72 against 0.62 delivered on tier-2 windows, because the seven pairs' turns
co-move), and only on unflagged low cells does the held-out rate run a few points above it. Keep
the "up to" wording. The largest printed figure is 83% (on the 2-minute chart); the charts' maxima
are 67% / 75% / 83% (15- / 5- / 2-minute; on the EMA 76% / 85% / 90%). The dashboard prints the
row's flat-day figure beside it ("turn 32% (row 15%)") because a tier is a relative claim.

### 3.7 Other constants

- `AGG_Q = 0.85` — composite rows only: bright orange fill where `pTurn` reaches that percentile
  of **that row's own** all-days spread. Current cuts (15 / 5 / 2-minute, 20SMA): Europe 15 / 28 /
  41%, US 17 / 31 / 45%, USD pairs 25 / 43 / 66%, EUR crosses 24 / 43 / 61%, lighting 8–10 cells
  each on the all-days profile. **Do not generalise this to single instruments** (§6).
- `MIN_N = 10` — days below which a heat cell is hatched as a thin sample; no profile is thin on
  this board (weekday profiles hold 16–26 days). The `±` the readout prints beside every share
  carries the width: ±17pp on a weekday profile, ±8pp on all-days.
- Wilson intervals carry the heat strip; Byar's Poisson interval carries the bar tooltip (spanning
  1.0× on 63–91% of all-days windows depending on the chart, 93–97% of weekday ones).
- `TURN_RISK = 0.40`, `START_LIKELY = 0.30` — the live-layer levels at which a dashboard cell is
  outlined amber ("turn risk") or green ("start likely"); the figures themselves are always printed.
- `FRESH_SEC = 180` — a live instrument is fresh when its last bar is within 3 minutes plus the
  feed's declared delay; otherwise the cell falls back to the climatology and says how old the bars are.

---

## 4. What the page draws

- **Overview dashboard** (`#dash`, `buildDash` / `updateDash`): a grid of the 21 instruments by the
  three charts plus a news column, under three summary rows (one per chart) and a key. Each cell
  carries three lines. With fresh live bars: the live state — `▲ trending 1.6×` (a trend state with
  the slope at or above the threshold), `▲ trending · forming` (slope above the threshold, state not
  yet entered), `▼ trend fading 0.7×` (state held, slope under the threshold), `▲ run fading` (no state
  and the slope under the threshold while the trend range's run, §13, is still open) or `— flat 0.3×` —
  then the lookup figure for that state (in a trend: turn within 15 and 30 minutes and the state's
  age; flat: a trend starting within 15 and 30 minutes and, in hours, the next window trending),
  then this window's history. Without live bars: the window's climatology (share, the turn figure
  with the row's flat-day figure, tier marks), coloured with the strip's heat ramp. Cells are
  outlined amber when the turn figure reaches `TURN_RISK`, green when a start reaches
  `START_LIKELY`, tagged with the news phase in effect (below), and carry the feed's delay or
  staleness. The slope ratio is floored to one decimal so `1.0×` always means at or above the
  threshold. The key says what "trending" means here: the 20SMA is moving; it says nothing about
  which way price goes next (§7).
- **Most active hour** (`#hours`, `buildHours` / `updateHours`, since 15 Dec 2026): under the dashboard, a row
  for each index and pair, Spot Gold and Chicago Wheat (since 16 Dec 2026) with the hour in which trends cover the most ground, its session drawn by the
  quarter-hour with the clock's line across it, the multiple of an average hour, the next best hour and how often
  the hour was the busiest of its day; and a **Most active hour** row in the header (`#hourlist`, `hoursHead`)
  with what is in its hour now and what comes next. The days of the releases that move a row (payrolls, Fed
  decisions, US CPI and retail sales, the ECB, the Bank of England, the RBNZ, the RBA, Canada's jobs and CPI, USDA's WASDE and Grain Stocks reports), New
  York's holidays, Christmas Eve, closed exchanges, early closes and the clock-gap weeks change what it says; the date
  decides, never the Day profile. Strings in `MV.hours`, data `ACTIVE` (§1, §14).
- **Market Close** (`#close`, `buildClose` / `updateClose`, since 22 Oct 2026): under the most active hours,
  a grid of the six index rows under their Europe and US pools, by chart (2- and 5-minute) and window
  (the last 90 and the final 15 minutes of the cash session). Each cell: `follows 44% · reverses 56%`
  with the larger in bold, then the days behind it (instrument-days on a pool) and the ± half-width,
  then on the all-days profile the Mon–Fri follow shares and on a weekday profile the all-days
  figure. It follows the Day profile like the strips do ("for the day I'm trading" is Auto); a cell
  is outlined amber when its 95% interval excludes 50% and hatched under `MIN_N` days; the note
  names the profile and the per-cell day range, the footer the definitions. Data: the `CLOSE`
  literal (§1, §12). The strings live in `MV.close`.
- **Market close heads-up** (`#closelist`, `closeHeadsUp`, since 22 Oct 2026): a row in the header
  beside the trend, turn and news lists. For each market whose cash close is still ahead or under way
  it names the window coming next with its time on the clock toggle — the last 90 minutes until it
  starts (15:00 UK / 14:30 New York, so the clock-gap weeks land an hour earlier), then the final 15,
  "now" while that runs — followed by a chip per index with that window's follow-or-reverse share on
  the selected profile and chart (the 5-minute when the 15-minute panel is selected), strongest first,
  solid when the 95% interval excludes 50% and outlined when it does not. "—" outside hours; "today's
  closes are done" after the US close. Strings in `MV.closeHead`.
- **Three panels** behind tabs (15-, 5-, 2-minute; the choice is kept in `localStorage`), each the
  familiar board: composite rows on their own band with a `N×` badge, section headings naming the
  chart, right-hand mirror labels at ≥1500px, a cursor readout and crosshair, `--pv` from the real
  column width, numbers only at `colWidth >= 26px`. The tab note prints the panel's sample, its
  threshold, the profile, and how the last four weeks of the sample compared with the window
  (`LIVE.regime`, shown and never applied — §6); on the 15-minute panel it adds that the
  time-of-day profile predicts little of a given day.
- **Day profile** defaults to **All**. `Auto` follows the real UK weekday (re-derived every tick,
  weekends fall back to all-days) and the Mon–Fri buttons pick a day; on any weekday profile the
  heat strip changes and the turn statistics stay on all-days (§3.3).
- **Trend if ≥** outlines every heat cell meeting the threshold, in every profile. Default **65%**
  since 13 Oct 2026 (it was 75% at the old intensity): at a pooled share of 0.45 a 65% cell is about
  1.45× the base, and the all-days 2-minute board holds 17 single-instrument cells at or above 75%,
  the 5-minute 5, the 15-minute none (27 / 9 / 0 on the EMA).
- **Preview time** with − and + buttons stepping one window; the dashboard shows the climatology of
  the previewed window and hides the live state while previewing.
- **Mini brief** (`#mini`): the greeting, what is trending at the threshold on the selected chart,
  which rows carry a turn spike now and next, the live sentence (what the live chart is trending on,
  where the slope is fading and how likely a turn is, where a trend may be starting; or that the
  live layer is dark), and the news calendar. Strings live in `MV`, chosen by weekday.
- **News on the board.** `news.js` fetches `data/ff_week.json`; today's high and medium windows are
  bands on every row the event hits (a composite carries its constituents'), two header rows list
  the windows overlapping now and next, and the dashboard's news column lists each instrument's
  phase in effect, then its next two events. **News phases** (`NEWS_RULES`, measured in §9b and
  kept only where they replicated): after a high-impact data print or a rate decision, `0–15 min`
  "turn risk ×3" (the 20MA turned 3.3–3.4× as often as usual and turned at all on 63–72% of charts)
  and `15–30 min` "post-release trend" (trending bars 1.6× usual, turn risk ordinary); during a
  speech, `0–15` no change and `15–30` "headline risk ×1.7" (one three-week sample); after a
  medium-impact release, `0–10 min` "release quiet ×0.5" (one sample). Minutes, statements and
  assessments are treated as speeches whatever the feed calls them. A phase is a tag and a tooltip
  sentence; it never alters the live figures, which are calibrated on all days. The multipliers were
  measured on the 20EMA state (§9b) and have not been re-measured on the SMA.
- **Live layer** (`loadLive`, `liveState`): every 20 s the page fetches `live.json` from its own
  origin when served by the helper, else `http://localhost:8787/live.json`. For each instrument and
  chart it takes the last 120 bars, computes the 20SMA, the slope `d = MA[t] − MA[t−L]`, `r = |d| / (th × ATR)`
  with the helper's ATR (fallback `LIVE.atr`), replays the hysteresis state and its age, reads the
  price side and whether `r` rose over the last `L` bars, and looks up `LIVE.tables` (§1). A lookup
  cell with fewer than 300 historical bars falls back to its age marginal, because the fresh-flat
  cells (a state a few bars old with the slope already at 1.5–2×) are V-reversals read through an
  unsigned slope and print figures no bar delivers. The header shows the feed's source, instrument
  count and oldest bar; a feed older than 15 minutes is "stale" and the cells fall back.
- **Trend range** (since 12 Dec 2026; `rangeInfo`, strings in `MV.range`, data from `ranges.js`,
  §13). Under every row label on the panels, `avg 197 · best 233` in points for the session of the
  window under the cursor or the clock. Each dashboard cell carries a fourth line: without a trend in
  progress the session's `range avg · best`, with a trend the helper reports (`run`, §11) `▲ run 212 ·
  avg 197 · best 233` (the run amber past the average, red past the best), a meter running to 1.5× the
  best with ticks at the average and the best, and under it what bars like the last completed one went
  on to do: `high in 74% · past it within the hour 31%` (or "a new high in the bar now forming" /
  "confirmed in the bar now forming" while there is nothing to read); the tooltip adds where trends at
  bars like it ended (half at or past one figure, a quarter at or past another; with no completed bar to
  read, at a bar it assumes and names, §13.5). The figures carry
  the day type's factor for each figure (the average's printed: `Fri ×0.93`), the ATR regime's (`ATR rising ×1.05`), on a US market holiday what such days did
  (`Labor Day: ×0.7 not applied`, §13.4), and the ATR's date in red once it is two or more trading days old; the tooltip spells out every figure, the session and the sample. The
  summary row of each chart adds a chip per run already past its best (`Germany 40 ▲ run 260 · best
  233`, up to five, furthest first), the mini brief names them, the readout prints the cursor's session with
  its top tenth, and the key says whose ATR the points stand on. The day type follows the Day profile
  (Mon–Fri pick a weekday; All and Auto read today's date, news feed and `data/us_events.json`). The
  points use the helper's ATR only when it streams IG's feed (§13, the ATR).
- `favicon.svg` is the board's own.

---

## 5. Refreshing the data

The sample is **13 Apr – 9 Oct 2026** on every row (§1b). histdata serves the current month a few
days behind and fills it in as the month goes on; the window can be moved forward whenever a new
full week is in.

### Step 1 — rebuild the rows

Run the pipeline in §1b with new `--from`/`--to` dates (keep whole weeks, Monday to Friday).
`build_board.js` checks invariants 1 and 3 and prints each row's days, turns a day and mean share;
read that output. A row with fewer days than the others has lost them to the validity rule or to a
feed gap — check the bars (the September 2026 hole was found by the study, not by the build) before
accepting it. Wall Street needs the Dukascopy pull to have reached the end of the window.

### Step 2 — what changes with the sample

Every statistic is derived at load. The thresholds need refitting only if the intensity is changed
or the sample moves materially (`fit_th.js` prints the per-instrument shares, which should stay
near 0.45 pooled, and writes `data/th_fit.json`, which `build_board.js` and `close_study.js` read).
A longer sample raises `lambda` (watch invariant 5) and the composite `phi` (§3.1). The live tables
are rebuilt from every valid day on disk by the same run; `close_study.js` must be re-run for the
Market Close table to follow the new bars, and `active_hour.js` for the most active hours (its sample
starts in 2019 and does not move with the window).

### Step 3 — recompute every hardcoded figure

**This is where a refresh goes wrong.** The code comments and this file carry specific numbers
describing *this* sample. `node tools/board_stats.js` prints every board-level figure per chart
(tiers by class, the FDR bound, `lambda` and turns-per-day ranges, Wilson widths, the trending
share, `AGG_CUT`, the live tables and the regime ratios, count recovery); `node tools/loo_harness.js`
prints the held-out and null-simulation figures. A refresh is a diff against their output. The
figures in §3, §4 and §7 of this file are the ones to recompute; the study's out-of-sample
figures (§7) describe the method on the data of 2026 and should be re-run, not edited, if the
definition or the sample changes materially (`tools/eval_lib.js`).

---

## 6. Rejected approaches — do not reintroduce

Each was built, measured, and removed. The measurements are in §7 or in the code comments.

- **The weekday profile as the default, or weekday turn tiers.** Out of sample the same-weekday
  share predicts worse than the all-days share on 21 of 21 instruments in both test blocks (skill
  0.022 against 0.074), is over-confident by 13–21 points in its top bin, and no pseudo-count toward
  all-days ever beats plain all-days (m = 50 is a wash). Its tiers printed 0.48 and delivered 0.33.
- **A single pooled amplitude cutoff** for turn marks (the original rule): because `t` is
  normalised to mean 1.0 it ranks rows by dispersion, which is mostly sample noise. A single
  absolute level for the composite bright fill, and top-of-own-range highlighting on single
  instruments, fail the same way (the 12-month measurements are in the code comments).
- **Colouring single rows by `pTurn` instead of the tier.** An amplitude ranking (0.169 held-out lift
  against 0.399 for the test on the 12-month board), and `pTurn` is exactly the figure that over-prints
  where it would be read (weekday cells, composites). Print the base rate beside the tier instead.
- **An omnibus gate licensing bare per-window tests** (~312 uncorrected tests per gated row; 201
  false marks on the 12-month board against 20 for BH).
- **Using `phi` in the printed probability**, **`P(X > c)` as the p-value**, **summing the CDF**,
  **clamping `phi` inside the omnibus** — see §3.
- **One threshold on every chart.** The faster average moves more over 15 minutes; the thresholds
  are fitted to one pooled share per chart (§1b).
- **An EMA anywhere.** The owner's charts carry the 200, 20 and 8 SMA; a 20EMA defined the board
  from 16 Sep to 22 Oct 2026 by inheritance, and its turns came earlier and 15–25% more often than
  the turns on the owner's chart. `eval_lib.js` has no EMA path any more; do not add one back.
- **The 8SMA or the 200SMA in the trend definition.** The owner predicts trends on the 20SMA alone
  (22 Oct 2026): the 8 is a power-trend average, used only once a strong trend is running, and the
  200 a bias. Measured once in the close study before the ruling, an 8SMA state read the close no
  better than the 20's and the side of the 200 moved the price reading by at most two points (§12).
- **`majority` or `all` bars in the window, the price-side rule, or a 30-minute move** as the
  definition of trending. At matched rarity `any` is more predictable on every chart (2-minute skill
  0.095 against 0.053 for `majority` and 0.002 for `all`); `side` changes under 2% of windows and is
  an identity on the 15-minute chart; the 30-minute horizon is less predictable on every chart.
- **Recency weighting** — a 6-week window, a blend of 6 and 26 weeks, or scaling the profile's level
  or the turn rate by the last four weeks. The profiles are stationary across 2026 (temporal and
  interleaved split correlations within 0.03), a 6-week window loses to 13 on every chart (t 5–7),
  and a level adjustment lowers skill in 12 of 12 configurations: the recent deviation does not
  predict the next week's (r −0.12 to +0.20). `LIVE.regime` is shown, never applied.
- **Reading the 15-minute heat strip as a prediction, or the 15-minute turn tiers as a mark.** The
  15-minute time-of-day profile has skill 0.003–0.024 and AUC 0.56–0.57, its 75% cells deliver 0.70,
  and its tiers are right one time in five; the 15-minute state adds at most 0.005 to the 2-minute
  live read. The panel is a separate view; its value is the live state as context.
- **Treating the three panels as a confirmation stack.** The 15- and 5-minute states add at most
  0.015 to the 2-minute state's out-of-sample skill, and a 2-minute trend running *against* the
  15-minute state is more, not less, likely to show a trending next window (0.894 against 0.826),
  because "trending" is unsigned.
- **The pre-release lull and the post-release "turn risk ×0.4"** from the three-week news study:
  on the year's eight NFP releases the quarter-hour before a print ran at 0.68× turns (not a lull
  worth drawing) and minutes 15–30 at 1.18× (not 0.4×). The 15-minute news band as a turn signal:
  1.11× over 547 cells.
- **Requiring the hour before 08:00 on the grid**; **every UK calendar day in the ATR**; **a
  fixed +5 h on histdata's stamps**; **treating Dukascopy's placeholder minutes as bars**;
  **keeping old-definition rows alongside rebuilt ones**; **a 5-minute ATR(14) as the scale**;
  **scaling the threshold by `sqrt(minutes/15)`** — each is explained at the function or in §1b.

---

## 7. Verification, and what the board is worth out of sample

### 7a. The accuracy study of 13 Oct 2026

**Measured on the 20EMA the board carried at the time.** The 20SMA that replaced it on 22 Oct 2026
coincides with it on about three quarters of state bars at a matched threshold and never opposes
it, so these conclusions are expected to hold; the weekday-pooled checks at the end of §7 were
re-run on the SMA and agree, the walk-forward figures below have not been re-run.

Six studies on `tools/eval_lib.js` (A: the current board; B: definitions; C: history and profile;
D: the live state; E: news; F: an adversarial re-implementation that reproduced the committed rows
and every harness figure from the prose alone), then a critic who re-ran eleven analyses of his own.
Walk-forward: each test week predicted from the weeks before it; test blocks 24 Aug – 9 Oct and
15 Jun – 31 Jul 2026; 20 histdata instruments; Brier skill over a flat row, AUC, the observed rate
behind cells printed at or above 75%, and the held-out rate of at least one turn behind each tier.
Pooled figures carry day-clustered bootstrap intervals. The conclusions, in order of weight:

1. **The live state carries the information.** P(turn within 15 min | in a trend) from the slope
   ratio alone has out-of-sample Brier skill 0.175 / 0.228 / 0.154 (2 / 5 / 15-minute); adding the
   price side 0.251 / 0.259; the climatology tier alone 0.000. Price on the wrong side of the slope
   ends a 2-minute trend within 15 minutes 90–95% of the time. At window level the previous window's
   state scores 0.261 against the climatology's 0.074. The 15- and 5-minute states add ≤ 0.015.
2. **Nothing says which way price goes next.** Over 353,958 2-minute trend-state bars the close
   moved in the trend's direction over the next 30 minutes 49.3% of the time (48.3% at r ≥ 3, 48.9%
   in tier-2 windows, 49.0% with the 15-minute chart agreeing); MFE +0.081 ATR against MAE −0.079.
   "Trending" means the average is moving. The page says so in the dashboard key.
3. **The weekday profile was the one avoidable fault** (§6).
4. **A solid orange bar is a one-in-three event on the indices and one-in-four on FX.** Tier-2 hit
   0.318 against a base of 0.147 (n 1,383); held-out turn ratio 2.29. Tightening the FDR to 0.02
   raises the hit to 0.348 and cuts the flags by 45%; nothing lifts it above ~0.36–0.40 on an index.
   The enrichment is mostly trend **starts**: entries double in flagged windows at every slope ratio,
   while the flag adds nothing to whether a trend in progress ends.
5. **The climatology's ceiling is low and already reached.** All-days skill 0.074 (AUC 0.674); a
   profile fitted on the test weeks themselves reaches only 0.124 / 0.700; 75% cells deliver 0.80
   (indices 0.86, FX 0.75); the profile shape is stable (split-half 0.88 on the 2-minute chart, 0.73
   on the 5-minute).
6. **The 2-minute chart carries the most time-of-day signal for every class, FX included** (the 14
   FX pairs 0.085 mean skill on the 2-minute chart against 0.058 on the 5-minute, higher on 14 of 14);
   the 15-minute chart has essentially none.
7. **The definition is a presentation choice, not an accuracy one** (§1b, §6).
8. **History: 13 weeks is within 0.006 skill of anything longer; 6 weeks is not** (printed turn
   figures overstated by 4–14 points below 13 weeks); no recency weighting helps.
9. **News: the post-print burst replicates** (3.44× on eight NFPs, a turn on 72% of charts within 15
   minutes, 79% of those flat going in); the band and the "hold" do not (§4, §9b).
10. **Composites print high on FX** (USD pairs 0.72 printed against 0.62 on tier-2 windows); the
    average of a row's own profile and its group's beats its own by 0.003–0.008 (not implemented).

The critic's overrules that shaped the shipped design: no regime scaling; no weekday tiers or
printed figures; news rules trimmed to what replicated; lookup cells under 300 bars merged into
their marginals; 26 weeks kept only because the rarer definition keeps `lambda` under 100 (it would
not have at the old intensity). Not yet done, and worth knowing: a trade rule with stops and targets
on the live state (close-to-close shows no directional edge; a rule could still have one);
validation of the state shares on IG/ProRealTime bars; the UK/US clock-gap weeks (9–27 Mar 2026),
where the US rows' features land four windows early under the UK bucketing.

### 7b. The harness — `tools/eval_lib.js`

`load(sym, minutes, from, to)` prepares a bar file (cached); `outcomes(P, def)` gives per-day ×
per-window trending flags and turn counts under a definition; `fitTh(Ps, def, share)` solves a
threshold; `walkForward(O, {trainWeeks, testFrom, testTo, shrink, thr})` scores held-out weeks
(Brier skill, AUC, reliability, precision at the threshold, the tiers' held-out hit rates);
`splitHalf(O)` is the profile's reliability; `stateRows(O, {hBars})` tabulates the bar-level state
against the next 15 or 30 minutes; `bucket()` groups it. `node tools/eval_lib.js eurusd 5` prints a
demonstration. Start day ranges on or after 26 Jan 2026 (the first ATR); `walkForward` skips a test
week with no days without counting it, so read `weeksScored` and the day counts, not the brief.

### 7c. Load the statistics layer in node

`tools/page_stub.js` loads `index.html`'s script with a DOM stub and returns
`{BOARDS, LIVE, CLOSE, ACTIVE, B, CHARTS, LABELS, ..., buildClose, updateClose, buildHours, updateHours, hoursHead, hourKeys, relShift, halfDay, closure}`; `board_stats.js`,
`loo_harness.js` and `gen_row.js --compare` use it. The stub drops the kick-off line `build();
buildDash(); tick(); setInterval(tick, 1000);` — keep that line exactly, or update the stub
(`buildClose()` and `buildHours()` are called from inside `buildDash()` for that reason).

### 7d. Render and inspect

```bash
CHROME="/c/Program Files/Google/Chrome/Application/chrome.exe"
node tools/live.js                      # optional: the live layer; then open http://localhost:8787/
"$CHROME" --headless --disable-gpu --dump-dom --virtual-time-budget=10000 \
  --window-size=2560,1400 "http://localhost:8787/index.html" > dom.html
```

To see a live weekday board out of hours, prepend a `<script>` that replaces `Date` with a
subclass whose no-argument constructor returns a fixed instant (the rig used on 13 Oct 2026 froze it
at Tuesday 13 Oct, 10:07 UK, and appended a probe that clicked the Auto profile and the 5-minute
tab before dumping the state; the 22 Oct rig did the same and wrote the Market Close section's cells
into a `<pre id="probe">`). Without the helper, `python -m http.server 8790` serves the repo well
enough for the dump. Opened from `file://` the news and live fetches are refused; the page then says
so rather than nothing.

### Checks that should pass after any change

| Check | Expected |
|---|---|
| Script parses | `new Function(scriptBody)` throws nothing |
| No runtime errors | dumped DOM contains no `Uncaught` / `ReferenceError` / `TypeError`; no `NaN` / `undefined` in the dashboard cells |
| Tooltips | 3900 bar tooltips and 3900 heat tooltips (3 boards × 25 × 52) |
| Weekday profile | 0 tier classes, 0 printed figures, every bar hatched on the selected panel; the turn chips carry "(all-days tiers)" |
| Printed % | every value `< 100%` |
| Tiers on closed/weak | **0**; tier 2 ⊂ tier 1's cut |
| CI vs verdict | **0** windows whose printed interval excludes 1.0× while the text says "within ordinary variation" |
| Dashboard | 63 cells, none `na` on a complete board; 63 live cells with the helper streaming; each live cell has three lines, and every cell a fourth, the trend range (§4), with a run and a meter wherever the helper reports an open trend |
| Trend ranges | `node tools/range_stats.js` prints "ranges.js RANGE_DATA: matches data/range_table.json"; `ranges.html` lists 22 rows on both chart groups with no `NaN` / `undefined` in the text or the tooltips, and its detail, side panel and calculator fill for a selected row; `ranges-print.html` lays out as four A4 pages, none past 278 mm; `swing.html` carries a range line under each of its 20 names in each of its three sections; no page throws without the helper or from `file://` |
| Market Close | 32 cells, none `na`, no `NaN`; on a weekday profile the note names the weekday and each cell's third line carries the all-days figure; the `CLOSE` literal is found by `^const CLOSE = {...};$` |
| Market close heads-up | before 15:00 UK the header row lists both markets' last-90 windows with times and six chips; 15:00–16:30 Europe shows its final 15; after 16:30 the US alone; after 21:00 "today's closes are done"; "—" out of hours |
| Most active hour | 22 rows under five headings, no `NaN` / `undefined`; four bright quarter-hours a row; on an ordinary weekday 08:00 ×3, 14:30 ×3, USD/JPY, Spot Gold and Chicago Wheat, 15:00 ×13, four empty quarter-hours on gold's strip and three on wheat's, the amber line at the clock's time and `now` on the rows whose hour it is; frozen at Fri 8 Jan 2027 13:40 UK nine pairs, FTSE 100 and Spot Gold carry `Payrolls` (USD/JPY keeps 14:30), at Wed 27 Jan 2027 19:20 eleven pairs, the US indices and Spot Gold `Fed`, at Thu 17 Dec 2026 12:10 GBP/USD and EUR/GBP `BoE` now and five pairs `ECB` at 13:15, at Wed 10 Feb 2027 01:20 NZD/USD and EUR/NZD `RBNZ` at 01:00 and Chicago Wheat `WASDE` at 17:00, at Tue 12 Jan 2027 17:10 Chicago Wheat `WASDE` now, at Wed 31 Mar 2027 17:10 Chicago Wheat `Grain stocks` now, at Fri 12 Mar 2027 13:40 USD/CAD and EUR/CAD `Canada jobs`, at Mon 18 Jan 2027 the US rows and Chicago Wheat `closed`, twelve pairs and Spot Gold `not today`, USD/CAD `Canada CPI`, EUR/CAD `US holiday` and the note the pairs' own hour, at Tue 16 Mar 2027 14:00 the US rows, Spot Gold and Chicago Wheat at 13:30, EUR/USD and USD/JPY `US retail` at 12:30 and the clock-gap note, on 24 Dec 2026 Germany 40 `closed`, the pairs and Spot Gold `Christmas Eve` and the early closes in the note (Chicago's at 18:05), on 25 Dec every row `closed`, on Fri 24 Dec 2027 the US rows, Spot Gold and Chicago Wheat `closed` and the note that New York is shut for Christmas, on Fri 26 Mar 2027 (Good Friday) Spot Gold and Chicago Wheat `closed` (outside the calendar feed's week the page knows a release only from `ACTIVE.dates`, which holds the days after the build's last: after a rebuild, move a check whose day has passed to the kind's next date); the `ACTIVE` literal is found by `^const ACTIVE = {...};$` |
| Section headings | each panel's sections name its chart |
| Composite badges | Europe 3×, US 3×, USD pairs 7×, EUR crosses 6× on every panel |
| Invariants | `build_board.js` prints invariant 1 ok and invariant 3 worst ≤ 0.26 on each chart; `board_stats.js` prints count recovery 0 of 7800 differ per chart and max `lambda` < 100 |
| Event clock | in the converted bars, NFP (first Friday, 12:30 UTC) and the London open (07:00 UTC in summer, 08:00 in winter) are the largest bars of their day |
| Live helper | `/live/status` shows 21 instruments streaming; the page's header reads "live tradingview · 21 instruments" |

### Held-out and null figures (`tools/loo_harness.js`, 22 Oct 2026, 20SMA)

Leave-one-weekday-out (train on 4 weekday columns, score on the 5th; `phi` from the training
columns only): tier 2 hit rate 84.5% / 85.0% / 86.3% (15 / 5 / 2-minute; 148 / 320 / 790 flags)
against 43–45% for a random window; mean lift 0.80–1.13; a budget-matched amplitude cutoff scores
73–84%. Null board (flat Poisson counts at each profile's real `lambda` through the real pipeline,
Mulberry32 PRNG): 3.2 / 6.1 / 6.2 red and 19 / 37 / 44 capped false marks per board over all six
profiles, against 48 / 122 / 336 red and 101 / 226 / 439 capped real. On the EMA (13 Oct) the same
check gave 81.7% / 84.2% / 87.5% on 262 / 474 / 833 flags and 5.2 / 6.8 / 6.6 red false marks
against 115 / 214 / 410 real. This is the weekday-pooled check the board has always had; the
forward-in-time figures are §7a.

---

## 8. Conventions

- Four pages, cross-linked in the header, and a printable sheet: `index.html` the board and
  dashboard, `brief.html` the news spikes, `swing.html` the overnight session (§10), `ranges.html`
  the trend ranges and `ranges-print.html` their A4 sheet (§13).
- All times are **UK clock time**. Slot `k` starts at `08:00 + 15k`. The EST toggle shifts labels
  only; the data is not re-bucketed. For the ~4 weeks a year when UK and US clocks are out of step,
  US-session features land four slots earlier than labelled (the study measured it: US Tech 100
  trends in the 13:30 window on 11 of 11 gap days against 0.67 of other days).
- Editing files from a shell: template literals, `×`/`—`, apostrophes and backslashes get mangled by
  bash quoting and heredocs in this harness. Put edit scripts in a file (the editor's write tool)
  and run them with node; `node tools/apply_edits.js edits.json` applies `{old, new}` pairs.
- Line endings: `.gitattributes` keeps every text file LF. The tools find the `BOARDS`, `LIVE`,
  `CLOSE` and `ACTIVE` literals by exact anchors (`^const BOARDS = {...};$`, `^const LIVE = {...};$`, `^const CLOSE
  = {...};$`, `^const ACTIVE = {...};$`, one line each) and normalise CRLF on the way in; `range_study.js` finds `RANGE_DATA` in
  `ranges.js` the same way (`^const RANGE_DATA = {...};$`). The `.vs/` workspace files are tracked
  and binary.
- Commits: local commits at each verified step, **one push per job** — every push costs the owner a
  Pages deploy and Actions minutes (22 Oct 2026). Pull with rebase before that push; the calendar
  workflow commits up to hourly in the trading day (§9).
- Prose is deliberately specific about uncertainty. If a change makes a stated number wrong,
  change the number — do not soften the sentence into something unfalsifiable.
- `README.md` is empty; this file is the documentation.

---

## 9. `brief.html` — news spikes for the week

A second static page, sharing `news.js` with `index.html` and linked from its header. It draws the
Mon–Fri news calendar as news-spike windows on a UK-time axis, one row per day, for the 22
instruments (its own list in `news.js`; it keeps Chicago Wheat), with a next-spike countdown,
today's windows, a compact line per other day, and a list of high-impact times for the
ProRealTime News Blackout indicator (12 slots).

**A spike window is not a blackout** (renamed 21 Sep 2026, at the owner's request): the window is
where the move is likely to fall, and the page exists so the owner knows it is coming. The one
place the old word survives is the heading **For the News Blackout indicator**, the indicator's own
name.

**Data.** `data/ff_week.json` is the Forex Factory weekly feed
(`nfs.faireconomy.media/ff_calendar_thisweek.json`), filtered to USD EUR GBP JPY CHF CAD AUD NZD CNY
and written by `tools/fetch_ff.js`. `.github/workflows/ff-calendar.yml` runs it **hourly from 08:00
to 16:00 UK on weekdays and twice in between, about 22:00 and 06:00 UK, every day** (since 22 Oct
2026; it ran every two hours around the clock before, 16 commits between 13 and 22 Oct), and commits
only when the events change — pull before pushing. GitHub's cron is UTC, so the file carries a BST
line for April–October and a GMT line for November–March; the clock-change weeks are off by an hour
for a few days. The pages re-read the committed file every 30 minutes, which costs nothing on GitHub.
The feed rate-limits frequent pulls. Feed times carry a US Eastern offset; the pages
convert with `Intl` to `Europe/London`.

**Shared module.** `news.js` (`window.NewsFeed`) holds the currency-to-instrument map `CCY`, the
window rules `windowFor`, `instrumentsFor` (in the caller's board order), UK-time conversion, the
recurring USDA slots and `fetchWeek()`. Edit a rule once, there.

**Rules the page applies:**

| Thing | Rule |
|---|---|
| Spike window | high 5 before / 20 after; medium 5 / 15; low 0 / 5; high-impact policy-rate decisions 10 / 30; speeches, press conferences, testimony 0 / 30 |
| Instruments hit | fixed map by currency in `CCY`: USD also maps to US 500, US Tech 100, Wall Street, Spot Gold; EUR to Germany 40, France 40; GBP to FTSE 100; CNY to AUD/USD, AUD/JPY, NZD/USD; crude oil titles add USD/CAD, EUR/CAD |
| Chicago Wheat | synthetic USDA slots: Crop Progress Mondays 16:00 ET (April–November), Export Sales Thursdays 08:30 ET; unverified |
| Week shown | the UK Mon–Fri containing today; at weekends, the week the feed covers |
| Holidays | feed items with impact `Holiday` print as a row note, not a bar |

**Voice.** Every string a person reads lives in the `VOICE` object (brief.html) and `MV`
(index.html), in a courteous, dry register: facts first, variants chosen by the UK date so wording
holds all day and differs tomorrow, the owner addressed by name once in the salutation, no
exclamation marks, British spelling, "say what is, not what is missing", unknown never dressed as
quiet. The layout, briefing panel, state-driven quirks and the verification states are as built on
20–21 Sep 2026 (see the git history of this section for the full list); nothing in brief.html
changed on 13 Oct 2026.

### 9b. What news does to the chart — the evidence behind the dashboard's phases

Three weeks (21 Sep – 9 Oct 2026, 36 high- and medium-impact releases, 20 instruments) at the old
intensity and on the 20EMA state (not re-measured on the SMA), with the critic's out-of-sample check
on the year's eight NFP releases (76 instrument-releases). The 15-minute band as drawn carries no turn information (1.11× the same
clock windows on other days, 547 cells); the signal is at the bar level. A **high-impact data
print** multiplies turns 3.3× in the fifteen minutes from the release (3.4× on the NFPs; a turn on
63–72% of charts, 79% of those flat going in), almost all of it in the first ten minutes; in the
following quarter-hour trending bars run 1.6× usual (both samples) while turn risk is ordinary
(1.2× on the NFPs; the three-week sample's 0.4× did not replicate). The quarter-hour before a print
is not a reliable lull (0.68× on the NFPs). A **speech** moves the chart in its second quarter-hour
(1.7×, 2.2× on the 2-minute index rows), not its first (0.8×) — 16 speeches, one sample. A
**medium-impact release** is a quiet, not a spike (0.55× turns in its first fifteen minutes,
interval 0.3–0.9; a flat chart entered a trend 4 times in 73) — 15 releases, one sample. The board
already marks the fixed US slots (13:30, 15:00) through time of day; what the calendar adds is the
event-specific phase, so the dashboard keeps the tier and the phase separate. The three weeks ran
1.36× the year's turn rate, which is why a regime multiplier was tried and rejected (§6).

---

## 10. `swing.html` — the overnight session, 00:00–08:00 UK

A third static page, added 20 Sep 2026 for swing entries taken before London opens: the same
instruments on the 4-hour, 1-hour and 30-minute charts over the eight hours the board does not
cover. Cell colour is the share of nights the bar was trending, the figure the share of a day's
range the bar typically covers, the bar beneath the turn spikes (tiers precomputed in the
generator), grey where the instrument does not trade, hatched under 30 nights.

**Data.** `data/swing.json`, written by `tools/gen_swing.py` from the histdata M1 zips: 20
instruments, 22 Jan 2024 to 9 Oct 2026, cut on UK local time; `trending` uses the trading-day ATR
and a per-timeframe median threshold on the **20SMA**'s bar-to-bar move (0.0362 / 0.0178 / 0.0096 of
a daily ATR on the 4-hour / 1-hour / 30-minute charts), turns use the board's hysteresis with the
baseline over the slots the instrument has nights in. Wall Street and Chicago Wheat are absent (no
histdata symbol); France 40 carries nothing before 07:00 UK. Each section stretches the colour ramp
to its own 2nd–98th percentile. Refresh: `node tools/fetch_histdata.js <symbol> 2024 2026 10 data`
then `python tools/gen_swing.py data data/swing.json` (a few minutes). Rebuilt on 22 Oct 2026 on
the 20SMA (a rolling sum, re-summed every 4096 bars), with the sample extended to 9 Oct 2026 by the
zips the October refresh fetched; until then it was a 20EMA to 18 Sep 2026 with thresholds 0.0334 /
0.0141 / 0.0089. **Trap:** `top` is a read-only global in browsers; the helper is `topBy()`.

**Trend ranges** (since 12 Dec 2026). The page loads `ranges.js`; under each instrument's name in
each section sits `avg · best` in points for that chart's trends (`rangeLine`, `RANGE_CH` maps the
section to the 30 / 60 / 240 chart), linked to `ranges.html?charts=swing#<label>`, with a tooltip
naming the sample and the ATR's date (and its age once two or more trading days old). The figures
are §13's swing-chart table, every weekday hour together: the overnight page's own trending levels
above are a per-timeframe median of one bar's move on 2024–2026, the range study's swing levels
(§13) a fit at the board's intensity, and the two are not interchangeable. The header links the
range page as "Trend ranges".

---

## 11. `tools/live.js` — the live-bars helper

A dependency-free Node (≥ 18) process the owner runs during the day:

```bash
node tools/live.js [--port 8787] [--source tradingview|yahoo] [--feed ig|oanda] [--poll 30]
```

It serves the repo (so `http://localhost:8787/` is the board with news and live state both working)
and `GET /live.json` with `Access-Control-Allow-Origin: *`, so the GitHub Pages copy of the board can
read it too. `GET /live/status` is a plain-text summary.

**Sources.** `tradingview` (default): TradingView's public websocket
(`wss://data.tradingview.com/socket.io/websocket`, no login, `unauthorized_user_token`), one
connection, two chart sessions per instrument — a 1-minute series (~7 days) feeding the minute store
and a 60-minute series (5,000 bars, about 200 trading days) for the ATR. `--feed ig` (the default since 12 Dec 2026) streams
IG's own symbols (IG:FTSE, IG:DAX, IG:CAC, IG:DOW, IG:NASDAQ, IG:SPTRD, IG:SPOTGOLD and the 14 pairs as
IG:EURUSD ...), the prices ProRealTime shows the owner and the scale the trend ranges are on (§13);
`--feed oanda` the OANDA CFD symbols the helper used before (UK100GBP, DE30EUR, FR40EUR, US30USD,
NAS100USD, SPX500USD, XAUUSD and the pairs). Both stream in real time on 24-hour CFD sessions that
match the histdata feeds, and `live.json` names the one in use (`feed`). One series per chart session (a second one
kills the session), resolution "2" refused (2-minute bars are built from the minute store),
heartbeats echoed, a socket silent for 60 s reconnected with backoff. **It is unofficial and
undocumented and may change or block at any time**, which is why `yahoo` stays: Yahoo's v8 chart
API gives FX and the US cash indices within a minute of live, the European cash indices 15 minutes
delayed and cash hours only, gold futures 10 minutes delayed, and the 5-minute history for the ATR;
AUDUSD=X and NZDUSD=X carry null closes on alternate minutes. With no `--source` the helper falls
back to Yahoo automatically if the stream never comes up or fails three reconnects, and reports
`source: "yahoo (fallback)"`.

**What it serves per instrument:** `symbol`, `delayMin`, `updateMode`, `lastBar` (UTC ms, open of
the latest minute bar), `updated`, `ageSec` (now − (lastBar + 60 s)), `atr` (the generator's rule:
Europe/London trading days with at least six hours of bars, completed days only, Wilder 14 —
`atrDays` is the number of days in the recursion, 207–228 on TradingView's IG feed, 21 on Yahoo), `atrAsOf`,
`atr5` (the ATR in force five trading days earlier, for the range pages' regime, §13),
`bars` = the last 120 bars on each chart as `[t, o, h, l, c]`, `run` per chart (the trend in
progress as `tools/range_lib.js` reads it over the whole minute store at today's ATR: `{ dir, entry,
o: [t, price] the origin wick, x: [t, price] the furthest wick so far, since, age, bar }`, `bar` the
last completed bar's inputs to the bar-level table — `{ t, x, since, gb, r }` — or null while the
trend was confirmed by the forming bar; `run` is null when no trend is open, and only the day charts
carry one), and `error`. A helper started before 12 Dec 2026 serves neither `atr5` nor `run`; restart
it. Measured on 13 Oct
2026 the live ATR sat within 5% of the generator's on the indices and within 10–18% on FX (the
histdata ATR runs high on USD/CAD, AUD/USD and NZD/USD against both feeds). Prices are CFD quotes,
fine for the ATR-normalised state, not for quoting an index level. Only one helper should run at a
time; `TV_TEST_DROP=<seconds>` is a test hook that closes the socket once. The 120 bars suit the
20-period average, the only one the board reads (§6).

---

## 12. The market-close direction study — `tools/close_study.js` (22 Oct 2026)

A question about the six index rows only, on the 2- and 5-minute charts: over the **last 90 minutes
of the cash session, and over its final 15**, does the market follow the day's dominant trend
direction or reverse it? Same or opposite only — nothing here reads up or down. On the page since
22 Oct 2026 as the **Market Close** section (§4), below.

**The averages.** The owner's charts carry the **200, 20 and 8 simple moving averages and never an
EMA**, and **the 20 alone predicts trends**: the 8 is the owner's power-trend average, used only once
a strong trend is running, and the 200 a bias (both stated 22 Oct 2026). The study was first run on
the board's 20EMA (commits 1485c61 and e51ced0, same conclusions), rebuilt the same day on the SMA —
for one evening with an 8SMA state and a 200SMA side reading beside the 20 (commit db69614; they
added nothing, see below) — and the board, the live state and the overnight page followed the same
evening (§1b, §10). `eval_lib.outcomes` takes `maLen` (always a
simple average); `tools/fit_th.js --maLen N` fits the thresholds and records them in
**`data/th_fit.json`**, which this script reads. At the pooled share of 0.45 over the 20 histdata instruments, 26 Jan – 9 Oct
2026: **SMA20 0.0365 / 0.0204 / 0.0105** (2- / 5- / 15-minute; the EMA's were 0.0357 / 0.0204 / 0.0101). Per-instrument shares 0.35–0.53, the
same spread as the EMA's. (The 8SMA was fitted the same way that evening — 0.0578 / 0.0329 / 0.016,
about 60% more move for the same share — and the fit was removed with the reading.)

**Definitions** (the script's header). Cash session: FTSE 100 08:00–16:30 UK; Germany 40 and
France 40 09:00–17:30 CET (16:30 UK — the EU and UK clocks change on the same dates); the three US
rows 09:30–16:00 New York, converted per day with `Intl`, so the clock-gap weeks (9–27 Mar 2026)
land an hour earlier in UK time. Two close windows: the last 90 minutes (15:00–16:30 UK /
14:30–16:00 ET) and the last 15 (16:15–16:30 / 15:45–16:00) — 8 bars = 16 minutes on the 2-minute
chart, as the board's 15-minute move is. Four references: `day`, the session up to the window;
`day90`, the session up to 15:00 UK / 14:30 ET (the 15-minute window only); `pre`, the 75 minutes
before the final window; `full`, from 08:00 UK (US rows only). Three readings of direction:
**state20** — sign of (bars in the +1 state − bars in the −1 state), the board's trend-state rule with
the 20SMA in place of the EMA; **fresh20** — the window's balance counting only trend states that begin
inside it, because a state carried in from before the window follows the segment that produced it by
construction; **price** — sign of the net move, in ATR units. follow = same sign, reverse = opposite,
none = the window has no direction. Days: the board's valid days from 26 Jan 2026 (the first ATR) to
9 Oct (Wall Street 15 Jun – 12 Oct, 83 days), with at least 90% real bars in both segments, half the
window's bars moving, and the exchange's holidays removed by list (LSE 5, Xetra 4, Euronext 3, NYSE 6
in range — the CFD feeds print bars on cash holidays, and four of the LSE's and three of Xetra's
passed the board's validity rule). 174–180 days per histdata row.

**Data.** `data/close_study.json` (2.1 MB, committed): `records[label][chart][window]` holds one
record per day — the three prices, the day and window moves and ranges in ATR units, the 90-minute
window's price move in three 30-minute parts, the 15-minute window's bar-by-bar closes against its
start, the other reference segments under `refs`, and under `ma["20"]` the
state bar counts over the day and the window, turns and trending bars, the state and slope ratio on
the last bar before the window and the state on the final bar, the average's move over each segment,
the state of every window bar as a `+0-` string, and the same counts over the other references — so
any later aggregation reads the file and never the bars. `summary[window]` carries the tallies per
instrument, per market (date-clustered intervals) and a strong/weak split at the median reference
strength, for every reading × reference; `meta` the days used and dropped per row. Re-run `node
tools/close_study.js` only to change the definition or extend the sample.

**What it found** — the share of decided windows that follow the reference, with the clustered 95%
interval (2- / 5-minute where the charts differ; the 8SMA and 200SMA rows were measured on 22 Oct
before the owner ruled both out of trend prediction, and are no longer in the file):

| Window, reading, reference | Europe (3 rows pooled) | US (3 rows pooled) |
|---|---|---|
| last 90 min, price, the day | **45%** follow, n 531, 40–50%; move with the day −0.02 ATR ± 0.01 | 49%, n 431, 44–55%; +0.00 ATR |
| last 90 min, 20SMA state, whole window | 55% / 61%, n 317 / 284, 48–61 / 54–68% | 50% / 53%, n 136 / 141 |
| last 90 min, 20SMA states beginning inside | **49% / 48%**, n 217 / 157, 42–57 / 39–57% | 56% / 40%, n 98 / 70 |
| last 90 min, 8SMA whole / fresh | 53% / 57% whole; 51% / 55% fresh | 48% / 43%; 52% / 45% |
| last 90 min, price, side of the 200SMA | 44% / 46%, 39–49 / 41–51% | 47% / 51% |
| last 15 min, price, the day | **42%** follow, n 533, 36–47%; −0.02 ATR | **41% / 43%**, n 431 / 430, 36–47 / 38–49%; −0.02 ATR |
| last 15 min, 20SMA state, whole window | 63% / 65%, n 187 / 218 — carry-over, see 3 | 64% / 60%, n 77 / 92 |
| last 15 min, 20SMA states beginning inside | 49% / 47%, n 49 / 30 — too few | 57% / 64%, n 21 / 11 |
| last 15 min, price, side of the 200SMA | 46% / 43% | 44% / 46% |

In order of weight:

1. **The final 15 minutes go against the day on every index.** On price all six rows follow less
   than half the time on both charts (FTSE 100 42–43%, Germany 40 45–46%, France 40 37%, Wall
   Street 42–44%, US Tech 100 44–45%, US 500 38–42%); both halves of the year agree (Europe 43%
   then 40%, US 46% then 38% on the 2-minute chart); no weekday goes above 49%. The tilt is against
   the *day*, not the run-in: against the 75 minutes before, the final window follows 49–52%;
   against the session to 15:00 it follows 42–44%, as against the session to 16:15; against the side
   of the 200SMA, 43–46%. A day with no direction to speak of (net move under 0.15 ATR) is a coin
   flip (47–48%); any clearer day move reverses 56–64% of the time, and the tilt is strongest in the
   last five minutes (follow 42% in Europe, 39% in the US). The size is small: the final window moves
   0.07 ATR on a typical day and gives back 0.02 ATR against the day on average. None of this involves
   an average: the price reading is the same under the EMA and the SMA.
2. **The last 90 minutes lean the same way in Europe, and not at all in the US.** Price: Europe 45%
   follow on every row (46 / 45 / 43–44%), US 46–51%; against the side of the 200SMA 44–46% and
   47–51%. The whole-window 20SMA reading's 55–61% "follow" in Europe is the state in force at 15:00
   carried into the window: trend states that *begin* inside the last 90 minutes lean nowhere (Europe
   49% / 48%, US 56% / 40%), and the 8SMA says the same (fresh 51–55% Europe, 45–52% US). A trend
   state at the window's start predicts the window's price direction on 44–57% of days. The strength
   of the day trend changes nothing on price (45% against 45%); the halves of the sample give 48% then
   42%.
3. **No 20-period average can read a 15-minute window.** A 20SMA trend state is present in the final
   window on 36–42% of European days and 19–22% of US days (the 8SMA 34–39% and 15–19%), and its
   direction agrees with that window's own price move only 54–59% of the time (the 8SMA 56–57% in
   Europe, 61–75% in the US on 63–82 cases) — the average lags the window. Its 60–65% "follow" is
   carry-over (against the 75 minutes before it "follows" 73–91%, by construction); states beginning
   inside the window occur on 3–11% of days. Over 90 minutes the state does describe the window
   (agreement 69–79%, fresh states 84–88%). For the final 15 minutes only the price reading means
   anything.
4. **How quiet the US close is on this rule is real**, not an artefact: the board's own climatology
   has a trending bar in 33–42% of the US rows' 19:30–21:00 UK windows against 59–65% of Europe's
   15:00–16:30; on the 20SMA a trend state appears somewhere in the last 90 minutes on 58–65% of
   European days and 33–35% of US days.

The honest summary: **the day's direction does not foretell its last 90 minutes; its final 15
minutes go against it about 58% of the time on every index, by about two hundredths of a day's
range.** A tilt in frequency, not a move worth trading on its own — and the same on the SMA as on
the EMA, because the finding is in the price.

**The Market Close section** (`#close`, 22 Oct 2026). The owner asked for it "day by day: for the
day I'm trading, the percentage that the close follows and disagrees with the dominant trend of that
day", for both windows. The page's reading is the one the chart shows: the **day's trend is the
20SMA trend-state balance** over the cash session up to the window (a day with a zero balance is
left out — 3–8% of days over 90 minutes, 2–16% over the final 15), and the **close is the window's
net price move**, because a 20-period average cannot read the window itself (point 3). It is not
the pure-price pairing of the table above, so the figures differ a little: over all days the pools
follow 48% / 48% in the last 90 minutes and 45% / 42% in the final 15 (Europe, 2- / 5-minute),
48% / 48% and 41% / 42% (US); per index the final window runs 33–52% follow and the 90-minute one
44–54%. Weekday cells rest on 11–37 days (16 on Wall Street, 28–37 elsewhere) with ±15–30 points,
and they swing accordingly (Europe final 15, 5-minute: Mondays 28%, Fridays 51%); the section
prints the ± and keeps the all-days figure on every weekday cell for that reason, and outlines a
cell only when its interval excludes 50% (five cells on the Tuesday profile, mostly pools). The
counts are the `CLOSE` literal (§1) and `data/close_table.json`, both written by `close_study.js`
from the records, so re-running it after a bar refresh updates the page.

**Decided (22 Oct 2026):** the 20SMA alone predicts trends, on the board and on the page. The owner
uses the 8 only in a strong power trend and the 200 as a bias; neither goes on the panels or the
dashboard, and the study's records now carry the 20 alone (§6). Before the ruling the study had
measured both: an 8SMA state read the close no better than the 20's (fresh states 45–55% follow over
90 minutes, too few over 15) and the side of the 200 moved the price reading by at most two points.

---

## 13. Trend ranges — `tools/range_study.js`, `ranges.js`, `ranges.html`, `ranges-print.html` (12 Dec 2026)

The owner's question (12 Dec 2026): for every instrument, on every chart he trades — **15-, 5- and
2-minute** for day trading, **30-minute, 1-hour and 4-hour** for swing trading — how far does a trend
travel, on average and at its best, in the points ProRealTime shows, so that a developing trend can be
read against it ("is it reaching its high?"); with the differences by day and by month captured where
they are real, as much history as can be had, and the numbers as accurate as they can be made. His
choices: a trend is the board's "trending" stretch; it is measured from the swing low to the high (high
to low), wick to wick; **best is the top quarter** (the 75th percentile); Chicago Wheat stays in,
marked thin. `node tools/range_stats.js` prints every figure below (`--rows` per instrument,
`--deep` the checks on the episode files); a refresh is a diff against its output.

### 13.1 Definitions (`tools/range_lib.js`; constants at the top of `tools/range_study.js`)

| Term | Rule |
|---|---|
| trend | an episode of the board's trending rule: the 20SMA's move `d[t] = MA[t] − MA[t−L]` (`L = round(15 / minutes)`, at least one bar: 1 on the 15-minute and every swing chart, 3 on the 5-minute, 8 on the 2-minute) reaches `TH × ATR`, and the episode lasts while `d` keeps its sign and `abs(d) ≥ 0.5 TH × ATR`. The board's hysteresis with the entry at 1× instead of 2×: every stretch the dashboard calls "trending" or "forming". After a hole, or a day without an ATR, no trend is entered until the move has once been under the holding level |
| levels | the board's on the day charts (0.0105 / 0.0204 / 0.0365, `data/th_fit.json` `sma20`); on the swing charts fitted to the same intensity — 45% of the bars of every weekday hour trending, pooled over the 20 histdata instruments, 26 Jan – 9 Oct 2026 — **0.0129 / 0.0194 / 0.0399** (30-minute / 1-hour / 4-hour; `range_study.js thswing`, written under `swing20`; `--check` fits the 15-minute chart the same way and lands near the board's level) |
| origin | the swing the move launched from: the lowest low (highest high) from 19 bars before the last bar at which the 20SMA's move was not with the trend — the 20 bars that made up the average when it last ticked the other way — up to the entry bar; searched from the bar after the previous trend's furthest point in the same direction, so two legs of one move are measured apart |
| extreme | the furthest wick from the origin to the trend's last bar |
| range | `abs(extreme − origin)` in daily ATRs at the entry; in points × the current IG ATR × the points multiplier (1 on the indices, gold and wheat; 10,000 on the pairs, 100 on the yen pairs: pips, as ProRealTime shows them) |
| avg, typical, best, top tenth | the weighted mean (winsorised at the 99.9th percentile), the median, the 75th and the 90th percentile |
| hole | three hours or more without a bar ends a trend, and nothing is read until the average lies wholly after it. A Friday evening's trends therefore end at the weekend close, where the chart stops: the range a day trade there can capture (read across the weekend, as ProRealTime's average runs, the index rows' Friday 18:00–21:00 trends on the 15-minute chart would come out 11.5% larger on the mean and 15% at the top tenth — 43 trends on IG's 15-minute bars, 10–18 Fridays — FX's 2.6% and gold's about 3%; on the 5- and 2-minute charts about 0 on the indices, FX's 2.3% on the 5-minute over 28 trends). On the swing charts a break IG's chart has too (a weekend, a holiday, IG's daily break) is bridged instead: ProRealTime's average runs on across it, and so do the state and the trend. A break is IG's when it lasts 4½ days or less (`BRIDGE_MAX`, Easter with a margin) and covers no whole day IG traded, a day counted from 18:00 UTC the day before (the band's clock). A day IG traded is a weekday with a candle of its own in IG's daily file; on a US index also an ordinary weekday another US index has a candle for (TradingView's files lack some days IG traded, 13.2); on a pair any weekday but 25 Dec and 1 Jan. On the history and Dukascopy's Dow (`strict`) the break must also leave each ordinary day IG traded less than 16 hours short (`COVER_MAX`, counted from the last bar's open, since a bar may hold a single minute): the breaks bridged there take 8 hours of such a day at most (gold's history), and a day a feed lost takes 16 or more — eleven Fridays of Dukascopy's Dow in 2020–25, German Unity Day 2014 and 2018 and Reformation Day 2017 on Germany 40, 1 Nov 2024 on the US indices and FX, the days of 2008 the audit drops on FX, single days on single pairs. The holidays (24–28 and 31 Dec, 1–2 Jan, Good Friday, Easter Monday, 1 May and the US market holidays, on many of which IG keeps a short session) are held to the whole-day test alone on every feed, and IG's own feeds and Yahoo's wheat future (`ZW=F`, 13.2) on every day. On a native feed the break must also touch a day IG did not trade or last 8 hours or less (`NIGHT_MAX`, the wheat future's nightly close); on the history it must last a day or more and begin on a Friday from 20:00 UK or after the New York close at 16:55 — with the tests above, the week's close and the holidays. Without these tests Dukascopy's outages of days to 133 days were bridged as weekends (Wall Street's swing figures 1–6% high, all three of its records made across them), and so was the 3.5-year hole in Germany 40's history (its 1-hour record) |
| bars | the bars that exist, nothing filled (ProRealTime draws no bar where there was no quote), cut on the UK clock; **the 4-hour candles are assumed to open at 00:00, 04:00 … 20:00 UK** — stated to the owner, not checked against ProRealTime's grid; of the four grids it gives the lowest figures (13.6) |
| the trading day | 08:00–21:00 UK by the hour of the entry bar; five sessions — London open 08–10, Late morning 10–13, US open 13–16, London close 16–18, US afternoon 18–21 — and three cells outside it for a trend already on the chart at the open or still there after the close: night 00–06, early 06–08 (trends entered there run larger than the night's: 20–38% on the European indices, 1–25% on the US indices, 2–12% on gold, a median 12% on FX, from 5% smaller to 41% larger by row), late 21–24. A swing chart has one cell, every weekday hour together |

Most of a trend lies behind its entry, so the range is the size of the leg, not the distance still to
go: for a trade already on, read the bar-level table (13.5).

### 13.2 Sources, depth and the scale

- **histdata** 1-minute bars for the 20 histdata instruments over every year on disk — EUR/USD,
  GBP/USD and USD/JPY from 2000, the other pairs 2001–2008 (USD/CHF 2010), gold from 2009, the five
  index CFDs from November 2010 — streamed from the zips (`range_lib.streamHistdata`; no bar files).
  Two holes at the source: histdata's GRXEUR carries another index (about 0.27 times the DAX) from 15 Jun
  2020 to 1 Dec 2023, which the audit drops (896 weekdays), so Germany 40 has no history there (on the
  swing charts to 4 Dec 2023, with the 2023 hole below); AUD/JPY's 2012 file holds only 7–22 Oct, in
  overlapping blocks, so AUD/JPY has no 2012. A minute histdata repeats (from late June 2026 gold carries
  some two thousand, US Tech 100 six hundred, at other prices) is merged — the first open, the higher
  high, the lower low, the later close — through a three-minute reorder buffer, not skipped.
  **The audit:** a minute is kept only where IG's daily bars vouch for it (high and low inside IG's
  three-day range, with a wider band on the indices, whose CFDs followed the futures until 2019); a lone
  wick beyond that range and far beyond its neighbours is cut back to them (EUR/USD carries some sixty
  in 2001–2004, Germany 40 one of a thousand points on 26 Mar 2025; it also cuts real spikes that pass IG's
  extreme by a hair, payrolls minutes among them — 121 since 2019, 99 of them by 0.07% or less; no average
  moves by more than 0.21%, so it stands; at the next refresh ask for an overshoot of 0.1%); a weekday IG has no candle of its
  own for is dropped whole (until 12 Dec 2026 it took its band from its neighbours and cut real minutes:
  gold's fall of 30 Sep 2025). TradingView's IG daily files lack some days IG traded — 16 May, 6 Jun,
  15 Jul and 7 Aug 2008 on almost every file, 1 Nov 2024 on 13 of the 22 (EUR/AUD's 1–8 Nov), gold's
  29–30 Sep 2025, US 500's 4 Mar 2026 — and those are dropped too: on the swing charts a hole where
  another file or the pairs' calendar vouches for the day (13.1), a closure bridged where nothing does
  (FTSE 100's 1 Nov 2024, gold's two days; the means move under 0.4%). histdata's 2023 files miss every
  other hour on some 113 weekdays (20 Feb – 28 Jul, the same
  on a second download): such a day is no trading day for the ATR. Since 15 Dec 2026 `histBars` takes
  three options the most-active-hour study uses (§14.2) and this table, built on 12 Dec, does not:
  Dukascopy's minutes where histdata has none (2023's missing hours on the pairs and on FTSE 100, France
  40, US Tech 100 and US 500; Germany 40's 2020–23 from Dukascopy's DAX in place of the other index), a
  weekday IG's daily file lacks read unaudited where the pairs' calendar or a sibling US index says IG
  traded (EUR/AUD's 1–27 Nov 2024, where the missing week also restarted the ATR), and a lone wick past
  IG's band clipped to IG's own candle of the day instead of cut back to its neighbours (9 Mar 2020's
  flash moves on AUD/USD, EUR/USD, EUR/AUD, EUR/NZD and EUR/CAD). Adopt them at the next refresh of this
  table and note what moves.
- **IG's own bars** from TradingView (`tools/fetch_tv.js --board ig`, `data/tv/`, merged run on run, so
  a history accumulates that the feed no longer serves): on 12 Dec 2026 the last 5–10 trading days of
  2-minute bars (built from 1-minute; resolution 2 is refused), 20–28 of 5-minute, 51–92 of 15- and
  30-minute, 225–470 of 1-hour and 4-hour, and the daily bars. Where IG has a day and hour, it replaces
  the history. Two of the files are not IG's whole day (found on 16 Dec 2026, §14.2): IG:SPOTGOLD has no bar
  at 20:00–21:00 UTC on any day of 2026, besides gold's daily break, and IG:CHICAGOWHEAT stops at 17:20 UTC,
  an hour (in winter two) before CBOT's close. IG:CHICAGOWHEAT's daily candles stop there too from October 2024 (a
  day's open lies a median of 1–5 cents a month from the previous close, 0.1–0.2 before), so the wheat ATR stands on a
  short day: cut at 17:20 UTC, the future's true range is 2.9% smaller (49 days of `ZW=F`, October to December 2026,
  one-off), about the ×0.965 below, which may be the cut rather than a difference between IG's price and the future's.
  This table reads all three as they are; check what they do to gold's and wheat's figures at its next refresh.
- **Wall Street**: Dukascopy's 1-minute candles (`tools/fetch_dukascopy.js`, then `tools/duka2m1.py` →
  `data/usa30_m1.json`), 969 weekdays from March 2020, 934 of them valid on the 15-minute chart, with gaps
  (2021 mostly missing: Dukascopy's runs of 503s). That is the table of 12 Dec 2026: since 15 Dec the file holds
  1,763 weekdays to 14 Dec 2026 from Dukascopy's chart endpoint (`tools/fetch_duka_m1.js`, §14.2), which this
  table reads at its next refresh.
- **Chicago Wheat**: Yahoo's front-month future `ZW=F`, the v8 chart API's 60-day response at 2, 5 and
  15 minutes saved as is (`data/yahoo/zw_<n>m_60d_<date>.json`), for what IG's bars do not cover, on
  IG's ATR, its trends scaled by IG's daily range over the future's on the days both have (×0.965 on 49
  days: on the 15- and 5-minute charts the future's own trends ran 4–7% larger than IG's; on the 2-minute
  chart's 10 days IG's ran larger, and the scaling there rests on the daily ranges alone). Dukascopy's CBOT
  wheat (`data/wheat_m1.json`, November 2018 to July 2024, §14.2) could give the day charts years where
  this has weeks.
- **1,810,041 trends** behind the table, from 20 Jun 2000: 240,154 on the 15-minute chart, 461,614 on
  the 5-minute, 763,505 on the 2-minute, 215,620 on the 30-minute, 103,442 on the 1-hour, 25,706 on the
  4-hour. histdata's European indices slept at night until 2019, so on the 1-hour and 4-hour charts
  (which need the night) their history starts in 2018–2019.

**The scale is IG's ATR**, the generator's rule (§1b) on the feed ProRealTime shows. histdata's European
index CFDs slept at night until 2019 (France 40 still does), so their own daily range ran 2–5% under
IG's: for these three the ATR is the recursion on IG's daily bars through the whole history, as for Wall
Street. The US indices, gold and FX keep their own, rescaled by the ratio measured on IG's bars on the
days both have (`ig_atr.json` `atrVsHist`: 0.998–1.007 on the US indices and gold, 0.976–1.001 on FX,
whose IG day opens at 17:00 New York). The ATR is over UK trading days, as everywhere in this file; on FX
it reads 0.25–7% below the ATR(14) of IG's own daily candles, which open at 17:00 New York (EUR/GBP 7.0%,
EUR/CHF 3.5%, USD/CAD 2.2%, EUR/CAD 2.1%), while on the indices, gold and wheat, whose candles open at
midnight UK, the two agree to 0.03% (`ig_atr.json` `dc`, `dcOpen`). The points do not depend on it — the
ranges are measured in the same ATR — but the printed ATR and the "% of a day's range" do; the range
page's ATR tooltip gives the candle ATR wherever the two differ by half a percent or more. **Calibration:** on the days both cover, IG's own bars give the history's
trends — median trend IG / history 1.00 (0.89–1.06 by row) on the 15-minute chart over 32–54 days,
1.00–1.01 on the swing charts (`data/ranges/calibration.json`; the 2- and 5-minute overlaps are too
short to read).

**The points on the board and the range pages** stand on the helper's ATR when it streams IG's feed (`live.json` `feed: "ig"`;
on the range pages also only when its `atrAsOf` is no older than the table's), else on the table's
(`atrAsOf`, 11 Dec 2026), which the pages date and mark "n days old" from two trading days; the overnight
page always stands on the table's. The daily ATR moves about 2% a day (the median, on IG's hourly bars of
2026): three trading days on, it stands more than 5% from the one printed four times in ten and more than
10% one time in twelve. Refreshing
the ATR alone: `node tools/fetch_tv.js --res 60 --board ig` then `node tools/range_study.js atr`. An
automated daily refresh would cost a commit a trading day and was not added.

### 13.3 Which days, hours and figures count

- **SETTLE**: a feed that sleeps at night is read only once it has run 40 / 54 / 60 bars (15- / 5- /
  2-minute; 40 on the swing charts) since its last hole: with 21:00–07:00 cut out of a round-the-clock
  feed the trends read after the reopening ran 1–5% large until the morning's trends were behind the
  average. **RUNON**: an hour counts only where the feed runs on 120 / 120 / 60 minutes after it (2, 4
  and 16 hours on the swing charts), unless it stops for the weekend at IG's hour; otherwise the 20:00
  hour read 6–10% short. A native feed (IG's, Dukascopy's Dow, Yahoo's wheat future) needs neither.
- **Lending.** France 40 (histdata has no night) leans on Germany 40 and FTSE 100, Wall Street (no
  histdata) on US 500 and US Tech 100, hour by hour and in ATR units: N own days give N / (N + 600) of
  the figure, the relatives' share tapering out between 1,000 and 2,000 days (a long-history index cut
  to 400 days and leant this way missed its own full history by 1.9–2.5% at 600–1000 against 2.9–3.4% at
  250). The relatives' trends are first scaled to the row's own level: by the geometric mean, over the
  hours both have, of the row's own median trend over theirs (France 40 ×0.96–0.98 by chart, Wall Street
  ×1.00–1.02); lent unscaled, France 40's hours ran 1–3% high. On the 1-hour and 4-hour charts no hour
  holds 30 of France 40's own trends, and they take the 30-minute chart's ×0.96 (unscaled, the 1-hour
  figures ran about 3% high). France 40's own share of the trading day
  is 86% on the 2-minute chart, 61% on the 5-minute, 28% on the 15-minute and 33–38% on the swing charts
  (its mornings never settle on the slower charts); Wall Street's 57–63% on every chart. Pages mark lent
  figures †.
- **Chicago Wheat** has 24–91 days on the day charts and 92–469 on the swing charts: its trading-day
  figures are shrunk toward the long-history instruments (prior 150 days; its own weight 14–38% on the
  day charts), its sessions keep their own proportions to its day, and it is marked thin (hatched; under
  250 days of its own).
- **The precision gate (`SE_MAX = 0.075`).** A session, out-of-hours cell or hour whose average or best
  is not pinned to 7.5% of itself by the jackknife (weeks and four-week blocks dealt round 31 groups,
  the larger error kept: single weeks understate it by 15–25%) is not printed; the page falls back to
  the trading day and says "all day". The trading day itself is always printed. On this table 31 of 660
  cells: 20 of Chicago Wheat's, the late evening of Germany 40 and France 40 on every day chart (and
  FTSE 100's on the 15-minute), the 15-minute night cell of FTSE 100, Germany 40 and France 40, and
  France 40's 15-minute early cell. Printed cells: median relative error of the average 0.8–2.0% by
  chart. The jackknife measures sampling, not drift from year to year: dealt by years, two printed cells
  would fail the gate — Germany 40's 15-minute early best (an error of 9.9% against 3.6%) and FTSE 100's
  5-minute late best (12.1% against 7.3%) — and on the 2-minute chart the error of the best by years is a
  median 1.32 times that by weeks (2.11 at the 90th percentile).

### 13.4 Day types, the ATR regime, the calendar

**Day types** (day charts only). A day is one of the five weekdays or an event day — US payrolls, a
scheduled Fed decision, the Fed's minutes, dated in `data/us_events.json` (without it, payrolls are the
first Friday) — and an event day is not counted in its weekday. The effect sits in a session, not the
day (one multiplier a weekday misprinted the London open on Mondays by 4–9%). Per class (Europe, US, FX,
Gold) a day type × cell multiplier is applied where, on at least two of the three charts, it is three
jackknife errors clear of 1 and on the same side by 2.5% in each half of the history, and its mean over
the charts is 4% or more from 1; an instrument applies its own value shrunk toward the class's. On:
Europe 7 cells, US 9, FX 22, Gold 13. The large ones, on the average, pooled over the three charts as the
A4 sheet prints them: **a Fed-decision evening** (US afternoon) ×1.43 Europe, ×1.57 US, ×1.68 FX, ×1.93
gold (the best ×1.50 / ×1.66 / ×1.82 / ×2.19); **payrolls at the US open** ×1.20 / ×1.19 / ×1.33 / ×1.43
(the best ×1.22 / ×1.25 / ×1.39 / ×1.52);
**Mondays** from the US open ×0.89–0.94; Thursdays on FX ×1.05. **Each figure carries its own
multiplier**: an event day is not a pure change of scale — its trends crowd into the release hour, and
the best and the top tenth move further than the mean (a Fed evening on FX, 5-minute chart, at class
level: mean ×1.70, median ×1.67, best ×1.83, top tenth ×1.97, 68% of its trends past the usual best;
`--deep`). Per cell the event day's raw mean, median, best and top tenth over all days' are jackknifed,
combined across the class (DerSimonian–Laird) and shrunk per instrument, and `Ranges.dayFactors` applies
each to its own figure (the median's also to the range made at confirmation and left after it); whether
a cell is on is still decided on the hour-standardised mean. On a chart where the class's own estimate
does not pass, a cell that is on takes the class's value on that chart drawn toward the three charts'
(DerSimonian–Laird) by its error; until 12 Dec 2026 it took the charts' pooled value outright, and the
15-minute chart printed the faster charts' effect (Europe's payrolls top tenth at the US open ×1.18
against ×1.02 delivered, now ×1.04): on the 15-minute chart's ten such class cells the mean, median, best
and top tenth fell outside the delivered 95% interval 3, 1, 2 and 5 times, now none (the US Fed best at
the US open still prints ×0.80 against ×0.97, inside its interval of 0.75–1.09). Per-row factors: the average's 0.72–2.10,
the best's 0.69–2.52, the top tenth's 0.60–2.64. One multiplier for every figure printed the
Fed-evening best and top tenth 10–25% short of what those days delivered (12 Dec 2026 review); five
cells checked now run 0–7% short (EUR/USD 5-minute 53.9 / 68.7 / 95.3 pips against 54.5 / 72.9 / 98.9
delivered; Spot Gold 85.5 / 108.7 / 155.0 against the same). The Friday-evening factors on the
15-minute chart (US afternoon ×0.89–0.90 by class) are mostly the weekend close ending the trends on
the indices (13.1); on FX and gold a Friday evening runs 7–10% smaller on every chart (×0.93 FX, ×0.91
gold on the 5- and 2-minute), and the close adds about 3% on the 15-minute. The board's tooltip and the
lookup's cell tooltip say so on a Friday or a payrolls Friday in the US afternoon and the late cell, and
the day-types matrix beneath its Friday and payrolls rows; the A4 sheet does not.
The pages apply today's type (`Ranges.dayType` from the date, the news feed and the events file); the
range page also lets a type be chosen.

**US market holidays** (`Ranges.usHoliday`: Martin Luther King Day, Presidents' Day, Memorial Day,
Juneteenth from 2022, Independence Day, Labor Day and Thanksgiving, moved as the NYSE moves them; Good
Friday, Christmas Day and New Year's Day shut the index CFDs and are not counted) are not a day type: the
study holds none of them for the US indices and gold, whose valid-day rule drops them, and most of them,
inside their weekdays, for FX and Europe. Measured on the 53 from 2019 to 2026 (`node
tools/range_holidays.js`, hour for hour against the ordinary days), trends ran ×0.65–0.70 the size on the
US indices with a fifth to a quarter as many a day, ×0.64–0.70 and a fifth to two-fifths (0.22–0.37) on gold,
×0.75–0.78 and a little over half on FX, ×0.79–0.81 and about half on the European indices. The board's
range line and tooltip name the day with its class's figures and the lookup page's brief says so; nothing
applies them (`ranges.js` `HOLIDAY`). UK and European bank holidays are not measured.

**The ATR regime** (day charts only). The 14-day ATR lags the volatility that sizes a trend: per class,
a lookup by `log(ATR / ATR five trading days earlier)`, made non-decreasing, multiplies the figures. It
is switched on where, scored on one half of the days after fitting on the other and back, at least two
of the three charts gain with a slope near 1 — every class is on. After the ATR rose 10% trends run
×1.04–1.07 the table (Europe 1.056, US 1.066, FX 1.037, gold 1.040); after it fell 10% ×0.89–0.96
(0.905, 0.894, 0.962, 0.958); over the observed range the lookup spans ×0.85–1.41. Held-out gains are
small (0.4–3.7% of the squared error; gold's 15-minute chart fails alone). `atr5` comes from the helper
or the table; the pages print `ATR rising ×1.05`. The day factor and the regime multiply: in sample the
product removes about the sum of what each removes alone (5-minute chart: 3.8–5.7% of the squared error
against 1.0–4.5% and 0.9–3.2%, slope 1.03–1.08).

**The calendar** is printed, never applied. Months by class move the size 4–7% at most and no month
passes the gate on a class but FX's January (×1.04, z 3.0–3.7), which four USD pairs carry (AUD/USD,
USD/CAD, USD/JPY, NZD/USD, ×1.03–1.06 on every day chart); EUR/NZD's July runs ×0.94–0.96 on every
day chart and France 40's October ×0.93 on the 30-minute chart. Direction passes only on the swing
charts: the falling trends of US Tech 100 and US 500 ×1.03–1.07 on all three, EUR/AUD's rising
×1.02–1.07, AUD/JPY's falling ×1.03–1.07 (rising ×0.94–0.97), France 40's falling ×1.04 on the
30-minute chart.
**The Christmas fortnight** (22 Dec – 2 Jan): the US indices ×0.91–0.95 the size with ×0.74 the trends
a day; Europe ×1.01–1.05 the size, ×0.87–0.90 the trends; FX ×0.95–0.97 and ×0.91–0.96; gold ×0.92 and
×0.84–0.90. The range page shows it from December to 2 January; the sheet prints it.

**The clock-gap weeks** (two or three in March, one at the turn of October): the US indices follow New
York from noon — over 12:00–20:00 UK their usual hourly profile an hour later fits 1.5, 3.8 and 6.3
times better than the UK-clock one (squared error, 15- / 5- / 2-minute; `--deep`), gold's 1.4, 1.7 and
2.0 times. FX and the European indices are mixed over the afternoon (the shifted profile fits better on
one or two charts and worse on another), so for them only the hour that holds the US data in those
weeks, 12:00–13:00 UK, moves. `Ranges.cellHour` reads a US or gold entry an hour later from 12:00 UK,
and an FX or European entry at 12:00–13:00 as the US open; the pages name the hours moved.

### 13.5 Is the high in? The bar-level table

For every bar of a counted trend from its entry to its end, from 2019 (older years sit on a coarser
price grid, where an equal high is no further one, and say "in" 3–5 points more often on the day charts
and the 30-minute, 1 on the 1-hour and under half a point on the 4-hour), 21 instruments:
how much of the run the bar's close has given back from the furthest wick, bars since that wick,
whether the 20SMA is still at the trending level, the run so far against the median final range of
trends entered in that hour (kept on every chart but the 4-hour, where it adds no held-out skill), and
the session (kept on the 15- and 5-minute charts). Read off: `done` (that wick was the trend's last),
`more` (points it still added; one mean per run bin, in ATR units, it overstated small runs and the pages
no longer print it), `p60` (price past the wick within the hour; within four bars on the
swing charts; scored only on bars whose horizon no hole cuts and the file does not end inside, decided
before the outcome — counted where price had passed before a hole, it read 2–5 points high on feeds
that sleep at night), and `k50` and `k75`, the median and the 75th percentile of the final range over
the run so far (from the shares of bars whose trend ended 1.1, 1.25, 1.5, 2 and 3 times the run or
more, linear between them, a power law past 3, at most 10). A cell under 300 bars widens — every
session, then every run size — and the page says so. 125,137 / 240,301 / 406,194 trends on the 15- /
5- / 2-minute charts, 76,887 / 38,475 / 9,603 on the swing charts.

What it says: the furthest wick so far is the last one on 43–52% of bars. **The give-back, the wick's
age and the slope say most.** On the 5-minute chart the high is in on 38% of bars with nothing given
back once the 20SMA has stopped trending (19% while it trends), 88% / 80% at a third given back and 94%
/ 88% at half; 32% / 18% on the bar of the wick, 81% / 66% six bars later. Held out (even years on odd
and back), the wick's age and the slope alone score a Brier skill of 0.15–0.21 for "high in", the
give-back lifts it to 0.23–0.30, and the run and the session add up to 0.02 more (nothing on the
4-hour chart). The page's live read (`Ranges.runRead`) looks the helper's last completed bar up here.

**Where trends in that position ended** is read here too, not off the cell's distribution: with nothing
given back and the 20SMA trending, the trends at the bar of the wick ended at a median of 1.19–1.22 times
the run and a 75th percentile of 1.45–1.53 (by chart), six bars on at 1.04–1.08 and 1.18–1.30, and with a
third given back the median is the run itself. For a run of 168 points at the bar of the wick the
calculator prints "Of those trends, half ended at 200 points or more and a quarter at 244 or more"
(Germany 40, 5-minute, over the trading day, where 168 points is the median trend; IG's own 5-minute
trends from that point ended at 194 and 245), and the board's tooltip "Of trends at bars like it, half
ended at … points or more and a quarter at … or more"; where the median is the run itself they say that
at least half had already made their high, and where the 75th percentile is, three in four or more. The
reading follows the
part of the day, so at the US open, where 168 points is the 42nd percentile, the same run reads 219 and 286. The cell's distribution cut at the run, which the pages printed until 12 Dec
2026 ("half went on past 234, a quarter past 306" for the same run), was reached by 18–40% and 8–20% of
the trends in that position, not 50% and 25%: most of a trend is made before it is confirmed (13.6), so
the trends that show a run of r are not a random draw from those that reach r. With no completed bar to
read, the pages assume one and say which: a trend whose wick is in the bar now forming is read as a bar
at a new wick, with the 20SMA as the last completed bar had it; a trend confirmed in the bar now forming,
as a bar as many bars after its wick as the run's `since`, with the 20SMA moving; nothing given back in
either. A run typed into the calculator is read with the calculator's own inputs. Past a cell's 99th percentile its
distribution has a Pareto tail, Hill's index over the trends there pooled by chart (`RANGE_DATA.tail`,
4.1–4.7): the records grow in proportion to the run.

### 13.6 What the table says

1. **The typical trend runs 12–15% short of the average** (median over mean 0.83–0.91): a few long
   trends pull the average up. The best quarter starts at 1.14–1.26× the average (1.21 on the median
   row and chart) and the top tenth at 1.47–1.76× (1.67).
2. **Most of a trend is made before the 20SMA confirms it**: at the confirming bar a median 81–90% of
   the final range is on the chart, and on 25–37% of trends the extreme was already in.
3. **Trends a day**: 2.25–2.71 on the 15-minute trading day, 4.07–4.90 on the 5-minute, 6.88–8.21 on the
   2-minute; over every weekday hour 1.50–2.44 on the 30-minute chart, 1.03–1.14 on the 1-hour,
   0.26–0.29 on the 4-hour.
4. **The hour of entry matters more than the day.** Against the trading day's mean: Europe largest at
   the open (08:00 ×1.17–1.23), the US indices small until 13:00 (×0.71–0.91) and largest 14:00–16:00
   (×1.13–1.27), gold and FX largest 13:00–16:00 (×1.13–1.25 and ×1.07–1.16); FX smallest at 20:00 on
   every chart (×0.75–0.81) and gold on the 15- and 5-minute (×0.74–0.76; its 2-minute low is 10:00,
   ×0.79), Europe smallest in the evening, at 20:00 on the 15-minute chart (×0.75) and at 18:00 on the
   5- and 2-minute (×0.81–0.82).
5. **Stable across the years**: the yearly medians run ×0.93–1.08 of the whole on the median row, the
   latest year ×0.92–1.07.
6. At the ATR of 11 Dec 2026, Germany 40's average / best / top tenth: 255 / 313 / 433 points on the
   15-minute chart, 197 / 233 / 326 on the 5-minute, 154 / 179 / 252 on the 2-minute, 324 / 392 / 570 on
   the 30-minute, 493 / 606 / 863 on the 1-hour, 979 / 1,154 / 1,439 on the 4-hour; FTSE 100's 81 / 99 /
   138, 62 / 74 / 100, 48 / 57 / 78, 102 / 125 / 168, 146 / 175 / 253, 289 / 338 / 474.

Limits worth knowing: the 2-minute chart's figures rest on the history's 2-minute bars (IG's overlap is
5–10 days; the 15-minute overlap carries the calibration); Wall Street has six years with gaps and
borrows 37–43% of its weight; France 40 leans heavily off the 2-minute chart; Chicago Wheat is weeks
on the day charts; the swing charts carry no day types or regime (measured on the day charts only). The
4-hour grid is an assumption, and the lowest of the four: read on the 01:00, 02:00 or 03:00 UK grid (02:00
is New York's 17:00 most of the year) the same history gives 0.7–3.7% more on the average, 0–3% on the
best, up to 7% on the top tenth and 2–7% fewer trends a day (EUR/USD 2003–10 and 2011–26, GBP/USD and
USD/JPY 2011–26, FTSE 100 2019–26; 00:00 the lowest in every one). The open time of one IG 4-hour
candle in ProRealTime settles it.

### 13.7 The pages

- **`ranges.html`** — the lookup. Header: chart group (Day trading 15 · 5 · 2-minute / Swing 30-minute
  · 1-hour · 4-hour; `?charts=swing` opens the second), points or % of a day's range, and on the day
  charts the part of the day (Now, the trading day, the five sessions, Night, Early, Late) and the day
  type (Today, Any day, Mon–Fri, Payrolls, Fed, Fed minutes); a find box; the live state. A mini brief
  in `VOICE` (the part of the day and the day type in force, the ATR it stands on, the live runs). The
  table: instrument, daily ATR and its date (the tooltip adds the ATR on IG's daily candles where it
  differs, 13.2), and per chart Avg / Best / Top 10% (a Now column with the run when the helper reports
  one, its tooltip ending with where trends at bars like its last completed one ended, 13.5); marks
  ×factor (the average's) with the day type where a factor applies, "all day"
  where the cell fell back, † lent, hatched thin, "n days old" on the ATR. Choosing a row
  (`#<label>`) opens its detail (a card per chart: the sessions, the trading day, the out-of-hours
  cells; "any hour" on the swing charts), the side panel (the hours chart, the day-types matrix with the
  average's multiplier and the best's beneath, the
  months and direction, timing, the largest trend since the sample began against the ATR of its day,
  the Christmas note in season, the clock-gap note) and the calculator (chart, direction, run so far,
  bars since the wick, give-back, slope, or "use the live run", read for the day and hour the run was
  confirmed in as the Now column reads it: the 5 × 5 grid of high-in shares, with the price-past-it
  figure for the chosen cell and where trends at such bars ended in the sentences above it, and the cell
  the trend was entered in). Choices
  persist in `localStorage` (`ranges.grp`, `ranges.unit`, `ranges.sel`, and `ranges.cell` and
  `ranges.day` stored as `<choice>@<date>`, kept for that UK day).
- **`ranges-print.html`** — the A4 sheet, four portrait pages (`@page` A4, 9 mm margins; each sheet
  278 mm with overflow hidden): 1, the main table (ATR, the day charts' and the swing charts' average and
  best) with how to read it, "is the high in?", when the ATR moves, days and months; 2, the sessions of
  the 5- and 2-minute charts; 3, the 15-minute sessions and, per chart, the top tenth and the range left
  after confirmation; 4, the high-in grids per chart (20SMA moving / fading) and the day types by class
  (the average's multiplier, the best's beneath where the two differ by 0.05 or more: the event days'
  rows and gold's Friday),
  with the notes (direction, Christmas, the clock gap, sources and levels). Plain figures — no day
  factor, no regime — at IG's ATR of the table's date or the helper's. To print:
  `"$CHROME" --headless --disable-gpu --no-pdf-header-footer --print-to-pdf=ranges-a4.pdf
  "http://localhost:8787/ranges-print.html"`; `ranges-a4.pdf` is git-ignored.
- **The board** (§4) and **the overnight page** (§10) carry the range line; the helper serves the run
  (§11).

### 13.8 Refreshing

```bash
for s in <the 20 histdata symbols>; do node tools/fetch_histdata.js $s 2000 2026 12 data; done   # every year histdata has (§1b's traps apply)
node tools/fetch_tv.js --res 1,5,15,60,D --board ig                    # IG's own bars into data/tv; run every few weeks so a history accumulates
node tools/fetch_duka_m1.js USA30IDXUSD 2020-03-01 <tomorrow> data/usa30_m1.json   # Dukascopy's chart endpoint, minutes; adds what the file lacks, rewrites nothing
#   or its datafeed, a day a request and throttled: node tools/fetch_dukascopy.js USA30IDXUSD 2020-03-01 <today> data --conc 2 --rounds 60,
#   then py -I tools/duka2m1.py USA30IDXUSD data data/usa30_m1.json 1000 (which writes the file afresh from the day files on disk)
# Chicago Wheat: save Yahoo's v8 chart response for ZW=F (interval 2m, 5m, 15m; range 60d) as data/yahoo/zw_<n>m_60d_<date>.json
node tools/range_study.js thswing                                      # only if the intensity or the board's sample changes (th_fit.json swing20)
node tools/range_study.js pass1 --jobs 5                               # the history's episodes -> data/ranges/ (under a minute on 12 Dec 2026; not committed)
node --max-old-space-size=6000 tools/range_study.js feeds              # IG, Dukascopy and Yahoo episodes; ig_atr.json and calibration.json
node --max-old-space-size=6000 tools/range_study.js table              # data/range_table.json and the RANGE_DATA literal in ranges.js
node tools/range_stats.js --rows                                       # every figure this section cites
node tools/range_stats.js --deep                                       # the checks on the episode files: day types figure by figure, the clock gap, the history's repeated minutes
node tools/range_holidays.js                                           # the US-holiday figures for ranges.js HOLIDAY (--check tests the calendar rule)
```

`table --dry` prints without writing; `RANGE_OUT=<dir>` with `table --out <dir>` tries a changed
definition beside the committed one. `data/ranges/` (about 350 MB of episodes) is not committed;
`data/range_table.json` keeps everything, `ranges.js` the slimmed literal the pages read, and
`range_stats.js` says whether the two still match.

---

## 14. The most active hour — `tools/active_hour.js` (15 Dec 2026)

The owner's question (15 Dec 2026): "For every index, find the most active 1 hour window statistically in terms of a
trend, within the respective cash session. For every FX pair, use 24hours", with TradingView's or Alpaca's data beside
the rest. Six indices (the European cash session 08:00–16:30 UK, the US one 09:30–16:00 New York) and the fourteen
pairs; Spot Gold and Chicago Wheat, neither an index nor a pair, were added at the owner's request that evening ("Yes I
want them added"; built on 16 Dec 2026): gold over the twenty-four hours, like a pair, and wheat over IG's trading day,
01:00–13:45 and 14:30–19:20 UK, CBOT's night and day sessions. `node tools/active_hour.js print` prints the figures of
this section, except the one-off checks that are named as such; a refresh is a diff against its output. Two rounds of
four independent reviews of the data, their findings checked by others, changed the table the same day, and a third,
of gold and wheat, the next (14.3).

**The answer.** The first hour of the cash session on every index — 08:00–09:00 UK in Europe, 09:30–10:30 New York
(14:30–15:30 UK) in the US — and 15:00–16:00 UK on thirteen of the fourteen pairs, with USD/JPY at 14:30–15:30. Spot
Gold and Chicago Wheat are busiest at 14:30–15:30 UK: gold in the first hour of New York's cash session, wheat in the
first hour of CBOT's day session (08:30 Chicago); both follow New York's clock, so in the clock-gap weeks they come at
13:30 UK. On the day of a release that moves it (14.4), a row's hour is the release's.

| Instrument | Hour | × | Next best | Lead: resampled; by year | Ahead in | Busiest of its day |
|---|---|---|---|---|---|---|
| FTSE 100 | 08:00 | ×1.74 | 14:30 ×1.40 | 1.24 (1.15–1.34; 1.06–1.45) | 6 of 8 (not 2024, 2025) | 28% |
| Germany 40 | 08:00 | ×1.68 | 14:30 ×1.35 | 1.24 (1.15–1.35; 1.09–1.42) | 7 of 8 (not 2022) | 28% |
| France 40 | 08:00 | ×1.79 | 14:30 ×1.30 | 1.38 (1.27–1.49; 1.21–1.55) | 8 of 8 | 28% |
| Wall Street | 09:30 NY | ×1.83 | 10:30 ×1.06 | 1.73 (1.59–1.87; 1.47–1.96) | 7 of 7 | 39% |
| US Tech 100 | 09:30 NY | ×1.84 | 10:30 ×1.23 | 1.50 (1.38–1.63; 1.35–1.66) | 8 of 8 | 40% |
| US 500 | 09:30 NY | ×1.59 | 10:30 ×1.15 | 1.38 (1.27–1.52; 1.23–1.53) | 8 of 8 | 33% |
| EUR/USD | 15:00 | ×2.81 | 13:30 ×2.18 | 1.29 (1.18–1.40; 1.15–1.45) | 8 of 8 | 17% |
| GBP/USD | 15:00 | ×2.81 | 13:30 ×2.22 | 1.27 (1.16–1.38; 1.08–1.49) | 7 of 8 (not 2023) | 16% |
| AUD/USD | 15:00 | ×2.61 | 14:00 ×1.93 | 1.35 (1.24–1.48; 1.22–1.51) | 8 of 8 | 16% |
| USD/CAD | 15:00 | ×3.25 | 14:00 ×2.50 | 1.30 (1.21–1.40; 1.20–1.42) | 8 of 8 | 23% |
| USD/JPY | 14:30 | ×2.47 | 13:15 ×2.10 | 1.17 (1.01–1.40; 0.96–1.47) **level** | 6 of 8 (not 2022, 2024) | 15% |
| USD/CHF | 15:00 | ×2.93 | 13:15 ×2.28 | 1.29 (1.18–1.41; 1.06–1.55) | 7 of 8 (not 2024) | 18% |
| NZD/USD | 15:00 | ×2.41 | 14:00 ×1.90 | 1.27 (1.17–1.37; 1.15–1.39) | 8 of 8 | 16% |
| EUR/GBP | 15:00 | ×2.66 | 09:00 ×2.15 | 1.23 (1.12–1.36; 1.11–1.38) | 8 of 8 | 15% |
| EUR/AUD | 15:00 | ×2.47 | 14:00 ×1.89 | 1.30 (1.19–1.42; 1.13–1.48) | 7 of 8 (not 2024) | 16% |
| EUR/JPY | 15:00 | ×2.27 | 08:00 ×2.00 | 1.13 (1.01–1.27; 0.95–1.37) **level** | 4 of 8 (not 2022–2025) | 14% |
| EUR/CAD | 15:00 | ×3.09 | 13:30 ×2.48 | 1.24 (1.13–1.36; 1.03–1.49) | 7 of 8 (not 2024) | 20% |
| EUR/CHF | 15:00 | ×2.81 | 08:15 ×2.42 | 1.16 (1.05–1.29; 0.99–1.35) **level** | 7 of 8 (not 2024) | 18% |
| EUR/NZD | 15:00 | ×2.28 | 08:15 ×1.70 | 1.34 (1.20–1.49; 1.09–1.63) | 7 of 8 (not 2024) | 14% |
| AUD/JPY | 15:00 | ×2.22 | 14:00 ×1.72 | 1.29 (1.18–1.41; 1.19–1.40) | 8 of 8 | 14% |
| Spot Gold | 14:30 NY+5 | ×3.25 | 13:15 ×2.57 | 1.26 (1.15–1.39; 1.12–1.42) | 8 of 8 | 21% |
| Chicago Wheat | 14:30 NY+5 | ×3.86 | 15:30 ×2.42 | 1.59 (1.42–1.77; 1.35–2.07) | 5 of 5 (no 2021) | 39% |

Hours on the New York clock for the US rows, on New York's five hours on for gold and wheat (NY+5: the UK's in
ordinary weeks), the UK's for the rest; 1,529–1,795 days a row on the 15-minute chart, wheat's 823 (2019–24).
**Next best**: the best hour that does not overlap it. Every other start clear of the hour that reads 90% of it or more
is tested the same way, and one level with the hour where the best is not would be shown in its place; on this table
the best is shown on every row. **Lead**: the hour over it, with the 95% interval of 2,000 resamples of four-week
blocks, then the 95% t interval of the yearly leads; **level** where either reaches 1. **Ahead in**: the years in which
it beat that hour. **Busiest**: the share of days on which it was the busiest of the session's hours counted from it
(chance is 13% in Europe, 17% in the US, 4% on a pair, 4.5% on gold, two of whose hours fall in its break, and 6% on
wheat).

### 14.1 Definitions (the header of `tools/active_hour.js`)

| Term | Rule |
|---|---|
| trend | the trend-range study's episode (§13.1) at the board's levels, on the three day charts (15-, 5- and 2-minute) |
| activity | the ground trends cover **once the 20SMA has confirmed them**: every further wick past the furthest so far, from the bar after the confirming one to the trend's last extreme, in daily ATRs, credited to the quarter-hour the bar opened in. The ground before the confirmation is left out: nobody reading the average could have been told of it |
| ATR | the range study's (§13.2): Wilder's 14 over UK weekdays with bars in 24 quarter-hours or more and fewer than three holes of 55 minutes between 08:00 and 21:00, restarted after more than ten days without such a day. The history's is put on IG's scale by the range study's ratio (`ig_atr.json` `atrVsHist`), which moves the points the page prints and no multiple |
| × | the hour's mean activity over an hour's worth of the whole session's (four times its mean quarter-hour), per chart, then the mean of the three charts. An index is measured against its cash session, a pair and gold against the twenty-four hours, nights included, and wheat against IG's trading day, so they do not compare: against the twenty-four the index hours read ×3.1–4.3, and each is still the best of its day. The quarter-hours a market pauses in (gold's daily break, CBOT's midday pause) are no part of the session's mean (`SHUT`): until 16 Dec 2026 a stray quote in them put them in on some days (wheat's 13:45 quarter on 271 days of the 15-minute chart, at no ground), and wheat's multiples ran 1.5% high (3.3% on its 15-minute chart), gold's 0.4% |
| hour | sixty minutes from every quarter-hour: 31 in Europe, 23 in the US, 96 on a pair and on gold (from 23:15 on into the next day), 64 on wheat (01:00–12:45 and 14:30–18:15 on its clock: none spans CBOT's pause, 13:45–14:30, nor runs past 19:15). All compete, none is excluded |
| clock | London's for Europe and the pairs, New York's for the US indices, and for gold and wheat New York's five hours on (`ny5`): London's in ordinary weeks, an hour ahead of it in the clock-gap weeks, so their hours land an hour earlier in UK time then, as New York's do. Wheat's sessions are CBOT's, on Chicago's clock, an hour behind New York's all year. Gold's hour follows New York's: in its 124 clock-gap days since 2019 the hour on its clock, 13:30 UK, read ×3.47, and 14:30 UK, where London's clock would have put it, ×2.20 (wheat's 61 such days: ×4.33 against ×2.78). New York's own clock would cut a Friday at gold's 17:00 close and drop it as unreadable; five hours on, the close falls at 22:00 |
| ordinary day | Monday to Friday from 2 Jan 2019, less the market holidays (`range_study.js` `holidayDay`, New York's among them on every row), for an index the days its exchange was shut or closed early (`closedDay`, checked day by day against the official index files), for gold and wheat the day after Thanksgiving (CME's early close; for wheat also the eve of Independence Day in 2019 and 2020, 3 Jul 2019 and 2 Jul 2020, when its day session closed at 12:00 and 12:05 Chicago, and 9 Jan 2025, when CBOT closed at 12:15 Chicago for President Carter's funeral), the days of a US payrolls release or of any Fed decision on every row, and on a row the days of any other scheduled release that moves its hour (14.4). Each kind of day is read on its own |
| readable | a bar at which the 20SMA's move can be read: the 20 + L bars up to it (L the move's, §13.1) since the last hole, and on the history (not on IG's bars or Dukascopy's native feeds) nine tenths of the bar times in their span filled, gold's break not counted as missing; an hour with nine tenths of its bars readable (4, 11 and 27 of the 4, 12 and 30 an hour holds on the 15-, 5- and 2-minute chart), a day with three quarters of its hours, and for an index only a day whose feed ran through the five hours before the open. Gold's daily break, 17:00–18:00 New York, is no hole; wheat's nightly close and weekend are bridged, as IG's chart bridges them (14.2) |

**Why not the trending share, the board's own figure.** A 20-period average looks back 40 minutes on the 2-minute chart
and five hours on the 15-minute, so the share of bars on which it is trending peaks after the trend it describes: on the
indices a quarter to half an hour after the hour's start on the 2-minute chart, 45–60 minutes on the 5-minute and three
to four hours on the 15-minute; on most pairs within a quarter-hour, about half an hour, and three quarters of an hour to
nearly three hours. Over the three charts together it would name an hour 15–45 minutes later on 19 rows (on NZD/USD the
same). It is kept in the table (`alt.share`, `ch.<chart>.shareHour`) and printed in the page's tooltip, and does not
choose the hour.

### 14.2 The bars

histdata's 1-minute history through the range study's audit (`range_study.js` `histBars`, §13.2), from 2019, when its
European indices began to run at night; Dukascopy's candles for Wall Street, from March 2020, and for Chicago Wheat, from
November 2018 to July 2024; and **IG's own bars from TradingView** (`data/tv`, `tools/fetch_tv.js`) wherever they reach,
in place of the history: 39–66 days of the 15-minute chart in this build (gold's 12, below), 16–18 of the 5-minute, 3–5
of the 2-minute. On the 31–72 days both hold, the hours on IG's 15-minute bars correlate 0.95–1.00 with the history's and
stand at ×0.92–1.06 of their level. TradingView serves nothing older
without a login. Alpaca was not used: it needs an account's keys, none is set up here, and it carries neither FX nor the
European indices.

The history takes three options of `histBars` that the range table does not yet (§13.2), each found by the reviews:

- **Dukascopy's minutes where histdata has none**, from its chart endpoint (`tools/fetch_duka_m1.js`: the same minutes
  as its datafeed's day files, checked on 15 Dec 2026, some thirty thousand a request where the datafeed gives one day
  and throttles). On the fourteen pairs and on FTSE 100, France 40, US Tech 100 and US 500 (and gold, below), fetched
  for 1 Feb – 11 Aug 2023: from 20 Feb to 28 Jul 2023 histdata's files miss about every other hour from late morning, each file its own
  hours — three hour-long holes between 08:00 and 21:00 (the ATR's rule) on 106–112 weekdays a file, three whole hours
  or more on 109–115. The two feeds quote the same on all but 3–6 of the 78,500–149,400 minutes each instrument has in
  common (73 of 2,572,757 over the eighteen, on five days of 2023); where both have a minute, histdata's stands.
  Without the fill such a day is neither readable nor a trading day for the ATR, and the US indices' ATR, restarted
  after the hole, lost August too: in the build before the indices' fill they had 1,663–1,670 days, now 1,761–1,779; no
  hour moved and no multiple or lead by more than 0.01, though 2023's own leads moved by up to 0.16 (US 500's 1.17
  then, 1.33 now). On Germany 40, every minute from 15 Jun 2020 to 3 Dec 2023, in place of histdata's GRXEUR, which
  carries another index there: the row has 1,787 days and reads ×1.68 with a lead of 1.24, where the build before the
  fill had 996 days, ×1.56 and 1.19. The fills pass the audit as histdata's minutes do.
- **A weekday IG's daily file lacks** is read unaudited where the pairs' calendar or a sibling US index says IG traded,
  instead of being dropped (EUR/AUD's November 2024, where the missing week also restarted the ATR).
- **A lone wick past IG's band** is clipped to IG's own candle of the day, not cut back to its neighbours: the audit had
  cut real flash moves, 0.4–2.7 ATR of ground in the 01:45 quarter-hour of 9 Mar 2020 on AUD/USD, EUR/AUD, EUR/NZD,
  EUR/CAD and EUR/USD (120 cuts since 2019 on the 19 audited rows; rebuilt with every wick kept, no hour moves and no
  multiple by more than 0.004 — one-off, by the review).

- **Spot Gold**: histdata's XAUUSD through the same audit, with Dukascopy's minutes for 1 Feb – 11 Aug 2023
  (`data/xauusd_duka_m1.json`): histdata's 2023 file misses three whole hours or more on all 114 weekdays of 20 Feb –
  28 Jul, as the pairs' do, and the two feeds quote the same on all but 4 of the 144,362 minutes both hold, on the
  pairs' three days. Its daily break, 17:00–18:00 New York, is no hole and is not counted as bars missing (`pauseFor`):
  histdata's last minute before it falls from 16:47 to 17:36 New York (17:14 or 17:15 in 2012–14, 16:59 or 17:00 from
  mid-2014) and its first after it from 17:40 to 18:15, so a gap of up to 75 minutes within 16:45–18:20 is the break.
  Until 16 Dec 2026 the last bar had to end by 17:05, and the 15-minute chart, whose bar holds a 17:00 minute until
  17:15, missed the break on most days of 2013–14 and 2017–18 and on two of 2026 (21 Sep and 1 Oct): those days went
  unread, and IG's bars stood in for one (found by the third review). TradingView's IG gold has no bars at 20:00–21:00
  UTC every day besides the break, so its days read seven fewer starts than the history's in winter and four in
  summer, when that hour adjoins the break, and stand in only where the history has no day: 12 / 17 / 5 days of the
  15- / 5- / 2-minute chart, from 17 Nov, 16 Nov and 7 Dec 2026, the 15-minute chart without IG's Mondays (the weekend
  leaves gold's first hours unread: 73 starts on the history, 66 on IG's bars, against the 72 a day needs). On the 42
  days both hold, the hours on IG's 15-minute bars correlate 0.995 with the history's at ×1.04 of their level. 1,774 /
  1,787 / 1,775 days.
- **The UK's spring clock change**: histdata's files lack the hour after the Sunday reopen, 23:00–24:00 UTC, on every
  UK spring clock-change Sunday from 2019 to 2026, on gold and on the pairs (found by the third review; 2023's is in
  the 2023 fill). Gold, which reopens at 22:00 UTC then, lost the Monday after it on the 15-minute chart each time; the
  pairs, which reopen at 21:00, kept the days. Dukascopy's minutes for those Sundays are in the same fill files (about
  170 a Sunday on a pair and 120 on gold): gold now reads all six (Easter Monday 2024, a holiday, aside) on every
  chart, the pairs gained one day (EUR/NZD's 15-minute chart), and no pair's multiple moved by more than 0.01.
- **Chicago Wheat**: Dukascopy's CBOT wheat future (WHEAT.CMD/USX, `data/wheat_m1.json`, from its chart endpoint), from
  19 Nov 2018 to 5 Jul 2024, where its series ends: on the ATR of IG's daily candles (`IG:CHICAGOWHEAT`, as for Wall
  Street), its trends in IG's points. TradingView serves IG's own wheat to 17:20 UTC only, an hour before IG closes (two
  in winter), so IG's bars are left out (`NO_IG`). CBOT's nightly close (19:20–01:00 UK), its weekends and its holidays
  are bridged, as IG's chart bridges them (`bridgeFor`, through `range_study.js` `bridgeOf`): the 20SMA runs on across
  them, as in ProRealTime, while an outage of Dukascopy's feed stays a hole. The test is strict: a break is bridged only
  from a last bar at 18:00 or later on wheat's clock (the early closes among them) to a first bar by 02:44, or at
  14:30–15:29 where the day session opens the day, and only where it leaves no day IG traded 16 hours or more short,
  counted from the last bar's open (`strict`, §13.1): the eight Mondays after a Friday Dukascopy lost stay unread.
  **The minutes are put right first** (`cbotRows`, found by the third review, 14.3). The series is the front contract
  run on as one, and it rolls to the next at an evening reopen (once fourteen minutes into one, 27 Apr 2022 Chicago),
  a step of 8 to 28 cents up that IG's chart does not have: thirteen rolls from February 2019 to June 2024 (`ROLLS`),
  found where IG's close minus Dukascopy's moved by 6 to 21 cents across a reopen and stayed (the median of the seven
  sessions after against the seven before, against a scatter of 1–4 cents); February 2022's, hidden by that winter's
  limit days, is not placed. Until 16 Mar 2022 Dukascopy opened wheat at 01:00 UTC whatever the season, an hour after
  CBOT while New York keeps summer time, and from November 2019 to February 2022 its winter day sessions stop at 12:19
  Chicago, an hour before CBOT's close: 358 weeknight breaks run an hour long. Bridged, a roll or a lost hour put its
  move into the reopen's quarter-hour (on the 146 winter weekdays wheat's 01:00 quarter read ×7.3 against ×2.5 on the
  others, 15-minute chart), so at each the gap is taken out and every earlier minute moved by it, as a continuous
  contract is back-adjusted; a gap where nothing is missing stays (a median of 0.85 cents a night from April 2022). The
  16 minutes it prints while CBOT is shut are dropped (two had broken a night's bridge). The 01:00 start read ×1.34 of
  an average hour before and reads ×1.22. The days
  read, the release days among them: 236 / 226 / 6 / 190 / 175 / 120 a year from 2019 to 2024 on the 15-minute chart
  (2021: Dukascopy kept 65 scattered days, and an isolated day leaves the 15-minute chart's first five hours unread), 11
  in 2019 on the 2-minute chart (the feed held a median of 687 minutes a day then, against 953–1,026 from 2020); 823 /
  852 / 663 ordinary days, the days of the WASDE and of the Grain Stocks report out (14.4). A day CBOT opens with the day session alone (5 Jul 2024, after Independence Day) holds a
  quarter of the starts and is not read.
- **Wall Street**: Dukascopy's file now holds 1,763 weekdays from March 2020 to 14 Dec 2026, from the chart endpoint, and
  the row 1,529 days. The datafeed's 969 (2021 mostly missing: its runs of 503s) gave 875, not a fair sample: on them US
  Tech 100's lead was 1.67 against 1.49 over all its days, and Wall Street read ×1.77 with a lead of 1.71 against ×1.83
  and 1.73 now (one-off, on US Tech 100's history before its 2023 fill).
- **An index's nights decide its first hour.** A feed that wakes at 07:00 cannot have a 20SMA in place by 08:00 on the
  slower charts: with the nights cut out of FTSE 100's own feed the 08:00 hour reads ×0.3 and 14:30 wins (one-off, with
  the five-hour rule off). Hence the five hours before the open, the least that will do: a feed that wakes after
  midnight still loses 93–95% of the 15-minute chart's 08:00 hour after five hours of running, half after six and 13–17%
  after eight (one-off), so a feed that sleeps past midnight is lent its nights, not let in by the rule.
- **France 40's nights are lent**: histdata has them in full only from December 2018 to mid-February 2019, about thirty,
  and a fifth of their minutes to May 2019 (counted once, on 15 Dec 2026). FTSE 100's overnight bars stand in, scaled to meet France 40's close and its
  next open (`lend()`; never inside 08:00–16:30). Tested where the truth is known (one-off): Germany 40's nights cut out
  and lent from FTSE 100's over 1,069 days give every hour within 5% on every chart and the same winner and runner-up,
  FTSE 100's lent from Germany 40's within 7%; on IG's own France 40, 47 days of September to November 2026, FTSE 100's
  nights put the 15-minute chart's 08:00 hour 24% low. If the loan leans, it leans against the hour named.
- **The 2-minute chart lacks 16 Nov – 4 Dec 2026** (the last a payrolls Friday, so the ordinary days lack 16 Nov –
  3 Dec) on every row but Wall Street, whose Dukascopy minutes run on to 14 Dec, and Chicago Wheat, whose end in 2024: histdata's files on disk end on 13 Nov
  and IG's 1-minute bars from TradingView begin on 6 Dec (7 Dec on the indices). The build names such a gap (14.6); a
  refetch of histdata's November and December fills it. Leaving 13 late-2026 days off every chart moves no multiple by
  more than 0.008 (one-off).
- **Smaller losses, not filled** (one-off, by the third check): the readability rule drops a day a feed lost without
  naming it. histdata's files stop at 05:00 UK on 30 Nov 2020 on 17 of its 18 symbols, so every row it carries loses
  the day (France 40, whose own file runs on, through the loan, and 1 Dec as well; Germany 40 and Wall Street, on
  Dukascopy then, keep it); its 11:00 hour of 25 Sep 2023 holds 6 minutes, and the 15-minute chart drops the day on 18
  rows; its files stop for the evening, from 16:00–18:00 UK, on some thirty symbol-days in October–November 2024 (34
  row-days lost over 11 pairs and US Tech 100, 1–6 a row); FTSE 100's is thin on scattered days from July 2023 to April
  2024 (9 / 20 / 22 days on the 15- / 5- / 2-minute chart); and France 40 loses 23 days where FTSE 100 has no night to
  lend (UK bank holidays on which Paris trades and the day after, and FTSE 100's own holes), 26 on the 2-minute chart.
  Under 2.5% of any row's days. Dukascopy's chart endpoint could fill most of them (§14.6); France 40's bank holidays
  would need a loan from Germany 40's nights instead.

### 14.3 How far to trust it

- **The measure.** All the ground of the trends, the part before confirmation included, names the same hour on 19 of
  the 22 rows (not 14:30 on USD/CAD, NZD/USD and AUD/JPY); the plain high-to-low on 19 (those three again, by 0.03 or
  less); every hour capped at its 95th percentile on 21 (NZD/USD 14:45, by 0.01); the table with the release days left
  in on 20 (USD/CAD and NZD/USD 14:30). One-off, on the 20 rows before gold and wheat: thresholds at 0.7 and 1.4 times
  the board's move no hour by more than 30 minutes.
- **The charts.** All three pick the same hour on 18 of the 22 rows; on USD/CAD, NZD/USD, EUR/JPY and AUD/JPY the
  15-minute chart picks 14:30. On those four a start of 14:30 does about as well (30–44% of the resamples), so their busy
  stretch is 14:30–16:00, and the page says so.
- **The years.** The US rows give 09:30 in every year but US 500's 2020 (15:00, 09:30 giving 97% of it); France 40 08:00
  in every year, Germany 40 in every year but 2022 (14:30, level); FTSE 100 14:30 in 2024 and 2025, when 08:00 gave 99%
  and 92% of it. The pairs move between 13:00 and 15:15 (15:15 once, EUR/AUD's in 2019), now and then to the morning (EUR/JPY in 2022, 2023 and 2025,
  EUR/GBP in 2021 and 2025, EUR/NZD in 2023, EUR/CHF in 2024) and once to the night (AUD/JPY 01:45 in 2019). **Three
  pairs are level** with another hour: USD/JPY with that of the US data (13:15, and 13:30), EUR/JPY with London's morning
  (07:45–08:15) and EUR/CHF with 08:15–08:30. EUR/USD, USD/CHF and EUR/CAD were level as well until the days of the
  releases that move their hours came out of their ordinary days (14.4): with those days back, payrolls' and the Fed's
  still out, their leads are 1.11, 1.18 and 1.16, still level (one-off); with every release day back, payrolls' and the
  Fed's included, 1.06, 1.09 and 1.12. Gold gives 14:30 in every year but 2020 (14:45, 14:30 giving 96% of it), wheat
  in every year it has (2019, 2020, 2022–24). Before the sample gold's hour was not settled (one-off, the third review,
  on histdata's gold on New York's wall clock): its best hour ran 15:00, 13:00, 14:15, 14:30, 13:15 and 13:15 from 2013
  to 2018, 14:30 read 0.85–0.93 of 13:15, the hour of the US data, in four of the six years, and the six pooled put
  the two level (×2.76 and ×2.69); its lead over 13:15 is the years since 2019. Tried forwards — the hour chosen on the years before, on the year after,
  150 times — it gave 97% of that year's best hour, the runner-up 74%, one fixed hour per class 96% and an average hour
  41%, and fell within 30 minutes of the year's best 87% of the time. The fixed hour is the cash open on an index,
  15:00 on a pair, CBOT's day-session open on wheat and, on gold, 13:30, the hour of the US data, a guess made before the
  study: there it gave 75% of the year's best, against 99% for the hour chosen.
- **The weekdays** agree to within half an hour on 108 of 110 (not GBP/USD's Thursday, 13:30, nor EUR/JPY's Monday,
  08:15; gold's Friday gives 15:00, ×2.99 against 14:30's ×2.93). The section does not follow the Day profile.
- **Big days carry the averages.** On the median day the hour holds ×0.86–1.15 on the indices, ×1.00–1.78 on the
  pairs, ×1.57 on gold and ×2.67 on wheat (another whole hour ×0.37–0.42, ×0.19–0.33, ×0.19 and ×0.23), and less than
  an average hour's worth on 46–54%, 36–50%, 39% and 26% of days. It is the busiest of its day two (US 500) to six
  (Chicago Wheat) times as often as chance, and on most days another hour is busier. One
  day, 30 Jul 2026 (USD/JPY's high to low 5.76 yen on IG; it closed 3.90 lower), gives over a third of USD/JPY's lead
  (1.17, 1.11 without it; one-off).
- **About half of the hour belongs to trends already running**: 53% of its ground in Europe, 47% in the US, 62% on the
  pairs (77 / 63 / 45% on the 15- / 5- / 2-minute chart), 61% on gold and 54% on wheat comes from trends confirmed
  before it began. On the pairs
  together the trends confirmed from 14:15 go furthest, 1.15 times those confirmed from 15:00.
- **It is mostly the hour in which price moves most.** One-off, by the review, on the build before the fills: with the
  size of every minute's move kept and its direction drawn by coin toss, five indices kept their hour in 20 draws of 20 at
  about ×1.70 (each series on its own ATR; ×1.64 and 17 of 20 on the real one) against that build's real ×1.70, and the
  pairs read ×2.22–2.29 against ×2.62. And ground covered is not ground kept: following every trend confirmed in the
  hour, from the confirming close to the close that ended it, kept about 0.005 of a day's range a day or less before
  costs, all the indices or all the pairs together (at most 0.013 ± 0.011 at 95% on one row, US 500 on the 2-minute
  chart; 13 of the 60 row-and-chart readings past 0.005, about what chance gives). The hour says when trends travel
  furthest, not which way (§7).
- **Checked by other hands** (15 Dec 2026). Two rebuilds from the prose alone gave the same hour on the eight rows tried.
  2013–18, outside the sample: US Tech 100 09:30 in every year, US 500 in 2013–17 (in 2018 09:30 read 90% of 15:00),
  and 12 of the 14 pairs an hour within 30 minutes (not EUR/USD, 13:30, nor EUR/GBP, 08:45; GBP/USD's 15:00 and 09:00
  level in those years). OANDA's feed gives the same widest hours as IG's. Then four reviews of the data, each with code
  of its own — the sources (histdata's clock and prices against FXCM's and IG's, every gap and fill), the statistics
  (every printed figure recomputed), the documentation's figures, and the release days (15 more kinds tested, 14.4) —
  and three more checking their findings and the page's calendar. They found Wall Street's and Germany 40's samples
  short, the audit cutting real moves, release days tipping hours, two releases the page did not name (the RBNZ and
  Canada's jobs), histdata's clock before 2019 (§1b) and several figures in this section. A second round of four — the
  data, the tool, the page and this section — with four more checking their findings, found FTSE 100, France 40, US
  Tech 100 and US 500 missing histdata's 2023 hours (14.2), the count printed beside the share of release days on which
  the release's hour beat the usual one not its base, the page giving way to Canada's jobs on a payrolls Friday, the
  node stub without `ranges.js`, and figures and page rules in this section that no longer held; the table above is
  the result. A third check, three more agents each with a verifier, found the figures here as printed, a few
  sentences to correct, and the smaller losses named in 14.2. On 16 Dec 2026, with gold and wheat added, the same four
  lenses — the sources, a rebuild from the prose, the release calendar, and years outside the sample — each with a
  verifier, found Dukascopy's wheat rolling its contract at reopens and lacking an hour of CBOT's on 358 nights (14.2),
  histdata's spring clock-change Sundays, gold's break missed where histdata printed a minute at 17:00 New York, the
  paused quarter-hours counted in the average hour (14.1), USDA's Grain Stocks report moving wheat's hour (14.4), the
  page's Christmas Eve note giving gold's reading on a Friday Christmas Eve, when gold is shut, two rules this section
  did not state (the history's density rule and wheat's strict bridging) and gold's years before the sample; the
  table above is the result.

### 14.4 The days that differ

Every scheduled release on file is a **kind**: payrolls, Fed decisions and the Fed's minutes in `data/us_events.json`;
in `data/release_days.json` US CPI, retail sales, producer prices, advance GDP and the two ISM surveys, the ECB, the Bank
of England, the RBNZ, the RBA, the Bank of Canada, the SNB and the Bank of Japan, Canada's jobs and CPI, the UK's CPI,
Australia's jobs, and USDA's WASDE report (the World Agricultural Supply and Demand Estimates) and its Grain Stocks
report (NASS's, at the end of March, June and September; January's comes out with the WASDE, at the same minute, and is
not listed), each with its dates to come (`<kind>Ahead`) and its sources in the file's `notes`. One rule for every
kind:

- **Its clock.** A kind is read on its own clock, zone and minute (New York's for the US data and the Fed, London's for
  the ECB and the Bank of England, Wellington's, Sydney's, Toronto's, Zurich's), so it lands right in the weeks the
  clocks are out of step, and from the first day of the run of dates at its present time: the ECB from 21 Jul 2022
  (13:15 UK, 12:45 before), the Bank of England from August 2015, the RBNZ from February 2019 (14:00 Wellington, 09:00
  before), the UK's CPI from March 2020 (07:00, 09:30 before), the Bank of Canada from January 2024 (09:45 Toronto),
  Australia's jobs from January 2020 (11:30 Sydney); the rest from 2013–14. The Bank of Japan's decision comes at no
  fixed minute and its list carries none: it is not read.
- **Its days.** Payrolls and Fed days are read on all their days, any other kind only on days with neither and with no
  other listed release at the same minute (retail sales with producer prices, US CPI with Canada's): two releases at
  one minute cannot be told apart. A row reads a kind only where each chart holds twenty of its days or more, ten for
  the Grain Stocks report (below).
- **Its hour.** On a pair and on gold, the release's own, from its minute taken down to the quarter-hour; on an index and
  on wheat, the half-hour starts from the release on that fall inside the session on every day (the WASDE's and the
  Grain Stocks report's on wheat 17:00, 17:30 and 18:00 on its clock).
- **It moves the row's hour** where it beats the usual hour on the same days with a 95% interval above 1 (20,000
  resamples of the days), still does without the two days that carry it most, has its odd and even days agreeing within
  30 minutes where it was searched for, and is not the usual hour itself on half the days or more.
- **Its days come out.** A kind that moves a row's hour has its days taken out of that row's ordinary days, and the row
  is read again until no further kind moves it. Left in, US CPI, ECB and retail days had tipped EUR/USD, USD/CHF and
  EUR/CAD to level; taken out of every row as well, the days of kinds that move neither would have taken the level tag
  from USD/JPY (US CPI's) and from EUR/CHF (the Bank of England's), and no hour would have moved (one-off).

Twelve kinds move a row. Days to 14 Dec 2026, and those read; the ratio is the release's hour over the usual hour on the
same days, with its 95% interval:

| Release | On its clock (UK in ordinary weeks) | Days read | Rows it moves |
|---|---|---|---|
| US payrolls | 08:30 New York (13:30) | 165 of 165 since March 2013 | EUR/USD 1.93 (1.49–2.49), GBP/USD 1.64 (1.25–2.13), AUD/USD 1.34 (1.07–1.69), USD/CAD 1.95 (1.51–2.51), USD/CHF 2.23 (1.77–2.82), NZD/USD 1.51 (1.20–1.91), EUR/CAD 2.40 (1.86–3.11), EUR/CHF 1.45 (1.14–1.86), EUR/NZD 1.44 (1.14–1.83), Spot Gold 1.67 (1.30–2.15); FTSE 100 at 09:30 New York, 1.69 (1.24–2.34) |
| Fed decision | 14:00 New York (19:00) | 110 of 110 | the seven dollar pairs 3.28–6.79 (USD/CAD to NZD/USD), EUR/AUD 1.52 (1.11–2.15), EUR/JPY 2.08 (1.34–3.37), EUR/NZD 1.54 (1.10–2.18), AUD/JPY 2.62 (1.76–4.04), Spot Gold 3.26 (2.31–4.79); the US indices at 14:30, the press conference, 2.38–4.17 |
| US CPI | 08:30 New York (13:30) | 134 of 165 | EUR/USD 1.72 (1.30–2.30), AUD/USD 1.69 (1.29–2.21), USD/CHF 1.90 (1.43–2.54), NZD/USD 1.71 (1.30–2.26) |
| US retail sales | 08:30 New York (13:30) | 100 of 165 | EUR/USD 1.74 (1.30–2.36), USD/JPY 1.82 (1.28–2.62) |
| ECB | 13:15 London | 35 of 35 since 21 Jul 2022 | EUR/USD 2.20 (1.42–3.40), EUR/AUD 2.87 (1.74–4.86), EUR/CAD 3.01 (2.08–4.43), EUR/CHF 2.77 (1.50–5.50), EUR/NZD 3.05 (2.08–4.71) |
| Bank of England | 12:00 London | 91 of 92 since August 2015 | GBP/USD 1.77 (1.26–2.49), EUR/GBP 2.71 (1.98–3.79) |
| RBNZ | 14:00 Wellington (01:00 in the northern winter, 03:00 in its summer, 02:00 in the weeks between) | 53 of 55 since February 2019 | NZD/USD 2.94 (1.83–4.77), EUR/NZD 4.19 (2.70–6.70) |
| RBA | 14:30 Sydney (03:30 in the northern winter, 05:30 in its summer, 04:30 between) | 143 of 144 since March 2013 | AUD/USD 1.54 (1.12–2.11), EUR/AUD 1.80 (1.28–2.53) |
| Canada's jobs | 08:30 Toronto (13:30) | 43 of 150 since July 2014: most fall on a payrolls Friday | USD/CAD 2.76 (1.73–4.31), EUR/CAD 2.60 (1.54–4.44) |
| Canada's CPI | 08:30 Toronto (13:30) | 119 of 150 since July 2014 | USD/CAD 1.74 (1.25–2.41) |
| USDA's WASDE | 12:00 New York (17:00) | 153 of 163 since March 2013; 39 in wheat's history, from December 2018 | Chicago Wheat 1.95 (1.28–2.99) |
| USDA's Grain Stocks | 12:00 New York (17:00) | 42 of 42 since March 2013; 10 in wheat's history, from March 2019 | Chicago Wheat 5.03 (2.97–7.88) |

On such a day the hour holds, against an ordinary day's average hour, ×3.4–7.4 on the pairs payrolls move, ×6.2 on gold
(its usual hour ×3.7 on the same days) and ×2.05 on FTSE 100 (whose usual hour holds ×1.22); on a Fed day ×7.3–10.7
on the dollar pairs, ×8.1 on gold (×2.5), ×2.6–3.2 on the crosses and ×2.8–3.2 on the US indices; US CPI ×4.4–5.4; retail sales ×3.0 and ×4.8; the ECB ×6.2–8.2; the Bank of
England ×6.3 and ×8.5; the RBNZ ×6.8 and ×8.5; the RBA ×4.0 and ×4.5; Canada's jobs ×7.3 and ×6.8; its CPI ×4.4; the WASDE ×4.78 on wheat (its usual hour
×2.45 on the same days) and the Grain Stocks report ×11.6 (×2.31). The US data are read in the clock-gap weeks at 12:30 UK,
the Fed at 18:00 and USDA's reports at 16:00. The rule reads each kind's whole era; on the
years since 2019 alone the interval includes 1 for payrolls on GBP/USD 1.38 (0.96–2.01), AUD/USD 1.19 (0.85–1.67) and
Spot Gold 1.37 (0.99–1.90), touching it on EUR/CHF, the Fed on EUR/AUD 1.47 (0.94–2.39) and EUR/NZD 1.17 (0.79–1.75), the Bank of England on GBP/USD
1.28 (0.84–1.98), the RBA on AUD/USD 1.19 (0.79–1.79) and EUR/AUD 1.41 (0.91–2.20), Canada's CPI on USD/CAD 1.25
(0.85–1.82) and retail sales on USD/JPY 1.53 (0.95–2.42): these rest more on the earlier years.

The other kinds move no row: the Fed's minutes, producer prices, advance GDP, the ISM surveys (at 10:00 New York, the
start of the pairs' usual hour), the Bank of Canada (14 days read since it moved to 09:45), the SNB, the UK's CPI and
Australia's jobs. On gold none of them clears 1, nor do USDA's reports (the WASDE 0.49, the Grain Stocks report 0.59;
producer prices come nearest, 1.38, 0.92–2.07); on the pairs the WASDE reads 0.33–0.61 and the Grain Stocks report
0.16–0.43, on the US indices the WASDE 0.57–0.72 and the Grain Stocks report 0.62–1.47, the best of its hours there
the session's last, from 15:00 New York, on these quarter-end days (Wall Street 1.47, 0.86–2.59; US 500 1.36, 0.83–2.24,
and since 2019 1.94, 1.01–3.79); Europe has no hour to read either in, its session ending before noon New York. On wheat the US data
at 08:30 New York come out at 07:30 Chicago, a quarter-hour before CBOT's pause, and the first hour that can start from
them is the day session's, wheat's own. Nine readings clear 1 and fail the two-day check: payrolls on USD/JPY, 1.28 (1.03–1.59) and
1.22 (0.99–1.51) without 2 Jun 2017 and 4 Oct 2024; US CPI on GBP/USD, EUR/JPY and Germany 40; the ECB on EUR/GBP, 1.74
(1.10–2.80) and 1.51 (0.97–2.49) without two days; the RBA and Australia's jobs on AUD/JPY; the SNB on EUR/CHF, 1.99
(1.06–3.48), 1.37 (0.85–2.21) without 16 Jun 2022 and 18 Sep 2014; advance GDP on EUR/CAD. One-off (the reviews, on the
rule before the two-day check, which can only lower it): ordinary days drawn as a kind's days are fired the rule on 15
of 14,800 sets for payrolls and the Fed (0.1%; at most 2%, on USD/CAD's payrolls hour), on 0–0.9% of sets for the other
kinds, and on 2.2% for the ECB matched to Thursdays (9.5% on EUR/USD, where 13:15 beats 15:00 by 1.08 on any Thursday;
the ECB's 2.20 clears that). Ten ordinary days of wheat drawn as the Grain Stocks report's, at noon New York, fired the
whole rule on 1 of the 1,565 sets read in 2,000 draws (0.06%; the interval cleared 1 on 3, the ratio's 95th percentile
1.31 against the report's 5.03), which is why ten days a chart are enough for that kind where the others need twenty.

- **New York's market holidays** (`Ranges.usHoliday`) with London open, 73 days since July 2013: the pairs cover ×0.47
  of an ordinary day's ground and the afternoon hour does not hold (their usual hours ×0.76, 0.60–0.94, of an ordinary
  day's average hour, against ×2.65). Too few days to read pair by pair, so the pairs are read together (`poolOf`):
  every start from 08:15 to 09:00 UK holds ×2.63–2.69 of such a day's own average hour (09:00 won 40% of the resamples),
  and the ground in 09:00–10:00 is 1.65 times (1.25–2.23) that in the pairs' usual hours on the same days. USD/CAD and
  EUR/CAD keep theirs (×1.40 and ×1.43). With London shut as well (12 days since May 2013) the pairs cover ×0.29 and are
  busiest 09:15–10:15 (×3.12 of such a day's average hour; 2.70, 1.11–4.76, over the usual hours). Gold is read on its
  own (its row's `hol`), not with the pairs: its hour holds ×0.21 (0.08–0.40) of an ordinary day's average hour on the
  73 days, nothing at all on the median one (New York is shut, and IG closes gold early), and ×0.50
  (0.00–1.50) on the 11 with London shut as well. CBOT is shut on all of them, and so is wheat.
- **Christmas Eve** (9 since 2013): ×0.50 of an ordinary day's ground; the usual hours hold ×0.84 (0.52–1.21) of an
  ordinary day's average hour, and no hour stands out (14:00 over the usual hours 1.85, 0.70–3.05). Gold's hour holds
  ×2.27 (0.33–4.77; the median day ×0.49) on 8 of them; IG closes gold at 18:45, and CBOT wheat at 12:05 Chicago (18:05
  UK), after wheat's hour. Wheat's history holds too few Christmas Eves to read.
- **The other thin days** (one-off, the pairs together, since 2013): on Easter Monday, 1 May, the UK bank holidays and
  26–31 December the usual hour stands within 8% of the best; on Good Friday the pairs cover ×0.15.
- **The weeks the clocks are out of step** (107 days since 2019): the US rows keep New York's clock and land at 13:30 UK.
  The pairs together give 13:30 ×2.39 and 15:00 ×2.34, level, and the page says so in those weeks. Gold and wheat keep
  New York's clock too and land at 13:30 UK, ×3.47 and ×4.33 on their 124 and 61 such days (14.1).

### 14.5 On the page

`#hours` on the board, between the dashboard and Market Close (`buildHours` / `updateHours`, strings in `MV.hours`, data
the `ACTIVE` literal, §1). Per instrument: the hour on the clock toggle; the session by the quarter-hour on one 24-hour
axis, the hour in bright blue, the next best in a darker one and the clock's line in amber; the multiple; the next best
hour with the years it was ahead, tagged `level` where the two are; and how often the hour was the busiest of its day.
The tooltip adds the median day, the 14:30–16:00 stretch where there is one, the earlier trends' part, the usual
high-to-low in points (on the ATR the range lines use), the trending share on each chart, and the days.

- The hour is tagged `now` while it runs (on the previewed time while previewing).
- **On a release day** the rows the release moves show such days' hour, its multiple and the rate once its first
  quarter-hour has passed (`×6.8 · ×3.2 from 01:15` on an RBNZ day, most of it in the first quarter-hour; `×8.2 · ×8.7
  from 13:30` on an ECB day, whose press conference follows half an hour on), the usual hour on the same days, how often
  it was the busiest of the day and such days' profile, tagged `Payrolls`, `Fed`, `US CPI`, `US retail`, `ECB`, `BoE`,
  `RBNZ`, `RBA`, `Canada jobs`, `Canada CPI`, `WASDE` or `Grain stocks` (on wheat `×4.8 · ×3.0 from 17:15` and
  `×11.6 · ×7.8 from 17:15`). Which releases are today
  (`hourKeys`): in the week the calendar feed covers, its titles (`HOUR_REL`); outside it, the dated lists
  (`ACTIVE.dates`), which give USDA's reports in every week (the feed lists currencies' releases, not USDA's). The date decides, never the Day
  profile. The hour is placed by the release's own clock (`ACTIVE.rel`, `relShift` through `Intl`; checked against the
  tool's conversion on every day of 2026–28): the RBNZ at 01:00, 02:00 or 03:00 UK, the US data at 12:30 and
  USDA's reports at 16:00 in the clock-gap weeks. Where two releases move a row on one day, the next still to come is shown, and once both have passed
  the larger; a release at the minute of payrolls or a Fed decision gives way to it, as in the study (on a payrolls
  Friday that is also Canada's jobs day, USD/CAD and EUR/CAD show `Payrolls` all day).
- `closure()` knows the full-day closures of London, Frankfurt, Paris and New York by rule, the two days the pairs stop
  (Christmas Day, New Year's Day), and gold's and wheat's: New York's Christmas and New Year (a Saturday Christmas shuts
  the Friday before, a Sunday one the Monday after; a Sunday New Year the Monday) and Good Friday, and for wheat, which
  is CBOT's, New York's holidays too. Such a row is dimmed and tagged `closed`. One-off closures are not foreseen. With
  New York closed the pairs' hour is dimmed and tagged `not today`, but for USD/CAD and EUR/CAD on New York's holidays
  with London open (`ACTIVE.hol.keep`); with London shut as well, and on Good Friday, every pair is dimmed. A note gives the reading of all pairs together. Gold trades New York's holidays and closes early:
  its hour is dimmed and tagged `not today` as well, and the tooltip and the note give its own reading (its row's `hol`,
  or `hol.uk` with London shut too); on Christmas Eve it is tagged `Christmas Eve`, with its row's `eve`, but on a
  Friday one, when a Saturday Christmas shuts New York, gold and wheat are `closed` and the note says so. `halfDay()`
  knows the early closes: London at 12:30 UK on the last weekday on or before 24 December and on the last on or before
  31 December, Paris at 13:05 UK on 24 and 31 December, Frankfurt at 13:00 UK on its last session of the year (the last
  weekday on or before 30 December), New York at 13:00 its time on Christmas Eve (a Friday one is shut), the day after
  Thanksgiving and 3 July, and Chicago at 12:05 its time on Christmas Eve and the day after Thanksgiving; where a row's
  market shuts before its next best hour ends, the tooltip says so.
- A note above the grid explains the clock-gap weeks (adding that gold and wheat keep New York's clock), the holidays,
  Christmas Eve, the early closes and Good Friday while they last.
- Gold's and wheat's strips draw the quarter-hours their markets pause in empty (gold's daily break, 17:00–18:00 New
  York; CBOT's, 13:45–14:30 Chicago), with a tooltip that says so; their group headings give the hours, wheat's IG's
  two sessions on the clock toggle.
- The header's **Most active hour** row (`#hourlist`, `hoursHead`) lists what is in its hour now and what comes next
  today, soonest first, with the release in brackets on its day; the three indices of a group, or more than four pairs,
  with the same hour are one name (its tooltip lists them).

### 14.6 Data and refresh

`data/hour_table.json` holds everything per row: the hour, the runner-up and both intervals of its lead, the rivals
tried, every start's index (`win`), the profile (`prof`), each chart's own figures (`ch`), the years, the weekdays,
every kind read on it (`ev`, with the two-day check, the reading since 2019, and in `nb` the days behind `busier`, the
share on which the release's hour beat the usual one), the clock-gap weeks, the holidays and the check against IG's
bars; and per kind its clock, era and days (`kinds`). The page reads `ACTIVE`, a slimmer copy: only the kinds that move
a row, with their clocks and days to come (`rel`, `dates`).

```bash
for s in <the 14 pairs, the five index CFDs and xauusd>; do node tools/fetch_histdata.js $s 2019 2026 12 data; done   # to the current month (and the last December, in January); §1b's traps apply
node tools/fetch_duka_m1.js USA30IDXUSD 2020-03-01 <tomorrow> data/usa30_m1.json      # Wall Street: adds what the file lacks, rewrites nothing
node tools/fetch_duka_m1.js DEUIDXEUR 2020-05-20 2023-12-11 data/deu40_m1.json        # once: Germany 40 where histdata's GRXEUR is another index
for p in EURUSD GBPUSD AUDUSD USDCAD USDJPY USDCHF NZDUSD EURGBP EURAUD EURJPY EURCAD EURCHF EURNZD AUDJPY; do
  node tools/fetch_duka_m1.js $p 2023-02-01 2023-08-12 data/${p,,}_duka_m1.json; done   # once: the hours histdata's 2023 files lack
for x in GBRIDXGBP:ukxgbp FRAIDXEUR:frxeur USATECHIDXUSD:nsxusd USA500IDXUSD:spxusd XAUUSD:xauusd; do
  node tools/fetch_duka_m1.js ${x%%:*} 2023-02-01 2023-08-12 data/${x##*:}_duka_m1.json; done   # once: the same hours on the indices and gold
for p in XAUUSD EURUSD GBPUSD AUDUSD USDCAD USDJPY USDCHF NZDUSD EURGBP EURAUD EURJPY EURCAD EURCHF EURNZD AUDJPY; do
  for d in 2019-03-31 2020-03-29 2021-03-28 2022-03-27 2024-03-31 2025-03-30 2026-03-29; do   # each year, add its UK spring clock-change Sunday
    node tools/fetch_duka_m1.js $p $d $(date -d "$d + 1 day" +%F) data/${p,,}_duka_m1.json; done; done   # the hour after the reopen, which histdata lacks
node tools/fetch_duka_m1.js WHEAT.CMD/USX 2018-11-01 2024-07-06 data/wheat_m1.json    # once: Chicago Wheat, CBOT's future; Dukascopy's series ends on 5 Jul 2024
node tools/fetch_tv.js --res 1,5,15,60,D --board ig     # IG's bars last, merged into data/tv (wheat's daily candles carry its ATR)
node tools/active_hour.js                               # two to three minutes; data/hour_table.json and the ACTIVE literal in index.html
node tools/active_hour.js print                         # the figures this section cites
```

`--dry` prints without writing, `--out <dir>` writes the table there and leaves the page alone, `--sym "EUR/USD,FTSE
100"` runs some rows (with one of the two). It reads the range study's zips and files (§13.8), `data/us_events.json` and
`data/release_days.json`; it stops where an instrument's history is missing, and names a fill file that is missing and
reads the history without it (Chicago Wheat has no history but `data/wheat_m1.json`, and stops without it). It names a
chart that lacks a run of recent days the other charts read (this build: the 2-minute chart, 16 Nov – 3 Dec 2026, on
every row but Wall Street and Chicago Wheat). The sample starts in 2019 and grows; it does not follow the board's 26
weeks; Chicago Wheat's ends in July 2024, where Dukascopy's series does, until another source of CBOT's minutes is found.

**The release lists need upkeep.** Outside the calendar feed's week the page knows a release only from its dates to
come. On 16 Dec 2026 they run to December 2027 (the Fed's to its last decision of 2027, 17 November; the WASDE's to
10 December; the Grain Stocks report's to 30 September; the RBNZ's to February 2028, the ECB's and the RBA's to
December 2028), but Canada's jobs only to June 2027 and its CPI to March 2027, as far as Statistics Canada had
published. The lists of the ten kinds that moved a row
on 15 Dec 2026 were checked against the official calendars that day, every date to come and the past ones of all but
payrolls and the Fed (from 2019 on the ECB, the Bank of England and the RBNZ, from 2013–14 on the rest): none was
wrong. The WASDE's, every report from 11 Jan 2013 and the 2027 dates, were checked on 16 Dec 2026 against USDA's
archive, the reports' own pages and OCE's release data, twice: none was wrong. The Grain Stocks report's, the 42 from
28 Mar 2013 and the three of 2027, were checked the same day against ESMIS, each report's own text, NASS's calendars
and its briefings, twice: none was moved, every one came at noon, and NASS's corrections log records no late release.
USDA is reviewing the noon release time and whether to move the March, June and September Grain Stocks reports to the
WASDE's day of the following month (Federal Register 2026-25483, 15 Dec 2026, comments to 14 Jan 2027; NASS's 2027
calendar still has them at the end of the month, at noon).
If the time moves, give the list's items from that day the new time (the tool reads a kind from the first day at its
latest time); if the reports move onto the WASDE's day, list them no more, as January's are not: two releases at one
minute cannot be told apart, and the WASDE's days carry them. Add each year's dates as the banks and offices publish
them (times and sources in the file's `notes`, the Fed's and the payrolls' in `data/us_events.json`); a list's dates
count as history once they have passed, and the tool refuses one whose UK day is
not its own.
