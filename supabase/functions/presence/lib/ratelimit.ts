// ── Fixed-window rate limiter (Phase S / FD-M2) ─────────────────────────────
// Wraps the durable, table-backed rate_hit() RPC (migration 0008) — a fixed-window
// counter keyed by an opaque bucket string, shared across function instances (an
// in-memory counter would reset every cold start). Fail-OPEN: if the limiter
// itself errors, the request proceeds (availability > perfect throttling for a
// public form). The presence function had NO throttling on its public write
// routes before this; this closes that abuse surface without new infrastructure.
import { svc } from './db.ts';
import { hostIp } from './host_ip.ts';

/** The caller's address, as the host reports it (builder item 639): cf-connecting-ip, else
 *  x-real-ip, one value (lib/host_ip.ts). It was the first entry of x-forwarded-for, a line the
 *  caller can write, so whether a limit could be stepped around by writing a new one each time
 *  rested on the gateway replacing that line (it did in an Oct 26 2026 probe); the host's own
 *  report needs no such trust. 'unknown' when the host reported neither (a local test), so a
 *  bucket name is never empty. Through the app's /api (item 405) every caller is the host's
 *  address, so a route limited per caller is never read that way. */
export function clientIp(req: Request): string {
  return hostIp(req) || 'unknown';
}

// ── Items 279 and 467: the limiter never keeps a visitor's address. A bucket is stored with its
// leading plain words and ids as written (what is being limited: `book:types`, `intake_get:<site>`)
// and one scrambled code in place of everything after them: a keyed hash of the whole bucket and
// the window it counts in. So the same visitor still counts in one row for the window, and an
// address, an email or a link's token is never kept, wherever a caller put it in the bucket.
// Item 279 scrambled only buckets marked `:ip:`, and 19 others kept the address as typed for a
// day; five of those run on client websites, whose privacy page says it is never kept (item 467).
// The key is the same secret the visit counter scrambles with (routes/collect.ts VISITS_SALT),
// or a fixed one where none is set. ──
const IP_SALT = Deno.env.get('VISITS_SALT') || Deno.env.get('APPROVAL_SECRET') || 'presence-visits';
/** fnv1a-64 of a string, as 16 hex characters. Pure. */
function fnv64(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0xcbf29ce4;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0; h2 = Math.imul(h2 ^ c, 0x01000193) >>> 0; }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}
/** A part of a bucket the table may show as written: a short lowercase word (letters, `_` and
 *  `-`, with at least one letter after f, so no hex, no group of an IPv6 address and no link
 *  token passes for one) or an id in the uuid form. Neither can hold an address or an email. */
