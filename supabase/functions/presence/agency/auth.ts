// ── Agency membership + capabilities (M13) ──────────────────────────────────
// EXTENDS the existing security model, never replaces it: staff stays the
// operator superset; clients keep owning their sites; an agency member is a
// third, explicitly-scoped principal that exists ONLY inside /agency routes.
// Fail-closed exactly like verifyStaff: no row, bad token, revoked, paused
// agency — all deny.
import { svc, ReadFailed } from '../lib/db.ts';

const SB_URL = Deno.env.get('SUPABASE_URL') || '';
const SB_SERVICE = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

export type AgencyRole = 'owner' | 'admin' | 'account_manager' | 'content_strategist' | 'designer' | 'developer' | 'support' | 'readonly';

export interface AgencyMember {
  agency_id: string;
  member_id: string;
  email: string;
  role: AgencyRole;
  agency_name: string;
  seat_limit: number;
  client_limit: number;
  plan: string;
  branding: Record<string, unknown>;
  /** Builder 783b: the studio's own website and back office, on record (presence_agencies.home_site_id,
   *  migration 0610). Null while the studio has none on record, or before APPLY-0610: lib/studio_home.ts
   *  then stands in with its guess. */
  home_site_id: string | null;
}

/** Review of PR 711 (S3): the database's answer names this column as one it doesn't have. Pure. */
export function namesColumn(r: { ok?: boolean; json?: unknown } | null | undefined, column: string): boolean {
  if (!r || r.ok || !column) return false;
  const j = (r.json && typeof r.json === 'object' ? r.json : {}) as { message?: unknown; details?: unknown; hint?: unknown };
  return `${String(j.message ?? '')} ${String(j.details ?? '')} ${String(j.hint ?? '')}`.toLowerCase().includes(column.toLowerCase());
}

/** Builder 783b: PostgREST's answer when a read names a column the database doesn't have yet (the code went
 *  out before its APPLY pack): 42703 or PGRST204, or a 400 whose words name the column. Pure. */
export function lacksColumn(r: { ok?: boolean; status?: number; json?: unknown } | null | undefined, column: string): boolean {
  if (!r || r.ok) return false;
  const j = (r.json && typeof r.json === 'object' ? r.json : {}) as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const code = String(j.code ?? '');
  if (code === '42703' || code === 'PGRST204') return true;
  const words = `${String(j.message ?? '')} ${String(j.details ?? '')} ${String(j.hint ?? '')}`.toLowerCase();
  return r.status === 400 && words.includes(column.toLowerCase()) && /(column|schema cache|does not exist|could not find)/.test(words);
}

/* ── the capability table (PURE) — permissions as data, one place ── */
export type Capability =
  | 'read'            // portfolio, queues, usage, branding
  | 'notes'           // internal notes on clients
  | 'bulk_observe'    // dispatch observation/proposal engines (never changes content)
  | 'bulk_publish'    // dispatch the existing publish pipeline per site
  | 'manage_clients'  // onboard, tag, assign, archive/restore
  | 'manage_members'  // invite, change roles, revoke
  | 'manage_branding'
  // ── L5.7: orchestration of the existing platform (never new engines) ──
  | 'manage_enterprise'   // create/manage organizations, regions, rollouts (via enterprise/*)
  | 'manage_marketplace'  // install/enable/disable/update packs (via industry/marketplace_*)
  | 'manage_connected'    // review/prepare connected write plans (via connected/*)
  | 'approve_plans';      // approve any Approved Plan (the spine) — the sign-off role

const CAPS: Record<AgencyRole, Capability[]> = {
  owner: ['read', 'notes', 'bulk_observe', 'bulk_publish', 'manage_clients', 'manage_members', 'manage_branding', 'manage_enterprise', 'manage_marketplace', 'manage_connected', 'approve_plans'],
  admin: ['read', 'notes', 'bulk_observe', 'bulk_publish', 'manage_clients', 'manage_members', 'manage_branding', 'manage_enterprise', 'manage_marketplace', 'manage_connected', 'approve_plans'],
  account_manager: ['read', 'notes', 'bulk_observe', 'bulk_publish', 'manage_clients', 'manage_enterprise', 'manage_marketplace', 'manage_connected', 'approve_plans'],
  content_strategist: ['read', 'notes', 'bulk_observe', 'manage_connected'],   // can prepare (not approve) connected write plans
  designer: ['read', 'notes', 'bulk_observe'],
  developer: ['read', 'notes', 'bulk_observe', 'manage_marketplace'],          // can prepare pack ops (approval still required)
  support: ['read', 'notes'],
  readonly: ['read'],
};

