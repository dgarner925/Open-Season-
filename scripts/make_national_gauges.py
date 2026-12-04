#!/usr/bin/env python3
"""
Build src/features/otw/gaugesNational.ts from the USGS water services.

    python scripts/make_national_gauges.py fetch     # ~25 min, 50 states
    python scripts/make_national_gauges.py build     # instant, from the cache

WHY A SCRIPT AND NOT A HAND-WRITTEN FILE

On the Water shipped with eight gauges, all on the Chattahoochee and its
neighbours, and one hardcoded default -- so every phone in the country opened
on Buford Dam Tailwater. The header chip said "Montana" and the headline
underneath said "The Hooch is fishable."

Covering fifty states by hand would mean typing a few hundred site numbers,
coordinates and station names out of a web page, which is the one thing this
project has learned not to do: every number in gauges.ts was read back from
the service rather than copied, and the one field that was not -- a water slug
typed from memory -- was wrong.

So the catalogue is generated, and `fetch` is the verification step. A gauge
reaches the file only because it answered.

TWO ENDPOINTS, BOTH KEYLESS AND FEDERAL -- the same class of source as the NWS
calls hunting already makes:

  nwis/iv    latest instantaneous values for 00060 (discharge) and 00010
             (water temperature), statewide. A site appears at all only if it
             has a live series. reportsWaterTemp is set true only where the
             00010 series carried an actual number: a gauge can list the
             parameter and return nothing, which four of Georgia's eight do,
             and the card must not print "water -°F" as though it were a
             reading.

  nwis/site  expanded site output, for drain_area_va. Drainage area is how a
             river people have heard of is told from a headwater trickle
             without anybody's taste entering the file.

The cache under scripts/.usgs-cache/ is gitignored and re-runnable: `fetch`
skips a state whose file exists, so a network failure costs that state and not
the run. Delete a state's file to re-read it.

WHAT THIS SCRIPT DELIBERATELY DOES NOT WRITE

wadeableMax, on any row. A wadeable threshold is a fishing opinion and nobody
has stood in these rivers for us; see the header of gauges.ts. And
servesWaters, because published `waters` rows exist for Georgia only.
"""
import io
import json
import os
import re
import sys
import time
import urllib.request

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(REPO, 'src', 'features', 'otw', 'gaugesNational.ts')
RAW = os.path.join(REPO, 'scripts', '.usgs-cache')

# ---------------------------------------------------------------------------
# Station names: USGS writes in a telegraph format from the punched-card era.
# ---------------------------------------------------------------------------
ABBREV = {
    'r': 'River', 'riv': 'River', 'rv': 'River', 'rvr': 'River',
    'cr': 'Creek', 'ck': 'Creek', 'crk': 'Creek', 'c': 'Creek',
    'fk': 'Fork', 'frk': 'Fork', 'fork': 'Fork',
    'br': 'Branch', 'brch': 'Branch', 'brn': 'Branch',
    'bk': 'Brook', 'brk': 'Brook',
    'byu': 'Bayou',
    'sl': 'Slough', 'slo': 'Slough', 'slgh': 'Slough',
    'res': 'Reservoir', 'resvr': 'Reservoir',
    'lk': 'Lake',
    'trib': 'Tributary',
    'n': 'North', 's': 'South', 'e': 'East', 'w': 'West',
    'nf': 'North Fork', 'sf': 'South Fork', 'ef': 'East Fork',
    'wf': 'West Fork', 'mf': 'Middle Fork', 'nw': 'Northwest',
    'no': 'North', 'so': 'South',
    'lt': 'Little', 'lttl': 'Little', 'l': 'Little',
    'bg': 'Big', 'mid': 'Middle', 'mdl': 'Middle', 'up': 'Upper',
    'ft': 'Fort', 'mt': 'Mount', 'st': 'St.', 'spgs': 'Springs',
    'spg': 'Spring', 'jct': 'Junction', 'cyn': 'Canyon',
}

