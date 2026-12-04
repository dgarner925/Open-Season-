// extract-source — automated refresh.
//
// Fetches an official source, asks Claude to extract structured seasons,
// application windows (draw deadlines), and regulation summaries, diffs each
// against the current rows, and enqueues proposed changes into review_queue.
// NOTHING is published — an admin approves each item in-app, which calls
// apply_review_item() (handles all three tables).
//
// Deploy:  supabase functions deploy extract-source
// Secrets: ANTHROPIC_API_KEY (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are injected)
// Invoke:
//   POST {}                    -> process the single stalest source (cron round-robin)
//   POST { "max": 20 }         -> process the 20 stalest sources this run
//   POST { "sourceId": "..." } -> process exactly that source
//   POST { "gaps": true }      -> process the sources coverage-watch blames for
//                                 actual holes, worst first (see coverage-watch)
//   POST { "probe": true, "sourceId": "..." }
//                              -> fetch and slice that source, report what the
//                                 model WOULD be sent, call no model, write
//                                 nothing. Use it on any new PDF source: it
//                                 costs nothing and it is what catches a page
//                                 range that no longer matches a repaginated
//                                 booklet, and a slice still over the cap.
//
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
// Page-range slicing only: load a PDF, copy a span of pages into a new one.
// No rendering, no text extraction, no fonts -- see slicePdfPages.
import { PDFDocument } from 'https://esm.sh/pdf-lib@1.17.1?target=deno';
import {
  accuracyReport,
  dropSummarySpans,
  LOW_CONFIDENCE,
  normalizeExtractedDate,
  normalizeLabel,
  groundSeason,
  scoreSeasonConfidence,
  seasonGroundingName,
  summaryNumbersMissing,
  validateSeason,
  groundFishingRule,
  groundSizeRule,
  groundWindow,
  type FishingNumber,
  ROW_NAME_THRESHOLD,
  scoreFishingRuleConfidence,
  validateFishingRule,
  scoreWindowConfidence,
  textBlocks,
  validateWindow,
} from '../_shared/extraction.ts';
import { staleProposal } from '../_shared/licence_year.ts';
import {
  orderDrawSources,
  orderGapSources,
  sourcePurposeFor,
  worstPriorityBySource,
} from '../_shared/gap_order.ts';
import { isOurFailure } from '../_shared/failure_kind.ts';
import { timeForAnother } from '../_shared/time_budget.ts';
import {
  extractionSchema,
  speciesCatalog,
  SYSTEM,
} from '../_shared/extract_prompt.ts';
import {
  FISHING_SYSTEM,
  fishingSchema,
  fishingSpeciesCatalog,
} from '../_shared/fishing_prompt.ts';
import { normaliseForHash, sha256Hex } from '../_shared/leftover.ts';

const ANTHROPIC_API_KEY = Deno.env.get('ANTHROPIC_API_KEY')!;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Sonnet 5: structured extraction from a document doesn't need Opus-tier
// reasoning, and Sonnet is roughly 5x cheaper per call — meaningful for an
// hourly cron over 13+ sources. Every extraction is still human-reviewed
// before publishing (review_queue), so this doesn't change the safety net.
const MODEL = Deno.env.get('EXTRACT_MODEL') ?? 'claude-sonnet-5-5';

const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

// This function spends money (each run calls Claude), and Supabase's gateway only
// checks that the caller presents *some* valid key — the app's anon/publishable
// key ships inside every build and is public, so without this guard anyone could
// trigger extraction and drain the Anthropic balance. Only privileged callers
// (i.e. our pg_cron job) may invoke it.
//
// This project is on Supabase's NEW API key system: legacy JWT keys are disabled
// (the gateway rejects them with UNAUTHORIZED_LEGACY_JWT), so the cron uses an
// `sb_secret_...` key. We accept, in order:
//   1. an exact match on the injected SUPABASE_SERVICE_ROLE_KEY,
//   2. an `sb_secret_...` key that appears in the injected SUPABASE_SECRET_KEYS
//      (substring match keeps this agnostic to that var's encoding), or
//   3. a legacy JWT whose role claim is service_role (for projects still on it).
const SECRET_KEYS_RAW = Deno.env.get('SUPABASE_SECRET_KEYS') ?? '';

function isServiceRole(token: string): boolean {
  if (!token) return false;
  if (SERVICE_ROLE && token === SERVICE_ROLE) return true;
  if (token.startsWith('sb_secret_') && SECRET_KEYS_RAW.includes(token)) return true;
  try {
    const part = token.split('.')[1];
    if (!part) return false;
    const payload = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    return payload?.role === 'service_role';
  } catch {
    return false;
  }
}


// ~9 MB cap — beyond this the in-worker base64 + model upload risks the edge
// function's memory/CPU limits. Oversized PDFs are skipped (isolated per-source).
const MAX_PDF_BYTES = 9_000_000;

// Chunked base64 — spreading 32 KB slices into fromCharCode instead of looping
// byte-by-byte keeps CPU well under the edge worker's limit on large PDFs.
function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

// A SHA-256 over raw bytes, with no base64 detour.
//
// This exists because the detour cost Washington five sources. Hashing a
// sliced document went through bytesToBase64(whole), which for the 34.3 MB
// pamphlet builds a 34.3-million-character binary string and then a
// 45.7-million-character base64 one -- both UTF-16 in the engine, so about
// 160 MB of transient string to produce 32 bytes of digest, on top of the
// 34.3 MB buffer and pdf-lib's parse of the same document. The worker died
// with WORKER_RESOURCE_LIMIT in under three seconds, and because nothing had
// ever probed those five rows the migration that registered them looked done.
// crypto.subtle.digest takes a BufferSource.
async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Several agency sites block non-browser requests: michigan.gov 403s a bare UA,
// and Georgia's eRegulations (415) / Kansas's ksoutdoors.gov (403) fingerprint
// on the full header set. Send a realistic desktop-Chrome navigation. (No
// accept-encoding — let Deno negotiate one it can transparently decompress.)
const BROWSER_HEADERS: Record<string, string> = {
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/pdf,image/avif,image/webp,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9',
  'sec-fetch-dest': 'document',
  'sec-fetch-mode': 'navigate',
  'sec-fetch-site': 'none',
  'sec-fetch-user': '?1',
  'upgrade-insecure-requests': '1',
};

/**
 * `blocks` is the page cut into rows, used only for grounding -- what reaches
 * the model is unchanged, so this costs nothing and alters no extraction.
 * Null for a PDF, which has no markup to cut.
 */
/**
 * Cut a page down to the part one source is responsible for.
 *
 * North Carolina's warm-water page is a single 106-row table -- every other
 * page that succeeded read at most 119 rows across its whole document, and
 * Mississippi took 138s of a 150s budget doing it. NC killed the worker three
 * times, before the model's response was even parsed.
 *
 * There is no second URL to point at and no heading to cut on: the page has
 * exactly two headings and one table. So a source may carry markers naming
 * where its share of the page starts and ends.
 *
 * THROWS when a marker is absent. A marker that silently fails to match would
 * hand the model the WHOLE page while the source row claims it read a part --
 * two sources would then propose the same rows twice and nothing would say so.
 * That is the defect class this codebase keeps paying for; not here.
 */
function sliceHtml(
  html: string,
  slice: { from?: string | null; to?: string | null } | undefined,
  url: string,
): string {
  const from = slice?.from?.trim() || null;
  const to = slice?.to?.trim() || null;
  if (!from && !to) return html;

  let start = 0;
  if (from) {
    start = html.indexOf(from);
    if (start < 0) {
      throw new Error(
        `slice_from ${JSON.stringify(from)} is not on ${url}: the page changed, ` +
        `and reading it whole would duplicate the other half's rows`,
      );
    }
  }
  let end = html.length;
  if (to) {
    const at = html.indexOf(to, start + (from ? from.length : 0));
    if (at < 0) {
      throw new Error(
        `slice_to ${JSON.stringify(to)} is not on ${url} after slice_from: the page changed`,
      );
    }
    end = at;
  }
  if (end <= start) {
    throw new Error(`slice_to precedes slice_from on ${url}`);
  }
  return html.slice(start, end);
}

/**
 * Cut a PDF down to the pages one source is responsible for.
 *
 * WHY, FROM MEASUREMENT RATHER THAN FROM THE SYMPTOM
 *
 * docs/fishing-source-coverage.md blamed 13 PDF-only states on this function
 * timing out on large PDFs. Measuring all thirteen booklets says something
 * more specific:
 *
 *   OH  20 pages  2.2 MB   43k tokens    fits whole
 *   WV  36 pages  3.2 MB   88k tokens    fits whole
 *   PA  42 pages  6.1 MB  129k tokens    fits whole
 *   UT  72 pages  3.8 MB  152k tokens    fits whole
 *   IL  80 pages  7.0 MB  202k tokens    fits whole
 *   ID  80 pages  7.7 MB  173k tokens    fits whole
 *   WA 140 pages 31.7 MB  409k tokens    OVER the API's 100-page limit
 *   AK  (regional booklets, 31-112 MB -- use the per-area PDFs instead)
 *
 * Six of them never needed slicing at all. Washington does: the Messages API
 * takes at most 100 pages in a request, so no cap rise and no patience makes
 * a 140-page pamphlet readable in one call. Sliced into twenty-page spans it
 * re-emits at 0.8 to 5.0 MB each, comfortably inside every limit.
 *
 * Slicing also buys what it was originally wanted for. Each page costs
 * 1,500-3,000 text tokens PLUS up to 1,568 image tokens, so Utah's 72-page
 * guidebook is ~152k tokens a read, nightly, when its limits live on 18 of
 * those pages. A page range is the difference between reading the book and
 * reading the chapter.
 *
 * WHAT SLICING CANNOT FIX, recorded so nobody tries it: Alaska's regional
 * booklets are 31-112 MB because they carry full-page scanned maps. In the
 * Southeast edition page 3 alone re-emits at 70.7 MB and page 15 at 31.8 MB,
 * so NO page range gets it under the cap -- a single page is over it. ADF&G
 * already publishes the same rules as per-area PDFs (1.3-10.2 MB), and those
 * are the sources to register. A page range is for a document that is too
 * LONG, never for one that is too HEAVY.
 *
 * THROWS on a page that is not there, exactly as sliceHtml throws on a marker
 * that is not there, and for the same reason: a range that silently clamped
 * would hand the model a different span than the source row claims, and two
 * sources would then read the same pages while the gap between them stayed
 * open with nothing saying so.
 */
