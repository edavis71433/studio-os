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
import { svc } from './db.ts';
import { seatFilter } from './workspace.ts';
import { UUID_LOWER_RE as UUID_RE } from './uuid.ts';
import { lacksColumn } from '../agency/auth.ts';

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
