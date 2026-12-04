/**
 * The seasonal comparison: its date arithmetic, its parse, and its refusals.
 *
 * Tested against rows written here rather than rows from the generated file,
 * because the generator never emits a thin record, a dry river or a row with
 * its percentiles out of order -- which is exactly why the guards against
 * those need a test of their own. gaugePercentiles.test.ts audits the real
 * data; this audits the rules.
 */
import { describe, expect, it } from 'vitest';
import {
  MIN_YEARS,
  SAMPLE_COUNT,
  bandFor,
  parseRow,
  percentilesFromRow,
  sampleIndexFor,
  sampleLabel,
} from './percentiles';

/**
 * A row whose 24 dates all carry the same four numbers, for clarity.
 *
 * p95 null emits an empty fourth field, which is how the generator writes a
 * gauge USGS publishes no 95th percentile for.
 */
function flatRow(
  years: number,
  p25: number,
  p50: number,
  p75: number,
  p95: number | null,
): string {
  const group = `${p25},${p50},${p75},${p95 ?? ''}`;
  return `${years}|${Array.from({ length: SAMPLE_COUNT }, () => group).join(';')}`;
}

const DEC_5 = new Date(2026, 11, 5);
const ROW = parseRow(flatRow(71, 625, 948, 1420, 4950));

describe('sampleIndexFor', () => {
  it('is in range for every day of a leap year', () => {
    const d = new Date(2024, 0, 1);
    for (let i = 0; i < 366; i++) {
      const index = sampleIndexFor(d);
      expect(index, d.toDateString()).toBeGreaterThanOrEqual(0);
      expect(index, d.toDateString()).toBeLessThan(SAMPLE_COUNT);
      d.setDate(d.getDate() + 1);
    }
  });

  it('really picks the nearest sampled date, every day of the year', () => {
    // The property, not a handful of cases: no other sample may be strictly
    // closer on the calendar than the one chosen. Written this way because
    // the circular arithmetic across the year boundary is the part most
    // likely to be wrong, and it is wrong on about ten days a year or none.
    const monthStart = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    const daysIn = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const doyOf = (m: number, day: number) => monthStart[m - 1] + Math.min(day, daysIn[m - 1]);

    const d = new Date(2026, 0, 1);
    for (let i = 0; i < 365; i++) {
      const today = doyOf(d.getMonth() + 1, d.getDate());
      const chosen = sampleIndexFor(d);
      const distance = (index: number) => {
        const doy = doyOf(Math.floor(index / 2) + 1, index % 2 === 0 ? 5 : 20);
        const gap = Math.abs(doy - today);
        return Math.min(gap, 365 - gap);
      };
      const best = distance(chosen);
      for (let j = 0; j < SAMPLE_COUNT; j++) {
        expect(distance(j), `${d.toDateString()} chose ${sampleLabel(chosen)}`).toBeGreaterThanOrEqual(best);
      }
      expect(best, d.toDateString()).toBeLessThanOrEqual(8);
      d.setDate(d.getDate() + 1);
    }
  });

  it('compares New Year against January and New Year\'s Eve against December', () => {
    // The year boundary, stated outright. January 1st is four days from
    // January 5th and twelve from December 20th.
    expect(sampleLabel(sampleIndexFor(new Date(2026, 0, 1)))).toBe('early January');
    // December 31st is eleven days past December 20th and five short of
    // January 5th, so it looks forward.
    expect(sampleLabel(sampleIndexFor(new Date(2026, 11, 31)))).toBe('early January');
  });

  it('breaks an exact tie toward the date already past', () => {
    // June 13th: eight days after June 5th, seven before June 20th -- no tie.
    expect(sampleLabel(sampleIndexFor(new Date(2026, 5, 13)))).toBe('late June');
    // June 12th and 13th straddle it; the 12th is seven and eight, so early.
    expect(sampleLabel(sampleIndexFor(new Date(2026, 5, 12)))).toBe('early June');
    // December 28th is eight past the 20th and eight short of January 5th.
    // The rule is: the one already behind us, because what the river has been
    // doing is the more natural reference than what it will do next month.
    expect(sampleLabel(sampleIndexFor(new Date(2026, 11, 28)))).toBe('late December');
  });

  it('folds February 29th onto the 28th rather than falling off the table', () => {
    // The sampled dates live in a common-year calendar, so a leap day has to
    // fold somewhere. Folded onto the 28th it is five days from March 5th and
    // eight from February 20th, so it compares against early March -- which
    // is also the right answer on the merits, and the reason to assert the
    // outcome rather than the fold.
    expect(sampleLabel(sampleIndexFor(new Date(2024, 1, 29)))).toBe('early March');
    expect(sampleLabel(sampleIndexFor(new Date(2024, 1, 28)))).toBe('early March');
    expect(sampleLabel(sampleIndexFor(new Date(2024, 1, 24)))).toBe('late February');
  });
});

