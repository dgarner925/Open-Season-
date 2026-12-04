-- Colorado and Arkansas: the last two states whose rules were reachable.
--
-- Both were filed in docs/fishing-source-coverage.md as "links rendered
-- client-side". One of them was; the other was not, and neither was blocked by
-- what the survey said.
--
-- ============================================================ COLORADO
--
-- CPW publishes its brochure through a Widen share page, and there is no
-- durable PDF address to store. The only PDF URL that exists is minted fresh
-- in that page's HTML on every load, signed, and expires inside a day:
--   previews.us-east-1.widencdn.net/preview/.../Colorado-Fishing-Brochure
--     ?sig.ver=1&sig.keyId=...&sig.expires=1796414400&sig=...
-- Storing that would give a source that works this afternoon and fails by the
-- weekend, in the way that reads as the agency having withdrawn the document.
--
-- So extract-source grew sources.pdf_link_pattern: a regex applied to the
-- fetched page, whose match is followed, once, to the PDF. It is a link, not
-- a lock -- the share page is public and server-rendered and carries the
-- address in its markup, which is what a reader's browser follows. It is NOT
-- a route past a bot challenge; where a site answers automation with a
-- challenge the state still waits for a different public route.
--
-- THE ROUTE THAT LOOKED EASIER AND WAS WRONG. eRegulations serves
-- /colorado/fishing with exactly the four pages wanted -- season dates,
-- statewide bag and possession limits, special regulations by water, fees --
-- and its index says "Last Updated: October 27, 2026". All four content pages
-- say January 2023. Nearly four years stale, behind a date that looks current.
-- This is the platform-refresh trap this repo already documented, now
-- measured on one site in one sitting: the index date is the platform's, not
-- the content's. Registering it would have published 2023 limits at full
-- confidence, and the grounding check could not catch it, because 2023's
-- numbers really are on 2023's page.
--
-- The brochure itself is current: the cover reads "2026 Colorado Fishing
-- Season: March 1, 2026-March 31, 2027". 45 pages, 12,539,575 bytes -- 139%
-- of the 9,000,000-byte cap -- so it is read as two spans, PROBED at
-- 5,810,124 and 4,970,325 bytes. Page 1 is the cover, 118 characters.
--
-- A NOTE ON WHERE THOSE NUMBERS COME FROM, because it changes how to plan a
-- slice. Measuring a candidate span locally with pymupdf UNDERSTATES what the
-- worker produces: pdf-lib does not garbage-collect or recompress the way
-- pymupdf's garbage=4/deflate does. Colorado's 2-23 measured 4,007,731 bytes
-- locally and the probe returned 5,810,124 -- 45% more. Arkansas's two spans
-- were within 2%, so the gap is not a constant to add. Plan a span locally if
-- you like; the probe is the only figure that counts, and a span measured
-- locally at 80% of the cap is not safe.
--
-- ============================================================ ARKANSAS
--
-- Not a rendering problem and not a PDF problem. Two findings:
--
-- 1. agfc.com sits behind a Cloudflare JS challenge
--    (/cdn-cgi/challenge-platform/...), which is why a plain fetch of
--    /regulations/general-fishing-regulations/ returned 6,516 characters of
--    navigation and no limits. That makes Arkansas a CATEGORY 1 state --
--    bot protection -- not category 3. The survey had it in the wrong box.
-- 2. It does not matter, because that page carries no rules even in a real
--    browser: 2,415 characters, zero occurrences of "daily limit". The
--    guidebook is what holds the rules, and AGFC publishes it on Google
--    Drive, which serves it to an unauthenticated client without complaint.
--
-- Drive hands back application/octet-stream rather than application/pdf, so
-- the resolved-link check tests the first bytes for %PDF rather than trusting
-- a content-type. 96 pages, 13,589,184 bytes, cover reads "2026-27 Arkansas
-- ... effective beginning July 1, 2026". Two spans at 6,131,118 and 7,053,523
-- bytes; only page 1 (cover) and page 2 (an advert) are unread.
--
-- WHY ARKANSAS IS SLICED SO GENEROUSLY -- it is the clearest near-miss of this
-- whole exercise. Picking out "the pages with limits" by searching for
-- "daily limit" gives 43 pages and MISSES PAGE 46, which reads
--   "D A I LY L I M I T S : 3 C AT F I S H | 5 T R O U T | 2 5 B R E A M"
-- Letter-spaced display type defeats the search, the page sits in the middle
-- of the boating-laws section where nobody would look for a creel limit, and
-- dropping it would have produced silence indistinguishable from "Arkansas
-- has no such rule". So the spans cover every page but the cover and the
-- advert, and the lesson generalises: do not choose a slice by grepping a
-- booklet for the words you expect its rules to use.
--
-- Probe both before trusting them; for these two that also exercises the
-- pattern, which is the part that can go stale without the document changing:
--   POST extract-source { "probe": true, "sourceId": "<id>" }

alter table sources add column if not exists pdf_link_pattern text;

