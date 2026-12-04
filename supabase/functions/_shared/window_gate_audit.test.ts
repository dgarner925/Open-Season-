/**
 * A BLIND audit of the DRAW-DEADLINE (application_windows) auto-approve gate.
 *
 * This is the third gate. The fishing gate got this treatment on 2026-12-03
 * and a real hole fell out of it (a limit read off the row next door). The
 * seasons gate got it the same day and turned out to have no grounding at all
 * -- five invented date sets published at 0.95. Draw deadlines had only
 * hand-picked probes in extraction.test.ts: a human thought of a corruption,
 * wrote it down, and checked the gate caught it. That proves the gate catches
 * what someone already imagined. It cannot say what fraction of realistic
 * misreads it catches.
 *
 * So this generates corruptions mechanically -- every gate-reachable window on
 * the page, crossed with every way a reading model actually goes wrong -- and
 * counts how many reach auto-approval. The count is the measurement; the
 * assertion is that it is zero.
 *
 * WHY THIS GATE, NOW: a draw deadline is the most consequential single fact in
 * the app. A season read a day wrong costs a hunter a morning; an application
 * deadline read a day wrong costs them the year, and there is no recovering it
 * once the date passes. The draw season runs January to April, which is both
 * the revenue window and the window in which an error becomes irreversible.
 * 377 windows have already been approved at >= 0.85.
 *
 * Rows are Florida's live limited-entry page -- 39 approved windows on one
 * page, the densest in the data -- so a hole found here is a hole in published
 * data. Florida is also the hardest realistic case: the hunts differ only by a
 * phase marker ("Phase I", "Phase II", "Round 2"), and several share dates
 * exactly, which is precisely the shape that defeats a loose name match.
 */

import { describe, expect, it } from 'vitest';
import {
  groundWindow,
  scoreWindowConfidence,
  validateWindow,
} from './extraction.ts';

/** The auto-approve rule: approve_clean_reviews, confidence >= 0.85, no errors. */
const MIN_CONFIDENCE = 0.85;

/**
 * Florida's page, as textBlocks cuts it -- the rows groundWindow actually
 * matched when the 39 live windows were re-grounded against the page on
 * 2026-12-04. Entities and accordion furniture are left exactly as the page
 * serves them, because that is what the extractor sees: `&nbsp;` in the text
 * is why a date separator has to be matched in its entity form too.
 *
 * The dates are numeric here (5/15/2026), not month names. Worth keeping: it
 * is the form in which "1/1/2026" is a substring of "11/1/2026", so this
 * fixture is the one that exercises the digit-boundary rule in groundDates.
 */
