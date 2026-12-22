// ── A7 Workspace: site-role resolution + members + share overrides ───────────
// Reuses the agency-auth pattern (resolve the caller via /auth/v1/user, match a
// membership row, learn the user_id on first sight). ADDITIVE and fail-open to
// the SAFE default: an unknown caller on their own site is the business_owner
// (today's behavior), so nothing regresses. Only an explicit client_reviewer
// membership narrows the view. Never touches tenant isolation (still site-scoped).
import { appBase } from '../../_shared/app_url.ts';   // builder item 388: every link starts at the app's address
import { fetchT } from '../../_shared/fetch_t.ts';   // builder item 726: every call out has a time limit
import { svc, mustRows } from './db.ts';
import { authUser, orValue, provenEmail } from '../../_shared/auth.ts';
import type { SiteRole } from './site_roles.ts';
import { isSiteRole, seesSite, SEAT_WORDS, publishWords, websiteOnly } from './site_roles.ts';
import { SITE_COLS, type SiteRow } from './site.ts';
import type { Surface, ShareOverride } from './visibility.ts';
import type { EmailBrand } from './email_brand.ts';

async function callerOf(jwt: string): Promise<{ id?: string; email?: string } | null> {
  // shared memoized resolver — the auth boundary already validated this JWT
  return await authUser(jwt);
}

/** The caller's role on this site. staff/system operate as the owner (full view).
 *  A matching active member row gives its role; otherwise the caller is the
 *  owning client = business_owner (unchanged default). */
