# Fishing sources: five states left, and all five are bot-blocked

Surveyed 2026-12-03, re-measured and largely unblocked 2026-12-04.
**45 states now have registered fishing sources, 131 sources between them**
(6 launched, the rest awaiting extraction, which is blocked on an empty
Anthropic API account). **Five remain: KS, KY, ME, MI, NE.**

**MOST OF THIS SURVEY'S DIAGNOSES WERE WRONG, AND THEY WERE WRONG THE SAME
WAY.** It recorded twelve states as blocked by four structural causes. Nine of
the twelve are now registered, and in six cases the cause was simply that
**the URL this survey tested no longer exists**:

| State | recorded as | actually |
|---|---|---|
| NM | download permission-gated | one URL form is gated; the direct form is in the site's own menu — found on a 404 page |
| CT | rules behind JavaScript | recorded URL 404s; the live Freshwater Fishing Guide is plain server-rendered HTML |
| SD | rules behind JavaScript | recorded URL redirects to the GFP home page; the handbook PDF is linked in plain HTML on `/pages/regulations` |
| WI | rules behind JavaScript | 32 Widen links in plain HTML, one id per document serving `application/pdf` directly |
| CA | rules behind JavaScript | no document is linked anywhere — but the map app's own `app.js` names one |
| AZ | bot protection (403) | true of `azgfd.com`, irrelevant: the booklet is on AZGFD's S3 bucket, which answers anyone |
| KY, MI, NE | bot protection (403) | recorded URLs **also** 404; the live ones are genuinely 403 |

**The cheap lesson, stated plainly: check that the page still exists before
diagnosing why it will not give you its content.** A survey that records "the
rules are behind JavaScript" for a page that 404s has measured nothing, and
the conclusion outlives the URL that produced it.

The category 2 diagnosis was wrong in a different way — it said thirteen
PDF-only states were blocked by `extract-source` timing out on large PDFs, and
most were blocked by having no source row. All thirteen are now registered and
probed.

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

## Category 1 — bot protection (5 states left; AZ and VT routed around)

**KS, KY, ME, MI, NE** answer **403** to an automated fetch. AZ and VT were in
this list and both got a different public route.

The extractor would be refused exactly as the survey was. **The fix is not to
disguise the request.** Either these states get a different public route, or
they wait.

Checked again 2026-12-04, with the live URLs rather than the dead ones, and
each block names itself:

| State | what answers | live URL found |
|---|---|---|
| KS | 403 to a **real browser**, not just a plain client | `ksoutdoors.gov` (the domain moved from `ksoutdoors.com`) |
| KY | Azure Front Door, *"The request is blocked"* | `fw.ky.gov/Fish/Pages/Species-Sizes-and-Limits.aspx`, `/FishBoatGuide/Pages/default.aspx` |
| ME | CloudFront, *"Request blocked"*, whole domain | **`maine.gov/ifw/docs/25-MDIFW-23-FISHING-LAWBOOK-2026.pdf`** — the 2026 lawbook, confirmed by browser |
| MI | Akamai, *"Access Denied"* | `michigan.gov/dnr/things-to-do/fishing/fishing-regulations` |
| NE | Cloudflare interstitial, *"Please enable cookies"* | `outdoornebraska.gov/guides-maps/fishing-guides-reports/` |

**Kansas is the one worth separating out.** It 403s the in-app browser too — a
real browser engine, real headers, real cookies. That makes it network-level
rather than User-Agent-level, which is a materially better diagnosis than "bot
protection" and rules out the whole family of header-based workarounds as a
matter of fact rather than of policy.

**Maine's URL is found and deliberately not registered.** The 2026 lawbook is
at a known address and the browser reads it; `maine.gov` returns CloudFront's
403 to a plain client across the whole domain. Registering it would mean
relying on the `BROWSER_HEADERS` already in `extract-source` to get past a
block that was just observed, which is the open question flagged for David
rather than one to settle quietly. **It is one line of SQL away the moment that
question is answered**, and the same is true of KY, MI and NE.