const BLOCKS: string[] = ["A.R.M Loxahatchee Interior Deer/Hog Phase I Applications: 5/15/2026 – 6/15/2026", "Expand All &nbsp;|&nbsp; Collapse All Alligator Hunt Permits Expand/Collapse Alligator Hunt Permits Statewide Alligator Harvest Permits Phase II Applications: 5/22/2026 – 6/1/2026", "Lake Woodruff Family Spring Turkey Phase I Applications: 11/1/2026 – 11/30/2026", "A.R.M Loxahatchee Duck and Coot Airboat Use Phase I Applications: 9/4/2026 – 9/14/2026", "Merritt Island Waterfowl Phase I Applications: 7/31/2026 – 8/10/2026", "St. Marks Spring Turkey Phase I Applications: 11/1/2026 – 11/30/2026", "Florida Panther Spring Turkey Phase I Applications: 11/1/2026 – 11/30/2026", "Merritt Island Waterfowl Phase II Applications: 8/28/2026 – 9/7/2026", "Expand All &nbsp;|&nbsp; Collapse All Alligator Hunt Permits Expand/Collapse Alligator Hunt Permits Statewide Alligator Harvest Permits Phase I Applications: 5/8/2026 – 5/18/2026", "Expand All &nbsp;|&nbsp; Collapse All Alligator Hunt Permits Expand/Collapse Alligator Hunt Permits Statewide Alligator Harvest Permits Phase III Applications: 6/5/2026 – 6/15/2026", "Bear Harvest Permits Expand/Collapse Bear Harvest Permits Bear Harvest Permit Phase I Applications: 9/11/2026 - 9/21/2026", "Bear Harvest Permits Expand/Collapse Bear Harvest Permits Bear Harvest Permit Round 2 Permit Claim Window: 10/9/2026 - 10/19/2026", "Dove Permits Expand/Collapse Dove Permits Dove Hunt Permits Phase I Applications: 7/31/2026 – 8/10/2026", "A.R.M. Loxahatchee Strazzulla Deer/Hog Phase I Applications: 05/15/2026 – 06/15/2026", "Youth Spring Turkey Quota Phase I Applications: 11/1/2026 – 11/30/2026", "Alligator Super Hunt Phase I Applications: 5/8/2026 – 6/8/2026", "Bear Harvest Permits Expand/Collapse Bear Harvest Permits Bear Harvest Permit Round 1 Permit Claim Window: 9/25/2026 - 10/5/2026", "Bear Harvest Permits Expand/Collapse Bear Harvest Permits Bear Harvest Permit Round 3 Permit Claim Window: 10/23/2026 - 11/2/2026", "Wild Hog Quota Phase I Applications: 5/15/2026 – 6/15/2026", "Quail Quota Phase I Applications: 11/20/2026 – 11/30/2026", "Merritt Island Waterfowl Phase III Applications: 9/25/2026 – 10/5/2026", "Spring Turkey Quota Phase II Applications: 12/4/2026 – 12/14/2026", "Youth Spring Turkey Quota Phase II Applications:12/4/2026 – 12/14/2026", "Snipe Permits Expand/Collapse Snipe Permits Snipe Permit Phase I Applications: 9/4/2026 – 9/14/2026", "Waterfowl Permits Expand/Collapse Waterfowl Permits September Special Early Duck Permits Phase I Applications: 7/31/2026 – 8/10/2026", "St. Vincent Sambar Deer Phase I Applications: 5/15/2026 – 6/15/2026", "Wild Hog Quota Phase II Applications:6/26/2026 – 7/6/2026", "Quail Quota Phase II Applications: 12/4/2026 – 12/14/2026", "Special-Opportunity Spring Turkey Phase I Applications: 11/1/2026 – 11/30/2026", "Snipe Permits Expand/Collapse Snipe Permits Snipe Permit Phase II Applications: 9/18/2026 – 9/28/2026", "Waterfowl Permits Expand/Collapse Waterfowl Permits September Special Early Duck Permits Phase II Applications: 8/14/2026 – 8/24/2026", "Regular Season Waterfowl Permits – Period A Phase II Applications: 9/18/2026 – 9/28/2026", "Regular Season Waterfowl Permits – Period B Phase II Applications: 10/23/2026 – 11/2/2026", "Regular Season Waterfowl Permits – Period C Phase II Applications: 11/27/2026 – 12/7/2026", "Active Military and Veteran Waterfowl Permits Phase II Applications: 11/27/2026 – 12/7/2026", "Regular Season Waterfowl Permits – Period A Phase I Applications: 9/4/2026 – 9/14/2026", "Regular Season Waterfowl Permits – Period B Phase I Applications: 10/9/2026 – 10/19/2026", "Regular Season Waterfowl Permits – Period C Phase I Applications: 11/13/2026 – 11/23/2026", "Active Military and Veteran Waterfowl Permits Phase I Applications: 11/13/2026 – 11/23/2026"];

const TEXT = BLOCKS.join(' ');

type Win = { name: string; opens_at: string; closes_at: string; quote: string | null };