async function slicePdfPages(
  bytes: Uint8Array,
  spec: string,
  url: string,
): Promise<Uint8Array> {
  // "4-19", "4-19,30-35", "7" -- one-based and inclusive, because that is how
  // a page is numbered in the document a person is looking at.
  const wanted: number[] = [];
  for (const part of spec.split(',')) {
    const piece = part.trim();
    if (!piece) continue;
    const range = piece.match(/^(\d+)\s*-\s*(\d+)$/);
    const single = piece.match(/^(\d+)$/);
    if (range) {
      const lo = Number(range[1]);
      const hi = Number(range[2]);
      if (lo < 1 || hi < lo) {
        throw new Error(`slice_pages ${JSON.stringify(spec)} has a backwards or zero range "${piece}"`);
      }
      for (let p = lo; p <= hi; p++) wanted.push(p);
    } else if (single) {
      const p = Number(single[1]);
      if (p < 1) throw new Error(`slice_pages ${JSON.stringify(spec)} asks for page ${p}`);
      wanted.push(p);
    } else {
      throw new Error(
        `slice_pages ${JSON.stringify(spec)} is not a page range: expected "4-19" or "4-19,30-35"`,
      );
    }
  }
  if (wanted.length === 0) {
    throw new Error(`slice_pages ${JSON.stringify(spec)} names no pages`);
  }

  const src = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const total = src.getPageCount();
  const missing = wanted.filter((p) => p > total);
  if (missing.length > 0) {
    throw new Error(
      `slice_pages ${JSON.stringify(spec)} asks for page ${missing[0]} of ${url}, which has ${total}: ` +
      `the booklet was repaginated, and reading the wrong pages is worse than reading none`,
    );
  }
  // Duplicates would pay twice for the same page and could make a limit look
  // like two separate rules.
  const unique = [...new Set(wanted)];
  if (unique.length > 100) {
    throw new Error(
      `slice_pages ${JSON.stringify(spec)} names ${unique.length} pages; the API takes at most 100 in a request`,
    );
  }

  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, unique.map((p) => p - 1));
  for (const page of copied) out.addPage(page);
  // updateMetadata: false stops pdf-lib stamping CreationDate and ModDate
  // with the current time, which made even the output LENGTH move between
  // calls on the same input (Knik Arm pages 2-6: 375,222 bytes, then
  // 375,225).
  //
  // It is not sufficient, and that is the part worth knowing. With it the
  // length is stable, and the bytes still are not: page 1 of the same file
  // re-emits at 8,861,589 and 8,861,592 on consecutive calls. Something
  // else in this emitter varies. So THIS FUNCTION IS NOT A PURE FUNCTION OF
  // ITS INPUT, and nothing downstream may assume it is -- which is why
  // fetchDocumentBlock hashes the fetched document and the span rather than
  // the bytes this returns. Do not "simplify" that back to hashing the
  // slice; it reads as the obvious choice and it is the broken one.
  return await out.save({ updateMetadata: false });
}

// The PDF path, reached either from a .pdf URL directly or from a page that
// links to one (see resolvePdfLink). Takes bytes rather than a Response so
// that both callers share every guard -- the cap, the slice, and the hash --
// instead of one of them growing a second, subtly different copy.
async function pdfBlockFromBytes(
  whole: Uint8Array,
  pages: string | null,
  url: string,
): Promise<{ doc: any; hash: string | null; blocks: string[] | null }> {
  // Sliced BEFORE the cap is checked, because the slice is what gets sent
  // and a long booklet whose span fits is a readable source. The cap still
  // applies to the slice: an image-heavy page is over it on its own, and no
  // range fixes that (see slicePdfPages).
  // Hashed BEFORE the slice, so the digest and pdf-lib's parse of the same
  // document are never in flight together.
  const wholeHash = pages ? await sha256Bytes(whole) : null;
  const buf = pages ? await slicePdfPages(whole, pages, url) : whole;
  if (buf.length > MAX_PDF_BYTES) {
    throw new Error(
      `PDF too large to extract in-worker (${(buf.length / 1e6).toFixed(1)} MB` +
      `${pages ? ` for pages ${pages}` : ''} of ${(whole.length / 1e6).toFixed(1)} MB)` +
      (pages
        ? '; the pages themselves are too heavy, so a narrower range will not help -- '
          + 'look for a per-area PDF instead'
        : '; set sources.slice_pages to read it in spans, or find a per-area PDF'),
    );
  }
  const b64 = bytesToBase64(buf);
  // A PDF is hashed over its raw bytes: there is no normalised text to
  // compare, and a regenerated-but-identical PDF is rare enough not to
  // chase.
  //
  // A SLICE IS HASHED OVER ITS INPUT, NOT ITS OUTPUT, and that distinction
  // was earned. Hashing the re-emitted slice looks obviously right -- it is
  // what the model is sent -- but pdf-lib does not re-emit the same pages to
  // the same bytes twice. With its default metadata stamping the length
  // itself moved (Knik Arm pages 2-6: 375,222 bytes, then 375,225); with
  // updateMetadata false the length is stable and the HASH STILL CHANGES on
  // every call, so some same-width field in the emitter is still varying.
  // Measured, not assumed: an unsliced source hashes identically across
  // repeated probes, a sliced one never does.
  //
  // A hash that changes when nothing changed is worse than no hash. It
  // cannot answer the only question it is asked -- "is this document the
  // same as last night?" -- and it fails in the expensive direction, so
  // every sliced source would be re-read forever and the skip that
  // processFishingSource still needs would silently never fire for exactly
  // the sources that cost the most. Hashing the fetched document plus the
  // span is deterministic by construction, answers that question correctly,
  // and still tells two spans of one booklet apart.
  //
  // The inner digest is over the document's BYTES, not over a base64 of them,
  // which changes the stored hash of all nineteen sliced sources once. That is
  // one extra read each, and the alternative was Washington staying dead. The
  // unsliced path still hashes the base64 because that string has to exist
  // anyway -- it is what the model is sent -- so there is nothing to save.
  const hash = wholeHash
    ? await sha256Hex(`${wholeHash}|pages=${pages}`)
    : await sha256Hex(b64);
return {
  doc: { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64 } },
  hash,
  blocks: null,
};
}


// Follow one hop from an HTML page to the PDF it links to.
//
// Built for Colorado, where there is no durable PDF URL to store. CPW
// publishes its brochure through a Widen share page, and the only PDF address
// that exists is minted fresh in that page's HTML on every load, signed, and
// expires within a day. Storing one would give a source that works this
// afternoon and 403s by the weekend -- the failure that looks like the agency
// took the document down.
//
// This is a link, not a lock. The share page is public, server-rendered, and
// carries the address in its markup; following it is what a reader's browser
// does. It is NOT a way past a challenge: where a site answers automation with
// a bot check the answer is still that the state waits for a different public
// route.
//
// Deliberately narrow. One hop, no recursion. The pattern must produce an
// http(s) URL and the fetch must return something whose first bytes are %PDF,
// or it throws naming what it got -- because the failure to fear here is a
// 200-with-an-HTML-error-page, which is exactly how New Mexico's
// permission-gated download presents itself and which pymupdf will happily
// open as a 22-page document whose cover reads "Login / Buy License".
async function resolvePdfLink(
  pageUrl: string,
  pattern: string,
): Promise<string> {
  const res = await fetch(pageUrl, { headers: BROWSER_HEADERS });
  if (!res.ok) {
    throw new Error(`pdf_link_pattern: page ${pageUrl} failed: ${res.status}`);
  }
  const html = await res.text();
  let re: RegExp;
  try {
    re = new RegExp(pattern);
  } catch (e) {
    throw new Error(`pdf_link_pattern is not a valid regex: ${String(e)}`);
  }
  const m = html.match(re);
  if (!m) {
    throw new Error(
      `pdf_link_pattern matched nothing in ${html.length} chars of ${pageUrl}` +
      ' -- the page has been restructured, so the stored pattern is stale;' +
      ' do not widen it until you have looked at what the page now serves',
    );
  }
  const found = (m[1] ?? m[0]).replace(/&amp;/g, '&').trim();
  let resolved: string;
  try {
    resolved = new URL(found, pageUrl).toString();
  } catch {
    throw new Error(`pdf_link_pattern matched a non-URL: ${found.slice(0, 120)}`);
  }
  if (!/^https?:\/\//i.test(resolved)) {
    throw new Error(`pdf_link_pattern resolved to a non-http URL: ${resolved.slice(0, 120)}`);
  }
  // One normalisation, named rather than general, because a Google Drive
  // share link is never the file. Arkansas publishes its guidebook as
  //   drive.google.com/file/d/<id>/view?usp=drive_link
  // which serves an HTML viewer; the bytes live at the download endpoint.
  // Doing this here rather than storing the download URL directly keeps the
  // stored pattern pointing at what the agency's page actually links, so when
  // AGFC posts next season's book under a new id the pattern picks it up
  // instead of the row quietly serving last year's.
  const drive = resolved.match(
    /^https?:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)/,
  );
  if (drive) {
    return `https://drive.usercontent.google.com/download?id=${drive[1]}&export=download`;
  }
  return resolved;
}

// Read a document's bytes and refuse a half-delivered one.
//
// New Mexico's 2026-27 booklet arrived as 262,214 bytes of a 2,246,376-byte
// file: HTTP 200, content-type application/pdf, first five bytes "%PDF-",
// transfer ending mid-metadata. pymupdf opens that and reports ZERO PAGES.
// It would have been stored with a hash and skipped as unchanged forever.
//
// Two checks, because either alone has a hole. content-length catches it when
// the server declares a size (it did here, and the mismatch is unambiguous);
// the %%EOF trailer catches it when the server uses chunked encoding and
// declares nothing. The trailer rule was validated against the 44 PDFs
// already downloaded for this project before it was written: all 44 carry
// %%EOF within the last 4 KB, and the only file it rejects is the truncated
// one. A rule that condemns a document is checked against known-good
// documents first.
async function readDocumentBytes(res: Response, target: string): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length') ?? 'x');
  const whole = new Uint8Array(await res.arrayBuffer());
  if (Number.isFinite(declared) && declared > 0 && whole.length < declared) {
    throw new Error(
      `truncated download of ${target.slice(0, 120)}: got ${whole.length} of ` +
      `${declared} declared bytes. A short PDF still begins "%PDF-" and still ` +
      `has a content-type, so this is checked rather than trusted`,
    );
  }
  const magic = new TextDecoder().decode(whole.slice(0, 5));
  if (magic !== '%PDF-') {
    throw new Error(
      `${target.slice(0, 120)} is not a PDF (${whole.length} bytes starting ` +
      `${JSON.stringify(magic)}) -- a login or error page served as 200 with a ` +
      `PDF content-type looks exactly like this`,
    );
  }
  const tail = whole.subarray(Math.max(0, whole.length - 4096));
  if (new TextDecoder('latin1').decode(tail).lastIndexOf('%%EOF') < 0) {
    throw new Error(
      `incomplete PDF from ${target.slice(0, 120)}: ${whole.length} bytes with ` +
      `no %%EOF trailer in the last 4 KB. Sending this would hand the model a ` +
      `document with no readable pages and log it as a success`,
    );
  }
  return whole;
}