**Maine also carries the inverse of the Wisconsin label trap.** On its Laws &
Rules page the link *labelled* "Laws & Rules (PDF)" goes to
`boat-ed.com/assets/pdf/handbook/me_handbook_entire.pdf` — the **boating**
handbook. The fishing lawbook is an **image link with no anchor text at all**.
Wisconsin's labels were offset from their hrefs; Maine's correct link has no
label. Filter link candidates by URL, never by what they are called.

**Vermont got one, without touching the 403.** eRegulations is the publisher
several agencies use themselves — it is where Wyoming's and Washington's
current pamphlets were found — and it does not block automation. Eight Vermont
rule pages were fetched with a plain client and registered. They are current
on the only test that counts: the pages **title themselves** *"Vermont General
Fishing Regulations 2027"* and *"Vermont Index of Lakes & Ponds 2027"*, with
content stamps of 3 and 4 December 2026, and all eight probe with `2027` in
their head text. Vermont's rules run on the calendar year, so a 2027 edition
published in December 2026 is exactly what should be there.

The same sweep **rejected five states that looked plausible**, and the reasons
matter more than the win:

| State | eRegulations says | Why rejected |
|---|---|---|
| AZ | April 8, 2025 | Bag limits page: *"Open Statewide Jan. 1, 2025, through Dec. 31"* — a year stale |
| CA | May 20, 2025 | Freshwater regs turn over 1 March, so this is 2025-26; current is 2026-27 |
| WI | April 2025 | Year runs 1 Apr–31 Mar, so this is 2025-26, expired 31 March 2026 |
| KY | Oct 20, 2026 index | Content mentions 2021 and 2022; size/creel page is February 2023 |
| NE | Oct 20, 2026 on one page | Every other page is June 2025 and the rules are calendar-year |

Wisconsin is the instructive one: its pages **do** mention 2026 — because
*"2025-2026"* contains it. **A year appearing on a page is not the page's
edition.** That is the same mistake as reading a bare-year regex over a PDF's
front matter, which this document already records getting wrong once.

An earlier version of this sweep sent a spoofed browser User-Agent to every
candidate, including the seven that answer 403. That is circumventing bot
protection — the one thing the paragraph above says not to do — and it was
refused before it ran. The sweep that produced these results used a plain
client and did not probe the 403 states at all. Kentucky is the sharpest case: `fw.ky.gov` 403s *and* its eRegulations
mirror is a full edition stale, so it has no usable route at all today.

## Category 2 — PDF-only regulations (13 states, all 13 registered)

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
| WA | 152 | 34.3 MB | 440k | **over the 100-page limit AND the 9 MB cap** |
| AK | regional booklets 40–96 pages | 31–112 MB | 95–225k | **use the per-area PDFs** |

Six of the eight measured fit inside every hard limit as they are. They were
never blocked by size. They were blocked by *having no source row*, and in
three cases by the URL problem below.

### What slicing is genuinely for

Washington needs it and nothing else will do, and it is the only one of the
thirteen that is over **both** hard limits at once: the Messages API accepts at
most **100 pages** in a request, and 34.3 MB will not survive the in-worker
base64. No cap rise and no patience reads it in one call. Packed into five
spans by weight it re-emits at 4.5–6.7 MB each — registered below.

The 140-page, 31.7 MB figure an earlier pass recorded here was the **2022-23**
edition (publication 02514), which is what was reachable while the current
pamphlet's link was still hidden behind client-side rendering.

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

ADF&G already publishes the same rules as **per-area PDFs**, and those are the
sources to register. **All 32 are now in** (migrations `20261234000000`,
`20261237000000`, `20261238000000`), measured and probed against their live
files.

Two things the measurement overturned, both of which had been written down as
settled:

**"No slice helps" was wrong for four Southeast areas.** Juneau/Glacier Bay,
Petersburg/Wrangell, Prince of Wales and Sitka are each over the cap because of
*one* page, and in every case that page is an area map carrying no rule — 661
to 1,014 characters of place names. Sitka is the extreme: page 1 is 15.60 MiB
of a 20.50 MiB file, and the two pages holding the rules come to 1.01 MiB
together. Asking "can the whole document fit" gave the wrong answer; asking
"can the pages that carry rules fit" gave the right one.