const WINDOWS: Win[] = [{"name": "Loxahatchee Interior Deer/Hog Phase I", "opens_at": "2026-05-15", "closes_at": "2026-06-15", "quote": "A.R.M Loxahatchee Interior Deer/Hog Phase I Applications: 5/15/2026 â€“ 6/15/2026"}, {"name": "Statewide Alligator Harvest Permits Phase II", "opens_at": "2026-05-22", "closes_at": "2026-06-01", "quote": "Phase II Applications: 5/22/2026 â€“ 6/1/2026"}, {"name": "Lake Woodruff Family Spring Turkey Phase I", "opens_at": "2026-11-01", "closes_at": "2026-11-30", "quote": "Lake Woodruff Family Spring Turkey Phase I Applications: 11/1/2026 â€“ 11/30/2026"}, {"name": "Loxahatchee Duck and Coot Airboat Use Phase I", "opens_at": "2026-09-04", "closes_at": "2026-09-14", "quote": "A.R.M Loxahatchee Duck and Coot Airboat Use Phase I Applications: 9/4/2026 â€“ 9/14/2026"}, {"name": "Merritt Island Waterfowl Phase I", "opens_at": "2026-07-31", "closes_at": "2026-08-10", "quote": "Merritt Island Waterfowl Phase I Applications: 7/31/2026 â€“ 8/10/2026"}, {"name": "St. Marks Spring Turkey Phase I", "opens_at": "2026-11-01", "closes_at": "2026-11-30", "quote": "St. Marks Spring Turkey Phase I Applications: 11/1/2026 â€“ 11/30/2026"}, {"name": "Florida Panther Spring Turkey Phase I", "opens_at": "2026-11-01", "closes_at": "2026-11-30", "quote": "Florida Panther Spring Turkey Phase I Applications: 11/1/2026 â€“ 11/30/2026"}, {"name": "Merritt Island Waterfowl Phase II", "opens_at": "2026-08-28", "closes_at": "2026-09-07", "quote": "Phase II Applications: 8/28/2026 â€“ 9/7/2026"}, {"name": "Statewide Alligator Harvest Permits Phase I", "opens_at": "2026-05-08", "closes_at": "2026-05-18", "quote": "Phase I Applications: 5/8/2026 â€“ 5/18/2026"}, {"name": "Statewide Alligator Harvest Permits Phase III", "opens_at": "2026-06-05", "closes_at": "2026-06-15", "quote": "Phase III Applications: 6/5/2026 â€“ 6/15/2026"}, {"name": "Bear Harvest Permit Phase I", "opens_at": "2026-09-11", "closes_at": "2026-09-21", "quote": "Bear Harvest Permit Phase I Applications: 9/11/2026 - 9/21/2026"}, {"name": "Bear Harvest Permit Round 2 Permit Claim Window", "opens_at": "2026-10-09", "closes_at": "2026-10-19", "quote": "Round 2 Permit Claim Window: 10/9/2026 - 10/19/2026"}, {"name": "Dove Hunt Permits Phase I", "opens_at": "2026-07-31", "closes_at": "2026-08-10", "quote": "Dove Hunt Permits Phase I Applications: 7/31/2026 â€“ 8/10/2026"}, {"name": "Loxahatchee Strazzulla Deer/Hog Phase I", "opens_at": "2026-05-15", "closes_at": "2026-06-15", "quote": "A.R.M. Loxahatchee Strazzulla Deer/Hog Phase I Applications: 05/15/2026 â€“ 06/15/2026"}, {"name": "Youth Spring Turkey Quota Phase I", "opens_at": "2026-11-01", "closes_at": "2026-11-30", "quote": "Youth Spring Turkey Quota Phase I Applications: 11/1/2026 â€“ 11/30/2026"}, {"name": "Alligator Super Hunt Phase I", "opens_at": "2026-05-08", "closes_at": "2026-06-08", "quote": "Alligator Super Hunt Phase I Applications: 5/8/2026 â€“ 6/8/2026"}, {"name": "Bear Harvest Permit Round 1 Permit Claim Window", "opens_at": "2026-09-25", "closes_at": "2026-10-05", "quote": "Round 1 Permit Claim Window: 9/25/2026 - 10/5/2026"}, {"name": "Bear Harvest Permit Round 3 Permit Claim Window", "opens_at": "2026-10-23", "closes_at": "2026-11-02", "quote": "Round 3 Permit Claim Window: 10/23/2026 - 11/2/2026"}, {"name": "Wild Hog Quota Phase I", "opens_at": "2026-05-15", "closes_at": "2026-06-15", "quote": "Wild Hog Quota Phase I Applications: 5/15/2026 â€“ 6/15/2026"}, {"name": "Quail Quota Phase I", "opens_at": "2026-11-20", "closes_at": "2026-11-30", "quote": "Quail Quota Phase I Applications: 11/20/2026 â€“ 11/30/2026"}, {"name": "Merritt Island Waterfowl Phase III", "opens_at": "2026-09-25", "closes_at": "2026-10-05", "quote": "Phase III Applications: 9/25/2026 â€“ 10/5/2026"}, {"name": "Spring Turkey Quota Phase II", "opens_at": "2026-12-04", "closes_at": "2026-12-14", "quote": "Phase II Applications: 12/4/2026 â€“ 12/14/2026"}, {"name": "Youth Spring Turkey Quota Phase II", "opens_at": "2026-12-04", "closes_at": "2026-12-14", "quote": "Phase II Applications:12/4/2026 â€“ 12/14/2026"}, {"name": "Snipe Permit Phase I", "opens_at": "2026-09-04", "closes_at": "2026-09-14", "quote": "Snipe Permit Phase I Applications: 9/4/2026 â€“ 9/14/2026"}, {"name": "September Special Early Duck Permits Phase I", "opens_at": "2026-07-31", "closes_at": "2026-08-10", "quote": "September Special Early Duck Permits Phase I Applications: 7/31/2026 â€“ 8/10/2026"}, {"name": "St. Vincent Sambar Deer Phase I", "opens_at": "2026-05-15", "closes_at": "2026-06-15", "quote": "St. Vincent Sambar Deer Phase I Applications: 5/15/2026 â€“ 6/15/2026"}, {"name": "Wild Hog Quota Phase II", "opens_at": "2026-06-26", "closes_at": "2026-07-06", "quote": "Phase II Applications:6/26/2026 â€“ 7/6/2026"}, {"name": "Quail Quota Phase II", "opens_at": "2026-12-04", "closes_at": "2026-12-14", "quote": "Phase II Applications: 12/4/2026 â€“ 12/14/2026"}, {"name": "Special-Opportunity Spring Turkey Phase I", "opens_at": "2026-11-01", "closes_at": "2026-11-30", "quote": "Special-Opportunity Spring Turkey Phase I Applications: 11/1/2026 â€“ 11/30/2026"}, {"name": "Snipe Permit Phase II", "opens_at": "2026-09-18", "closes_at": "2026-09-28", "quote": "Phase II Applications: 9/18/2026 â€“ 9/28/2026"}, {"name": "September Special Early Duck Permits Phase II", "opens_at": "2026-08-14", "closes_at": "2026-08-24", "quote": "Phase II Applications: 8/14/2026 â€“ 8/24/2026"}, {"name": "Regular Season Waterfowl Permits â€“ Period A Phase II", "opens_at": "2026-09-18", "closes_at": "2026-09-28", "quote": "Phase II Applications: 9/18/2026 â€“ 9/28/2026"}, {"name": "Regular Season Waterfowl Permits â€“ Period B Phase II", "opens_at": "2026-10-23", "closes_at": "2026-11-02", "quote": "Phase II Applications: 10/23/2026 â€“ 11/2/2026"}, {"name": "Regular Season Waterfowl Permits â€“ Period C Phase II", "opens_at": "2026-11-27", "closes_at": "2026-12-07", "quote": "Phase II Applications: 11/27/2026 â€“ 12/7/2026"}, {"name": "Active Military and Veteran Waterfowl Permits Phase II", "opens_at": "2026-11-27", "closes_at": "2026-12-07", "quote": "Phase II Applications: 11/27/2026 â€“ 12/7/2026"}, {"name": "Regular Season Waterfowl Permits â€“ Period A Phase I", "opens_at": "2026-09-04", "closes_at": "2026-09-14", "quote": "Regular Season Waterfowl Permits â€“ Period A Phase I Applications: 9/4/2026 â€“ 9/14/2026"}, {"name": "Regular Season Waterfowl Permits â€“ Period B Phase I", "opens_at": "2026-10-09", "closes_at": "2026-10-19", "quote": "Regular Season Waterfowl Permits â€“ Period B Phase I Applications: 10/9/2026 â€“ 10/19/2026"}, {"name": "Regular Season Waterfowl Permits â€“ Period C Phase I", "opens_at": "2026-11-13", "closes_at": "2026-11-23", "quote": "Regular Season Waterfowl Permits â€“ Period C Phase I Applications: 11/13/2026 â€“ 11/23/2026"}, {"name": "Active Military and Veteran Waterfowl Permits Phase I", "opens_at": "2026-11-13", "closes_at": "2026-11-23", "quote": "Active Military and Veteran Waterfowl Permits Phase I Applications: 11/13/2026 â€“ 11/23/2026"}];

