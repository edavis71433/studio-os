// Presence data access. Two identities, deliberately:
//   svc()  — service role, bypasses RLS. For system tables (entitlements,
//            change events) and counts the client may not read directly.
//   asUser() — anon key + the caller's JWT, so PostgREST runs UNDER the
//            client's identity and RLS scopes every row. This is the ratified
//            "caller-JWT" pattern (defense in depth): ownership is proven by
//            the database on every read/write, not re-implemented in code.
// siteDb() picks between them for site content. See below.
import { seesSite, type SiteRole } from './site_roles.ts';
import { authChanged } from '../../_shared/auth.ts';
import { withoutHalves } from '../../_shared/half_emoji.ts';

const SB_URL = Deno.env.get('SUPABASE_URL') || '';
const SB_SERVICE = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('ANON_KEY') || '';

export const REST = `${SB_URL}/rest/v1`;

// ── A read that failed is not "nothing there" (round eight, Dec 13 2026) ─────────────────
// svc and asUser hand back a refused read as `ok: false`, and many callers took its missing
// rows as "no rows": a publish went live with no sections, a save wrote blanks over a saved
// address, a clean-up deleted versions nothing named. A read a step can't do without goes
// through mustRows: the rows, or ReadFailed, which stops the step. index.ts answers a
// ReadFailed nobody caught with 502 "try again" (pages read a 503 as "not switched on yet"),
// and doesn't count it as a crash.
export class ReadFailed extends Error {
  readonly status: number;
  /** what the person is told, where the general words would say too little (builder item 685); '' for those */
  readonly say: string;
  constructor(what: string, status = 0, say = '') {
    super(`couldn't read ${what}${status ? ` (${status})` : ''}`);
    this.name = 'ReadFailed';
    this.status = status;
    this.say = say;
  }
}
/** Is this the error a failed read stops a step with? By name, so a copy of the class
 *  loaded twice still counts. */
export const isReadFailed = (e: unknown): e is ReadFailed => !!e && (e as { name?: unknown }).name === 'ReadFailed';
/** The rows a read found, or ReadFailed: an answer that isn't ok, or isn't a list, is never
 *  taken as "none". */
export function mustRows<T = any>(r: { ok?: boolean; status?: number; json?: unknown } | null | undefined, what: string): T[] {
  if (!r || !r.ok || !Array.isArray(r.json)) throw new ReadFailed(what, r?.status ?? 0);
  return r.json as T[];
}

// ── Which tables this isolate has written (Nov 2026) ─────────────────────────
// svc and asUser carry all of this function's PostgREST traffic, so a count per
// table, bumped by each write through them, tells a request which tables it wrote:
// take a mark before the write and compare after. lib/optimistic_lock.ts uses it to
// read again only the part of the draft a write moved. A request running alongside
// in this isolate can only add tables: a read more, and the same answer a read of
// the whole draft would give.
const WRITES = new Map<string, number>();
/** Builder item 401: no call to the database waits longer than this. */
export const DB_TIMEOUT_MS = 10_000;
/** The tables a remembered "who is asking" rests on (lib/who_asks.ts): a write here
 *  to any of them forgets every remembered answer at once. */
const WHO_ASKS_TABLES = new Set(['memberships', 'tenants', 'contacts', 'clients', 'presence_sites', 'presence_entitlements', 'presence_site_members', 'presence_agency_members', 'presence_agencies', 'presence_agency_clients']);
/** Builder item 406: columns of those tables that no remembered answer rests on. An update that
 *  sets only these forgets nothing: the portal's "last opened" stamp (lib/portal_people.ts
 *  stampPortalSeen) goes out on every visit to Home, and it forgot every remembered sign-in and
 *  seat in the worker, everyone's, each time. */
