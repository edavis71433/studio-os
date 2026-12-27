// ── Optimistic locking (Presence CMS Phase 1, M9) ────────────────────────────
// Prevents two editors from silently clobbering each other, reusing the M3
// canonical draft hash as the version token — NO second versioning system, no
// new column. The client loads the draft (GET /site or /changes → `draft_hash`)
// and echoes it back on a write via the standard HTTP `If-Match` header; if the
// draft has moved on since, the write is refused with a clear 409 so the newer
// edit is never overwritten.
//
// OPT-IN + backward-compatible: a request with no `If-Match` behaves exactly as
// before. `If-Match: *` is the HTTP "any current version" wildcard → proceed.

import { json } from '../../_shared/http.ts';
import { lazyRoutes } from './lazy.ts';
const { readDraft, hashWithoutPosts } = lazyRoutes(() => import('./draft_hash.ts'));   // builder item 761: this file is asked about every answer, the draft's hash about a few
import type { DraftRead } from './draft_hash.ts';
import { svc, writeMark, writtenSince } from './db.ts';
import type { WriteMark } from './db.ts';
import { draftChangesOnly } from './provenance.ts';
import type { SiteRow } from './site.ts';

/** Read + normalize the `If-Match` precondition. Strips a weak-validator `W/`
 *  prefix and surrounding quotes. Returns null when absent (→ no precondition).
 *  Pure. */
