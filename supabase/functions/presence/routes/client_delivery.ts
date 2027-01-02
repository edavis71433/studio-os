// ── Client-App service delivery (Presence CMS Phase 2, P2-D hardening) ───────
// The customer's scoped, client-visible view of delivery — served through the
// Agency–Client Bridge. The caller is the customer on THEIR OWN workspace; every
// action resolves their clients.id (site.client_id) and verifies a service_link
// to the target project BEFORE reading agency-site data. No membership in the
// agency workspace; a customer can only ever reach their own linked, client-
// visible records. Internal notes/tasks/files/approvals never appear here.
import { newestPerRequest, supportActivityAt, clientSupportNews, lastLine } from '../lib/support_activity.ts';
import { customerEmail, customerNames, loadCustomerNames, type NamedCustomer } from '../lib/customer_names.ts';
import { leadProject } from '../lib/lead_project.ts';   // sales item 452
import { json } from '../../_shared/http.ts';
import { svc, mustRows } from '../lib/db.ts';
import { signDownload, createUpload, STUDIO_DOOR } from '../lib/media.ts';
import { verifyStoredUpload, discardRejectedUpload } from '../lib/upload_check.ts';
import { downloadName } from '../lib/client_files.ts';
import { linksForCustomer, linkForCustomerProject, linkForCustomerVia, emailCustomerByClient, notifyStudioOfClientAction, healSupportOwners, shownProjects } from '../lib/service_bridge.ts';
import { csatRatingsForProject } from '../lib/csat.ts';
import { clientMayTick } from '../lib/project_checklist.ts';
import { deriveTaskState, compareOrder, clampLimit, clampOffset, progressOf, reportSummary } from '../lib/service_delivery.ts';
import { canDecideApproval, isDecision } from '../lib/approvals.ts';
import { roundsUsed, roundOf, nextRoundWords, type Rounds } from '../lib/revision_rounds.ts';   // sales item 179
import { normalizeAnswers, isSupportPriority, composeServiceBrief } from '../lib/intake.ts';
import { CHANGES_MAX } from '../lib/intake.ts';   // builder item 1323
import { missingColumnSignal } from '../lib/inbound_email.ts';
import { notifHref, notifLabel, notifAbout, newsToClient, isRead } from '../lib/notifications.ts';
import { moneyState, moneyBuckets, invoiceNotSent } from '../lib/money_state.ts';
import { isStudioSide, studioDenied, loadApprovals, clearApprovalOverdue, followPhase } from './projects.ts';
import { signedFacts } from '../lib/signed_time.ts';
import { studioDay, studioZones } from '../lib/studio_clock.ts';   // builder item 735: the studio's day, never London's
import { signDocToken, invoiceNo, payMethodWords, saidPaidWords, type DocKind } from '../lib/documents.ts';
import { dealsOfCustomer, waitingInvoicesOf } from '../lib/customer_invoices.ts';   // sales item 383
import { nestPartPayments, PAY_METHOD_LABEL, type PayMethod } from '../lib/invoice_billing.ts';
import { proposalTotals, acceptedValueCents } from '../lib/sales_lifecycle.ts';
import { formatMoney } from '../lib/doc_placeholders.ts';
import { normalizeAppointmentType } from '../lib/booking.ts';   // builder item 450
import { closedForBookings } from '../lib/booking_links.ts';   // builder item 1092
import { linkSecret, docViewerUrl } from './sales.ts';
import { readGsc, readSearchTerms } from './analytics.ts';
import { readVisitStats } from '../lib/visit_stats.ts';
import { dashRange, sourceShares, DASH_WEEKS } from '../lib/analytics_dashboard.ts';
import type { SiteRow } from '../lib/site.ts';
import { siteOrigin } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { quotedTo, peopleOf, offeredTo } from '../lib/portal_services.ts';
import { publishedOnce, siteState } from '../lib/site_live.ts';
import { studioMember } from '../agency/auth.ts';
import { readSiteAsks, actionsOf } from '../lib/site_asks.ts';   // builder item 570
import { workEnded, endedProject } from '../lib/portal_closing.ts';   // builder item 1084
import { elsewhereUrlOf } from '../lib/portal_address.ts';   // builder item 790: the one rule for a watched site's address

const fnBase = () => (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');

const clean = (s: unknown, max = 500) => String(s ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
const nowIso = () => new Date().toISOString();
const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
const readerKey = (p: Principal) => String(p.userId || p.email || 'anon');
/** The customer this caller IS (their own site's client). */
const customerOf = (site: SiteRow): string | null => (site.client_id ? String(site.client_id) : null);
// Final pass (Nov 8, F6): which of a client's requests the list and the bell
// look at is decided by real activity, not updated_at. Replies never move
// updated_at, so once a client had more requests than one page (25), one the
// studio had just answered could drop out of both. Up to this many are read,
// newest-updated first, then sorted by what actually happened.
const SUPPORT_POOL = 100;
const noCustomer = (cors: Record<string, string>) => json({ data: [], message: 'No service delivery is linked to your account yet.' }, 200, cors);

// This write is NOT an echo — presence_project_events rows stamped
// detail.from='client' ARE the Inbox/bell feed's source of truth
// (lib/inbox_feed.ts counts them and shapes the conversation rows from them).
// It used to be `.catch(() => {})` with no .ok check: a transient PostgREST
// hiccup silently dropped the client's message/upload from the studio's Inbox
// forever, with nothing logged and nothing to retry. Now: check .ok, retry
// exactly once, and if BOTH attempts fail, warn LOUDLY with what was lost so
// the log is at least honest. It still never throws — the client's own request
// must never fail because the studio's feed write did (exported for tests).
export async function clientEvent(agencySiteId: string, projectId: string, kind: string, principal: Principal, detail: Record<string, unknown> = {}) {
  // detail.from='client' marks events from the CLIENT DOOR (this file is the only
  // one) — principal.kind can't tell a customer from the studio owner (both are
  // 'client'), and the studio's bell must never ring for its own actions.
  const post = () => svc('presence_project_events', { method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ project_id: projectId, site_id: agencySiteId, kind, actor: readerKey(principal), actor_kind: principal.kind, client_visible: true, detail: { from: 'client', ...detail } }) });
  try {
    let r = await post().catch(() => ({ ok: false, status: 0 }));
    if (!r.ok) r = await post().catch(() => ({ ok: false, status: 0 }));
    if (!r.ok) console.warn(`[client-event] LOST an Inbox feed row (kind=${kind}, project=${projectId}, site=${agencySiteId}, status=${(r as { status?: number }).status ?? '?'}) after a retry — the client's action succeeded but the studio's Inbox/bell will not show it`);
  } catch { /* never fail the client's request over the studio's feed */ }
}

/** Builder item 452: the client's own "I paid another way" on an invoice still waiting for the
 *  studio's check, as the portal shows it: the day they gave, how ("by Zelle"; nothing for "another
 *  way"), whether it pauses the reminders, and the invoice page's own words for it (lib/documents.ts
 *  saidPaidWords). Sales item 226: once the studio has twice answered Not received, a new claim
 *  pauses nothing (`pauses: false`, migration 0297); a claim with no such key pauses, as before.
 *  Only on an open invoice with no payment settling: a claim left on one paid or voided since never
 *  shows (226 clears those, and Not received). Pure. */
export function saidPaidOf(i: { status?: unknown; processing_since?: unknown; client_says_paid?: unknown }): { on: string; how: string; pauses: boolean; words: string } | null {
  const c = i?.client_says_paid as { method?: unknown; on?: unknown; pauses?: unknown } | null | undefined;
  if (!c || typeof c !== 'object' || String(i.status || 'open') !== 'open' || i.processing_since) return null;
  const on = String(c.on || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) return null;
  const how = payMethodWords(c.method), pauses = c.pauses !== false;
  const claim: { method?: string; on?: string; pauses?: boolean } = { method: String(c.method || ''), on, ...(pauses ? {} : { pauses: false }) };
  return { on, how: how === 'online' ? '' : how, pauses, words: saidPaidWords(claim) };
}

// ═══ SERVICE BILLING (the customer's invoices FROM the agency) ═══
// This is billed SEPARATELY from the Studio OS software subscription (which is
// /commerce/subscription): these invoices are the agency's project/service work.
// Read-only here; scoped to the caller's own client_id. No numbers are hidden —
// service invoices DO show amounts (unlike the AI usage surface), because they
// are explicit human-agreed charges the customer must be able to see and pay.
export async function handleClientBilling(_req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  const me = customerOf(site);
  if (!me) return json({ data: { billing_type: 'service', invoices: [], summary: { open_count: 0, paid_count: 0 } }, message: 'No service billing is linked to your account yet.' }, 200, cors);
  // processing_since lands with migration 0132 — deploy-order tolerant: the full
  // select first, then the pre-0132 shape, so a function deploy ahead of the
  // migration never blanks the client's money surface.
  const SEL = 'id,title,amount_cents,status,due_date,paid_at,stripe_url,created_at,site_id';
  // sales item 120 (code pass finding 56): the invoice's number, and which invoice a part
  // payment paid toward (APPLY-0167), so the portal reads like the client's own copies
  // sales items 126, 127: what came back through Stripe (APPLY-0233), so a refunded or disputed
  // invoice reads as one; before it, the shapes below
  // sales item 141: first_sent_at and link_gen (APPLY-0188) tell an invoice the studio never sent, which the client doesn't see
  // builder item 452: and what the client told the studio with "Paid another way? Tell us" (sales item 172, APPLY-0250)
  const cols = `${SEL},processing_since,number,payment_for,paid_method,refunded_cents,dispute_status,first_sent_at,link_gen,client_says_paid`;
  // sales item 383: and a job's invoices from before Start building, which don't carry their customer yet
  const [r, waiting] = await Promise.all([svc(`presence_invoices?customer_client_id=eq.${me}&deleted_at=is.null&select=${cols}&order=created_at.desc&limit=200`), waitingInvoicesOf(me, cols)]);
  // sales item 346: a read that failed is not "no invoices". The portal says it couldn't load and
  // asks again; it used to show nothing to pay and "0 open" to a client with an invoice waiting.
  if (!r.ok || !waiting) return json({ error: 'read_failed', message: 'Your invoices couldn’t load just now. Try again in a moment.' }, 502, cors);
  // Builder list item 179, part four: each invoice on the client's papers shelf opens
  // as the studio's branded copy (doc.html, the Documents tab's own short-lived signed
  // link); once paid, that copy is the receipt (sales item 79). Withdrawn ones get none.
  const secret = linkSecret();
  const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
  const viewUrl = async (i: any) => (secret && i.site_id) ? docViewerUrl(await signDocToken({ t: 'doc', k: 'invoice', id: String(i.id), site_id: String(i.site_id), exp }, secret)) : null;
  // Oct 2026 benchmark (item 2): the four money states — paid · processing ·
  // upcoming · overdue — come from ONE formula (lib/money_state.ts), computed
  // here on the studio's own day (builder item 735). The portal re-runs the same mirrored
  // formula against the client's LOCAL day (PS2's rule) and adds the
  // just-came-back-from-Stripe case; `state` on the wire is the server's word.
  const all = [...rows(r), ...waiting].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const [today, retainers] = await Promise.all([studioDay(String(all[0]?.site_id || '')), (await import('./client_retainers.ts')).clientRetainers(me)]);
  // a part payment sits under the invoice it paid toward, never beside it as a second paid invoice
  // sales item 141: an invoice nobody sent is the studio's draft, not something the client owes
  const list = await Promise.all(nestPartPayments(all.filter((i: any) => !invoiceNotSent(i))).map(async (i) => {
    // sales item 234: what was paid toward it in parts counts in "refunded in full"
    const state = moneyState({ ...i, parts_cents: i.paid_so_far_cents || 0 }, today);
    return {
      id: i.id, name: clean(i.title, 200), number: invoiceNo(i.number),
      amount: (Number(i.amount_cents) || 0) / 100, status: i.status, state, due_date: i.due_date, paid_at: i.paid_at,
      processing_since: i.processing_since || null,
      refunded_cents: Number(i.refunded_cents) || 0, dispute_status: i.dispute_status || null,
      // Only an invoice that is still WAITING on payment is payable: never a paid
      // one, never a voided one (POST /sales/invoices/:id/void withdraws it — a
      // not-paid test would hand the client a live pay button for it), and never
      // one whose payment is already PROCESSING (a second charge on a settling
      // ACH payment is a double-pay). Allow-list the two payable states.
      pay_url: ((state === 'upcoming' || state === 'overdue') && i.stripe_url) ? i.stripe_url : null,
      // builder item 452: the client said they paid another way; the portal says so in place of Pay
      said_paid: (state === 'upcoming' || state === 'overdue') ? saidPaidOf(i) : null,
      view_url: state ? await viewUrl(i) : null,
      created_at: i.created_at,
      // what was paid toward it already, each with its own receipt; total = what is left (or
      // was paid last) plus those parts
      ...(i.parts ? {
        payments: await Promise.all(i.parts.map(async (p: any) => ({ id: p.id, amount: (Number(p.amount_cents) || 0) / 100, paid_at: p.paid_at, method: PAY_METHOD_LABEL[p.paid_method as PayMethod] || '', view_url: await viewUrl(p) }))),
        paid_so_far: (i.paid_so_far_cents || 0) / 100, total: (i.total_cents || 0) / 100,
        parts_cents: i.paid_so_far_cents || 0,   // sales item 234: the portal's mirror of the formula reads it
      } : {}),
    };
  }));
  const b = moneyBuckets(list, today);
  // Sales item 117: `retainers` are the ones their studio set up for them, with every charge and a
  // way to cancel. The email said "you can cancel any time" and the portal showed nothing.
  return json({ data: {
    billing_type: 'service',   // agency project work — SEPARATE from the software subscription
    note: 'These are invoices from your studio for project and service work. Your website subscription is billed separately.',
    invoices: list,
    retainers: retainers || [], ...(retainers ? {} : { retainers_unread: true }),   // sales item 346: couldn't be read, which isn't "none"
    // open_count = still waiting on the client (upcoming + overdue); processing
    // money is neither open nor paid yet, so it gets its own count.
    summary: { open_count: b.upcoming.count + b.overdue.count, paid_count: b.paid.count, processing_count: b.processing.count, overdue_count: b.overdue.count, upcoming_count: b.upcoming.count },
  } }, 200, cors);
}

