/**
 * BLIND AUDIT of the HUNTING SEASON gate.
 *
 * Fishing rules have been grounded for months: groundFishingRule checks every
 * number against the row that names the subject. Application windows have been
 * grounded since 2026-11-21. Hunting seasons -- the original product and the
 * largest table -- were scored by scoreConfidence, which asks only:
 *
 *   - what confidence did the model report?       (its own opinion)
 *   - did validateSeason find a structural fault?  (do the dates PARSE)
 *   - is there an evidence quote at all?           (not whether it is real)
 *
 * Nothing asked whether the dates appear on the page, and approve_clean_reviews
 * publishes anything at confidence >= 0.85 with no validation errors. So this
 * feeds the gate seasons whose dates are INVENTED -- well-formed, ordered,
 * in-year, quoted -- and checks whether it can say no. Before groundSeason
 * existed, all five published at 0.95.
 *
 * A failing assertion here is not a broken test. It is the measurement.
 */

import { describe, expect, it } from 'vitest';
import {
  groundSeason,
  scoreSeasonConfidence,
  seasonGroundingName,
  validateSeason,
  textBlocks,
} from './extraction.ts';

/** The auto-approve rule, exactly as approve_clean_reviews states it. */
const MIN_CONFIDENCE = 0.85;
function wouldPublish(confidence: number, validationErrors: string[]): boolean {
  return confidence >= MIN_CONFIDENCE && validationErrors.length === 0;
}

const HTML = `
<h3>Deer</h3>
<ul>
  <li>Archery: September 12, 2026 through January 10, 2027</li>
  <li>Firearms: November 21, 2026 through December 6, 2026</li>
</ul>
<h3>Wild Turkey</h3>
<ul><li>Fall: October 17, 2026 through November 1, 2026</li></ul>
`;
const BLOCKS = textBlocks(HTML);
const TEXT = HTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const TRUE_ROW = {
  species: 'Deer', zone: 'Statewide', method: 'archery', label: 'Archery',
  season_year: 2026, open_date: '2026-09-12', close_date: '2027-01-10',
  confidence: 0.95,
  evidence: { page: null, quote: 'Archery: September 12, 2026 through January 10, 2027' },
} as never;

/** The hunting species vocabulary, as extract-source passes it. */
const VOCAB = ['Deer', 'Wild turkey', 'Black bear', 'Elk', 'Ducks', 'Geese', 'Raccoon'];

function gate(row: any) {
  const name = seasonGroundingName(row.species, row.method);
  const g = groundSeason(BLOCKS, TEXT, row.evidence?.quote ?? null, name,
    row.open_date, row.close_date, VOCAB, row.species);
  const v = validateSeason(row);
  return { c: scoreSeasonConfidence(row, v, g), v, g };
}

/** Ordered, in-year, parseable -- and not on the page. */
const INVENTED = [
  { name: 'opens a month early', open: '2026-08-12', close: '2027-01-10' },
  { name: 'closes a month late', open: '2026-09-12', close: '2027-02-10' },
  { name: 'both dates invented', open: '2026-10-01', close: '2026-12-15' },
  { name: 'off by one day', open: '2026-09-13', close: '2027-01-10' },
  { name: "another species' dates", open: '2026-10-17', close: '2026-11-01' },
];