async function fetchDocumentBlock(
  url: string,
  slice?: { from?: string | null; to?: string | null; pages?: string | null },
  pdfLinkPattern?: string | null,
): Promise<{ doc: any; hash: string | null; blocks: string[] | null }> {
  // A URL fragment is never sent to a server, so two sources may share a page
  // and differ only by the part of it they read. That is what makes a 106-row
  // table into two sources without inventing a second URL.
  const pattern = pdfLinkPattern?.trim() || null;
  const target = pattern ? await resolvePdfLink(url, pattern) : url;
  const res = await fetch(target, { headers: BROWSER_HEADERS });
  if (!res.ok) throw new Error(`fetch ${target} failed: ${res.status}`);
  if (pattern) {
    // A resolved link must deliver a PDF -- checked on the bytes, not on the
    // content-type, because Google Drive serves a perfectly good PDF as
    // application/octet-stream and a login page is served as text/html with a
    // 200. readDocumentBytes makes that check for both branches now, along
    // with the two truncation checks.
    return await pdfBlockFromBytes(
      await readDocumentBytes(res, target), slice?.pages?.trim() || null, target);
  }
  if (url.toLowerCase().endsWith('.pdf') || res.headers.get('content-type')?.includes('pdf')) {
    return await pdfBlockFromBytes(
      await readDocumentBytes(res, target), slice?.pages?.trim() || null, url);
  }
  const html = sliceHtml(await res.text(), slice, url);
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 120_000);
  // Hash the NORMALISED page, not the raw HTML: agency sites stamp a render
  // time into the markup, so a raw hash changes every night and would make
  // this check useless -- exactly the trap normaliseForHash exists for.
  return {
    doc: { type: 'text', text },
    hash: await sha256Hex(normaliseForHash(html)),
    blocks: textBlocks(html),
  };
}

/**
 * What that read actually cost.
 *
 * `ai_usage` had rows for the daily brief and Ask the Book and none at all for
 * extraction -- which is the one that spends real money, on 80-page PDFs, every
 * night. Asked how much a night costs, the only honest answer was an estimate,
 * and the estimate was wrong twice before measurement settled it.
 *
 * Never throws. A failure to write the meter must not lose the extraction the
 * meter is measuring -- but it is recorded, because a silently empty meter is
 * how this started.
 */
async function logUsage(
  agency: string,
  usage: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number } | null,
  ok: boolean,
  note: string | null,
): Promise<void> {
  try {
    const { error } = await admin.from('ai_usage').insert({
      user_id: null,
      feature: 'extraction',
      model: MODEL,
      input_tokens: usage?.input_tokens ?? 0,
      output_tokens: usage?.output_tokens ?? 0,
      cache_read_tokens: usage?.cache_read_input_tokens ?? 0,
      served_from_cache: false,
      ok,
      note: note ?? agency,
    });
    if (error) console.error('ai_usage insert failed:', error.message);
  } catch (e) {
    console.error('ai_usage insert threw:', e instanceof Error ? e.message : String(e));
  }
}

