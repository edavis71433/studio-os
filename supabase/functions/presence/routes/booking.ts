// ── /book/* (public) · /bookings/* (owner) — native booking / appointments ───
// The MVP native booking loop. A visitor on the customer's published site picks a
// service, a day, an open slot, and their details; that PUBLIC self-serve submission
// (honeypot + rate-limit + validation + escaping — the SAME safety as a form submit,
// mirroring routes/commercial.handleFormSubmit) creates a pending/confirmed
// appointment the owner sees. Reuse-first, no parallel systems:
//   • confirmation email  → commerce/account.ts sendEmail (suppression + one-click
//                            unsubscribe inherited at the ONE send point) + email_brand
//   • owner alert         → lib/notice.raiseNotice (the ONE notice model → bell + push)
//                            + a best-effort owner email (mirrors notifyOwnerOfLead)
//   • CRM                 → find-or-create presence_contacts (site+email), like a lead
//   • slot logic          → lib/booking.ts (pure, tested)
//
// Deploy-order-tolerant (mirrors 0094–0098): before migration 0099 is applied every
// query returns not-ok and we answer calmly ("booking needs a database update" /
// "not available") rather than erroring — the routes are dormant until owner-apply.
//
// TIME MODEL: lib/booking.ts does all slot math in the business's LOCAL wall-clock
// (deterministic, unit-tested). This route is the impure boundary that bridges local
// ↔ UTC using the site's configured IANA timezone (Intl), purely for the "now / lead-
// time" boundary and for storing slot_start/slot_end as a real timestamptz.
//
// DEFERRED (clean, not half-built): pay-at-booking (Stripe) · writing bookings into
// Google/Calendly · complex recurrence · group/class bookings · per-staff calendars.
// Reminders + no-show live in commerce/lifecycle.ts (task #164). DST-exact conversion
// across a spring-forward gap uses a single refinement pass (lib/zoned_time.ts).
//
// Builder list item 149: the customer adds the booking to their calendar and changes or
// cancels it themselves from a private link (lib/booking_links.ts; the /book/manage
// routes below, which booking.html calls), and the owner's own calendar's busy times are
// kept off the booking page (lib/busy_calendar.ts; readCalendar and busyFor below).

import { linkKey } from '../../_shared/link_keys.ts';
import { appBase } from '../../_shared/app_url.ts';   // builder item 388: every link starts at the app's address
import { json } from '../../_shared/http.ts';
import { svc, svcCount, mustRows, isReadFailed, ReadFailed } from '../lib/db.ts';
import { tableMissing } from '../lib/table_missing.ts';
import { rateAllow, rateAllowBoth, clientIp, tooMany } from '../lib/ratelimit.ts';
import { hostIp } from '../lib/host_ip.ts';
import { dialNumber } from '../lib/phone_bar.ts';
import { raiseNotice } from '../lib/notice.ts';
import { sendEmail } from '../commerce/account.ts';
import { autoReplyVerdict, askSuppressed } from '../lib/auto_reply.ts';   // item 203
import { loadEmailBrand, EMAIL_BRAND_DEFAULT } from '../lib/email_brand.ts';
import { ownerReplyTo, siteAlertRecipient, alertForStudio } from '../lib/service_bridge.ts';   // builder item 515: one rule for every site alert
import { siteOrigin, SITE_COLS, type SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import {
  normalizeAppointmentType, normalizeBookingConfig, generateSlots, validateBookingInput,
  slotEndLocal, onClock, clockWords, humanSlot, zoneWords, priceText, type BookingConfig, type AppointmentType,
  followsBusinessHours, bookingHoursFromBusiness, withSpecialDates, openDays, addDays, DAYS_SPAN_MAX,
  payLinkCheck, depositChoice, depositRuleText, depositRefundable, HOLD_MINUTES, DEPOSIT_SAY,
} from '../lib/booking.ts';
import { depositsState, depositFor, openDepositPage, settleDeposit, letGo, depositOnCancel, depositOnMark, accountView, DEPOSITS_SAY, type DepositOnCancel } from '../commerce/deposits.ts';   // builder item 312, part two
import { UUID_RE } from '../lib/uuid.ts';
import { normEmail, emailMatch } from '../lib/contact_email.ts';
import { findPhoneContact, addPhoneContact } from '../lib/lead_contact.ts';
import { ticketsOn, sendCheckOf, readTicket } from '../lib/form_check.ts';
import { utcToWall, wallToUtc, wallString } from '../lib/zoned_time.ts';
import { readManageToken, manageState, bookingOptions, bookingOptionsFrom, bookingBits, bookingLinks, bookingMail, bookingIcs, type BookingOptions, type BookingLinks, type ManageState } from '../lib/booking_links.ts';
import { calendarUrl, readBusyTimes, busyOnDate, type BusyRange } from '../lib/busy_calendar.ts';
import { readReservedJson, readReservedMany, writeReservedJson, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { runAfterResponse } from '../lib/after_response.ts';
import { fetchPublic, type FetchLike } from '../../_shared/site_discovery.ts';
import { assertPublicHttpUrl } from '../../_shared/tools/url_guard.ts';
import { hmacHex } from '../../_shared/hmac.ts';
import { isHealthPractice, bookableTypes, visitName } from '../lib/health_practice.ts';   // builder item 555
import { copyOf, liveCopy, type LiveCopy } from '../lib/live_hours.ts';   // builder item 978: the live site's half
import { hoursNote, closedNote } from '../lib/hours_note.ts';
import { closedWords } from '../lib/closed_words.ts';   // builder item 1092
import { clockAsk, keptKey } from '../lib/business_clock.ts';   // builder item 998
import { plainCents, BOOKING_MIN } from '../lib/one_services.ts';   // builder item 740
import { PAST_PAGE, pastFrom, pastNext, pastQuery, depositWords } from '../lib/booking_past.ts';   // builder item 893

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DT_RE = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const siteBase = () => appBase();
const DAY = 86_400_000;
/** The statuses that take a time: a booking waiting for the owner's yes or confirmed, and
 *  (builder item 312) one held while its deposit is paid. The no-double-book index counts the
 *  same three (migration 0383). */
const TAKEN = 'pending,confirmed,held';
/** A save the database refused because the time is taken: the same start (the unique index, 409) or,
 *  since migration 0560, an overlap (the exclusion rule, which PostgREST answers 400 with code 23P01).
 *  Review of PR 699: read as 409 alone, the very race 0560 closes said "That didn't go through". */
const takenNow = (r: { status: number; json?: unknown }): boolean => r.status === 409 || (r.json as { code?: unknown } | null)?.code === '23P01';

// ═════════ timezone bridge (lib/zoned_time.ts does the zone rules) ═════════
/** Business-local "YYYY-MM-DDTHH:MM" now in `tz`. */
function nowLocal(tz: string): string {
  return wallString(utcToWall(Date.now(), tz));
}
/** A local "YYYY-MM-DDTHH:MM" wall-clock in `tz` → the UTC ISO instant. */
function localToUtcIso(local: string, tz: string): string {
  const guess = Date.parse(local + ':00Z');                 // treat wall-clock as if UTC
  if (!Number.isFinite(guess)) return new Date().toISOString();
  return new Date(wallToUtc(guess, tz)).toISOString();
}
/** Builder item 978: when a booking that starts then is over, by its real minutes. Its end on the wall's clock, turned into
 *  an instant, made one over the hour the clocks skip in March no time long, which the no-double-book rule can't see. */
function endUtcIso(local: string, minutes: number, tz: string): string {
  return new Date(Date.parse(localToUtcIso(local, tz)) + minutes * 60_000).toISOString();
}
/** The same end as the clock on the wall shows it. */
const endOf = (slot: string, minutes: number, tz: string) => onClock({ start: slot, end: slotEndLocal(slot, minutes) }, tz).end;

// ═════════ shared loaders / degradation ═════════
// Builder item 765: a visitor's booking waited on up to 16 trips to the database in a row, with the
// location, the settings and the owner's choices each read more than once. Now the reads that don't
// need each other start together, and an answer already in hand is passed along. The answers are
// still judged one at a time, in the order they always were, and a read that failed is a ReadFailed
// (said as "couldn't check", or index.ts's "try again"), never an empty answer.
// tests/presence/booking_trips_765_test.mjs counts the trips and fails when they creep back up.
interface Settings { enabled: boolean; config: BookingConfig; own: BookingConfig; intro: string; hoursFrom: 'business' | 'own'; goesOut: boolean; closed: string; settingsRead: unknown; locRead: unknown }
/** The booking settings and the main location's row as they are typed, read together. Null before migration 0099.
 *  `goesOut` (builder item 471): the business goes to its customers (Business details, "We go to our
 *  customers"), so a booking says where to come. `own` is Bookings' own card alone (item 978). `closed` (item 1092) is the
 *  notice's words while the business is marked temporarily closed. The two reads ride along for bookingBits. */
async function loadSettings(siteId: string): Promise<Settings | null> {
  const [r, l] = await Promise.all([
    svc(`presence_booking_settings?site_id=eq.${siteId}&select=*&limit=1`),
    // every column (*), so the read is the same before and after 0255 and 0441 add theirs
    svc(`presence_locations?site_id=eq.${siteId}&select=*&order=created_at.asc&limit=1`),
  ]);
  if (!r.ok && tableMissing(r)) return null;                 // pre-0099 → dormant
  const row = mustRows(r, 'the booking settings')[0], loc = mustRows(l, 'the location')[0];
  const own = normalizeBookingConfig({ timezone: loc?.timezone, ...(row || {}) });
  const config = withHoursOf(loc, own);   // item 432: own booking hours keep the business's special dates too
  return { enabled: !!(row && row.enabled), config, own, intro: String(row?.intro || ''), hoursFrom: followsBusinessHours(own.weekly) ? 'business' : 'own', goesOut: loc?.goes_to_customers === true, closed: closedWords(loc), settingsRead: r, locRead: l };
}
/** Builder item 291: with no booking hours of their own set, bookings follow the business
 *  hours (the main location's week, its holidays closed or shorter). Item 432: with hours of
 *  their own, the business's special dates still close a date or narrow it (lib/booking.ts
 *  withSpecialDates). From the location's row, once read (item 765), or as the live site has it
 *  (item 978). Pure; exported for its test. */
export function withHoursOf(loc: any, config: BookingConfig): BookingConfig {
  if (!loc) return config;
  if (!followsBusinessHours(config.weekly)) return withSpecialDates(config, loc.holiday_exceptions);
  // builder item 472: open 24 hours takes bookings all day, every day (a closed special date still closes one)
  const week = loc.hours_mode === 'always' ? ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '00:00', close: '00:00' }] })) : loc.hours;
  const biz = bookingHoursFromBusiness(week, loc.holiday_exceptions);
  return { ...config, weekly: biz.weekly, closed_dates: [...new Set([...config.closed_dates, ...biz.closed_dates])], date_hours: biz.date_hours };
}
/** Builder item 978: what a visitor is offered goes by the live site too. The hours typed since the last publish were
 *  the ones booked, so a Sunday nobody had published was taken while the page still said Closed. Now a time is open only when
 *  both have it open: a day closed stops at once, a day opened starts with the publish. The address is asked for while
 *  either says the business goes to its customers. "Temporarily closed" is the live site's alone (item 1092): the notice is up
 *  or it isn't. Never published (null): what is typed. */
function openInBoth(st: Settings, live: LiveCopy | null): Settings {
  return live ? { ...st, config: { ...st.config, also: withHoursOf(live.place, st.own) }, goesOut: st.goesOut || live.place?.goes_to_customers === true, closed: closedWords(live.place) } : st;
}
/** Builder item 1092: the words a visitor hears in place of times, or '' while bookings are taken: the business is closed for
 *  now, and its "Keep taking bookings for later" isn't ticked. */
const shutFor = (st: Settings, opts: BookingOptions): string => (opts.keep_when_closed ? '' : st.closed);
/** The settings a visitor's request goes by. The live copy is judged only when booking is on: off is off. */
async function visitorSettings(siteId: string, live: Promise<LiveCopy | null> = liveCopy(siteId)): Promise<Settings | null> {
  live.catch(() => {});
  const st = await loadSettings(siteId);
  return st?.enabled ? openInBoth(st, await live) : st;
}
/** Builder item 555: is the site a health practice? Its bookings keep no service name and no note
 *  (lib/health_practice.ts). For a booking, a read that fails counts as yes, so a hiccup never ties a
 *  treatment to a patient; the owner's own view passes `unread` false, as it only says so. */
async function healthSite(siteId: string, unread = true): Promise<boolean> {
  const r = await svc(`presence_settings?site_id=eq.${siteId}&select=industry_key&limit=1`).catch(() => null);
  if (!r || !r.ok) return unread;
  return isHealthPractice(rows(r)[0]?.industry_key);
}
/** Builder item 978: the same for a booking being made: while the live site or what is typed says so. */
async function healthNow(siteId: string, live: Promise<LiveCopy | null> = liveCopy(siteId)): Promise<boolean> {
  const [typed, up] = await Promise.all([healthSite(siteId), live.catch(() => undefined)]);
  return typed || up === undefined || isHealthPractice(up?.kind);
}
async function loadActiveTypes(siteId: string): Promise<AppointmentType[] | null> {
  const r = await svc(`presence_appointment_types?site_id=eq.${siteId}&deleted_at=is.null&active=is.true&select=*&order=sort_order.asc,name.asc&limit=60`);
  if (!r.ok && tableMissing(r)) return null;
  return mustRows(r, 'the services').map((t) => { const n = normalizeAppointmentType(t); return n.ok ? n.type : null; }).filter(Boolean) as AppointmentType[];
}
/** One service a visitor may book now, or null when it's gone, off or another business's. */
async function bookableType(siteId: string, typeId: string): Promise<AppointmentType | null> {
  const row = mustRows(await svc(`presence_appointment_types?id=eq.${typeId}&site_id=eq.${siteId}&deleted_at=is.null&active=is.true&select=*&limit=1`), 'the service')[0];
  const n = row ? normalizeAppointmentType(row) : null;
  return n && n.ok ? n.type : null;
}
/** (Builder item 893: one marked "They came" while it is still going on keeps its time till it ends.)
 *  Review Dec 13, 22 #1 and #6: the taken bookings a filter picks, in order, or null when they
 *  couldn't all be read. A read that fails must never look like a free diary (every time was once
 *  offered as open), and the database gives at most 1,000 rows a read, so a long reach is read a
 *  page at a time. Past 20 pages it says so (null) rather than guess. */
const TAKEN_PAGE = 1000, TAKEN_PAGES_MAX = 20;
async function takenRows(siteId: string, filter: string): Promise<any[] | null> {
  const got: any[] = [];
  for (let page = 0; page < TAKEN_PAGES_MAX; page++) {
    const r = await svc(`presence_appointments?site_id=eq.${siteId}&status=in.(${TAKEN},completed)&${filter}&select=id,slot_start,slot_start_local,duration_min,timezone&order=slot_start_local.asc,id.asc&limit=${TAKEN_PAGE}&offset=${page * TAKEN_PAGE}`).catch(() => null);
    if (!r || !r.ok || !Array.isArray(r.json)) return null;
    got.push(...r.json);
    if (r.json.length < TAKEN_PAGE) return got;
  }
  return null;
}
/** When a booking starts, on the clock of `tz`. Builder item 1093: one made before the owner picked another time zone keeps its
 *  moment, and its own clock shows another hour than the business's does now. */
const startOn = (a: any, tz: string): string => {
  const at = Date.parse(String(a.slot_start || '')), was = String(a.timezone || '');
  return was && was !== tz && Number.isFinite(at) ? wallString(utcToWall(at, tz)) : String(a.slot_start_local || '');
};
/** What a booking takes, on that clock. The database keeps one booking for each start as it is written (0383), so an hour
 *  written on another clock is no start for a new one either (`only`, lib/booking.ts). */
type Taken = { start: string; end: string; only?: boolean };
const takenBy = (a: any, tz: string): Taken[] => {
  const start = startOn(a, tz), was = String(a.slot_start_local || ''), it = onClock({ start, end: slotEndLocal(start, Number(a.duration_min) || 30) }, tz);
  return start === was ? [it] : [it, { start: was, end: was, only: true }];
};
/** Review Dec 13, 22 #1: what's taken couldn't be read, so no time is offered, booked or moved just now. */
const CANT_CHECK = 'We couldn’t check the open times just now. Please try again in a minute.';
const cantCheck = (cors: Record<string, string>, message = CANT_CHECK) => json({ error: 'unavailable', message }, 503, cors);
/** A visitor's request whose read failed (ReadFailed) hears that we couldn't check, and to try again. */
const orCantCheck = (cors: Record<string, string>, message?: string) => (e: unknown): Response => {
  if (isReadFailed(e)) return cantCheck(cors, message);
  throw e;
};
/** The same for a read the network dropped: every failed read below is a ReadFailed, whichever way it failed. */
const heard = <T>(p: Promise<T>): Promise<T> => p.catch((e) => { throw isReadFailed(e) ? e : new ReadFailed('the booking'); });
/** Starts reads together and hands each back to be awaited where its answer is judged. One that fails
 *  is heard there, and only if it's reached: a business with booking off still answers "off". */