export async function resolveSiteRole(jwt: string, siteId: string, principalKind: string): Promise<SiteRole> {
  if (principalKind === 'staff' || principalKind === 'system') return 'business_owner';
  // fast path: the overwhelming common case is a site with NO extra members —
  // the caller is the owning client (business_owner) and we skip the auth lookup.
  const any = await svc(`presence_site_members?site_id=eq.${siteId}&status=eq.active&select=id&limit=1`);
  if (!(any.ok && any.json?.length)) return 'business_owner';
  const user = await callerOf(jwt);
  if (!user?.id && !user?.email) return 'business_owner';
  // builder item 389: a seat is found by email only once the address is proved (provenEmail)
  const by = seatFilter({ userId: user.id ? String(user.id) : null, email: provenEmail(user) || null });
  if (!by) return 'business_owner';
  const q = await svc(`presence_site_members?site_id=eq.${siteId}&status=eq.active&${by}&select=id,role,user_id&limit=1`);
  const row = (q.ok && q.json?.[0]) || null;
  if (!row || !isSiteRole(row.role)) return 'business_owner';
  if (!row.user_id && user.id) {
    await svc(`presence_site_members?id=eq.${row.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ user_id: user.id }) }).catch(() => {});
  }
  return row.role as SiteRole;
}

/** The site an invited member reaches: their oldest active seat. They own no site,
 *  so RLS can't find it. `member` is that seat as the row states it, and is null for
 *  a role this code doesn't know, which leaves the caller under RLS. Null is "no seat": a read that
 *  failed stops here (ReadFailed), or they were told no site is set up for them (builder item 677, F301). */
export async function resolveMemberSite(principal: { userId: string | null; email: string | null }): Promise<{ site: SiteRow; member: { site_id: string; role: SiteRole; can_publish: boolean } | null } | null> {
  const or = seatFilter(principal);
  if (!or) return null;
  const m = await svc(`presence_site_members?status=eq.active&${or}&select=site_id,role,can_publish&order=created_at.asc&limit=1`);
  const seat = mustRows<any>(m, 'your place on this site')[0] ?? null;
  if (!seat?.site_id) return null;
  const s = await svc(`presence_sites?id=eq.${seat.site_id}&select=${SITE_COLS}&limit=1`);
  const site = mustRows<any>(s, 'your site')[0] ?? null;
  if (!site) return null;
  return { site: site as SiteRow, member: isSiteRole(seat.role) ? { site_id: site.id, role: seat.role, can_publish: seat.can_publish === true } : null };
}

// ── Builder item 83: a person with places in two businesses picks one ─────────
// The pick rides on the ?client= every page already sends as x-dds-scope-site. When
// that isn't a studio's client (lib/scope.ts asks the studio's rules first), it is
// one of the caller's own businesses or nothing: a site they own (RLS proves it), else
// one where they hold an active seat, which then decides their role there.
/** A person's seats: by their user id, and by their email once they've proved it (the
 *  principal carries no email for a sign-in that never confirmed one, builder item 389).
 *  Never an empty email: `email.eq.` would match a seat that has none. The address is
 *  quoted, so a comma or a bracket in it can't end the filter (item 397). Null when there
 *  is nothing to match by. Pure. */
export function seatFilter(p: { userId: string | null; email: string | null }): string | null {
  const parts = [p.userId ? `user_id.eq.${encodeURIComponent(p.userId)}` : '', p.email ? `email.eq.${orValue(p.email.toLowerCase())}` : ''].filter(Boolean);
  return parts.length ? `or=(${parts.join(',')})` : null;
}
/** Sales item 293: is this sign-in the business behind siteId? Its owner, read under the sign-in's own
 *  rules (RLS proves it, and the row must be that very site), else someone with an active seat there.
 *  For a public link the studio opens to look at; a client's sign-in reads only its own business. Never
 *  throws: false on anything else. */
export async function holdsSite(jwt: string, siteId: string): Promise<boolean> {
  if (!jwt || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(siteId)) return false;
  try {
    const { asUser } = await import('./db.ts');
    const own = await asUser(jwt, `presence_sites?id=eq.${siteId}&select=id&limit=1`);
    if (own.ok && Array.isArray(own.json) && (own.json as Array<{ id?: unknown }>).some((s) => String(s?.id || '') === siteId)) return true;
    const user = await authUser(jwt);
    const by = user ? seatFilter({ userId: user.id ? String(user.id) : null, email: provenEmail(user) || null }) : null;
    if (!by) return false;
    const m = await svc(`presence_site_members?site_id=eq.${siteId}&status=eq.active&${by}&select=id&limit=1`);
    return !!(m.ok && Array.isArray(m.json) && m.json.length > 0);
  } catch { return false; }
}
export async function resolveHeldBusiness(jwt: string, principal: { kind: string; userId: string | null; email: string | null }, siteId: string): Promise<{ site: SiteRow; member: { site_id: string; role: SiteRole; can_publish: boolean } | null } | null> {
  if (principal.kind !== 'client' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(siteId)) return null;
  const { asUser } = await import('./db.ts');
  const own = await asUser(jwt, `presence_sites?id=eq.${siteId}&select=${SITE_COLS}&limit=1`);
  const mine = own.ok && Array.isArray(own.json) ? (own.json as SiteRow[])[0] : null;
  if (mine) return { site: mine, member: null };
  const by = seatFilter(principal);
  if (!by) return null;
  const m = await svc(`presence_site_members?site_id=eq.${siteId}&status=eq.active&${by}&select=site_id,role,can_publish&limit=1`);
  const seat = Array.isArray(m.json) ? (m.json as any[])[0] : null;
  if (!seat || !isSiteRole(seat.role)) return null;
  const s = await svc(`presence_sites?id=eq.${siteId}&select=${SITE_COLS}&limit=1`);
  const site = Array.isArray(s.json) ? (s.json as SiteRow[])[0] : null;
  return site ? { site, member: { site_id: site.id, role: seat.role as SiteRole, can_publish: seat.can_publish === true } } : null;
}

/** Every business this person can open as themself: the sites they own, then their
 *  seats, oldest first, one row per site. Only someone invited somewhere gets a list
 *  (a seat and a second business); everyone else gets none, so nothing changes for
 *  them. Names come from each site's business details. Best-effort: [] on a failure. */
export async function listBusinesses(jwt: string, principal: { kind: string; userId: string | null; email: string | null }): Promise<Array<{ site_id: string; name: string; role: SiteRole; owned: boolean }>> {
  if (principal.kind !== 'client' || (!principal.userId && !principal.email)) return [];
  try {
    const by = seatFilter(principal);
    if (!by) return [];
    const seatQ = await svc(`presence_site_members?status=eq.active&${by}&select=site_id,role,created_at&order=created_at.asc&limit=50`);
    const seats = (Array.isArray(seatQ.json) ? seatQ.json as any[] : []).filter((s) => s.site_id && isSiteRole(s.role));
    if (!seats.length) return [];
    const { asUser } = await import('./db.ts');
    const ownQ = await asUser(jwt, 'presence_sites?select=id&order=created_at.asc&limit=20');
    const owned = Array.isArray(ownQ.json) ? (ownQ.json as any[]).map((s) => String(s.id)) : [];
    const out: Array<{ site_id: string; role: SiteRole; owned: boolean }> = [];
    const seen = new Set<string>();
    for (const id of owned) { if (!seen.has(id)) { seen.add(id); out.push({ site_id: id, role: 'business_owner', owned: true }); } }
    for (const s of seats) { const id = String(s.site_id); if (!seen.has(id)) { seen.add(id); out.push({ site_id: id, role: s.role as SiteRole, owned: false }); } }
    if (out.length < 2) return [];
    const names = await svc(`presence_identity?site_id=in.(${out.map((b) => b.site_id).join(',')})&select=site_id,business_name`);
    const nameOf = new Map((Array.isArray(names.json) ? names.json as any[] : []).map((n) => [String(n.site_id), String(n.business_name || '').trim()]));
    return out.map((b) => ({ ...b, name: nameOf.get(b.site_id) || 'Your business' }));
  } catch { return []; }
}

// D1 (perf): a request-scoped memo so the site-role is resolved ONCE per request.
// Keyed by the principal object, which is created fresh per request and GC'd after,
// so there is no cross-request staleness. The reviewer-boundary gate and the P2-D
// handlers both resolve the same role otherwise — this collapses that to one lookup
// (which, on the client-portal path, is a full external /auth/v1/user round-trip).
const roleCache = new WeakMap<object, Map<string, SiteRole>>();
/** Builder item 401: a seat remembered by lib/who_asks.ts hands this request the role it
 *  resolved, so resolveSiteRoleCached reads nothing. */
export function seedSiteRole(principal: object, siteId: string, role: SiteRole): void {
  let m = roleCache.get(principal);
  if (!m) { m = new Map(); roleCache.set(principal, m); }
  m.set(siteId, role);
}
export async function resolveSiteRoleCached(principal: { kind: string; member?: { site_id: string; role: string } | null }, jwt: string, siteId: string): Promise<SiteRole> {
  let m = roleCache.get(principal as object);
  if (!m) { m = new Map(); roleCache.set(principal as object, m); }
  const hit = m.get(siteId);
  if (hit) return hit;
  // Always resolve, because this also learns a member's user_id on first sight. But
  // the seat that admitted them outranks the answer: resolveSiteRole says
  // business_owner after a failed read, a default meant for the site's owner.
  const resolved = await resolveSiteRole(jwt, siteId, principal.kind);
  const role = principal.member?.site_id === siteId ? principal.member.role as SiteRole : resolved;
  m.set(siteId, role);
  return role;
}

/** A site's seats, oldest first. `joined` says they have signed in since the invite
 *  (their user id is learned on first sight); the id itself never leaves here. */
export async function listSiteMembers(siteId: string): Promise<Array<{ id: string; email: string; role: string; status: string; created_at: string; joined: boolean; can_publish: boolean }>> {
  const r = await svc(`presence_site_members?site_id=eq.${siteId}&select=id,email,role,status,created_at,user_id,can_publish&order=created_at.asc`);
  return (r.ok && Array.isArray(r.json)) ? (r.json as any[]).map(({ user_id, can_publish, ...m }) => ({ ...m, joined: !!user_id, can_publish: can_publish === true })) : [];
}

// CP-9: the invite email — a one-tap magic link instead of a hand-typed code.
// Best-effort: the membership row is the truth; the email never blocks it.
/** The ONE membership-invite sender (site + agency seats): a signed one-tap
 *  link — invite for a new user, magic link for an existing one — on the
 *  caller's brand, landing on `next`. Returns true only if an email was
 *  actually sent — so the caller can honestly say whether the person was
 *  notified (rather than silently swallowing a failed send). */
/** Mint the ONE-TAP sign-in link every invite email carries: a GoTrue `invite`
 *  for a brand-new user (creates the account), else a `magiclink` for an existing
 *  one — signed by GoTrue, landing on `next` on the Site URL. Returns '' when no
 *  link can be minted (missing env, GoTrue refused), so callers can fall back
 *  honestly (a set-password link, or the plain portal door). Shared by the site/
 *  agency member invites here and the client-portal welcome in routes/sales.ts.
 *  `redirect_to` belongs at the top of this body. `options` is the JS SDK's shape,
 *  and GoTrue ignores it here: the link then lands on the project's Site URL, the
 *  marketing home page, which has no sign-in code, so the person isn't signed in. */
export async function mintSignInLink(email: string, next: string, origin?: string): Promise<string> {
  const base = Deno.env.get('SUPABASE_URL') || '';
  const key = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!base || !key) return '';
  // `origin` for a page that needs its query string: the marketing domain's redirect to the app drops it
  const site = origin || appBase();
  const gen = async (type: string) => {
    try {
      const r = await fetch(`${base}/auth/v1/admin/generate_link`, {
        method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, email, redirect_to: `${site}${next}` }),
      });
      const j = await r.json().catch(() => null);
      return String((r.ok && j && (j.action_link || j.properties?.action_link)) || '');
    } catch { return ''; }
  };
  let link = await gen('invite');            // new user → invite (creates the account)
  if (!link) link = await gen('magiclink');  // existing user → magic link
  return link;
}

/** Builder 721 (review 05 #6): can the sign-in page email this address a code? Its sign-in must exist with
 *  its email confirmed. A new address gets one made that way, as the client invite's does (no password:
 *  they sign in with emailed codes). One that exists unconfirmed is left as it is (who made it is not
 *  known), so that invite keeps the one-use link. Never throws: false when it can't tell. Tests swap it. */
export const inviteDeps = {
  async ready(email: string): Promise<boolean> {
    const { signInReady } = await import('../routes/sales.ts');
    if (await signInReady(email)) return true;
    const base = Deno.env.get('SUPABASE_URL') || '', key = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!base || !key) return false;
    try {
      const r = await fetchT(`${base}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, email_confirm: true }) });
      return r.ok;
    } catch { return false; }
  },
};
/** The sign-in page an invitation opens, with the email filled in after the # (it never reaches a server's
 *  log; the page takes it out of the address bar). A team or studio-door seat opens the studio's sign-in
 *  page, everyone else the portal's. Pure. */