**Knik Arm is the opposite case, which is why this is a per-file judgement and
not a rule.** Its page 1 is also a big map — and that map *carries rules*, an
open season and a closure. So it is read on its own at 98.5% of the cap, with
pages 2-6 as a second row, rather than dropped.

Deliberately not registered, with the reason each would have been a mistake:
the `*_complete.pdf` regional books (31–112 MB, unsliceable — one Southeast
page re-emits at 70.7 MB); cover, back, definitions, licensing and tackle; the
`*_id` identification plates; shellfish; guiding regulations; the personal-use
fisheries; and the two documents whose own inclusive-waters line reads *"Salt
waters of…"*. The near-miss worth recording is `2026sw_sfregs_steelhead.pdf`,
which reads like a rules page from its filename and is an identification plate
— its 662 characters are about anal fin rays and tail shape. Four areas whose
keyword counts leaned marine **are** registered, because North Gulf Coast
showed what that test is worth: 14 freshwater markers against 32, and it
regulates fresh water in eleven places, including a freshwater/saltwater
marker boundary with its own salmon season.

**The maintenance hazard, which is the Ohio trap times thirty-two.** Every one
of these URLs carries its edition year in the path. That makes them safe
against silent substitution — and dangerous in the other direction, because
ADF&G keeps old files served. In July 2027 all 32 will still fetch, still
parse, and still be a year stale, with nothing in the response saying so.
These rows need **re-pointing**, not merely re-probing.

### The other size ceiling, the one nothing had measured

**There are two size limits, and every note in this file had only ever
discussed one.**

| | value | what it limits |
|---|---|---|
| `MAX_PDF_BYTES` | 9,000,000 | what the **output** may weigh — the model's limit |
| worker memory | not a constant | what the **input** may weigh — pdf-lib's limit |

Slicing lowers the first and does nothing about the second, because the slicer
has to read the whole document to pick pages out of it. Registering Wisconsin
is what surfaced this: the trout guide's 15 rule pages come to 640 KB, 7% of
the cap, and the probe came back `WORKER_RESOURCE_LIMIT` in 4.4 seconds — not
the 150-second wall clock, and not the cap.

**Then the same probe killed all five Washington spans, which had never been
probed at all.** The migration that registered them looked done. Five rows
existed, each with a measured page range and a reason; none of them had ever
been asked to run. That is the failure mode to watch for in this whole sweep:
a source row is a claim, and a claim that was never executed looks exactly like
a claim that works.

The cause was not the documents. It was this, in `pdfBlockFromBytes`:

```ts
await sha256Hex(bytesToBase64(whole))   // to produce 32 bytes of digest
```

For Washington's 34.3 MB pamphlet that builds a 34.3-million-character binary
string and then a 45.7-million-character base64 one — both UTF-16 in the
engine, so roughly **160 MB of transient string** — on top of the 34.3 MB
buffer and pdf-lib's own parse of the same document. `crypto.subtle.digest`
takes a `BufferSource`, so none of that string was ever necessary. With the
digest taken over the raw bytes, and taken *before* the slice so the two peaks
never coexist:

| source | whole | before | after |
|---|---|---|---|
| WA 3-20 | 34.3 MB | `WORKER_RESOURCE_LIMIT` | 6,735,729 B, 1.2 s |
| WA 21-77 | 34.3 MB | `WORKER_RESOURCE_LIMIT` | 4,453,611 B, 0.8 s |
| WA 78-92 | 34.3 MB | `WORKER_RESOURCE_LIMIT` | 6,629,937 B, 1.0 s |
| WA 93-106 | 34.3 MB | `WORKER_RESOURCE_LIMIT` | 6,669,651 B, 1.7 s |
| WA 107-135 | 34.3 MB | `WORKER_RESOURCE_LIMIT` | 4,866,846 B, 1.1 s |
| WI trout 2-10,27-32 | 53.6 MB | `WORKER_RESOURCE_LIMIT` | 630,936 B, 0.6 s |

