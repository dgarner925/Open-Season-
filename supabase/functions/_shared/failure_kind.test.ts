import { describe, expect, it } from 'vitest';
import { isOurFailure } from './failure_kind';

// The literal body returned 12 times on 2026-12-03, one per fishing source,
// in 5.2 seconds. Every one of those sources was stamped as read.
const REAL =
  'anthropic 400: {"type":"error","error":{"type":"invalid_request_error",' +
  '"message":"Your credit balance is too low to access the Anthropic API. ' +
  'Please go to Plans & Billing to upgrade or purchase credits."},' +
  '"request_id":"req_011ChfYLw9ht633v2yHAdwYg"}';

describe('isOurFailure -- whose fault, so the stamp can tell the truth', () => {
  it('CATCHES the billing error that marked twelve unread sources as read', () => {
    expect(isOurFailure(REAL)).toBe(true);
  });

  it('catches our credentials and our capacity', () => {
    for (const m of [
      'anthropic 401: {"error":{"type":"authentication_error"}}',
      'anthropic 403: {"error":{"type":"permission_error"}}',
      'invalid x-api-key',
      'ANTHROPIC_API_KEY is not set',
      'anthropic 429: {"error":{"type":"rate_limit_error"}}',
      'anthropic 529: {"error":{"type":"overloaded_error"}}',
      'anthropic 503: upstream unavailable',
    ]) {
      expect(isOurFailure(m), m).toBe(true);
    }
  });

  it('leaves the page to carry its own failures', () => {
    // These must keep stamping. A page that cannot be fetched or parsed has to
    // advance the sweep, or one bad source stalls the queue for ever -- which
    // is the whole reason the stamp is written before the read.
    for (const m of [
      'fetch failed: 503 from tpwd.texas.gov',
      '404 Not Found',
      'the request timed out after 150000ms',
      'no text block in the document',
      'Unexpected token < in JSON at position 0',
      'target_table check constraint violated',
    ]) {
      expect(isOurFailure(m), m).toBe(false);
    }
  });

  it('does NOT blame itself for a page too big to send', () => {
    // A 400 can mean "your card declined" or "that prompt is too long". The
    // second is a property of the page, and restoring its stamp would put an
    // unreadable page back at the head of the queue every single night.
    for (const m of [
      'anthropic 400: {"error":{"message":"prompt is too long: 250000 tokens > 200000"}}',
      'anthropic 413: request_too_large',
      'context length exceeded',
    ]) {
      expect(isOurFailure(m), m).toBe(false);
    }
  });

  it('reads a mixed message as the page\u2019s fault', () => {
    // Wrongly blaming the page costs one source a re-read tomorrow. Wrongly
    // blaming ourselves costs a sweep that never advances. Only one of those
    // is recoverable by waiting, so ambiguity resolves to the page.
    expect(isOurFailure('billing ok, but the prompt is too long')).toBe(false);
  });

  it('has no opinion with nothing to read', () => {
    expect(isOurFailure(null)).toBe(false);
    expect(isOurFailure(undefined)).toBe(false);
    expect(isOurFailure('')).toBe(false);
  });
});