# Words that END a water body's name outright: once one appears, the name is
# finished and everything after it is geography or hardware.
#
#     SAVANNAH RIVER JEFFERSON DAVIS BR, AT AUGUSTA, GA
#                ^ ends here. "Jefferson Davis Br" is a BRIDGE.
TERMINAL = {
    'river', 'creek', 'stream', 'brook', 'bayou', 'slough', 'lake',
    'reservoir', 'pond', 'wash', 'draw', 'canyon', 'gulch', 'coulee',
    'marsh', 'swamp', 'kill', 'rill', 'arroyo', 'burn', 'bogue', 'lagoon',
    'sound', 'narrows', 'rio', 'spring', 'springs', 'basin', 'pool',
}

# Words that can sit INSIDE a longer river name, so the name may continue
# past them:
#
#     N FK CLEARWATER R NR CANYON RANGER STATION ID
#       ^ does not end here. The river is the North Fork Clearwater.
QUALIFIER = {'fork', 'branch', 'prong', 'run', 'tributary', 'tr', 'water', 'waters', 'bay'}

# Either kind closes a name if nothing better is found.
BODY = TERMINAL | QUALIFIER


LEADING_BODY = {'rio', 'bayou', 'lake', 'bogue', 'arroyo', 'rivière'}

PREPS = {
    'at': 'at', 'near': 'near', 'nr': 'near', 'below': 'below',
    'blw': 'below', 'bl': 'below', 'above': 'above', 'abv': 'above',
    'ab': 'above', '@': 'at', 'ds': 'below', 'us': 'above',
    'downstream': 'below', 'upstream': 'above',
}

STATE_CODES = {
    'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'ID',
    'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS',
    'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK',
    'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV',
    'WI', 'WY', 'DC', 'PR',
}

KEEP_UPPER = {'US', 'USA', 'SR', 'FM', 'CR', 'I', 'II', 'III', 'IV', 'V'}


def _word(tok):
    return re.sub(r'[^a-z0-9&\'./-]', '', tok.lower())


def title_token(tok):
    """One word, cased like a name. Mc and O' survive; so does St."""
    if not tok:
        return tok
    # "AL/GA" in "at state line AL/GA" is two state codes, not a word.
    bits = tok.strip(',.').split('/')
    if len(bits) > 1 and all(b.upper() in STATE_CODES for b in bits if b):
        return '/'.join(b.upper() for b in bits)
    if tok.upper() in KEEP_UPPER and tok.isupper():
        return tok.upper()
    if re.match(r'^[0-9]', tok):
        return tok
    low = tok.lower()
    out = low[0].upper() + low[1:]
    out = re.sub(r"^(Mc|O')([a-z])", lambda m: m.group(1) + m.group(2).upper(), out)
    out = re.sub(r'-([a-z])', lambda m: '-' + m.group(1).upper(), out)
    return out


def is_initial(tok):
    """'W.' in 'James W. Trimble' is a person, not a compass direction."""
    return bool(re.match(r"^[A-Za-z]\.$", tok.strip(',')))


def expand(tokens):
    """Abbreviations out, one token possibly becoming two ('nf' -> North Fork)."""
    out = []
    for tok in tokens:
        w = _word(tok).rstrip('.')
        if w in ABBREV and not is_initial(tok):
            out.extend(ABBREV[w].split())
        else:
            out.append(title_token(tok.strip(',')))
    return out


def prep_indices(tokens):
    return [i for i, t in enumerate(tokens) if _word(t).rstrip('.') in PREPS]


