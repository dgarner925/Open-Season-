-- California: four spans down to two, because the estimate was wrong twice.
--
-- 20261246000000 packed California into four spans using a LOCAL per-page byte
-- sum with Colorado's +45% correction applied on top. Both inputs were wrong,
-- in the same direction, by a lot:
--
--   pages 14-46   measured  4,580,435 locally
--                 predicted 6,641,630 after the Colorado factor
--                 pdf-lib emitted 2,138,814
--
-- Per-page re-emission duplicates every shared font and image; pdf-lib writes
-- them once. SO THE LOCAL SUM IS NOT CONSERVATIVE, AND IT IS NOT A CONSTANT
-- FACTOR EITHER -- Colorado's single span came out 45% LARGER than its local
-- measurement and California's came out 53% SMALLER. The note in
-- docs/fishing-source-coverage.md said "the probe is the only figure that
-- counts" and then quoted a factor anyway. The factor is deleted.
--
-- Probed, not estimated:
--   3-10,12-46          43 pages   5,949,207 B   66.1% of cap
--   47-72,74-102        55 pages   3,119,424 B   34.7% of cap
--   3-10,12-72,74-102   98 pages   8,896,971 B   98.9% of cap
--
-- All 98 pages fit in ONE span, and that is exactly why it is not used: 98.9%
-- of the cap leaves no headroom, and CDFW updates this booklet in place -- the
-- current one is stamped "UPDATED JULY 10, 2026". One added table and the
-- single span fails outright. Two spans have room and still halve the cost of
-- four, because EACH SPAN RE-FETCHES THE WHOLE 17,963,444-BYTE DOCUMENT: four
-- spans is 72 MB a pass, two is 36.
--
-- The four rows this replaces were created minutes earlier in the same working
-- session and have never been read by the extractor -- no extraction, no
-- stored hash, nothing downstream depends on them. This consolidates work in
-- flight rather than discarding anything that was in use.

delete from sources
where purpose = 'fishing_rules'
  and url like 'https://apps.wildlife.ca.gov/sportfishingregs/js/app.js#pages-%'
  and slice_pages in ('3-10,12-13', '14-46', '47-72,74-90', '91-102');

insert into sources (state_id, agency_name, url, doc_type, purpose,
                     slice_pages, pdf_link_pattern, notes)
select s.id, 'California Department of Fish and Wildlife',
       'https://apps.wildlife.ca.gov/sportfishingregs/js/app.js#pages-' || v.sl,
       'pdf'::source_doc_type, 'fishing_rules', v.sl,
       'https://nrm\.dfg\.ca\.gov/FileHandler\.ashx\?DocumentID=\d+(?:&inline)?',
       v.notes
from (values
  ('3-10,12-46',
   'California 2026 Freshwater Sport Fishing Regulations, pages 3-46: what is '
   'new, licence and report-card requirements, general provisions and methods, '
   'then the statewide general regulations and the district and '
   'anadromous-waters tables. 43 pages, probed at 5,949,207 bytes (66.1% of '
   'cap). The densest run in the book -- pages 26-29 alone carry 64 limit '
   'phrases. Page 11 is skipped inside the span: a full-page divider, 64 '
   'characters of text, 1.2 MB of image.'),
  ('47-72,74-102',
   'Pages 47-102: the per-water special regulations, alphabetical, through to '
   'the closing rule pages. 55 pages, probed at 3,119,424 bytes (34.7% of '
   'cap). Page 73 is skipped inside the span (full-page divider, 64 chars, '
   '1.6 MB); pages 1, 2 and 103 are outside both spans -- covers and the '
   'Clean/Drain/Dry back page, 8.6 MB of art carrying 1,116 characters between '
   'all five dropped pages.')
) as v(sl, notes)
join states s on s.code = 'CA'
where not exists (
  select 1 from sources x
  where x.state_id = s.id and x.purpose = 'fishing_rules'
    and x.slice_pages = v.sl
);