export const can = (role: AgencyRole, cap: Capability): boolean => (CAPS[role] || []).includes(cap);

/** Builder 783c (reports/people-access-plan-2026-12-13.md, 2.4): how much of the studio's home a studio role
 *  reaches. 'full': the whole book, money and deals included (Owner, Admin, Account manager). 'website': the
 *  studio's own website only (Content strategist, Designer, Developer). 'none': nothing of it for now
 *  (Support, Read only; decision 1). An unknown role reaches nothing. Pure. */
export type HomeReach = 'full' | 'website' | 'none';
export function homeReach(role: AgencyRole | string | null | undefined): HomeReach {
  if (role === 'owner' || role === 'admin' || role === 'account_manager') return 'full';
  if (role === 'content_strategist' || role === 'designer' || role === 'developer') return 'website';
  return 'none';
}

// ── Builder item 220: each studio role in one sentence ──────────────────────
// Builder 783f: Admin and Account manager also work in the studio's own website and back office (its home, 783d).
// What a person on the studio's own team sees, from the table above and lib/scope.ts
// (only bulk_publish opens a client). `sees` is for the studio's Team card (settings.html
// keeps a copy, held equal by tests/presence/designer_role_test.mjs); `you` is for the
// invite email. A studio Designer opens a client's site only through a Designer seat on
// that site (lib/scope.ts falls back to the person's own seats).
export const STUDIO_ROLE_WORDS: Record<AgencyRole, { name: string; sees: string; you: string }> = {
  owner: { name: 'Owner', sees: 'Sees everything: every client, the team, the brand and your plan.', you: 'You see everything: every client, the team, the brand and the plan.' },
  admin: { name: 'Admin', sees: 'Opens every client and the studio’s own website and back office, and runs the team and the brand; only the owner sees your plan.', you: 'You open every client and the studio’s own website and back office, and run the team and the brand; the plan stays with the owner.' },
  account_manager: { name: 'Account manager', sees: 'Opens every client to work on their site, records and messages, and works in the studio’s own pipeline, customers, invoices and inbox; can’t delete there, or change the team or the brand.', you: 'You open every client to work on their site, records and messages, and work in the studio’s own pipeline, customers, invoices and inbox; deleting there, the team and the brand stay with the owners.' },
  content_strategist: { name: 'Content strategist', sees: 'Sees your client list, notes and what’s waiting, and prepares changes for approval; can’t open a client.', you: 'You see the client list, notes and what’s waiting, and prepare changes for approval.' },
  designer: { name: 'Designer', sees: 'Sees your client list and notes, and works only on the sites you add them to as Designer.', you: 'You see the client list and notes, and work on the sites the studio adds you to as Designer.' },
  developer: { name: 'Developer', sees: 'Sees your client list and notes, and prepares add-ons for approval; can’t open a client.', you: 'You see the client list and notes, and prepare add-ons for approval.' },
  support: { name: 'Support', sees: 'Sees your client list and leaves notes; can’t open a client or change anything.', you: 'You see the client list and leave notes.' },
  readonly: { name: 'Read only', sees: 'Sees your client list and nothing else.', you: 'You see the client list.' },
};

// ── Builder item 500: the studio member, read in one trip and remembered for a minute ──
// The Nov 29 review (file 15, finding 7): every /agency call read the member, then the studio,
// two trips in a row, never remembered, so Home's seven calls spent 14 trips before any work.
// Now one read brings both (the studio embedded through the member row's link to it), and the
// answer is kept per worker for WHO_ASKS_TTL_MS, keyed by the token, with the rules the client
// seats keep (lib/who_asks.ts): only a member found is kept (a refusal is looked up again every
// time), calls that arrive while it is being looked up share the one lookup, and any write in
// this worker to the member or studio tables forgets every kept answer at once (lib/db.ts calls
// authChanged). A change made by another worker (a revoked member, a paused studio) bites within
// the minute, as it does for client seats.
const memberMemo = new Map<string, { at: number; epoch: number; p: Promise<AgencyMember | null> }>();
const MEMBER_MEMO_MAX = 500;
/** Forget every remembered member (tests). */
export function forgetAgencyMembers(): void { memberMemo.clear(); }

