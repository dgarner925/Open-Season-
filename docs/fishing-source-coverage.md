# Fishing sources: where the remaining 24 states are stuck

Surveyed 2026-12-03. 26 states have registered fishing sources (6 launched,
20 awaiting extraction). The other 24 are not stuck for want of searching —
each is blocked by one of three specific things.

**Category 2 was re-measured on 2026-12-04 and the diagnosis below it was
wrong.** The correction is in its own section; the rest of this survey stands.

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

**That last paragraph is false for PDFs.** See "What a PDF URL does not tell
you" below — it is the most expensive thing this survey got wrong.

## Category 1 — bot protection (7 states)

**AZ, KS, KY, ME, MI, NE, VT** answer **403** to an automated fetch.

The extractor would be refused exactly as the survey was. The fix is not to
disguise the request. Either these states get a different public route, or they
wait. Kentucky is the sharpest case: `fw.ky.gov` 403s *and* its eRegulations
mirror is a full edition stale, so it has no usable route at all today.

## Category 2 — PDF-only regulations (~13 states)

**AK, AR, CO, ID, IL, MT, NM, OH, PA, UT, WA, WV, WY** publish their rules as a
PDF booklet behind a navigation page.

This category was written up as *"the single highest-value piece of work left
on fishing coverage"*, on the reasoning that `extract-source` times out
(504/546) on large PDFs and so slicing was the structural unlock. **Measuring
the booklets says that is mostly not what is wrong.**

### What the thirteen actually weigh

Downloaded and measured 2026-12-04. Tokens are text at ~4 chars each plus up
to 1,568 image tokens a page, which is how a PDF is charged.

| State | Pages | Size | Est. tokens | Verdict |
|---|---|---|---|---|
| OH | 20 | 2.2 MB | 43k | fits whole |
| WV | 36 | 3.2 MB | 88k | fits whole |
| PA | 42 | 6.1 MB | 129k | fits whole |
| UT | 72 | 3.8 MB | 152k | fits whole |
| IL | 80 | 7.0 MB | 202k | fits whole |
| ID | 80 | 7.7 MB | 173k | fits whole |
| WA | 140 | 31.7 MB | 409k | **over the API's 100-page limit** |
| AK | regional booklets 40–96 pages | 31–112 MB | 95–225k | **use the per-area PDFs** |

Six of the eight measured fit inside every hard limit as they are. They were
never blocked by size. They were blocked by *having no source row*, and in
three cases by the URL problem below.

### What slicing is genuinely for

Washington needs it and nothing else will do: the Messages API accepts at most
**100 pages** in one request, so no cap rise and no patience reads a 140-page
pamphlet in one call. Sliced into twenty-page spans it re-emits at 0.8–5.0 MB.

Slicing also pays for itself on the ones that fit. Utah's guidebook is 72 pages
and ~152k tokens every read, nightly, while its limits live on 18 of them.

`sources.slice_pages` ships this (migration `20261233000000`): a one-based
inclusive span, `"4-19"` or `"4-19,30-35"`, which `extract-source` re-emits as
a smaller PDF. It **throws** on a page that is not there rather than clamping,
for the same reason `slice_from` throws on a missing marker.

### What slicing cannot fix

Alaska's regional booklets are 31–112 MB because they carry full-page scanned
maps. In the Southeast edition **page 3 alone re-emits at 70.7 MB** and page 15
at 31.8 MB — a *single page* is over the 9 MB in-worker cap, so no page range
helps. A page range is for a document that is too **long**, never one that is
too **heavy**.

ADF&G already publishes the same rules as **per-area PDFs** at 1.3–10.2 MB, and
those are the sources to register. The first is in:
`2026sc_sfregs_susitna_river.pdf`, 18 pages, 10.2 MB whole — just over the cap
— sliced to `2-18` for 7.5 MB, because page 1 is a 2.67 MB drainage map
carrying no limits at all.

### What a PDF URL does not tell you

An undated agency URL is **not** a currency test, whatever the method section
above says about `.gov` pages being current by construction. Measured:

- Ohio's `Ohio Fishing Regulations ENGLISH.pdf` serves the **2020-2021**
  booklet — "Pub Date: 01/20", six editions stale — while
  `OhioFishingRegs_English.pdf` on the same host is the current 2026-27.
- Utah's `fishing_guidebook.pdf` served **2025-2026**.
- Pennsylvania's `summarybook.pdf` served **2025-26**.

Three of the six. A PDF carries no eRegulations "Last Updated" line, so the
only test is reading the edition out of the document itself. Registering any of
those without looking would publish last season's dates at full confidence,
and the grounding check would pass them, because the dates really are on the
page.

`extract-source` now has a **probe mode** for exactly this:

```
POST { "probe": true, "sourceId": "...", "pages": "2-18" }
```

It fetches, slices, and reports what the model would be sent — bytes, hash, and
the head of the text where a booklet states its edition — without calling the
model or writing anything. `pages` is optional and overrides the stored span,
so a range can be weighed before it is committed; `""` asks for the whole
document, which is how you find out whether a slice is needed at all.

### What is left here

Verified-current URLs and source rows for AR, CO, ID, IL, MT, NM, OH, PA, UT,
WA, WV, WY, plus the rest of Alaska's per-area PDFs. Each one wants a probe
before it is trusted — that is the step that catches a stale edition and a
slice still over the cap, and it is free.

## Category 3 — rules behind JavaScript navigation (4 states)

**CA, CT, SD, WI** serve a navigation page whose rules sit deeper than a plain
fetch reaches. California is the most tractable: it has per-species pages
(`/Fishing/Inland/Black-Bass`) that are real URLs but rendered client-side, so
the fetched HTML carries no limits.

Washington's own regulations page turned out to be in this category too — the
pamphlet link is rendered client-side — which is why its current publication
number is still unknown while its 2022-23 edition was easy to measure.

## What is NOT the blocker

Searching harder. Every one of the 24 was probed with at least two candidate
URLs and, where those failed, a web search. The failures are consistent and
structural, not accidental.

And, for category 2, slicing was not the blocker either. Six of eight measured
booklets would have extracted today with nothing more than a source row.
