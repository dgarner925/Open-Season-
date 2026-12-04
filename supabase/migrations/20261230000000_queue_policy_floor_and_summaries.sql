-- A queue nobody has time to read is not a safety mechanism.
--
-- David, 2026-12-04: "If it's below 75% sure, I don't even want it put into
-- the Queue. And if it's just a regulations summary, you can automatically
-- approve it. I don't have time to review every single item."
--
-- 329 rows were pending, 327 of them marked "needs your eye". The queue had
-- stopped being a list of decisions and become a backlog, and a backlog nobody
-- works is indistinguishable from no review at all -- except that it costs
-- something to look at.
--
-- This applies that policy to what is already in there. The extractor stops
-- enqueueing below the floor in the same change, so the two stay in step.
--
-- REJECTED, NOT DELETED, for the reason 20261121070000 gives: pendingExists()
-- only looks at status='pending', so a rejected row stops blocking a fresh
-- proposal, and the audit trail of what the old policy produced survives. If
-- the floor turns out to be wrong, these rows are still here to prove it.
--
-- Nothing published is touched. Every row below is a proposal.

-- 1 -- the floor ------------------------------------------------------------
--
-- Under 0.75 a proposal was never going to be auto-approved (the gate is 0.85)
-- and was never going to be read either. It was occupying a queue.
--
-- One caution worth writing down: a low score is not always the page's fault.
-- On 2026-12-03 thirteen correct published seasons scored as ungrounded
-- because dateRenderings could not read "Sept.", a zero-padded day, or an
-- ampersand -- the CHECKER was broken, not the data. A floor that silently
-- drops those hides the next such bug. That is why the extractor side of this
-- change counts what it drops and reports it per run, instead of just not
-- inserting.

update public.review_queue
   set status = 'rejected',
       review_notes = coalesce(review_notes || ' | ', '')
                   || 'Swept 2026-12-04: below the 0.75 queue floor. Proposals '
                   || 'under 75% confidence are no longer queued for review; '
                   || 'the source page will be re-read and can propose again.',
       reviewed_at = now(),
       updated_at = now()
 where status = 'pending'
   and confidence is not null
   and confidence < 0.75;

-- 2 -- rules whose dependency just left --------------------------------------
--
-- A fishing rule names a water that does not exist yet; apply_review_item
-- refuses it and writes that on the card. Two such rules were sitting at 0.90
-- with no validation errors, so the queue counted them "clean" and the Approve
-- Clean button reported "0 approved, 2 left pending with the error on the
-- card" -- a count promising something the apply path could not deliver.
--
-- Their waters (Mulberry Fork River, Sipsey Fork River) were themselves
-- pending at 0.30 and have just been swept by step 1, so these two can never
-- apply. A row that cannot ever succeed does not belong in a review queue.
--
-- Matching on the note is deliberate: that text is written by our own apply
-- path, not by a model or a page, so it is a reliable marker of this state.

update public.review_queue
   set status = 'rejected',
       review_notes = coalesce(review_notes || ' | ', '')
                   || 'Swept 2026-12-04: blocked on a water proposal that the '
                   || '0.75 floor removed, so this could never apply.',
       reviewed_at = now(),
       updated_at = now()
 where status = 'pending'
   and target_table = 'fishing_rules'
   and review_notes ilike '%approve the water first%';

-- 3 -- regulation summaries apply themselves ---------------------------------
--
-- 70 pending, every one with confidence NULL: summaries have never been
-- scored at all, so not one of them could ever have auto-approved and each
-- would have waited for a tap forever.
--
-- They go through apply_review_item rather than a hand-written insert, so they
-- take exactly the path a tapped card takes -- one apply implementation, not
-- two that can disagree.
--
-- p_quiet suppresses the per-row notification: 70 of them at once is not news.

do $$
declare
  r record;
  n int := 0;
begin
  for r in
    select id from public.review_queue
     where status = 'pending' and target_table = 'regulation_summaries'
     order by created_at
  loop
    begin
      perform public.apply_review_item(r.id, true);
      n := n + 1;
    exception when others then
      -- One bad summary must not strand the other 69. Leave it pending with
      -- the reason on the card, which is what a failed tap would do.
      update public.review_queue
         set review_notes = 'auto-apply failed 2026-12-04: ' || sqlerrm,
             updated_at = now()
       where id = r.id;
    end;
  end loop;
  raise notice 'regulation summaries applied: %', n;
end $$;
