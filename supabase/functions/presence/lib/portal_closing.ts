// ── Builder 729: what a past client's portal shows (Eric, Dec 13: "do what you think is best") ──
// After "End our work together" a client's portal stays open for 30 days past their last day,
// read-only, as the leaving list already promises: they see and download their files, invoices
// and agreements, and send nothing new. Then it closes: signing in shows one plain page, "This
// portal has closed. Ask {studio} for copies of anything you need", with the studio's email, and
// no workspace or editor. A customer the studio deleted gets that page at once. Their records stay
// in the studio's Customers; nothing here deletes or changes anything.
//
// The rule is pure (portalPhase). portalPhaseFor reads the client's links and their open ending
// once, with a short memory per site so the /client/* gate costs no read on most requests. A read
// that fails is "unknown", which closes nothing (the gate never acts on a read it didn't get).
import { svc } from './db.ts';
import { todayIn } from './special_dates.ts';
import { studioZone } from './studio_clock.ts';

/** Days a past client's portal stays open, read-only, after their last day, when the leaving
 *  list's portal step set no day of its own (routes/customer_ending.ts PORTAL_MORE_DAYS). */
export const PORTAL_READ_ONLY_DAYS = 30;

export type PortalPhase =
  | { state: 'open' }
  | { state: 'read_only'; ended: string; until: string }
  | { state: 'closed' }
  | { state: 'unknown' };

const DAY_MS = 86_400_000;
const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T12:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);

/** Pure. `ending`: this client's open ending with their studio (not stopped), or null. `deleted`:
 *  the studio deleted them (their link ended). `today`: the studio's own day, YYYY-MM-DD. */
export function portalPhase(p: { ending: { last_day: string; portal_until?: string | null } | null; deleted: boolean; today: string }): PortalPhase {
  if (p.deleted) return { state: 'closed' };
  const last = String(p.ending?.last_day || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(last) || !p.today || p.today <= last) return { state: 'open' };
  const kept = String(p.ending?.portal_until || '').slice(0, 10);
  const until = /^\d{4}-\d{2}-\d{2}$/.test(kept) && kept >= last ? kept : addDays(last, PORTAL_READ_ONLY_DAYS);
  return p.today <= until ? { state: 'read_only', ended: last, until } : { state: 'closed' };
}

export interface PortalPhaseFacts { phase: PortalPhase; studioSiteId: string | null }
const MEMO = new Map<string, { at: number; v: PortalPhaseFacts }>();
const MEMO_MS = 15_000;   // review of PR 705, S4: a delete or a Restore shows within 15 seconds on every worker
const rows = (r: { ok?: boolean; json?: unknown } | null): any[] | null => (r && r.ok && Array.isArray(r.json) ? r.json as any[] : null);

/** The phase of the portal on this client's own site, and their studio. A site that is no studio's
 *  client is "open" (nothing here applies to it). */
export async function portalPhaseFor(site: { id: string; client_id?: string | null }, nowIso = new Date().toISOString()): Promise<PortalPhaseFacts> {
  const clientId = String(site.client_id || '').trim();   // the site row's own, never a visitor's
  if (!clientId) return { phase: { state: 'open' }, studioSiteId: null };
  const hit = MEMO.get(site.id);
  if (hit && Date.now() - hit.at < MEMO_MS) return hit.v;
  const v = await (async (): Promise<PortalPhaseFacts> => {
    const links = rows(await svc(`presence_service_links?customer_client_id=eq.${encodeURIComponent(clientId)}&select=agency_site_id,status,created_at&order=created_at.desc&limit=20`).catch(() => null));
    if (!links) return { phase: { state: 'unknown' }, studioSiteId: null };
    const active = links.find((l) => l.status === 'active');
    const ended = links.find((l) => l.status === 'ended');
    if (!active && !ended) return { phase: { state: 'open' }, studioSiteId: null };
    const studio = String((active || ended).agency_site_id || '');
    if (!active) return { phase: { state: 'closed' }, studioSiteId: studio || null };   // deleted by the studio
    const e = rows(await svc(`presence_customer_endings?studio_site_id=eq.${encodeURIComponent(studio)}&client_id=eq.${encodeURIComponent(clientId)}&stopped_at=is.null&select=last_day,portal_until&limit=1`).catch(() => null));
    if (!e) return { phase: { state: 'unknown' }, studioSiteId: studio };   // before migration 0395 too: nothing closes
    const today = todayIn(nowIso, await studioZone(studio).catch(() => ''));
    return { phase: portalPhase({ ending: e[0] || null, deleted: false, today }), studioSiteId: studio };
  })();
  if (MEMO.size > 2000) MEMO.clear();
  MEMO.set(site.id, { at: Date.now(), v });
  return v;
}
/** Tests: another worker. */
export function forgetPortalPhases(): void { MEMO.clear(); }

