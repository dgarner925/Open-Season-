/**
 * A blind audit of the generated gauge catalogue.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS TEST EXISTS AND WHAT IT IS ACTUALLY FOR
 *
 * gaugesNational.ts is machine-written from USGS station names, and USGS
 * writes in a telegraph format from the punched-card era:
 *
 *     N FK CLEARWATER R NR CANYON RANGER STATION ID
 *     CHATTAHOOCHEE R .36 MI DS WFG DAM NR FT GAINES, GA
 *
 * Every row is a sentence somebody reads on the Home screen as the one
 * headline on the page. So the failure mode is not a crash -- it is a
 * perfectly rendered screen saying "The Wfg Dam .36 Mi is running 7,100
 * cfs.", or "The Ar is fishable.", or a name in block capitals shouting at
 * somebody at six in the morning.
 *
 * None of that is caught by the generator succeeding. It is caught by reading
 * every row back and asserting what a river's name can and cannot look like,
 * which is what this file does -- over the whole catalogue, not over a
 * handful of cases chosen because they were the ones I thought of.
 *
 * The checks that matter most are the two NEGATIVE invariants: no generated
 * row carries a wadeable threshold, and no generated row claims to serve a
 * water. Both are things the generator cannot know, both would look entirely
 * plausible on screen, and one of them would put the word "fishable" under a
 * river nobody has measured.
 */
import { describe, expect, it } from 'vitest';
import { GAUGES, GEORGIA_GAUGES } from './gauges';
import { NATIONAL_GAUGES, NATIONAL_GAUGES_FETCHED } from './gaugesNational';
import { conditionSentence, otwHeadlineSize, sentenceText } from './sentences';

/** The fifty states the app covers. No territories; none are registered. */
const STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'ID',
  'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS',
  'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK',
  'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV',
  'WI', 'WY',
];

/** The abbreviations the generator exists to expand. None may survive. */
const TELEGRAPH = /(^|[\s(])(nr|blw|abv|fk|frk|ck|crk|byu|rv|riv|l&d|trib|wwtp|d\/s|u\/s)([\s).,]|$)/i;