async function extract(
  doc: any,
  agency: string,
  catalog: string,
  schema: unknown,
  system: string = SYSTEM,
): Promise<Record<string, any[]>> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      // 16000 truncated the five richest Southeast pages mid-string, and the
      // only symptom was "Unterminated string in JSON at position 29575" --
      // a parser error that names nothing about the cause. A regulations page
      // with per-water tables can emit far more than a season list does.
      max_tokens: 32000,
      system: system + catalog,
      output_config: { format: { type: 'json_schema', schema } },
      messages: [{
        role: 'user',
        content: [doc, { type: 'text', text: `This document is from ${agency}. Extract everything it lists.` }],
      }],
    }),
  });
  if (!res.ok) {
    await logUsage(agency, null, false, `anthropic ${res.status}`);
    throw new Error(`anthropic ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  await logUsage(agency, data.usage, true, null);
  const textBlock = (data.content ?? []).find((b: any) => b.type === 'text');
  if (!textBlock) throw new Error('no text block in model response');
  // Say WHY the JSON is broken before trying to parse it.
  //
  // A reply cut off at the output cap is not malformed JSON, it is an
  // incomplete answer, and the two want different fixes: one is a bug, the
  // other is a budget. Left to JSON.parse the only evidence was
  // "Unterminated string in JSON at position 29575", which sent the last
  // investigation looking for a parser bug that did not exist.
  if (data.stop_reason === 'max_tokens') {
    await logUsage(agency, data.usage, false, 'truncated at max_tokens');
    throw new Error(
      `model hit the ${/* keep in step with the request */ 32000}-token output cap and the answer was cut off: ` +
      `this page emits more than one reply can carry. Raise max_tokens or split the source.`,
    );
  }
  const parsed = JSON.parse(textBlock.text);
  // Pass through every array the model returned, not a fixed list of keys.
  //
  // This used to return only the three hunting keys. The fishing schema
  // requires `waters` and `fishing_rules`, and the model returned them
  // correctly -- this function dropped them on the floor, so every fishing
  // extraction ever run reported zero and processFishingSource blamed it on
  // the page being saltwater. A hardcoded default that reads as data.
  //
  // Deriving the keys from the response means the next pursuit added to the
  // schema does not have to remember to edit a list down here.
  const out: Record<string, any[]> = {
    seasons: [],
    application_windows: [],
    regulation_summaries: [],
    waters: [],
    fishing_rules: [],
  };
  for (const [k, v] of Object.entries(parsed ?? {})) {
    if (Array.isArray(v)) out[k] = v;
  }
  return out;
}

// Resolve a zone by name within a state, creating it if missing. Returns null
// for statewide / unspecified (application_windows.zone_id is nullable).
async function resolveZoneId(stateId: string, zoneName: string | null, allowNull: boolean): Promise<string | null> {
  const name = (zoneName ?? '').trim();
  if (!name || /^statewide$/i.test(name)) {
    if (allowNull) return null;
  }
  const resolved = name || 'Statewide';
  const { data: existing } = await admin.from('zones').select('id').eq('state_id', stateId).eq('name', resolved).maybeSingle();
  if (existing) return existing.id;
  const type = /flyway|duck zone/i.test(resolved) ? 'flyway_zone'
    : /gmu|unit|hunt area/i.test(resolved) ? 'gmu'
    : resolved.toLowerCase() === 'statewide' ? 'statewide' : 'county_group';
  const { data: created, error } = await admin.from('zones').insert({ state_id: stateId, name: resolved, type }).select('id').single();
  if (error) throw error;
  return created.id;
}

// Is there already a pending review for this logical row? Keeps re-runs from
// piling up duplicate proposals while the admin hasn't approved yet.
async function pendingExists(targetTable: string, targetId: string | null, keys: Record<string, string | number | null>): Promise<boolean> {
  let q = admin.from('review_queue').select('id').eq('status', 'pending').eq('target_table', targetTable);
  if (targetId) {
    q = q.eq('target_id', targetId);
  } else {
    for (const [k, v] of Object.entries(keys)) {
      if (v === null || v === undefined) continue;
      q = q.eq(`proposed_payload->>${k}`, String(v));
    }
  }
  const { data } = await q.limit(1);
  return (data?.length ?? 0) > 0;
}

type Tally = {
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  /** Rows discarded because the page they came from is a licence year behind.
   *  Counted and named separately from `skipped`, which is a grab-bag: a run
   *  that reads a stale mirror should say so, not quietly return a low
   *  number. */
  stale: number;
  stale_reasons: string[];
  /** Proposals the database refused. Kept apart from `created` and `updated`
   *  because an insert that failed created nothing, and a run that counts it
   *  as created is a run that misreports its own work. */
  lost: number;
  lost_reasons: string[];
  /**
   * Proposals that scored under QUEUE_FLOOR and were never enqueued.
   *
   * COUNTED, not silently dropped, and this is the whole reason the floor is
   * implemented here rather than as a `where` clause in the review screen.
   * A low score is not always the page's fault: on 2026-12-03 thirteen
   * correct, already-published seasons scored as ungrounded because
   * dateRenderings could not read "Sept.", a zero-padded day, or an ampersand.
   * The checker was broken, not the data, and the only reason that was
   * findable is that those rows still existed to be re-measured.
   *
   * A floor that drops rows and says nothing would turn the next such bug into
   * silence -- the run would report a clean night and fewer proposals, which
   * is also exactly what a working night looks like. So every drop is counted
   * by table, and a sample is named.
   */
  below_floor: number;
  below_floor_by_table: Record<string, number>;
  below_floor_examples: string[];
  /** Regulation summaries applied without review, per policy. */
  summaries_auto: number;
  /** Summaries held back because they state a figure the page does not carry;
   *  the one case auto-approval does not cover. */
  summaries_held: number;
  summaries_held_reasons: string[];
};
const emptyTally = (): Tally => ({
  created: 0, updated: 0, unchanged: 0, skipped: 0, stale: 0, stale_reasons: [],
  lost: 0, lost_reasons: [],
  below_floor: 0, below_floor_by_table: {}, below_floor_examples: [],
  summaries_auto: 0, summaries_held: 0, summaries_held_reasons: [],
});

/**
 * Below this, a proposal is not put in front of anyone.
 *
 * David, 2026-12-04: "If it's below 75% sure, I don't even want it put into
 * the Queue... I don't have time to review every single item." 329 rows were
 * pending, 327 of them needing his eye, and a queue nobody works is not a
 * safety mechanism -- it is a backlog that looks like one.
 *
 * Note what this floor does NOT change: the auto-approve gate stays at 0.85.
 * Nothing between 0.75 and 0.85 publishes itself; that band is the review
 * queue, and it is now the whole of it. Below 0.75 the page is simply re-read
 * another night, and the gap stays visible to coverage-watch, which is the
 * honest outcome -- no answer beats a wrong one.
 */
const QUEUE_FLOOR = 0.75;

/**
 * Enqueue one proposal, and count it only if the database took the row.
 *
 * Six inserts here went unchecked and tallied `created` or `updated`
 * regardless. A refused insert is an extraction that fetched the page, read
 * the season off it, and dropped it -- while the run reported success and the
 * source got stamped as read. That is the worst shape a failure takes in this
 * pipeline: a default that reads as data. The draw sweep makes it sharper
 * still, since every window it finds reaches the app through exactly one of
 * these inserts.
 */
async function propose(
  tally: Tally,
  kind: 'created' | 'updated',
  row: Record<string, unknown>,
): Promise<void> {
  // The floor, applied at the one place every proposal passes through.
  //
  // A null confidence is NOT floored. Nothing that reaches here with a null
  // score is a judgement the model made badly -- it is a row type that has
  // never been scored (regulation summaries were all null until today). Those
  // are handled on their own terms by the caller; dropping them here would be
  // a policy decision disguised as a threshold.
  const conf = row.confidence;
  if (typeof conf === 'number' && conf < QUEUE_FLOOR) {
    const table = String(row.target_table ?? 'unknown');
    tally.below_floor++;
    tally.below_floor_by_table[table] = (tally.below_floor_by_table[table] ?? 0) + 1;
    if (tally.below_floor_examples.length < 8) {
      const p = (row.proposed_payload ?? {}) as Record<string, unknown>;
      const label = String(p.name ?? p.label ?? p.species ?? '');
      tally.below_floor_examples.push(
        `${table} ${conf.toFixed(2)}${label ? ' ' + label.slice(0, 60) : ''}`,
      );
    }
    return;
  }
  const { error } = await admin.from('review_queue').insert(row);
  if (!error) {
    tally[kind]++;
    return;
  }
  tally.lost++;
  const why = `${row.target_table} ${row.change_type}: ${error.message}`;
  // Capped and de-duplicated: one broken constraint can refuse every row on
  // the page, and a hundred copies of one message is not a hundred findings.
  if (tally.lost_reasons.length < 10 && !tally.lost_reasons.includes(why)) {
    tally.lost_reasons.push(why);
  }
  console.error('[extract] review_queue refused a proposal:', why);
}

/**
 * propose(), but handing back the new row's id.
 *
 * Summaries need it: they are inserted and then applied in the same breath,
 * and the apply goes through the same RPC a tapped card would use rather than
 * a second copy of the upsert. Everything propose() does -- the queue floor,
 * the lost-row tally, the de-duplicated error log -- still applies, because
 * this is the same function with the id kept instead of discarded.
 */
async function proposeReturningId(
  tally: Tally,
  kind: 'created' | 'updated',
  row: Record<string, unknown>,
): Promise<string | null> {
  const conf = row.confidence;
  if (typeof conf === 'number' && conf < QUEUE_FLOOR) {
    await propose(tally, kind, row);
    return null;
  }
  const { data, error } = await admin.from('review_queue').insert(row).select('id').single();
  if (!error && data) {
    tally[kind]++;
    return data.id as string;
  }
  tally.lost++;
  const why = `${row.target_table} ${row.change_type}: ${error?.message ?? 'no row returned'}`;
  if (tally.lost_reasons.length < 10 && !tally.lost_reasons.includes(why)) {
    tally.lost_reasons.push(why);
  }
  console.error('[extract] review_queue refused a proposal:', why);
  return null;
}

/** The model writes "" where a document says nothing (the schema has no room
 *  for another nullable field -- see fishing_prompt.ts). Turn it back into
 *  null at the boundary, so nothing downstream has to know that. */
function blankToNull(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t === '' ? null : t;
}

/** A stable, readable slug, used as the water's identity within a state and
 *  as its URL segment on the site. */
function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/**
 * Read a freshwater fishing page.
 *
 * Kept apart from processSource rather than threaded through it with a flag:
 * the two produce different tables, ask different questions of the page, and
 * are grounded in opposite directions (a draw deadline is anchored on its
 * date and checked by its name; a fishing rule is anchored on its name and
 * checked by its numbers, because small integers are everywhere on a
 * regulations page). A shared function with branches at every step would hide
 * that, and the next person would "simplify" one into the other.
 */
async function processFishingSource(
  source: any,
  runId: string,
  speciesByKey: Record<string, string>,
  catalog: string,
  schema: unknown,
  force = false,
) {
  await admin.from('sources').update({ last_extracted_at: new Date().toISOString() })
    .eq('id', source.id);
  const { doc, hash, blocks } = await fetchDocumentBlock(source.url, {
    from: source.slice_from, to: source.slice_to, pages: source.slice_pages,
  }, (source as any).pdf_link_pattern);
  const text = doc?.type === 'text' ? (doc.text as string) : null;

  // Don't pay to read a page that has not changed.
  //
  // processSource has had this since the leftover-tags work; this path never
  // did, so every fishing source paid a full model call every night whether or
  // not a single character had moved. With 112 fishing sources registered and
  // a 150-second wall clock getting through about two a night, that was the
  // binding constraint on fishing coverage -- not the number of sources.
  //
  // Keyed on url, which is a sound key here and worth saying why, because it
  // looks like it should not be: sources.url is UNIQUE, and the thirteen
  // documents that several sources read are told apart by a #pages-...
  // fragment, which is part of the stored string. So one row per source, no
  // collisions. (source_id is written too, from here on, but it is not the key
  // -- no existing row has one, and a lookup on it would find nothing and
  // read every page once more for no reason.)
  //
  // Only 'ok' and 'unchanged' rows count as a prior read. A run that errored
  // proves nothing about whether the page was extracted, and treating it as a
  // baseline would freeze a half-finished extraction in place for good.
  //
  // `force` is the escape hatch for when the prompt, the schema or the
  // grounding changes and the same bytes really would read differently.
  if (!force && hash) {
    const { data: prev, error: prevErr } = await admin
      .from('source_fetch_log')
      .select('content_hash')
      .eq('purpose', 'fishing')
      .eq('url', source.url)
      .in('status', ['ok', 'unchanged'])
      .order('fetched_at', { ascending: false })
      .limit(1);
    // A failed lookup is not "the page is new". Say so and read the page: the
    // wrong way to fail here is to treat a dropped connection as a change and
    // quietly buy a call, or as no-change and quietly skip a real update.
    if (prevErr) {
      console.warn('[extract] fishing: could not read the last hash, reading the page:', prevErr.message);
    } else if (prev?.[0]?.content_hash === hash) {
      // Check this write. If the row never lands, tomorrow finds no hash to
      // compare against and reads the page again -- a saving that silently
      // never happens, which is how this defect looked from the outside for
      // the whole life of the fishing path.
      const { error: logErr } = await admin.from('source_fetch_log').insert({
        source_id: source.id, state_id: source.state_id, purpose: 'fishing',
        url: source.url, status: 'unchanged', content_hash: hash,
      });
      if (logErr) console.warn('[extract] fishing: could not log the unchanged read:', logErr.message);
      return {
        source: source.url,
        pursuit: 'fishing',
        unchanged_page: true,
        note: 'page identical to the last read; no model call',
      };
    }
  }

  const out = await extract(doc, source.agency_name, catalog, schema, FISHING_SYSTEM);
  const waters = (out.waters ?? []) as any[];
  const rules = (out.fishing_rules ?? []) as any[];

  // Both lists empty means the model read the page and found no freshwater
  // water or rule on it. That is usually a saltwater page, which FISHING_SYSTEM
  // explicitly instructs it to return empty for -- a real and correct answer.
  //
  // But it is NOT proof of saltwater, and this branch must never again say it
  // is. For most of this feature's life `extract` silently dropped the two
  // fishing keys, so every page landed here and was reported as saltwater
  // while the model's own correct extraction was thrown away. The note now
  // says what was observed, not what it is guessed to mean, and the model's
  // raw key presence is reported so an empty result can be told apart from a
  // result that never arrived.
  if (waters.length === 0 && rules.length === 0) {
    return {
      source: source.url, pursuit: 'fishing', waters: 0, rules: 0,
      note: 'model returned no freshwater waters or rules',
      returned_keys: Object.keys(out).filter((k) => (out as any)[k]?.length > 0),
      // How much page the model actually got. Without this, "the edge was
      // served an empty page" and "the model read the page and correctly
      // declined" produce an identical response, and the difference is the
      // whole diagnosis. A few hundred chars means we were served a shell;
      // tens of thousands means the refusal is the model's judgement.
      doc_chars: text?.length ?? 0,
    };
  }

  let proposedWaters = 0;
  let proposedRules = 0;
  let skipped = 0;
  // Insert failures are counted, not just logged. A proposal that could not be
  // written is NOT the same as a page with nothing on it, and for the whole
  // life of this feature the two were reported identically: review_queue's
  // target_table CHECK did not allow 'waters' or 'fishing_rules', so every
  // insert was rejected and every page came back as waters: 0, rules: 0.
  const insertErrors: string[] = [];

  const propose = async (targetTable: string, payload: any, confidence: number,
                         evidence: any, errors: string[]) => {
    // Idempotency without a natural key: an identical proposal from the same
    // source is the same proposal. Re-reading an unchanged page must not grow
    // the queue, or the queue becomes the thing nobody can face again.
    const { data: dupe } = await admin.from('review_queue')
      .select('id')
      .eq('target_table', targetTable)
      .eq('source_id', source.id)
      .eq('proposed_payload', payload)
      .in('status', ['pending', 'approved'])
      .limit(1);
    if (dupe && dupe.length > 0) { skipped++; return false; }

    const { error } = await admin.from('review_queue').insert({
      target_table: targetTable,
      change_type: 'create',
      proposed_payload: payload,
      source_id: source.id,
      extraction_run_id: runId,
      confidence,
      evidence,
      validation_errors: errors,
      status: 'pending',
    });
    if (error) {
      console.error(`review_queue insert failed (${targetTable}):`, error.message);
      if (insertErrors.length < 5) insertErrors.push(`${targetTable}: ${error.message}`);
      return false;
    }
    return true;
  };

  for (const w of waters) {
    const name = typeof w.name === 'string' ? w.name.trim() : '';
    if (!name) continue;
    // A water is grounded by its own name appearing on the page, and by its
    // extent being quoted rather than summarised.
    const g = groundFishingRule(blocks, text, blankToNull(w.evidence?.quote), name, [], []);
    const errors: string[] = [];
    if (g.nameMatch === 0) errors.push('the page does not name this water');
    if (w.extent_note && text && !text.includes(String(w.extent_note).slice(0, 40))) {
      // The extent IS the regulation. A paraphrase of it is a different rule.
      errors.push('extent_note is not quoted verbatim from the page');
    }
    let c = typeof w.confidence === 'number' ? Math.max(0, Math.min(1, w.confidence)) : 0.5;
    if (errors.length > 0) c = Math.min(c, 0.3);
    else if (g.nameMatch !== null && g.nameMatch >= ROW_NAME_THRESHOLD) c = Math.max(c, 0.9);
    else c = Math.min(c, 0.6);

    if (await propose('waters', {
      state_id: source.state_id,
      name,
      slug: slugify(name),
      kind: w.kind ?? 'other',
      extent_note: blankToNull(w.extent_note),
      parent_water_name: blankToNull(w.parent_water),
      county: blankToNull(w.county),
      source_id: source.id,
    }, Math.round(c * 100) / 100, {
      grounded_in: g.basis,
      name_match: g.nameMatch,
      row_text: g.rowText,
      page_snippet: blankToNull(w.evidence?.quote),
    }, errors)) proposedWaters++;
  }

  for (const r of rules) {
    // Normalise the blanks before validating, or "" reads as a malformed date.
    const v = validateFishingRule({
      ...r,
      water: blankToNull(r.water),
      notes: blankToNull(r.notes),
      effective_from: blankToNull(r.effective_from),
      effective_to: blankToNull(r.effective_to),
    });
    const keys: string[] = Array.isArray(r.species) ? r.species : [];
    const unknown = keys.filter((k) => !speciesByKey[k]);
    const errors = [...v.errors];
    if (unknown.length > 0) errors.push(`species not in this state's list: ${unknown.join(', ')}`);

    // What this rule is ABOUT, for grounding: its water if it has one,
    // otherwise the species it covers. A statewide limit has no water to
    // anchor on, so the species names carry it.
    const water = blankToNull(r.water);
    const subject: string | null = water
      ? water
      : keys.length > 0
        ? keys.map((k) => k.replace(/-/g, ' ')).join(' ')
        : null;

    // Each number is tagged with the FIELD claiming it, so grounding can tell a
    // creel limit from a length instead of pooling both into one bag. A swapped
    // pair used to score 0.90 clean; see autoapprove_probe.test.ts.
    //
    // possession_limit and trophy_allowance are in this list for the first
    // time. They were absent, so no value of either had ever been compared to a
    // page -- an invented possession limit of 14 scored 0.90.
    const numbers: (FishingNumber | null)[] = [
      r.daily_limit_kind === 'count' && r.daily_limit != null
        ? { value: r.daily_limit, kind: 'count' } : null,
      r.min_length_inches != null
        ? { value: r.min_length_inches, kind: 'length' } : null,
      r.max_length_inches != null
        ? { value: r.max_length_inches, kind: 'length' } : null,
      r.trophy_min_length_inches != null
        ? { value: r.trophy_min_length_inches, kind: 'length' } : null,
      r.possession_limit != null
        ? { value: r.possession_limit, kind: 'count' } : null,
      r.trophy_allowance != null
        ? { value: r.trophy_allowance, kind: 'count' } : null,
    ];
    const from = blankToNull(r.effective_from);
    const to = blankToNull(r.effective_to);
    const g = groundFishingRule(
      blocks, text, blankToNull(r.evidence?.quote), subject, numbers,
      [from, to],
    );
    if (g.numbersMissing.length > 0) {
      errors.push(
        `not stated beside ${subject ?? 'this rule'}: ${g.numbersMissing.join(', ')}`);
    }
    if (g.datesMissing.length > 0) {
      errors.push(`not found on the page: ${g.datesMissing.join(', ')}`);
    }
    // The kind of size rule, not just its digits -- see groundSizeRule.
    const sizeKind = groundSizeRule(r.size_rule, g.rowText);
    if (sizeKind) errors.push(sizeKind);

    const confidence = scoreFishingRuleConfidence(
      { ...r, evidence: { page: r.evidence?.page ?? null, quote: blankToNull(r.evidence?.quote) } },
      { ok: errors.length === 0, errors }, g);

    if (await propose('fishing_rules', {
      state_id: source.state_id,
      water_name: water,
      species_keys: keys,
      limit_basis: r.limit_basis ?? 'aggregate',
      season_year: r.season_year ?? null,
      size_rule: r.size_rule ?? 'none',
      min_length_inches: r.min_length_inches ?? null,
      max_length_inches: r.max_length_inches ?? null,
      daily_limit_kind: r.daily_limit_kind ?? 'unknown',
      daily_limit: r.daily_limit ?? null,
      possession_limit: r.possession_limit ?? null,
      trophy_allowance: r.trophy_allowance ?? null,
      trophy_min_length_inches: r.trophy_min_length_inches ?? null,
      restrictions: r.restrictions ?? [],
      effective_from: from,
      effective_to: to,
      notes: blankToNull(r.notes),
      source_id: source.id,
    }, confidence, {
      grounded_in: g.basis,
      subject,
      name_match: g.nameMatch,
      row_text: g.rowText,
      numbers_found: g.numbersFound,
      numbers_not_found: g.numbersMissing,
      dates_found: g.datesFound,
      dates_not_found: g.datesMissing,
      page_snippet: blankToNull(r.evidence?.quote),
    }, errors)) proposedRules++;
  }

  // Record the hash, so tomorrow can skip this page. Replaces a line that
  // updated sources.notes to the value it already held -- a write that did
  // nothing, where the write that mattered was missing.
  if (hash) {
    const { error: logErr } = await admin.from('source_fetch_log').insert({
      source_id: source.id, state_id: source.state_id, purpose: 'fishing',
      url: source.url, status: 'ok', content_hash: hash,
    });
    if (logErr) console.warn('[extract] fishing: could not log the read:', logErr.message);
  }

  return {
    source: source.url,
    pursuit: 'fishing',
    waters: proposedWaters,
    rules: proposedRules,
    skipped_as_duplicate: skipped,
    read: waters.length + rules.length,
    // Present only when writes failed. `read: 44, waters: 0` with no
    // insert_errors means the page really held nothing we could propose;
    // with insert_errors it means we read 44 rows and could not store them.
    ...(insertErrors.length > 0
      ? { insert_errors: insertErrors, insert_failures: waters.length + rules.length - proposedWaters - proposedRules - skipped }
      : {}),
  };
}