The base64 was also most of the **time**: Alaska's sliced spans were taking
9–20 seconds each and now take one or two. At 150 seconds a run that is the
difference between two sources a night and twenty.

**Two things worth keeping about the failure mode.** It is fast — 2.5 to 3.5
seconds, before any work — so it does not look like a timeout. And
`WORKER_RESOURCE_LIMIT` kills the isolate rather than returning an error,
which means the per-source `try/catch` isolation in `processFishingSource`
does **not** contain it: one oversized document takes the whole batch down
with it. There is no ceiling constant to guard against this yet because the
real one is now above 53.6 MB and unmeasured; the practical defence is the one
this episode argues for anyway — **probe every sliced source after registering
it, and do not trust a row that has never run.**

The hash change is over bytes rather than base64, so the stored hash of all
nineteen sliced sources moves once. That is one extra read each. Both paths
were then checked for determinism across two reads: stable, while the output
length still moves (Colorado re-emitted 5,810,124 then 5,810,130 bytes), which
is exactly what hashing the input instead of the output is for.

### What a PDF URL does not tell you

An undated agency URL is **not** a currency test, whatever the method section
above says about `.gov` pages being current by construction. Ohio has **two**
undated URLs on the same host:

| URL | Edition |
|---|---|
| `Ohio Fishing Regulations ENGLISH.pdf` | **2020-2021**, "Pub Date: 01/20" |
| `OhioFishingRegs_English.pdf` | 2026-27, "Pub Date: 02/26" |

Six editions apart, indistinguishable from the outside, and the stale one is
what a search engine offers first. A PDF carries no eRegulations "Last Updated"
line, so reading the cover is the only test. Registering the wrong one would
publish 2020's dates at full confidence, and the grounding check could not
catch it, because 2020's dates really are on 2020's page.

**A correction.** A first pass here pulled editions with a bare-year regex over
the front matter and reported Utah and Pennsylvania as stale too. They are not.
That regex was matching phone numbers and street addresses — it read
Pennsylvania as "2000". Both undated URLs serve the current 2026 book, and
undated is the *right* choice for them: Utah keeps dated archives
(`2025_fishing_guidebook.pdf`) beside a rolling `fishing_guidebook.pdf`, so the
undated one follows the season. Ohio's trap was not that the URL was undated;
it was that the old one was abandoned rather than updated. One of eight was
stale, not three of six — and the only reason that got corrected is that the
edition was read from the document's own words the second time.

`extract-source` now has a **probe mode** for exactly this:

```
POST { "probe": true, "sourceId": "...", "pages": "2-18" }
```

It fetches, slices, and reports what the model would be sent — bytes and hash
— without calling the model or writing anything.

**It does not report the edition.** A PDF goes to the model as a document
block, not as text, so a PDF probe returns `text_chars: null` and no `head`:
the `head` field only carries text for an HTML source. Every edition in the
table below was read by opening the downloaded file locally. The probe proves
the slice fetches, cuts and fits; it cannot prove the booklet is current. `pages` is optional and overrides the stored span,
so a range can be weighed before it is committed; `""` asks for the whole
document, which is how you find out whether a slice is needed at all.

### Registered, probed, and waiting on the API account

Nine PDF sources across eight states went in on 2026-12-04 (migrations
`20261234000000` and `20261235000000`). Every edition was read from the
document's own words, and every one was probed against its live file — bytes
are what the request will actually carry:

| State | Pages | Slice | PDF sent | Edition, as the document states it |
|---|---|---|---|---|
| OH | 20 | — | 2.15 MB | Effective March 1, 2026 to February 28, 2027 |
| WV | 36 | — | 3.22 MB | West Virginia Fishing Regulations Summary 2026 |
| UT | 72 | — | 3.82 MB | 2026 Utah Fishing Guidebook |
| PA | 42 | — | 6.10 MB | Fishing Summary 2026 Pennsylvania |
| IL | 80 | — | 6.99 MB | Effective: April 1, 2026 through March 31, 2027 |
| ID | 80 | — | 7.72 MB | 2nd Edition 2026, Idaho Fishing 2025–2027 |
| WY | 36 | — | 7.98 MB | Chapter 46 for 2026, effective January 1, 2026 |
| MT | 96 | `4-40` | 7.43 MB | 2026 Fishing Montana |
| MT | " | `41-83` | 2.84 MB | " |
| AK | 18 | `2-18` | 7.53 MB | Effective until the 2027 summary is issued |
| WA | 152 | `3-20` | 6.74 MB | Effective July 1, 2026 – June 30, 2027 |
| WA | " | `21-77` | 4.45 MB | " |
| WA | " | `78-92` | 6.63 MB | " |
| WA | " | `93-106` | 6.67 MB | " |
| WA | " | `107-135` | 4.87 MB | " |
| AK | per-area × 32 | 6 sliced | 0.09–8.86 MB | 2026 editions, year in each path |

Montana and Washington are the two that needed the slicing: 15.8 MB and
34.3 MB whole.
Its two rows carry a `#pages-...` fragment because `sources.url` is UNIQUE —
a fragment is never sent to a server, the same device the North Carolina HTML
halves use.

Two to watch: **WY and ID are closer to the cap than those figures suggest**,
because of a unit error worth stating outright. `MAX_PDF_BYTES` is
`9_000_000` — nine million bytes, decimal — which is 8.58 MiB, while every
size in this document and in the migrations was computed in MiB (bytes over
1,048,576). So WY's "7.98 MB" is 8.37 million bytes, **93% of the cap**, and
ID's "7.72 MB" is 8.09 million, 90%. Both still fit; neither has the room the
MiB figures implied, and a bigger next edition will need `slice_pages`.
Alaska's Knik Arm is where this actually bit: measured at 8.83 MiB it looked
to have 0.17 MB of headroom, and it is 9.26 million bytes, over the cap. And Utah's
`fishing_guidebook_2027.pdf` is already published, so the undated URL should
become the 2027 book on January 1 — worth a probe then.

Read whole rather than sliced to the pages that look like limits, even where
that is cheaper, because a slice that misses a rule produces silence, and
silence here is indistinguishable from "this state has no such rule".

**Washington's pages 136-152 are the one deliberate omission, and it is a
judgement, not a measurement.** On the Water is freshwater; that span counts 29
freshwater markers against 305 marine — shellfish and seaweed rules, boater
notices, whale-protection back matter — and `FISHING_SYSTEM` tells the model to
return empty for a saltwater page, so reading it buys a correct empty answer
for roughly 40k tokens a night. Pages 107-135 are read despite being *also*
mostly marine (137 against 355), because 137 is not noise. Where the evidence
was mixed the span stayed in; it was pruned only where the evidence was
one-sided. If a Washington freshwater rule ever turns up missing, that span is
the first place to look.

### What it costs to keep 131 sources read

131 fishing sources are registered across 45 states. (Both figures are a
query, not a tally. Every earlier count in this file was arithmetic carried
forward from the previous section and had drifted eight sources low -- the
kind of number that is easier to add up than to ask for, and wrong either
way.) Two separate numbers get
confused here, and an earlier draft of this section confused them:

**The backlog is about a day, not two months.** `refresh-fishing-catchup` runs
**every 20 minutes**, and each run reads the stalest sources until the
150-second wall clock is close — roughly two. That is ~144 reads a day, so one
full pass over 131 sources takes a little over a day once the Anthropic
account has credit. The "two sources a night" figure is the *nightly* cron's
rate; quoting it for the whole pipeline understated throughput by a factor of
about seventy.

**The recurring bill was the real problem, and it is fixed.**
`processFishingSource` never wrote a `source_fetch_log` row and never checked
for one, so every fishing source paid a full model call on every visit whether
or not a character had moved — at ~144 visits a day, forever. It now records
the hash and skips an identical page without calling the model, the way
`processSource` has since the leftover-tags work.