comment on column sources.pdf_link_pattern is
  'Regex applied to the HTML fetched from url; its first capture group (or '
  'whole match) is followed, once, to a PDF. For agencies that publish '
  'through a share page minting a signed, expiring asset URL -- Colorado via '
  'Widen -- or that link the booklet from a page rather than serving it at a '
  'stable path. One hop only. The resolved URL must be http(s) and the '
  'response must begin %PDF-, or the fetch throws: a 200 serving an HTML '
  'login page is the failure mode this guards, and it is how New Mexico''s '
  'gated download presents itself. A pattern matching nothing throws naming '
  'the page size -- that means the page was restructured, and the answer is '
  'to look at what it now serves, not to widen the regex.';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'sources_pdf_link_pattern_pdf_only'
  ) then
    alter table sources add constraint sources_pdf_link_pattern_pdf_only
      check (pdf_link_pattern is null or doc_type = 'pdf'::source_doc_type)
      not valid;
    alter table sources validate constraint sources_pdf_link_pattern_pdf_only;
  end if;
end $$;

insert into sources (state_id, agency_name, url, doc_type, purpose,
                     slice_pages, pdf_link_pattern, notes)
select s.id, v.agency_name, v.url, 'pdf'::source_doc_type, 'fishing_rules',
       v.slice_pages, v.pdf_link_pattern, v.notes
from (values
  -- ------------------------------------------------------------- Colorado
  ('CO', 'Colorado Parks and Wildlife',
   'https://cpw.widen.net/s/jh2qfkp7np/colorado-fishing-brochure#pages-2-23',
   '2-23',
   'https://previews[^"'' ]*widencdn\.net/preview/[^"'' ]+',
   'Colorado Fishing brochure, part 1 of 2: what is new, licences, general '
   'information, fishing laws, statewide bag and possession limits, and the '
   'start of the special regulations by water. Pages 2-23 of 45 (probed at '
   '5,810,124 bytes of 12,539,575). Cover reads "2026 Colorado Fishing Season: March 1, '
   '2026-March 31, 2027"; verified 2026-12-04. Reached through '
   'pdf_link_pattern because CPW''s share page mints a signed PDF URL that '
   'expires within a day. DO NOT replace this with eregulations.com/colorado/'
   'fishing: its index says October 2026 and all four of its content pages '
   'are dated January 2023.'),
  ('CO', 'Colorado Parks and Wildlife',
   'https://cpw.widen.net/s/jh2qfkp7np/colorado-fishing-brochure#pages-24-45',
   '24-45',
   'https://previews[^"'' ]*widencdn\.net/preview/[^"'' ]+',
   'Colorado Fishing brochure, part 2 of 2: the remainder of the special '
   'regulations by water, then fish identification. Pages 24-45 of 45 '
   '(probed at 4,970,325 bytes). Same file as part 1, different span. Page 1 is the '
   'cover, 118 characters, deliberately unread.'),

  -- ------------------------------------------------------------- Arkansas
  ('AR', 'Arkansas Game and Fish Commission',
   'https://www.agfc.com/resources/code-of-regulations#pages-3-47',
   '3-47',
   'href="(https://drive\.google\.com/file/d/[^"]+)"'
   '(?:(?!https://drive\.google\.com)[\s\S]){0,900}?Arkansas Fishing Guidebook',
   'Arkansas Fishing Guidebook, part 1 of 2: contents, what is new, statewide '
   'limits, definitions, licensing, general regulations, and the boating-laws '
   'section -- which is kept because page 46 carries "DAILY LIMITS: 3 '
   'CATFISH | 5 TROUT | 25 BREAM" in letter-spaced display type that a '
   'keyword search does not find. Pages 3-47 of 96 (probed at 6,208,947 '
   'bytes of 13,589,184). Cover reads "2026-27 Arkansas ... effective beginning July '
   '1, 2026"; verified 2026-12-04. Reached through pdf_link_pattern: AGFC '
   'publishes the guidebook on Google Drive and agfc.com itself is behind a '
   'Cloudflare challenge, so the HTML regulations page returns navigation and '
   'no rules. Drive serves it as application/octet-stream, which is why the '
   'resolver tests the first bytes for %PDF rather than the content-type. '
   'WHEN THE 2027-28 BOOK LANDS the Drive file id changes, so this row needs '
   're-probing: the pattern will pick up whichever id the page then links.'),
  ('AR', 'Arkansas Game and Fish Commission',
   'https://www.agfc.com/resources/code-of-regulations#pages-48-96',
   '48-96',
   'href="(https://drive\.google\.com/file/d/[^"]+)"'
   '(?:(?!https://drive\.google\.com)[\s\S]){0,900}?Arkansas Fishing Guidebook',
   'Arkansas Fishing Guidebook, part 2 of 2: the water-by-water limits, trout '
   'waters, and the boat-access maps. Pages 48-96 of 96 (probed at 7,165,491 '
   'bytes). '
   'Same file as part 1, different span. Only pages 1-2 (cover and an '
   'advert) are unread -- the spans are deliberately generous because '
   'choosing them by grepping for "daily limit" missed page 46.')
) as v(state_code, agency_name, url, slice_pages, pdf_link_pattern, notes)
join states s on s.code = v.state_code
where not exists (
  select 1 from sources x where x.url = v.url and x.state_id = s.id
);