function together<T extends Record<string, Promise<unknown>>>(reads: T): T {
  const out = {} as Record<string, Promise<unknown>>;
  for (const [k, p] of Object.entries(reads)) { out[k] = heard(p); out[k].catch(() => {}); }
  return out as T;
}

// ═════════ builder list item 149: the owner's own calendar's busy times ═════════
// The private address lives in the options row (lib/booking_links.ts bookingOptions);
// what was last read from it lives in its own reserved row, so a read that lands late
// can never undo the owner's change to the address. Only times are kept.
export const BUSY_FRESH_MS = 10 * 60_000;        // read again after ten minutes
export const BUSY_KEEP_MS = 6 * 3600_000;        // a copy this old still counts while a new read is tried
export const BUSY_WAIT_MS = 5000;
const BUSY_MAX_BYTES = 15 * 1024 * 1024;
export type CalendarError = 'unreachable' | 'gone' | 'not_calendar' | 'too_big';
/** What the owner is told when their calendar's address can't be used. */
export const CALENDAR_SAY: Record<CalendarError | 'bad', string> = {
  bad: 'That doesn’t look like a calendar’s private address. It starts with https:// or webcal:// and usually ends in .ics.',
  unreachable: 'We couldn’t reach that calendar. Check the address and try again.',
  gone: 'That address didn’t open a calendar. It may have been reset: copy it again from your calendar’s settings.',
  not_calendar: 'That address opened a web page, not a calendar. Copy the private address in iCal format instead.',
  too_big: 'That calendar took too long to read. A calendar with just your appointments works best.',
};
interface BusyCache { for: string; at: string; tried: string; ok: boolean | null; error?: CalendarError; ranges: BusyRange[] }
const urlKey = async (url: string) => (await hmacHex('booking-calendar', url)).slice(0, 16);
/** Only https, and never our own network: every hop of a redirect is checked too. A
 *  calendar lives at a name, never a bare address (the shared check misses some IPv6
 *  spellings of private ones, such as [::ffff:7f00:1]). */
const calendarGuard = async (raw: string) => {
  const u = await assertPublicHttpUrl(raw);
  if (u.protocol !== 'https:') throw new Error('blocked_scheme');
  if (u.hostname.startsWith('[') || /^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname)) throw new Error('blocked_ip');
  return u;
};

/** Read the owner's calendar now: its busy times over the booking window, or why not. */
export async function readCalendar(url: string, cfg: BookingConfig, nowMs: number, deps: { fetchImpl?: FetchLike; guard?: (raw: string) => Promise<URL> } = {}): Promise<{ ok: true; ranges: BusyRange[] } | { ok: false; error: CalendarError }> {
  const r = await fetchPublic(url, deps.guard || calendarGuard, {
    ua: 'StudioOS-Calendar/1.0 (+https://davisdigitalstudio.com)', accept: 'text/calendar, text/plain;q=0.8, */*;q=0.5',
    timeoutMs: BUSY_WAIT_MS, maxBytes: BUSY_MAX_BYTES, maxHops: 3, fetchImpl: deps.fetchImpl,
  }).catch(() => null);
  if (!r) return { ok: false, error: 'unreachable' };
  if ([401, 403, 404, 410].includes(r.status)) return { ok: false, error: 'gone' };
  if (r.status < 200 || r.status >= 300) return { ok: false, error: 'unreachable' };
  if (r.truncated) return { ok: false, error: 'too_big' };
  if (!/BEGIN:VCALENDAR/i.test(r.text.slice(0, 4096))) return { ok: false, error: 'not_calendar' };
  const { ranges } = readBusyTimes(r.text, { fromMs: nowMs - DAY, toMs: nowMs + (cfg.max_days_ahead + 2) * DAY, tz: cfg.timezone });
  return { ok: true, ranges };
}

async function refreshBusy(siteId: string, url: string, key: string, cfg: BookingConfig, nowMs: number, prev: BusyCache | null): Promise<BusyCache> {
  const r = await readCalendar(url, cfg, nowMs);
  const now = new Date(nowMs).toISOString();
  const next: BusyCache = r.ok
    ? { for: key, at: now, tried: now, ok: true, ranges: r.ranges }
    : { for: key, at: prev?.at || '', tried: now, ok: false, error: r.error, ranges: prev?.ranges || [] };
  // a read that lands after the owner changed the address must not replace the new one's copy
  if ((await bookingOptions(siteId)).calendar_url === url) await writeReservedJson(siteId, RESERVED_NAMES.bookingBusy, next, 'booking-calendar');
  return next;
}

/** The owner's busy times for the booking page: the kept copy while it's fresh; a copy
 *  under six hours old at once, with a new read after the answer goes; no usable copy, a
 *  read now. A calendar that hasn't been read for six hours keeps nothing off the page, so
 *  bookings still come in, and the owner's Bookings view says it couldn't be read. */
async function busyFor(siteId: string, opts: BookingOptions, stored: unknown, cfg: BookingConfig, nowMs = Date.now()): Promise<BusyRange[]> {
  if (!opts.calendar_url) return [];
  const key = await urlKey(opts.calendar_url);
  const kept = stored as BusyCache | null;   // item 765: read with the owner's choices, in one go
  const cache = kept && kept.for === key ? kept : null;
  const ranges = (c: BusyCache | null) => (c && Array.isArray(c.ranges) ? c.ranges : []);
  const recent = (c: BusyCache | null) => !!c?.at && nowMs - Date.parse(c.at) < BUSY_KEEP_MS;
  if (cache?.tried && nowMs - Date.parse(cache.tried) < BUSY_FRESH_MS) return recent(cache) ? ranges(cache) : [];
  // one read a minute per site, however many visitors are looking at once; while another
  // visitor's read is still under way, the kept copy, however old, beats keeping nothing off
  const refresh = async () => {
    if (!(await rateAllow(`book:busy:${siteId}`, 1, 60))) return ranges(cache);
    const next = await refreshBusy(siteId, opts.calendar_url, key, cfg, nowMs, cache);
    return recent(next) ? ranges(next) : [];
  };
  if (recent(cache)) {
    runAfterResponse(refresh().catch(() => []));
    return ranges(cache);
  }
  return await refresh().catch(() => ranges(cache));
}

/** How the owner's calendar stands, for their Bookings view: never the address itself. */
async function calendarStatus(siteId: string, opts: BookingOptions): Promise<Record<string, unknown>> {
  if (!opts.calendar_url) return { on: false };
  const [key, kept] = await Promise.all([urlKey(opts.calendar_url), readReservedJson(siteId, RESERVED_NAMES.bookingBusy)]);
  const c = kept && (kept as BusyCache).for === key ? kept as BusyCache : null;
  const now = Date.now();
  return {
    on: true, host: opts.calendar_host, ok: c ? c.ok : null, error: c?.error || null, read_at: c?.at || null, tried_at: c?.tried || null,
    busy: c && Array.isArray(c.ranges) ? c.ranges.filter((r) => r[1] > now).length : 0,
  };
}

/** What the owner allows, the last copy of their calendar's busy times, and since when the site's
 *  pages carry a time ticket: three stored settings, one read (item 765). */
async function storedFor(siteId: string): Promise<Map<string, unknown>> {
  const got = await readReservedMany(siteId, [RESERVED_NAMES.bookingOptions, RESERVED_NAMES.bookingBusy, RESERVED_NAMES.formCheck]);
  if (!got) throw new ReadFailed('the booking choices');
  return got;
}
const optionsIn = (stored: Map<string, unknown>) => bookingOptionsFrom(stored.get(RESERVED_NAMES.bookingOptions));
const busyIn = (siteId: string, stored: Map<string, unknown>, cfg: BookingConfig) =>
  busyFor(siteId, optionsIn(stored), stored.get(RESERVED_NAMES.bookingBusy) ?? null, cfg).catch(() => [] as BusyRange[]);
/** The bookings on one day and the days either side, as read (builder item 978: one from 11:30 PM takes midnight too). */
const bookedRows = (siteId: string, date: string) => takenRows(siteId, `slot_start_local=gte.${addDays(date, -1)}T00:00&slot_start_local=lte.${addDays(date, 1)}T23:59`);
/** Booked and busy times on one day, for the slot engine, from those two reads; null when the bookings
 *  couldn't be read. `except` leaves out the booking a customer is moving, so its own time doesn't
 *  block the times beside it. */
async function takenFrom(siteId: string, date: string, cfg: BookingConfig, booked: any[] | null, stored: Map<string, unknown>, except = ''): Promise<Taken[] | null> {
  if (!booked) return null;
  return [...booked.filter((a) => a.slot_start_local && a.id !== except).flatMap((a) => takenBy(a, cfg.timezone)), ...busyOnDate(await busyIn(siteId, stored, cfg), date, cfg.timezone)];
}
/** The same, reading both now; null when either couldn't be read. */
async function takenOn(siteId: string, date: string, cfg: BookingConfig, except = ''): Promise<Taken[] | null> {
  const [booked, stored] = await Promise.all([bookedRows(siteId, date), storedFor(siteId).catch(() => null)]);
  return stored && await takenFrom(siteId, date, cfg, booked, stored, except);
}

async function hashIp(req: Request): Promise<string> {
  const ip = hostIp(req);   // builder item 639: the address the host reports, never a line the caller can write
  if (!ip) return '';
  const salt = linkKey('ip_hash') || 'salt';   // builder item 394: its own key, never the scheduler's secret
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip + '|' + salt));
  return Array.from(new Uint8Array(buf)).slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ═══════════════════════════ PUBLIC endpoints ═══════════════════════════════
// Handled before the auth gate; authorized by the site id itself (like the form
// submit + analytics collector). Always answer calmly — never leak internals.

/** PUBLIC — the bookable services the widget offers (active only). */
export async function handleBookingTypes(req: Request, siteId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(siteId)) return json({ error: 'not_found' }, 404, cors);
  if (!(await rateAllow(`book:types:${clientIp(req)}`, 30, 60))) return tooMany(cors);
  return await bookingTypesData(siteId).then((data) => json({ data }, 200, cors), orCantCheck(cors, 'We couldn’t load the services just now. Please try again in a minute.'));
}
/** What the widget offers: the services, the welcome line, the business's own day and zone, and
 *  how to ask (no note for a health practice, an address for a business that goes out). Builder item
 *  602: a publish writes the same into each page with the widget (lib/site_send.ts withBookingData); builder
 *  item 830: the widget still asks here first, so booking turned off since then shows as off. A read
 *  that fails throws (item 765): it once answered "booking is off", and a publish wrote that into the pages.
 *  Builder item 978: `going` is the content of the version a publish is sending up, the live site's from here on. */
export async function bookingTypesData(siteId: string, going?: unknown): Promise<Record<string, unknown>> {
  const live = going ? Promise.resolve(copyOf(going)) : liveCopy(siteId);
  const [settings, types, health] = await Promise.all([heard(visitorSettings(siteId, live)), heard(loadActiveTypes(siteId)), healthNow(siteId, live)]);
  if (!settings || types === null || !settings.enabled) return { enabled: false, types: [], intro: '' };
  // builder item 1092: closed for now. A form from before it hears "off" with the phone number; this one shows the notice's words
  const closed = settings.closed && shutFor(settings, optionsIn(await storedFor(siteId)));
  if (closed) return { enabled: false, types: [], intro: '', closed };
  // item 312: a service's deposit, said up front, only while the business can take one
  const deposits = types.some((t) => t.deposit_cents) ? await depositsState(siteId) : null;
  // builder item 555: a health practice's page offers a visit by its length, and asks for no note;
  // a deposit is still said, as it is money the visitor pays to book
  return {
    enabled: true, intro: settings.intro,
    timezone: settings.config.timezone,
    zone: zoneWords(settings.config.timezone),   // builder item 977: whose clock the times are on, for a visitor whose own reads differently
    today: nowLocal(settings.config.timezone).slice(0, 10),   // item 291: the business's own day, not the visitor's
    max_days_ahead: settings.config.max_days_ahead,
    ...(health ? { no_note: true } : {}),
    ...(settings.goesOut ? { goes_out: true } : {}),   // builder item 471: the form asks where to come
    types: bookableTypes(types.map((t) => ({ ...t, id: String(t.id) })), health).map((t) => ({ id: t.id, name: t.name, duration_min: t.duration_min, price_text: priceText(t.price_cents), description: t.description || '',
      ...(deposits?.on && t.deposit_cents ? { deposit_text: `${priceText(t.deposit_cents)} deposit to book` } : {}) })),
  };
}

/** PUBLIC — open slots for a chosen service + local date. */
export async function handleBookingSlots(req: Request, siteId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(siteId)) return json({ error: 'not_found' }, 404, cors);
  if (!(await rateAllowBoth({ bucket: `book:slots:ip:${clientIp(req)}`, max: 60 }, { bucket: `book:slots:site:${siteId}`, max: 240 }, 60))) return tooMany(cors);
  const u = new URL(req.url);
  const typeId = String(u.searchParams.get('type') || '').trim();
  const date = String(u.searchParams.get('date') || '').trim();
  if (!UUID_RE.test(typeId) || !DATE_RE.test(date)) return json({ data: { slots: [] } }, 200, cors);

  return await openSlots(siteId, typeId, date, cors).catch(orCantCheck(cors));
}
async function openSlots(siteId: string, typeId: string, date: string, cors: Record<string, string>): Promise<Response> {
  const reads = together({ settings: visitorSettings(siteId), type: bookableType(siteId, typeId), booked: bookedRows(siteId, date), stored: storedFor(siteId) });
  const settings = await reads.settings;
  if (!settings || !settings.enabled) return json({ data: { slots: [] } }, 200, cors);
  const stored = await reads.stored, closed = shutFor(settings, optionsIn(stored));   // builder item 1092
  if (closed) return json({ data: { slots: [], closed } }, 200, cors);
  const type = await reads.type;
  if (!type) return json({ data: { slots: [] } }, 200, cors);
  const booked = await takenFrom(siteId, date, settings.config, await reads.booked, stored);   // item 149: the owner's own busy times too
  if (!booked) return cantCheck(cors);
  const slots = generateSlots({
    date, config: settings.config, duration_min: type.duration_min,
    now_local: nowLocal(settings.config.timezone), booked,
  });
  return json({ data: { date, duration_min: type.duration_min, slots } }, 200, cors);
}

/** Booked times from one local date to another (inclusive), by date; null when they couldn't all be
 *  read. A year of a busy diary is more than one read's 1,000 rows (review Dec 13, 22 #6): it once
 *  showed the later months open. */
async function bookedBetween(siteId: string, from: string, to: string, tz: string): Promise<Map<string, Taken[]> | null> {
  const got = await takenRows(siteId, `slot_start_local=gte.${from}T00:00&slot_start_local=lte.${to}T23:59`);
  if (!got) return null;
  const out = new Map<string, Taken[]>();
  for (const a of got) if (a.slot_start_local) for (const r of takenBy(a, tz)) {
    const d = r.start.slice(0, 10);
    out.set(d, [...(out.get(d) || []), r]);
  }
  return out;
}

/** PUBLIC (builder item 291) — the days of a month a service can still be booked on, in
 *  the business's own day, and the first open time. GET /book/:siteId/days?type=&from=&to= */
