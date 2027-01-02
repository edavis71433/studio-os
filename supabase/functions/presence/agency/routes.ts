// ── The /agency router (M13) — orchestration over the frozen platform ───────
// Every handler: membership resolved (fail-closed) → role capability check →
// operations fenced to the agency's OWN linked sites → dispatch EXISTING
// per-site engines / read EXISTING rows. Nothing here has a power that a
// single-site route lacks; nothing bypasses client ownership (drafts and
// plans still wait on the client; publishing runs the one frozen pipeline).
import { gathers, needsKey, needsRuns, needsTotals } from './kept_needs.ts';   // builder item 761: the router forgets them without loading this file
export { forgetKeptNeeds, keepNeedsTotal, keptStudioNeedsTotal, NEEDS_TOTAL_KEEP_MS, NEEDS_TOTAL_TTL_MS } from './kept_needs.ts';
import { appBase } from '../../_shared/app_url.ts';   // builder item 388: every link starts at the app's address
import { json } from '../../_shared/http.ts';
import { isReadFailed, svc, svcPages, svcCount, savedAfterAll } from '../lib/db.ts';
import { readStudioCounts } from '../lib/studio_counts.ts';   // sales item 231: one count of customers, one of sites
import { readWaitingBookings, WAITING_ENQUIRY_QUERY } from '../lib/client_site_needs.ts';   // builder items 516, 517: a client site's bookings waiting for a yes and enquiries waiting for a reply, the one rule
/** Builder item 411: every row, paged, in the shape of one svc() answer ([] when a page failed). */
const allRows = async (path: string, order: string): Promise<{ ok: boolean; json: unknown[] }> => { const r = await svcPages(path, order).catch(() => null); return r ? { ok: true, json: r.rows } : { ok: false, json: [] }; };
import { draftChangesOnly } from '../lib/provenance.ts';
import { noticeTier, stalePublishedNotices } from '../lib/inbox_feed.ts';
import { can, agencySiteIds, STUDIO_ROLE_WORDS, homeReach } from './auth.ts';
import { buildPortfolio, filterPortfolio, buildQueues, buildPatterns } from './portfolio.ts';
import { planWords } from '../commerce/catalog.ts';   // builder item 426
// round ten (home-r10): the list builder (agency/needs_you.ts, 66 kB) loads when Home's list or a snooze is asked for,
// not at every wake; Sites and Health take their dates from agency/needs_dates.ts
const needsYouMod = () => import('./needs_you.ts');
import { readStudioSiteEnquiries } from './site_enquiries.ts';   // builder item 562: the client sites' enquiries, whatever their state (sales item 206: read side by side)
import { clearNotice } from '../lib/notice.ts';
import { DEPOSIT_HELD } from '../lib/deal_stages.ts';   // sales item 541
import { healSupportOwners, supportActivity } from '../lib/service_bridge.ts';
import { buildPortalFeed, noticeHrefFor } from '../routes/workspace.ts';
import { resolveSite, SITE_COLS } from '../lib/site.ts';
import type { AgencyMember, AgencyRole } from './auth.ts';
import type { PortfolioInput } from './portfolio.ts';
import type { KitPayload } from '../lib/kits.ts';
import { kitFromSite, applyKitTo, copyStopAnswer, layoutFromSite, setupFromSite, leftOf, noteCopies, copyBegan } from './kit_io.ts';
import { layoutCounts } from '../lib/site_layout.ts';
import { setupSummary, formsOf } from '../lib/kit_setup.ts';   // builder item 512
import { lazyRoutes } from '../lib/lazy.ts';
import { removeTemplatePhotos } from '../lib/media.ts';
import { handleAgencySites } from './sites.ts';
import { roomOf, roomFullMessage, addsToRoom, studioList, studioRows, isSiteRow, roomNearWords, ROOM_LIMIT_MIN, ROOM_LIMIT_MAX } from '../lib/site_room.ts';
import { handleSiteFolders } from './site_folders.ts';   // builder list item 176
import { handleSavedPages } from './saved_pages.ts';   // builder list item 216
import { handleUpdateTemplates } from './update_templates.ts';   // builder list item 221
import { handleClientTools } from './client_tools.ts';
import { handleSiteNumbers } from './site_numbers.ts';
import { handleUsage } from './usage.ts';
import { studioZone } from '../lib/studio_clock.ts';   // builder item 647
import { callerOffsetMinutes } from '../lib/sales_lifecycle.ts';   // builder item 853: loaded here already, by lib/kit_setup.ts
import { netlifyConfigured } from '../lib/netlify.ts';   // builder item 358: the hosting account on platform staff's list
import { readHostCredits, type HostCredits } from '../lib/host_credits.ts';   // builder item 448: its credits used, counted at the host
import { handleAgencyChangeLog } from '../routes/change_log.ts';
import { HIDEABLE_SECTIONS, normalizeHidden } from '../lib/navigation.ts';
import { readReservedJson, readReservedJsonOrThrow, writeReservedJson, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { cleanSlug, slugRefusal, portalAddressOf } from '../lib/portal_slug.ts';   // builder item 350
import { readNotify, normalizeNotify, prefFor, quietSites, applyNotifyChange, pickFlags, isSiteId, foldNews } from '../lib/site_notify.ts';
import { rowElsewhere, type RecordedAddress } from '../lib/portal_address.ts';
import { normalizePortal, pickStudioChange, applyStudioChange, pickClientChange, applyClientChange, resolveOff, forgetPortalOff, isSiteId as isPortalSiteId, PORTAL_PARTS, PART_WORDS, HOME_CARDS, CARD_WORDS, WELCOME_MAX } from '../lib/portal_settings.ts';
import { sendInviteLink } from '../lib/workspace.ts';
import { emailMatch, isUniqueViolation } from '../lib/contact_email.ts';
import { brandFromKit } from '../lib/email_brand.ts';
import { partLost, partNeeded } from '../lib/part_lost.ts';
import '../industry/compose.ts';   // fills industry/registry.ts's list as it loads: the engines brought it in until they loaded late (builder item 761)
import { computeReadiness } from '../routes/monitor.ts';
import { handlePublish } from '../routes/publish.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
// ── L5.7: orchestrate Enterprise + the Approved-Plan tables (never duplicate) ──
import { getOrganization, listLocations, saveOrgOperation, decideOrgOperation } from '../enterprise/store.ts';
import { planOrgOperation } from '../enterprise/rollout.ts';
import { ORG_OPS } from '../enterprise/contract.ts';
import type { OrgOp } from '../enterprise/contract.ts';
import { crossOrgRollup, approvalQueue, crossClientSummary } from './orchestrate.ts';
import type { PendingPlan } from './orchestrate.ts';
import { resolveIndustryKey } from '../industry/registry.ts';
import { loadCustomerNames } from '../lib/customer_names.ts';
import { isCustomerOfStudio, claimPortfolioSite } from '../lib/connect_requests.ts';
import { UUID_LOWER_RE as UUID_RE } from '../lib/uuid.ts';
const { handleKitSend, sitesFromTemplate } = lazyRoutes(() => import('./kit_send.ts'));   // builder item 512, part two: loaded when a studio opens Templates or presses one of its buttons

const forbid = (cors: Record<string, string>) => json({ error: 'forbidden', message: 'Your role doesn’t include this.' }, 403, cors);

async function loadSites(ids: string[]): Promise<SiteRow[]> {
  if (!ids.length) return [];
  const r = await svc(`presence_sites?id=in.(${ids.join(',')})&select=${SITE_COLS}`);
  return r.json ?? [];
}

/* ── the fixed-cost gather: one batched query per table, any client count ──
 *  Exported so Analytics (AN-7) composes the SAME portfolio rollup — no duplicate aggregation. */
export async function gather(agencyId: string, nowIso: string): Promise<PortfolioInput> {
  // builder item 615: portal_only (0394) marks a workspace made only for a customer's portal. Item 605:
  // 0394 is applied, so there is no second, narrower read; a failed read says so instead of a half list
  const LINK_COLS = 'site_id,status,tags,owner_email,assigned,notes,onboarded_at';
  const linksQ = await svc(`presence_agency_clients?agency_id=eq.${agencyId}&select=${LINK_COLS},portal_only,studio_own&limit=1000`);   // studio_own: builder item 629 (0650), the studio's own site
  if (!linksQ.ok || !Array.isArray(linksQ.json)) throw new Error('your client list couldn’t be read just now. Try again in a moment');
  const links = linksQ.json as PortfolioInput['links'];
  const ids = links.map((l) => l.site_id);
  if (!ids.length) {
    return { sites: [], links: [], clientNames: {}, moments: [], evidence: [], opportunities: [], plans: [], drafts: [], connections: [], reviewReports: [], brandReports: [], lastChange: {}, nowIso };
  }
  const IN = `site_id=in.(${ids.join(',')})`;
  // Speed (final pass, Nov 8: batch B): the customer-links read rides this first
  // wave, and the three reads that wait on it (the latest runs' evidence, the
  // client names, their billing) go side by side — six waits became four.
  const SITE_FACTS_BASE = 'id,client_id,edition,status,last_published_at,offline_at,uptime_fail_streak,custom_domain,domain_registrar,domain_expires_at,cert_expires_at,cert_pending_since,domain_serving,domain_statuses';   // offline_at + uptime_fail_streak: item 458, the one live rule's two facts; cert_*: item 134 (0149); domain_serving (0153); domain_statuses: item 162 (0162)
  const SITE_FACTS = `${SITE_FACTS_BASE},cert_blocked_by,forward_checks`;   // builder item 553 (0355): the record that keeps a padlock off, and each forwarding domain
  const [sitesQ0, momQ, oppQ, planQ, draftQ, connQ, revQ, brandQ, runQ, leadsQ, noticesQ, filesQ, slQ] = await Promise.all([
    svc(`presence_sites?id=in.(${ids.join(',')})&select=${SITE_FACTS},last_change_at&limit=1000`),   // last_change_at: item 209 (0206)
    svc(`presence_moments?${IN}&status=eq.active&select=site_id,moment_key,moment_type,headline&limit=1000`),
    svc(`presence_growth_opportunities?${IN}&status=eq.open&select=site_id,area,opportunity,timing_ends,created_at&limit=1000`),
    svc(`presence_infra_plans?${IN}&status=in.(proposed,approved)&select=site_id,kind,title,status&limit=1000`),
    svc(`presence_ai_drafts?${IN}&status=eq.proposed&select=site_id,kind,status,created_at&limit=1000`),
    svc(`presence_monitor_connections?${IN}&select=site_id,status,readiness,domain,url&limit=1000`),
    svc(`presence_ai_reviews?${IN}&status=eq.open&select=site_id,status,open_count&limit=1000`),
    svc(`presence_brand_reports?${IN}&status=eq.open&select=site_id,status,open_count&limit=1000`),
    svc(`presence_evidence_runs?${IN}&finished_at=not.is.null&error_text=is.null&select=id,site_id,started_at&order=started_at.desc&limit=500`),
    // builder item 411: every waiting lead, notice and pending file, a page at a time (limit=2000 quietly got 1,000)
    allRows(`presence_form_submissions?${IN}&${WAITING_ENQUIRY_QUERY}&select=id,site_id,name,email,form_kind,created_at`, 'created_at'),   // Section 3: leads waiting (+ who/when for Needs you); item 517: the one rule's read
    allRows(`presence_plan_notices?${IN}&status=eq.active&select=id,site_id,kind,period,headline,body,created_at`, 'created_at'),   // Section 3: attention + billing; item 47: the words too, for the bell's news per site
    allRows(`presence_media?${IN}&asset_status=eq.pending&deleted_at=is.null&select=site_id,metadata`, 'id'), // DAM-2: files awaiting approval
    svc(`presence_service_links?customer_site_id=in.(${ids.join(',')})&status=eq.active&select=agency_site_id,customer_site_id,customer_client_id&limit=1000`).catch(() => ({ ok: false, json: [] as unknown[] })),   // item 49: whose customer each site is
  ]);
  const filesPending: Record<string, number> = {};
  for (const m of ((filesQ.json ?? []) as Array<{ site_id: string; metadata: any }>)) {
    if ((m.metadata || {}).pending_replace) filesPending[m.site_id] = (filesPending[m.site_id] || 0) + 1;
  }
  // Item 209 (review file 06, finding 86): each site keeps the time of its own latest
  // change (0206, kept by a trigger on the change history). The newest 1,000 changes
  // across every client used to stand in for it, so while one site was busy a quieter
  // one dropped out and stopped showing its unpublished changes. Before 0206 that read
  // is refused: the sites are read without it, and the newest changes as before. Builder item
  // 553: so is a read before 0355, so the fallback leaves out its two columns too.
  let sitesQ = sitesQ0;
  const lastChange: Record<string, string> = {};
  if (sitesQ0.ok) {
    for (const s of (sitesQ0.json ?? []) as Array<{ id: string; last_change_at?: string | null }>) if (s.last_change_at) lastChange[s.id] = s.last_change_at;
  } else {
    const [old, evtQ] = await Promise.all([
      svc(`presence_sites?id=in.(${ids.join(',')})&select=${SITE_FACTS_BASE}&limit=1000`),
      svc(`presence_change_events?${IN}&${draftChangesOnly()}&select=site_id,created_at&order=created_at.desc&limit=1000`),
    ]);
    sitesQ = old;
    for (const e of (evtQ.json ?? []) as Array<{ site_id: string; created_at: string }>) {
      if (!lastChange[e.site_id]) lastChange[e.site_id] = e.created_at;
    }
  }
  // latest run per site (reduce, not re-query)
  const latestRun: Record<string, string> = {};
  for (const r of (runQ.json ?? []) as Array<{ id: string; site_id: string }>) {
    if (!latestRun[r.site_id]) latestRun[r.site_id] = r.id;
  }
  if ((runQ.json ?? []).length >= 500) await (await import('./latest_checks.ts')).reachQuietSites(ids, latestRun);   // builder item 957: a quiet site's lies behind the busy ones'
  const runIds = Object.values(latestRun);
  const runToSite = Object.fromEntries(Object.entries(latestRun).map(([s, r]) => [r, s]));
  // builder item 945: a website on its own host is where the one rule says, on its card or on the customer's record, for Home, Sites and Domains alike
  const conns = (Array.isArray(connQ.json) ? connQ.json : []) as Array<PortfolioInput['connections'][0] & RecordedAddress>, recorded = new Map(conns.map((c) => [c.site_id, c]));
  const sites = ((sitesQ.json ?? []) as Array<PortfolioInput['sites'][0] & { client_id: string }>).map((s) => (s.edition === 'monitor' && s.status !== 'archived' && s.status !== 'deleting' ? rowElsewhere(s, recorded.get(s.id)) : s));
  const clientIds = [...new Set(sites.map((s) => s.client_id))];
  const [evQ, namesQ, entQ] = await Promise.all([
    runIds.length ? allRows(`presence_evidence?run_id=in.(${runIds.join(',')})&severity=in.(critical,warning)&select=run_id,type,severity,human`, 'id') : Promise.resolve({ json: [] as unknown[] }),
    clientIds.length ? svc(`clients?id=in.(${clientIds.join(',')})&select=id,name&limit=1000`) : Promise.resolve({ json: [] as unknown[] }),
    // Section 3: authoritative billing status per client → mapped to each of their sites (one query, fixed cost).
    clientIds.length ? svc(`presence_entitlements?client_id=in.(${clientIds.join(',')})&product=eq.presence&select=client_id,plan,status&limit=1000`) : Promise.resolve({ json: [] as unknown[] }),
  ]);
  const nameByClient = Object.fromEntries(((namesQ.json ?? []) as Array<{ id: string; name: string }>).map((c) => [c.id, c.name]));
  // Sales review item 49 (the rest, Nov 8): Home's Needs you, its roster and
  // Analytics lead with the business too — the same reader Customers and the
  // record use, on the studio site each customer is linked to. Best-effort: a
  // failed read leaves the stored names.
  const bizBySite: Record<string, string> = {};
  try {
    const sl = (Array.isArray(slQ.json) ? slQ.json : []) as Array<{ agency_site_id: string; customer_site_id: string; customer_client_id: string }>;
    const byStudio = new Map<string, typeof sl>();
    for (const l of sl) if (l.agency_site_id && l.customer_site_id && l.customer_client_id) byStudio.set(String(l.agency_site_id), [...(byStudio.get(String(l.agency_site_id)) || []), l]);
    // each studio's names side by side, applied in the same order as before (the first studio's name wins)
    const studios = [...byStudio];
    const named = await Promise.all(studios.map(([studioSite, ls]) => loadCustomerNames(studioSite, ls.map((l) => ({ clientId: String(l.customer_client_id), clientName: nameByClient[String(l.customer_client_id)], customerSiteId: String(l.customer_site_id) })))
      .catch(() => ({} as Awaited<ReturnType<typeof loadCustomerNames>>))));
    studios.forEach(([, ls], i) => { for (const l of ls) { const n = named[i][String(l.customer_client_id)]; if (n && n.name && !bizBySite[String(l.customer_site_id)]) bizBySite[String(l.customer_site_id)] = n.name; } });
  } catch { /* the stored names stand */ }
  const statusByClient = Object.fromEntries(((entQ.json ?? []) as Array<{ client_id: string; status: string }>).map((e) => [e.client_id, e.status]));
  const billingBySite = Object.fromEntries(sites.map((s) => [s.id, statusByClient[s.client_id] || 'active']));
  // builder item 426: each site's plan in the words Sites uses, from the same read (no row is
  // "No plan on file", as on Sites); a failed read leaves null, which Analytics shows as a dash
  const entRows = Array.isArray(entQ.json) ? entQ.json as Array<{ client_id: string; plan?: string | null }> : null;
  const planByClient = new Map((entRows || []).map((e) => [e.client_id, String(e.plan || '')]));
  const planWordsBySite = Object.fromEntries(sites.map((s) => [s.id, entRows ? (planByClient.get(s.client_id) ? planWords(planByClient.get(s.client_id)) : 'No plan on file') : null]));
  return {
    sites, links,
    clientNames: Object.fromEntries(sites.map((s) => [s.id, bizBySite[s.id] || nameByClient[s.client_id] || ''])),
    moments: ((momQ.json ?? []) as Array<{ site_id: string; moment_key: string; moment_type: string; headline: string }>)
      .map((m) => ({ site_id: m.site_id, moment_key: m.moment_key, type: m.moment_type, headline: m.headline })),
    evidence: ((evQ.json ?? []) as Array<{ run_id: string; type: string; severity: string; human: string }>)
      .map((e) => ({ site_id: runToSite[e.run_id], type: e.type, severity: e.severity, human: e.human })).filter((e) => e.site_id),
    opportunities: oppQ.json ?? [], plans: planQ.json ?? [], drafts: draftQ.json ?? [],
    connections: conns, reviewReports: revQ.json ?? [], brandReports: brandQ.json ?? [],
    leads: ((leadsQ.json ?? []) as Array<{ site_id: string }>).map((l) => ({ site_id: l.site_id })),
    enquiries: (leadsQ.json ?? []) as PortfolioInput['enquiries'],
    notices: (noticesQ.json ?? []) as Array<{ id?: string; site_id: string; kind: string; period?: string; headline?: string; body?: string; created_at?: string }>,
    filesPending, ...(connQ.ok ? {} : { addressesUnread: true }),
    billingBySite, planWordsBySite,
    lastChange, nowIso,
  };
}

// ── One gather for requests that arrive together (final pass, Nov 8: batch B) ──
// Home asks for the portfolio, the archived portfolio and Needs you at the same
// moment, and each ran the whole gather (≈170 reads cold). Calls for one agency
// within GATHER_SHARE_MS share one gather. The result is only ever read, never
// changed; any agency write forgets it, and a failed gather isn't kept.
export const GATHER_SHARE_MS = 2_000;
export function sharedGather(agencyId: string, nowIso: string): Promise<PortfolioInput> {
  const hit = gathers.get(agencyId);
  if (hit && Date.now() - hit.at < GATHER_SHARE_MS) return hit.p;
  const p = gather(agencyId, nowIso);
  gathers.set(agencyId, { at: Date.now(), p });
  p.catch(() => { if (gathers.get(agencyId)?.p === p) gathers.delete(agencyId); });
  return p;
}
/** Forget what this agency's reads are sharing — after any write. */
export function forgetAgencyReads(agencyId: string): void {
  gathers.delete(agencyId);
  for (const k of [...needsRuns.keys()]) if (k.startsWith(agencyId + ':')) needsRuns.delete(k);
}

// builder list items 236 and 232: the portal's address (the one the invite email carries), the
// clients a studio looks after in name order, and when each last got a sign-in link (two minutes apart)
// builder item 350: the short address when the studio chose a name (lib/portal_slug.ts), else the long one;
// on the app's own address (item 388)
const portalAddress = (studioSiteId: string, slug?: string | null) => portalAddressOf(appBase(), studioSiteId, slug);
async function portalSlugOf(siteId: string): Promise<string | null> {
  const r = await svc(`presence_sites?id=eq.${siteId}&select=portal_slug&limit=1`).catch(() => ({ ok: false, json: null }));
  return r.ok && Array.isArray(r.json) ? (r.json[0]?.portal_slug ?? null) : null;   // pre-0254: no column, no name
}
// builder item 629: never the studio's own site, so it is in no portal list and gets no invite
const activeClientsOf = (input: { links: Array<{ site_id: string; status: string; studio_own?: boolean | null }>; clientNames: Record<string, string> }) => input.links.filter((l) => l.status === 'active' && l.studio_own !== true)
  .map((l) => ({ site_id: l.site_id, name: input.clientNames[l.site_id] || 'A client' }))
  .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
/** Builder 782 (and the team invite): the one email that invites someone to the studio's team. */
async function sendTeamInvite(member: AgencyMember, email: string, role: string): Promise<boolean> {
  const agencyName = String(member.branding?.display_name || member.agency_name || 'your agency');
  const agencyNameHtml = agencyName.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  const roleWords = STUDIO_ROLE_WORDS[role as AgencyRole];   // builder item 220: the role in one sentence
  return await sendInviteLink(email, {
    subject: `You’ve been invited to join ${agencyName}`,
    intro: `You’ve been invited to join the <strong>${agencyNameHtml}</strong> team${roleWords ? ` as ${roleWords.name}` : ''}.`,
    role: roleWords ? { title: `What a ${roleWords.name} can see`, lines: [roleWords.you] } : undefined,
    brand: brandFromKit({ primary: String(member.branding?.color_accent || '') }, agencyName),
    next: '/agency.html',
  }).catch(() => false);
}

// Review of PR 705, M3: the studio's own site, found from its Owner row (lib/studio_home.ts since builder 783a).
// Builder 783b: loaded when first needed, not at every wake (tests/presence/cold_start_size_505_test.mjs).
export async function studioOwnSite(agencyId: string) { return (await import('../lib/studio_home.ts')).studioOwnSite(agencyId); }

/** Builder 781: the seats a teammate holds on this studio's sites: its own site (`own`) and every client
 *  site on its list, whatever the site's state. { ok: false } when a read failed (never "none"). */
export async function studioSeatsOf(agencyId: string, own: { id: string } | null, who: { email?: string | null; user_id?: string | null }): Promise<{ ok: true; ids: string[]; siteIds: string[]; clientSites: number; ownSite: boolean } | { ok: false }> {
  const listed = await svc(`presence_agency_clients?agency_id=eq.${agencyId}&select=site_id&limit=1000`).catch(() => null);
  if (!listed || !listed.ok || !Array.isArray(listed.json)) return { ok: false };
  const sites = [...new Set([...(listed.json as Array<{ site_id: string }>).map((r) => String(r.site_id)), ...(own ? [String(own.id)] : [])].filter((x) => UUID_RE.test(x)))];
  const { seatFilter } = await import('../lib/workspace.ts');
  const or = seatFilter({ userId: who.user_id && UUID_RE.test(String(who.user_id)) ? String(who.user_id) : null, email: String(who.email || '').toLowerCase() || null });
  const out = { ok: true as const, ids: [] as string[], siteIds: [] as string[], clientSites: 0, ownSite: false };
  if (!sites.length || !or) return out;
  for (let i = 0; i < sites.length; i += 100) {
    const q = await svc(`presence_site_members?site_id=in.(${sites.slice(i, i + 100).join(',')})&status=neq.revoked&${or}&select=id,site_id&limit=1000`).catch(() => null);
    if (!q || !q.ok || !Array.isArray(q.json)) return { ok: false };
    for (const r of q.json as Array<{ id: string; site_id: string }>) {
      out.ids.push(String(r.id)); out.siteIds.push(String(r.site_id));
      if (own && String(r.site_id) === String(own.id)) out.ownSite = true; else out.clientSites++;
    }
  }
  return out;
}

const SIGN_IN_LINK_SENT = new Map<string, number>();
/** Builder 694: one sign-in link to a client every two minutes, kept in the change log under this line. */
export const SIGN_IN_LINK_GAP_MS = 2 * 60_000, SIGN_IN_LINK_LINE = 'Sign-in link sent to';
/** Builder 694 (review L02 #19c): was a sign-in link sent to this client in the last two minutes? The
 *  gap lived in one worker's memory, so a second worker or a restart forgot it. It is the change log's
 *  "Sign-in link sent to" line on the studio's own site now, which every worker reads; this worker's
 *  memory still counts, and stands in when that read fails. */
export async function signInLinkTooSoon(ownSiteId: string, clientSiteId: string, nowIso: string): Promise<boolean> {
  const last = SIGN_IN_LINK_SENT.get(clientSiteId);
  const mem = !!(last && Date.parse(nowIso) - last < SIGN_IN_LINK_GAP_MS);
  const since = new Date(Date.parse(nowIso) - SIGN_IN_LINK_GAP_MS).toISOString();
  const logged = await svc(`presence_change_events?site_id=eq.${ownSiteId}&entity_type=eq.site&entity_id=eq.${clientSiteId}&summary=like.${encodeURIComponent(SIGN_IN_LINK_LINE + '*')}&created_at=gt.${encodeURIComponent(since)}&select=id&limit=1`).catch(() => null);
  return mem || !!(logged && logged.ok && Array.isArray(logged.json) && logged.json.length);
}
/** Written only after the email went, so a send that failed never makes them wait. */
export async function noteSignInLink(ownSiteId: string, clientSiteId: string, name: string, email: string, principal: Principal, nowIso: string): Promise<void> {
  SIGN_IN_LINK_SENT.set(clientSiteId, Date.parse(nowIso));
  if (SIGN_IN_LINK_SENT.size > 2000) SIGN_IN_LINK_SENT.clear();
  const { writeChangeEvent } = await import('../lib/provenance.ts');
  const { maskEmail } = await import('../../_shared/email_infra.ts');
  await writeChangeEvent({ siteId: ownSiteId, entityType: 'site', entityId: clientSiteId, action: 'update', summary: `${SIGN_IN_LINK_LINE} ${name || 'a client'} (${maskEmail(email)})`, principal, provenance: 'human' }).catch(() => false);
}
/** Tests: a second worker, which never saw this one's sends. */
export function forgetSignInLinks(): void { SIGN_IN_LINK_SENT.clear(); }

export async function handleAgency(req: Request, route: string, method: string, member: AgencyMember, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (method !== 'GET') forgetAgencyReads(member.agency_id);
  try {
    return await handleAgencyInner(req, route, method, member, principal, cors);
  } catch (e) {
    if (isReadFailed(e)) return json({ error: 'read_failed', message: 'We couldn’t read everything just now, so this stopped. Try again in a moment.' }, 502, cors);
    // honest failure, never a bare 500: nothing was half-done downstream
    return json({ error: 'agency_failed', message: `That didn’t come through: ${(e as Error)?.message?.slice(0, 200) || 'unknown error'}` }, 502, cors);
  }
}

async function handleAgencyInner(req: Request, route: string, method: string, member: AgencyMember, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const now = new Date().toISOString();
  const body = async () => { try { return await req.json(); } catch { return {}; } };

  // ── who am I ──
  if (route === '/agency/me' && method === 'GET') {
    // email + member_id: the Team section needs to know which row is YOURS (no
    // controls on yourself). The server guard below is the law; this is the hint.
    // Builder 783b: ?home=1 adds the studio's home and whether it opens for the person asking (Sharing &
    // access offers it only then): `mine` when their sign-in owns it, `seat` their seat's role there.
    const q = new URL(req.url).searchParams;
    const home = q.get('home') === '1' ? await import('../lib/studio_home.ts').then((m) => m.homeFor(member, req.headers.get('x-dds-user-jwt') || '', principal)).catch(() => null) : undefined;
    // builder 784a: ?studios=1 adds the studios this person works in, for Switch studio (two or more; else [])
    const studios = q.get('studios') === '1' ? await import('../lib/studio_home.ts').then((m) => m.studiosOf(req.headers.get('x-dds-user-jwt') || '', member.agency_id)).catch(() => []) : undefined;
    // builder 935: ?name=1 adds the name on their own seat, so the set-password page can say whose password it sets ("" when none is known)
    const name = q.get('name') === '1' ? await svc(`presence_agency_members?id=eq.${member.member_id}&select=display_name&limit=1`).then((r) => String((r.ok && Array.isArray(r.json) && r.json[0]?.display_name) || '').trim()).catch(() => '') : undefined;
    // review of PR 719, S7: `reach` (783c), so a page says "on Home's list" only where Home lists it
    return json({ data: { agency: member.agency_name, agency_id: member.agency_id, role: member.role, reach: homeReach(member.role), plan: member.plan, branding: member.branding, email: member.email, member_id: member.member_id, ...(home !== undefined ? { home } : {}), ...(studios !== undefined ? { studios } : {}), ...(name !== undefined ? { name } : {}) } }, 200, cors);
  }

  // ── item 54: the menu areas this studio hides (Settings › Your menu). Kept once per
  //    studio on its own site; every member sees the same menu. Nothing is deleted: a
  //    hidden area keeps its page, its buttons elsewhere and its ⌘K entry. ──
  if (route === '/agency/nav' && (method === 'GET' || method === 'PUT')) {
    // builder 783d (plan 2.7, 6; decision 9): hiding menu areas for everyone is the Owners' and Admins' (manage_branding)
    if (!can(member.role, method === 'GET' ? 'read' : 'manage_branding')) return forbid(cors);
    const own = await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member);
    if (!own) return json({ error: 'no_studio_site', message: 'Your menu is kept on your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
    if (method === 'PUT') {
      let b: { hidden?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
      if (!Array.isArray(b.hidden)) return json({ error: 'bad_request', message: 'Say which areas to hide, as a list.' }, 400, cors);
      const hidden = normalizeHidden(b.hidden);
      if (!(await writeReservedJson(own.id, RESERVED_NAMES.navHidden, { hidden }, member.email))) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
      return json({ data: { hidden, choices: HIDEABLE_SECTIONS, can_edit: true } }, 200, cors);
    }
    // bug hunt C4: a failed read is not "nothing hidden" — Settings showed every area on,
    // and the next switch saved that over the real list. The page leaves the card away.
    let stored: unknown;
    try { stored = await readReservedJsonOrThrow(own.id, RESERVED_NAMES.navHidden); }
    catch { return json({ error: 'read_failed', message: 'Your menu couldn’t load just now.' }, 502, cors); }
    // C16: the page shows the switches by the same rule this PUT keeps (manage_branding since 783d)
    return json({ data: { hidden: normalizeHidden(stored), choices: HIDEABLE_SECTIONS, can_edit: can(member.role, 'manage_branding') } }, 200, cors);   // privacy-r10 (C): as the PUT asks
  }

  // ── builder list item 126: one notifications switch per client site, with a Dashboard
  //    channel and an Email channel. Kept once per studio on its own site, like the menu.
  //    GET lists every client site with what the studio hears about it; PUT changes one. ──
  if (route === '/agency/notify' && method === 'GET') {
    // privacy-r10 (L3): the studio's choices per client site are for the roles that reach its whole book (plan 2.4)
    if (!can(member.role, 'read') || homeReach(member.role) !== 'full') return forbid(cors);
    const own = await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member);
    if (!own) return json({ error: 'no_studio_site', message: 'Notifications are kept on your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
    let stored: unknown;
    try { stored = await readReservedJsonOrThrow(own.id, RESERVED_NAMES.siteNotify); }
    catch { return json({ error: 'read_failed', message: 'Your notification choices couldn’t load just now.' }, 502, cors); }   // never a list of switches that lies
    const store = normalizeNotify(stored);
    const input = await sharedGather(member.agency_id, now);
    const sites = input.links.filter((l) => l.status === 'active')
      .map((l) => ({ site_id: l.site_id, name: input.clientNames[l.site_id] || 'A client site', ...prefFor(store, l.site_id) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
    return json({ data: { sites, can_edit: can(member.role, 'manage_clients') } }, 200, cors);
  }
  {
    const nm = route.match(/^\/agency\/notify\/([^/]+)$/);
    if (nm && method === 'PUT') {
      if (!can(member.role, 'manage_clients')) return forbid(cors);
      const siteId = decodeURIComponent(nm[1]).toLowerCase();
      const change = pickFlags(await body());
      if (!isSiteId(siteId) || !Object.keys(change).length) return json({ error: 'bad_request', message: 'Say which site, and turn on or off its notifications, the bell, email, or telling the client when their site is down.' }, 400, cors);
      const own = await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member);
      if (!own) return json({ error: 'no_studio_site', message: 'Notifications are kept on your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
      const input = await sharedGather(member.agency_id, now);
      if (!input.links.some((l) => l.site_id === siteId && l.status === 'active')) return json({ error: 'not_found', message: 'That site isn’t one of your clients’.' }, 404, cors);
      const saved = await updateReservedJson(own.id, RESERVED_NAMES.siteNotify, (cur) => applyNotifyChange(normalizeNotify(cur), siteId, change), member.email);
      if (!saved) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
      return json({ data: { site_id: siteId, ...prefFor(saved, siteId) } }, 200, cors);
    }
  }

  // ── builder list items 229 and 233: what the studio's clients see in the portal, the
  //    welcome note and Home's cards. Kept once per studio on its own site, like the menu.
  //    GET answers the studio's choices and each client's own; PUT changes the studio's,
  //    PUT /agency/portal/clients/:site one client's. ──
  if (route === '/agency/portal' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    const own = await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member);
    if (!own) return json({ error: 'no_studio_site', message: 'Portal choices are kept on your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
    let stored: unknown;
    try { stored = await readReservedJsonOrThrow(own.id, RESERVED_NAMES.portalSettings); }
    catch { return json({ error: 'read_failed', message: 'Your portal choices couldn’t load just now.' }, 502, cors); }   // never switches that lie
    const ps = normalizePortal(stored);
    const input = await sharedGather(member.agency_id, now);
    const clients = activeClientsOf(input).map((c) => ({ ...c, choices: ps.clients[c.site_id] || {}, reminders: !ps.reminders_off.includes(c.site_id) }));   // item 336: whether we remind them
    return json({ data: { off: ps.off, welcome: ps.welcome, home_off: ps.home_off, signin: ps.signin, reply: ps.reply, look: ps.look, clients,
      parts: PORTAL_PARTS.map((k) => ({ key: k, label: PART_WORDS[k][0], sub: PART_WORDS[k][1] })),
      cards: HOME_CARDS.map((k) => ({ key: k, label: CARD_WORDS[k][0], sub: CARD_WORDS[k][1] })),
      welcome_max: WELCOME_MAX, can_edit: can(member.role, 'manage_clients') } }, 200, cors);
  }
  if (route === '/agency/portal' && method === 'PUT') {
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    const raw = await body();
    // builder item 350: the short name in the portal's address, its own write (presence_sites.portal_slug)
    if (raw && typeof raw === 'object' && 'slug' in (raw as Record<string, unknown>)) {
      const own = await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member);
      if (!own) return json({ error: 'no_studio_site', message: 'Your portal’s address belongs to your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
      const want = String((raw as Record<string, unknown>).slug ?? '').trim();
      const slug = want ? cleanSlug(want) : '';
      if (want && !slug) return json({ error: 'bad_slug', message: slugRefusal(want) }, 400, cors);
      const up = await svc(`presence_sites?id=eq.${own.id}&select=id,portal_slug`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ portal_slug: slug || null }) });
      if (up.status === 409) return json({ error: 'slug_taken', message: 'Another studio already uses that name. Try a different one.' }, 409, cors);
      if (up.status === 400) return json({ error: 'unavailable', message: 'Short names need a one-time database update first.' }, 503, cors);   // pre-0254
      if (!up.ok) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
      return json({ data: { slug, address: portalAddress(own.id, slug) } }, 200, cors);
    }
    const change = pickStudioChange(raw);
    if (!Object.keys(change).length) return json({ error: 'bad_request', message: 'Say which part or card to show or hide, the welcome note, a way to sign in, your reply time, or the portal’s look.' }, 400, cors);
    const own = await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member);
    if (!own) return json({ error: 'no_studio_site', message: 'Portal choices are kept on your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
    const saved = await updateReservedJson(own.id, RESERVED_NAMES.portalSettings, (cur) => applyStudioChange(normalizePortal(cur), change), member.email);
    if (!saved) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
    forgetPortalOff();
    return json({ data: { off: saved.off, welcome: saved.welcome, home_off: saved.home_off, signin: saved.signin, reply: saved.reply, look: saved.look } }, 200, cors);
  }
  {
    const pm = route.match(/^\/agency\/portal\/clients\/([^/]+)$/);
    if (pm && method === 'PUT') {
      if (!can(member.role, 'manage_clients')) return forbid(cors);
      const siteId = decodeURIComponent(pm[1]).toLowerCase();
      const change = pickClientChange(await body());
      if (!isPortalSiteId(siteId) || !change) return json({ error: 'bad_request', message: 'Say which client, and which part to show or hide for them.' }, 400, cors);
      const own = await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member);
      if (!own) return json({ error: 'no_studio_site', message: 'Portal choices are kept on your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
      const input = await sharedGather(member.agency_id, now);
      if (!input.links.some((l) => l.site_id === siteId && l.status === 'active')) return json({ error: 'not_found', message: 'That isn’t one of your clients.' }, 404, cors);
      const saved = await updateReservedJson(own.id, RESERVED_NAMES.portalSettings, (cur) => applyClientChange(normalizePortal(cur), siteId, change), member.email);
      if (!saved) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
      forgetPortalOff();
      return json({ data: { site_id: siteId, choices: saved.clients[siteId] || {}, off: resolveOff(saved, siteId), reminders: !saved.reminders_off.includes(siteId) } }, 200, cors);
    }
  }

  // ── builder list item 235: Ask a question in the portal: on for every client or one, the two
  //    daily limits, and the questions clients asked with the answers they got (agency/portal_ask.ts) ──
  if (route.startsWith('/agency/portal/ask')) {
    const r = await (await import('./portal_ask.ts')).handlePortalAskAgency(req, route, method, member, cors, now, {
      ownSite: () => ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member),
      clients: async () => activeClientsOf(await sharedGather(member.agency_id, now)),
    });
    if (r) return r;
  }

  // ── builder list items 236 and 232: the studio's Client portal page (the portal's
  //    address, where its clients stand, the set-up list) and one client's portal card
  //    (when they were invited and last in, Send a sign-in link). ──
  if (route === '/agency/portal/overview' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    const own = await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member);
    if (!own) return json({ error: 'no_studio_site', message: 'The portal is kept on your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
    const [input, stored, brand, slug, homeStudio] = await Promise.all([
      sharedGather(member.agency_id, now),
      readReservedJson(own.id, RESERVED_NAMES.portalSettings).catch(() => null),
      import('../routes/studio_brand.ts').then((m) => m.studioBrandOf(own.id)).catch(() => null),
      portalSlugOf(own.id),
      import('../routes/studio_brand.ts').then((m) => m.isHomeStudio(own.id)).catch(() => false),
    ]);
    const { portalPeople, portalCounts, setupList } = await import('../lib/portal_people.ts');
    const nowMs = Date.parse(now);
    const people = await portalPeople(activeClientsOf(input), nowMs);
    const ps = normalizePortal(stored);
    // builder item 595: the studio's customers with no portal yet (saved, never invited: no workspace),
    // so See a client's portal lists customers, not only sites. Best-effort: none when it can't read.
    // privacy-r10 (L2): customers with no portal are the studio's book, for the roles that reach all of it
    const noPortal = homeReach(member.role) !== 'full' ? [] : await (async () => {
      try {
        const lr = await svc(`presence_service_links?agency_site_id=eq.${own.id}&status=eq.active&select=customer_client_id,customer_site_id&limit=500`);
        const mineOwn = new Set(input.links.filter((l) => l.studio_own === true).map((l) => String(l.site_id)));   // builder item 629
        const seen = new Set(people.map((p) => p.site_id));
        const ids = [...new Set((lr.ok && Array.isArray(lr.json) ? lr.json as Array<{ customer_client_id: string | null; customer_site_id: string | null }> : [])
          .filter((l) => l.customer_client_id && (!l.customer_site_id || (!seen.has(String(l.customer_site_id)) && !mineOwn.has(String(l.customer_site_id))))).map((l) => String(l.customer_client_id)))].filter(isPortalSiteId).slice(0, 100);
        if (!ids.length) return [];
        const cr = await svc(`clients?id=in.(${ids.join(',')})&select=id,name&limit=100`);
        return (cr.ok && Array.isArray(cr.json) ? cr.json as Array<{ id: string; name: string | null }> : [])
          .map((c) => ({ client_id: c.id, name: String(c.name || '').trim() || 'A customer' })).sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
      } catch { return []; }
    })();
    return json({ data: {
      // builder item 489: a short link. A studio with a short name has /portal/<name>; the studio this
      // app's address belongs to has the bare /portal, whose sign-in page carries its name (items 341, 487)
      address: !slug && homeStudio ? `${appBase()}/portal` : portalAddress(own.id, slug),
      slug: slug || '',
      counts: portalCounts(people, nowMs),
      clients: people.map((p) => ({ site_id: p.site_id, name: p.name, state: p.state, invited_at: p.invited_at, seen_at: p.seen_at, linked: p.linked })),   // item 451: See it only for a client with a project
      no_portal: noPortal,   // item 595
      setup: setupList({ hasLogo: !!(brand && !brand.is_default && (brand.logo_url || brand.accent !== '#5b3fa0')), partsAt: ps.parts_at, welcome: ps.welcome, previewedAt: ps.previewed_at, invitedAny: people.some((p) => p.state !== 'none') }),   // item 342: a studio colour counts, so a studio whose website already has its brand starts further along
      can_edit: can(member.role, 'manage_clients'),
    } }, 200, cors);
  }
  {
    const pp = route.match(/^\/agency\/portal\/people\/([^/]+)$/);
    if (pp && method === 'GET') {
      if (!can(member.role, 'read')) return forbid(cors);
      const siteId = decodeURIComponent(pp[1]).toLowerCase();
      if (!isPortalSiteId(siteId)) return json({ error: 'bad_request', message: 'Say which client.' }, 400, cors);
      const input = await sharedGather(member.agency_id, now);
      const mine = activeClientsOf(input).find((c) => c.site_id === siteId);
      if (!mine) return json({ error: 'not_found', message: 'That isn’t one of your clients.' }, 404, cors);
      const { portalPeople } = await import('../lib/portal_people.ts');
      const [p] = await portalPeople([mine], Date.parse(now));
      // builder 694 (review 26 #5): whether this person may turn the client's two-step sign-in off
      // (the owner only, as the route itself asks), so the page offers it only to them
      return json({ data: { ...p, can_edit: can(member.role, 'manage_clients'), can_two_step_off: member.role === 'owner' } }, 200, cors);
    }
    // builder item 595: a client site with no project can't be previewed ("Not linked to a project yet"),
    // and nothing offered a way out. This links it: the site's own business becomes this studio's
    // customer, with a project tied to the site (bridgeCustomerToStudio, as Invite the owner does), so
    // See it opens their portal. Nobody is emailed and nothing on the site changes.
    const lk = route.match(/^\/agency\/portal\/sites\/([^/]+)\/link$/);
    if (lk && method === 'POST') {
      if (!can(member.role, 'manage_clients')) return forbid(cors);
      const siteId = decodeURIComponent(lk[1]).toLowerCase();
      if (!isPortalSiteId(siteId)) return json({ error: 'bad_request', message: 'Say which site.' }, 400, cors);
      const own = await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member);
      if (!own) return json({ error: 'no_studio_site', message: 'Projects are kept on your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
      const input = await sharedGather(member.agency_id, now);
      const mine = activeClientsOf(input).find((c) => c.site_id === siteId);
      if (!mine) return json({ error: 'not_found', message: 'That isn’t one of your clients.' }, 404, cors);
      const sr = await svc(`presence_sites?id=eq.${siteId}&select=id,client_id&limit=1`);
      const site = (sr.ok && Array.isArray(sr.json) ? sr.json[0] : null) as { id: string; client_id: string | null } | null;
      const clientId = String(site?.client_id || '');
      if (!isPortalSiteId(clientId)) return json({ error: 'no_business', message: 'This site has no business on it yet, so there’s no one to link. Invite its owner from Sites first.' }, 409, cors);
      const { bridgeCustomerToStudio } = await import('../routes/sales.ts');
      const b = await bridgeCustomerToStudio({ agencySiteId: own.id, clientId, customerSiteId: siteId, label: mine.name || 'Website' }).catch(() => null);
      if (!b || b.ownedElsewhere) return json({ error: b?.ownedElsewhere ? 'owned_elsewhere' : 'link_failed', message: b?.ownedElsewhere ? 'This business is already another studio’s customer, so it can’t be linked here.' : 'We couldn’t link it just now. Try again in a moment.' }, b?.ownedElsewhere ? 409 : 502, cors);
      forgetAgencyReads(member.agency_id);
      // builder item 868: a customer who was in Recently deleted came back with this; the page says so, by name
      return json({ data: { site_id: siteId, linked: true, project_id: b.projectId, ...(b.restored ? { restored: true, ...b.restored } : {}) } }, 200, cors);
    }
    const sm = route.match(/^\/agency\/portal\/clients\/([^/]+)\/sign-in-link$/);
    if (sm && method === 'POST') {
      if (!can(member.role, 'manage_clients')) return forbid(cors);
      const siteId = decodeURIComponent(sm[1]).toLowerCase();
      if (!isPortalSiteId(siteId)) return json({ error: 'bad_request', message: 'Say which client.' }, 400, cors);
      const own = await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member);
      if (!own) return json({ error: 'no_studio_site', message: 'Sign-in links go out from your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
      const input = await sharedGather(member.agency_id, now);
      const mine = activeClientsOf(input).find((c) => c.site_id === siteId);
      if (!mine) return json({ error: 'not_found', message: 'That isn’t one of your clients.' }, 404, cors);
      if (await signInLinkTooSoon(own.id, siteId, now)) return json({ error: 'too_soon', message: 'A sign-in link went to them a moment ago. Give it a couple of minutes.' }, 429, cors);
      const { portalPeople } = await import('../lib/portal_people.ts');
      const [p] = await portalPeople([mine], Date.parse(now));
      if (!p || p.state === 'none' || !p.email) return json({ error: 'no_login', message: 'They don’t have a sign-in yet. Invite them from their site on Sites first.' }, 409, cors);
      const { sendCustomerInvite } = await import('../routes/sales.ts');
      const sent = await sendCustomerInvite(own.id, p.email, false).catch(() => false);
      if (!sent) return json({ error: 'send_failed', message: 'The email didn’t go out. Try again in a moment.' }, 502, cors);
      await noteSignInLink(own.id, siteId, mine.name, p.email, principal, now);
      return json({ data: { site_id: siteId, sent: true, email: p.email } }, 200, cors);
    }
  }

  // ── builder list item 234: the pages and quick links the studio makes for its clients
  //    (Settings › Client portal). One page or one link at a time, applied to what's stored. ──
  if (route === '/agency/portal/pages' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    const own = await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member);
    if (!own) return json({ error: 'no_studio_site', message: 'Portal pages are kept on your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
    // sales item 448: ?files=1&who=<all, or the chosen websites>: the files to pick from, each with whose it is, for whoever may change the pages
    const q = new URL(req.url).searchParams;
    if (q.get('files') === '1') return can(member.role, 'manage_clients') ? json({ data: await (await import('../lib/page_files.ts')).pickForPage(own.id, q.get('who')) }, 200, cors) : forbid(cors);
    const { normalizePages, MAX_PAGES, MAX_LINKS, MAX_ITEMS, TITLE_MAX, WORDS_MAX } = await import('../lib/portal_pages.ts');
    let stored: unknown;
    try { stored = await readReservedJsonOrThrow(own.id, RESERVED_NAMES.portalPages); }
    catch { return json({ error: 'read_failed', message: 'Your portal pages couldn’t load just now.' }, 502, cors); }
    const input = await sharedGather(member.agency_id, now);
    return json({ data: { ...normalizePages(stored), clients: activeClientsOf(input),
      limits: { pages: MAX_PAGES, links: MAX_LINKS, items: MAX_ITEMS, title: TITLE_MAX, words: WORDS_MAX },
      can_edit: can(member.role, 'manage_clients') } }, 200, cors);
  }
  {
    const pm = route.match(/^\/agency\/portal\/(pages|links)\/([^/]+)$/);
    if (pm && (method === 'PUT' || method === 'DELETE')) {
      if (!can(member.role, 'manage_clients')) return forbid(cors);
      const P = await import('../lib/portal_pages.ts');
      const id = decodeURIComponent(pm[2]).toLowerCase();
      if (!P.isId(id)) return json({ error: 'bad_request', message: 'Say which one.' }, 400, cors);
      const own = await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member);
      if (!own) return json({ error: 'no_studio_site', message: 'Portal pages are kept on your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
      let next: ReturnType<typeof P.normalizePages> | null = null;
      if (method === 'PUT') {
        const b = await body();
        const thing = pm[1] === 'pages' ? P.cleanPage(b, id, now) : P.cleanLink(b, id);
        if (!thing) return json({ error: 'bad_request', message: pm[1] === 'pages' ? 'A page needs a title.' : 'A quick link needs a name and where it goes (an https address, or a place in the portal).' }, 400, cors);
        // sales item 448: a client's file on a page somebody else sees waits for a yes to that very file
        const no = pm[1] === 'pages' ? await (await import('../lib/page_files.ts')).mayShow(own.id, thing as ReturnType<typeof P.cleanPage> & object, b.other_files_ok) : null;
        if (no) return json(no.body, no.status, cors);
        let full = false;
        const saved = await updateReservedJson(own.id, RESERVED_NAMES.portalPages, (cur) => {
          const was = P.normalizePages(cur);
          const put = pm[1] === 'pages' ? P.putPage(was, thing as ReturnType<typeof P.cleanPage> & object) : P.putLink(was, thing as ReturnType<typeof P.cleanLink> & object);
          if (!put) { full = true; return was; }
          return put;
        }, member.email);
        if (full) return json({ error: 'full', message: pm[1] === 'pages' ? `That’s ${P.MAX_PAGES} pages, the most a portal holds.` : `That’s ${P.MAX_LINKS} quick links, the most a portal holds.` }, 409, cors);
        next = saved;
      } else {
        next = await updateReservedJson(own.id, RESERVED_NAMES.portalPages, (cur) => pm[1] === 'pages' ? P.dropPage(P.normalizePages(cur), id) : P.dropLink(P.normalizePages(cur), id), member.email);
      }
      if (!next) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
      return json({ data: { pages: next.pages, links: next.links } }, 200, cors);
    }
  }

  // ── builder list items 129 and 180: each site's visitors, Google clicks and health,
  //    with the change from last month, read after the Sites cards are up ──
  {
    const r = await handleSiteNumbers(route, method, member, cors, now, new URL(req.url).searchParams.get('site'));   // item 459: ?site= reads one site, for its Overview
    if (r) return r;
  }

  // ── builder list item 210: what each client uses (publishes and their cost, storage, visits) ──
  // builder item 551: and the sites on the studio's plan, which the platform's owner may change
  {
    // builder item 647: counted on the studio's own clock, its own site's zone
    const zoneOf = async () => { const own = await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member); return own ? await studioZone(own.id) : ''; };
    const r = await handleUsage(req, route, method, member, cors, now, principal.kind === 'staff', zoneOf);
    if (r) return r;
  }

  // ── builder item 551 (whole-product check of Nov 29 2026, operations gap 15): the studio's own
  //    plan stopped at 25 sites, set once by hand when the studio was made, with no screen to change
  //    it. The platform's owner (staff) changes it here, from the Usage page; never below the sites
  //    already in use. Who changed it, from what and when is kept beside it (0356). ──
  if (route === '/agency/site-limit' && method === 'PUT') {
    if (principal.kind !== 'staff') return json({ error: 'forbidden', message: 'Only the platform’s owner can change the site limit.' }, 403, cors);
    const b = await body();
    const want = Number(b?.limit);
    if (!Number.isInteger(want) || want < ROOM_LIMIT_MIN || want > ROOM_LIMIT_MAX) return json({ error: 'bad_request', message: `Give a whole number from ${ROOM_LIMIT_MIN} to ${ROOM_LIMIT_MAX}.` }, 400, cors);
    const list = await studioList(member.agency_id);
    if (!list) return json({ error: 'read_failed', message: 'The studio’s sites couldn’t be counted just now. Try again in a minute.' }, 502, cors);
    const room = roomOf(list.map((l) => l.status), member.client_limit);
    if (want < room.used) return json({ error: 'below_used', message: `${room.used} sites are in use, so the limit can’t go below ${room.used}. Move the ones you no longer need to the Trash first.`, room }, 409, cors);
    const set = { from: member.client_limit ?? null, to: want, by: principal.email || member.email || 'the platform', at: now };
    const at = `presence_agencies?id=eq.${member.agency_id}&status=eq.active`;
    let w = await svc(at, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ client_limit: want, client_limit_set: set }) }).catch(() => null);
    if (w && !w.ok && w.status === 400) w = await svc(at, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ client_limit: want }) }).catch(() => null);   // before 0356: the number alone
    if (!w || !w.ok || !Array.isArray(w.json) || !w.json.length) return json({ error: 'write_failed', message: 'The new limit didn’t save. Try again in a minute.' }, 502, cors);
    const next = roomOf(list.map((l) => l.status), want);
    return json({ data: { room: { ...next, archived: list.filter((l) => l.status === 'archived').length, near_words: roomNearWords(next) }, set } }, 200, cors);
  }

  // ── builder list item 215: every client's changes, who made them and when ──
  {
    const r = await handleAgencyChangeLog(req, route, method, member, cors, now);
    if (r) return r;
  }

  // ── builder list item 184: one Do next list per client, with Done and Not relevant; loaded only when asked for ──
  if (/^\/agency\/sites\/[^/]+\/do-next(\/decide)?$/.test(route)) {
    const { handleDoNext } = await import('./do_next.ts').catch(partNeeded('Do next'));   // builder item 984: a list that can't load rings the alarm
    const jwt = req.headers.get('x-dds-user-jwt') || '';
    const here = readerOf(req);   // builder item 853: a client's Home says the same day as the studio's
    const r = await handleDoNext(req, route, method, member, principal, cors, { needs: () => computeStudioNeeds(member, principal, jwt, now, here), today: here.today, tzo: here.tzo });
    if (r) return r;
  }

  // ── builder list item 160: every client's monthly report on one card (the studio's Settings);
  //    loaded only when asked for, as the report job's own module is ──
  if (route === '/agency/monthly-reports') {
    const r = await (await import('./monthly_reports.ts')).handleMonthlyReports(route, method, member, cors);
    if (r) return r;
  }

  // ── builder list item 176: folders, tags and saved views on Sites ──
  {
    const r = await handleSiteFolders(req, route, method, member, cors, { ownSite: () => ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member) });
    if (r) return r;
  }

  // ── the Sites and Domains pages, Pin and Duplicate (builder list items 43, 45, 52) ──
  {
    const r = await handleAgencySites(req, route, method, member, principal, cors, {
      gather: sharedGather, ownSite: () => ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member),
    });
    if (r) return r;
  }

  // ── builder list item 176: the content form, the hand-over kit and Plan my week ──
  {
    const jwt = req.headers.get('x-dds-user-jwt') || '';
    const r = await handleClientTools(req, route, method, member, principal, cors, {
      ownSite: () => ownSiteOf(jwt, principal, member),
      needs: () => computeStudioNeeds(member, principal, jwt, now, readerOf(req)),
      gather: sharedGather,
    });
    if (r) return r;
  }

  // ── the portfolio: directory + everything observable from one place ──
  if (route === '/agency/portfolio' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    const url = new URL(req.url);
    const input = await sharedGather(member.agency_id, now);
    const all = buildPortfolio(input);
    const rows = filterPortfolio(all, {
      search: url.searchParams.get('search') || undefined,
      tag: url.searchParams.get('tag') || undefined,
      archived: url.searchParams.has('archived') ? url.searchParams.get('archived') === 'true' : false,
    });
    // internal notes are a capability of their own (support reads them, readonly does not)
    const out = can(member.role, 'notes') ? rows : rows.map((r) => ({ ...r, notes: '' }));
    // which sites are archived, alongside the list: the roster page folds the
    // bridge list (/studio/customers) into these rows and must NOT give an
    // archived client a fresh bridge-only row in All. Same read, no second gather.
    const archivedSiteIds = all.filter((r) => r.archived || r.trashed).map((r) => r.site_id);   // item 154: nor a trashed one
    // sales item 231: the one count of customers and of sites (lib/studio_counts.ts), so Home says
    // the numbers Customers and Sites say; the archived read doesn't need them
    const counts = url.searchParams.get('archived') === 'true' ? null
      : await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member).then((own) => readStudioCounts({ links: input.links, studioSiteId: own?.id || null })).catch(() => null);
    return json({ data: out, archived_site_ids: archivedSiteIds, ...(counts ? { counts } : {}) }, 200, cors);
  }

  // ── work queues + cross-client patterns — from the existing pipeline only ──
  if (route === '/agency/queues' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    const input = await sharedGather(member.agency_id, now);
    return json({ data: { queues: buildQueues(input), patterns: buildPatterns(input) } }, 200, cors);
  }

  // ── Needs you: the studio's OWN work, one list (Oct 2026 home rebuild). The
  //    pure helper (needs_you.ts) decides what counts; this gathers the rows at a
  //    fixed query count: the portfolio gather (clients' sites, evidence, plans,
  //    enquiries, last changes) + the studio's own money, support, deals and
  //    reminders + the clients' publishes and connections. Every extra read is
  //    best-effort: a failed slot contributes nothing and `partial` says so. ──
  if (route === '/agency/needs-you' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    const jwt = req.headers.get('x-dds-user-jwt') || '';
    const q = new URL(req.url).searchParams;
    // batch B: ?fresh=1 when a page just changed something (never a shared run);
    // ?only=total is the bell's badge — the same list, just its number
    // sales item 151: ?today= is the page's own day, so "overdue by 1 day" follows the studio's calendar
    const d = await computeStudioNeeds(member, principal, jwt, now, { fresh: q.get('fresh') === '1', ...readerOf(req) });
    if (q.get('only') === 'total') return json({ data: { total: Number(d.total) || 0, partial: !!d.partial } }, 200, cors);
    return json({ data: d }, 200, cors);
  }

  // ── Builder 805 (round ten, review of PR 719 S3): one client's conversation with the studio, for that client's own
  //    Messages. The conversation lives on the studio's own site, so it is read there and only this client's rows go
  //    back: by their site, or for a customer whose link names no site, by the customer who owns that site. ──
  if (route === '/agency/client-conversation' && method === 'GET') {
    // privacy-r10: a client's conversation is the studio's Inbox, for the roles that reach its whole book (plan 2.4)
    if (!can(member.role, 'read') || homeReach(member.role) !== 'full') return forbid(cors);
    const siteId = String(new URL(req.url).searchParams.get('site') || '').toLowerCase();
    if (!UUID_RE.test(siteId) || !(await agencySiteIds(member.agency_id, true)).map((x) => String(x).toLowerCase()).includes(siteId)) return json({ error: 'not_found', message: 'That client isn’t one of yours.' }, 404, cors);
    const jwt = req.headers.get('x-dds-user-jwt') || '';
    const own = await ownSiteOf(jwt, principal, member);
    if (!own) return json({ error: 'no_studio_site', message: 'Your conversations are kept on your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
    const [feed, owner] = await Promise.all([buildPortalFeed(jwt, own, principal).catch(() => null), svc(`presence_sites?id=eq.${siteId}&select=client_id&limit=1`).catch(() => null)]);
    if (!feed || !owner || !owner.ok) return json({ error: 'read_failed', message: 'Your conversation with them couldn’t be checked just now.' }, 502, cors);
    const clientId = String(((owner.json as Array<{ client_id?: string | null }>) || [])[0]?.client_id || '');
    const rows = ((feed.client_messages || []) as Array<{ customer_site_id?: string | null; client_id?: string | null }>)
      .filter((m) => m && (String(m.customer_site_id || '').toLowerCase() === siteId || (!m.customer_site_id && !!clientId && String(m.client_id || '') === clientId)));
    return json({ data: { rows, partial: !!feed.conversations_partial, cut: !!feed.client_messages_more } }, 200, cors);
  }

  // ── Builder item 562: every enquiry on the client sites the studio looks after, whatever its
  //    state, for the studio's Inbox (agency/site_enquiries.ts). Done on Home marks one read; it
  //    stays here, waiting for a reply, until someone replies. ──
  if (route === '/agency/site-enquiries' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    // sales item 206: the sites, their names and the enquiries, read side by side (agency/site_enquiries.ts),
    // not the whole portfolio gather first. Item 126: a site turned off sends none.
    const quietOf = ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member).then(async (own) => new Set([...quietSites(await readNotify(own?.id))].map((x) => String(x).toLowerCase())));
    const d = await readStudioSiteEnquiries(member.agency_id, quietOf).catch(() => null);
    if (!d) return json({ error: 'read_failed', message: 'Your customers’ enquiries couldn’t load just now. Try again in a moment.' }, 502, cors);
    return json({ data: d }, 200, cors);
  }

  // ── Snooze (bold redesign, sales item 70): a row leaves Home's list, the bell
  //    and the roster's Next for 1–30 days, studio-wide; Wake brings it back
  //    now. Anyone who can see the list can do either (like the Inbox's Close).
  //    Before APPLY-0146 there is no table: the list says snooze_ready:false and
  //    the page hides the buttons; a write here answers 503, plainly. ──
  if ((route === '/agency/needs-you/snooze' || route === '/agency/needs-you/wake') && method === 'POST') {
    if (!can(member.role, 'read')) return forbid(cors);
    const b = await body();
    const key = String(b?.key ?? '');
    const { SNOOZE_KEY_RE, snoozeUntil, SNOOZE_MAX_DAYS } = await needsYouMod();
    if (!SNOOZE_KEY_RE.test(key)) return json({ error: 'bad_request', message: 'That item can’t be snoozed.' }, 400, cors);
    // privacy-r10 (D): a row is snoozed or woken only by someone whose list carries it: the studio's own book (money,
    // deals, requests, messages, enquiries) is for the roles that reach all of it
    if (homeReach(member.role) !== 'full' && !WEBSITE_ROW_KINDS.has(key.split(':')[0])) return forbid(cors);
    const wake = route.endsWith('/wake');
    const until = wake ? null : snoozeUntil(now, b?.days);
    if (!wake && !until) return json({ error: 'bad_request', message: `Snooze for 1 to ${SNOOZE_MAX_DAYS} days.` }, 400, cors);
    const r = wake
      ? await svc(`presence_needs_snoozes?agency_id=eq.${member.agency_id}&row_key=eq.${encodeURIComponent(key)}`, { method: 'DELETE' })
      : await svc('presence_needs_snoozes?on_conflict=agency_id,row_key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ agency_id: member.agency_id, row_key: key, until, created_by: principal.email || principal.userId || null, created_at: now }) });   // a re-snooze restarts "since when" (bug hunt A2)
    if (!r.ok) {
      const missing = (await import('../lib/table_missing.ts')).tableMissing(r);   // builder item 868
      return json({ error: missing ? 'unavailable' : 'write_failed', message: missing ? 'Snooze isn’t switched on yet — it needs one database step.' : 'That didn’t save — please try again.' }, missing ? 503 : 502, cors);
    }
    forgetAgencyReads(member.agency_id); for (const k of [...needsTotals.keys()]) if (k.startsWith(member.agency_id + '|')) needsTotals.delete(k);   // the next read (and the bell) recounts, everyone's
    return json({ data: { key, until } }, 200, cors);
  }

  // ── client management ──
  if (route === '/agency/clients' && method === 'POST') {
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    const b = await body();
    if (!UUID_RE.test(String(b?.site_id || ''))) return json({ error: 'bad_request', message: 'A site_id is needed.' }, 400, cors);
    const listRows = (await studioRows(member.agency_id)) ?? [];
    // item 198: one rule at every door (lib/site_room.ts): the Trash doesn't count, and a
    // site already in the list adds nothing; builder item 615: nor does a workspace made only for a
    // customer's portal, and making one of those a site here adds one
    const sitesOnly = listRows.filter(isSiteRow);
    const room = roomOf(sitesOnly.map((r) => r.status), member.client_limit);
    if (room.full && addsToRoom(sitesOnly, String(b.site_id))) {
      return json({ error: 'client_limit', message: roomFullMessage(room.limit, 'new'), room }, 409, cors);
    }
    // Final pass (Nov 8, S1): this added ANY site id to the portfolio, overwriting
    // the agency that managed it — site ids show on published pages and in reply
    // addresses, so any studio could take over any business's site. Now: a site
    // already in this portfolio (restored if archived), or one whose owner is
    // already this studio's customer (they were set up here or accepted a request).
    // Insert-only either way: another agency's site is never taken.
    const siteId = String(b.site_id);
    const mine = listRows.some((r) => String(r.site_id) === siteId);   // every status — an archived one comes back
    if (!mine) {
      const target = (await svc(`presence_sites?id=eq.${siteId}&select=client_id&limit=1`)).json?.[0];
      const jwt = req.headers.get('x-dds-user-jwt') || '';
      const own = await ownSiteOf(jwt, principal, member);
      const ok = !!(target?.client_id && own?.id && await isCustomerOfStudio(own.id, String(target.client_id)));
      if (!ok) return json({ error: 'not_your_customer', message: 'You can add a site once its owner is your customer — set them up from Customers, or send them a request there.' }, 409, cors);
    }
    const tags = Array.isArray(b.tags) ? b.tags.slice(0, 10).map((t: unknown) => String(t).slice(0, 40)) : [];
    const claim = await claimPortfolioSite(member.agency_id, siteId, member.email, { reactivate: true, tags });
    if (claim === 'owned_elsewhere') return json({ error: 'owned_elsewhere', message: 'Another studio looks after that site.' }, 409, cors);
    if (claim === 'is_home') return json({ error: 'is_home', message: 'That’s a studio’s own site, with its website and back office, so it can’t be a client.' }, 409, cors);   // builder 783b
    if (claim === 'failed') return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
    const w = await svc(`presence_agency_clients?site_id=eq.${siteId}&agency_id=eq.${member.agency_id}&select=site_id,status,tags,owner_email&limit=1`);
    if (!w.ok || !w.json?.[0]) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
    return json({ data: { ...w.json[0], onboarding: onboardingChecklist() } }, 200, cors);
  }
  {
    const m = route.match(/^\/agency\/clients\/([0-9a-f-]{36})$/);
    if (m && method === 'PATCH') {
      if (!can(member.role, m ? 'manage_clients' : 'read')) return forbid(cors);
      const b = await body();
      const patch: Record<string, unknown> = {};
      if (Array.isArray(b.tags)) patch.tags = b.tags.slice(0, 10).map((t: unknown) => String(t).slice(0, 40));
      if (typeof b.notes === 'string' && can(member.role, 'notes')) patch.notes = b.notes.slice(0, 4000);
      if (typeof b.owner_email === 'string') patch.owner_email = b.owner_email.toLowerCase().slice(0, 200);
      if (Array.isArray(b.assigned)) patch.assigned = b.assigned.slice(0, 10).map((e: unknown) => String(e).toLowerCase());
      if (b.status === 'archived' || b.status === 'active') patch.status = b.status;   // archive / restore
      if (typeof b.studio_own === 'boolean') patch.studio_own = b.studio_own;   // builder item 629: the studio's own site, set on Sites
      if (!Object.keys(patch).length) return json({ error: 'empty_update', message: 'Nothing to change.' }, 400, cors);
      // Dec 13 2026 review, L02 #7 (sales item 340): this door moves a row between active and archived only. A row
      // in the Trash came back through it with no site-limit check, its plan left paused at Stripe and trashed_at
      // still set; the Trash has its own Restore
      const onlyLive = 'status' in patch ? '&status=in.(active,archived)' : '';
      const w = await svc(`presence_agency_clients?site_id=eq.${m[1]}&agency_id=eq.${member.agency_id}${onlyLive}&select=site_id,status,tags,owner_email,assigned,notes,studio_own`, {
        method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch),
      });
      if (w.ok && !w.json?.[0] && onlyLive) {
        const there = await svc(`presence_agency_clients?site_id=eq.${m[1]}&agency_id=eq.${member.agency_id}&select=status&limit=1`).catch(() => null);
        if (there && there.ok && (there.json as any[])?.[0]?.status === 'trashed') return json({ error: 'in_trash', message: 'This site is in the Trash. Restore it from the Trash on the Sites page.' }, 409, cors);
      }
      if (!w.ok || !w.json?.[0]) return json({ error: 'not_found', message: 'Not one of your clients.' }, 404, cors);
      return json({ data: w.json[0] }, 200, cors);
    }
    if (m && method === 'GET') {
      // guided onboarding checklist, derived from the site's actual state
      const ids = await agencySiteIds(member.agency_id, true);
      if (!ids.includes(m[1])) return json({ error: 'not_found', message: 'Not one of your clients.' }, 404, cors);
      const [site] = await loadSites([m[1]]);
      const [conn, brand, docs] = await Promise.all([
        svc(`presence_monitor_connections?site_id=eq.${m[1]}&select=status&limit=1`),
        svc(`presence_brand_profile?site_id=eq.${m[1]}&select=personality,words_avoid&limit=1`),
        svc(`presence_knowledge_docs?site_id=eq.${m[1]}&deleted_at=is.null&select=id&limit=1`),
      ]);
      const steps = onboardingChecklist({
        edition: site?.edition,
        monitor_status: conn.json?.[0]?.status ?? null,
        brand_started: !!(brand.json?.[0]?.personality || (brand.json?.[0]?.words_avoid || []).length),
        knowledge: (docs.json ?? []).length > 0,
        published: !!site?.last_published_at,
      });
      return json({ data: { site_id: m[1], edition: site?.edition, onboarding: steps } }, 200, cors);
    }
  }

  // ── Phase CP-1: starter kits — save a linked site's SETUP, apply it to a
  //    fresh one. Structure + house style only (lib/kits.ts strips business
  //    facts/testimonials/posts/media); apply is FILL-ONLY-EMPTY (never
  //    overwrites). Fenced to the agency's own linked sites, both directions.
  if (route === '/agency/kits' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    // item 145: a kit saved with its pages is a template; its summary says how much it carries.
    // Item 166: and every kit says what it brings and which site it was made from (the Templates tab).
    // Item 512: and a template's set-up in numbers (setup_summary), never the set-up itself.
    const r = await svc(`presence_starter_kits?agency_id=eq.${member.agency_id}&select=id,name,industry_key,created_from_site,created_by,created_at,summary:payload->layout_summary,setup:payload->setup_summary,offerings:payload->offerings,faqs:payload->faqs,voice:payload->voice,colors:payload->theme_tokens,whole:payload->whole,from:payload->from_name&order=created_at.desc&limit=100`);
    if (!r.ok) return json({ error: 'read_failed', message: 'We couldn’t read your templates just now. Try again in a moment.' }, 502, cors);   // builder item 1237: never an empty list
    const raw = (Array.isArray(r.json) ? r.json : []) as Array<Record<string, unknown>>;
    const from = [...new Set(raw.map((k) => String(k.created_from_site || '')).filter((x) => UUID_RE.test(x)))];
    const names = from.length ? Object.fromEntries(((await svc(`presence_identity?site_id=in.(${from.join(',')})&select=site_id,business_name&limit=200`).catch(() => ({ json: [] }))).json || []).map((x: { site_id: string; business_name?: string }) => [x.site_id, String(x.business_name || '')])) : {};
    // item 512, part two: how many of the studio's sites were made from each template
    const madeFrom: Record<string, number> = {}, made = raw.some((k) => k.summary) ? await sitesFromTemplate(member.agency_id, null).catch(() => null) : [];   // null: not read, which isn't none (builder item 1237)
    for (const x of made || []) madeFrom[x.rec.kit_id] = (madeFrom[x.rec.kit_id] || 0) + 1;
    const kits = raw.map((k) => {
      const voice = (k.voice && typeof k.voice === 'object' ? k.voice : {}) as Record<string, unknown>;
      const row = {
        id: k.id, name: k.name, industry_key: k.industry_key, created_from_site: k.created_from_site, created_by: k.created_by, created_at: k.created_at,
        from_name: names[String(k.created_from_site || '')] || '',
        brings: { offerings: Array.isArray(k.offerings) ? k.offerings.length : 0, faqs: Array.isArray(k.faqs) ? k.faqs.length : 0,
          voice: Object.values(voice).some((v) => String(v || '').trim()), colors: !!(k.colors && typeof k.colors === 'object' && Object.keys(k.colors).length) },
        // builder item 1238: made before whole copies (Dec 27, 2026), it holds part of the look until it is made again
        ...(k.whole === true || k.from ? {} : { older: true }),
      };
      return k.summary && typeof k.summary === 'object' ? { ...row, kind: 'template', summary: k.summary, ...(k.setup && typeof k.setup === 'object' ? { setup: k.setup } : {}), sites: made && (madeFrom[String(k.id).toLowerCase()] || 0) } : { ...row, kind: 'kit' };
    });
    return json({ data: kits, can_manage: can(member.role, 'manage_clients') }, 200, cors);
  }
  if (route === '/agency/kits' && method === 'POST') {
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    const b = await body();
    const siteId = String(b?.site_id || ''); const name = String(b?.name || '').trim().slice(0, 80);
    if (!UUID_RE.test(siteId) || !name) return json({ error: 'bad_request', message: 'A site_id and a kit name are needed.' }, 400, cors);
    const ids = await agencySiteIds(member.agency_id, true);
    if (!ids.includes(siteId)) return json({ error: 'not_found', message: 'Not one of your clients.' }, 404, cors);
    const payload = await kitFromSite(siteId);
    // item 145: "Save as a template" keeps the site's pages too, with copies of their
    // photos in the studio's own template folder, so the template outlives the site
    if (b?.with_pages === true) {
      // item 512: and the rest of the site's set-up: booking types, follow-ups, the review ask,
      // to-do lists, checklists and proposal templates (lib/kit_setup.ts); forms are in its pages.
      // Read first (round eight, PR 695's review): a read that fails stops the save before any
      // photo is copied into the template folder, where nothing would ever take it back out.
      const setup = await setupFromSite(siteId);
      payload.layout = await layoutFromSite(siteId, { label: `your “${name}” template`, keepPhotosIn: `templates/${member.agency_id}`, studio: member });
      const c = layoutCounts(payload.layout.settings);
      payload.layout_summary = { pages: c.pages, sections: c.sections, photos: payload.layout.media.length, ...(payload.layout.left || {}) };
      payload.setup = setup;
      payload.setup_summary = setupSummary(payload.setup, formsOf(payload.layout.settings).length);
    }
    const id = crypto.randomUUID();   // its own number, so a save whose answer was lost can be looked for
    const w = await svc('presence_starter_kits', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ id, agency_id: member.agency_id, name, industry_key: payload.industry_key, payload, created_from_site: siteId, created_by: member.email }),
    }).catch(() => ({ ok: false, status: 0, json: null }));
    const saved = w.ok ? !!w.json?.[0] : await savedAfterAll(w, `presence_starter_kits?id=eq.${id}&agency_id=eq.${member.agency_id}&select=id&limit=1`);
    if (saved === null) {
      await noteCopies(member.agency_id, `template ${id}`, (payload.layout?.media || []).map((m) => String(m.storage_path || '')));
      return json({ error: 'cannot_tell', message: 'We can’t tell whether that saved. Look on Templates before saving it again.' }, 502, cors);
    }
    if (!saved) {
      // nothing half-kept: the photo copies made for it go back out
      if (payload.layout) await removeTemplatePhotos(member.agency_id, payload.layout.media.map((m) => String(m.storage_path || ''))).catch(() => 0);
      return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
    }
    return json({ data: { id, name, offerings: payload.offerings.length, faqs: payload.faqs.length, ...leftOf(payload), ...(payload.layout_summary ? { kind: 'template', summary: payload.layout_summary, setup: payload.setup_summary } : { kind: 'kit' }) } }, 200, cors);
  }
  // item 512, part two: a template made again from its site, and its changes sent on to the
  // sites made from it, ticked one by one (agency/kit_send.ts)
  if (/^\/agency\/kits\/[0-9a-f-]{36}\/(refresh|changes|send)$/.test(route)) {
    const r = await handleKitSend(req, route, method, member, principal, cors);
    if (r) return r;
  }
  {
    const km = route.match(/^\/agency\/kits\/([0-9a-f-]{36})$/);
    // item 166: rename a template or a starter kit (the Templates tab)
    if (km && method === 'PATCH') {
      if (!can(member.role, 'manage_clients')) return forbid(cors);
      const b = await body();
      const name = String(b?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!name) return json({ error: 'bad_request', message: 'Give it a name.' }, 400, cors);
      const w = await svc(`presence_starter_kits?id=eq.${km[1]}&agency_id=eq.${member.agency_id}&select=id,name`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ name }) });
      if (!w.ok) return json({ error: 'cannot_tell', message: 'We can’t tell whether that saved. Press Save again.' }, 502, cors);
      if (!Array.isArray(w.json) || !w.json.length) return json({ error: 'not_found', message: 'Not one of your kits.' }, 404, cors);
      return json({ data: { id: km[1], name } }, 200, cors);
    }
    if (km && method === 'DELETE') {
      if (!can(member.role, 'manage_clients')) return forbid(cors);
      // item 166: a template's own photo copies go with it (only ever in its template folder)
      const pq = await svc(`presence_starter_kits?id=eq.${km[1]}&agency_id=eq.${member.agency_id}&select=media:payload->layout->media&limit=1`).catch(() => ({ ok: false, json: null }));
      if (!pq.ok) return json({ error: 'read_failed', nothing: true, message: 'We couldn’t read that template just now, so it wasn’t removed. Try again in a moment.' }, 502, cors);   // removed, its copies would stay with nobody told (builder item 1237)
      const photos = (pq.json?.[0]?.media || []) as Array<{ storage_path?: string }>;
      const w = await svc(`presence_starter_kits?id=eq.${km[1]}&agency_id=eq.${member.agency_id}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } }).catch(() => ({ ok: false, status: 0, json: null }));
      if (!w.ok) {
        await noteCopies(member.agency_id, `template ${km[1]}`, Array.isArray(photos) ? photos.map((m) => String(m?.storage_path || '')) : []);   // removed all the same, its photos are left
        return json({ error: 'cannot_tell', message: 'We can’t tell whether that was removed. Reload the page to see.' }, 502, cors);
      }
      if (!Array.isArray(w.json) || !w.json.length) return json({ error: 'not_found', message: 'Not one of your kits.' }, 404, cors);
      const removed = Array.isArray(photos) && photos.length ? await removeTemplatePhotos(member.agency_id, photos.map((m) => String(m?.storage_path || ''))) : 0;
      return json({ data: { ok: true, photos_removed: removed } }, 200, cors);
    }
    const am = route.match(/^\/agency\/kits\/([0-9a-f-]{36})\/apply$/);
    if (am && method === 'POST') {
      if (!can(member.role, 'manage_clients')) return forbid(cors);
      const b = await body();
      const siteId = String(b?.site_id || '');
      if (!UUID_RE.test(siteId)) return json({ error: 'bad_request', message: 'A site_id is needed.' }, 400, cors);
      const ids = await agencySiteIds(member.agency_id, true);
      if (!ids.includes(siteId)) return json({ error: 'not_found', message: 'Not one of your clients.' }, 404, cors);
      const kq = await svc(`presence_starter_kits?id=eq.${am[1]}&agency_id=eq.${member.agency_id}&select=payload,name,created_from_site&limit=1`).catch(() => ({ ok: false, json: null }));
      if (!kq.ok) return json({ error: 'read_failed', ...(await copyBegan(siteId) ? {} : { nothing: true }), message: 'We couldn’t read that template just now. Try again in a moment.' }, 502, cors);
      if (!kq.json?.[0]) return json({ error: 'not_found', message: 'Not one of your kits.' }, 404, cors);
      const kit = kq.json[0].payload as KitPayload;
      const kitName = String(kq.json[0].name || '');
      try {
        return json({ data: await applyKitTo(kit, siteId, principal, `Applied the “${kitName}” ${kit.layout ? 'template' : 'starter kit'}`, { label: `your “${kitName}” ${kit.layout ? 'template' : 'starter kit'}`, kit: { id: am[1], name: kitName }, again: b?.again === true, studio: member, from: String(kq.json[0].created_from_site || '') }) }, 200, cors);
      } catch (e) { const stop = copyStopAnswer(e); if (!stop) throw e; return json(stop.body, stop.status, cors); }
    }
  }

  // ── Builder list item 216: pages saved to the studio, to add to any client's site (Add a
  //    page). The list, save, rename and remove; adding one is a site route (it writes that
  //    site's draft). ──
  {
    const r = await handleSavedPages(req, route, method, member, cors, { ownSite: () => ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member) });
    if (r) return r;
  }

  // ── Builder list item 221: updates kept as templates by the studio, to start an update for
  //    any client on Send an update (the list, one whole, keep, rename and remove) ──
  {
    const r = await handleUpdateTemplates(req, route, method, member, cors, { ownSite: () => ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member) });
    if (r) return r;
  }

  // ── team management ──
  if (route === '/agency/members' && method === 'GET') {
    // user_id (learned at each member's sign-in): the Inbox assigns a support request to a person by it (sales review item 34)
    // sales item 214: each seat's own name (display_name, APPLY-0522); before it, the same read without it
    let r = await svc(`presence_agency_members?agency_id=eq.${member.agency_id}&select=id,email,role,status,user_id,created_at,display_name&order=created_at.asc&limit=200`);
    if (!r.ok) r = await svc(`presence_agency_members?agency_id=eq.${member.agency_id}&select=id,email,role,status,user_id,created_at&order=created_at.asc&limit=200`);
    // a failed read is never "nobody on the team" (review Dec 13, root cause R1)
    if (!r.ok || !Array.isArray(r.json)) return json({ error: 'read_failed', message: 'We couldn’t load your team just now. Try again in a moment.' }, 502, cors);
    const team = (r.json as any[]).map((x) => ({ ...x, name: String(x.display_name || '').trim() }));
    // builder 712: an owner or admin seat can change everything, so the people who manage the team see
    // which of those has no second step. Read from the sign-in itself; null when it couldn't be read.
    if (can(member.role, 'manage_members')) {
      const { adminApi, totpVerified } = await import('../routes/backup_codes.ts');
      await Promise.all(team.map(async (x) => {
        if (!['owner', 'admin'].includes(String(x.role)) || x.status !== 'active' || !UUID_RE.test(String(x.user_id || ''))) return;
        const u = await adminApi.user(String(x.user_id)).catch(() => null);
        x.two_step = u ? totpVerified(u) : null;
      }));
    }
    return json({ data: team }, 200, cors);
  }
  if (route === '/agency/members' && method === 'POST') {
    if (!can(member.role, 'manage_members')) return forbid(cors);
    const b = await body();
    const email = String(b?.email || '').toLowerCase().trim();
    // Bug hunt I1 (Nov 10): an invite never makes an owner. The page never offered it; an
    // owner is made from the list, by changing the role of someone already on the team.
    if (b?.role === 'owner') return json({ error: 'bad_role', message: 'An invite can’t make an owner. Invite them with another role, then make them an owner in the list.' }, 400, cors);
    const role = ['admin', 'account_manager', 'content_strategist', 'designer', 'developer', 'support', 'readonly'].includes(b?.role) ? b.role : null;
    if (!email.includes('@') || !role) return json({ error: 'bad_request', message: 'An email and a role are needed.' }, 400, cors);
    // I1: an email already on the team is never rewritten by an invite. The write used to be
    // an upsert on (agency, email), so "Invite" could change anyone's role, the only owner's
    // included, and turn a removed person back on, all under "Invited". Someone on the team
    // keeps their role (the PATCH route, with its own-row and last-owner rules, changes it);
    // someone removed comes back only when the page says so (`restore`), after asking.
    const cur = await svc(`presence_agency_members?agency_id=eq.${member.agency_id}&${emailMatch(email)}&select=id,email,role,status&limit=1`);
    if (!cur.ok) return json({ error: 'read_failed', message: 'That invite didn’t go out — try again in a moment.' }, 502, cors);
    const existing = (cur.json ?? [])[0] as { id: string; email: string; role: string; status: string } | undefined;
    const already = () => json({ error: 'already_member', message: `${email} is already on the team. Change their role in the list.` }, 409, cors);
    if (existing && existing.status !== 'revoked') return already();
    if (existing && b?.restore !== true) return json({ error: 'was_removed', message: `${email} was removed from the team. Invite them again to bring them back.` }, 409, cors);
    // Round nine (Dec 13): one sign-in opens one studio, their own first, then the oldest (agency/auth.ts
    // pickMembership). Someone who already runs or works in another studio here would sign in to theirs,
    // so a seat here would never open for them: said plainly, and nothing is written.
    const elsewhere = await svc(`presence_agency_members?agency_id=neq.${member.agency_id}&status=eq.active&${emailMatch(email)}&select=id&limit=1`);
    if (!elsewhere.ok || !Array.isArray(elsewhere.json)) return json({ error: 'read_failed', message: 'That invite didn’t go out — try again in a moment.' }, 502, cors);
    if (elsewhere.json.length) return json({ error: 'other_studio', message: 'They already work in another studio here. For now one sign-in opens one studio, so they’ll sign in to theirs. Invite another email of theirs to give them a seat here.' }, 409, cors);
    // a seat is needed only now: a new person, or a removed one coming back
    const seats = await svc(`presence_agency_members?agency_id=eq.${member.agency_id}&status=eq.active&select=id&limit=500`);
    if (!seats.ok || !Array.isArray(seats.json)) return json({ error: 'read_failed', message: 'That invite didn’t go out — try again in a moment.' }, 502, cors);   // a failed count is never "room"
    if ((seats.json ?? []).length >= member.seat_limit) {
      return json({ error: 'seat_limit', message: `The plan covers ${member.seat_limit} seats — the limit can grow with the plan.` }, 400, cors);
    }
    const w = existing
      ? await svc(`presence_agency_members?id=eq.${existing.id}&agency_id=eq.${member.agency_id}&status=eq.revoked&select=id,email,role,status`, {
        method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ role, status: 'active' }),
      })
      : await svc(`presence_agency_members?select=id,email,role,status`, {
        method: 'POST', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ agency_id: member.agency_id, email, role, status: 'active' }),
      });
    // two invites of one new email at once: the second meets the (agency, email) rule
    if (!existing && !w.ok && isUniqueViolation(w)) return already();
    if (!w.ok || !w.json?.[0]) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
    // best-effort invite — the seat row is the truth; email never blocks it.
    // The ONE shared sender (lib/workspace.ts), on the AGENCY's brand (white label).
    const emailed = await sendTeamInvite(member, email, role);
    return json({ data: { ...w.json[0], emailed, restored: !!existing } }, 200, cors);
  }
  {
    // builder 781: how many seats a teammate holds on this studio's sites, for the Remove button's question
    const ms = route.match(/^\/agency\/members\/([0-9a-f-]{36})\/seats$/);
    if (ms && method === 'GET') {
      if (!can(member.role, 'manage_members')) return forbid(cors);
      const cur = await svc(`presence_agency_members?id=eq.${ms[1]}&agency_id=eq.${member.agency_id}&select=id,email,user_id&limit=1`);
      const t = cur.ok && Array.isArray(cur.json) ? cur.json[0] as { email: string; user_id?: string | null } | undefined : undefined;
      if (!cur.ok) return json({ error: 'read_failed', message: 'We couldn’t check that just now. Try again in a moment.' }, 502, cors);
      if (!t) return json({ error: 'not_found', message: 'No such member.' }, 404, cors);
      const own = await studioOwnSite(member.agency_id);
      const seats = own.ok ? await studioSeatsOf(member.agency_id, own.site, t) : { ok: false as const };
      if (!seats.ok) return json({ error: 'read_failed', message: 'We couldn’t check their seats just now. Try again in a moment.' }, 502, cors);
      return json({ data: { client_sites: seats.clientSites, own_site: seats.ownSite, own_site_checked: own.ok && own.certain } }, 200, cors);
    }
    // builder 782: Send again, for someone on the team who hasn't signed in yet
    const mi = route.match(/^\/agency\/members\/([0-9a-f-]{36})\/invite$/);
    if (mi && method === 'POST') {
      if (!can(member.role, 'manage_members')) return forbid(cors);
      const cur = await svc(`presence_agency_members?id=eq.${mi[1]}&agency_id=eq.${member.agency_id}&select=id,email,role,status,user_id&limit=1`);
      if (!cur.ok) return json({ error: 'read_failed', message: 'That invite didn’t go out — try again in a moment.' }, 502, cors);
      const t = Array.isArray(cur.json) ? cur.json[0] as { email: string; role: string; status: string; user_id?: string | null } | undefined : undefined;
      if (!t || t.status !== 'active') return json({ error: 'not_found', message: 'No such member.' }, 404, cors);
      if (t.user_id) return json({ error: 'already_in', message: `${t.email} has signed in already. They sign in at the studio’s sign-in page.` }, 409, cors);
      const emailed = await sendTeamInvite(member, String(t.email || '').toLowerCase(), t.role);
      if (!emailed) return json({ error: 'send_failed', message: 'The email didn’t go out. Try again in a moment.' }, 502, cors);
      return json({ data: { emailed: true, email: t.email } }, 200, cors);
    }
    const m = route.match(/^\/agency\/members\/([0-9a-f-]{36})$/);
    if (m && method === 'PATCH') {
      const b = await body();
      // sales item 214: a seat's name, so people are named by it and not by the start of their email ("info@"
      // read "Info"). Anyone may name themself; naming someone else is managing the team.
      const nameOnly = typeof b?.display_name === 'string' && b?.role === undefined && b?.status === undefined;
      const self = m[1] === member.member_id;
      if (!(nameOnly && self) && !can(member.role, 'manage_members')) return forbid(cors);
      const patch: Record<string, unknown> = {};
      if (typeof b?.display_name === 'string') patch.display_name = b.display_name.replace(/[\u0000-\u001F\u007F<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || null;
      if (['owner', 'admin', 'account_manager', 'content_strategist', 'designer', 'developer', 'support', 'readonly'].includes(b?.role)) patch.role = b.role;
      if (b?.status === 'revoked' || b?.status === 'active') patch.status = b.status;
      if (!Object.keys(patch).length) return json({ error: 'empty_update', message: 'Nothing to change.' }, 400, cors);
      // Your own row is off limits — nobody demotes or removes themselves. The
      // page hides the controls on your row; this is what makes it true.
      const ownRow = () => json({ error: 'own_row', message: 'You can’t change your own role or remove yourself. Ask another owner to do it.' }, 409, cors);
      if (self && !nameOnly) return ownRow();
      const cur = await svc(`presence_agency_members?id=eq.${m[1]}&agency_id=eq.${member.agency_id}&select=id,email,role,status,user_id&limit=1`);
      if (!cur.ok) return json({ error: 'read_failed', message: 'That didn’t save just now. Nothing changed. Try again in a moment.' }, 502, cors);
      const target = (cur.json ?? [])[0] as { id: string; email: string; role: string; status: string; user_id?: string | null } | undefined;
      if (!target) return json({ error: 'not_found', message: 'No such member.' }, 404, cors);
      if (!nameOnly && String(target.email || '').toLowerCase() === String(member.email || '').toLowerCase()) return ownRow();
      // The team always keeps one owner: the last active owner can be neither
      // demoted nor removed (an admin can manage members, so this is not covered
      // by the own-row rule alone).
      // builder 742 (review L02 #16): only an owner gives or takes the Owner role. An admin manages the team,
      // but could make anyone an owner (themself through a friend's seat) and so take the studio over.
      const roleChange = typeof patch.role === 'string' && patch.role !== target.role;
      // …and bringing a removed owner back is making an owner too (review of PR 705, M1)
      const touchesOwner = (roleChange && (patch.role === 'owner' || target.role === 'owner')) || (target.role === 'owner' && patch.status === 'revoked') || (target.role === 'owner' && patch.status === 'active' && target.status === 'revoked');
      if (touchesOwner && member.role !== 'owner') return json({ error: 'owner_only', message: 'Only an owner can make someone an owner, or change or remove an owner.' }, 403, cors);
      // builder 742: bringing someone back takes a seat, so the plan's limit holds, as it does for an invite
      if (patch.status === 'active' && target.status === 'revoked') {
        const seats = await svc(`presence_agency_members?agency_id=eq.${member.agency_id}&status=eq.active&select=id&limit=500`);
        if (!seats.ok || !Array.isArray(seats.json)) return json({ error: 'read_failed', message: 'That didn’t save just now. Nothing changed. Try again in a moment.' }, 502, cors);
        if (seats.json.length >= member.seat_limit) return json({ error: 'seat_limit', message: `All ${member.seat_limit} seats on your plan are taken. Remove someone, or grow the plan, to bring ${target.email} back.` }, 409, cors);
      }
      const losesOwner = target.role === 'owner' && target.status === 'active' && ((typeof patch.role === 'string' && patch.role !== 'owner') || patch.status === 'revoked');
      if (losesOwner) {
        const owners = await svc(`presence_agency_members?agency_id=eq.${member.agency_id}&role=eq.owner&status=eq.active&select=id&limit=100`);
        if ((owners.json ?? []).length <= 1) return json({ error: 'last_owner', message: 'The team needs at least one owner. Make someone else an owner first.' }, 409, cors);
      }
      // builder 781: removing someone from the team ends their seats on this studio's sites too (its own site
      // and its clients'), first, so no seat outlives the removal. A Designer or Developer seat on a client
      // site still let them sign in there. A failed read or write stops here, and nothing else changes.
      let seatsEnded = 0, ownChecked = true;
      if (patch.status === 'revoked' && target.status !== 'revoked') {
        // review of PR 705, M3: the studio's own site from its Owner row; not known for sure, only client sites
        const own = await studioOwnSite(member.agency_id);
        const seats = own.ok ? await studioSeatsOf(member.agency_id, own.site, target) : { ok: false as const };
        if (!seats.ok) return json({ error: 'read_failed', message: 'We couldn’t check their seats on your clients’ sites just now. Nothing changed. Try again in a moment.' }, 502, cors);
        ownChecked = own.ok && own.certain;
        if (seats.ids.length) {
          const end = await svc(`presence_site_members?id=in.(${seats.ids.join(',')})&status=neq.revoked&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'revoked' }) });
          if (!end.ok) return json({ error: 'write_failed', message: 'Their seats on your clients’ sites didn’t end just now. Nothing else changed. Try again in a moment.' }, 502, cors);
          seatsEnded = seats.ids.length;
          // review of PR 705, S2: a phone filed under a site they no longer have a seat on stops getting its alerts
          const { seatFilter } = await import('../lib/workspace.ts');
          const or = seatFilter({ userId: target.user_id && UUID_RE.test(String(target.user_id)) ? String(target.user_id) : null, email: String(target.email || '').toLowerCase() || null });
          if (or) await svc(`presence_push_subscriptions?site_id=in.(${[...new Set(seats.siteIds)].join(',')})&${or}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => null);
        }
      }
      const w = await svc(`presence_agency_members?id=eq.${m[1]}&agency_id=eq.${member.agency_id}&select=id,email,role,status${'display_name' in patch ? ',display_name' : ''}`, {
        method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch),
      });
      if (!w.ok && 'display_name' in patch) return json({ error: 'needs_update', message: 'Names arrive with an update that’s on its way. Try again later.' }, 409, cors);
      if (!w.ok || !w.json?.[0]) return seatsEnded
        ? json({ error: 'write_failed', message: `Their seats on ${seatsEnded} site${seatsEnded === 1 ? '' : 's'} ended, but they’re still on the team. Try again.` }, 502, cors)   // review of PR 705, N5
        : json({ error: 'not_found', message: 'No such member.' }, 404, cors);
      return json({ data: { ...w.json[0], ...(patch.status === 'revoked' ? { seats_ended: seatsEnded, own_site_checked: ownChecked } : {}) } }, 200, cors);
    }
  }

  // ── white label ──
  if (route === '/agency/branding' && method === 'GET') {
    return json({ data: member.branding }, 200, cors);
  }
  if (route === '/agency/branding' && method === 'PUT') {
    if (!can(member.role, 'manage_branding')) return forbid(cors);
    const b = await body();
    const branding: Record<string, string> = {};
    for (const k of ['display_name', 'logo_url', 'color_ink', 'color_accent', 'email_from', 'portal_note', 'report_footer']) {
      if (typeof b?.[k] === 'string') branding[k] = b[k].slice(0, 400);
    }
    // builder item 758 (review Dec 13, L02 #19d): the fields sent are put into the branding as it is stored
    // now. The whole object was replaced with only them, so a save of one field wiped the rest; a read that
    // fails stops the save rather than writing over what couldn't be read.
    const cur = await svc(`presence_agencies?id=eq.${member.agency_id}&select=branding&limit=1`);
    if (!cur.ok || !Array.isArray(cur.json)) return json({ error: 'read_failed', message: 'That didn’t save. Try again.' }, 502, cors);
    const had = cur.json[0]?.branding && typeof cur.json[0].branding === 'object' ? cur.json[0].branding : {};
    const w = await svc(`presence_agencies?id=eq.${member.agency_id}&select=branding`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ branding: { ...had, ...branding } }),
    });
    if (!w.ok || !w.json?.[0]) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
    return json({ data: w.json[0].branding }, 200, cors);
  }

  // ── builder item 764 (F507): the seats and sites in use, for Settings ("1 of 3 seats"), counted as the doors count them. What
  //    the plan allows is its owner's to see, so everyone else gets the seats in use. A count that failed is never a number ──
  if (route === '/agency/limits' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    const owner = member.role === 'owner';
    const [seats, list] = await Promise.all([
      svc(`presence_agency_members?agency_id=eq.${member.agency_id}&status=eq.active&select=id&limit=500`).catch(() => null),
      owner ? studioList(member.agency_id) : [],   // builder item 615: the sites, never a workspace made only for a customer's portal
    ]);
    if (!seats?.ok || !Array.isArray(seats.json) || !list) return json({ error: 'read_failed', message: 'We couldn’t count your seats and sites just now. Try again in a moment.' }, 502, cors);
    const used = seats.json.length, room = roomOf(list.map((l) => l.status), member.client_limit);   // item 198: the Trash doesn't count
    return json({ data: owner ? { seats: { used, limit: member.seat_limit }, sites: { used: room.used, limit: room.limit } } : { seats: { used } } }, 200, cors);
  }

  // ── bulk operations: dispatch the EXISTING engines, per site, explained ──
  if (route === '/agency/bulk' && method === 'POST') {
    const b = await body();
    const action = String(b?.action || '');
    const requested: string[] = Array.isArray(b?.site_ids) ? b.site_ids.filter((x: string) => UUID_RE.test(x)) : [];
    const OBSERVE = ['observe', 'judge', 'recommend', 'moments', 'coach', 'review', 'brand_review', 'readiness'];
    const needsCap = action === 'publish' ? 'bulk_publish' as const : 'bulk_observe' as const;
    if (![...OBSERVE, 'publish'].includes(action)) return json({ error: 'bad_action', message: `Bulk actions: ${OBSERVE.join(', ')}, publish.` }, 400, cors);
    if (!can(member.role, needsCap)) return forbid(cors);
    const mine = await agencySiteIds(member.agency_id);
    const ids = requested.filter((id) => mine.includes(id)).slice(0, 25);
    if (!ids.length) return json({ error: 'bad_request', message: 'No sites of yours in that list.' }, 400, cors);
    if (b?.run_after) {
      // scheduled bulk work (incl. scheduled publishing) — a job, run when due
      const w = await svc('presence_agency_jobs?select=id,run_after', {
        method: 'POST', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ agency_id: member.agency_id, action, site_ids: ids, params: {}, run_after: b.run_after, created_by: member.email }),
      });
      return json({ data: { scheduled: true, job_id: w.json?.[0]?.id, run_after: w.json?.[0]?.run_after } }, 200, cors);
    }
    const results = await runBulk(action, ids, principal);
    return json({ data: { action, results } }, 200, cors);
  }
  if (route === '/agency/jobs' && method === 'GET') {
    const r = await svc(`presence_agency_jobs?agency_id=eq.${member.agency_id}&select=id,action,site_ids,run_after,status,results,created_by,created_at&order=created_at.desc&limit=50`);
    return json({ data: r.json ?? [] }, 200, cors);
  }
  if (route === '/agency/jobs/run-due' && method === 'POST') {
    if (!can(member.role, 'bulk_publish')) return forbid(cors);
    const due = await svc(`presence_agency_jobs?agency_id=eq.${member.agency_id}&status=eq.queued&run_after=lte.${now}&select=id,action,site_ids&limit=5`);
    const out: Array<{ job_id: string; results: unknown }> = [];
    let ran = 0;
    for (const j of (due.json ?? []) as Array<{ id: string; action: string; site_ids: string[] }>) {
      const results = await runBulk(j.action, j.site_ids, principal);
      // builder item 984: a job whose engine couldn't load did nothing, so it stays queued for the next run and says why
      const waits = results.some((r) => r.note === NOT_LOADED);
      await svc(`presence_agency_jobs?id=eq.${j.id}`, { method: 'PATCH', body: JSON.stringify(waits ? { results } : { status: 'done', results }) });
      if (!waits) ran++;
      out.push({ job_id: j.id, results });
    }
    return json({ data: { ran, jobs: out } }, 200, cors);
  }

  // ══ L5.7 — orchestrate the full platform (Enterprise/Marketplace/Connected/
  //    approvals) through ONE agency experience. Every handler: capability check
  //    → fenced to the agency's own sites/orgs → calls the EXISTING store; every
  //    state change is an Approved Plan (the spine). No new engine/table. ══
  const sites = await agencySiteIds(member.agency_id);
  const orgIdsOf = async (): Promise<string[]> => {
    if (!sites.length) return [];
    const r = await svc(`presence_sites?id=in.(${sites.join(',')})&org_id=not.is.null&select=org_id`);
    return [...new Set(((r.json ?? []) as any[]).map((s) => String(s.org_id)).filter(Boolean))];
  };

  // the organizations this agency manages (fenced: only orgs of its own sites)
  if (route === '/agency/organizations' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    const orgIds = await orgIdsOf();
    const orgs = (await Promise.all(orgIds.map((id) => getOrganization(id)))).filter(Boolean);
    return json({ data: { organizations: orgs.map((o: any) => ({ id: o.id, name: o.name })) } }, 200, cors);
  }

  // cross-client + cross-organization rollups (READ-side; consumes the pipeline)
  if (route === '/agency/rollups' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    const siteRows = await loadSites(sites);
    const clients = siteRows.map((s) => ({ site_id: s.id, industry: resolveIndustryKey(s.template_slug), edition: s.edition }));
    const momentsQ = sites.length ? await svc(`presence_moments?site_id=in.(${sites.join(',')})&status=eq.active&select=site_id,moment_type`) : { json: [] };
    const byS = new Map<string, { a: number; n: number }>();
    for (const m of (momentsQ.json ?? [])) { const e = byS.get(m.site_id) || { a: 0, n: 0 }; e.a++; if (m.moment_type === 'needs_attention') e.n++; byS.set(m.site_id, e); }
    const orgIds = await orgIdsOf();
    const perOrg = await Promise.all(orgIds.map(async (id) => {
      const locs = await listLocations(id);
      return { org_id: id, name: id.slice(0, 8), locations: locs.map((l: any) => ({ site_id: l.id, name: l.custom_domain || l.id.slice(0, 8), active_moments: byS.get(l.id)?.a || 0, needs_attention: byS.get(l.id)?.n || 0 })) };
    }));
    return json({ data: { cross_client: crossClientSummary(clients), cross_org: crossOrgRollup(perOrg) } }, 200, cors);
  }

  // the UNIFIED approval queue — every pending Approved Plan across the portfolio
  if (route === '/agency/approvals' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    const inSites = sites.length ? `in.(${sites.join(',')})` : 'in.()';
    const orgIds = await orgIdsOf();
    const inOrgs = orgIds.length ? `in.(${orgIds.join(',')})` : 'in.()';
    const [cw, ip, oo] = await Promise.all([
      svc(`presence_connection_writes?site_id=${inSites}&status=in.(proposed,approved)&select=id,title,status,site_id&limit=200`),
      svc(`presence_infra_plans?site_id=${inSites}&status=in.(proposed,approved)&select=id,title,status,site_id&limit=200`),
      orgIds.length ? svc(`presence_org_operations?org_id=${inOrgs}&status=in.(proposed,approved)&select=id,title,status,org_id&limit=200`) : Promise.resolve({ json: [] }),
    ]);
    const plans: PendingPlan[] = [
      ...(cw.json ?? []).map((r: any) => ({ source: 'connected_write' as const, id: r.id, title: r.title, status: r.status, scope: r.site_id })),
      ...(ip.json ?? []).map((r: any) => ({ source: 'infra_plan' as const, id: r.id, title: r.title, status: r.status, scope: r.site_id })),
      ...((oo as any).json ?? []).map((r: any) => ({ source: 'org_operation' as const, id: r.id, title: r.title, status: r.status, scope: r.org_id })),
    ];
    return json({ data: approvalQueue(plans) }, 200, cors);
  }

  // orchestrate an Enterprise rollout — prepare (needs manage_enterprise + the org in the portfolio)
  {
    const m = route.match(/^\/agency\/organizations\/([0-9a-f-]{36})\/rollout\/prepare$/);
    if (m && method === 'POST') {
      if (!can(member.role, 'manage_enterprise')) return forbid(cors);
      const orgIds = await orgIdsOf();
      if (!orgIds.includes(m[1])) return json({ error: 'forbidden', message: 'That organization isn’t in your portfolio.' }, 403, cors);
      let body: any = {}; try { body = await req.json(); } catch { /* */ }
      const op = String(body?.op || '') as OrgOp;
      if (!ORG_OPS.includes(op)) return json({ error: 'bad_op', message: `Operation must be one of: ${ORG_OPS.join(', ')}.` }, 400, cors);
      const targets = (await listLocations(m[1])).map((l: any) => l.id);
      const plan = planOrgOperation(op, m[1], targets);
      const row = await saveOrgOperation(plan, body?.patch || {});
      return json({ data: row }, 200, cors);
    }
  }
  // orchestrate the approval (needs approve_plans) — the sign-off that runs the spine
  {
    const m = route.match(/^\/agency\/organizations\/([0-9a-f-]{36})\/rollout\/([0-9a-f-]{36})\/decide$/);
    if (m && method === 'POST') {
      if (!can(member.role, 'approve_plans')) return forbid(cors);
      const orgIds = await orgIdsOf();
      if (!orgIds.includes(m[1])) return json({ error: 'forbidden', message: 'That organization isn’t in your portfolio.' }, 403, cors);
      let body: any = {}; try { body = await req.json(); } catch { /* */ }
      const verb = body?.decision === 'approve' ? 'approve' : body?.decision === 'abandon' ? 'abandon' : null;
      if (!verb) return json({ error: 'bad_request', message: 'Decide with approve or abandon.' }, 400, cors);
      const row = await decideOrgOperation(m[2], verb, m[1]);   // round eight, L02 #6: only an operation of the organization checked above
      if (!row) return json({ error: 'not_found', message: 'That rollout isn’t open for a decision.' }, 404, cors);
      return json({ data: row }, 200, cors);
    }
  }

  // ── Builder item 347: the owner turns off a client's two-step sign-in for them (a lost
  //    phone, no backup code). Owner only, a fresh code first; the email carries the
  //    studio's brand (routes/backup_codes.ts). ──
  {
    const m = route.match(/^\/agency\/clients\/([^/]+)\/two-step\/off$/);
    if (m && method === 'POST') {
      const { handleTwoStepOff } = await import('../routes/backup_codes.ts');
      const own = member.role === 'owner' ? await ownSiteOf(req.headers.get('x-dds-user-jwt') || '', principal, member).catch(() => null) : null;
      return handleTwoStepOff(req, member, principal, decodeURIComponent(m[1]), own?.id || null, cors);
    }
  }

  return json({ error: 'not_found', message: `No agency route for ${method} ${route}.` }, 404, cors);
}

/** The agency member's OWN studio site — where its money, support and deals
 *  live. The same two-step index.ts uses: RLS (resolveSite) first, then an
 *  active membership for a seat that owns no site. Null when there is none;
 *  the caller degrades honestly (partial). */
// ── The studio's ONE "needs you" list (sales review item 11, Nov 2026) ───────
// Home's list, the bell badge at studio level and the bell's Needs-you tab are
// this one computation; the Inbox's rows feed it.
// Speed (final pass, Nov 8: batch B): no page boot computes it any more. The
// total is kept per agency: fresh for NEEDS_TOTAL_TTL_MS, and shown for up to
// NEEDS_TOTAL_KEEP_MS while the shell refreshes it behind the page
// (/agency/needs-you?only=total). Calls that arrive together share one run.
// The Nov 30 speed test: the list took 1 to 2 s on most pages, so a run is kept a minute
// (NEEDS_KEEP_MS) per studio, person and day, and any write this worker answers forgets every
// kept run (forgetKeptNeeds, from index.ts): a change made here shows at once, one made through
// another worker or by the clock within the minute, and a page that just changed something asks
// with ?fresh=1. What the list says is unchanged; only how often it is worked out.
export const NEEDS_SHARE_MS = 2_000;
export const NEEDS_KEEP_MS = 60_000;
/** Builder 812 (round ten): the studio's open invoices that never went out: no pay link, no first-sent day, no
 *  earlier link (lib/money_state.ts invoiceNotSent decides; the filter only narrows the read). Oldest first, 200 at
 *  most: past that the list is long enough to say so another way. Null when it can't be read, so the list says it
 *  may be missing something rather than that nothing waits; before APPLY-0188 (first_sent_at, link_gen) and
 *  APPLY-0452 (send_on_due) the narrower shapes are tried in turn. */
export async function readUnsentInvoices(siteId: string): Promise<{ rows: Array<{ id: string; title: string | null; amount_cents: number | null; due_date: string | null; deal_id: string | null; created_at: string | null; status: string; stripe_url: string | null; first_sent_at: string | null; link_gen: number | null; processing_since: string | null; payment_for: string | null; recurring_id: string | null; send_on_due: boolean | null; customer_client_id: string | null; customer_site_id: string | null }>; cut: boolean } | null> {
  const { readAll } = await import('../lib/db.ts');
  const base = 'id,title,amount_cents,due_date,deal_id,created_at,status,stripe_url,processing_since,payment_for,recurring_id,customer_client_id,customer_site_id';
  // review of PR 719, S8: every one, a page at a time (readAll), and `cut` when there were more than it reads
  const path = (sel: string) => `presence_invoices?site_id=eq.${siteId}&deleted_at=is.null&status=eq.open&stripe_url=is.null&processing_since=is.null&payment_for=is.null&first_sent_at=is.null&select=${sel}`;
  for (const sel of [`${base},first_sent_at,link_gen,send_on_due`, `${base},first_sent_at,link_gen`]) {
    try { const got = await readAll<any>(path(sel), { order: 'created_at.asc', what: 'invoices not sent yet', max: 2000 }); return got.rows.length ? await (await import('../lib/parts_later.ts')).withoutPartsNotYet(siteId, got) : got; } catch { /* the older shape, then none */ }   // sales item 400: a plan's later payment isn't listed before its time
  }
  return null;   // before APPLY-0188 an invoice can't say it went out, so none is called unsent
}
/** Builder 806 (round ten, with sales-r10's lib/next_step.ts, the one rule the client's page shows): each open deal's
 *  next job, read in batches (readAll, 150 deals a read), never one read per deal. Only the studio's own move on
 *  something that happened is a row on Home: a proposal written and not sent, declined or run out, an agreement to
 *  write or send, building to start once they signed or paid (within a month, or with a signature). Writing the
 *  first proposal for every lead stays on Pipeline. Null when it can't be read: the deal notices stand in, as before. */
// Round ten, after 713: the rule's money jobs (an invoice overdue or not sent, `<step>:overdue:<id>`, `<step>:unsent:<id>`)
// stay off this list: Home has its own row for each invoice. They signed and a plan or a deposit is the studio's move:
// deposit:retainer and deposit:missing are on it.
// Sales item 541: signed, and the deposit is with them, on its way, late or not sent: what the deal says then comes along too
// (needs_you.ts DEPOSIT_HELD), so the signature's own row never says Start building meanwhile.
export const NEXT_JOB_KEYS: ReadonlySet<string> = new Set(['proposal:send', 'proposal:declined', 'proposal:expired', 'agreement:write', 'agreement:send', 'agreement:remake', 'deposit:retainer', 'deposit:missing', 'build:start']);
// Sales item 390: the quiet-deal nudge takes its words from the same rule. With `only` (deal ids) it answers those deals'
// steps whatever they are, a client's move too, with the step's `words` and `state`.
export async function readNextJobs(siteId: string, today: string, nowIso: string, only?: string[]): Promise<Array<{ deal_id: string; deal_title: string; contact_id: string | null; key: string; title: string; words: string; state: string; verb: string; href: string; at: string | null }> | null> {
  try {
    const [{ readAll }, { nextStep, nextHref }, { agreementWaitsFor }, { invoiceNotSent: notSent }, { proposalTotals, acceptedValueCents }, { linesWithPlan }] = await Promise.all([import('../lib/db.ts'), import('../lib/next_step.ts'), import('../routes/sales.ts'), import('../lib/money_state.ts'), import('../lib/sales_lifecycle.ts'), import('../lib/proposal_page.ts')]);
    // the retainer rides on the deal: a plan already set up is no job (the rule's retainerSet)
    const deals = (await readAll<any>(`presence_deals?site_id=eq.${siteId}&deleted_at=is.null&converted_client_id=is.null&stage=in.(lead,qualified,proposal,contract,won)${only ? `&id=in.(${only.join(',')})` : ''}&select=id,title,stage,expected_value_cents,converted_client_id,created_project_id,contact_id,retainer,updated_at`, { order: 'updated_at.desc', what: 'deals' })).rows;
    const ids = deals.map((d) => String(d.id)).filter((x) => UUID_RE.test(x));
    if (!ids.length) return [];
    const chunks: string[][] = [];
    for (let k = 0; k < ids.length; k += 150) chunks.push(ids.slice(k, k + 150));
    const byDeal = (table: string, sel: string) => Promise.all(chunks.map((c) => readAll<any>(`${table}?site_id=eq.${siteId}&deleted_at=is.null&deal_id=in.(${c.join(',')})&select=${sel}`, { order: 'created_at.desc', what: table }).then((r) => r.rows)))
      .then((x) => { const m = new Map<string, any[]>(); for (const r of x.flat()) { const k = String(r.deal_id); const l = m.get(k) || []; l.push(r); m.set(k, l); } return m; });
    const [props, cons, invs] = await Promise.all([
      byDeal('presence_proposals', 'id,deal_id,status,line_items,expires_at,first_viewed_at,decided_at,page,created_at,deleted_at'),
      byDeal('presence_contracts', 'id,deal_id,status,created_at,deleted_at'),
      byDeal('presence_invoices', 'id,deal_id,number,status,purpose,amount_cents,processing_since,due_date,payment_for,recurring_id,stripe_url,first_sent_at,link_gen,created_at,deleted_at,title,created_by,send_on_due'),   // sales item 400: the last three tell a plan's later payment, and one that goes by itself
    ]);
    // a signed agreement's words say whether it asks for a deposit (the rule's deposit:missing): read for the signed ones only
    const signedIds = [...cons.values()].flat().filter((k) => k.status === 'signed').map((k) => String(k.id)).filter((x) => UUID_RE.test(x));
    const bodyOf = new Map<string, any>();
    for (let k = 0; k < signedIds.length; k += 150) for (const r of (await readAll<any>(`presence_contracts?site_id=eq.${siteId}&id=in.(${signedIds.slice(k, k + 150).join(',')})&select=id,body,terms_snapshot`, { order: 'id.asc', what: 'presence_contracts' })).rows) bodyOf.set(String(r.id), { body: String(r.body || ''), terms_snapshot: r.terms_snapshot });
    const monthAgo = new Date(Date.parse(nowIso) - 30 * 86_400_000).toISOString();
    const out: Array<{ deal_id: string; deal_title: string; contact_id: string | null; key: string; title: string; words: string; state: string; verb: string; href: string; at: string | null }> = [];
    for (const d of deals) {
      const id = String(d.id), p = props.get(id) || [], c = cons.get(id) || [];
      // the plan a proposal set and its total, as the deal's own read gives them (routes/sales.ts)
      const props2 = p.map((x) => { const li = linesWithPlan(x); return { ...x, line_items: li, total_cents: proposalTotals(li).total_cents, plan: acceptedValueCents(li).plan }; });
      // care_active null: not read here, so the rule never says "set up monthly care" from it; a null job is no row
      const step = nextStep({ deal: d, now: nowIso, proposals: props2, contracts: c.map((k) => (k.status === 'draft' ? { ...k, waits: agreementWaitsFor(p, k) } : k.status === 'signed' ? { ...k, body: '', ...bodyOf.get(String(k.id)) } : k)),
        invoices: (invs.get(id) || []).map((v) => ({ ...v, not_sent: notSent(v) })), care_active: null, today });
      if (!step || (!only && !DEPOSIT_HELD.test(step.key) && (step.state !== 'todo' || !NEXT_JOB_KEYS.has(step.key)))) continue;
      if (!only && step.key === 'build:start' && !c.some((k) => k.status === 'signed') && String(d.updated_at || '') < monthAgo) continue;   // an old win never made a customer stays on Pipeline
      out.push({ deal_id: id, deal_title: String(d.title || ''), contact_id: d.contact_id ? String(d.contact_id) : null, key: step.key, title: step.title, words: step.words, state: step.state, verb: step.button?.label || 'Open', href: nextHref({ deal: d }), at: d.updated_at ? String(d.updated_at) : null });
    }
    return out;
  } catch { return null; }
}
/** sales item 151: a YYYY-MM-DD the page sent, within a day or so of the clock's; else nothing. Pure. */
export function callerDay(v: unknown, nowIso = new Date().toISOString()): string | undefined {
  const s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const ms = Date.parse(s + 'T00:00:00Z');
  if (!Number.isFinite(ms) || Math.abs(ms - Date.parse(nowIso)) > 2 * 86_400_000) return undefined;   // a day either side of the clock is a time zone; further is a typo
  return s;
}
/** Builder item 853: the reader's own day and clock, as every page that reads Home's list sends them (?today= and ?tzo=).
 *  Both or neither: a clock beside London's day would only move the lines. */
function readerOf(req: Request): { today?: string; tzo?: number } {
  const q = new URL(req.url).searchParams, today = callerDay(q.get('today'));
  return today ? { today, tzo: callerOffsetMinutes(q.get('tzo')) ?? undefined } : {};
}
export function computeStudioNeeds(member: AgencyMember, principal: Principal, jwt: string, now: string, opts: { fresh?: boolean; today?: string; tzo?: number } = {}) {
  const key = `${member.agency_id}:${principal.userId || principal.email || ''}:${opts.today || ''}:${opts.tzo ?? ''}:${homeReach(member.role)}`;   // a different day, or clock (853), is a different list; 783c: and a different reach
  const hit = needsRuns.get(key);
  if (!opts.fresh && hit && Date.now() - hit.at < NEEDS_KEEP_MS) return hit.p;
  if (opts.fresh) gathers.delete(member.agency_id);
  const p = runStudioNeeds(member, principal, jwt, now, opts.today, opts.tzo);
  needsRuns.set(key, { at: Date.now(), p });
  p.catch(() => { if (needsRuns.get(key)?.p === p) needsRuns.delete(key); });
  return p;
}
/** Builder item 358: the host's answer is kept six hours in the process (lib/netlify.ts), and
 *  item 448's count of its publishes half an hour (lib/host_credits.ts). The Nov 30 speed test
 *  (bug 3): the list never waits on the host for them. What this worker already has is used at
 *  once (50 ms is room for what is in memory, never for a call to the host); a read it hasn't made
 *  yet goes on behind the list, kept alive by the edge runtime, and the next list has it. Its
 *  words and its level are the same as before. */
export const HOSTING_WAIT_MS = 50;
export const HOSTING_COUNT_WAIT_MS = 0;
function hostingForList(principal: Principal, now: string): Promise<HostCredits | null> {
  // platform staff only: the hosting account is the platform's, never a studio's to see
  if (principal.kind !== 'staff' || !netlifyConfigured()) return Promise.resolve(null);
  let t: ReturnType<typeof setTimeout> | undefined;
  // item 448: the credits used, counted at the host, so the 75% row can show
  const read = readHostCredits(now, { waitMs: HOSTING_COUNT_WAIT_MS }).catch(() => null);
  keepAlive(read);
  return Promise.race([read, new Promise<null>((r) => { t = setTimeout(() => r(null), HOSTING_WAIT_MS); })]).finally(() => clearTimeout(t));
}
/** Work a list didn't wait for goes on after the answer (Supabase Edge Functions keep it alive). */
function keepAlive(p: Promise<unknown>): void {
  try {
    const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
    if (rt && typeof rt.waitUntil === 'function') rt.waitUntil(p.catch(() => null));
  } catch { /* best effort */ }
}
/** Builder item 460: how many requests crashed since yesterday, for platform staff only (the
 *  server is the platform's, never a studio's to see). Null for everyone else, or on a failed count. */
function crashesForList(principal: Principal, now: string): Promise<number | null> {
  if (principal.kind !== 'staff') return Promise.resolve(null);
  return svcCount(`ops_errors?created_at=gte.${encodeURIComponent(new Date(Date.parse(now) - 24 * 3600_000).toISOString())}`).catch(() => null);
}

/** Builder items 754 and 1210: a daily outside copy has stopped, the database's, the uploaded files' or both, for
 *  platform staff only (the backups are the platform's). What the hourly check kept, never a call out. Null for everyone else, or when it can't be read. */
async function lateCopyForList(principal: Principal): Promise<{ gap: string; what: string } | null> {
  if (principal.kind !== 'staff') return null;
  try {
    const [{ lateCopiesRow }, { readOpsState }] = await Promise.all([import('../ops/copy_alarms.ts'), import('../lib/ops_state.ts')]);
    const row = await readOpsState('outside_reads');
    return row ? lateCopiesRow(row.outside_reads) : null;
  } catch { return null; }
}
async function runStudioNeeds(member: AgencyMember, principal: Principal, jwt: string, now: string, today?: string, tzo?: number) {
    const { needsYouPayload, dealNoticeIds, staleDealNotices } = await needsYouMod();   // round ten: loaded on first use
    const hostingP = hostingForList(principal, now);   // side by side with the reads below
    const crashesP = crashesForList(principal, now);   // builder item 460: platform staff only, beside it
    const lateCopyP = lateCopyForList(principal);   // builder item 754: the same
    // builder 783c (plan 2.7, 2): the studio's own rows (money, deals, requests, its Inbox) are for the roles that
    // reach its whole book; the others get their clients' rows, as before
    const [input, own] = await Promise.all([sharedGather(member.agency_id, now), homeReach(member.role) === 'full' ? ownSiteOf(jwt, principal, member) : Promise.resolve(null)]);
    // item 11: the studio site's own Inbox rows (the SAME builder the Inbox and the
    // bell read), so the list, the bell and the Inbox name one set of things
    const ownFeedP: Promise<any> = own ? buildPortalFeed(jwt, own, principal).catch(() => null) : Promise.resolve(null);
    const ids = input.links.filter((l) => l.status === 'active').map((l) => l.site_id);
    const IN = `site_id=in.(${ids.join(',')})`;
    const none = Promise.resolve({ ok: true, json: [] as unknown[] });
    const swallow = () => ({ ok: false, json: null as unknown });
    const dayBack = new Date(Date.parse(now) - 86_400_000).toISOString();   // builder item 735: a day back; needs_you.ts keeps the ones from the reader's own today
    // builder item 516: bookings still waiting for a yes on the clients' sites (the studio's own are its notices)
    // privacy-r10 (F): a waiting booking names the client's customer, so it is for the roles that reach the whole book
    const bookingSites = homeReach(member.role) === 'full' ? ids : [];
    // builder 812 + 806 (round ten): the invoices written but never sent, and My to-dos, read beside the rest
    const unsentP = own ? readUnsentInvoices(own.id) : Promise.resolve(null);
    const tasksP = own ? Promise.all([import('../routes/sales.ts'), import('../lib/team_owner.ts')]).then(async ([m, t]) => m.loadMyTasks(own.id, principal.userId || null, await t.teamOf(principal).catch(() => null))).catch(() => null) : Promise.resolve(null);
    // builder 806: each deal's next job, by the client page's own rule (lib/next_step.ts)
    const nextP = own ? readNextJobs(own.id, today || now.slice(0, 10), now) : Promise.resolve(null);
    const shortP = own ? import('./plans_short.ts').then((m) => m.readPlansShort(own.id)).catch(() => null) : Promise.resolve(null);   // sales item 374
    const draftsP = own ? import('../routes/drafts.ts').then((m) => m.draftsForHome(own, member.agency_id)).catch(() => null) : Promise.resolve(null);   // sales item 210
    const [recv, supQ, slinkQ, dealsQ, pubQ, connQ, remQ, snQ, bookQ, schedQ, tzQ, spamRows, notify] = await Promise.all([
      own ? import('../routes/sales.ts').then((m) => m.loadReceivables(own)).catch(() => null) : Promise.resolve(null),   // builder item 505: the sales code loads on first use, not at every wake
      // client_id + requester (sales review B2): name a project-less request; the
      // narrow select is the fallback for a database without 0115's column
      own ? svc(`presence_support_requests?site_id=eq.${own.id}&status=in.(open,in_progress)&deleted_at=is.null&select=id,subject,project_id,client_id,requester,created_at,updated_at&limit=200`)
        .then((r) => (r.ok ? r : svc(`presence_support_requests?site_id=eq.${own.id}&status=in.(open,in_progress)&deleted_at=is.null&select=id,subject,project_id,created_at,updated_at&limit=200`))).catch(swallow) : none,
      own ? svc(`presence_service_links?agency_site_id=eq.${own.id}&status=eq.active&select=project_id,customer_client_id,customer_site_id&limit=500`).catch(swallow) : none,
      // next_step/next_step_at land with migration 0089 — a database without it answers "no stale steps", never an error
      own ? svc(`presence_deals?site_id=eq.${own.id}&deleted_at=is.null&stage=in.(lead,qualified,proposal,contract)&next_step=not.is.null&select=id,title,stage,next_step,next_step_at,contact_id,converted_client_id,converted_site_id&limit=500`).then((r) => (r.ok ? r : { ok: true, json: [] })).catch(swallow) : none,
      ids.length ? svc(`presence_publishes?${IN}&select=site_id,status,created_at,error_text&order=created_at.desc&limit=1000`).catch(swallow) : none,
      ids.length ? svc(`presence_connections?${IN}&status=in.(expired,error,revoked)&select=site_id,provider_key,status&limit=500`).catch(swallow) : none,
      own ? svc(`presence_plan_notices?site_id=eq.${own.id}&kind=eq.deal_followup&period=like.invremind:*&created_at=gte.${dayBack}&select=period,body,created_at&limit=500`).catch(swallow) : none,
      // item 70: what's snoozed (APPLY-0146); before the table exists the read fails and nothing is held back
      svc(`presence_needs_snoozes?agency_id=eq.${member.agency_id}&until=gt.${encodeURIComponent(now)}&select=row_key,until,created_at&limit=500`).catch(swallow),
      readWaitingBookings(bookingSites, now),   // the one rule (lib/client_site_needs.ts)
      // builder item 588: publishes set for later and still waiting, and each site's time zone to say when
      ids.length ? svc(`presence_scheduled_publishes?${IN}&status=eq.pending&kind=eq.publish&fired_at=is.null&select=site_id,scheduled_for,created_at&order=scheduled_for.asc&limit=500`).catch(swallow) : none,
      ids.length ? svc(`presence_locations?${IN}&select=site_id,timezone&limit=1000`).catch(swallow) : none,
      // item 126: the client sites whose news and visitor enquiries the studio turned off (a failed read hears everything)
      homeReach(member.role) === 'full' ? import('../lib/spam_week.ts').then((m) => m.spamThisWeek([...ids, ...(own ? [String(own.id)] : [])])).catch(() => []) : [],   // builder item 1442
      readNotify(own?.id),
    ]);
    const rowsOf = <T,>(q: { ok: boolean; json: unknown }): T[] => (q.ok && Array.isArray(q.json) ? (q.json as T[]) : []);
    // Sales review B2: a request with no stamp and no project names its customer
    // through the requester's sign-in (stamped once), or at least their email.
    const supportRows = rowsOf<{ id: string; project_id?: string | null; client_id?: string | null; requester?: string | null; requester_email?: string | null; requester_name?: string | null }>(supQ);
    if (own && supportRows.length) {
      // item 96: when each request last saw a message, read beside the stamp (which can move
      // updated_at, so updated_at can't say); a failed read leaves every request un-aged
      const [owners, activity] = await Promise.all([healSupportOwners(own.id, supportRows), supportActivity(own.id, supportRows as Array<{ id?: unknown; created_at?: unknown }>)]);
      if (activity) for (const r of supportRows) (r as { last_activity_at?: string | null }).last_activity_at = activity[r.id] || null;
      for (const r of supportRows) { const cid = owners.clientOf[r.id]; if (cid && !r.client_id) r.client_id = cid; if (owners.emailOf[r.id]) r.requester_email = owners.emailOf[r.id]; if (owners.nameOf[r.id]) r.requester_name = owners.nameOf[r.id]; }
    }
    const invoices = (recv?.items ?? []) as Array<{ client_id: string | null; deal_id: string | null }>;
    const serviceLinks = rowsOf<{ project_id: string | null; customer_client_id: string | null; customer_site_id: string | null }>(slinkQ);
    const deals = rowsOf<{ id: string; title: string; stage: string; next_step: string | null; next_step_at: string | null; contact_id: string | null; converted_client_id: string | null; converted_site_id: string | null }>(dealsQ);
    // builder 812 + 806: whose each unsent invoice and each to-do is. An invoice names its customer when it was
    // written after the deal became one; otherwise, and for a deal's to-do, the deal says (one batched read)
    const [unsentRead, myTasks, nextJobs, plansShort, drafts] = await Promise.all([unsentP, tasksP, nextP, shortP, draftsP]);
    const unsent = unsentRead ? unsentRead.rows : null, unsentCut = !!unsentRead?.cut;
    const unsentRows = unsent ?? [];
    const taskRows = (myTasks?.all ?? []).filter((t) => t.kind === 'deal_task' || t.kind === 'project_task');
    const dealIdsWanted = [...new Set([
      ...unsentRows.filter((v) => !v.customer_client_id && !v.customer_site_id).map((v) => String(v.deal_id || '')),
      ...unsentRows.map((v) => String(v.deal_id || '')),
      ...taskRows.filter((t) => t.kind === 'deal_task' && (t.for || 'deal') === 'deal').map((t) => String(t.parent_id || '')),
    ].filter((x) => UUID_RE.test(x)))];
    let ownerDealsFailed = false;
    const ownerBatches: string[][] = [];
    for (let k = 0; k < dealIdsWanted.length; k += 100) ownerBatches.push(dealIdsWanted.slice(k, k + 100));   // review S8: short addresses
    const ownerDeals = own && ownerBatches.length ? (await Promise.all(ownerBatches.map((b) => svc(`presence_deals?site_id=eq.${own.id}&id=in.(${b.join(',')})&select=id,title,converted_client_id,converted_site_id,contact_id&limit=100`).catch(swallow))))
      .flatMap((q) => { if (!q.ok) ownerDealsFailed = true; return rowsOf<{ id: string; title: string | null; converted_client_id: string | null; converted_site_id: string | null; contact_id: string | null }>(q); }) : [];
    // sales item 395: a job nobody has started is its customer's (lib/customer_invoices.ts), so its rows say the customer's
    // name and open them, as the same customer's other rows do. Unread, the list says it may be missing something
    const whose = own ? await (await import('../lib/customer_invoices.ts')).customersOfDealsForStudio(own.id, [...ownerDeals, ...deals, ...(nextJobs || [])]) : null;
    if (own && !whose) ownerDealsFailed = true;
    if (whose) for (const d of [...ownerDeals, ...deals]) d.converted_client_id = whose(d) || null;
    const ownerDeal = new Map(ownerDeals.map((d) => [String(d.id), d]));
    // names the portfolio does not know by site: bridged-only customers (by client id) and deal contacts — two batched reads
    const clientIds = [...new Set([
      ...invoices.map((v) => v.client_id), ...serviceLinks.map((l) => l.customer_client_id), ...deals.map((d) => d.converted_client_id), ...supportRows.map((r) => r.client_id),
      ...unsentRows.map((v) => v.customer_client_id), ...ownerDeals.map((d) => d.converted_client_id), ...(plansShort || []).map((p) => p.client_id), ...(nextJobs || []).map((j) => whose?.(j)),
    ].filter((x): x is string => !!x && UUID_RE.test(x)))];
    const contactIds = [...new Set([...deals.map((d) => d.contact_id), ...ownerDeals.map((d) => d.contact_id), ...(nextJobs || []).map((j) => j.contact_id), ...(plansShort || []).map((p) => p.contact_id)].filter((x): x is string => !!x && UUID_RE.test(x)))];
    // Sales item 285: one name for a customer on every page, the business first (lib/customer_names.ts), as Changes and
    // Monthly reports give it. A customer the list knows by their id had the stored name, and a deal its contact's, so
    // Home and the bell called one customer by the person and by the business in the same list. Read beside the rest;
    // what can't be read leaves the stored name
    const siteOfLink = new Map(serviceLinks.filter((l) => l.customer_client_id && l.customer_site_id).map((l) => [String(l.customer_client_id), String(l.customer_site_id)]));
    const [cnQ, ctQ, named] = await Promise.all([
      clientIds.length ? svc(`clients?id=in.(${clientIds.join(',')})&select=id,name,email&limit=1000`).catch(swallow) : none,
      contactIds.length ? svc(`presence_contacts?id=in.(${contactIds.join(',')})&select=id,name,company,email&limit=1000`).catch(swallow) : none,
      own && clientIds.length ? loadCustomerNames(own.id, clientIds.map((id) => ({ clientId: id, customerSiteId: siteOfLink.get(id) || null }))).catch(() => ({})) : Promise.resolve({}),
    ]);
    const businessOf = named as Record<string, { business_name?: string } | undefined>;
    const namesByClient = Object.fromEntries(rowsOf<{ id: string; name: string | null; email: string | null }>(cnQ).map((c) => [c.id, String(businessOf[c.id]?.business_name || c.name || c.email || '')]).filter(([, n]) => n));
    const contactName = Object.fromEntries(rowsOf<{ id: string; name: string | null; company: string | null; email: string | null }>(ctQ).map((c) => [c.id, String(c.company || c.name || c.email || '').trim()]));
    const dealWho = (contactId: string | null | undefined, clientId?: string | null) => (clientId && namesByClient[clientId]) || (contactId && contactName[contactId]) || null;
    const ownFeed = await ownFeedP;
    // builder 812: the titles of the approvals the conversations name ("approved “Homepage”"), read beside the deals below
    const approvalIds = [...new Set(((ownFeed?.client_messages || []) as Array<{ asks?: { decisions?: Array<{ approval_id?: string }> } }>)
      .flatMap((m) => (m?.asks?.decisions || []).map((d) => String(d?.approval_id || ''))).filter((x) => UUID_RE.test(x)))];
    const approvalTitlesP: Promise<Record<string, string>> = own && approvalIds.length
      ? svc(`presence_approvals?site_id=eq.${own.id}&id=in.(${approvalIds.join(',')})&select=id,title&limit=1000`).then((r) => Object.fromEntries(rowsOf<{ id: string; title: string | null }>(r).map((a) => [String(a.id), String(a.title || '').trim()]).filter(([, t]) => t))).catch(() => ({}))
      : Promise.resolve({});
    // the deals the studio's deal notices name — a notice about a deal since
    // converted, lost or deleted is not a row, and it is cleared here
    let ownDeals: Record<string, { stage?: string | null; converted_client_id?: string | null; converted_at?: string | null; deleted_at?: string | null; contact_name?: string | null }> | undefined;
    if (own && ownFeed) {
      const ids = dealNoticeIds(ownFeed.notices || []);
      if (ids.length) {
        const dr = await svc(`presence_deals?site_id=eq.${own.id}&id=in.(${ids.join(',')})&select=id,stage,converted_client_id,converted_at,deleted_at,contact_id`).catch(() => null);
        if (dr && dr.ok && Array.isArray(dr.json)) {
          const dl = dr.json as Array<{ id: string; stage: string; converted_client_id: string | null; converted_at?: string | null; deleted_at: string | null; contact_id?: string | null }>;
          // sales item 298: who each deal is with, so its row names them (the names already read, then the rest in one read)
          const want = [...new Set(dl.map((d) => String(d.contact_id || '')).filter((x) => UUID_RE.test(x) && !contactName[x]))];
          if (want.length) {
            const more = await svc(`presence_contacts?site_id=eq.${own.id}&id=in.(${want.join(',')})&select=id,name,company,email&limit=1000`).catch(swallow);
            for (const c of rowsOf<{ id: string; name: string | null; company: string | null; email: string | null }>(more)) contactName[c.id] = String(c.company || c.name || c.email || '').trim();
          }
          const theirs = whose && await (await import('../lib/customer_invoices.ts')).customersOfDealsForStudio(own.id, dl);   // sales item 395: named as the rows above name them
          ownDeals = Object.fromEntries(dl.map(({ contact_id, ...d }) => [String(d.id).toLowerCase(), { ...d, contact_name: dealWho(contact_id, theirs ? theirs({ ...d, contact_id }) : d.converted_client_id) }]));
          // batch B: the stale ones clear side by side, not one after another
          await (await import('../lib/accepted_notice.ts')).markAgreementsOut(own.id, ownFeed.notices || [], ownDeals, (nextJobs || []).filter((j) => !DEPOSIT_HELD.test(j.key)).map((j) => String(j.deal_id)));   // sales item 399
          if (own.client_id) await Promise.all(staleDealNotices(ownFeed.notices || [], ownDeals).map((n) => clearNotice(String(own.client_id), String(n.kind), String(n.period)).catch(() => {})));
        }
      }
    }
    // builder 812 + 806: each unsent invoice and to-do with its customer, the deal's when the invoice doesn't say
    const projectCustomer = new Map(serviceLinks.filter((l) => l.project_id).map((l) => [String(l.project_id), l]));
    const unsentIn = unsentRows.map((v) => {
      const d = ownerDeal.get(String(v.deal_id || ''));
      return { ...v, customer_client_id: v.customer_client_id || d?.converted_client_id || null, customer_site_id: v.customer_site_id || d?.converted_site_id || null,
        deal: d?.title || null, contact_name: d ? dealWho(d.contact_id, d.converted_client_id) : null };
    });
    const tasksIn = taskRows.map((t) => {
      const d = t.kind === 'deal_task' && (t.for || 'deal') === 'deal' ? ownerDeal.get(String(t.parent_id)) : undefined;
      const l = t.kind === 'project_task' ? projectCustomer.get(String(t.parent_id)) : undefined;
      const customer = t.kind === 'deal_task' && t.for === 'customer' && UUID_RE.test(String(t.parent_id || '')) ? String(t.parent_id) : null;   // a to-do for a customer
      return { kind: t.kind, id: t.id, parent_id: t.parent_id, title: t.title, due: t.due, context: t.context, href: t.href, blocked: t.blocked,
        site_id: d?.converted_site_id || l?.customer_site_id || null, client_id: d?.converted_client_id || l?.customer_client_id || customer };
    });
    // review of PR 719, S7: the studio's own rows (its book, and the reader's to-dos there) are read for the roles that reach it
    const bookReach = homeReach(member.role) === 'full';
    const payload = needsYouPayload({
      book: bookReach,
      nowIso: now, today, tzo, links: input.links, clientNames: input.clientNames, namesByClient, sites: input.sites,
      unsent: unsentIn, tasks: tasksIn, approvalTitles: await approvalTitlesP,
      nextJobs: nextJobs ? nextJobs.map((j) => ({ ...j, contact_name: dealWho(j.contact_id, whose?.(j)) })) : null,
      plansShort: (plansShort || []).map((p) => ({ ...p, contact_name: dealWho(p.contact_id, p.client_id) })),
      invoices: (recv?.items ?? []) as never, reminders: rowsOf<{ period: string; body?: string; created_at: string }>(remQ).map((r) => ({ period: r.period, body: r.body, at: r.created_at })),
      drafts: drafts?.row,
      // privacy-r10 (F): visitors' enquiries on the clients' sites name the people who wrote, so whole-book roles only
      enquiries: homeReach(member.role) === 'full' ? input.enquiries : [], spam: spamRows, bookings: bookQ.rows, support: supportRows.map(({ requester: _r, ...row }) => row), serviceLinks,
      deals: deals.map((d) => ({ ...d, contact_name: dealWho(d.contact_id, d.converted_client_id) })),
      publishes: rowsOf(pubQ), connections: rowsOf(connQ), evidence: input.evidence, plans: input.plans, lastChange: input.lastChange,
      scheduled: (() => { const tz = Object.fromEntries(rowsOf<{ site_id: string; timezone?: string | null }>(tzQ).map((l) => [l.site_id, l.timezone || null])); return rowsOf<{ site_id: string; scheduled_for: string; created_at?: string | null }>(schedQ).map((x) => ({ ...x, tz: tz[x.site_id] || null })); })(),   // builder item 588
      own: ownFeed ? { site_id: own?.id || null, enquiries: ownFeed.enquiries || [], messages: ownFeed.client_messages || [], notices: ownFeed.notices || [], deals: ownDeals } : undefined,
      snoozed: Object.fromEntries(rowsOf<{ row_key: string; until: string }>(snQ).map((x) => [String(x.row_key), String(x.until)])),
      snoozedAt: Object.fromEntries(rowsOf<{ row_key: string; created_at?: string | null }>(snQ).filter((x) => x.created_at).map((x) => [String(x.row_key), String(x.created_at)])),   // bug hunt A2: news after the snooze wakes the row
      quiet: [...quietSites(notify)],   // item 126
      hosting: await hostingP,   // builder item 358
      crashes: await crashesP,   // builder item 460
      lateCopy: await lateCopyP,   // builder item 754
    });
    // partial = a slot could not be read (the list may be missing rows, never wrong ones); own_site=false = no studio site to read money/support/deals from
    // review of PR 719: M1 a failed next-jobs read, S5 a failed conversations read, S8 the invoices not sent past what was
    // read and the owners' deals read: each says the list may be missing something ("couldn't be checked").
    // S7: a Designer's Home never reads the studio's own rows, so their not being read is no gap in it.
    const partial = (bookReach && (!own || !recv || recv.unsure || !ownFeed || !unsent || unsentCut || !myTasks || myTasks.partial || !nextJobs || !plansShort || !drafts || drafts.failed || ownerDealsFailed || !!ownFeed?.conversations_partial)) || [supQ, slinkQ, dealsQ, pubQ, connQ, remQ].some((q) => !q.ok) || !!input.addressesUnread;
    needsTotals.set(needsKey(member.agency_id, member.role, principal.userId || principal.email || ''), { at: Date.now(), total: Number(payload.total) || 0 });   // builder 783c: per studio and per reach; 806: and per reader
    // batch B: the bell's Updates tab — the same feed rows /portal/feed would
    // have sent, so opening the bell is one call, not two feeds
    const update_notices = ownFeed ? (ownFeed.notices || []).filter((n: { tier?: string }) => n && n.tier === 'update') : [];
    // builder list item 47: news per client site for the bell's Updates tab, each naming the
    // site and opening the right place inside it (?client= carries the scope)
    // item 126: repeats fold into one line, and a site the studio turned off stays out
    // builder item 459: a "Published" line goes once a newer publish or a newer change makes it old news
    const oldPublished = stalePublishedNotices(input.notices || [], input.lastChange || {});
    // builder item 905: and a line about an update that went since, or that has an address for its foot now
    if ((input.notices || []).some((n) => n.kind === 'update_held')) (await (await import('../lib/update_held.ts')).settledUpdates(input.notices || [], (id) => (input.sites as Array<{ id: string; client_id?: string }>).find((s) => s.id === id)?.client_id)).forEach((n) => oldPublished.add(n));
    // builder item 630: only the sites the alerts count, the active ones: a booking on a site in the Trash
    // (the plumber test site, Dec 2) listed in the bell's updates though its alerts had gone
    const liveLinks = new Set((input.links || []).filter((l) => l.status === 'active').map((l) => String(l.site_id)));
    const news = siteNews((input.notices || []).filter((n) => !oldPublished.has(n)), input.clientNames, now, 12, quietSites(notify), liveLinks);
    return { ...payload, partial, own_site: !!own, update_notices, news, snooze_ready: !!snQ.ok, events_cut: !!ownFeed?.events_cut, reach: homeReach(member.role) };   // S7: the page words an empty list by it   // review S5: the newest 100 messages and files were read
}

/** Item 47 (pure): the update-tier notices across client sites from the last fourteen days,
 *  newest first, at most twelve, each with the site's name and a link that carries the
 *  client's scope: "Juniper Kitchen — Published 3 changes · View".
 *  Item 126: repeats fold into one line per site and kind ("3 new bookings on Juniper
 *  Kitchen", with how many in `count`, the line in `title` and its one link's words in
 *  `link`), and a site the studio turned off (`quiet`) leaves no news at all. */
export const SITE_NEWS_KINDS: ReadonlySet<string> = new Set(['site_published', 'traffic_spike', 'domain_expiry', 'new_review', 'new_booking',
  'auto_reply_ceiling', 'email_not_sent',   // builder items 391 and 393: a site's automatic replies paused for the day; one of its emails that couldn't be sent
  'update_held']);   // builder item 905: an update that didn't go out
export function siteNews(notices: Array<{ id?: string; site_id: string; kind: string; period?: string; headline?: string; body?: string; created_at?: string }>, names: Record<string, string>, nowIso: string, cap = 12, quiet: ReadonlySet<string> = new Set(), live?: ReadonlySet<string>) {
  const since = new Date(Date.parse(nowIso) - 14 * 86_400_000).toISOString();
  const items = notices
    // builder item 630: given the sites the alerts count (the active ones), a site in the Trash stays out
    .filter((n) => SITE_NEWS_KINDS.has(String(n.kind)) && String(n.created_at || '') >= since && names[n.site_id] && !quiet.has(String(n.site_id).toLowerCase()) && (!live || live.has(String(n.site_id))))
    .map((n) => ({ id: n.id || null, site_id: n.site_id, name: names[n.site_id], kind: n.kind, headline: String(n.headline || ''), body: String(n.body || ''), at: n.created_at || null,
      href: withClient(noticeHrefFor({ kind: String(n.kind), period: n.period }), n.site_id), tier: noticeTier(n.kind) }));
  return foldNews(items).slice(0, cap);
}
const withClient = (href: string, siteId: string) => { const [p, h] = href.split('#'); return p + (p.includes('?') ? '&' : '?') + 'client=' + encodeURIComponent(siteId) + (h ? '#' + h : ''); };

/** The studio's own site, where its settings and its book are kept: builder 783c, the studio's home on record
 *  (member.home_site_id, 783b), the same site for every teammate, so the menu, folders and views, the
 *  notification choices and the portal settings are the team's, not each person's. Only while a studio has no
 *  home on record (before APPLY-0610, or no single site) does today's guess stand in: the caller's own site,
 *  else their oldest seat. */
async function ownSiteOf(jwt: string, principal: Principal, member?: AgencyMember | null): Promise<SiteRow | null> {
  if (!jwt || !member) return null;
  try {
    if (member.home_site_id) {
      const [home] = await loadSites([member.home_site_id]);
      return home || null;
    }
    // privacy-r10 (A): with no home on record, the studio's own site only when it is certain (the one site its first
    // Owner owns); never the caller's own business or their oldest seat, which can be a client's or another business's
    const own = await studioOwnSite(member.agency_id);
    if (!own.ok || !own.site || !own.certain) return null;
    const [site] = await loadSites([own.site.id]);
    return site || null;
  } catch { return null; }
}

/** privacy-r10 (D): the Needs you rows a website-only or no-reach role's list carries: its clients' websites. */
const WEBSITE_ROW_KINDS: ReadonlySet<string> = new Set(['publish', 'broken']);   // F: bookings name the clients' customers

/** What a bulk action says for each site when its engine couldn't load. A job set for later that got it stays queued. */
const NOT_LOADED = 'This didn’t load just now, so nothing was done for this website. Please try again in a few minutes.';

/** Dispatch one existing engine per site, sequentially, each outcome recorded.
 *  Reversibility is inherited: observation/proposal engines change nothing;
 *  publish runs the frozen pipeline whose history restores in one step. */
async function runBulk(action: string, ids: string[], principal: Principal): Promise<Array<{ site_id: string; ok: boolean; note: string }>> {
  const sites = await loadSites(ids);
  // Builder item 761: an engine loads when its action is asked for, since no page of the studio's needs one. One that can't
  // load costs this action alone: each site says so in plain words, and it is written once, where a crash is.
  let lost: Promise<null> | null = null;
  const engine = async <M>(load: Promise<M>): Promise<M> => {
    try { return await load; } catch (e) { await (lost ??= partLost(`Bulk action ${action}`)(e)); throw new Error(NOT_LOADED); }
  };
  // the client names the scope carries (one batched read; the publish path
  // only needs site_id to attribute, the name is for the record)
  const names = new Map<string, string>();
  if (action === 'publish' && sites.length) {
    try {
      const r = await svc(`presence_identity?site_id=in.(${sites.map((s) => s.id).join(',')})&select=site_id,business_name`);
      for (const row of (Array.isArray(r.json) ? r.json : []) as Array<{ site_id: string; business_name?: string }>) if (row.business_name) names.set(row.site_id, String(row.business_name));
    } catch { /* names are cosmetic; attribution does not depend on them */ }
  }
  const results: Array<{ site_id: string; ok: boolean; note: string }> = [];
  for (const site of sites) {
    try {
      if (action === 'observe') { const r = await (await engine(import('../evidence/engine.ts'))).runEvidence(site, 'operator'); results.push({ site_id: site.id, ok: r.ok, note: `${r.item_count} observations` }); }
      else if (action === 'judge') { const r = await (await engine(import('../judgment/engine.ts'))).runJudgment(site); results.push({ site_id: site.id, ok: r.ok, note: 'judged' }); }
      else if (action === 'recommend') { const r = await (await engine(import('../recommendation/engine.ts'))).runRecommendation(site); results.push({ site_id: site.id, ok: r.ok, note: 'recommendations refreshed' }); }
      else if (action === 'moments') { const r = await (await engine(import('../moments/engine.ts'))).runMoments(site); results.push({ site_id: site.id, ok: r.ok, note: `${r.active ?? 0} active moments` }); }
      else if (action === 'coach') { const r = await (await engine(import('../coach/engine.ts'))).runGrowthCoach(site); results.push({ site_id: site.id, ok: r.ok, note: `${r.opportunities} opportunities` }); }
      else if (action === 'review') { const r = await (await engine(import('../reviewer/engine.ts'))).runReview(site, { kind: 'site' }); results.push({ site_id: site.id, ok: r.ok, note: `${r.findings ?? 0} findings` }); }
      else if (action === 'brand_review') { const r = await (await engine(import('../guardian/engine.ts'))).runBrandReview(site, { kind: 'site' }); results.push({ site_id: site.id, ok: r.ok, note: `${r.findings} findings` }); }
      else if (action === 'readiness') { const r = await computeReadiness(site); results.push({ site_id: site.id, ok: !!r, note: r ? 'readiness refreshed' : 'no verified connection' }); }
      else if (action === 'publish') {
        if (site.edition === 'monitor') { results.push({ site_id: site.id, ok: false, note: 'monitor sites never publish' }); continue; }
        // Studio audit change 2 (follow-up): a bulk publish is the STUDIO's hand on
        // each client's site, exactly like the ?client= drill-in — so hand the
        // pipeline a principal scoped to THIS site. lib/actor_kind.ts then records
        // actor_kind 'operator' (platform staff stay 'staff') and the client gets
        // the "Your studio published a change" notice. A per-site copy: the
        // member's own principal is never mutated across the loop.
        const scoped: Principal = { ...principal, scope: { site_id: site.id, name: names.get(site.id) || 'Client' } };
        const resp = await handlePublish(null, site, scoped, {}); // M4: agency bulk — no client idempotency/cooldown per site
        results.push({ site_id: site.id, ok: resp.status === 200, note: resp.status === 200 ? 'published through the one pipeline' : `refused (${resp.status})` });
      }
    } catch (e) {
      results.push({ site_id: site.id, ok: false, note: (e as Error)?.message?.slice(0, 120) || 'failed' });
    }
  }
  return results;
}

/* guided onboarding — a checklist derived from actual state, never a wizard that acts alone */
function onboardingChecklist(s?: { edition?: string; monitor_status?: string | null; brand_started?: boolean; knowledge?: boolean; published?: boolean }) {
  return [
    { step: 'Choose the edition', done: !!s?.edition, how: 'Monitor observes their existing site; Presence hosts a new one. The operator flips it any time.' },
    { step: 'Connect & verify their website (Monitor)', done: s?.monitor_status === 'verified', how: 'One read-only proof — a meta tag, a file, or a DNS record. Nothing on their site changes.' },
    { step: 'Start the Brand Profile', done: !!s?.brand_started, how: 'Three fields carry most of it: personality, words to avoid, reading level.' },
    { step: 'Bring their papers', done: !!s?.knowledge, how: 'A menu or price sheet pasted in — disagreements start surfacing on their own.' },
    { step: 'First observation run', done: !!s?.published || s?.monitor_status === 'verified', how: 'Run observe from the portfolio — moments and queues fill from there.' },
  ];
}
