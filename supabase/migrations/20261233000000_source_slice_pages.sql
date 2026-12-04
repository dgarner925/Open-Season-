-- Read a PDF booklet in page spans, not whole.
--
-- WHY, FROM MEASUREMENT RATHER THAN FROM THE SYMPTOM
--
-- docs/fishing-source-coverage.md blamed 13 PDF-only fishing states on
-- extract-source timing out on large PDFs, and called slicing "the single
-- highest-value piece of work left on fishing coverage". Measuring all
-- thirteen booklets says something more specific:
--
--   OH   20 pages   2.2 MB    43k tokens   fits whole
--   WV   36 pages   3.2 MB    88k tokens   fits whole
--   PA   42 pages   6.1 MB   129k tokens   fits whole
--   UT   72 pages   3.8 MB   152k tokens   fits whole
--   IL   80 pages   7.0 MB   202k tokens   fits whole
--   ID   80 pages   7.7 MB   173k tokens   fits whole
--   WA  140 pages  31.7 MB   409k tokens   OVER the API's 100-page limit
--   AK  regional booklets 31-112 MB; per-area PDFs are 1.3-10.2 MB
--
-- Six of the thirteen never needed slicing. They needed a source row and a
-- URL that serves the current edition -- see the note on that below.
--
-- Washington genuinely needs it: the Messages API accepts at most 100 pages
-- in one request, so no cap rise and no patience reads a 140-page pamphlet in
-- one call. In twenty-page spans it re-emits at 0.8 to 5.0 MB each.
--
-- Slicing also buys what it was first wanted for. A PDF page costs 1,500 to
-- 3,000 text tokens PLUS up to 1,568 image tokens, so Utah's 72-page
-- guidebook is ~152k tokens every time it is read, nightly, when its limits
-- live on 18 of those pages.
--
-- WHAT SLICING CANNOT FIX, recorded so nobody tries it: Alaska's regional
-- booklets are 31-112 MB because they carry full-page scanned maps. In the
-- Southeast edition page 3 alone re-emits at 70.7 MB and page 15 at 31.8 MB
-- -- a SINGLE page is over the cap, so no range helps. ADF&G publishes the
-- same rules as per-area PDFs, and those are what to register. A page range
-- is for a document that is too LONG, never one that is too HEAVY.
--
-- THE OTHER THING THE SURVEY FOUND, which this column does not fix: an
-- undated agency URL is not a currency test. Ohio's
-- "Ohio Fishing Regulations ENGLISH.pdf" serves the 2020-2021 booklet
-- ("Pub Date: 01/20"), while "OhioFishingRegs_English.pdf" on the same host
-- is the current 2026-27 edition. Utah's and Pennsylvania's undated URLs were
-- both a full edition behind when measured. A PDF carries no eRegulations
-- "Last Updated" line, so the only test is reading the edition out of the
-- document -- which is why extract-source's new probe mode returns the head
-- of the text. Three of the six were stale; registering any of them without
-- looking would publish last season's dates at full confidence.

alter table public.sources
  add column if not exists slice_pages text;

comment on column public.sources.slice_pages is
  'For a PDF source: the one-based, inclusive page span this source reads, '
  '"4-19" or "4-19,30-35". Null reads the whole document. extract-source '
  'THROWS when a page is not there rather than clamping, because a silently '
  'shortened range reads different pages than this row claims and leaves the '
  'gap between two sources open with nothing saying so. At most 100 pages: '
  'the Messages API will not take more in one request.';

-- A page span is meaningless on a web page, where slice_from/slice_to cut on
-- text markers instead. Caught here rather than in the worker, where setting
-- it on a webpage source would do nothing at all and look like it had worked.
-- Validated, not NOT VALID: every existing row has slice_pages null, so there
-- is nothing to grandfather and an unvalidated constraint would only hide a
-- row somebody adds by hand.
alter table public.sources
  drop constraint if exists sources_slice_pages_pdf_only;
alter table public.sources
  add constraint sources_slice_pages_pdf_only check (
    slice_pages is null
    or doc_type = 'pdf'::source_doc_type
    or url ilike '%.pdf'
  );