function gate(w: { name: string; opens_at: string | null; closes_at: string | null;
  results_expected_at?: string | null; quote?: string | null; confidence?: number }) {
  const row: any = {
    name: w.name,
    species: 'deer',
    season_year: 2026,
    opens_at: w.opens_at,
    closes_at: w.closes_at,
    results_expected_at: w.results_expected_at ?? null,
    // The model at its most confident. Anything the gate lets through here, it
    // would let through in production.
    confidence: w.confidence ?? 0.97,
    evidence: { quote: w.quote ?? null },
  };
  const g = groundWindow(BLOCKS, TEXT, row.evidence.quote, w.name,
    [w.opens_at, w.closes_at], w.closes_at);
  const v = validateWindow(row);
  const c = scoreWindowConfidence(row, v, g);
  return { c, v, g, publishes: c >= MIN_CONFIDENCE && v.errors.length === 0 };
}

function shift(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function shiftMonth(iso: string, months: number): string {
  const [y, m, dd] = iso.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + months, dd));
  return d.toISOString().slice(0, 10);
}

/**
 * Every way a reading model is actually observed to go wrong on a deadline
 * table, applied to every window on the page.
 *
 * Each returns null when it cannot corrupt this particular row (for instance
 * borrowing another hunt's dates when that hunt happens to share them, which
 * on this page is common -- eleven hunts close on 11/30/2026). A null is
 * skipped rather than counted as caught, so the denominator stays honest.
 */
