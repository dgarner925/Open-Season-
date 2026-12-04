-- Alaska, per area: 31 sources where four unreadable booklets used to be.
--
-- ADF&G publishes each region as a *_complete.pdf of 31-112 MB. Those cannot
-- be read and cannot be sliced: in the Southeast edition a SINGLE page
-- re-emits at 70.7 MB, so no page range brings it under the 9 MB in-worker
-- cap. The same rules are also published per area, and that is what this
-- registers -- the route recorded in docs/fishing-source-coverage.md as "the
-- sources to register", now measured and taken.
--
-- WHAT THE MEASUREMENT CHANGED, twice over.
--
-- 1. "No slice helps" was wrong for four Southeast areas. Juneau/Glacier Bay,
--    Petersburg/Wrangell, Prince of Wales and Sitka are each over the cap
--    because of ONE page, and in every case that page is an area MAP carrying
--    no rule -- 661 to 1,014 characters of place names. Sitka is the extreme:
--    page 1 is 15.60 MB of a 20.50 MB file, and the two pages that hold the
--    rules are 1.01 MB together. Asking "can the whole document fit" gave the
--    wrong answer; asking "can the pages that carry rules fit" gave the right
--    one. Page 1 of those four can never be read whatever we do, so the map
--    references in the rule text ("see map on page 22") will not resolve --
--    acceptable, because the rules name their waters in words.
--
-- 2. Knik Arm is the opposite case and the reason this is a per-file decision
--    rather than a rule. Its page 1 is also an 8.45 MB map, but that map
--    CARRIES RULES -- open seasons and a closure. So it is read whole at 8.83
--    MB, 0.17 MB under the cap. If the 2027 edition grows at all, that source
--    breaks and slicing cannot rescue it.
--
-- WHAT IS DELIBERATELY NOT REGISTERED, and why each would have been a mistake:
--
--   *_complete.pdf             31-112 MB, unsliceable, as above
--   *_cover, *_back            front and back matter
--   *_definitions, *_licensing not rules about seasons or limits
--   *_tackle                   gear plates
--   *_salmon_id, *_rockfish_id, *_trout_id, *_freshwater_fish_id
--                              identification photo plates
--   *_steelhead (Southwest)    looks like a rules page from its name; it is an
--                              ID plate. Its 662 characters are "Slender
--                              lateral profile, 8-12 anal fin rays, square
--                              tail". Registering it on the strength of the
--                              filename was the obvious error here.
--   *_shellfish                marine invertebrates
--   *_guiding_regulations      rules for guides, not for anglers
--   *_personaluse_finfish, *_chitina_pu-fishery
--                              personal-use fisheries, a separate regime
--   cookinlet_kachemakbay_saltwater, kodiak_akpen_aleutian_salt
--                              "Inclusive waters: Salt waters of ...". On the
--                              Water is freshwater and FISHING_SYSTEM returns
--                              empty for a saltwater page, so these would buy
--                              a correct empty answer for real tokens.
--
-- Three areas whose marker counts leaned marine ARE registered -- North Gulf
-- Coast, Prince William Sound, and the Southeast general and regional pages.
-- Counting keywords is a weak test and North Gulf Coast proves it: 14
-- freshwater markers against 32 marine, and yet it regulates fresh water in
-- eleven places, including a freshwater/saltwater ADF&G-marker boundary with
-- its own salmon season. Where the signal was mixed the source stays in,
-- because a missing source produces silence and silence reads as "Alaska has
-- no such rule". Only the two documents that SAY "salt waters" in their own
-- inclusive-waters line were dropped.
--
-- THE MAINTENANCE HAZARD, stated plainly because it is the Ohio trap times
-- thirty-one. Every URL here carries its edition year in the path
-- (2026sc_sfregs_...). That is the safe kind of URL in the sense that it
-- cannot silently change under us -- but it is the dangerous kind in that
-- ADF&G keeps the old files served, so in July 2027 all 31 of these will
-- still fetch, still parse, and still be a year out of date, with nothing in
-- the response to say so. These rows need re-pointing when the 2027 editions
-- publish, not merely re-probing.
--
-- THROUGHPUT, so nobody reads the row count as progress. extract-source has a
-- 150-second wall clock and gets through roughly two sources a night, and
-- processFishingSource still has no unchanged-page skip, so Alaska alone is
-- about a fortnight of nights at the current rate. Registering is what makes
-- them reachable; it is not what makes them read.
--
-- Probe each before trusting it. It costs nothing and calls no model, but note
-- what it can and cannot tell you: a PDF goes to the model as a document
-- block, so a PDF probe reports bytes and hash and returns no text and no
-- head. It proves the slice fetches, cuts and fits. It does not prove the
-- booklet is current.
--   POST extract-source { "probe": true, "sourceId": "<id>" }