export async function handleBookingDays(req: Request, siteId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(siteId)) return json({ error: 'not_found' }, 404, cors);
  if (!(await rateAllowBoth({ bucket: `book:days:ip:${clientIp(req)}`, max: 30 }, { bucket: `book:days:site:${siteId}`, max: 120 }, 60))) return tooMany(cors);
  const u = new URL(req.url);
  const typeId = String(u.searchParams.get('type') || '').trim();
  const from = String(u.searchParams.get('from') || '').trim(), to = String(u.searchParams.get('to') || '').trim();
  const none = { open: [] as string[], next: null };
  if (!UUID_RE.test(typeId) || !DATE_RE.test(from) || !DATE_RE.test(to) || to < from) return json({ data: none }, 200, cors);
  return await openDaysFor(siteId, typeId, from, to, none, cors).catch(orCantCheck(cors));   // the widget then offers the date box, whose times say the same
}
async function openDaysFor(siteId: string, typeId: string, from: string, to: string, none: { open: string[]; next: null }, cors: Record<string, string>): Promise<Response> {
  const reads = together({ settings: visitorSettings(siteId), type: bookableType(siteId, typeId), stored: storedFor(siteId) });
  const settings = await reads.settings;
  if (!settings || !settings.enabled) return json({ data: none }, 200, cors);
  const stored = await reads.stored, closed = shutFor(settings, optionsIn(stored));   // builder item 1092
  if (closed) return json({ data: { ...none, closed } }, 200, cors);
  const type = await reads.type;
  if (!type) return json({ data: none }, 200, cors);
  const cfg = settings.config;
  const now = nowLocal(cfg.timezone), today = now.slice(0, 10);
  const [booked, busy] = await Promise.all([
    // the days wait for the business's own "today"; a day either side comes along, for a booking that runs over midnight (978)
    bookedBetween(siteId, addDays(today, -1), addDays(today, cfg.max_days_ahead + 1), cfg.timezone),
    busyIn(siteId, stored, cfg),
  ]);
  if (!booked) return cantCheck(cors);
  const r = openDays({ from, to: to < addDays(from, DAYS_SPAN_MAX - 1) ? to : addDays(from, DAYS_SPAN_MAX - 1), config: cfg, duration_min: type.duration_min, now_local: now,
    taken: (d) => [...[addDays(d, -1), d, addDays(d, 1)].flatMap((x) => booked.get(x) || []), ...busyOnDate(busy, d, cfg.timezone)] });
  return json({ data: { today: r.today, last: r.last, open: r.open, next: r.next } }, 200, cors);
}

/** PUBLIC — create a booking. Honeypot + rate-limit + validation, mirroring the
 *  form submit. Guards against double-booking atomically (unique slot index). */
export async function handleBookingCreate(req: Request, siteId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(siteId)) return json({ error: 'not_found' }, 404, cors);
  // throttle the public submit — per-IP and per-site fixed windows (like forms)
  if (!(await rateAllowBoth({ bucket: `book:submit:ip:${clientIp(req)}`, max: 8 }, { bucket: `book:submit:site:${siteId}`, max: 40 }, 60))) return tooMany(cors);

  let b: any = {};
  const ctype = (req.headers.get('content-type') || '').toLowerCase();
  if (ctype.includes('application/x-www-form-urlencoded') || ctype.includes('multipart/form-data')) {
    try { const fd = await req.formData(); for (const k of new Set(fd.keys())) b[k] = String(fd.get(k) ?? ''); } catch { /* */ }
  } else {
    try { b = await req.json(); } catch { /* */ }
  }

  // Honeypot: a filled `_hp` is a bot — answer success without writing (bots think
  // they succeeded), exactly like the form submit.
  const spam = !!String(b?._hp ?? '').slice(0, 100).trim();
  const calmOk = (msg: string, extra: Record<string, unknown> = {}) => json({ data: { ok: true, message: msg, ...extra } }, 200, cors);
  if (spam) return calmOk('Thanks — your booking request was received.');
  // A read that fails on the way says nothing is booked, which is true only until the booking is sent to be saved
  const save = { sent: false };
  return await placeBooking(req, siteId, b, save, calmOk, cors).catch((e) => { if (save.sent) throw e; return orCantCheck(cors, NOT_CHECKED)(e); });
}
async function placeBooking(req: Request, siteId: string, b: any, save: { sent: boolean }, calmOk: (msg: string, extra?: Record<string, unknown>) => Response, cors: Record<string, string>): Promise<Response> {
  // Item 140: once the site's pages ask for a time ticket, a booking without a good one
  // didn't come from a person on the page, and no robot may hold a time. Refused out
  // loud: the widget asks for a fresh ticket and tries once more on its own.
  // Item 765: a complete booking with a good ticket is a person's, so everything it needs is read at
  // once. One without costs one read, as before, until the site says whether it asks for tickets.
  const v = validateBookingInput(b);
  const nowSec = Math.floor(Date.now() / 1000);
  const person = v.ok && (!ticketsOn() || (await readTicket(b?._tk, siteId, nowSec)) === 'ok');
  let reads = person && v.ok ? readForBooking(siteId, v.booking) : null;
  const stored = await (reads ? reads.stored : ticketsOn() ? heard(storedFor(siteId)) : null);
  const check = ticketsOn() && stored ? sendCheckOf(stored.get(RESERVED_NAMES.formCheck), Date.now()) : null;
  if (check && check.checking) {
    const t = await readTicket(b?._tk, siteId, nowSec, undefined, check.maxAgeS);   // item 391: 30 minutes on pages that ask every 20
    if (t !== 'ok') return json({ error: 'check', message: 'That didn’t go through. Please try again.' }, 400, cors);
  }

  if (!v.ok) {
    const message = v.error === 'need_name' ? 'Please add your name.'
      : v.error === 'need_contact' ? 'Leave an email or a phone number, so we can confirm.'
      : v.error === 'bad_email' ? 'That email doesn’t look right.'
      : v.error === 'choose_service' ? 'Please choose a service.'
      : 'Please pick an available time.';
    return json({ error: v.error, message }, 400, cors);
  }

  // builder item 471: a business that goes to its customers needs to know where to come
  reads ||= readForBooking(siteId, v.booking, stored);
  const settings = await reads.settings;
  const out = !!settings?.goesOut;
  if (out && !v.booking.address) return json({ error: 'need_address', field: 'address', message: 'Please add the address for the visit.' }, 400, cors);
  if (!out) v.booking.address = '';
  if (!settings) return json({ error: 'unavailable', message: 'Online booking needs a database update before it can take bookings.' }, 503, cors);
  if (!settings.enabled) return json({ error: 'disabled', message: 'Online booking isn’t available right now.' }, 409, cors);

  // builder item 1092: closed for now, so no time is open and nothing new is booked, a deposit's included. The refusal is the notice's
  // own words. Somebody sending a booking that went through before the notice went up still hears so (sameBookingAgain, below).
  const options = await reads.stored, closed = shutFor(settings, optionsIn(options));
  const shut = () => json({ error: 'closed', message: closed }, 409, cors);
  const picked = await reads.type;
  if (!picked) return closed ? shut() : json({ error: 'choose_service', message: 'That service is no longer available.' }, 400, cors);
  // builder item 555: a health practice's booking keeps no treatment name and no note: the visit by its
  // length, in the booking and so in every email, reminder and calendar file made from it
  const type = (await reads.health) ? { ...picked, name: visitName(picked.duration_min), price_cents: null } : picked;
  if (type !== picked) v.booking.note = '';

  // Re-verify the slot is ACTUALLY open right now (recompute — never trust the
  // client). This closes the window between the slots call and the booking.
  const dateOfSlot = v.booking.slot_start.split('T')[0];
  const booked = await takenFrom(siteId, dateOfSlot, settings.config, await reads.booked, options);
  if (!booked) return cantCheck(cors, NOT_CHECKED);
  const open = closed ? [] : generateSlots({ date: dateOfSlot, config: settings.config, duration_min: type.duration_min, now_local: nowLocal(settings.config.timezone), booked });
  if (!open.includes(v.booking.slot_start)) {
    const mine = await sameBookingAgain(siteId, v.booking);
    if (mine) return againAnswer(mine, type, v.booking.slot_start, settings.config.timezone, calmOk, cors);
    return closed ? shut() : json({ error: 'slot_taken', message: 'Sorry — that time was just taken. Please pick another.' }, 409, cors);
  }

  const tz = settings.config.timezone;
  const startIso = localToUtcIso(v.booking.slot_start, tz);
  const endIso = endUtcIso(v.booking.slot_start, type.duration_min, tz);

  // Attach/create a CRM contact (find-or-create by site+email), like a lead. Phone-
  // only bookings still record the appointment; the contact is best-effort.
  // Item 765: they were looked up with the rest; nobody is added until the time is known to be open.
  const known = await reads.contact.catch(() => null);
  const added = known !== 'none' ? Promise.resolve(known) : addBookingContact(siteId, v.booking).catch(() => null);

  // Builder item 312: a service with a deposit, at a business that can take one, holds the time
  // while the customer pays; the booking is made once the deposit is in (commerce/deposits.ts).
  // Sales item 344: a failed read of the business's Stripe never books the time without its deposit.
  const [contactId, dep] = await Promise.all([added, depositFor(siteId, type).catch(() => 'unread' as const)]);
  if (dep === 'unread') {
    return json({ error: 'deposit_unavailable', message: 'We couldn’t check the deposit for this booking just now, so nothing is booked. Please try again in a minute.' }, 503, cors);
  }
  const status = dep ? 'held' : settings.config.auto_confirm ? 'confirmed' : 'pending';
  const ipHash = await hashIp(req);
  const row: Record<string, unknown> = {
      site_id: siteId, type_id: type.id, type_name: type.name, contact_id: contactId,
      slot_start: startIso, slot_end: endIso, slot_start_local: v.booking.slot_start,
      duration_min: type.duration_min, timezone: tz, price_cents: type.price_cents ?? null,
      customer_name: v.booking.name, customer_email: v.booking.email, customer_phone: v.booking.phone,
      note: v.booking.note, status, source: 'website', ip_hash: ipHash,
      ...(v.booking.address ? { customer_address: v.booking.address } : {}),   // builder item 471 (0440)
      ...(dep ? { deposit_cents: dep.cents, deposit_refund_hours: dep.refund_hours, deposit_state: 'due', deposit_account: dep.account, hold_until: new Date(Date.now() + (HOLD_MINUTES + 5) * 60_000).toISOString() } : {}),
    };
  save.sent = true;
  let ins = await svc('presence_appointments', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) });
  // builder item 471: before 0440 is applied the bookings have no address column; the booking still lands,
  // with the address kept in its note
  if (ins.status === 400 && row.customer_address && /customer_address/.test(JSON.stringify(ins.json ?? ''))) {
    const { customer_address, ...rest } = row;
    ins = await svc('presence_appointments', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...rest, note: [rest.note, `Address for the visit: ${customer_address}`].filter(Boolean).join('\n').slice(0, 1000) }) });
  }
  // The atomic no-double-book guard: a concurrent identical slot hits the unique index (409), and
  // since 0560 an overlapping one the exclusion rule (400, 23P01): either is turned into a calm message.
  if (takenNow(ins)) {
    const mine = await sameBookingAgain(siteId, v.booking);
    if (mine) return againAnswer(mine, type, v.booking.slot_start, tz, calmOk, cors);
    return json({ error: 'slot_taken', message: 'Sorry — that time was just taken. Please pick another.' }, 409, cors);
  }
  if (!ins.ok || !rows(ins)[0]) return json({ error: 'write_failed', message: 'That didn’t go through — please try again.' }, 502, cors);
  const appt = rows(ins)[0];

  if (dep) {
    // item 312: Stripe's payment page; nothing goes to the customer or the owner until it's paid
    const when = humanSlot(v.booking.slot_start, tz) || v.booking.slot_start;
    const page = await openDepositPage(appt, { service: type.name, when, email: v.booking.email });
    if (!page.ok) {
      await svc(`presence_appointments?id=eq.${appt.id}&status=eq.held`, { method: 'DELETE' }).catch(() => {});   // never booked: the time is free again
      return json({ error: 'deposit_unavailable', message: 'We couldn’t open the payment page for the deposit just now, so nothing is booked. Please try again in a minute.' }, 503, cors);
    }
    return calmOk(heldMessage(type.name, when, dep.cents, dep.refund_hours, page.payBy, tz), { status: 'held', when, service: type.name, hold_until: page.holdUntil, pay: { url: page.url, label: `Pay the ${priceText(dep.cents)} deposit`, host: 'checkout.stripe.com' } });
  }

  // Fan-out (all best-effort, non-blocking): customer confirmation email + owner
  // notice (bell + push) + owner email. Reuse the ONE of each — no new systems.
  // Item 203: the confirmation is a site's automatic reply, so one a day to an address and
  // none to the do-not-send list; the page shows the booking's links either way. It is the
  // customer's own appointment, so it still goes when the day's count can't be read.
  // Item 391: past the site's day of automatic replies the booking still lands, and the owner is told no confirmation went.
  // Item 765: the business's name is the one thing not read yet; it's read while the reply is counted,
  // for the page's links and the email alike.
  const bits = bookingBits(siteId, { loc: settings.locRead, settings: settings.settingsRead, opts: optionsIn(options), live: reads.live });
  const [verdict, links] = await Promise.all([
    appt.customer_email ? autoReplyVerdict('booking', siteId, String(appt.customer_email), { failOpen: true, suppressed: reads.suppressed }) : 'unchecked' as const,
    linksForPage(appt, true, bits),
  ]);
  const mailed = !!appt.customer_email && verdict === 'send';
  // Review Dec 13, 02 #4: handed to the runtime, which finishes them after the answer; started bare,
  // the worker could wind down first, and the owner never heard of a booked visit
  runAfterResponse(Promise.all([
    mailed ? notifyCustomer(siteId, appt, status, '', bits).catch(() => {}) : null,
    notifyOwnerOfBooking(siteId, appt, status, verdict === 'site_ceiling').catch(() => {}),
  ]));

  const when = humanSlot(v.booking.slot_start, tz) || v.booking.slot_start;
  return calmOk(bookedMessage(status, type.name, v.booking.slot_start, mailed, !!type.pay_url, v.booking, tz), { status, when, service: type.name, links, pay: payFor(type, status) });
}
const NOT_CHECKED = 'We couldn’t check that time just now, so nothing is booked yet. Please try again in a minute.';
/** Item 765: everything a visitor's booking is judged on, read together. Nothing here writes. Each is
 *  awaited where its answer is judged, so the guards stay in their order (handleBookingCreate). */
function readForBooking(siteId: string, b: { type_id: string; slot_start: string; email: string; phone: string; name: string }, stored?: Map<string, unknown> | null) {
  const live = liveCopy(siteId);   // builder item 978: read once, for the hours, the kind of business and (1094) who it is
  return together({
    live,
    settings: visitorSettings(siteId, live),
    type: bookableType(siteId, b.type_id),
    health: healthNow(siteId, live),
    booked: bookedRows(siteId, b.slot_start.split('T')[0]),
    stored: stored ? Promise.resolve(stored) : storedFor(siteId),
    contact: findBookingContact(siteId, b),
    suppressed: b.email ? askSuppressed(siteId, b.email) : Promise.resolve(null),
  });
}
/** Who on the site's list this booking is for: their id, 'none', or null when it can't be told. */
async function findBookingContact(siteId: string, b: { email: string; phone: string; name: string }): Promise<string | 'none' | null> {
  // item 110 (K1): found whatever the capitals. A read that fails still tries to add them: the
  // database keeps one person per email
  if (b.email) return rows(await svc(`presence_contacts?site_id=eq.${siteId}&${emailMatch(b.email)}&deleted_at=is.null&select=id&limit=1`))[0]?.id || 'none';
  // builder 832: a phone-only booking makes (or finds) its person by all the phone's digits and their name
  return b.phone ? await findPhoneContact(siteId, String(b.phone), String(b.name || '')) : null;
}
async function addBookingContact(siteId: string, b: { email: string; phone: string; name: string }): Promise<string | null> {
  if (!b.email) return await addPhoneContact(siteId, String(b.phone), String(b.name || ''));
  const ins = await svc('presence_contacts', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: siteId, name: b.name, email: normEmail(b.email), phone: b.phone }) });   // kept lower-cased like every contact
  return rows(ins)[0]?.id || null;
}

/** Builder item 312: the service's pay link, once the booking is confirmed. A customer pays for a
 *  booking the business has said yes to, never for a request it may still turn down: a request
 *  hears that the link comes with the confirmation (bookedMessage). */
export function payFor(type: { pay_url?: string }, status: string): { url: string; label: string; host: string } | undefined {
  if (status !== 'confirmed') return undefined;
  const c = payLinkCheck(type.pay_url);
  return c.ok && c.url ? { url: c.url, label: 'Pay online', host: c.host } : undefined;
}
/** Item 312: the words for a time held while its deposit is paid: how much, until when (in the
 *  business's own time), what happens if it isn't paid, and the service's refund rule. */
export function heldMessage(service: string, when: string, cents: number, refundHours: number | null, payByMs: number, tz: string): string {
  const until = humanSlot(wallString(utcToWall(payByMs, tz)), tz, payByMs)?.split(' at ')[1] || '';
  return `One more step: pay the ${priceText(cents)} deposit to book ${service} on ${when}. The time is held for you${until ? ` until ${until}` : ` for ${HOLD_MINUTES} minutes`}. If it isn’t paid by then, the time goes back and nothing is charged. ${depositRuleText(refundHours)}`;
}
/** The same person sending the same time again (a slow first try): a booking hears it went
 *  through; a time still held hears its own payment page again while it's open. */
