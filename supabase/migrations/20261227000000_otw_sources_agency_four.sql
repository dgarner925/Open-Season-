-- Fishing sources for four more states, from the agencies themselves: MA, MN, NY, HI.
--
-- These four are exactly the states eRegulations could not serve. Minnesota's
-- mirror was last updated April 2023, Hawaii's August 2023, Wisconsin-style
-- stale; Massachusetts has only a SALTWATER page there, which is the one thing
-- a freshwater product must never read. Their own agencies publish current
-- rules as HTML, so provenance here is better than a mirror, not worse -- and
-- a .gov link is the source link the Play listing needs.
--
-- Each page was fetched on 2026-12-03 and checked for RULES rather than
-- navigation: a count of limit phrases ("daily limit", "minimum length",
-- "creel limit"), of length figures in inches, and of distinct species named.
-- That test is why these four are here and the other nine reachable .gov pages
-- are not -- Alaska, Idaho, Montana and West Virginia front a PDF booklet,
-- and California, Connecticut, Pennsylvania, South Dakota and Wisconsin serve
-- a navigation page whose rules live somewhere this sweep could not reach.
--
-- No year check on these, deliberately. An agency publishes its CURRENT rules
-- at a stable URL and replaces them in place, so the page is current by
-- construction; it is the third-party mirrors that go stale while keeping the
-- same address, which is what the year test exists to catch.
--
-- Still unreachable, and not registered: AZ, KS, KY, ME, MI, NE and VT all
-- answer 403 to an automated fetch. The extractor would be refused exactly as
-- this survey was, and the answer to that is not to disguise the request.

insert into sources (state_id, agency_name, url, doc_type, purpose, notes)
select s.id, v.agency_name, v.url, 'webpage', 'fishing_rules', v.notes
from (values
  ('MA', 'Massachusetts Division of Fisheries and Wildlife',
   'https://www.mass.gov/info-details/freshwater-fishing-regulations',
   'Freshwater seasons, creel and length limits. Verified 2026-12-03: 8 limit phrases, 7 species named, inline HTML.'),

  ('MN', 'Minnesota Department of Natural Resources',
   'https://www.dnr.state.mn.us/regulations/fishing/index.html',
   'Statewide fishing regulations. Verified 2026-12-03: 8 limit phrases, 5 length figures, inline HTML. Replaces the eRegulations mirror, last updated April 2023.'),

  ('NY', 'New York State Department of Environmental Conservation',
   'https://dec.ny.gov/things-to-do/freshwater-fishing/regulations/general',
   'General statewide freshwater regulations. Verified 2026-12-03: 11 limit phrases, 10 species named.'),
  ('NY', 'New York State Department of Environmental Conservation',
   'https://dec.ny.gov/things-to-do/freshwater-fishing/regulations/border-waters-special-regulations',
   'Border waters carrying regulations other than the statewide ones. Verified 2026-12-03: 8 limit phrases, 9 species.'),
  ('NY', 'New York State Department of Environmental Conservation',
   'https://dec.ny.gov/things-to-do/freshwater-fishing/regulations/finger-lakes-tributaries-special-regulations',
   'Finger Lakes and tributaries special regulations. Verified 2026-12-03: 40 limit phrases -- the densest per-water page found in this survey.'),

  ('HI', 'Hawaii Division of Aquatic Resources',
   'https://dlnr.hawaii.gov/dar/fishing/fishing-regulations/freshwater-fish-and-invertebrates/',
   'Freshwater fish rules. Verified 2026-12-03: 10 limit phrases, 5 species. Deliberately the freshwater page, not the marine ones alongside it.')
) as v(state_code, agency_name, url, notes)
join states s on s.code = v.state_code
on conflict (url) do nothing;
