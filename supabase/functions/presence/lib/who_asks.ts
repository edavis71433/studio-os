// ── The caller's seat, remembered for a minute (builder item 401) ─────────────
// Nov 22 review, file 14, finding 5: after "who is this" (_shared/auth.ts, remembered the
// same way), every signed-in request still made 3 to 5 trips in a row to learn which site,
// whether the studio may open it, the caller's role there and the site's plan. A page that
// opens with seven calls made the chain seven times. This keeps the answer per worker for
// WHO_ASKS_TTL_MS, keyed by the token and the client asked for, and lets calls that arrive
// while it is being worked out share the one lookup.
//
// What is kept is only a seat that was granted. A refusal (no site, a scope denied) is
// never kept: it is worked out again on every request, as before. The gates that refuse
// from the seat (entitlement paused, the reviewer and Designer boundaries, the member write
// gate, the edition) still run on every request in index.ts, so a remembered seat refuses
// exactly what a fresh one would. A write in this worker to any table a seat rests on
// forgets every seat at once (lib/db.ts, _shared/auth.ts authChanged); a change made by
// another worker bites within the minute, where it used to bite on the next request.
//
// The studio's visit inside a client is still recorded for every request, allowed or not
// (SC-2): the first lookup records its own, and every request that shares it records one
// of its own with its own route and request id.
//
// What is remembered is who may sit where: the person, the scope, the seat, the role and
// the plan. The site row itself (its status, template, last publish, domain) is read fresh
// on every request that learns its seat from memory, by its id: one trip, so a publish or
// a template switch made by another worker shows at once, as it did before.
import type { Principal } from '../../_shared/auth.ts';
import { authEpoch, WHO_ASKS_TTL_MS } from '../../_shared/auth.ts';
import { resolveSiteOrStop, SITE_COLS, type SiteRow } from './site.ts';
import { svc, mustRows, asUser, ReadFailed } from './db.ts';
import { studioMember } from '../agency/auth.ts';
import { homeSeatRole } from './site_roles.ts';
import { resolveScopedSite, recordScopedVisit, type AuditCtx } from './scope.ts';
import { resolveMemberSite, resolveHeldBusiness, resolveSiteRole } from './workspace.ts';
import type { SiteRole } from './site_roles.ts';
import { entitlementFor, type EntRow } from '../middleware/entitlement.ts';

export interface Seat {
  site: SiteRow;
  scopedName: string | null;
  scope: { site_id: string; name: string } | null;
  agencyId: string | null;
  member: { site_id: string; role: SiteRole; can_publish?: boolean; via?: 'studio' } | null;
  siteRole: SiteRole;
  ent: EntRow;
}
export type SeatAnswer =
  | { ok: true; seat: Seat }
  | { ok: false; status: number; error: string; message: string; scoped: boolean; reason: string };

const kept = new Map<string, { at: number; epoch: number; p: Promise<SeatAnswer>; done: boolean }>();
const MAX_KEPT = 500;

/** Forget every remembered seat (tests). */
export function forgetSeats(): void { kept.clear(); }

