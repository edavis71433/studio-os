// ── The studio's own site, and who changes its people (builder 783a, Dec 14 2026) ───────────────
// The studio's own website and back office (Pipeline, Customers, Invoices, Inbox) live on one site: the
// studio's home (reports/people-access-plan-2026-12-13.md, 2.1).
//
// Builder 783b (Dec 19): the home is on record, presence_agencies.home_site_id (migration 0610), set when a
// studio is made and filled in for the studios there are. Every answer here reads it first. While a studio
// has no home on record (the code went out before APPLY-0610, or its first owner owns several sites), the
// 783a guess stands in: the one site its first active Owner's sign-in owns, found from the studio's Owner
// row, never from whoever is asking (review of PR 705, M3). The guess is made safe (review of PR 709): a
// read that fills its limit is a failed read, and the business's address is matched in any case.
//
// 783a, the stopgap: the owner gives someone a Co-owner or Staff seat there from Sharing & access.
// A seat there sees every client's records, so only an active Owner of that studio adds, changes or
// removes one (decision 8 of the plan). A Co-owner seat elsewhere keeps its usual power.
import { svc, asUser } from './db.ts';
import { seatFilter } from './workspace.ts';
import { UUID_LOWER_RE as UUID_RE } from './uuid.ts';
import { lacksColumn, membershipsOf, studioMember, STUDIO_ROLE_WORDS } from '../agency/auth.ts';
import type { AgencyMember, AgencyRole } from '../agency/auth.ts';
import { json } from '../../_shared/http.ts';
import { homeSeatRole } from './site_roles.ts';

const SEAT_ROLE_WORDS: Record<string, string> = { business_owner: 'Co-owner', business_staff: 'Staff', developer: 'Developer', client_reviewer: 'Reviewer', designer: 'Designer' };   // routes/workspace.ts SEAT_ROLE_WORDS

// deno-lint-ignore no-explicit-any
const rowsOk = (r: { ok?: boolean; json?: unknown } | null): any[] | null => (r && r.ok && Array.isArray(r.json) ? r.json as any[] : null);

/** Builder 783b (review of PR 709, 2): a read asked for at most GUESS_LIMIT rows that brings back that many
 *  may have left the one that matters behind, so it counts as a failed read. */
const GUESS_LIMIT = 50;
const allRows = (r: { ok?: boolean; json?: unknown } | null): any[] | null => { const x = rowsOk(r); return x && x.length < GUESS_LIMIT ? x : null; };
/** An address for an `ilike` filter that matches it exactly, in any case: LIKE's own marks taken literally. */
const anyCase = (email: string) => encodeURIComponent(email.replace(/([\\%_])/g, '\\$1'));

/** The sites the studio's first active Owner owns, as their sign-in sees them (lib my_client_ids: their
 *  contact, or their email on the business, in any case). `signedIn` is false while that owner has no
 *  sign-in yet. { ok: false } when a read failed or filled its limit, never "none". */
export async function firstOwnerSites(agencyId: string): Promise<{ ok: true; ids: string[]; signedIn: boolean } | { ok: false }> {
  const owners = rowsOk(await svc(`presence_agency_members?agency_id=eq.${agencyId}&role=eq.owner&status=eq.active&select=user_id,email&order=created_at.asc,id.asc&limit=1`).catch(() => null));
  if (!owners) return { ok: false };
  const o = owners[0];
  if (!o) return { ok: true, ids: [], signedIn: false };
  const uid = UUID_RE.test(String(o.user_id || '')) ? String(o.user_id) : '';
  const contacts = uid ? allRows(await svc(`contacts?auth_user_id=eq.${uid}&select=id&limit=${GUESS_LIMIT}`).catch(() => null)) : [];
  if (!contacts) return { ok: false };
  const cIds = contacts.map((c) => String(c.id)).filter((x) => UUID_RE.test(x));
  const byContact = cIds.length ? allRows(await svc(`clients?contact_id=in.(${cIds.join(',')})&select=id&limit=${GUESS_LIMIT}`).catch(() => null)) : [];
  const email = String(o.email || '').trim().toLowerCase();
  const byEmail = email ? allRows(await svc(`clients?email=ilike.${anyCase(email)}&select=id&limit=${GUESS_LIMIT}`).catch(() => null)) : [];
  if (!byContact || !byEmail) return { ok: false };
  const clientIds = [...new Set([...byContact, ...byEmail].map((c) => String(c.id)).filter((x) => UUID_RE.test(x)))];
  if (!clientIds.length) return { ok: true, ids: [], signedIn: !!uid };
  const sites = allRows(await svc(`presence_sites?client_id=in.(${clientIds.join(',')})&select=id&limit=${GUESS_LIMIT}`).catch(() => null));
  if (!sites) return { ok: false };
  return { ok: true, ids: sites.map((s) => String(s.id)), signedIn: !!uid };
}

