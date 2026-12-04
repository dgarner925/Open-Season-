-- Seven PDF-only fishing states, each with its edition read out of the file.
--
-- These were category 2 in docs/fishing-source-coverage.md, written up as
-- blocked on extract-source timing out on large PDFs. Measured, six of them
-- fit inside every hard limit as they are: they were blocked on having no
-- source row. Only Montana needs the slicing that was built for Washington.
--
-- EVERY URL BELOW WAS DOWNLOADED AND THE EDITION READ FROM THE DOCUMENT'S OWN
-- WORDS on 2026-12-04. That step is not optional and not paranoia: Ohio has
-- TWO undated URLs on the same host, and
--   "Ohio Fishing Regulations ENGLISH.pdf" serves the 2020-2021 booklet
--   "OhioFishingRegs_English.pdf"          serves the current 2026-27
-- Six editions apart, indistinguishable from the outside, and the stale one
-- is what a search engine offers first. A PDF carries no eRegulations "Last
-- Updated" line, so reading the cover is the only test -- and the grounding
-- check cannot save us, because 2020's dates really are on 2020's page.
--
-- A CORRECTION TO AN EARLIER CLAIM IN THIS REPO: a first pass pulled editions
-- with a bare-year regex over the front matter and reported Utah and
-- Pennsylvania as a full edition stale too. They are not. That regex was
-- matching phone numbers and street addresses -- it read Pennsylvania as
-- "2000". Both undated URLs serve the current 2026 book, and being undated is
-- the RIGHT choice for them: Utah keeps dated archives
-- (2025_fishing_guidebook.pdf) beside a rolling fishing_guidebook.pdf, so the
-- undated one follows the season. Ohio's trap was not that its URL was
-- undated; it was that the old one was abandoned rather than updated.
--
-- WHAT EACH ONE WEIGHS, and why only Montana is sliced. A PDF page costs
-- 1,500-3,000 text tokens plus up to 1,568 image tokens, so these are read
-- costs, not just sizes.
--
--   OH   20 pp   2.2 MB    43k tokens   whole
--   WV   36 pp   3.2 MB    88k tokens   whole
--   WY   36 pp   8.0 MB     ~90k        whole, but see the note on its row
--   PA   42 pp   6.1 MB   129k tokens   whole
--   UT   72 pp   3.8 MB   152k tokens   whole
--   IL   80 pp   7.0 MB   202k tokens   whole
--   ID   80 pp   7.7 MB   173k tokens   whole
--   MT   96 pp  15.5 MB      --         OVER the 9 MB cap: two slices
--
-- Read whole rather than sliced to the pages that look like limits, even
-- where that would be cheaper, because a slice that misses a rule produces
-- silence and silence here is indistinguishable from "this state has no such
-- rule". Cost first needs the unchanged-page skip that processFishingSource
-- does not yet have; until then every one of these is a full read a night.
--
-- PROBE EACH BEFORE TRUSTING IT. Costs nothing, calls no model, writes
-- nothing:  POST extract-source { "probe": true, "sourceId": "<id>" }

insert into sources (state_id, agency_name, url, doc_type, purpose, slice_pages, notes)
select s.id, v.agency_name, v.url, 'pdf'::source_doc_type, 'fishing_rules',
       v.slice_pages, v.notes