/** Builder 784a: which studio a request asks for, from its x-dds-studio header. Absent: the default studio;
 *  'none': no studio at all (the client portal sends it, so someone who is both a client and a teammate always
 *  sees their own portal there); a studio's id: that studio, and only if the caller is an active member of it.
 *  Anything else is 'bad', and refused. Pure. */
export type StudioWant = '' | 'none' | 'bad' | string;
export function studioWant(header: string | null | undefined): StudioWant {
  const v = String(header ?? '').trim();
  if (!v) return '';
  if (v === 'none') return 'none';
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v.toLowerCase() : 'bad';
}

/** Builder 784a: the studio member for THIS request: the studio its tab chose (x-dds-studio, checked once in
 *  index.ts and kept on the principal as studioWant), else the default (their own studio, then the last one
 *  used, then the oldest). Every caller asks this way, never by the token alone, so a tab working in one
 *  studio never acts in another (tests/presence/switch_studio_784a_test.mjs holds the callers to it). */
export function studioMember(principal: { jwt?: string | null; studioWant?: string | null } | null | undefined, opts: { stopOnFail?: boolean } = {}): Promise<AgencyMember | null> {
  const jwt = principal?.jwt || '';
  const want = String(principal?.studioWant || '');
  if (!jwt || want === 'none' || want === 'bad') return Promise.resolve(null);
  return resolveAgencyMember(jwt, want, opts);
}

/** Resolve an authenticated JWT to an active agency membership. Fail-closed. Builder 784a: `want` names the
 *  studio (an id: that studio or nothing, never another; '': the default), and the answer is kept per token
 *  and per studio asked for. Callers use studioMember(principal); only index.ts asks with the header itself.
 *  Review of PR 711 (M3, M4): a read that failed is not "not a member". With stopOnFail it throws ReadFailed
 *  (the request answers 502 read_failed), so a blip never moves a tab to another studio or to the person's own
 *  business; without it, a failure is null, as before, for the callers where null refuses. */
export async function resolveAgencyMember(jwt: string, want: string = '', opts: { stopOnFail?: boolean } = {}): Promise<AgencyMember | null> {
  if (!jwt || want === 'none' || want === 'bad') return null;
  const { authEpoch, WHO_ASKS_TTL_MS } = await import('../../_shared/auth.ts');
  const now = Date.now();
  const epoch = authEpoch();
  const key = `${jwt}|${want}`;
  // a read that never answered is no better than a refused one: only that one was a failure here (builder item 888)
  const failed = (e: unknown) => { if (opts.stopOnFail) throw e instanceof ReadFailed ? e : new ReadFailed('your studio memberships'); return null; };
  const hit = memberMemo.get(key);
  if (hit && hit.epoch === epoch && now - hit.at < WHO_ASKS_TTL_MS) return hit.p.then((x) => (x ? { ...x } : null), failed);   // each caller its own copy
  const p = lookupAgencyMember(jwt, want);
  memberMemo.set(key, { at: now, epoch, p });
  let m: AgencyMember | null;
  try { m = await p; } catch (e) { if (memberMemo.get(key)?.p === p) memberMemo.delete(key); return failed(e); }
  if (!m) { if (memberMemo.get(key)?.p === p) memberMemo.delete(key); return null; }
  if (memberMemo.size > MEMBER_MEMO_MAX) {
    for (const [k, v] of memberMemo) { if (now - v.at >= WHO_ASKS_TTL_MS) memberMemo.delete(k); }
    if (memberMemo.size > MEMBER_MEMO_MAX) memberMemo.delete(memberMemo.keys().next().value as string);
  }
  return { ...m };
}

