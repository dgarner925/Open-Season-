# Fishing sources: where the remaining 24 states are stuck

Surveyed 2026-12-03. 26 states have registered fishing sources (6 launched,
20 awaiting extraction). The other 24 are not stuck for want of searching —
each is blocked by one of three specific things.

## The survey method, and why the obvious test fails

`Last Updated` on an eRegulations page is **not** a currency test. Six states
share the date *October 20, 2026* on their `fishing-regulations` page while
their actual rules pages date from 2022–2025: that date is a platform refresh,
not new content. The test that works is reading the page for a prior-edition
string — Wisconsin still serves *"2025-2026 Fishing Season Dates (Effective
April 1, 2025)"*, Kentucky *"2025-26 Season Dates"*.

Agency `.gov` pages need no year test. An agency replaces its current rules in
place at a stable URL, so the page is current by construction. It is the
third-party mirrors that go stale behind an unchanged address.

## Category 1 — bot protection (7 states)

**AZ, KS, KY, ME, MI, NE, VT** answer **403** to an automated fetch.

The extractor would be refused exactly as the survey was. The fix is not to
disguise the request. Either these states get a different public route, or they
wait. Kentucky is the sharpest case: `fw.ky.gov` 403s *and* its eRegulations
mirror is a full edition stale, so it has no usable route at all today.

## Category 2 — PDF-only regulations (~13 states)

**AK, AR, CO, ID, IL, MT, NM, OH, PA, UT, WA, WV, WY** publish their rules as a
PDF booklet behind a navigation page. Ohio's is current and correct
(*Effective March 1, 2026 to February 28, 2027*) — it is simply a PDF.

This is the structural blocker, and it is already a known limit: `extract-source`
times out (504/546) on large PDFs, which is why eRegulations HTML fallbacks were
registered in the first place. Unlocking these 13 states means making the
extractor read a PDF in slices rather than whole. That is the single highest-value
piece of work left on fishing coverage.

## Category 3 — rules behind JavaScript navigation (4 states)

**CA, CT, SD, WI** serve a navigation page whose rules sit deeper than a plain
fetch reaches. California is the most tractable: it has per-species pages
(`/Fishing/Inland/Black-Bass`) that are real URLs but rendered client-side, so
the fetched HTML carries no limits.

## What is NOT the blocker

Searching harder. Every one of the 24 was probed with at least two candidate
URLs and, where those failed, a web search. The failures are consistent and
structural, not accidental.
