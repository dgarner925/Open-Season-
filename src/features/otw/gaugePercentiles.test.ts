/**
 * A blind audit of the generated percentile table.
 *
 * The rules are tested in percentiles.test.ts against rows written by hand.
 * This reads back every row of the real file and asserts what a published
 * flow distribution can and cannot look like -- over all of it, not over the
 * handful of gauges I happened to look at.
 *
 * It matters more here than in most data audits, because this file is the
 * difference between "The Yellowstone is running 2,410 cfs." and "The
 * Yellowstone is running high for the date." The second is a claim. A row
 * that parsed wrong, or landed in the wrong gauge's slot, produces a
 * confident sentence about the wrong river and nothing on screen looks amiss.
 */
import { describe, expect, it } from 'vitest';
import { GAUGES } from './gauges';
import { GAUGE_PERCENTILES, GAUGE_PERCENTILES_FETCHED } from './gaugePercentiles';
import {
  MIN_YEARS,
  SAMPLE_COUNT,
  bandFor,
  parseRow,
  percentilesFor,
  percentilesFromRow,
} from './percentiles';
import { conditionSentence, flowStatus, otwHeadlineSize, sentenceText } from './sentences';

const SITES = Object.keys(GAUGE_PERCENTILES);

describe('the table lines up with the catalogue', () => {
  it('covers a useful share of the gauges, and says when it was read', () => {
    // 365 of 408 at the last fetch. The floor is well below that so a gauge
    // going quiet does not fail the build, but high enough to catch the
    // failure that has already happened once: a parse dropping a whole class
    // of gauge and the build reporting it as a gap at USGS.
    expect(SITES.length).toBeGreaterThan(330);
    expect(GAUGE_PERCENTILES_FETCHED).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('was read back recently enough for its own staleness rule to mean something', () => {
    // The generator drops a gauge whose published series ended more than ten
    // years before the FETCH date. That rule is evaluated once, when the file
    // is generated, so it rots: left alone for fifteen years the file would
    // still carry series this rule was written to refuse. Five years is
    // generous for percentiles over decade-long records and still fires long
    // before the rule has stopped meaning anything.
    const fetched = new Date(`${GAUGE_PERCENTILES_FETCHED}T00:00:00Z`);
    expect(Number.isNaN(fetched.getTime())).toBe(false);
    const years = (Date.now() - fetched.getTime()) / (365.25 * 24 * 3600 * 1000);
    expect(years, `fetched ${GAUGE_PERCENTILES_FETCHED}`).toBeLessThan(5);
    expect(years, `fetched ${GAUGE_PERCENTILES_FETCHED}, in the future`).toBeGreaterThan(-0.01);
  });

  it('has no row for a gauge that is not in the catalogue', () => {
    // A row keyed to a site number nothing can resolve is dead weight at
    // best. At worst it means the catalogue was regenerated and this file was
    // not, and some gauge is now being compared against a neighbour's record.
    const known = new Set(GAUGES.map((g) => g.siteNo));
    const orphans = SITES.filter((siteNo) => !known.has(siteNo));
    expect(orphans).toEqual([]);
  });

  it('is absent rather than empty for the gauges USGS publishes nothing for', () => {
    // Roughly thirty of the four hundred have too short a record. They must
    // be MISSING from this file, not present with zeroes -- a zero would band
    // every trickle as "very high".
    const withRows = GAUGES.filter((g) => GAUGE_PERCENTILES[g.siteNo]);
    const without = GAUGES.filter((g) => !GAUGE_PERCENTILES[g.siteNo]);
    expect(withRows.length + without.length).toBe(GAUGES.length);
    for (const g of without) {
      expect(percentilesFor(g.siteNo, new Date(2026, 11, 5)), g.name).toBeNull();
    }
  });
});

describe('every row is a plausible flow distribution', () => {
  it('parses, with 24 dates', () => {
    for (const siteNo of SITES) {
      const row = parseRow(GAUGE_PERCENTILES[siteNo]);
      expect(row, siteNo).not.toBeNull();
      expect(row!.dates, siteNo).toHaveLength(SAMPLE_COUNT);
    }
  });

  it('carries a record long enough to mean something', () => {
    for (const siteNo of SITES) {
      expect(parseRow(GAUGE_PERCENTILES[siteNo])!.years, siteNo).toBeGreaterThanOrEqual(MIN_YEARS);
    }
  });

  it('has percentiles in order, and none of them negative', () => {
    // The whole band scheme rests on p25 <= p50 <= p75 <= p95. One row out of
    // order anywhere means the columns were read in the wrong sequence, and
    // the symptom would be a river that reads "very high" all summer.
    for (const siteNo of SITES) {
      const row = parseRow(GAUGE_PERCENTILES[siteNo])!;
      row.dates.forEach((values, index) => {
        if (!values) return;
        const [p25, p50, p75, p95] = values;
        // p95 may legitimately be absent -- under twenty years of record and
        // USGS publishes none -- but the first three never may, and a
        // NEGATIVE figure means a tidal gauge, which the generator drops
        // whole rather than banding against a reversing river.
        expect([p25, p50, p75].every((v) => v !== null), `${siteNo}[${index}] missing`).toBe(true);
        expect(
          values.every((v) => v === null || v >= 0),
          `${siteNo}[${index}] negative`,
        ).toBe(true);
        expect(p25! <= p50!, `${siteNo}[${index}] p25>p50`).toBe(true);
        expect(p50! <= p75!, `${siteNo}[${index}] p50>p75`).toBe(true);
        if (p95 !== null) {
          expect(p75! <= p95, `${siteNo}[${index}] p75>p95`).toBe(true);
        }
      });
    }
  });

  it('publishes a figure for nearly every sampled date', () => {
    // A missing date is legitimate -- the app says nothing on it -- but a row
    // missing most of the year means the wrong time series was picked, which
    // the generator chooses explicitly and could get wrong.
    let dates = 0;
    let present = 0;
    for (const siteNo of SITES) {
      for (const values of parseRow(GAUGE_PERCENTILES[siteNo])!.dates) {
        dates++;
        if (values) present++;
      }
    }
    expect(present / dates).toBeGreaterThan(0.97);
  });

  it('spans a believable range: no river whose quarter and its flood are equal everywhere', () => {
    // A row where every percentile is identical on every date is what a
    // parse that read one column four times would look like. A single steady
    // tailwater date can legitimately be flat; the whole year cannot.
    const flat = SITES.filter((siteNo) => {
      const row = parseRow(GAUGE_PERCENTILES[siteNo])!;
      return row.dates.every(
        (v) => !v || (v[0] === v[1] && v[1] === v[2] && (v[3] === null || v[2] === v[3])),
      );
    });
    expect(flat).toEqual([]);
  });
});

describe('what the table makes the screen say', () => {
  /** A date in each quarter, so the whole stored year gets exercised. */
  const DATES = [new Date(2026, 1, 8), new Date(2026, 4, 22), new Date(2026, 7, 3), new Date(2026, 11, 5)];

  it('produces a sentence that fits the hero for every gauge, date and band', () => {
    // 400-odd gauges x 4 dates x 5 flows. The failure this catches is a water
    // name long enough that a band pushes the headline past two lines, which
    // is invisible until somebody with that state opens the app.
    for (const gauge of GAUGES) {
      const row = parseRow(GAUGE_PERCENTILES[gauge.siteNo]);
      if (!row) continue;
      for (const date of DATES) {
        const p = percentilesFromRow(row, date);
        if (!p) continue;
        for (const cfs of [p.p25 * 0.5, p.p25, p.p50, p.p75, (p.p95 ?? p.p75) * 2 + 1]) {
          const text = sentenceText(
            conditionSentence(gauge.waterName, { cfs, wadeableMax: null, trend: 'steady' }, p),
          );
          expect(text.length, `${gauge.stateCode} ${text}`).toBeLessThanOrEqual(64);
          expect(otwHeadlineSize(text), text).toBeGreaterThanOrEqual(26);
          expect(text, text).toMatch(/^[A-Z][\s\S]*\.$/);
        }
      }
    }
  });

  it('gives a band and a pill together, or neither, on every real gauge', () => {
    // The invariant the card depends on: a headline with a verdict and an
    // empty pill, or the reverse, means the two paths disagreed.
    for (const gauge of GAUGES) {
      for (const date of DATES) {
        const p = percentilesFor(gauge.siteNo, date);
        const reading = { cfs: p ? p.p50 : 500, wadeableMax: gauge.wadeableMax, trend: 'steady' as const };
        const band = bandFor(reading.cfs, p);
        const pill = flowStatus(reading, p);
        const verdict = conditionSentence(gauge.waterName, reading, p).hasVerdict;
        if (gauge.wadeableMax === null) {
          expect(!!band, `${gauge.name} band/pill`).toBe(!!pill);
          expect(verdict, `${gauge.name} verdict/band`).toBe(!!band);
        } else {
          // A gauge with a threshold always has a verdict and a pill, and the
          // band is ignored entirely.
          expect(pill, gauge.name).not.toBeNull();
          expect(verdict, gauge.name).toBe(true);
        }
      }
    }
  });

  it('gives the three-band gauges a top band rather than silence', () => {
    // 51 gauges have no p95 published. The failure this catches is the one
    // that already happened once in the generator: a missing fourth column
    // taking the whole gauge's verdict with it. A flow well over p75 must
    // read high on every one of them.
    const threeBand = GAUGES.filter((g) => {
      const p = percentilesFor(g.siteNo, DATES[3]);
      return p !== null && p.p95 === null;
    });
    for (const gauge of threeBand) {
      const p = percentilesFor(gauge.siteNo, DATES[3])!;
      expect(bandFor(p.p75 * 10 + 1, p), gauge.name).toBe('high');
      expect(bandFor(p.p50, p), gauge.name).toBe('normal');
    }
    // Not asserting an exact count -- USGS may publish more as records
    // lengthen -- but if this hits zero the parse has silently dropped them
    // again, which is the whole reason this test exists.
    expect(threeBand.length, 'no three-band gauges survived the parse').toBeGreaterThan(20);
  });

  it('bands the median of every gauge as normal, which is what a median means', () => {
    // The sanity check that would catch a whole-file off-by-one: if rows were
    // shifted by a date or a column, a gauge running at exactly its own
    // published median would stop reading as normal.
    for (const gauge of GAUGES) {
      for (const date of DATES) {
        const p = percentilesFor(gauge.siteNo, date);
        if (!p) continue;
        expect(bandFor(p.p50, p), `${gauge.name} ${p.label}`).toBe('normal');
      }
    }
  });
});
