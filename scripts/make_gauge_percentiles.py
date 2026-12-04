#!/usr/bin/env python3
"""
Build src/features/otw/gaugePercentiles.ts from the USGS statistics service.

    python scripts/make_gauge_percentiles.py fetch   # ~10 min, 41 requests
    python scripts/make_gauge_percentiles.py build   # instant, from the cache

WHY THIS FILE EXISTS: THE WORD GEORGIA GETS AND NOBODY ELSE DOES

gauges.ts refuses to invent a wadeable threshold, for reasons set out in its
own header, and the consequence is that one gauge in the country can say "The
Hooch is fishable." while the other four hundred can only say "The
Yellowstone is running 2,410 cfs." -- true, and nearly useless to somebody
who does not already know what 2,410 means on that river.

USGS publishes the missing comparison itself. For every gauge and every
calendar day it holds the distribution of every daily mean flow ever recorded
on that day, so the app can say whether a river is high or low FOR THE DATE
without anybody setting a threshold.

    below p25    lower than it ran on three days in four, for this date
    p25 to p75   the middle half of the record
    p75 to p95   higher than it ran on three days in four
    above p95    higher than it ran on nineteen days in twenty

THE DRAFT THAT WAS WRONG, recorded because it was tempting: fetch the median
alone and compare today's flow to it as a ratio, with bands at 0.5, 0.8, 1.25
and 2.5. Those four numbers would have been exactly the invented thresholds
this whole feature exists to avoid -- on a spring-fed river 0.8x median is a
drought and on a flashy one it is Tuesday.

p90 IS NOT USED, AND NOT BY CHOICE. The service accepts statTypeCd=p90 and
returns that column empty on every gauge probed, while p05 through p80 and
p95 all carry numbers. So the top boundary is the 95th rather than the 90th,
which is the better line anyway: above p95 is the top one day in twenty,
which is blown-out water, where above p90 would have been one day in ten.

WHY 24 DATES AND NOT 366

366 days x 4 percentiles x 408 gauges is six hundred thousand numbers to ship
in a phone app, for a comparison whose output is one of four words. So two
dates a month -- the 5th and the 20th -- and the app uses whichever is nearer
on the calendar. Every stored number is then a real published percentile for
a real date, the rule for choosing between them is a sentence long, and the
worst case is a comparison seven days out of season. That last part is why it
is not one figure a month: a Rocky Mountain river can triple between the 1st
and the 30th of May.

The cache under scripts/.usgs-cache/ is gitignored and re-runnable: `fetch`
skips a batch whose file exists, so a network failure costs ten gauges and
not the run.
"""
import io
import json
import os
import re
import sys
import time
import urllib.request

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(REPO, 'src', 'features', 'otw', 'gaugePercentiles.ts')
RAW = os.path.join(REPO, 'scripts', '.usgs-cache', 'percentiles')
CATALOGUE = (
    os.path.join(REPO, 'src', 'features', 'otw', 'gauges.ts'),
    os.path.join(REPO, 'src', 'features', 'otw', 'gaugesNational.ts'),
)


def catalogue_sites():
    """
    Every site number in the catalogue, read from the catalogue.

    Not a list kept beside this script: the two would drift, and the symptom
    would be a gauge with no seasonal comparison for no visible reason.
    """
    sites = []
    for path in CATALOGUE:
        text = io.open(path, encoding='utf-8').read()
        sites += re.findall(r"^    siteNo: '(\d+)',", text, re.M)
    return sorted(set(sites))


# ---------------------------------------------------------------------------
# Fetch: ten gauges a request, the service's own limit, cached on disk.
# ---------------------------------------------------------------------------
UA = 'OpenSeason-gauge-catalogue/1.0'
BATCH = 10  # the service's own limit: max=[10]

URL = ('https://waterservices.usgs.gov/nwis/stat/?format=rdb&sites={sites}'
       '&statReportType=daily&statTypeCd=p25,p50,p75,p95&parameterCd=00060')

# The 24 sampled dates, in calendar order.
SAMPLES = [(m, d) for m in range(1, 13) for d in (5, 20)]
REQUIRED_PCTS = ('p25_va', 'p50_va', 'p75_va')


def get(url, tries=3):
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=240) as r:
                return r.read().decode('utf-8', 'replace')
        except Exception as exc:  # noqa: BLE001 -- reported, not swallowed
            last = exc
            time.sleep(4 * (attempt + 1))
    raise RuntimeError('%s failed: %s' % (url, last))