Keyed on `(purpose, url)`, which is sound here and worth saying why, because it
looks like it should not be: `sources.url` is UNIQUE, and the thirteen
documents that several sources read are told apart by a `#pages-…` fragment
that is part of the stored string. Measured on the live table: 457 sources, 457
distinct urls, 23 carrying a fragment. One row per source, no collisions.

**A correction.** An earlier note here and a task filed about it claimed the
skip was broken for shared documents because `source_fetch_log.source_id` was
never written. That was wrong — url was already a per-source key. `source_id`
is now written and backfilled anyway, for attribution and for the index that
was indexing nothing, but it is deliberately *not* the lookup key: no
pre-existing row carries one, so keying on it would find nothing and re-read
every page once for no reason.

Verified against the live log rather than reasoned about: probing four hunting
sources returns `would_skip: true` for the two whose pages are byte-identical
to their last read and `false` for the two that have genuinely changed since.
Probe mode now reports `last_hash`, `last_read_at` and `would_skip`, which runs
the same lookup the skip runs — the part most likely to be wrong is the query,
and this exercises it for nothing while the API account is empty.

The backfill also answered a question it raised: 103 of 240 rows linked and 137
did not. All 101 `seasons` rows linked; all 137 orphans are `leftover_tags`,
a job that fetches state tag-sale pages which are not `sources` rows at all.
Expected, not a defect.

A prerequisite for the skip was in place first. `content_hash` for a **sliced**
PDF used to change on every read, because pdf-lib does not re-emit the same
pages to the same bytes twice: stamping metadata moved even the output length,
and with that off the bytes still move. A hash that changes when nothing
changed fails in the expensive direction — every sliced source re-read forever,
with nothing to show why. Sliced PDFs are now hashed over the fetched document
plus the span, deterministic by construction and verified stable across repeat
probes. Unsliced PDFs were always stable and are untouched.

### Colorado and Arkansas, and the one that is left

Both were filed above as "links rendered client-side". One was; the other was
not, and neither was blocked by what this survey said.

**Colorado** has no durable PDF address to store. CPW publishes through a
Widen share page whose only PDF URL is minted fresh in the page's HTML on
every load, signed, and expiring inside a day. So `extract-source` grew
`sources.pdf_link_pattern` — a regex applied to the fetched page, whose match
is followed, once, to the PDF. One hop, no recursion; the resolved URL must be
http(s) and the response must begin `%PDF-`, because the failure to fear is a
200 serving an HTML error page. It is a link, not a lock: the share page is
public and server-rendered, and this is not a route past a bot challenge.

The route that looked easier and was wrong is worth more than the fix.
eRegulations serves `/colorado/fishing` with exactly the four pages wanted —
season dates, statewide bag and possession limits, special regulations by
water, fees — under an index reading *"Last Updated: October 27, 2026"*. **All
four content pages are dated January 2023.** Nearly four years stale behind a
date that looks current: the platform-refresh trap this document already
warned about, now measured on one site in one sitting. The brochure itself is
current — *"2026 Colorado Fishing Season: March 1, 2026–March 31, 2027"*.

**Arkansas** was in the wrong category twice over. `agfc.com` sits behind a
Cloudflare JS challenge, which is why a plain fetch of its regulations page
returned 6,516 characters of navigation and no limits — that makes it a
**category 1** state, not category 3. And it does not matter, because that
page carries no rules even in a real browser (2,415 characters, no occurrence
of "daily limit"). The guidebook holds the rules, AGFC publishes it on Google
Drive, and Drive serves it to an unauthenticated client. Its page carries five
Drive links — hunting, waterfowl, fishing, boating, a tax form — so the stored
pattern is anchored to the fishing label rather than taking the first match.

Arkansas is also the clearest near-miss of the whole exercise. Choosing "the
pages with limits" by searching for *daily limit* yields 43 pages and **misses
page 46**, which reads `D A I LY L I M I T S : 3 C AT F I S H | 5 T R O U T |
2 5 B R E A M` — letter-spaced display type, sitting in the middle of the
boating-laws section where nobody would look for a creel limit. Dropping it
would have produced silence indistinguishable from "Arkansas has no such
rule". The spans therefore cover every page but the cover and one advert, and
the lesson generalises: **do not choose a slice by grepping a booklet for the
words you expect its rules to use.**

