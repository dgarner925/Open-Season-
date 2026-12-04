/**
 * The sentences On the Water speaks, as pure data.
 *
 * The mirror of src/features/home/sentences.ts: kept out of the component so
 * it can be tested without a renderer.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS ONE IS CAREFUL
 *
 * Hunting's headline says when a season opens. This one says what a river is
 * doing, and someone may be standing in it. Two rules follow, and both are
 * enforced by tests:
 *
 * 1. A MISSING READING NEVER PRODUCES A CONFIDENT SENTENCE. No gauge data,
 *    or no configured threshold, and the headline says so. It does not fall
 *    back to a cheerful default -- a default that reads as data is the worst
 *    defect this codebase has shipped, and it shipped five times in one
 *    feature.
 *
 * 2. THE WORDS ARE GUIDANCE, NOT A SAFETY RULING. "Fishable" describes the
 *    flow against a number someone configured for that gauge. It is not a
 *    claim that the water is safe, and nothing here should ever be phrased
 *    as one. The thresholds are editorial, the river is not.
 *
 * 3. A BAND IS A PUBLISHED FACT, NOT A FEELING. "Running low for the date"
 *    means below the 25th percentile of every daily mean USGS has recorded
 *    on that date at that gauge. See percentiles.ts for why that replaced an
 *    earlier draft that compared today's flow to the median as a ratio: the
 *    ratio's four cut-points would have been exactly the kind of invented
 *    threshold rule 2 exists to keep out.
 */
import { bandFor, type FlowBand, type FlowPercentiles } from './percentiles';


/** Which way the flow has moved over the last few hours. */
export type Trend = 'rising' | 'falling' | 'steady' | null;

export type FlowReading = {
  /** Discharge in cubic feet per second. Null when the gauge did not report. */
  cfs: number | null;
  /**
   * The flow at or below which this gauge is usually wadeable, as configured
   * for that gauge. Null when nobody has set one, which is not the same as
   * zero and must not be treated as one.
   */
  wadeableMax: number | null;
  trend: Trend;
};

/**
 * A headline in three parts, because the middle one is set in italic river
 * and the rest is not. Returning a single string would make the component
 * search it for the word to emphasise.
 */
export type ConditionSentence = {
  lead: string;
  emphasis: string;
  tail: string;
  /**
   * False when the sentence is reporting an absence rather than a condition.
   * The component uses it to drop the status pill, which would otherwise read
   * as a verdict the data does not support.
   */
  hasVerdict: boolean;
};

/** A usable discharge number, or null. */
function usableFlow(cfs: number | null): number | null {
  if (cfs === null || !Number.isFinite(cfs)) return null;
  // Some gauges report negative discharge where flow reverses. It is a real
  // reading and a meaningless one to wade against, so it is treated as no
  // reading rather than silently compared to a threshold.
  if (cfs < 0) return null;
  return cfs;
}

/** A usable threshold, or null. Zero and below are configuration mistakes. */
function usableThreshold(max: number | null): number | null {
  if (max === null || !Number.isFinite(max) || max <= 0) return null;
  return max;
}

/** 650 -> "650", 1250 -> "1,250". Deterministic, no locale lookup. */
export function formatCfs(cfs: number): string {
  // Rounded, except below ten where rounding destroys the number: a creek
  // with a median of 1.8 cfs must not read as "2".
  const n = Math.abs(cfs) >= 10 ? Math.round(cfs) : cfs;
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * The accent word for each band, and the pill.
 *
 * Deliberately NOT "fishable". That word is a claim about wading and belongs
 * only to a gauge whose threshold somebody set; see gauges.ts. These say
 * where the river sits against its own record, which is a different and
 * checkable thing.
 */
const BAND_PHRASE: Record<FlowBand, string> = {
  low: 'running low',
  normal: 'about normal',
  high: 'running high',
  'very-high': 'well above normal',
};

const BAND_PILL: Record<FlowBand | 'none', string | null> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  'very-high': 'Very high',
  none: null,
};

/**
 * The headline.
 *
 * `waterName` carries its own article: "The Hooch", "Smith Creek". The
 * sentence does not add one, because "The Smith Creek is fishable" is not
 * something anybody says.
 */