def parse(rdb):
    """
    -> {siteNo: {ts_id: {(month, day): ([p25, p50, p75, p95_or_None], years, end_yr)}}}

    p95 IS OPTIONAL, AND THAT COST 51 GAUGES ONCE.

    USGS does not publish a 95th percentile for a date with fewer than twenty
    years behind it -- the 95th of nineteen numbers is not a number anybody
    can point at. 51 of the 408 catalogue gauges have 10 to 18 years and get
    p25, p50 and p75 with the p95 column blank.

    This function used to read all four with a single
    `[float(row[p]) for p in PCTS]` inside a try/except that skipped the row.
    An empty cell therefore skipped EVERY row of those gauges, so they
    vanished from the cache entirely and the build reported them, truthfully
    as far as it knew, as "no daily statistics published". They publish three
    perfectly good percentiles. One exception, 12% of the catalogue silently
    without a verdict, and nothing anywhere said so.

    So: the three required columns are required, and p95 is kept as None when
    blank. A gauge without p95 gets three bands instead of four -- see bandFor
    in percentiles.ts. "Running high for the date" still means exactly what it
    says on such a gauge; only the "well above normal" refinement is lost.
    """
    lines = [l for l in io.StringIO(rdb) if not l.startswith('#')]
    if len(lines) < 3:
        return {}
    hdr = lines[0].rstrip('\n').split('\t')
    out = {}
    for line in lines[2:]:
        parts = line.rstrip('\n').split('\t')
        if len(parts) > len(hdr):
            continue
        # RDB drops a trailing empty field rather than padding it, and the
        # last percentile column IS empty on some dates. Padding instead of
        # rejecting: one missing date must not cost the whole gauge, which is
        # what the strict length check did -- it silently produced a file with
        # zero usable rows in it, and the only reason that was caught is that
        # the count printed as "0 of 408".
        if len(parts) < len(hdr):
            parts = parts + [''] * (len(hdr) - len(parts))
        row = dict(zip(hdr, parts))
        try:
            month = int(row['month_nu'])
            day = int(row['day_nu'])
            years = int(row['count_nu'])
            end_yr = int(row['end_yr'])
            vals = [float(row[p]) for p in REQUIRED_PCTS]
        except (KeyError, ValueError):
            continue
        top = row.get('p95_va', '').strip()
        try:
            vals.append(float(top) if top else None)
        except ValueError:
            vals.append(None)
        site = row.get('site_no')
        ts = row.get('ts_id') or '0'
        if not site:
            continue
        out.setdefault(site, {}).setdefault(ts, {})[(month, day)] = (vals, years, end_yr)
    return out


def best_series(by_ts):
    """
    One site can carry several time series -- a seventy-year record and a
    three-year one both appear. Coverage of the sampled dates is compared
    before length of record: a series missing dates is worse than a short one,
    because a missing date means no verdict on that date at all.
    """
    best, best_score = None, (-1, -1)
    for ts, days in by_ts.items():
        have = sum(1 for key in SAMPLES if key in days)
        years = min((y for _, y, _ in days.values()), default=0)
        score = (have, years)
        if have > 0 and score > best_score:
            best, best_score = (ts, days), score
    return best


def fetch_all():
    sites = catalogue_sites()
    for i in range(0, len(sites), BATCH):
        batch = sites[i:i + BATCH]
        path = os.path.join(RAW, '%s.json' % batch[0])
        if os.path.exists(path):
            print('skip %s' % batch[0], flush=True)
            continue
        try:
            raw = get(URL.format(sites=','.join(batch)))
        except Exception as exc:  # noqa: BLE001
            print('FAIL %s: %s' % (batch[0], exc), flush=True)
            continue
        picked = {}
        for site, by_ts in parse(raw).items():
            chosen = best_series(by_ts)
            if not chosen:
                continue
            ts, days = chosen
            rows, years, ends = [], [], []
            for key in SAMPLES:
                hit = days.get(key)
                rows.append(None if hit is None else hit[0])
                if hit is not None:
                    years.append(hit[1])
                    ends.append(hit[2])
            picked[site] = {
                'ts_id': ts,
                'pct': rows,
                'years': min(years) if years else 0,
                # The last year the chosen series covers. Recorded because a
                # gauge can be live on the instantaneous service while the
                # statistics USGS publishes for it stop decades ago, and a
                # verdict measured against a record that ended in 1996 is a
                # weaker claim than one measured against last season.
                'end_yr': max(ends) if ends else 0,
            }
        with io.open(path, 'w', encoding='utf-8') as fh:
            json.dump({'sites': picked, 'fetched': time.strftime('%Y-%m-%d')}, fh, indent=1)
        missing = [s for s in batch if s not in picked]
        print('%s..: %d of %d have percentiles%s'
              % (batch[0], len(picked), len(batch),
                 (' (no record: %s)' % ','.join(missing)) if missing else ''), flush=True)