#### Measure a span with the probe, not locally

Planning a span with pymupdf locally gets the wrong answer, **and not
reliably in one direction**, which is the part this file previously got wrong.

| span | local | emitted | |
|---|---|---|---|
| CO 2-23 | 4,007,731 | 5,810,124 | **45% larger** |
| AR (both) | — | — | within 2% |
| CA 14-46 | 4,580,435 | 2,138,814 | **53% smaller** |

pdf-lib does not garbage-collect or recompress the way `garbage=4` does, which
is why Colorado came out bigger. California came out smaller for the opposite
reason: a per-page sum duplicates every shared font and image, and pdf-lib
writes them once, so the more a document shares across pages the more the
local sum overstates.

So there is **no correction factor**, and this file used to imply one by
quoting 45%. California was packed into four spans on the strength of that
number and consolidated to two after three probes — which halved the cost of a
pass, because each span re-fetches the whole 17.9 MB document. Probe the span
you intend to register; nothing else counts.

Worth knowing what the headroom is for: all 98 California rule pages fit a
single span at 8,896,971 bytes, **98.9% of the cap**. That was measured and
rejected. CDFW updates the booklet in place — the current one is stamped
"UPDATED JULY 10, 2026" — so one added table breaks a span with 1.1% to
spare.

### New Mexico, which was not blocked at all

New Mexico was recorded here as a category of its own: *a download that
refuses an unauthenticated client*. Its WordPress Download Manager answers
*"You don't have permission to download this file"*, and that was written down
as a property of the site. **It is a property of one URL form.** The same
booklet is served two ways:

| form | result |
|---|---|
| `/download/new-mexico-fishing-rules-and-info/?wpdmdl=54215` | the gated one, used by every in-page link |
| `/download/2026-2027-new-mexico-fishing-rules-and-info/?ind=54198&filename=…&wpdmdl=54201` | 200, `application/pdf`, to a plain client |

The second is in the department's **site-wide navigation**, and it was found on
a **404 page** — the fishing URL this survey had recorded no longer exists, and
the menu that 404 page still rendered was the thing carrying the answer. A page
that 404s still renders the navigation, and the navigation is the part that is
maintained.

52 pages, 2,246,376 bytes (25% of cap), 114,495 characters, 52 limit phrases,
read whole (migration `20261243000000`). Cover reads *"2026-2027 … RULES & INFO
FISHING"* and *"v.08.04.26"*; served filename
`2026-2027_FISH_RIB_Online_080426.pdf`. **Re-point it in April**: `ind` and
`wpdmdl` are database row ids, so next season's booklet gets new ones and this
URL will keep serving 2026-27 until it 404s.

### It arrived truncated, and everything said it was fine

New Mexico's booklet came down twice. The first time:

- HTTP **200**
- `content-type: application/pdf`
- first five bytes **`%PDF-`**
- **262,214** of 2,246,376 bytes, ending mid-metadata with no `%%EOF`

pymupdf opens that file and reports **zero pages**. It passed every check
`fetchDocumentBlock` made. It would have gone to the model as an empty
document, been logged `ok`, had its hash stored, and then been **skipped as
unchanged** for as long as the server kept truncating — the newly added skip
turning a transient fault into a permanent one. This is the house defect
exactly: a default that reads as data.

`readDocumentBytes` now makes three checks on every fetched document, in both
the plain and the `pdf_link_pattern` branch (the plain branch had none at all):
the body is not shorter than a declared `content-length`; the body begins
`%PDF-`; and there is a `%%EOF` trailer in the last 4 KB. Two truncation
checks rather than one, because `content-length` is absent under chunked
encoding and the trailer is the only signal left.

**The trailer rule was validated against known-good documents before it was
allowed to condemn anything** — all 44 PDFs downloaded for this project carry
`%%EOF` within the last 4 KB, and the only file the rule rejects is the
truncated one.

### All 54 PDF sources, probed at once