/** Builder 783b: a studio's home on record. `missing` when the database has no such column yet (the code
 *  went out before APPLY-0610): the guess stands in. { ok: false } when the read failed. */
export async function homeOnRecord(agencyId: string): Promise<{ ok: true; siteId: string | null; missing: boolean } | { ok: false }> {
  if (!UUID_RE.test(String(agencyId || ''))) return { ok: true, siteId: null, missing: false };
  const r = await svc(`presence_agencies?id=eq.${agencyId}&select=home_site_id&limit=1`).catch(() => null);
  if (lacksColumn(r, 'home_site_id')) return { ok: true, siteId: null, missing: true };
  const rows = rowsOk(r);
  if (!rows) return { ok: false };
  const id = String(rows[0]?.home_site_id || '');
  return { ok: true, siteId: UUID_RE.test(id) ? id : null, missing: false };
}

/** Builder 783b: the studio whose home this site is, on record (one at most: 0610 holds it unique).
 *  `missing` as above. { ok: false } when the read failed. */
export async function studioOfHome(siteId: string): Promise<{ ok: true; studio: { id: string; name: string } | null; missing: boolean } | { ok: false }> {
  if (!UUID_RE.test(String(siteId || ''))) return { ok: true, studio: null, missing: false };
  const r = await svc(`presence_agencies?home_site_id=eq.${siteId}&select=id,name&limit=2`).catch(() => null);
  if (lacksColumn(r, 'home_site_id')) return { ok: true, studio: null, missing: true };
  const rows = rowsOk(r);
  if (!rows) return { ok: false };
  if (rows.length > 1) return { ok: false };   // never two: the database refuses it, so this is a read gone wrong
  const a = rows[0];
  return { ok: true, studio: a && UUID_RE.test(String(a.id || '')) ? { id: String(a.id), name: String(a.name || '').trim() || 'Your studio' } : null, missing: false };
}

/** Review of PR 705, M3 (moved here from agency/routes.ts for 783a): the studio's own site. Builder 783b:
 *  its home on record, for sure. Without one, the guess: the one site whose business is the oldest active
 *  owner's own, found from its Owner row, never from whoever is acting. `certain: false` when it can't be
 *  told for sure (no sign-in yet, no site, or several): then no seat on it is touched. { ok: false } when
 *  a read failed. */
export async function studioOwnSite(agencyId: string): Promise<{ ok: true; site: { id: string } | null; certain: boolean } | { ok: false }> {
  const rec = await homeOnRecord(agencyId);
  if (!rec.ok) return { ok: false };
  if (rec.siteId) return { ok: true, site: { id: rec.siteId }, certain: true };
  const s = await firstOwnerSites(agencyId);
  if (!s.ok) return { ok: false };
  return s.signedIn && s.ids.length === 1 ? { ok: true, site: { id: s.ids[0] }, certain: true } : { ok: true, site: null, certain: false };
}

export type StudioHome = { id: string; name: string; certain: boolean };
/** Builder 783a: is this site a studio's own site? Builder 783b: a home on record answers at once, for
 *  sure. Otherwise, for a studio with no home on record, the 783a guess, read from the site's side: its
 *  business's email or linked sign-in, an active Owner row with it, and that studio's first owner's sites
 *  (firstOwnerSites, the rule studioOwnSite reads). `certain` when it is the one site studioOwnSite names;
 *  a site of that first owner's when they own several is a "maybe", and is guarded the same. A studio
 *  whose home is on record elsewhere never claims this site by the guess, so a second Owner's own business
 *  is never the studio's. { ok: false } when a read failed. */
