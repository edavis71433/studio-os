// ── /portal/* — A7 workspace context, members, and client-visibility shares ──
// context: any signed-in caller learns their site-role + capabilities (so the UI
// can present the business-owner workspace vs the simpler client portal).
// members + shares: managing them requires the owner (or the operator) — a
// client_reviewer can never manage members or change what's shared.
//   GET  /portal/context                 — { site_role, capabilities, sees_full_workspace }
//   GET  /portal/members                 — list (owner/operator)
//   POST /portal/members                 — { email, role } add/update (owner/operator)
//   POST /portal/members/:id/revoke      — revoke (owner/operator)
//   GET  /portal/shares                  — current overrides (owner/operator)
//   POST /portal/shares                  — { surface, item_id?, shared } set (owner/operator)
import { json } from '../../_shared/http.ts';
import { projectIdOfApprovalPeriod } from '../lib/approvals.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { capabilitiesOf, siteCan, seatCapabilities, SEAT_WORDS, publishWords, websiteOnly } from '../lib/site_roles.ts';
import { leadIdOfNoticePeriod } from '../lib/commercial.ts';
import type { SiteRole } from '../lib/site_roles.ts';
import { buildNav, landingFor, normalizeHidden } from '../lib/navigation.ts';
import { readReservedJson, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { runAfterResponse } from '../lib/after_response.ts';
import { editionFromPlan, editionFromSite, featuresOf, editionFlags, featureDelta, EDITION_DEFS, type EditionKey } from '../commerce/editions.ts';
import { nextPlanUp, planWords } from '../commerce/catalog.ts';
import { studioMember } from '../agency/auth.ts';
import { filterForRole, visibleTo } from '../lib/visibility.ts';
import { svc, svcCount } from '../lib/db.ts';
import { displayName } from '../lib/dam.ts';
import { resolveSiteRoleCached, listSiteMembers, addSiteMember, changeSiteMemberRole, resendSiteInvite, revokeSiteMember, loadShares, overrideFor, setShare, isSharedStudioSite, listBusinesses } from '../lib/workspace.ts';
import { shownProjects } from '../lib/service_bridge.ts';   // builder 954
import { newsOnly } from '../lib/notifications.ts';
import { loadThreadMarks, newestClientMessageAt, threadUnread } from '../lib/thread_reads.ts';
import { replySide } from '../lib/message_side.ts';
import { shapeClientConversations, studioBellCount, noticeDismissible, NOTICE_ACCOUNT_KINDS, freshEnquiries, invoiceReminderIds, renderableNotices, noticeTier, noticePriority, stalePublishedNotices, noticeHeadline, newEnquiryLine } from '../lib/inbox_feed.ts';
import { clearNotice, heldUpdateOf } from '../lib/notice.ts';
import { settledUpdates } from '../lib/update_held.ts';
import { backOf, dealOfPeriod, withDeals } from '../lib/notice_deal.ts';   // sales item 482
import { lazyRoutes } from '../lib/lazy.ts';   // builder item 761: the drawing code, for the editor's count alone
const { unfinishedSectionsOf } = lazyRoutes(() => import('../lib/unfinished.ts'));
import { healSupportOwners } from '../lib/service_bridge.ts';
import { supportActivityAt } from '../lib/support_activity.ts';

// ── Phase 3 (one source for numbers): the notice rows the bell COUNTS and Today
// RENDERS are the same rows. Drops the client_* throttle notices (their counted
// half is a message/support row) and any invoice reminder whose invoice is no
// longer open — and clears those stale reminders so the badge self-heals. One
// batched invoices read, only when a reminder exists; a failed read keeps every
// reminder (never an under-count). Best-effort end to end.
async function verifiedNotices(site: SiteRow, rows: any[]): Promise<any[]> {
  // builder 954: "Still waiting on the client" is left out while its project is hidden from them or deleted. Left out,
  // not cleared: shown or brought back, the project has it again. A read that fails keeps it.
  const waits = rows.filter((n) => n && n.kind === 'approval_overdue' && projectIdOfApprovalPeriod(n.period));
  const shown = waits.length ? await shownProjects(waits.map((n) => projectIdOfApprovalPeriod(n.period)), site.id).catch(() => null) : null;
  if (shown) rows = rows.filter((n) => !waits.includes(n) || shown.includes(String(projectIdOfApprovalPeriod(n.period))));
  const ids = invoiceReminderIds(rows);
  let open: ReadonlySet<string> | null = null;
  if (ids.length) {
    try {
      const r = await svc(`presence_invoices?site_id=eq.${site.id}&id=in.(${ids.join(',')})&select=id,status&limit=${ids.length}`);
      if (r.ok && Array.isArray(r.json)) open = new Set((r.json as any[]).filter((i) => String(i.status) === 'open').map((i) => String(i.id)));
    } catch { open = null; }
  }
  const { keep: kept, stale } = renderableNotices(rows, open);
  // builder item 459: a "Published" notice goes once a newer publish or a newer change makes it
  // old news (the site's last_change_at, read only when such a notice is here)
  let keep = kept;
  if (kept.some((n) => n && n.kind === 'site_published')) {
    const lc = await svc(`presence_sites?id=eq.${site.id}&select=last_change_at&limit=1`).catch(() => null);
    const lastChange = lc && lc.ok && Array.isArray(lc.json) ? ((lc.json as Array<{ last_change_at?: string | null }>)[0]?.last_change_at ?? null) : null;
    const old = stalePublishedNotices(kept.map((n) => ({ ...n, site_id: site.id })), { [site.id]: lastChange });
    if (old.size) {
      const gone = new Set([...old].map((n: any) => String(n.id || n.period || '')));
      keep = kept.filter((n) => !(n && n.kind === 'site_published' && gone.has(String(n.id || n.period || ''))));
      stale.push(...kept.filter((n) => n && n.kind === 'site_published' && gone.has(String(n.id || n.period || ''))));
    }
  }
  // builder item 893: "Did …'s appointment happen?" goes once it is answered, canceled or moved (loaded late, only when one is here)
  if (keep.some((n) => n && n.kind === 'booking_followup')) {
    const over = await import('../lib/booking_past.ts').then((m) => m.overAsks(site.id, keep)).catch(() => [] as any[]);
    if (over.length) { keep = keep.filter((n) => !over.includes(n)); stale.push(...over); }
  }
  // stale = a paid invoice's reminder, an older week's copy of a still-open
  // nudge, or "Proposal accepted" once the deal is signed — each cleared by its
  // own kind + exact period, so nothing else can be touched.
  if (stale.length && site.client_id) {
    // item 90: all at once; one after another, they held up the bell
    await Promise.all(stale.filter((n) => n.kind && n.period).map((n) => clearNotice(String(site.client_id), String(n.kind), String(n.period)).catch(() => {})));
  }
  const went = await settledUpdates(keep, () => site.client_id, site.id);   // builder item 905: an update that went since, or has an address now
  return went.size ? keep.filter((n) => !went.has(n)) : keep;
}
import { missingColumnSignal } from '../lib/inbound_email.ts';
import { requireFresh } from '../lib/fresh_code.ts';   // builder item 191
const { alertOwner } = lazyRoutes(() => import('../lib/security_alerts.ts'));
import { publishedOnce, siteState } from '../lib/site_live.ts';
import { notesNow } from '../moments/contract.ts';   // builder items 590 and 914

export { reviewerAllowed, memberWriteGate } from '../lib/member_gate.ts';   // builder item 761: the router asks them before any route loads

async function requireManager(jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<{ role: SiteRole } | Response> {
  const role = await resolveSiteRoleCached(principal, jwt, site.id);
  // Managing PEOPLE (members + what clients see) is the 'invite' capability
  // alone. 'configure' is settings power, deliberately NOT people power — a
  // developer can configure the site but must never add members or reshape
  // client visibility (matches the capability table's own comment).
  if (!siteCan(role, 'invite')) {
    return json({ error: 'forbidden', message: 'Only the account owner can manage who sees what.' }, 403, cors);
  }
  return { role };
}

/** A managed client's first name as their studio has it (lib/customer_names.ts:
 *  the person behind the customer, else the record's own name). '' when unknown. */
async function clientGreetingName(agencySiteId: string, clientId: string, siteId: string): Promise<string> {
  const { loadCustomerNames, greetingName } = await import('../lib/customer_names.ts');
  const q = await svc(`clients?id=eq.${clientId}&select=name,email,contact_email&limit=1`);
  const c = q.ok && Array.isArray(q.json) ? q.json[0] : null;
  const named = await loadCustomerNames(agencySiteId, [{ clientId, clientName: c?.name, customerSiteId: siteId, to: c?.contact_email || c?.email }]);   // sales item 453: who signs in, when they're on file
  return greetingName(named[clientId]);
}

export async function handlePortalContext(jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>, scopedName?: string | null) {
  const role = await resolveSiteRoleCached(principal, jwt, site.id);
  const isOperator = principal.kind === 'staff' || principal.kind === 'system';
  // builder item 220: a member's own seat says what they may do, a Designer's publish switch included
  const seat = principal.member?.site_id === site.id ? principal.member : null;
  const caps = seat ? seatCapabilities(seat) : capabilitiesOf(role);
  const seesFull = siteCan(role, 'view_all');
  const showApprovals = visibleTo(role, 'approvals');
  const reader = String(principal.userId || principal.email || 'anon'); // same key /notifications(/read) uses
  // Invited to work on this site, so not the customer a bridged site's client surface is for.
  const worksOnSite = role === 'business_staff' || role === 'developer' || role === 'designer';

  // ONE concurrent wave for every independent read on this boot path — agency
  // membership, the bridged-customer links, the entitlement plan, and BOTH
  // attention (bell badge) waves that used to run serially. The predicates are
  // unchanged: a caller without the capability never fires the studio-only
  // reads — their slot resolves to the empty shape ('none') instead. Every
  // best-effort slot swallows its own failure so one bad read never costs the
  // others (same net effect as the old per-block try/catch).
  // Final pass (Nov 8, S1): a studio's request waiting on this site's OWNER (the
  // shell shows it with Accept / Decline). Started now, read after the wave below.
  const studioReqP: Promise<Array<{ id: string; studio: string }>> = role === 'business_owner' && !scopedName && !isOperator && !worksOnSite
    ? import('./connect_requests.ts').then((m) => m.studioRequestsFor(site, principal)).catch(() => [])
    : Promise.resolve([]);
  // builder item 83: the businesses this person can switch between (someone invited
  // somewhere, with two or more); started now, read at the end
  const businessesP = !isOperator && !scopedName ? listBusinesses(jwt, principal).catch(() => []) : Promise.resolve([]);
  // builder item 220: the business a member's role card names ("You're a Designer on …"); a seat only
  const seatBusinessP: Promise<string> = seat && !isOperator && !scopedName
    ? svc(`presence_identity?site_id=eq.${site.id}&select=business_name&limit=1`).then((r) => String(((r.json as any[]) || [])[0]?.business_name || '').trim()).catch(() => '')
    : Promise.resolve('');
  // builder item 548: the platform's notice for every client, read beside the rest (kept a minute per worker)
  const noticeP = !isOperator && !scopedName && (role === 'client_reviewer' || !worksOnSite) ? import('../lib/portal_notice.ts').then((m) => m.portalNoticeForClients()).catch(() => null) : Promise.resolve(null);
  const none = Promise.resolve({ ok: true, json: [] as any[] });
  const swallow = () => ({ ok: false, json: null as any });
  const [agencyMember, linksQ, ent, nQ, iQ, wQ, fQ, eQ, supQ, seenQ, msgQ, cmQ, liveQ] = await Promise.all([
    // agency membership drives the Agency nav section (reviewers never need it)
    role !== 'client_reviewer' ? studioMember({ jwt, studioWant: principal.studioWant }).catch(() => null) : Promise.resolve(null),
    // Bridged-customer links (see isManagedClient below). Fired without waiting on
    // the agency lookup — the old !isAgency guard moved to the CONSUMER, so an
    // agency operator's result is simply discarded, never acted on.
    site.client_id && !isOperator && !scopedName && !worksOnSite
      ? svc(`presence_service_links?customer_client_id=eq.${site.client_id}&status=eq.active&select=project_id,agency_site_id&limit=50`).then((r) => ((r.json as any[]) || [])).catch(() => null)
      : Promise.resolve(null),
    // Phase D: the licensed plan (shared per-request memo — the boundary gate already read this row)
    site.client_id
      ? import('../middleware/entitlement.ts').then((m) => m.entitlementFor(principal, site.client_id)).catch(() => null)
      : Promise.resolve(null),
    // Phase FLOW: active notices (owner surfaces only; bounded — the badge caps out anyway)
    // period rides along so the badge counts what Today renders (one row per subject — renderableNotices); so does the
    // time (sales item 371): without it a proposal accepted after a signature read as settled, and was cleared from here
    seesFull ? svc(`presence_plan_notices?site_id=eq.${site.id}&status=eq.active&select=id,kind,period,created_at,body&limit=100`).catch(swallow) : none,
    // proposed plans/writes are pure counts — HEAD + count=exact, flat cost at any size
    showApprovals ? svcCount(`presence_infra_plans?site_id=eq.${site.id}&status=eq.proposed`) : Promise.resolve(0),
    showApprovals ? svcCount(`presence_connection_writes?site_id=eq.${site.id}&status=eq.proposed`) : Promise.resolve(0),
    showApprovals ? svc(`presence_media?site_id=eq.${site.id}&asset_status=eq.pending&deleted_at=is.null&select=id,metadata`).catch(swallow) : none, // DAM-2: files awaiting approval
    // FIX 1: brand-new website enquiries must ring the bell too (owner surfaces only).
    seesFull ? svc(`presence_form_submissions?site_id=eq.${site.id}&spam=eq.false&status=eq.new&select=id&limit=50`).catch(swallow) : none,
    // P2-D (studio side): open support requests + unread client messages need triage
    seesFull ? svc(`presence_support_requests?site_id=eq.${site.id}&status=in.(open,in_progress)&deleted_at=is.null&select=id&limit=50`).catch(swallow) : none,
    seesFull ? svc(`presence_activity_reads?site_id=eq.${site.id}&reader=eq.${encodeURIComponent(reader)}&select=last_seen_at&limit=1`).catch(swallow) : none,
    // FD-N: a client's message — AND their approval decisions / survey answers —
    // must reach the bell/Today, not only the Inbox.
    // client_upload + task_done were absent here, so a client's FILE never rang
    // the bell at all (uploads were invisible in-app end to end) and a completed
    // client to-do went unseen. Both are stamped detail.from='client' by the
    // client door, so the from-client filter below still keeps the studio's own
    // actions out of its own badge.
    seesFull ? svc(`presence_project_events?site_id=eq.${site.id}&kind=in.(message,approval_decided,survey_submitted,client_upload,task_done)&select=created_at,kind,detail,actor_kind,project_id&order=created_at.desc&limit=50`).catch(swallow) : none,   // project_id: sales item 206 (its conversation's read mark)
    // G11: open client feedback on the shared draft — one HEAD count (owner
    // surfaces only; null on any failure, incl. a database without 0112 yet).
    seesFull ? svcCount(`presence_section_comments?site_id=eq.${site.id}&author_kind=eq.client&status=eq.open&deleted_at=is.null`) : Promise.resolve(0),
    // builder item 458: the one live rule's two facts, so the Overview's Website tile says Offline
    // or Not answering as Sites does (a failed read leaves the published-once answer)
    svc(`presence_sites?id=eq.${site.id}&select=offline_at,uptime_fail_streak&limit=1`).catch(swallow),
  ]);
  const isAgency = !!agencyMember;
  // builder 784a: the studios this person works in, for Switch studio (two or more; [] otherwise)
  const studiosP = agencyMember ? import('../lib/studio_home.ts').then((m) => m.studiosOf(jwt, String((agencyMember as any).agency_id || ''))).catch(() => []) : Promise.resolve([]);

  // Bridged-customer detection (presentation only): the signed-in user is an
  // agency's CLIENT signed into their OWN site (converted from a deal → provisioned
  // as its business_owner). They must get the calm CLIENT experience (client.html),
  // NOT the operator workspace. Signal: site.client_id set AND ≥1 ACTIVE
  // service_link keyed by THIS customer (customer_client_id) — the CUSTOMER side of
  // the bridge. Guarded so an agency operator who scope-switched INTO this customer
  // (isAgency / isOperator / scopedName) KEEPS the operator tools, a staff or
  // developer seat keeps theirs (worksOnSite), and a plain studio owner (no
  // customer-side link) is never mistaken for a client.
  // The lookup rides the wave above so the attention block below reuses it (no 2nd query).
  const customerLinks: any[] | null = isAgency ? null : linksQ;
  const isManagedClient = !!(customerLinks && customerLinks.length > 0);
  // builder list item 59: a managed client's pages carry their studio's name and logo (routes/studio_brand.ts)
  const studioSiteId = isManagedClient ? String(customerLinks![0]?.agency_site_id || '') : '';
  // builder list item 236: the client opened their portal (at most once an hour, after the answer)
  if (isManagedClient && site.client_id) runAfterResponse(import('../lib/portal_people.ts').then((m) => m.stampPortalSeen(String(site.client_id))));
  // builder list item 179: and the client's own first name, from the studio's record
  // of them, so Home greets the person and not their sign-in. Read beside the brand.
  // builder 729: a past client's portal (read-only, then closed), and a deleted customer's (closed at once); never for the studio inside
  // review of PR 705, S4: a Co-owner (a business_owner seat) sees the same closed or read-only page
  const phaseP = !isAgency && !isOperator && !scopedName && (!seat || seat.role === 'business_owner') && !worksOnSite && role === 'business_owner' && site.client_id ? closingPhase(site) : Promise.resolve(null);
  const [studio, clientFirstName, portalSettings] = await Promise.all([
    studioSiteId ? import('./studio_brand.ts').then((m) => m.studioBrandOf(studioSiteId)).catch(() => null) : Promise.resolve(null),
    studioSiteId && site.client_id ? clientGreetingName(studioSiteId, String(site.client_id), site.id).catch(() => '') : Promise.resolve(''),
    // builder list items 229 and 233: what this client's studio shows them (a failed read hides nothing)
    studioSiteId ? import('../lib/portal_settings.ts').then((m) => m.readPortalSettings(studioSiteId).then((s) => ({ off: m.resolveOff(s, site.id), welcome: s.welcome, home_off: s.home_off, signin: s.signin, reply: s.reply }))).catch(() => null) : Promise.resolve(null),
  ]);

  // Phase D: resolve the FEATURE edition from the licensed plan (falls back to
  // the site edition when no entitlement plan is recorded). Navigation adapts to
  // it automatically — one nav, many editions. Never throws on missing rows.
  let editionKey: EditionKey = editionFromSite(site.edition, { isAgency });
  let planKey: string | null = null;
  const plan = ent?.plan;
  if (plan) { planKey = String(plan); editionKey = editionFromPlan(planKey); }

  // Phase P: the honest upsell — the next self-serve rung + what it GAINS (from
  // featureDelta, so it can never overpromise). Shown only to owners (never to
  // client reviewers or operators); null at the top of the ladder = no card.
  let upsell: { plan_key: string; name: string; tagline: string; monthly: number | null; gains: string[]; gives_up: string[] } | null = null;
  if (planKey && role === 'business_owner' && !isOperator) {
    const next = nextPlanUp(planKey);
    if (next) {
      const delta = featureDelta(editionKey, editionFromPlan(next.key));
      // HONEST both ways: if the "next rung" would switch anything OFF (e.g.
      // Monitor → CMS loses Moments/Connections/AI), the card must say so —
      // an upsell that silently removes what they use is a trust-killer.
      upsell = { plan_key: next.key, name: next.name, tagline: next.tagline || '', monthly: next.monthly, gains: delta.gained.slice(0, 4), gives_up: delta.lost.slice(0, 4) };
    }
  }

  // Phase FLOW: one "needs you" count powers the shell bell badge on EVERY page,
  // so the owner sees there's something waiting without clicking into the portal.
  // All the reads already landed in the wave above; best-effort so the shell
  // never breaks on it.
  // The arithmetic itself is PURE (lib/inbox_feed.ts studioBellCount) — including
  // the two rules that used to be inline and untestable: the lead_followup ↔
  // new-enquiry dedupe, and (R-fix F1) leaving the four client_* portal notices
  // OUT of the count. Those notices are the operator email's throttle key and
  // still render in the bell rail; counting them too double-counted every client
  // action, and nothing ever cleared them, so the badge only ever rose.
  let attention_count: number | null = 0;
  let attention_stale = false;
  try {
    // Sales item 206: a client event (a message, an approval, an upload, a survey, a to-do done) is off
    // the bell once the Inbox's list has been on screen since it came in: the Inbox moves this "seen"
    // mark then (POST /notifications/read, to the moment the list was read), though it marks no notice
    // read. Opening the event's conversation takes it off too (presence_thread_reads); those marks are
    // read only while an event is newer than the seen mark, so between a client's action and the
    // studio's next look at the Inbox. Every other page boot reads nothing more.
    const lastSeenAt = (seenQ.json as any[])?.[0]?.last_seen_at || null;
    const threadMarkAt = seesFull ? await conversationMarksFor(site.id, reader, ((msgQ.json as any[]) || []), lastSeenAt).catch(() => null) : null;
    attention_count = studioBellCount({
      threadMarkAt,
      notices: await verifiedNotices(site, ((nQ.json as any[]) || [])),
      newEnquiries: ((eQ.json as any[])?.length || 0),
      proposedPlans: (iQ || 0),
      proposedWrites: (wQ || 0),
      filesPending: role === 'client_reviewer' && (await isSharedStudioSite(site.id)) !== false ? 0 : ((fQ.json as any[]) || []).filter((m) => (m.metadata || {}).pending_replace).length,   // review finding 5
      openFeedback: (cmQ || 0),
      // P2-D: service delivery folds into the ONE attention surface (no second
      // bell). Both slots resolve empty for a caller without view_all, so the
      // predicate lives in the reads above, not in a second branch here.
      openSupport: ((supQ.json as any[])?.length || 0),
      clientEvents: ((msgQ.json as any[]) || []),
      lastSeenAt,
    });
  } catch { /* the badge is best-effort — never block the shell on it */ }
  // Sales review item 11 (Nov 2026): at STUDIO level the badge is the studio's
  // ONE needs-you list total — the same number Home heads its list with and the
  // bell's Needs-you tab lists (agency/routes.ts). On any failure the count
  // above stands.
  // Final pass (Nov 8, batch B): a page boot never computes that list (55–60
  // reads, 0.3–0.5 s, on every page). It shows the kept total; when that is
  // stale or missing it says so, and the shell refreshes the badge behind the
  // page. Missing = null ("not known yet"), never the site's own count.
  if (agencyMember && !scopedName && seesFull) {
    try {
      const { keptStudioNeedsTotal } = await import('../agency/kept_needs.ts');
      const kept = keptStudioNeedsTotal(String((agencyMember as any).agency_id || ''), String((agencyMember as any).role || ''), String(principal.userId || principal.email || ''));   // builder 783c: per reach; 806: the reader's own list
      attention_count = kept ? kept.total : null;
      attention_stale = !kept || !kept.fresh;
    } catch { /* keep the site count */ }
  }

  // The bridged CUSTOMER's own badge (their unread client-visible delivery
  // activity) needs reads that DEPEND on their bridge links, so it stays here.
  try {
    if (!seesFull && site.client_id && !websiteOnly(role)) {   // builder items 220 and 495: a Designer's or Developer's bell counts nothing of the business
      const links = customerLinks ?? (((await svc(`presence_service_links?customer_client_id=eq.${site.client_id}&status=eq.active&select=project_id,agency_site_id&limit=50`)).json as any[]) || []);
      if (links.length) {
        const s = links[0].agency_site_id; const ids = await shownProjects(links.filter((l) => l.agency_site_id === s).map((l) => l.project_id), s);   // builder 954
        const [seen, ev] = await Promise.all([
          svc(`presence_activity_reads?site_id=eq.${s}&reader=eq.${encodeURIComponent('client:' + site.client_id)}&select=last_seen_at&limit=1`),
          ids.length ? svc(`presence_project_events?site_id=eq.${s}&project_id=in.(${ids.join(',')})&client_visible=is.true&select=kind,created_at,detail&order=created_at.desc&limit=100`).then(newsOnly) : Promise.resolve({ json: [] as any[] }),   // builder 895: the studio's, not their own
        ]);
        const lastSeen = (seen.json as any[])?.[0]?.last_seen_at || null;
        attention_count = (attention_count || 0) + await (await import('../lib/news_now.ts')).newsCount(String(s), (ev.json as any[]) || [], lastSeen);   // builder 1039: the same lines the bell shows
      }
    }
  } catch { /* best-effort */ }

  // Oct 2026 nav cut: "Get started" is listed only until the site is live — the
  // site row already in hand says so (deploy_reconcile stamps status 'live' +
  // last_published_at on the first successful publish).
  const siteLive = publishedOnce(site);   // item 261: the one rule
  const liveFacts = (liveQ && (liveQ as { ok?: boolean }).ok && Array.isArray((liveQ as { json?: unknown }).json)) ? ((liveQ as { json: Array<Record<string, unknown>> }).json[0] || {}) : {};
  const siteStateNow = siteState(site, { id: site.id, ...liveFacts });   // item 458: the words Sites and Home use
  // Item 54: at studio level, the areas this studio took out of its menu (a reserved row on
  // its own site, which is the site in hand when nothing is scoped). A failed read hides nothing.
  const hiddenSections = (isAgency && !scopedName) ? normalizeHidden(await readReservedJson(site.id, RESERVED_NAMES.navHidden)) : [];
  const navCtx = { role, edition: site.edition, capabilities: caps, isAgency, isOperator, editionKey, isManagedClient, scoped: !!scopedName, siteLive, hiddenSections };
  // `default`: the one the server opens when nothing is picked (owned first, else the oldest seat), so a page can open it with no ?client=
  const businesses = (await businessesP).map((b, i) => ({ site_id: b.site_id, name: b.name, role: b.role, role_words: b.owned ? 'Owner' : (SEAT_ROLE_WORDS[b.role] || b.role), current: b.site_id === site.id, default: i === 0 }));
  return json({ data: {
    site_role: role,
    capabilities: caps,
    studio: studio ? { ...studio, site_id: studioSiteId } : studio,   // builder list item 59: { name, logo_url, accent } for a managed client, else null; item 340: and the studio's site, for the portal's app details
    client_first_name: clientFirstName || null,   // builder list item 179: the name on the studio's record of this client
    portal: await shownPortal(phaseP, portalSettings),              // builder list items 229 and 233: { off, welcome, home_off } for a managed client, else null
    edition: site.edition,               // 'monitor' | 'presence' (site hosting dimension)
    site_live: !!siteLive,               // sales review item 24: the client Overview's Website tile (hosted elsewhere · live · not live yet)
    site_state: { key: siteStateNow.key, words: siteStateNow.words, ...(siteStateNow.down ? { down: true } : {}) },   // builder item 458: the one rule's state for that tile (Offline, Not answering)
    edition_key: editionKey,             // Phase D: the FEATURE edition (cms_only … enterprise)
    edition_name: EDITION_DEFS[editionKey]?.name || '',
    plan_words: planWords(planKey),     // builder item 426: the plan as Sites says it ("Website + tools"); '' with no plan on file
    edition_features: featuresOf(editionKey),
    edition_flags: editionFlags(editionKey),
    plan_key: planKey,                   // Phase P: what they own, by name
    upsell,                              // Phase P: the next rung + honest gains (null at the top)
    is_agency: isAgency,
    is_operator: isOperator,
    is_managed_client: isManagedClient,  // a converted/bridged customer on their OWN site → client experience (client.html), not operator tools
    portal_phase: await phaseP,          // builder 729: { state: 'read_only', ended, until } or { state: 'closed' }, with the studio's name and email; null otherwise
    sees_full_workspace: siteCan(role, 'view_all'),
    is_client_portal: siteCan(role, 'view_shared') && !siteCan(role, 'view_all'),
    // builder item 220: a member's own role in one sentence, for their own screen (null for an owner, a studio or staff)
    my_role: seat && !isOperator && !scopedName && SEAT_WORDS[role] ? { role, name: SEAT_WORDS[role].name, you: SEAT_WORDS[role].you, publish: publishWords(seat), can_publish: websiteOnly(seat.role) ? seat.can_publish === true : null, business: (await seatBusinessP) || null } : null,
    landing: landingFor(navCtx),
    scope: scopedName ? { site_id: site.id, name: scopedName } : null,   // SC-1: agency drill-in → the breadcrumb "Studio › {name}"
    attention_count,                     // Phase FLOW: the shell bell badge (notices + pending approvals); null = not known yet (studio level, batch B)
    attention_stale,                     // batch B: the shell refreshes a stale or missing studio total behind the page
    studio_requests: await studioReqP,   // final pass S1: studios asking this owner to connect
    businesses,                          // builder item 83: [] unless this person can switch between two or more businesses
    studios: await studiosP,             // builder 784a: [] unless this person works in two or more studios ({ agency_id, name, role_words, current, default })
    studio_id: agencyMember ? String((agencyMember as any).agency_id || '') || null : null,   // builder 784a: the studio this request worked in
    business: businesses.find((b) => b.current) || null,   // …and which one this is
    nav: buildNav(navCtx),               // the ONE navigation source of truth, edition- + entitlement-filtered
    platform_notice: (isManagedClient || role === 'client_reviewer') ? await noticeP : null,   // builder item 548: { text, tone } at the top of the portal, or null
  } }, 200, cors);
}

// ── Builder list item 232 (Nov 2026): a client's portal as they see it, for their studio
//    (client.html?preview=, drilled into the client with x-dds-preview). Only what the portal
//    reads, built as the client's own context would be; nothing about the studio member, no
//    bell, and nothing stamped as seen. The first preview ticks item 236's set-up list. ──
/** Builder 729: a past client's portal, read-only and then closed, with the studio's name and email; null otherwise. */
const closingPhase = (site: SiteRow) => import('../lib/portal_closing.ts').then(async (m) => {
  const f = await m.portalPhaseFor(site);
  if (f.phase.state !== 'closed' && f.phase.state !== 'read_only') return null;
  const w = await m.studioWords(f.studioSiteId);
  return { ...f.phase, studio_name: w.name, studio_email: w.email };
}).catch(() => null);
/** Builder item 1084: the portal's settings as they are for this client, a past one's without what they can't use any more. */
const shownPortal = async <P extends { off?: string[]; home_off?: string[] }>(phase: { state: string } | null | Promise<{ state: string } | null>, portal: P | null) =>
  ((await phase)?.state === 'read_only' ? (await import('../lib/portal_closing.ts')).endedPortal(portal) : portal);
export async function handlePortalPreviewContext(site: SiteRow, scope: { site_id: string; name: string }, principal: Principal, cors: Record<string, string>) {
  const rows = (q: { ok?: boolean; json?: unknown }) => (q && q.ok !== false && Array.isArray(q.json) ? q.json as any[] : []);
  const [links, who] = site.client_id ? await Promise.all([
    svc(`presence_service_links?customer_client_id=eq.${site.client_id}&status=eq.active&select=project_id,agency_site_id&limit=50`).then(rows).catch(() => []),
    svc(`clients?id=eq.${site.client_id}&select=email,contact_email&limit=1`).then(rows).catch(() => []),
  ]) : [[], []];
  const studioSiteId = String(links[0]?.agency_site_id || '');
  // builder item 451: say who and why, and send the name so the page keeps its strip and Back
  if (!studioSiteId) return json({ error: 'not_a_client', preview: { site_id: site.id, name: scope.name }, message: `${String(scope.name || '').trim() || 'This customer'} isn’t linked to a project with you yet, so there’s no portal to show. It opens once they have one.` }, 409, cors);
  const { readPortalSettings, resolveOff, markPreviewed, normalizePortal } = await import('../lib/portal_settings.ts');
  const [studio, clientFirstName, ps, phase] = await Promise.all([
    import('./studio_brand.ts').then((m) => m.studioBrandOf(studioSiteId)).catch(() => null),
    clientGreetingName(studioSiteId, String(site.client_id), site.id).catch(() => ''),
    readPortalSettings(studioSiteId), closingPhase(site),
  ]);
  if (!ps.previewed_at) runAfterResponse(updateReservedJson(studioSiteId, RESERVED_NAMES.portalSettings, (cur) => markPreviewed(normalizePortal(cur)), principal.email || 'studio').catch(() => null));
  return json({ data: {
    site_role: 'business_owner', capabilities: capabilitiesOf('business_owner'),
    studio, client_first_name: clientFirstName || null,
    portal: await shownPortal(phase, { off: resolveOff(ps, site.id) as string[], welcome: ps.welcome, home_off: ps.home_off as string[], signin: ps.signin, reply: ps.reply }),
    edition: site.edition, site_live: publishedOnce(site),
    is_agency: false, is_operator: false, is_managed_client: true, sees_full_workspace: siteCan('business_owner', 'view_all'), is_client_portal: false,
    landing: '/client.html', scope: null, attention_count: 0, attention_stale: false, studio_requests: [], businesses: [], business: null, nav: [],
    portal_phase: phase,   // builder item 909: the closing words they see
    preview: { site_id: site.id, name: scope.name, email: String(who[0]?.email || who[0]?.contact_email || '') },
    platform_notice: await import('../lib/portal_notice.ts').then((m) => m.portalNoticeForClients()).catch(() => null),   // builder item 548: what the client sees at the top now
  } }, 200, cors);
}

// Phase FLOW: where each notice kind sends the owner when tapped in the bell —
// straight to the page that resolves it, not a generic landing (one fewer hop).
const NOTICE_HREF: Record<string, string> = {
  lead_followup: '/inbox.html#enquiries',
  website_enquiry: '/inbox.html#enquiries',   // FIX 1: a brand-new website enquiry → the Inbox's Enquiries view
  connection_expired: '/connections.html', // FIX 2: a degraded connection → reconnect
  missing_required: '/presence.html#pages',  // FIX 4: a section blocking publish → the overview's Pages (content-tree.html retired, Oct 2026)
  deal_signed: '/pipeline.html',   // W1: a client accepted/signed → convert them from Pipeline
  deal_followup: '/pipeline.html', // CRM: a stale deal needs a nudge
  support_aging: '/projects.html', // service edge #3: an aging support request needs a reply (support lives in the project view)
  invoice_paid: '/pipeline.html',  // money landed → the deal it landed on
  invoice_upcoming: '/pipeline.html',   // item 47: a recurring invoice goes out in three days → that deal's Billing (noticeHrefFor deep-links it)
  invoice_void_paid: '/pipeline.html',   // 0119: money landed on a WITHDRAWN invoice → the deal, where the voided row is
  publish_failed: '/presence.html#publish',
  studio_published: '/presence.html',   // audit change 2: the client's studio published for them → their Website overview
  site_published: '/presence.html',     // builder list item 47: a publish finished → the Website overview (the studio's bell carries ?client=)
  traffic_spike: '/analytics.html',     // builder list item 47: a busy day → Analytics, where the visitors came from
  auto_reply_ceiling: '/inbox.html#enquiries',   // builder list item 391: the day's automatic replies used up → the enquiries waiting for a reply
  upload_refused: '/files.html',        // builder list item 395: a file that wasn't what it said it was, taken out of Files
  upload_warning: '/files.html',        // builder item 496: a file whose name says it holds passwords, or an older file that didn't pass the check
  site_down: '/presence.html#foundations',   // a confirmed outage → the foundations desk (domain/hosting/health)
  domain_expiry: '/presence.html#domain',
  domain_spend: '/sites.html',   // round eight (review 07 #1): a client spent the studio's money on a domain → that client's Domain card (noticeHrefFor)
  search_setup: '/presence.html#search',
  welcome_back: '/today.html',
  // about the plan (builder item 928: they opened the website's Business details) → Settings, Your plan
  capacity: '/settings.html#billing', trial_ending: '/settings.html#billing', trial_ended: '/settings.html#billing',
  payment_trouble: '/settings.html#billing', account_lapsed: '/settings.html#billing',
  winddown_reminder: '/settings.html#billing', win_back: '/settings.html#billing', deletion_requested: '/settings.html#billing',
  client_said_paid: '/invoices.html',   // builder item 928: a client says they paid → the invoice, with Confirm and Not received
  agreement_renewal: '/documents.html',   // builder item 928: an agreement is about to end → the signed agreements
  retainer_status: '/pipeline.html',   // its deal, when the line names one (noticeHrefFor)
  approval_decided: '/presence.html#activity',   // a reviewer/client decided something — the overview's Recent activity (timeline.html retired)
  new_booking: '/presence.html#bookings',   // a customer booked online → the Bookings desk (confirm/cancel)
  booking_followup: '/presence.html#bookings-past', // #164: how a past booking went; builder item 893: its two answers are there, and on Home's card
  booking_reminder: '/presence.html#bookings', // #164: silent send-once ledger (dismissed; never shown) — mapped for completeness
  new_review: '/presence.html#reviews',   // a customer left a review → the Reviews desk (approve/hide/reply)
  no_alert_email: '/presence.html#business',   // builder item 515: no email anywhere for enquiries and bookings → Business details, where it is added
  client_feedback: '/presence.html#design',   // G11: a client left a note on the shared draft → the builder's Comments panel
  email_auth: '/presence.html#foundations',   // DNS #5: unauthenticated email → the Foundations desk (email/DNS setup)
  apex_drift: '/presence.html#foundations',   // DNS: apex points at the wrong place → Foundations (domain/DNS)
  // 0116: the client portal's four operator-notifying actions. The EMAIL carries
  // an id-precise deep link (project/support id); the bell's href is kind-only,
  // so it lands on the surface that lists them.
  client_message: '/inbox.html',      // a client wrote (portal or emailed in) → the Inbox conversation list
  client_request: '/inbox.html',      // a support/service request opened or replied → same list (support rows live there)
  client_upload: '/projects.html',    // a client sent a file → project Files
  client_approval: '/presence.html#activity',  // a client decided an approval → Recent activity (matches approval_decided)
  approval_overdue: '/projects.html',   // audit change 8: a client approval passed its due date → the project (noticeHrefFor deep-links it)
  care_month: '/care.html',   // sales item 261: the monthly care round
  pack_looked: '/prospects.html',   // sales item 253: a prospect opened their pitch pack → that prospect (noticeHrefFor)
  renewal_reminder: '/settings.html#billing',   // builder item 905: a yearly plan renews soon → Settings, Your plan
  update_held: '/settings.html#mailing',   // builder item 905: an update waits for a mailing address → where it goes in (noticeHrefFor: one that ran late → the updates)
  reminder_email_failed: '/settings.html#email',   // PR 707 review M2: to-do reminders that couldn't be emailed → the address they go to (a teammate's: Team, noticeHrefFor)
  deal_task_due: '/todos.html',   // sales item 222: a to-do's reminder opened the retired Today page; a next step's opens its deal (noticeHrefFor)
};
export const noticeHref = (k: string): string => NOTICE_HREF[k] || '/today.html';
// A notice whose period names ONE row deep-links that row (Oct 2026 audit, gap 2):
// lead_followup's period is `lead:<id>` (commercial.ts leadFollowupNoticeKey), so
// its href selects that enquiry in the Inbox's Enquiries view — the reply is one
// click away instead of two. Every other kind keeps its kind-only landing.
export const noticeHrefFor = (n: { kind: string; period?: string | null; deal_id?: string | null; headline?: string | null }): string => {
  const base = noticeHref(n.kind);
  // approval_overdue's period is approval:<project>:<approval> (lib/approvals.ts) → open that project's record
  const project = n.kind === 'approval_overdue' ? projectIdOfApprovalPeriod(n.period) : null;
  if (project) return `${base}?project=${project}`;
  // sales item 201: the instant enquiry notice (website_enquiry, period lead:<id>) opens that enquiry too
  const id = n.kind === 'lead_followup' || n.kind === 'website_enquiry' ? leadIdOfNoticePeriod(n.period) : null;
  if (id) return `${base}?sel=lead:${id}`;
  // sales review item 22: "Agreement signed — ready to start building" opens that deal at
  // its Start building; "Proposal accepted" opens the deal (period signed:/accepted:<deal>)
  const deal = n.kind === 'deal_signed' ? /^(signed|accepted):([0-9a-f-]{36})$/i.exec(String(n.period || '')) : null;
  if (deal) return `/pipeline.html?deal=${deal[2]}${deal[1] !== 'signed' ? '' : /^Agreement signed — (?!ready to )/.test(String(n.headline || '')) ? '&dtab=billing' : '#convert'}`;   // sales item 541: the deposit waits, so not at Start building
  // sales item 222: a passed next step's reminder (nextstep:<deal>:<date>) opens that deal; a to-do's, To-dos
  const step = n.kind === 'deal_task_due' ? /^nextstep:([0-9a-f-]{36}):/i.exec(String(n.period || '')) : null;
  if (step) return `/pipeline.html?deal=${step[1]}`;
  // sales item 417: "Reminders to … have stopped" opens that deal, and a follow-up that didn't send its enquiry
  const stopped = n.kind === 'deal_followup' ? /^removed:([0-9a-f-]{36}):/i.exec(String(n.period || '')) : null;
  if (stopped) return `/pipeline.html?deal=${stopped[1]}`;
  const unsent = n.kind === 'lead_followup' ? /^lead:([0-9a-f-]{36}):followup[12]failed$/i.exec(String(n.period || '')) : null;
  if (unsent) return `${base}?sel=lead:${unsent[1]}`;
  // item 47: an approved or passed-on estimate, a recurring invoice's heads-up or
  // its pause — each period starts <what>:<deal id>, so it opens that deal's Billing
  const billing = /^(estimate|estdeclined|recurnext|recurpause|recurlink|recuremail):([0-9a-f-]{36}):/i.exec(String(n.period || ''));
  if (billing && ((n.kind === 'deal_signed' && billing[1] === 'estimate') || (n.kind === 'deal_followup' && /^(estdeclined|recurpause|recurlink|recuremail)$/i.test(billing[1])) || (n.kind === 'invoice_upcoming' && billing[1] === 'recurnext'))) {
    return `/pipeline.html?deal=${billing[2]}&dtab=billing`;
  }
  // sales item 128: a retainer's lines (approved, payment didn't go through, ended,
  // approved twice, cancelled by the client) all start retainer:<deal id>:, so they
  // open that deal's Billing, where the retainer and its charges are
  const retainer = (n.kind === 'invoice_paid' || n.kind === 'retainer_status' || n.kind === 'deal_followup') ? /^retainer:([0-9a-f-]{36}):/i.exec(String(n.period || '')) : null;
  if (retainer) return `/pipeline.html?deal=${retainer[1]}&dtab=billing`;
  // sales items 126, 127: a refund's or a dispute's line (refund, refundfailed, dispute,
  // disputewon, disputelost:<deal id>:<Stripe id>) opens that deal's Billing, where the
  // invoice reads Refunded or Disputed, with the proof and the way to answer in Stripe
  const back = (n.kind === 'invoice_paid' || n.kind === 'invoice_void_paid') ? /^(refund|refundfailed|dispute|disputewon|disputelost|plannotmade|nodeposit):([0-9a-f-]{36}):/i.exec(String(n.period || '')) : null;
  if (back) return `/pipeline.html?deal=${back[2]}&dtab=billing`;
  // round eight (review 07 #1): money a client spent on the studio's Name.com account (buy, renew or
  // move:<client site>:<domain>:<when>) opens that client's Domain card
  const looked = n.kind === 'pack_looked' ? /^pack:([0-9a-f-]{36})$/i.exec(String(n.period || '')) : null;
  if (looked) return `/prospects.html?prospect=${looked[1]}`;
  const spend = n.kind === 'domain_spend' ? /^(?:buy|renew|move):([0-9a-f-]{36}):/i.exec(String(n.period || '')) : null;
  if (spend) return `/presence.html?client=${spend[1]}#domain`;
  // builder item 905: an update whose time passed is in the drafts; a teammate's address is on the Team card
  if (n.kind === 'update_held' && heldUpdateOf(n.period)?.late) return '/broadcasts.html';
  if (n.kind === 'reminder_email_failed' && String(n.period || '').startsWith('matemail:')) return '/settings.html#team';
  // sales item 421: what a hand-over leaves the studio to say is on the customer's record
  const handed = n.kind === 'deal_followup' ? /^(?:new|old)owner:[0-9a-f-]{36}:([0-9a-f-]{36})$/i.exec(String(n.period || '')) : null;
  if (handed) return `/crm.html?client_id=${handed[1]}`;
  if (n.kind === 'deal_followup' && String(n.period || '').startsWith('offowner:')) return '/customers.html';   // sales item 408: who came off at a hand-over is put back there
  if (n.kind === 'deal_followup' && String(n.period || '').startsWith('pictures:')) return '/visual-studio.html';   // builder item 1091: the picture service said no twice in a row
  // sales item 482: any other line that would open the whole Pipeline opens the deal it is about, at its Billing (its
  // plan, invoices, proposals and estimates are there); a no to a proposal, and an email that couldn't go, open the deal
  if (n.kind === 'invoice_void_paid' && String(n.period || '').startsWith('trashbill:')) return '/sites.html';   // sales item 482: a site in the Trash
  // sales item 598: an email that came back opens that person's record
  const came = n.kind === 'email_not_sent' ? backOf(n.period) : null;
  if (came) return came.deal ? `/crm.html?deal=${came.deal}${came.invoice ? '&tab=billing' : ''}` : came.contact ? `/crm.html?contact=${came.contact}` : '/customers.html';
  const about = base === '/pipeline.html' ? n.deal_id || dealOfPeriod(n.period) : '';
  if (about) return `${base}?deal=${about}${/^(?:deal|declined|remindfail):/i.test(String(n.period || '')) ? '' : '&dtab=billing'}`;
  return base;
};

/** Sales item 206: a stored notice (an id the Inbox can mark) seen by an owner surface, whose
 *  marks were read. The rows the feed adds itself (new enquiries, notes on the draft, missing
 *  sections) are live counts with no id of their own, and carry no read state. */
const noticeReadable = (n: { id?: unknown }) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(n?.id || ''));

/** Sales item 206: for the bell's client events still unseen by the old "activity seen" mark,
 *  when this reader last opened each one's conversation. The conversation's key is the Inbox's
 *  (buildPortalFeed): client:<customer id>, else client:<project id>. Null when nothing is unseen
 *  (no reads at all), so a page boot costs what it did. */
async function conversationMarksFor(siteId: string, reader: string, events: any[], lastSeenAt: string | null): Promise<((e: { project_id?: unknown }) => string | null) | null> {
  const unseen = (events || []).filter((e) => ((e?.detail || {}) as Record<string, unknown>).from === 'client' && !(lastSeenAt && String(e?.created_at ?? '') <= String(lastSeenAt)));
  if (!unseen.length) return null;
  const pids = [...new Set(unseen.map((e) => String(e?.project_id || '')).filter((x) => /^[0-9a-f-]{36}$/i.test(x)))];
  const [marks, projQ, linkQ] = await Promise.all([
    loadThreadMarks(siteId, reader),
    pids.length ? svc(`presence_projects?id=in.(${pids.join(',')})&site_id=eq.${siteId}&select=id,client_id,deleted_at`).catch(() => null) : Promise.resolve(null),
    pids.length ? svc(`presence_service_links?agency_site_id=eq.${siteId}&status=eq.active&project_id=in.(${pids.join(',')})&select=project_id,customer_client_id`).catch(() => null) : Promise.resolve(null),
  ]);
  if (!marks) return null;
  const clientOf: Record<string, string> = {};
  const deleted = new Set<string>();   // builder 954: the Inbox doesn't list its conversation, so the bell doesn't count it
  for (const p of ((projQ?.json as any[]) || [])) { if (p?.client_id) clientOf[String(p.id)] = String(p.client_id); if (p?.deleted_at) deleted.add(String(p.id)); }
  for (const l of ((linkQ?.json as any[]) || [])) if (l?.customer_client_id && l?.project_id) clientOf[String(l.project_id)] = String(l.customer_client_id);   // the bridge wins, as in the feed
  return (e) => { const pid = String(e?.project_id || ''); if (!pid) return null; if (deleted.has(pid)) return '9999-12-31'; const cid = clientOf[pid]; return marks[cid ? `client:${cid}` : `client:${pid}`] ?? null; };
}

/** The client portal's read: only what's shared with the reviewer — shared
 *  Business Moments, the site's publish status, and the plans awaiting their OK.
 *  Computed server-side with the visibility model, so it can never over-expose. */
export async function handlePortalFeed(jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>, preview = false) {
  const data = await buildPortalFeed(jwt, site, principal);
  // builder item 1084: nothing waits for a past client's OK, since they can't give it any more; the studio working inside their site still has its own
  if (data?.pending_approvals?.length && (preview || !principal.scope) && await import('../lib/portal_closing.ts').then((m) => m.workEnded(site))) data.pending_approvals = [];
  return json({ data }, 200, cors);
}

// Sales review decision 2 (Nov 2026): at STUDIO level (an agency member on their
// own site, not drilled into a client) the Inbox and the bell are the sales
// side. Notices, moments and approvals about the studio's OWN website stay on
// the Website page — they read as sales work on Home and in the Inbox.
export const STUDIO_WEBSITE_NOTICE_KINDS: ReadonlySet<string> = new Set([
  'search_setup', 'domain_expiry', 'publish_failed', 'connection_expired', 'site_down', 'email_auth', 'apex_drift', 'new_review', 'missing_required', 'client_feedback',
  'site_published', 'traffic_spike',   // item 47: the studio's OWN site's news stays on its Website page; client sites' news reaches the bell through /agency/needs-you
  'auto_reply_ceiling',   // item 391: the same for its automatic replies paused for the day
  'spam_week',   // builder item 1442: Home has a row of its own for what went to Spam, a website each
  'no_alert_email',   // item 515: no email anywhere for the site's enquiries and bookings (its Website page and the publish check say so)
]);
/** Pure: the feed as the studio sees it at studio level. */
export function studioLevelFeed<T extends { notices: any[]; moments: any[]; pending_approvals: any[] }>(d: T): T {
  return { ...d, notices: (d.notices || []).filter((n) => !STUDIO_WEBSITE_NOTICE_KINDS.has(String(n?.kind ?? ''))), moments: [], pending_approvals: [] };
}

/** The client themself, not the studio working on their site: no drill-in from the
 *  studio (principal.scope), no platform staff, no staff or developer seat. Mirrors the
 *  bridged-customer test in handlePortalContext. Item 173: the studio opening a client's
 *  Overview was told "An update from your studio", a line written for the client. */
export function isTheClientThemself(principal: Pick<Principal, 'kind' | 'scope'>, role: string | null | undefined): boolean {
  if (principal.scope) return false;
  if (principal.kind === 'staff' || principal.kind === 'system') return false;
  return role !== 'business_staff' && role !== 'developer';
}

/** What the feed hands the Inbox, at most: the newest FEED_ENQUIRIES new enquiries,
 *  the newest FEED_CONVERSATIONS conversations, and the first FEED_MESSAGE_CHARS of an
 *  enquiry's message. `enquiries_more` / `client_messages_more` / `message_cut` say
 *  when something was left out, so the Inbox can say so (bug hunt C2, C15). */
export const FEED_ENQUIRIES = 50, FEED_CONVERSATIONS = 20, FEED_MESSAGE_CHARS = 400;
/** The feed's rows — the Inbox, the bell panel and the studio's Needs-you list
 *  all read this one builder. */
export async function buildPortalFeed(jwt: string, site: SiteRow, principal: Principal): Promise<any> {
  // sales item 206: the moment this list was read, before any of its reads: the Inbox moves the bell's
  // "seen" mark to it once the list is on screen, so whatever came in after still rings
  const seenThrough = new Date().toISOString();
  const role = await resolveSiteRoleCached(principal, jwt, site.id);
  const seesFull = siteCan(role, 'view_all');   // owner surfaces get the notices rail; reviewers don't
  const clientSelf = isTheClientThemself(principal, role);   // item 173: the studio's updates row is for the client only
  // review finding 5: a reviewer on a studio's shared site gets no waiting files (they'd be every client's)
  const filesHidden = role === 'client_reviewer' ? (await isSharedStudioSite(site.id)) !== false : false;
  const noEnq = Promise.resolve({ ok: true, json: [] as any[] });
  const swallow = () => ({ ok: false, json: [] as any[] });   // best-effort slots must never sink the whole feed
  // FIX 4: the sections that need filling in before a publish, read CONCURRENTLY with the
  // feed's own queries (owner-only, best-effort). Item 209: the count kept on the site,
  // worked out again only after a change (lib/unfinished.ts), instead of the whole draft
  // rebuilt and compared with the live one on every open.
  const unfinishedP: Promise<number | null> = seesFull ? unfinishedSectionsOf(site).catch(() => null) : Promise.resolve(null);
  // builder item 515: who hears about this site's enquiries and bookings, read beside the rest (owner surfaces)
  const spamP = seesFull ? import('../lib/spam_week.ts').then((m) => m.spamNotice(site.id)).catch(() => null) : null;   // builder item 1442: what went to Spam this week
  const alertP: Promise<string> = seesFull ? import('../lib/service_bridge.ts').then(async (m) => m.siteAlertWarning((await m.siteAlertRecipient(site.id)).via)).catch(() => '') : Promise.resolve('');
  // ONE initial wave: shares + the feed's own queries + every independent
  // owner-only read the sections below consume (bridge links, support requests,
  // message events, agency links). Predicates unchanged — a reviewer never
  // fires the studio-only reads. Only genuinely dependent stages (bridge
  // links → unread reads, projects → clients → contacts) stay sequential.
  const [shares, momQ, pubQ, infraQ, writeQ, noticeQ, fileQ, enqQ, bridgeQ, supR, evR, agencyLinksQ, feedbackQ, marksQ, heldQ] = await Promise.all([
    loadShares(site.id),
    svc(`presence_moments?site_id=eq.${site.id}&status=eq.active&select=id,moment_key,headline,summary,moment_type,created_at&order=created_at.desc&limit=10`),
    svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=created_at,completed_at&order=created_at.desc&limit=1`),
    svc(`presence_infra_plans?site_id=eq.${site.id}&status=eq.proposed&select=id,title,summary,risk&limit=10`),
    svc(`presence_connection_writes?site_id=eq.${site.id}&status=eq.proposed&select=id,provider_key,title,summary&limit=10`),
    // builder item 745 (review L16 #13): the same 100 the bell counts, so every notice it counts can be opened
    // (it listed 30). `period` joins the select (a widening, no migration) because the KIND alone
    // can't tell an unpaid-invoice reminder from an ordinary deal follow-up —
    // both are `deal_followup`, and only one of them may ever be dismissed.
    seesFull ? svc(`presence_plan_notices?site_id=eq.${site.id}&status=eq.active&select=id,kind,period,headline,body,created_at&order=created_at.desc,id.desc&limit=100`) : Promise.resolve({ ok: true, json: [] as any[] }),
    svc(`presence_media?site_id=eq.${site.id}&asset_status=eq.pending&deleted_at=is.null&select=id,storage_path,alt_text,metadata&limit=10`), // DAM-2: files awaiting approval
    // FIX 1: brand-new website enquiries (owner surfaces only) — one synthetic feed
    // row so the bell + Inbox surface them like every other needs-you item.
    // Slice 2 widened the select (additive): the same read also feeds the per-lead
    // `enquiries` rows the Inbox list pane renders — never a second query.
    // (one past FEED_ENQUIRIES, so the Inbox can say when the list stops short; bug hunt C15)
    seesFull ? svc(`presence_form_submissions?site_id=eq.${site.id}&spam=eq.false&status=eq.new&select=id,form_kind,name,email,phone,message,status,created_at&order=created_at.desc&limit=${FEED_ENQUIRIES + 1}`) : noEnq,
    // bridged-customer links (owner-only; the unread reads that DEPEND on them stay below)
    seesFull && site.client_id && clientSelf ? svc(`presence_service_links?customer_client_id=eq.${site.client_id}&status=eq.active&select=project_id,agency_site_id&limit=50`).catch(swallow) : noEnq,
    // FIX 5 inputs: open support requests + client message events (owner-only, best-effort).
    // F3: the select PREFERS the write-time client_id stamp (0115); on a pre-0115
    // database the widened select 400s, so it falls back to the old column list —
    // rows keep flowing, grouping degrades to the requester-key match below.
    seesFull ? (async () => {
      const cols = 'id,subject,status,priority,assigned_to,project_id,requester,created_at,updated_at';   // priority + assigned_to: sales review item 34 (columns since 0078)
      const path = (sel: string) => `presence_support_requests?site_id=eq.${site.id}&status=not.in.(resolved,closed)&deleted_at=is.null&select=${sel}&order=updated_at.desc&limit=25`;
      let r = await svc(path(`${cols},client_id`));
      // R5: retry the narrow select ONLY on the precise missing-column signal
      // (pre-0115 client_id) — a transient 5xx must not trigger a silent
      // second read that happens to succeed and masks the flake.
      if (!r.ok && missingColumnSignal(r.json, r.text, 'client_id')) r = await svc(path(cols));
      return r;
    })().catch(swallow) : noEnq,
    // kind=message events carry detail.from ('client'|'studio') — stamped by the
    // client door — so we can tell whose turn it is without the author_kind
    // ambiguity (a solo owner and their customer are both 'client').
    // Widened beyond kind=message: an approval DECISION was counted by the bell
    // but had no Inbox row, and client uploads / completed client to-dos had
    // neither. The per-project row this feeds is "latest client activity on this
    // thread", so folding them in is the honest reading — a row's `count` now
    // spans the conversation, not only its messages.
    // `kind` rides the select (R-fix F6): the shaper has to tell a widened kind
    // apart from a plain message to know whether it awaits a studio reply.
    seesFull ? svc(`presence_project_events?site_id=eq.${site.id}&kind=in.(message,approval_decided,client_upload,task_done)&select=project_id,kind,detail,created_at,client_visible&order=created_at.desc&limit=100`).catch(swallow) : noEnq,   // client_visible: review of PR 719 S4, an internal note isn't the studio's reply
    // the Agency–Client Bridge for THIS studio (agency_site_id = my site) — the
    // authoritative "who are my customers" list + project→customer mapping.
    seesFull ? svc(`presence_service_links?agency_site_id=eq.${site.id}&status=eq.active&select=project_id,customer_client_id,customer_site_id&limit=200`).catch(swallow) : noEnq,   // customer_site_id: builder 805, so a client's own Messages finds its conversation
    // G11: open client feedback on the shared draft (owner-only; one HEAD count;
    // null on any failure — incl. a database without 0112 yet — so no row shows).
    seesFull ? svcCount(`presence_section_comments?site_id=eq.${site.id}&author_kind=eq.client&status=eq.open&deleted_at=is.null`) : Promise.resolve(0),
    // Slice 2: this reader's per-thread read marks (presence_thread_reads, 0113) —
    // powers the Inbox's real unread dots. NULL on a pre-0113 database (deploy-order
    // tolerance): every unread flag below then falls back to the needs-reply heuristic.
    seesFull ? loadThreadMarks(site.id, String(principal.userId || principal.email || 'anon')).catch(() => null) : Promise.resolve(null),
    // sales item 202: how many emails from senders not on file didn't land in the last 30 days (the Inbox's
    // "Didn't land" line). One that failed the sender check is most often spam: it is listed under Didn't
    // land, but not counted, unless (sales item 357) the address is on someone's record: a client whose own
    // domain is set up badly was held and never counted, so the line never showed for them. One HEAD count beside the rest; null before 0520 or on any failure, so the line
    // stays away.
    seesFull ? (await import('../lib/inbound_held.ts')).heldCount(site.id).catch(() => null) : Promise.resolve(null),
  ]);
  const marks = (marksQ as Record<string, string> | null) || null;
  const markFor = (key: string) => (marks ? (marks[key] ?? null) : null);
  // Benchmark 8: every feed row carries a tier (needs_you | update) and a
  // priority flag (approvals + money) — the bell's tabs and ordering read them.
  const moments = filterForRole(role, notesNow((momQ.ok && momQ.json) || [], publishedOnce(site), await unfinishedP, true), (m: any) => ({ surface: 'business_moments', override: overrideFor(shares, 'business_moments', m.id) })).map(({ moment_key: _k, ...m }: any) => ({ ...m, tier: 'update', priority: false }));
  // approvals are 'always' visible to the reviewer (they must see what to approve)
  const showApprovals = visibleTo(role, 'approvals');
  const pending = (showApprovals ? [
    ...(((infraQ.ok && infraQ.json) || []) as any[]).map((p) => ({ id: p.id, kind: 'infrastructure', title: p.title, summary: p.summary, decide_path: `/foundations/plans/${p.id}/decide` })),
    ...(((writeQ.ok && writeQ.json) || []) as any[]).map((p) => ({ id: p.id, kind: 'connected', provider: p.provider_key, title: p.title, summary: p.summary, decide_path: `/connections/${p.provider_key}/write/${p.id}/decide` })),
    // DAM-2: a file replacement waiting for approval — same feed, links into Files
    // href is audience-aware: files.html is an OWNER page — a reviewer decides
    // from their own view, never a 403 wall.
    ...(((fileQ.ok && !filesHidden && fileQ.json) || []) as any[]).filter((m) => (m.metadata || {}).pending_replace).map((m) => ({ id: m.id, kind: 'file', title: `Replace ${displayName(m)}`, summary: 'A file replacement is waiting for your OK before it goes live.', decide_path: `/assets/${m.id}/status`, href: seesFull ? `/files.html?focus=${m.id}` : '/client.html' })),
  ] : []).map((p) => ({ ...p, tier: 'needs_you', priority: true }));   // an approval is always an ask, always on top
  const last = (pubQ.ok && pubQ.json?.[0]) || null;
  // Phase FLOW: the notices rail joins the ONE global feed the shell bell reads,
  // so "a lead is waiting" / "your domain expires soon" surface on every page —
  // not only in the portal card. Each carries the href that resolves it.
  // `dismissible` is derived from the SAME pure rule POST /commerce/notices/dismiss
  // enforces (lib/inbox_feed.noticeDismissible) — the client draws no "Done" button
  // the server would refuse, and refuses one the client never drew. A studio drilled
  // into a client also gets none on the client's account rows, which that route refuses
  // too. Synthetic rows below carry no id/period at all; the client's UUID guard is what
  // excludes them.
  // FIX 5: a FIRST-CLASS "Messages from your clients" section for the studio inbox.
  // Client support requests + client project messages were only reachable through a
  // dim, auto-marked-read "Project activity" line; a project-less request showed
  // nowhere actionable. Surface them prominently here, each linking to WHERE the
  // operator replies (the customer's delivery view, or the project-less request).
  // Deliberately NOT tied to the per-reader last-seen mark, so opening the Inbox
  // never clears them — an OPEN support request persists until resolved, and a
  // client message persists until the studio actually replies (the latest message
  // in the thread is no longer the client's). Owner/operator surfaces only.
  // Sales item 206: started here, before the notices are checked, and run beside that check
  // (it was one wait after another: the notices, then these reads).
  const conversationsP: Promise<{ rows: any[]; more: boolean }> = !seesFull ? Promise.resolve({ rows: [], more: false }) : (async () => {
    let client_messages: any[] = [], client_messages_more = false;
    try {
      // supR + evR landed in the initial wave above.
      // Summarize EVERY project conversation, not only the ones awaiting a reply, so
      // the operator sees who they're talking with even after they've answered.
      // The rules are PURE (lib/inbox_feed.ts shapeClientConversations) and carry
      // two R-fixes (F6): a STUDIO-side event of a widened kind — projectEvent
      // stamps no detail.from — no longer inflates the client-conversation count,
      // and a client APPROVING cleanly no longer flips the thread to needs-reply
      // (a rejection or change-request still does).
      const convo = shapeClientConversations(((evR.json as any[]) || []));
      const sup = ((supR.json as any[]) || []);
      // A support row's honest "latest client activity" = max(the request itself,
      // its newest CLIENT-authored reply). updated_at can't drive unread: client
      // replies only INSERT into presence_support_messages (never bump it) while
      // studio actions DO bump it (triage PATCH, the open→in_progress bump on a
      // studio reply) — wrong in both directions once a mark exists. ONE batched,
      // site-scoped messages read; null on failure → the rows below fall back to
      // the old updated_at behavior rather than failing the feed (best-effort).
      let supClientAt: Record<string, string> | null = null;
      const supAnyAt: Record<string, string> = {};
      // Sales item 206: the three reads this block needs (the requests' messages, the projects and the
      // requests' owners) go side by side; they waited for each other, one after another, before.
      const pids = [...new Set([...sup.filter((r) => r.project_id).map((r) => String(r.project_id)), ...convo.keys()])];
      const [mr0, projQ, owners] = await Promise.all([
        sup.length ? svc(`presence_support_messages?site_id=eq.${site.id}&request_id=in.(${sup.map((r) => String(r.id)).join(',')})&deleted_at=is.null&select=request_id,author,author_kind,created_at&order=created_at.desc&limit=500`).catch(() => null) : Promise.resolve(null),
        pids.length ? svc(`presence_projects?id=in.(${pids.join(',')})&site_id=eq.${site.id}&deleted_at=is.null&select=id,name,client_id,client_visible`) : Promise.resolve(null),
        // Sales review B2 (Nov 2026): a request filed before the stamp existed, by a customer tied to
        // their workspace by email, matched nobody and read "Support request". Resolve and stamp it once
        // (lib/service_bridge.ts); one that still names no customer shows the sender's email instead.
        healSupportOwners(site.id, sup),
      ]);
      if (sup.length) {
        try {
          const mr = mr0;
          if (mr && mr.ok && Array.isArray(mr.json)) {
            // builder item 1041: whose word was last goes by who asked, not by the kind of sign-in; an owner's own answer left it under Needs reply
            const asked = new Map(sup.map((x: any) => [String(x.id), x.requester]));
            supClientAt = newestClientMessageAt((mr.json as any[]).map((m) => ({ ...m, author_kind: replySide(m, asked.get(String(m.request_id))) })));
            // the newest message by anyone: a support row's time is real activity, not updated_at (portal walk, Nov 8)
            for (const m of mr.json as any[]) { const k = String(m.request_id || ''), at = String(m.created_at || ''); if (k && at && !(supAnyAt[k] > at)) supAnyAt[k] = at; }
          }
        } catch { supClientAt = null; }
      }
      const supWhen = (r: any): string => supportActivityAt(r, supAnyAt[String(r.id)] || null) || String(r.updated_at || '');
      // bug hunt C10: an open request the studio has answered is open, but no longer
      // waiting for a reply — the Inbox's Needs reply goes by whose word was last
      const supNeedsReply = (r: any): boolean => {
        if (!supClientAt) return true;   // the messages read failed → as before
        const last = supAnyAt[String(r.id)] || '';
        return !last || supLatestClient(r) >= last;
      };
      const supLatestClient = (r: any): string => {
        if (!supClientAt) return String(r.updated_at || '');   // read failed → today's behavior
        const reply = supClientAt[String(r.id)] || '';
        const opened = String(r.created_at || '');
        return reply > opened ? reply : opened;
      };
      // project → { name, client_id }. client_id ties a project's messages back to the
      // CUSTOMER so the Inbox can group by client (tenant-safe: the project is fetched
      // on THIS studio's site).
      const projById: Record<string, { name: string; client_id: string; hidden: boolean }> = {};
      for (const p of ((projQ?.json as any[]) || [])) projById[String(p.id)] = { name: String(p.name || ''), client_id: p.client_id ? String(p.client_id) : '', hidden: p.client_visible === false };
      const gone = (pid: string) => !!projQ?.ok && !projById[pid];   // builder 954: deleted; a read that failed is not that
      // Grouping-by-client enrichment. TWO cheap, batched lookups (never N+1):
      //  1) the Agency–Client Bridge (agencyLinksQ, read in the initial wave) — the
      //     authoritative "who are my customers" list + project→customer mapping.
      //  2) one clients read for every customer id we touched — name + identity keys.
      // A project-less request carries only a `requester` reader key; match it to a
      // customer via their auth-user-id/email so it groups under the right client too.
      const links = ((agencyLinksQ.json as any[]) || []);
      const projToClient: Record<string, string> = {};
      const clientToProject: Record<string, string> = {};  // client id → one of their projects (to open their profile)
      const clientIds = new Set<string>();
      const projToSite: Record<string, string> = {}, siteOfClient: Record<string, string> = {};   // builder 805: the customer's own site, by project and by customer
      for (const l of links) { const pid = String(l.project_id || ''); const cid = String(l.customer_client_id || ''); if (pid && l.customer_site_id) projToSite[pid] = String(l.customer_site_id); if (cid && l.customer_site_id && !siteOfClient[cid]) siteOfClient[cid] = String(l.customer_site_id); if (cid) { clientIds.add(cid); if (pid) { projToClient[pid] = cid; if (!clientToProject[cid]) clientToProject[cid] = pid; } } }
      for (const pid of pids) { const cid = projById[pid]?.client_id; if (cid) clientIds.add(cid); }
      // F3: rows stamped at write time name their client directly — make sure the
      // name lookup below covers them even when no bridge/project ties them in
      // (the owners were healed above, beside the other two reads).
      for (const r of sup) { const cid = owners.clientOf[String(r.id)]; if (cid && !r.client_id) r.client_id = cid; }
      for (const r of sup) { if (r.client_id) clientIds.add(String(r.client_id)); }
      const clientById: Record<string, string> = {};       // client id → display name
      const requesterToClient: Record<string, string> = {}; // reader key → client id
      if (clientIds.size) {
        // `clients` has no auth_user_id column — the customer's auth identity lives on
        // their linked contact (clients.contact_id -> contacts.auth_user_id). Read the
        // clients + their contacts (two batched lookups), then a project-less request
        // filed while signed in (requester = auth uuid) still groups under the client.
        const clientRows = (((await svc(`clients?id=in.(${[...clientIds].join(',')})&select=id,name,email,contact_email,contact_id`)).json as any[]) || []);
        const contactIds = [...new Set(clientRows.map((c) => c.contact_id).filter(Boolean).map(String))];
        const authByContact: Record<string, string> = {};
        if (contactIds.length) { for (const ct of (((await svc(`contacts?id=in.(${contactIds.join(',')})&select=id,auth_user_id`)).json as any[]) || [])) { if (ct.auth_user_id) authByContact[String(ct.id)] = String(ct.auth_user_id); } }
        for (const c of clientRows) {
          const cid = String(c.id); clientById[cid] = String(c.name || c.email || 'Client');
          const authId = c.contact_id ? authByContact[String(c.contact_id)] : '';
          for (const k of [authId, c.email, c.contact_email]) { if (k != null && String(k).trim() !== '') requesterToClient[String(k)] = cid; }
        }
      }
      // F3: the write-time client_id stamp (0115) is PREFERRED; the bridge/project
      // mapping and the requester-key string match remain the fallback for
      // pre-stamp rows (deploy-order tolerant in both directions).
      const clientFor = (pid: string, requester: string, stamped = '') => {
        const cid = stamped || (pid && (projToClient[pid] || projById[pid]?.client_id)) || (requester ? requesterToClient[requester] : '') || '';
        return { client_id: cid, client: cid ? (clientById[cid] || 'Client') : '' };
      };
      // href: a request opens the CLIENT'S PROFILE (delivery view) wherever we can tie
      // it to one — a project-scoped request opens its project; a project-less request
      // opens the customer's project when the bridge knows one; only a truly orphaned
      // request (no client, no project) falls back to its standalone conversation page.
      // Slice 2 (additive): every row gains a stable thread_key + a real per-thread
      // `unread` — latest client activity newer than the reader's mark for that key
      // (threadUnread falls back to the old needs-reply heuristic when no mark exists,
      // so a pre-0113 database behaves exactly like today). Support rows also carry
      // their status so the list pane can chip "Support · open" without a second read.
      // project_id (additive): the message rows below have always carried it, so
      // the Inbox's project lens could filter a conversation but not the support
      // thread sitting on the SAME project — the row carried only the project's
      // NAME. Stamping the id makes the lens whole. Purely additive: the page
      // falls back to matching a support row by project name when this is absent
      // (an older function build), so neither deploy order drops a row.
      for (const r of sup) { const pid = r.project_id && !gone(String(r.project_id)) ? String(r.project_id) : ''; const c = clientFor(pid || String(r.project_id || ''), String(r.requester || ''), r.client_id ? String(r.client_id) : ''); const profilePid = pid || (c.client_id ? clientToProject[c.client_id] || '' : ''); const tk = `support:${r.id}`; client_messages.push({ type: 'support', id: r.id, subject: String(r.subject || 'Support request').slice(0, 120), status: String(r.status || 'open'), priority: String(r.priority || 'normal'), assigned_to: r.assigned_to ? String(r.assigned_to) : null, project: pid ? (projById[pid]?.name || '') : '', project_id: pid, client_id: c.client_id, client: c.client || owners.nameOf[String(r.id)] || owners.emailOf[String(r.id)] || '', created_at: supWhen(r), thread_key: tk, unread: threadUnread(supLatestClient(r), markFor(tk), true), needs_reply: supNeedsReply(r), href: profilePid ? `/crm.html?project=${profilePid}&tab=messages` : `/projects.html?support=${r.id}`, customer_site_id: (pid && projToSite[pid]) || (c.client_id && siteOfClient[c.client_id]) || null }); }
      for (const [pid, cv] of convo) { if (gone(pid)) continue; const c = clientFor(pid, ''); const needsReply = cv.needsReply && !projById[pid]?.hidden /* builder 954: nobody can answer on a project hidden from them */; const tk = c.client_id ? `client:${c.client_id}` : `client:${pid}`; client_messages.push({ type: 'message', project: projById[pid]?.name || '', project_id: pid, client_id: c.client_id, client: c.client, created_at: cv.latest.created_at, needs_reply: needsReply, count: cv.count, thread_key: tk, unread: threadUnread(cv.latestClientAt, markFor(tk), needsReply), href: `/crm.html?project=${pid}&tab=messages`, asks: cv.asks, seen_at: markFor(tk), customer_site_id: projToSite[pid] || (c.client_id && siteOfClient[c.client_id]) || null }); }   // asks, seen_at, customer_site_id: builder 805 + 812 (round ten, home-r10): one count of what waits
      client_messages.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      client_messages_more = client_messages.length > FEED_CONVERSATIONS;   // C15: the Inbox says it shows the newest only
      client_messages = client_messages.slice(0, FEED_CONVERSATIONS).map((r) => ({ ...r, tier: (r.type === 'support' ? (r.status === 'open' || r.status === 'in_progress') : !!r.needs_reply) ? 'needs_you' : 'update', priority: false }));
    } catch { /* best-effort — the inbox still renders without this section */ }
    return { rows: client_messages, more: client_messages_more };
  })();
  const notices = (await withDeals(site.id, await verifiedNotices(site, (((noticeQ.ok && noticeQ.json) || []) as any[])))).map((n) => ({ id: n.id, kind: n.kind, period: n.period, headline: noticeHeadline(n), body: n.body, href: noticeHrefFor(n), dismissible: noticeDismissible(n.kind, n.period) && !(principal.scope && NOTICE_ACCOUNT_KINDS.has(n.kind)), tier: noticeTier(n.kind, n.body), priority: noticePriority(n.kind, n.period), ...(n.deal_id ? { deal_id: n.deal_id } : {}), ...(n.created_at ? { created_at: String(n.created_at) } : {}), ...(noticeReadable(n) ? { unread: threadUnread(String(n.created_at || ''), markFor(`notice:${n.id}`), true) } : {}) }));   // sales item 206: read once opened or scrolled past in the Inbox (notice:<id>); sales item 283 (PR 661's part): the bell says each update's day and time; this dropped it. Optional, so the rows below with no time of their own still fit

  // FIX 1: a synthetic "new enquiries" row so a brand-new website lead reaches the
  // bell popup + the Inbox the same way every other needs-you item does — nothing
  // else raised this signal into the ONE feed before. Deduped against the
  // lead-followup cron notice (which covers AGED 'new' leads): the synthetic row
  // counts only still-fresh enquiries not yet represented by a follow-up notice,
  // so one submission never stacks two rows. (inbox.html renders per-lead detail
  // from /forms/inbox and filters this aggregate kind to avoid a double listing.)
  if (seesFull) {
    const newEnquiries = freshEnquiries(Math.min((((enqQ.ok && enqQ.json) || []) as any[]).length, FEED_ENQUIRIES), notices);
    const spoken = new Set(notices.filter((n) => n.kind === 'lead_followup').map((n) => String(leadIdOfNoticePeriod(n.period) || '').toLowerCase()));
    const line = newEnquiryLine(((enqQ.ok && enqQ.json) || []) as any[], spoken, newEnquiries);   // builder item 590: it names who wrote
    if (line) notices.unshift({
      id: 'new-enquiries', kind: 'website_enquiry', period: null, dismissible: false, tier: 'needs_you', priority: false,
      headline: line.headline, body: line.body,
      href: line.id ? noticeHrefFor({ kind: 'website_enquiry', period: `lead:${line.id}` }) : noticeHref('website_enquiry'),
    });

    // G11: a client left feedback on the shared draft — one synthetic row that
    // links straight into the builder's Comments panel (Design view). Mirrors
    // the new-enquiries row: counted live, never stored, gone when resolved.
    const openFeedback = feedbackQ || 0;
    if (openFeedback > 0) notices.unshift({
      id: 'client-feedback', kind: 'client_feedback', period: null, dismissible: false, tier: 'needs_you', priority: false,
      headline: openFeedback === 1 ? 'Your client left a note on the draft' : `${openFeedback} notes from your client on the draft`,
      body: 'Feedback on the shared draft is waiting — read and resolve it in the builder’s Comments panel.',
      href: noticeHref('client_feedback'),
    });

    // FIX 4: a section that BLOCKS publishing (missing required content) should show
    // in the main Inbox/bell, not only the Attention Center. The Content Tree's
    // missing_required count (item 209: kept on the site); the read was started above,
    // concurrently — awaiting it here adds no serial latency. Best-effort.
    try {
      const missing = (await unfinishedP) ?? 0;
      if (missing > 0) notices.push({
        id: 'missing-required', kind: 'missing_required', period: null, dismissible: false, tier: 'needs_you', priority: false,
        headline: missing === 1 ? 'A section needs filling in before you can publish' : `${missing} sections need filling in before you can publish`,
        body: 'Add the missing details and your website is ready to go live.',
        href: noticeHref('missing_required'),
      });
    } catch { /* best-effort — the feed still works without the content-tree row */ }

    // builder item 515: while no email of its own is set (Business details or the customer's
    // record), say so: nobody hears about an enquiry or a booking, or only the studio does.
    // Counted live, never stored, gone the moment an email is set.
    const noEmail = await alertP;
    const spam = await spamP;
    if (spam) notices.push(spam);
    if (noEmail) notices.push({
      id: 'no-alert-email', kind: 'no_alert_email', period: null, dismissible: false, tier: 'needs_you', priority: true,
      headline: noEmail.split(':')[0],
      body: 'Add an email in Business details so enquiries and bookings reach the business.',
      href: noticeHref('no_alert_email'),
    });
  }

  // Bridged customer: their unread delivery activity lives on the AGENCY site
  // (counted into the bell by /portal/context) — without a findable row here the
  // badge points at nothing. One calm row that links where the items actually are.
  // Owners only: a client_reviewer can't open /client/* (403), so never show them the row.
  // And the client only: the studio drilled into this site is the one sending the updates.
  if (seesFull && site.client_id && clientSelf) {
    try {
      const links = ((bridgeQ.json as any[]) || []);
      if (links.length) {
        const s = links[0].agency_site_id; const ids = await shownProjects(links.filter((l) => l.agency_site_id === s).map((l) => l.project_id), s);   // builder 954
        const [seen, ev] = await Promise.all([
          svc(`presence_activity_reads?site_id=eq.${s}&reader=eq.${encodeURIComponent('client:' + site.client_id)}&select=last_seen_at&limit=1`),
          ids.length ? svc(`presence_project_events?site_id=eq.${s}&project_id=in.(${ids.join(',')})&client_visible=is.true&select=kind,created_at,detail&order=created_at.desc&limit=100`).then(newsOnly) : Promise.resolve({ json: [] as any[] }),   // builder 895: the studio's, not their own
        ]);
        const lastSeen = ((seen.json as any[]) || [])[0]?.last_seen_at || null;
        const unread = await (await import('../lib/news_now.ts')).newsCount(String(s), (ev.json as any[]) || [], lastSeen);   // builder 1039: the same lines the bell shows
        if (unread > 0) notices.unshift({ id: 'bridge-updates', kind: 'client_updates', period: null, dismissible: false, tier: 'needs_you', priority: false, headline: unread === 1 ? 'An update from your studio' : `${unread} updates from your studio`, body: 'New activity on your project — messages, files, or something to approve.', href: '/client.html' });
      }
    } catch { /* best-effort — the bell still works without this row */ }
  }
  const { rows: client_messages, more: client_messages_more } = await conversationsP;   // sales item 206: started before the notices check
  // Slice 2 (additive): per-lead rows so the Inbox list pane renders its Enquiries
  // view from this ONE feed call. The synthetic website_enquiry NOTICE above stays —
  // it is the bell's aggregate; these are the per-item rows (same read, widened
  // select, no second query). Owner surfaces only; reviewers never see leads.
  // When the widened submissions read FAILED the key is OMITTED entirely
  // (undefined → dropped by JSON.stringify): an empty array would read as the
  // authoritative "no leads" and the Inbox would hide enquiries its own
  // /forms/inbox fetch still sees. Absent key → the frontend's Array.isArray
  // gate falls back to that fetch (deploy-order tolerance, both directions).
  let enquiries: any[] | undefined = [], enquiries_more = false;
  if (seesFull) {
    try {
      enquiries_more = ((enqQ as any).ok && Array.isArray((enqQ as any).json)) && ((enqQ as any).json as any[]).length > FEED_ENQUIRIES;
      enquiries = ((enqQ as any).ok && Array.isArray((enqQ as any).json))
        ? (((enqQ as any).json) as any[]).slice(0, FEED_ENQUIRIES).map((f) => {
          const tk = `lead:${f.id}`;
          return {
            id: f.id, form_kind: String(f.form_kind || 'contact'), name: String(f.name || ''), email: String(f.email || ''),
            // bug hunt C2: the first FEED_MESSAGE_CHARS only, and a word when there is more
            // (the Inbox keeps the queue's whole message; this is for when that read failed)
            phone: String(f.phone || ''), message: String(f.message || '').slice(0, FEED_MESSAGE_CHARS), message_cut: String(f.message || '').length > FEED_MESSAGE_CHARS, status: String(f.status || 'new'),
            created_at: f.created_at, thread_key: tk, unread: threadUnread(String(f.created_at || ''), markFor(tk), true),
            tier: String(f.status || 'new') === 'new' ? 'needs_you' : 'update', priority: false,
          };
        })
        : undefined;
    } catch { enquiries = undefined; /* best-effort — the feed still works without the rows */ }
  }
  // sales item 332: Money in this week by Home's Money in rule (routes/sales.ts readMoneyIn): every paid invoice
  // row on the day it was paid, so a payment recorded by hand, by Zelle or check, counts on the day recorded as
  // paid and a part payment as its own row, plus each retainer charge. Only online payments' paid notices were
  // counted. The last 7 days, as the Inbox's row has always been; null when a read fails.
  let money_week: { cents: number; count: number; at: string; back_cents?: number } | null = null;
  if (seesFull) {
    // builder 505: the billing and money-back helpers (sales items 332, 343) load here, when used, not at every wake
    const [{ retainerPayments }, { RETURNED_SELECT, returnedPayments }] = await Promise.all([import('../lib/invoice_billing.ts'), import('../lib/money_returns.ts')]);
    const sinceMs = Date.now() - 7 * 86_400_000, since = encodeURIComponent(new Date(sinceMs).toISOString());
    // sales item 343 (04 #11): money that went back this week comes off, as Home's Money in takes it off
    const [inv, ret, back] = await Promise.all([
      svc(`presence_invoices?site_id=eq.${site.id}&deleted_at=is.null&status=eq.paid&paid_at=gte.${since}&select=amount_cents,paid_at&limit=1000`).catch(() => null),
      svc(`presence_deal_events?site_id=eq.${site.id}&kind=eq.invoice_paid&detail->>retainer=eq.true&created_at=gte.${since}&select=kind,detail,created_at&limit=1000`).catch(() => null),
      svc(`presence_money_returns?site_id=eq.${site.id}&counted_cents=gt.0&counted_at=gte.${since}&select=${RETURNED_SELECT}&limit=1000`).catch(() => null),
    ]);
    if (inv?.ok && Array.isArray(inv.json) && ret?.ok && Array.isArray(ret.json) && back?.ok && Array.isArray(back.json)) {
      const pays = [...(inv.json as any[]).map((r) => ({ amount_cents: Math.max(0, Math.trunc(Number(r.amount_cents) || 0)), paid_at: String(r.paid_at || '') })), ...retainerPayments(ret.json)]
        .map((x) => ({ cents: x.amount_cents, t: Date.parse(x.paid_at) })).filter((x) => x.cents > 0 && Number.isFinite(x.t) && x.t >= sinceMs);
      const gone = returnedPayments(back.json).filter((x) => Date.parse(x.paid_at) >= sinceMs).reduce((n, x) => n + x.amount_cents, 0);
      const gross = pays.reduce((n, x) => n + x.cents, 0);
      money_week = { cents: Math.max(0, gross - gone), count: pays.length, at: pays.length ? new Date(Math.max(...pays.map((x) => x.t))).toISOString() : '', ...(gone ? { back_cents: gone } : {}) };
    }
  }
  const data = { role, moments, notices, pending_approvals: pending, last_published: last, client_messages, enquiries, client_messages_more, enquiries_more, money_week, ...(typeof heldQ === 'number' ? { held: heldQ } : {}), ...(seesFull ? { seen_through: seenThrough } : {}),
    // review of PR 719 S5: a failed read of the conversations is never "nothing waiting", and the newest 100 were read
    ...(seesFull ? { conversations_partial: !evR.ok, events_cut: Array.isArray(evR.json) && evR.json.length >= 100 } : {}) };   // held: sales item 202; seen_through: sales item 206
  // studio level = an agency member on their own site, not drilled in
  if (seesFull && !principal.scope) {
    const member = await studioMember({ jwt, studioWant: principal.studioWant }).catch(() => null);
    if (member) return studioLevelFeed(data);
  }
  return data;
}

// Builder item 53: the words a role goes by, everywhere a person reads one
export const SEAT_ROLE_WORDS: Record<SiteRole, string> = { business_owner: 'Co-owner', business_staff: 'Staff', developer: 'Developer', client_reviewer: 'Reviewer', designer: 'Designer' };
// builder item 573: one name for each studio role, Team's (agency/auth.ts); it said "Studio owner" here and "Owner" in Team

/** The studio that works on this site, and who on its team can open it (the roles
 *  lib/scope.ts lets in). Null when no studio works on it or the read failed. */
async function studioOf(siteId: string, me: string | null): Promise<{ name: string; role: string; people: Array<{ email: string; role: string; me: boolean }> } | null> {
  try {
    const link = ((await svc(`presence_agency_clients?site_id=eq.${siteId}&status=eq.active&select=agency_id&limit=1`)).json as any[])?.[0];
    if (!link?.agency_id) return null;
    const [ag, team] = await Promise.all([
      svc(`presence_agencies?id=eq.${link.agency_id}&select=name&limit=1`),
      svc(`presence_agency_members?agency_id=eq.${link.agency_id}&status=eq.active&select=email,role&order=created_at.asc&limit=200`),
    ]);
    const { can, STUDIO_ROLE_WORDS } = await import('../agency/auth.ts');
    const mine = String(me || '').toLowerCase();
    const people = (((team.json as any[]) || []).filter((m) => can(m.role, 'bulk_publish')))
      .map((m) => ({ email: String(m.email || '').toLowerCase(), role: (STUDIO_ROLE_WORDS as Record<string, { name: string }>)[m.role]?.name || String(m.role || ''), me: !!mine && String(m.email || '').toLowerCase() === mine }));
    return { name: String(((ag.json as any[]) || [])[0]?.name || 'Your studio'), role: 'Website manager', people };
  } catch { return null; }
}

/** The People sheet (builder item 53): the owner, the studio that works on the site,
 *  the seats, an open transfer, and who may start one. `data` stays the seat list. */
export async function handleMembersList(jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const g = await requireManager(jwt, site, principal, cors); if (g instanceof Response) return g;
  const now = new Date().toISOString();
  const { ownerFacts, ownerWho, openTransfer, transferSummary, lastSignIn } = await import('../lib/site_transfer.ts');
  const { transferSideFor } = await import('./site_transfer.ts');
  const [members, facts, open, studio, side, home] = await Promise.all([
    listSiteMembers(site.id),
    ownerFacts(site.id).catch(() => null),
    openTransfer(site.id, now).catch(() => ({ row: null, missing: true })),
    studioOf(site.id, principal.email),
    transferSideFor(jwt, site, principal).catch(() => null),
    studioHomeFacts(site, principal),   // builder 783a
  ]);
  const who = ownerWho(facts?.client, facts?.contact?.name);
  const signedIn = who ? await lastSignIn(facts?.contact?.auth_user_id) : undefined;
  const owner = who ? { ...who, signed_in: signedIn === undefined ? null : signedIn !== null, me: !!principal.email && who.email === String(principal.email).toLowerCase() } : null;
  // builder item 220: each seat carries its role's sentence, and a Designer's publish switch
  return json({ data: members.map((m) => ({ ...m, role_words: SEAT_ROLE_WORDS[m.role as SiteRole] || m.role, role_sentence: SEAT_WORDS[m.role as SiteRole]?.sees || '', publish_words: publishWords(m, false) })), owner, studio, transfer: transferSummary(open.row, now), transfer_ready: !open.missing,
    // builder 783a: the studio's own site says so (the sheet's warning), and is never handed over from here;
    // 783b (review of PR 709, 6): nor while that couldn't be checked
    can_transfer: home.home || !home.checked ? null : side, studio_home: home.home, studio_home_checked: home.checked,
    // builder 783g: on a studio's home, its team and what each reaches here by their role (783d), read-only
    ...(home.home ? { studio_team: home.team } : {}) }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

/** Builder 783a: on a studio's own site (lib/studio_home.ts: found from that studio's Owner row, never from
 *  whoever asks), only an active Owner of that studio adds, changes or removes a seat, or sends one again: a
 *  Co-owner or Staff seat there sees every client's records. No Reviewer there at all, even before the
 *  studio has a client project (isSharedStudioSite reads those). Null when the change may go ahead. A failed
 *  read refuses, and nothing changes. */
async function studioHomeGate(site: SiteRow, principal: Principal, cors: Record<string, string>, role?: unknown): Promise<Response | null> {
  const { studioHomeOf, isStudioOwner } = await import('../lib/studio_home.ts');
  const failed = () => json({ error: 'check_failed', message: 'We couldn’t check this site just now, so nothing changed. Try again in a moment.' }, 502, cors);
  const h = await studioHomeOf(site).catch(() => ({ ok: false as const }));
  if (!h.ok) return failed();
  if (!h.studio) return null;
  // 783b (review of PR 709, 5): platform staff may change the people there, to end a seat that leaked, say
  const o = principal.kind === 'staff' ? { ok: true as const, yes: true } : await isStudioOwner(h.studio.id, principal).catch(() => ({ ok: false as const }));
  if (!o.ok) return failed();
  if (!o.yes) return json({ error: 'owner_only', message: `This is ${h.studio.name}’s own site, which holds every client’s records. Only an Owner of ${h.studio.name} adds or removes people here.` }, 403, cors);
  if (role === 'client_reviewer') return json({ error: 'shared_site', message: ADD_WORDS.shared_site[1] }, 400, cors);
  return null;
}
/** Builder 783a: what the People sheet says on a studio's own site: whose it is, whether it is known for
 *  sure (one site of the studio's first owner), and whether the person asking may change its people. */
async function studioHomeFacts(site: SiteRow, principal: Principal): Promise<{ checked: boolean; home: { studio: string; certain: boolean; can_change: boolean } | null; team: Array<{ email: string; name: string; role_words: string; here: string; seat: string | null }> | null }> {
  const { studioHomeOf, isStudioOwner } = await import('../lib/studio_home.ts');
  const h = await studioHomeOf(site).catch(() => ({ ok: false as const }));
  if (!h.ok) return { checked: false, home: null, team: null };
  if (!h.studio) return { checked: true, home: null, team: null };
  const sid = h.studio.id;
  const [o, team] = await Promise.all([
    principal.kind === 'staff' ? Promise.resolve({ ok: true as const, yes: true }) : isStudioOwner(h.studio.id, principal).catch(() => ({ ok: false as const })),   // 783b: platform staff too
    import('../lib/studio_home.ts').then((m) => m.homeTeam(sid)).catch(() => null),
  ]);
  return { checked: true, home: { studio: h.studio.name, certain: h.studio.certain, can_change: o.ok && o.yes }, team };
}
const ADD_WORDS: Record<string, [number, string]> = {
  bad_email: [400, 'That doesn’t look like an email address.'],
  bad_role: [400, 'Pick a role: Co-owner, Staff, Designer or Reviewer.'],
  role_paused: [409, 'Developer access is paused while custom code gets a stronger safety check. Pick Staff for now.'],
  shared_site: [400, 'This is your studio’s own site, which holds every client’s files, so a reviewer here would see them all. Open that client and invite the reviewer there instead.'],
  check_failed: [502, 'We couldn’t check this site just now, so nobody was added. Try again in a moment.'],
  is_owner: [409, 'That’s the owner’s own email. The owner already has everything.'],
  write_failed: [502, 'That didn’t save — please try again.'],
};

export async function handleMemberAdd(req: Request, jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const g = await requireManager(jwt, site, principal, cors); if (g instanceof Response) return g;
  let body: any = {}; try { body = await req.json(); } catch { /* */ }
  const home = await studioHomeGate(site, principal, cors, body?.resend === true ? undefined : body?.role); if (home) return home;   // builder 783a
  if (body?.resend === true) {
    // "Send it again": the same seat, the same role, a fresh sign-in email; nothing else changes
    const again = await resendSiteInvite(site.id, String(body?.email || ''));
    if (!again.ok) return again.error === 'not_found' ? json({ error: 'not_found', message: 'They aren’t on this site any more.' }, 404, cors) : json({ error: 'check_failed', message: ADD_WORDS.check_failed[1] }, 502, cors);
    return json({ data: { ok: true, emailed: !!again.emailed, member: again.member, message: again.emailed ? `Sent ${again.member?.email || 'them'} a new sign-in link.` : 'The email didn’t send. Try again in a moment.' } }, again.emailed ? 200 : 502, cors);
  }
  const { ownerFacts, ownerEmailsOf } = await import('../lib/site_transfer.ts');
  const facts = await ownerFacts(site.id).catch(() => null);
  const ownerEmails = ownerEmailsOf(facts);
  // item 191: a co-owner can do almost everything, so inviting one (or bringing one back) asks for a fresh code first
  const coOwner = body?.role === 'business_owner', invitee = String(body?.email || '').trim().toLowerCase();
  let fresh: { way: 'app' | 'email' | 'none' } = { way: 'none' };
  if (coOwner && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invitee) && !ownerEmails.includes(invitee)) {
    const f = await requireFresh(principal, body, 'invite_coowner', `${invitee} as Co-owner of ${String(facts?.client?.name || '').trim() || 'this site'}`, cors);
    if (f instanceof Response) return f;
    fresh = f;
  }
  // platform staff alone may still make a Developer seat (lib/workspace.ts DEVELOPER_PAUSED)
  const res = await addSiteMember(site.id, String(body?.email || ''), body?.role, principal.userId || 'owner', { restore: body?.restore === true, ownerEmails, allowDeveloper: principal.kind === 'staff', canPublish: body?.can_publish === true });
  if (!res.ok) {
    const m = res.member, words = m ? (SEAT_ROLE_WORDS[m.role as SiteRole] || m.role) : '';
    // bug hunt I1's rule, here too: someone already here is pointed at, never invited again
    if (res.error === 'already_member') return json({ error: 'already_member', member: m ? { id: m.id, email: m.email, role: m.role } : null, message: `${m?.email || 'They'} ${m ? `are already here as ${words}` : 'are already here'}. Change their role in the list instead.` }, 409, cors);
    if (res.error === 'was_removed') return json({ error: 'was_removed', member: m ? { id: m.id, email: m.email, role: m.role } : null, message: `${m?.email || 'They'} were removed earlier. Press Bring them back to let them in again with the role you picked.` }, 409, cors);
    const [status, message] = ADD_WORDS[res.error || 'write_failed'] || ADD_WORDS.write_failed;
    return json({ error: res.error, message }, status, cors);
  }
  const reviewer = body?.role === 'client_reviewer';
  // item 191: the owner hears a co-owner was added, whoever added them
  if (coOwner) await alertOwner(site.id, 'coowner_added', { business: String(facts?.client?.name || '').trim(), who: invitee, by: principal.email || 'Someone signed in', confirmedWith: fresh.way });
  const message = res.emailed
    ? (reviewer ? 'Invited — we’ve emailed them a sign-in link. They’ll see only what you choose to share.' : `Invited as ${SEAT_ROLE_WORDS[body.role as SiteRole] || 'a member'} — we’ve emailed them a sign-in link.`)
    : 'Added — but the invite email didn’t send. Send them their sign-in link yourself, or try again.';
  return json({ data: { ok: true, emailed: !!res.emailed, restored: !!res.restored, member: res.member || null, message } }, 200, cors);
}

/** Change one seat's role (builder item 53). The owner's own role isn't a seat, so it
 *  can't be changed here; handing the site over is Transfer ownership. */
export async function handleMemberRole(req: Request, jwt: string, site: SiteRow, memberId: string, principal: Principal, cors: Record<string, string>) {
  const g = await requireManager(jwt, site, principal, cors); if (g instanceof Response) return g;
  let body: any = {}; try { body = await req.json(); } catch { /* */ }
  const home = await studioHomeGate(site, principal, cors, body?.role); if (home) return home;   // builder 783a
  // item 191: making someone a co-owner is inviting a co-owner, so it asks for a fresh code first
  const coOwner = body?.role === 'business_owner';
  let fresh: { way: 'app' | 'email' | 'none' } = { way: 'none' }, seatEmail = '';
  if (coOwner) {
    const seat = await svc(`presence_site_members?id=eq.${encodeURIComponent(memberId)}&site_id=eq.${site.id}&select=email,role&limit=1`);
    const row = Array.isArray(seat.json) ? seat.json[0] : null;
    if (!row) return json({ error: 'not_found', message: 'That person isn’t on this site any more.' }, 404, cors);
    seatEmail = String(row.email || '');
    if (row.role !== 'business_owner') {
      const f = await requireFresh(principal, body, 'invite_coowner', `${seatEmail} as Co-owner`, cors);
      if (f instanceof Response) return f;
      fresh = f;
    }
  }
  // builder item 220: a Designer's publish switch rides on the role change (the same role, the switch turned)
  const res = await changeSiteMemberRole(site.id, memberId, body?.role, { allowDeveloper: principal.kind === 'staff', canPublish: body?.can_publish === true });
  if (!res.ok) {
    if (res.error === 'not_found') return json({ error: 'not_found', message: 'That person isn’t on this site any more.' }, 404, cors);
    const [status, message] = ADD_WORDS[res.error || 'write_failed'] || ADD_WORDS.write_failed;
    return json({ error: res.error, message }, status, cors);
  }
  if (coOwner && fresh.way !== 'none') await alertOwner(site.id, 'coowner_added', { who: seatEmail || String(res.member?.email || ''), by: principal.email || 'Someone signed in', confirmedWith: fresh.way });
  // the People sheet's switch sends the role it already has with can_publish; a role pick sends the role alone
  const who = res.member?.email || 'They';
  const message = websiteOnly(body?.role) && typeof body?.can_publish === 'boolean'
    ? (body.can_publish ? `${who} can publish now.` : `${who}: changes now wait for the owner or the studio to publish.`)
    : `${res.member?.email || 'Their role'} is now ${SEAT_ROLE_WORDS[body.role as SiteRole] || body.role}.`;
  return json({ data: { ok: true, member: res.member, message } }, 200, cors);
}

export async function handleMemberRevoke(jwt: string, site: SiteRow, memberId: string, principal: Principal, cors: Record<string, string>) {
  const g = await requireManager(jwt, site, principal, cors); if (g instanceof Response) return g;
  const home = await studioHomeGate(site, principal, cors); if (home) return home;   // builder 783a
  const ok = await revokeSiteMember(site.id, memberId);
  return ok ? json({ data: { ok: true, message: 'Access removed.' } }, 200, cors) : json({ error: 'not_found', message: 'That person isn’t on this account.' }, 404, cors);
}

export async function handleSharesList(jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const g = await requireManager(jwt, site, principal, cors); if (g instanceof Response) return g;
  const m = await loadShares(site.id);
  if (!m) return json({ error: 'read_failed', message: 'Your sharing choices couldn’t be read just now. Try again in a moment.' }, 502, cors);
  return json({ data: { shares: [...m.entries()].map(([k, shared]) => { const [surface, item] = k.split(':'); return { surface, item_id: item === '*' ? null : item, shared }; }) } }, 200, cors);
}

export async function handleShareSet(req: Request, jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const g = await requireManager(jwt, site, principal, cors); if (g instanceof Response) return g;
  let body: any = {}; try { body = await req.json(); } catch { /* */ }
  const surface = String(body?.surface || '').trim();
  if (!surface) return json({ error: 'bad_request', message: 'Which kind of item?' }, 400, cors);
  const ok = await setShare(site.id, surface, body?.item_id ?? null, !!body?.shared, principal.userId || 'owner');
  return ok ? json({ data: { ok: true, message: body?.shared ? 'Shared with reviewers.' : 'Hidden from reviewers.' } }, 200, cors) : json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
}