export function readIfMatch(req: Request): string | null {
  const raw = req.headers.get('If-Match');
  if (raw === null) return null;
  const v = raw.trim().replace(/^W\//i, '').replace(/^"|"$/g, '').trim();
  return v; // '' or '*' handled by preconditionOutcome
}

export type PreconditionOutcome = 'skip' | 'match' | 'stale';

/** Decide the precondition outcome. Pure. `skip` = no check (absent / wildcard /
 *  hash uncomputable → fail-open, never block a legitimate save on our inability
 *  to hash). `match` = safe to proceed. `stale` = the draft changed → refuse. */
export function preconditionOutcome(ifMatch: string | null, currentHash: string | null): PreconditionOutcome {
  if (ifMatch === null || ifMatch === '' || ifMatch === '*') return 'skip';
  if (currentHash === null) return 'skip';
  return ifMatch === currentHash ? 'match' : 'stale';
}

/** Wave-1 G7: what the client can honestly say about WHO moved the draft — the
 *  most recent provenance event (summary + actor kind + when). Never a name the
 *  system doesn't already record; provenance is the one actor ledger we have. */
export interface LastChangeInfo { summary: string; actor_kind: string; at: string }

/** The 409 conflict payload — carries the CURRENT hash so the client can refresh
 *  and reapply, plus (when known) who last changed the draft. Pure. */
export function staleConflictBody(currentHash: string | null, lastChange?: LastChangeInfo | null) {
  return {
    error: 'stale_draft',
    message: 'This site changed since you opened it — refresh to load the latest, then reapply your change so nothing is overwritten.',
    current_hash: currentHash,
    ...(lastChange ? { last_change: lastChange } : {}),
  };
}

/** Guard a draft-mutating request. Returns a 409 Response when the caller's
 *  `If-Match` no longer matches the current draft, otherwise null (proceed).
 *  Serializes the draft ONCE, and only when the caller opted in (sent If-Match).
 *  The 409 also carries the current hash as an `ETag`. */
export async function guardStaleDraft(req: Request, site: SiteRow, cors: Record<string, string>): Promise<Response | null> {
  const ifMatch = readIfMatch(req);
  if (ifMatch === null || ifMatch === '' || ifMatch === '*') return null; // opt-in / wildcard → unchanged behavior
  const current = await draftVersionBefore(req, site);
  if (preconditionOutcome(ifMatch, current) === 'stale' && await onlyScheduledPostsSince(req, site, ifMatch)) { SAME_BUT_SCHEDULED.add(req); return null; }
  if (preconditionOutcome(ifMatch, current) === 'stale') {
    // Wave-1 G7 "someone else is editing": surface WHO last moved the draft — the
    // newest provenance event, read only on this (rare) conflict path. Best-effort:
    // the 409 is complete without it.
    let last: LastChangeInfo | null = null;
    try {
      // item 239: a launch's step or the preview's link is in the log too, but moves no draft
      const r = await svc(`presence_change_events?site_id=eq.${site.id}&${draftChangesOnly()}&select=summary,actor_kind,created_at&order=created_at.desc&limit=1`);
      const row = Array.isArray(r.json) ? r.json[0] : null;
      if (row) last = { summary: String(row.summary || ''), actor_kind: String(row.actor_kind || ''), at: String(row.created_at || '') };
    } catch { /* best-effort */ }
    return json(staleConflictBody(current, last), 409, { ...cors, ...(current ? { ETag: `"${current}"` } : {}) });
  }
  return null;
}

// ── Builder item 588: the scheduler's own work is nobody's change ─────────────
// A blog post set for 11:05 goes out on the next 15-minute tick: the scheduler marks it published
// (ops/scheduled_posts.ts), which puts it in the draft and so moves the draft's version. The editor
// open beside it still named the version from before, so its next save was refused as "changed by
// an automatic update", though nothing it holds had changed; it saved after Load the latest. Now a
// save whose version is the draft as it is, but for the posts the scheduler sent out lately, goes
// ahead; a change by anyone else still refuses it, since the versions then differ in more than
// those posts. A post's own save never takes this way: it may hold the post as it was before.
const SCHEDULED_POST_SAID = 'A scheduled blog post went out';   // ops/scheduled_posts.ts's change line
const SCHEDULED_LOOKBACK_MS = 36 * 3600_000, SCHEDULED_MAX = 5;
const SAME_BUT_SCHEDULED = new WeakSet<Request>();
async function onlyScheduledPostsSince(req: Request, site: SiteRow, named: string): Promise<boolean> {
  try {
    if (/\/posts(?:[/?]|$)/.test(new URL(req.url).pathname)) return false;
    const since = new Date(Date.now() - SCHEDULED_LOOKBACK_MS).toISOString();
    const r = await svc(`presence_change_events?site_id=eq.${site.id}&actor_kind=eq.system&entity_type=eq.post&summary=eq.${encodeURIComponent(SCHEDULED_POST_SAID)}&created_at=gte.${encodeURIComponent(since)}&select=entity_id,created_at&order=created_at.desc&limit=${SCHEDULED_MAX * 2}`);
    const ids = [...new Set((Array.isArray(r.json) ? r.json : []).map((x: { entity_id?: unknown }) => String(x.entity_id || '')).filter(Boolean))].slice(0, SCHEDULED_MAX);
    if (!ids.length) return false;
    const found = await foundBy(req, site, readDraft).read;
    if (!found) return false;
    // the editor may have loaded between two of them, and posts sent in one tick share a moment:
    // each set of them is tried (five at most, so 31 at most), on this rare path only
    for (let m = 1; m < (1 << ids.length); m++) if (await hashWithoutPosts(found, new Set(ids.filter((_, j) => m & (1 << j)))) === named) return true;
  } catch { /* the usual refusal stands */ }
  return false;
}

// ── The version a write leaves (Nov 2026) ────────────────────────────────────
// A page names the version it has loaded on each write. Once its own write lands the
// draft has moved on, and the page used to learn where to from a /changes read a second
// later. That read also carried anyone else's change from that second, which the page had
// never loaded, so its next write wasn't checked against it: a /settings write carries
// whole columns, and put the other person's change back. Now the answer to each write
// that moves the draft names the version that write left, decided here, where the draft
// was looked at before the write:
//   · the draft was where the caller said → the version after this write;
//   · it had moved on without the caller (only on a route the guard doesn't refuse) → the
//     caller's own version back, so its next checked write is refused instead of let
//     through over a change it never loaded.
// Nothing for a write that named no version, failed, or doesn't move the draft. The draft
// can still move between the write and the hash after it, as it can between the guard's
// check and the write; both are this function's own few milliseconds.
//
// The draft is read in full once per request, before the write. The read after it takes
// the tables this isolate wrote in between (lib/db.ts) and reads only those again: a
// section save reads the settings row, not the whole draft. Another instance's write to
// a part this one didn't touch, in those milliseconds, isn't read: the version named is
// what this write left on what the caller had, so the caller's next checked write is
// refused rather than let through over a change they never loaded.

/** The routes whose writes move the draft version. The same list as the page's
 *  DRAFT_WRITE (presence.html), which sends these one at a time; optimistic_lock_test
 *  keeps the two in step. */
export const DRAFT_WRITE = /^\/(?:settings|identity|location|offerings|testimonials|faqs|posts|pages\/(?:duplicate|from-saved)|media|stock\/import|redirects|site\/template|content-library|dev\/customization|dev\/brand-kit|restore-to-draft)(?:[/?]|$)|^\/reviews\/[^/]+\/|^\/publishes\/checkpoints\/[^/]+\/restore$|^\/writer\/drafts\/[^/]+\/accept$|^\/pages\/deleted\/[^/]+\/restore$/;

/** Does this request write the draft? Pure. */
export function movesDraft(method: string, route: string): boolean {
  return method.toUpperCase() !== 'GET' && DRAFT_WRITE.test(route);
}

/** The answer header naming the version a write left. */
export const DRAFT_VERSION_HEADER = 'X-Draft-Version';

/** How a request reads the draft: all of it, or, given an earlier read and the tables
 *  written since, only what moved (lib/draft_hash.ts readDraft). */
export type DraftReader = (site: SiteRow, prev?: DraftRead | null, written?: Iterable<string>) => Promise<DraftRead | null>;

// One read of the draft as the request found it, shared by the guard, the answer and a
// restore's safety copy, with the write counts it was taken at.
const BEFORE = new WeakMap<Request, { site: SiteRow; mark: WriteMark; read: Promise<DraftRead | null> }>();

function foundBy(req: Request, site: SiteRow, read: DraftReader) {
  let b = BEFORE.get(req);
  if (!b) { b = { site, mark: writeMark(), read: read(site) }; BEFORE.set(req, b); }
  return b;
}

/** The draft's version before this request wrote, read once per request. */
export function draftVersionBefore(req: Request, site: SiteRow, read: DraftReader = readDraft): Promise<string | null> {
  return foundBy(req, site, read).read.then((d) => d?.hash ?? null);
}

/** Forget how this request found the draft, after slow work of its own (a video's picture copied in: lib/video_picture.ts):
 *  the next look is a fresh one, so a save that landed meanwhile still refuses this one. */
export function lookAgain(req: Request): void { BEFORE.delete(req); SAME_BUT_SCHEDULED.delete(req); }

/** The draft as this request found it, while nothing has written it since: a restore's
 *  safety copy and a proposal's starting point need no read of their own. Null when the
 *  request didn't read it, or it has moved. */
export async function draftAsFound(req: Request): Promise<DraftRead | null> {
  const b = BEFORE.get(req);
  if (!b) return null;
  try {
    const found = await b.read;
    const { draftTablesMoved } = await import('./draft_hash.ts');
    return found && draftTablesMoved(writtenSince(b.mark))?.size === 0 ? found : null;
  } catch { return null; }
}

/** Before a write that moves the draft and names a version: look at the draft first.
 *  A route the guard covers reuses this read; on any other, an error here only means
 *  the answer won't name a version. */
export async function noteDraftBefore(req: Request, route: string, site: SiteRow, read?: DraftReader): Promise<void> {
  if (!movesDraft(req.method, route)) return;
  const named = readIfMatch(req);
  if (named === null || named === '' || named === '*') return;
  try { await draftVersionBefore(req, site, read); } catch { /* the write goes ahead, unnamed */ }
}

/** Name the version a successful write left (see above). Returns the response as it
 *  was when there is nothing to name. */
export async function withDraftVersion(req: Request, resp: Response, read: DraftReader = readDraft): Promise<Response> {
  const b = BEFORE.get(req);
  if (!b || !resp.ok) return resp;
  const named = readIfMatch(req);
  if (named === null || named === '' || named === '*') return resp;
  let version: string | null = null;
  try {
    const found = await b.read;
    if (!found) return resp;
    // builder item 588: a version that differed only by the scheduler's posts counts as current
    version = found.hash === named || SAME_BUT_SCHEDULED.has(req) ? (await read(b.site, found, writtenSince(b.mark)))?.hash ?? null : named;
  } catch { return resp; }
  if (!version) return resp;
  const headers = new Headers(resp.headers);
  headers.set(DRAFT_VERSION_HEADER, version);
  headers.set('Access-Control-Expose-Headers', DRAFT_VERSION_HEADER);   // a cross-origin page can't read it otherwise
  return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers });
}
