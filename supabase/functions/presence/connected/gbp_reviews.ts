// ── Google reviews through the listing connection: the calls (builder items 545, 378) ─────
// The reads the Reviews page and the daily refresh make, and the one write: a reply, sent only by
// routes/google_reviews.ts when the owner presses Send. The shapes are lib/google_reviews.ts's; the
// v4 reviews API is the one the listing read already uses (connected/adapters.ts readGbp), with no
// shutdown announced (developers.google.com/my-business/content/reviews-migration, Dec 12 2026):
//   list    GET  https://mybusiness.googleapis.com/v4/{accounts/*/locations/*}/reviews?pageSize=50
//   get     GET  https://mybusiness.googleapis.com/v4/{accounts/*/locations/*/reviews/*}
//   reply   PUT  https://mybusiness.googleapis.com/v4/{accounts/*/locations/*/reviews/*}/reply  { comment }
// A reply PUT makes the reply, or replaces the one there. The list read and the reply's answer carry
// the reply's state (Google checks a reply before it shows); the one-review read leaves it out, so
// the copies are read from the list first (findInList) and from the one-review read only past it.
// Tokens never leave this file except in the Authorization header to Google.
import { svc, readAll } from '../lib/db.ts';
import { loadTokens, saveRefreshedTokens, getConnection, getConnectionConfig, markStatus, markReadFailure, grantGone } from './store.ts';
import { refreshTokens, isOAuth, oauthConfigured } from './auth.ts';
import { gbpAccountPath, gbpLocationPath } from '../lib/gbp.ts';
import { GOOGLE_COPY_DAYS, GOOGLE_REFRESH_MS, LIST_PAGES_DAILY, keptRow, parseGoogleReview, reviewPath, type GoogleReview } from '../lib/google_reviews.ts';

const KEY = 'google_business_profile';
const API = 'https://mybusiness.googleapis.com/v4';

/** The outside call; tests swap it. */
export const gbpReviewDeps = { fetch: (url: string, init: RequestInit) => fetch(url, init) };

export type GbpAccess = { ok: true; token: string; account: string; location: string } | { ok: false; reason: 'not_connected' | 'needs_reconnect' | 'not_chosen' | 'busy' };

/** The listing this site reads, and a token that works: refreshed when it has run out, as every
 *  read does (connected/adapters.ts readProvider). A connection that can't be refreshed is marked
 *  for a reconnect, which tells the owner. */
export async function gbpAccess(siteId: string): Promise<GbpAccess> {
  const conn = await getConnection(siteId, KEY).catch(() => null);
  if (!conn || conn.status !== 'connected') return { ok: false, reason: conn && ['expired', 'revoked', 'error'].includes(String(conn.status)) ? 'needs_reconnect' : 'not_connected' };
  let tokens = await loadTokens(siteId, KEY).catch(() => null);
  if (!tokens?.access_token) return { ok: false, reason: 'not_connected' };
  if (tokens.expires_at && new Date(tokens.expires_at) <= new Date()) {
    if (!(tokens.refresh_token && isOAuth(KEY) && oauthConfigured(KEY))) return { ok: false, reason: 'needs_reconnect' };
    try { tokens = await refreshTokens(KEY, tokens.refresh_token); if (!(await saveRefreshedTokens(siteId, KEY, tokens))) throw new Error('not kept'); }   // builder item 724: the secret only
    catch (e) {
      // PR 702 review M1: a reconnect only when the grant is gone; Google slow or busy is tried again later
      if (!grantGone(e)) { await markReadFailure(siteId, KEY, 0, 'the token refresh didn’t come through').catch(() => {}); return { ok: false, reason: 'busy' }; }
      await markStatus(siteId, KEY, 'expired', 'attention', 'needs a quick reconnect').catch(() => {}); return { ok: false, reason: 'needs_reconnect' };
    }
  }
  const cfg = await getConnectionConfig(siteId, KEY);
  const account = gbpAccountPath(cfg.account), location = gbpLocationPath(cfg.location_id);
  if (!account || !location) return { ok: false, reason: 'not_chosen' };
  return { ok: true, token: tokens.access_token, account, location };
}

