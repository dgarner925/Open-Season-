-- source_fetch_log.source_id: written from now on, and backfilled.
--
-- The column has existed since the leftover-tags work and had been written
-- zero times in 240 rows, so source_fetch_log_source_recent -- an index on
-- (source_id, fetched_at desc) -- indexed nothing, and no log row could be
-- attributed to the source that produced it.
--
-- A CORRECTION TO SOMETHING THIS REPO CLAIMED, including in a task I filed
-- about it. I wrote that because source_id was missing, the unchanged-page
-- skip was keyed on url and therefore "never fires for two sources sharing one
-- document". That is wrong. sources.url is UNIQUE, and the thirteen documents
-- that several sources read are told apart by a #pages-... fragment which is
-- part of the stored string -- so url is already a sound one-row-per-source
-- key, and the skip works. Measured on the live log: 457 sources, 457 distinct
-- urls, 23 carrying a fragment; and probing four hunting sources against their
-- logged hashes returns a skip for two and a read for two, which is the
-- behaviour wanted.
--
-- So this is a diagnostics fix, not a cost fix. The cost fix is separate and
-- real: processFishingSource never logged a fetch and never skipped, so all
-- 112 fishing sources paid a full model call every night regardless of whether
-- a character had moved.
--
-- The backfill is fully determined rather than a guess: url is unique in
-- sources, so each log row's url names at most one source. Rows whose url no
-- longer matches any source stay null -- a source whose url was edited (Knik
-- Arm gained a fragment this week) has an orphaned history, and inventing a
-- link for it would be worse than leaving the gap visible.

update source_fetch_log l
set source_id = s.id
from sources s
where l.source_id is null
  and l.url is not null
  and s.url = l.url;

comment on column source_fetch_log.source_id is
  'The source that produced this row. Written on every insert since '
  '2026-12-04 and backfilled by url for rows before that. NOT the key the '
  'unchanged-page skip looks up on: that is (purpose, url), which is sound '
  'because sources.url is UNIQUE and spans of one document differ by a '
  '#pages-... fragment. Keying the skip on source_id instead would find '
  'nothing for every pre-backfill row and re-read every page once for no '
  'reason. This column is for attribution and for the '
  'source_fetch_log_source_recent index.';

comment on column source_fetch_log.purpose is
  'Which job did the fetching: leftover_tags, seasons (hunting seasons, draw '
  'windows and regulation summaries), or fishing (freshwater waters and '
  'rules). One row per source per read. The purpose is part of the skip key, '
  'so a page read by two different jobs does not have one job''s hash '
  'suppress the other''s read.';
