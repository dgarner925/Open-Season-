-- The 70 summaries, actually applied this time.
--
-- 20261230000000 looped them through apply_review_item and all 70 raised
-- 'not authorized'. The per-row exception handler caught each one and wrote
-- the reason on the card, which is how this was spotted rather than reported
-- as done -- but the work did not happen.
--
-- The cause is the one 20261205000000 already documented: apply_review_item
-- opens with `if not public.is_admin() then raise exception 'not authorized'`,
-- and is_admin() reads auth.uid(), which is null in a migration. I knew that
-- migration existed and did not read it before writing the loop.
--
-- Same remedy, for the same reason: set the claim transaction-locally and run
-- the REAL apply path, rather than hand-copying the insert into a second code
-- path that can drift from the first. reviewed_by then records David, which is
-- accurate -- he asked for summaries to be approved automatically:
--
--   "if its just a regulations summary, you can automatically approve it.
--    I don't have time to review every single item."
--
-- Re-running changes nothing: only 'pending' rows are eligible, and these will
-- not be pending again.

do $$
declare
  r   record;
  ok  int := 0;
  bad int := 0;
begin
  perform set_config('request.jwt.claim.sub',
                     '418e5326-0812-46be-8928-b74ab0da0aa1', true);

  if not public.is_admin() then
    raise exception 'claim did not take: is_admin() still false, so the loop '
                    'would swallow 70 more not-authorized notices';
  end if;

  for r in
    select id from public.review_queue
     where status = 'pending' and target_table = 'regulation_summaries'
     order by created_at
  loop
    begin
      perform public.apply_review_item(r.id, true);
      ok := ok + 1;
    exception when others then
      bad := bad + 1;
      update public.review_queue
         set review_notes = 'auto-apply failed 2026-12-04: ' || sqlerrm,
             updated_at = now()
       where id = r.id;
    end;
  end loop;

  raise notice 'regulation summaries: % applied, % failed', ok, bad;

  if ok = 0 then
    raise exception 'applied none of % summaries -- refusing to report success', ok + bad;
  end if;
end $$;