export function conditionSentence(
  waterName: string,
  reading: FlowReading,
  seasonal: FlowPercentiles | null = null,
): ConditionSentence {
  const name = (waterName ?? '').trim() || 'This water';
  const cfs = usableFlow(reading.cfs);
  const max = usableThreshold(reading.wadeableMax);

  // 1. Nothing came back. Say that, and say nothing else.
  if (cfs === null) {
    return { lead: '', emphasis: 'No reading', tail: ` from ${name}.`, hasVerdict: false };
  }

  // 2. No wadeable threshold -- which is every gauge but Buford Dam -- but
  //    the record knows what this river normally does on this date. Not
  //    "fishable": that is a claim about wading and this is not. What it can
  //    say is whether the river is where it usually is, which is the question
  //    somebody who does not already know the river is actually asking.
  //
  //    "for the date" rather than "for early December" because the longest
  //    water name in the catalogue plus the longest band would otherwise push
  //    the headline past the hero at its smallest size. The exact date and
  //    the figure are on the card, under the pill.
  if (max === null) {
    const band = bandFor(cfs, seasonal);
    if (band !== null) {
      return {
        lead: `${name} is `,
        emphasis: BAND_PHRASE[band],
        tail: ' for the date.',
        hasVerdict: true,
      };
    }
    // 3. A number and nothing to compare it against: no threshold, and no
    //    published record long enough to be worth anything. Report the fact
    //    and stop. This is what every gauge outside Georgia said before the
    //    percentiles arrived, and it is still right when they are missing.
    return { lead: `${name} is running `, emphasis: `${formatCfs(cfs)} cfs`, tail: '.', hasVerdict: false };
  }

  const ratio = cfs / max;

  // 4. Above the threshold.
  if (ratio > 1) {
    return reading.trend === 'falling'
      ? { lead: `${name} is `, emphasis: 'dropping', tail: '.', hasVerdict: true }
      : { lead: `${name} is `, emphasis: 'blown out', tail: '.', hasVerdict: true };
  }

  // 5. Within a tenth of it. Close enough that "fishable" would be overclaiming.
  if (ratio > 0.9) {
    return { lead: `${name} is `, emphasis: 'near the top', tail: '.', hasVerdict: true };
  }

  // 6. Comfortably under, but climbing.
  if (reading.trend === 'rising') {
    return { lead: `${name} is `, emphasis: 'on the rise', tail: '.', hasVerdict: true };
  }

  // 7. Comfortably under.
  return { lead: `${name} is `, emphasis: 'fishable', tail: '.', hasVerdict: true };
}

/** The whole sentence as one string, for accessibility labels and tests. */
export function sentenceText(s: ConditionSentence): string {
  return `${s.lead}${s.emphasis}${s.tail}`;
}

/**
 * The status pill beside the flow: "Wadeable", "Near the top", "High".
 *
 * Null when there is nothing to claim, which is the same condition that makes
 * the headline verdict-free. Kept in step with it by construction rather than
 * by two sets of thresholds that can drift.
 */
export function flowStatus(
  reading: FlowReading,
  seasonal: FlowPercentiles | null = null,
): string | null {
  const cfs = usableFlow(reading.cfs);
  if (cfs === null) return null;
  const max = usableThreshold(reading.wadeableMax);
  if (max === null) {
    // Same precedence as the headline, and for the same reason: one function
    // decides the band so the pill cannot say something the sentence does
    // not. 'High' means two different things across the two paths -- above
    // the wadeable threshold, and above the 75th percentile -- which is
    // tolerable because only one path can ever fire for a given gauge.
    return BAND_PILL[bandFor(cfs, seasonal) ?? 'none'];
  }
  const ratio = cfs / max;
  if (ratio > 1) return 'High';
  if (ratio > 0.9) return 'Near the top';
  return 'Wadeable';
}

/**
 * The caption under the pill: the figure the verdict was measured against.
 *
 * "High for the date" is a claim, and a claim with its own yardstick beside
 * it is one somebody can check. The years are there for the same reason -- a
 * median over 95 years and one over 11 deserve different amounts of trust,
 * and the card is the only place that can say which this is.
 */
export function seasonalCaption(seasonal: FlowPercentiles | null): string | null {
  if (!seasonal) return null;
  const median = seasonal.p50 >= 10 ? Math.round(seasonal.p50) : seasonal.p50;
  return `${seasonal.label} median ${formatCfs(median)} cfs · ${seasonal.years} yr`;
}

/**
 * The headline steps down as it lengthens, so a short river name and a long
 * one both read as one object.
 *
 * Its own thresholds rather than hunting's: IM Fell English runs narrower
 * than Archivo at the same point size, so it fits more characters per line,
 * and the mockup sets the headline at 37 where hunting's sits at 44.
 */
export function otwHeadlineSize(sentence: string): number {
  if (sentence.length <= 26) return 37;
  if (sentence.length <= 44) return 31;
  return 26;
}