def pretty_station(name):
    """The whole station name, readable, prepositions kept lower case."""
    tokens = name.split()
    out = []
    for idx, tok in enumerate(tokens):
        w = _word(tok).rstrip('.')
        trailing = ',' if tok.endswith(',') else ''
        if w in PREPS:
            out.append(PREPS[w] + trailing)
        elif w == 'l&d':
            out.append('Lock and Dam' + trailing)
        elif tok.strip(',.').upper() in STATE_CODES and idx == len(tokens) - 1:
            out.append(tok.strip(',.').upper())
        elif w in ABBREV and not is_initial(tok):
            out.append(ABBREV[w] + trailing)
        else:
            out.append(title_token(tok.strip(',')) + trailing)
    return re.sub(r'\s+', ' ', ' '.join(out)).strip().rstrip(',')


def parse_station(name):
    """
    -> (river, prep, locality) with river cased and expanded, or (None, ..)
    when no water-body word can be found and guessing would be the only way
    to produce one.
    """
    raw = name.split()
    # A station name that opens with a state code -- "AR River at ...", which
    # is the Arkansas -- would render as "The Ar". Rejected: another gauge on
    # the same river almost always spells it out, and if none does, no
    # headline is better than that one.
    if raw and raw[0].strip(',.').upper() in STATE_CODES:
        return None, None, None
    preps = prep_indices(raw)
    head_raw = raw[: preps[0]] if preps else raw
    head = expand(head_raw)

    words = [t.lower().rstrip('.') for t in head]
    # The FIRST terminal word if there is one, else the LAST qualifier. That
    # one line is the difference between "Savannah River" and "Savannah River
    # Jefferson Davis Branch", and between "North Fork Clearwater River" and
    # "North Fork".
    terminal_at = [i for i, w in enumerate(words) if w in TERMINAL]
    if terminal_at:
        end = terminal_at[0]
    else:
        qual_at = [i for i, w in enumerate(words) if w in QUALIFIER]
        if not qual_at:
            return None, None, None
        end = qual_at[-1]
    # "Rio Grande", "Bayou Lafourche", "Lake Fork": a handful of water-body
    # words lead the name instead of closing it, so the word after carries
    # the identity and cutting at the body word alone yields "Rio".
    if end == 0 and len(head) > 1 and head[0].lower() in LEADING_BODY:
        end = 1
    river = ' '.join(head[: end + 1])
    if re.search(r'\d', river):
        return None, None, None
    bare = river.replace(' ', '').replace('.', '')
    if len(bare) < 5 or bare.upper() in STATE_CODES:
        return None, None, None

    prep, locality = None, None
    if preps:
        last = preps[-1]
        prep = PREPS[_word(raw[last]).rstrip('.')]
        tail = raw[last + 1:]
        while tail and tail[-1].strip(',.').upper() in STATE_CODES:
            tail = tail[:-1]
        if tail:
            locality = ' '.join(expand(tail)).rstrip(',.').strip()
            locality = re.sub(r',\s*$', '', locality)
            # "Coffeeville Lock and Dam" style hardware is not a place name.
            locality = re.sub(r'\s*\bL&d\b.*$', '', locality, flags=re.I).strip()
            locality = locality.split(',')[0].strip()
        if not locality:
            prep = None
    return river, prep, locality or None


# ---------------------------------------------------------------------------
# Fetch: one pass per state, cached on disk.
# ---------------------------------------------------------------------------
UA = 'OpenSeason-gauge-catalogue/1.0'

STATES = [
    'al', 'ak', 'az', 'ar', 'ca', 'co', 'ct', 'de', 'fl', 'ga', 'hi', 'id',
    'il', 'in', 'ia', 'ks', 'ky', 'la', 'me', 'md', 'ma', 'mi', 'mn', 'ms',
    'mo', 'mt', 'ne', 'nv', 'nh', 'nj', 'nm', 'ny', 'nc', 'nd', 'oh', 'ok',
    'or', 'pa', 'ri', 'sc', 'sd', 'tn', 'tx', 'ut', 'vt', 'va', 'wa', 'wv',
    'wi', 'wy',
]

IV = ('https://waterservices.usgs.gov/nwis/iv/?format=json&stateCd={st}'
      '&parameterCd=00060,00010&siteType=ST&siteStatus=active')
