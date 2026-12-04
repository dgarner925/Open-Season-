/**
 * Is this river high or low for the time of year?
 *
 * ---------------------------------------------------------------------------
 * WHY THIS EXISTS: THE WORD GEORGIA GETS AND NOBODY ELSE DOES
 *
 * gauges.ts refuses to invent a wadeable threshold, for good reasons set out
 * in its own header. The consequence is that Buford Dam Tailwater can say
 * "The Hooch is fishable." and the other four hundred gauges can only say
 * "The Yellowstone is running 2,410 cfs." -- true, and nearly useless to
 * somebody who does not already know what 2,410 means on that river.
 *
 * This module supplies the missing half WITHOUT inventing anything, because
 * USGS publishes the comparison itself: for every gauge and every calendar
 * day, the distribution of every daily mean flow ever recorded on that day.
 *
 *     below p25    lower than it ran on three days in four, for this date
 *     p25 to p75   the middle half of the record
 *     p75 to p95   higher than it ran on three days in four
 *     above p95    higher than it ran on nineteen days in twenty
 *
 * Four bands, four published numbers per gauge per date, no judgement in
 * between. It is the classification USGS WaterWatch uses, with one forced
 * substitution: the statistics service accepts statTypeCd=p90 and returns
 * that column EMPTY on every gauge probed, while p05 through p80 and p95 all
 * carry numbers. So the top boundary is the 95th percentile rather than the
 * 90th -- which is the better line anyway. Above p95 is the top one day in
 * twenty, which is blown-out water; above p90 would have been one day in ten,
 * which is a good Thursday.
 *
 * SOME GAUGES GET THREE BANDS, NOT FOUR. USGS withholds p95 where a date has
 * fewer than twenty years behind it -- the 95th of nineteen numbers is not a
 * number -- which is 51 of the 408 gauges, all of them 10 to 18 years old.
 * There p95 is null and the top band is simply "above p75". The sentence
 * those gauges say is still exactly true: "running high for the date" means
 * higher than three days in four, whether or not a flood line exists above
 * it. Only the "well above normal" refinement is lost. Requiring p95 instead
 * would have cost all 51 their verdict, which is how it worked by accident
 * for a while: see the note on parse in make_gauge_percentiles.py.
 *
 * THE DRAFT THAT WAS WRONG, recorded because it was tempting: compare today's
 * flow to the MEDIAN alone, as a ratio, with bands at 0.5, 0.8, 1.25 and 2.5.
 * Those four numbers would have been precisely the invented thresholds this
 * feature exists to avoid -- on a spring-fed river 0.8x median is a drought
 * and on a flashy one it is Tuesday. Percentiles make every boundary a fact
 * about that gauge.
 *
 * ---------------------------------------------------------------------------
 * WHAT IS REFUSED, AND WHY EACH REFUSAL IS THERE
 *
 * No row for the gauge        -> null. 18 of the 408 have too short a record
 *                                for USGS to publish daily statistics at all,
 *                                and one more is tidal (below).
 * Fewer than MIN_YEARS years  -> null. A median over three years is not a
 *                                median, and a confident sentence built on
 *                                one is the worst thing this could ship.
 * Top of the record is zero   -> null. A gauge whose record is dry nineteen
 *                                days in twenty has no "normal" to be high
 *                                or low against.
 * Percentiles out of order    -> null. p25 > p50 cannot happen in a correct
 *                                row, so it means the row was parsed wrong,
 *                                and a wrong band is worse than no band.
 * A record that runs backwards -> null. St. Johns River at Jacksonville has a
 *                                NEGATIVE 25th percentile on most dates: the
 *                                daily mean discharge genuinely reverses,
 *                                because the tide is bigger than the river.
 *                                A correct record of a gauge this comparison
 *                                cannot speak about -- an instantaneous
 *                                reading taken mid-ebb would band "very high"
 *                                on a flat calm day. One gauge in 338, found
 *                                by the audit test and not by reading it.
 * No flow reading             -> null, upstream: see usableFlow in
 *                                sentences.ts. A negative discharge (tidal
 *                                reversal) is already treated as no reading.
 *
 * Every one of those returns null, and null means the headline falls back to
 * the bare flow it printed before this module existed. Nothing degrades.
 */
