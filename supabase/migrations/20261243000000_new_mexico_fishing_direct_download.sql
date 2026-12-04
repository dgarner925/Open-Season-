-- New Mexico: the thirteenth PDF state, which was filed as permanently blocked.
--
-- docs/fishing-source-coverage.md has had NM down as unreachable since the
-- survey began: its WordPress Download Manager answers
-- "You don't have permission to download this file", and that was recorded as
-- a property of the site. It is a property of ONE URL FORM.
--
-- wildlife.dgf.nm.gov serves the same booklet two ways:
--   /download/new-mexico-fishing-rules-and-info/?wpdmdl=54215
--       the gated form, the one every in-page link uses, and the one that
--       produced the permission error
--   /download/2026-2027-new-mexico-fishing-rules-and-info/
--       ?ind=54198&filename=2026-2027-FISH-RIB_Online.pdf&wpdmdl=54201
--       answers 200 with content-type application/pdf to a plain client, no
--       User-Agent games
-- The second is in the department's own global navigation, on every page of
-- the site. It was found on a 404 page -- the fishing URL recorded in the
-- survey no longer exists, and the site's own site-wide menu was the thing
-- carrying the answer. Worth remembering: a page that 404s still renders the
-- navigation, and the navigation is the part that is maintained.
--
-- The `refresh=` parameter those links also carry is a cache-buster and is
-- deliberately NOT stored -- the URL fetches without it. `ind` selects the
-- file within the download package and `wpdmdl` the package; both are needed.
--
-- 52 pages, 2,246,376 bytes (25% of the 9,000,000-byte cap), 114,495
-- characters of real text, 52 limit phrases. Read whole; no slice needed.
-- Edition verified by opening the file: the cover reads "2026-2027 New Mexico
-- RULES & INFO FISHING" and "v.08.04.26", and the served filename is
-- 2026-2027_FISH_RIB_Online_080426.pdf. New Mexico's licence year begins
-- 1 April.
--
-- THE MAINTENANCE HAZARD IS THE ID, NOT THE YEAR. Unlike Alaska's per-area
-- files, nothing in this URL has to change when the booklet does -- but
-- `ind` and `wpdmdl` are database row ids, so next season's edition will
-- almost certainly get new ones and this URL will keep serving 2026-27 until
-- it 404s. Re-point this row in April, and do not trust it to fail loudly.
--
-- AND IT ARRIVED TRUNCATED THE FIRST TIME. 262,214 bytes of 2,246,376:
-- HTTP 200, content-type application/pdf, first five bytes "%PDF-", transfer
-- ending mid-metadata with no %%EOF. pymupdf opens it and reports ZERO PAGES.
-- extract-source would have sent that to the model, logged it ok, stored its
-- hash, and then skipped it as unchanged for as long as the server kept
-- truncating. readDocumentBytes now checks the declared length and the
-- trailer; the trailer rule was validated against the 44 PDFs already
-- downloaded for this project, all of which pass.

insert into sources (state_id, agency_name, url, doc_type, purpose, notes)
select s.id, 'New Mexico Department of Game and Fish',
       'https://wildlife.dgf.nm.gov/download/2026-2027-new-mexico-fishing-rules-and-info/?ind=54198&filename=2026-2027-FISH-RIB_Online.pdf&wpdmdl=54201',
       'pdf'::source_doc_type, 'fishing_rules',
       '2026-2027 New Mexico Fishing Rules & Info (the RIB): statewide bag and '
       'possession limits, trout and salmon rules, warm-water rules, and '
       'regulations for specific waters. 52 pages, 2,246,376 bytes (25% of the '
       'cap), 114,495 characters, 52 limit phrases -- read whole. Cover reads '
       '"2026-2027" and "v.08.04.26"; served filename '
       '2026-2027_FISH_RIB_Online_080426.pdf; verified 2026-12-04. This is the '
       'DIRECT download form; the ?wpdmdl=54215 form that every in-page link '
       'uses answers "You don''t have permission to download this file", which '
       'is why New Mexico was recorded as blocked. RE-POINT IN APRIL: `ind` and '
       '`wpdmdl` are row ids, so next season''s booklet gets new ones and this '
       'URL will serve 2026-27 until it 404s.'
from states s
where s.code = 'NM'
  and not exists (
    select 1 from sources x where x.state_id = s.id
      and x.url like '%2026-2027-new-mexico-fishing-rules-and-info%'
  );