export const NOT_WHO_COLUMNS: Readonly<Record<string, ReadonlySet<string>>> = { clients: new Set(['portal_seen_at']), presence_agency_members: new Set(['last_seen_at']) };   // builder 784a: the hourly "last used" stamp
function onlyColumns(init: RequestInit, cols: ReadonlySet<string> | undefined): boolean {
  if (!cols || (init.method || '').toUpperCase() !== 'PATCH' || typeof init.body !== 'string') return false;
  try {
    const b = JSON.parse(init.body);
    return !!b && typeof b === 'object' && !Array.isArray(b) && Object.keys(b).length > 0 && Object.keys(b).every((k) => cols.has(k));
  } catch { return false; }
}
function noteWrite(path: string, init: RequestInit) {
  const method = (init.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return;
  const table = path.split('?')[0];
  WRITES.set(table, (WRITES.get(table) || 0) + 1);
  if (WHO_ASKS_TABLES.has(table) && !onlyColumns(init, NOT_WHO_COLUMNS[table])) authChanged();
}
export type WriteMark = ReadonlyMap<string, number>;
/** The write counts as they are now. */
export function writeMark(): WriteMark { return new Map(WRITES); }
/** The tables (or `rpc/<name>` database functions) written since `mark`. */
export function writtenSince(mark: WriteMark): Set<string> {
  const out = new Set<string>();
  for (const [table, n] of WRITES) if (n !== (mark.get(table) || 0)) out.add(table);
  return out;
}

// ── One lookup per run (builder item 402) ────────────────────────────────────
// The 15-minute job's 39 chores each asked the database who is due, and many asked the
// same thing: the same site's client id, the same settings row, the same roster. While a
// run is on (tickMemoBegin … tickMemoEnd, routes/system.ts), a plain service-role read
// that an earlier chore already made is answered from that chore's answer, as a copy, as
// long as nothing in this worker has written to the table since (a write clears that
// table's remembered reads). Same chores, same order, same answers a fresh read would give
// a moment earlier. Off outside a run, so a request never reads a stale row.
let TICK_DEPTH = 0;
let TICK_OFF = false;
const TICK_READS = new Map<string, Promise<{ ok: boolean; status: number; json: any; text: string }>>();
export function tickMemoBegin(): void { TICK_DEPTH++; }
export function tickMemoEnd(): void { TICK_DEPTH = Math.max(0, TICK_DEPTH - 1); if (TICK_DEPTH === 0) TICK_READS.clear(); }
/** Tests: run with the memo off, to measure what a run cost before. */
export function tickMemoOff(off: boolean): void { TICK_OFF = off; if (off) TICK_READS.clear(); }
const tickOn = () => TICK_DEPTH > 0 && !TICK_OFF;
function forgetTickReads(table: string) {
  for (const k of TICK_READS.keys()) if (k.split('?')[0] === table) TICK_READS.delete(k);
}
const copyOf = (r: { ok: boolean; status: number; json: any; text: string }) => ({ ...r, json: r.json === null || r.json === undefined ? r.json : structuredClone(r.json) });

export async function svc(path: string, init: RequestInit = {}) {
  const method = (init.method || 'GET').toUpperCase();
  // a plain read during a run: the first chore's answer serves the rest
  if (method === 'GET' && tickOn() && !path.startsWith('rpc/') && !init.headers) {
    const had = TICK_READS.get(path);
    if (had) return copyOf(await had);
    const p = svcRaw(path, init);
    TICK_READS.set(path, p);
    let r: Awaited<typeof p>;
    // a read that threw (the time limit, a dropped connection) is forgotten too, as a refused one
    // is: kept, it failed every later chore that asked without the database being asked (round
    // eight, Dec 13 review L05 #6)
    try { r = await p; } catch (e) { if (TICK_READS.get(path) === p) TICK_READS.delete(path); throw e; }
    if (!r.ok && TICK_READS.get(path) === p) TICK_READS.delete(path);   // a failed read is tried again by the next chore
    return copyOf(r);
  }
  if (method !== 'GET' && method !== 'HEAD' && tickOn()) forgetTickReads(path.split('?')[0]);
  return svcRaw(path, init);
}
async function svcRaw(path: string, init: RequestInit = {}) {
  noteWrite(path, init);
  const r = await fetch(`${REST}/${path}`, {
    ...withoutHalves(init),
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
    signal: init.signal ?? AbortSignal.timeout(DB_TIMEOUT_MS),
  });
  const text = await r.text();
  let json: any = null; try { json = text ? JSON.parse(text) : null; } catch { /* */ }
  return { ok: r.ok, status: r.status, json, text };
}

/** A save that was refused, or whose answer was lost on the way back, can have been made all the
 *  same, so what it wrote is asked for (`q` finds it only as this save leaves it, or `has` says
 *  so of what was found). true: it was saved. false: it wasn't, and the files put up for it can
 *  go. null: there is no telling yet, so those files stay where they are: taking them away from
 *  something that did save leaves it bare (builder items 1202 and 1239). */
export async function savedAfterAll(w: { status?: number }, q: string, has: (r: { ok?: boolean; json?: unknown }) => boolean = (r) => Array.isArray(r.json) && r.json.length > 0): Promise<boolean | null> {
  const r = await svc(q).catch(() => null);
  if (!r?.ok || !Array.isArray(r.json)) return null;
  if (has(r)) return true;
  return !w.status || w.status > 500 ? null : false;   // no answer, or a door in between: it may still land
}

/** Exact row count without fetching rows (HEAD + Prefer: count=exact →
 *  Content-Range). Flat cost at any table size — the count-by-fetch pattern
 *  this replaces silently saturated at PostgREST's max-rows cap, so counts
 *  went WRONG at scale, not just slow. Returns null on any failure. */
export async function svcCount(path: string): Promise<number | null> {
  try {
    const r = await fetch(`${REST}/${path}${path.includes('?') ? '&' : '?'}select=id`, {
      method: 'HEAD',
      headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, Prefer: 'count=exact' },
      signal: AbortSignal.timeout(DB_TIMEOUT_MS),
    });
    if (!r.ok) return null;
    const range = r.headers.get('content-range') || '';   // e.g. "0-24/117" or "*/0"
    const total = Number(range.split('/')[1]);
    return Number.isFinite(total) ? total : null;
  } catch { return null; }
}

