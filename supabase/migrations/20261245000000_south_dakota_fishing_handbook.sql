-- South Dakota: another recorded blocker that was a stale URL.
--
-- SD was in category 3, rules behind JavaScript navigation. The URL this
-- survey had recorded, gfp.sd.gov/fishing-handbook/, redirects to the GFP home
-- page -- so the survey saw a page with no rules on it and concluded the rules
-- were behind JavaScript. They are behind a link on /pages/regulations, in
-- plain HTML, as a PDF on the agency's own host.
--
-- That is the third time in this sweep (New Mexico, Connecticut, and now South
-- Dakota, plus Kentucky, Michigan and Nebraska whose recorded URLs also 404)
-- that a dead URL was written down as a property of the site. The lesson is
-- cheap and worth stating plainly: CHECK THAT THE PAGE STILL EXISTS BEFORE
-- DIAGNOSING WHY IT WILL NOT GIVE YOU ITS CONTENT.
--
-- 76 pages, 3,719,224 bytes (41% of the cap), 115,312 characters, 87 limit
-- phrases. Read whole. Edition read out of the file: the cover is
-- "FISHING HANDBOOK SOUTH DAKOTA 2027", published ahead of the year it covers,
-- which is why it is the right one to register in December 2026 and not a
-- 2026 edition.
--
-- The filename carries the year (FishingHandbook_2027_WEB.pdf), so this needs
-- RE-POINTING rather than re-probing when the 2028 handbook lands -- the same
-- hazard as Alaska's 32 per-area files. GFP also publishes the handbook
-- through flipsnack.com; that is a reader, not a document, and is not used.

insert into sources (state_id, agency_name, url, doc_type, purpose, notes)
select s.id, 'South Dakota Game, Fish and Parks',
       'https://gfp.sd.gov/UserDocs/nav/FishingHandbook_2027_WEB.pdf',
       'pdf'::source_doc_type, 'fishing_rules',
       'South Dakota Fishing Handbook 2027: statewide daily and possession '
       'limits, length limits, open seasons, and the per-water and border-water '
       'exceptions. 76 pages, 3,719,224 bytes (41% of cap), 115,312 characters, '
       '87 limit phrases -- read whole. Cover reads "FISHING HANDBOOK SOUTH '
       'DAKOTA 2027"; verified 2026-12-04. Found on gfp.sd.gov/pages/regulations '
       'after the recorded URL gfp.sd.gov/fishing-handbook/ turned out to '
       'redirect to the GFP home page, which is why South Dakota was filed as a '
       'JavaScript problem. RE-POINT for the 2028 edition: the year is in the '
       'filename, so this URL will serve 2027 until it 404s.'
from states s
where s.code = 'SD'
  and not exists (
    select 1 from sources x where x.state_id = s.id and x.purpose = 'fishing_rules'
  );