// ═══ TASK DONE — let the client mark a to-do assigned to them complete ═══
// Client to-dos were read-only (a client saw "N things for you" but couldn't act).
// Only a client_action_required, client_visible task on their OWN linked project can
// be marked done here; a client_visible event lets the studio see they acted.
//
// …EXCEPT A DELIVERY-CHECKLIST STEP (lib/project_checklist.ts). Three of the ten
// steps ARE addressed to the client ("Send your content and photos") and stay
// visible to them as their asks — but the studio owns the tick, because the
// studio's progress bar is computed from these same rows and only the studio can
// see that the content actually arrived. THIS IS THE RULE, not the hidden button
// in client.html: a crafted POST for a checklist task is refused here, on
// `source`, which is exactly the column that makes a checklist step addressable
// in the first place. Ordinary manual/template tasks carry no `checklist:`
// source and are completely unaffected.
export async function handleClientTaskDone(_req: Request, site: SiteRow, principal: Principal, projectId: string, taskId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(projectId) || !UUID_RE.test(taskId)) return json({ error: 'bad_request' }, 400, cors);
  const me = customerOf(site);
  if (!me) return json({ error: 'forbidden' }, 403, cors);
  const link = await linkForCustomerProject(me, projectId);
  if (!link) return json({ error: 'not_found', message: 'That project isn’t here.' }, 404, cors);
  const s = link.agency_site_id;
  const t = mustRows(await svc(`presence_tasks?id=eq.${taskId}&project_id=eq.${projectId}&site_id=eq.${s}&deleted_at=is.null&client_visible=is.true&client_action_required=is.true&select=id,title,status,source,milestone_id&limit=1`), 'the step')[0];
  if (!t) return json({ error: 'not_found', message: 'That one isn’t on your list any more, so there’s nothing to do.' }, 404, cors);
  // 403, not 404: the client CAN see this step, so pretending it doesn't exist
  // would be a lie. Say who ticks it instead.
  if (!clientMayTick(t.source)) return json({ error: 'operator_verified', message: 'Your studio marks this one off once it arrives — no need to do anything here.' }, 403, cors);
  if (t.status === 'done') return json({ data: { ok: true } }, 200, cors);
  const up = await svc(`presence_tasks?id=eq.${taskId}&site_id=eq.${s}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'done', completed_at: nowIso() }) });
  if (!up.ok) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  await clientEvent(s, projectId, 'task_done', principal, { title: String(t.title || 'A to-do') });   // checked + retried — this row IS the Inbox feed
  await followPhase(s, projectId, t.milestone_id, principal);   // builder item 810: their last step in a phase completes it, as the studio's tick does
  return json({ data: { ok: true } }, 200, cors);
}

// ═══ BOOK A CALL — resolve the client's studio so they can self-schedule ═══
// The #1 forgotten portal gap. The booking engine (/book/:site/*) is public and keyed
// by site id; this hands the client their studio's site id so the portal widget can
// list services, read open slots, and book — all through the existing public flow.
export async function handleClientBook(req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  const me = customerOf(site);
  const links = me ? await linksForCustomer(me) : [];
  const agencySite = links[0]?.agency_site_id ? String(links[0].agency_site_id) : '';
  // builder item 450: ?open=1 also says whether the studio takes bookings now, so the portal's door
  // can say "Ask for a call" from the start; null when it can't be told (the door stays Book a call)
  if (new URL(req.url).searchParams.get('open') === '1') return json({ data: { site_id: agencySite || null, open: agencySite ? await studioTakesBookings(agencySite) : false } }, 200, cors);
  return json({ data: { site_id: agencySite || null } }, 200, cors);
}

/** Builder item 450: does this studio take bookings online right now: switched on, with a service
 *  to book? What its public types answer (/book/:site/types) would say, read the same way. Null
 *  when it can't be told. Builder item 1092: a studio that is closed for now takes none, unless it said to go on. */
export async function studioTakesBookings(agencySiteId: string): Promise<boolean | null> {
  const [s, t, closed] = await Promise.all([
    svc(`presence_booking_settings?site_id=eq.${agencySiteId}&select=enabled&limit=1`).catch(() => null),
    svc(`presence_appointment_types?site_id=eq.${agencySiteId}&deleted_at=is.null&active=is.true&select=id,name,duration_min,price_cents,description,sort_order&limit=60`).catch(() => null),
    closedForBookings(agencySiteId).catch(() => null),
  ]);
  if (!s || !t || !s.ok || !t.ok) return null;
  if (!rows(s)[0]?.enabled) return false;
  if (closed === null) return null;
  if (closed) return false;
  return rows(t).some((x) => normalizeAppointmentType(x).ok);
}

// ═══ CLIENT FILE UPLOAD — the client can send the studio a file ═══
// The #1 client-portal gap (and the Terms already promise it). Reuses the ONE hardened
// media store (createUpload = mime/size/quota validation + a signed upload URL) on the
// AGENCY site the project lives on, gated by the bridge. Recorded as a client-visible
// deliverable + a client-visible event, so it lands in the studio's project Files and
// the client's own Files, and the studio sees that the client sent it.
export async function handleClientUploadUrl(req: Request, site: SiteRow, principal: Principal, projectId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(projectId)) return json({ error: 'bad_request' }, 400, cors);
  const me = customerOf(site);
  if (!me) return json({ error: 'forbidden' }, 403, cors);
  const link = await linkForCustomerProject(me, projectId);
  if (!link) return json({ error: 'not_found', message: 'That project isn’t here.' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  // builder item 337: the studio door — Word, text, SVG, Illustrator/EPS, HEIC, zips and short
  // videos besides photos and PDFs; the bytes are checked before the file is recorded (below)
  const res = await createUpload(link.agency_site_id, { mime: String(b?.mime || ''), bytes: Number(b?.bytes || 0), alt_text: clean(b?.title, 200) || 'Client upload' }, STUDIO_DOOR);
  if ('error' in (res as any)) return json(res, 422, cors);
  // Provenance: stamp the MEDIA row itself as a client upload — the deliverable's
  // note (handleClientUploadCreate below) never reaches the media row, and the
  // studio's Files roster reads THIS row through /assets' present(). Same metadata
  // convention as lib/media.ts importImage (a post-create PATCH); the explicit
  // boolean + the human note are exactly what the frontend detection reads.
  // Best-effort: a failed stamp must never block the upload.
  // The title carries through as metadata.title, not only as alt_text: this PATCH
  // is a WHOLESALE metadata replace, so anything it omits is gone. Without the
  // title the studio's Files roster had nothing durable to name the file by and
  // fell back to the kind label — every client upload reading "Photo".
  const upTitle = clean(b?.title, 200);
  // Nov 10 review (G8): the stamp also says WHO started this upload and for WHICH
  // project. The record step below accepts only an upload stamped for this client
  // and this project, so a hand-made request can't attach some other file on the
  // studio's site. That makes the stamp required: when it can't be written the
  // upload stops here, before any bytes travel, and the empty row is thrown away.
  const stamp = await svc(`presence_media?id=eq.${(res as { media_id: string }).media_id}&site_id=eq.${link.agency_site_id}`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ metadata: { client_upload: true, note: 'Uploaded by the client.', ...(upTitle ? { title: upTitle } : {}), upload_customer: me, upload_project: projectId } }) }).catch(() => ({ ok: false }));
  if (!stamp.ok) {
    await svc(`presence_media?id=eq.${(res as { media_id: string }).media_id}&site_id=eq.${link.agency_site_id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ deleted_at: nowIso() }) }).catch(() => {});
    return json({ error: 'upload_url_failed', message: 'We couldn’t start that upload — please try again.' }, 502, cors);
  }
  return json({ data: res }, 200, cors); // { media_id, upload_url, storage_path }
}
// ── Post-verification of a client upload (the declared-bytes bypass) ─────────
// createUpload (the upload-url step) validates only what the client DECLARED
// (mime/bytes); the bytes then travel browser→storage directly. Before recording
// the deliverable, lib/upload_check.ts reads the stored object back and decides
// its kind from the bytes (builder item 337); a mismatch is a clean 422 plus a
// best-effort clean-up, and anything short of a positive read fails open.
export async function handleClientUploadCreate(req: Request, site: SiteRow, principal: Principal, projectId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(projectId)) return json({ error: 'bad_request' }, 400, cors);
  const me = customerOf(site);
  if (!me) return json({ error: 'forbidden' }, 403, cors);
  const link = await linkForCustomerProject(me, projectId);
  if (!link) return json({ error: 'not_found', message: 'That project isn’t here.' }, 404, cors);
  const s = link.agency_site_id;
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const mediaId = UUID_RE.test(b.media_id || '') ? b.media_id : null;
  if (!mediaId) return json({ error: 'validation', message: 'Pick a file to upload.' }, 422, cors);
  const media = mustRows(await svc(`presence_media?id=eq.${mediaId}&site_id=eq.${s}&deleted_at=is.null&select=id,alt_text,mime,storage_path,metadata&limit=1`), 'the file they sent')[0];
  if (!media) return json({ error: 'bad_media', message: 'That file isn’t here.' }, 422, cors);
  // Nov 10 review (G8): only an upload THIS client started for THIS project (the
  // upload-url step's stamp). Checked before the stored-bytes check, whose mismatch
  // path throws the file away: a hand-made request can neither attach nor delete
  // any other file on the studio's site.
  const meta = (media.metadata && typeof media.metadata === 'object') ? media.metadata : {};
  if (meta.client_upload !== true || String(meta.upload_customer || '') !== String(me) || String(meta.upload_project || '') !== projectId) {
    return json({ error: 'bad_media', message: 'That file isn’t here.' }, 422, cors);
  }
  // …and once: a record step repeated after a lost answer gets the row it already made, never a second listing
  const prior = mustRows(await svc(`presence_deliverables?site_id=eq.${s}&media_id=eq.${mediaId}&deleted_at=is.null&select=*&limit=1`), 'whether it is shared already')[0];
  if (prior) return prior.project_id === projectId ? json({ data: prior }, 200, cors) : json({ error: 'already_shared', message: 'That file is already shared.' }, 422, cors);
  const verdict = await verifyStoredUpload(String(media.storage_path || ''), String(media.mime || ''));
  if (!verdict.ok) {
    await discardRejectedUpload(s, mediaId, String(media.storage_path || ''));
    return json({ error: 'upload_mismatch', message: verdict.message }, 422, cors);
  }
  if (verdict.size) await import('../lib/picture_size.ts').then((m) => m.keepSize(s, mediaId, verdict.size)).catch(() => {});   // builder item 1405
  const title = clean(b.title, 200) || clean(media.alt_text, 200) || 'Client upload';
  const ins = await svc('presence_deliverables', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: s, project_id: projectId, media_id: mediaId, title, note: 'Uploaded by the client.', status: 'shared', client_visible: true }) });
  if (!ins.ok || !rows(ins)[0]) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  await clientEvent(s, projectId, 'client_upload', principal, { title, media_id: mediaId });   // checked + retried — this row IS the Inbox feed (the notify below is the email half)
  // Tell the studio (email + bell + push). Throttled per project per 15 minutes,
  // so a client dropping six files sends ONE email. Awaited but never fails this request (see notifyStudioOfClientAction).
  await notifyStudioOfClientAction({
    agencySiteId: s, kind: 'client_upload', threadKey: `proj:${projectId}`,
    customerClientId: me, projectId, subject: title,
    excerpt: '', href: `/projects.html?project=${projectId}`,
  }).catch(() => {});
  return json({ data: rows(ins)[0] }, 201, cors);
}