/** Fetch ALL rows of a query, paged — PostgREST's max-rows cap silently
 *  truncates large unbounded selects (a NONDETERMINISTIC subset without an
 *  order), which is a correctness cliff, not a perf issue. Deterministic order
 *  required (a column that isn't unique needs `,id` after it: `created_at.asc,id`).
 *  Hard-bounded by maxPages; logs if the bound is hit so saturation is never
 *  silent. Round eight (Dec 13 review, report 22 #19): a page that fails stops
 *  the read with ReadFailed; it returned the pages before it as if they were all. */
export async function svcAll(path: string, orderCol: string, pageSize = 1000, maxPages = 10): Promise<any[]> {
  const out: any[] = [];
  for (let p = 0; p < maxPages; p++) {
    const sep = path.includes('?') ? '&' : '?';
    const r = await svc(`${path}${sep}order=${orderCol}.asc&limit=${pageSize}&offset=${p * pageSize}`);
    if (!r.ok) { console.error(`[db] svcAll page ${p} failed for ${path.split('?')[0]} after ${out.length} rows: stopping`); throw new ReadFailed(path.split('?')[0], r.status); }
    const rows = Array.isArray(r.json) ? r.json : [];
    out.push(...rows);
    if (rows.length < pageSize) return out;
  }
  console.error(`[db] svcAll hit its ${maxPages * pageSize}-row bound for ${path.split('?')[0]} — results are TRUNCATED`);
  return out;
}

/** svcAll, but honest about failure: every page or nothing. Null when any page
 *  fails (a partial count must never pass as the whole), `truncated` when the
 *  bound was reached. Nov 2026 review (server finding 5): the monthly report and
 *  the busy-day check asked for more rows than one read may return. */
