"""Dukascopy daily 1-minute .bi5 files (tools/fetch_dukascopy.js or .py) -> the minutes that traded,
as [utc_minute, o, h, l, c] rows in one JSON file, for tools/range_study.js (CLAUDE.md section 13).

    py -I tools/duka2m1.py USA30IDXUSD data data/usa30_m1.json 1000

Nothing is filled: the range study measures the bars that exist. The record layout and the
placeholder rule are tools/duka2bars.py's (24 bytes big-endian: seconds from 00:00 UTC, open,
close, low, high, volume; a flat record at zero volume is a closed market, not a bar).
"""
import sys, glob, os, lzma, struct, json
from datetime import datetime, timezone, date

sym, d, out = sys.argv[1], sys.argv[2], sys.argv[3]
scale = float(sys.argv[4]) if len(sys.argv) > 4 else 1000.0
rows, placeholders, days, broken = {}, 0, 0, []
for p in sorted(glob.glob(os.path.join(d, f'duka_{sym}_*.bi5'))):
    if os.path.getsize(p) == 0:
        continue
    day = date.fromisoformat(os.path.basename(p)[len(sym) + 6:-4])
    base = int(datetime(day.year, day.month, day.day, tzinfo=timezone.utc).timestamp()) // 60
    try:
        raw = lzma.decompress(open(p, 'rb').read())
    except Exception as e:                       # a truncated download: name it and carry on
        broken.append(os.path.basename(p)); continue
    n = 0
    for i in range(len(raw) // 24):
        t, o, c, l, h, v = struct.unpack('>5if', raw[i * 24:(i + 1) * 24])
        if o <= 0:
            continue
        if v == 0 and o == h == l == c:
            placeholders += 1; continue
        rows[base + t // 60] = [base + t // 60, o / scale, h / scale, l / scale, c / scale]; n += 1
    if n:
        days += 1
print(sym, 'm1 rows', len(rows), 'on', days, 'days; placeholders dropped', placeholders, '; unreadable files', broken)
json.dump([rows[k] for k in sorted(rows)], open(out, 'w'), separators=(',', ':'))
