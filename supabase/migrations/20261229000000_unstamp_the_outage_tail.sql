-- The two stamps the first repair missed, and why a window is the wrong tool.
--
-- 20261225000000 cleared the stamps the credit outage wrote, bounded by
-- `last_extracted_at < 2026-12-03 22:00:00`. A second cron tick fired at
-- 21:59:54 and was still stamping as the clock passed the hour: VA at
-- 22:00:03, NC at 22:00:06. Both fell a few seconds outside the window and
-- kept a stamp for a read that never happened.
--
-- NULL is NOT the right restore for both. North Carolina's mountain trout
-- page WAS read, for real, on 2026-11-21 -- it carries 13 proposals from that
-- run -- and the outage overwrote a true stamp with a false one. Blanking it
-- would turn one wrong answer into another, saying "never read" of a page we
-- have read and published from.
--
-- So the rule, rather than two hand-written values: restore each source to
-- the last time it actually produced something, and to NULL only when it
-- never has. review_queue.created_at is that record -- a proposal exists only
-- if a model read the page and returned rows.
--
-- Idempotent: after this runs, no fishing source has a stamp inside the
-- window, so re-applying matches nothing.

update sources src
   set last_extracted_at = (
         select max(q.created_at) from review_queue q where q.source_id = src.id
       )
 where src.purpose = 'fishing_rules'
   and src.last_extracted_at >= '2026-12-03 22:00:00+00'
   and src.last_extracted_at <  '2026-12-03 22:01:00+00';