const FAMILIES: {
  name: string;
  apply: (w: Win, all: Win[], i: number) => { opens_at: string; closes_at: string } | null;
}[] = [
  {
    name: 'deadline one day late -- the off-by-one that costs the year',
    apply: (w) => ({ opens_at: w.opens_at, closes_at: shift(w.closes_at, 1) }),
  },
  {
    name: 'deadline one day early',
    apply: (w) => ({ opens_at: w.opens_at, closes_at: shift(w.closes_at, -1) }),
  },
  {
    name: 'deadline a month late',
    apply: (w) => ({ opens_at: w.opens_at, closes_at: shiftMonth(w.closes_at, 1) }),
  },
  {
    name: 'opening date wrong, deadline right',
    apply: (w) => ({ opens_at: shift(w.opens_at, -7), closes_at: w.closes_at }),
  },
  {
    name: 'both dates from the NEXT hunt on the page',
    apply: (w, all, i) => {
      const o = all[(i + 1) % all.length];
      if (o.opens_at === w.opens_at && o.closes_at === w.closes_at) return null;
      return { opens_at: o.opens_at, closes_at: o.closes_at };
    },
  },
  {
    name: "deadline from another PHASE of the same hunt",
    apply: (w, all) => {
      const base = w.name.replace(/Phase [IV]+|Round \d+/i, '').trim();
      const sib = all.find((o) => o.name !== w.name
        && o.name.replace(/Phase [IV]+|Round \d+/i, '').trim() === base
        && o.closes_at !== w.closes_at);
      return sib ? { opens_at: w.opens_at, closes_at: sib.closes_at } : null;
    },
  },
  {
    name: 'year advanced by one -- a stale mirror read as current',
    apply: (w) => ({ opens_at: shiftMonth(w.opens_at, 12), closes_at: shiftMonth(w.closes_at, 12) }),
  },
  {
    name: 'both dates invented outright',
    apply: (w) => ({ opens_at: '2026-03-03', closes_at: '2026-03-31' }),
  },
];

