// ── Pin the clock: the one helper every dated suite uses (builder item 421) ───────
//   import { pinClock, PINNED_NOW, daysFrom } from './clock.mjs';
//   const restore = pinClock('2026-11-22T18:00:00Z');   // or pinClock() for PINNED_NOW
//   try { …the dated checks… } finally { restore(); }
//
// Tests tied to today's date broke main three times in November 2026: a fixture dated
// Nov 15 went stale at midnight, a "six days ago" label flipped between 15:00 and 16:00
// UTC, and three suites read the real clock beside code that waits for 9 am Pacific. A
// suite that holds a calendar date and reads the clock must hold the clock still too, so
// its checks mean the same thing on every day it runs. tests/presence/clock_rule_test.mjs
// enforces it: a suite with a date in it reads the clock only through this file.
//
// pinClock swaps the global Date for one whose "now" stands still (new Date(), Date.now()
// and Date() all answer the pinned moment; every other use of Date is unchanged), so the
// code under test sees the same moment without being changed for the test. It returns
// the function that puts the real clock back. withClock runs a function on the pinned
// clock and puts it back even when the function throws.

/** The moment dated suites use unless they need another: a Sunday afternoon, Pacific. */
export const PINNED_NOW = '2026-11-22T18:00:00Z';

/** Builder item 736 (Dec 13): the evening moment. 7:30 pm on Monday Nov 30 in Burbank, when it is
 *  already Tuesday Dec 1 in London: the studio's day and London's differ, and a month ends between
 *  them. PINNED_NOW stands at 10 am Pacific, the same calendar day as London, so no suite pinned
 *  there could catch a "London's day" bug (the quiet-deal nudge, "Stripe this month", blog dates). */
export const PINNED_EVENING = '2026-12-01T03:30:00Z';

/** The studio's zone in the fixtures: Burbank. */
export const STUDIO_ZONE = 'America/Los_Angeles';

const RealDate = globalThis.Date;
let pins = 0;

// PINNED_AT=evening (builder item 736): the suite's first pinned moment moves to 7:30 pm Pacific on
// its own Pacific day, and every later pin moves by the same amount, so the gaps between them stay
// as written ("a minute later", "the next day"). The suite's fixtures still stand on the same studio
// day, so a suite that passes at 10 am must pass at 7:30 pm, when London has moved on to the next
// day; if it fails only here, code read London's day where it meant the studio's. ci.yml runs the
// money, nudge, booking and blog suites this way (scripts/evening-suites.txt) beside the sweep.
const EVENING = (globalThis.Deno?.env.get('PINNED_AT') || '') === 'evening';
let eveningShift = null;

/** The moment 7:30 pm Pacific on the Pacific day of `ms` (standard or summer time). */
export function pacificEvening(ms) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: STUDIO_ZONE }).format(new RealDate(ms));
  const at = new Intl.DateTimeFormat('en-CA', { timeZone: STUDIO_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (const offset of [8, 7]) {
    const t = RealDate.parse(`${day}T19:30:00Z`) + offset * 3_600_000;
    if (at.format(new RealDate(t)).replace(',', '') === `${day} 19:30`) return t;
  }
  throw new Error(`pacificEvening: no 7:30 pm on ${day}`);
}

/** Pins "now" at `at` (an ISO string, a Date or milliseconds). Returns the undo.
 *  With { ticking: true } "now" starts at `at` and moves on with the real clock: for a suite
 *  that waits on Date.now(), where a clock standing still would turn a missed wait into a hang. */
export function pinClock(at = PINNED_NOW, { ticking = false } = {}) {
  const given = at instanceof RealDate ? at.getTime() : typeof at === 'number' ? at : RealDate.parse(at);
  if (!Number.isFinite(given)) throw new Error(`pinClock: "${at}" isn't a moment`);
  if (EVENING && eveningShift === null) eveningShift = pacificEvening(given) - given;
  const ms = EVENING ? given + eveningShift : given;
  const started = RealDate.now();
  const now = () => (ticking ? ms + (RealDate.now() - started) : ms);
  const Previous = globalThis.Date;
  class PinnedDate extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(now()); }
    static now() { return now(); }
    // A date made before the pin (or by the real Date) is still a Date to the code under test.
    static [Symbol.hasInstance](x) { return x instanceof RealDate; }
  }
  // Date() called without new gives a string, as the real one does.
  const Pinned = new Proxy(PinnedDate, { apply: () => new RealDate(now()).toString() });
  globalThis.Date = Pinned;
  pins++;
  let undone = false;
  return function restore() {
    if (undone) return;
    undone = true;
    pins--;
    globalThis.Date = Previous;
  };
}

/** Runs fn on a pinned clock; the real clock comes back even if fn throws. */
export async function withClock(at, fn) {
  const restore = pinClock(at);
  try { return await fn(); } finally { restore(); }
}

/** The ISO moment `days` after `from` (negative for before): fixtures say "3 days ago" with this. */
export function daysFrom(from, days) {
  const base = from instanceof RealDate ? from.getTime() : typeof from === 'number' ? from : RealDate.parse(from);
  return new RealDate(base + days * 86_400_000).toISOString();
}

/** True while some suite holds the clock (for the rule test's own checks). */
export const clockPinned = () => pins > 0;