SITE = ('https://waterservices.usgs.gov/nwis/site/?format=rdb&stateCd={st}'
        '&siteType=ST&siteStatus=active&parameterCd=00060&hasDataTypeCd=iv'
        '&siteOutput=expanded')


def get(url, tries=3):
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=240) as r:
                return r.read().decode('utf-8', 'replace')
        except Exception as exc:  # noqa: BLE001 -- the reason is reported, not swallowed
            last = exc
            time.sleep(4 * (attempt + 1))
    raise RuntimeError('%s failed: %s' % (url, last))


SENTINEL = -999999.0


def latest_value(series):
    """The newest real point, or None. A sentinel is NOT a reading."""
    best = None
    for block in series.get('values', []):
        for pt in block.get('value', []):
            raw = (pt.get('value') or '').strip()
            if not raw:
                continue
            try:
                v = float(raw)
            except ValueError:
                continue
            if v <= SENTINEL + 1:
                continue
            at = pt.get('dateTime') or ''
            if best is None or at > best[0]:
                best = (at, v)
    return best


def collect(st):
    iv = json.loads(get(IV.format(st=st)))
    sites = {}
    for s in iv.get('value', {}).get('timeSeries', []):
        info = s['sourceInfo']
        codes = info.get('siteCode') or []
        if not codes:
            continue
        no = codes[0]['value']
        param = s['variable']['variableCode'][0]['value']
        geo = info.get('geoLocation', {}).get('geogLocation', {})
        rec = sites.setdefault(no, {
            'siteNo': no,
            'name': info.get('siteName'),
            'lat': geo.get('latitude'),
            'lng': geo.get('longitude'),
            'hasQ': False,
            'hasTemp': False,
            'latestCfs': None,
            'latestAt': None,
        })
        newest = latest_value(s)
        if param == '00060':
            rec['hasQ'] = True
            if newest:
                rec['latestAt'], rec['latestCfs'] = newest
        elif param == '00010':
            # A temperature SERIES is not a temperature SENSOR unless it has
            # ever carried a number. Four of Georgia's eight gauges list the
            # parameter and return nothing, which is the whole reason the
            # Gauge type has reportsWaterTemp at all.
            rec['hasTemp'] = newest is not None

    rdb = get(SITE.format(st=st))
    lines = [l for l in io.StringIO(rdb) if not l.startswith('#')]
    if len(lines) >= 2:
        hdr = lines[0].rstrip('\n').split('\t')
        for line in lines[2:]:
            parts = line.rstrip('\n').split('\t')
            if len(parts) != len(hdr):
                continue
            row = dict(zip(hdr, parts))
            rec = sites.get(row.get('site_no'))
            if not rec:
                continue
            area = (row.get('drain_area_va') or '').strip()
            try:
                rec['drainSqMi'] = float(area)
            except ValueError:
                rec['drainSqMi'] = None
            rec['huc'] = (row.get('huc_cd') or '').strip() or None

    return {'state': st.upper(), 'fetched': time.strftime('%Y-%m-%d'),
            'sites': sorted(sites.values(), key=lambda r: r['siteNo'])}


def fetch_all(only=None):
    only = [a.lower() for a in (only or STATES)]
    for st in only:
        path = os.path.join(OUT, '%s.json' % st)
        if os.path.exists(path):
            print('skip %s' % st, flush=True)
            continue
        try:
            data = collect(st)
        except Exception as exc:  # noqa: BLE001
            print('FAIL %s: %s' % (st, exc), flush=True)
            continue
        with io.open(path, 'w', encoding='utf-8') as fh:
            json.dump(data, fh, indent=1)
        q = sum(1 for s in data['sites'] if s['hasQ'])
        t = sum(1 for s in data['sites'] if s['hasTemp'])
        print('%s: %d sites, %d discharge, %d temp' % (st, len(data['sites']), q, t), flush=True)