async function againAnswer(mine: any, type: any, slot: string, tz: string, calmOk: (m: string, x?: Record<string, unknown>) => Response, cors: Record<string, string>): Promise<Response> {
  const clock = String(mine.timezone || tz), when = humanSlot(slot, clock) || slot;
  if (mine.status === 'held') {
    const payBy = (Date.parse(String(mine.hold_until || '')) || 0) - HOLD_GRACE_MS;
    if (/^https:\/\//.test(String(mine.deposit_url || '')) && payBy > Date.now()) {
      return calmOk(heldMessage(type.name, when, Number(mine.deposit_cents), mine.deposit_refund_hours ?? null, payBy, clock), { status: 'held', when, service: type.name, hold_until: mine.hold_until, pay: { url: mine.deposit_url, label: `Pay the ${priceText(mine.deposit_cents)} deposit`, host: 'checkout.stripe.com' } });
    }
    return json({ error: 'slot_taken', message: 'Sorry — that time was just taken. Please pick another.' }, 409, cors);
  }
  // builder item 580: the same words as the first answer, with how they'll hear back (mailed when there's an email)
  return calmOk(bookedMessage(mine.status, type.name, slot, !!mine.customer_email, !!type.pay_url, { email: mine.customer_email, phone: mine.customer_phone }, clock), { status: mine.status, when, service: type.name, links: await linksForPage(mine, false), pay: payFor(type, mine.status) });
}
const HOLD_GRACE_MS = 120_000;   // commerce/deposits.ts HOLD_GRACE_S: the hold ends this long after the page closes

/** The same, read from the booking's service: its link as it is now, so a link the owner fixed
 *  after the booking is the one that goes out. A service removed since keeps its link for the
 *  bookings already made. Never throws. */
async function servicePay(siteId: string, typeId: unknown, status: string): Promise<ReturnType<typeof payFor>> {
  if (status !== 'confirmed' || !UUID_RE.test(String(typeId || ''))) return undefined;
  const t = rows(await svc(`presence_appointment_types?id=eq.${typeId}&site_id=eq.${siteId}&select=pay_url&limit=1`).catch(() => ({ json: [] })))[0];
  return t ? payFor(t, status) : undefined;
}

/** Item 149: the widget's "you're booked" shows the calendar links and the private
 *  change-or-cancel link, so someone who left only a phone number has them too. A retry
 *  that matched an earlier booking only by its email or phone (sameBookingAgain) proves
 *  nothing about who sent it, so it gets the Google and Outlook links and nothing that
 *  carries the private link (the calendar file's address does too). */
async function linksForPage(appt: any, madeNow = true, known?: ReturnType<typeof bookingBits>): Promise<BookingLinks | undefined> {
  try {
    const bits = await (known || bookingBits(String(appt.site_id)));
    const open = madeNow && manageState(appt, { selfManage: bits.opts.self_manage, leadHours: bits.leadHours }, Date.now()) === 'open';
    const { links } = await bookingLinks(appt, bits.biz, open);
    return madeNow ? links : { ...links, ics: '', manage: '' };
  } catch { return undefined; }
}

// Builder item 580: the thank-you names the day and the time booked and how the visitor will hear back:
// by email when they left one, else by a call to the number they left (a phone-only booking gets no email).
// Item 977: and whose clock the time is on (`tz`), as everything a customer reads does.
export function bookedMessage(status: string, service: string, slotLocal: string, mailed = true, pays = false, to: { email?: string; phone?: string } = {}, tz = ''): string {
  const when = humanSlot(slotLocal, tz) || slotLocal;
  const email = String(to.email || '').trim(), phone = String(to.phone || '').trim();
  if (status === 'confirmed') {
    const hear = mailed ? ` A confirmation is on its way to ${email || 'your email'}.` : email ? '' : phone ? ` No email was left, so none will come: note the day and time. They’ll call ${phone} if anything changes.` : '';
    return `You’re booked for ${service} — ${when}.${hear}${pays ? ' You can pay online now.' : ''}`;
  }
  const hear = email ? `You’ll get an email at ${email} once it’s confirmed` : phone ? `They’ll call you at ${phone} to confirm it` : 'You’ll hear back once it’s confirmed';
  return `Thanks — your ${service} request for ${when} was received. ${hear}${pays ? ', with a link to pay online' : ''}.`;
}

/** Item 131: the widget gives up after 15 seconds with no answer and invites another try,
 *  and a slow answer may still have booked the first. The same person (email or phone) on
 *  the same service and time in the last ten minutes is that booking, so they hear it went
 *  through, not that their own time "was just taken". Nothing is sent twice. */
export const REBOOK_WINDOW_MIN = 10;
async function sameBookingAgain(siteId: string, b: { type_id: string; slot_start: string; email: string; phone: string }): Promise<{ status: string; [k: string]: unknown } | null> {
  const since = new Date(Date.now() - REBOOK_WINDOW_MIN * 60_000).toISOString();
  const digits = (x: unknown) => String(x ?? '').replace(/\D/g, '');
  const found = rows(await svc(`presence_appointments?site_id=eq.${siteId}&slot_start_local=eq.${encodeURIComponent(b.slot_start)}&type_id=eq.${b.type_id}&status=in.(${TAKEN})&created_at=gte.${since}&select=*&limit=5`));
  const hit = found.find((a) => (b.email && String(a.customer_email || '').toLowerCase() === b.email) || (b.phone && digits(b.phone).length >= 7 && digits(a.customer_phone) === digits(b.phone)));
  return hit ? { ...hit, status: String(hit.status) } : null;
}

/** Builder item 312: a held booking's deposit is paid (commerce/deposits.ts), so it's a booking
 *  now: the customer's confirmation and the owner's alert go out as for any new booking, with
 *  the deposit in them. Called once, by whichever road settled it first. */
export async function afterDepositPaid(appt: any): Promise<void> {
  const siteId = String(appt.site_id), status = String(appt.status);
  const verdict = appt.customer_email ? await autoReplyVerdict('booking', siteId, String(appt.customer_email), { failOpen: true }) : 'unchecked';
  await Promise.all([
    appt.customer_email && verdict === 'send' ? notifyCustomer(siteId, appt, status).catch(() => {}) : null,
    notifyOwnerOfBooking(siteId, appt, status, verdict === 'site_ceiling').catch(() => {}),
  ]);
}
/** Item 312: a paid deposit, as the booking's emails say it. */
const depositRows = (a: any) => a?.deposit_state === 'paid' && a.deposit_cents
  ? `<tr><td style="padding:2px 12px 2px 0;color:#666">Deposit</td><td>${esc(priceText(a.deposit_cents))} paid</td></tr>` : '';

async function notifyCustomer(siteId: string, appt: any, status: string, moved = '', known?: ReturnType<typeof bookingBits>): Promise<void> {
  const to = String(appt.customer_email || '');
  if (!to) return;                                            // phone-only booking → no email to send
  // One wave: the business (name, address, what the owner allows), its brand, and where
  // "just reply" goes — the business owner's own email (item 72), never the platform's.
  // Item 149: it ends with the calendar links and the private change-or-cancel link, and
  // carries the booking as a calendar file. `moved` is the time it had, when it moved.
  // Builder item 1094: all of it as the live site has the business (lib/booking_links.ts), its footer and sender too.
  const bits = known || bookingBits(siteId);
  const [mail, brand, replyTo, pay] = await Promise.all([
    bookingMail({ ...appt, site_id: siteId }, Date.now(), bits),
    loadEmailBrand(siteId, { live: bits.then((b) => b.live) }),
    ownerReplyTo(siteId),
    moved ? undefined : servicePay(siteId, appt.type_id, status),
  ]);
  const biz = mail.biz.name || 'the team';
  const when = humanSlot(String(appt.slot_start_local || ''), appt.timezone) || String(appt.slot_start_local || '');
  const price = priceText(appt.price_cents);
  const head = moved ? 'Your booking has moved' : status === 'confirmed' ? 'Your booking is confirmed' : 'We got your booking request';
  const lead = moved
    ? `Your booking with ${esc(biz)} is at its new time.${status === 'confirmed' ? '' : ' They’ll confirm it shortly.'}`
    : status === 'confirmed'
      ? `You’re booked with ${esc(biz)}.`
      : `Thanks for booking with ${esc(biz)} — we’ll confirm shortly.`;
  const body =
    `<p>${lead}</p>` +
    `<table style="margin:8px 0;border-collapse:collapse"><tr><td style="padding:2px 12px 2px 0;color:#666">Service</td><td><b>${esc(appt.type_name)}</b></td></tr>` +
    `<tr><td style="padding:2px 12px 2px 0;color:#666">When</td><td><b>${esc(when)}</b></td></tr>` +
    (moved ? `<tr><td style="padding:2px 12px 2px 0;color:#666">Was</td><td>${esc(moved)}</td></tr>` : '') +
    (price ? `<tr><td style="padding:2px 12px 2px 0;color:#666">Price</td><td>${esc(price)}</td></tr>` : '') +
    depositRows(appt) +
    `</table>` +
    (status === 'confirmed' ? '' : `<p style="color:#666">This time is being held for you — you’ll get a confirmation once it’s approved.</p>`) +
    // item 312: the rule they booked with, while the deposit is theirs to get back
    (appt.deposit_state === 'paid' ? `<p style="color:#666;font-size:.9rem">${esc(depositRuleText(appt.deposit_refund_hours ?? null))}${status === 'confirmed' ? '' : ' If they can’t take the booking, the deposit is refunded in full.'}</p>` : '') +
    // item 312: the service's pay link, with where it goes, once the booking is confirmed
    (pay ? `<p class="cta"><a href="${esc(pay.url)}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Pay online</a></p>` +
      `<p style="color:#666;font-size:.9rem">The link opens ${esc(pay.host)}, where ${esc(biz)} takes payments.</p>` : '') +
    mail.html;
  // A booking confirmation is transactional (a direct response to the customer's own
  // action) → critical:true survives an opt-out but still respects bounces. Sales item 78:
  // it comes from the business (asBusiness: its name as the sender, its footer).
  await sendEmail(to, `${head} — ${appt.type_name}`, body, brand, { critical: true, asBusiness: true, replyTo, attachments: mail.attachments });
}

export async function notifyOwnerOfBooking(siteId: string, appt: any, status: string, unconfirmed = false): Promise<void> {
  // item 391: the site's automatic replies for the day are used up, so the customer got no email
  const noMail = unconfirmed ? ' We didn’t email them a confirmation: your website has sent the most automatic emails it sends in a day. Please confirm with them yourself.' : '';
  const site = rows(await svc(`presence_sites?id=eq.${siteId}&select=client_id&limit=1`))[0];
  const clientId = site?.client_id || '';
  const when = humanSlot(String(appt.slot_start_local || '')) || String(appt.slot_start_local || '');
  const who = [appt.customer_name, appt.customer_email, appt.customer_phone].filter(Boolean).join(' · ');
  // Owner notice on the ONE model (→ bell + push), once per appointment (period = its id).
  if (clientId) {
    await raiseNotice({
      siteId, clientId, kind: 'new_booking', period: `appt:${appt.id}`,
      headline: `New booking: ${String(appt.type_name).slice(0, 60)} — ${when}`,
      body: `${who || 'Someone'} booked online${appt.deposit_state === 'paid' ? ` and paid a ${priceText(appt.deposit_cents)} deposit` : ''}${status === 'confirmed' ? '' : ' — waiting for your confirmation'}.${noMail}`,
    }).catch(() => {});
  }
  // Owner email (best-effort). Builder item 515: the one rule for every site alert, Business
  // details, then the customer's own email, then the studio that looks after the site
  const r = await siteAlertRecipient(siteId);
  const to = r.to;
  if (!to) { console.warn(`[booking-alert] nobody to tell about a booking on site ${siteId}: no email in Business details, on the customer or at a studio (non-fatal)`); return; }
  // builder item 449: past 20 alerts this hour for this site, the rest wait for one summary
  const { ownerAlertGate } = await import('../lib/owner_alerts.ts');
  if (!(await ownerAlertGate(siteId, r.ownerClientId || clientId))) return;
  const brand = await loadEmailBrand(siteId);
  const price = priceText(appt.price_cents);
  const sc = alertForStudio(r, '');   // only its "why this came to you" line: the subject names the site itself
  const where = r.via === 'studio' ? `?client=${encodeURIComponent(siteId)}` : '';
  // Sales item 74: the owner hears about every booking, unsubscribed or not (critical)
  await sendEmail(String(to), `New booking — ${appt.type_name}${r.via === 'studio' ? ` on ${r.businessName || 'a client'}’s website` : ''}`,
    `<p>You have a new booking${status === 'confirmed' ? '' : ' request'} from ${r.via === 'studio' ? `${esc(r.businessName || 'a client')}’s` : 'your'} website.</p>` +
    `<p><b>${esc(appt.type_name)}</b> — ${esc(when)}${price ? ` · ${esc(price)}` : ''}</p>` +
    (appt.deposit_state === 'paid' ? `<p>They paid a ${esc(priceText(appt.deposit_cents))} deposit, straight into your Stripe account.</p>` : '') +
    `<p>${esc(who)}</p>${appt.customer_address ? `<p>Where: ${esc(String(appt.customer_address).slice(0, 300))}</p>` : ''}${appt.note ? `<p style="color:#666">“${esc(String(appt.note).slice(0, 400))}”</p>` : ''}` +   // builder item 471: where to come
    (noMail ? `<p><b>${esc(noMail.trim())}</b></p>` : '') + sc.why +
    `<p class="cta"><a href="${siteBase()}/presence.html${where}#bookings" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">See it in your workspace →</a></p>`, brand, { critical: true });
}

// ═══════════════════════════ OWNER (authed) endpoints ════════════════════════
// Site-scoped via the boundary gate in index.ts (a client_reviewer never reaches
// these). The owner defines services + availability and manages appointments.

const needsStep = (cors: Record<string, string>) =>
  json({ error: 'unavailable', message: 'Online booking needs a one-time database update before it can be switched on.' }, 503, cors);
// builder items 677 and 969 (F827): a busy moment was told that way too. Only an answer that says the table or a column isn't
// there is that. The page reads a 503 as "not switched on yet", and adds a second, unlinked service on one, so this is a 502.
type Answer = Parameters<typeof tableMissing>[0];
const notThere = (r: Answer) => tableMissing(r) || /42703|PGRST204/.test(String(r?.text || ''));
const unavailable = (cors: Record<string, string>, r?: Answer) => notThere(r) ? needsStep(cors)
  : json({ error: 'try_again', message: 'We couldn’t reach your bookings just now. Try again in a moment.' }, 502, cors);

/** Builder item 978: the main location as it is typed, and the live site's copy, for what the owner is told about the two.
 *  Undefined when it couldn't be read; null when there is none. */
const typedPlace = (siteId: string) => svc(`presence_locations?site_id=eq.${siteId}&select=*&order=created_at.asc&limit=1`).then((r) => mustRows(r, 'the location')[0] ?? null).catch(() => undefined);
const liveNow = (siteId: string) => liveCopy(siteId).catch(() => undefined);
/** The line for the Hours card and Bookings (lib/hours_note.ts). `week` is Bookings' own week as it was typed; with none in
 *  it, bookings follow the business hours. */
const typedIn = (week: unknown) => Array.isArray(week) && week.some((d) => Array.isArray(d) && d.length);
function noteOf(on: boolean, own: BookingConfig, week: unknown, place: any, live: LiveCopy | null | undefined, only: 'unsaved' | 'closed' | '' = ''): string {
  return hoursNote({
    on, own: !followsBusinessHours(own.weekly), only, week: typedIn(week) ? week : place?.hours_mode === 'always' ? [] : place?.hours,
    typed: withHoursOf(place, own), live: place === undefined ? undefined : live && withHoursOf(live.place, own),
    goes: { typed: place?.goes_to_customers === true, live: live?.place?.goes_to_customers === true }, today: nowLocal(own.timezone).slice(0, 10),
  });
}
/** Builder item 1092: the line about "Temporarily closed" (lib/hours_note.ts closedNote), with the bookings still to come counted as
 *  the Upcoming list has them. Asked for only while the business is marked closed and online booking is on. */
