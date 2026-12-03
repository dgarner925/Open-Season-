-- Fishing sources for ten more states: DE, IA, IN, LA, MD, NH, NJ, NV, OR, RI.
--
-- Registering a source only tells the extractor where to read. It does NOT
-- launch a state: states.otw_launched stays false until the rules are
-- extracted and graded.
--
-- HOW THESE TEN WERE CHOSEN, out of 38 surveyed on 2026-12-03.
--
-- 1. "Last Updated" alone is not currency. Six states share the date
--    October 20, 2026 on their `fishing-regulations` page while their actual
--    rules pages date from 2022-2025: that date is an eRegulations platform
--    refresh, not new content. Every page below was fetched and read.
-- 2. No page here carries a prior-edition string. The test that caught
--    Wisconsin ("2025-2026 Fishing Season Dates, Effective April 1, 2025")
--    and Kentucky ("2025-26 Season Dates") finds nothing on any of these.
-- 3. FRESHWATER ONLY. On the Water is a freshwater product, and a saltwater
--    page transcribed as freshwater is a defect this project has already
--    shipped once -- Georgia's "Finfish Seasons" page turned out to be
--    saltwater. So Delaware's tidal pages, Maryland's Atlantic and Chesapeake
--    pages, and the saltwater pages for LA, NH, NJ and RI are all left out on
--    purpose, and Massachusetts is absent entirely: the only current page it
--    has is saltwater.
--
-- Rejected as stale by a full edition, recorded so nobody re-registers them:
--   AZ, CA, CT 2025;  CO, ID, IL, KS, ME 2023;  AR 2022;  HI 2023;
--   KY 2023/2025;  MI, PA 2025;  MN 2023/2025;  NE 2025;  WI 2025-26.
-- Alaska has no readable eRegulations fishing hub.