async function lookupSeat(jwt: string, principal: Principal, scopeAsked: string | null, audit: AuditCtx): Promise<SeatAnswer> {
  let scopeReq = scopeAsked;
  let site: SiteRow | null = null;
  let scopedName: string | null = null;
  let scope: Seat['scope'] = null;
  let agencyId: string | null = null;
  // a seat that admits the caller: their oldest when nothing was picked, or (builder
  // item 83) the business they picked with ?client=
  let seated: { site: SiteRow; member: Seat['member'] } | null = null;
  // Builder 783d: a teammate's request in their studio (x-dds-studio, or the default; never the portal's 'none')
  // opens the studio's home with the seat their team role gives (lib/site_roles.ts homeSeatRole), derived here
  // on every request and never stored. The home's owner of record keeps their own owner path. The home asked
  // for as a client (?client=<home>) is the home: never a client of anyone. A role with no home seat goes on
  // as before: their own business, else their oldest seat.
  let homeMine: SiteRow | null = null;
  if (principal.studioWant !== 'none' && (principal.kind === 'client' || principal.kind === 'staff')) {
    // review of PR 711 (M4): a membership read that failed stops the request (502), never "no studio"
    const mate = await studioMember(principal, { stopOnFail: true });
    const homeId = mate?.home_site_id || null;
    if (mate && homeId && (!scopeReq || scopeReq === homeId)) {
      // the owner of record: their own sign-in owns the home under the row rules (RLS), read by its id; review of
      // PR 711 (S1): that is the owner's path only while they are an Owner of the studio, else their role's seat
      if (mate.role === 'owner') homeMine = mustRows<SiteRow>(await asUser(jwt, `presence_sites?id=eq.${homeId}&select=${SITE_COLS}&limit=1`), 'your studio’s own site').find((r) => r && r.id === homeId) || null;
      const role = homeSeatRole(mate.role);
      if (homeMine) scopeReq = null;
      else if (role) {
        const home = mustRows<SiteRow>(await svc(`presence_sites?id=eq.${homeId}&select=${SITE_COLS}&limit=1`), 'your studio’s own site')[0];
        if (!home) return { ok: false, status: 404, error: 'no_site', message: 'No Presence site is set up for this account yet.', scoped: false, reason: 'no_site' };
        seated = { site: home, member: { site_id: home.id, role, can_publish: false, via: 'studio' } };
        scopeReq = null;
      }
    }
  }
  if (seated) { /* the studio's home, by the team role */ }
  else if (homeMine) site = homeMine;   // the owner of record on their own studio's home, as before
  else if (scopeReq) {
    // SC-2: the operator identity + request metadata, so the drill-in is recorded
    // (allowed AND denied). No token, no body — resolveScopedSite logs only the
    // fields it is handed, best-effort, without gating this decision.
    const sc = await resolveScopedSite(jwt, scopeReq, audit, (id) => resolveHeldBusiness(jwt, principal, id), String(principal.studioWant || ''));   // builder 784a: in the studio this tab works in
    if (!sc.ok) return { ok: false, status: sc.status, error: 'scope_denied', message: 'You don’t have access to that client.', scoped: true, reason: sc.reason };
    if ('held' in sc) {
      // builder item 83: one of the caller's own businesses, opened as themself, never as a studio
      seated = sc.held;
    } else {
      site = sc.site; scopedName = sc.scoped.name; agencyId = sc.agency_id ?? null;
      // Studio audit change 2: the principal then KNOWS it is acting for a client, so every
      // attribution downstream (lib/actor_kind.ts) says "the studio" without a second
      // membership query. Stamped by index.ts, only after the scope was authorised here.
      scope = { site_id: sc.scoped.site_id, name: sc.scoped.name };
    }
  } else {
    site = await resolveSiteOrStop(jwt);   // round eight: a failed read stops this request, never "No Presence site"
    // MEMBERSHIP fallback: an invited member (client_reviewer / staff seat) owns no site
    // of their own — RLS returns nothing. Resolve via their active membership instead;
    // every in-site power still flows through the role + the reviewer boundary
    // (fail-closed). Only a client caller carries the seat onto the data path:
    // platform staff operate as the owner already.
    if (!site && (principal.userId || principal.email)) {
      try { seated = await resolveMemberSite(principal); } catch (e) { if (e instanceof ReadFailed) throw e; /* anything else fails closed to no_site */ }
    }
  }
  // Review of PR 711 (S1): a site found as the caller's own (the row rules) that is a studio's home opens as its owner
  // only for an active Owner of that studio; anyone else, a demoted or removed owner of record say, gets their team
  // role's seat there, or nothing. Before APPLY-0610 a home can't be told, and nothing changes.
  if (site && !seated && !scope && !homeMine) {
    const { studioOfHome } = await import('./studio_home.ts');
    const h = await studioOfHome(site.id);
    if (!h.ok) throw new ReadFailed('your studio’s own site');
    if (h.studio) {
      const mine = await studioMember({ jwt, studioWant: h.studio.id }, { stopOnFail: true });   // their membership of that studio
      if (!mine || mine.role !== 'owner') {
        const role = mine ? homeSeatRole(mine.role) : null;
        if (!role) return { ok: false, status: 403, error: 'not_on_team', message: `This is ${h.studio.name}’s own site. It opens for its Owners, Admins and Account managers, and you’re not one of them now.`, scoped: false, reason: 'not_on_team' };
        seated = { site, member: { site_id: site.id, role, can_publish: false, via: 'studio' } };
      }
    }
  }
  // privacy-r10: a seat given on a studio's home (783a) to someone on that studio's team follows their team role there,
  // as the plan says the team role wins on the home after 783d: Co-owner or Staff by role, else nothing. Someone who
  // isn't on the team (a bookkeeper, say) keeps the seat they were given. A check that can't be read stops here.
  if (seated && seated.member && !seated.member.via && !scope) {
    const { studioOfHome } = await import('./studio_home.ts');
    const h = await studioOfHome(seated.site.id);
    if (!h.ok) throw new ReadFailed('your studio’s own site');
    if (h.studio) {
      const mate = await studioMember({ jwt, studioWant: h.studio.id }, { stopOnFail: true });
      if (mate) {
        const role = homeSeatRole(mate.role);
        if (!role) return { ok: false, status: 403, error: 'not_on_team', message: `This is ${h.studio.name}’s own site. Your role on its team doesn’t open it.`, scoped: false, reason: 'not_on_team' };
        seated = { site: seated.site, member: { site_id: seated.site.id, role, can_publish: false, via: 'studio' } };
      }
    }
  }
  let member: Seat['member'] = null;
  if (seated) {
    site = seated.site;
    if (principal.kind === 'client' || seated.member?.via === 'studio') member = seated.member;   // 783d: platform staff on a studio's team too
  }
  if (!site) return { ok: false, status: 404, error: 'no_site', message: 'No Presence site is set up for this account yet.', scoped: false, reason: 'no_site' };
  // the plan and the role, read once here and handed to the request's own memos
  const ent = await entitlementFor(principal, site.client_id);
  // Always resolved, because this also learns a member's user_id on first sight. But the
  // seat that admitted them outranks the answer: resolveSiteRole says business_owner after
  // a failed read, a default meant for the site's owner.
  const resolved = await resolveSiteRole(jwt, site.id, principal.kind);
  const siteRole = member?.site_id === site.id ? member.role : resolved;
  return { ok: true, seat: { site, scopedName, scope, agencyId, member, siteRole, ent } };
}

