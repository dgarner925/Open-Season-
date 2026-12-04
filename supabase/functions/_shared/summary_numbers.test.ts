/**
 * The one condition on auto-approving a regulation summary.
 *
 * From 2026-12-04 summaries apply themselves without review. They are also the
 * most legally specific thing the extractor writes -- waiting periods,
 * allocations, minimum ages, fees -- so the one thing still checked is that
 * every figure in the body appears on the page it came from.
 */
import { describe, expect, it } from 'vitest';
import { summaryNumbersMissing } from './extraction.ts';

// A real page, abbreviated: Wyoming's bison licence rules, which produced one
// of the 70 summaries swept into publication on 2026-12-04.
const PAGE = `
  Licenses are issued for a specific hunt area, season dates and sex
  limitations. Any wild bison (Type 1) is a once-in-a-lifetime license.
  A cow or calf license (Type 4) requires a five-year waiting period before
  an applicant may apply again. Applicants must be at least 14 years of age
  before September 15 of the application year. Licenses are allocated 90/10
  between resident and nonresident applicants. The application fee is $15.
`;

describe('summaryNumbersMissing', () => {
  it('passes a summary whose every figure is on the page', () => {
    const body = [
      '- Licenses issued for a specific hunt area, season dates and sex limitations.',
      '- Type 4 requires a five-year wait before applying again.',
      '- Hunters must be at least 14 years old before September 15.',
      '- 90/10 resident/nonresident allocation; $15 application fee.',
    ].join('\n');
    expect(summaryNumbersMissing(body, PAGE)).toEqual([]);
  });

  it('CATCHES an invented waiting period', () => {
    const body = '- Type 4 requires a 12-year wait before applying again.';
    expect(summaryNumbersMissing(body, PAGE)).toEqual(['12']);
  });

  it('does NOT catch a figure that appears elsewhere on the page -- the known gap', () => {
    // "10-year wait" is wrong; the page says five. But the page also says
    // "allocated 90/10", so the digits are present and this check passes it.
    //
    // This is page-level grounding, not claim-level: it asks whether a figure
    // appears on the source at all, never whether it appears in the sentence
    // that would support it. Written down as a failing-by-design case rather
    // than left for someone to discover, because the test names above would
    // otherwise imply more than the function does.
    //
    // Making it claim-level would mean finding the row a prose summary came
    // from, and a summary has no row -- it is distilled from the whole page.
    // The cheap half is still worth having: an invented allocation, age, fee
    // or quota that appears nowhere IS caught, and that is the failure that
    // puts a wrong legal figure in front of a hunter.
    expect(summaryNumbersMissing('- Type 4 requires a 10-year wait.', PAGE)).toEqual([]);
  });

  it('CATCHES an invented minimum age', () => {
    const body = '- Hunters must be at least 18 years old.';
    expect(summaryNumbersMissing(body, PAGE)).toEqual(['18']);
  });

  it('CATCHES an invented allocation and an invented fee together', () => {
    const body = '- Licenses are allocated 80/20 between residents and nonresidents. Fee is $45.';
    expect(summaryNumbersMissing(body, PAGE)).toEqual(['80', '20', '45']);
  });

  it('ignores single digits, which prove nothing', () => {
    // "Type 7" is wrong, and this check is not the one that catches it: a lone
    // digit appears on every page of every regulation book. Checking it would
    // add false confidence, not evidence. Documented so the gap is known
    // rather than discovered.
    expect(summaryNumbersMissing('- Type 7 is once-in-a-lifetime.', PAGE)).toEqual([]);
  });

  it('is not fooled by a figure that is only a prefix of one on the page', () => {
    // The page says 90 and 15. A summary claiming 9 or 1 must not ground on
    // them -- that is the digit-boundary rule, and it is the same substring
    // trap that let "October 1" match "October 17" in groundDates.
    expect(summaryNumbersMissing('- allocated 90/10, fee $15.', PAGE)).toEqual([]);
    expect(summaryNumbersMissing('- a 900-licence quota.', PAGE)).toEqual(['900']);
    expect(summaryNumbersMissing('- a 145-day season.', PAGE)).toEqual(['145']);
  });

  it('tolerates thousands separators on either side', () => {
    expect(summaryNumbersMissing('- 4,500 licences.', 'A quota of 4500 licences.')).toEqual([]);
    expect(summaryNumbersMissing('- 4500 licences.', 'A quota of 4,500 licences.')).toEqual([]);
  });

  it('says nothing when there is no page text to check against', () => {
    // A PDF source reaches the model as base64 and never reaches us as text.
    // Returning "all missing" would hold every PDF-sourced summary for review
    // on no evidence; returning "none missing" is the honest shape, and the
    // caller records that numbers were not checked.
    expect(summaryNumbersMissing('- a 10-year wait and a $45 fee.', null)).toEqual([]);
  });

  it('reports each distinct figure once', () => {
    const body = '- 77 here, 77 again, and 77 once more.';
    expect(summaryNumbersMissing(body, PAGE)).toEqual(['77']);
  });

  it('passes a summary with no figures at all', () => {
    expect(summaryNumbersMissing('- Party applications are not accepted.', PAGE)).toEqual([]);
  });
});