// ═══ DOCUMENTS (the client's proposals, agreements and estimates, findable in-portal) ═══
// A top client-portal gap: signing worked ONLY via an emailed link, so a client who
// lost the email couldn't find their proposal/contract again. This lists every
// document on their deals (lib/customer_invoices.ts), with a branded view link (a short-
// lived signed doc token → the read-only Document of Record). Read-only; drafts are
// never exposed; scoped to the caller's own client id.
export async function handleClientDocuments(_req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  const me = customerOf(site);
  if (!me) return json({ data: { documents: [] } }, 200, cors);
  // sales item 346: a read that failed is never an empty shelf; the portal says it couldn't load
  const papersFailed = () => json({ error: 'read_failed', message: 'Your documents couldn’t load just now. Try again in a moment.' }, 502, cors);
  const theirs = await dealsOfCustomer(me);   // sales item 388: a second job's papers too, before Start building
  if (!theirs) return papersFailed();
  const deals = theirs.slice(0, 50);
  let partial = theirs.length > 50;   // PR 712 review S5: a cut list says so, never a quiet partial shelf
  if (!deals.length) return json({ data: { documents: [] } }, 200, cors);
  const ids = deals.map((d) => d.id).join(',');
  const [props, cons, ests] = await Promise.all([
    svc(`presence_proposals?deal_id=in.(${ids})&status=in.(sent,accepted,declined,superseded)&deleted_at=is.null&select=id,title,status,subtotal_cents,line_items,page_price:page->price,created_at,site_id&order=created_at.desc&limit=101`),   // sales item 329 (money-r10): the lines and the page's price, for the true total and the plan
    svc(`presence_contracts?deal_id=in.(${ids})&status=in.(sent,signed)&deleted_at=is.null&select=id,title,status,signed_at,created_at,site_id&order=created_at.desc&limit=101`),
    // item 47: estimates they were sent
    svc(`presence_estimates?deal_id=in.(${ids})&status=in.(sent,approved,declined)&deleted_at=is.null&select=id,title,status,line_items,created_at,site_id&order=created_at.desc&limit=101`),
  ]);
  if (!props.ok || !cons.ok || !ests.ok) return papersFailed();
  for (const q of [props, cons, ests]) if (rows(q).length > 100) { partial = true; (q as { json: unknown[] }).json = rows(q).slice(0, 100); }
  const secret = linkSecret();
  const mk = async (kind: DocKind, id: string, siteId: string) => secret ? docViewerUrl(await signDocToken({ t: 'doc', k: kind, id, site_id: String(siteId), exp: Math.floor(Date.now() / 1000) + 30 * 86400 }, secret)) : null;
  const documents: any[] = [];
  // sales item 329 (money-r10): the total after discount and tax (it read the stored subtotal), and the plan a proposal priced by the
  // month or year is paid by, { cents, every } or null, for the portal to say "$19.99 a month" (it read $0, so nothing)
  const { linesWithPlan } = await import('../lib/proposal_page.ts');
  for (const p of rows(props)) { const li = linesWithPlan(p); documents.push({ kind: 'proposal', id: p.id, title: clean(p.title, 200) || 'Proposal', status: p.status, amount: proposalTotals(li).total_cents / 100, plan: acceptedValueCents(li).plan, created_at: p.created_at, view_url: await mk('proposal', p.id, p.site_id) }); }
  for (const e of rows(ests)) documents.push({ kind: 'estimate', id: e.id, title: clean(e.title, 200) || 'Estimate', status: e.status, amount: proposalTotals(e.line_items).total_cents / 100, created_at: e.created_at, view_url: await mk('estimate', e.id, e.site_id) });
  const zones = await studioZones(rows(cons).filter((c) => c.signed_at).map((c) => String(c.site_id))).catch(() => new Map<string, string>());
  for (const c of rows(cons)) documents.push({ kind: 'contract', id: c.id, title: clean(c.title, 200) || 'Agreement', status: c.status, signed_at: c.signed_at, ...signedFacts(c, c.signed_at ? zones.get(String(c.site_id)) : ''), created_at: c.created_at, view_url: await mk('contract', c.id, c.site_id) });
  documents.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  // builder list item 229: proposals and estimates, or agreements, the studio turned off for this client
  const { portalOffFor } = await import('../lib/portal_settings.ts');
  const off = await portalOffFor(site);
  const shown = documents.filter((d) => !(off.includes('proposals') && (d.kind === 'proposal' || d.kind === 'estimate')) && !(off.includes('agreements') && d.kind === 'contract'));
  return json({ data: { documents: shown, ...(partial ? { partial: true } : {}) } }, 200, cors);
}

// ═══ PROJECTS (list + bundle + report) ═══
const OPEN_FIRST = ['active', 'on_hold', 'complete', 'archived'];
export async function handleClientProjects(_req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  const me = customerOf(site);
  if (!me) return noCustomer(cors);
  const links = await linksForCustomer(me);
  if (!links.length) return json({ data: [] }, 200, cors);
  const ids = links.map((l) => l.project_id);
  const r = await svc(`presence_projects?id=in.(${ids.join(',')})&deleted_at=is.null&client_visible=is.true&select=id,name,status,start_date,target_date,updated_at&order=updated_at.desc&limit=200`);
  if (!r.ok) return json({ error: 'read_failed' }, 502, cors);
  // builder item 1074: running first, then paused, done and closed, the newest of each first (the sort keeps the
  // read's order): Home lists them so, and a finished one stood over the work going on
  const at = (p: any) => OPEN_FIRST.indexOf(String(p.status)) + 1 || OPEN_FIRST.length + 1;
  const list = rows(r).sort((x, y) => at(x) - at(y));
  return json({ data: await workEnded(site) ? list.map(endedProject) : list }, 200, cors);
}

async function clientBundleFor(me: string, projectId: string, site: SiteRow) {
  const link = await linkForCustomerProject(me, projectId);
  if (!link) return null;
  const s = link.agency_site_id;
  const project = mustRows(await svc(`presence_projects?id=eq.${projectId}&site_id=eq.${s}&deleted_at=is.null&client_visible=is.true&select=id,name,status,start_date,target_date&limit=1`), 'their project')[0];   // builder item 1039: unread is never "isn't here"
  if (!project) return null;
  const past = await workEnded(site);
  return { link, siteId: s, project: past ? endedProject(project) : project, past };
}

export async function handleClientProject(_req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const me = customerOf(site);
  if (!me) return json({ error: 'not_found' }, 404, cors);
  const ctx = await clientBundleFor(me, id, site);
  if (!ctx) return json({ error: 'not_found', message: 'That project isn’t here.' }, 404, cors);
  const s = ctx.siteId;
  const [ms, ts, ev, dl, ap, sv, mine, today] = await Promise.all([
    svc(`presence_milestones?project_id=eq.${id}&site_id=eq.${s}&deleted_at=is.null&client_visible=is.true&select=id,title,status,due_date,sort_order,completed_at,created_at&order=sort_order.asc`),
    // `source` rides along so the portal knows which to-dos are ITS OWN to tick
    // and which the studio settles (clientMayTick) — the button is drawn from
    // this, the refusal is enforced in handleClientTaskDone. Nothing else about
    // the payload changed; source is free text the studio never types by hand.
    svc(`presence_tasks?project_id=eq.${id}&site_id=eq.${s}&deleted_at=is.null&client_visible=is.true&select=id,title,detail,status,priority,client_action_required,source,due_date,sort_order,completed_at,created_at&order=sort_order.asc&limit=500`),
    svc(`presence_project_events?project_id=eq.${id}&site_id=eq.${s}&client_visible=is.true&select=kind,detail,created_at&order=created_at.desc&limit=50`),
    svc(`presence_deliverables?project_id=eq.${id}&site_id=eq.${s}&deleted_at=is.null&client_visible=is.true&status=eq.shared&select=id,title,note,created_at&order=created_at.desc&limit=200`),
    // subject_id + due_date (audit change 8): the portal draws the approval on
    // the deliverable's own row, with "due {date}" when the studio set one
    loadApprovals(`project_id=eq.${id}&site_id=eq.${s}&deleted_at=is.null&client_visible=is.true&status=neq.superseded&order=created_at.desc&limit=100`, 'id,subject_type,subject_id,title,summary,content_hash,status,decided_at', 'their OKs'),
    svc(`presence_surveys?project_id=eq.${id}&site_id=eq.${s}&deleted_at=is.null&client_visible=is.true&status=eq.active&select=id,title,created_at,questions&order=created_at.desc&limit=50`),   // builder item 810: questions, so a one-question ask reads as a Question
    // item 179: which of those this person already answered, so an answered one stops asking
    svc(`presence_survey_responses?project_id=eq.${id}&site_id=eq.${s}&respondent=eq.${encodeURIComponent(readerKey(principal))}&status=eq.submitted&deleted_at=is.null&select=survey_id&limit=100`),
    studioDay(s),   // builder item 735: a to-do is late once its day is over where the studio is, not at 4 PM there
  ]);
  // builder item 1149: a part that couldn't be read is said ("try again"). As an empty list it read as "nothing needs you".
  const steps = mustRows(ts, 'their steps'), phases = mustRows(ms, 'their phases'), files = mustRows(dl, 'their files'), told = mustRows(ev, 'what happened');
  const tasks = steps.sort(compareOrder).map((t) => ({ ...t, derived: deriveTaskState(t, today + 'T00:00:00.000Z') }));
  const answered = new Set(mustRows(mine, 'their answers').map((r) => String(r.survey_id)));
  const surveys = mustRows(sv, 'their surveys').map((r) => (answered.has(String(r.id)) ? { ...r, answered: true } : r));
  const { newsNow } = await import('../lib/news_now.ts');   // builder item 1039: nothing hidden, taken off or taken back is still named
  const events = await newsNow(String(s), told);
  // sales item 179: which round of changes they're on, when their deal counts rounds
  const rounds = await clientRounds(s, id, ap).catch(() => null);
  // builder item 1084: after their last day nothing here waits on them: they can't answer it any more. What was
  // done and decided stays, as their files do.
  const waits = !ctx.past;
  return json({ data: { project: ctx.project, milestones: phases.sort(compareOrder), tasks: tasks.filter((t: any) => waits || !t.client_action_required || t.status === 'done'), events, deliverables: files,
    approvals: waits ? ap : ap.filter((a: any) => a.status !== 'pending'), surveys: waits ? surveys : [], progress: progressOf(steps), ...(rounds ? { rounds } : {}) } }, 200, cors);
}