import { GAUGE_PERCENTILES } from './gaugePercentiles';

/** Below this many years of record, no band is claimed. */
export const MIN_YEARS = 10;

export type FlowBand = 'low' | 'normal' | 'high' | 'very-high';

export type FlowPercentiles = {
  /** The month of the sampled date compared against, 1-12 -- not today's. */
  month: number;
  /** 5 or 20 -- the sampled day, not today. */
  day: number;
  /** "early December". Named from the SAMPLE, so the label cannot overclaim. */
  label: string;
  p25: number;
  p50: number;
  p75: number;
  /**
   * NULL on the 51 gauges with under twenty years of record, where USGS
   * publishes no 95th percentile. Those get three bands, not four.
   */
  p95: number | null;
  /** Years of record behind the thinnest sampled date for this gauge. */
  years: number;
};

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Days before each month in a common year. Feb 29 folds onto Feb 28. */
const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const YEAR_DAYS = 365;

/**
 * The 24 sampled dates, in the order the generated strings store them: the
 * 5th and the 20th of each month.
 *
 * Two a month rather than all 366, because the full table is six hundred
 * thousand numbers for a comparison whose output is one of four words. Every
 * stored number is a real published percentile for a real date, and the worst
 * case is a comparison seven days out of season -- which matters in snowmelt
 * country and is why this is not one figure per month.
 */
export const SAMPLE_DAYS = [5, 20] as const;
export const SAMPLE_COUNT = 24;

function dayOfYear(month: number, day: number): number {
  return MONTH_START[month - 1] + Math.min(day, DAYS_IN_MONTH[month - 1]);
}

/**
 * Which of the 24 sampled dates is nearest, as an index into the stored row.
 *
 * Circular, so December compares against January where January is nearer.
 * On an exact tie the PAST sample wins -- what the river has already been
 * doing this month is the more natural reference than what it will do next
 * month, and the rule has to be deterministic either way.
 */
export function sampleIndexFor(date: Date): number {
  const today = dayOfYear(date.getMonth() + 1, date.getDate());
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  let bestIsPast = false;
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const month = Math.floor(i / 2) + 1;
    const day = SAMPLE_DAYS[i % 2];
    const doy = dayOfYear(month, day);
    const ahead = (doy - today + YEAR_DAYS) % YEAR_DAYS;
    const behind = (today - doy + YEAR_DAYS) % YEAR_DAYS;
    const distance = Math.min(ahead, behind);
    const isPast = behind <= ahead;
    if (distance < bestDistance || (distance === bestDistance && isPast && !bestIsPast)) {
      bestIndex = i;
      bestDistance = distance;
      bestIsPast = isPast;
    }
  }
  return bestIndex;
}

/** "early December" / "late December", from the sample's own date. */
export function sampleLabel(index: number): string {
  const month = MONTHS[Math.floor(index / 2)];
  return `${index % 2 === 0 ? 'early' : 'late'} ${month}`;
}

/**
 * The parsed rows, built on first use and kept.
 *
 * The generated file stores one STRING per gauge rather than 96 numbers,
 * because 408 string literals are a great deal cheaper for the engine to
 * parse at startup than forty thousand number tokens -- and all but one of
 * them is never looked at in a session. Parsing is therefore per gauge, on
 * demand, and memoised here.
 *
 * A row that fails to parse is cached as null, so a malformed entry costs one
 * attempt rather than one per render.
 */
export type PercentileRow = { years: number; dates: ((number | null)[] | null)[] };
const parsed = new Map<string, PercentileRow | null>();

/**
 * One gauge's stored row: `"95|745,900,1100,1400;684,...;"`.
 *
 * The FOURTH field of a group may be empty -- `"745,900,1100,"` -- on a gauge
 * USGS publishes no 95th percentile for. It parses to null, not to zero: a
 * zero there would band every trickle as very high. The first three are
 * required, and a group missing any of them is no date at all.
 *
 * Exported so the parse and the classification can be tested against rows
 * nobody has to go and find in the real file -- a thin record, a dry river,
 * a row with its percentiles out of order. The generator never emits those,
 * which is exactly why the guards against them need their own test.
 */