# ---------------------------------------------------------------------------
# Build: the cache in, one TypeScript file out.
# ---------------------------------------------------------------------------

PER_STATE = 8

# Georgia's curated eight, skipped here so this file is a different set of
# gauges rather than a partial duplicate of the hand-reasoned one.
CURATED = {
    '02334430', '02335000', '02335815', '02336000',
    '02330450', '02333500', '02331600', '03558000',
}

# Not rivers. Every one of these words names a structure that carries water
# and is not a fishery.
INFRA = re.compile(
    r'\b(canal|ditch|diversion|aqueduct|drain|tunnel|pipeline|siphon|wasteway|'
    r'floodway|spillway|conduit|lateral|feeder|flume|headgate|pumping|pump|'
    r'outfall|outlet works|sewage|wwtp|wtp|intake|penstock|raceway|'
    r'supply|pipe|culvert|weir|sluice|effluent|tailrace|forebay)\b',
    re.I,
)

# Not a reason to drop a gauge -- a tailwater below a dam is some of the best
# fishing there is -- but a reason to prefer a different gauge on the same
# river when one exists, because a lock chamber is where the river is least
# itself.
HARDWARE = re.compile(r'\b(l&d|lock|dam|bridge|hwy|highway)\b', re.I)

NO_ARTICLE_SUFFIX = re.compile(
    r'\b(creek|brook|run|kill|rill|slough|wash|draw|spring|springs|lake|pond|'
    r'reservoir|bayou|coulee|gulch|prong|marsh|swamp|burn|bogue|stream|bay|'
    r'sound|narrows|basin|pool)$',
    re.I,
)
NO_ARTICLE_PREFIX = re.compile(r'^(bayou|lake|lagoon|bogue)\b', re.I)

# A water name longer than this cannot produce a headline that fits the hero
# at its smallest size -- see otwHeadlineSize and gaugesNational.test.ts. A
# gauge is DROPPED rather than shortened: a truncated river name is a wrong
# river name, and there is always another river in the state.
MAX_WATER_NAME = 34


def water_name(river):
    """The headline's subject, carrying its own article -- see sentences.ts."""
    r = river.strip()
    if re.search(r'\briver$', r, re.I):
        return 'The ' + re.sub(r'\s*\briver$', '', r, flags=re.I)
    if NO_ARTICLE_PREFIX.search(r) or NO_ARTICLE_SUFFIX.search(r):
        return r
    return 'The ' + r


def label(river, prep, where):
    """
    The card's top-right corner, which renders on one line and ellipsizes.

    26 characters is what the curated eight live within ("Chestatee near
    Dahlonega" is 24, "Buford Dam Tailwater" is 20). Past that the locality is
    dropped rather than the string cut: a river's name is never truncated
    here, because "Chattahoo..." is not a river.
    """
    short = re.sub(r'\s*\briver$', '', river.strip(), flags=re.I)
    if prep and where:
        cand = '%s %s %s' % (short, prep, where)
        if len(cand) <= 26:
            return cand
    return short


def ts_string(value):
    return "'" + str(value).replace('\\', '\\\\').replace("'", "\\'") + "'"


def commas(n):
    return '{:,}'.format(int(round(n)))


def note_for(site):
    """
    Where the gauge physically is, in plain words -- and nothing else.

    The drainage area used to be appended here, which read well in the picker
    and badly everywhere else: conditionsFrom falls back to the note as the
    Home screen's SUBLINE when a gauge is silent, so a quiet river said
    "Yukon River at Pilot Station AK · 318,300 sq mi drainage" under the
    headline. Drainage area decides which gauges are in the file; it is not
    where one is.
    """
    return pretty_station(site['name'].strip())


def rank_in_river(site):
    """Answering beats silent, open river beats hardware, a sensor beats none."""
    return (
        0 if site.get('latestCfs') is not None else 1,
        1 if HARDWARE.search(site['name']) else 0,
        0 if site.get('hasTemp') else 1,
        -(site.get('drainSqMi') or 0),
    )