describe('the generated catalogue covers the country', () => {
  it('has a gauge in every one of the fifty states', () => {
    const covered = new Set(GAUGES.map((g) => g.stateCode));
    const missing = STATES.filter((code) => !covered.has(code));
    expect(missing).toEqual([]);
  });

  it('records the date it was read back from USGS', () => {
    // Not decoration. These rows are "this gauge answered", which is a claim
    // about a moment -- a gauge decommissioned next year is still in the file
    // and the only thing saying how old the claim is, is this line.
    expect(NATIONAL_GAUGES_FETCHED).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('carries no duplicate site numbers, across both arrays', () => {
    const all = GAUGES.map((g) => g.siteNo);
    expect(new Set(all).size).toBe(all.length);
  });

  it('never shadows a curated Georgia gauge', () => {
    const curated = new Set(GEORGIA_GAUGES.map((g) => g.siteNo));
    for (const g of NATIONAL_GAUGES) expect(curated.has(g.siteNo)).toBe(false);
  });
});

describe('what the generator is not allowed to claim', () => {
  it('sets no wadeable threshold on any generated row', () => {
    // The one that matters. A threshold is the input to the word "fishable",
    // and nobody has stood in these rivers. A generated 1000 would be
    // indistinguishable on screen from Buford Dam's 1000, which somebody
    // reasoned about.
    for (const g of NATIONAL_GAUGES) expect(g.wadeableMax, g.name).toBeNull();
  });

  it('claims to serve no water on any generated row', () => {
    // waters.slug values exist for Georgia only. A well-formed slug for a row
    // that does not exist has already cost this feature once.
    for (const g of NATIONAL_GAUGES) expect(g.servesWaters, g.name).toEqual([]);
  });

  it('so no generated gauge can produce a verdict, only a flow', () => {
    for (const g of NATIONAL_GAUGES) {
      const s = conditionSentence(g.waterName, {
        cfs: 640,
        wadeableMax: g.wadeableMax,
        trend: 'steady',
      });
      expect(s.hasVerdict, g.waterName).toBe(false);
      expect(sentenceText(s)).toContain('640 cfs');
    }
  });
});

describe('every row is shaped like a USGS gauge', () => {
  it('uses site numbers that are all digits', () => {
    for (const g of NATIONAL_GAUGES) expect(g.siteNo).toMatch(/^\d{8,15}$/);
  });

  it('uses a state code from the fifty', () => {
    for (const g of NATIONAL_GAUGES) expect(STATES).toContain(g.stateCode);
  });

  it('sits somewhere in the United States', () => {
    // Not a claim that the gauge is in the state it is filed under -- that
    // needs a boundary, and the state code comes from the agency's own query
    // anyway. This catches a sign flip or a swapped pair, which would put a
    // river in the Indian Ocean and the NWS almanac with it.
    for (const g of NATIONAL_GAUGES) {
      expect(Number.isFinite(g.lat), g.name).toBe(true);
      expect(Number.isFinite(g.lng), g.name).toBe(true);
      expect(g.lat, g.name).toBeGreaterThan(17);
      expect(g.lat, g.name).toBeLessThan(72);
      expect(g.lng, g.name).toBeGreaterThan(-180);
      expect(g.lng, g.name).toBeLessThan(-64);
    }
  });
});

describe('every row reads like something a person would say', () => {
  it('expands the agency abbreviations in the water name', () => {
    for (const g of NATIONAL_GAUGES) {
      expect(TELEGRAPH.test(g.waterName), `${g.stateCode} ${g.waterName}`).toBe(false);
    }
  });

  it('expands them in the card label and the note too', () => {
    for (const g of NATIONAL_GAUGES) {
      expect(TELEGRAPH.test(g.name), g.name).toBe(false);
      expect(TELEGRAPH.test(g.note), g.note).toBe(false);
    }
  });

  it('does not shout', () => {
    // USGS stores many names in block capitals. "THE YUKON IS RUNNING 318,000
    // CFS." is a true sentence and nobody wants it on their screen at dawn.
    for (const g of NATIONAL_GAUGES) {
      expect(g.waterName, g.waterName).not.toBe(g.waterName.toUpperCase());
      expect(g.note, g.note).not.toBe(g.note.toUpperCase());
    }
  });

  it('has no leftover punctuation, doubled spaces or stray articles', () => {
    for (const g of NATIONAL_GAUGES) {
      expect(g.waterName).toBe(g.waterName.trim());
      expect(g.waterName).not.toMatch(/\s{2}/);
      expect(g.waterName).not.toMatch(/^The The\b/);
      expect(g.waterName).not.toMatch(/[,;:]/);
      expect(g.waterName).not.toMatch(/\d/);
      expect(g.waterName.length).toBeGreaterThan(3);
    }
  });

  it('strips "River" from a name that takes an article, and keeps creeks bare', () => {
    // The contract in sentences.ts: waterName carries its own article,
    // because "The Smith Creek is fishable" is not something anybody says.
    for (const g of NATIONAL_GAUGES) {
      if (g.waterName.startsWith('The ')) {
        expect(g.waterName, g.waterName).not.toMatch(/\briver$/i);
      } else {
        expect(g.waterName, g.waterName).toMatch(
          /\b(creek|brook|run|kill|rill|slough|wash|draw|spring|springs|lake|pond|reservoir|bayou|coulee|gulch|prong|marsh|swamp|burn|bogue|stream|bay|sound|narrows|basin|pool)$|^(bayou|lake|lagoon|bogue)\b/i,
        );
      }
    }
  });

  it('keeps the card label inside the corner it has to fit', () => {
    // The card renders this on one line with numberOfLines={1}, so anything
    // longer ellipsizes. 34 is the hard bound; 26 is what the curated eight
    // live within, and the generator drops the locality rather than cutting
    // the river's name to get there -- "Chattahoo..." is not a river.
    for (const g of NATIONAL_GAUGES) {
      expect(g.name.length, g.name).toBeLessThanOrEqual(34);
      expect(g.name).toBe(g.name.trim());
      expect(g.name.length).toBeGreaterThan(2);
      expect(g.name, g.name).not.toMatch(/\.\.\.$/);
    }
  });

  it('keeps most labels inside the 26 the curated eight live within', () => {
    // Not every one: a few rivers have long names on their own and the
    // alternative is truncating them. This asserts the generator is still
    // dropping localities rather than quietly letting them all run long.
    const long = NATIONAL_GAUGES.filter((g) => g.name.length > 26);
    expect(long.length / NATIONAL_GAUGES.length).toBeLessThan(0.15);
  });

  it('gives every gauge a note saying where it physically is', () => {
    for (const g of NATIONAL_GAUGES) expect(g.note.length, g.note).toBeGreaterThan(10);
  });

  it('promises no dam release in any note, because none is known', () => {
    // conditionsFrom falls back to the note when a gauge is silent, and the
    // existing suite asserts the subline never says "release". A generated
    // station name is the one way a release could appear in it.
    for (const g of NATIONAL_GAUGES) {
      expect(g.note.toLowerCase(), g.note).not.toContain('release');
    }
  });
});

describe('the headline every generated row produces', () => {
  it('is a sentence: one capital at the front, one stop at the end', () => {
    for (const g of NATIONAL_GAUGES) {
      const text = sentenceText(
        conditionSentence(g.waterName, { cfs: 1240, wadeableMax: null, trend: 'steady' }),
      );
      expect(text, g.waterName).toMatch(/^[A-Z][\s\S]*\.$/);
      expect(text, g.waterName).not.toMatch(/\s{2}/);
    }
  });

  it('fits the hero at its smallest size', () => {
    // 26pt is the floor otwHeadlineSize will go to. A name long enough to
    // need a third line pushes the licence banner off the first screen, and
    // the hero is the one place this app has exactly one thing to say.
    for (const g of NATIONAL_GAUGES) {
      const text = sentenceText(
        conditionSentence(g.waterName, { cfs: 128000, wadeableMax: null, trend: 'steady' }),
      );
      expect(otwHeadlineSize(text), text).toBeGreaterThanOrEqual(26);
      expect(text.length, text).toBeLessThanOrEqual(64);
    }
  });

  it('still reads when the river says nothing at all', () => {
    for (const g of NATIONAL_GAUGES) {
      const text = sentenceText(
        conditionSentence(g.waterName, { cfs: null, wadeableMax: null, trend: 'steady' }),
      );
      expect(text, g.waterName).toBe(`No reading from ${g.waterName}.`);
    }
  });
});