/** Round nine (Dec 13): which studio a sign-in opens. `presence_agency_members` is unique on (agency_id,
 *  email), so a person who runs their own studio and is on a second studio's team has two active
 *  memberships, and one read with limit=1 and no order opened either studio, at random, on each sign-in.
 *  Now it is certain: the studio where they are the owner first, then the oldest membership. A studio
 *  that is paused is passed over (its rows come with `agency` null or not active). One sign-in opens one
 *  studio; a real "switch studio" is a separate decision. Pure. */
export function membershipOrder<T extends { id?: unknown; role?: unknown; created_at?: unknown; last_seen_at?: unknown; agency?: { status?: unknown } | null }>(rows: T[]): T[] {
  const open = (rows || []).filter((r) => r && (r.agency === undefined || (r.agency && r.agency.status === 'active')));
  const at = (r: T) => { const t = Date.parse(String(r.created_at || '')); return Number.isFinite(t) ? t : Infinity; };
  // builder 784a: after their own, the studio they used last (presence_agency_members.last_seen_at, 0611)
  const seen = (r: T) => { const t = Date.parse(String(r.last_seen_at || '')); return Number.isFinite(t) ? t : -Infinity; };
  return open.sort((a, b) => (a.role === 'owner' ? 0 : 1) - (b.role === 'owner' ? 0 : 1) || seen(b) - seen(a) || at(a) - at(b) || String(a.id || '').localeCompare(String(b.id || '')));
}
export function pickMembership<T extends { id?: unknown; role?: unknown; created_at?: unknown; last_seen_at?: unknown; agency?: { status?: unknown } | null }>(rows: T[]): T | null {
  return membershipOrder(rows)[0] || null;
}

/** Builder 784a: a membership is stamped as used at most once an hour (last_seen_at, 0611), so "the last one
 *  used" can lead the default. The column is in lib/db.ts NOT_WHO_COLUMNS: the stamp forgets no sign-in. */
export const LAST_SEEN_EVERY_MS = 60 * 60_000;

/** Every active membership of this sign-in, ordered as the default picks (own studio first, then the last
 *  used, then the oldest), each with its studio; a paused studio's rows come with `agency` not active.
 *  Null when the read failed. */
// deno-lint-ignore no-explicit-any
export async function membershipsOf(jwt: string): Promise<{ user: { id: string }; rows: any[] } | null> {
  // shared memoized resolver — the auth boundary already validated this JWT
  const { authUser, provenEmail, orValue } = await import('../../_shared/auth.ts');
  const user: { id?: string; email?: string; email_confirmed_at?: string } | null = await authUser(jwt);
  if (!user?.id) return null;
  // builder item 389: an invited member is found by their email only once they've proved it
  // (the invite's link does); after that first sight their user id finds them
  const email = provenEmail(user);
  // Item 87: user_id is read too. Without it the "first sight" write below ran on every
  // request, an extra database write each time a studio worked inside a client.
  const by = email ? `or=(user_id.eq.${encodeURIComponent(user.id)},email.eq.${orValue(email)})` : `user_id=eq.${encodeURIComponent(user.id)}`;
  // builder item 500: the studio comes in the same trip, through the member row's link to it
  // Round nine (Dec 13): every active membership, so the one chosen is certain (pickMembership)
  // Builder 783b: and the studio's home on record; 784a: and when each was last used. Before APPLY-0610 or
  // 0611 the same read without the column the database doesn't have yet.
  // Review of PR 711 (S3): each optional column the database doesn't have yet is dropped as it is named, in any order
  const opt = ['last_seen_at', 'home_site_id'];
  const read = () => svc(`presence_agency_members?status=eq.active&${by}&select=id,agency_id,email,role,user_id,created_at${opt.includes('last_seen_at') ? ',last_seen_at' : ''},agency:presence_agencies(id,name,seat_limit,client_limit,plan,branding,status${opt.includes('home_site_id') ? ',home_site_id' : ''})&order=created_at.asc,id.asc&limit=20`);
  let m = await read();
  for (let i = 0; i < 2 && !m.ok; i++) {
    const gone = opt.find((c) => namesColumn(m, c)) ?? (lacksColumn(m, '') && opt.length ? opt[opt.length - 1] : undefined);
    if (!gone) break;
    opt.splice(opt.indexOf(gone), 1);
    m = await read();
  }
  const home = opt.includes('home_site_id');
  // review of PR 711 (M3): a read that failed is never "no studio"
  if (!m.ok || !Array.isArray(m.json)) throw new ReadFailed('your studio memberships');
  const rows = membershipOrder(m.json as any[]);
  for (const cand of rows) {
    // a server that didn't embed the studio (no link to follow) is asked for it on its own, as before
    if (cand.agency !== undefined) continue;
    const one = (h: boolean) => svc(`presence_agencies?id=eq.${cand.agency_id}&status=eq.active&select=id,name,seat_limit,client_limit,plan,branding${h ? ',home_site_id' : ''}&limit=1`);
    let q = await one(home);
    if (lacksColumn(q, 'home_site_id')) q = await one(false);
    if (!q.ok || !Array.isArray(q.json)) throw new ReadFailed('your studio');
    const a = q.json[0];
    cand.agency = a ? { status: 'active', ...a } : null;
  }
  return { user: { id: String(user.id) }, rows };
}

