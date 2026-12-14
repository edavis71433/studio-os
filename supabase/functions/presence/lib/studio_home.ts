// ── The studio's own site, and who changes its people (builder 783a, Dec 14 2026) ───────────────
// The studio's own website and back office (Pipeline, Customers, Invoices, Inbox) live on the site
// its first owner's sign-in owns (reports/people-access-plan-2026-12-13.md, 2.1). Until the studio has
// a home on record (783b), that site is found from the studio's Owner row, never from whoever is
// asking (review of PR 705, M3): an Admin's own business is theirs, not the studio's.
//
// 783a, the stopgap: the owner gives someone a Co-owner or Staff seat there from Sharing & access.
// A seat there sees every client's records, so only an active Owner of that studio adds, changes or
// removes one (decision 8 of the plan). A Co-owner seat elsewhere keeps its usual power.
import { svc } from './db.ts';
import { orValue } from '../../_shared/auth.ts';
import { UUID_LOWER_RE as UUID_RE } from './uuid.ts';

// deno-lint-ignore no-explicit-any
const rowsOk = (r: { ok?: boolean; json?: unknown } | null): any[] | null => (r && r.ok && Array.isArray(r.json) ? r.json as any[] : null);

/** The sites the studio's first active Owner owns, as their sign-in sees them (lib my_client_ids: their
 *  contact, or their email on the business). `signedIn` is false while that owner has no sign-in yet.
 *  { ok: false } when a read failed, never "none". */
export async function firstOwnerSites(agencyId: string): Promise<{ ok: true; ids: string[]; signedIn: boolean } | { ok: false }> {
  const owners = rowsOk(await svc(`presence_agency_members?agency_id=eq.${agencyId}&role=eq.owner&status=eq.active&select=user_id,email&order=created_at.asc&limit=1`).catch(() => null));
  if (!owners) return { ok: false };
  const o = owners[0];
  if (!o) return { ok: true, ids: [], signedIn: false };
  const uid = UUID_RE.test(String(o.user_id || '')) ? String(o.user_id) : '';
  const contacts = uid ? rowsOk(await svc(`contacts?auth_user_id=eq.${uid}&select=id&limit=20`).catch(() => null)) : [];
  if (!contacts) return { ok: false };
  const cIds = contacts.map((c) => String(c.id)).filter((x) => UUID_RE.test(x));
  const byContact = cIds.length ? rowsOk(await svc(`clients?contact_id=in.(${cIds.join(',')})&select=id&limit=20`).catch(() => null)) : [];
  const email = String(o.email || '').trim().toLowerCase();
  const byEmail = email ? rowsOk(await svc(`clients?email=eq.${encodeURIComponent(email)}&select=id&limit=20`).catch(() => null)) : [];
  if (!byContact || !byEmail) return { ok: false };
  const clientIds = [...new Set([...byContact, ...byEmail].map((c) => String(c.id)).filter((x) => UUID_RE.test(x)))];
  if (!clientIds.length) return { ok: true, ids: [], signedIn: !!uid };
  const sites = rowsOk(await svc(`presence_sites?client_id=in.(${clientIds.join(',')})&select=id&limit=20`).catch(() => null));
  if (!sites) return { ok: false };
  return { ok: true, ids: sites.map((s) => String(s.id)), signedIn: !!uid };
}

/** Review of PR 705, M3 (moved here from agency/routes.ts for 783a): the studio's own site, found from
 *  its Owner row, never from whoever is acting. It is the one site whose business is the oldest active
 *  owner's own. `certain: false` when it can't be told for sure (no sign-in yet, no site, or several):
 *  then no seat on it is touched. { ok: false } when a read failed. */
export async function studioOwnSite(agencyId: string): Promise<{ ok: true; site: { id: string } | null; certain: boolean } | { ok: false }> {
  const s = await firstOwnerSites(agencyId);
  if (!s.ok) return { ok: false };
  return s.signedIn && s.ids.length === 1 ? { ok: true, site: { id: s.ids[0] }, certain: true } : { ok: true, site: null, certain: false };
}

export type StudioHome = { id: string; name: string; certain: boolean };
/** Builder 783a: is this site a studio's own site? Read from the site's side: its business's email or
 *  linked sign-in, an active Owner row with it, and that studio's first owner's sites (firstOwnerSites,
 *  the rule studioOwnSite reads). `certain` when it is the one site studioOwnSite names; a site of that
 *  first owner's when they own several is a "maybe", and is guarded the same. A second Owner's own
 *  business is never the studio's. { ok: false } when a read failed. */
export async function studioHomeOf(site: { id: string; client_id?: string | null }): Promise<{ ok: true; studio: StudioHome | null } | { ok: false }> {
  const cid = String(site.client_id || '');
  if (!UUID_RE.test(cid)) return { ok: true, studio: null };
  const c = rowsOk(await svc(`clients?id=eq.${cid}&select=email,contact_id&limit=1`).catch(() => null));
  if (!c) return { ok: false };
  if (!c[0]) return { ok: true, studio: null };
  const kid = String(c[0].contact_id || '');
  const k = UUID_RE.test(kid) ? rowsOk(await svc(`contacts?id=eq.${kid}&select=auth_user_id&limit=1`).catch(() => null)) : [];
  if (!k) return { ok: false };
  const uid = UUID_RE.test(String(k[0]?.auth_user_id || '')) ? String(k[0].auth_user_id) : '';
  const email = String(c[0].email || '').trim().toLowerCase();
  // the Owner row's email in any case (the first owner's row may not be lower-case); more rows than needed
  // only cost a read below, never a wrong answer
  const by = [uid ? `user_id.eq.${uid}` : '', email ? `email.ilike.${orValue(email)}` : ''].filter(Boolean);
  if (!by.length) return { ok: true, studio: null };
  const owners = rowsOk(await svc(`presence_agency_members?role=eq.owner&status=eq.active&or=(${by.join(',')})&select=agency_id&limit=20`).catch(() => null));
  if (!owners) return { ok: false };
  for (const agencyId of [...new Set(owners.map((o) => String(o.agency_id)))].filter((x) => UUID_RE.test(x))) {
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
  const uid = UUID_RE.test(String(who.userId || '')) ? String(who.userId) : '';
  const email = String(who.email || '').trim().toLowerCase();
  const by = [uid ? `user_id.eq.${uid}` : '', email ? `email.ilike.${orValue(email)}` : ''].filter(Boolean);
  if (!UUID_RE.test(agencyId) || !by.length) return { ok: true, yes: false };
  const r = rowsOk(await svc(`presence_agency_members?agency_id=eq.${agencyId}&role=eq.owner&status=eq.active&or=(${by.join(',')})&select=id,email,user_id&limit=5`).catch(() => null));
  if (!r) return { ok: false };
  // ilike lets a "_" or "%" stand for any letter: only an exact address (or the sign-in) counts
  return { ok: true, yes: r.some((m) => (uid && String(m.user_id || '') === uid) || (email && String(m.email || '').trim().toLowerCase() === email)) };
}
