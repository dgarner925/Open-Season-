-- Wisconsin: not a JavaScript problem, and the trout book is 99% maps.
--
-- WI was filed under "rules behind JavaScript navigation" with CA, CT and SD.
-- Its rules page does render content client-side -- but it serves 32 Widen
-- document links in plain HTML, because a link is a link and not a widget.
-- Same shape as Colorado. Better, in fact:
--
-- EACH DOCUMENT APPEARS TWICE, UNDER TWO SHARE IDS, AND ONE OF THEM IS THE
-- FILE. /s/glhqr9znsp/fishingregselectronic2627 is a 24,589-character HTML
-- viewer whose PDF address is signed and expires within a day;
-- /s/gqqqnc2wg8/fishingregselectronic2627 answers with
-- "Content-Type: application/pdf" and
-- "Content-Disposition: attachment; filename=FishingRegsElectronic2627.pdf".
-- The direct id needs no pdf_link_pattern and cannot expire, so that is what
-- is stored. Worth knowing for the next Widen state: look for the second id
-- before reaching for the resolver.
--
-- The two ids are NOT the same bytes. The viewer's signed preview is a
-- downsampled rendition (2,567,687 bytes) and the direct link is the original
-- (5,468,317). The original is used: it is comfortably inside the cap and it
-- has a text layer, where a downsampled rendition might not.
--
-- DO NOT READ THE LINK LABELS ON THAT PAGE. The anchor text is offset from its
-- href -- fishingregselectronic2627 appears beside both "Hook and Line" and
-- "Trout" -- so labelling these sources from the page would have mislabelled
-- them. The slugs are the reliable names, and they carry the edition: ...2627
-- is 2026-27, ...2526 is last season's, and _es / _hmw / hmg_ / es_ are the
-- Spanish and Hmong translations.
--
-- Editions read from the documents: the hook-and-line guide has "Major
-- Regulation Changes For The 2026-2027 Fishing Season" on page 5 and the trout
-- guide is "Guide to Wisconsin Trout Fishing Regulations, 2026-2027".
-- Wisconsin's year runs 1 April to 31 March.
--
-- AND THIS IS WHY eRegulations WAS REJECTED FOR WISCONSIN. Its mirror is
-- stamped April 2025 -- the 2025-26 book, expired on 31 March 2026 -- yet its
-- pages mention 2026, because "2025-2026" contains it. A year appearing on a
-- page is not the page's edition.
--
-- THE TROUT GUIDE IS 53,648,702 BYTES AND 596% OF THE CAP, AND ITS RULES WEIGH
-- 640,693. Packing all 36 pages to fit would have taken eleven spans, each one
-- re-fetching the whole 53.6 MB file. Asking instead which pages carry rules
-- gives fifteen:
--
--   pages  2-10   tables: general season, then county-by-county waters
--   pages 11-26   county MAPS, 1.0-4.6 MB each, and they say on their face
--                 "Maps cannot be used to determine the exact regulation
--                 boundaries" -- not rules, by the document's own admission
--   pages 27-32   the county tables continuing; page 10 ends "Regulations are
--                 continued on page 25", and printed page 25 is PDF page 27,
--                 so the split is the document's own, not a guess
--   pages 33-36   how-to, trespass notes, fish identification, back cover
--
-- So slice_pages '2-10,27-32': 15 pages, 640,693 bytes, 7.1% of the cap, 608
-- limit phrases. A 99% reduction, and the third time the same lesson has paid
-- here -- ask which pages carry rules, not how to fit the document.
--
-- TWO WISCONSIN BOOKLETS ARE DELIBERATELY NOT REGISTERED.
-- SpearNetElectronic2627 (spearing, netting and bait harvest) and
-- SetlineBankPoleElectronic2627 both fit the cap easily at 1.05 MB and 0.83 MB,
-- so this is a scope judgement rather than a limit: they are separate gear
-- fisheries with their own seasons, and On the Water is about rod-and-line
-- fishing. They are cheap to add if that changes. The commercial fishing
-- guide, the sturgeon spearing regulations, and the Spanish and Hmong
-- translations are out of scope for the same reason.

insert into sources (state_id, agency_name, url, doc_type, purpose, slice_pages, notes)
select s.id, 'Wisconsin Department of Natural Resources', v.url,
       'pdf'::source_doc_type, 'fishing_rules', v.slice_pages, v.notes
from (values
  ('https://widnr.widen.net/s/gqqqnc2wg8/fishingregselectronic2627',
   null,
   'Guide to Wisconsin Hook and Line Fishing Regulations 2026-2027: statewide '
   'seasons and limits, then special regulations by county and water. 96 '
   'pages, 5,468,317 bytes (61% of the 9,000,000-byte cap), with a real text '
   'layer -- 235,152 characters and 123 limit phrases -- so it is read whole. '
   'Page 5 states "Major Regulation Changes For The 2026-2027 Fishing '
   'Season"; verified 2026-12-04. This is the DIRECT Widen id, which answers '
   'application/pdf and needs no pdf_link_pattern; the viewer id '
   'glhqr9znsp serves a signed URL that expires within a day. The URL does '
   'not end in .pdf, which is fine -- the PDF path is taken on the '
   'content-type as well as the extension. Trout is NOT in this book: page 2 '
   'says "see the separate inland trout regulations booklet", which is the '
   'other row.'),
  ('https://widnr.widen.net/s/hhjknwjfzz/troutregsfull2627',
   '2-10,27-32',
   'Guide to Wisconsin Trout Fishing Regulations 2026-2027, rule pages only: '
   'the general trout season and the county-by-county water tables, 15 pages '
   'of 36 at 640,693 bytes out of 53,648,702 -- the whole file is 596% of the '
   'cap. Pages 11-26 are county maps weighing 1.0-4.6 MB each which state on '
   'their face that "Maps cannot be used to determine the exact regulation '
   'boundaries"; pages 33-36 are how-to, trespass notes and fish '
   'identification. The 2-10 / 27-32 split is the document''s own: page 10 '
   'ends "Regulations are continued on page 25" and printed page 25 is PDF '
   'page 27. 608 limit phrases in the span, which is denser than the main '
   'guide. Re-probe when the 2027-28 edition lands: the page numbers will '
   'move and slicePdfPages throws rather than guessing.')
) as v(url, slice_pages, notes)
join states s on s.code = 'WI'
where not exists (
  select 1 from sources x where x.url = v.url and x.state_id = s.id
);