async function processSource(
  source: any,
  runId: string,
  speciesByKey: Record<string, string>,
  /** key -> display name. Grounding needs the name the AGENCY prints, not our
   *  key: a row says "Wild Turkey", never "wild_turkey". The values double as
   *  the vocabulary for the misattribution check. */
  speciesNameByKey: Record<string, string>,
  catalog: string,
  schema: unknown,
  force = false,
) {
  // Stamp FIRST so the round-robin advances even if this source later kills the
  // worker (a huge PDF hitting the memory/CPU limit, or a slow site hitting the
  // 150s wall clock). Otherwise last_extracted_at stays null and the same poison
  // source gets re-picked forever, stalling the sweep.
  await admin.from('sources').update({ last_extracted_at: new Date().toISOString() }).eq('id', source.id);
  // The hunting path passes the slice columns too. It has never had a source
  // that set them, so this changes no Woods behaviour today -- but a hunting
  // source that DID set them was silently read whole, which is the one thing
  // sliceHtml throws to prevent.
  const { doc, hash, blocks } = await fetchDocumentBlock(source.url, {
    from: source.slice_from, to: source.slice_to, pages: source.slice_pages,
  }, (source as any).pdf_link_pattern);
  // The normalised page the fetch already produced. Null for a PDF, which
  // reaches the model as base64 and never reaches us as text -- grounding then
  // falls back to the model's own quote and is scored as the weaker evidence
  // it is. Costs nothing either way: no extra fetch, no extra model call.
  const text = doc?.type === 'text' ? (doc.text as string) : null;
  const speciesVocab = Object.values(speciesNameByKey);

  // Do not pay to read a page that has not changed.
  //
  // Every run called the model on the full page whether or not a byte of it
  // had moved, and agency pages move a few times a year. That is most of the
  // extraction bill spent re-deriving yesterday's answer, and it is why one
  // source a night was all the budget would carry.
  //
  // Skipping is not just cheaper, it is more honest: identical bytes cannot
  // produce a different extraction, so re-reading them can never close a gap
  // that those same bytes already failed to close. A gap that survives an
  // unchanged page is a problem with our prompt or our species mapping, and
  // this makes it visible instead of burning a call a night hiding it.
  //
  // `force` is the escape hatch for when the prompt or the parser changes and
  // the same bytes really would read differently.
  if (!force && hash) {
    const { data: prev, error: prevErr } = await admin
      .from('source_fetch_log')
      .select('content_hash')
      .eq('purpose', 'seasons')
      .eq('url', source.url)
      .in('status', ['ok', 'unchanged'])
      .order('fetched_at', { ascending: false })
      .limit(1);
    // A failed lookup is not "the page is new". Read before deciding, or a
    // dropped connection silently pays for a call we did not need.
    if (prevErr) {
      console.warn('[extract] could not read the last hash, reading the page:', prevErr.message);
    } else if (prev?.[0]?.content_hash === hash) {
      // Check the write. If this row never lands, the next run finds no hash
      // to compare against, reads the page again, and the saving silently
      // never happens -- a bill that looks like a feature working.
      const { error: logErr } = await admin.from('source_fetch_log').insert({
        source_id: source.id, state_id: source.state_id, purpose: 'seasons',
        url: source.url, status: 'unchanged', content_hash: hash,
      });
      if (logErr) console.warn('[extract] could not log the unchanged read:', logErr.message);
      return {
        source: source.agency_name,
        url: source.url,
        unchanged_page: true,
        note: 'page byte-identical to the last read; no model call',
      };
    }
  }

  const extracted = await extract(doc, source.agency_name, catalog, schema);
  const { application_windows, regulation_summaries } = extracted;
  // An agency that splits a season prints a headline window above the detail
  // rows, and a faithful read transcribes both. The headline is not a season:
  // the only days it adds are the days the season is SHUT, and a high-confidence
  // one sails through the clean sweep and tells a hunter a closed season is
  // open. Thirteen were live across five states on 2026-11-02. The prompt asks
  // for one row per window; this is what guarantees it.
  const { kept: seasons, dropped: summaries } = dropSummarySpans(extracted.seasons);
  const t = emptyTally();
  const today = new Date().toISOString().slice(0, 10);
  t.skipped += summaries.length;
  // An existing row may be claimed by at most ONE proposal per run. Without
  // this, a season the document splits into four windows — all labelled
  // "Firearms" — produces four proposals that each try to update the same row
  // (GA accuracy run, 2026-10-31).
  const claimed = new Set<string>();

  // --- seasons ---
  for (const row of seasons) {
    const species_id = speciesByKey[row.species];
    if (!species_id) { t.skipped++; continue; }
    const zone_id = await resolveZoneId(source.state_id, row.zone, false);

    // Validate before matching: dates are taken literally, never parsed through
    // a Date (which would shift a calendar day westward), and a row that fails
    // still reaches the queue — flagged and low-confidence, never published.
    const v = validateSeason(row);
    // Ground the dates against the page before scoring.
    //
    // scoreConfidence, which this replaces, asked only what confidence the
    // model reported, whether validateSeason found a structural fault, and
    // whether an evidence quote existed at all. None of those asks whether the
    // page says these dates, and approve_clean_reviews publishes at 0.85. A
    // blind audit on 2026-12-03 put five invented date sets through it -- a
    // month early, a month late, both made up, off by one day, another
    // species' dates -- and all five scored 0.95 and would have published.
    // 933 seasons went live through the ungrounded gate.
    //
    // See _shared/season_gate_audit.test.ts, and scoreSeasonConfidence for
    // what each tier costs: re-grounding 429 already-published seasons against
    // their live pages left every one of them publishable.
    const grounding = groundSeason(
      blocks,
      text,
      blankToNull((row.evidence as { quote?: string } | null)?.quote ?? null),
      seasonGroundingName(speciesNameByKey[row.species] ?? row.species, row.method),
      v.dates.open,
      v.dates.close,
      speciesVocab,
      speciesNameByKey[row.species] ?? null,
    );
    const confidence = scoreSeasonConfidence(row, v, grounding);
    const open_date = v.dates.open;
    const close_date = v.dates.close;
    const label = row.label ?? null;

    // Is the SOURCE still current? Grounding only asks whether the page says
    // what we claim it says, and a mirror a year out of date answers yes to
    // that about last season's dates. Wisconsin put 42 such rows in the queue
    // at 0.90+ confidence before this check existed.
    const stale = staleProposal(
      {
        seasonYear: row.season_year,
        closeDate: close_date,
        quote: (row.evidence as { quote?: string } | null)?.quote ?? null,
      },
      today,
    );
    if (stale.stale) {
      t.stale++;
      if (t.stale_reasons.length < 10) {
        t.stale_reasons.push(`${row.species} ${label ?? ''} ${open_date ?? '?'}: ${stale.reason}`.trim());
      }
      continue;
    }

    // Identity INCLUDES the label. Georgia runs "Archery" and "Extended
    // Archery" for the same species, zone, method and year; matching without
    // the label made the second window look like an edit of the first — and
    // made maybeSingle() throw once both existed.
    // Fetch the whole group and match in code, two passes: normalized label
    // first, then identical dates. Comparing labels verbatim made "Firearms"
    // and "Firearms (one day)" look like different seasons and proposed a
    // duplicate (GA accuracy run, 2026-10-25).
    const { data: groupRows } = await admin.from('seasons').select('*')
      .eq('state_id', source.state_id).eq('species_id', species_id)
      .eq('zone_id', zone_id!).eq('method', row.method).eq('season_year', row.season_year)
      .limit(50);
    const group = (groupRows ?? []).filter((r: any) => !claimed.has(r.id));
    const wantedLabel = normalizeLabel(label);
    // Dates first when we have them: they identify a window exactly, where a
    // label may be shared across several. Fall back to the label for a season
    // whose dates moved.
    let current =
      (open_date ? group.find((r: any) => r.open_date === open_date && r.close_date === close_date) : null) ?? null;
    const sameLabel = group.filter((r: any) => normalizeLabel(r.label) === wantedLabel);
    if (!current && sameLabel.length === 1) current = sameLabel[0];
    if (current) claimed.add(current.id);
    const ambiguous = !current && sameLabel.length > 1;

    const payload = {
      state_id: source.state_id, species_id, zone_id, season_year: row.season_year,
      method: row.method, label, open_date, close_date,
      bag_limit_summary: row.bag_limit_summary, notes: row.notes, source_id: source.id,
    };
    const meta = {
      confidence,
      evidence: row.evidence ?? null,
      validation_errors: ambiguous ? [...v.errors, 'multiple existing rows share this identity'] : v.errors,
    };

    if (!current) {
      if (await pendingExists('seasons', null, { state_id: source.state_id, species_id, zone_id, method: row.method, season_year: row.season_year, label })) { t.skipped++; continue; }
      await propose(t, 'created', { target_table: 'seasons', change_type: 'create', proposed_payload: payload, source_id: source.id, extraction_run_id: runId, ...meta });
    } else if (current.open_date !== open_date || current.close_date !== close_date) {
      if (await pendingExists('seasons', current.id, {})) { t.skipped++; continue; }
      await propose(t, 'updated', { target_table: 'seasons', change_type: 'update', target_id: current.id, proposed_payload: payload, current_snapshot: current, source_id: source.id, extraction_run_id: runId, ...meta });
    } else { t.unchanged++; }
  }

  // --- application windows (draw deadlines) ---
  for (const row of application_windows) {
    const species_id = speciesByKey[row.species];
    if (!species_id) { t.skipped++; continue; }
    const zone_id = await resolveZoneId(source.state_id, row.zone, true);
    let match = admin.from('application_windows').select('*')
      .eq('state_id', source.state_id).eq('species_id', species_id).eq('season_year', row.season_year);
    match = zone_id ? match.eq('zone_id', zone_id) : match.is('zone_id', null);
    match = row.name ? match.eq('name', row.name) : match.is('name', null);
    const { data: windowMatches } = await match.limit(2);
    const current = (windowMatches ?? [])[0] ?? null;
    // Same literal-date rule as seasons: a deadline is a calendar day.
    const opens_at = normalizeExtractedDate(row.opens_at);
    const closes_at = normalizeExtractedDate(row.closes_at);
    const results_expected_at = normalizeExtractedDate(row.results_expected_at);
    const payload = {
      state_id: source.state_id, species_id, zone_id, season_year: row.season_year,
      name: row.name, opens_at, closes_at,
      results_expected_at, fee_summary: row.fee_summary,
      application_url: row.application_url ?? source.url, source_id: source.id,
    };

    // Grade the proposal, which until 2026-11-21 nothing did. A window arrived
    // with confidence NULL, and approve_clean_reviews only ever considers rows
    // that HAVE a confidence -- so no draw deadline could auto-approve, ever.
    //
    // Graded on grounding first: `doc` is the page this worker already
    // fetched, so asking whether it literally contains these dates costs
    // nothing and is a far harder test than the model's own certainty. A PDF
    // has no text here, so it falls back to the model's quote and is capped
    // below the auto-approve gate on purpose.
    const wv = validateWindow(row);
    const grounding = groundWindow(
      blocks,
      doc?.type === 'text' ? (doc.text as string) : null,
      (row.evidence as { quote?: string } | null)?.quote ?? null,
      row.name ?? null,
      [opens_at, closes_at, results_expected_at],
      closes_at,
    );
    const wConfidence = scoreWindowConfidence(row, wv, grounding);

    // Same stale guard the seasons path has: grounding only asks whether the
    // page says this, and a mirror a year out of date says yes about last
    // cycle's deadline.
    const wStale = staleProposal(
      { seasonYear: row.season_year, closeDate: closes_at,
        quote: (row.evidence as { quote?: string } | null)?.quote ?? null },
      today,
    );
    if (wStale.stale) {
      t.stale++;
      if (t.stale_reasons.length < 10) {
        t.stale_reasons.push(`${row.species} ${row.name ?? 'draw'} ${closes_at ?? '?'}: ${wStale.reason}`);
      }
      continue;
    }

    const wMeta = {
      confidence: wConfidence,
      evidence: {
        page: (row.evidence as { page?: number } | null)?.page ?? null,
        quote: (row.evidence as { quote?: string } | null)?.quote ?? null,
        grounded_in: grounding.basis,
        dates_found: grounding.found,
        dates_not_found: grounding.missing,
        page_snippet: grounding.quote,
        // How much of this window's name the row carrying its closing date
        // actually says. This is the number that separates a table read
        // correctly from one read sideways; null means there were no rows to
        // check (a PDF).
        row_name_match: grounding.rowMatch,
        row_text: grounding.rowText,
      },
      validation_errors: grounding.missing.length
        ? [...wv.errors, `not found on the page: ${grounding.missing.join(', ')}`]
        : grounding.rowMatch !== null && grounding.rowMatch < ROW_NAME_THRESHOLD
        ? [...wv.errors,
           `the date is on the page but not on a row naming this draw (${
             Math.round(grounding.rowMatch * 100)}% name match)`]
        : wv.errors,
    };

    if (!current) {
      if (await pendingExists('application_windows', null, { state_id: source.state_id, species_id, season_year: row.season_year, name: row.name })) { t.skipped++; continue; }
      await propose(t, 'created', { target_table: 'application_windows', change_type: 'create', proposed_payload: payload, source_id: source.id, extraction_run_id: runId, ...wMeta });
    } else if (current.closes_at !== closes_at || current.opens_at !== opens_at) {
      if (await pendingExists('application_windows', current.id, {})) { t.skipped++; continue; }
      await propose(t, 'updated', { target_table: 'application_windows', change_type: 'update', target_id: current.id, proposed_payload: payload, current_snapshot: current, source_id: source.id, extraction_run_id: runId, ...wMeta });
    } else { t.unchanged++; }
  }

  // --- regulation summaries (one per state+species) ---
  //
  // These apply themselves. David, 2026-12-04: "if its just a regulations
  // summary, you can automatically approve it. I don't have time to review
  // every single item." Seventy were pending, every one with confidence NULL
  // because summaries have never been scored -- so not one could ever clear
  // the 0.85 gate, and each would have waited for a tap forever.
  //
  // With ONE exception, because these are not vague prose. They are specific
  // legal claims -- a five-year wait, a 90/10 allocation, a minimum age of 14
  // -- and a hunter who reads an invented one acts on it. So a summary whose
  // body states a number the source page does not contain is held for review
  // instead. See summaryNumbersMissing: single digits are ignored, because a
  // lone "1" is on every page and proves nothing.
  for (const row of regulation_summaries) {
    const species_id = speciesByKey[row.species];
    if (!species_id || !row.body) { t.skipped++; continue; }
    const { data: current } = await admin.from('regulation_summaries').select('*')
      .eq('state_id', source.state_id).eq('species_id', species_id).maybeSingle();
    const payload = { state_id: source.state_id, species_id, body: row.body, source_id: source.id };

    const ungrounded = summaryNumbersMissing(row.body, text);
    const common = {
      source_id: source.id,
      extraction_run_id: runId,
      evidence: { quote: null, numbers_checked: text !== null, ungrounded_numbers: ungrounded },
      validation_errors: ungrounded.length
        ? [`states a figure the page does not contain: ${ungrounded.join(', ')}`]
        : [],
    };

    let reviewId: string | null = null;
    if (!current) {
      if (await pendingExists('regulation_summaries', null, { state_id: source.state_id, species_id })) { t.skipped++; continue; }
      reviewId = await proposeReturningId(t, 'created', { target_table: 'regulation_summaries', change_type: 'create', proposed_payload: payload, ...common });
    } else if (current.body !== row.body) {
      if (await pendingExists('regulation_summaries', current.id, {})) { t.skipped++; continue; }
      reviewId = await proposeReturningId(t, 'updated', { target_table: 'regulation_summaries', change_type: 'update', target_id: current.id, proposed_payload: payload, current_snapshot: current, ...common });
    } else { t.unchanged++; continue; }

    if (!reviewId) continue;
    if (ungrounded.length) {
      t.summaries_held++;
      if (t.summaries_held_reasons.length < 8) {
        t.summaries_held_reasons.push(`${row.species}: ${ungrounded.join(', ')}`);
      }
      continue;
    }
    // Scoped to summaries by the function itself -- it refuses every other
    // target_table, so this cannot become blanket auto-approval by accident.
    const { error: applyErr } = await admin.rpc('auto_apply_regulation_summary', { p_review_id: reviewId });
    if (applyErr) {
      // Left pending with the reason on the card, which is what a failed tap
      // does. Not counted as applied: a run that miscounts its own work is
      // how a broken apply path looks like a quiet one.
      t.summaries_held++;
      if (t.summaries_held_reasons.length < 8) {
        t.summaries_held_reasons.push(`${row.species}: auto-apply failed: ${applyErr.message}`);
      }
      continue;
    }
    t.summaries_auto++;
  }

  if (hash) {
    // Likewise: a dropped hash here means tomorrow pays for this page again.
    const { error: logErr } = await admin.from('source_fetch_log').insert({
      source_id: source.id, state_id: source.state_id, purpose: 'seasons',
      url: source.url, status: 'ok', content_hash: hash,
    });
    if (logErr) console.warn('[extract] could not log the read:', logErr.message);
  }

  return {
    source: source.agency_name,
    url: source.url,
    extracted: extracted.seasons.length + application_windows.length + regulation_summaries.length,
    summary_spans_dropped: summaries.length,
    ...t,
  };
}

