import { describe, expect, it } from 'vitest';
import {
  conditionSentence,
  flowStatus,
  formatCfs,
  otwHeadlineSize,
  seasonalCaption,
  sentenceText,
  type FlowReading,
} from './sentences';
import { bandFor, parseRow, percentilesFromRow, SAMPLE_COUNT } from './percentiles';

const HOOCH = 'The Hooch';
/** A gauge with a configured threshold, so the verdict branches are reachable. */
const reading = (cfs: number | null, trend: FlowReading['trend'] = 'steady'): FlowReading => ({
  cfs,
  wadeableMax: 1000,
  trend,
});

const say = (name: string, r: FlowReading) => sentenceText(conditionSentence(name, r));

describe('formatCfs', () => {
  it('groups thousands', () => {
    expect(formatCfs(650)).toBe('650');
    expect(formatCfs(1250)).toBe('1,250');
    expect(formatCfs(12500)).toBe('12,500');
    expect(formatCfs(1250000)).toBe('1,250,000');
  });

  it('rounds to whole cfs, because a gauge reports more precision than matters', () => {
    expect(formatCfs(649.6)).toBe('650');
    expect(formatCfs(10.4)).toBe('10');
  });

  it('stops rounding below ten, where rounding destroys the number', () => {
    // It used to round everything, so a creek running 0.2 cfs read as "0 cfs"
    // -- a dry bed, which is a different claim about the water. The threshold
    // is where a whole number stops carrying the magnitude.
    expect(formatCfs(0.2)).toBe('0.2');
    expect(formatCfs(1.8)).toBe('1.8');
    expect(formatCfs(9.6)).toBe('9.6');
  });
});

describe('a missing reading never becomes a confident sentence', () => {
  it('says so when the gauge did not report', () => {
    expect(say(HOOCH, reading(null))).toBe('No reading from The Hooch.');
    expect(conditionSentence(HOOCH, reading(null)).hasVerdict).toBe(false);
  });

  it.each([
    ['NaN', NaN],
    ['Infinity', Infinity],
  ])('treats %s as no reading rather than comparing it', (_label, cfs) => {
    expect(conditionSentence(HOOCH, reading(cfs)).hasVerdict).toBe(false);
    expect(say(HOOCH, reading(cfs))).toBe('No reading from The Hooch.');
  });

  it('treats reversed flow as no reading, not as a very low one', () => {
    // A negative discharge is a real reading at some gauges and a meaningless
    // one to wade against. The bug this prevents is -50 cfs reading as
    // "fishable" because it is comfortably under the threshold.
    expect(say(HOOCH, reading(-50))).toBe('No reading from The Hooch.');
    expect(flowStatus(reading(-50))).toBeNull();
  });

  it('reports the number but passes no judgement when no threshold is configured', () => {
    const r: FlowReading = { cfs: 650, wadeableMax: null, trend: 'steady' };
    expect(say(HOOCH, r)).toBe('The Hooch is running 650 cfs.');
    expect(conditionSentence(HOOCH, r).hasVerdict).toBe(false);
    expect(flowStatus(r)).toBeNull();
  });

  it.each([
    ['zero', 0],
    ['negative', -100],
  ])('treats a %s threshold as unconfigured, not as a real limit', (_label, wadeableMax) => {
    const r: FlowReading = { cfs: 650, wadeableMax, trend: 'steady' };
    // The bug this prevents: a threshold of 0 makes every reading "blown out".
    expect(conditionSentence(HOOCH, r).hasVerdict).toBe(false);
    expect(flowStatus(r)).toBeNull();
  });
});

describe('the verdicts', () => {
  it('is fishable comfortably under the threshold', () => {
    expect(say(HOOCH, reading(650))).toBe('The Hooch is fishable.');
  });

  it('is on the rise when climbing from under it', () => {
    expect(say(HOOCH, reading(650, 'rising'))).toBe('The Hooch is on the rise.');
  });

  it('is near the top within a tenth of it, rather than overclaiming', () => {
    expect(say(HOOCH, reading(950))).toBe('The Hooch is near the top.');
    // The boundary: 900 is exactly 0.9 and still fishable.
    expect(say(HOOCH, reading(900))).toBe('The Hooch is fishable.');
    expect(say(HOOCH, reading(901))).toBe('The Hooch is near the top.');
  });

  it('is blown out above it', () => {
    expect(say(HOOCH, reading(1800))).toBe('The Hooch is blown out.');
    // The boundary: exactly at the threshold is not above it.
    expect(say(HOOCH, reading(1000))).toBe('The Hooch is near the top.');
    expect(say(HOOCH, reading(1001))).toBe('The Hooch is blown out.');
  });

  it('is dropping when high but falling', () => {
    expect(say(HOOCH, reading(1800, 'falling'))).toBe('The Hooch is dropping.');
  });

  it('does not call a falling river "dropping" when it is already low', () => {
    // "Dropping" is news only when it is coming back from high.
    expect(say(HOOCH, reading(650, 'falling'))).toBe('The Hooch is fishable.');
  });
});