/** The studio's name and its public email, for the closed page and the refusals. */
export async function studioWords(studioSiteId: string | null): Promise<{ name: string; email: string | null }> {
  if (!studioSiteId) return { name: 'your studio', email: null };
  try {
    const { studioBrandOf, publicContactOf } = await import('../routes/studio_brand.ts');
    const [b, c] = await Promise.all([studioBrandOf(studioSiteId).catch(() => null), publicContactOf(studioSiteId).catch(() => null)]);
    const name = b && !b.is_default && String(b.name || '').trim() ? String(b.name).trim() : 'your studio';
    return { name, email: c?.email || null };
  } catch { return { name: 'your studio', email: null }; }
}

/** Builder item 1084: is this a past client's portal, open to look at only? The reads behind it then say
 *  nothing is being built and nothing waits on them. A read that failed is "no": it changes nothing. */
export const workEnded = async (site: { id: string; client_id?: string | null }): Promise<boolean> => (await portalPhaseFor(site)).phase.state === 'read_only';
/** …and what of the portal they are shown: no way to book or to ask for a service, no welcome, no news
 *  card, and no promise about how soon the studio replies. The rest is as the studio set it. Pure. */
export function endedPortal<P extends { off?: string[]; home_off?: string[] }>(p: P | null) {
  return { ...p, off: [...new Set([...(p?.off || []), 'book', 'services'])], home_off: [...new Set([...(p?.home_off || []), 'updates'])], welcome: '', reply: {} };
}
/** A project still marked as under way has ended with the work, and no day lies ahead of it. Pure. */
export function endedProject<P extends { status?: unknown; target_date?: unknown }>(p: P): P {
  return p.status === 'active' || p.status === 'on_hold' ? { ...p, status: 'ended', target_date: null } : p;
}

/** Routes a past client still reaches: the context, which carries the closed page's words, signing
 *  their phone out, and their own sign-in's safety (backup codes, two-step). */
const ALWAYS = (route: string) => route === '/portal/context' || route === '/push/unsubscribe' || route.startsWith('/auth/');
/** Builder item 1084: the writes a read-only portal still takes. A retainer that still charges them can be
 *  stopped, or its failed card replaced (it is paying what is owed), and their bell can be cleared. */
const STILL_THEIRS = (method: string, route: string) => method === 'POST' && (route === '/client/notifications/read' || /^\/client\/retainers\/[^/]+\/(cancel|card)$/.test(route));

/** The gate in front of every route a client reaches (index.ts, and /push/subscribe): a closed portal
 *  answers nothing but ALWAYS; a read-only one answers reads only; a write is refused when the phase
 *  couldn't be read, since it may be closed. Null when the request may go on. */
export async function portalClosingRefusal(site: { id: string; client_id?: string | null }, method: string, route = ''): Promise<{ error: string; message: string } | null> {
  if (route && ALWAYS(route)) return null;
  const f = await portalPhaseFor(site);
  const writes = method !== 'GET' && method !== 'HEAD';
  if (f.phase.state === 'unknown' && writes) return { error: 'unavailable', message: 'We couldn’t check your portal just now. Nothing was sent. Try again in a moment.' };
  if (f.phase.state === 'closed') {
    const w = await studioWords(f.studioSiteId);
    return { error: 'portal_closed', message: `This portal has closed. Ask ${w.name} for copies of anything you need.` };
  }
  if (f.phase.state === 'read_only' && writes && !STILL_THEIRS(method, route)) {
    const w = await studioWords(f.studioSiteId);
    return { error: 'portal_read_only', message: `Your work with ${w.name} has ended, so nothing new can be sent from here. You can still see and download everything until ${longDay(f.phase.until)}.` };
  }
  return null;
}
/** "Thursday, January 14" for a YYYY-MM-DD day. Pure. */
export function longDay(ymd: string): string {
  const t = Date.parse(String(ymd).slice(0, 10) + 'T12:00:00Z');
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }) : String(ymd);
}