insert into sources (state_id, agency_name, url, doc_type, purpose, notes)
select s.id, v.agency_name, v.url, 'webpage', 'fishing_rules', v.notes
from (values
  -- DE
  ('DE', 'Delaware Division of Fish and Wildlife', 'https://www.eregulations.com/delaware/fishing/non-tidal-season-size-creel-limits',
   'Non-tidal (freshwater) seasons, size and creel limits. Page dated February 6, 2026.'),
  ('DE', 'Delaware Division of Fish and Wildlife', 'https://www.eregulations.com/delaware/fishing/non-tidal-fishing-regulations',
   'General non-tidal (freshwater) regulations. Page dated February 6, 2026.'),
  ('DE', 'Delaware Division of Fish and Wildlife', 'https://www.eregulations.com/delaware/fishing/freshwater-trout-fishing',
   'Freshwater trout waters and their seasons. Page dated September 23, 2026.'),
  -- IA
  ('IA', 'Iowa Department of Natural Resources', 'https://www.eregulations.com/iowa/fishing/fishing-seasons-and-limits',
   'Statewide seasons, daily limits and length limits. Page dated September 23, 2026.'),
  ('IA', 'Iowa Department of Natural Resources', 'https://www.eregulations.com/iowa/fishing/general-fishing-regulations',
   'General statewide regulations. Page dated September 23, 2026.'),
  -- IN
  ('IN', 'Indiana Department of Natural Resources', 'https://www.eregulations.com/indiana/fishing/bass-regulations',
   'Black bass limits, statewide and by water. Page dated February 19, 2026.'),
  ('IN', 'Indiana Department of Natural Resources', 'https://www.eregulations.com/indiana/fishing/inland-trout-regulations',
   'Inland trout seasons and limits. Page dated February 19, 2026.'),
  ('IN', 'Indiana Department of Natural Resources', 'https://www.eregulations.com/indiana/fishing/ohio-river-regulations',
   'Ohio River boundary-water limits. Page dated September 23, 2026.'),
  ('IN', 'Indiana Department of Natural Resources', 'https://www.eregulations.com/indiana/fishing/lake-michigan-regulations',
   'Lake Michigan (freshwater) salmon and trout limits. Page dated February 19, 2026.'),
  -- LA
  ('LA', 'Louisiana Department of Wildlife and Fisheries', 'https://www.eregulations.com/louisiana/fishing/freshwater-creel-size-limits',
   'Freshwater creel and size limits by species. Page dated October 5, 2026.'),
  ('LA', 'Louisiana Department of Wildlife and Fisheries', 'https://www.eregulations.com/louisiana/fishing/freshwater-fishing',
   'General freshwater regulations. Page dated October 5, 2026.'),
  -- MD
  ('MD', 'Maryland Department of Natural Resources', 'https://www.eregulations.com/maryland/fishing/freshwater-seasons-sizes-limits',
   'Freshwater seasons, sizes and creel limits. Page dated September 16, 2026.'),
  ('MD', 'Maryland Department of Natural Resources', 'https://www.eregulations.com/maryland/fishing/freshwater-fishing-regulations',
   'General freshwater regulations. Page dated January 27, 2026.'),
  ('MD', 'Maryland Department of Natural Resources', 'https://www.eregulations.com/maryland/fishing/put-and-take-trout-fishing-areas',
   'Put-and-take trout waters and their seasons. Page dated September 16, 2026.'),
  ('MD', 'Maryland Department of Natural Resources', 'https://www.eregulations.com/maryland/fishing/special-management-areas-all-species',
   'Waters carrying special management regulations. Page dated January 27, 2026.'),
  -- NH
  ('NH', 'New Hampshire Fish and Game Department', 'https://www.eregulations.com/newhampshire/fishing/freshwater',
   'Freshwater seasons and limits. Page dated November 3, 2026.'),
  -- NJ
  ('NJ', 'New Jersey Division of Fish and Wildlife', 'https://www.eregulations.com/newjersey/fishing/freshwater',
   'Freshwater seasons and limits. Page dated November 3, 2026.'),
  -- NV
  ('NV', 'Nevada Department of Wildlife', 'https://www.eregulations.com/nevada/fishing/general-statewide-regulations',
   'Statewide limits and general regulations. Page dated September 23, 2026.'),
  ('NV', 'Nevada Department of Wildlife', 'https://www.eregulations.com/nevada/fishing/eastern-region-regulations',
   'Eastern region waters and their exceptions. Page dated September 23, 2026.'),
  ('NV', 'Nevada Department of Wildlife', 'https://www.eregulations.com/nevada/fishing/southern-region-regulations',
   'Southern region waters and their exceptions. Page dated September 23, 2026.'),
  ('NV', 'Nevada Department of Wildlife', 'https://www.eregulations.com/nevada/fishing/western-region-regulations',
   'Western region waters and their exceptions. Page dated September 23, 2026.'),
  ('NV', 'Nevada Department of Wildlife', 'https://www.eregulations.com/nevada/fishing/new-striper-limit-on-lakes-mead-and-mohave',
   'Revised striped bass limit, Lakes Mead and Mohave. Page dated February 11, 2026.'),
  -- OR
  ('OR', 'Oregon Department of Fish and Wildlife', 'https://www.eregulations.com/oregon/fishing/general-statewide-regulations',
   'Statewide freshwater regulations. Page dated January 6, 2026.'),
  ('OR', 'Oregon Department of Fish and Wildlife', 'https://www.eregulations.com/oregon/fishing/bag-possession-limits',
   'Bag and possession limits by species. Page dated July 24, 2026.'),
  -- RI
  ('RI', 'Rhode Island Department of Environmental Management', 'https://www.eregulations.com/rhodeisland/fishing/freshwater',
   'Freshwater seasons and limits. Page dated November 3, 2026.')
) as v(state_code, agency_name, url, notes)
join states s on s.code = v.state_code
on conflict (url) do nothing;