async function lookupAgencyMember(jwt: string, want = ''): Promise<AgencyMember | null> {
  const got = await membershipsOf(jwt);
  if (!got) return null;
  // in that order, the first whose studio is active (a paused agency ⇒ its members denied there);
  // builder 784a: or the one studio asked for, and only it
  const row = got.rows.find((r) => r.agency && r.agency.status === 'active' && (!want || String(r.agency_id) === want)) || null;
  const ag = row?.agency || null;
  if (!row || !ag) return null;
  // learn the user_id on first sight (email-invited members)
  if (!row.user_id) await svc(`presence_agency_members?id=eq.${row.id}`, { method: 'PATCH', body: JSON.stringify({ user_id: got.user.id }) });
  // builder 784a: this membership was used; stamped at most hourly, after the answer
  if ('last_seen_at' in row && !(Date.now() - Date.parse(String(row.last_seen_at || '')) < LAST_SEEN_EVERY_MS)) {
    const { afterResponseOrNow } = await import('../lib/after_response.ts');
    afterResponseOrNow(svc(`presence_agency_members?id=eq.${row.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ last_seen_at: new Date().toISOString() }) }).catch(() => null)).catch(() => {});
  }
  return {
    agency_id: row.agency_id, member_id: row.id, email: row.email, role: row.role as AgencyRole,
    agency_name: ag.name, seat_limit: ag.seat_limit, client_limit: ag.client_limit, plan: ag.plan,
    branding: ag.branding || {},
    home_site_id: typeof ag.home_site_id === 'string' && /^[0-9a-f-]{36}$/i.test(ag.home_site_id) ? ag.home_site_id : null,
  };
}

/** Builder item 209 (review file 06, finding 83): is this ONE site an active client of the agency?
 *  One row by its key, for a request inside a client, instead of every client's id each time. */
export async function isActiveClient(agencyId: string, siteId: string): Promise<boolean> {
  const r = await svc(`presence_agency_clients?site_id=eq.${siteId}&agency_id=eq.${agencyId}&status=eq.active&select=site_id&limit=1`);
  return r.ok && Array.isArray(r.json) && r.json.length > 0;
}

/** The agency's active site ids — the scope every /agency operation is fenced to. */
/** Builder item 629: the sites marked as the studio's own (0650), which client lists leave out. A read that fails is none. */
export async function studioOwnSiteIds(agencyId: string): Promise<Set<string>> {
  const r = await svc(`presence_agency_clients?agency_id=eq.${agencyId}&studio_own=is.true&select=site_id&limit=1000`).catch(() => null);
  return new Set(r && r.ok && Array.isArray(r.json) ? r.json.map((x: { site_id: string }) => String(x.site_id)) : []);
}
export async function agencySiteIds(agencyId: string, includeArchived = false): Promise<string[]> {
  const st = includeArchived ? '' : '&status=eq.active';
  const r = await svc(`presence_agency_clients?agency_id=eq.${agencyId}${st}&select=site_id&limit=1000`);
  if (!r.ok) throw new ReadFailed('your clients', r.status);   // sales item 473: a refused answer fell over here, as an error of ours
  return (r.json ?? []).map((x: { site_id: string }) => x.site_id);
}