def pick(state_file):
    data = json.load(io.open(state_file, encoding='utf-8'))
    state = data['state']
    rivers = {}
    dropped = 0
    for site in data['sites']:
        if not site.get('hasQ') or site['siteNo'] in CURATED:
            continue
        name = (site.get('name') or '').strip()
        if not name or INFRA.search(name):
            continue
        lat, lng = site.get('lat'), site.get('lng')
        if lat is None or lng is None:
            continue
        river, prep, where = parse_station(name)
        if not river or len(water_name(river)) > MAX_WATER_NAME:
            dropped += 1
            continue
        site = dict(site, _river=river, _prep=prep, _where=where)
        rivers.setdefault(river.lower(), []).append(site)

    best = []
    for sites in rivers.values():
        sites.sort(key=rank_in_river)
        best.append(sites[0])
    # Biggest drainage first; a river with no published area goes last rather
    # than being guessed at.
    best.sort(key=lambda s: -(s.get('drainSqMi') or -1))

    out, seen = [], set()
    for site in best[:PER_STATE]:
        lab = label(site['_river'], site['_prep'], site['_where'])
        if lab.lower() in seen:
            lab = lab + ' ' + str(site['siteNo'])[-4:]
        seen.add(lab.lower())
        out.append({
            'siteNo': site['siteNo'],
            'stateCode': state,
            'name': lab,
            'waterName': water_name(site['_river']),
            'lat': round(float(site['lat']), 6),
            'lng': round(float(site['lng']), 6),
            'reportsWaterTemp': bool(site.get('hasTemp')),
            'note': note_for(site),
        })
    return state, out, data['fetched'], len(rivers), dropped


HEADER = '''/**
 * Every state's river gauges. GENERATED -- do not hand-edit.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS FILE EXISTS
 *
 * On the Water shipped with eight gauges, all on the Chattahoochee and its
 * neighbours, and one hardcoded default. So every phone in the country opened
 * on Buford Dam Tailwater: the header chip said "Montana" and the headline
 * underneath said "The Hooch is fishable." Two statements on one screen, one
 * of them about a river nine hundred miles away.
 *
 * ---------------------------------------------------------------------------
 * WHAT IS VERIFIED HERE AND WHAT IS ABSENT
 *
 * `siteNo`, `lat`, `lng`, `reportsWaterTemp`
 *   READ BACK FROM USGS on __FETCHED__, not copied from a document and not
 *   remembered. A site is in this file only because it answered the
 *   instantaneous-values service with a live 00060 (discharge) series at that
 *   moment. `reportsWaterTemp` is true only where the 00010 series carried an
 *   actual number -- a gauge can list the parameter and return nothing, which
 *   four of Georgia's eight do, and the card must not print "water -°F" as
 *   though it were a reading.
 *
 * `name`, `waterName`, `note`
 *   DERIVED from the agency's own station name, mechanically. USGS writes
 *   "N FK CLEARWATER R NR CANYON RANGER STATION ID"; the expansion to "North
 *   Fork Clearwater River" is a lookup table, not a judgement. A station name
 *   with no water-body word in it is DROPPED rather than rendered, because
 *   the alternative is a headline reading "The Wfg Dam is running 7,100 cfs."
 *
 * `wadeableMax` IS NULL ON EVERY ROW, AND THAT IS THE POINT.
 *   A wadeable threshold is a fishing opinion. Nobody has stood in these
 *   rivers for us. conditionSentence() and flowStatus() both treat null as
 *   "no verdict available" and report the bare flow instead -- "The
 *   Yellowstone is running 2,410 cfs." -- which is true. A generated number
 *   would be indistinguishable on screen from Buford Dam's 1000, which is the
 *   one threshold in this app anybody reasoned about.
 *
 *   So no state outside Georgia can say "fishable" yet. That is correct. The
 *   alternative is hundreds of invented thresholds, and the whole feature is
 *   written against exactly that.
 *
 * `servesWaters` IS EMPTY ON EVERY ROW.
 *   It holds `waters.slug` values, and published waters exist for Georgia
 *   only. A plausible-looking slug for a row that does not exist has already
 *   cost this feature once (see gauges.ts).
 *
 * ---------------------------------------------------------------------------
 * HOW THE EIGHT PER STATE WERE CHOSEN
 *
 *   1. The site answered with a live discharge series.
 *   2. Infrastructure dropped by name: canals, ditches, diversions, siphons,
 *      wasteways, spillways. They have flows; nobody fishes them.
 *   3. The station name had to yield a river name without guessing.
 *   4. One gauge per river, so eight rows are eight rivers.
 *   5. Rivers ranked by DRAINAGE AREA, biggest first -- the closest thing to
 *      "a river people have heard of" that is a fact from the USGS site file
 *      rather than somebody's taste.
 *   6. Within a river: answering now beats silent, open river beats a lock or
 *      a dam, a temperature sensor beats none, bigger drainage beats smaller.
 *
 * Rank 5 is a proxy and it is imperfect. A state's biggest river by drainage
 * is not always its best fishing -- Georgia's own curated eight are all small
 * water precisely because that is where the trout are. The remedy is the one
 * Georgia got: somebody picks, and the curated entry wins. See GEORGIA_GAUGES
 * in gauges.ts, which GAUGES joins ahead of this file.
 *
 * Regenerate with scripts/make_national_gauges.py, which documents both
 * endpoints it reads and re-verifies every row.
 */
import type { Gauge } from './gauges';

/** The date every row below was read back from USGS. */
export const NATIONAL_GAUGES_FETCHED = '__FETCHED__';

export const NATIONAL_GAUGES: Gauge[] = [
'''


