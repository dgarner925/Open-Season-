/**
 * Extraction guards: identity, date safety, confidence, and the accuracy
 * report used to grade a state before we trust the pipeline on it.
 *
 * Two edge cases this file exists to prevent:
 *
 *   1. Multi-window seasons collapsing. A season's identity must include its
 *      label — Georgia runs "Archery" and "Extended Archery" for the same
 *      species, zone, method and year, and matching without the label makes
 *      the second window look like an edit of the first.
 *
 *   2. UTC date drift. A date is a calendar day printed in a regulations
 *      booklet, not an instant. We never construct a Date to parse one; a
 *      value is either already YYYY-MM-DD or it is rejected.
 */

export type ExtractedSeason = {
  species: string;
  method: string;
  zone: string | null;
  label: string | null;
  season_year: number;
  open_date: string | null;
  close_date: string | null;
  bag_limit_summary?: string | null;
  notes?: string | null;
  confidence?: number | null;
  evidence?: { page?: number | null; quote?: string | null } | null;
};

/** Strict calendar-day check. No times, no zones, no Date construction. */
/**
 * Returns `boolean`, deliberately, and not `value is string`.
 *
 * A predicate asserting `value is string` tells TypeScript that anything
 * failing the check is NOT a string -- so on an argument already known to be
 * one, the false branch narrows to `never` and every line after it goes
 * unchecked. normalizeExtractedDate below was unchecked from its second line
 * down, which is the last function in this pipeline that should be. This
 * function validates a shape, not a type; the two callers that wanted the
 * narrowing already cast instead.
 */
export function isLocalISODate(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const lengths = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= lengths[mo - 1];
}

/**
 * Take the calendar day out of whatever the model returned, without ever
 * shifting it. A trailing time is sliced off literally — never parsed — so
 * "2026-09-12T00:00:00Z" stays Sep 12 instead of becoming Sep 11 in a
 * western timezone. Anything else is rejected rather than guessed at.
 */
export function normalizeExtractedDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (isLocalISODate(trimmed)) return trimmed;
  const head = trimmed.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(head) && /^[T\s]/.test(trimmed.slice(10)) && isLocalISODate(head)) {
    return head;
  }
  return null;
}

/**
 * Labels are prose written by whoever typed the regulations, so they vary in
 * ways that mean nothing: "youth firearms" vs "youth-only firearms",
 * "firearms" vs "firearms (one day)". Comparing them verbatim turned one
 * season into a phantom addition plus a phantom removal (GA accuracy run,
 * 2026-10-25). Normalize away the noise, keep what distinguishes a window.
 */
export function normalizeLabel(label: string | null | undefined): string {
  return (label ?? '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')          // "(one day)", "(select days)"
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')         // punctuation, dashes, en-dashes
    .split(/\s+/)
    .filter((w) => w && !LABEL_NOISE.has(w))
    .join(' ')
    .trim();
}

// Words that never distinguish one season window from another.
const LABEL_NOISE = new Set([
  'only', 'the', 'a', 'an', 'and', 'season', 'seasons', 'day', 'days', 'select',
]);

/** Everything about a season except its label — the matching group. */
export function seasonGroup(r: {
  species_id?: string;
  species?: string;
  zone_id?: string | null;
  zone?: string | null;
  method: string;
  season_year: number;
}): string {
  const species = r.species_id ?? r.species ?? '';
  const zone = (r.zone_id ?? r.zone ?? 'Statewide') || 'Statewide';
  return [species, String(zone).trim().toLowerCase(), r.method, r.season_year].join('|');
}

/** What makes two season rows the same row. Label included — see the header. */
export function seasonIdentity(r: {
  species_id?: string;
  species?: string;
  zone_id?: string | null;
  zone?: string | null;
  method: string;
  label: string | null;
  season_year: number;
}): string {
  return [seasonGroup(r), normalizeLabel(r.label)].join('|');
}

/**
 * Drop the agency's SUMMARY line when the batch also carries its splits.
 *
 * Agencies print a headline window above the detail rows -- "Goose (3 splits)",
 * "Dove (three splits)", "Two Segments", "Split Season" -- and a model reading
 * the page faithfully emits both. The headline is not a season. The only days
 * it adds are the days the season is SHUT, so publishing it tells a hunter the
 * season is open on a day it is closed. Thirteen of these were live across five
 * states on 2026-11-02; four were lying that morning.
 *
 * The prompt already forbids MERGING two windows into one row. This is the
 * other half, which a prompt alone cannot guarantee: the model merged nothing,
 * it simply also transcribed the summary line. So the batch is checked here.
 *
 * The test: inside one season group (species, zone, method, year -- so same
 * ZONE by construction), a row whose earliest child opens on its open date and
 * whose latest child closes on its close date, with at least one uncovered day
 * in between, is a summary of those children. Tiling BOTH ends is what keeps it
 * safe. Virginia's falconry duck season spans the same gun segments but runs on
 * past them to Feb 7, so it does not tile, and it survives -- correctly, since
 * DWR publishes it as a season in its own right.
 */
export function dropSummarySpans<T extends ExtractedSeason>(rows: T[]): { kept: T[]; dropped: T[] } {
  const day = (iso: string) => Date.parse(iso + 'T00:00:00Z') / 86_400_000;
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    if (!isLocalISODate(r.open_date) || !isLocalISODate(r.close_date)) continue;
    const k = seasonGroup(r);
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(r);
  }

  const dropped = new Set<T>();
  for (const g of groups.values()) {
    for (const c of g) {
      const co = day(c.open_date as string), cc = day(c.close_date as string);
      const kids = g.filter((r) => {
        if (r === c) return false;
        const o = day(r.open_date as string), k = day(r.close_date as string);
        return o >= co && k <= cc && k - o < cc - co;
      });
      if (kids.length < 2) continue;
      const kidOpen = Math.min(...kids.map((r) => day(r.open_date as string)));
      const kidClose = Math.max(...kids.map((r) => day(r.close_date as string)));
      if (kidOpen !== co || kidClose !== cc) continue;
      // Any day inside the container that no child covers is a closure the
      // container would hide. Walk the children in date order and look for air.
      const spans = kids
        .map((r) => [day(r.open_date as string), day(r.close_date as string)] as const)
        .sort((a, b) => a[0] - b[0]);
      let reach = spans[0][1], hole = false;
      for (const [o, k] of spans.slice(1)) {
        if (o > reach + 1) { hole = true; break; }
        reach = Math.max(reach, k);
      }
      if (hole) dropped.add(c);
    }
  }
  return { kept: rows.filter((r) => !dropped.has(r)), dropped: rows.filter((r) => dropped.has(r)) };
}

export type Validation = { ok: boolean; errors: string[]; dates: { open: string | null; close: string | null } };

/**
 * Schema-level sanity on one extracted season. A row that fails still reaches
 * the review queue — it just arrives flagged and low-confidence, never
 * published.
 */
export function validateSeason(row: ExtractedSeason): Validation {
  const errors: string[] = [];

  if (!row.species) errors.push('missing species');
  if (!row.method) errors.push('missing method');
  if (!Number.isInteger(row.season_year) || row.season_year < 2000 || row.season_year > 2100) {
    errors.push(`implausible season_year: ${row.season_year}`);
  }

  const open = normalizeExtractedDate(row.open_date);
  const close = normalizeExtractedDate(row.close_date);
  if (row.open_date && !open) errors.push(`unparseable open_date: ${String(row.open_date)}`);
  if (row.close_date && !close) errors.push(`unparseable close_date: ${String(row.close_date)}`);
  if (open && close && close < open) errors.push(`close_date ${close} precedes open_date ${open}`);

  // A quote long enough to be a paraphrase isn't evidence.
  const quote = row.evidence?.quote ?? null;
  if (quote && quote.trim().split(/\s+/).length > 25) errors.push('evidence quote longer than 25 words');

  return { ok: errors.length === 0, errors, dates: { open, close } };
}

export const LOW_CONFIDENCE = 0.7;

/**
 * The model's own confidence, lowered by anything we can see is wrong. Rows
 * below LOW_CONFIDENCE are flagged for a closer look in the review queue.
 */
/**
 * SUPERSEDED by scoreSeasonConfidence. Do not wire this back into the seasons
 * gate.
 *
 * It asks three questions -- what confidence did the model report, did
 * validateSeason find a structural fault, is there an evidence quote at all --
 * and none of them is "does the page say this". A blind audit on 2026-12-03
 * fed it five invented date sets and all five scored 0.95 with no validation
 * errors, which at the 0.85 auto-approve threshold means all five published.
 *
 * Kept only because scratch-eval/effort_eval.ts measures model effort levels
 * against it and wants the model's unaided self-report, which is exactly what
 * this is. That is a legitimate use; scoring a season is not.
 */
export function scoreConfidence(row: ExtractedSeason, v: Validation): number {
  let c = typeof row.confidence === 'number' && row.confidence >= 0 && row.confidence <= 1 ? row.confidence : 0.5;
  if (!v.ok) c = Math.min(c, 0.3);
  if (!v.dates.open) c = Math.min(c, 0.6);
  if (!row.evidence?.quote) c = Math.min(c, 0.6);
  return Math.max(0, Math.min(1, Math.round(c * 100) / 100));
}

// ---------------------------------------------------------------------------
// Application windows (draw deadlines)
//
// Until 2026-11-21 none of this existed. `windowItem` did not ask the model for
// a confidence or an evidence quote, nothing validated an extracted window, and
// the proposal reached review_queue with confidence NULL -- which
// approve_clean_reviews skips by construction. Every one of the 335 draw
// deadlines ever published was therefore approved by hand, and the nightly draw
// sweep had just started producing sixty a night.
// ---------------------------------------------------------------------------

