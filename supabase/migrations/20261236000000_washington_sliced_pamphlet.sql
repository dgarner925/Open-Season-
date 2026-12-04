-- Washington: the document page slicing was actually built for.
--
-- WDFW's Sport Fishing Rules pamphlet is 152 pages and 34.3 MB. It is over
-- BOTH hard limits at once -- the Messages API takes at most 100 pages in a
-- request, and 34 MB will not survive the in-worker base64 -- so unlike the
-- other twelve PDF states there is no version of "just read it" that works.
-- This is the case that made slice_pages worth building.
--
-- Cover states "Sport Fishing Rules Effective July 1, 2026 - June 30, 2027";
-- verified 2026-12-04 by reading the document.
--
-- WHERE THE URL CAME FROM, and why it is not wdfw.wa.gov. WDFW's own
-- regulations page renders the pamphlet link client-side, so a plain fetch
-- sees no PDF at all -- which is why this state sat in the "PDF-only"
-- category while being, in truth, a JavaScript-navigation problem. Guessing
-- publication numbers made it worse, not better: /publications/02700/ is a
-- real 8-page PDF and it is a research paper on 6PPD-Q in fish tissue.
-- eRegulations is WDFW's own publisher and serves the pamphlet at a plain
-- URL, which is where this points.
--
-- HOW THE SPANS WERE CHOSEN: by weighing every page, not by dividing 152 by
-- six. Median page re-emits at 0.17 MB and the heaviest (p13) at 1.59 MB, so
-- equal page counts would have given wildly unequal megabytes. These were
-- packed greedily to a 7.6 MB budget, leaving margin under the 9 MB cap:
--
--     3- 20   18 pp   6.87 MB   how to use, statewide general rules, salmon
--    21- 77   57 pp   4.65 MB   special rules by water, A-Z
--    78- 92   15 pp   6.69 MB   Columbia Basin rivers, then Westside
--    93-106   14 pp   6.74 MB   additional rules
--   107-135   29 pp   5.02 MB   species rules through shellfish
--
-- Page 1 is the cover and page 2 is blank, so both are skipped.
--
-- PAGES 136-152 ARE DELIBERATELY NOT READ. On the Water is freshwater, and
-- counting markers across that span gives 29 freshwater against 305 marine:
-- it is shellfish and seaweed rules, boater notices and whale-protection back
-- matter. FISHING_SYSTEM instructs the model to return empty for a saltwater
-- page, so registering it would buy a correct empty answer for ~40k tokens a
-- night.
--
-- 107-135 IS read even though it is mostly marine (137 freshwater markers
-- against 355), because 137 is not noise and a slice that misses a rule
-- produces silence -- and silence here is indistinguishable from "Washington
-- has no such rule". Where the evidence was mixed the span stays in; it is
-- pruned only where the evidence is one-sided.
--
-- The five rows share one URL and differ by a #pages-... fragment, because
-- sources.url is UNIQUE and a fragment is never sent to a server. The
-- fragment is a label; slice_pages does the cutting, and the content hash is
-- taken over the slice so the five are not mistaken for each other.
--
-- Probe each before trusting it, and again when the 2027-28 pamphlet lands --
-- the page numbers will move and slicePdfPages throws rather than guessing:
--   POST extract-source { "probe": true, "sourceId": "<id>" }

insert into sources (state_id, agency_name, url, doc_type, purpose, slice_pages, notes)
select s.id, v.agency_name, v.url, 'pdf'::source_doc_type, 'fishing_rules',
       v.slice_pages, v.notes
from (values
  ('WA', 'Washington Department of Fish and Wildlife',
   'https://www.eregulations.com/assets/docs/guides/26WAFW_LR2.pdf#pages-3-20',
   '3-20',
   'Sport Fishing Rules part 1 of 5: how to use the pamphlet, statewide '
   'general rules, licence requirements, adult salmon. Pages 3-20 of 152 '
   '(6.87 MB of 34.3 MB). Effective July 1, 2026 - June 30, 2027; verified '
   '2026-12-04. Pages 1-2 are the cover and a blank.'),
  ('WA', 'Washington Department of Fish and Wildlife',
   'https://www.eregulations.com/assets/docs/guides/26WAFW_LR2.pdf#pages-21-77',
   '21-77',
   'Sport Fishing Rules part 2 of 5: special rules by water, alphabetical. '
   'Pages 21-77 of 152 (4.65 MB). This is the bulk of the per-water freshwater '
   'limits. Effective July 1, 2026 - June 30, 2027.'),
  ('WA', 'Washington Department of Fish and Wildlife',
   'https://www.eregulations.com/assets/docs/guides/26WAFW_LR2.pdf#pages-78-92',
   '78-92',
   'Sport Fishing Rules part 3 of 5: Columbia Basin rivers special rules, then '
   'Westside. Pages 78-92 of 152 (6.69 MB). Effective July 1, 2026 - June 30, '
   '2027.'),
  ('WA', 'Washington Department of Fish and Wildlife',
   'https://www.eregulations.com/assets/docs/guides/26WAFW_LR2.pdf#pages-93-106',
   '93-106',
   'Sport Fishing Rules part 4 of 5: additional rules. Pages 93-106 of 152 '
   '(6.74 MB). The most densely freshwater span in the pamphlet -- 582 '
   'freshwater markers against 2 marine. Effective July 1, 2026 - June 30, '
   '2027.'),
  ('WA', 'Washington Department of Fish and Wildlife',
   'https://www.eregulations.com/assets/docs/guides/26WAFW_LR2.pdf#pages-107-135',
   '107-135',
   'Sport Fishing Rules part 5 of 5: species rules through shellfish. Pages '
   '107-135 of 152 (5.02 MB). Mostly marine (137 freshwater markers against '
   '355) but kept, because a slice that misses a rule produces silence and '
   'silence reads as "no such rule". Pages 136-152 are NOT registered: 29 '
   'freshwater markers against 305, i.e. shellfish, seaweed and back matter. '
   'Effective July 1, 2026 - June 30, 2027.')
) as v(state_code, agency_name, url, slice_pages, notes)
join states s on s.code = v.state_code
where not exists (
  select 1 from sources x where x.url = v.url and x.state_id = s.id
);