Deno.serve(async (req) => {
  // The wall clock starts here, not at the top of the source loop: auth, the
  // body parse and the species read all spend from the same 150 seconds.
  const startedAt = Date.now();
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    if (!isServiceRole(token)) {
      return json({ error: 'forbidden: service role required' }, 403);
    }

    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const {
      sourceId, max, accuracy, state_code, season_year, gaps, draws, force, pursuit, probe, pages,
    } = body as {
      sourceId?: string; max?: number; accuracy?: boolean; state_code?: string; season_year?: number;
      pursuit?: string;
      /** Fetch and slice a source, report what it weighs, call no model. */
      probe?: boolean;
      /** Probe mode only: try THIS page range instead of the stored one.
       *  Choosing a range means weighing a few, and nothing should have to be
       *  written to a source row to find out what a span costs. */
      pages?: string;
      gaps?: boolean;
      /** Re-read only the application-deadline pages (sources.carries_draws). */
      draws?: boolean;
      /** Read a page again even if it has not changed -- for when the prompt
       *  or the parser changed and the same bytes would read differently. */
      force?: boolean;
    };

    // --- probe mode --------------------------------------------------------
    // Fetch a source, apply its slice, and report what the model WOULD be
    // sent. No model call, no writes, no last_extracted_at stamp.
    //
    // This exists because the two things that go wrong with a sliced source
    // are both invisible until money has been spent: a page range that no
    // longer matches a repaginated booklet, and a slice that is still over
    // the cap. Both throw here, for nothing, against the real document.
    //
    // It is also the only way to check a PDF source at all while the API
    // account is empty -- which is the state the fishing backlog is in, and
    // the reason the slicing could not otherwise be verified today.
    if (probe) {
      const id = String(sourceId ?? '').trim();
      if (!id) return json({ error: 'probe mode needs sourceId' }, 400);
      const { data: source, error } = await admin.from('sources')
        .select('*').eq('id', id).maybeSingle();
      if (error) return json({ error: `could not read source ${id}: ${error.message}` }, 500);
      if (!source) return json({ error: `unknown source ${id}` }, 404);
      // An explicit `pages` in the body wins, so a range can be weighed before
      // it is committed to the row. "" asks for the WHOLE document, which is
      // how you find out whether a slice is needed at all.
      const tryPages = typeof pages === 'string' ? (pages.trim() || null) : (source as any).slice_pages;
      try {
        const { doc, hash, blocks } = await fetchDocumentBlock((source as any).url, {
          from: (source as any).slice_from,
          to: (source as any).slice_to,
          pages: tryPages,
        }, (source as any).pdf_link_pattern);
        const isDoc = doc?.type === 'document';
        const b64 = isDoc ? String(doc.source.data) : '';
        const text = doc?.type === 'text' ? String(doc.text) : '';
        // Would tonight's run skip this page?
        //
        // Runs the SAME lookup the skip runs, so the part most likely to be
        // wrong -- the purpose, the column, the status filter -- is exercised
        // for nothing, against the real log. It is not a substitute for seeing
        // the skip fire; it is how the query gets checked while the API
        // account is empty and no extraction can happen at all.
        const logPurpose = (source as any).purpose === 'fishing_rules' ? 'fishing' : 'seasons';
        const { data: prevLog, error: prevLogErr } = await admin
          .from('source_fetch_log')
          .select('content_hash, status, fetched_at')
          .eq('purpose', logPurpose)
          .eq('url', (source as any).url)
          .in('status', ['ok', 'unchanged'])
          .order('fetched_at', { ascending: false })
          .limit(1);
        const lastHash = prevLogErr ? null : (prevLog?.[0]?.content_hash ?? null);
        return json({
          probe: true,
          url: (source as any).url,
          agency: (source as any).agency_name,
          purpose: (source as any).purpose,
          slice_pages: tryPages ?? null,
          slice_pages_stored: (source as any).slice_pages ?? null,
          slice_from: (source as any).slice_from ?? null,
          slice_to: (source as any).slice_to ?? null,
          pdf_link_pattern: (source as any).pdf_link_pattern ?? null,
          kind: isDoc ? 'pdf' : 'text',
          // base64 is 4 bytes per 3, so this is what the request will carry.
          bytes_sent: isDoc ? b64.length : text.length,
          pdf_bytes: isDoc ? Math.floor(b64.length * 3 / 4) : null,
          text_chars: isDoc ? null : text.length,
          blocks: blocks?.length ?? null,
          content_hash: hash,
          log_purpose: logPurpose,
          last_hash: lastHash,
          last_read_at: prevLogErr ? null : (prevLog?.[0]?.fetched_at ?? null),
          // null means the lookup itself failed, which is NOT "the page is
          // new" -- the skip reads the page in that case rather than guess.
          would_skip: prevLogErr ? null : (lastHash !== null && lastHash === hash),
          log_lookup_error: prevLogErr ? prevLogErr.message : null,
          // The first of the text is where an HTML source states its
          // edition, and a stale edition is the other way a source goes
          // quietly wrong. NOT available for a PDF: a PDF goes to the model
          // as a document block, so there is no text here to read and this is
          // null. Read a PDF's edition by opening the file.
          head: (isDoc ? '' : text).slice(0, 600) || null,
          wall_ms: Date.now() - startedAt,
        });
      } catch (err) {
        // Reported as a 200 with ok:false -- a probe that found the problem it
        // exists to find did its job, and a 500 would read as the probe itself
        // being broken.
        return json({
          probe: true,
          ok: false,
          url: (source as any).url,
          slice_pages: tryPages ?? null,
          slice_pages_stored: (source as any).slice_pages ?? null,
          error: err instanceof Error ? err.message : String(err),
          wall_ms: Date.now() - startedAt,
        });
      }
    }

    // --- accuracy mode -----------------------------------------------------
    // Grade the extractor against hand-verified data for one state. Writes
    // NOTHING: no review_queue rows, no last_extracted_at stamps. This is the
    // gate a new state has to pass before we trust the pipeline on it.
    if (accuracy) {
      const code = String(state_code ?? '').trim().toUpperCase();
      if (!code) return json({ error: 'accuracy mode needs state_code' }, 400);
      // Refuse rather than answer wrongly. Everything below builds the HUNTING
      // catalog and schema and compares against the `seasons` table, so a
      // fishing request would hand the model the wrong vocabulary, read the
      // page against the wrong schema, and then grade the result against rows
      // that do not exist -- reporting a confident number that measures
      // nothing. Fishing has its own grader, with a hand-checked gold set.
      if (pursuit === 'fishing') {
        return json({
          error: 'accuracy mode is hunting-only; it compares against `seasons`. '
            + 'Grade fishing with scripts/grade_fishing.py, which scores recall, '
            + 'precision and calibration against the hand-checked Georgia rules.',
        }, 400);
      }
      const { data: state } = await admin.from('states').select('id,name').eq('code', code).maybeSingle();
      if (!state) return json({ error: `unknown state ${code}` }, 404);

      const { data: species } = await admin.from('species').select('id, key, name')
        .eq('pursuit', pursuit === 'fishing' ? 'fishing' : 'hunting').order('sort_order');
      const catalog = speciesCatalog((species ?? []) as { key: string; name: string }[]);
      const schema = extractionSchema((species ?? []).map((s: any) => s.key));
      const keyById = Object.fromEntries((species ?? []).map((s: any) => [s.id, s.key]));
      const nameByKey = Object.fromEntries((species ?? []).map((s: any) => [s.key, s.name]));
      const accVocab = Object.values(nameByKey) as string[];

      const { data: srcs } = await admin.from('sources').select('*')
        .eq('state_id', (state as any).id).limit(Math.min(Math.max(max ?? 3, 1), 10));
      if (!srcs?.length) return json({ error: `no sources for ${code}` }, 404);

      const extracted: any[] = [];
      const errors: string[] = [];
      for (const source of srcs) {
        try {
          const { doc, blocks } = await fetchDocumentBlock(source.url);
          const accText = doc?.type === 'text' ? (doc.text as string) : null;
          const out = await extract(doc, source.agency_name, catalog, schema);
          // Same guards as the live path, so a preview grades what would
          // actually be written rather than the raw read. That includes the
          // grounding: scoring this preview with the ungrounded scorer while
          // the live path grounds would make the accuracy report measure a
          // pipeline we no longer run -- and accuracy mode is the gate a new
          // state has to pass, so a number that flatters the old gate is worse
          // than no number.
          for (const row of dropSummarySpans(out.seasons).kept) {
            const v = validateSeason(row);
            const g = groundSeason(
              blocks,
              accText,
              blankToNull((row.evidence as { quote?: string } | null)?.quote ?? null),
              seasonGroundingName(nameByKey[row.species] ?? row.species, row.method),
              v.dates.open,
              v.dates.close,
              accVocab,
              nameByKey[row.species] ?? null,
            );
            extracted.push({
              ...row,
              open_date: v.dates.open,
              close_date: v.dates.close,
              zone: row.zone ?? 'Statewide',
              _confidence: scoreSeasonConfidence(row, v, g),
              _errors: v.errors,
            });
          }
        } catch (e) {
          errors.push(`${source.url}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }

      let cur = admin.from('seasons')
        .select('id,method,label,season_year,open_date,close_date,species_id,zone:zones(name)')
        .eq('state_id', (state as any).id).eq('status', 'published');
      if (season_year) cur = cur.eq('season_year', season_year);
      const { data: currentRows } = await cur.limit(1000);

      const current = (currentRows ?? []).map((r: any) => ({
        id: r.id,
        species: keyById[r.species_id] ?? r.species_id,
        zone: r.zone?.name ?? 'Statewide',
        method: r.method,
        label: r.label,
        season_year: r.season_year,
        open_date: r.open_date,
        close_date: r.close_date,
      }));

      const report = accuracyReport(extracted, current);
      const lowConfidence = extracted.filter((r) => r._confidence < LOW_CONFIDENCE).length;

      return json({
        mode: 'accuracy',
        state: (state as any).name,
        season_year: season_year ?? 'all published',
        sources_read: srcs.length,
        source_errors: errors,
        low_confidence_rows: lowConfidence,
        ...report,
        wrote_nothing: true,
      });
    }

    // Pick the source(s) to process.
    let sources: any[] = [];
    if (sourceId) {
      // Report what actually went wrong.
      //
      // This discarded its error and treated an empty result as a missing row,
      // so on 2026-11-21 a re-read of a North Carolina source that plainly
      // exists came back 404 "no source with a state_id to process" -- a
      // default that reads as data, and the worst defect class in this
      // pipeline. A row that is genuinely absent and a query that failed are
      // not the same answer and must not share one.
      const { data, error } = await admin.from('sources').select('*').eq('id', sourceId)
        .maybeSingle();
      if (error) {
        return json({ error: `could not read source ${sourceId}: ${error.message}` }, 500);
      }
      if (!data) return json({ error: `no source with id ${sourceId}` }, 404);
      sources = [data];
    } else if (gaps) {
      // Gap mode: go where the holes are instead of round-robin.
      //
      // Round-robin reads every source every ~2.5 weeks whether or not anything
      // is missing from it, which is why duck in WV could sit empty through the
      // whole season — its turn simply hadn't come up. coverage-watch has
      // already worked out which pairs are actually broken and which source
      // answers each one; this follows that list, worst first.
      const { data: rows, error: gapErr } = await admin.from('coverage_gaps')
        .select('source_id, priority')
        .in('kind', ['stale_in_season', 'never_covered'])
        .not('source_id', 'is', null);
      if (gapErr) return json({ error: `could not read coverage_gaps: ${gapErr.message}` }, 500);

      // Several gaps usually point at one source; read it once, at its worst.
      const prio = worstPriorityBySource(
        (rows ?? []) as { source_id?: string | null; priority?: number | null }[],
      );

      if (prio.size) {
        const { data, error: srcErr } = await admin.from('sources').select('*').in('id', [...prio.keys()]);
        if (srcErr) return json({ error: `could not read the gap sources: ${srcErr.message}` }, 500);
        // Worst gap first, then the stalest -- see _shared/gap_order.ts for why
        // priority on its own would re-read the same eight sources for ever.
        sources = orderGapSources(
          (data ?? []) as { id: string; last_extracted_at?: string | null }[],
          prio,
          max ?? 3,
        );
      }

      if (sources.length === 0) {
        return json({ ok: true, mode: 'gaps', sources: 0, results: [], note: 'no actionable gaps with a source' });
      }
    } else if (draws) {
      // --- draws mode ------------------------------------------------------
      // Re-read the application-deadline pages, stalest first.
      //
      // These pages cannot reach the queue any other way. Gap mode is driven by
      // coverage_gaps, which counts state × species SEASON rows; a state whose
      // seasons are all published carries no gap, so its draw page is never
      // picked however stale it is. The round-robin below would reach it, but
      // nothing runs the round-robin -- the only nightly cron asks for gaps.
      //
      // The result: every western deadline page sat unread since July 2026,
      // and the 2027 windows that the January draw season turns on were not in
      // the database at all.
      const { data, error: drawErr } = await admin.from('sources').select('*')
        .not('state_id', 'is', null)
        .eq('purpose', 'seasons')
        .eq('carries_draws', true);
      if (drawErr) return json({ error: `could not read the draw sources: ${drawErr.message}` }, 500);
      sources = orderDrawSources(
        (data ?? []) as { id: string; last_extracted_at?: string | null }[],
        max ?? 3,
      );
      if (sources.length === 0) {
        return json({ ok: true, mode: 'draws', sources: 0, results: [], note: 'no source flagged carries_draws' });
      }
    } else {
      // Round-robin: the stalest sources first, so hourly cron cycles through all.
      //
      // The purpose filter matters: `sources` also holds the agencies' leftover
      // and over-the-counter tag pages, which ingest-leftover-tags owns. Without
      // it the round-robin would hand a licence-sale page to the season
      // extractor and it would propose nonsense into review_queue every night.
      //
      // Which purpose depends on the pursuit -- see sourcePurposeFor. Hard-coded
      // as 'seasons' this was the only sweep fishing could have used, and it
      // excluded every fishing page by construction.
      const { data } = await admin.from('sources').select('*')
        .not('state_id', 'is', null)
        .eq('purpose', sourcePurposeFor(pursuit))
        .order('last_extracted_at', { ascending: true, nullsFirst: true })
        .limit(Math.min(Math.max(max ?? 1, 1), 25));
      sources = data ?? [];
    }
    if (sources.length === 0) {
      return json({ error: 'no source due for reading matched this request' }, 404);
    }

    // Which pursuit's species this run may propose.
    //
    // The model is handed a species list and told to use only those keys, so
    // this list IS the vocabulary of the run. Leaving fishing species in it
    // would let a hunting page be read as proposing fish -- and, more
    // immediately, it bloats the prompt of every nightly run with fifty-six
    // irrelevant options.
    //
    // Server-side code runs as the service role and bypasses the RLS policy
    // that hides fishing species from clients, so this filter is the only
    // thing standing between the two pursuits here.
    const forPursuit = pursuit === 'fishing' ? 'fishing' : 'hunting';

    const runId = crypto.randomUUID();
    const { data: species } = await admin.from('species').select('id, key, name')
        .eq('pursuit', forPursuit).order('sort_order');
    const speciesByKey = Object.fromEntries((species ?? []).map((s: any) => [s.key, s.id]));
    const speciesNameByKey = Object.fromEntries((species ?? []).map((s: any) => [s.key, s.name]));
const keys = (species ?? []).map((s: any) => s.key);
    const catalog = forPursuit === 'fishing'
      ? fishingSpeciesCatalog((species ?? []) as { key: string; name: string }[])
      : speciesCatalog((species ?? []) as { key: string; name: string }[]);
    const schema = forPursuit === 'fishing' ? fishingSchema(keys) : extractionSchema(keys);

    // Process sequentially; isolate per-source errors so one bad source doesn't
    // abort the whole run.
    //
    // And stop before the wall clock stops us. `max` is what the caller wants,
    // not what the night can carry -- see _shared/time_budget.ts for the run
    // that asked for eight, read two, and recorded a third it never opened.
    const results = [];
    let longestMs: number | null = null;
    let stoppedForTime = 0;
    // Set when the run gave up because the failure was ours, not a page's.
    let abortedFor: string | null = null;
    for (const source of sources) {
      if (!timeForAnother(Date.now() - startedAt, longestMs)) {
        stoppedForTime = sources.length - results.length;
        break;
      }
      const t0 = Date.now();
      try {
        results.push(forPursuit === 'fishing'
          ? await processFishingSource(source, runId, speciesByKey, catalog, schema, force === true)
          : await processSource(source, runId, speciesByKey, speciesNameByKey, catalog, schema, force === true));
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (isOurFailure(msg)) {
          // Not this page's fault, so the stamp written before the read is a
          // lie -- put back whatever it said when the run started. Then stop:
          // every remaining source would fail the same way, and marching
          // through the queue to stamp each one is how a billing outage comes
          // to look like a completed sweep. See _shared/failure_kind.ts.
          await admin.from('sources')
            .update({ last_extracted_at: source.last_extracted_at ?? null })
            .eq('id', source.id);
          results.push({
            source: source.agency_name, url: source.url, error: msg,
            stamp_restored: true,
          });
          abortedFor = msg;
          break;
        }
        await admin.from('sources').update({ last_extracted_at: new Date().toISOString() }).eq('id', source.id);
        results.push({ source: source.agency_name, url: source.url, error: msg });
      }
      const took = Date.now() - t0;
      longestMs = longestMs === null ? took : Math.max(longestMs, took);
    }

    return json({
      ok: true,
      run_id: runId,
      sources: results.length,
      // Never silently: a run that was asked for eight and did two says so.
      asked_for: sources.length,
      unread_out_of_time: stoppedForTime,
      // A run that stopped because OUR side broke says so here, and reports
      // the sources it never touched -- none of which are stamped as read.
      aborted_for: abortedFor,
      unread_after_abort: abortedFor ? sources.length - results.length : 0,
      // Hoisted out of the per-source tallies: a night that lost proposals has
      // to say so in the first line of the response, not the twelfth.
      proposals_lost: results.reduce((n, r) => n + Number((r as { lost?: number }).lost ?? 0), 0),
      elapsed_ms: Date.now() - startedAt,
      results,
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
