-- Arizona and Connecticut: two states whose recorded blockers were both wrong.
--
-- AZ was in category 1, bot protection: azgfd.com answers an automated fetch
-- with 403. True, and irrelevant -- AZGFD does not host its own PDFs. The
-- booklet its live page links to sits on
-- azgfd-live-portal-wordpress-pantheon.s3.us-west-2.amazonaws.com, which
-- answers a plain client with 200 and application/pdf. Same resolution as
-- Vermont: a different public route, not a disguised request. The 403 was
-- never touched.
--
-- 68 pages, 6,498,030 bytes (72% of the cap), 285,158 characters, 174 limit
-- phrases. Read whole. Edition read out of the file: the cover says
-- "2025 & 2026 Fishing Regulations" and "This publication was amended in
-- January 2026" -- Arizona publishes a TWO-YEAR booklet, so a 2025 date on
-- the cover is current for 2026 rather than a year stale. That distinction
-- matters here: the eRegulations mirror of Arizona was rejected in the
-- Vermont pass for saying "Jan. 1, 2025, through Dec. 31", and this is the
-- same rule set from the agency itself, amended. RE-POINT IN EARLY 2027: the
-- next booklet is 2027 & 2028 and will be a new S3 path.
--
-- CT was in category 3, rules behind JavaScript navigation. It is not. The URL
-- this survey had recorded -- /deep/fishing/general-information/fishing-
-- regulations -- is a 404, and nothing had ever checked the live one. The
-- Freshwater Fishing Guide is a set of ordinary server-rendered pages: a plain
-- client gets 14,831 to 80,423 characters of text and 12 to 149 limit phrases
-- from each. Second time in this sweep that a dead URL was recorded as a
-- property of the site (see New Mexico, found via a 404 page's own menu).
--
-- Four of the six pages are registered. The two that are not:
--
--   demarcation-line (last updated February 2025) is where salt water becomes
--   fresh. 4,675 characters, ZERO limit phrases. Definitional.
--
--   what-is-new IS THE DANGEROUS ONE, and it is excluded deliberately. It
--   looks like the highest-value page in the set -- it mentions every year
--   from 2021 to 2027 and carries limit language -- because it is a CHANGELOG:
--   "Removed the definition of Bobbing", "Added three waters to the list of
--   Trout Parks", "9-inch statewide default minimum length limit". Every line
--   is an edit, not a statement of what the rule now is, and several describe
--   rules being REMOVED. Extracting it would produce seasons and limits that
--   read as current and are nothing of the kind -- the same failure as a
--   span row transcribed from an agency summary line (see
--   scripts/audit_spans.py). A page that lists changes is not a page that
--   states rules.
--
-- Currency, from each page's own footer rather than from a platform stamp:
-- species and river-and-stream say "last updated November 2026", lake-and-pond
-- carries 2026 rules in its text ("All trout must be 9 inches or larger"),
-- definitions says December 2025. Connecticut's inland season is continuous
-- since Public Act 21-12 eliminated the closed season for trout, so a
-- December 2025 definitions page is not stale the way a dated season table
-- would be.

insert into sources (state_id, agency_name, url, doc_type, purpose, notes)
select st.id, v.agency, v.url, v.dt::source_doc_type, 'fishing_rules', v.notes
from (values
  ('AZ', 'Arizona Game and Fish Department', 'pdf',
   'https://azgfd-live-portal-wordpress-pantheon.s3.us-west-2.amazonaws.com/wp-content/uploads/2026/01/20153801/2025-26-Fishing-Regulations_260130.pdf',
   'Arizona 2025 & 2026 Fishing Regulations: statewide and per-water bag '
   'limits, length limits and seasons. 68 pages, 6,498,030 bytes (72% of cap), '
   '285,158 characters, 174 limit phrases -- read whole. Cover reads '
   '"2025 & 2026 Fishing Regulations" and "amended in January 2026"; Arizona '
   'publishes biennially, so this is current for 2026. Verified 2026-12-04. '
   'Served from AZGFD''s S3 bucket, which answers a plain client; azgfd.com '
   'itself 403s automation, and that 403 is not touched by this row. '
   'RE-POINT IN EARLY 2027 for the 2027 & 2028 edition.'),
  ('CT', 'Connecticut DEEP', 'webpage',
   'https://portal.ct.gov/deep/fishing/freshwater-fishing-guide/lake-and-pond-regulations',
   'Lake and Pond Regulations: the densest page Connecticut publishes -- '
   '80,423 characters and 149 limit phrases, per-water creel limits, minimum '
   'lengths and the seasonal trout rules. Carries 2026 rules in its own text. '
   'Verified 2026-12-04.'),
  ('CT', 'Connecticut DEEP', 'webpage',
   'https://portal.ct.gov/deep/fishing/freshwater-fishing-guide/river-and-stream-regulations',
   'River and Stream Regulations: per-water seasons, creel and length limits, '
   'Atlantic Salmon management areas, Wild Trout Management Areas. 57,460 '
   'characters, 98 limit phrases. Footer says last updated November 2026.'),
  ('CT', 'Connecticut DEEP', 'webpage',
   'https://portal.ct.gov/deep/fishing/freshwater-fishing-guide/species-regulations',
   'Species Regulations: statewide creel and possession limits, length limits '
   'and legal methods by species. 14,831 characters, 73 limit phrases. Footer '
   'says last updated November 2026. Note the standing rule it states -- '
   'Public Act 21-12 eliminated the closed season for trout, so Connecticut''s '
   'inland season is continuous.'),
  ('CT', 'Connecticut DEEP', 'webpage',
   'https://portal.ct.gov/deep/fishing/freshwater-fishing-guide/definitions',
   'Definitions: registered despite the name because it carries rules -- '
   'catch-and-release is required wherever the daily creel limit is zero, bait '
   'restrictions in lakes and ponds, crossbows prohibited, and the hand/angling '
   'methods allowed during the open season. 16,329 characters, 12 limit '
   'phrases. Footer says December 2025. Its near-neighbours demarcation-line '
   '(zero limit phrases, definitional) and what-is-new (a CHANGELOG of edits, '
   'including rules being removed) are deliberately NOT registered.')
) as v(code, agency, dt, url, notes)
join states st on st.code = v.code
where not exists (
  select 1 from sources x where x.url = v.url and x.state_id = st.id
);