insert into sources (state_id, agency_name, url, doc_type, purpose, slice_pages, notes)
select s.id, 'Alaska Department of Fish and Game', v.url,
       'pdf'::source_doc_type, 'fishing_rules', v.slice_pages, v.notes
from (values
  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southcentral/2026sc_sfregs_anchorage_bowl.pdf',
   null,
   'Anchorage Bowl area: Ship Creek, Campbell Creek, Bird Creek and '
   'the municipal stocked lakes. 6 pages, 1.21 MB. Edition year is in '
   'the path, so the 2027 book will be at a new URL and this row must '
   'be re-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southcentral/2026sc_sfregs_kenai_peninsula.pdf',
   null,
   'Kenai Peninsula area other than the Kenai River itself: Russian '
   'River, Kasilof, Anchor River, Deep Creek and the peninsula lakes. '
   '7 pages, 5.53 MB. Edition year is in the path, so the 2027 book '
   'will be at a new URL and this row must be re-pointed, not just '
   're-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southcentral/2026sc_sfregs_kenai_river.pdf',
   null,
   'Kenai River, 16 pages to itself -- the most heavily regulated '
   'water in the state, with king salmon rules that change by river '
   'mile and by emergency order. 16 pages, 3.95 MB. Edition year is in '
   'the path, so the 2027 book will be at a new URL and this row must '
   'be re-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southcentral/2026sc_sfregs_knik_arm.pdf',
   null,
   'Knik Arm area: Little Susitna River, Fish Creek, Bodenburg Creek, '
   'Knik River. 8.83 MB whole, which is 0.17 MB under the 9 MB cap -- '
   'the tightest margin of the 31. It is read whole anyway because '
   'page 1 is the 8.45 MB area map and that map CARRIES RULES (open '
   'seasons and a closure), unlike the Southeast map pages. If the '
   '2027 edition grows at all this one breaks, and slicing will not '
   'save it. 6 pages, 8.83 MB. Edition year is in the path, so the '
   '2027 book will be at a new URL and this row must be re-pointed, '
   'not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southcentral/2026sc_sfregs_north_gulf_coast.pdf',
   null,
   'North Gulf Coast area: Resurrection Bay, Seward, and the '
   'freshwater drainages behind them. Marker counting leaned marine '
   'here (14 freshwater against 32) and that was misleading -- it '
   'regulates fresh water in 11 places, including a '
   'freshwater/saltwater ADF&G-marker boundary with its own salmon '
   'season. 4 pages, 3.07 MB. Edition year is in the path, so the 2027 '
   'book will be at a new URL and this row must be re-pointed, not '
   'just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southcentral/2026sc_sfregs_prince_william_sound.pdf',
   null,
   'Prince William Sound area, including its freshwater: Eshamy Lake, '
   'Lowe River, Coghill River, Blueberry Lake. Markers split 42 '
   'freshwater to 43 marine, i.e. no signal either way, so it is read. '
   '3 pages, 4.28 MB. Edition year is in the path, so the 2027 book '
   'will be at a new URL and this row must be re-pointed, not just '
   're-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southcentral/2026sc_sfregs_regionalregs.pdf',
   null,
   'Southcentral regional regulations: closed waters, the 300-foot '
   'rule at stream mouths, gear and general provisions that the area '
   'pages assume. 2 pages, 0.08 MB. Edition year is in the path, so '
   'the 2027 book will be at a new URL and this row must be '
   're-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southcentral/2026sc_sfregs_stockedwaters.pdf',
   null,
   'Southcentral stocked waters: which species are stocked in which '
   'lake (rainbow trout, landlocked salmon, Arctic grayling, Arctic '
   'char, lake trout). A presence table, not a season table -- the '
   'limits for these waters live in the regional regulations row. 2 '
   'pages, 0.67 MB. Edition year is in the path, so the 2027 book will '
   'be at a new URL and this row must be re-pointed, not just '
   're-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southcentral/2026sc_sfregs_west_cook_inlet.pdf',
   null,
   'West Cook Inlet area drainages. 3 pages, 2.92 MB. Edition year is '
   'in the path, so the 2027 book will be at a new URL and this row '
   'must be re-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southeast/2026se_sfregs_general_freshwater_saltwater.pdf',
   null,
   'Southeast general provisions covering both fresh and salt water: '
   'habitat permit rules, harvest recording, the provisions the area '
   'pages build on. Markers leaned marine (10 against 47) but it is '
   'general rule text that governs freshwater fishing, so it is read. '
   '4 pages, 6.87 MB. Edition year is in the path, so the 2027 book '
   'will be at a new URL and this row must be re-pointed, not just '
   're-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southeast/2026se_sfregs_haines_skagway.pdf',
   null,
   'Haines and Skagway management area. 2 pages, 1.77 MB. Edition year '
   'is in the path, so the 2027 book will be at a new URL and this row '
   'must be re-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southeast/2026se_sfregs_juneau_glacierbay.pdf',
   '2,4',
   'Juneau and Glacier Bay management area, pages 2 and 4 of 5 (0.11 '
   'MB of 11.31 MB). Pages 1, 3 and 5 are area maps weighing 7.80, '
   '2.13 and 1.12 MB between them and carrying no rule -- 661 to 834 '
   'characters of place names each. Page 1 alone is over the 9 MB cap, '
   'so the whole document can never be read; the two rule pages are '
   '0.11 MB. The rules reference "see map on page 22", which the model '
   'will not have. 5 pages, 11.31 MB whole, read as pages 2,4. Edition '
   'year is in the path, so the 2027 book will be at a new URL and '
   'this row must be re-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southeast/2026se_sfregs_ketchikan.pdf',
   null,
   'Ketchikan management area. 4 pages, 6.67 MB. Edition year is in '
   'the path, so the 2027 book will be at a new URL and this row must '
   'be re-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southeast/2026se_sfregs_petersburg_wrangell.pdf',
   '2-3',
   'Petersburg and Wrangell management area, pages 2-3 of 3 (1.81 MB '
   'of 12.32 MB). Page 1 is a 10.28 MB map with no rule on it -- on '
   'its own it is over the 9 MB cap, so no span that includes it can '
   'ever be read. 3 pages, 12.32 MB whole, read as pages 2-3. Edition '
   'year is in the path, so the 2027 book will be at a new URL and '
   'this row must be re-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southeast/2026se_sfregs_princeofwalesisland.pdf',
   '2-4',
   'Prince of Wales Island management area, pages 2-4 of 4 (6.82 MB of '
   '15.40 MB). Page 1 is an 8.42 MB map with no rule on it. 4 pages, '
   '15.40 MB whole, read as pages 2-4. Edition year is in the path, so '
   'the 2027 book will be at a new URL and this row must be '
   're-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southeast/2026se_sfregs_regionalregs.pdf',
   null,
   'Southeast regional regulations: bait prohibitions in fresh water, '
   'closed waters, general provisions. Markers leaned marine (7 '
   'against 18) and it is read anyway, for the same reason as the '
   'general page. 4 pages, 3.34 MB. Edition year is in the path, so '
   'the 2027 book will be at a new URL and this row must be '
   're-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southeast/2026se_sfregs_sitka.pdf',
   '2-3',
   'Sitka management area, pages 2-3 of 4 (1.01 MB of 20.50 MB). Page '
   '1 is a 15.60 MB map and page 4 a 3.69 MB map, neither carrying a '
   'rule. Page 1 alone is nearly twice the 9 MB cap. This is the '
   'extreme case of the Alaska pattern: 95 percent of the file is '
   'cartography. 4 pages, 20.50 MB whole, read as pages 2-3. Edition '
   'year is in the path, so the 2027 book will be at a new URL and '
   'this row must be re-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southeast/2026se_sfregs_yakutat.pdf',
   null,
   'Yakutat management area, including the Situk River. 2 pages, 2.56 '
   'MB. Edition year is in the path, so the 2027 book will be at a new '
   'URL and this row must be re-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/Southwest/2026sw_sfregs_akpen_aleutian_freshwater.pdf',
   null,
   'Alaska Peninsula and Aleutian Islands FRESH waters. 2 pages, 2.14 '
   'MB. Edition year is in the path, so the 2027 book will be at a new '
   'URL and this row must be re-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/Southwest/2026sw_sfregs_bristolbay.pdf',
   null,
   'Bristol Bay area: Naknek, Kvichak, Nushagak, Wood River systems. 9 '
   'pages, 4.54 MB. Edition year is in the path, so the 2027 book will '
   'be at a new URL and this row must be re-pointed, not just '
   're-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/Southwest/2026sw_sfregs_kodiak_fresh.pdf',
   null,
   'Kodiak and Afognak Island group fresh waters, including the Kodiak '
   'Island Road Zone. NOTE: this URL answered curl with code 000 on '
   'the first attempt and served a clean 3.06 MB PDF on the second, so '
   'a single failed fetch here is not evidence the document is gone. 3 '
   'pages, 3.06 MB. Edition year is in the path, so the 2027 book will '
   'be at a new URL and this row must be re-pointed, not just '
   're-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/Southwest/2026sw_sfregs_kodiak_stockedlakes.pdf',
   null,
   'Kodiak stocked lakes: a map page that also carries an annual '
   'limit. 1 page, 0.27 MB. Edition year is in the path, so the 2027 '
   'book will be at a new URL and this row must be re-pointed, not '
   'just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/Southwest/2026sw_sfregs_regional.pdf',
   null,
   'Southwest regional regulations. Nearly the same text as the '
   'Southcentral regional page but NOT the same file -- the two differ '
   'by content hash, so both are registered. 2 pages, 0.08 MB. Edition '
   'year is in the path, so the 2027 book will be at a new URL and '
   'this row must be re-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/northern/2026northern_sfregs_kusko-goodnews.pdf',
   null,
   'Kuskokwim and Goodnews river drainages. 3 pages, 2.70 MB. Edition '
   'year is in the path, so the 2027 book will be at a new URL and '
   'this row must be re-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/northern/2026northern_sfregs_northslope.pdf',
   null,
   'North Slope area. 1 page, 1.67 MB. Edition year is in the path, so '
   'the 2027 book will be at a new URL and this row must be '
   're-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/northern/2026northern_sfregs_northwestern.pdf',
   null,
   'Northwestern area: Kotzebue, Seward Peninsula, Norton Sound '
   'drainages. 2 pages, 2.75 MB. Edition year is in the path, so the '
   '2027 book will be at a new URL and this row must be re-pointed, '
   'not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/northern/2026northern_sfregs_regionalregs.pdf',
   null,
   'Northern regional regulations. 2 pages, 0.12 MB. Edition year is '
   'in the path, so the 2027 book will be at a new URL and this row '
   'must be re-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/northern/2026northern_sfregs_stockedwaters.pdf',
   null,
   'Northern stocked waters, and it carries the bag and possession '
   'limits for stocked lakes outright, unlike the Southcentral '
   'presence table. 2 pages, 0.31 MB. Edition year is in the path, so '
   'the 2027 book will be at a new URL and this row must be '
   're-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/northern/2026northern_sfregs_tanana.pdf',
   null,
   'Tanana River drainage, including the Chena, Salcha and Chatanika. '
   '6 pages, 5.26 MB. Edition year is in the path, so the 2027 book '
   'will be at a new URL and this row must be re-pointed, not just '
   're-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/northern/2026northern_sfregs_uppercopper-susitna.pdf',
   null,
   'Upper Copper and Upper Susitna river drainages. Distinct from the '
   'Southcentral Susitna River row already registered, which covers '
   'the lower river. 9 pages, 5.41 MB. Edition year is in the path, so '
   'the 2027 book will be at a new URL and this row must be '
   're-pointed, not just re-probed.'),

  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/northern/2026northern_sfregs_yukon.pdf',
   null,
   'Yukon River drainage. 2 pages, 3.29 MB. Edition year is in the '
   'path, so the 2027 book will be at a new URL and this row must be '
   're-pointed, not just re-probed.')
) as v(url, slice_pages, notes)
join states s on s.code = 'AK'
where not exists (
  select 1 from sources x where x.url = v.url and x.state_id = s.id
);
