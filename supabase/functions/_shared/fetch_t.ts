// ── Every call out of the server has a time limit (builder item 726, Dec 13 review) ──────────
// Item 401 gave the database calls a 10-second limit (lib/db.ts DB_TIMEOUT_MS), but about 80 calls to
// outside services had none: Google's tokens and reports, DNS, the host, fonts at publish, the domain
// seller, the Stripe webhook's own calls. One slow service could hang a request, or the 15-minute run
// with every chore after it. fetchT is fetch with a time limit: the caller's own signal still works,
// and the call gives up after `ms` (an AbortSignal "TimeoutError", which a caller's catch takes as a
// failed call). tests/presence/outside_calls_726_test.mjs fails on a new call out with no limit.
export const OUTSIDE_TIMEOUT_MS = 10_000;

/** fetch, given up after `ms`. */
export function fetchT(input: string | URL | Request, init: RequestInit = {}, ms: number = OUTSIDE_TIMEOUT_MS): Promise<Response> {
  const limit = AbortSignal.timeout(Math.max(1, Math.floor(ms)));
  const signal = init.signal ? AbortSignal.any([init.signal, limit]) : limit;
  return fetch(input, { ...init, signal });
}