const SHOWN = /^(?:(?=[a-z_-]*[g-z])[a-z][a-z_-]{0,23}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
/** What the limiter stores for `bucket` in the window that starts at `window`: up to four
 *  leading parts it may show, then one code for the rest. `book:types:203.0.113.9` →
 *  `book:types:<16 hex>`, `backup:email:a@b.example` → `backup:email:<16 hex>`. A bucket made only
 *  of parts it may show (`survey:day`) is kept as it is; one that starts with anything else is
 *  `limit:<16 hex>`. Pure given the salt. */
export function storedBucket(bucket: string, window: string, salt = IP_SALT): string {
  const parts = bucket.split(':');
  let shown = 0;
  while (shown < parts.length && shown < 4 && SHOWN.test(parts[shown])) shown++;
  if (shown === parts.length) return bucket;
  return `${shown ? parts.slice(0, shown).join(':') : 'limit'}:${fnv64(`${salt}|${window}|${bucket}`)}`;
}

/** The moment a fixed-window bucket's row is filed under (ISO): the window's start for a window
 *  of a day or less, its END for a longer one. The daily clean-up (ops/retention.ts) deletes
 *  rows filed more than a day ago. A longer window filed under its start lost its count after a
 *  day, so the review ask's once-a-month limit held for one day and the same customer could be
 *  asked again the next (builder item 518). Filed under its end, a row is kept until a day after
 *  its window is over, whatever its length; all hits in one window still share one row. */
export function windowFiledAt(windowSec: number, nowMs = Date.now()): string {
  const ms = windowSec * 1000;
  const start = Math.floor(nowMs / ms) * ms;
  return new Date(windowSec > 86_400 ? start + ms : start).toISOString();
}

/** Builder item 735: a limit whose words say "today … tomorrow" counts the business's own day. The windows above turn at midnight in
 *  London, 4 PM in Burbank, so "try again tomorrow" came true that same afternoon and was still untrue the next morning. Its row is
 *  filed under the moment the day ends where `daySite` is; when that clock can't be read, the limit keeps London's day. */
async function filedAt(windowSec: number, nowMs: number, daySite?: string): Promise<string> {
  if (daySite) {
    try {
      const [{ studioZone, STUDIO_DEFAULT_TZ }, { todayIn }, { dayEndIn }] = await Promise.all([import('./studio_clock.ts'), import('./special_dates.ts'), import('./content_window.ts')]);
      const tz = (await studioZone(daySite)) || STUDIO_DEFAULT_TZ;
      return dayEndIn(todayIn(new Date(nowMs).toISOString(), tz), tz);
    } catch { /* London's day, below */ }
  }
  return windowFiledAt(windowSec, nowMs);
}

/** Returns true if the hit is ALLOWED, false if the bucket is over `max` in this
 *  window. Fail-open on any limiter error. `bucket` is a stable key naming what is
 *  limited first (e.g. `forms:<ip>` or `forms:<siteId>:<ip>`); it is stored
 *  scrambled (storedBucket), never as written. `daySite`: the site whose own day
 *  this counts, for a limit that tells the person "today" or "tomorrow" (filedAt). */
export async function rateAllow(bucket: string, max: number, windowSec: number, daySite?: string): Promise<boolean> {
  return (await rateCheck(bucket, max, windowSec, daySite)) !== 'over';   // fail open: 'down' allows
}

/** Builder 694: the same hit, saying which of three it was: 'ok' under the cap, 'over' past it,
 *  'down' when the limiter couldn't be asked. A guard that must not fail open (the emailed sign-in
 *  code's sends) refuses on 'down'; everything else uses rateAllow. */
export async function rateCheck(bucket: string, max: number, windowSec: number, daySite?: string): Promise<'ok' | 'over' | 'down'> {
  try {
    const window = await filedAt(windowSec, Date.now(), daySite);
    const r = await svc('rpc/rate_hit', {
      method: 'POST',
      body: JSON.stringify({ p_bucket: storedBucket(bucket, window), p_window: window, p_max: max }),
    });
    // rate_hit returns a bare boolean; PostgREST wraps it as the body.
    if (!r.ok) return 'down';
    return r.json === false ? 'over' : r.json === true ? 'ok' : 'down';
  } catch {
    return 'down';
  }
}

/** Builder 708 (review L14 #5): give a single-use allowance back, for a send that didn't go (a bucket
 *  whose max is 1: its row is the one hit). Best-effort. */
export async function rateGiveBack(bucket: string, windowSec: number, nowMs = Date.now(), daySite?: string): Promise<void> {
  try {
    const window = await filedAt(windowSec, nowMs, daySite);
    await svc(`rate_limit_state?bucket_key=eq.${encodeURIComponent(storedBucket(bucket, window))}&window_start=eq.${encodeURIComponent(window)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  } catch { /* the window ends on its own */ }
}

/** Item 209 (review file 06, finding 88): two limits in one call, as rateAllow(first)
 *  then rateAllow(second) would: the second is counted only when the first allows the
 *  hit, so a sender over its own limit never uses up the second one. One trip to the
 *  database (rate_hit_both, migration 0206) instead of two in a row; before 0206, the
 *  two calls. Fail-open, like rateAllow. */
export async function rateAllowBoth(first: { bucket: string; max: number }, second: { bucket: string; max: number }, windowSec: number): Promise<boolean> {
  try {
    const window = windowFiledAt(windowSec);
    const r = await svc('rpc/rate_hit_both', {
      method: 'POST',
      body: JSON.stringify({ p_first: storedBucket(first.bucket, window), p_first_max: first.max, p_second: storedBucket(second.bucket, window), p_second_max: second.max, p_window: window }),
    });
    if (r.ok) return r.json === true || r.json === null;
    if (r.status !== 404) return true;             // limiter unavailable → allow
  } catch {
    return true;                                   // fail open
  }
  return (await rateAllow(first.bucket, first.max, windowSec)) && (await rateAllow(second.bucket, second.max, windowSec));
}

/** Standard 429 body — calm, honest, matches the platform's voice. */
export function tooMany(cors: Record<string, string>, retryAfterSec = 60): Response {
  return new Response(JSON.stringify({ error: 'rate_limited', message: 'That’s a lot of requests in a short time — please wait a minute and try again.' }), {
    status: 429,
    headers: { ...cors, 'Content-Type': 'application/json', 'Retry-After': String(retryAfterSec) },
  });
}