export function parseRow(raw: string | null | undefined): PercentileRow | null {
  if (!raw) return null;
  const bar = raw.indexOf('|');
  if (bar < 1) return null;
  const years = Number(raw.slice(0, bar));
  if (!Number.isFinite(years) || years < 0) return null;
  const groups = raw.slice(bar + 1).split(';');
  if (groups.length !== SAMPLE_COUNT) return null;
  return {
    years,
    dates: groups.map((group) => {
      if (!group) return null;
      const fields = group.split(',');
      if (fields.length !== 4) return null;
      const required = fields.slice(0, 3).map(Number);
      if (required.some((v, i) => !fields[i] || !Number.isFinite(v))) return null;
      const top = fields[3] ? Number(fields[3]) : null;
      if (top !== null && !Number.isFinite(top)) return null;
      return [...required, top];
    }),
  };
}

function rowFor(siteNo: string): PercentileRow | null {
  const cached = parsed.get(siteNo);
  if (cached !== undefined) return cached;
  const row = parseRow(GAUGE_PERCENTILES[siteNo]);
  parsed.set(siteNo, row);
  return row;
}

/**
 * What the record says a gauge normally does around `date`, or null.
 *
 * Null is a real and common answer -- see the refusals in the header -- and
 * every caller must treat it as "say nothing extra" rather than as a zero.
 */
export function percentilesFromRow(
  row: PercentileRow | null,
  date: Date,
): FlowPercentiles | null {
  if (!row || row.years < MIN_YEARS) return null;

  const index = sampleIndexFor(date);
  const values = row.dates[index];
  if (!values) return null;
  const [p25, p50, p75, p95] = values;
  if (p25 === null || p50 === null || p75 === null) return null;

  // A dry record has no normal to be high or low against, and an out-of-order
  // row means the parse was wrong rather than the river being strange. The
  // top of the record is p95 where there is one and p75 otherwise, because a
  // gauge with no p95 published is still a real gauge.
  if (!((p95 ?? p75) > 0)) return null;
  if (!(p25 <= p50 && p50 <= p75)) return null;
  if (p95 !== null && !(p75 <= p95)) return null;
  // A record that runs backwards is a tidal gauge, not a corrupt row. See the
  // refusal list in the header: the tide decides the reading, so no band.
  if (p25 < 0) return null;

  return {
    month: Math.floor(index / 2) + 1,
    day: SAMPLE_DAYS[index % 2],
    label: sampleLabel(index),
    p25,
    p50,
    p75,
    p95,
    years: row.years,
  };
}

/** The same, for a gauge in the generated file. Parsed once per gauge. */
export function percentilesFor(
  siteNo: string | null | undefined,
  date: Date,
): FlowPercentiles | null {
  if (!siteNo) return null;
  return percentilesFromRow(rowFor(siteNo), date);
}

/**
 * Which band a flow falls in. Boundaries are inclusive upward, so a flow
 * exactly at p25 is normal rather than low: the band means "below the
 * quarter", not "at or below it".
 *
 * With no p95 published there is no very-high band, and everything above p75
 * is high. That is the honest reading rather than a degraded one -- the
 * claim "higher than it ran on three days in four" needs only p75.
 */
export function bandFor(cfs: number | null, p: FlowPercentiles | null): FlowBand | null {
  if (p === null) return null;
  if (cfs === null || !Number.isFinite(cfs) || cfs < 0) return null;
  if (cfs < p.p25) return 'low';
  if (cfs <= p.p75) return 'normal';
  if (p.p95 === null || cfs <= p.p95) return 'high';
  return 'very-high';
}

// The wording for a band -- the headline, the pill and the caption -- lives
// in sentences.ts with every other sentence this screen says. This module
// stops at the classification, which is the part that is a fact.