export async function handleClientReport(_req: Request, site: SiteRow, _principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const me = customerOf(site);
  if (!me) return json({ error: 'not_found' }, 404, cors);
  const ctx = await clientBundleFor(me, id, site);
  if (!ctx) return json({ error: 'not_found' }, 404, cors);
  const s = ctx.siteId;
  const [ts, ms, dl, ap, ev, today] = await Promise.all([
    svc(`presence_tasks?project_id=eq.${id}&site_id=eq.${s}&deleted_at=is.null&client_visible=is.true&select=status,client_action_required,due_date&limit=1000`),
    svc(`presence_milestones?project_id=eq.${id}&site_id=eq.${s}&deleted_at=is.null&client_visible=is.true&select=status`),
    svc(`presence_deliverables?project_id=eq.${id}&site_id=eq.${s}&deleted_at=is.null&client_visible=is.true&status=eq.shared&select=status`),
    svc(`presence_approvals?project_id=eq.${id}&site_id=eq.${s}&deleted_at=is.null&client_visible=is.true&select=status`),
    svc(`presence_project_events?project_id=eq.${id}&site_id=eq.${s}&client_visible=is.true&select=created_at&order=created_at.desc&limit=1`),
    studioDay(s),
  ]);
  const csatRatings = await csatRatingsForProject(s, id);   // service edge #1: computed CSAT average
  const summary = reportSummary({ tasks: mustRows(ts, 'their steps'), milestones: mustRows(ms, 'their phases'), deliverables: mustRows(dl, 'their files'), approvals: mustRows(ap, 'their OKs'), lastActivityAt: mustRows(ev, 'what happened')[0]?.created_at || null, csatRatings }, today + 'T00:00:00.000Z');
  return json({ data: { project: ctx.project, summary, generated_at: nowIso() } }, 200, cors);
}

// ═══ MESSAGES (client posts to the shared thread) ═══
export async function handleClientMessages(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const me = customerOf(site);
  if (!me) return json({ error: 'not_found' }, 404, cors);
  const link = await linkForCustomerProject(me, id);
  if (!link) return json({ error: 'not_found' }, 404, cors);
  const s = link.agency_site_id;
  if (req.method === 'GET') {
    const u = new URL(req.url);
    const r = await svc(`presence_project_messages?project_id=eq.${id}&site_id=eq.${s}&deleted_at=is.null&audience=eq.client&select=id,body,author_kind,created_at&order=created_at.desc&limit=${clampLimit(u.searchParams.get('limit'))}&offset=${clampOffset(u.searchParams.get('offset'))}`);
    return r.ok ? json({ data: rows(r) }, 200, cors) : json({ error: 'read_failed' }, 502, cors);
  }
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const body = clean(b.body, 5000);
  if (!body) return json({ error: 'validation', message: 'Write a message first.' }, 400, cors);
  const ins = await svc('presence_project_messages', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: s, project_id: id, audience: 'client', body, author: readerKey(principal), author_kind: principal.kind }) });
  if (!ins.ok || !rows(ins)[0]) return json({ error: 'write_failed' }, 502, cors);
  await clientEvent(s, id, 'message', principal, { message_id: rows(ins)[0].id, from: 'client' });
  // Tell the studio. Throttled per project per 15 minutes — the mirror of the
  // studio→client throttle in project_comms.ts. Awaited but never fails this request (see notifyStudioOfClientAction).
  await notifyStudioOfClientAction({
    agencySiteId: s, kind: 'client_message', threadKey: `proj:${id}`,
    customerClientId: me, projectId: id, subject: '', excerpt: body,
    href: `/crm.html?project=${id}&tab=messages`,
  }).catch(() => {});
  return json({ data: rows(ins)[0] }, 201, cors);
}

// ═══ DELIVERABLE DOWNLOAD ═══
export async function handleClientDeliverableDownload(_req: Request, site: SiteRow, _principal: Principal, did: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(did)) return json({ error: 'bad_request' }, 400, cors);
  const me = customerOf(site);
  if (!me) return json({ error: 'not_found' }, 404, cors);
  const found = await linkForCustomerVia(me, 'presence_deliverables', did);
  if (!found) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  const d = mustRows(await svc(`presence_deliverables?id=eq.${did}&site_id=eq.${found.link.agency_site_id}&deleted_at=is.null&client_visible=is.true&status=eq.shared&select=media_id,title&limit=1`), 'the file')[0];
  if (!d) return json({ error: 'not_found' }, 404, cors);
  const media = mustRows(await svc(`presence_media?id=eq.${d.media_id}&site_id=eq.${found.link.agency_site_id}&deleted_at=is.null&select=storage_path,mime&limit=1`), 'where the file is')[0];
  if (!media?.storage_path) return json({ error: 'not_found' }, 404, cors);
  // builder item 337: under its title and the kind's own extension; a studio-only kind
  // always goes out as an attachment (signDownload)
  const url = await signDownload(media.storage_path, downloadName(clean(d.title, 80), media.mime));
  return url ? json({ data: { url, title: d.title } }, 200, cors) : json({ error: 'unavailable' }, 502, cors);
}

// ═══ REVISION ROUNDS (sales item 179) ═══
/** The project's deal, when it counts rounds of changes. */
async function roundsDeal(agencySiteId: string, projectId: string): Promise<{ id: string; title: string; revision_rounds: number } | null> {
  const p = rows(await svc(`presence_projects?id=eq.${projectId}&site_id=eq.${agencySiteId}&select=deal_id&limit=1`))[0];
  if (!UUID_RE.test(String(p?.deal_id || ''))) return null;
  const d = rows(await svc(`presence_deals?id=eq.${p.deal_id}&site_id=eq.${agencySiteId}&select=id,title,revision_rounds&limit=1`))[0];
  return d && d.revision_rounds !== null && d.revision_rounds !== undefined ? { id: String(d.id), title: String(d.title || ''), revision_rounds: Number(d.revision_rounds) } : null;
}
/** What the portal shows: rounds used of those included, and what the next request would be. */
async function clientRounds(agencySiteId: string, projectId: string, approvals: any[]): Promise<(Rounds & { next: string }) | null> {
  const d = await roundsDeal(agencySiteId, projectId);
  if (!d) return null;
  const r = { included: d.revision_rounds, used: roundsUsed(approvals) };
  return { ...r, next: nextRoundWords(r) };
}
/** The round this change request used ("Round 1 of 2"); past the last one it is extra work, and an
 *  "Extra work" estimate is drafted on the deal for the studio to price (routes/estimates.ts). */
async function requestRound(agencySiteId: string, a: any, note: string): Promise<{ n: number; of: number; extra: boolean } | null> {
  const d = await roundsDeal(agencySiteId, String(a.project_id || ''));
  if (!d) return null;
  const asked = mustRows(await svc(`presence_approvals?project_id=eq.${a.project_id}&site_id=eq.${agencySiteId}&status=eq.changes_requested&client_visible=is.true&deleted_at=is.null&select=id,decided_at&order=decided_at.asc&limit=200`), 'the changes asked for');
  const at = asked.findIndex((x) => String(x.id) === String(a.id));
  const round = roundOf(at >= 0 ? at + 1 : asked.length + 1, d.revision_rounds);
  if (round && round.extra) await (await import('./estimates.ts')).draftExtraWork(agencySiteId, d, String(a.project_id), { id: String(a.id), title: String(a.title || '') }, note);
  return round;
}

// ═══ APPROVAL DECIDE (client) ═══
export async function handleClientApprovalDecide(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const me = customerOf(site);
  if (!me) return json({ error: 'not_found' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  if (!isDecision(b.decision)) return json({ error: 'bad_decision', message: 'Choose approve, reject, or request changes.' }, 422, cors);
  const found = await linkForCustomerVia(me, 'presence_approvals', id);
  if (!found) return json({ error: 'not_found', message: 'That request isn’t here.' }, 404, cors);
  const s = found.link.agency_site_id;
  const a = mustRows(await svc(`presence_approvals?id=eq.${id}&site_id=eq.${s}&deleted_at=is.null&client_visible=is.true&select=*&limit=1`), 'what they were asked')[0];
  if (!a) return json({ error: 'not_found' }, 404, cors);
  if (a.status === b.decision) return json({ data: { status: a.status }, already: true }, 200, cors);
  // builder item 1062: taken back by the studio, or asked again since; their page was open, or the email was older
  if (a.status === 'superseded') return json({ error: 'not_needed', message: a.decided_at ? NOT_NEEDED : 'Your studio has asked you again since. The newer one is in your portal.' }, 409, cors);
  if (!canDecideApproval(a.status)) return json({ error: 'already_decided', message: 'This request has already been decided or replaced.' }, 409, cors);
  const presented = clean(b.presented_hash, 64);
  if (presented && presented !== a.content_hash) return json({ error: 'version_mismatch', message: 'This item was updated — reload the latest version before deciding.' }, 409, cors);
  const long = b.note ? (await import('../lib/whole_words.ts')).refuseLongChanges(b.note, cors) : null; if (long) return long;   // builder item 1323
  const up = await svc(`presence_approvals?id=eq.${id}&site_id=eq.${s}&status=eq.pending&content_hash=eq.${a.content_hash}&select=project_id`, { method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: b.decision, decided_by: readerKey(principal), decided_by_kind: principal.kind, decided_at: nowIso(), decision_note: clean(b.note, CHANGES_MAX) }) });
  if (!up.ok || !rows(up)[0]) return json({ error: 'conflict' }, 409, cors);
  await clientEvent(s, a.project_id, 'approval_decided', principal, { approval_id: id, decision: b.decision });
  await clearApprovalOverdue(s, a.project_id, id);   // audit change 8: the studio's "still waiting" row ends with the client's answer
  // Tell the studio. bucket:false — a decision is TERMINAL (the status guard
  // above lets it happen once), so the period is the bare approval key and the
  // email sends exactly once, ever. Awaited but never fails this request (see notifyStudioOfClientAction).
  await notifyStudioOfClientAction({
    agencySiteId: s, kind: 'client_approval', threadKey: `approval:${id}`, bucket: false,
    customerClientId: me, projectId: a.project_id,
    subject: `${b.decision === 'approved' ? 'Approved' : b.decision === 'rejected' ? 'Rejected' : 'Changes requested'} — ${clean(a.title, 120) || 'an approval'}`,
    excerpt: clean(b.note, CHANGES_MAX),   // builder item 1323: the email shows its first part, ending in “…” when there is more
    href: `/crm.html?project=${a.project_id}&tab=approvals`,
  }).catch(() => {});
  // sales item 179: a change request uses a round; past the deal's last one it becomes an Extra work estimate
  const round = b.decision === 'changes_requested' ? await requestRound(s, a, clean(b.note, CHANGES_MAX)).catch(() => null) : null;
  return json({ data: { status: b.decision, ...(round ? { round } : {}) } }, 200, cors);
}

