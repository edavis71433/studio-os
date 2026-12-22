// ── When a deal closed (bug hunt H1, Nov 10 2026) ─────────────────────────────
// A closed deal's close is its newest move into the outcome it has now (Won or Not
// a fit), read from presence_deal_events. Analytics' Reports have read it that way
// since the Nov 8 final pass (F5). The dashboard's tiles on the same page used
// converted_at, else updated_at, which any edit moves: rename a deal marked Won by
// hand in September, log a call on it, and it was "won this month", with "↑ vs last
// month", a bigger Won bar and a "Won Nov 10" line under Recent wins. One reader
// for both now; the reads are handed in, so the shaping stays pure.
import { UUID_RE } from './uuid.ts';

/** Is this deal won? Marked won, or turned into a customer (converted_at stays when that customer is later
 *  erased; 'converted' is an older stage name). Sales item 360 (F475): the one rule. The pipeline's totals,
 *  the reports, recent wins and the contact's delete box each had their own, so a deal could be won on Home
 *  and missing from Analytics. agency.html isWonDeal mirrors it. Pure. */
export function isWonDeal(d: { converted_client_id?: unknown; converted_at?: unknown; stage?: unknown } | null | undefined): boolean {
  return !!d && (!!d.converted_client_id || !!d.converted_at || d.stage === 'won' || d.stage === 'converted');
}

/** Won or Not a fit; '' while the deal is open. Pure. */
export function dealOutcome(d: { converted_client_id?: unknown; converted_at?: unknown; stage?: unknown }): 'won' | 'lost' | '' {
  return isWonDeal(d) ? 'won' : (d && d.stage === 'lost' ? 'lost' : '');
}

type Closed = { id?: unknown; converted_client_id?: unknown; converted_at?: unknown; stage?: unknown; updated_at?: unknown };
/** The moment a deal closed: its newest move into the outcome it has now (`closedAt`, readCloseDates), else the day it
 *  became a customer, else its last edit, which is all an old deal with no history has. Sales item 360: the one rule, for
 *  every figure, line and list that dates a win. Pure. */
export function closedOn(d: Closed, closedAt: Record<string, string> = {}): string {
  return String(closedAt[String(d.id || '')] || d.converted_at || d.updated_at || '');
}

/** Every deal whose close could fall in the last `days`: a deal's last edit is never before its close, so an older one
 *  needs no history read. Pure. */
export function closedLately<T extends Closed>(deals: T[], nowMs: number, days: number): T[] {
  const start = nowMs - days * 86400_000;
  return (deals || []).filter((d) => d && dealOutcome(d) && Math.max(Date.parse(String(d.updated_at || '')) || 0, Date.parse(String(d.converted_at || '')) || 0) >= start);
}

/** What was won in each of the last `n` months, oldest first, on the clock `offsetMinutes` gives (getTimezoneOffset's
 *  minutes behind UTC; none: UTC). Home's line under Won this month. Pure. */
export function wonByMonth(deals: Array<Closed & { expected_value_cents?: unknown }>, nowIso: string, offsetMinutes: number | null, closedAt: Record<string, string> = {}, n = 6): Array<{ month: string; value_cents: number }> {
  const monthOf = (at: string) => { const t = Date.parse(at); return Number.isFinite(t) ? new Date(t - (offsetMinutes || 0) * 60_000).toISOString().slice(0, 7) : ''; };
  const [y, m] = monthOf(nowIso).split('-').map(Number);
  const out = Array.from({ length: n }, (_, i) => ({ month: new Date(Date.UTC(y, m - n + i, 1)).toISOString().slice(0, 7), value_cents: 0 }));
  for (const d of deals || []) {
    const at = isWonDeal(d) && out.find((x) => x.month === monthOf(closedOn(d, closedAt)));
    if (at) at.value_cents += Math.max(0, Math.trunc(Number(d.expected_value_cents) || 0));
  }
  return out;
}

/** The last 90 days' wins, newest first: Analytics' list, and Home's. Pure. */
export function recentWins(deals: Array<Closed & { title?: unknown; expected_value_cents?: unknown }>, nowMs: number, windowDays = 90, max = 6, closedAt: Record<string, string> = {}): Array<{ id?: string; title: string; value_cents: number; closed_at: string }> {
  const start = nowMs - windowDays * 86400_000;
  return (deals || []).filter((d) => d && typeof d === 'object' && isWonDeal(d))
    .map((d) => { const at = closedOn(d, closedAt); return { ms: Date.parse(at), win: { ...(d.id ? { id: String(d.id) } : {}), title: String(d.title || 'Deal'), value_cents: Math.max(0, Math.trunc(Number(d.expected_value_cents) || 0)), closed_at: at } }; })
    .filter((x) => Number.isFinite(x.ms) && x.ms >= start && x.ms <= nowMs + 86400_000)
    .sort((a, b) => b.ms - a.ms).slice(0, max).map((x) => x.win);
}

/** The events read for one batch of closed deals (ids checked by the caller). Builder item
 *  411: no order or cap here; readCloseDates pages it (svcPages, oldest first) and folds
 *  newest first, where `limit=2000` quietly got 1,000 rows past that many events. */
export function closesPath(siteFilter: string, ids: string[]): string {
  return `presence_deal_events?${siteFilter}&kind=in.(stage_change,converted)&to_stage=in.(won,lost)&deal_id=in.(${ids.join(',')})&select=deal_id,to_stage,created_at`;
}

/** deal id → when it last moved into the outcome it has now. `events` newest first. Pure. */
export function foldCloses(outcome: Map<string, string>, events: Array<{ deal_id?: unknown; to_stage?: unknown; created_at?: unknown }>, into: Record<string, string> = {}): Record<string, string> {
  for (const e of events || []) {
    const k = String(e.deal_id || '');
    if (!into[k] && outcome.has(k) && String(e.to_stage) === outcome.get(k)) into[k] = String(e.created_at || '');
  }
  return into;
}

/** The close dates of every closed deal in `deals`, read 100 ids at a time, side by side.
 *  `read` answers a path with its rows, or null when the read failed; `partial` says one
 *  did (those deals keep the old fallback: converted_at, else updated_at). */
export async function readCloseDates(deals: Array<Record<string, unknown>>, siteFilter: string, read?: (path: string) => Promise<any[] | null>): Promise<{ closedAt: Record<string, string>; partial: boolean }> {
  // the default reader: every page, newest first (a caller may hand in its own for a test)
  const pagedRead = async (path: string): Promise<any[] | null> => { const { svcPages } = await import('./db.ts'); const r = await svcPages(path, 'created_at'); return r ? r.rows.reverse() : null; };
  read = read || pagedRead;
  const outcome = new Map<string, string>();
  for (const d of deals || []) { const o = d && dealOutcome(d); const id = String((d && d.id) || ''); if (o && UUID_RE.test(id)) outcome.set(id, o); }
  const ids = [...outcome.keys()];
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
  const closedAt: Record<string, string> = {};
  let partial = false;
  for (const ev of await Promise.all(chunks.map((c) => read(closesPath(siteFilter, c)).catch(() => null)))) {
    if (!ev) { partial = true; continue; }
    foldCloses(outcome, ev, closedAt);
  }
  return { closedAt, partial };
}