async function closedLine(siteId: string, on: boolean, keep: boolean, place: any, live: LiveCopy | null | undefined): Promise<string> {
  const typed = place?.temporarily_closed === true;
  if (!on) return '';
  const coming = typed ? await svcCount(`presence_appointments?site_id=eq.${siteId}&status=in.(${TAKEN})&slot_start=gte.${new Date().toISOString()}`) : 0;
  return closedNote({ typed, live: live ? live.place?.temporarily_closed === true : live, keep, coming });
}
export async function handleBookingSettingsGet(site: SiteRow, cors: Record<string, string>): Promise<Response> {
  const [r, opts, place, live] = await Promise.all([svc(`presence_booking_settings?site_id=eq.${site.id}&select=*&limit=1`), bookingOptions(site.id), typedPlace(site.id), liveNow(site.id)]);
  if (!r.ok) return unavailable(cors, r);
  const row = rows(r)[0];
  const config = normalizeBookingConfig({ timezone: place?.timezone, ...(row || {}) });
  // item 291: no booking hours of their own means the business hours, which the desk shows
  const follows = followsBusinessHours(config.weekly);
  if (follows && place === undefined) return unavailable(cors);   // builder item 978: hours that couldn't be read were shown as "not set yet"
  const biz = follows ? withHoursOf(place, config).weekly : null;
  // builder item 978: what waits for a publish, in words; and a health practice on the live site alone, until then ('live')
  Object.assign(config, { hours_note: noteOf(!!(row && row.enabled), config, row?.weekly, place, live), ...(isHealthPractice(live?.kind) ? { health_practice: 'live' } : {}) });
  // builder item 998: whose clock bookings are on, and what there is to ask about it; an address that couldn't be read asks nothing
  const clock = clockAsk(place === undefined ? { bookings: row?.timezone } : { site: place?.timezone, bookings: row?.timezone, address: place, kept: opts.zone_kept });
  // item 149: whether customers change or cancel themselves, and how the owner's own calendar stands
  // item 312: where deposits stand (Connect on, the business's Stripe connected and ready)
  // builder item 555: the Bookings view says what a health practice's visitors see (lib/health_practice.ts)
  const [calendar, deposits, health, closed_note] = await Promise.all([calendarStatus(site.id, opts), depositsState(site.id).then(accountView).catch(() => null), healthSite(site.id, false),
    closedLine(site.id, !!(row && row.enabled), opts.keep_when_closed === true, place, live)]);
  return json({ data: { enabled: !!(row && row.enabled), intro: String(row?.intro || ''), ...config, hours_from: biz ? 'business' : 'own', ...(biz ? { business_weekly: biz } : {}), self_manage: opts.self_manage, review_asks: opts.review_asks === true, keep_when_closed: opts.keep_when_closed === true, closed_note, clock, calendar, deposits, ...(health ? { health_practice: true } : {}) } }, 200, cors);
}

export async function handleBookingSettingsPut(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  // item 149: a save without the hours is the change-or-cancel switch or the calendar address
  if (b && typeof b === 'object' && !Array.isArray(b) && !('weekly' in b) && ('self_manage' in b || 'calendar_url' in b || 'review_asks' in b || 'keep_when_closed' in b || 'keep_zone' in b)) return saveBookingOptions(b, site, principal, cors);   // builder item 494: review_asks; 998: keep_zone
  const config = normalizeBookingConfig(b);
  // Builder item 1093: hours typed there that open nothing at all (9 AM to 9 AM, say) were saved empty, and bookings went over
  // to the business's hours without a word. The hours stay as they were, the rest is saved, and the owner reads why. Closing
  // every day there still means the business's hours, and that is said too.
  const only = !followsBusinessHours(config.weekly) ? '' : typedIn(b?.weekly) ? 'unsaved' : b?.hours_from === 'own' ? 'closed' : '';
  // Builder item 998: the time zone is picked in Business details, so a save from here names none and the one there is stays; a
  // first save starts on the business's. One that names a zone comes from a page that was open since before, and is heard.
  const named = !!String(b?.timezone || '').trim();
  if (only === 'unsaved' || !named) {
    const [was, place] = await Promise.all([svc(`presence_booking_settings?site_id=eq.${site.id}&select=weekly,timezone&limit=1`), named ? null : typedPlace(site.id)]);
    if (!was.ok) return unavailable(cors, was);
    if (only === 'unsaved') config.weekly = normalizeBookingConfig(rows(was)[0] || {}).weekly;
    const zone = rows(was)[0]?.timezone || place?.timezone;
    if (!named && place === undefined && !zone) return unavailable(cors);
    if (!named && zone) config.timezone = String(zone);
  }
  const intro = String(b?.intro ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
  const enabled = b?.enabled === true;
  const payload = {
    site_id: site.id, enabled, intro,
    weekly: config.weekly, closed_dates: config.closed_dates,
    slot_interval_min: config.slot_interval_min, buffer_min: config.buffer_min,
    lead_time_hours: config.lead_time_hours, max_days_ahead: config.max_days_ahead,
    timezone: config.timezone, auto_confirm: config.auto_confirm, updated_at: new Date().toISOString(),
  };
  const up = await svc('presence_booking_settings?on_conflict=site_id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify(payload),
  });
  if (!up.ok) return unavailable(cors, up);
  // builder item 978: what these hours do now, and what waits for a publish; the save is in whatever these two reads find
  const [place, live, opts] = await Promise.all([typedPlace(site.id), liveNow(site.id), bookingOptions(site.id)]);
  const closed_note = await closedLine(site.id, enabled, opts.keep_when_closed === true, place, live);   // builder item 1092
  return json({ data: { ok: true, enabled, intro, ...config, hours_note: noteOf(enabled, config, b?.weekly, place, live, only), closed_note } }, 200, cors);
}

/** Item 149: let customers change or cancel (on or off), and the owner's own calendar:
 *  a new address is read before it's kept, so the owner hears at once if it can't be. */
async function saveBookingOptions(b: any, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const change: Partial<BookingOptions> = {};
  let first: BusyCache | null = null;
  if ('self_manage' in b) change.self_manage = b.self_manage !== false;
  if ('review_asks' in b) change.review_asks = b.review_asks === true;   // builder item 494
  if ('keep_when_closed' in b) change.keep_when_closed = b.keep_when_closed === true;   // builder item 1092
  if (b.keep_zone === true) {   // builder item 998: "Keep Pacific time", for an address on another clock; asked again once the address changes
    const place = await typedPlace(site.id);
    if (place === undefined) return unavailable(cors);
    change.zone_kept = keptKey({ site: place?.timezone, address: place });
  }
  if ('calendar_url' in b) {
    const raw = String(b.calendar_url ?? '').trim();
    if (!raw) { change.calendar_url = ''; change.calendar_host = ''; }
    else {
      const u = calendarUrl(raw);
      if (!u.ok) return json({ error: 'calendar_bad', message: CALENDAR_SAY.bad }, 422, cors);
      const cfg = (await loadSettings(site.id))?.config || normalizeBookingConfig({});
      const now = Date.now();
      const r = await readCalendar(u.url, cfg, now);
      if (!r.ok) return json({ error: `calendar_${r.error}`, message: CALENDAR_SAY[r.error] }, 422, cors);
      change.calendar_url = u.url; change.calendar_host = u.host;
      const at = new Date(now).toISOString();
      first = { for: await urlKey(u.url), at, tried: at, ok: true, ranges: r.ranges };
    }
  }
  const by = principal.email || principal.userId || 'system';
  const opts = await updateReservedJson<BookingOptions>(site.id, RESERVED_NAMES.bookingOptions, (cur) => ({ self_manage: true, calendar_url: '', calendar_host: '', ...(cur && typeof cur === 'object' ? cur as object : {}), ...change }), by);
  if (!opts) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  if (first) await writeReservedJson(site.id, RESERVED_NAMES.bookingBusy, first, by);
  // disconnected: the busy times read from it go too
  else if (change.calendar_url === '') await writeReservedJson(site.id, RESERVED_NAMES.bookingBusy, { for: '', at: '', tried: '', ok: null, ranges: [] }, by);
  return json({ data: { ok: true, self_manage: opts.self_manage !== false, review_asks: opts.review_asks === true, keep_when_closed: opts.keep_when_closed === true, calendar: await calendarStatus(site.id, opts) } }, 200, cors);
}

// Builder item 312: a service's pay link comes back with where it goes, so the owner sees at a glance.
const TYPE_COLS = '*';   // every column: the pay link (0382) and the deposit (0383) ride along, and it reads the same either side of them
const ownerType = (t: any) => {
  const pay = payLinkCheck(t?.pay_url);
  const n = normalizeAppointmentType(t);
  const dep = n.ok ? n.type : null;
  return {
    id: t.id, name: t.name, duration_min: t.duration_min, price_cents: t.price_cents ?? null, description: t.description || '', active: t.active !== false, sort_order: t.sort_order ?? 0,
    offering_id: t.offering_id || null,   // builder item 740: the service of the site's own list it is (0633)
    price_text: priceText(t.price_cents), pay_url: pay.ok ? pay.url : '', pay_host: pay.ok ? pay.host : '',
    // item 312, part two: its deposit and the rule the customer is shown
    deposit_cents: dep?.deposit_cents ?? null, deposit_refund_hours: dep?.deposit_cents ? dep.deposit_refund_hours ?? null : null,
    deposit_text: dep?.deposit_cents ? `${priceText(dep.deposit_cents)} deposit` : '', deposit_rule: dep?.deposit_cents ? depositRuleText(dep.deposit_refund_hours ?? null) : '',
  };
};
/** Item 312, part two: the deposit a save names, checked; undefined when it names none. Setting
 *  one needs the business's own Stripe connected and able to take payments (the reason why not
 *  comes back to the owner); taking one off never does. */
async function depositFrom(b: any, siteId: string): Promise<{ ok: true; set: { deposit_cents: number | null; deposit_refund_hours: number | null } | undefined } | { ok: false; status: number; body: Record<string, unknown> }> {
  if (!b || typeof b !== 'object' || !('deposit_cents' in b)) return { ok: true, set: undefined };
  const c = depositChoice(b);
  if (!c.ok) return { ok: false, status: 422, body: { error: 'validation', field: c.field, message: c.error } };
  if (c.deposit_cents != null) {
    const st = await depositsState(siteId);
    if (!st.on) return { ok: false, status: 409, body: { error: 'deposits_unavailable', field: 'deposit_cents', why: st.why, message: DEPOSITS_SAY[st.why] } };
  }
  return { ok: true, set: { deposit_cents: c.deposit_cents, deposit_refund_hours: c.deposit_refund_hours } };
}
/** Item 312: the pay link a save names, checked. `undefined` when the save doesn't name one,
 *  so an editor that doesn't know about pay links never clears one. */
function payLinkFrom(b: any): { ok: true; url: string | undefined } | { ok: false; error: string } {
  if (!b || typeof b !== 'object' || !('pay_url' in b)) return { ok: true, url: undefined };
  const c = payLinkCheck(b.pay_url);
  return c.ok ? { ok: true, url: c.url } : c;
}
/** Builder item 987: a price a save names is whole cents up to $100,000, or nothing. Anything else ("1,200" or "$60" as
 *  they were typed, half a cent, too much) used to be saved as no price without a word; now it is said, nothing written. */
function priceNo(b: any, cors: Record<string, string>): Response | null {
  const v = b?.price_cents, n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  if (v == null || v === '' || (Number.isInteger(n) && n >= 0 && n <= 10_000_000)) return null;
  return json({ error: 'validation', field: 'price_cents', message: 'Write one amount up to $100,000, like 60 or 1,200.' }, 422, cors);
}

/** Builder item 996: a deposit larger than the price was saved without a word ($60 with a $100 deposit). Said where both are
 *  set and the price is above 0; `d` is the deposit that would stand beside the price. */
const depositOver = (price: unknown, d: unknown): boolean => Number(price) > 0 && Number(d) > Number(price);
const depositNo = (cors: Record<string, string>): Response => json({ error: 'validation', field: 'deposit_cents', message: DEPOSIT_SAY.over }, 422, cors);

export async function handleBookingTypesList(site: SiteRow, cors: Record<string, string>): Promise<Response> {
  const r = await svc(`presence_appointment_types?site_id=eq.${site.id}&deleted_at=is.null&select=${TYPE_COLS}&order=sort_order.asc,name.asc&limit=60`);
  if (!r.ok) return unavailable(cors, r);
  return json({ data: { types: rows(r).map(ownerType) } }, 200, cors);
}

export async function handleBookingTypeCreate(req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const n = normalizeAppointmentType(b);
  if (!n.ok) return json({ error: 'validation', message: n.error }, 422, cors);
  const no = priceNo(b, cors); if (no) return no;
  const pay = payLinkFrom(b);
  if (!pay.ok) return json({ error: 'validation', field: 'pay_url', message: pay.error }, 422, cors);
  const dep = await depositFrom(b, site.id);
  if (!dep.ok) return json(dep.body, dep.status, cors);
  const t = n.type;
  if (depositOver(t.price_cents, dep.set?.deposit_cents)) return depositNo(cors);
  const ins = await svc('presence_appointment_types', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: site.id, name: t.name, duration_min: t.duration_min, price_cents: t.price_cents ?? null, description: t.description || '', active: t.active, sort_order: t.sort_order, ...(pay.url ? { pay_url: pay.url } : {}), ...(dep.set?.deposit_cents ? dep.set : {}) }) });
  if (!ins.ok || !rows(ins)[0]) return unavailable(cors, ins);
  return json({ data: ownerType(rows(ins)[0]) }, 201, cors);
}

export async function handleBookingTypeUpdate(req: Request, site: SiteRow, id: string, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const n = normalizeAppointmentType({ ...b, id });
  if (!n.ok) return json({ error: 'validation', message: n.error }, 422, cors);
  const no = priceNo(b, cors); if (no) return no;
  const pay = payLinkFrom(b);
  if (!pay.ok) return json({ error: 'validation', field: 'pay_url', message: pay.error }, 422, cors);
  const dep = await depositFrom(b, site.id);
  if (!dep.ok) return json(dep.body, dep.status, cors);
  const t = n.type;
  let d: unknown = dep.set?.deposit_cents;
  if (t.price_cents && !dep.set) {   // a save that names no deposit leaves the one there is
    const cur = await svc(`presence_appointment_types?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=${TYPE_COLS}&limit=1`).catch(() => null);
    if (!cur || !cur.ok) return json({ error: 'try_again', message: 'We couldn’t read this service’s deposit just now, so nothing was saved. Try again in a moment.' }, 502, cors);
    d = rows(cur)[0]?.deposit_cents;
  }
  if (depositOver(t.price_cents, d)) return depositNo(cors);
  const up = await svc(`presence_appointment_types?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=${TYPE_COLS}`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ name: t.name, duration_min: t.duration_min, price_cents: t.price_cents ?? null, description: t.description || '', active: t.active, sort_order: t.sort_order, ...(pay.url !== undefined ? { pay_url: pay.url } : {}), ...(dep.set || {}), updated_at: new Date().toISOString() }) });
  if (!up.ok) return unavailable(cors, up);
  if (!rows(up)[0]) return json({ error: 'not_found', message: 'That service no longer exists.' }, 404, cors);
  return json({ data: ownerType(rows(up)[0]) }, 200, cors);
}