export async function studioHomeOf(site: { id: string; client_id?: string | null }): Promise<{ ok: true; studio: StudioHome | null } | { ok: false }> {
  const rec = await studioOfHome(site.id);
  if (!rec.ok) return { ok: false };
  if (rec.studio) return { ok: true, studio: { ...rec.studio, certain: true } };
  const cid = String(site.client_id || '');
  if (!UUID_RE.test(cid)) return { ok: true, studio: null };
  const c = rowsOk(await svc(`clients?id=eq.${cid}&select=email,contact_id&limit=1`).catch(() => null));
  if (!c) return { ok: false };
  if (!c[0]) return { ok: true, studio: null };
  const kid = String(c[0].contact_id || '');
  const k = UUID_RE.test(kid) ? rowsOk(await svc(`contacts?id=eq.${kid}&select=auth_user_id&limit=1`).catch(() => null)) : [];
  if (!k) return { ok: false };
  const uid = UUID_RE.test(String(k[0]?.auth_user_id || '')) ? String(k[0].auth_user_id) : '';
  // Owner rows keep their email lower-case (every writer lowers it), as studioOwnSite reads them
  const by = seatFilter({ userId: uid || null, email: String(c[0].email || '').trim().toLowerCase() || null });
  if (!by) return { ok: true, studio: null };
  const owners = allRows(await svc(`presence_agency_members?role=eq.owner&status=eq.active&${by}&select=agency_id&limit=${GUESS_LIMIT}`).catch(() => null));
  if (!owners) return { ok: false };
  for (const agencyId of [...new Set(owners.map((o) => String(o.agency_id)))].filter((x) => UUID_RE.test(x))) {
    // 783b: a studio with its home on record is answered by the record alone (above)
    if (!rec.missing) {
      const own = await homeOnRecord(agencyId);
      if (!own.ok) return { ok: false };
      if (own.siteId) continue;
    }
    const s = await firstOwnerSites(agencyId);
    if (!s.ok) return { ok: false };
    if (!s.ids.includes(site.id)) continue;
    const a = rowsOk(await svc(`presence_agencies?id=eq.${agencyId}&select=name&limit=1`).catch(() => null));
    if (!a) return { ok: false };
    return { ok: true, studio: { id: agencyId, name: String(a[0]?.name || '').trim() || 'Your studio', certain: s.signedIn && s.ids.length === 1 } };
  }
  return { ok: true, studio: null };
}

/** Builder 783a: is the person asking an active Owner of this studio? By their sign-in or their proved
 *  email, whichever studio their sign-in opens. { ok: false } when the read failed. */
export async function isStudioOwner(agencyId: string, who: { userId?: string | null; email?: string | null }): Promise<{ ok: true; yes: boolean } | { ok: false }> {
  const by = seatFilter({ userId: UUID_RE.test(String(who.userId || '')) ? String(who.userId) : null, email: String(who.email || '').trim().toLowerCase() || null });
  if (!UUID_RE.test(agencyId) || !by) return { ok: true, yes: false };
  const r = rowsOk(await svc(`presence_agency_members?agency_id=eq.${agencyId}&role=eq.owner&status=eq.active&${by}&select=id&limit=1`).catch(() => null));
  if (!r) return { ok: false };
  return { ok: true, yes: r.length > 0 };
}

/** Is the person asking on the team of the studio whose home THIS site is? Their membership there, or null: a seat
 *  on the site alone (a bookkeeper's) is not the team, and neither is a place on some other studio's team, which is
 *  all studioMember(principal) tells. The question lib/who_asks.ts asks before it gives a home seat. { ok: false }
 *  when a read failed, never "not on it". (Review of sales item 199; builder 870.) */
export async function teamSeatHere(site: { id: string; client_id?: string | null }, principal: { jwt?: string | null } | null | undefined): Promise<{ ok: true; seat: AgencyMember | null } | { ok: false }> {
  const h = await studioHomeOf(site).catch(() => ({ ok: false as const }));
  if (!h.ok) return { ok: false };
  if (!h.studio) return { ok: true, seat: null };
  try { return { ok: true, seat: await studioMember({ jwt: principal?.jwt, studioWant: h.studio.id }, { stopOnFail: true }) }; } catch { return { ok: false }; }
}

/** Builder 783b: the studio's home, as /agency/me?home=1 tells it: on record, else the guess when it is
 *  certain; null when there is none for sure. `mine`: the person's own sign-in owns it (its owner of
 *  record); `seat`: the role of an active seat they hold there, else null. */
export async function homeFor(member: AgencyMember, jwt: string, principal: { userId: string | null; email: string | null }): Promise<{ site_id: string; name: string; mine: boolean; seat: string | null } | null> {
  const own = await studioOwnSite(member.agency_id);
  if (!own.ok || !own.site || !own.certain) return null;
  const siteId = own.site.id;
  const by = seatFilter(principal);
  const [mineQ, seatQ] = await Promise.all([
    jwt ? asUser(jwt, `presence_sites?id=eq.${siteId}&select=id&limit=1`).catch(() => null) : Promise.resolve(null),
    by ? svc(`presence_site_members?site_id=eq.${siteId}&status=eq.active&${by}&select=role&limit=1`).catch(() => null) : Promise.resolve(null),
  ]);
  const mine = !!(mineQ && mineQ.ok && Array.isArray(mineQ.json) && (mineQ.json as Array<{ id?: unknown }>).some((r) => String(r?.id || '') === siteId));
  const seat = seatQ && seatQ.ok && Array.isArray(seatQ.json) ? String((seatQ.json as Array<{ role?: unknown }>)[0]?.role || '') || null : null;
  return { site_id: siteId, name: member.agency_name, mine, seat };
}

