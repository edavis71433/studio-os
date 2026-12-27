// ── Builder item 893: how a booking went ────────────────────────────────────────────────────
// Home asked "Did …'s appointment happen?" and no page had an answer to press. "They came" and
// "No-show" are on Bookings, under Past appointments, and on Home's card (routes/booking.ts
// handleBookingMark). Here: the page of the past list and where it ends, the words for how a
// booking stands wherever it is written out, and which of Home's questions are over. Loaded late.
import { svc } from './db.ts';
import { UUID_PATTERN } from './uuid.ts';
import { priceText } from './booking_words.ts';

export const PAST_PAGE = 20;
const FROM = new RegExp(`^(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,6})?(?:Z|[+-]\\d{2}:?\\d{2}))\\|(${UUID_PATTERN}(?:,${UUID_PATTERN}){0,99})$`, 'i');
/** Where a page of the past list starts, as the page before it gave it: the time of the last one shown, and
 *  the ones shown at that same time (two can start together). null when it isn't one of ours. Pure. */
export function pastFrom(raw: string): { at: string; seen: string[] } | null {
  const m = FROM.exec(raw.trim());
  return m && Number.isFinite(Date.parse(m[1])) ? { at: m[1], seen: m[2].split(',') } : null;
}
/** The past bookings of a site, newest first, one more than a page so it is known whether more follow. A time
 *  only held for its deposit, or let go unpaid, was never a booking. Pure. */
export function pastQuery(siteId: string, nowIso: string, from: { at: string; seen: string[] } | null): string {
  const reach = from ? `slot_start=lte.${encodeURIComponent(from.at)}&id=not.in.(${from.seen.join(',')})` : `slot_start=lt.${encodeURIComponent(nowIso)}`;
  return `presence_appointments?site_id=eq.${siteId}&status=in.(pending,confirmed,completed,no_show,canceled)&deposit_state=neq.released&${reach}&select=*&order=slot_start.desc,id.desc&limit=${PAST_PAGE + 1}`;
}
/** Where the page after `shown` starts. Pure. */
export function pastNext(shown: Array<{ id: string; slot_start: string }>, from: { at: string; seen: string[] } | null): string {
  const at = String(shown[shown.length - 1].slot_start);
  const same = shown.filter((a) => String(a.slot_start) === at).map((a) => String(a.id));
  return `${at}|${[...(from && from.at === at ? from.seen : []), ...same].join(',')}`;
}

/** How a booking stands, where it is written out: spreadsheets, a customer's record, the calendar. Pure. */
export const bookingStands = (status: unknown): string => ({ pending: 'Not confirmed', confirmed: 'Confirmed', completed: 'Came', no_show: 'No-show', canceled: 'Canceled', held: 'Waiting for the deposit' } as Record<string, string>)[String(status || '')] || String(status || '');

/** A booking's deposit in the owner's words, '' when it has none. Item 312. Pure. */
export function depositWords(a: any): string {
  if (!a?.deposit_cents || !a.deposit_state) return '';
  const d = priceText(a.deposit_cents);
  return ({ due: `Waiting for the ${d} deposit`, paid: `${d} deposit paid`, refunded: `${d} deposit refunded`, kept: `${d} deposit kept`, released: `${d} deposit not paid`, refund_failed: `${d} deposit: refund it in your Stripe` } as Record<string, string>)[String(a.deposit_state)] || '';
}
/** A booking's line on a customer's record: "Booked: Intro call · 2026-12-20 14:30 · No-show · $20 deposit kept". ''
 *  for a canceled one, unless a deposit was paid for it: then what became of the money stays on the record. Pure. */
export function bookingLine(a: any): string {
  const when = String(a.slot_start_local || '').replace('T', ' ') || String(a.slot_start || '').slice(0, 16).replace('T', ' ');
  const money = ['paid', 'kept', 'refunded', 'refund_failed'].includes(String(a.deposit_state)) ? depositWords(a) : '';
  if (a.status === 'canceled' && !money) return '';
  return [`${a.status === 'canceled' ? 'Canceled' : 'Booked'}: ${String(a.type_name || 'a call')}`, when, a.status === 'completed' ? 'They came' : a.status === 'no_show' ? 'No-show' : '', money].filter(Boolean).join(' · ');
}

/** Of these notices, the "Did …'s appointment happen?" ones whose booking has been answered, canceled, moved
 *  to a time still to come, or is gone. When the bookings can't be read, none: the question stays. */
export async function overAsks<T extends { kind?: string | null; period?: string | null }>(siteId: string, notices: T[]): Promise<T[]> {
  const idOf = (n: T) => (n?.kind === 'booking_followup' ? new RegExp(`^noshow:(${UUID_PATTERN})$`).exec(String(n.period || ''))?.[1] || '' : '');
  const asks = notices.filter(idOf);
  if (!asks.length) return [];
  const r = await svc(`presence_appointments?site_id=eq.${siteId}&id=in.(${asks.map(idOf).join(',')})&select=id,status,slot_end&limit=${asks.length}`).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return [];
  const waits = new Set((r.json as any[]).filter((a) => ['pending', 'confirmed'].includes(String(a.status)) && Date.parse(String(a.slot_end)) <= Date.now()).map((a) => String(a.id)));
  return asks.filter((n) => !waits.has(idOf(n)));
}