describe('BLIND AUDIT: can the hunting season gate say no?', () => {
  it('publishes the TRUE season -- otherwise the audit measures nothing', () => {
    const { c, v } = gate(TRUE_ROW);
    expect(wouldPublish(c, v.errors)).toBe(true);
  });

  it('REFUSES a season whose dates are not on the page', () => {
    const published: string[] = [];
    for (const { name, open, close } of INVENTED) {
      // The quote stays HONEST: the model cites the right row and reports
      // dates that row does not contain. A fabricated quote would be an
      // easier and less interesting failure.
      const row = { ...(TRUE_ROW as object), open_date: open, close_date: close } as never;
      const { c, v } = gate(row);
      if (wouldPublish(c, v.errors)) {
        published.push(`${name} (${open}..${close}) -> ${c.toFixed(2)}, errors=${v.errors.length}`);
      }
    }
    console.log(`[season-audit] invented date sets that would PUBLISH: ${published.length}/${INVENTED.length}`);
    for (const p of published) console.log('   ' + p);
    expect(published).toEqual([]);
  });

  it("does NOT punish a page that never names the species on the date's row", () => {
    // Vermont's turkey page prints "Spring Season / May 1 - 31, 2026". The
    // species is in the page title. Measured over 429 published seasons, 145
    // are this shape -- date-only table cells and single-species pages. The
    // dates are real and the read is right, so grounding must stay silent
    // rather than cap. Treating silence as contradiction would have sent a
    // third of correct reads to review.
    const html = '<h2>Spring Season</h2><p>May 1 &ndash; 31, 2026</p>';
    const row: any = {
      species: 'Wild turkey', zone: null, method: 'general', label: 'Spring Season',
      season_year: 2026, open_date: '2026-05-01', close_date: '2026-05-31',
      confidence: 0.95, evidence: { quote: 'May 1 - 31, 2026' },
    };
    const g = groundSeason(
      textBlocks(html), html.replace(/<[^>]+>/g, ' '), row.evidence.quote,
      seasonGroundingName(row.species, row.method), row.open_date, row.close_date,
      VOCAB, row.species,
    );
    const v = validateSeason(row);
    expect(g.missing).toEqual([]);
    expect(scoreSeasonConfidence(row, v, g)).toBeGreaterThanOrEqual(MIN_CONFIDENCE);
  });

  it('reports "no row carried the date" as unknown, not as a failed check', () => {
    // rowMatch 0 used to mean both "checked the row and the name fell short"
    // and "no row carried this date at all". A reviewer cannot act on a number
    // that means two things.
    const g = groundSeason(['Deer Archery September 12, 2026'], 'Deer Archery September 12, 2026',
      null, 'Deer archery', '2026-09-12', null);
    expect(g.rowMatch).not.toBeNull();
    expect(g.dateRows).toBe(1);

    const none = groundSeason(['Something else entirely'], 'September 12, 2026 Something else entirely',
      null, 'Deer archery', '2026-09-12', null);
    expect(none.rowMatch).toBeNull();
    expect(none.dateRows).toBe(0);
  });
});

/**
 * The formats that made the grounding lie.
 *
 * Re-grounding 429 already-published seasons against their live pages called
 * 13 dates absent. Every one was on its page; all 13 were this check failing
 * to recognise a format. These are those formats, from the pages that use
 * them, so the regression is a test and not a memory.
 */
describe('date formats agencies actually use', () => {
  const cases: [string, string, string][] = [
    // "Sept" -- the only four-letter month abbreviation in American usage, and
    // the one that covers most autumn openers. 7 of the 13.
    ['Sept. 17, 2026–Sept. 26, 2026 6 teal per day', '2026-09-17', 'Maryland teal'],
    ['EASTERN ZONE - Sept. 1, 2026–Sept. 15, 2026', '2026-09-01', 'Maryland goose'],
    ['Deer Archery Sept. 12-Jan. 10', '2026-09-12', 'Georgia state parks'],
    ['2026 Elk Hunting Dates: Sept. 26–Oct. 16', '2026-09-26', 'Tennessee elk'],
    // A zero-padded day after a month NAME. Missouri pads every day in its
    // season table. 3 of the 13.
    ['Deer: Firearms: Alternative Methods Dec 26, 2026 - Jan 05, 2027', '2027-01-05', 'Missouri alt methods'],
    ['Deer: Firearms: Antlerless Oct 09, 2026 - Oct 11, 2026', '2026-10-09', 'Missouri antlerless'],
    // A two-day weekend joined by an ampersand -- and in the page text it is
    // still the HTML entity, which is what defeated the first fix.
    ['Youth Waterfowl Weekend Statewide: September 26 &amp; 27, 2026', '2026-09-27', 'New Hampshire youth'],
    ['Veteran &amp; Active Military Weekend Statewide: January 23 &amp; 24, 2027', '2027-01-24', 'New Hampshire veteran'],
  ];

  for (const [page, iso, who] of cases) {
    it(`finds ${iso} in ${who}`, () => {
      const g = groundSeason([page], page, null, 'Deer', iso, null);
      expect(g.missing).toEqual([]);
      expect(g.found).toContain(iso);
    });
  }

  it('still refuses a day the page does not contain', () => {
    // The widening must not have made the check vacuous: a neighbouring day
    // inside the same month, in the same format, must still fail.
    const page = 'Sept. 17, 2026–Sept. 26, 2026 6 teal per day';
    for (const iso of ['2026-09-18', '2026-09-25', '2026-09-16', '2026-10-17']) {
      const g = groundSeason([page], page, null, 'Deer', iso, null);
      expect(g.missing, `${iso} should not be found`).toEqual([iso]);
    }
  });
});