const NOT_NEEDED = 'Your studio doesn’t need this any more, so there’s nothing to answer.';
/** A survey that isn't open: taken back (nothing else closes one, builder item 1062), or not theirs to see. */
const notOpen = (survey: any, cors: Record<string, string>) => json({ error: 'not_found', message: survey ? NOT_NEEDED : 'That survey isn’t open.' }, 404, cors);
// ═══ SURVEY view (client fetches the questions to fill) ═══
export async function handleClientSurvey(_req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const me = customerOf(site);
  if (!me) return json({ error: 'not_found' }, 404, cors);
  const found = await linkForCustomerVia(me, 'presence_surveys', id);
  if (!found) return json({ error: 'not_found' }, 404, cors);
  const s = found.link.agency_site_id;
  const survey = mustRows(await svc(`presence_surveys?id=eq.${id}&site_id=eq.${s}&deleted_at=is.null&client_visible=is.true&status=in.(active,closed)&select=id,title,questions,status&limit=1`), 'the survey')[0];
  if (survey?.status !== 'active') return notOpen(survey, cors);
  const mine = mustRows(await svc(`presence_survey_responses?survey_id=eq.${id}&site_id=eq.${s}&respondent=eq.${encodeURIComponent(readerKey(principal))}&deleted_at=is.null&select=id,status&limit=1`), 'their answers')[0] || null;
  return json({ data: { survey, my_response: mine } }, 200, cors);
}

// ═══ SURVEY RESPOND (client) ═══
export async function handleClientSurveyRespond(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const me = customerOf(site);
  if (!me) return json({ error: 'not_found' }, 404, cors);
  const found = await linkForCustomerVia(me, 'presence_surveys', id);
  if (!found) return json({ error: 'not_found' }, 404, cors);
  const s = found.link.agency_site_id;
  const survey = mustRows(await svc(`presence_surveys?id=eq.${id}&site_id=eq.${s}&deleted_at=is.null&client_visible=is.true&status=in.(active,closed)&select=id,project_id,questions,title,status&limit=1`), 'the survey')[0];
  if (survey?.status !== 'active') return notOpen(survey, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const norm = normalizeAnswers(b.answers, survey.questions || []);
  if (!norm.ok) return json({ error: 'validation', message: norm.error, field: norm.field }, 422, cors);
  const respondent = readerKey(principal);
  const existing = mustRows(await svc(`presence_survey_responses?survey_id=eq.${id}&site_id=eq.${s}&respondent=eq.${encodeURIComponent(respondent)}&status=eq.submitted&select=id&limit=1`), 'their answers')[0];
  if (existing) return json({ data: { id: existing.id, status: 'submitted' }, already: true }, 200, cors);
  const ins = await svc('presence_survey_responses', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: s, survey_id: id, project_id: survey.project_id, respondent, answers: norm.answers, status: 'submitted', submitted_at: nowIso() }) });
  if (!ins.ok || !rows(ins)[0]) {
    const race = rows(await svc(`presence_survey_responses?survey_id=eq.${id}&site_id=eq.${s}&respondent=eq.${encodeURIComponent(respondent)}&status=eq.submitted&select=id&limit=1`))[0];
    if (race) return json({ data: { id: race.id, status: 'submitted' }, already: true }, 200, cors);
    return json({ error: 'write_failed' }, 502, cors);
  }
  if (survey.project_id) await clientEvent(s, survey.project_id, 'survey_submitted', principal, { survey_id: id });
  // item 179: answering the project questionnaire IS sending it back, so its checklist step ticks itself
  if (survey.project_id) {
    const { isQuestionnaireTitle } = await import('../lib/starter_questionnaire.ts');
    if (isQuestionnaireTitle(survey.title)) {
      const { tickChecklistStep } = await import('../lib/service_bridge.ts');
      await tickChecklistStep(s, survey.project_id, 'questionnaire_returned', readerKey(principal), principal.kind);
    }
  }
  return json({ data: { id: rows(ins)[0].id, status: 'submitted' } }, 201, cors);
}

// ═══ NOTIFICATIONS (derived over the customer's linked projects + their support) ═══
export async function handleClientNotifications(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const me = customerOf(site);
  if (!me) return json({ data: [], unread_count: 0 }, 200, cors);
  const links = await linksForCustomer(me);
  if (!links.length) return json({ data: [], unread_count: 0 }, 200, cors);
  const s = links[0].agency_site_id; // a customer's delivery lives on their converting agency's site
  const ids = await shownProjects(links.filter((l) => l.agency_site_id === s).map((l) => l.project_id), s);   // builder 954: no news of one hidden from them or deleted
  const limit = clampLimit(new URL(req.url).searchParams.get('limit'));
  const [evR, supR, seenR] = await Promise.all([
    ids.length ? svc(`presence_project_events?site_id=eq.${s}&project_id=in.(${ids.join(',')})&client_visible=is.true&select=kind,detail,project_id,created_at&order=created_at.desc&limit=${limit * 4}`) : Promise.resolve({ ok: true, json: [] }),   // four times: what they did themselves is left out below
    svc(`presence_support_requests?site_id=eq.${s}&requester=eq.${encodeURIComponent(readerKey(principal))}&deleted_at=is.null&select=id,subject,status,resolved_at,requester,updated_at&order=updated_at.desc&limit=${SUPPORT_POOL}`),   // F6: not just the 25 newest-updated
    svc(`presence_activity_reads?site_id=eq.${s}&reader=eq.${encodeURIComponent('client:' + me)}&select=last_seen_at&limit=1`),
  ]);
  // builder item 1149: news that couldn't be read is said. Told as "nothing new", the page marked it seen and it was gone.
  const lastSeen = mustRows(seenR, 'when they last looked')[0]?.last_seen_at || null;
  const supRows = mustRows(supR, 'their requests'), happened = mustRows(evR, 'their news');
  const supportNews: Array<Record<string, unknown>> = [];
  if (supRows.length) {
    const mr = mustRows(await svc(`presence_support_messages?site_id=eq.${s}&request_id=in.(${supRows.map((x: any) => String(x.id)).join(',')})&deleted_at=is.null&select=request_id,author,created_at&order=created_at.desc&limit=300`), 'the replies');
    const newest = newestPerRequest(mr, Object.fromEntries(supRows.map((x: any) => [String(x.id), String(x.requester || '')])));
    for (const r of supRows) {
      const news = clientSupportNews(r, newest[String(r.id)]?.studioAt || null);
      if (news) supportNews.push({ about: String(r.id), kind: 'support_message', label: clean(news.label, 90), href: `/client.html?support=${r.id}`, created_at: news.at, read: isRead(news.at, lastSeen) });
    }
  }
  // builder item 895: a reply on a request, and its being resolved, have their own line below, by the request's name
  const told = new Set(supportNews.map((n) => n.about));
  const { newsNow } = await import('../lib/news_now.ts');   // builder item 1039: held against what is there now, by the name it has now
  const news = await newsNow(String(s), happened.filter((e) => newsToClient(e) && !(/^support_(message|resolved)$/.test(e.kind) && told.has((e.detail || {}).request_id))));
  const items = [
    // The reader's OWN side's work (stamped detail.from='client' by the client's
    // door, the only writer of that stamp) is not news TO them: their messages lit
    // false "the studio replied" dots after every reload, and a file they sent was
    // counted as news (builder item 895).
    ...news
      .map((e) => ({ kind: e.kind, label: notifLabel(e.kind), detail: notifAbout(e.kind, e.detail), href: notifHref(e.kind, e.project_id, e.detail || {}), created_at: e.created_at, read: isRead(e.created_at, lastSeen) })),
    // Client portal walk (Nov 8): a request is news when the STUDIO replied or it
    // was resolved — never on updated_at, which the client's own filing, a
    // one-time customer link or a triage change also move (the July requests
    // lit "3 updates since you last looked"). lib/support_activity.ts.
    ...supportNews.map(({ about: _about, ...n }) => n),
  ].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, limit);
  return json({ data: items, unread_count: items.filter((i) => !i.read).length }, 200, cors);
}

export async function handleClientNotificationsRead(_req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  const me = customerOf(site);
  if (!me) return json({ data: { ok: true } }, 200, cors);
  const links = await linksForCustomer(me);
  if (!links.length) return json({ data: { ok: true } }, 200, cors);
  const up = await svc('presence_activity_reads?on_conflict=site_id,reader', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ site_id: links[0].agency_site_id, reader: 'client:' + me, last_seen_at: nowIso() }) });
  return up.ok ? json({ data: { ok: true } }, 200, cors) : json({ error: 'write_failed' }, 502, cors);
}

// ═══ SERVICES (the studio's visible offerings — the catalog a client requests FROM) ═══
// Read-only projection of the agency's presence_offerings, scoped to the caller's
// linked agency site (SAME resolution as handleClientSupport). Only VISIBLE, non-
// deleted offerings. Empty array when the studio has listed none (or the caller has
// no active service-link, e.g. a reviewer) → the portal shows a calm empty state.
// Nov 10 walk: only the general offers and the caller's own — a service the studio
// has quoted to exactly one OTHER client was written for them (lib/portal_services.ts).
export async function handleClientServices(_req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  const me = customerOf(site);
  if (!me) return json({ data: [] }, 200, cors);
  const links = await linksForCustomer(me);
  if (!links.length) return json({ data: [] }, 200, cors);
  const s = links[0].agency_site_id;                 // a customer's delivery lives on their converting agency's site
  // A studio may keep its services in EITHER place: website Offerings (rich —
  // name + description + price) OR the proposal "Manage services" catalog (name +
  // price, stored as line_items on a reserved sales template). Merge BOTH so the
  // client sees the studio's services wherever they were listed, then ALWAYS add a
  // "Custom" option. Any id that isn't a real offering UUID degrades in POST
  // /client/support to a plain named request — nothing is charged either way.
  const [offR, salesR, dealR, propR, estR] = await Promise.all([
    svc(`presence_offerings?site_id=eq.${s}&deleted_at=is.null&is_visible=is.true&select=id,name,category,description,price_text&order=sort_order.asc,created_at.asc&limit=200`),
    svc(`presence_sales_templates?site_id=eq.${s}&kind=eq.proposal&name=eq.${encodeURIComponent('__services_catalog__')}&deleted_at=is.null&select=line_items&limit=1`),
    // who each service was quoted to: every deal on the studio's site, and the line items of its proposals and estimates
    svc(`presence_deals?site_id=eq.${s}&deleted_at=is.null&select=id,contact_id,converted_client_id&limit=1000`),
    svc(`presence_proposals?site_id=eq.${s}&deleted_at=is.null&select=deal_id,line_items&limit=1000`),
    svc(`presence_estimates?site_id=eq.${s}&deleted_at=is.null&select=deal_id,line_items&limit=1000`),
  ]);
  if (!offR.ok) return json({ error: 'read_failed' }, 502, cors);
  // privacy before a longer list: without the quote history one client's services can't be
  // told from everyone's, so a failed read fails closed (the portal says it couldn't load).
  // A database without estimates yet (404, before 0145) simply has none.
  if (!dealR.ok || !propR.ok || (!estR.ok && estR.status !== 404)) return json({ error: 'read_failed' }, 502, cors);
  const deals = rows(dealR);
  const quoted = quotedTo(deals, [...rows(propR), ...(estR.ok ? rows(estR) : [])]);
  const mine = peopleOf(me, deals);
  const list: Array<{ id: string; name: string; category: string; description: string; price: string }> = [];
  const seen = new Set<string>();
  for (const o of rows(offR)) {
    const name = clean(o.name, 120); if (!name) continue;
    seen.add(name.toLowerCase());
    if (!offeredTo(name, quoted, mine)) continue;   // written for another client
    list.push({ id: o.id, name, category: clean(o.category, 60), description: clean(o.description, 500), price: clean(o.price_text, 40) });
  }
  const salesItems = rows(salesR)[0]?.line_items;
  if (Array.isArray(salesItems)) {
    salesItems.forEach((it: any, i: number) => {
      const name = clean(it?.label, 120);
      if (!name || seen.has(name.toLowerCase())) return;
      seen.add(name.toLowerCase());
      if (!offeredTo(name, quoted, mine)) return;   // written for another client (the id keeps its catalog index)
      const cents = Math.max(0, Math.trunc(Number(it?.unit_cents)) || 0);
      const price = cents > 0 ? formatMoney(cents) : '';
      list.push({ id: `svc:${i}`, name, category: '', description: '', price });
    });
  }
  // Always offer a Custom request so a client can ask for anything not listed.
  list.push({ id: 'custom', name: 'Custom request', category: '', description: 'Something else in mind? Tell your studio exactly what you’d like and they’ll follow up.', price: '' });
  return json({ data: list }, 200, cors);
}

