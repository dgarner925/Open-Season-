-- North Dakota fishing rules.
--
-- Found only by probing alternates after the obvious path 404'd: /fishing is a
-- thin landing page, /regulations/fishing is the rules. Verified 2026-12-03:
-- 22 limit phrases, 10 species named, 11 mentions of 2026 or 2027, inline HTML.
--
-- ND is the last of the nine "wrong URL" states that turned out to have rules
-- in HTML at all. The other eight publish a PDF booklet instead -- see the
-- note in 20261229000000 for what that costs us.

insert into sources (state_id, agency_name, url, doc_type, purpose, notes)
select s.id, 'North Dakota Game and Fish Department',
       'https://gf.nd.gov/regulations/fishing', 'webpage', 'fishing_rules',
       'Statewide fishing regulations, seasons and limits. Verified 2026-12-03: 22 limit phrases, 10 species, inline HTML carrying 2026-27 dates.'
from states s where s.code = 'ND'
on conflict (url) do nothing;
