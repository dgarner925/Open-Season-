-- Vermont: a 403 state reached without touching the 403.
--
-- vtfishandwildlife.com answers an automated fetch with 403, which put Vermont
-- in category 1 of docs/fishing-source-coverage.md alongside AZ, KS, KY, ME,
-- MI and NE. The note there still stands: the fix is not to disguise the
-- request. The fix is a different public route, and Vermont has one.
--
-- eRegulations is the publisher several agencies use themselves -- it is where
-- Wyoming's and Washington's current pamphlets were found -- and it does not
-- block automation. These nine pages were fetched with a plain client, no
-- User-Agent games.
--
-- WHY THESE ARE BELIEVED TO BE CURRENT, which is the whole question for a
-- third-party mirror. Not the "Last Updated" stamp: six states share the date
-- October 20, 2026 on their index while their rules pages date from 2022-2025,
-- and Colorado's index said October 2026 while all four of its content pages
-- said January 2023. The test is what the page says about itself, and these
-- pages title themselves:
--   "Vermont General Fishing Regulations 2027"
--   "Vermont Index of Lakes & Ponds 2027"
-- with content stamps of December 3 and 4, 2026 -- one and two days before
-- this was written. Vermont's fishing rules run on the calendar year, so the
-- 2027 edition published in December 2026 is exactly what should be there.
--
-- THE SAME SURVEY REJECTED FIVE OTHER STATES, and the reasons are worth
-- keeping because each looked plausible first:
--   AZ  stamped April 8, 2025; its bag-limits page says "Open Statewide
--       Jan. 1, 2025, through Dec. 31" -- the 2025 edition, a year stale.
--   CA  stamped May 20, 2025; freshwater regs turn over on March 1, so this
--       is the 2025-26 book and the current one is 2026-27.
--   WI  stamped April 2025. Wisconsin's year runs April 1 to March 31, so
--       this is 2025-26, which expired on 31 March 2026. Its pages DO mention
--       2026 -- because "2025-2026" contains it. A year appearing on a page
--       is not the page's edition.
--   KY  its fishing-regulations page carries the October 20, 2026 platform
--       stamp and mentions 2021 and 2022; its size-creel-limits page is
--       February 2023.
--   NE  one page carries the same October 20, 2026 platform stamp; every
--       other Nebraska page is June 2025, and the rules are calendar-year.
--   ME, MI, CT, KS  March 2023, May 2025, May 2025, February 2023.
-- NM and SD have no eRegulations fishing section at all (404).
--
-- ONE VERMONT PAGE IS DELIBERATELY NOT REGISTERED.
-- /vermont/fishing/general-regulations-definitions is 17,300 characters and
-- contains no limit language at all -- two occurrences of "inches" and
-- nothing else, where every page below has daily limits, open seasons or
-- closures. It is a definitions page. The near-identically named
-- general-requirements-definitions-prohibitions IS registered, because it
-- does carry rules (daily limits, an open season, a possession limit and a
-- closure). Judging these two by their titles would have got it backwards.

insert into sources (state_id, agency_name, url, doc_type, purpose, notes)
select s.id, 'Vermont Fish and Wildlife Department (via eRegulations)',
       v.url, 'webpage'::source_doc_type, 'fishing_rules', v.notes
from (values
  ('https://www.eregulations.com/vermont/fishing/index-of-lakes-ponds',
   'Index of Lakes and Ponds: per-water seasons and limits, the densest rule '
   'page Vermont publishes -- 31 daily limits, 21 open seasons, 61 references '
   'to the Second Saturday in April opener, in 21,908 characters. Titles '
   'itself "Vermont Index of Lakes & Ponds 2027"; content stamped '
   'December 3, 2026.'),
  ('https://www.eregulations.com/vermont/fishing/index-of-rivers-streams',
   'Index of Rivers and Streams: per-water seasons, length limits and '
   'closures. 29 daily limits, 10 minimum lengths, 26 closures, in 22,768 '
   'characters. Stamped December 4, 2026.'),
  ('https://www.eregulations.com/vermont/fishing/table-1-general-fishing-regulations',
   'Table 1, general fishing regulations: statewide open seasons, daily '
   'limits and minimum lengths by species. Titles itself "Vermont General '
   'Fishing Regulations 2027"; stamped December 4, 2026.'),
  ('https://www.eregulations.com/vermont/fishing/table-2-lake-champlain-regulations',
   'Table 2, Lake Champlain: its own seasons, limits and creel rules, which '
   'differ from the statewide table. Stamped December 4, 2026.'),
  ('https://www.eregulations.com/vermont/fishing/table-3-connecticut-river-regulations',
   'Table 3, Connecticut River: a shared boundary water with its own daily '
   'limits (9 of them), seasons and closures. Stamped December 4, 2026.'),
  ('https://www.eregulations.com/vermont/fishing/seasonally-closed-waters',
   'Seasonally closed waters. Short (3,898 characters) and entirely about '
   'closures, which are rules a reader needs and which no other page carries. '
   'Stamped December 4, 2026.'),
  ('https://www.eregulations.com/vermont/fishing/trophy-trout-streams',
   'Trophy trout streams: special daily limits and length minimums on named '
   'waters. Stamped December 4, 2026.'),
  ('https://www.eregulations.com/vermont/fishing/general-requirements-definitions-prohibitions',
   'General requirements, definitions and prohibitions. Registered despite '
   'the name because it carries rules: daily limits, an open season, a '
   'possession limit and a closure. Its near-twin '
   'general-regulations-definitions is NOT registered -- 17,300 characters '
   'with no limit language in it at all. Stamped December 4, 2026.')
) as v(url, notes)
join states s on s.code = 'VT'
where not exists (
  select 1 from sources x where x.url = v.url and x.state_id = s.id
);