export function inviteDoor(base: string, next: string, email: string): string {
  const to = String(email || '').trim().toLowerCase();
  const path = /^\/(studio|agency|presence|today)\.html/.test(next) ? '/studio.html' : next.startsWith('/portal.html') ? next : '/portal.html';
  return `${base}${path}#email=${encodeURIComponent(to)}`;
}

export async function sendInviteLink(email: string, opts: { subject: string; intro: string; brand: EmailBrand; next: string; role?: { title: string; lines: string[] } }): Promise<boolean> {
  // builder 721: the button opens the sign-in page with their email filled in, where one tap emails them a
  // code. It works any day, as the client invite's does; the one-use link it replaces died within an hour
  // or a day, and its "Email me a code" fallback sent nothing to a sign-in that was never confirmed.
  if (await inviteDeps.ready(email)) {
    const open = inviteDoor(appBase(), opts.next, email);
    const { sendEmail } = await import('../commerce/account.ts');
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    const roleBox = opts.role ? `<div style="background:#efeafc;border-radius:12px;padding:12px 16px;margin:14px 0 4px"><p style="margin:0 0 4px;font-weight:600;color:#40297f">${esc(opts.role.title)}</p>${opts.role.lines.filter(Boolean).map((l, i) => `<p style="margin:${i ? '4px' : '0'} 0 0;color:${i ? '#55526a' : '#40297f'}">${esc(l)}</p>`).join('')}</div>` : '';
    const sent = await sendEmail(email, opts.subject,
      `<p>${opts.intro}</p>${roleBox}<p class="cta"><a href="${esc(open)}" style="display:inline-block;margin-top:6px;background:${opts.brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Sign in to get started →</a></p><p style="color:#6b6478;font-size:13px;margin-top:10px">The button opens the sign-in page with your email filled in. Tap “Email me a code” and type the code we send you. It works any time, with no password to remember.</p>`, opts.brand, { critical: true, keep: 'sign_in' }).catch(() => false);
    return sent !== false;
  }
  const link = await mintSignInLink(email, opts.next);
  if (!link) return false;
  // Builder item 274 (Nov 22 review): the button is a one-use link whose life is a Supabase
  // setting (Authentication › Sign In / Providers › Email › "Email OTP expiration": an hour
  // unless changed, a day at most), while the studio is told an invite lasts 7 days. The
  // words say so, and name the door that works any time: the sign-in page emails a code.
  const door = `${appBase()}${opts.next}`;
  const { sendEmail } = await import('../commerce/account.ts');
  // builder item 220: the role in one sentence, in a box under the welcome (the words are ours, not the inviter's)
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  const roleBox = opts.role ? `<div style="background:#efeafc;border-radius:12px;padding:12px 16px;margin:14px 0 4px"><p style="margin:0 0 4px;font-weight:600;color:#40297f">${esc(opts.role.title)}</p>${opts.role.lines.filter(Boolean).map((l, i) => `<p style="margin:${i ? '4px' : '0'} 0 0;color:${i ? '#55526a' : '#40297f'}">${esc(l)}</p>`).join('')}</div>` : '';
  const sent = await sendEmail(email, opts.subject,
    `<p>${opts.intro}</p>${roleBox}<p class="cta"><a href="${link}" style="display:inline-block;margin-top:6px;background:${opts.brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Sign in to get started →</a></p><p style="color:#6b6478;font-size:13px;margin-top:10px">No code to type — this button signs you straight in. It works once, for a short while. After that, go to <a href="${door}" style="color:#6b6478">${door.replace(/^https:\/\//, '')}</a>, enter this email address, and tap “Email me a code”: we’ll email you a code to type in. You can sign in that way any time, with no password.</p>`, opts.brand, { critical: true, keep: 'sign_in' }).catch(() => false);   // builder item 393: kept until it goes   // an invited member’s ONLY door in = transactional
  return sent !== false;
}