describe('the pill agrees with the headline', () => {
  it.each([
    [650, 'Wadeable'],
    [950, 'Near the top'],
    [1800, 'High'],
  ])('%d cfs reads as %s', (cfs, expected) => {
    expect(flowStatus(reading(cfs))).toBe(expected);
  });

  it('is null exactly when the headline has no verdict', () => {
    const cases: FlowReading[] = [
      reading(null),
      reading(-50),
      { cfs: 650, wadeableMax: null, trend: 'steady' },
      { cfs: 650, wadeableMax: 0, trend: 'steady' },
      reading(650),
      reading(1800),
    ];
    for (const r of cases) {
      expect(flowStatus(r) === null).toBe(conditionSentence(HOOCH, r).hasVerdict === false);
    }
  });
});

describe('the sentence is built for italics', () => {
  it('splits so the component never has to search for the word to emphasise', () => {
    const s = conditionSentence(HOOCH, reading(650));
    expect(s.lead).toBe('The Hooch is ');
    expect(s.emphasis).toBe('fishable');
    expect(s.tail).toBe('.');
    expect(sentenceText(s)).toBe('The Hooch is fishable.');
  });

  it('never leaves the emphasis empty, or the headline loses its accent word', () => {
    const cases: FlowReading[] = [
      reading(null),
      reading(650),
      reading(950),
      reading(1800),
      reading(1800, 'falling'),
      reading(650, 'rising'),
      { cfs: 650, wadeableMax: null, trend: null },
    ];
    for (const r of cases) {
      expect(conditionSentence(HOOCH, r).emphasis.length).toBeGreaterThan(0);
    }
  });
});

describe('the water name carries its own article', () => {
  it('does not prepend one, because "The Smith Creek" is not a thing anyone says', () => {
    expect(say('Smith Creek', reading(650))).toBe('Smith Creek is fishable.');
    expect(say(HOOCH, reading(650))).toBe('The Hooch is fishable.');
  });

  it.each([
    ['empty', ''],
    ['whitespace', '   '],
  ])('falls back to a neutral subject for a %s name', (_label, name) => {
    expect(say(name, reading(650))).toBe('This water is fishable.');
  });
});

describe('otwHeadlineSize', () => {
  it('steps down as the sentence lengthens', () => {
    expect(otwHeadlineSize('The Hooch is fishable.')).toBe(37);
    expect(otwHeadlineSize('Smith Creek Delayed Harvest is fishable.')).toBe(31);
    expect(otwHeadlineSize('No reading from the Chattahoochee below Buford Dam.')).toBe(26);
  });

  it('is monotonic -- a longer sentence never gets a bigger size', () => {
    let last = Infinity;
    for (let n = 1; n <= 80; n++) {
      const size = otwHeadlineSize('x'.repeat(n));
      expect(size).toBeLessThanOrEqual(last);
      last = size;
    }
  });
});

/**
 * The band sentences: what forty-nine states say instead of "fishable".
 *
 * Only Buford Dam Tailwater has a wadeable threshold, so everywhere else the
 * headline used to report a bare number. These are the sentences that
 * replaced it, and the first test in this block is the one that matters most:
 * Georgia's wording did not change.
 */