from (values
  -- ----------------------------------------------------------------- Ohio
  ('OH', 'Ohio Department of Natural Resources, Division of Wildlife',
   'https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/laws-regs-licenses/OhioFishingRegs_English.pdf',
   null,
   'Statewide fishing regulations. 20 pages, 2.2 MB, ~43k tokens. Cover reads '
   '"Effective March 1, 2026 to February 28, 2027", "Pub Date: 02/26"; '
   'verified 2026-12-04. DO NOT use ".../Ohio Fishing Regulations ENGLISH.pdf" '
   'on the same host -- it still serves the 2020-2021 booklet.'),

  -- -------------------------------------------------------- West Virginia
  ('WV', 'West Virginia Division of Natural Resources',
   'https://wvdnr.gov/wp-content/uploads/2026/02/Pub_Regs_Fishing_2026_DNR_WILD_pp.pdf',
   null,
   'Fishing regulations summary: creel limits, size limits, reciprocal waters. '
   '36 pages, 3.2 MB, ~88k tokens. Cover reads "WEST VIRGINIA FISHING '
   'REGULATIONS SUMMARY 2026"; effective Jan 1. Verified 2026-12-04. The URL '
   'carries its upload month, so the 2027 edition will be at a new path.'),

  -- -------------------------------------------------------------- Wyoming
  ('WY', 'Wyoming Game and Fish Department',
   'https://www.eregulations.com/assets/docs/resources/WY/26WYFW_LR_2026-01-05-190911_cqch.pdf',
   null,
   'Summary of Commission Chapter 46 fishing regulations: statewide creel '
   'limits and area-by-area rules. 36 pages, 8.0 MB. Page 3 states '
   '"Chapter 46 for 2026 that became effective January 1, 2026 and shall '
   'remain in effect until modified or rescinded"; printed December 2025. '
   'Verified 2026-12-04. TWO CAVEATS: the cover text layer still carries '
   '"2025" artwork, so judge the edition from page 3, not the cover; and at '
   '8.0 MB it is close to the 9 MB cap, so if the next edition grows it will '
   'need slice_pages. Hosted by eRegulations, WGFD''s own publisher -- wgfd.wyo.gov '
   'renders the brochure link client-side and serves it at no findable path.'),

  -- --------------------------------------------------------- Pennsylvania
  ('PA', 'Pennsylvania Fish and Boat Commission',
   'https://www.pa.gov/content/dam/copapwp-pagov/en/fishandboat/documents/fishing/regulations/summarybook.pdf',
   null,
   'Fishing Summary: seasons, sizes and creel limits, statewide and by water. '
   '42 pages, 6.1 MB, ~129k tokens. Cover reads "Fishing Summary 2026 '
   'Pennsylvania"; verified 2026-12-04. Undated URL that PFBC rolls each '
   'January 1 -- which is the reason to use it.'),

  -- ----------------------------------------------------------------- Utah
  ('UT', 'Utah Division of Wildlife Resources',
   'https://wildlife.utah.gov/guidebooks/fishing_guidebook.pdf',
   null,
   'Utah Fishing Guidebook: statewide rules plus regulations for specific '
   'waters. 72 pages, 3.8 MB, ~152k tokens. Cover reads "2026 UTAH FISHING '
   'GUIDEBOOK"; verified 2026-12-04. Undated URL that DWR rolls (dated '
   'archives sit beside it, e.g. 2025_fishing_guidebook.pdf), and '
   'fishing_guidebook_2027.pdf is already published, so expect this to become '
   'the 2027 book on January 1. Emergency amendments are published separately '
   'and are NOT in this file.'),

  -- ------------------------------------------------------------- Illinois
  ('IL', 'Illinois Department of Natural Resources',
   'https://dnr.illinois.gov/content/dam/soi/en/web/dnr/publications/documents/00000953.pdf',
   null,
   'Illinois Fishing Information: statewide limits plus site-specific '
   'regulations. 80 pages, 7.0 MB, ~202k tokens. States "Effective: April 1, '
   '2026 through March 31, 2027"; verified 2026-12-04. Site-specific rules can '
   'change mid-year by emergency rule, so a gap here may be real rather than a '
   'missed read.'),

  -- ---------------------------------------------------------------- Idaho
  ('ID', 'Idaho Department of Fish and Game',
   'https://idfg.idaho.gov/sites/default/files/2025-2027_fishrules2ndedition_final_update_7-28-26.pdf',
   null,
   'Idaho Fishing Seasons and Rules: statewide rules, then general seasons and '
   'bag limits by region, then special-rule waters. 80 pages, 7.7 MB, ~173k '
   'tokens. Cover reads "2nd Edition 2026" over "Idaho Fishing 2025-2027 '
   'Seasons & Rules"; verified 2026-12-04. IDFG works a TWO-YEAR cycle, so '
   'this edition is current through 2027; the filename carries its revision '
   'date and a 3rd edition would be at a new path.'),

  -- -------------------------------------------------------------- Montana
  -- The only one of the seven that needed what slicing was built for.
  --
  -- The two rows carry a #pages-... FRAGMENT because sources.url is UNIQUE and
  -- these read one file. A fragment is never sent to a server, so both fetch
  -- the same PDF -- the same device the North Carolina HTML halves use. The
  -- fragment is a label for us; slice_pages is what actually cuts.
  -- 96 pages, 15.81 MB whole -- over the 9 MB cap. Limits run pages 4 to 83;
  -- pages 1-3 are cover, director's letter and highlights, and 84-96 are
  -- records and index. Measured re-emits: 4-40 is 7.58 MB, 41-83 is 2.99 MB.
  ('MT', 'Montana Fish, Wildlife and Parks',
   'https://fwp.mt.gov/binaries/content/assets/fwp/fish/regulations/2026-fishing-regulations-final-for-web.pdf#pages-4-40',
   '4-40',
   'Montana Fishing Regulations, part 1 of 2: how the regulations work, '
   'licences, laws and rules, and the first districts. Pages 4-40 of 96 '
   '(7.58 MB of 15.81 MB -- the whole file is over the 9 MB cap). Cover reads '
   '"2026 FISHING MONTANA"; verified 2026-12-04. Pages 1-3 are front matter '
   'with no rule on them. Part 2 reads 41-83. Re-probe when the 2027 edition '
   'lands: the page numbers will move and slicePdfPages throws rather than '
   'guessing.'),
  ('MT', 'Montana Fish, Wildlife and Parks',
   'https://fwp.mt.gov/binaries/content/assets/fwp/fish/regulations/2026-fishing-regulations-final-for-web.pdf#pages-41-83',
   '41-83',
   'Montana Fishing Regulations, part 2 of 2: the remaining districts and '
   'water-specific exceptions. Pages 41-83 of 96 (2.99 MB). Same file as part '
   '1, different span -- the two are distinguished by slice_pages, and the '
   'content hash is taken over the slice so they are not mistaken for each '
   'other. Pages 84-96 are state records and the index, deliberately unread.')
) as v(state_code, agency_name, url, slice_pages, notes)
join states s on s.code = v.state_code
where not exists (
  select 1 from sources x
  where x.url = v.url and x.state_id = s.id
);