export async function handleBookingTypeDelete(site: SiteRow, id: string, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  const up = await svc(`presence_appointment_types?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ deleted_at: new Date().toISOString(), active: false }) });
  if (!up.ok) return unavailable(cors, up);
  if (!rows(up)[0]) return json({ error: 'not_found', message: 'Nothing to remove.' }, 404, cors);
  return json({ data: { ok: true } }, 200, cors);
}

// ── Builder item 740: "Can be booked online" on a service of the site's own list ──
// PUT /offerings/:id/booking { bookable, duration_min?, price_cents? }. Ticked, the service's booking service is made or
// switched back on with its name, its order and its price: a plain price ("$95") is taken as it is, words ("From $95")
// keep the number asked here. Unticked, it stops new bookings, keeps every booking made, and says how many are still to
// come. A database before 0633 has no link: it says so and changes nothing.
export async function handleOfferingBooking(req: Request, site: SiteRow, offeringId: string, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json', message: 'That didn’t come through. Try again.' }, 400, cors); }
  if (!UUID_RE.test(offeringId)) return json({ error: 'not_found', message: 'We couldn’t find that service.' }, 404, cors);
  // review of PR 720 (S5): only a yes or a no is a choice; anything else changes nothing
  if (typeof b?.bookable !== 'boolean') return json({ error: 'bad_request', message: 'Say whether it can be booked online.' }, 400, cors);
  const offQ = await svc(`presence_offerings?id=eq.${offeringId}&site_id=eq.${site.id}&deleted_at=is.null&select=id,name,price_text,sort_order&limit=1`).catch(() => null);
  if (!offQ || !offQ.ok) return unavailable(cors, offQ);
  const off = rows(offQ)[0];
  if (!off) return json({ error: 'not_found', message: 'We couldn’t find that service.' }, 404, cors);
  const linkQ = await svc(`presence_appointment_types?site_id=eq.${site.id}&offering_id=eq.${offeringId}&deleted_at=is.null&select=${TYPE_COLS}&limit=1`).catch(() => null);
  if (!linkQ || !linkQ.ok) return !notThere(linkQ) ? unavailable(cors) : json({ error: 'needs_update', message: 'Booking a service from this list needs one database step first. Bookings works as before meanwhile.' }, 503, cors);
  const cur = rows(linkQ)[0] || null;
  const now = new Date().toISOString();
  if (b.bookable !== true) {
    if (!cur) return json({ data: { offering_id: offeringId, type: null, future: 0 } }, 200, cors);
    const up = await svc(`presence_appointment_types?id=eq.${cur.id}&site_id=eq.${site.id}&select=${TYPE_COLS}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ active: false, updated_at: now }) });
    if (!up.ok || !rows(up)[0]) return unavailable(cors, up);
    // the bookings already made stay; the owner is told how many are still to come
    const future = await svcCount(`presence_appointments?site_id=eq.${site.id}&type_id=eq.${cur.id}&status=in.(${TAKEN})&slot_start=gte.${encodeURIComponent(now)}`).catch(() => null);
    return json({ data: { offering_id: offeringId, type: ownerType(rows(up)[0]), future: typeof future === 'number' ? future : null } }, 200, cors);
  }
  const dur = Number.isInteger(b.duration_min) ? Math.min(BOOKING_MIN.max, Math.max(BOOKING_MIN.min, b.duration_min)) : (cur?.duration_min ?? BOOKING_MIN.start);
  const no = priceNo(b, cors); if (no) return no;
  const asked = b.price_cents === undefined || b.price_cents === '' ? undefined : b.price_cents === null ? null : Number(b.price_cents);
  const plain = plainCents(off.price_text);
  const price = plain !== null ? plain : asked !== undefined ? asked : (cur?.price_cents ?? null);
  // builder item 996: its deposit is set in Bookings, so this card says where
  if (depositOver(price, cur?.deposit_cents)) return json({ error: 'validation', field: 'price_cents', message: `This one has a ${priceText(cur.deposit_cents)} deposit to book, more than its price. Change the deposit in Bookings first.` }, 422, cors);
  const body = { name: String(off.name || '').slice(0, 120), duration_min: dur, price_cents: price, active: true, sort_order: off.sort_order ?? 0, updated_at: now };
  let reread = false;
  let w = cur
    ? await svc(`presence_appointment_types?id=eq.${cur.id}&site_id=eq.${site.id}&select=${TYPE_COLS}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) })
    : await svc(`presence_appointment_types?select=${TYPE_COLS}`, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ site_id: site.id, offering_id: offeringId, description: '', ...body }) });
  // review of PR 720 (S6): two first ticks at once (a double press, two tabs): the second insert is refused by the one-link
  // rule (0633's index), and the booking service the first one made is the answer, not a failure
  if (!cur && !(w.ok && rows(w)[0])) {
    const again = await svc(`presence_appointment_types?site_id=eq.${site.id}&offering_id=eq.${offeringId}&deleted_at=is.null&select=${TYPE_COLS}&limit=1`).catch(() => null);
    if (again && again.ok && rows(again)[0]) { w = again; reread = true; }
  }
  if (!w.ok || !rows(w)[0]) return unavailable(cors, w);
  return json({ data: { offering_id: offeringId, type: ownerType(rows(w)[0]), future: 0, price_asked: plain === null } }, cur || reread ? 200 : 201, cors);
}

/** Upcoming appointments (default) or ?scope=past for the ones that have been. */
export async function handleBookingAppointments(req: Request, site: SiteRow, cors: Record<string, string>): Promise<Response> {
  const u = new URL(req.url);
  const nowIso = new Date().toISOString();
  if (u.searchParams.get('scope') === 'past') return pastAppointments(site, u.searchParams.get('from') || '', nowIso, cors);
  const scope = 'upcoming';
  // every column (*): reads the same before and after 0383 adds the deposit's
  const r = await svc(`presence_appointments?site_id=eq.${site.id}&select=*&status=in.(${TAKEN})&slot_start=gte.${nowIso}&order=slot_start.asc&limit=100`);
  if (!r.ok) return unavailable(cors);
  const appts = rows(r).map((a) => ownerAppt(a));
  // builder item 745 (review 22 #18): the list stops at 100, so a full one asks the database how many
  // there are and how many wait to be confirmed; the page says "and N more" (pending was counted from
  // the 100 shown)
  let pending = appts.filter((a) => a.status === 'pending').length, more = 0;
  if (appts.length >= 100) {
    const [total, waiting] = await Promise.all([
      svcCount(`presence_appointments?site_id=eq.${site.id}&status=in.(${TAKEN})&slot_start=gte.${nowIso}`),
      svcCount(`presence_appointments?site_id=eq.${site.id}&status=eq.pending&slot_start=gte.${nowIso}`),
    ]);
    if (total !== null) more = Math.max(0, total - appts.length);
    if (waiting !== null) pending = Math.max(pending, waiting);
  }
  return json({ data: { appointments: appts, scope, pending, more } }, 200, cors);
}

/** Builder item 893: the bookings that have been, newest first, a page at a time; `next` is where the page
 *  after it starts, null at the end. A read that fails says so, never "none". */
async function pastAppointments(site: SiteRow, raw: string, nowIso: string, cors: Record<string, string>): Promise<Response> {
  const from = raw ? pastFrom(raw) : null;
  if (raw && !from) return json({ error: 'bad_place', message: 'We couldn’t find that place in the list. Reload the page and try again.' }, 400, cors);
  const r = await svc(pastQuery(site.id, nowIso, from)).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return json({ error: 'try_again', message: 'We couldn’t read your past appointments just now. Try again in a moment.' }, 502, cors);
  const shown = rows(r).slice(0, PAST_PAGE);
  return json({ data: { appointments: shown.map((a) => ownerAppt(a)), scope: 'past', next: rows(r).length > PAST_PAGE ? pastNext(shown, from) : null } }, 200, cors);
}

const APPT_COLS = ['id', 'type_name', 'slot_start', 'slot_start_local', 'duration_min', 'timezone', 'price_cents', 'customer_name', 'customer_email', 'customer_phone', 'customer_address', 'note', 'status', 'source', 'created_at'];   // customer_address: builder item 471 (0440)
/** A booking as the owner's list shows it. Item 312: its deposit, in words ("$20 deposit paid",
 *  "Waiting for the $20 deposit"), and never the payment page's address or the account. */
function ownerAppt(a: any): Record<string, unknown> {
  const out: Record<string, unknown> = Object.fromEntries(APPT_COLS.map((k) => [k, a[k] ?? null]));
  out.price_text = priceText(a.price_cents);
  out.when = humanSlot(String(a.slot_start_local || ''));
  out.clock = clockWords(String(a.slot_start_local || ''), a.timezone);   // builder item 998: the page says it beside the time where it isn't the business's clock, or (1095) comes twice
  if (a.deposit_cents && a.deposit_state) {
    out.deposit_state = a.deposit_state;
    out.deposit_text = depositWords(a);
    if (a.status === 'held') out.hold_until = a.hold_until || null;
  }
  return out;
}

/** Builder item 969 (F837): why a booking can't be confirmed, canceled or moved any more: what somebody else did with it
 *  a moment before, with the booking as it is now, so that its row on the page says it. */
async function asItIs(siteId: string, id: string, cors: Record<string, string>): Promise<Response> {
  const r = await svc(`presence_appointments?id=eq.${id}&site_id=eq.${siteId}&select=*&limit=1`).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return json({ error: 'try_again', message: 'We couldn’t read that booking just now, so nothing was changed. Try again in a moment.' }, 502, cors);
  const a = rows(r)[0];
  if (!a) return json({ error: 'not_found', message: 'That booking isn’t on this site.' }, 404, cors);
  const message = a.status === 'canceled' ? 'This booking was already canceled.' : a.status === 'held' ? 'This time is only held until its deposit is paid.'
    : a.status === 'completed' || a.status === 'no_show' ? 'This booking has been. How it went is under Past appointments.'
    : a.status === 'confirmed' ? 'This booking is already confirmed.' : 'This booking was just changed. Try again.';
  return json({ error: 'changed', message, data: { appointment: ownerAppt(a) } }, 409, cors);
}

/** Confirm a pending appointment → notifies the customer. */
export async function handleBookingConfirm(site: SiteRow, id: string, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  const up = await svc(`presence_appointments?id=eq.${id}&site_id=eq.${site.id}&status=eq.pending&select=*`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: 'confirmed', updated_at: new Date().toISOString() }) });
  if (!up.ok) return unavailable(cors, up);
  const appt = rows(up)[0];
  if (!appt) return asItIs(site.id, id, cors);
  // review Dec 13, 22 #3: the customer's email and the cleared nudge are finished by the runtime
  runAfterResponse(Promise.all([
    notifyCustomer(site.id, appt, 'confirmed').catch(() => {}),
    // clear the "new booking" nudge for this appointment (owner acted on it)
    svc(`presence_plan_notices?site_id=eq.${site.id}&kind=eq.new_booking&period=eq.${encodeURIComponent(`appt:${id}`)}&status=eq.active`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) }).catch(() => {}),
  ]));
  return json({ data: { ok: true, status: 'confirmed', appointment: ownerAppt(appt) } }, 200, cors);
}

/** Cancel an appointment → frees the slot (excluded from the unique index) and
 *  notifies the customer. */
export async function handleBookingCancel(req: Request, site: SiteRow, id: string, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { /* optional reason */ }
  // item 312: a time still held for its deposit is let go (its payment page closed first)
  const held = rows(await svc(`presence_appointments?id=eq.${id}&site_id=eq.${site.id}&status=eq.held&select=*&limit=1`).catch(() => ({ json: [] })))[0];
  if (held) {
    const r = await letGo(held);
    if (r === 'released') return json({ data: { ok: true, status: 'canceled', appointment: ownerAppt({ ...held, status: 'canceled', deposit_state: 'released' }), message: 'Let go: the deposit wasn’t paid, so nothing was charged and the time is free again.' } }, 200, cors);
    if (r !== 'paid') return json({ error: 'try_again', message: 'Stripe didn’t answer just now, so the time is still held. Please try again in a minute.' }, 502, cors);
    // paid a moment ago: it's a booking now, canceled below like any other
  }
  const up = await svc(`presence_appointments?id=eq.${id}&site_id=eq.${site.id}&status=in.(pending,confirmed)&select=*`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: 'canceled', canceled_at: new Date().toISOString(), updated_at: new Date().toISOString() }) });
  if (!up.ok) return unavailable(cors, up);
  const appt = rows(up)[0];
  if (!appt) return asItIs(site.id, id, cors);
  // item 312: the business cancelling gives the whole deposit back
  const deposit = await depositOnCancel(appt, true);
  const told = notifyCustomerCanceled(site.id, appt, String(b?.reason || ''), false, deposit).catch((): Told => 'not_sent');
  runAfterResponse(Promise.all([   // review Dec 13, 22 #3
    told,
    clearBookingNotices(site.id, id).catch(() => {}),
  ]));
  const d = priceText(appt.deposit_cents), came = await within(4000, told);   // builder item 678 (F264): said once we know, and only what is so
  const message = came !== 'sent' ? canceledNotTold(came, deposit, d) : deposit === 'refunded' ? `Canceled. The customer was emailed, and their ${d} deposit was refunded.`
    : deposit === 'refund_failed' ? `Canceled, and the customer was emailed. Stripe didn’t take the refund of their ${d} deposit: refund it in your Stripe.` : undefined;
  // told_text: what the owner has to do about it stays on the booking's row, since the message goes away by itself. One with no email says so there already
  const appointment = { ...ownerAppt(deposit === 'none' ? appt : { ...appt, deposit_state: deposit }), ...(came === 'not_sent' || came === 'unsure' ? { told_text: notTold(came) } : {}) };
  return json({ data: { ok: true, status: 'canceled', deposit, appointment, ...(message ? { message } : {}) } }, 200, cors);
}

/** Dismiss any active bell nudges tied to ONE appointment (the "new booking" alert
 *  and the post-slot "mark it done / no-show" follow-up) once the owner has acted. */
async function clearBookingNotices(siteId: string, apptId: string): Promise<void> {
  await svc(`presence_plan_notices?site_id=eq.${siteId}&kind=in.(new_booking,booking_followup)&period=in.(${`"appt:${apptId}","noshow:${apptId}"`})&status=eq.active`, {
    method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }),
  }).catch(() => {});
}

/** Builder item 893: "They came" (complete) or "No-show", said by the business once the time has started, and
 *  changed whenever it was wrong. Nothing is sent to the customer. `was` is how the page showed the booking: when
 *  it has been marked the other way since, nothing is written over and the answer is the booking as it is now. The
 *  same press again (a double press, an answer that was lost) is the same yes. The deposit's word changes in the
 *  same write, only over what was just read, so a refund landing meanwhile stands. */
export async function handleBookingMark(site: SiteRow, id: string, action: 'complete' | 'no_show', _principal: Principal, cors: Record<string, string>, req?: Request): Promise<Response> {
  const to = action === 'complete' ? 'completed' : 'no_show';
  const b: any = req ? await req.json().catch(() => null) : null;
  let was = String(b?.was || '');
  const open = (s: unknown) => s === 'pending' || s === 'confirmed';
  const where = `presence_appointments?id=eq.${id}&site_id=eq.${site.id}`;
  const no = (status: number, error: string, message: string, a?: any) => json({ error, message, ...(a ? { data: { appointment: ownerAppt(a) } } : {}) }, status, cors);
  const look = async (): Promise<any | null | undefined> => { const r = await svc(`${where}&select=*&limit=1`).catch(() => null); return r && r.ok && Array.isArray(r.json) ? (r.json[0] || null) : undefined; };
  const said = (a: any) => {
    runAfterResponse(clearBookingNotices(site.id, id).catch(() => {}));   // Home's question, and a new booking nobody opened
    const who = String(a.customer_name || '').trim().slice(0, 60), kept = to === 'no_show' && a.deposit_state === 'kept' ? priceText(a.deposit_cents) : '';
    return json({ data: { ok: true, status: a.status, appointment: ownerAppt(a), message: `Saved: ${who || 'they'} ${to === 'completed' ? 'came' : 'didn’t come'}.${kept ? ` Their ${kept} deposit is kept.` : ''}` } }, 200, cors);
  };
  for (let turn = 0; turn < 3; turn++) {
    const a = await look();
    if (a === undefined) return no(502, 'try_again', 'We couldn’t read that booking just now, so nothing was changed. Try again in a moment.');
    if (!a) return no(404, 'not_found', 'That booking isn’t on this site.');
    if (a.status === 'canceled') return no(409, 'canceled', 'This booking was canceled, so there is nothing to mark.', a);
    if (a.status === 'held') return no(409, 'held', 'This time is only held until its deposit is paid.', a);
    if (Date.parse(String(a.slot_start)) > Date.now()) return no(409, 'too_soon', 'This booking is still to come. You can say how it went once it starts.', a);
    const deposit = depositOnMark(a, to);
    if (a.status === to && !Object.keys(deposit).length) return said(a);
    was ||= String(a.status);
    if (a.status !== to && a.status !== was && !(open(a.status) && open(was))) return no(409, 'changed', a.status === 'no_show' ? 'This one is already marked No-show. Press They came again to change it.' : a.status === 'completed' ? 'This one is already marked They came. Press No-show again to change it.' : 'This booking was just changed. Press again if it’s still right.', a);
    const up = await svc(`${where}&status=eq.${a.status}${a.deposit_state ? `&deposit_state=eq.${a.deposit_state}` : ''}&select=*`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: to, ...deposit, updated_at: new Date().toISOString() }) }).catch(() => null);
    if (up && up.ok && rows(up)[0]) return said(rows(up)[0]);
    if (up && up.ok) continue;   // someone was a moment earlier: look again
    const now = await look();   // the save may have gone through though its answer didn't
    if (now && now.status === to) return said(now);
    break;
  }
  return no(502, 'try_again', 'That didn’t save, so the booking is as it was. Try again in a moment.');
}

/** Item 312: what happened to a deposit when its booking was canceled, in the customer's words. */
function depositLine(appt: any, deposit: DepositOnCancel, biz: string): string {
  const d = priceText(appt.deposit_cents);
  if (deposit === 'refunded') return `Your ${d} deposit has been refunded. It can take 5 to 10 days to show on your card.`;
  if (deposit === 'kept') return `Under ${biz}’s cancellation rule, the ${d} deposit isn’t refunded.`;
  if (deposit === 'refund_failed') return `Your ${d} deposit is to be refunded. The refund didn’t go through by itself, so ${biz} will make it.`;
  return '';
}

/** Builder item 678 (F264): what became of the customer's email. 'unsure': no answer yet, so it may have gone. */
type Told = 'sent' | 'no_email' | 'not_sent' | 'unsure';
/** The answer, or 'unsure' when it takes longer than `ms`: a slow email service never holds up the owner's press. */
async function within(ms: number, told: Promise<Told>): Promise<Told> {
  let late: ReturnType<typeof setTimeout> | undefined;
  const first = await Promise.race([told, new Promise<Told>((r) => { late = setTimeout(() => r('unsure'), ms); })]);
  clearTimeout(late);
  return first;
}
/** What the owner reads when the customer's email didn't surely go, and after canceling. Pure. */
const notTold = (came: Exclude<Told, 'sent'>): string => `${{ no_email: 'They left no email', not_sent: 'Our email to them didn’t go', unsure: 'We can’t tell whether our email to them went' }[came]}, so let them know yourself.`;
const canceledNotTold = (came: Exclude<Told, 'sent'>, deposit: DepositOnCancel, d: string | null): string =>
  `Canceled${deposit === 'refunded' ? `, and their ${d} deposit was refunded` : ''}. ${notTold(came)}${deposit === 'refund_failed' ? ` Stripe didn’t take the refund of their ${d} deposit: refund it in your Stripe.` : ''}`;

async function notifyCustomerCanceled(siteId: string, appt: any, reason: string, byCustomer = false, deposit: DepositOnCancel = 'none'): Promise<Told> {
  const to = String(appt.customer_email || '').trim();
  if (!to) return 'no_email';
  const [brand, replyTo] = await Promise.all([   // a reply reaches the business (item 72)
    loadEmailBrand(siteId, { live: liveCopy(siteId) }),   // builder item 1094: its name and address as its live site has them
    ownerReplyTo(siteId),
  ]);
  const biz = brand.name !== EMAIL_BRAND_DEFAULT.name ? brand.name : 'the team';
  const when = humanSlot(String(appt.slot_start_local || ''), appt.timezone) || String(appt.slot_start_local || '');
  const body =
    `<p>${byCustomer ? `You canceled your booking with ${esc(biz)}, and they’ve been told.` : `Your booking with ${esc(biz)} has been canceled.`}</p>` +
    `<p><b>${esc(appt.type_name)}</b> — ${esc(when)}</p>` +
    (reason ? `<p style="color:#666">${esc(reason.slice(0, 300))}</p>` : '') +
    (deposit !== 'none' ? `<p>${esc(depositLine(appt, deposit, biz))}</p>` : '') +
    `<p style="color:#666;font-size:.9rem">You’re welcome to book another time whenever it suits you. If it’s in your calendar, you can delete it there.</p>`;
  // sales item 78: from the business, like the confirmation
  const result: import('../commerce/account.ts').SendResult = {};
  if (await sendEmail(to, `Booking canceled — ${appt.type_name}`, body, brand, { critical: true, asBusiness: true, replyTo, result })) return 'sent';
  return result.why === 'no_answer' ? 'unsure' : 'not_sent';
}

// ═════════ PUBLIC: the customer's own change-or-cancel link (builder list item 149) ═════════
// booking.html (on the app's address) reads the booking with GET and acts only with POST,
// so a mail scanner opening the link changes nothing. The signed link is the key
// (lib/booking_links.ts); manageState says what the customer may still do.
const MANAGE_SAY: Record<Exclude<ManageState, 'open'>, string> = {
  off: 'This booking can’t be changed online. Please get in touch with the business.',
  too_late: 'It’s too close to the time to change this booking online. Please get in touch with the business.',
  past: 'This booking’s time has passed.',
  canceled: 'This booking was canceled.',
  done: 'This booking is finished.',
  held: 'This time is held until its deposit is paid. Pay the deposit to book it, or let it go.',   // item 312
};
/** `live`: the live site's copy (undefined when it couldn't be read: the booking still shows, and a move says to try again).
 *  `closed`: the notice's words while no other time can be taken (item 1092). */
interface Managed { appt: any; settings: Settings | null; bits: Awaited<ReturnType<typeof bookingBits>>; state: ManageState; live: LiveCopy | null | undefined; closed: string }
async function managed(token: unknown, found?: (siteId: string, live: Promise<LiveCopy | null | undefined>) => void): Promise<Managed | null> {
  const id = await readManageToken(token);
  if (!id) return null;
  // a read that fails is said as "try again" (item 765), never as "that link didn't work"
  const appt = mustRows(await svc(`presence_appointments?id=eq.${id}&select=*&limit=1`), 'the booking')[0];
  if (!appt) return null;
  const siteId = String(appt.site_id), asked = loadSettings(siteId);
  asked.catch(() => {});
  const going = liveNow(siteId);
  found?.(siteId, going);
  const [settings, live, bits] = await Promise.all([asked, going, bookingBits(siteId, { live: going, loc: asked.then((s) => s?.locRead ?? null), settings: asked.then((s) => s?.settingsRead ?? null) })]);
  const leadHours = settings ? settings.config.lead_time_hours : bits.leadHours;
  const closed = settings?.enabled && live !== undefined ? shutFor(openInBoth(settings, live), bits.opts) : '';
  return { appt, settings, bits, live, closed, state: manageState(appt, { selfManage: bits.opts.self_manage, leadHours }, Date.now()) };
}
const noLink = (cors: Record<string, string>) => json({ error: 'not_found', message: 'That link didn’t work.' }, 404, cors);

/** What the customer's page shows: the booking, what they may do, the calendar links. */
async function manageView(m: Managed): Promise<Record<string, unknown>> {
  const { appt, settings, bits, state, closed } = m;
  const cfg = settings?.config || normalizeBookingConfig({});
  const upcoming = state === 'open' || state === 'off' || state === 'too_late';
  const tz = String(appt.timezone || cfg.timezone);
  const [{ links }, site, pay] = await Promise.all([
    bookingLinks(appt, bits.biz, bits.opts.self_manage),
    svc(`presence_sites?id=eq.${appt.site_id}&select=${SITE_COLS}&limit=1`).then((r) => rows(r)[0]).catch(() => null),
    upcoming ? servicePay(String(appt.site_id), appt.type_id, String(appt.status)) : undefined,   // item 312
  ]);
  return {
    business: bits.biz.name, service: String(appt.type_name || ''), when: humanSlot(String(appt.slot_start_local || ''), tz) || '',
    times_zone: zoneWords(cfg.timezone),   // builder item 977: the times to move to are on the business's clock as it is now
    status: String(appt.status), state, can_move: state === 'open' && !!settings?.enabled && !closed, ...(closed ? { closed } : {}),   // builder item 1092: why not, in the notice's words
    date: String(appt.slot_start_local || '').slice(0, 10), today: nowLocal(cfg.timezone).slice(0, 10), max_days_ahead: cfg.max_days_ahead,
    duration_min: Number(appt.duration_min) || 30, price: priceText(appt.price_cents),
    reach: { tel: bits.biz.tel, dial: dialNumber(bits.biz.tel), mail: bits.biz.mail },   // builder item 1099: the number to dial; '' leaves it as words
    calendar: upcoming ? { google: links.google, outlook: links.outlook, ics: links.ics } : null,
    site_url: site && site.last_published_at ? siteOrigin(site) : '',
    pay: state === 'held' ? heldPay(appt) : pay || null,
    ...depositView(appt, state, tz),
  };
}

/** Item 312: a held booking's payment page, while it's still open. */
function heldPay(appt: any): { url: string; label: string; host: string } | null {
  const payBy = (Date.parse(String(appt.hold_until || '')) || 0) - HOLD_GRACE_MS;
  return /^https:\/\//.test(String(appt.deposit_url || '')) && payBy > Date.now()
    ? { url: String(appt.deposit_url), label: `Pay the ${priceText(appt.deposit_cents)} deposit`, host: 'checkout.stripe.com' } : null;
}
/** Item 312: the deposit as the customer's page says it: paid or not, its rule, and what
 *  cancelling now would do with it (said before they press, from the rule they booked with). */
function depositView(appt: any, state: string, tz: string): Record<string, unknown> {
  if (!appt.deposit_cents || !appt.deposit_state) return {};
  const d = priceText(appt.deposit_cents), hours = appt.deposit_refund_hours ?? null;
  const payBy = (Date.parse(String(appt.hold_until || '')) || 0) - HOLD_GRACE_MS;
  const until = state === 'held' && payBy > 0 ? humanSlot(wallString(utcToWall(payBy, tz)), tz, payBy)?.split(' at ')[1] || '' : '';
  const refundNow = depositRefundable(hours, Date.parse(String(appt.slot_start || '')), Date.now());
  return { deposit: {
    amount: d, state: appt.deposit_state, rule: depositRuleText(hours), held_until: until,
    on_cancel: appt.deposit_state !== 'paid' ? null : refundNow ? `If you cancel now, your ${d} deposit is refunded.` : `If you cancel now, the ${d} deposit isn’t refunded. ${depositRuleText(hours)}`,
  } };
}

/** Builder item 774: whose page this is, for the top of booking.html: the business's name, its logo when
 *  it has one (a signed address, good for an hour) and its colour, as sign.html and proposal.html wear
 *  the studio's. Asked only for a booking whose link was read and found, so a made-up link hears the
 *  same "not found" as ever, with no name in it. Null when there's no name to show; the page is plain then. */
export interface PageBrand { name: string; logo_url: string | null; accent: string }
async function businessBrand(siteId: string, live: Promise<LiveCopy | null | undefined>): Promise<PageBrand | null> {
  const b = await loadEmailBrand(siteId, { logoTtl: 60 * 60, live });   // builder item 1094: the name on its live site
  // Business details left empty: the name on its account, never the platform's
  const name = b.name !== EMAIL_BRAND_DEFAULT.name ? b.name : await (await import('./studio_brand.ts')).accountNameOf(siteId);
  return name ? { name, logo_url: b.logoUrl || null, accent: b.accent } : null;
}

/** PUBLIC — GET /book/manage?t=<link>: the booking, as the customer's page shows it. Item 312:
 *  a held booking is settled from Stripe first, so a customer Stripe has just sent back here sees
 *  their booking made without waiting for Stripe's message. */
export async function handleManageGet(req: Request, cors: Record<string, string>): Promise<Response> {
  if (!(await rateAllow(`book:manage:${clientIp(req)}`, 40, 60))) return tooMany(cors);
  const t = new URL(req.url).searchParams.get('t');
  let brand: Promise<PageBrand | null> = Promise.resolve(null);
  let m = await managed(t, (siteId, live) => { brand = businessBrand(siteId, live).catch(() => null); });   // read while the rest is
  if (m && m.state === 'held') {
    const r = await settleDeposit(m.appt);
    if (r === 'paid' || r === 'released') m = await managed(t);
  }
  return m ? json({ data: { ...await manageView(m), brand: await brand } }, 200, cors) : noLink(cors);
}

/** PUBLIC — GET /book/manage/slots?t=&date=: the open times to move to on a day, its own
 *  time left out of what's taken (so the times beside it are offered) and out of the list. */
export async function handleManageSlots(req: Request, cors: Record<string, string>): Promise<Response> {
  if (!(await rateAllow(`book:manage:slots:${clientIp(req)}`, 60, 60))) return tooMany(cors);
  const u = new URL(req.url);
  const m = await managed(u.searchParams.get('t'));
  if (!m) return noLink(cors);
  const date = String(u.searchParams.get('date') || '').trim();
  if (m.state !== 'open' || !m.settings?.enabled || !DATE_RE.test(date)) return json({ data: { date, slots: [] } }, 200, cors);
  if (m.closed) return json({ data: { date, slots: [], closed: m.closed } }, 200, cors);
  if (m.live === undefined) return cantCheck(cors);
  const cfg = openInBoth(m.settings, m.live).config, taken = await takenOn(String(m.appt.site_id), date, cfg, String(m.appt.id));
  if (!taken) return cantCheck(cors);   // builder item 978: only what is open on the live site too
  const slots = generateSlots({ date, config: cfg, duration_min: Number(m.appt.duration_min) || 30, now_local: nowLocal(cfg.timezone), booked: taken });
  return json({ data: { date, slots: slots.filter((x) => x !== startOn(m.appt, cfg.timezone)) } }, 200, cors);
}

/** PUBLIC — POST /book/manage { t, action: 'cancel' | 'move', slot }: the customer acts. */
export async function handleManagePost(req: Request, cors: Record<string, string>): Promise<Response> {
  if (!(await rateAllow(`book:manage:act:${clientIp(req)}`, 10, 60))) return tooMany(cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const m = await managed(b?.t);
  if (!m) return noLink(cors);
  if (m.state === 'held' && b.action === 'cancel') return letGoByCustomer(m, b?.t, cors);   // item 312: not paying after all
  if (m.state !== 'open') return json({ error: m.state, message: MANAGE_SAY[m.state], data: await manageView(m) }, 409, cors);
  if (b.action === 'cancel') return cancelByCustomer(m, cors);
  if (b.action === 'move') return moveByCustomer(m, String(b.slot || '').trim(), cors);
  return json({ error: 'bad_action', message: 'Choose a new time, or cancel.' }, 400, cors);
}

// Both change only the booking as it was read (its time and an active status), so two
// tabs, or the customer and the owner at once, can't both act on it.
const asRead = (a: any) => `presence_appointments?id=eq.${a.id}&site_id=eq.${a.site_id}&status=in.(pending,confirmed)&slot_start_local=eq.${encodeURIComponent(String(a.slot_start_local))}&select=*`;
const changedMeanwhile = (cors: Record<string, string>) => json({ error: 'changed', message: 'This booking was just changed. Reload the page to see it as it is now.' }, 409, cors);

async function cancelByCustomer(m: Managed, cors: Record<string, string>): Promise<Response> {
  const a = m.appt, siteId = String(a.site_id), now = new Date().toISOString();
  const up = await svc(asRead(a), { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'canceled', canceled_at: now, updated_at: now }) });
  if (!up.ok) return json({ error: 'write_failed', message: 'That didn’t go through — please try again.' }, 502, cors);
  const row = rows(up)[0];
  if (!row) return changedMeanwhile(cors);
  // item 312: the deposit follows the rule the customer booked with, as their page said before they pressed
  const deposit = await depositOnCancel(row, depositRefundable(row.deposit_refund_hours ?? null, Date.parse(String(row.slot_start || '')), Date.now()));
  runAfterResponse(Promise.all([
    notifyCustomerCanceled(siteId, row, '', true, deposit),
    clearBookingNotices(siteId, String(a.id)).then(() => notifyOwnerOfChange(siteId, row, '', deposit)),
  ]).catch(() => {}));
  const biz = m.bits.biz.name;
  const money = deposit !== 'none' ? ` ${depositLine(row, deposit, biz || 'the business')}` : '';
  return json({ data: { ok: true, status: 'canceled', deposit, message: `Your booking is canceled.${biz ? ` ${biz} has been told.` : ''}${money}` } }, 200, cors);
}

/** Item 312: a customer with a held time who won't pay after all lets it go: its payment page is
 *  closed first, so nothing can be charged after, and the time is free again. If Stripe says it
 *  was paid a moment ago, it's a booking now, and the page shows it. */
async function letGoByCustomer(m: Managed, t: unknown, cors: Record<string, string>): Promise<Response> {
  const r = await letGo(m.appt);
  if (r === 'released') return json({ data: { ok: true, status: 'canceled', message: 'Let go. Nothing was charged, and the time is free for someone else.' } }, 200, cors);
  const fresh = await managed(t);
  if (r === 'paid' && fresh) return json({ error: 'paid', message: 'Your deposit was paid a moment ago, so this time is booked. You can cancel it below.', data: await manageView(fresh) }, 409, cors);
  return json({ error: 'try_again', message: 'That didn’t go through, so the time is still held. Please try again in a minute.' }, 502, cors);
}

async function moveByCustomer(m: Managed, slot: string, cors: Record<string, string>): Promise<Response> {
  const a = m.appt, siteId = String(a.site_id);
  if (!m.settings?.enabled) return json({ error: 'disabled', message: 'Online booking is off just now, so the time can’t be changed here. You can still cancel, or get in touch with the business.' }, 409, cors);
  if (m.closed) return json({ error: 'closed', message: m.closed }, 409, cors);   // builder item 1092
  if (!LOCAL_DT_RE.test(slot)) return json({ error: 'bad_slot', message: 'Please pick one of the open times.' }, 400, cors);
  if (slot === startOn(a, m.settings.config.timezone)) return json({ error: 'same_slot', message: 'That’s the time you have already.' }, 400, cors);
  const dur = Number(a.duration_min) || 30, date = slot.slice(0, 10);
  // never trust the page: the time must be open right now, on the live site too (item 978), this booking's own time aside
  const cfg = openInBoth(m.settings, m.live ?? null).config, busy = m.live === undefined ? null : await takenOn(siteId, date, cfg, String(a.id));
  if (!busy) return cantCheck(cors, 'We couldn’t check that time just now, so your booking hasn’t moved. Please try again in a minute.');
  const open = generateSlots({ date, config: cfg, duration_min: dur, now_local: nowLocal(cfg.timezone), booked: busy });
  const taken = () => json({ error: 'slot_taken', message: 'Sorry — that time was just taken. Please pick another.' }, 409, cors);
  if (!open.includes(slot)) return taken();
  // a moved booking follows the owner's rule for new ones: confirmed at once, or waiting for their OK
  const status = cfg.auto_confirm ? 'confirmed' : 'pending';
  const up = await svc(asRead(a), {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ slot_start: localToUtcIso(slot, cfg.timezone), slot_end: endUtcIso(slot, dur, cfg.timezone), slot_start_local: slot, timezone: cfg.timezone, status, updated_at: new Date().toISOString() }),
  });
  if (takenNow(up)) return taken();                    // the no-double-book rules: someone took it a moment ago
  if (!up.ok) return json({ error: 'write_failed', message: 'That didn’t go through — please try again.' }, 502, cors);
  const row = rows(up)[0];
  if (!row) return changedMeanwhile(cors);
  const was = humanSlot(String(a.slot_start_local), a.timezone || cfg.timezone) || String(a.slot_start_local);
  runAfterResponse(Promise.all([
    // the reminders follow the new time: the ones the old time had sent are forgotten
    svc(`presence_plan_notices?kind=eq.booking_reminder&period=like.${encodeURIComponent(`remind:${a.id}:`)}*`, { method: 'DELETE' }),
    notifyCustomer(siteId, row, status, was),
    notifyOwnerOfChange(siteId, row, startOn(a, cfg.timezone)),   // both times on one clock (item 1093)
  ]).catch(() => {}));
  const when = humanSlot(slot, cfg.timezone) || slot;
  return json({ data: { ok: true, status, when, message: status === 'confirmed'
    ? `Your booking has moved to ${when}. A new confirmation is on its way.`
    : `Your booking has moved to ${when}. ${m.bits.biz.name || 'The business'} will confirm the new time shortly.` } }, 200, cors);
}

/** PUBLIC — GET /book/manage/calendar.ics?t=: the booking as a calendar file, the
 *  "Apple and others" link (a phone's calendar opens it). */
export async function handleManageIcs(req: Request): Promise<Response> {
  const plain = (status: number, body: string) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  if (!(await rateAllow(`book:manage:ics:${clientIp(req)}`, 30, 60))) return plain(429, 'Too many tries — please wait a minute.');
  const m = await managed(new URL(req.url).searchParams.get('t'));
  if (!m) return plain(404, 'That link didn’t work.');
  if (m.state === 'canceled') return plain(410, 'This booking was canceled.');
  const { event } = await bookingLinks(m.appt, m.bits.biz, m.bits.opts.self_manage);
  if (!event) return plain(404, 'That link didn’t work.');
  return new Response(bookingIcs(event, new Date().toISOString()), { status: 200, headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="booking.ics"', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

/** The owner hears at once when a customer moves or cancels: on the bell (the same kind as
 *  a new booking, so it opens the Bookings view) and by email. `from` is the old time of a
 *  move; empty for a cancel. */
export async function notifyOwnerOfChange(siteId: string, appt: any, from: string, deposit: DepositOnCancel = 'none'): Promise<void> {
  const site = rows(await svc(`presence_sites?id=eq.${siteId}&select=client_id&limit=1`))[0];
  const clientId = site?.client_id || '';
  const when = humanSlot(String(appt.slot_start_local || '')) || String(appt.slot_start_local || '');
  const service = String(appt.type_name || '').slice(0, 60) || 'Booking';
  const who = String(appt.customer_name || '').trim() || 'A customer';
  const d = priceText(appt.deposit_cents);
  const money = deposit === 'refunded' ? ` Their ${d} deposit was refunded, as your rule gives.` : deposit === 'kept' ? ` Under your rule, you keep the ${d} deposit.` : deposit === 'refund_failed' ? ` Their ${d} deposit should go back, but Stripe didn’t take the refund: refund it in your Stripe.` : '';
  const line = from
    ? `${who} moved it from ${humanSlot(from) || from}.${appt.status === 'pending' ? ' The new time waits for your OK.' : ''}`
    : `${who} canceled it from their confirmation email. The time is free again.${money}`;
  if (clientId) {
    await raiseNotice({
      siteId, clientId, kind: 'new_booking', period: from ? `moved:${appt.id}:${appt.updated_at}` : `canceled:${appt.id}`,
      headline: from ? `Booking moved: ${service} — now ${when}` : `Booking canceled: ${service} — ${when}`, body: line,
    }).catch(() => {});
  }
  // builder item 515: the one rule for every site alert (Business details, the customer, the studio)
  const r = await siteAlertRecipient(siteId);
  const to = r.to;
  if (!to) { console.warn(`[booking-alert] nobody to tell about a moved or canceled booking on site ${siteId} (non-fatal)`); return; }
  const brand = await loadEmailBrand(siteId);
  const contact = [appt.customer_email, appt.customer_phone].filter(Boolean).join(' · ');
  const sc = alertForStudio(r, `${from ? 'Booking moved' : 'Booking canceled'} — ${appt.type_name}`);
  const where = r.via === 'studio' ? `?client=${encodeURIComponent(siteId)}` : '';
  // Sales item 74: like a new booking, a moved or canceled one always reaches the owner (critical)
  await sendEmail(String(to), sc.subject,
    `<p>${esc(line)}</p>` +
    `<p><b>${esc(appt.type_name)}</b> — ${esc(when)}${from ? '' : ' (canceled)'}</p>${contact ? `<p>${esc(contact)}</p>` : ''}` + sc.why +
    `<p class="cta"><a href="${siteBase()}/presence.html${where}#bookings" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">See your bookings →</a></p>`, brand, { critical: true });
}

