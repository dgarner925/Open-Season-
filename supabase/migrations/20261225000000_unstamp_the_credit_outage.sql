-- Put back the twelve stamps the credit outage wrote.
--
-- On 2026-12-03 at 21:57 the fishing sweep reached all twelve sources for TX,
-- MO, VA, NC and OK -- the first time anything could -- and every one failed in
-- the same 5.2 seconds with:
--
--   anthropic 400: "Your credit balance is too low to access the Anthropic API."
--
-- `last_extracted_at` is stamped BEFORE a source is read, so all twelve were
-- recorded as read. None were. The gap stays open and the ledger says we
-- looked, which is the one failure shape that survives review: a default that
-- reads as data.
--
-- The behaviour is fixed in code (isOurFailure in _shared/failure_kind.ts: our
-- failures restore the stamp and stop the run; a page's failures still stamp
-- and still advance the sweep). This repairs the rows that outage already
-- wrote. All twelve had last_extracted_at = NULL beforehand -- the round-robin
-- orders nulls first, which is why it picked exactly them -- so NULL is the
-- restore value, not a guess.
--
-- Bounded twice over, so re-applying is safe: the three-minute failure window,
-- and zero rows in review_queue. A source that has since been read for real
-- carries a stamp outside the window AND proposals, and cannot match.

update sources src
   set last_extracted_at = null
 where src.purpose = 'fishing_rules'
   and src.last_extracted_at >= '2026-12-03 21:57:00+00'
   and src.last_extracted_at <  '2026-12-03 22:00:00+00'
   and not exists (select 1 from review_queue q where q.source_id = src.id);
