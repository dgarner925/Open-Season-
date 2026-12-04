-- Knik Arm, and the unit error that put it over the cap.
--
-- 20261237000000 registered Knik Arm whole with this note: "8.83 MB whole,
-- which is 0.17 MB under the 9 MB cap -- the tightest margin of the 31."
-- That was wrong, and it was wrong by a factor I had written into every size
-- in this repo. MAX_PDF_BYTES is 9_000_000 -- nine million bytes, decimal --
-- which is 8.58 MiB. Every "MB" figure in these migrations and in
-- docs/fishing-source-coverage.md was computed as bytes over 1,048,576, i.e.
-- MiB. So 8.83 "MB" is 9,259,000 bytes and it is OVER the cap, not under it.
-- The probe said so immediately:
--   "PDF too large to extract in-worker (9.3 MB of 9.3 MB)"
--
-- Only this one source crossed the line because of it. The next two closest,
-- Wyoming at 8.37 million bytes and Idaho at 8.09 million, are at 93% and 90%
-- of the cap -- real but not fatal, and tighter than the MiB figures implied.
--
-- WHY KNIK ARM BECOMES TWO ROWS INSTEAD OF A SLICE.
--
-- Everywhere else in Alaska the page over the cap is an area map carrying no
-- rule, so dropping it costs nothing. Knik Arm's page 1 is an 8.45 MiB map
-- that CARRIES RULES -- an open season and a closure, 1,802 characters of
-- them. Dropping it would lose those rules, and a lost rule here produces
-- silence that reads as "Alaska has no such rule". So page 1 is read on its
-- own and pages 2-6 together:
--
--   page 1      8,861,592 bytes   98.5% of the cap   map with rules on it
--   pages 2-6       375,222 bytes    4.2%             the five rule pages
--
-- 98.5% IS NOT A SAFE MARGIN and it is recorded here as a known liability
-- rather than presented as a fix. Any re-encoding of that map breaks this row,
-- and when it breaks it will fail loudly -- the probe and the extractor both
-- error on an oversize PDF rather than truncating. A loud failure is the
-- outcome to want; the alternative was a quiet one.
--
-- The two rows differ by a #pages-... fragment because sources.url is UNIQUE.
-- A fragment is never sent to a server, so both fetch the same file.
--
-- This UPDATEs a row inserted minutes earlier in the same session, which as it
-- stands cannot be read at all -- it is not a change to data that was ever
-- working.

update sources
set slice_pages = '2-6',
    url = url || '#pages-2-6',
    notes = 'Knik Arm area, pages 2-6 of 6: the five rule pages -- Little '
            'Susitna River, Fish Creek, Bodenburg Creek, Knik River, with '
            'species tables, open seasons and bag limits. 375,222 '
            'bytes, 4.2% of the 9,000,000-byte cap. Page 1 is read by a '
            'separate row because the whole file is 9,259,000 bytes and over '
            'the cap. Edition year is in the path, so the 2027 book will be '
            'at a new URL and this row must be re-pointed, not just '
            're-probed.'
where url = 'https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southcentral/2026sc_sfregs_knik_arm.pdf'
  and slice_pages is null;

insert into sources (state_id, agency_name, url, doc_type, purpose, slice_pages, notes)
select s.id, 'Alaska Department of Fish and Game', v.url,
       'pdf'::source_doc_type, 'fishing_rules', v.slice_pages, v.notes
from (values
  ('https://www.adfg.alaska.gov/static/regulations/fishregulations/PDFs/southcentral/2026sc_sfregs_knik_arm.pdf#pages-1',
   '1',
   'Knik Arm area, page 1 of 6: the area map, which unlike every other Alaska '
   'map page carries rules on it -- an open season and a closure, 1,802 '
   'characters. Read alone because it is 8,861,592 bytes, 98.5% of the '
   '9,000,000-byte cap, and the whole 6-page file is 9,259,000 bytes and over '
   'it. THAT MARGIN IS A KNOWN LIABILITY: any re-encoding of this map breaks '
   'the row, and it will break loudly rather than silently, which is why it '
   'is preferred to dropping the page. Pages 2-6 are read by a separate row. '
   'Edition year is in the path, so the 2027 book will be at a new URL and '
   'this row must be re-pointed, not just re-probed.')
) as v(url, slice_pages, notes)
join states s on s.code = 'AK'
where not exists (
  select 1 from sources x where x.url = v.url and x.state_id = s.id
);