// ── Builder item 544: the business adds a booking itself, and moves one ──
// A salon takes half its bookings by phone, so the online diary offered times already taken, and
// moving a booking meant cancelling it and asking the customer to book again. The owner now adds
// a booking (any of their services, at any time they choose, inside their online hours or not,
// but never on top of another booking or a busy time from their own calendar) and moves one the
// same way. The customer is emailed only when the owner says so; the reminders follow the time.
const OWNER_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Does [start, end) touch any range? Local "YYYY-MM-DDTHH:MM" times compare as text. Pure. */
export function overlapsAny(start: string, end: string, ranges: Taken[]): boolean {
  return ranges.some((r) => r.only ? start === r.start : start < r.end && r.start < end);
}
const clash = (cors: Record<string, string>) => json({ error: 'slot_taken', message: 'That time overlaps another booking or a busy time on your calendar. Choose another time.' }, 409, cors);
// a time already gone would email the customer a past date and drop out of the upcoming list
const passed = (slot: string, tz: string) => Date.parse(localToUtcIso(slot, tz)) < Date.now();
const past = (cors: Record<string, string>) => json({ error: 'past_slot', message: 'That time has already passed. Choose a time still to come.' }, 400, cors);
// builder item 978: the clocks skip an hour one night in March, so a time inside it can't be kept; it was stored an hour off
const skipped = (slot: string, tz: string) => wallString(utcToWall(Date.parse(localToUtcIso(slot, tz)), tz)) !== slot;
const noSuchTime = (slot: string, cors: Record<string, string>) => json({ error: 'no_such_time', message: `The clocks go forward that night, so there’s no ${(humanSlot(slot) || slot).split(' at ').pop()}. Choose another time.` }, 400, cors);

