-- A nightly sweep for fishing sources, and a temporary one to catch up.
--
-- WHY THIS EXISTS: nothing could reach a fishing page. The round-robin and
-- draws mode both filtered purpose='seasons', and gap mode is driven by
-- coverage_gaps, which counts state x species SEASON rows -- fishing has none,
-- so it never carries a gap and was never picked. The code side is fixed
-- (sourcePurposeFor in _shared/gap_order.ts); this is the scheduling side.
-- Without it the twelve sources registered for TX, MO, VA, NC and OK would sit
-- unread for ever, because no cron asks for them.
--
-- WHY THE HEADER IS SPLICED RATHER THAN WRITTEN: the Authorization header
-- carries the service_role key. Writing it into a migration would commit a
-- live secret to a PUBLIC repository. Instead this reads the header expression
-- already stored on refresh-sources-daily and reuses it verbatim. The key is
-- never in this file, never in git, and never printed -- the DO block only
-- ever moves the matched text from one cron command to another.
--
-- Two jobs on purpose:
--   refresh-fishing-nightly  permanent, 06:00 UTC, after the 04:00 hunting sweep
--   refresh-fishing-catchup  TEMPORARY, every 20 min, to read the current
--                            backlog. DELETE THIS JOB once the backlog is
--                            clear -- see the unschedule snippet at the end.
-- The 150s wall clock means a run reads 2-3 sources, so the backlog of 12
-- needs roughly five runs. A re-read of a page whose bytes have not moved is
-- skipped on the content hash and costs no model call, so the catch-up job
-- overrunning the backlog slightly is cheap rather than wasteful.

do $$
declare
  hdr   text;
  fn    text := 'https://soxglmgbhmpuxhngcsvx.supabase.co/functions/v1/extract-source';
  cmd   text;
begin
  select substring(command from 'headers\s*:=\s*(jsonb_build_object\([^)]*\))')
    into hdr
  from cron.job
  where jobname = 'refresh-sources-daily';

  if hdr is null then
    raise exception
      'could not find the headers expression on refresh-sources-daily; '
      'the fishing cron must then be created by hand in the dashboard '
      'rather than have a key written into a migration';
  end if;

  cmd := format(
    'select net.http_post(url := %L, headers := %s, '
    'timeout_milliseconds := 300000, body := %L::jsonb);',
    fn, hdr, '{"pursuit": "fishing", "max": 12}'
  );

  -- Idempotent: unschedule before schedule, so re-applying replaces.
  if exists (select 1 from cron.job where jobname = 'refresh-fishing-nightly') then
    perform cron.unschedule('refresh-fishing-nightly');
  end if;
  perform cron.schedule('refresh-fishing-nightly', '0 6 * * *', cmd);

  if exists (select 1 from cron.job where jobname = 'refresh-fishing-catchup') then
    perform cron.unschedule('refresh-fishing-catchup');
  end if;
  perform cron.schedule('refresh-fishing-catchup', '*/20 * * * *', cmd);

  -- Start now rather than waiting up to 20 minutes for the first tick.
  execute cmd;
end $$;

-- When the backlog is clear:
--   select cron.unschedule('refresh-fishing-catchup');
