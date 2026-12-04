-- Let the extractor apply a regulation summary without a person tapping it.
--
-- Policy, David 2026-12-04: "if its just a regulations summary, you can
-- automatically approve it. I don't have time to review every single item."
-- 20261231000000 cleared the 70 that had accumulated; this stops them
-- accumulating again.
--
-- WHY A NEW FUNCTION RATHER THAN WIDENING apply_review_item
--
-- apply_review_item opens with `if not public.is_admin() then raise exception
-- 'not authorized'`, and is_admin() reads auth.uid(), which is null for the
-- edge function's service-role connection. The one-line fix would be to let
-- the service role past that guard -- and it would hand the service role
-- automatic approval of SEASONS, DRAW WINDOWS and FISHING RULES too, which is
-- exactly the review David still wants.
--
-- So the privilege is scoped to the one thing he authorised. This function
-- refuses any review row that is not a pending regulation_summaries proposal.
-- It grants nothing the service role could not already do by writing the table
-- directly; what it adds is that the write goes through one audited path that
-- also closes the queue row, instead of the extractor keeping its own copy of
-- the apply logic.
--
-- The body is deliberately the same two statements as apply_review_item's
-- regulation_summaries branch. That is a duplicate and it is the lesser evil:
-- a summary is a single upsert on one table, with no fan-out and no constraint
-- trigger behind it, unlike the fishing-rule branch that 20261205000000 warned
-- against hand-copying. If this ever grows a second write, merge the two.

create or replace function public.auto_apply_regulation_summary(p_review_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.review_queue%rowtype;
  p jsonb;
begin
  select * into r from public.review_queue where id = p_review_id for update;
  if not found then
    raise exception 'no such review %', p_review_id;
  end if;
  if r.target_table <> 'regulation_summaries' then
    raise exception 'auto_apply_regulation_summary refuses %, which is not a '
                    'regulation summary', r.target_table;
  end if;
  if r.status <> 'pending' then
    -- Not an error: a re-run must be a no-op, not a second write.
    return;
  end if;

  p := r.proposed_payload;

  if r.change_type = 'create' then
    insert into public.regulation_summaries (
      state_id, species_id, body, source_id, last_verified_at, status
    ) values (
      (p->>'state_id')::uuid,
      (p->>'species_id')::uuid,
      p->>'body',
      (p->>'source_id')::uuid,
      now(),
      coalesce(nullif(p->>'status', ''), 'published')::content_status
    );
  else
    update public.regulation_summaries set
      body             = coalesce(nullif(p->>'body', ''), body),
      last_verified_at = now(),
      status           = coalesce(nullif(p->>'status', ''), status::text)::content_status
    where id = r.target_id;
  end if;

  update public.review_queue
     set status = 'approved',
         reviewed_at = now(),
         review_notes = coalesce(review_notes || ' | ', '')
                     || 'auto-approved: regulation summary, every number in it '
                     || 'found on the source page (policy 2026-12-04)',
         updated_at = now()
   where id = p_review_id;
end $$;

revoke all on function public.auto_apply_regulation_summary(uuid) from public, anon, authenticated;
grant execute on function public.auto_apply_regulation_summary(uuid) to service_role;

comment on function public.auto_apply_regulation_summary(uuid) is
  'Applies one pending regulation_summaries proposal and closes its queue row. '
  'Service role only, and refuses every other target_table: summaries are the '
  'only thing David asked to approve without review. The extractor calls this '
  'only when summaryNumbersMissing() found no unsupported figure in the body.';
