-- The first sliced-PDF source: Alaska, Susitna River drainage.
--
-- Registered as one source rather than many because measuring the Alaska
-- booklets settled which Alaska document to read at all.
--
-- ADF&G publishes its sport fishing rules three ways. The REGIONAL booklets
-- are unusable: Southcentral is 66 MB, Southeast 112 MB, and no page range
-- fixes that, because in the Southeast edition page 3 alone re-emits at
-- 70.7 MB and page 15 at 31.8 MB -- full-page scanned maps. A single page is
-- over the 9 MB in-worker cap, so slicing cannot help.
--
-- The PER-AREA PDFs carry the same rules at 1.3 to 10.2 MB. This is the
-- Susitna River drainage one: 18 pages, 10.2 MB whole -- just over the cap
-- and so unreadable as it stands. Measured page by page:
--
--   page 1      2.67 MB   a drainage map, and ZERO limits or season dates
--   pages 2-18  7.62 MB   Units 1 to 6: species, open season, daily limit
--
-- So slice_pages = '2-18'. That is under the cap, and it also stops paying
-- 1,568 image tokens for a map page that carries no rule. The slice is not a
-- workaround here; dropping page 1 is the correct read.
--
-- VERIFY BEFORE TRUSTING IT, and before the next edition lands:
--
--   POST extract-source { "probe": true, "sourceId": "<id>" }
--
-- Probe mode fetches and slices and calls no model, so it costs nothing. It
-- is what catches the two ways a sliced source goes wrong, both of which are
-- otherwise invisible until money has been spent: a page range that no longer
-- matches a repaginated booklet (slicePdfPages throws rather than clamping),
-- and a slice still over the cap.
--
-- The edition is current: ADF&G stamps these "Effective until the 2027
-- summary is issued" and the file is the 2026 one. That check matters more for
-- a PDF than for a web page, because a PDF carries no "Last Updated" line --
-- Ohio's undated URL still serves its 2020-2021 booklet, and Utah's and
-- Pennsylvania's were each a full edition behind when measured.
--
-- This is ONE drainage of one region. Alaska has dozens of per-area PDFs and
-- they are not all registered here: this row proves the mechanism end to end
-- against a real document first.

insert into sources (state_id, agency_name, url, doc_type, purpose, slice_pages, notes)
select s.id, v.agency_name, v.url, 'pdf'::source_doc_type, 'fishing_rules',
       v.slice_pages, v.notes
from (values
  ('AK', 'Alaska Department of Fish and Game',
   'https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southcentral/2026sc_sfregs_susitna_river.pdf',
   '2-18',
   'Susitna River drainage, Units 1-6: species, open season and daily limit. '
   'Per-area PDF, not the 66 MB Southcentral regional booklet. 18 pages, '
   '10.2 MB whole -- over the 9 MB cap -- so page 1 (a 2.67 MB drainage map '
   'carrying no limits) is sliced off, leaving 7.62 MB. Measured 2026-12-04; '
   'edition "Effective until the 2027 summary is issued". Re-probe when the '
   '2027 summary lands: the page numbers will move.')
) as v(state_code, agency_name, url, slice_pages, notes)
join states s on s.code = v.state_code
where not exists (
  select 1 from sources x where x.url = v.url and x.state_id = s.id
);