// ═══ SUPPORT (client submits/replies; the studio triages via /support on the agency site) ═══
export async function handleClientSupport(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const me = customerOf(site);
  if (!me) return noCustomer(cors);
  const links = await linksForCustomer(me);
  if (!links.length) return json({ data: [] , message: 'No agency is linked to your account yet.' }, 200, cors);
  const s = links[0].agency_site_id;
  if (req.method === 'GET') {
    const u = new URL(req.url);
    const limit = clampLimit(u.searchParams.get('limit')), offset = clampOffset(u.searchParams.get('offset'));
    const byActivity = offset + limit <= SUPPORT_POOL;   // past the pool, pages stay in updated_at order
    const r = await svc(`presence_support_requests?site_id=eq.${s}&requester=eq.${encodeURIComponent(readerKey(principal))}&deleted_at=is.null&select=id,subject,status,priority,project_id,resolved_at,created_at,updated_at,requester,body&order=updated_at.desc&limit=${byActivity ? SUPPORT_POOL : limit}&offset=${byActivity ? 0 : offset}`);
    if (!r.ok) return json({ error: 'read_failed' }, 502, cors);
    let list = rows(r);
    // Additive `last_activity_at` = max(updated_at, the newest reply's created_at):
    // replies only INSERT into presence_support_messages and never bump the
    // request's updated_at, so sorting on updated_at misses every reply after the
    // first (the studio side fixed the same gap in workspace.ts, slice 2). ONE
    // batched, site-scoped read for the listed request ids; strictly best-effort —
    // on any failure the field is simply omitted and the portal falls back to
    // updated_at (deploy-order tolerant in both directions: old portals ignore
    // the extra field, new portals tolerate its absence).
    if (list.length) {
      try {
        const mr = await svc(`presence_support_messages?site_id=eq.${s}&request_id=in.(${list.map((x) => String(x.id)).join(',')})&deleted_at=is.null&select=request_id,author,body,created_at&order=created_at.desc&limit=300`);
        if (mr.ok && Array.isArray(mr.json)) {
          // Client portal walk (Nov 8): activity is opened · written in · resolved —
          // never updated_at, which a one-time customer link or a triage change
          // moves too (lib/support_activity.ts). And the list's preview is the
          // newest line someone actually wrote.
          const newest = newestPerRequest(mr.json as any[], Object.fromEntries(list.map((x: any) => [String(x.id), String(x.requester || '')])));
          for (const row of list) { const n = newest[String(row.id)]; row.last_activity_at = supportActivityAt(row, n ? n.at : null) || String(row.updated_at || ''); const ll = lastLine(n); if (ll) row.last_message = ll; }
        }
      } catch { /* omit the field — callers fall back to updated_at */ }
    }
    // Builder list item 179, part three: a request nobody has replied to yet reads
    // as its own first words ("You: …"), never as "A conversation with your studio"
    // (the Nov 10 walk). The opening text is the client's own; only one line leaves.
    for (const row of list) { if (!row.last_message) { const ll = lastLine({ at: String(row.created_at || ''), body: String(row.body || ''), mine: true, studioAt: '' }); if (ll) row.last_message = ll; } delete row.body; }
    if (byActivity) {
      const at = (x: any) => String(x.last_activity_at || x.updated_at || '');
      list = list.sort((a: any, b: any) => at(b).localeCompare(at(a)) || String(b.id).localeCompare(String(a.id))).slice(offset, offset + limit);
    }
    for (const row of list) delete row.requester;   // the client's own key — no use on the page
    return json({ data: list }, 200, cors);
  }
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const subject = clean(b.subject, 200);
  if (!subject) return json({ error: 'validation', message: 'A support request needs a subject.' }, 422, cors);
  let projectId: string | null = UUID_RE.test(b.project_id || '') ? b.project_id : null;
  if (projectId && !(await linkForCustomerProject(me, projectId))) projectId = null; // only a linked project
  const priority = isSupportPriority(b.priority) ? b.priority : 'normal';
  // R2 service request: an optional reference to one of THIS studio's visible
  // offerings + a structured brief. The offering is verified to live on THIS
  // agency site (tenant-safe) before its name is used; the brief is folded into
  // the request body as clean, plain, escaped text (there is no jsonb column).
  // It is still just a PENDING support request the studio confirms + quotes by
  // hand — NOTHING is charged and no paid order is created (the moat).
  let serviceName: string | null = null;
  if (UUID_RE.test(b.service || '')) {
    const off = rows(await svc(`presence_offerings?id=eq.${b.service}&site_id=eq.${s}&deleted_at=is.null&is_visible=is.true&select=name&limit=1`))[0];
    serviceName = off ? (clean(off.name, 120) || null) : null;
  }
  const hasBrief = b.brief && typeof b.brief === 'object';
  const body = (serviceName || hasBrief)
    ? composeServiceBrief(serviceName, hasBrief ? b.brief : null, b.body)
    : clean(b.body, 5000);
  // F2: the general composer is CONVERSATIONAL. A plain project-less {subject,
  // body} message APPENDS to this requester's NEWEST open project-less request —
  // one ongoing conversation, never a new ticket per message (the server-side
  // mirror of the inbound-email append-or-create). Service requests (service /
  // brief — the portal Requests tab) and project-scoped posts are genuinely
  // TICKETS and keep minting distinct requests. Best-effort: a failed
  // open-thread read falls through to a new request — the message never 500s.
  // Client portal walk (Nov 8): the Requests tab's "Something else?" form asks for
  // a subject and sends new_request — the client asked for a NEW request, so it
  // never folds into an older conversation (it went into "test 2" with its
  // subject dropped). The Messages composer still continues the conversation.
  if (!serviceName && !hasBrief && !projectId && b.new_request !== true) {
    try {
      // R4: general chat must never continue INSIDE a service ticket — the
      // Requests tab mints requests titled 'Service request: …' (client.html
      // composer + the intake brief), and appending casual conversation there
      // buries a quoted, actionable ticket. HEURISTIC on the subject prefix
      // (a typed request-kind column is the real fix — deferred): take the
      // newest open project-less request whose subject is NOT a service ticket.
      const open = rows(await svc(`presence_support_requests?site_id=eq.${s}&project_id=is.null&requester=eq.${encodeURIComponent(readerKey(principal))}&status=in.(open,in_progress)&deleted_at=is.null&select=id,subject,status&order=created_at.desc&limit=10`))
        .find((t) => !String(t.subject || '').startsWith('Service request: '));
      if (open) {
        const mi = await svc('presence_support_messages', { method: 'POST', headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ site_id: s, request_id: open.id, body: body || subject, author: readerKey(principal), author_kind: principal.kind }) });
        if (mi.ok && rows(mi)[0]) {
          // L1 bump: the studio bell/feed windows are updated_at-keyed and a bare
          // message INSERT never bumps them
          await svc(`presence_support_requests?id=eq.${open.id}&site_id=eq.${s}`, { method: 'PATCH', body: JSON.stringify({ updated_at: nowIso() }) }).catch(() => {});
          // A reply on an existing conversation is an event Eric wants — notify
          // on the SAME thread key as the request itself, so the 15-minute
          // bucket covers the whole conversation (open + rapid follow-ups = one
          // email). No projectId guard: this path is project-less by definition.
          await notifyStudioOfClientAction({
            agencySiteId: s, kind: 'client_request', threadKey: `req:${open.id}`,
            customerClientId: me, projectId: null,
            subject: clean(open.subject, 200), excerpt: body || subject,
            href: `/projects.html?support=${open.id}`,
          }).catch(() => {});
          // the EXISTING request id — the portal opens that thread (one conversation)
          return json({ data: { id: open.id, appended: true, message_id: rows(mi)[0].id } }, 201, cors);
        }
      }
    } catch { /* fall through to a new request */ }
  }
  // F3: stamp the customer's identity AT WRITE TIME (client_id = the caller's own
  // clients.id) so read paths never re-derive it by string-matching requester
  // keys. Pre-0115 degrade: on the precise missing-column signal, retry once in
  // the old insert shape (never on any other failure).
  // sales item 37: a request a client sends starts with the studio's business owner
  const owner = await import('../lib/team_owner.ts').then((m) => m.studioOwnerOfSite(s)).catch(() => null);
  const reqRow = { site_id: s, project_id: projectId, subject, body, status: 'open', priority, requester: readerKey(principal), requester_kind: principal.kind, ...(owner ? { assigned_to: owner } : {}) };
  let ins = await svc('presence_support_requests', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ ...reqRow, client_id: me }) });
  if ((!ins.ok || !rows(ins)[0]) && missingColumnSignal((ins as any).json, (ins as any).text, 'client_id')) {
    ins = await svc('presence_support_requests', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(reqRow) });
  }
  if (!ins.ok || !rows(ins)[0]) return json({ error: 'write_failed' }, 502, cors);
  if (projectId) await clientEvent(s, projectId, 'support_opened', principal, { request_id: rows(ins)[0].id, subject });
  // Tell the studio — DELIBERATELY OUTSIDE the `if (projectId)` guard above.
  // A project-less request is the COMMON path (the general composer), and
  // gating the notify on projectId would have silenced exactly the case Eric
  // most needs to see. Awaited but never fails this request (see notifyStudioOfClientAction).
  await notifyStudioOfClientAction({
    agencySiteId: s, kind: 'client_request', threadKey: `req:${rows(ins)[0].id}`,
    customerClientId: me, projectId, subject, excerpt: body,
    href: projectId ? `/crm.html?project=${projectId}&tab=messages` : `/projects.html?support=${rows(ins)[0].id}`,
  }).catch(() => {});
  // service edge #2: auto-acknowledge the customer — a submitted ticket used to
  // email no one. Best-effort, transactional, on the agency's brand.
  await emailCustomerByClient(s, me, 'We’ve got your request',
    `<p>Thanks — we’ve got your request and it’s in our queue. Nothing more is needed right now; we’ll follow up here, and you can add details or reply any time from your workspace.</p>`).catch(() => {});
  return json({ data: rows(ins)[0] }, 201, cors);
}

async function clientSupportRow(me: string, agencySiteId: string, id: string, principal: Principal) {
  const r = mustRows(await svc(`presence_support_requests?id=eq.${id}&site_id=eq.${agencySiteId}&deleted_at=is.null&select=*&limit=1`), 'their request')[0];
  if (!r || r.requester !== readerKey(principal)) return null; // the customer sees only its OWN requests
  return r;
}

