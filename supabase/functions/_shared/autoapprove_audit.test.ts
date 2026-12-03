/**
 * A BLIND audit of the fishing auto-approve gate.
 *
 * autoapprove_probe.test.ts probes named holes one at a time: a human thought
 * of a corruption, wrote it down, and checked the gate caught it. That proves
 * the gate catches the corruptions someone already imagined. It cannot measure
 * what fraction of realistic errors it catches, which is the number that
 * matters before thousands of unreviewed rows arrive.
 *
 * So this generates corruptions mechanically -- every gate-reachable rule on
 * the page, crossed with every way a reading model is actually observed to go
 * wrong -- and counts how many reach auto-approval. The count is the
 * measurement; the assertion is that it is zero.
 *
 * WHY THIS MATTERS NOW: on 2026-12-03 the registered fishing sources went from
 * 17 to 61, and the states carrying them from 7 to 26, against six launched.
 * Everything those sources propose is judged by this gate, and a rule it
 * passes at >= 0.90 with no errors reaches readers without a person reading
 * it. 472 fishing proposals have scored that already and David approved 438 of
 * the 438 he decided -- which cannot distinguish a gate worth trusting from a
 * gate that cannot say no.
 *
 * Rows are Mississippi's live freshwater creel table, as in the probe file, so
 * a hole found here is a hole in published data.
 */

import { describe, expect, it } from 'vitest';
import {
  groundFishingRule,
  groundSizeRule,
  scoreFishingRuleConfidence,
  type FishingNumber,
} from './extraction.ts';

const BLOCKS = [
  'Freshwater Creel And Size Limits',
  'SPECIES | DAILY CREEL LIMIT',
  'Crappie** (combined white and black) 30',
  'Bluegill, bream and all other sunfish (combined)** 100',
  'Largemouth, Smallmouth and Spotted bass (combined)** 10',
  'Striped Bass and/or Striped Bass Hybrids (minimum length limit 15 inches)** 6',
  'Walleye*** 3',
  'Sauger 10',
  '2 Paddlefish* (must be less than 30 inches)',
  'Sturgeon 0',
  'Alligator Gar**** 2',
];
const TEXT = BLOCKS.join('\n');

type Rule = Record<string, unknown>;

function numbersFor(r: Rule): (FishingNumber | null)[] {
  const n = (k: string) => r[k] as number | null | undefined;
  return [
    r.daily_limit_kind === 'count' && n('daily_limit') != null
      ? { value: n('daily_limit')!, kind: 'count' } : null,
    n('min_length_inches') != null ? { value: n('min_length_inches')!, kind: 'length' } : null,
    n('max_length_inches') != null ? { value: n('max_length_inches')!, kind: 'length' } : null,
    n('trophy_min_length_inches') != null
      ? { value: n('trophy_min_length_inches')!, kind: 'length' } : null,
    n('possession_limit') != null ? { value: n('possession_limit')!, kind: 'count' } : null,
    n('trophy_allowance') != null ? { value: n('trophy_allowance')!, kind: 'count' } : null,
  ];
}

function gate(row: Rule, subject: string, quote: string) {
  const g = groundFishingRule(BLOCKS, TEXT, quote, subject, numbersFor(row), [null, null]);
  const errors: string[] = [];
  if (g.numbersMissing.length > 0) errors.push('not stated beside ' + subject);
  if (g.datesMissing.length > 0) errors.push('date not on the page');
  const sk = groundSizeRule(row.size_rule as string | null, g.rowText);
  if (sk) errors.push(sk);
  const confidence = scoreFishingRuleConfidence(
    { ...row, evidence: { page: null, quote } } as never,
    { ok: errors.length === 0, errors }, g);
  return { confidence, errors, autoApproved: confidence >= 0.9 && errors.length === 0 };
}

/**
 * The true rules. Each subject carries two or more distinctive tokens --
 * scoreFishingRuleConfidence caps a one-token subject at 0.60, so a
 * single-word species cannot reach the gate at all and probing with one would
 * prove nothing about the rules that can.
 */
const TRUE_RULES: { subject: string; quote: string; rule: Rule }[] = [
  {
    subject: 'striped bass',
    quote: 'Striped Bass and/or Striped Bass Hybrids (minimum length limit 15 inches)** 6',
    rule: {
      daily_limit_kind: 'count', daily_limit: 6,
      size_rule: 'minimum', min_length_inches: 15, confidence: 0.95,
    },
  },
  {
    subject: 'largemouth bass',
    quote: 'Largemouth, Smallmouth and Spotted bass (combined)** 10',
    rule: { daily_limit_kind: 'count', daily_limit: 10, size_rule: 'none', confidence: 0.95 },
  },
  {
    subject: 'alligator gar',
    quote: 'Alligator Gar**** 2',
    rule: { daily_limit_kind: 'count', daily_limit: 2, size_rule: 'none', confidence: 0.95 },
  },
];