/** The site-membership flavor: the business's own brand + name. A reviewer lands on
 *  the client door. A seat with the full workspace lands on the studio door, because
 *  the workspace pages read the operator session ('dds-portal-auth'), and a session
 *  from the client door ('dds-client-auth') would leave them signed out there. */
async function sendSiteInvite(email: string, siteId: string, role: SiteRole, canPublish = false): Promise<boolean> {
  const { loadEmailBrand } = await import('./email_brand.ts');
  const bn = await svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`);
  const known = String(bn.json?.[0]?.business_name || '').trim();
  const name = known || 'a business';   // never "Studio OS" — this reaches a client
  const brand = await loadEmailBrand(siteId);   // BR-1: a client's first touch, on the business brand (never the platform name)
  const safe = name.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));   // the name is the owner's own text, and this is HTML
  // Nov 10 review (G10): "help run" is wrong for a reviewer, who can only look and
  // approve, and an invitation that oversells reads as a mistake or a scam.
  // builder item 220: a Designer is invited to work on the website, not to help run the business;
  // builder item 495: so is a Developer
  const named = SEAT_WORDS[role]?.name || 'a member';
  const words = role === 'client_reviewer'
    ? { subject: `${known || 'A business'} has shared work for you to review`, intro: `<strong>${known ? safe : 'A business'}</strong> has shared work for you to look over and approve.` }   // builder item 972: a capital where the sentence starts
    : websiteOnly(role)
      ? { subject: `You’re invited to work on ${name}’s website`, intro: `You’ve been invited to work on <strong>${safe}</strong>’s website as a ${named}.` }
      : { subject: `You’ve been invited to help run ${name}`, intro: `You’ve been invited to help run <strong>${safe}</strong> as ${named}.` };
  const box = SEAT_WORDS[role] ? { title: `What ${role === 'client_reviewer' ? 'you' : 'a ' + named} can see`, lines: [SEAT_WORDS[role].you, publishWords({ role, can_publish: canPublish })] } : undefined;
  // builder item 339: a client's own account (a site a studio looks after) adds its people as
  // Co-owners, and they sign in where the client does: the portal door, with the studio named
  if (role === 'business_owner') {
    const studio = await studioOfManagedSite(siteId);
    if (studio) {
      const w = { subject: `You’ve been added to ${name}’s client portal`, intro: `You’ve been added to <strong>${safe}</strong>’s client portal, where ${safe} and its studio work together: the website, the project, messages and papers.` };
      return sendInviteLink(email, { ...w, role: { title: 'What you can see', lines: ['Everything on the account: the website, messages, documents and invoices.', 'You can approve work and write to the studio, the same as the owner.'] }, brand, next: `/portal.html?studio=${studio}` });
    }
  }
  // a seat that sees the website (the full workspace, or a Designer's) signs in at the studio door
  return sendInviteLink(email, { ...words, role: box, brand, next: seesSite(role) ? '/studio.html' : '/portal.html' });
}

/** Builder item 339: the studio that looks after this site, when it is a client's own site
 *  (an active service link names it as the customer side); '' otherwise or when unsure. */
export async function studioOfManagedSite(siteId: string): Promise<string> {
  try {
    const r = await svc(`presence_service_links?customer_site_id=eq.${siteId}&status=eq.active&select=agency_site_id&limit=1`);
    const id = r.ok && Array.isArray(r.json) ? String(r.json[0]?.agency_site_id || '') : '';
    return /^[0-9a-f-]{36}$/i.test(id) ? id : '';
  } catch { return ''; }
}

/** Nov 2026 review (client portal finding 5): is this a studio's own site, the one
 *  that holds work for its clients (any active service link names it as the studio
 *  side)? A reviewer seat there would see and decide every client's waiting files,
 *  because a reviewer is tied to a site, not to a project. True, false, or null when
 *  the read failed; callers that guard a reviewer treat null as true. */
export async function isSharedStudioSite(siteId: string): Promise<boolean | null> {
  try {
    const r = await svc(`presence_service_links?agency_site_id=eq.${siteId}&status=eq.active&select=id&limit=1`);
    if (!r.ok || !Array.isArray(r.json)) return null;
    return r.json.length > 0;
  } catch { return null; }
}

/** A reviewer can't sit on a studio's shared site (review finding 5): null when allowed. */
async function reviewerRefusal(siteId: string, role: SiteRole): Promise<'check_failed' | 'shared_site' | null> {
  if (role !== 'client_reviewer') return null;
  const shared = await isSharedStudioSite(siteId);
  if (shared === null) return 'check_failed';
  return shared ? 'shared_site' : null;
}

type SeatRow = { id: string; email: string; role: string; status: string; can_publish?: boolean };
/** Developer seats were paused for everyone but platform staff from Nov 12 to Nov 15 2026
 *  (PR 350): a developer saves custom HTML (routes/dev.ts), and the cleaner then was a
 *  pattern list. Builder item 190 closed that: lib/dev_html.ts reads the HTML the way a
 *  browser does and writes it out from an allow list (PR 359), and no frame in the app runs
 *  a drawn page's scripts (the editor's frame wall, PR 413; every other page's frame is
 *  sandboxed without scripts). So the role is offered again. The switch stays: true pauses
 *  new Developer seats again for anyone but platform staff, and people.js mirrors it. */
export const DEVELOPER_PAUSED = false;
const developerRefused = (role: string, allowDeveloper?: boolean) => role === 'developer' && DEVELOPER_PAUSED && !allowDeveloper;
export type AddMemberError = 'bad_email' | 'bad_role' | 'role_paused' | 'shared_site' | 'check_failed' | 'is_owner' | 'already_member' | 'was_removed' | 'write_failed';
/** Invite one person to a site with a role. Builder item 53: an invite never changes
 *  someone already here (that is a role change, by its own route), never makes the
 *  owner a seat, and lets a removed person back only when `restore` says so, with the
 *  role named again. Before, the invite was an upsert, so it rewrote any of those. */
export async function addSiteMember(siteId: string, email: string, role: SiteRole, invitedBy: string, opts: { restore?: boolean; ownerEmails?: string[]; allowDeveloper?: boolean; canPublish?: boolean } = {}): Promise<{ ok: boolean; error?: AddMemberError; emailed?: boolean; restored?: boolean; member?: SeatRow }> {
  const clean = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) return { ok: false, error: 'bad_email' };
  if (!isSiteRole(role)) return { ok: false, error: 'bad_role' };
  if (developerRefused(role, opts.allowDeveloper)) return { ok: false, error: 'role_paused' };
  if ((opts.ownerEmails || []).some((e) => String(e || '').trim().toLowerCase() === clean)) return { ok: false, error: 'is_owner' };
  const refused = await reviewerRefusal(siteId, role);
  if (refused) return { ok: false, error: refused };
  const ex = await svc(`presence_site_members?site_id=eq.${siteId}&email=eq.${encodeURIComponent(clean)}&select=id,email,role,status&limit=1`);
  if (!ex.ok || !Array.isArray(ex.json)) return { ok: false, error: 'check_failed' };
  const seat = (ex.json as SeatRow[])[0];
  if (seat && seat.status !== 'revoked') return { ok: false, error: 'already_member', member: seat };
  if (seat && !opts.restore) return { ok: false, error: 'was_removed', member: seat };
  // builder item 220: only a Designer's seat carries the publish switch (item 495: and a Developer's); every other seat stores it off
  const canPublish = websiteOnly(role) && opts.canPublish === true;
  const r = seat
    ? await svc(`presence_site_members?id=eq.${seat.id}&site_id=eq.${siteId}&status=eq.revoked&select=id,email,role,status,can_publish`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ role, status: 'active', invited_by: invitedBy, can_publish: canPublish }) })
    : await svc('presence_site_members', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ site_id: siteId, email: clean, role, status: 'active', invited_by: invitedBy, can_publish: canPublish }) });
  // a 409 is the same email added meanwhile (unique site_id, email); an empty PATCH, a restore that raced
  if (!r.ok) return { ok: false, error: r.status === 409 ? 'already_member' : 'write_failed' };
  const row = Array.isArray(r.json) ? (r.json as SeatRow[])[0] : undefined;
  if (!row) return { ok: false, error: 'already_member' };
  const emailed = await sendSiteInvite(clean, siteId, role, canPublish).catch(() => false);   // CP-9: one-tap invite email — now we report whether it went
  return { ok: true, emailed, restored: !!seat, member: row };
}

/** Send a seat's sign-in email again (builder item 53: an invite to someone already
 *  here is refused, so "Send it again" is its own step). Only for a seat still here. */
export async function resendSiteInvite(siteId: string, email: string): Promise<{ ok: boolean; error?: 'not_found' | 'check_failed'; emailed?: boolean; member?: SeatRow }> {
  const clean = String(email || '').trim().toLowerCase();
  const ex = await svc(`presence_site_members?site_id=eq.${siteId}&email=eq.${encodeURIComponent(clean)}&status=neq.revoked&select=id,email,role,status,can_publish&limit=1`);
  if (!ex.ok || !Array.isArray(ex.json)) return { ok: false, error: 'check_failed' };
  const seat = (ex.json as SeatRow[])[0];
  if (!seat || !isSiteRole(seat.role)) return { ok: false, error: 'not_found' };
  const emailed = await sendSiteInvite(clean, siteId, seat.role as SiteRole, seat.can_publish === true).catch(() => false);
  return { ok: true, emailed, member: seat };
}

/** Change a seat's role (builder item 53). Never touches a removed seat. */
export async function changeSiteMemberRole(siteId: string, memberId: string, role: SiteRole, opts: { allowDeveloper?: boolean; canPublish?: boolean } = {}): Promise<{ ok: boolean; error?: 'bad_role' | 'role_paused' | 'shared_site' | 'check_failed' | 'not_found' | 'write_failed'; member?: SeatRow }> {
  if (!isSiteRole(role)) return { ok: false, error: 'bad_role' };
  if (developerRefused(role, opts.allowDeveloper)) return { ok: false, error: 'role_paused' };
  const refused = await reviewerRefusal(siteId, role);
  if (refused) return { ok: false, error: refused };
  // builder item 220: the publish switch belongs to a Designer's seat (item 495: and a Developer's); any other role turns it off
  const r = await svc(`presence_site_members?id=eq.${memberId}&site_id=eq.${siteId}&status=neq.revoked&select=id,email,role,status,can_publish`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ role, can_publish: websiteOnly(role) && opts.canPublish === true }) });
  if (!r.ok) return { ok: false, error: 'write_failed' };
  const row = Array.isArray(r.json) ? (r.json as SeatRow[])[0] : undefined;
  return row ? { ok: true, member: row } : { ok: false, error: 'not_found' };
}

/** Remove a seat. False when there was no such seat here (or it was already removed). */
export async function revokeSiteMember(siteId: string, memberId: string): Promise<boolean> {
  const r = await svc(`presence_site_members?id=eq.${memberId}&site_id=eq.${siteId}&status=neq.revoked&select=id,email,user_id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'revoked' }) });
  const row = r.ok && Array.isArray(r.json) ? (r.json as Array<{ email?: string | null; user_id?: string | null }>)[0] : undefined;
  // review of PR 705, S2: their phone, filed under this site, stops getting its alerts with the seat
  const or = row ? seatFilter({ userId: row.user_id || null, email: String(row.email || '').toLowerCase() || null }) : null;
  if (or) await svc(`presence_push_subscriptions?site_id=eq.${siteId}&${or}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => null);
  return !!row;
}

/** All share overrides for a site, indexed by `${surface}:${item_id|'*'}`. Builder 691: oldest first, so
 *  the newest row of a switch is the one kept (before migration 0580 a whole-surface switch could hold
 *  several rows, item_id null and '*'). Builder 677: null when they couldn't be read, which isn't "none saved". */
export async function loadShares(siteId: string, surface?: string): Promise<Map<string, boolean> | null> {
  const filter = surface ? `&surface=eq.${encodeURIComponent(surface)}` : '';
  const r = await svc(`presence_item_shares?site_id=eq.${siteId}${filter}&select=surface,item_id,shared,updated_at&order=updated_at.asc,created_at.asc`);
  if (!r.ok || !Array.isArray(r.json)) return null;
  const m = new Map<string, boolean>();
  for (const s of r.json) m.set(`${s.surface}:${s.item_id ?? '*'}`, !!s.shared);
  return m;
}

/** Look up the effective override for one item (item-level wins over surface-level). When the switches
 *  couldn't be read, it isn't shared: the owner may have switched it off. */
export function overrideFor(shares: Map<string, boolean> | null, surface: Surface, itemId?: string | null): ShareOverride {
  if (!shares) return { shared: false };
  if (itemId != null && shares.has(`${surface}:${itemId}`)) return { shared: shares.get(`${surface}:${itemId}`) };
  if (shares.has(`${surface}:*`)) return { shared: shares.get(`${surface}:*`) };
  return {};
}

/** Builder 691 (review L10 #4): a whole-surface switch is stored as item_id '*', which the unique rule
 *  (site_id, surface, item_id) matches, so each press replaces its one row. Stored as null, every press
 *  added a row (two nulls never clash), and which one counted was luck. The older null rows of the same
 *  switch go once the new one is saved. */
export async function setShare(siteId: string, surface: string, itemId: string | null, shared: boolean, by: string): Promise<boolean> {
  const item = itemId == null || itemId === '' ? '*' : String(itemId);
  const r = await svc('presence_item_shares?on_conflict=site_id,surface,item_id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ site_id: siteId, surface, item_id: item, shared, shared_by: by, updated_at: new Date().toISOString() }),
  });
  if (r.ok && item === '*') await svc(`presence_item_shares?site_id=eq.${siteId}&surface=eq.${encodeURIComponent(surface)}&item_id=is.null`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => null);
  return r.ok;
}