describe('sampleLabel', () => {
  it('names all 24 samples', () => {
    expect(sampleLabel(0)).toBe('early January');
    expect(sampleLabel(1)).toBe('late January');
    expect(sampleLabel(22)).toBe('early December');
    expect(sampleLabel(23)).toBe('late December');
  });
});

describe('parseRow', () => {
  it('reads a well-formed row', () => {
    const row = parseRow(flatRow(71, 625, 948, 1420, 4950));
    expect(row?.years).toBe(71);
    expect(row?.dates).toHaveLength(SAMPLE_COUNT);
    expect(row?.dates[0]).toEqual([625, 948, 1420, 4950]);
  });

  it('reads an empty group as a date with no published figures', () => {
    const groups = Array.from({ length: SAMPLE_COUNT }, () => '1,2,3,4');
    groups[5] = '';
    const row = parseRow(`40|${groups.join(';')}`);
    expect(row?.dates[5]).toBeNull();
    expect(row?.dates[4]).toEqual([1, 2, 3, 4]);
  });

  it('refuses a row with the wrong number of dates', () => {
    expect(parseRow('71|1,2,3,4')).toBeNull();
    expect(parseRow(`71|${Array.from({ length: 25 }, () => '1,2,3,4').join(';')}`)).toBeNull();
  });

  it('refuses a row with no years, or unreadable years', () => {
    expect(parseRow(`|${Array.from({ length: SAMPLE_COUNT }, () => '1,2,3,4').join(';')}`)).toBeNull();
    expect(parseRow(`x|${Array.from({ length: SAMPLE_COUNT }, () => '1,2,3,4').join(';')}`)).toBeNull();
  });

  it('drops a group that is not four numbers, keeping the rest', () => {
    const groups = Array.from({ length: SAMPLE_COUNT }, () => '1,2,3,4');
    groups[3] = '1,2,3';
    groups[4] = '1,2,oops,4';
    const row = parseRow(`40|${groups.join(';')}`);
    expect(row?.dates[3]).toBeNull();
    expect(row?.dates[4]).toBeNull();
    expect(row?.dates[5]).toEqual([1, 2, 3, 4]);
  });

  it('reads an empty fourth field as no published 95th percentile', () => {
    // THE CASE THAT COST 51 GAUGES. USGS withholds p95 where a date has
    // fewer than twenty years behind it, and the generator writes that as a
    // trailing empty field. It must parse to null -- not to zero, which
    // would band every trickle as very high, and not by rejecting the row,
    // which is what an earlier version did to every row of every such gauge.
    const row = parseRow(flatRow(18, 120, 240, 495, null));
    expect(row?.dates[0]).toEqual([120, 240, 495, null]);
  });

  it('still refuses a group missing one of the three required percentiles', () => {
    const groups = Array.from({ length: SAMPLE_COUNT }, () => '1,2,3,4');
    groups[2] = ',2,3,4';
    groups[3] = '1,,3,4';
    groups[4] = '1,2,,4';
    const row = parseRow(`40|${groups.join(';')}`);
    expect(row?.dates[2]).toBeNull();
    expect(row?.dates[3]).toBeNull();
    expect(row?.dates[4]).toBeNull();
    expect(row?.dates[5]).toEqual([1, 2, 3, 4]);
  });

  it('refuses nothing at all', () => {
    expect(parseRow(null)).toBeNull();
    expect(parseRow(undefined)).toBeNull();
    expect(parseRow('')).toBeNull();
  });
});