async function call(method: 'GET' | 'PUT', url: string, token: string, body?: unknown): Promise<{ ok: boolean; status: number; json: any }> {
  try {
    const r = await gbpReviewDeps.fetch(url, {
      method, headers: { Authorization: `Bearer ${token}`, accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(10_000),
    });
    return { ok: r.ok, status: r.status, json: await r.json().catch(() => ({})) };
  } catch { return { ok: false, status: 0, json: null }; }
}

/** One page of the listing's reviews, newest first (Google's own order), 50 at most. */
export async function listGoogleReviews(a: Extract<GbpAccess, { ok: true }>, pageToken = ''): Promise<{ ok: boolean; status: number; json: any; reviews: GoogleReview[]; next: string | null }> {
  const q = new URLSearchParams({ pageSize: '50' });
  if (pageToken && /^[A-Za-z0-9_=.-]{1,500}$/.test(pageToken)) q.set('pageToken', pageToken);
  const r = await call('GET', `${API}/${a.account}/${a.location}/reviews?${q.toString()}`, a.token);
  const rows: unknown[] = r.ok && Array.isArray(r.json?.reviews) ? r.json.reviews : [];
  const next = r.ok && typeof r.json?.nextPageToken === 'string' && r.json.nextPageToken ? r.json.nextPageToken : null;
  return { ...r, reviews: rows.map((x) => parseGoogleReview(x, a.account, a.location)).filter(Boolean) as GoogleReview[], next };
}

/** The reviews wanted, as the list read gives them, each reply with its state: pages of 50, newest
 *  first, until every one is found, Google has no more, or `maxPages` were read. `ok` and `status`
 *  are Google's answer to the last page asked for. */
export async function findInList(a: Extract<GbpAccess, { ok: true }>, wanted: ReadonlySet<string>, maxPages: number): Promise<{ ok: boolean; status: number; json: any; found: Map<string, GoogleReview> }> {
  const found = new Map<string, GoogleReview>();
  let page = '', last = { ok: true, status: 200, json: null as any };
  for (let i = 0; i < maxPages && found.size < wanted.size; i++) {
    const l = await listGoogleReviews(a, page);
    last = { ok: l.ok, status: l.status, json: l.json };
    if (!l.ok) break;
    for (const g of l.reviews) if (wanted.has(g.review_id)) found.set(g.review_id, g);
    if (!l.next) break;
    page = l.next;
  }
  return { ...last, found };
}

/** One review as Google has it now; 404 when it is gone. Its reply comes without its state. */
export async function getGoogleReview(a: Extract<GbpAccess, { ok: true }>, reviewId: string): Promise<{ ok: boolean; status: number; json: any; review: GoogleReview | null }> {
  const path = reviewPath(a.account, a.location, reviewId);
  if (!path) return { ok: false, status: 400, json: null, review: null };
  const r = await call('GET', `${API}/${path}`, a.token);
  return { ...r, review: r.ok ? parseGoogleReview(r.json, a.account, a.location) : null };
}

/** The one write: the owner's reply under one review, made or replaced. Only ever called from
 *  the reply route, after the owner pressed Send. */
export async function putGoogleReply(a: Extract<GbpAccess, { ok: true }>, reviewId: string, comment: string): Promise<{ ok: boolean; status: number; json: any }> {
  const path = reviewPath(a.account, a.location, reviewId);
  if (!path) return { ok: false, status: 400, json: null };
  return await call('PUT', `${API}/${path}/reply`, a.token, { comment });
}

// ── the kept copies of ticked reviews (presence_google_reviews, migration 0531) ─────────────

const rowsOf = (r: unknown): any[] => (r && (r as { ok?: boolean }).ok && Array.isArray((r as { json?: unknown }).json) ? (r as { json: any[] }).json : []);
/** Before migration 0531 the table isn't there: PostgREST says 404 (PGRST205). */
export const tableMissing = (r: { ok?: boolean; status?: number; text?: string } | null | undefined) => !!r && !r.ok && (r.status === 404 || /PGRST20[25]|42P01/.test(String(r.text || '')));

/** Keep (or refresh) the copy of one ticked review. `shownBefore` is the reply its copy shows now. */
export async function keepCopy(siteId: string, g: GoogleReview, nowIso: string, shownBefore = ''): Promise<{ ok: boolean; missing: boolean }> {
  const w = await svc('presence_google_reviews?on_conflict=site_id,review_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(keptRow(siteId, g, nowIso, shownBefore)) }).catch(() => null);
  return { ok: !!w?.ok, missing: tableMissing(w as never) };
}

/** Read every ticked review of one site again: a review Google still has is refreshed, one it no
 *  longer has is deleted, and a connection that needs a reconnect stops the read (the copies stay
 *  until GOOGLE_COPY_DAYS has passed, then go). The list read comes first, as it says whether each
 *  reply is published; a review past its pages is read on its own, and keeps a reply the wall shows
 *  only while its words are the same (lib/google_reviews.ts publishedReply). Never throws. */
export async function refreshCopies(siteId: string, nowMs: number): Promise<{ refreshed: number; removed: number; stopped?: string; failed: number }> {
  const out = { refreshed: 0, removed: 0, failed: 0 } as { refreshed: number; removed: number; stopped?: string; failed: number };
  const q = await svc(`presence_google_reviews?site_id=eq.${siteId}&select=review_id,reply&order=read_at.asc&limit=50`).catch(() => null);
  if (!q || !q.ok) { out.failed++; return out; }
  const shown = new Map(rowsOf(q).map((r) => [String(r.review_id), String(r.reply || '')]));
  if (!shown.size) return out;
  const a = await gbpAccess(siteId);
  if (!a.ok) { out.stopped = a.reason; return out; }
  const nowIso = new Date(nowMs).toISOString();
  const listed = await findInList(a, new Set(shown.keys()), LIST_PAGES_DAILY);
  if (listed.status === 401) { await markStatus(siteId, KEY, 'expired', 'attention', 'needs a quick reconnect').catch(() => {}); out.stopped = 'needs_reconnect'; return out; }
  for (const [id, before] of shown) {
    const inList = listed.found.get(id);
    const g = inList ? { ok: true, status: 200, review: inList } : await getGoogleReview(a, id);
    if (g.ok && g.review) { const k = await keepCopy(siteId, g.review, nowIso, before); if (k.ok) out.refreshed++; else out.failed++; continue; }
    if (g.status === 404) {
      const d = await svc(`presence_google_reviews?site_id=eq.${siteId}&review_id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null);
      if (d?.ok) out.removed++; else out.failed++;
      continue;
    }
    if (g.status === 401) { await markStatus(siteId, KEY, 'expired', 'attention', 'needs a quick reconnect').catch(() => {}); out.stopped = 'needs_reconnect'; return out; }
    // anything else (Google busy, a moment's trouble): the copy stays as it was, and goes after GOOGLE_COPY_DAYS
  }
  return out;
}

/** Delete every copy older than GOOGLE_COPY_DAYS, whichever site. */
export async function dropOldCopies(nowMs: number): Promise<{ ok: boolean; missing: boolean }> {
  const before = new Date(nowMs - GOOGLE_COPY_DAYS * 86_400_000).toISOString();
  const d = await svc(`presence_google_reviews?read_at=lt.${encodeURIComponent(before)}`, { method: 'DELETE' }).catch(() => null);
  // Builder item 692 (Dec 13 review, 06 #2): the listing's own answer (rating, counts, calls, the newest
  // reviews) is kept in presence_connected_data with the copy before it, and was never cleared. The same
  // rule: a copy not read again for GOOGLE_COPY_DAYS goes, and so does an older copy kept beside a newer one.
  const at = encodeURIComponent(before);
  const [l, p] = await Promise.all([
    svc(`presence_connected_data?provider_key=eq.${KEY}&fetched_at=lt.${at}`, { method: 'DELETE' }).catch(() => null),
    svc(`presence_connected_data?provider_key=eq.${KEY}&prev_fetched_at=lt.${at}`, { method: 'PATCH', body: JSON.stringify({ prev: null, prev_fetched_at: null }) }).catch(() => null),
  ]);
  return { ok: !!d?.ok && !!l?.ok && !!p?.ok, missing: tableMissing(d as never) };
}

/** Builder item 692 (review 06 #1 and #2): each connected listing is read once a day, so its copy is
 *  never older than a day (the monthly report and the Search tab read it, and called six-week-old
 *  numbers "the last 30 days") and the 21-day rule above never meets a listing in use. The listings
 *  whose copy is oldest (or missing) first, `limit` a run. */
export async function readListingsDaily(nowMs: number, limit = 3): Promise<{ read: number; failed: number; cut?: true }> {
  // PR 702 review S1: every connection, a page at a time (it stopped at 200 with no word), and the listings due
  // taken by their last try, oldest first: the connection's updated_at, which every status write stamps (the
  // touch trigger), so one that keeps failing goes to the back of the line and never holds up the rest. Each
  // read can take up to about 18 seconds (the token, then the listing), so three a run.
  let conns: { rows: Array<{ site_id: string; updated_at?: string | null }>; cut: boolean };
  try { conns = await readAll(`presence_connections?provider_key=eq.${KEY}&status=in.(connected,error)&select=site_id,updated_at`, { order: 'site_id.asc', tiebreak: null, what: 'listing connections', max: 5000 }); }
  catch { return { read: 0, failed: 1 }; }
  const tried = new Map(conns.rows.map((c) => [String(c.site_id), Date.parse(String(c.updated_at || '')) || 0]));
  const ids = [...tried.keys()].filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  if (!ids.length) return { read: 0, failed: 0, ...(conns.cut ? { cut: true as const } : {}) };
  const at = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 100) {
    const copies = await svc(`presence_connected_data?provider_key=eq.${KEY}&site_id=in.(${ids.slice(i, i + 100).join(',')})&select=site_id,fetched_at&limit=100`).catch(() => null);
    if (!copies || !copies.ok || !Array.isArray(copies.json)) return { read: 0, failed: 1 };
    for (const c of copies.json as Array<{ site_id: string; fetched_at: string }>) at.set(String(c.site_id), Date.parse(String(c.fetched_at || '')));
  }
  const due = ids.filter((id) => { const t = at.get(id); return !(typeof t === 'number' && Number.isFinite(t)) || nowMs - t >= GOOGLE_REFRESH_MS; })
    .sort((a, b) => (tried.get(a) || 0) - (tried.get(b) || 0)).slice(0, Math.max(1, limit));
  const { readProvider } = await import('./adapters.ts');
  let read = 0;
  for (const id of due) if (await readProvider(id, KEY, 'Google Business Profile').catch(() => null)) read++;
  return { read, failed: 0, ...(conns.cut ? { cut: true as const } : {}) };
}