export async function svcPages(path: string, orderCol: string, pageSize = 1000, maxPages = 50): Promise<{ rows: any[]; truncated: boolean } | null> {
  const rows: any[] = [];
  for (let p = 0; p < maxPages; p++) {
    const sep = path.includes('?') ? '&' : '?';
    const r = await svc(`${path}${sep}order=${orderCol}.asc&limit=${pageSize}&offset=${p * pageSize}`).catch(() => null);
    if (!r || !r.ok || !Array.isArray(r.json)) return null;
    rows.push(...r.json);
    if (r.json.length < pageSize) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

// ── Builder item 679 (Dec 13 review, root cause R4): a list that may pass 1,000 rows ───────
// The database hands back DB_MAX_ROWS rows at most to one read, with no sign that it stopped:
// about 50 reads asked for 2,000, 5,000 or 10,000 rows and quietly got 1,000 (analytics, the
// Health page's visits, Usage, the weekly digest), and offset pages ordered by a column that
// ties (created_at, day) could repeat or skip a row between pages. readAll is the one way to
// read such a list: a page at a time, in the order asked for and then by a column that never
// ties (`id`, or the tie-break named for a table without one; null when the order is unique
// already), a page that fails stops the read with ReadFailed (never part of a list taken as
// all of it), and `cut` says the bound was reached, so a caller can say "and more" instead of
// showing a cut count as the total. Where only a number is wanted, a count by the database
// (mustCount) is cheaper still. tests/presence/reads_past_1000_679_test.mjs fails on a read
// asking for more than DB_MAX_ROWS.
/** The most rows the database returns to one read (PostgREST's max-rows on Supabase). */
export const DB_MAX_ROWS = 1000;
/** The order readAll pages by: the order asked for, then the tie-break, unless the order
 *  names it already. Pure. */
export function stableOrder(order: string, tiebreak: string | null = 'id'): string {
  const named = String(order || '').split(',').map((p) => p.trim().split('.')[0]).filter(Boolean);
  if (!tiebreak || named.includes(tiebreak)) return named.length ? order : `${tiebreak || 'id'}.asc`;
  return named.length ? `${order},${tiebreak}.asc` : `${tiebreak}.asc`;
}
export async function readAll<T = any>(path: string, o: { order: string; what?: string; tiebreak?: string | null; max?: number; pageSize?: number }): Promise<{ rows: T[]; cut: boolean }> {
  const table = path.split('?')[0];
  if (/[?&](?:limit|offset|order)=/.test(path)) throw new Error(`readAll: the read of ${table} carries its own limit, offset or order`);
  const what = o.what || table;
  const pageSize = Math.max(1, Math.min(DB_MAX_ROWS, Math.floor(o.pageSize ?? DB_MAX_ROWS)));
  const max = Math.max(1, Math.floor(o.max ?? 20 * DB_MAX_ROWS));
  const order = stableOrder(o.order, o.tiebreak === undefined ? 'id' : o.tiebreak);
  const sep = path.includes('?') ? '&' : '?';
  const page = async (limit: number, offset: number): Promise<T[]> => {
    const r = await svc(`${path}${sep}order=${order}&limit=${limit}&offset=${offset}`);
    if (!r.ok || !Array.isArray(r.json)) throw new ReadFailed(what, r.status);
    return r.json as T[];
  };
  const rows: T[] = [];
  for (let offset = 0; offset < max; offset += pageSize) {
    const size = Math.min(pageSize, max - offset);
    const got = await page(size, offset);
    rows.push(...got);
    if (got.length < size) return { rows, cut: false };
  }
  // the bound is reached: one more row says whether anything was left out
  return { rows, cut: (await page(1, max)).length > 0 };
}
/** An exact count by the database, or ReadFailed: a count that failed is never 0. */
export async function mustCount(path: string, what?: string): Promise<number> {
  const n = await svcCount(path);
  if (n === null) throw new ReadFailed(what || path.split('?')[0]);
  return n;
}

/** Item 209 (review file 06, finding 63): a scheduled job's rows a page at a time, in a
 *  set order, for a job that stops once it has done enough. Each page is yielded as it
 *  arrives; the walk ends at a short page, a failed one, or `maxPages`. */
export async function* svcPaged(path: string, order: string, pageSize = 100, maxPages = 20): AsyncGenerator<any[]> {
  for (let p = 0; p < maxPages; p++) {
    const sep = path.includes('?') ? '&' : '?';
    const r = await svc(`${path}${sep}order=${order}&limit=${pageSize}&offset=${p * pageSize}`).catch(() => null);
    if (!r || !r.ok || !Array.isArray(r.json)) return;
    if (r.json.length) yield r.json;
    if (r.json.length < pageSize) return;
  }
}

export async function asUser(jwt: string, path: string, init: RequestInit = {}) {
  noteWrite(path, init);
  const r = await fetch(`${REST}/${path}`, {
    ...withoutHalves(init),
    headers: { apikey: SB_ANON, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
    signal: init.signal ?? AbortSignal.timeout(DB_TIMEOUT_MS),
  });
  const text = await r.text();
  let json: any = null; try { json = text ? JSON.parse(text) : null; } catch { /* */ }
  return { ok: r.ok, status: r.status, json, text };
}

// ── siteDb: the ONE data path for a site's content ───────────────────────────
// Un-scoped, it is asUser: RLS proves ownership exactly as before, except that a write to
// one of the draft tables goes through the service role, pinned, once RLS has said the
// site is the caller's (builder item 441, OWNER_DRAFT_TABLES below). For an agency
// operator drilled into a client, RLS can only refuse: my_presence_site_ids()
// admits the owner, and the database cannot see which client this request was
// authorised for. Widening that policy would hand every client in the portfolio
// to the operator's JWT on every direct PostgREST call, past the role, reviewer,
// entitlement and edition gates that only exist in index.ts. So an authorised
// scope uses the service role, and pinViolation stands in for the RLS predicate:
// a query it can't prove is confined to the authorised site never leaves here.
//
// An invited member hits the same wall for the same reason: no policy mentions
// presence_site_members, and adding them to my_presence_site_ids() would let their
// JWT hard-delete rows directly, past the role table in lib/site_roles.ts. So a
// member's seat uses this path too, unless the role is limited to what's shared
// (client_reviewer), which stays under RLS.
export type SiteDb = (path: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: any; text: string }>;

/** Why a service-role query is NOT provably confined to `siteId`, else null. Pure.
 *  PostgREST ANDs top-level filters, so one `site_id=eq.<site>` pins a read or
 *  update whatever else the query says. An insert has no filter: the row itself
 *  must name the site, and an upsert may only merge on site_id, because merging
 *  on any other key could overwrite another tenant's row. */
export function pinViolation(siteId: string, path: string, init: RequestInit = {}): string | null {
  const [table, query = ''] = path.split('?');
  if (!/^presence_[a-z0-9_]+$/.test(table)) return 'not_a_content_table';
  const q = new URLSearchParams(query);
  const method = (init.method || 'GET').toUpperCase();
  let body: any = null;
  if (init.body !== undefined && init.body !== null) {
    try { body = JSON.parse(String(init.body)); } catch { return 'unreadable_body'; }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return 'unreadable_body';
  }
  if (method === 'POST') {
    if (body?.site_id !== siteId) return 'insert_outside_site';
    const conflict = q.get('on_conflict');
    const merges = (new Headers(init.headers).get('Prefer') || '').includes('resolution=');
    if ((conflict || merges) && conflict !== 'site_id') return 'upsert_not_on_site_id';
    return null;
  }
  if (method !== 'GET' && method !== 'PATCH') return 'method_not_allowed';
  const filter = q.getAll('site_id');
  if (filter.length !== 1 || filter[0] !== `eq.${siteId}`) return 'not_filtered_to_site';
  if (body && 'site_id' in body && body.site_id !== siteId) return 'moves_row_out_of_site';
  return null;
}

/** Builder item 441: the draft tables a site's owner edits. Their client rules let a
 *  signed-in client write them straight into the database too, around the server: past a
 *  section the studio locked, read-only mode after a plan lapses and the size limits. Once
 *  migration 0294 makes those rules read-only, an owner's write to one of these goes through
 *  the service role, held to the owner's own site by pinViolation as a studio's scoped write
 *  is. Ownership is still the database's answer: the first write of a request reads the site
 *  under the owner's JWT, the same rule (my_client_ids) the write rules asked. Reads stay
 *  under the JWT. */
export const OWNER_DRAFT_TABLES: ReadonlySet<string> = new Set([
  'presence_settings', 'presence_posts', 'presence_media', 'presence_identity', 'presence_locations',
  'presence_offerings', 'presence_faqs', 'presence_testimonials', 'presence_voice', 'presence_brand_profile',
]);

/** Build the request's data path. `principal.scope` is stamped only by index.ts,
 *  only after resolveScopedSite authorised this exact site, and `principal.member`
 *  only from the caller's own active seat on it; anything short of that stays under
 *  the caller's JWT, where RLS refuses it. Checks scope rather than actsForClient:
 *  platform staff can hold an agency seat, and their scope is just as authorised,
 *  they are only attributed differently. A member's write also needs memberWriteGate
 *  to have cleared it, so a write that gate doesn't know about fails closed. */
export function siteDb(jwt: string, site: { id: string }, principal: { scope?: { site_id: string } | null; member?: { site_id: string; role: string; cleared?: boolean } | null }): SiteDb {
  const scoped = !!principal.scope?.site_id && principal.scope.site_id === site.id;
  // builder item 220: a Designer's seat reaches the website's content too (index.ts holds them to its routes)
  const member = principal.member?.site_id === site.id && seesSite(principal.member.role as SiteRole) ? principal.member : null;
  if (!scoped && !member) {
    let owns: Promise<boolean> | null = null;   // asked once a request, and only when it writes a draft table
    return async (path, init = {}) => {
      const method = (init.method || 'GET').toUpperCase();
      const table = path.split('?')[0];
      if (method === 'GET' || method === 'HEAD' || !OWNER_DRAFT_TABLES.has(table)) return asUser(jwt, path, init);
      owns ??= asUser(jwt, `presence_sites?id=eq.${site.id}&select=id&limit=1`)
        .then((r) => r.ok && Array.isArray(r.json) && r.json.length === 1).catch(() => false);
      if (!(await owns)) {
        // the answer the write rules gave a caller whose site it isn't: an insert refused, an update that finds nothing
        console.error(`[db] refused an owner's write on ${table}: not_your_site`);
        return method === 'POST'
          ? { ok: false, status: 403, json: { code: '42501', message: 'new row violates row-level security policy' }, text: 'not_your_site' }
          : { ok: true, status: 200, json: [], text: '[]' };
      }
      const why = pinViolation(site.id, path, init);
      if (!why) return svc(path, init);
      console.error(`[db] refused an owner's write on ${table}: ${why}`);
      return { ok: false, status: 403, json: null, text: why };
    };
  }
  return (path, init = {}) => {
    const uncleared = member && !member.cleared && (init.method || 'GET').toUpperCase() !== 'GET';
    const why = pinViolation(site.id, path, init) ?? (uncleared ? 'write_not_cleared' : null);
    if (!why) return svc(path, init);
    console.error(`[db] refused a ${member ? 'member' : 'scoped'} query on ${path.split('?')[0]}: ${why}`);
    return Promise.resolve({ ok: false, status: 403, json: null, text: why });
  };
}