describe('percentilesFromRow refusals', () => {
  it('reads a usable row', () => {
    const p = percentilesFromRow(ROW, DEC_5);
    expect(p).not.toBeNull();
    expect(p!.label).toBe('early December');
    expect(p!.month).toBe(12);
    expect(p!.day).toBe(5);
    expect(p!.p50).toBe(948);
    expect(p!.years).toBe(71);
  });

  it('refuses a record thinner than MIN_YEARS', () => {
    // A median over three years is not a median, and the sentence it would
    // produce is indistinguishable from one over ninety.
    expect(percentilesFromRow(parseRow(flatRow(MIN_YEARS - 1, 1, 2, 3, 4)), DEC_5)).toBeNull();
    expect(percentilesFromRow(parseRow(flatRow(MIN_YEARS, 1, 2, 3, 4)), DEC_5)).not.toBeNull();
  });

  it('refuses a record that is dry nineteen days in twenty', () => {
    // Every percentile zero: there is no normal to be high or low against,
    // and the ratio-free band test would call any trickle "very high".
    expect(percentilesFromRow(parseRow(flatRow(80, 0, 0, 0, 0)), DEC_5)).toBeNull();
  });

  it('refuses percentiles that are out of order', () => {
    // p25 above p50 cannot happen in a correct row, so it means the row was
    // read wrong -- and a wrong band is worse than no band.
    expect(percentilesFromRow(parseRow(flatRow(80, 900, 500, 1400, 4000)), DEC_5)).toBeNull();
    expect(percentilesFromRow(parseRow(flatRow(80, 100, 500, 400, 4000)), DEC_5)).toBeNull();
    expect(percentilesFromRow(parseRow(flatRow(80, 100, 500, 4000, 400)), DEC_5)).toBeNull();
  });

  it('allows equal percentiles, which a steady tailwater really does have', () => {
    expect(percentilesFromRow(parseRow(flatRow(80, 500, 500, 500, 500)), DEC_5)).not.toBeNull();
  });

  it('refuses a date the record says nothing about', () => {
    const groups = Array.from({ length: SAMPLE_COUNT }, () => '1,2,3,40');
    groups[sampleIndexFor(DEC_5)] = '';
    expect(percentilesFromRow(parseRow(`80|${groups.join(';')}`), DEC_5)).toBeNull();
  });

  it('keeps a gauge whose record has no 95th percentile', () => {
    const p = percentilesFromRow(parseRow(flatRow(18, 120, 240, 495, null)), DEC_5);
    expect(p).not.toBeNull();
    expect(p!.p95).toBeNull();
    expect(p!.p75).toBe(495);
    expect(p!.years).toBe(18);
  });

  it('judges a p95-less record dry by its p75, not by a missing top', () => {
    // The dry guard reads the top of the record. With p95 null that is p75,
    // and reading the absent p95 as zero would have refused every three-band
    // gauge in the file.
    expect(percentilesFromRow(parseRow(flatRow(18, 0, 0, 0, null)), DEC_5)).toBeNull();
    expect(percentilesFromRow(parseRow(flatRow(18, 0, 0, 1, null)), DEC_5)).not.toBeNull();
  });

  it('refuses a record that runs backwards, because the tide decides it', () => {
    // St. Johns River at Jacksonville: the daily MEAN discharge is negative
    // on most dates, since the tide is bigger than the river. A correct
    // record, in order, of a gauge this comparison cannot speak about -- an
    // instantaneous reading taken mid-ebb would band very high on a calm day.
    expect(percentilesFromRow(parseRow(flatRow(34, -569, 9980, 15800, 31800)), DEC_5)).toBeNull();
    expect(percentilesFromRow(parseRow(flatRow(34, -6180, -382, 13100, 25500)), DEC_5)).toBeNull();
  });

  it('refuses nothing at all', () => {
    expect(percentilesFromRow(null, DEC_5)).toBeNull();
  });
});

describe('bandFor', () => {
  const p = percentilesFromRow(ROW, DEC_5)!;

  it('puts a flow below the quarter in low', () => {
    expect(bandFor(624, p)).toBe('low');
    expect(bandFor(0, p)).toBe('low');
  });

  it('counts the quarter itself as normal, not low', () => {
    // The band means "below the quarter", not "at or below it". Stated as a
    // test because the inclusive edge is the kind of thing a later rewrite
    // flips without noticing.
    expect(bandFor(625, p)).toBe('normal');
  });

  it('runs normal up to and including the three-quarter mark', () => {
    expect(bandFor(948, p)).toBe('normal');
    expect(bandFor(1420, p)).toBe('normal');
    expect(bandFor(1421, p)).toBe('high');
  });

  it('runs high up to and including the ninety-fifth', () => {
    expect(bandFor(4950, p)).toBe('high');
    expect(bandFor(4951, p)).toBe('very-high');
  });

  it('tops out at high on a gauge with no 95th percentile', () => {
    // Three bands, not a degraded four. "Running high for the date" means
    // higher than it ran on three days in four, which p75 alone establishes;
    // what is missing is only the flood line above it. A flow a hundred times
    // the median must still read high rather than fall through to nothing.
    const three = percentilesFromRow(parseRow(flatRow(18, 120, 240, 495, null)), DEC_5)!;
    expect(three.p95).toBeNull();
    expect(bandFor(119, three)).toBe('low');
    expect(bandFor(240, three)).toBe('normal');
    expect(bandFor(495, three)).toBe('normal');
    expect(bandFor(496, three)).toBe('high');
    expect(bandFor(50000, three)).toBe('high');
  });

  it('says nothing without a record', () => {
    expect(bandFor(900, null)).toBeNull();
  });

  it('says nothing without a reading', () => {
    expect(bandFor(null, p)).toBeNull();
    expect(bandFor(Number.NaN, p)).toBeNull();
    expect(bandFor(Number.POSITIVE_INFINITY, p)).toBeNull();
  });

  it('treats a reversed flow as no reading, like the rest of the feature', () => {
    // Some gauges report negative discharge where tidal flow reverses. It is
    // a real reading and a meaningless one to band, so it bands as nothing
    // rather than as the lowest possible water.
    expect(bandFor(-50, p)).toBeNull();
  });
});