export async function handleClientSupportOne(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const me = customerOf(site);
  if (!me) return json({ error: 'not_found' }, 404, cors);
  const links = await linksForCustomer(me);
  if (!links.length) return json({ error: 'not_found' }, 404, cors);
  const s = links[0].agency_site_id;
  const reqRow = await clientSupportRow(me, s, id, principal);
  if (!reqRow) return json({ error: 'not_found' }, 404, cors);
  if (req.method === 'GET') {
    // author_kind can't tell the studio from the requester (BOTH resolve to
    // principal.kind 'client'; only platform staff are 'staff'/'system'), so read
    // the stored `author` key and derive an additive `from` per message: 'client'
    // = the request's own requester, 'studio' = anyone else. The raw author key
    // (a user id / email) is NOT echoed — only the derived side. Old portal
    // builds simply ignore `from` (additive, deploy-order tolerant both ways).
    const msgs = mustRows(await svc(`presence_support_messages?request_id=eq.${id}&site_id=eq.${s}&deleted_at=is.null&select=id,body,author,author_kind,created_at&order=created_at.asc&limit=200`), 'its replies')
      .map(({ author, ...m }) => ({ ...m, from: author === reqRow.requester ? 'client' : 'studio' }));
    return json({ data: { request: reqRow, messages: msgs } }, 200, cors);
  }
  return json({ error: 'method_not_allowed' }, 405, cors);
}

export async function handleClientSupportMessage(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const me = customerOf(site);
  if (!me) return json({ error: 'not_found' }, 404, cors);
  const links = await linksForCustomer(me);
  if (!links.length) return json({ error: 'not_found' }, 404, cors);
  const s = links[0].agency_site_id;
  const reqRow = await clientSupportRow(me, s, id, principal);
  if (!reqRow) return json({ error: 'not_found' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const body = clean(b.body, 5000);
  if (!body) return json({ error: 'validation', message: 'Write a message first.' }, 400, cors);
  const ins = await svc('presence_support_messages', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: s, request_id: id, body, author: readerKey(principal), author_kind: principal.kind }) });
  if (!ins.ok || !rows(ins)[0]) return json({ error: 'write_failed' }, 502, cors);
  // L1 freshness: a reply through THIS door must age the thread like every other
  // door does (inbound_email's append, service_intake's studio reply). Without it
  // a client's newest word sorts as old as the request itself. Best-effort — the
  // message is already written and must not be lost to a failed bump.
  await svc(`presence_support_requests?id=eq.${id}&site_id=eq.${s}`,
    { method: 'PATCH', body: JSON.stringify({ updated_at: nowIso() }) }).catch(() => {});
  if (reqRow.project_id) await clientEvent(s, reqRow.project_id, 'support_message', principal, { request_id: id });
  // Tell the studio — again OUTSIDE the project guard (most requests carry no
  // project). Same thread key as the request, so a burst of replies inside the
  // 15-minute window sends ONE email. Awaited but never fails this request (see notifyStudioOfClientAction).
  await notifyStudioOfClientAction({
    agencySiteId: s, kind: 'client_request', threadKey: `req:${id}`,
    customerClientId: me, projectId: reqRow.project_id || null,
    subject: clean(reqRow.subject, 200), excerpt: body,
    href: reqRow.project_id ? `/crm.html?project=${reqRow.project_id}&tab=messages` : `/projects.html?support=${id}`,
  }).catch(() => {});
  return json({ data: rows(ins)[0] }, 201, cors);
}

// ═══ WEBSITE STATS (slice 8b) — the customer's own website, in plain numbers ═══
// The portal Home's "Your website" card. Unlike every handler above, this needs
// NO bridge link: the subject is the caller's OWN site (site.id — the website
// the first-party collector beacons to), exactly the scope the rest of /client/*
// resolves from. It reuses the SAME pure helpers + read patterns as the studio's
// GET /analytics/dashboard (dashRange · aggregateVisits · weeklyVisitors ·
// sourceShares · readGsc · readSearchTerms) so portal and studio numbers always
// agree. Digestible subset ONLY — nothing operator-internal (no deals, no
// invoices, no support queues). Tolerant: a failed read yields null for that
// section (the card degrades), never a 500; an unpublished site returns
// published:false and the portal hides the card entirely. Zero schema change.
/** Builder item 489: the address of a website the studio marked "Hosted elsewhere": the one it
 *  recorded (presence_monitor_connections, item 258), else its own domain on file; never the host's
 *  own address. Builder item 790: the rule lives in lib/portal_address.ts now, so the Sites card
 *  shows the same address. Kept here by name for the callers and suites that import it from here. */
export { elsewhereUrlOf };

/** Builder item 946: a website is only called live while it answers (lib/site_answers.ts); null when that can't be read. */
const howItStands = async (siteId: string) => (await import('../lib/site_answers.ts')).howItStands(siteId);
const UNREAD = { error: 'unavailable', message: 'We couldn’t read your website just now. Try again in a moment.' };

export async function handleClientWebsiteStats(_req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  // Builder item 258 (Nov 22 review): a site the studio marked "Hosted elsewhere" (edition
  // monitor, agency/sites.ts siteState) is live on its own host, not "on its way". The portal
  // told four of six clients their site wasn't live yet. Its visits aren't counted here (the
  // counter is on sites published from here), so month stays null and elsewhere:true says why;
  // Google's search numbers come along when they are connected, as for any site.
  const elsewhere = site.edition === 'monitor';
  const published = elsewhere || publishedOnce(site);   // item 261: the one rule; 258: elsewhere counts too
  if (!published) return json({ data: { published: false, ...(await workEnded(site) ? { no_website: true } : {}), month: null, search: null } }, 200, cors);   // builder item 1084: none is on its way to a past client
  if (elsewhere) {
    // item 489: the address the studio recorded for it, never the host's own. Builder item 790: a read that
    // fails is said, never a guess: the record may hold another address than the site's own domain.
    const rec = await svc(`presence_monitor_connections?site_id=eq.${site.id}&select=domain,url&limit=1`).catch(() => null);
    if (!rec || !rec.ok || !Array.isArray(rec.json)) return json({ error: 'unavailable', message: 'We couldn’t read your website just now. Try again in a moment.' }, 502, cors);
    const kept = rec.json[0] || null;
    const url = elsewhereUrlOf(kept ? (kept.domain || kept.url) : '', site.custom_domain);
    if (!url) {
      // builder 696 (review 05 #1): a workspace made only for a customer's portal is a watched one too, with no
      // website anywhere: never hosted here and not a website on the studio's list. It is not live ("Your
      // website is on its way"), never "Your website is live" with a green pill.
      // Builder item 790 (live Dec 14): a website on its own host with no address on file (taken off with Remove
      // the address, or never given) says so plainly, as its Sites card does ("No address yet"): never "live",
      // never at an old address, and never "on its way", which promises a website the studio is building.
      const listQ = await svc(`presence_agency_clients?site_id=eq.${site.id}&status=eq.active&select=portal_only&limit=10`).catch(() => null);
      if (!listQ || !listQ.ok || !Array.isArray(listQ.json)) return json({ error: 'unavailable', message: 'We couldn’t read your website just now. Try again in a moment.' }, 502, cors);   // a failed read is never "no website"
      const aWebsite = !!site.netlify_site_id || !!site.last_published_at || (listQ.json as Array<{ portal_only?: boolean | null }>).some((l) => !!l && l.portal_only !== true);
      // builder item 946: and nothing says one is on its way: a portal for a logo has no website to wait for
      if (!aWebsite) return json({ data: { published: false, no_website: true, month: null, search: null } }, 200, cors);
      return json({ data: { published: false, elsewhere: true, no_address: true, month: null, search: null, site: { url: null, last_published_at: null } } }, 200, cors);
    }
    const [gscE, up] = await Promise.all([(async () => { try { return await readGsc(site.client_id); } catch { return null; } })(), howItStands(site.id)]);
    if (!up) return json(UNREAD, 502, cors);
    let searchE: unknown = null;
    if (!gscE || !gscE.ok) searchE = { unavailable: true };
    else if (gscE.hasData) searchE = { clicks: gscE.clicks, impressions: gscE.impressions, period: gscE.period, top_terms: [] };
    return json({ data: { published: true, elsewhere: true, month: null, search: searchE, site: { url, last_published_at: null }, ...up } }, 200, cors);
  }
  const statNowIso = nowIso();
  const nowMs = Date.parse(statNowIso);
  const { startMs } = dashRange('this_month', nowMs);
  // one visits read serves the this-month numbers AND the 12-week line (the same
  // read handleAnalyticsDashboard uses). Item 207: counted in the database; the row
  // read it replaces stopped at 1,000 rows, so a busier month was understated.
  const safe = async <T>(p: Promise<T>): Promise<T | null> => { try { return await p; } catch { return null; } };
  const [stats, gsc, asks, up] = await Promise.all([
    safe(readVisitStats(site.id, { startMs, weeks: DASH_WEEKS, nowMs })),
    safe(readGsc(site.client_id)),
    safe(readSiteAsks(site.id, startMs)),   // builder item 570: enquiries sent and bookings asked for, this month
    howItStands(site.id),   // builder item 946
  ]);
  if (!up) return json(UNREAD, 502, cors);
  let month: unknown = null;
  if (stats) {
    const agg = stats.agg;
    const sources = sourceShares(agg.topSources, agg.visitors);   // already ≤5, largest first
    month = {
      visitors: agg.visitors, pageviews: agg.pageviews,
      // item 570: actions are the taps and, first, the enquiries and booking requests (null when unread)
      ...actionsOf(agg.events.phone + agg.events.email + agg.events.cta, asks),
      top_source: sources[0] || null,
      weekly: stats.weekly || [],             // 12 buckets, oldest first
      top_pages: agg.topPages,                // ≤5
      sources,
      has_data: agg.hasData,
      truncated: stats.truncated,             // only before migration 0194, past 50,000 rows → "based on recent activity"
    };
  }
  // search: null = genuinely not connected; { unavailable: true } = the signals
  // read failed — the portal drops the Google tile/section silently either way,
  // but the states stay distinguishable (and mirror the studio dashboard's).
  let search: unknown = null;
  if (!gsc || !gsc.ok) search = { unavailable: true };
  else if (gsc.hasData) {
    const terms = await safe(readSearchTerms(site.client_id || '', gsc.period));
    search = {
      clicks: gsc.clicks, impressions: gsc.impressions, period: gsc.period,   // period: same string the studio shows
      top_terms: (terms?.queries || []).map((q: any) => ({ term: String(q.key || ''), clicks: Number(q.clicks) || 0, impressions: Number(q.impressions) || 0 })),   // ≤5
    };
  }
  // item 179: the card leads Home now, so it also carries the site's own facts —
  // the live address (siteOrigin: the custom domain, else the hosted name) and
  // when it last went live. Nothing here is a stat; a failed stats read above
  // still leaves the portal an honest picture-and-link card.
  // builder item 486: `temporary` says the address is the host's own, until the client's domain is connected
  const origin = siteOrigin(site);
  return json({ data: { published: true, month, search, site: { url: origin || null, temporary: !!origin && !site.custom_domain, last_published_at: site.last_published_at || null }, ...up } }, 200, cors);
}