describe('a seasonal band gives a verdict where no threshold exists', () => {
  const flat = (p25: number, p50: number, p75: number, p95: number | null, years = 71) =>
    percentilesFromRow(
      parseRow(
        `${years}|${Array.from({ length: SAMPLE_COUNT }, () => `${p25},${p50},${p75},${p95 ?? ''}`).join(';')}`,
      ),
      new Date(2026, 11, 5),
    );

  const SEASONAL = flat(625, 948, 1420, 4950)!;
  const noThreshold = (cfs: number | null): FlowReading => ({ cfs, wadeableMax: null, trend: 'steady' });
  const band = (cfs: number | null) =>
    sentenceText(conditionSentence('The Yellowstone', noThreshold(cfs), SEASONAL));

  it('leaves a gauge with a threshold exactly as it was', () => {
    // THE REGRESSION GUARD. Buford Dam is the one gauge anybody set a number
    // for, it is the one screen David has looked at, and a seasonal band must
    // not quietly take over its headline. The threshold is a claim about
    // WADING; the band is a claim about the river against its own record.
    // They are not interchangeable and the threshold wins.
    const withThreshold: FlowReading = { cfs: 650, wadeableMax: 1000, trend: 'steady' };
    expect(sentenceText(conditionSentence(HOOCH, withThreshold, SEASONAL))).toBe(
      'The Hooch is fishable.',
    );
    expect(flowStatus(withThreshold, SEASONAL)).toBe('Wadeable');
  });

  it('says low below the quarter', () => {
    expect(band(400)).toBe('The Yellowstone is running low for the date.');
  });

  it('says about normal through the middle half', () => {
    expect(band(948)).toBe('The Yellowstone is about normal for the date.');
    expect(band(1420)).toBe('The Yellowstone is about normal for the date.');
  });

  it('says high above the three-quarter mark', () => {
    expect(band(2000)).toBe('The Yellowstone is running high for the date.');
  });

  it('says well above normal past the ninety-fifth', () => {
    expect(band(8000)).toBe('The Yellowstone is well above normal for the date.');
  });

  it('never says fishable, because a band is not a claim about wading', () => {
    for (const cfs of [100, 700, 948, 2000, 8000, 90000]) {
      expect(band(cfs)).not.toContain('fishable');
      expect(band(cfs)).not.toContain('blown out');
      expect(band(cfs)).not.toContain('wadeable');
    }
  });

  it('counts as a verdict, so the screen treats it as one', () => {
    expect(conditionSentence('The Yellowstone', noThreshold(400), SEASONAL).hasVerdict).toBe(true);
  });

  it('falls back to the bare flow when there is no record', () => {
    // What every gauge outside Georgia said before this existed, and still
    // the right answer for the 30-odd gauges USGS publishes no statistics
    // for. Nothing degrades to a guess.
    expect(sentenceText(conditionSentence('The Yellowstone', noThreshold(2410), null))).toBe(
      'The Yellowstone is running 2,410 cfs.',
    );
    expect(flowStatus(noThreshold(2410), null)).toBeNull();
  });

  it('still refuses to speak when the gauge said nothing', () => {
    expect(band(null)).toBe('No reading from The Yellowstone.');
    expect(flowStatus(noThreshold(null), SEASONAL)).toBeNull();
  });

  it('refuses a record too thin to mean anything, headline and pill together', () => {
    const thin = flat(625, 948, 1420, 4950, 4);
    expect(thin).toBeNull();
    expect(sentenceText(conditionSentence('The Yellowstone', noThreshold(400), thin))).toBe(
      'The Yellowstone is running 400 cfs.',
    );
    expect(flowStatus(noThreshold(400), thin)).toBeNull();
  });

  it('keeps the pill in step with the headline on every band', () => {
    // One function decides the band, so these cannot drift -- but the pill
    // and the headline are read together, and a card saying "High" under a
    // headline saying normal is the kind of thing nobody reports and
    // everybody notices.
    const pairs: [number, string, string][] = [
      [400, 'running low', 'Low'],
      [948, 'about normal', 'Normal'],
      [2000, 'running high', 'High'],
      [8000, 'well above normal', 'Very high'],
    ];
    for (const [cfs, phrase, pill] of pairs) {
      expect(band(cfs)).toContain(phrase);
      expect(flowStatus(noThreshold(cfs), SEASONAL)).toBe(pill);
      expect(bandFor(cfs, SEASONAL)).not.toBeNull();
    }
  });

  it('still says high, not nothing, on a gauge with no 95th percentile', () => {
    // 51 gauges have under twenty years of record, so USGS publishes no p95
    // for them and the top band is simply "above p75". The wording does not
    // change and does not hedge: the claim needs only p75 to be true.
    const three = flat(120, 240, 495, null, 18)!;
    const say = (cfs: number) =>
      sentenceText(conditionSentence('The Yellowstone', noThreshold(cfs), three));
    expect(say(100)).toBe('The Yellowstone is running low for the date.');
    expect(say(240)).toBe('The Yellowstone is about normal for the date.');
    expect(say(50000)).toBe('The Yellowstone is running high for the date.');
    expect(flowStatus(noThreshold(50000), three)).toBe('High');
    expect(say(50000)).not.toContain('well above');
  });

  it('fits the hero at its smallest size, for the longest name in the catalogue', () => {
    // "The South Fork Cumberland" is the longest water name generated, and
    // "well above normal" is the longest band. If this pair fits, all of them
    // do -- and it is why the tail reads "for the date" rather than "for
    // early December", which pushed it over.
    const worst = sentenceText(
      conditionSentence('The South Fork Cumberland', noThreshold(8000), SEASONAL),
    );
    expect(worst.length).toBeLessThanOrEqual(64);
    expect(otwHeadlineSize(worst)).toBeGreaterThanOrEqual(26);
  });
});

describe('seasonalCaption', () => {
  const p = percentilesFromRow(
    parseRow(`71|${Array.from({ length: SAMPLE_COUNT }, () => '625,948,1420,4950').join(';')}`),
    new Date(2026, 11, 5),
  );

  it('prints the figure the verdict was measured against, and the record behind it', () => {
    expect(seasonalCaption(p)).toBe('early December median 948 cfs · 71 yr');
  });

  it('groups thousands', () => {
    const big = percentilesFromRow(
      parseRow(`80|${Array.from({ length: SAMPLE_COUNT }, () => '9000,12400,20400,36900').join(';')}`),
      new Date(2026, 11, 5),
    );
    expect(seasonalCaption(big)).toBe('early December median 12,400 cfs · 80 yr');
  });

  it('keeps a small creek\'s median off the floor', () => {
    const creek = percentilesFromRow(
      parseRow(`30|${Array.from({ length: SAMPLE_COUNT }, () => '0.4,1.8,4.2,19').join(';')}`),
      new Date(2026, 11, 5),
    );
    expect(seasonalCaption(creek)).toBe('early December median 1.8 cfs · 30 yr');
  });

  it('says nothing without a record', () => {
    expect(seasonalCaption(null)).toBeNull();
  });
});