# ---------------------------------------------------------------------------
# Build: the cache in, one TypeScript file out.
# ---------------------------------------------------------------------------

MIN_YEARS = 10
SAMPLE_COUNT = 24
# A SERIES THAT STOPPED LAST CENTURY IS NOT A RECORD OF THIS RIVER.
#
# A gauge can be live on the instantaneous service while the daily statistics
# USGS publishes for it end decades ago -- usually a gap in the discharge
# record. Seven of the 370 are like that, one of them ending in 1995. The
# flows it recorded were real, but a dam, a diversion or a relocation since
# would make today's reading incomparable to them, and the app cannot tell.
#
# Measured against the fetch year, not a hardcoded one, so the rule does not
# quietly stop meaning ten years. Ten because a percentile over a decade-long
# record is not meaningfully different from the same record a decade on, and
# because the alternative for these seven is the bare flow -- exactly what
# they said before this feature, which is no loss at all.
STALE_YEARS = 10


def num(v):
    """Short, lossless-enough: 745, 0.52, 12.3. Never scientific notation."""
    if v is None:
        return ''
    if abs(v - round(v)) < 1e-9:
        return str(int(round(v)))
    out = ('%.2f' % v).rstrip('0').rstrip('.')
    return out or '0'


HEADER = '''/**
 * What every gauge normally does, by date. GENERATED -- do not hand-edit.
 *
 * Source: the USGS daily-statistics service, read back on __FETCHED__. For
 * each gauge and each of 24 sampled dates (the 5th and the 20th of each
 * month), the 25th, 50th, 75th and (where published) 95th percentiles of
 * every daily mean flow ever recorded on that date, in cubic feet per second.
 *
 * Those four numbers are what lets On the Water say "running high for the
 * date" in forty-nine states without anybody inventing a threshold. See
 * percentiles.ts for the bands and for the draft of this that was wrong.
 *
 * ---------------------------------------------------------------------------
 * ONE STRING PER GAUGE, NOT NINETY-SIX NUMBERS
 *
 *     "95|745,900,1100,1400;684,820,1010,1290;..."
 *      ^   ^
 *      |   24 groups, semicolon-separated, in calendar order from January 5.
 *      |   Each group is p25,p50,p75,p95. An EMPTY group means USGS published
 *      |   nothing for that date, and the app says nothing for it either. An
 *      |   empty FOURTH FIELD -- "745,900,1100," -- means no 95th percentile
 *      |   is published for this gauge, which USGS withholds under twenty
 *      |   years of record. Those gauges get three bands; see bandFor.
 *      years of record behind the thinnest sampled date.
 *
 * Strings because this file would otherwise be forty thousand number tokens
 * for the engine to parse at startup, all but four of which go unread in a
 * session. parseRow does one gauge at a time, on demand, and memoises.
 *
 * ---------------------------------------------------------------------------
 * WHAT IS NOT IN HERE
 *
 * Gauges with fewer than __MIN_YEARS__ years of record are omitted: a median
 * over three years is not a median, and a confident sentence built on one is
 * the worst thing this feature could ship. __OMITTED__ of the catalogue's
 * __TOTAL__ gauges are absent for that reason or because USGS publishes no
 * daily statistics for them at all. For those, the headline reports the bare
 * flow exactly as it did before this file existed.
 *
 * TIDAL GAUGES are omitted too. St. Johns River at Jacksonville publishes a
 * negative 25th percentile on most dates, because the daily mean discharge
 * really does run upstream when the tide is bigger than the river. Nothing is
 * wrong with that record; it is a gauge this comparison cannot speak about,
 * since an instantaneous reading taken mid-ebb would band "very high" on a
 * flat calm day.
 *
 * SO ARE STALE SERIES. A gauge can be live on the instantaneous service while
 * the statistics published for it end decades ago -- one of the catalogue's
 * ends in 1995. The flows were real, but a dam or a diversion since would
 * make today's reading incomparable and the app cannot tell, so a series more
 * than ten years behind the fetch date is dropped. Regenerating re-applies
 * that rule against the new date; the fetch date above is what it was last
 * measured from.
 *
 * percentilesFromRow ALSO guards years, a dry record, a reversing one and an
 * out-of-order row, even though the generator filters all but the last.
 * Defence in depth: the file is regenerated by a script that could change,
 * and a wrong band is worse than no band.
 *
 * Regenerate with scripts/make_gauge_percentiles.py.
 */

/** The date every row below was read back from USGS. */
export const GAUGE_PERCENTILES_FETCHED = '__FETCHED__';

export const GAUGE_PERCENTILES: Record<string, string> = {
'''


