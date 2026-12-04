-- California: the booklet exists, and the app that hides it also gives it away.
--
-- CA has been in category 3 since the survey began -- "the most tractable" of
-- the JavaScript states, because its per-species pages are real URLs rendered
-- client-side. Nobody found a document, because wildlife.ca.gov genuinely does
-- not link one: the Regulations page offers an interactive map app and the
-- California Code of Regulations on Westlaw, and that is all.
--
-- The map app is where the booklet is. apps.wildlife.ca.gov/sportfishingregs
-- loads js/app.js, and in that file, exactly once, is
--   https://nrm.dfg.ca.gov/FileHandler.ashx?DocumentID=209090&inline
-- which answers a plain client with Content-Type: application/pdf and
-- Content-Disposition inline;filename="2026FR~1.PDF". 103 pages, 17,963,444
-- bytes, 284,798 characters, 296 limit phrases. Edition read off page 1:
-- "2026 CALIFORNIA FRESHWATER SPORT FISHING REGULATIONS UPDATED JULY 10, 2026".
--
-- (The eRegulations mirror of California was rejected in the Vermont pass for
-- being stamped May 2025. It was right to reject it, and this is why: CDFW's
-- own July 2026 booklet is a year newer.)
--
-- THE URL POINTS AT THE JAVASCRIPT FILE, DELIBERATELY. DocumentID=209090 is a
-- repository row id. Storing it directly would work today and silently serve
-- the 2026 booklet for as long as CDFW kept the file -- the Ohio trap, where
-- a stale PDF fetches and parses and nothing says it is stale. Pointing
-- pdf_link_pattern at app.js instead means next season's DocumentID is
-- followed the moment CDFW changes it. app.js serves without its ?v10.1.8
-- cache-buster (128,550 bytes, verified), the pattern matches exactly once,
-- and if CDFW restructures the app resolvePdfLink throws naming the page size
-- rather than guessing. A loud failure beats a quiet year-old answer.
--
-- FIVE PAGES ARE DROPPED AND THEY ARE 8.6 MB OF THE 18. Pages 1, 2, 11, 73 and
-- 103 are full-page art -- covers, section dividers and the Clean/Drain/Dry
-- back cover -- carrying 1,116 characters of text BETWEEN THEM. Everything
-- else is kept, including the 26 pages where the limit-phrase count is zero,
-- because Arkansas settled that question: its page 46 reads
-- "D A I LY L I M I T S" in letter-spaced display type and a keyword search
-- misses it entirely. Slice generously; silence reads as "no such rule".
--
-- Four spans, packed to 4.6 MB measured locally, because pymupdf understates
-- what pdf-lib emits -- Colorado measured 4,007,731 locally and probed at
-- 5,810,124, 45% more. The probe figures are what the notes below record.
-- 103 pages would also exceed the API's 100-page-per-request limit on its own,
-- so this document needed splitting either way.

insert into sources (state_id, agency_name, url, doc_type, purpose,
                     slice_pages, pdf_link_pattern, notes)
select s.id, 'California Department of Fish and Wildlife',
       'https://apps.wildlife.ca.gov/sportfishingregs/js/app.js#pages-' || v.frag,
       'pdf'::source_doc_type, 'fishing_rules', v.sl,
       'https://nrm\.dfg\.ca\.gov/FileHandler\.ashx\?DocumentID=\d+(?:&inline)?',
       v.notes
from (values
  ('3-10,12-13', '3-10,12-13',
   'California 2026 Freshwater Sport Fishing Regulations, pages 3-13: what is '
   'new, licence and report-card requirements, general provisions and methods. '
   'Page 11 is skipped inside this span -- it is a full-page section divider '
   'with 64 characters of text and 1.2 MB of image.'),
  ('14-46', '14-46',
   'Pages 14-46: statewide general regulations, then the district and '
   'anadromous-waters tables. The densest run in the book (pages 26-29 alone '
   'carry 64 limit phrases).'),
  ('47-72,74-90', '47-72,74-90',
   'Pages 47-90: the per-water special regulations, alphabetical. Page 73 is '
   'skipped inside this span -- a full-page divider, 64 characters of text and '
   '1.6 MB of image.'),
  ('91-102', '91-102',
   'Pages 91-102: the remaining special regulations and the closing rule '
   'pages. Page 103 (Clean, Drain and Dry) is not included -- 773 characters '
   'and 1.2 MB of art, with no rule on it.')
) as v(frag, sl, notes)
join states s on s.code = 'CA'
where not exists (
  select 1 from sources x
  where x.state_id = s.id and x.purpose = 'fishing_rules'
    and x.slice_pages = v.sl
);
