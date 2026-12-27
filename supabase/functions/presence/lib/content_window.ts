// ── Auto-expiring content — per-item show-from / show-until window ────────────
// A calm, opt-in scheduling window an owner can put on any home-page section: a
// holiday-hours notice, a limited-time special, a seasonal banner, an event post.
// The owner sets "show from → until" once and the section auto-appears and
// auto-retires — no manual publish at the boundary.
//
// This module is PURE (no I/O, no clock, no randomness): it validates/normalizes
// a window and answers "is this visible at instant T?". The render engine filters
// sections against snapshot.created_at (the deterministic publish clock — the exact
// same posture as the announcement bar's expiry, generalized to every block), and
// the boundary-republish sweep (ops/scheduler.ts) uses visibilityChanged to detect
// when a live site has a section crossing a boundary and needs re-emitting.
//
// Semantics (the ONE definition of "showing now"): from ≤ now < until.
//   • open-ended is allowed (only-from, or only-until, or neither = always show)
//   • an incoherent window (from > until) is REJECTED → treated as hidden (fail
//     safe: a fat-fingered schedule shows nothing rather than showing forever)
//   • builder item 851: a whole day is the day in the BUSINESS'S OWN time zone. The editor saves whole
//     days, kept as London's start or end of that day (below); read as they stood, a section "until"
//     today came down at 4 PM in Burbank, and one "from" tomorrow went up then. Every caller that knows
//     the site passes its zone (siteZone); an exact time is itself in any zone
// Comparison is plain lexicographic string compare — safe because every bound is
// normalized here to a canonical UTC ISO instant, and snapshot.created_at is too.

import { wallToUtc } from './zoned_time.ts';

export interface ContentWindow { show_from?: string; show_until?: string }

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
// Accept a date, or a date+time with optional seconds/millis and optional zone.
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/;

/** A plausible calendar date (rejects 2026-13-40). Pure. */
function plausibleDate(y: number, mo: number, d: number): boolean {
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y >= 1970 && y <= 9999;
}

/** Normalize an owner-entered date/datetime to a canonical UTC ISO instant, or
 *  undefined when it isn't a usable date. Date-only inputs snap to a day boundary:
 *  a `from` date → that day's START (00:00:00.000Z); an `until` date → that day's
 *  END (23:59:59.999Z), so "show until Jul 14" keeps the section up THROUGH the
 *  14th (inclusive-day), which is what an owner picking a date means. Full
 *  datetimes are converted to their UTC instant. Pure. */
export function normalizeWindowBound(raw: unknown, edge: 'from' | 'until'): string | undefined {
  const v = String(raw ?? '').trim();
  if (!v) return undefined;
  const dm = DATE_RE.exec(v);
  if (dm) {
    if (!plausibleDate(Number(dm[1]), Number(dm[2]), Number(dm[3]))) return undefined;
    return edge === 'until' ? `${v}T23:59:59.999Z` : `${v}T00:00:00.000Z`;
  }
  if (DATETIME_RE.test(v)) {
    const t = Date.parse(v);
    if (Number.isNaN(t)) return undefined;
    return new Date(t).toISOString();
  }
  return undefined;
}

/** Parse a raw object's window fields → a normalized ContentWindow, or undefined
 *  when neither bound is usable (so a section with no/blank window carries NO
 *  window keys and renders byte-identically to before this feature). Pure. */
export function parseWindow(raw: unknown): ContentWindow | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const from = normalizeWindowBound((raw as any).show_from, 'from');
  const until = normalizeWindowBound((raw as any).show_until, 'until');
  const out: ContentWindow = {};
  if (from) out.show_from = from;
  if (until) out.show_until = until;
  return (out.show_from || out.show_until) ? out : undefined;
}

/** The zone a site's days are in: its main location's, Pacific when it has none. Pure. */
export function siteZone(locations: unknown): string {
  const loc = Array.isArray(locations) ? locations[0] as { timezone?: unknown } | null : null;
  return String(loc?.timezone || '').trim() || 'America/Los_Angeles';
}
const WHOLE_DAY = { from: /^(\d{4}-\d{2}-\d{2})T00:00:00\.000Z$/, until: /^(\d{4}-\d{2}-\d{2})T23:59:59\.999Z$/ };
/** Builder item 851: the moment a stored bound means. A whole day, as normalizeWindowBound keeps one, starts or ends at
 *  midnight in `tz`; anything else, or no zone, is the moment as it stands. Pure. */
export function boundAt(bound: string | null | undefined, edge: 'from' | 'until', tz?: string): string | undefined {
  if (!bound || !tz) return bound || undefined;
  const day = WHOLE_DAY[edge].exec(bound)?.[1];
  if (!day) return bound;
  if (edge === 'until') return dayEndIn(day, tz);
  const [y, m, d] = day.split('-').map(Number);
  return dayEndIn(new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10), tz);   // the day before ends as this one starts
}

/** Is this item visible at instant `nowIso`?  from ≤ now < until (open-ended
 *  allowed; from > until rejected → hidden). `nowIso` and the item's bounds must
 *  be canonical ISO instants (parseWindow guarantees the bounds). Pure. */
export function isVisibleNow(item: { show_from?: string | null; show_until?: string | null } | null | undefined, nowIso: string, tz?: string): boolean {
  if (!item) return true;
  const from = boundAt(item.show_from, 'from', tz);
  const until = boundAt(item.show_until, 'until', tz);
  if (from && until && from > until) return false;   // incoherent → hidden (fail safe)
  if (from && nowIso < from) return false;            // not yet
  if (until && nowIso >= until) return false;          // expired (until is exclusive)
  return true;
}

