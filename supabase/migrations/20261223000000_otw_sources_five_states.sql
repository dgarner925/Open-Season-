-- Fishing (On the Water) sources for five more states: TX, MO, VA, NC, OK.
--
-- Registering a source only tells the extractor where to read. It does NOT
-- launch a state: states.otw_launched stays false until the rules are
-- extracted and graded. Nothing in this file is reader-visible.
--
-- EVERY URL BELOW WAS FETCHED AND DATED on 2026-12-03 before being written
-- here, because the failure that matters is not a dead link -- it is a live
-- page serving LAST season. See the notes column for each page's own
-- "Last Updated" line.
--
-- Deliberately EXCLUDED after checking, all stale by a full edition:
--   WI  eregulations  "2025-2026 Fishing Season Dates (Effective April 1, 2025)"
--   KY  eregulations  "Last Updated: August 28, 2025", "2025-26 Season Dates"
--   MN  eregulations  "Last Updated: April 13, 2023"
--   MI  eregulations  "Last Updated: May 9, 2025"
--   PA  eregulations  "Last Updated: May 19, 2025"
-- Kentucky's own agency page (fw.ky.gov) answers 403 to automated fetches, so
-- the extractor cannot read it either; it is not registered.
--
-- TX and MO are the agency's own .gov pages rather than an eRegulations
-- mirror, which is both better provenance and a real source link.

insert into sources (state_id, agency_name, url, doc_type, purpose, slice_from, slice_to, notes)
select s.id, v.agency_name, v.url, 'webpage', 'fishing_rules', v.slice_from, v.slice_to, v.notes
from (values
  -- ---------------------------------------------------------------- Texas
  ('TX', 'Texas Parks and Wildlife Department',
   'https://tpwd.texas.gov/regulations/outdoor-annual/fishing/freshwater-fishing/bag-length-limits',
   null, null,
   'Statewide freshwater bag and length limits. Official TPWD Outdoor Annual; verified 200 on 2026-12-03.'),
  ('TX', 'Texas Parks and Wildlife Department',
   'https://tpwd.texas.gov/regulations/outdoor-annual/fishing/freshwater-fishing/freshwater-fishing-laws-and-exceptions/',
   null, null,
   'Per-waterbody exceptions to the statewide limits, alphabetical by water. Verified 200 on 2026-12-03. Statewide limits apply everywhere this page does not override them.'),

  -- ------------------------------------------------------------- Missouri
  ('MO', 'Missouri Department of Conservation',
   'https://mdc.mo.gov/fishing/seasons/species',
   null, null,
   'Statewide seasons, daily limits and length limits by species. Official MDC page; verified 200 on 2026-12-03, text carries the 2026 dates.'),
  ('MO', 'Missouri Department of Conservation',
   'https://mdc.mo.gov/fishing/regulations/special-waterbody-regulations',
   null, null,
   'Special regulations that override the statewide limits on named waters. Verified 200 on 2026-12-03.'),

  -- ------------------------------------------------------------- Virginia
  ('VA', 'Virginia Department of Wildlife Resources',
   'https://www.eregulations.com/virginia/fishing/creel-length-limits',
   null, null,
   'Statewide creel and length limits by species. Page states "Last Updated: August 17, 2026".'),
  ('VA', 'Virginia Department of Wildlife Resources',
   'https://www.eregulations.com/virginia/fishing/special-regulation-trout-waters',
   null, null,
   'Trout waters carrying regulations other than the statewide ones. Page states "Last Updated: August 17, 2026".'),

  -- ------------------------------------------------------- North Carolina
  -- NC already had warm-water game fish (two slices) and general mountain
  -- trout. These three fill the gaps behind its 2 published waters.
  ('NC', 'North Carolina Wildlife Resources Commission',
   'https://www.eregulations.com/northcarolina/fishing/nongame-fish-size-creel-limits',
   null, null,
   'Nongame fish size and creel limits. Page states "Last Updated: July 13, 2026".'),
  ('NC', 'North Carolina Wildlife Resources Commission',
   'https://www.eregulations.com/northcarolina/fishing/mountain-trout-regulations-counties-a-m',
   null, null,
   'Mountain trout waters by county, A-M. Page states "Last Updated: July 13, 2026".'),
  ('NC', 'North Carolina Wildlife Resources Commission',
   'https://www.eregulations.com/northcarolina/fishing/mountain-trout-regulations-counties-n-z',
   null, null,
   'Mountain trout waters by county, N-Z. Page states "Last Updated: July 13, 2026".'),

  -- ------------------------------------------------------------- Oklahoma
  ('OK', 'Oklahoma Department of Wildlife Conservation',
   'https://www.eregulations.com/oklahoma/fishing/statewide-daily-size-limits',
   null, null,
   'Statewide daily and size limits by species. Page states "Last Updated: September 17, 2026".'),
  ('OK', 'Oklahoma Department of Wildlife Conservation',
   'https://www.eregulations.com/oklahoma/fishing/public-fishing-areas-special-regulations',
   null, null,
   'Public fishing areas and the waters carrying special regulations. Page states "Last Updated: September 22, 2026".'),
  ('OK', 'Oklahoma Department of Wildlife Conservation',
   'https://www.eregulations.com/oklahoma/fishing/trout-regulations',
   null, null,
   'Trout area seasons and limits. Page states "Last Updated: September 21, 2026".')
) as v(state_code, agency_name, url, slice_from, slice_to, notes)
join states s on s.code = v.state_code
on conflict (url) do nothing;