// ═══ WEBSITE PICTURE (item 179) — the portal Home card's picture of the site ═══
// The client's OWN site drawn by the one renderer publish uses (agency/sites.ts
// renderThumb — the same picture the studio's Sites card shows), never a
// third-party screenshot service: published sites refuse to be framed, and a
// screenshot service would be handed the client's address. Same scope story as
// website-stats above: the subject is the caller's own site, no bridge link
// needed. The import is dynamic so the client route group stays light — the
// renderer pulls in the template machinery, which only this route needs here.
export async function handleClientWebsiteThumb(_req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (site.edition === 'monitor') return json({ error: 'hosted_elsewhere', message: 'This site lives on its own host.' }, 404, cors);
  try {
    const { renderThumb, THUMB_MAX_CHARS } = await import('../agency/sites.ts');
    // builder item 576: before the site is live, the picture is the draft the studio SENT for review,
    // never the site as it stands, which can show half-built pages or "[your phone number]" notes
    if (!publishedOnce(site)) {
      const { sharedDraftSnapshot, DRAFT_NAV } = await import('./client_drafts.ts');
      const snapshotId = await sharedDraftSnapshot(site);
      if (!snapshotId) return json({ error: 'not_shared_yet', message: 'Your studio hasn’t sent a draft to look at yet.' }, 404, cors);
      const { renderSnapshotPage } = await import('./preview_env.ts');
      const out = await renderSnapshotPage(site.id, snapshotId, '/', DRAFT_NAV, 'picture');
      if (out.status !== 200) return json({ error: 'render_failed', message: 'We couldn’t draw your draft just now.' }, out.status === 404 ? 404 : 502, cors);
      if (out.html.length > THUMB_MAX_CHARS) return json({ error: 'too_big', message: 'This page is too big to draw small.' }, 422, cors);
      return json({ data: { html: out.html, version: 'draft' } }, 200, { ...cors, 'Cache-Control': 'no-store' });
    }
    const t = await renderThumb(site);
    if (!t) return json({ error: 'nothing_to_draw', message: 'There’s nothing to draw yet.' }, 404, cors);
    if (t.html.length > THUMB_MAX_CHARS) return json({ error: 'too_big', message: 'This page is too big to draw small.' }, 422, cors);
    return json({ data: t }, 200, { ...cors, 'Cache-Control': 'no-store' });   // the photo links expire in ten minutes
  } catch (e) {
    console.error('portal website thumb failed:', (e as Error)?.message);
    return json({ error: 'render_failed', message: 'We couldn’t draw your site just now.' }, 500, cors);
  }
}

// ═══ STUDIO ROSTER (operator side): THIS studio's customers ═══
// FIX 6: the operator's LIST of the customers they serve — the roster the primary
// "Customers" nav needs. Resolved from the ACTIVE service-links on the operator's
// OWN site (agency_site_id = this site), so it is strictly tenant-safe: only
// customers linked to THIS studio are returned, and the global `clients` table is
// read ONLY for ids already proven to belong here via the bridge. Studio-side only
// (a client_reviewer never reaches the workspace). One row per customer, carrying
// enough to render a roster + route straight to that customer's delivery project.
export async function handleStudioCustomers(_req: Request, jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!(await isStudioSide(jwt, site, principal))) return studioDenied(cors);
  const links = mustRows(await svc(`presence_service_links?agency_site_id=eq.${site.id}&status=eq.active&select=project_id,customer_client_id,customer_site_id,created_at&order=created_at.desc&limit=500`), 'your customers');   // couldn't read them is never "no customers"
  if (!links.length) return json({ data: [] }, 200, cors);
  const clientIds = [...new Set(links.map((l) => l.customer_client_id).filter(Boolean).map(String))];
  const projectIds = [...new Set(links.map((l) => l.project_id).filter(Boolean).map(String))];
  const [clientsR, projectsR, supR] = await Promise.all([
    clientIds.length ? svc(`clients?id=in.(${clientIds.join(',')})&select=id,name,email,contact_email,status`) : Promise.resolve({ json: [] }),
    projectIds.length ? svc(`presence_projects?id=in.(${projectIds.join(',')})&site_id=eq.${site.id}&deleted_at=is.null&select=id,name,status`) : Promise.resolve({ json: [] }),
    svc(`presence_support_requests?site_id=eq.${site.id}&status=in.(open,in_progress)&deleted_at=is.null&select=id,project_id,client_id,requester&limit=500`)
      .then((r) => (r.ok ? r : svc(`presence_support_requests?site_id=eq.${site.id}&status=in.(open,in_progress)&deleted_at=is.null&select=id,project_id&limit=500`))),
  ]);
  const clientById: Record<string, any> = {}; for (const c of rows(clientsR)) clientById[String(c.id)] = c;
  const projectById: Record<string, any> = {}; for (const p of rows(projectsR)) projectById[String(p.id)] = p;
  // Sales review item 22 (second half) + item 49: a customer is a business AND a
  // person — the business from their own site (unless that only repeats the
  // person) or their contact's company, the person from that contact, found
  // through the won deal or a stamp (lib/customer_names.ts). Best-effort reads.
  const namesByClient = await loadCustomerNames(String(site.id), links.map((l) => ({ clientId: String(l.customer_client_id || ''), clientName: (clientById[String(l.customer_client_id)] || {}).name, customerSiteId: l.customer_site_id ? String(l.customer_site_id) : null }))).catch(() => ({} as Record<string, any>));
  const supportByProject: Record<string, number> = {};
  // Sales review B2: a project-less request counts against its customer by its
  // stamp (healed from the requester's sign-in when missing). Before this only
  // project requests counted, so a customer with two open July requests read
  // "all clear".
  const supRows = rows(supR);
  const owners = await healSupportOwners(site.id, supRows);
  const supportByClient: Record<string, number> = {};
  for (const sreq of supRows) {
    const pid = sreq.project_id ? String(sreq.project_id) : '';
    if (pid) { supportByProject[pid] = (supportByProject[pid] || 0) + 1; continue; }
    const cid = sreq.client_id ? String(sreq.client_id) : (owners.clientOf[String(sreq.id)] || '');
    if (cid) supportByClient[cid] = (supportByClient[cid] || 0) + 1;
  }
  // group by customer — sum open support across ALL their projects so the roster shows one honest "needs you" count.
  // sales item 452: the project that stands for them is the one under way, not whichever was made last (lib/lead_project.ts).
  // builder 954: a deleted project is nobody's, and a customer with none left stays on the list with no project.
  // When the read failed, the links are all there is to go by.
  const readOk = !projectIds.length || !!(projectsR as any).ok;
  const byCustomer = new Map<string, any>(), projectsOf = new Map<string, any[]>();
  for (const l of links) {
    const cid = l.customer_client_id ? String(l.customer_client_id) : '';
    if (!cid) continue;
    if (!byCustomer.has(cid)) {
      const c = clientById[cid] || {};
      const names: Partial<NamedCustomer> = namesByClient[cid] || customerNames({ clientName: c.name });
      // sales item 616: as their own page has it. One that couldn't be read is said, never "no email"
      const email = clientById[cid] ? clean(customerEmail(c, names.email), 200) : '', unread = !email && c.status !== 'deleted' && (!clientById[cid] || names.email === undefined);
      byCustomer.set(cid, {
        client_id: cid,
        name: clean(names.name, 200) || 'Customer',
        business_name: clean(names.business_name, 200),
        person_name: clean(names.person_name, 200),
        email, ...(unread ? { email_unread: true } : {}),
        project_id: readOk ? null : l.project_id || null,
        project_name: '',
        status: 'active',
        customer_site_id: l.customer_site_id || null,
        open_support: 0,
        project_count: 0,
      });
    }
    const row = byCustomer.get(cid);
    row.open_support += supportByProject[String(l.project_id)] || 0;
    const proj = projectById[String(l.project_id || '')];
    if (readOk ? !proj : !l.project_id) continue;
    row.project_count += 1;
    if (proj) projectsOf.set(cid, [...(projectsOf.get(cid) || []), proj]);
  }
  for (const [cid, theirs] of projectsOf) { const p = leadProject(theirs)!; Object.assign(byCustomer.get(cid), { project_id: p.id, project_name: clean(p.name, 200), status: p.status }); }
  for (const [cid, n] of Object.entries(supportByClient)) { const row = byCustomer.get(cid); if (row) row.open_support += n; }
  // sales item 262: a customer whose work with the studio is ending reads Leaving, then Past client
  // (routes/customer_ending.ts; before 0395, nobody is ending)
  const { endingStatuses } = await import('./customer_ending.ts');
  // builder item 909: the studio's own day (London's said Ended from 4 pm on their last day)
  const { studioToday } = await import('../lib/client_leaving.ts');
  const endings = await studioToday(new Date().toISOString(), site.id).then((today) => endingStatuses(site.id, [...byCustomer.keys()], today)).catch(() => ({} as Record<string, { key: string; words: string; last_day: string }>));
  for (const [cid, e] of Object.entries(endings)) { const row = byCustomer.get(cid); if (row) row.ending = e; }
  // sales item 299: each website's own word, by Home's one rule (lib/site_live.ts): a client hosted elsewhere
  // read "Complete" here, their project's status, and "Hosted elsewhere" on Home. Best-effort: no word, no line.
  const siteIds = [...new Set([...byCustomer.values()].map((r) => String(r.customer_site_id || '')).filter((x) => UUID_RE.test(x)))];
  if (siteIds.length) {
    const ids = siteIds.join(',');
    let sr = await svc(`presence_sites?id=in.(${ids})&select=id,edition,status,last_published_at,custom_domain,offline_at,uptime_fail_streak`).catch(() => null);
    if (!sr || !sr.ok) sr = await svc(`presence_sites?id=in.(${ids})&select=id,edition,status,last_published_at,custom_domain`).catch(() => null);
    const siteById = new Map(rows(sr || { json: [] }).map((s: any) => [String(s.id), s]));
    // a workspace only for their portal (builder item 615, 0394) has no website to word. Review 05 #2 (PR 718 review):
    // portal_only is on the studio's list (presence_agency_clients, 0394), not on the links, which refused the column
    // every time, so the set was always empty and such a customer read "Hosted elsewhere". A read that fails is
    // unknown: a workspace that could be one (watched, no domain of its own) then gets no word, never a wrong one.
    const po = await svc(`presence_agency_clients?site_id=in.(${ids})&status=eq.active&portal_only=is.true&select=site_id&limit=1000`).catch(() => null);
    const poRead = !!po && !!po.ok && Array.isArray(po.json);
    const portalOnly = new Set(poRead ? rows(po).map((l: any) => String(l.site_id || '')) : []);
    // sales item 324: a website in the Trash can't be opened, so Customer details and Their website answered "You don't
    // have access to that client". Such a customer is listed with no website to open, and says where it is
    const am = await studioMember(principal).catch(() => null);
    const tq = am ? await svc(`presence_agency_clients?site_id=in.(${ids})&agency_id=eq.${am.agency_id}&status=eq.trashed&select=site_id&limit=1000`).catch(() => null) : null;
    const trashed = new Set(tq && tq.ok ? rows(tq).map((l: any) => String(l.site_id || '')) : []);
    // builder item 629: the studio's own site is no customer
    const own = am ? await import('../agency/auth.ts').then((m) => m.studioOwnSiteIds(am.agency_id)) : new Set<string>();
    for (const [cid, row] of [...byCustomer]) if (row.customer_site_id && own.has(String(row.customer_site_id))) byCustomer.delete(cid);
    for (const row of byCustomer.values()) {
      if (trashed.has(String(row.customer_site_id || ''))) { row.trashed_site_id = row.customer_site_id; row.customer_site_id = null; row.site_words = 'In the Trash'; continue; }   // Home leaves such a customer off its list, by this id
      const s: any = siteById.get(String(row.customer_site_id || ''));
      const couldBe = !!s && s.edition === 'monitor' && !String(s.custom_domain || '').trim();
      if (!s || (couldBe && (!poRead || portalOnly.has(String(s.id))))) continue;
      row.site_words = siteState(s, { id: String(s.id), offline_at: s.offline_at ?? null, uptime_fail_streak: s.uptime_fail_streak ?? null }).words;
    }
  }
  return json({ data: [...byCustomer.values()] }, 200, cors);
}