/** The remembered seat with its site row as it is now; a seat whose site row is gone
 *  (deleted since) is no seat. */
async function withSiteNow(answer: SeatAnswer & { ok: true }): Promise<SeatAnswer> {
  const r = await svc(`presence_sites?id=eq.${answer.seat.site.id}&select=${SITE_COLS}&limit=1`).catch(() => null);
  const row = r && r.ok && Array.isArray(r.json) ? (r.json[0] as SiteRow | undefined) : undefined;
  if (!row) return { ok: false, status: 404, error: 'no_site', message: 'No Presence site is set up for this account yet.', scoped: false, reason: 'no_site' };
  return { ok: true, seat: { ...answer.seat, site: row } };
}

/** The seat for this request: worked out, or remembered. `shared` says it was remembered
 *  or shared with a request already looking it up, in which case the studio's visit inside
 *  a client has not yet been recorded for THIS request. */
export async function resolveSeat(jwt: string, principal: Principal, scopeReq: string | null, audit: AuditCtx): Promise<SeatAnswer> {
  const key = `${jwt}|${scopeReq || ''}|${principal.kind}|${principal.studioWant || ''}`;   // builder 784a: and the studio asked for, so two studios never share a kept seat
  const now = Date.now();
  const epoch = authEpoch();
  const hit = kept.get(key);
  if (hit && hit.epoch === epoch && now - hit.at < WHO_ASKS_TTL_MS) {
    // a lookup still in flight hands over its own fresh row; a remembered one reads the row now
    const inFlight = !hit.done;
    const kept_ = await hit.p;
    const answer: SeatAnswer = kept_.ok && !inFlight ? await withSiteNow(kept_) : kept_;
    if (answer.ok || kept_.ok === answer.ok) {
      if (scopeReq) recordScopedVisit(audit, answer.ok ? answer.seat.agencyId : null, scopeReq, answer.ok ? answer.seat.scopedName || '' : '', answer.ok ? 'ok' : answer.reason);
      return answer;
    }
    kept.delete(key);   // the site is gone since: work the seat out again, as a fresh request would
  }
  const p = lookupSeat(jwt, principal, scopeReq, audit);
  const entry = { at: now, epoch, p, done: false };
  kept.set(key, entry);
  let answer: SeatAnswer;
  // Round eight (Dec 13 review, L10 #1): a lookup that threw is forgotten at once. Kept, it
  // failed every request with this sign-in for a minute without asking the database again.
  try { answer = await p; }
  catch (e) { if (kept.get(key)?.p === p) kept.delete(key); throw e; }
  finally { entry.done = true; }
  if (!answer.ok) { if (kept.get(key)?.p === p) kept.delete(key); return answer; }
  if (kept.size > MAX_KEPT) {
    for (const [k, v] of kept) { if (now - v.at >= WHO_ASKS_TTL_MS) kept.delete(k); }
    if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value as string);
  }
  return answer;
}