/** POST /bookings/appointments: { type_id, slot, name, email?, phone?, note?, tell? } */
export async function handleOwnerBookingCreate(req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const settings = await loadSettings(site.id);
  if (!settings) return needsStep(cors);   // null only when the table isn’t there
  const cfg = settings.config, tz = cfg.timezone, no = otherClock(b?.clock, tz, cors); if (no) return no;
  const typeId = String(b?.type_id || '').trim().toLowerCase();
  if (!UUID_RE.test(typeId)) return json({ error: 'bad_type', message: 'Choose a service.' }, 400, cors);
  const stored = rows(await svc(`presence_appointment_types?id=eq.${typeId}&site_id=eq.${site.id}&select=*&limit=1`))[0];
  if (!stored) return json({ error: 'bad_type', message: 'That service isn’t on this site any more. Choose another.' }, 404, cors);
  // Review Dec 13, L11 #2: builder item 555's rule holds on every road that makes a booking. On a health
  // practice's site the booking is the visit by its length, with no treatment, price or note, so no
  // email, reminder or calendar file made from it ties a treatment to a patient (as the website's does)
  const health = await healthNow(site.id);
  const type = health ? { ...stored, name: visitName(stored.duration_min), price_cents: null } : stored;
  const slot = String(b?.slot || '').trim();
  if (!LOCAL_DT_RE.test(slot)) return json({ error: 'bad_slot', message: 'Choose a day and a time.' }, 400, cors);
  if (passed(slot, tz)) return past(cors);
  if (skipped(slot, tz)) return noSuchTime(slot, cors);
  const name = String(b?.name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!name) return json({ error: 'bad_name', message: 'Add the customer’s name.' }, 400, cors);
  const email = normEmail(b?.email).slice(0, 254);
  if (email && !OWNER_EMAIL_RE.test(email)) return json({ error: 'bad_email', message: 'That email doesn’t look right. Check it, or leave it empty.' }, 400, cors);
  const phone = String(b?.phone || '').replace(/[^\d+()\-.\s]/g, '').trim().slice(0, 40);
  const note = health ? '' : String(b?.note || '').trim().slice(0, 1000);
  const dur = Number(type.duration_min) || 30, endLocal = endOf(slot, dur, tz);
  const taken = await takenOn(site.id, slot.slice(0, 10), cfg);
  if (!taken) return cantCheck(cors, 'We couldn’t check the diary just now, so nothing was added. Please try again in a minute.');
  if (overlapsAny(slot, endLocal, taken)) return clash(cors);
  let contactId: string | null = null;
  try {
    if (email) {
      const existing = rows(await svc(`presence_contacts?site_id=eq.${site.id}&${emailMatch(email)}&deleted_at=is.null&select=id&limit=1`))[0];   // one person, whatever the capitals (item 110)
      if (existing) contactId = existing.id;
      // review Dec 13, 23 #4: the phone is NOT NULL ('' for none); a null refused the whole contact
      else contactId = rows(await svc('presence_contacts', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ site_id: site.id, name, email, phone }) }))[0]?.id || null;
    }
  } catch { /* the contact is best-effort: the booking never waits on it */ }
  const ins = await svc('presence_appointments', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      site_id: site.id, type_id: type.id, type_name: type.name, contact_id: contactId,
      slot_start: localToUtcIso(slot, tz), slot_end: endUtcIso(slot, dur, tz), slot_start_local: slot,
      duration_min: dur, timezone: tz, price_cents: type.price_cents ?? null,
      // builder item 654: the three are NOT NULL, so a blank is stored as '' (as the website's booking path does);
      // a null failed the whole save, "That didn't save". Every reader treats '' as no email, phone or note
      customer_name: name, customer_email: email || '', customer_phone: phone || '', note: note || '',
      status: 'confirmed', source: 'owner',
    }),
  });
  if (takenNow(ins)) return clash(cors);   // the no-double-book rules: taken a moment ago
  const row = rows(ins)[0];
  if (!ins.ok || !row) return json({ error: 'write_failed', message: 'That didn’t save. Please try again.' }, 502, cors);
  const tell = b?.tell !== false && !!email;
  if (tell) runAfterResponse(notifyCustomer(site.id, row, 'confirmed').catch(() => {}));
  return json({ data: { ok: true, appointment: ownerAppt(row), told: tell } }, 201, cors);   // builder item 969: as the list has it, not the whole row
}

/** Builder item 998: the page names the clock a time was typed on. One that isn't the business's any more was read before the
 *  zone was changed, so the time is typed again; a page from before the name says none. */
const otherClock = (clock: unknown, tz: string, cors: Record<string, string>): Response | null => !clock || clock === tz ? null
  : json({ error: 'clock_changed', message: `Your business is on ${zoneWords(tz)} now. Reload the page, then set the time again.` }, 409, cors);

/** POST /bookings/appointments/:id/move: { slot, clock?, tell? } */
export async function handleOwnerBookingMove(req: Request, site: SiteRow, id: string, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const settings = await loadSettings(site.id);
  if (!settings) return needsStep(cors);   // null only when the table isn’t there
  const cfg = settings.config;
  const a = rows(await svc(`presence_appointments?id=eq.${id}&site_id=eq.${site.id}&select=*&limit=1`))[0];
  if (!a) return json({ error: 'not_found', message: 'That booking isn’t on this site.' }, 404, cors);
  if (a.status !== 'pending' && a.status !== 'confirmed') return json({ error: 'not_open', message: 'Only an upcoming booking can be moved.', data: { appointment: ownerAppt(a) } }, 409, cors);
  const slot = String(b?.slot || '').trim();
  if (!LOCAL_DT_RE.test(slot)) return json({ error: 'bad_slot', message: 'Choose a day and a time.' }, 400, cors);
  // builder item 998: the page says the time on the business's clock, and so a booking made on another one comes onto it, at the
  // same hour if that is what was meant. A page from before says no clock and means the booking's own.
  const no = otherClock(b?.clock, cfg.timezone, cors); if (no) return no;
  const own = String(a.timezone || cfg.timezone), tz = b?.clock ? cfg.timezone : own;
  if (slot === startOn(a, tz)) return json({ error: 'same_slot', message: 'That’s the time it has already.' }, 400, cors);
  const dur = Number(a.duration_min) || 30, endLocal = endOf(slot, dur, tz);
  if (passed(slot, tz)) return past(cors);
  if (skipped(slot, tz)) return noSuchTime(slot, cors);
  const taken = await takenOn(site.id, slot.slice(0, 10), { ...cfg, timezone: tz }, String(a.id));   // on the clock the new time is typed on (item 1093)
  if (!taken) return cantCheck(cors, 'We couldn’t check the diary just now, so the booking hasn’t moved. Please try again in a minute.');
  if (overlapsAny(slot, endLocal, taken)) return clash(cors);
  // the booking keeps its status: a confirmed one stays confirmed
  const up = await svc(asRead(a), {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ slot_start: localToUtcIso(slot, tz), slot_end: endUtcIso(slot, dur, tz), slot_start_local: slot, timezone: tz, updated_at: new Date().toISOString() }),
  });
  if (takenNow(up)) return clash(cors);
  if (!up.ok) return json({ error: 'write_failed', message: 'That didn’t save. Please try again.' }, 502, cors);
  const row = rows(up)[0];
  if (!row) return changedMeanwhile(cors);
  const was = humanSlot(String(a.slot_start_local), own) || String(a.slot_start_local);   // for the customer's email
  const tell = b?.tell !== false && OWNER_EMAIL_RE.test(String(a.customer_email || ''));
  runAfterResponse(Promise.all([
    // the reminders follow the new time: the ones the old time had sent are forgotten
    svc(`presence_plan_notices?kind=eq.booking_reminder&period=like.${encodeURIComponent(`remind:${a.id}:`)}*`, { method: 'DELETE' }),
    // builder item 893: and "Did …'s appointment happen?" asked about the old time; the new one asks for itself
    svc(`presence_plan_notices?kind=eq.booking_followup&period=eq.${encodeURIComponent(`noshow:${a.id}`)}`, { method: 'DELETE' }),
    tell ? notifyCustomer(site.id, row, String(row.status), was) : Promise.resolve(),
  ]).catch(() => {}));
  return json({ data: { ok: true, appointment: ownerAppt(row), told: tell, when: humanSlot(slot) || slot } }, 200, cors);
}