Then the whole set was run, because the lesson of the Washington spans is that
**a source row is a claim, and a claim that was never executed looks exactly
like one that works**:

**54 of 54 ok. No failures, no empty 200s.** Alaska's 33 included, which also
means the ADF&G throttling that produced seven empty bodies earlier did not
fire once the base64 was gone and each read took one second instead of twenty.
Largest: AK Knik page 1 at 98.5% of cap, WY 88.7%, ID 85.8%. Smallest:
AK Juneau `2,4` at 0.7%.

This is the first time every PDF-backed source in the project has been shown
to actually run.

## Category 3 — rules behind JavaScript navigation (0 states left)

**This category is empty, and it was never really a category.** CA, CT, SD
and WI were all in it. Three had recorded URLs that no longer exist, and
the fourth — California — genuinely links no document anywhere on
wildlife.ca.gov; its booklet address lives in one line of the map app's
`app.js`, which a plain client fetches without trouble. **Not one of the
four needed JavaScript executed to extract from.**

What a browser *was* needed for is reading the pages to find out — which
is ordinary reading, not circumvention — and it turned four separate
mysteries into an afternoon. The plain-client sweep could not do it,
because a plain client cannot tell "this page renders its rules in
JavaScript" apart from "this page is a 404 that renders a menu".

**Wisconsin was in this category and should not have been.** Its rules page
does render client-side — and it serves **32 Widen document links in plain
HTML**, because a link is a link and not a widget. That is the Colorado shape,
and better: each document appears under *two* share ids, one an HTML viewer
whose PDF address is signed and expires within a day, the other answering
`Content-Type: application/pdf` directly. The direct id needs no
`pdf_link_pattern` and cannot expire. **Look for the second id before reaching
for the resolver.**

Two rows, both probed (migration `20261242000000`):

| document | pages | bytes | read as |
|---|---|---|---|
| Hook and Line 2026-27 | 96 | 5,468,319 | whole, 61% of cap |
| Trout 2026-27 | 36 | 53,648,702 | `slice_pages` `2-10,27-32` → 630,936 B |

The trout guide is 596% of the cap whole, and **99% of that weight is maps**.
Pages 11-26 are county maps of 1.0–4.6 MB each which state on their face that
*"Maps cannot be used to determine the exact regulation boundaries"* — not
rules, by the document's own admission. The 2-10 / 27-32 split is the
document's own: page 10 ends *"Regulations are continued on page 25"*, and
printed page 25 is PDF page 27. Third time that question has paid: **ask which
pages carry rules, not how to fit the document.**

Two traps on that page. The anchor text is **offset from its href** —
`fishingregselectronic2627` sits beside both "Hook and Line" and "Trout" — so
reading the labels would have mislabelled both sources; the slugs are the only
reliable names, and they carry the edition (`2627`, `2526`, `_es`, `_hmw`).
And the two share ids are **not the same bytes**: the viewer's signed preview
is a downsampled 2,567,687-byte rendition of the 5,468,317-byte original, and
a rendition may have no text layer.

`SpearNetElectronic2627` and `SetlineBankPoleElectronic2627` both fit the cap
easily and are deliberately left out as separate gear fisheries, as are the
commercial guide, the sturgeon spearing rules, and the Spanish and Hmong
translations.

Washington's own regulations page is in this category too — the pamphlet link
is rendered client-side, which is why its 2022-23 edition was easy to find and
its current one was not. It is **resolved** rather than unblocked: eRegulations
is WDFW's own publisher and serves the same pamphlet at a plain URL, so the
JavaScript was routed around rather than driven. Guessing publication numbers
was the wrong approach and worth recording as such — `/publications/02700/`
is a real 8-page WDFW PDF, and it is a research paper on 6PPD-Q in fish
tissue.

## What is NOT the blocker

Searching harder. Every one of the 24 was probed with at least two candidate
URLs and, where those failed, a web search. The failures are consistent and
structural, not accidental.

And, for category 2, slicing was not the blocker either. Six of eight measured
booklets would have extracted today with nothing more than a source row.
