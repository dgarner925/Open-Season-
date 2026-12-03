/**
 * Whose fault was this failure: the page's, or ours?
 *
 * `last_extracted_at` is stamped BEFORE a source is read, deliberately. A page
 * can kill the worker outright -- a huge PDF hitting the memory limit, a slow
 * site hitting the 150s wall clock -- and a dead worker runs no catch block, so
 * a stamp written afterwards would never be written at all and the same poison
 * source would be re-picked for ever. Stamping first is what keeps the sweep
 * moving.
 *
 * The cost is that the stamp cannot tell the two failures apart. On 2026-12-03
 * the Anthropic credit balance ran out and all twelve fishing sources for TX,
 * MO, VA, NC and OK failed in 5.2 seconds with the same billing error. Every
 * one was recorded as read. Nothing had been read. The gap stays open and the
 * ledger says we looked -- the worst shape a failure takes here, because a
 * default that reads as data survives review.
 *
 * So: when the failure is OURS, the stamp is a lie and gets put back, and the
 * run stops rather than marching through the queue repeating it. When the
 * failure belongs to the page, nothing changes -- the stamp stands and the
 * sweep advances, exactly as before.
 *
 * Matched on the message, never on the status code. A 400 from the model can
 * mean "your card declined" (ours) or "that prompt is too long" (the page's),
 * and treating the status as the signal would put a genuinely unreadable page
 * back in the queue for ever.
 *
 * Pure TypeScript on purpose -- no Deno or Node APIs -- so the Edge Function
 * and the Vitest suite can both import it.
 */

/**
 * Signals that the model provider, or our account with it, is the problem.
 * Nothing about the page would change the outcome, so re-reading it tomorrow
 * is exactly the right thing to do.
 */
const OURS = [
  // Billing. The one that actually happened.
  'credit balance',
  'insufficient_quota',
  'billing',
  // Our credentials, or the lack of them.
  'authentication_error',
  'permission_error',
  'invalid x-api-key',
  'anthropic_api_key',
  'anthropic 401',
  'anthropic 403',
  // Capacity. Ours to retry, not the page's to fix.
  'rate_limit_error',
  'overloaded_error',
  'anthropic 429',
  'anthropic 500',
  'anthropic 502',
  'anthropic 503',
  'anthropic 529',
];

/**
 * Signals that look like ours but are not. A prompt too long for the model is
 * a property of the page we fed it, and a page that cannot fit must not be put
 * back in the queue to be refused again every night.
 *
 * Checked first, so a message carrying both reads as the page's fault. That is
 * the safe direction: wrongly blaming the page costs one source a re-read,
 * wrongly blaming ourselves costs an unstalled sweep.
 */
const NOT_OURS = [
  'prompt is too long',
  'context length',
  'too many tokens',
  'max_tokens',
  'request_too_large',
];

export function isOurFailure(message: string | null | undefined): boolean {
  if (!message) return false;
  const m = message.toLowerCase();
  if (NOT_OURS.some((s) => m.includes(s))) return false;
  return OURS.some((s) => m.includes(s));
}