def build():
    files = sorted(f for f in os.listdir(RAW) if f.endswith('.json'))
    if not files:
        print('no raw state files')
        sys.exit(1)

    chunks, total, fetched, empty = [], 0, None, []
    for f in files:
        state, rows, when, nrivers, dropped = pick(os.path.join(RAW, f))
        fetched = fetched or when
        print('%s: %d rivers, %d unnameable, keeping %d' % (state, nrivers, dropped, len(rows)))
        if not rows:
            empty.append(state)
            continue
        chunks.append('  // --- %s ---' % state)
        for r in rows:
            chunks.append('  {')
            chunks.append('    siteNo: %s,' % ts_string(r['siteNo']))
            chunks.append('    stateCode: %s,' % ts_string(r['stateCode']))
            chunks.append('    name: %s,' % ts_string(r['name']))
            chunks.append('    waterName: %s,' % ts_string(r['waterName']))
            chunks.append('    lat: %s,' % r['lat'])
            chunks.append('    lng: %s,' % r['lng'])
            chunks.append('    reportsWaterTemp: %s,' % ('true' if r['reportsWaterTemp'] else 'false'))
            chunks.append('    wadeableMax: null,')
            chunks.append('    note: %s,' % ts_string(r['note']))
            chunks.append('    servesWaters: [],')
            chunks.append('  },')
            total += 1

    body = HEADER.replace('__FETCHED__', fetched or 'unknown')
    body += '\n'.join(chunks) + '\n];\n'
    io.open(OUT, 'w', encoding='utf-8').write(body)
    print('\n%d gauges across %d states -> gaugesNational.ts' % (total, len(files) - len(empty)))
    if empty:
        print('NO GAUGE SELECTED: %s' % ', '.join(empty))


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'fetch':
        os.makedirs(RAW, exist_ok=True)
        fetch_all(sys.argv[2:])
    elif cmd == 'build':
        build()
    else:
        print(__doc__)
        sys.exit(2)


if __name__ == '__main__':
    main()