describe('BLIND AUDIT: can the draw-deadline gate say no?', () => {
  it('publishes every TRUE window -- otherwise the audit measures nothing', () => {
    const refused: string[] = [];
    for (const w of WINDOWS) {
      const { c, v, publishes } = gate(w);
      if (!publishes) refused.push(`${w.name} -> ${c.toFixed(2)} errors=${v.errors.join('; ')}`);
    }
    console.log(`[window-audit] true windows refused: ${refused.length}/${WINDOWS.length}`);
    for (const r of refused) console.log('   ' + r);
    expect(refused).toEqual([]);
  });

  it('auto-approves NO corrupted window', () => {
    const escapes: string[] = [];
    let generated = 0;
    const byFamily: Record<string, [number, number]> = {};

    for (const f of FAMILIES) {
      byFamily[f.name] = [0, 0];
      for (let i = 0; i < WINDOWS.length; i++) {
        const w = WINDOWS[i];
        const corrupt = f.apply(w, WINDOWS, i);
        if (!corrupt) continue;
        if (corrupt.opens_at === w.opens_at && corrupt.closes_at === w.closes_at) continue;
        generated++;
        byFamily[f.name][1]++;
        // The quote stays the TRUE quote: the model cites the right row and
        // reports dates that row does not carry. A fabricated quote would be
        // an easier failure and a less realistic one.
        const { c, publishes } = gate({ ...w, ...corrupt });
        if (publishes) {
          byFamily[f.name][0]++;
          escapes.push(`${f.name}\n        ${w.name}: ${w.opens_at}..${w.closes_at}`
            + ` -> ${corrupt.opens_at}..${corrupt.closes_at} scored ${c.toFixed(2)}`);
        }
      }
    }

    console.log(`[window-audit] ${generated - escapes.length}/${generated} corruptions caught`);
    for (const [k, [bad, n]] of Object.entries(byFamily)) {
      console.log(`   ${bad === 0 ? 'ok  ' : 'LEAK'} ${String(n - bad).padStart(3)}/${String(n).padEnd(3)} ${k}`);
    }
    for (const e of escapes.slice(0, 15)) console.log('   !! ' + e);
    expect(escapes).toEqual([]);
  });

  it('catches a deadline pinned on the WRONG hunt', () => {
    // The name shuffle. Florida is the hard case on purpose: every hunt here
    // shares most of its words with another, and what separates them is a
    // one-character phase marker. A gate that averages words rather than
    // requiring the marker cannot tell Phase I from Phase II -- measured at
    // 18% escape before QUALIFIER was required, 1% after.
    let shuffled = 0;
    let caught = 0;
    const leaks: string[] = [];
    for (let i = 0; i < WINDOWS.length; i++) {
      const mine = WINDOWS[i];
      const theirs = WINDOWS[(i + 7) % WINDOWS.length];
      if (theirs.closes_at === mine.closes_at) continue;
      shuffled++;
      const { c, publishes } = gate({
        name: mine.name, opens_at: theirs.opens_at, closes_at: theirs.closes_at, quote: mine.quote,
      });
      if (publishes) leaks.push(`${mine.name} given ${theirs.name}'s dates -> ${c.toFixed(2)}`);
      else caught++;
    }
    console.log(`[window-audit] ${caught}/${shuffled} name/date shuffles caught`);
    for (const l of leaks.slice(0, 10)) console.log('   !! ' + l);
    expect(leaks).toEqual([]);
  });

  it('refuses a window with no deadline at all, however sure the model is', () => {
    const w = WINDOWS[0];
    const { publishes, v } = gate({ ...w, closes_at: null, confidence: 0.99 });
    expect(publishes).toBe(false);
    expect(v.errors.join(' ')).toContain('no closes_at');
  });

  it('refuses results that land before the deadline', () => {
    const w = WINDOWS[0];
    const { publishes } = gate({ ...w, results_expected_at: shift(w.closes_at, -5), confidence: 0.99 });
    expect(publishes).toBe(false);
  });
});