/** Builder 784a: the studios this sign-in works in, for Switch studio: each active membership in an active
 *  studio, in the default's order, with the person's role there and whether it is the one in hand. Empty
 *  unless there are two or more. Best-effort: [] when it can't be read. */
export async function studiosOf(jwt: string, current: string | null): Promise<Array<{ agency_id: string; name: string; role: AgencyRole; role_words: string; current: boolean; default: boolean }>> {
  if (!jwt) return [];
  const got = await membershipsOf(jwt).catch(() => null);
  const rows = (got?.rows || []).filter((r) => r.agency && r.agency.status === 'active');
  const seen = new Set<string>();
  const out = rows.filter((r) => { const id = String(r.agency_id); if (seen.has(id)) return false; seen.add(id); return true; })
    .map((r, i) => ({ agency_id: String(r.agency_id), name: String(r.agency?.name || '').trim() || 'A studio', role: r.role as AgencyRole, role_words: r.role === 'owner' ? 'You own it' : `You’re ${STUDIO_ROLE_WORDS[r.role as AgencyRole]?.name || 'on the team'}`, current: String(r.agency_id) === String(current || ''), default: i === 0 }));
  return out.length > 1 ? out : [];
}

/** Builder 783g: on a studio's home, its team, each with what their team role reaches here (783d: a seat on the home
 *  by role, never stored), read-only beside the people given seats here. Null when it couldn't be read. */
export async function homeTeam(agencyId: string): Promise<Array<{ email: string; name: string; role_words: string; here: string; seat: string | null }> | null> {
  const r = await svc(`presence_agency_members?agency_id=eq.${agencyId}&status=eq.active&select=email,role,display_name,created_at&order=created_at.asc&limit=200`).catch(() => null);
  const rows = r && r.ok && Array.isArray(r.json) ? r.json as Array<{ email?: string; role?: string; display_name?: string | null }> : null;
  if (!rows) return null;
  return rows.map((m) => {
    const seat = homeSeatRole(m.role);
    const role = (STUDIO_ROLE_WORDS as Record<string, { name: string }>)[String(m.role)]?.name || String(m.role || '');
    return { email: String(m.email || '').toLowerCase(), name: String(m.display_name || '').trim(), role_words: role, seat,
      here: m.role === 'owner' ? 'Everything here' : seat ? `${SEAT_ROLE_WORDS[seat]} here, from their team role` : 'Nothing here; the studio’s Home and Sites' };
  });
}

// ── Builder 783d: the studio-only frame. A teammate whose role has no seat on the studio's home (Content
//    strategist, Designer, Developer for now; Support and Read only, decision 1) and who has no business or seat
//    of their own got no context at all, so every studio page fell back to the shell's bare frame. They get the
//    studio's Home and Sites, and Help, with their role in one sentence; nothing of any site's own. ──
export async function handleStudioOnlyContext(jwt: string, member: { agency_id: string; agency_name: string; role: string }, cors: Record<string, string>) {
  const words = (STUDIO_ROLE_WORDS as Record<string, { name: string; you: string }>)[member.role] || null;
  const studios = await studiosOf(jwt, member.agency_id).catch(() => []);
  const nav = [
    { key: 'studio', label: 'Studio', items: [
      { key: 'home', label: 'Home', href: '/agency.html', desc: 'Your studio’s home: its clients and what needs you today.' },
      { key: 'sites', label: 'Sites', href: '/sites.html', desc: 'Every client’s website as a card. Open one you work on.' },
    ] },
    { key: 'help', label: 'Help', items: [{ key: 'help', label: 'Help', href: '/help.html', hidden: true }], utility: true },
  ];
  return json({ data: {
    site_role: null, capabilities: [], studio_only: true,
    studio: null, client_first_name: null, portal: null, edition: 'presence', site_live: false, site_state: null,
    edition_key: null, edition_name: '', plan_words: '', edition_features: [], edition_flags: {}, plan_key: null, upsell: null,
    is_agency: true, is_operator: false, is_managed_client: false, portal_phase: null, sees_full_workspace: false, is_client_portal: false,
    my_role: words ? { role: member.role, name: words.name, you: words.you, publish: null, can_publish: null, business: member.agency_name || null } : null,
    landing: '/agency.html', scope: null, attention_count: null, attention_stale: true, studio_requests: [], businesses: [], business: null,
    studios, studio_id: member.agency_id || null, nav, platform_notice: null,
  } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}