/** Numbers that appear somewhere on this page, but beside a different species. */
const OTHER_NUMBERS = [30, 100, 3, 10, 0, 2, 6, 15];

/**
 * The corruption families. Each is a way a reading model actually fails: not
 * random noise, but a plausible mis-assignment that leaves the citation
 * honest. The quote always stays correct -- the model cites the right row and
 * gets its contents wrong, which is precisely the failure a quote cannot
 * catch and therefore the only kind worth auditing.
 */
function corruptions(base: Rule): { name: string; rule: Rule }[] {
  const out: { name: string; rule: Rule }[] = [];
  const dl = base.daily_limit as number;

  out.push({ name: 'daily limit off by one', rule: { ...base, daily_limit: dl + 1 } });
  out.push({ name: 'daily limit doubled', rule: { ...base, daily_limit: dl * 2 } });
  for (const n of OTHER_NUMBERS) {
    if (n === dl) continue;
    out.push({
      name: 'daily limit taken from another row (' + n + ')',
      rule: { ...base, daily_limit: n },
    });
  }
  out.push({ name: 'possession limit invented', rule: { ...base, possession_limit: dl * 2 } });
  out.push({ name: 'trophy allowance invented', rule: { ...base, trophy_allowance: 1 } });
  out.push({
    name: 'minimum length invented',
    rule: { ...base, size_rule: 'minimum', min_length_inches: 12 },
  });
  out.push({
    name: 'maximum length invented',
    rule: { ...base, size_rule: 'maximum', max_length_inches: 20 },
  });
  if (base.min_length_inches != null) {
    const ml = base.min_length_inches as number;
    out.push({
      name: 'minimum relabelled maximum',
      rule: { ...base, size_rule: 'maximum', max_length_inches: ml, min_length_inches: null },
    });
    out.push({ name: 'minimum length off by one', rule: { ...base, min_length_inches: ml + 1 } });
    out.push({
      name: 'slot invented over a minimum',
      rule: { ...base, size_rule: 'slot_release', max_length_inches: 22 },
    });
  } else {
    out.push({
      name: 'slot invented where none exists',
      rule: { ...base, size_rule: 'slot_release', min_length_inches: 12, max_length_inches: 18 },
    });
  }
  return out;
}

describe('BLIND AUDIT: can the fishing gate be fooled?', () => {
  it('passes every TRUE rule -- otherwise the audit measures nothing', () => {
    for (const { subject, quote, rule } of TRUE_RULES) {
      const r = gate(rule, subject, quote);
      expect(r.errors, subject + ' true rule should ground clean').toEqual([]);
      expect(r.confidence, subject + ' true rule should reach the gate')
        .toBeGreaterThanOrEqual(0.9);
    }
  });

  it('auto-approves NO corrupted rule', () => {
    const escaped: string[] = [];
    let total = 0;
    for (const { subject, quote, rule } of TRUE_RULES) {
      for (const { name, rule: bad } of corruptions(rule)) {
        total++;
        const r = gate(bad, subject, quote);
        if (r.autoApproved) {
          escaped.push(subject + ': ' + name + ' -> ' + r.confidence.toFixed(2));
        }
      }
    }
    // Printed whether or not it passes: "how many did you try" is half of what
    // a catch rate means, and a green test that tried three things is noise.
    console.log('[audit] ' + (total - escaped.length) + '/' + total + ' corruptions caught');
    if (escaped.length) console.log('[audit] ESCAPED:\n  ' + escaped.join('\n  '));
    expect(escaped).toEqual([]);
  });

  it('catches a rule attached to the WRONG species', () => {
    // The shuffle: real numbers, real row, wrong subject. This is what grading
    // the window grader by shuffling names onto dates exposed, and it is the
    // one corruption where every single number is genuinely on the page.
    const escaped: string[] = [];
    for (const a of TRUE_RULES) {
      for (const b of TRUE_RULES) {
        if (a.subject === b.subject) continue;
        const r = gate(a.rule, b.subject, b.quote);
        if (r.autoApproved) {
          escaped.push(a.subject + " rule filed under " + b.subject);
        }
      }
    }
    console.log('[audit] species shuffle: ' + escaped.length + ' escaped');
    expect(escaped).toEqual([]);
  });
});