export type ExtractedWindow = {
  species: string;
  zone: string | null;
  season_year: number;
  name: string | null;
  opens_at: string | null;
  closes_at: string | null;
  results_expected_at: string | null;
  fee_summary: string | null;
  application_url: string | null;
  confidence?: number;
  evidence?: { page: number | null; quote: string | null } | null;
};

export type WindowValidation = {
  ok: boolean;
  errors: string[];
  dates: { opens: string | null; closes: string | null; results: string | null };
};

export function validateWindow(row: ExtractedWindow): WindowValidation {
  const errors: string[] = [];

  if (!row.species) errors.push('missing species');
  if (!Number.isInteger(row.season_year) || row.season_year < 2000 || row.season_year > 2100) {
    errors.push(`implausible season_year: ${row.season_year}`);
  }

  const opens = normalizeExtractedDate(row.opens_at);
  const closes = normalizeExtractedDate(row.closes_at);
  const results = normalizeExtractedDate(row.results_expected_at);
  if (row.opens_at && !opens) errors.push(`unparseable opens_at: ${String(row.opens_at)}`);
  if (row.closes_at && !closes) errors.push(`unparseable closes_at: ${String(row.closes_at)}`);
  if (row.results_expected_at && !results) {
    errors.push(`unparseable results_expected_at: ${String(row.results_expected_at)}`);
  }
  if (opens && closes && closes < opens) errors.push(`closes_at ${closes} precedes opens_at ${opens}`);
  if (closes && results && results < closes) {
    errors.push(`results ${results} precede the deadline ${closes}`);
  }

  // The deadline IS the row. A window with no closing date cannot tell a hunter
  // the one thing they came for, and it should never publish itself.
  if (!closes) errors.push('no closes_at: nothing to apply by');

  const quote = row.evidence?.quote ?? null;
  if (quote && quote.trim().split(/\s+/).length > 25) errors.push('evidence quote longer than 25 words');

  return { ok: errors.length === 0, errors, dates: { opens, closes, results } };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Every way an agency might print one ISO date, so a literal search for it
 * stands a fair chance of finding it.
 *
 * Deliberately generous on format and strict on value: "Nov 23" matches, but a
 * different day never does. The point is to fail a date the page does not
 * contain, not to prove the page is well formatted.
 *
 * Two forms were missing until 2026-12-03, and both were found the same way --
 * by re-grounding 429 already-published seasons against their live pages and
 * reading every date this function called absent. All thirteen were present on
 * the page. None of the thirteen was a data error; every one was this function
 * failing to recognise a format:
 *
 *   "Sept. 17, 2026"  -- September is the one month agencies abbreviate to
 *                        FOUR letters, and `full.slice(0, 3)` only ever
 *                        produced "Sep". Seven of the thirteen, and all seven
 *                        were September: which is to say this blinded the
 *                        check across most of the autumn opener season.
 *
 *   "Jan 05, 2027"    -- a zero-padded day after a month NAME. The padded day
 *                        existed only in the numeric forms (01/05/2027), so
 *                        Missouri's season table, which pads every day, was
 *                        unreadable. Three of the thirteen.
 *
 * This is the failure mode the expandCompressedRanges comment below warns
 * about, repeated: a verification step that is too strict does not announce
 * itself. It had been live on the application-window gate for twelve days,
 * silently capping correct draw deadlines at 0.30, and nothing in the logs
 * said so -- only a check of the checker against known-good data showed it.
 */
export function dateRenderings(iso: string): string[] {
  const [y, m, d] = iso.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return [iso];
  const full = MONTHS[m - 1];
  // "Sept" as well as "Sep". The other eleven months have a single customary
  // abbreviation; September has two and agencies use both.
  const abbrs = m === 9 ? ['Sep', 'Sept'] : [full.slice(0, 3)];
  const mm = String(m).padStart(2, '0');
  const dd = String(d).padStart(2, '0');
  const yy = String(y).slice(2);
  // Unpadded and padded day, because agencies do both and some do it within
  // one table ("Oct 09, 2026 - Oct 11, 2026" beside "Dec 5").
  const days = dd === String(d) ? [String(d)] : [String(d), dd];

  const out: string[] = [iso];
  for (const month of [full, ...abbrs]) {
    for (const day of days) {
      out.push(`${month} ${day}, ${y}`, `${month} ${day} ${y}`, `${month} ${day}`, `${month}. ${day}`);
    }
  }
  out.push(
    `${m}/${d}/${y}`, `${mm}/${dd}/${y}`, `${m}/${d}/${yy}`, `${mm}/${dd}/${yy}`,
    `${m}-${d}-${y}`, `${mm}-${dd}-${y}`, `${m}.${d}.${y}`,
  );
  return out;
}


/**
 * Write out the end of a compressed date range, so a literal search can find it.
 *
 * Agencies write a window as "Feb. 3-24, 2027", and the closing date -- the one
 * thing a hunter needs -- appears nowhere on the page as "Feb 24". A search for
 * the renderings of 2027-02-24 therefore missed it, scored a correct deadline
 * at 0.30, and would have held Tennessee's elk quota hunt out of the site while
 * reporting it as ungrounded.
 *
 * Found 2026-11-21 by checking the page by hand instead of believing the
 * checker, which is the only way this class of error ever surfaces: a
 * verification step that is too strict does not announce itself, it just
 * quietly refuses good data.
 *
 * Only the same-month form needs this. "Sept. 26-Oct. 16" already states both
 * ends in full, so an ordinary search finds them.
 *
 * `&` and `and` join a two-day weekend the same way a dash joins a range:
 * New Hampshire prints its youth and veteran waterfowl days as "September 26 &
 * 27, 2026", and the second day appeared nowhere else on the page. Both of
 * those seasons were scored ungrounded while being read perfectly.
 *
 * `&amp;` is listed before `&`, and it is the form that actually occurs. Our
 * page text is HTML with the tags stripped and the ENTITIES LEFT IN, so both
 * New Hampshire rows survived the first version of this fix unchanged -- a
 * lesson in testing a format fix against the real page rather than against the
 * string a human would have typed. Entities reach the model too (`&nbsp;` turns
 * up inside extracted evidence quotes); decoding them in fetchDocumentBlock
 * would be the fuller fix, and would change what every extraction sees, so it
 * is deliberately not folded in here.
 *
 * `&ndash;` and `&mdash;` are in the separator class for the same reason, and
 * they matter more: an en dash is the commonest way an agency joins a range,
 * and on any page that emits it as an entity rather than as a character EVERY
 * compressed range here was unreadable.
 */
export function expandCompressedRanges(text: string): string {
  const re = new RegExp(
    MONTH_RE + '\\.?\\s*(\\d{1,2})\\s*(?:[\\u2010-\\u2015\\u2212-]|&ndash;|&mdash;|&amp;|&|and)\\s*(\\d{1,2})(?:\\s*,?\\s*(\\d{4}))?',
    'gi',
  );
  const extra: string[] = [];
  for (const m of text.matchAll(re)) {
    const [, month, , d2, year] = m;
    extra.push(year ? `${month} ${d2}, ${year}` : `${month} ${d2}`);
  }
  return extra.length ? `${text} ${extra.join(' ')}` : text;
}

const MONTH_RE =
  '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?' +
  '|Aug(?:ust)?|Sep(?:t)?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';

/**
 * Cut a page into the blocks a reader would call rows.
 *
 * Grounding originally searched the whole page flattened into one string,
 * which answers "is this date printed somewhere on this site" -- and on a page
 * like Florida's limited-entry table, which lists 34 hunts and their phases,
 * that is nearly free to satisfy. Measured on 2026-11-21: all 34 proposed
 * closing dates appeared on the page, and only 8 appeared anywhere near the
 * hunt they were attached to. The check could not tell a correctly read table
 * from a shuffled one.
 *
 * Splitting on the tags that close a row keeps each hunt with its own dates.
 * `</td>` is deliberately NOT a split point: a table row holds the name in one
 * cell and the dates in another, and splitting cells apart would throw away
 * the exact adjacency this is for.
 */
export function textBlocks(html: string): string[] {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .split(/<\/(?:tr|li|p|h[1-6]|section|article|dd|dt)>/i)
    .map((b) => b.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((b) => b.length > 0)
    .slice(0, 5000)
    .map((b) => b.slice(0, 2000));
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'this', 'that', 'hunt', 'hunts',
  'permit', 'permits', 'season', 'seasons', 'application', 'applications',
]);

/**
 * How much of a proposed window's name this block actually says, 0 to 1.
 *
 * Fuzzy on purpose. A name is often assembled by the model rather than copied
 * ("Statewide Alligator Harvest Permits Phase I"), so requiring it verbatim
 * fails on 19 of Florida's 34 rows while the underlying read is fine. Matching
 * on distinctive words, by prefix so "hunt" finds "hunts", asks the question
 * that matters: is this row about this thing?
 *
 * Generic hunting words are dropped, or every row on a hunting page would look
 * like every name.
 */
/**
 * A phase, period or unit marker: "Phase I", "Period B", "Unit 3".
 *
 * These are the whole difference between one row and the next, and they are
 * one or two characters long -- so an earlier version of this check, which
 * dropped short words and averaged the rest, could not tell Phase I from
 * Phase II at all. Measured on Florida's page: with the marker merely averaged
 * in, 18% of deliberately shuffled name/date pairs still passed; with it
 * required, 1%.
 */
const QUALIFIER = /^(?:i|ii|iii|iv|v|vi|vii|viii|ix|x|[a-f]|\d{1,2})$/;

function words(s: string): string[] {
  return s.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

/** Every word of a name that carries meaning, markers included. */
export function usefulNameTokens(name: string | null): string[] {
  return words(name ?? '').filter((t) => !STOPWORDS.has(t));
}

/**
 * The words that say what the hunt IS, excluding markers.
 *
 * A name with fewer than two of these -- a bare "Phase I" -- matches almost
 * any row of a page, so a match on it means nothing. Two of Florida's
 * proposals are named exactly that, and under row matching alone they were the
 * ONLY two that passed: a perfect score earned by being too vague to fail.
 */
export function distinctiveNameTokens(name: string | null): string[] {
  return usefulNameTokens(name).filter((t) => t.length >= 3 && !QUALIFIER.test(t));
}

/**
 * How much of a proposed window's name this block actually says, 0 to 1.
 *
 * Fuzzy on the descriptive words, strict on the markers:
 *   - a descriptive word matches by prefix, so "hunt" finds "hunts" and a name
 *     the model assembled rather than copied still matches its own row;
 *   - a marker must appear as its own word, or the block scores zero. Averaging
 *     it in would let a four-word name outvote the one character that says
 *     which phase this is.
 *
 * Generic hunting words are dropped, or every row on a hunting page would look
 * like every name.
 */
export function nameMatchScore(block: string, name: string | null): number {
  const parts = usefulNameTokens(name);
  if (parts.length === 0) return 0;
  const main = distinctiveNameTokens(name);
  const quals = parts.filter((t) => QUALIFIER.test(t));
  const hay = words(block);
  const set = new Set(hay);
  if (quals.some((q) => !set.has(q))) return 0;
  if (main.length === 0) return quals.length > 0 ? 1 : 0;
  return main.filter((t) => hay.some((w) => w.startsWith(t))).length / main.length;
}

/** Does this block state a date? Used to tell a heading from a data row. */
export function looksLikeDateRow(block: string): boolean {
  return /\d{1,2}\s*\/\s*\d{1,2}\s*\/\s*\d{2,4}/.test(block) ||
    new RegExp(MONTH_RE + '\\.?\\s*\\d{1,2}', 'i').test(block);
}

/**
 * The heading a row sits under.
 *
 * Florida's page -- and most agency pages -- name the hunt once, in a heading,
 * and then list its phases beneath:
 *
 *     Statewide Alligator Harvest Permits         <- the name
 *     Phase I Applications: 5/8/2026 - 5/18/2026  <- the row with the date
 *
 * Matching a proposal's name against the row alone therefore failed on 32 of
 * Florida's 34 windows, and the only two that passed did so because their
 * names ("Phase I", "Phase II") are too vague to fail. Walking back to the
 * nearest block that carries no date gives the row the name it belongs to.
 */
export function headingFor(blocks: string[], i: number): string {
  for (let k = i - 1; k >= 0 && k >= i - 8; k--) {
    const b = blocks[k];
    if (b && b.length <= 160 && !looksLikeDateRow(b)) return b;
  }
  return '';
}

/** A row has to say most of the name before it counts as that row. */
export const ROW_NAME_THRESHOLD = 0.6;

export type Grounding = {
  /** 'document' = checked against the page we fetched; 'quote' = only against
   *  the model's own evidence quote; 'none' = could not check at all. */
  basis: 'document' | 'quote' | 'none';
  found: string[];
  missing: string[];
  quote: string | null;
  /** Best name-match of any block that also carries the closing date, or null
   *  when the page was never cut into blocks (a PDF, or a quote-only check).
   *  This is the difference between "printed on this page" and "printed on
   *  this row", and it is the one that says the table was read correctly. */
  rowMatch: number | null;
  /** The row that matched, for a human checking the card. */
  rowText: string | null;
  /**
   * Which of the proposed dates the MATCHED ROW itself carries.
   *
   * groundWindow anchors on the closing date, so the deadline is checked
   * against the hunt's own row. The opening date was only ever checked against
   * the page -- and a draw page lists dozens of hunts with dates every few
   * days, so almost any wrong opening date is somewhere on it.
   *
   * The blind audit measured the cost: of eight corruption families applied to
   * Florida's 39 live windows, seven were caught 39/39. "Opening date wrong,
   * deadline right" escaped 19 times out of 39 -- the opening date shifted a
   * week landed on some other hunt's date and grounded. It is the lesser of
   * the two facts and it is still a wrong answer printed next to a right one.
   */
  rowDates?: { found: string[]; missing: string[] } | null;
  /**
   * A DIFFERENT species that owns every row carrying this date, or null.
   *
   * The distinction this encodes: "no row naming our species carries this
   * date" has two causes that an earlier version scored alike.
   *
   *   Vermont's turkey page prints "Spring Season / May 1 - 31, 2026". The
   *   species is in the page title. No row names it and the read is perfect.
   *
   *   A page lists forty species and prints the date on the row for TURKEY,
   *   and we claim it for deer. No row names deer either -- but a row names
   *   turkey, and nothing else carries that date.
   *
   * The first is absence of evidence; the second is evidence of absence. Only
   * the second lowers confidence.
   */
  conflictSpecies?: string | null;
  /** How many blocks carried the anchor date at all. Zero means the row check
   *  could not run -- which is not the same as running and finding nothing,
   *  and used to be reported identically (rowMatch 0, rowText null). */
  dateRows?: number;
  /** How many words the proposed name has that say what the hunt IS, markers
   *  like "Phase I" excluded. Fewer than two and a row match means nothing,
   *  because almost any row would match. */
  nameTokens: number;
};

/**
 * Does the page actually SAY these dates?
 *
 * This is the check the seasons path never had. Season confidence is the
 * model's opinion of itself, lowered a little for things we can see are wrong;
 * a model that misreads a table and is sure about it scores 0.95 and
 * publishes. Grounding asks a different and much harder question -- is this
 * string on the page -- and a date that is not there cannot pass at any
 * confidence the model cares to report.
 *
 * `text` is the normalised page the worker already fetched, so this costs
 * nothing. It is null for a PDF, which reaches the model as base64 and has no
 * text here to search; those fall back to checking the dates against the
 * model's own quote, which is weaker (it only catches the model contradicting
 * itself) and is scored as such.
 */
/**
 * Where a rendering occurs in the page, or -1 -- and NOT as a bare substring.
 *
 * `hay.includes("october 1")` is true of a page that only ever says "October
 * 17", because the one is a prefix of the other. Every single-digit day
 * therefore grounded against its own teens and twenties: October 1 passed on
 * October 10 through 19, January 2 on January 20 through 29. The day-only
 * renderings ("October 1", with no year) exist precisely because agencies
 * write ranges that way, so this was not a rare path.
 *
 * It was found by the season blind audit: of five deliberately invented date
 * sets, two cleared the gate at 0.95 -- "both dates invented" (2026-10-01)
 * and "another species' dates" -- and both did so by matching a longer day on
 * the page. A check that accepts a date the page does not contain is worse
 * than no check, because it reports success.
 *
 * Requiring a non-digit on each side costs nothing: no rendering legitimately
 * abuts a digit.
 */
function renderingIndex(hay: string, rendering: string): number {
  const esc = rendering.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?<!\d)${esc}(?!\d)`).exec(hay);
  return m ? m.index : -1;
}

export function groundDates(
  text: string | null,
  quote: string | null,
  dates: (string | null)[],
): Grounding {
  const wanted = dates.filter((d): d is string => !!d);
  const haystack = text ?? quote ?? null;
  const basis: Grounding['basis'] = text ? 'document' : quote ? 'quote' : 'none';
  if (!haystack || wanted.length === 0) {
    return {
      basis: haystack ? basis : 'none',
      found: [], missing: wanted, quote: null, rowMatch: null, rowText: null,
      nameTokens: 0,
    };
  }

  // Collapse whitespace and drop the comma/period noise agencies vary on, so
  // "Nov. 23 , 2026" and "Nov 23 2026" compare equal.
  const norm = (s: string) => s.toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ');
  // Expand "Feb. 3-24, 2027" into something that also says "Feb 24, 2027"
  // before searching, or the closing date of every compressed range reads as
  // absent from a page that plainly states it.
  const hay = norm(expandCompressedRanges(haystack));

  const found: string[] = [];
  const missing: string[] = [];
  let firstAt = -1;
  for (const iso of wanted) {
    let at = -1;
    for (const r of dateRenderings(iso).map(norm)) {
      const i = renderingIndex(hay, r);
      if (i >= 0) { at = i; break; }
    }
    if (at >= 0) {
      found.push(iso);
      if (firstAt < 0 || at < firstAt) firstAt = at;
    } else {
      missing.push(iso);
    }
  }

  // A short span of the page around the first date we matched, so a human
  // checking the card can see what we read without opening the source.
  let snippet: string | null = null;
  if (firstAt >= 0) {
    const flat = haystack.replace(/\s+/g, ' ');
    const ratio = flat.length / Math.max(hay.length, 1);
    const at = Math.min(flat.length - 1, Math.max(0, Math.round(firstAt * ratio)));
    snippet = flat.slice(Math.max(0, at - 60), at + 120).trim();
  }

  return { basis, found, missing, quote: snippet, rowMatch: null, rowText: null, nameTokens: 0 };
}

/**
 * Ground one application window against the rows of its page.
 *
 * Two questions, not one:
 *   is the date printed on this page at all  -- groundDates, as before
 *   is it printed on the row for THIS hunt   -- the part that was missing
 *
 * The second is what distinguishes a table read correctly from a table read
 * sideways, and on a dense page it is the only one worth much.
 */
export function groundWindow(
  blocks: string[] | null,
  text: string | null,
  quote: string | null,
  name: string | null,
  dates: (string | null)[],
  closesAt: string | null,
): Grounding {
  const g = groundDates(text, quote, dates);
  if (!blocks || blocks.length === 0 || !closesAt) return g;

  // Only rows that carry the closing date can be this window's row.
  const flatten = (x: string) =>
    expandCompressedRanges(x).toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ');
  const renderings = dateRenderings(closesAt).map((r) =>
    r.toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' '));
  let best = 0;
  let bestText: string | null = null;
  let bestFlat: string | null = null;
  for (let i = 0; i < blocks.length; i++) {
    const raw = blocks[i];
    const flat = flatten(raw);
    if (!renderings.some((r) => renderingIndex(flat, r) >= 0)) continue;
    // The row plus the heading it sits under: agency pages name the hunt once
    // and list its phases below, so the row by itself rarely says what it is.
    const context = `${headingFor(blocks, i)} ${raw}`;
    const m = nameMatchScore(context, name);
    if (m > best || bestText === null) {
      if (m >= best) { bestText = context.trim().slice(0, 300); bestFlat = flatten(context); }
      best = Math.max(best, m);
    }
  }

  // Now ask the harder question of the row we settled on: does it carry the
  // OTHER dates too, or only the deadline we anchored by?
  let rowDates: Grounding['rowDates'] = null;
  if (bestFlat !== null) {
    const found: string[] = [];
    const missing: string[] = [];
    for (const iso of dates.filter((d): d is string => !!d)) {
      const hit = dateRenderings(iso)
        .map((r) => r.toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' '))
        .some((r) => renderingIndex(bestFlat!, r) >= 0);
      (hit ? found : missing).push(iso);
    }
    rowDates = { found, missing };
  }

  return {
    ...g,
    rowMatch: best,
    rowText: bestText,
    rowDates,
    nameTokens: distinctiveNameTokens(name).length,
  };
}

/**
 * Confidence for a draw deadline, led by grounding rather than by self-report.
 *
 * The tiers, and why each is where it is:
 *   date on the row that names
 *     this hunt (and the name
 *     is specific enough to
 *     mean anything)            -> up to 0.95, can auto-approve
 *   date on the page but not on
 *     that row                  -> capped 0.60, a person decides
 *   dates only in the model's
 *     own quote (PDF source)    -> capped 0.80, below the 0.85 gate on purpose:
 *                                  this only proves the model did not
 *                                  contradict itself, which is not evidence
 *   any date NOT found          -> capped 0.30, never auto-approves
 *   validation failed           -> capped 0.30
 */
export function scoreWindowConfidence(
  row: ExtractedWindow,
  v: WindowValidation,
  g: Grounding,
): number {
  let c = typeof row.confidence === 'number' && row.confidence >= 0 && row.confidence <= 1
    ? row.confidence
    : 0.5;

  if (g.missing.length > 0) {
    // A date the page does not contain. Nothing else matters.
    c = Math.min(c, 0.3);
  } else if (
    g.basis === 'document' && g.rowMatch !== null &&
    g.rowMatch >= ROW_NAME_THRESHOLD && g.nameTokens >= 2 &&
    (g.rowDates?.missing.length ?? 0) > 0
  ) {
    // The deadline is on the row that names this hunt, but one of the other
    // dates is not -- it was only found elsewhere on the page. Half-grounded,
    // so a person decides. See Grounding.rowDates: this is 19 of the 39
    // escapes the blind audit found, and the only family it found.
    c = Math.min(c, 0.6);
  } else if (
    g.basis === 'document' && g.rowMatch !== null &&
    g.rowMatch >= ROW_NAME_THRESHOLD && g.nameTokens >= 2
  ) {
    // Every date is on the row that names this hunt. This is the only case
    // that clears the gate on its own.
    c = Math.max(c, 0.9);
  } else if (g.basis === 'document' && g.rowMatch !== null) {
    // The date is on the page but not on a row that looks like this hunt.
    // Measured on Florida: 26 of 34 proposals land here, and the read may well
    // be right -- but "this date appears somewhere on a page listing 34 hunts"
    // does not show it belongs to this one, so a person decides.
    c = Math.min(c, 0.6);
  } else if (g.basis === 'document') {
    // Page text, but no rows to check against (no closing date to anchor on).
    c = Math.min(c, 0.6);
  } else if (g.basis === 'quote') {
    c = Math.min(c, 0.8);
  } else {
    c = Math.min(c, 0.5);
  }

  if (!v.ok) c = Math.min(c, 0.3);
  if (!row.evidence?.quote) c = Math.min(c, 0.6);

  return Math.max(0, Math.min(1, Math.round(c * 100) / 100));
}

/**
 * Does this block name this SPECIES?
 *
 * Separate from nameMatchScore, which windows and fishing rules use, because
 * our species vocabulary and an agency's differ in one systematic way that
 * matters only here.
 *
 * nameMatchScore counts a token when some word on the page STARTS WITH it.
 * That direction is right when our name is the shorter one ("turkey" finding
 * "turkeys") and wrong when it is the longer one. Two of our hunting species
 * are collectives -- `Ducks` and `Geese` -- while pages write "Duck Season"
 * and "Canada Goose". "duck" does not start with "ducks", so a correctly read
 * waterfowl season scored 0.00 and looked like a table misread. Measured over
 * 429 published seasons, that single direction accounted for 78 of the 156
 * rows this grounding would have sent to review -- half the review pile, all
 * of it our own naming.
 *
 * So: match a token if either word is a prefix of the other, with the reverse
 * direction requiring four characters of page word so "elk" is not satisfied
 * by "el". Plus one irregular plural, because no amount of prefix logic turns
 * `Geese` into "goose".
 *
 * This list stays short on purpose. It holds only what measurement showed, and
 * it is a translation table between two vocabularies -- not a place to loosen
 * matching until proposals pass.
 */
const SPECIES_ALIASES: Record<string, string[]> = {
  geese: ['goose'],
  ducks: ['duck'],
};

/**
 * Does this block plausibly concern this species, judged on the HEAD NOUN?
 *
 * Deliberately more generous than seasonNameMatch, and used only to decide
 * whether a row might be OURS -- never to accuse another species of owning it.
 *
 * Our species names carry qualifiers the page often drops: we write "Black
 * bear" where West Virginia writes "Bear", "Wild turkey" where Missouri writes
 * "Turkey", "Mourning dove" where Alabama writes "Dove". Under a full-name
 * match those score 0.50 and the row looks like somebody else's -- which is
 * how a first attempt at misattribution detection came to accuse four correct
 * reads of belonging to deer, all of them on MULTI-SPECIES rows that named
 * every animal involved:
 *
 *     Mountaineer Heritage Hunt / Deer, Bear, and Turkey: January 8 - 11, 2026
 *
 * A bear claim is genuinely on that row. "Deer" merely matched whole, at 1.00,
 * and outscored it.
 *
 * The head noun is the last distinctive word, which in every one of our 51
 * hunting species is the animal ("bear", "turkey", "dove", "quail", "deer").
 * Matching on it alone would be too loose to GROUND a row -- it cannot tell
 * black bear from grizzly -- but it is exactly right for the weaker question
 * asked here: could this row be about our animal at all?
 */
export function seasonHeadMatch(block: string, name: string | null): number {
  const main = distinctiveNameTokens(name);
  if (main.length === 0) return 0;
  const head = main[main.length - 1];
  const forms = [head, ...(SPECIES_ALIASES[head] ?? [])];
  const hay = words(block);
  return forms.some((f) => hay.some((w) => w.startsWith(f) || (w.length >= 4 && f.startsWith(w))))
    ? 1
    : 0;
}

export function seasonNameMatch(block: string, name: string | null): number {
  const main = distinctiveNameTokens(name);
  if (main.length === 0) return 0;
  const hay = words(block);
  let hit = 0;
  for (const t of main) {
    const forms = [t, ...(SPECIES_ALIASES[t] ?? [])];
    const ok = forms.some((f) =>
      hay.some((w) => w.startsWith(f) || (w.length >= 4 && f.startsWith(w))));
    if (ok) hit++;
  }
  return hit / main.length;
}

/**
 * Ground one hunting SEASON against the rows of its page.
 *
 * Seasons are the oldest thing this file extracts and were the last thing to
 * be checked. Until now `scoreConfidence` asked three questions -- what
 * confidence did the model report, did validateSeason find a structural fault,
 * is there an evidence quote at all -- and not one of them asks whether the
 * page says these dates. A blind audit on 2026-12-03 put five invented date
 * sets through the gate (a month early, a month late, both dates made up, off
 * by one day, another species' dates, each with an honest quote that did not
 * contain them) and all five scored 0.95 with zero validation errors, which
 * is to say all five would have published. See season_gate_audit.test.ts.
 *
 * Fishing rules and draw windows were grounded months ago. The comment above
 * groundDates has said "this is the check the seasons path never had" the whole
 * time, which is a thing noticed and then not acted on -- 933 published seasons
 * went through the ungrounded gate.
 *
 * Two questions, as with windows:
 *   is the date printed on this page at all   -- groundDates
 *   is it printed on the row for THIS season  -- the part that was missing
 *
 * Anchoring on the OPEN date rather than the close: a season row prints both,
 * but agency pages also print bare closing dates in summary furniture ("all
 * seasons close January 10") far more often than bare openers.
 */
export function groundSeason(
  blocks: string[] | null,
  text: string | null,
  quote: string | null,
  name: string | null,
  openDate: string | null,
  closeDate: string | null,
  /** Every species name for this pursuit. Without it the misattribution check
   *  cannot run, and groundSeason reports conflictSpecies null. */
  vocab: string[] = [],
  /** The species being claimed, excluded from `vocab` -- otherwise it
   *  conflicts with itself. */
  claimedSpecies: string | null = null,
): Grounding {
  const g = groundDates(text, quote, [openDate, closeDate]);
  const anchor = openDate ?? closeDate;
  if (!blocks || blocks.length === 0 || !anchor) return g;

  const renderings = dateRenderings(anchor).map((r) =>
    r.toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' '));

  const claimKey = (claimedSpecies ?? '').trim().toLowerCase();
  const others = vocab.filter((v) => v.trim().toLowerCase() !== claimKey);

  // A season that runs most of the year has generic boundaries. Coyote is open
  // Jan 1 to Dec 31 in several states, and those two dates appear on every page
  // that mentions January or December -- the fifth false accusation came from
  // exactly this, a year-round coyote season colliding with a deer archery row.
  // There is no row for a season the page states as "year round", so there is
  // nothing to be misattributed from.
  const spanDays = openDate && closeDate
    ? (Date.parse(closeDate) - Date.parse(openDate)) / 86_400_000
    : 0;
  const checkConflict = others.length > 0 && spanDays < 300;

  let best = 0;
  let bestText: string | null = null;
  let dateRows = 0;
  let bestOther = 0;
  let bestOtherName: string | null = null;
  let couldBeOurs = 0;

  for (let i = 0; i < blocks.length; i++) {
    const raw = blocks[i];
    const flat = expandCompressedRanges(raw).toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ');
    if (!renderings.some((r) => renderingIndex(flat, r) >= 0)) continue;
    dateRows++;

    // Row plus the heading above it. headingFor walks back to the nearest
    // block that is NOT a date row, which on an agency hunting page is often
    // the species or method heading the dated phases sit under -- the row
    // alone may read "Nov. 21, 2026-Nov. 27, 2026" and nothing else.
    //
    // Often, not always: on a table of date-only cells the walk-back lands on
    // a zone or bag-limit label instead, and the species is a column header or
    // the page title. Those rows score zero through no fault of the read,
    // which is why a zero here does not lower confidence.
    const context = `${headingFor(blocks, i)} ${raw}`;
    const m = seasonNameMatch(context, name);

    if (checkConflict) {
      // Generous about ours: head noun is enough for this row to be a
      // plausible home for the claim.
      let rowOther = 0;
      let rowOtherName: string | null = null;
      for (const v of others) {
        const om = seasonNameMatch(context, v);
        if (om > rowOther) { rowOther = om; rowOtherName = v; }
      }
      if (seasonHeadMatch(context, name) >= 1 || rowOther < ROW_NAME_THRESHOLD) {
        // Either our animal is named here, or nobody's is -- a bare date cell
        // under a zone or bag-limit label. Both leave the claim standing.
        couldBeOurs++;
      } else if (rowOther > bestOther) {
        bestOther = rowOther;
        bestOtherName = rowOtherName;
      }
    }

    // `>=` on the first candidate, not `>`: with `>` a row scoring exactly 0
    // never became bestText, so the reviewer saw no row at all in precisely
    // the case where seeing it matters most. The same `let best = 0` /
    // `if (m > best)` shape is in groundWindow and has the same effect there.
    if (bestText === null || m > best) {
      bestText = context.trim().slice(0, 300);
      best = Math.max(best, m);
    }

  }

  // Nothing on the page carries this date -- say so, rather than reporting a
  // zero that reads like a failed check.
  if (dateRows === 0) {
    return { ...g, rowMatch: null, rowText: null, dateRows: 0, conflictSpecies: null,
      nameTokens: distinctiveNameTokens(name).length };
  }

  // An accusation only stands when EVERY row carrying this date belongs to a
  // named other species. One row that could be ours -- our animal named, or no
  // animal named at all -- withdraws it.
  //
  // Maryland is why that matters. The claim was a goose segment, 2026-11-21 to
  // 11-23. The page prints exactly that range in a bare cell under a "Bag
  // Limit" heading: unnameable, and the correct row. It also prints "Western
  // Zone - Regular Duck Season ... Nov. 21-27", a whole match for Ducks. The
  // date being printed somewhere for another species is not evidence when it is
  // also printed where nobody is named.
  const conflict = couldBeOurs === 0 && bestOther >= ROW_NAME_THRESHOLD
    ? bestOtherName
    : null;

  return {
    ...g,
    rowMatch: best,
    rowText: bestText,
    dateRows,
    conflictSpecies: conflict,
    nameTokens: distinctiveNameTokens(name).length,
  };
}

/**
 * The identity words a season's own row should carry.
 *
 * Two things are deliberately NOT in here, because including them measures our
 * vocabulary instead of the page's:
 *
 * `general` is the method we assign when a page names no method -- 1894 of
 * 2655 published seasons carry it. No agency writes it. A first run of this
 * grounding over 429 published seasons sent 249 to review, and the bulk were
 * rows scoring exactly 0.50: "Raccoon general" against a row reading
 * "Raccoon  Oct 17 - Mar 15". One of the two words was ours, so half the name
 * could never match and the row was judged not to be its own row.
 *
 * The LABEL is the model's phrasing, not the page's. "Early Deer Gun",
 * "Split 2", "September Teal Season" are summaries it composed; a page saying
 * the same thing in different words would score low on a correct read.
 * Grounding has to ask about text the page is responsible for.
 */
const OUR_OWN_METHOD = /^(general|any|all|unspecified)$/i;

export function seasonGroundingName(
  species: string | null,
  method: string | null,
): string {
  const useMethod = method && !OUR_OWN_METHOD.test(method.trim()) ? method : '';
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of `${species ?? ''} ${useMethod}`.split(/\s+/)) {
    const k = w.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(w);
  }
  return out.join(' ');
}

/**
 * Confidence for a hunting season, led by grounding rather than self-report.
 *
 * Until 2026-12-03 nothing here asked whether the page said these dates:
 * scoreConfidence took the model's own confidence, lowered it if validation
 * failed or an evidence quote was missing, and published anything at 0.85.
 * A blind audit put five invented date sets through it -- a month early, a
 * month late, both dates made up, off by one day, another species' dates, each
 * with an honest quote that did not contain them -- and all five scored 0.95
 * with zero validation errors. See season_gate_audit.test.ts.
 *
 * The tiers, and what each was measured to cost over 429 published seasons:
 *
 *   a date is NOT on the page   -> capped 0.30, never auto-approves.
 *                                  46 of 429 (11%) land here. This is the
 *                                  tier the audit was about.
 *   the date is on a row that
 *     names this species        -> up to 0.95. 224 of 429.
 *   the date is on the page but
 *     on no row naming this
 *     species                   -> the model's own confidence stands. 159 of
 *                                  429. Date-only table cells and
 *                                  single-species pages, where the species is
 *                                  a column header or the page title. Capping
 *                                  these would send a third of correct reads
 *                                  to review to catch nothing.
 *   dates only in the model's
 *     own quote (a PDF source)  -> capped 0.80, under the 0.85 gate: that the
 *                                  model did not contradict itself is not
 *                                  evidence it read the page. Thirteen states
 *                                  publish seasons only as PDFs and nothing
 *                                  from them auto-approves under this. That is
 *                                  the honest position -- a base64 PDF never
 *                                  reaches us as text, so there is nothing
 *                                  here to check a date against, and lifting
 *                                  the cap would not add evidence, only hide
 *                                  its absence.
 *   validation failed           -> capped 0.30
 *
 * Note the asymmetry: grounding RAISES confidence when it corroborates and
 * caps it when it contradicts, but silence is not treated as contradiction.
 * That is deliberate, and it is the opposite of how the window scorer reads
 * silence -- a draw deadline page is always a table of named hunts, so there
 * silence really does mean the row was not found.
 *
 * A FOURTH TIER WAS BUILT AND THROWN AWAY, which is worth recording so it is
 * not rebuilt. The idea: if no row naming our species carries the date, but a
 * row naming a DIFFERENT species does, that is misattribution -- the exact
 * failure the fishing gate had, where a limit was read off the row next door.
 * It was implemented, given the full 51-name hunting vocabulary, and measured
 * over the same 429 published seasons. It fired five times and all five were
 * wrong:
 *
 *   four were MULTI-SPECIES rows -- "Mountaineer Heritage Hunt / Deer, Bear,
 *   and Turkey: January 8 - 11, 2026". A bear claim really is on that row.
 *   It lost because our name is "Black bear" and the page says "Bear" (0.50,
 *   under threshold) while "Deer" matches whole (1.00) and took the row.
 *
 *   the fifth was a year-round coyote season, Jan 1 to Dec 31. Its boundary
 *   dates appear on every page that mentions January, so it collided with a
 *   deer archery row.
 *
 * The reason it works for fishing and not here is page shape, not effort:
 * a creel table is one row per species, so the row IS the attribution, while
 * a hunting page names a species in a heading and lists dated phases under it,
 * often several species to a row. Five for five is not a threshold to tune.
 */
export function scoreSeasonConfidence(
  row: ExtractedSeason,
  v: Validation,
  g: Grounding,
): number {
  let c = typeof row.confidence === 'number' && row.confidence >= 0 && row.confidence <= 1
    ? row.confidence
    : 0.5;

  if (g.missing.length > 0) {
    c = Math.min(c, 0.3);
  } else if (
    g.basis === 'document' && g.rowMatch !== null &&
    g.rowMatch >= ROW_NAME_THRESHOLD && g.nameTokens >= 1
  ) {
    c = Math.max(c, 0.9);
  } else if (g.basis === 'document' && g.conflictSpecies) {
    c = Math.min(c, 0.4);
  } else if (g.basis === 'document') {
    // The date is on the page, but no row that carries it names this species
    // and no row names another one either. No adjustment: see the tier table
    // above for why silence is not treated as contradiction here.
  } else if (g.basis === 'quote') {
    c = Math.min(c, 0.8);
  } else {
    c = Math.min(c, 0.5);
  }

  if (!v.ok) c = Math.min(c, 0.3);
  if (!v.dates.open) c = Math.min(c, 0.6);
  if (!row.evidence?.quote) c = Math.min(c, 0.6);

  return Math.max(0, Math.min(1, Math.round(c * 100) / 100));
}

/**
 * Numbers a regulation summary states that its source page does not contain.
 *
 * From 2026-12-04 regulation summaries auto-approve. David asked for it and
 * the reason is sound -- 70 were pending, every one with confidence NULL
 * because summaries have never been scored, so not one could ever clear the
 * gate and each would have waited for a tap forever. A queue nobody works is
 * not review.
 *
 * But these are not vague prose. They are specific legal claims:
 *
 *     - Type 1 or Type 2 license is once-in-a-lifetime; Type A may be applied
 *       for in any subsequent year.
 *     - 90/10 resident/nonresident allocation.
 *     - Hunters must be at least 14 years old before September 15.
 *     - cow or calf (Type 4) requires a five-year wait before applying again.
 *
 * A hunter who reads an invented waiting period or allocation acts on it. So
 * auto-approval is not unconditional: a summary stating a number the page does
 * not contain goes to review instead, which is the cheap half of grounding and
 * catches the expensive failure.
 *
 * SINGLE DIGITS ARE IGNORED on purpose. "Type 1", "one fall and one spring" --
 * a lone digit appears on every page and proves nothing, so checking it would
 * add false confidence without adding evidence. Two digits and up is where a
 * fabricated figure actually lives: a wait, an allocation, an age, a fee, a
 * quota. This is a filter for the dangerous case, not a proof of the summary.
 *
 * This is PAGE-level, not claim-level: it asks whether a figure appears on the
 * source at all, never whether it appears in the sentence that would support
 * it. So an invented "10-year wait" passes on a page that says "allocated
 * 90/10". Making it claim-level would mean finding the row the summary came
 * from, and a summary has no row -- it is distilled from a whole page. The
 * cheap half still catches the failure that matters: a figure that is nowhere
 * on the source. summary_numbers.test.ts pins the gap as a named case.
 *
 * Returns the unfound numbers, so the review card can say which.
 */
export function summaryNumbersMissing(body: string | null, text: string | null): string[] {
  if (!body) return [];
  // No page text (a PDF source) means nothing to check against. Say nothing
  // rather than inventing a pass or a fail -- the caller decides what an
  // uncheckable summary is worth.
  if (!text) return [];

  const hay = text.toLowerCase().replace(/,/g, '').replace(/\s+/g, ' ');
  const seen = new Set<string>();
  const missing: string[] = [];

  for (const m of body.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const raw = m[0].replace(/,/g, '');
    if (raw.replace(/\./g, '').length < 2) continue;
    if (seen.has(raw)) continue;
    seen.add(raw);
    if (renderingIndex(hay, raw) < 0) missing.push(raw);
  }
  return missing;
}

// ---------------------------------------------------------------------------
// Accuracy report — grade an extraction against hand-verified data.
// ---------------------------------------------------------------------------

export type CurrentSeason = {
  id: string;
  species: string;
  zone: string | null;
  method: string;
  label: string | null;
  season_year: number;
  open_date: string | null;
  close_date: string | null;
};

export type AccuracyReport = {
  total_extracted: number;
  total_current: number;
  exact: number;
  date_mismatch: { identity: string; current: string; extracted: string }[];
  only_extracted: string[];
  only_current: string[];
  accuracy: number; // exact / total_current, 0..1
};

const range = (o: string | null, c: string | null) => `${o ?? '?'}..${c ?? '?'}`;

/**
 * Grade an extraction against hand-verified data.
 *
 * Matching runs in two passes, because a label is prose and prose varies:
 *   1. exact identity (group + normalized label)
 *   2. for whatever is left, same group AND identical dates — a season whose
 *      dates agree exactly is the same season even if one source calls it
 *      "firearms" and the other "firearms (one day)".
 * Only what survives both passes is reported as added or missing.
 */
export function accuracyReport(extracted: ExtractedSeason[], current: CurrentSeason[]): AccuracyReport {
  const exRows = extracted.map((r) => ({
    key: seasonIdentity(r),
    group: seasonGroup(r),
    open: normalizeExtractedDate(r.open_date),
    close: normalizeExtractedDate(r.close_date),
  }));
  const curRows = current.map((r) => ({
    key: seasonIdentity(r),
    group: seasonGroup(r),
    open: r.open_date,
    close: r.close_date,
  }));

  const exUsed = new Array(exRows.length).fill(false);
  const curUsed = new Array(curRows.length).fill(false);

  let exact = 0;
  const date_mismatch: AccuracyReport['date_mismatch'] = [];

  // Pass 1 — same group, same normalized label.
  for (let ci = 0; ci < curRows.length; ci++) {
    const c = curRows[ci];
    const ei = exRows.findIndex((e, i) => !exUsed[i] && e.key === c.key);
    if (ei === -1) continue;
    exUsed[ei] = true;
    curUsed[ci] = true;
    const e = exRows[ei];
    if (e.open === c.open && e.close === c.close) exact++;
    else date_mismatch.push({ identity: c.key, current: range(c.open, c.close), extracted: range(e.open, e.close) });
  }

  // Pass 2 — same group, identical dates, label wording ignored.
  for (let ci = 0; ci < curRows.length; ci++) {
    if (curUsed[ci]) continue;
    const c = curRows[ci];
    const ei = exRows.findIndex(
      (e, i) => !exUsed[i] && e.group === c.group && e.open === c.open && e.close === c.close,
    );
    if (ei === -1) continue;
    exUsed[ei] = true;
    curUsed[ci] = true;
    exact++;
  }

  const only_extracted = exRows.filter((_, i) => !exUsed[i]).map((e) => e.key);
  const only_current = curRows.filter((_, i) => !curUsed[i]).map((c) => c.key);

  return {
    total_extracted: exRows.length,
    total_current: curRows.length,
    exact,
    date_mismatch,
    only_extracted,
    only_current,
    accuracy: curRows.length === 0 ? 0 : Math.round((exact / curRows.length) * 1000) / 1000,
  };
}

// ---------------------------------------------------------------- fishing ---

export type ExtractedFishingRule = {
  species?: string[] | null;
  limit_basis?: string | null;
  water?: string | null;
  season_year?: number | null;
  size_rule?: string | null;
  min_length_inches?: number | null;
  max_length_inches?: number | null;
  daily_limit_kind?: string | null;
  daily_limit?: number | null;
  possession_limit?: number | null;
  trophy_allowance?: number | null;
  trophy_min_length_inches?: number | null;
  restrictions?: string[] | null;
  effective_from?: string | null;
  effective_to?: string | null;
  notes?: string | null;
  evidence?: { page?: number | null; quote?: string | null } | null;
};

export const FISHING_RESTRICTIONS = new Set([
  'artificial_only', 'flies_only', 'single_hook', 'barbless', 'no_live_bait',
  'one_pole_handheld', 'catch_and_release', 'reservation_required',
  'daylight_only', 'no_night_fishing', 'youth_senior_disabled_only',
  'trout_licence_required',
]);

/**
 * Check a proposed fishing rule against the shapes the database will enforce.
 *
 * Every one of these mirrors a CHECK constraint. Catching them here turns a
 * failed insert -- which surfaces as a stack trace a long way from the page
 * that caused it -- into a validation error on the review card, next to the
 * quote it came from.
 */
/**
 * Does the page actually state the KIND of size rule being claimed?
 *
 * Number grounding asks whether each digit appears beside the subject. It
 * cannot see a rule whose digits are all correct and whose FIELD is wrong,
 * and "minimum 15 inches" relabelled "maximum 15 inches" is exactly that:
 * same row, same number, opposite meaning. One says keep fish over fifteen
 * inches, the other says keep fish under. Probed 2026-12-03, it scored 0.95
 * with no errors and auto-approved.
 *
 * The size word has to sit NEAR a length. Creel limits borrow the same
 * vocabulary -- "no more than 6" is a count, not a maximum length -- and
 * without the proximity test a daily limit's wording would vouch for a
 * length rule it has nothing to do with.
 *
 * Returns an error string, or null when the claim is supported or when there
 * is no claim to check: none/unknown/see_notes assert no bound at all, and a
 * row we could not match is already scored weak by the caller.
 */
const SIZE_RULE_WORDS: Record<string, RegExp> = {
  minimum: /\b(?:minimum|min\.?|at least|or longer|longer than|over|exceeding|greater than)\b/i,
  maximum: /\b(?:maximum|max\.?|less than|under|no longer than|or shorter|shorter than)\b/i,
  slot: /\b(?:slot|protected|between)\b/i,
};

export function groundSizeRule(
  sizeRule: string | null | undefined,
  rowText: string | null,
): string | null {
  if (!sizeRule || !rowText) return null;
  if (sizeRule === 'none' || sizeRule === 'unknown' || sizeRule === 'see_notes') return null;
  const kind = sizeRule.startsWith('slot') ? 'slot' : sizeRule;
  const re = SIZE_RULE_WORDS[kind];
  if (!re) return null;
  for (const m of rowText.matchAll(new RegExp(re.source, 'gi'))) {
    const i = m.index ?? 0;
    const near = rowText.slice(Math.max(0, i - 40), i + 60);
    if (/\binch(?:es)?\b|"|\bin\.\b/i.test(near)) return null;
  }
  return `the row does not state a ${sizeRule.replace(/_/g, ' ')} length: ${rowText.slice(0, 80)}`;
}

export function validateFishingRule(row: ExtractedFishingRule): WindowValidation {
  const errors: string[] = [];
  const species = row.species ?? [];
  if (species.length === 0) errors.push('names no species');
  if (row.limit_basis && !['aggregate', 'per_species'].includes(row.limit_basis)) {
    errors.push(`unknown limit_basis ${row.limit_basis}`);
  }

  const sizeRule = row.size_rule ?? 'none';
  const min = row.min_length_inches ?? null;
  const max = row.max_length_inches ?? null;
  if (sizeRule === 'minimum' && min === null) errors.push('minimum size rule with no minimum length');
  if (sizeRule === 'maximum' && max === null) errors.push('maximum size rule with no maximum length');
  if ((sizeRule === 'slot_release' || sizeRule === 'slot_keep') && (min === null || max === null)) {
    errors.push(`${sizeRule} needs both a minimum and a maximum length`);
  }
  if (min !== null && max !== null && max < min) {
    errors.push(`maximum length ${max} is below the minimum ${min}`);
  }
  for (const [label, v] of [['minimum', min], ['maximum', max]] as [string, number | null][]) {
    // A freshwater fish longer than eight feet is a misread table, not a fish.
    if (v !== null && (v <= 0 || v > 96)) errors.push(`implausible ${label} length ${v} inches`);
  }

  const kind = row.daily_limit_kind ?? 'unknown';
  const daily = row.daily_limit ?? null;
  if (kind === 'count' && daily === null) errors.push('daily limit kind is count but no number given');
  if (kind === 'no_limit' && daily !== null) errors.push('daily limit kind is no_limit but a number was given');
  if (kind === 'prohibited' && (daily ?? 0) !== 0) errors.push('prohibited but a non-zero limit was given');
  for (const [label, v] of [
    ['daily', daily], ['possession', row.possession_limit ?? null],
    ['trophy', row.trophy_allowance ?? null],
  ] as [string, number | null][]) {
    if (v !== null && (v < 0 || v > 1000)) errors.push(`implausible ${label} limit ${v}`);
  }

  // A trophy allowance without its length is half a rule, and the half that
  // is missing is the half that tells you which fish it is about.
  if ((row.trophy_allowance ?? null) !== null && (row.trophy_min_length_inches ?? null) === null) {
    errors.push('trophy allowance with no length to measure it against');
  }

  for (const r of row.restrictions ?? []) {
    if (!FISHING_RESTRICTIONS.has(r)) errors.push(`unknown restriction ${r}`);
  }

  const from = row.effective_from ?? null;
  const to = row.effective_to ?? null;
  if ((from === null) !== (to === null)) {
    errors.push('an effective window needs both dates or neither');
  }
  for (const [label, d] of [['effective_from', from], ['effective_to', to]] as [string, string | null][]) {
    if (d !== null && !/^\d{4}-\d{2}-\d{2}$/.test(d)) errors.push(`${label} is not an ISO date: ${d}`);
  }

  return { ok: errors.length === 0, errors };
}

/** How a number appears when a page prints it. */
export function numberToken(n: number): string {
  return Number.isInteger(n) ? String(n) : String(n).replace(/0+$/, '').replace(/\.$/, '');
}

export type FishingGrounding = {
  basis: 'document' | 'quote' | 'none';
  /** How much of the rule's subject -- its water, or its species -- the row we
   *  matched actually names. Null when there were no blocks to check. */
  nameMatch: number | null;
  nameTokens: number;
  rowText: string | null;
  numbersFound: string[];
  numbersMissing: string[];
  datesFound: string[];
  datesMissing: string[];
};

/**
 * Ground a fishing rule, anchoring on its NAME and checking its numbers.
 *
 * This is the reverse of how a draw deadline is grounded, and the reason is
 * worth keeping. For an application window the date is the distinctive thing:
 * "2027-02-24" appears on a page a handful of times, so finding it and then
 * asking whether the row names the right hunt is a real test.
 *
 * A fishing rule's facts are small integers. "10" appears all over a
 * regulations page -- in limits, in highway numbers, in dates. Anchoring on
 * the number would be the page-level mistake again, in a worse form, because
 * every row would corroborate every other row's limit.
 *
 * So: find the row that names this water (or this species), then check the
 * numbers appear THERE. The name is the anchor and the number is the test.
 *
 * Dates are different again, and are checked against the whole document on
 * purpose. A state states a rule window once, in a paragraph -- "artificial
 * lures only with one single hook per lure from Nov. 1 - May 14" -- and then
 * lists the waters it applies to. Requiring those dates on each water's own
 * row would fail every correctly-read delayed-harvest stream in Georgia.
 */
/**
 * The blocks of one page, tokenised once.
 *
 * groundFishingRule is called once per proposed row, and its inner loop ran
 * nameMatchScore over every block -- which built `${heading} ${block}`, called
 * words() on it and allocated a Set, for EVERY block on EVERY row. On North
 * Carolina's warm-water page (near the 5000-block cap, ~100 proposed rows)
 * that is on the order of a billion character operations and gigabytes of
 * transient strings, and the worker died with WORKER_RESOURCE_LIMIT.
 *
 * None of it varies by row. Cached on the blocks array itself, so the page is
 * tokenised once however many rows are grounded against it. WeakMap because
 * the entry should die with the page, not accumulate across invocations.
 */
/**
 * What a number in a proposed rule CLAIMS to be.
 *
 * The gate used to pool every number into one unordered bag and ask only
 * whether each appeared SOMEWHERE in the matched row, so a creel limit swapped
 * with a length passed at 0.90 clean. Mississippi's striped bass row carries
 * both 6 and 15, which made "6 a day, 15-inch minimum" and "15 a day, 6-inch
 * minimum" indistinguishable -- and the second triples a creel limit.
 *
 * So a number is now checked against the FIELD that claims it: a 'length' has
 * to appear qualified by an inch marker, a 'count' has to appear NOT so
 * qualified. A number occurring both ways in one row satisfies either, which is
 * correct -- "15 inches, 15 per day" is a real shape.
 *
 * A bare number still means 'any' (appears at all). That is the pre-2026-11-21
 * behaviour, kept so a caller that cannot say which field a number belongs to
 * is no worse off than before. extract-source does not use it.
 */
export type FishingNumber = { value: number; kind: 'count' | 'length' };

type Claim = { tok: string; label: string; kind: 'count' | 'length' | 'any' };

/** An inch marker, as agency tables write it. */
const INCH = String.raw`(?:inch(?:es)?\b|in\.|")`;
/**
 * A length reading: the number, optionally carrying on into a range -- in
 * "18-22 inches" the 18 is as much a length as the 22 -- then the marker.
 * Anchored and applied to a bounded slice, never scanned over the whole row.
 */
const LENGTH_TAIL_RE = new RegExp(
  String.raw`^\s*(?:(?:-|\u2013|to|and)\s*\d+(?:\.\d+)?\s*)?` + INCH, 'i');
const NUMBER_RE = /\d+(?:\.\d+)?/g;

/**
 * Split a block's numbers into the ones written as lengths and the ones not.
 *
 * Done ONCE per block when the page is indexed, never per proposed row. A
 * regex per number per row against up to 5000 blocks is the shape that killed
 * the worker on North Carolina; the whole point of the block index is that
 * per-row work stays set lookups.
 */
function classifyNumbers(context: string): { lengths: Set<string>; counts: Set<string> } {
  const lengths = new Set<string>();
  const counts = new Set<string>();
  NUMBER_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = NUMBER_RE.exec(context)) !== null) {
    const tok = numberToken(parseFloat(m[0]));
    const at = m.index + m[0].length;
    // 24 chars is enough for "-22 inches" and bounds the work per number.
    if (LENGTH_TAIL_RE.test(context.slice(at, at + 24))) lengths.add(tok);
    else counts.add(tok);
  }
  return { lengths, counts };
}

type BlockEntry = {
  context: string;
  hay: string[];
  set: Set<string>;
  lengths: Set<string>;
  counts: Set<string>;
  /**
   * The block ON ITS OWN, without the heading headingFor() prepended.
   *
   * headingFor walks back to the nearest block carrying no date, which is
   * right for hunting -- agency pages name a hunt in a heading and list dated
   * phases beneath it. On a fishing creel table NO row carries a date, so
   * "nearest block without a date" is just the row above, and every species
   * row becomes a heading for the next one.
   *
   * The cost is that a name can match from one row while a number is read off
   * its neighbour. A blind audit on 2026-12-03 found this is not theoretical:
   * claiming striped bass at 3 a day grounded clean at 0.95, because the row
   * below it reads "Walleye*** 3". Five of 44 corruptions escaped that way,
   * and every one was a limit lifted from an adjacent row -- which is exactly
   * how a reading model misreads a table.
   */
  own: { hay: string[]; set: Set<string>; lengths: Set<string>; counts: Set<string> };
};
const BLOCK_INDEX = new WeakMap<string[], BlockEntry[]>();

export function blockIndex(blocks: string[]): BlockEntry[] {
  const cached = BLOCK_INDEX.get(blocks);
  if (cached) return cached;
  const built: BlockEntry[] = new Array(blocks.length);
  for (let i = 0; i < blocks.length; i++) {
    const context = `${headingFor(blocks, i)} ${blocks[i]}`;
    const hay = words(context);
    const { lengths, counts } = classifyNumbers(context);
    const ownHay = words(blocks[i] ?? '');
    const ownNums = classifyNumbers(blocks[i] ?? '');
    built[i] = {
      context, hay, set: new Set(hay), lengths, counts,
      own: {
        hay: ownHay, set: new Set(ownHay),
        lengths: ownNums.lengths, counts: ownNums.counts,
      },
    };
  }
  BLOCK_INDEX.set(blocks, built);
  return built;
}

/** Normalise the caller's numbers into claims, dropping nulls. */
function toClaims(numbers: (number | FishingNumber | null)[]): Claim[] {
  const out: Claim[] = [];
  for (const n of numbers) {
    if (n === null || n === undefined) continue;
    if (typeof n === 'number') {
      const tok = numberToken(n);
      out.push({ tok, label: tok, kind: 'any' });
    } else {
      const tok = numberToken(n.value);
      // A length renders with an inch mark so a validation error names the
      // field, not just the digits: `not stated beside striped bass: 15"`.
      out.push({ tok, label: n.kind === 'length' ? `${tok}"` : tok, kind: n.kind });
    }
  }
  return out;
}

/** Is this claim borne out by one indexed block? */
function claimMet(
  e: { set: Set<string>; lengths: Set<string>; counts: Set<string> },
  c: Claim,
): boolean {
  if (c.kind === 'length') return e.lengths.has(c.tok);
  if (c.kind === 'count') return e.counts.has(c.tok);
  return e.set.has(c.tok);
}

/**
 * nameMatchScore against a pre-tokenised block, with the NAME's tokens also
 * hoisted out by the caller. Identical arithmetic to nameMatchScore -- that
 * function stays as the single-shot form and the two must not drift.
 */
/** Name score against the block alone, ignoring the prepended heading. */
function nameMatchScoreOwn(
  entry: BlockEntry,
  main: string[],
  quals: string[],
  hasParts: boolean,
): number {
  if (!hasParts) return 0;
  if (quals.some((q) => !entry.own.set.has(q))) return 0;
  if (main.length === 0) return quals.length > 0 ? 1 : 0;
  return main.filter((t) => entry.own.hay.some((w) => w.startsWith(t))).length / main.length;
}

function nameMatchScoreIndexed(
  entry: BlockEntry,
  main: string[],
  quals: string[],
  hasParts: boolean,
): number {
  if (!hasParts) return 0;
  if (quals.some((q) => !entry.set.has(q))) return 0;
  if (main.length === 0) return quals.length > 0 ? 1 : 0;
  return main.filter((t) => entry.hay.some((w) => w.startsWith(t))).length / main.length;
}

export function groundFishingRule(
  blocks: string[] | null,
  text: string | null,
  quote: string | null,
  subject: string | null,
  numbers: (number | FishingNumber | null)[],
  dates: (string | null)[],
): FishingGrounding {
  const claims = toClaims(numbers);
  const dateCheck = groundDates(text, quote, dates);

  const haystack = text ?? quote ?? null;
  const basis: FishingGrounding['basis'] = text ? 'document' : quote ? 'quote' : 'none';

  if (!blocks || blocks.length === 0 || !subject) {
    // Without rows we can still say whether the numbers appear at all, which
    // is weak and is scored as weak.
    const expanded = haystack ? expandCompressedRanges(haystack) : '';
    const set = new Set(haystack ? words(expanded) : []);
    // Same field-aware rule, against the whole document instead of one row.
    const whole = { set, ...classifyNumbers(expanded) };
    return {
      basis,
      nameMatch: null,
      nameTokens: distinctiveNameTokens(subject).length,
      rowText: null,
      numbersFound: claims.filter((c) => claimMet(whole, c)).map((c) => c.label),
      numbersMissing: claims.filter((c) => !claimMet(whole, c)).map((c) => c.label),
      datesFound: dateCheck.found,
      datesMissing: dateCheck.missing,
    };
  }

  // The row that names this subject, preferring one that also carries the
  // numbers -- so a page naming a water twice is judged on the mention that
  // actually states the rule.
  let best = 0;
  let bestText: string | null = null;
  let bestFound: string[] = [];
  // Hoisted: these depend on the subject, not the block, but nameMatchScore
  // recomputed all three on every one of up to 5000 blocks.
  const parts = usefulNameTokens(subject);
  const main = distinctiveNameTokens(subject);
  const quals = parts.filter((t) => QUALIFIER.test(t));
  const index = blockIndex(blocks);

  // PASS 1 -- rows that name the subject THEMSELVES, judged on their own
  // numbers. Name and number must come from the same row.
  //
  // A creel table's rows are undated, so headingFor hands every row the row
  // above it as a "heading" (it walks back to the nearest block carrying no
  // date, which is right for hunting and wrong here). Without this pass, a
  // limit can be read off the species above or below while the name still
  // matches. The blind audit found five such escapes at 0.95, every one a
  // limit lifted from an adjacent row -- see autoapprove_audit.test.ts.
  let ownNumbered = false;
  for (let i = 0; i < index.length; i++) {
    const entry = index[i];
    const m = nameMatchScoreOwn(entry, main, quals, parts.length > 0);
    if (m < ROW_NAME_THRESHOLD) continue;
    const found = claims.filter((c) => claimMet(entry.own, c)).map((c) => c.label);
    if (m > best || (m === best && found.length > bestFound.length)) {
      best = m;
      bestFound = found;
      bestText = entry.context.trim().slice(0, 300);
      ownNumbered = entry.own.lengths.size > 0 || entry.own.counts.size > 0;
    }
  }

  // PASS 2 -- the genuine heading case.
  //
  // Georgia names a water in a heading and puts its limit in the row beneath:
  //
  //     Waters Creek                                   <- the name, no numbers
  //     Size limits: 22 inches for brown and rainbow    <- the numbers
  //
  // Pass 1 matches the heading and finds nothing on it, which would reject a
  // true rule. So fall through -- but ONLY when the matched row carries no
  // number of its own. That is what separates a heading from a species row: a
  // heading has nothing to lend, so there is no neighbour's limit to borrow.
  // "Striped Bass ... 15 inches ** 6" has its own numbers and never gets here.
  if (bestText === null || !ownNumbered) {
    let ctxBest = 0;
    let ctxFound: string[] = [];
    let ctxText: string | null = null;
    for (let i = 0; i < index.length; i++) {
      const entry = index[i];
      const m = nameMatchScoreIndexed(entry, main, quals, parts.length > 0);
      if (m < ROW_NAME_THRESHOLD) continue;
      const found = claims.filter((c) => claimMet(entry, c)).map((c) => c.label);
      if (m > ctxBest || (m === ctxBest && found.length > ctxFound.length)) {
        ctxBest = m;
        ctxFound = found;
        ctxText = entry.context.trim().slice(0, 300);
      }
    }
    // Keep whichever reading accounts for more of the claim; a tie goes to
    // pass 2, which is the one that found the row the heading introduces.
    if (ctxText !== null && (bestText === null || ctxFound.length >= bestFound.length)) {
      best = ctxBest;
      bestFound = ctxFound;
      bestText = ctxText;
    }
  }

  if (bestText === null) {
    // Nothing on the page looks like this subject at all.
    return {
      basis,
      nameMatch: 0,
      nameTokens: distinctiveNameTokens(subject).length,
      rowText: null,
      numbersFound: [],
      numbersMissing: claims.map((c) => c.label),
      datesFound: dateCheck.found,
      datesMissing: dateCheck.missing,
    };
  }

  return {
    basis,
    nameMatch: best,
    nameTokens: distinctiveNameTokens(subject).length,
    rowText: bestText,
    numbersFound: bestFound,
    numbersMissing: claims.map((c) => c.label).filter((l) => !bestFound.includes(l)),
    datesFound: dateCheck.found,
    datesMissing: dateCheck.missing,
  };
}

/**
 * Score a fishing rule, 0 to 1. 0.85 is the auto-approve gate.
 *
 *   named row carries every
 *     number, dates on page    -> up to 0.90
 *   a rule that asserts no
 *     numbers at all (gear or
 *     access only)             -> up to 0.90 if the row is named
 *   row found but a number
 *     is not on it             -> capped 0.30: the number is the rule
 *   no row names this subject  -> capped 0.40
 *   subject too vague to match -> capped 0.60
 *   quote only (a PDF)         -> capped 0.80
 *   a date not on the page     -> capped 0.30
 *   validation failed          -> capped 0.30
 */
export function scoreFishingRuleConfidence(
  row: ExtractedFishingRule,
  v: WindowValidation,
  g: FishingGrounding,
): number {
  let c = typeof (row as { confidence?: number }).confidence === 'number'
    ? Math.max(0, Math.min(1, (row as { confidence: number }).confidence))
    : 0.5;

  if (g.datesMissing.length > 0) {
    c = Math.min(c, 0.3);
  } else if (g.numbersMissing.length > 0) {
    // The number IS the rule. A limit we cannot find beside the thing it
    // limits is not a limit we can publish.
    c = Math.min(c, 0.3);
  } else if (g.basis === 'quote') {
    c = Math.min(c, 0.8);
  } else if (g.nameMatch === null) {
    c = Math.min(c, 0.5);
  } else if (g.nameMatch === 0) {
    c = Math.min(c, 0.4);
  } else if (g.nameTokens < 2) {
    c = Math.min(c, 0.6);
  } else if (g.basis === 'document' && g.nameMatch >= ROW_NAME_THRESHOLD) {
    c = Math.max(c, 0.9);
  } else {
    c = Math.min(c, 0.6);
  }

  if (!v.ok) c = Math.min(c, 0.3);
  if (!row.evidence?.quote) c = Math.min(c, 0.6);
  return Math.round(c * 100) / 100;
}