def build():
    if not os.path.isdir(RAW):
        print('no medians_raw/')
        sys.exit(1)
    files = sorted(f for f in os.listdir(RAW) if f.endswith('.json'))
    if not files:
        print('no batches in medians_raw/')
        sys.exit(1)

    sites_wanted = catalogue_sites()
    rows, fetched, thin, nodata, tidal = {}, None, [], [], []
    three_band, ends, stale = [], {}, []
    seen = set()
    for f in files:
        data = json.load(io.open(os.path.join(RAW, f), encoding='utf-8'))
        fetched = fetched or data.get('fetched')
        fetch_year = int((data.get('fetched') or '0')[:4])
        for site, rec in data['sites'].items():
            seen.add(site)
            years = int(rec.get('years') or 0)
            if years < MIN_YEARS:
                thin.append(site)
                continue
            groups = rec['pct']
            if len(groups) != SAMPLE_COUNT:
                print('FAIL %s: %d groups' % (site, len(groups)))
                sys.exit(1)
            if all(g is None for g in groups):
                nodata.append(site)
                continue
            # A TIDAL GAUGE HAS NO "NORMAL" TO BE HIGH OR LOW AGAINST.
            #
            # St. Johns River at Jacksonville (02246500) publishes a negative
            # 25th percentile on 17 of the 24 dates: the daily MEAN discharge
            # really does run upstream there, because the tide is bigger than
            # the river. The row is not corrupt and the percentiles are in
            # order -- it is a correct record of a gauge this comparison
            # cannot speak about. An instantaneous reading taken mid-ebb would
            # band "very high" on a flat calm day.
            #
            # So the whole gauge goes, not the negative dates: its positive
            # dates are driven by the same tide and are no more comparable.
            # Found by the audit test asserting no negative percentile, not by
            # reading the file -- it is one gauge in 338.
            if any(g is not None and min(v for v in g if v is not None) < 0 for g in groups):
                tidal.append(site)
                continue
            end_yr = int(rec.get('end_yr') or 0)
            if end_yr and fetch_year and end_yr < fetch_year - STALE_YEARS:
                stale.append((site, end_yr))
                continue
            ends.setdefault(end_yr, []).append(site)
            encoded = ';'.join('' if g is None else ','.join(num(v) for v in g) for g in groups)
            rows[site] = '%d|%s' % (years, encoded)
            if all(g is None or g[3] is None for g in groups):
                three_band.append(site)

    missing = [s for s in sites_wanted if s not in seen]
    omitted = len(sites_wanted) - len(rows)

    body = (
        HEADER.replace('__FETCHED__', fetched or 'unknown')
        .replace('__MIN_YEARS__', str(MIN_YEARS))
        .replace('__OMITTED__', str(omitted))
        .replace('__TOTAL__', str(len(sites_wanted)))
    )
    for site in sorted(rows):
        body += "  '%s':\n    '%s',\n" % (site, rows[site])
    body += '};\n'
    io.open(OUT, 'w', encoding='utf-8').write(body)

    print('%d of %d gauges have a usable record -> gaugePercentiles.ts'
          % (len(rows), len(sites_wanted)))
    print('  no daily statistics published: %d' % len(missing))
    print('  record shorter than %d years:  %d' % (MIN_YEARS, len(thin)))
    print('  published nothing on any sampled date: %d' % len(nodata))
    print('  tidal, flow reverses: %d %s' % (len(tidal), tidal))
    print('  three bands, no p95 published: %d' % len(three_band))
    print('  series stale by more than %d years: %d %s'
          % (STALE_YEARS, len(stale), sorted(stale, key=lambda t: t[1])))
    print('  oldest series kept: %d' % (min(ends) if ends else 0))
    print('  file size: %.0f KB' % (len(body) / 1024.0))


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'fetch':
        os.makedirs(RAW, exist_ok=True)
        fetch_all()
    elif cmd == 'build':
        build()
    else:
        print(__doc__)
        sys.exit(2)


if __name__ == '__main__':
    main()