/** Does the item's visibility differ between two instants? (True only when a
 *  show_from/show_until boundary lies between them.) Pure. */
export function visibilityChanged(item: { show_from?: string | null; show_until?: string | null }, aIso: string, bIso: string, tz?: string): boolean {
  return isVisibleNow(item, aIso, tz) !== isVisibleNow(item, bIso, tz);
}

/** Does any windowed section in a live snapshot's block list flip visibility
 *  between the time the live bytes were rendered (`liveIso`) and now (`nowIso`)?
 *  When true, the live site is stale and the boundary-republish sweep re-emits it.
 *  Ignores sections without a window (they never flip). Pure. */
export function blocksNeedRewindow(blocks: unknown, liveIso: string, nowIso: string, tz?: string): boolean {
  if (!Array.isArray(blocks)) return false;
  return blocks.some((b) => b && typeof b === 'object'
    && (((b as any).show_from || (b as any).show_until) && visibilityChanged(b as any, liveIso, nowIso, tz)
      || eventDays(b, tz).some((until) => visibilityChanged({ show_until: until }, liveIso, nowIso))));
}

/** Item 299: an Events section's days, each as the instant its event comes off the site (the end of
 *  that date in the business's zone, lib/site_blocks.ts eventPassed draws by the same instant). Pure. */
export function eventDays(b: unknown, tz?: string): string[] {
  if (!b || typeof b !== 'object' || (b as any).type !== 'events') return [];
  const items = Array.isArray((b as any).items) ? (b as any).items : [];
  return items.map((it: any) => String(it?.date || '')).filter((d: string) => DATE_RE.test(d)).map((d: string) => boundAt(`${d}T23:59:59.999Z`, 'until', tz)!);
}

/** Every section a snapshot's settings can put on the site: the home page's and each of
 *  the owner's own pages'. The render hides a section outside its window on any page, but
 *  the sweep looked only at the home page, so a timed section on another page never
 *  appeared or came down by itself (item 90, Nov 8 2026). The announcement bar counts as one
 *  that comes down as its last day ends (item 1007). Pure. */
export function windowedBlocks(settings: unknown, locations?: unknown): unknown[] {
  const s = (settings && typeof settings === 'object') ? settings as { blocks?: unknown; pages?: unknown; announcement?: unknown } : {};
  const home = Array.isArray(s.blocks) ? s.blocks : [];
  const pages = Array.isArray(s.pages) ? (s.pages as Array<{ blocks?: unknown }>).flatMap((p) => (p && Array.isArray(p.blocks) ? p.blocks : [])) : [];
  const barEnds = barEnd(s.announcement, locations);
  return [...home, ...pages, ...(barEnds ? [{ show_until: barEnds }] : []), ...specialDateEnds(locations)];
}

/** The moment the announcement bar comes off: as its last day ends where the business is; null for a bar with no last day,
 *  or no words. The page is drawn by it (lib/template_kit.ts), and the sweep above sends the site again by it, so the two
 *  can't disagree. Pure. */
export function barEnd(bar: unknown, locations?: unknown): string | null {
  const b = (bar && typeof bar === 'object') ? bar as { text?: unknown; expires_at?: unknown } : {};
  const last = /^\d{4}-\d\d-\d\d/.exec(String(b.expires_at || ''))?.[0];
  return last && String(b.text || '').trim() ? dayEndIn(last, siteZone(locations)) : null;
}

/** Builder item 475: a special date comes off the hours list at the end of its day in the business's
 *  own time zone (lib/special_dates.ts specialAsOf draws by that day). For a visitor without scripts,
 *  and for Google, the page only loses it when it is drawn again; so each special date still to come
 *  counts here as a section that comes down then, and the sweep republishes the site within a quarter
 *  of an hour of it. Pure. */
export function specialDateEnds(locations: unknown): Array<{ show_until: string }> {
  const loc = Array.isArray(locations) ? locations[0] as { timezone?: string; holiday_exceptions?: unknown } : null;
  const list = loc && Array.isArray(loc.holiday_exceptions) ? loc.holiday_exceptions as Array<{ date?: string }> : [];
  const tz = siteZone(locations);
  return list.map((e) => String(e?.date || '')).filter((d) => DATE_RE.test(d)).map((d) => ({ show_until: dayEndIn(d, tz) }));
}
/** The instant a local date ends (its next midnight) in a time zone, as an ISO instant; a zone the clock
 *  doesn't know counts as UTC. Pure. */
export function dayEndIn(ymd: string, tz: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const end = new Date(wallToUtc(Date.UTC(y, m - 1, d + 1), tz)).toISOString();   // it keeps each zone's clock: a page asks for each event's day three times over
  return end.startsWith('+') ? '9999-12-31T23:59:59.999Z' : end;   // "until 12/31/9999" means for good; it ends in the year 10000, written "+010000", which sorts before today
}

/** The next instant after `afterIso` at which any of these sections appears or comes down,
 *  or null when none ever will. A window that starts after it ends never shows, so it has
 *  no such instant. The sweep stores this at each site and reads the site again only once
 *  it has passed (item 90). Pure. */
export function nextWindowBoundary(blocks: unknown, afterIso: string, tz?: string): string | null {
  if (!Array.isArray(blocks)) return null;
  let next: string | null = null;
  for (const b of blocks) {
    if (!b || typeof b !== 'object') continue;
    const from = boundAt((b as any).show_from, 'from', tz), until = boundAt((b as any).show_until, 'until', tz);
    if (from && until && from > until) continue;
    for (const at of [from, until, ...eventDays(b, tz)]) if (at && at > afterIso && (!next || at < next)) next = at;
  }
  return next;
}
