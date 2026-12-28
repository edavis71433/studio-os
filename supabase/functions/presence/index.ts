// ── Presence edge function — the app's whole API ─────────────────────────────
// Reuses _shared for CORS, the json helper, and auth/principal resolution.
// This function does NOT duplicate any middleware already in _shared.
//
// Boundary order, every request (route_ below):
//   1. CORS / OPTIONS
//   2. /system/* — the scheduler, gated by its own secret, before any sign-in
//   3. resolvePrincipal (shared); /agency/* resolves its member and leaves here
//   4. routes that carry their own authority: /commerce, public pages and posts
//      (a signed token, or the site a visitor's form, booking, review or visit
//      names), signed webhooks, and the operators' marketplace and enterprise
//   5. signed in as staff or a client, else 401; staff admin, the agency
//      portfolio and help need no site and answer next
//   6. the caller's site: their own via RLS, a studio's scope re-checked (never
//      falling back to another site), or an invited member's seat
//   7. entitlement (full / readonly / denied), the reviewer and Designer boundaries,
//      the member write gate (lib/site_roles.ts), then the Monitor and edition feature gates
//   8. exact method + path routes, else 404
//
// Every route group loads on first use (lib/lazy.ts; builder item 761): a wake reads this file and the small
// helpers every call uses, so /status, the 5-minute alarm check and a visitor's call never wait for the studio's
// routes. The gates of steps 6 and 7 load together, for the first call that passes them (lib/gates.ts).
// Add a route file with lazyRoutes, never a plain import up here: tests/presence/cold_start_size_505_test.mjs.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { noteCall } from './lib/usage_meters.ts';   // builder item 551
import { corsFor, visitorCors } from '../_shared/cors.ts';
import { VISITOR_ROUTE } from './lib/visitor_route.ts';
import { json } from '../_shared/http.ts';
import { withoutHalves } from '../_shared/half_emoji.ts';
import { BUILD } from './lib/build_stamp.ts';   // builder item 564: the version a crash happened on
import { noteDraftBefore, withDraftVersion } from './lib/optimistic_lock.ts';
import { noStoreIfSignedIn } from './lib/no_store.ts';
import { resolvePrincipal } from '../_shared/auth.ts';
import type { SiteRow } from './lib/site.ts';
import { lazyRoutes } from './lib/lazy.ts';
import { siteDb, isReadFailed } from './lib/db.ts';
const { handleGetSite, handleTemplatesList, handlePutTemplate } = lazyRoutes(() => import('./routes/site.ts'));
const { handleSearchHealth, handleRedirectsList, handleRedirectCreate, handleRedirectSuggest, handleRedirectDelete } = lazyRoutes(() => import('./routes/search.ts'));
const { handleGetIdentity, handlePutIdentity } = lazyRoutes(() => import('./routes/identity.ts'));
const { handlePreview, handlePreviewSection } = lazyRoutes(() => import('./routes/preview.ts'));
const { handlePreviewStatus, handlePreviewPublish, handlePreviewPromote, handlePreviewSettings, handlePublicPreview, handlePublicPreviewOpen, handleSignedPreview, handlePreviewShareLink } = lazyRoutes(() => import('./routes/preview_env.ts'));
const { handleDealTasksList, handleDealTaskCreate, handleDealTaskUpdate, handleSalesDeleted, handleSalesRestoreDeal, handlePeopleCheck } = lazyRoutes(() => import('./routes/sales.ts'));
const { handleSalesSummary, handleSalesMyTasks, handleSalesReports, handleSalesViews, handleSalesStages, handleSalesReceivables, handleSalesContacts, handleSalesContact, handleSalesContactRestore, handleSalesContactFields, handleSalesDeals, handleSalesDeal, handleSalesDealStage, handleSalesDealActivity, handleSalesProposalCreate, handleSalesProposalSend, handleSalesDealSend, handleSalesProposalRevise, handleSalesProposalDecide, handleSalesProposalDelete, handleSalesContractCreate, handleSalesContractSend, handleSalesContractSign, handleSalesContractDelete, handleSalesContractWithdraw, handleSalesProposalEdit, handleSalesConvert, handleSalesResendInvite, handleSalesAddCustomer, handleSalesInvoice, handleSalesSchedule, handleSalesInvoiceSend, handleSalesInvoiceVoid, handleSalesRetainer, handleSalesRetainerCancel, handleSalesContractTerm, handleSalesTemplates, handleSalesTemplateDelete, handleSalesServices, handleSalesPublicView, handleSalesDocument, handleSalesDocumentLink } = lazyRoutes(() => import('./routes/sales.ts'));
const { handleProjects, handleProject, handleProjectReport, handleProjectsProgress, handleProjectStatus, handleTasksCreate, handleTask, handleProjectChecklist, handleMilestonesCreate, handleMilestone, handleProjectTemplates } = lazyRoutes(() => import('./routes/projects.ts'));
const { handleDeliverableUploadUrl, handleDeliverablesCreate, handleDeliverable, handleDeliverableDownload, handleApprovalsCreate, handleApprovalDecide } = lazyRoutes(() => import('./routes/project_delivery.ts'));
const { handleMessages, handleNotifications, handleNotificationsRead, handleProjectClientMessages, handleThreadRead } = lazyRoutes(() => import('./routes/project_comms.ts'));
const { handleProjectSurveys, handleSurvey, handleSurveyRespond, handleSupport, handleSupportOne, handleSupportMessage } = lazyRoutes(() => import('./routes/service_intake.ts'));
const { handleClientProjects, handleClientProject, handleClientReport, handleClientMessages, handleClientDeliverableDownload, handleClientApprovalDecide, handleClientSurvey, handleClientSurveyRespond, handleClientNotifications, handleClientNotificationsRead, handleClientSupport, handleClientSupportOne, handleClientSupportMessage, handleClientBilling, handleClientDocuments, handleClientBook, handleClientTaskDone, handleClientUploadUrl, handleClientUploadCreate, handleClientServices, handleClientWebsiteStats, handleClientWebsiteThumb, handleStudioCustomers } = lazyRoutes(() => import('./routes/client_delivery.ts'));
const { handleSavedReplies, handleFaqAdmin, handleClientFaq } = lazyRoutes(() => import('./routes/service_edges.ts'));
const { handlePublish, handleRestore, handlePublishHistory, handleVersionStar, handleVersionLabel, handleCompareVersions, handleTimewarp, handleCheckpointList, handleCheckpointSave, handleCheckpointRestore, handleCheckpointDelete, handleTakeOffline, handleBackOnline, handleSitePassword, handleComingSoon, handleComingSoonRead } = lazyRoutes(() => import('./routes/publish.ts'));
const { handleLaunchList, handleLaunchCreate, handleLaunchGet, handleLaunchRecapture, handleLaunchDecide, handleLaunchSchedule, handleLaunchPromote, handleLaunchRollback, handleLaunchCancel } = lazyRoutes(() => import('./routes/launches.ts'));
const { handleMediaUpload, handleMediaUpdate, handleMediaDelete } = lazyRoutes(() => import('./routes/media.ts'));
// Round eight (Dec 13): Files and photos load on first use, not at every wake (report 08 measured 88 kB)
const { handleAssetsList, handleAssetsCollections, handleAssetsHealth, handleAssetsBulk, handleAssetsMatch, handleAssetsFolderMove, handleAssetUpdate, handleAssetStatus, handleAssetDelete, handleAssetDetail, handleAssetDownload, handleAssetReplace, handleAssetRollback, handleAssetDuplicate, handleAssetSuggest, handleAssetSocial, handleAssetCards, handleAssetRemoveBackground, handleAssetCutout, handleCutoutJob, handleAssetsTrash, handleAssetPutBack, handleAssetDeleteForGood } = lazyRoutes(() => import('./routes/assets.ts'));
const { handlePhotoWordsList, handlePhotoWordsDraft, handlePhotoWordsSave } = lazyRoutes(() => import('./routes/photo_words.ts'));   // builder item 776
const { handleVisualKinds, handleVisualGenerate, handleVisualList, handleVisualGet, handleVisualVary, handleVisualEdit, handleVisualDecide } = lazyRoutes(() => import('./routes/visual.ts'));
const { handleAdmin, handleDomain, handleDomainLookup, handleDomainForward, handleClientDomain } = lazyRoutes(() => import('./routes/admin.ts'));
const { handleCollection, handleLocation, handleSettings, handleBlockSuggestions, handlePageDuplicate, handlePageRefs } = lazyRoutes(() => import('./routes/content.ts'));
const { handlePostPublish, handlePostUnpublish, handlePostEmailDraft } = lazyRoutes(() => import('./routes/blog.ts'));
const { handleDeletedPages, handleDeletedPageRestore, handleDeletedPosts, handleItemRestore } = lazyRoutes(() => import('./routes/deleted_pages.ts'));
const { handlePageLockCreate, handlePageLockList } = lazyRoutes(() => import('./routes/page_locks.ts'));
const { handleHealth, handleChanges, handleContentTree, handleRestoreToDraft, handleMediaList } = lazyRoutes(() => import('./routes/room.ts'));
const { handlePublishLockGet, handlePublishLockPut } = lazyRoutes(() => import('./routes/publish_lock.ts'));
const { handleWebsiteTimeline } = lazyRoutes(() => import('./routes/timeline.ts'));
const { handleChangeLog, handleWentLive } = lazyRoutes(() => import('./routes/change_log.ts'));   // builder list item 215: Changes
const { handleWebsiteHealth, handleWebsiteHealthPdf } = lazyRoutes(() => import('./routes/health_page.ts'));
const { handleBusinessInsights } = lazyRoutes(() => import('./routes/insights_page.ts'));
const { handleMomentsList, handleMomentDismiss } = lazyRoutes(() => import('./routes/moments.ts'));
const { handlePortalContext, handlePortalPreviewContext, handlePortalFeed, handleMembersList, handleMemberAdd, handleMemberRevoke, handleMemberRole, handleSharesList, handleShareSet } = lazyRoutes(() => import('./routes/workspace.ts'));
const { handleDevFiles, handleDevCustomizationGet, handleDevCustomizationPut, handleBrandKitGet, handleBrandKitPut, handleBrandKitApply } = lazyRoutes(() => import('./routes/dev.ts'));
const { handleStockSearch, handleStockImport } = lazyRoutes(() => import('./routes/stock.ts'));
const { handleContentLibraryList, handleContentLibrarySave, handleContentLibraryUpdate, handleContentLibraryDelete } = lazyRoutes(() => import('./routes/content_library.ts'));
const { handleReadyPages, handlePageFromSaved } = lazyRoutes(() => import('./routes/saved_pages.ts'));   // builder list item 216: Add a page
const { handleCrmRecord, handleCrmMessages, handleCrmActivity, handleCrmSearch, handleCrmProfile, handleCrmTimeline, handleCrmNotesList, handleCrmNoteAdd, handleCrmNoteDelete, handleCrmNotePin } = lazyRoutes(() => import('./routes/crm.ts'));
const { handleEmailSending } = lazyRoutes(() => import('./routes/email_sending.ts'));
const { handleSalesExport } = lazyRoutes(() => import('./routes/sales_export.ts'));   // sales review item 69: Download my data
const { handleEstimateCreate, handleEstimateSend, handleEstimateDecide, handleEstimateDelete, handleEstimateToProposal, handleEstimateToInvoice, handleEstimateEdit, handleEstimateRevise } = lazyRoutes(() => import('./routes/estimates.ts'));   // sales review item 47
const { handleRecurringStart, handleRecurringChange, handleRecurringAction } = lazyRoutes(() => import('./routes/recurring_invoices.ts'));   // sales review item 47
const { handleInvoicePayment, handleInvoicePaymentUndo } = lazyRoutes(() => import('./routes/invoice_payments.ts'));   // sales review item 77
const { handleEmailLogAddress } = lazyRoutes(() => import('./routes/email_log.ts'));   // sales review item 69: the log-this-email address   // sales review item 69: the sending-domain line
const { handleBroadcastsList, handleBroadcastCreate, handleBroadcastListCreate, handleBroadcastListDelete, handleBroadcastSegments, handleBroadcastGet, handleBroadcastUpdate, handleBroadcastDelete, handleBroadcastSend, handleBroadcastCancel, handleBroadcastDraftAssist, handleBroadcastTest } = lazyRoutes(() => import('./routes/broadcasts.ts'));
const { handleWelcomeGet, handleWelcomePut, handleWelcomeTest } = lazyRoutes(() => import('./routes/list_welcome.ts'));   // builder list item 221
const { handleScheduleCreate, handleScheduleList, handleScheduleCancel, handleFormSubmit, handleFormInbox, handleFormStatus, handleFormReply, handleApproveSend, handleApproveGet, handleApprovePost, handleSendTicket, handleSpamLinkGet, handleSpamLinkPost, handleFormFile, handleFormAnswers, handleFormDelete, handleJoinGet, handleJoinPost } = lazyRoutes(() => import('./routes/commercial.ts'));
const { handleBookingTypes, handleBookingSlots, handleBookingDays, handleBookingCreate, handleManageGet, handleManagePost, handleManageSlots, handleManageIcs, handleBookingSettingsGet, handleBookingSettingsPut, handleBookingTypesList, handleBookingTypeCreate, handleBookingTypeUpdate, handleBookingTypeDelete, handleOfferingBooking, handleBookingAppointments, handleBookingConfirm, handleBookingCancel, handleBookingMark , handleOwnerBookingCreate, handleOwnerBookingMove } = lazyRoutes(() => import('./routes/booking.ts'));
const { handleStripeGet, handleStripeConnect, handleStripeRefresh, handleStripeDisconnect } = lazyRoutes(() => import('./routes/booking_stripe.ts'));   // builder item 312: a business's own Stripe, for deposits
const { handleReviewPage, handleReviewSubmit, handleReviewsList, handleReviewApprove, handleReviewHide, handleReviewReply, handleReviewRequest, handleReviewGoogleLink } = lazyRoutes(() => import('./routes/reviews.ts'));
const { handleGoogleReviewsList, handleGoogleReviewShow, handleGoogleReviewReply, handleGoogleReviewsPublic } = lazyRoutes(() => import('./routes/google_reviews.ts'));   // builder items 545 and 378
const { handleCommentsList, handleCommentCreate, handleCommentResolve, handleCommentDelete, handleTokenSections, handleTokenComment } = lazyRoutes(() => import('./routes/comments.ts'));
import { designerAllowed, developerAllowed, websiteOnly } from './lib/site_roles.ts';
const { handleConciergeAsk } = lazyRoutes(() => import('./routes/concierge.ts'));
const { handleHelpAsk } = lazyRoutes(() => import('./routes/help.ts'));
const { handleWriterGenerate, handleWriterRewrite, handleWriterList, handleWriterGet, handleWriterAccept, handleWriterDiscard } = lazyRoutes(() => import('./routes/writer.ts'));
const { handleEditorImprove } = lazyRoutes(() => import('./routes/editor.ts'));
const { handleReviewRun, handleReviewList, handleReviewGet, handleReviewDismiss } = lazyRoutes(() => import('./routes/review.ts'));
const { handleBrandProfileGet, handleBrandProfilePut, handleBrandReviewRun, handleBrandReportList, handleBrandReportGet, handleBrandReportDismiss } = lazyRoutes(() => import('./routes/brand.ts'));
const { handleCoachRun, handleCoachList, handleCoachDecide, handleCoachHealth, handleCoachJourney } = lazyRoutes(() => import('./routes/coach.ts'));
const { handleAnalyticsPortfolio, handleAnalyticsDashboard } = lazyRoutes(() => import('./routes/analytics.ts'));
const { handleCollect } = lazyRoutes(() => import('./routes/collect.ts'));
import { editorTab } from './lib/provenance.ts';   // review Dec 13 (01 #7): the editor tab's name
import { runAfterResponse } from './lib/after_response.ts';
const { handleKnowledgeImport, handleKnowledgeList, handleKnowledgeDelete } = lazyRoutes(() => import('./routes/knowledge.ts'));
const { handleMonitorGet, handleMonitorConnect, handleMonitorVerify, handleMonitorDisconnect } = lazyRoutes(() => import('./routes/monitor.ts'));
const { handleFoundationsGet, handleFoundationsPrepare, handleFoundationsPlans, handleFoundationsDecide, handleFoundationsPlanDone } = lazyRoutes(() => import('./routes/foundations.ts'));
const { handleExport, handleLaunch } = lazyRoutes(() => import('./routes/services.ts'));
const { handleOldPagesList, handleOldPagesRead, handleOldPagesCheck, handleMissedAddresses, handleMove, handleMoveMark } = lazyRoutes(() => import('./routes/old_addresses.ts'));   // builder items 522 and 524
const { handleImportPlan, handleImportBring } = lazyRoutes(() => import('./routes/site_import.ts'));   // builder item 535
const { handleHostReads } = lazyRoutes(() => import('./routes/host_reads.ts'));   // builder item 374: who reads the site, from the host's own counts
import { resolveAgencyMember, studioWant, studioMember } from './agency/auth.ts';   // builder 784a
import { forgetKeptNeeds } from './agency/kept_needs.ts';
const { handleAgency } = lazyRoutes(() => import('./agency/routes.ts'));
const { handleCommerce } = lazyRoutes(() => import('./routes/commerce.ts'));
const { handleScopedCommerce } = lazyRoutes(() => import('./routes/commerce_scoped.ts'));
const { handleSystem, handleStatus } = lazyRoutes(() => import('./routes/system.ts'));
const { handleVisibility, handleVisibilityCheck } = lazyRoutes(() => import('./routes/visibility.ts'));
const { handleFollowGet, handleFollowPut, handleLlmsDraft, handlePhrasesGet, handlePhrasesPut } = lazyRoutes(() => import('./routes/search_tab.ts'));
const { handleUsableGet, handleUsablePut } = lazyRoutes(() => import('./routes/usable.ts'));
const { handleAiGet, handleAiQuestionsPut } = lazyRoutes(() => import('./routes/ai_answers.ts'));
const { handleMapsGet, handleMapsPut, handleMapsPlace, handleMapsFind, handleMapsNames, handleMapsScan } = lazyRoutes(() => import('./routes/rank_grid.ts'));
const { handleConnectionsList, handleConnectionProfile, handleConnectionConnect, handleConnectionCallback, handleConnectionRefresh, handleConnectionDisconnect, handleConnectionProperties, handleConnectionPropertySelect, handleWritePrepare, handleWriteList, handleWriteDecide, handleWriteExecute, handleWriteRollback, handleConnectionAsk, handleConnectionAskStatus } = lazyRoutes(() => import('./routes/connections.ts'));
const { handleMarketplaceList, handleMarketplacePrepare, handleMarketplaceDecide, handleMarketplaceExecute, handleMarketplaceRollback, handleMarketplaceFeatures } = lazyRoutes(() => import('./routes/marketplace.ts'));

// path after the function name: /functions/v1/presence/site -> "/site"
function routeOf(url: string): string {
  const path = new URL(url).pathname.replace(/\/+$/, '');
  const i = path.lastIndexOf('/presence');
  const rest = i >= 0 ? path.slice(i + '/presence'.length) : path;
  return rest || '/';
}

serve(async (req) => {
  noteCall();   // builder item 551: the app's calls this month, for Health (counted on the real server only)
  // item 131: a client's site calls its routes from its own address (see visitorCors)
  const cors = VISITOR_ROUTE.test(routeOf(req.url)) ? visitorCors() : corsFor(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  // the Nov 30 speed test: Home's Needs you is kept a minute in this worker; any write it answers
  // forgets it, once the write is done (agency/routes.ts forgetKeptNeeds)
  const writes = req.method !== 'GET' && req.method !== 'HEAD';
  try {
    // a write that moves the draft names the version it left; a signed-in answer is kept by no one in between (item 405)
    return noStoreIfSignedIn(req, await withDraftVersion(req, await route_(req, cors)));
  } catch (e) {
    return await crashAnswer(req, e, cors);
  } finally {
    if (writes) forgetKeptNeeds();
  }
});

// OBSERVABILITY: a request-path exception must land somewhere a human looks,
// not just an ephemeral edge log. Best-effort ledger write; always returns a
// clean 500 (never leaks a stack to the caller). Builder item 406: a part of
// Home's one read (routes/portal_open.ts) that throws lands here too, as its own call would.
async function crashAnswer(req: Request, e: unknown, cors: Record<string, string>): Promise<Response> {
  // Round eight (Dec 13): a read the step needed failed (lib/db.ts mustRows), and the step
  // stopped rather than act on rows it never got. The database's moment, not a crash here.
  // 502, not 503: the pages read a 503 as "not switched on yet" (Bookings, Reviews, stock photos).
  if (isReadFailed(e)) {
    console.error(`[presence] stopped on a failed read: ${routeOf(req.url)}: ${(e as Error).message}`);
    return json({ error: 'read_failed', message: e.say || 'We couldn’t load everything we needed just now, so we stopped there. Please try again in a moment.' }, 502, { ...cors, 'Retry-After': '5' });
  }
  const msg = String((e as Error)?.stack || (e as Error)?.message || e).slice(0, 800);
  try {
    const SB = Deno.env.get('SUPABASE_URL') || '';
    const KEY = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (SB && KEY) {
      await fetch(`${SB}/rest/v1/ops_errors`, withoutHalves({
        method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ kind: `presence:${req.method} ${routeOf(req.url)}`, detail: msg, version: BUILD }),   // builder item 564: which version had it (0343)
      }));
    }
  } catch { /* the ledger write is itself best-effort */ }
  console.error(`[presence] unhandled: ${msg}`);
  return json({ error: 'server_error', message: 'Something went wrong on our side — please try again in a moment.' }, 500, cors);
}

/** Builder item 794: the routes that answer a customer's request for their data, or to be erased (routes/erase_person.ts). */
const PEOPLE_ASK = /^\/(?:people\/(?:find|data|erase|erasures(?:\/[0-9a-f-]{36}\/again)?)|sales\/contacts\/[0-9a-f-]{36}\/erase)$/;

async function route_(req: Request, cors: Record<string, string>): Promise<Response> {
  const route = routeOf(req.url);
  const method = req.method.toUpperCase();

  // ── L2: /system/* — unattended operations (cron). Secret-gated, no session,
  //    so it is handled BEFORE principal resolution and self-gates on
  //    SCHEDULER_SECRET. This is how the platform keeps observing, retries
  //    failures, and reports its own health while no operator is present.
  if (route === '/system' || route.startsWith('/system/')) {
    return handleSystem(req, route, method, cors);
  }

  // ── Builder item 417: the public status read. The outside check (uptime.yml) asks it
  //    every 15 minutes: true or false per part, nothing else, no secret, no session.
  if (route === '/status' && method === 'GET') return handleStatus(req, cors, new URL(req.url).searchParams.get('alarm') === '1');   // builder item 548: ?alarm=1 answers 503 when any part is red
  // ── Builder item 510: a page's script error, from page-errors.js. No session, since the sign-in
  //    pages report too; scrubbed of anything personal and limited in routes/page_errors.ts.
  if (route === '/page-error' && method === 'POST') return (await import('./routes/page_errors.ts')).handlePageError(req, cors);

  // 2. authentication (shared resolver; never throws)
  const principal = await resolvePrincipal(req, null);

  // 2b. Builder 784a: which studio this request works in, chosen once here. The x-dds-studio header names one
  //     of the caller's studios (each tab keeps its own), 'none' (the client portal), or nothing (the default:
  //     their own studio, then the last one used, then the oldest). A studio they aren't an active member of,
  //     or anything else, is refused: a wrong id never falls back to another studio. Every caller then asks
  //     for the studio through agency/auth.ts studioMember(principal).
  {
    const want = studioWant(req.headers.get('x-dds-studio'));
    const jwt = req.headers.get('x-dds-user-jwt') || '';
    // review of PR 711 (M3): only a sign-in that is good gets here (an expired one is 'public', and meets the 401
    // below); a read that failed throws ReadFailed, answered 502 read_failed, so the tab keeps its studio
    if (want && jwt && (principal.kind === 'client' || principal.kind === 'staff')) {
      if (want === 'bad') return json({ error: 'studio_denied', message: 'That studio couldn’t be opened.' }, 403, cors);
      if (want !== 'none') {
        const chosen = await resolveAgencyMember(jwt, want, { stopOnFail: true });
        if (!chosen) return json({ error: 'studio_denied', message: 'You’re not on that studio’s team any more, so it can’t be opened. Your own opens instead.' }, 403, cors);
        principal.studio = { agency_id: chosen.agency_id, member_id: chosen.member_id, role: chosen.role, home_site_id: chosen.home_site_id };
      }
      principal.studioWant = want;
    }
  }

  // ── M13: /agency routes — a third, explicitly-scoped principal. Members
  //    own no site; membership + role are resolved fail-closed and every
  //    operation inside is fenced to the agency's own linked sites. Staff
  //    and clients continue through the existing boundary untouched.
  if (route === '/agency' || route.startsWith('/agency/')) {
    const agencyJwt = req.headers.get('x-dds-user-jwt') || '';
    // builder 784a: the studio this tab works in. A read that failed says so (502): Home told a studio's owner "This isn't an agency account"
    const member = await studioMember({ jwt: agencyJwt, studioWant: principal.studioWant }, { stopOnFail: true });
    if (!member) {
      // Distinguish "not signed in" (401 → the door) from "signed in, but this
      // account has no agency" (403 → honest copy) — a valid session must never
      // be told to sign in again.
      const authed = agencyJwt && (principal.kind === 'client' || principal.kind === 'staff');
      if (authed) return json({ error: 'forbidden', message: 'This account isn’t part of an agency.' }, 403, cors);
      return json({ error: 'unauthorized', message: 'Please sign in with an agency account.' }, 401, cors);
    }
    return handleAgency(req, route, method, member, principal, cors);
  }

  // ── L1: /commerce routes — plans, billing and the account. Public-safe by
  //    design: handled BEFORE the client/staff 401 so the price list, the Stripe
  //    echoes and the closed sign-up reply (builder item 199) need no sign-in;
  //    the authed routes inside (subscription, billing portal, first-run)
  //    enforce their own sign-in.
  //    Those answer for the CALLER, so a signed-in route asked in a client's
  //    context (?client=) doesn't stop here: it goes through the same gate as any
  //    other scoped request, then to handleScopedCommerce. A denied scope is
  //    refused at that gate and never falls back to the caller's own site.
  if (route === '/commerce' || route.startsWith('/commerce/')) {
    if (!req.headers.get('x-dds-scope-site') || (await import('./routes/commerce.ts')).isPublicCommerceRoute(route, method)) {
      return handleCommerce(req, route, method, principal, cors);
    }
  }

  // ── Phase F: PUBLIC commercial routes — a website visitor's form submission
  //    (FD-2) and a client's one-tap approval via a signed token (FD-3). No
  //    session; both are authorized by the target itself (site id / signed token).
  {
    const m = route.match(/^\/forms\/([0-9a-f-]{36})\/submit$/);
    // item 89: once the visitor has their answer, the enquiry notes where their visit began
    if (m && method === 'POST') { const sentAt = Date.now(), res = await handleFormSubmit(req, m[1], cors); const visit = await import('./routes/visit_source.ts').catch(() => null); if (visit) runAfterResponse(visit.noteVisitSource(req, m[1], sentAt).catch(() => false)); return res; }
    // item 140: the time ticket a site's page sends with a form or a booking
    const t = route.match(/^\/(?:forms|book)\/([0-9a-f-]{36})\/ticket$/);
    if (t && method === 'GET') return handleSendTicket(req, t[1], cors);
    // item 140: the "This was spam" link in the owner's alert email (spam.html asks, then marks)
    if (route === '/forms/spam' && method === 'GET') return handleSpamLinkGet(req, cors);
    if (route === '/forms/spam' && method === 'POST') return handleSpamLinkPost(req, cors);
    // item 203: the "Yes, add me" link of Join our list (join.html shows who, then adds them)
    if (route === '/join' && method === 'GET') return handleJoinGet(req, cors);
    if (route === '/join' && method === 'POST') return handleJoinPost(req, cors);
  }
  // ── Builder item 392: two doors that lived on the old server (clever-api) ──
  //    The three sign-in pages ask whether the signed-in person is on the platform's own
  //    team (the old whoami), answered for anyone: it only reflects the caller's own seat.
  //    The project survey a studio sends after launch is public, like a site's form.
  if (route === '/team/whoami' && method === 'GET') {
    const team = principal.kind === 'staff';
    return json(team ? { role: principal.role, isTeam: true, email: principal.email } : { role: null, isTeam: false }, 200, { ...cors, 'Cache-Control': 'no-store' });
  }
  if (route === '/survey' && method === 'POST') return (await import('./routes/project_survey.ts')).handleSurveyResponse(req, cors);
  if (route === '/survey/studio' && method === 'GET') return (await import('./routes/project_survey.ts')).handleSurveyStudio(req, cors);   // builder item 710
  // ── Phase BK: PUBLIC native booking — a website visitor lists services, reads
  //    open slots, and books an appointment. No session; authorized by the site id
  //    itself (like the form submit + analytics collector). Honeypot + rate-limit +
  //    validation live in routes/booking.ts, mirroring the form submit's safety.
  {
    let m = route.match(/^\/book\/([0-9a-f-]{36})\/types$/);
    if (m && method === 'GET') return handleBookingTypes(req, m[1], cors);
    m = route.match(/^\/book\/([0-9a-f-]{36})\/slots$/);
    if (m && method === 'GET') return handleBookingSlots(req, m[1], cors);
    m = route.match(/^\/book\/([0-9a-f-]{36})\/days$/);   // builder item 291: the month's open days
    if (m && method === 'GET') return handleBookingDays(req, m[1], cors);
    m = route.match(/^\/book\/([0-9a-f-]{36})$/);
    if (m && method === 'POST') return handleBookingCreate(req, m[1], cors);
    // builder list item 149: the customer's own change-or-cancel link (booking.html reads, then acts)
    if (route === '/book/manage' && method === 'GET') return handleManageGet(req, cors);
    if (route === '/book/manage' && method === 'POST') return handleManagePost(req, cors);
    if (route === '/book/manage/slots' && method === 'GET') return handleManageSlots(req, cors);
    if (route === '/book/manage/calendar.ics' && (method === 'GET' || method === 'HEAD')) {
      const res = await handleManageIcs(req);
      return method === 'HEAD' ? new Response(null, { status: res.status, headers: res.headers }) : res;
    }
  }
  // ── Phase RV: PUBLIC native reviews — a website visitor opens a branded review
  //    page (GET) and leaves a review (POST). No session; authorized by the site id
  //    itself (like the form + booking submit). Honeypot + rate-limit + validation +
  //    ip_hash live in routes/reviews.ts. Stored 'pending' — never shown until the
  //    owner approves. (Owner /reviews management is post-auth, below.)
  {
    const m = route.match(/^\/reviews\/([0-9a-f-]{36})$/);
    if (m && method === 'GET') return handleReviewPage(req, m[1], cors);
    if (m && method === 'POST') return handleReviewSubmit(req, m[1], cors);
  }
  // Builder item 545: PUBLIC, the ticked Google reviews a site's live reviews wall shows, read from
  // Google within 21 days (routes/google_reviews.ts). Authorized by the site id, like the review page.
  {
    const m = route.match(/^\/google-reviews\/([0-9a-f-]{36})$/);
    if (m && method === 'GET') return handleGoogleReviewsPublic(req, m[1]);
  }
  // builder item 494: the link in the review email sent after a booking. Authorized only by its
  // signed token; it notes the open, then goes on to the review (lib/booking_review_asks.ts).
  if (route === '/review-ask' && method === 'GET') return (await import('./lib/booking_review_asks.ts')).handleReviewAskOpen(req, cors);
  // ── AN-2: the first-party analytics collector — PUBLIC, pre-auth, authorized
  //    by the site id itself. Privacy-first, bot-dropping, always 204. ──
  {
    const m = route.match(/^\/px\/([0-9a-f-]{36})$/);
    if (m && method === 'POST') return handleCollect(req, m[1], cors);
  }
  if (route === '/approve' && method === 'GET') return handleApproveGet(req, cors);
  if (route === '/approve' && method === 'POST') return handleApprovePost(req, cors);
  // ── P2-C: PUBLIC proposal/contract review + accept/sign, authorized ONLY by a
  //    signed link (site_id is inside the token) — pre-auth, tenant-safe. ──
  {
    let m = route.match(/^\/sales\/(?:p|c|view)\/(.+)$/);
    if (m && method === 'GET') return handleSalesPublicView(req, m[1], cors);
    // The branded, print-ready Document of Record — server-rendered HTML, opened
    // directly in a browser and saved as PDF. Authorized ONLY by a signed `doc`
    // token (site_id inside it); renders existing immutable rows, never mutates.
    // sales item 172: the client says they paid another way, under the invoice's own token (public)
    m = route.match(/^\/sales\/doc\/([^/]+)\/said-paid$/);
    if (m && method === 'POST') return (await import('./routes/invoice_changes.ts')).handleSaidPaid(req, m[1], cors);
    m = route.match(/^\/sales\/doc\/(.+)$/);
    if (m && method === 'GET') return handleSalesDocument(req, m[1], cors);
    m = route.match(/^\/sales\/proposals\/([0-9a-f-]{36})\/decide$/);
    if (m && method === 'POST') return handleSalesProposalDecide(req, m[1], cors);
    m = route.match(/^\/sales\/contracts\/([0-9a-f-]{36})\/sign$/);
    if (m && method === 'POST') return handleSalesContractSign(req, m[1], cors);
    // sales item 88: Ask a question from the proposal or agreement page — the page's own signed link
    if (route === '/sales/ask' && method === 'POST') return (await import('./routes/proposal_answers.ts')).handleSalesAsk(req, cors);
    // item 47: the client's Approve / Not now on an estimate — the estimate's own signed link
    m = route.match(/^\/sales\/estimates\/([0-9a-f-]{36})\/decide$/);
    if (m && method === 'POST') return handleEstimateDecide(req, m[1], cors);
  }
  // ── M8: the SIGNED, time-limited preview link — pre-auth, authorized ONLY by
  //    a valid unexpired HMAC signature over {site_id, exp}. Matched before the
  //    opaque door (its token carries a '.' + non-hex, so they never collide). ──
  // ── G11: the shared draft's feedback surface rides the SAME signed token —
  //    the {id,name} section list + the client comment drop. Matched BEFORE the
  //    door itself so "/sections" / "/comments" never get swallowed into a
  //    token (tokens are base64url + '.' + hex — never a '/'). ──
  {
    let m = route.match(/^\/p\/s\/([^/]+)\/sections$/);
    if (m && method === 'GET') return handleTokenSections(req, m[1], cors);
    m = route.match(/^\/p\/s\/([^/]+)\/comments$/);
    if (m && method === 'POST') return handleTokenComment(req, m[1], cors);
    m = route.match(/^\/p\/s\/([^/]+)$/);
    if (m && method === 'GET') return handleSignedPreview(req, m[1], cors);
  }
  // ── FD-T20: the PUBLIC, shareable preview URL — pre-auth, authorized by the
  //    token itself (+ optional password); rendered through the ONE engine. ──
  {
    const m = route.match(/^\/p\/([0-9a-f]{16,80})$/i);
    if (m && method === 'GET') return handlePublicPreview(req, m[1], cors);
    if (m && method === 'POST') return handlePublicPreviewOpen(req, m[1], cors);   // the viewer's call (item 74)
  }
  // ── Builder list item 59: the studio's name and logo for the client sign-in page,
  //    PUBLIC, pre-auth, keyed by the studio's site id (routes/studio_brand.ts). ──
  {
    const m = route.match(/^\/public\/studio\/([0-9a-f-]{36})\/brand$/);
    if (m && method === 'GET') return (await import('./routes/studio_brand.ts')).handlePublicStudioBrand(m[1], cors);
    // builder item 348: the logo's lasting address for emails; item 341: the studio a bare /portal belongs to
    const lg = route.match(/^\/public\/studio\/([0-9a-f-]{36})\/logo$/);
    if (lg && method === 'GET') return (await import('./routes/studio_brand.ts')).handlePublicStudioLogo(lg[1], cors);
    if (route === '/public/studio/default/brand' && method === 'GET') return (await import('./routes/studio_brand.ts')).handlePublicDefaultStudio(cors);
    // builder item 350: the studio behind a short portal address; item 340: the portal as the studio's own app
    const bs = route.match(/^\/public\/studio\/by-slug\/([a-z0-9-]{1,60})\/brand$/i);
    if (bs && method === 'GET') return (await import('./routes/studio_brand.ts')).handlePublicStudioBySlug(bs[1], cors);
    const mf = route.match(/^\/public\/studio\/([0-9a-f-]{36})\/manifest$/);
    if (mf && method === 'GET') return (await import('./routes/studio_brand.ts')).handlePublicStudioManifest(mf[1], cors);
  }
  // ── Builder item 349: the thank-you page after paying, PUBLIC, pre-auth, keyed by the
  //    invoice id Stripe's return already carries (routes/pay_thanks.ts): the studio, the
  //    amount, a masked receipt address, and whether this payer has a portal sign-in. ──
  if (route === '/public/pay/thanks' && method === 'GET') return (await import('./routes/pay_thanks.ts')).handlePayThanks(req, cors);

  // ── Sales item 129: the link a client gets to put in a new card for their retainer —
  //    PUBLIC, pre-auth, authorized ONLY by the link's own signature (a 'card' token
  //    that names one deal; routes/retainer_card.ts). It opens Stripe's card page. ──
  if (route === '/retainer-card' && method === 'POST') return (await import('./routes/retainer_card.ts')).handleRetainerCardOpen(req, cors);

  // ── Pitch pack (sales item 113): PUBLIC, pre-auth, authorized by the pack's own
  //    unguessable token (routes/pitch_pack.ts). pitch.html renders it; item 253 counts a look. ──
  {
    const m = route.match(/^\/sales\/pack\/([0-9a-f]{24,64})(\/seen)?$/);
    if (m && !m[2] && method === 'GET') return (await import('./routes/pitch_pack.ts')).handlePackPublic(m[1], cors);
    if (m && m[2] && method === 'POST') return (await import('./routes/pitch_pack.ts')).handlePackSeen(req, m[1], cors);
  }

  // ── Builder list item 176: the content form a studio sends a client — PUBLIC,
  //    pre-auth, authorized by the link's own secret (routes/intake_public.ts). ──
  {
    const m = route.match(/^\/intake\/([0-9a-f]{72})(\/files(?:\/[0-9a-f-]{36})?)?$/);
    if (m) return (await import('./routes/intake_public.ts')).handleIntakePublic(req, m[1], m[2] || '', method, cors);
  }

  // ── L5.5: Industry Pack Marketplace — OPERATOR management. Infrastructure,
  //    not client-scoped: reachable by staff or system (service-role/cron), and
  //    handled BEFORE the caller-site resolution (operators own no site). Every
  //    state change is an Approved Plan (lib/approved_plan.ts).
  if (route === '/marketplace' || route.startsWith('/marketplace/')) {
    if (route !== '/marketplace/features') {   // /features is the customer view, handled later with a site
      if (route === '/marketplace' && method === 'GET') return handleMarketplaceList(principal, cors);
      const mo = route.match(/^\/marketplace\/operations\/([0-9a-f-]{36})\/(decide|execute|rollback)$/);
      if (mo && method === 'POST') {
        if (mo[2] === 'decide') return handleMarketplaceDecide(req, mo[1], principal, cors);
        if (mo[2] === 'execute') return handleMarketplaceExecute(mo[1], principal, cors);
        if (mo[2] === 'rollback') return handleMarketplaceRollback(mo[1], principal, cors);
      }
      const mp = route.match(/^\/marketplace\/([a-z0-9_]+)\/prepare$/);
      if (mp && method === 'POST') return handleMarketplacePrepare(req, mp[1], principal, cors);
    }
  }

  // ── Builder item 347: the lost-phone door — a backup code turns two-step sign-in off
  //    for the account its email names. PUBLIC, pre-auth by nature (the person can't get
  //    past their second step); rate-limited by email and address, one generic answer
  //    whatever went wrong (routes/backup_codes.ts). ──
  if (route === '/auth/backup-codes/use' && method === 'POST') return (await import('./routes/backup_codes.ts')).handleBackupCodeUse(req, cors);

  // Web Push: the VAPID public key is public by design (the browser needs it to
  // subscribe). Served before the auth gate so the enable-notifications prompt
  // can read it without a round-trip through context.
  if (route === '/push/key' && method === 'GET') {
    const { pushConfigured } = await import('./lib/webpush.ts');
    return json({ data: { enabled: pushConfigured(), key: pushConfigured() ? (Deno.env.get('VAPID_PUBLIC_KEY') || '') : '' } }, 200, cors);
  }

  // Email infrastructure (public by design): the one-click unsubscribe a
  // recipient reaches from any email (no account needed — token-authenticated),
  // and the Resend bounce/complaint webhook (svix-signed, gated on its secret).
  if (route === '/unsubscribe' && (method === 'GET' || method === 'POST')) {
    const { handleUnsubscribe } = await import('./routes/email_infra.ts');
    return handleUnsubscribe(req, method);
  }
  if (route === '/email/events' && method === 'POST') {
    const { handleResendEvents } = await import('./routes/email_infra.ts');
    return handleResendEvents(req);
  }
  // Inbound email capture (CRM slice 6): a client's email REPLY enters the
  // platform here. svix-signed like /email/events, gated on RESEND_INBOUND_SECRET
  // (unset = 404). Pre-auth, tenant-safe (the site id is the recipient's local
  // part), matched to a KNOWN customer/contact by sender email. Sits BEFORE the
  // client/staff 401 — the sender has no session.
  if (route === '/email/inbound' && method === 'POST') {
    const { handleInboundEmail } = await import('./routes/inbound_email.ts');
    return handleInboundEmail(req);
  }
  // Sales review item 69: the open counter in an emailed update (a 1×1 image the
  // person's email app fetches). Public by design: the signature in the path is
  // the key, and it only ever stamps that one send's first open (a HEAD stamps nothing).
  const openPx = route.match(/^\/email\/open\/([0-9a-f-]{36})\.([A-Za-z0-9_-]{32})\.gif$/i);
  if (openPx && (method === 'GET' || method === 'HEAD')) {
    const { handleEmailOpen, PIXEL_HEADERS } = await import('./lib/email_engagement.ts');
    return method === 'HEAD' ? new Response(null, { status: 200, headers: PIXEL_HEADERS }) : await handleEmailOpen(openPx[1], openPx[2]);
  }
  // Sales item 203: a file an email from a record carries (lib/record_files.ts). Public by design: the
  // signature in the path is the key; a good one answers a ten-minute link while the file is in Files.
  const fileLink = route.match(/^\/email\/file\/([0-9a-f-]{36})\.(\d)\.([A-Za-z0-9_-]{32,64})$/i);
  if (fileLink && (method === 'GET' || method === 'HEAD')) {
    const { handleEmailFile } = await import('./lib/record_files.ts');
    const res = await handleEmailFile(fileLink[1], Number(fileLink[2]), fileLink[3]);
    return method === 'HEAD' ? new Response(null, { status: res.status, headers: res.headers }) : res;
  }
  // Bold redesign: a photo in an emailed update. Public by design: the signature in
  // the path is the key; a good one answers a short-lived link to the photo, anything
  // else a blank pixel (lib/update_media.ts).
  const updImg = route.match(/^\/email\/img\/([0-9a-f-]{36})\.([A-Za-z0-9_-]{32})$/i);
  if (updImg && (method === 'GET' || method === 'HEAD')) {
    const { handleEmailImage } = await import('./lib/update_media.ts');
    const res = await handleEmailImage(updImg[1], updImg[2]);
    return method === 'HEAD' ? new Response(null, { status: res.status, headers: res.headers }) : res;
  }
  // Sales review item 46: the private calendar link Google Calendar (or Apple,
  // Outlook) reads on its own schedule — no session; the 160-bit token in the
  // path is the key, and turning the link off or making a new one retires it.
  const calFeed = route.match(/^\/calendar\/feed\/([0-9a-f]{40})\.ics$/);
  if (calFeed && (method === 'GET' || method === 'HEAD')) {
    const { handleCalendarFeed } = await import('./routes/calendar.ts');
    const res = await handleCalendarFeed(calFeed[1]);
    return method === 'HEAD' ? new Response(null, { status: res.status, headers: res.headers }) : res;
  }
  // builder item 761: the gates load before anybody is asked to sign in. A release, and the undo, wait for that 401 from
  // /connections, so a server whose gates can't load fails them there, not each person who signs in afterwards.
  await import('./lib/gates.ts');

  if (principal.kind !== 'client' && principal.kind !== 'staff') {
    return json({ error: 'unauthorized', message: 'Please sign in.' }, 401, cors);
  }
  const jwt = principal.jwt || '';

  // Web Push subscribe/unsubscribe — authed; stores the caller's browser endpoint.
  if (route === '/push/subscribe' && method === 'POST') {
    const { handlePushSubscribe } = await import('./routes/push.ts');
    return handlePushSubscribe(req, principal, cors);
  }
  if (route === '/push/unsubscribe' && method === 'POST') {
    const { handlePushUnsubscribe } = await import('./routes/push.ts');
    return handlePushUnsubscribe(req, principal, cors);
  }
  // ── Builder item 347: the caller's own backup codes for two-step sign-in. About the
  //    person, not a site, so before the caller-site gate (routes/backup_codes.ts). ──
  if (route === '/auth/backup-codes' && (method === 'GET' || method === 'POST')) {
    const { handleBackupCodesGet, handleBackupCodesSave } = await import('./routes/backup_codes.ts');
    return method === 'GET' ? handleBackupCodesGet(principal, cors) : handleBackupCodesSave(req, principal, cors);
  }

  // ── ADMIN routes (M6): staff-only, operate on any site by id, sit BEFORE
  //    the caller-site resolution (staff own no site). Entitlement never
  //    applies to admin (bypass); role proven by the principal, fail-closed.
  if (route === '/admin' || route.startsWith('/admin/')) {
    if (principal.kind !== 'staff') return json({ error: 'forbidden', message: 'Staff only.' }, 403, cors);
    const resp = await handleAdmin(req, route, method, principal, cors);
    if (resp) return resp;
    return json({ error: 'not_found', message: `No admin route for ${method} ${route}.` }, 404, cors);
  }

  // ── AN-7: agency-scope Analytics — an agency member owns no site, so this is
  //    resolved from the JWT (portfolio rollup) BEFORE caller-site resolution.
  if (route === '/analytics/portfolio' && method === 'GET') return handleAnalyticsPortfolio(jwt, cors, principal);

  // ── HELP-1: in-app "how do I…?" helper — product help grounded in our OWN help
  //    copy. Site-agnostic (every signed-in user gets it, even one who owns no
  //    site), so it sits BEFORE the caller-site gate. Distinct from the site-aware
  //    Concierge; deterministic-first, honest fallback, no invented features.
  if (route === '/help/ask' && method === 'POST') return handleHelpAsk(req, cors, principal);   // builder item 797: who asks, for their daily AI limit

  // ── Builder item 53: a transfer of ownership, answered by the person an email
  //    reached. Before any site is resolved: the new owner has no site here yet, and
  //    the owner answers about theirs. Each route checks the signed-in email itself.
  if (route === '/transfers' || route.startsWith('/transfers/')) {
    const { handleTransfersMine, handleTransferAnswer } = await import('./routes/site_transfer.ts');
    if (route === '/transfers' && method === 'GET') return handleTransfersMine(principal, cors);
    const tm = route.match(/^\/transfers\/([0-9a-f-]{36})\/(agree|accept|decline)$/);
    if (tm && method === 'POST') return handleTransferAnswer(req, tm[1], tm[2] as 'agree' | 'accept' | 'decline', principal, cors);
    return json({ error: 'not_found', message: 'No such page.' }, 404, cors);
  }

  // builder item 761: the real functions, not stand-ins, since several answer at once (a stand-in's promise is always true)
  const { hostIp, resolveSeat, checkEntitlement, seedEntitlement, featureForRoute, requireFeature, loadEdition, loadPlan, draftingDenial, resolveSiteRoleCached, seedSiteRole, clientHoldStop, reviewerAllowed, memberWriteGate } = await import('./lib/gates.ts');

  // 3. resolve the caller's seat: their own site (RLS), a studio's scope (SC-1: the
  //    x-dds-scope-site header is a REQUEST, re-validated against agency authorization,
  //    FAIL-CLOSED, never another tenant), or an invited member's seat (builder item 83).
  //    Builder item 401: the seat, the role and the plan are worked out once and kept a
  //    minute per worker (lib/who_asks.ts); a refusal is never kept.
  const answer = await resolveSeat(jwt, principal, req.headers.get('x-dds-scope-site'), {
    operatorUserId: principal.userId, operatorEmail: principal.email,
    route, method, requestId: principal.requestId,
    ip: hostIp(req), userAgent: req.headers.get('user-agent') || '',   // builder item 639: the address the host reports
  });
  // Builder 783d: a teammate with no seat on the studio's home by their role (Content strategist, Designer,
  // Developer, Support, Read only) and no business or seat of their own still gets a frame: the studio-only
  // context (Home, Sites, Help), where the shell's minimal frame used to be. Everything else stays refused.
  if (!answer.ok && answer.error === 'no_site' && route === '/portal/context' && method === 'GET' && principal.studioWant !== 'none') {
    const mate = await studioMember(principal).catch(() => null);
    if (mate) return (await import('./lib/studio_home.ts')).handleStudioOnlyContext(jwt, mate, cors);
  }
  if (!answer.ok) return json({ error: answer.error, message: answer.message }, answer.status, cors);
  const { seat } = answer;
  const site: SiteRow = seat.site;
  const scopedName: string | null = seat.scopedName;
  // Studio audit change 2: the principal now KNOWS it is acting for a client, so every
  // attribution downstream (lib/actor_kind.ts) says "the studio" without a second
  // membership query. Set only here, only after the scope was authorised.
  if (seat.scope) principal.scope = { ...seat.scope };
  // the seat as its row states it; `cleared` is this request's own (memberWriteGate)
  if (seat.member && (principal.kind === 'client' || seat.member.via === 'studio')) principal.member = { ...seat.member };   // builder 783d: a home seat holds platform staff on a studio's team to their role too
  // review Dec 13 (01 #7): the editor tab's own name, kept with the draft changes it makes
  { const tab = editorTab(req.headers.get('x-dds-tab')); if (tab) principal.tab = tab; }
  seedEntitlement(principal, site.client_id, seat.ent);
  seedSiteRole(principal, site.id, seat.siteRole);

  // 4. entitlement gate (boundary; outside RLS)
  const ent = await checkEntitlement(principal, site.client_id);
  // builder item 794: a customer's request for their data, or to be erased, is answered whatever the plan's state, by
  // the owner, a co-owner or the studio acting for the client (the routes check the role again themselves)
  const dataAsk = PEOPLE_ASK.test(route) && (!principal.member || principal.member.role === 'business_owner');
  // builder 820: and the page frame those answers sit in (Settings' data card), marked plan_ended for the page
  const planEnded = ent.mode === 'denied' && route === '/portal/context' && method === 'GET' && (!principal.member || principal.member.role === 'business_owner');
  if (ent.mode === 'denied' && !dataAsk && !planEnded) {
    // Phase RL: the right to leave survives lapsing — a customer whose
    // subscription ended can ALWAYS take their data. Export only; read-only.
    if (route === '/export' && method === 'GET') {
      return handleExport(site, principal, cors);
    }
    return json({ error: 'entitlement_inactive', message: ent.message }, 403, cors);
  }
  const isWrite = method === 'PUT' || method === 'POST' || method === 'DELETE' || method === 'PATCH';
  if (isWrite && ent.mode === 'readonly' && !dataAsk) {
    return json({ error: 'entitlement_paused', message: ent.message }, 403, cors);
  }

  // 4a. Builder list item 232: a studio previewing a client's portal (client.html?preview=),
  //     drilled into that client. Reading only: nothing pressed is saved or sent and nothing
  //     is marked as read, so every write is refused here, before any route runs, and only
  //     the portal's own reads answer. Its context is the client's, not the studio's.
  if (req.headers.get('x-dds-preview') === '1') {
    if (!principal.scope || principal.scope.site_id !== site.id) return json({ error: 'preview_denied', message: 'Only a client’s studio can preview their portal.' }, 403, cors);
    if (method !== 'GET') return json({ error: 'preview', message: 'This is a preview: nothing is saved or sent.' }, 403, cors);
    if (route === '/portal/context') return handlePortalPreviewContext(site, principal.scope, principal, cors);
    if (!(route.startsWith('/client/') || route === '/portal/feed' || route === '/connections/ask')) return json({ error: 'preview', message: 'That isn’t part of a client’s portal.' }, 403, cors);
  }

  // 4b. A7.2 reviewer boundary: a client_reviewer (the client portal audience) may
  //     reach ONLY the shared feed + the approvals put to them. Everything else in
  //     the client gate is refused — the simplified portal is a real boundary, not
  //     a UI facade. Fast-path: sites with no extra members skip this entirely.
  //     siteRole stays in reach below: a route a Designer may read can still hold
  //     some of the business (the website timeline's enquiries), and answers them
  //     with the website's part only.
  const siteRole = await resolveSiteRoleCached(principal, jwt, site.id);
  if (siteRole === 'client_reviewer' && !reviewerAllowed(route, method)) {
    return json({ error: 'forbidden', message: 'That lives in your studio’s full workspace — your client view shows what they’ve chosen to share.' }, 403, cors);
  }
  // builder item 220: a Designer reaches the website and nothing else, reads included
  if (siteRole === 'designer' && !designerAllowed(route, method)) {
    return json({ error: 'forbidden', role: 'designer', message: 'That isn’t part of a Designer’s role. Designers work on the website; customers, messages and money stay with the owner and the studio.' }, 403, cors);
  }
  // builder item 495: a Developer is a Designer plus the code tools, reads included
  if (siteRole === 'developer' && !developerAllowed(route, method)) {
    return json({ error: 'forbidden', role: 'developer', message: 'That isn’t part of a Developer’s role. Developers work on the website and its code; customers, messages and money stay with the owner and the studio.' }, 403, cors);
  }

  // 4c. A member's write gets what lib/site_roles.ts gives their role, on every route.
  //     Most routes use the service role, so nothing else holds a member to it.
  if (principal.member && isWrite) {
    const refused = await memberWriteGate(req, route, method, principal.member, cors);
    if (refused) return refused;
  }

  // 4d. Builder item 387: on a site a studio looks after, the studio keeps Publish, Take offline,
  //     the template, the domain and who works on the site, unless it switched "They can publish
  //     and run their website" on for this client (lib/studio_holds.ts). Anyone on the client's
  //     side (the owner and their seats) is held; the studio inside the site, platform staff and a
  //     business no studio looks after are not. Editing the draft is unchanged. Builder item 438:
  //     adding or removing a Co-owner on the client's own account is theirs, whatever the switch says.
  if (principal.kind === 'client' && !principal.scope) {
    const stop = await clientHoldStop(req, route, method, site.id, { userId: principal.userId, email: principal.email });
    if (stop) return json(stop.body, stop.status, cors);
  }

  // 4e. Builder 729: a past client's portal, in one place for every route a client reaches (review of PR
  //     705, M2): read-only for 30 days past their last day, then closed; a deleted customer's closes at
  //     once. The owner and the people on the client's side are held; the studio inside the site (scope)
  //     and its website seats (Designer, Developer) are not. lib/portal_closing.ts holds the rule.
  if (principal.kind === 'client' && !principal.scope && siteRole !== 'designer' && siteRole !== 'developer') {
    const { portalClosingRefusal } = await import('./lib/portal_closing.ts');
    const shut = await portalClosingRefusal(site, method, route);
    if (shut) return json(shut, 403, cors);
  }

  // ── M11 boundary: Monitor sites observe an EXISTING external website.
  //    Publishing concepts don't exist for them — the platform never writes
  //    to a website it doesn't host. Everything else (profile, studio,
  //    coach, concierge) prepares guidance and stays available.
  //    "Monitor never drafts" is now true at the boundary, not merely hidden in the
  //    nav: reads of the website area are fine, but ANY write to a website-authoring
  //    route (publish/restore/launches AND content edits — offerings, media, identity,
  //    etc.) is refused for an observe-only monitor site. Non-website writes it
  //    legitimately makes (connections, notes, settings) are unaffected.
  if (site.edition === 'monitor' && (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') && featureForRoute(route, method) === 'website') {
    return json({ error: 'edition_monitor', message: 'Your website stays exactly where it is — this plan watches and guides, it never edits or publishes. Upgrading adds editing and publishing whenever you’re ready.' }, 403, cors);
  }

  // ── Phase FE-1: FEATURE-boundary enforcement (outside RLS; mirrors buildNav).
  //    The site's edition (from its entitlement plan) decides which capability
  //    AREAS exist at all — CMS-only cannot reach Customers, Business-OS-only
  //    cannot reach the website, and so on. Baseline/shell routes map to null and
  //    are always allowed; supersets (Studio OS+) never deny. Applies to the
  //    operator too when scoped into a client (bounded by that client's plan).
  {
    const needed = featureForRoute(route, method);
    if (needed) {
      const edition = await loadEdition(principal, site.client_id, site.edition);
      const denial = requireFeature(edition, needed, cors);
      if (denial) return denial;
    }
  }

  // ── Phase FE-1: Visual Studio CREATES brand assets → drafting-class. It sits in
  //    the website area (feature-gated above), but generation must also honor the
  //    drafting boundary, so an observe-only Monitor site cannot generate. List /
  //    get / decide stay available (reviewing existing assets is not creation).
  if (method === 'POST' && (route === '/visual/generate' || /^\/visual\/plans\/[0-9a-f-]{36}\/(vary|edit)$/.test(route))) {
    const denial = draftingDenial(await loadPlan(site.client_id), cors);
    if (denial) return denial;
  }

  // The data path for site content, chosen once and only now that every gate above
  // has passed: the owner under their JWT, an authorised scope or a member's seat
  // pinned to its site.
  const db = siteDb(jwt, site, principal);

  // Only a scoped, signed-in /commerce request is still here (L1 above): every gate
  // has passed and `site` is the client the scope authorised.
  if (route === '/commerce' || route.startsWith('/commerce/')) return handleScopedCommerce(req, db, site, route, method, cors);

  // A write that moves the draft and names a version: hash the draft as it is now, before
  // the write, so the answer can say which version the write left (lib/optimistic_lock.ts).
  await noteDraftBefore(req, route, site);

  // 5. router — exact routes only
  // builder item 37: ?with= adds the editor's start-up reads, each as its own route answers it
  if (route === '/site' && method === 'GET' && new URL(req.url).searchParams.has('with')) { const { handleSiteOpen } = await import('./routes/site_open.ts'); return handleSiteOpen(req, db, site, principal, siteRole, new URL(req.url).searchParams.get('with') || '', cors); }
  if (route === '/site' && method === 'GET') return handleGetSite(db, site, cors);
  if (route === '/site/templates' && method === 'GET') return handleTemplatesList(site, cors);            // Phase CP-1
  if (route === '/search/health' && method === 'GET') return handleSearchHealth(site, cors);              // Phase SD
  if (route === '/visibility' && method === 'GET') return handleVisibility(site, cors);                   // the Search tab
  if (route === '/visibility/check' && method === 'POST') return handleVisibilityCheck(site, cors);
  if (route === '/visibility/follow' && method === 'GET') return handleFollowGet(site, cors);              // item 181
  if (route === '/visibility/follow' && method === 'PUT') return handleFollowPut(req, site, principal, cors);
  if (route === '/visibility/phrases' && method === 'GET') return handlePhrasesGet(site, cors);             // item 160: what people type to find you
  if (route === '/visibility/phrases' && method === 'PUT') return handlePhrasesPut(req, site, principal, cors);
  if (route === '/site/usable' && method === 'GET') return handleUsableGet(site, cors);                    // item 150: Usable by everyone, its ticks and the last check
  if (route === '/site/usable' && method === 'PUT') return handleUsablePut(req, site, principal, cors);
  if (route === '/visibility/llms-draft' && method === 'GET') return handleLlmsDraft(site, cors);         // item 124
  if (route === '/visibility/ai' && method === 'GET') return handleAiGet(site, cors);                     // item 182
  if (route === '/visibility/ai/questions' && method === 'PUT') return handleAiQuestionsPut(req, site, principal, cors);
  if (route === '/visibility/maps' && method === 'GET') return handleMapsGet(site, principal, cors);                  // item 185: the map rank grid (the writes are the studio's only)
  if (route === '/visibility/maps' && method === 'PUT') return handleMapsPut(req, site, principal, cors);
  if (route === '/visibility/maps/place' && method === 'PUT') return handleMapsPlace(req, site, principal, cors);
  if (route === '/visibility/maps/find' && method === 'POST') return handleMapsFind(req, site, principal, cors);
  if (route === '/visibility/maps/names' && method === 'GET') return handleMapsNames(req, site, principal, cors);
  if (route === '/visibility/maps/scan' && method === 'POST') return handleMapsScan(req, site, principal, cors);
  if (route === '/redirects' && method === 'GET') return handleRedirectsList(site, cors);                 // Phase SD
  if (route === '/redirects' && method === 'POST') return handleRedirectCreate(req, site, principal, cors);
  if (route === '/redirects/suggest' && method === 'GET') return handleRedirectSuggest(req, site, cors);   // item 156: the old site's pages, matched
  // builder items 522 and 524: the old site's kept page list, the live check of each old address,
  // the addresses people tried that aren't here, and the move's steps
  if (route === '/redirects/old' && method === 'GET') return handleOldPagesList(site, cors);
  if (route === '/redirects/old' && method === 'POST') return handleOldPagesRead(req, site, principal, cors);
  if (route === '/redirects/old/check' && method === 'POST') return handleOldPagesCheck(req, site, cors);
  if (route === '/redirects/missed' && method === 'GET') return handleMissedAddresses(site, cors);
  if (route === '/move' && method === 'GET') return handleMove(site, cors);
  if (route === '/move/mark' && method === 'POST') return handleMoveMark(req, site, principal, cors);   // builder item 525
  // builder item 535: bring in an old website's pages, posts and photos
  if (route === '/import/old-site/plan' && method === 'POST') return handleImportPlan(req, site, cors);
  if (route === '/import/old-site/bring' && method === 'POST') return handleImportBring(req, site, principal, cors);
  {
    const rm = route.match(/^\/redirects\/([0-9a-f-]{36})$/);
    if (rm && method === 'DELETE') return handleRedirectDelete(site, principal, rm[1], cors);
  }
  if (route === '/site/template' && method === 'PUT') return handlePutTemplate(req, jwt, site, principal, cors); // Phase CP-1
  if (route === '/identity' && method === 'GET') return handleGetIdentity(db, site, cors);
  if (route === '/identity' && method === 'PUT') return handlePutIdentity(req, db, site, principal, cors);
  if (route === '/preview' && method === 'GET') return handlePreview(req, site, cors);
  if (route === '/preview/section' && method === 'POST') return handlePreviewSection(req, site, cors);   // item 26: the canvas, before the save
  // ── FD-T20/T21: Draft → Preview → Live management (authed) ──
  if (route === '/preview/status' && method === 'GET') return handlePreviewStatus(site, cors);
  if (route === '/preview/publish' && method === 'POST') return handlePreviewPublish(site, principal, cors);
  if (route === '/preview/promote' && method === 'POST') return handlePreviewPromote(site, principal, cors);
  if (route === '/preview/settings' && method === 'POST') return handlePreviewSettings(req, site, principal, cors);
  if (route === '/preview/share-link' && method === 'POST') return handlePreviewShareLink(req, site, principal, cors); // M8: mint a signed, time-limited link
  if (route === '/publish' && method === 'POST') return handlePublish(req, site, principal, cors);
  if (route === '/restore' && method === 'POST') return handleRestore(req, site, principal, cors);
  // ── G10: unpublish / take offline — the reversible holding-page veil; back
  //    online restores the last live version through the ONE pipeline. ──
  if (route === '/site/offline' && method === 'POST') return handleTakeOffline(site, principal, cors);
  if (route === '/site/online' && method === 'POST') return handleBackOnline(site, principal, cors);
  if (route === '/site/password' && method === 'POST') return handleSitePassword(req, site, principal, cors);   // list item 175
  if (route === '/site/coming-soon' && method === 'GET') return handleComingSoonRead(site, cors);   // builder list item 158: a Coming soon page before the first publish
  if (route === '/site/coming-soon' && method === 'POST') return handleComingSoon(req, site, principal, cors);
  if (route === '/site/publish-lock' && method === 'GET') return handlePublishLockGet(jwt, site, principal, cors);   // item 214: a launch freeze or a dispute
  if (route === '/site/publish-lock' && method === 'PUT') return handlePublishLockPut(req, jwt, site, principal, cors);
  if (route === '/publishes' && method === 'GET') return handlePublishHistory(site, cors, req);   // item 321: ?before= brings the next 30
  if (route === '/publishes/stars' && method === 'PUT') return handleVersionStar(req, site, principal, cors);   // item 158: star the versions that matter
  // ── Version tools: compare any two versions · Timewarp · draft checkpoints ──
  // (all under /publishes/* so featureForRoute maps them to the 'website' area).
  if (route === '/publishes/compare' && method === 'GET') return handleCompareVersions(req, site, cors);
  if (route === '/publishes/timewarp' && method === 'GET') return handleTimewarp(req, site, cors);
  if (route === '/publishes/checkpoints' && method === 'GET') return handleCheckpointList(site, cors, req);
  if (route === '/publishes/checkpoints' && method === 'POST') return handleCheckpointSave(req, site, principal, cors);
  {
    const m = route.match(/^\/publishes\/checkpoints\/([0-9a-f-]{36})(\/restore)?$/);
    if (m) {
      if (m[2] === '/restore' && method === 'POST') return handleCheckpointRestore(req, site, principal, m[1], cors);
      if (!m[2] && method === 'DELETE') return handleCheckpointDelete(site, principal, m[1], cors);
    }
  }
  // ── FD-T7: Launches — named staged releases through the ONE pipeline ──
  if (route === '/launches' && method === 'GET') return handleLaunchList(site, cors);
  if (route === '/launches' && method === 'POST') return handleLaunchCreate(req, site, principal, cors);
  {
    const m = route.match(/^\/launches\/([0-9a-f-]{36})(\/recapture|\/decide|\/schedule|\/promote|\/rollback|\/cancel)?$/);
    if (m) {
      const lid = m[1], act = m[2];
      if (!act && method === 'GET') return handleLaunchGet(site, lid, cors);
      if (act === '/recapture' && method === 'POST') return handleLaunchRecapture(site, principal, lid, cors);
      if (act === '/decide' && method === 'POST') return handleLaunchDecide(req, jwt, site, principal, lid, cors);
      if (act === '/schedule' && method === 'POST') return handleLaunchSchedule(req, site, principal, lid, cors);
      if (act === '/promote' && method === 'POST') return handleLaunchPromote(site, principal, lid, cors);
      if (act === '/rollback' && method === 'POST') return handleLaunchRollback(site, principal, lid, cors);
      if (act === '/cancel' && method === 'POST') return handleLaunchCancel(site, principal, lid, cors);
    }
  }
  {
    const m = route.match(/^\/publishes\/([0-9a-f-]{36})\/label$/);
    if (m && method === 'POST') return handleVersionLabel(req, site, principal, m[1], cors);   // Phase AA FD-7
  }
  if (route === '/media/upload-url' && method === 'POST') return handleMediaUpload(req, site, principal, cors);
  if (route === '/media/words' && method === 'POST') return handlePhotoWordsSave(req, site, principal, cors);   // item 776: under /media, so an open editor is told the draft moved
  {
    const m = route.match(/^\/media\/([0-9a-f-]{36})$/);
    if (m && method === 'DELETE') return handleMediaDelete(site, principal, m[1], cors);
    if (m && method === 'PUT') return handleMediaUpdate(req, site, principal, m[1], cors);   // Phase O: edit alt text
  }

  // ── FD-T10: Stock Library — browse a royalty-free source + import into Files ──
  if (route === '/stock/search' && method === 'GET') return handleStockSearch(req, cors);
  if (route === '/stock/import' && method === 'POST') return handleStockImport(req, site, principal, cors);

  // ── CL-1: Content Library — reusable structured blocks (one block model) ──
  if (route === '/content-library' && method === 'GET') return handleContentLibraryList(site, cors);
  if (route === '/content-library' && method === 'POST') return handleContentLibrarySave(req, site, principal, cors);
  {
    const m = route.match(/^\/content-library\/([0-9a-f-]{36})$/);
    if (m && method === 'PUT') return handleContentLibraryUpdate(req, site, principal, m[1], cors);   // CL-LINK: edit the single source
    if (m && method === 'DELETE') return handleContentLibraryDelete(site, principal, m[1], cors);
  }

  // ── Phase DAM: the Studio Asset Library (lens + lifecycle over presence_media) ──
  if (route === '/assets' && method === 'GET') return handleAssetsList(req, site, cors);
  if (route === '/assets/collections' && method === 'GET') return handleAssetsCollections(site, cors);
  if (route === '/assets/health' && method === 'GET') return handleAssetsHealth(site, cors);
  if (route === '/assets/bulk' && method === 'POST') return handleAssetsBulk(req, site, principal, cors);
  if (route === '/assets/match' && method === 'GET') return handleAssetsMatch(req, site, cors);   // item 115: already in Files?
  if (route === '/assets/folders/move' && method === 'POST') return handleAssetsFolderMove(req, site, principal, cors);   // item 56
  if (route === '/assets/trash' && method === 'GET') return handleAssetsTrash(site, cors);   // item 218: the Trash
  if (route === '/assets/words' && method === 'GET') return handlePhotoWordsList(site, cors);   // item 776: which photos need a description
  if (route === '/assets/words' && method === 'POST') return handlePhotoWordsDraft(req, site, principal, cors);   // drafts, never saved
  {
    const msoc = route.match(/^\/assets\/([0-9a-f-]{36})\/social$/);
    if (msoc && method === 'GET') return handleAssetSocial(site, msoc[1], cors);
    // G31: branded social cards — photo + brand bar + headline, composed per platform preset
    const mcards = route.match(/^\/assets\/([0-9a-f-]{36})\/cards$/);
    if (mcards && method === 'GET') return handleAssetCards(req, site, mcards[1], cors);
    const ms = route.match(/^\/assets\/([0-9a-f-]{36})\/status$/);
    if (ms && method === 'POST') return handleAssetStatus(req, site, principal, ms[1], cors);
    const mdl = route.match(/^\/assets\/([0-9a-f-]{36})\/download$/);
    if (mdl && method === 'GET') return handleAssetDownload(site, mdl[1], cors);
    const mr = route.match(/^\/assets\/([0-9a-f-]{36})\/replace$/);
    if (mr && method === 'POST') return handleAssetReplace(req, site, principal, mr[1], cors, websiteOnly(siteRole));   // builder item 1010: what the seat may read of where a file is used
    const mb = route.match(/^\/assets\/([0-9a-f-]{36})\/rollback$/);
    if (mb && method === 'POST') return handleAssetRollback(site, principal, mb[1], cors, websiteOnly(siteRole));
    const mdup = route.match(/^\/assets\/([0-9a-f-]{36})\/duplicate$/);
    if (mdup && method === 'POST') return handleAssetDuplicate(site, principal, mdup[1], cors);
    // AI-proposed alt text + tags + caption (propose-then-approve; never auto-applied)
    const msg = route.match(/^\/assets\/([0-9a-f-]{36})\/suggest$/);
    if (msg && method === 'POST') return handleAssetSuggest(site, principal, msg[1], cors);
    // G32: background removal — a proposed visual plan (decide via /visual/plans/:id/decide);
    // approving stores a NEW file beside the original. Never destructive.
    const mrb = route.match(/^\/assets\/([0-9a-f-]{36})\/remove-background$/);
    if (mrb && method === 'POST') return handleAssetRemoveBackground(site, principal, mrb[1], cors);
    // items 39 + 117: the photo editor's "Cut out the subject" (Replicate) — the PNG,
    // or a job to ask after while the model starts up; nothing is stored
    const mco = route.match(/^\/assets\/([0-9a-f-]{36})\/cutout$/);
    if (mco && method === 'POST') return handleAssetCutout(site, principal, mco[1], cors);
    const mcj = route.match(/^\/assets\/cutout\/([a-z0-9]{10,64}\.[A-Za-z0-9_-]{32})$/);
    if (mcj && method === 'GET') return handleCutoutJob(site, mcj[1], cors);
    // item 218: out of the Trash, or gone for good
    const mpb = route.match(/^\/assets\/([0-9a-f-]{36})\/put-back$/);
    if (mpb && method === 'POST') return handleAssetPutBack(site, principal, mpb[1], cors);
    const mfg = route.match(/^\/assets\/([0-9a-f-]{36})\/forever$/);
    if (mfg && method === 'DELETE') return handleAssetDeleteForGood(site, principal, mfg[1], cors);
    const m = route.match(/^\/assets\/([0-9a-f-]{36})$/);
    if (m && method === 'GET') return handleAssetDetail(site, m[1], cors, websiteOnly(siteRole));
    if (m && method === 'PATCH') return handleAssetUpdate(req, site, principal, m[1], cors);
    if (m && method === 'DELETE') return handleAssetDelete(site, principal, m[1], cors);
  }

  // ── AI Visual Studio (V1): brand-aware image generation, approval before use ──
  if (route === '/visual/kinds' && method === 'GET') return handleVisualKinds(cors);
  if (route === '/visual/generate' && method === 'POST') return handleVisualGenerate(req, site, principal, cors);
  if (route === '/visual/plans' && method === 'GET') return handleVisualList(site, cors);
  {
    const m = route.match(/^\/visual\/plans\/([0-9a-f-]{36})(\/vary|\/edit|\/decide)?$/);
    if (m) {
      if (!m[2] && method === 'GET') return handleVisualGet(site, m[1], cors);
      if (m[2] === '/vary' && method === 'POST') return handleVisualVary(req, site, m[1], cors);
      if (m[2] === '/edit' && method === 'POST') return handleVisualEdit(req, site, m[1], cors);
      if (m[2] === '/decide' && method === 'POST') return handleVisualDecide(req, site, m[1], principal, cors);
    }
  }

  // ── M7: the Client Room (all additive to frozen v1) ──
  if (route === '/health' && method === 'GET') return handleHealth(site, cors);
  if (route === '/changes' && method === 'GET') return handleChanges(site, cors, { principal, who: new URL(req.url).searchParams.get('who') === '1' });   // builder item 445
  if (route === '/content-tree' && method === 'GET') return handleContentTree(site, cors);
  if (route === '/website-timeline' && method === 'GET') return handleWebsiteTimeline(site, cors, { websiteOnly: websiteOnly(siteRole) });   // builder items 220 and 495
  // builder list item 215: who changed what, in sentences (a reviewer is refused above)
  if (route === '/change-log' && method === 'GET') return handleChangeLog(req, site, principal, cors);
  if (route === '/change-log/went-live' && method === 'GET') return handleWentLive(req, site, cors);
  if (route === '/website-health' && method === 'GET') return handleWebsiteHealth(site, cors);
  if (route === '/website-health/pdf' && method === 'GET') return handleWebsiteHealthPdf(site, cors);   // item 183
  if (route === '/business-insights' && method === 'GET') return handleBusinessInsights(site, cors);
  if (route === '/restore-to-draft' && method === 'POST') return handleRestoreToDraft(req, site, principal, cors);
  // ── G11: per-section review comments on the draft (operator side). Site-scoped
  //    like the sibling site routes; the reviewer boundary above already refuses a
  //    client_reviewer (this route is NOT in reviewerAllowed). The client writes
  //    through the signed share-link door (pre-auth, above). ──
  if (route === '/comments' && method === 'GET') return handleCommentsList(req, site, cors);
  if (route === '/comments' && method === 'POST') return handleCommentCreate(req, site, principal, cors);
  {
    const m = route.match(/^\/comments\/([0-9a-f-]{36})\/(resolve|delete)$/);
    if (m && method === 'POST') {
      return m[2] === 'resolve'
        ? handleCommentResolve(site, principal, m[1], cors)
        : handleCommentDelete(site, principal, m[1], cors);
    }
  }
  // ── Broadcasts: owner-approved email to a saved segment (compose → preview →
  //    EXPLICITLY send/schedule). Site-scoped + studio-gated by the reviewer
  //    boundary above; dispatch reuses the ONE send path (suppression + one-click
  //    unsubscribe inherited). Nothing auto-sends. Literal paths before the :id route.
  if (route === '/broadcasts' && method === 'GET') return handleBroadcastsList(site, cors);
  if (route === '/broadcasts' && method === 'POST') return handleBroadcastCreate(req, site, principal, cors);
  if (route === '/broadcasts/segments' && method === 'GET') return handleBroadcastSegments(site, cors);
  if (route === '/broadcasts/lists' && method === 'POST') return handleBroadcastListCreate(req, site, principal, cors);   // items 31 + 39: picked people
  { const lm = route.match(/^\/broadcasts\/lists\/([A-Za-z0-9-]{6,40})$/); if (lm && method === 'DELETE') return handleBroadcastListDelete(site, principal, lm[1], cors); }
  if (route === '/broadcasts/draft-assist' && method === 'POST') return handleBroadcastDraftAssist(req, site, cors);
  // builder list item 221: the welcome email to each new person on the site's list, and a test of it to yourself
  if (route === '/broadcasts/welcome' && method === 'GET') return handleWelcomeGet(site, cors);
  if (route === '/broadcasts/welcome' && method === 'PUT') return handleWelcomePut(req, site, principal, cors);
  if (route === '/broadcasts/welcome/test' && method === 'POST') return handleWelcomeTest(req, site, principal, cors);
  {
    let m = route.match(/^\/broadcasts\/([0-9a-f-]{36})$/);
    if (m && method === 'GET') return handleBroadcastGet(site, m[1], cors);
    if (m && method === 'PATCH') return handleBroadcastUpdate(req, site, m[1], cors);
    if (m && method === 'DELETE') return handleBroadcastDelete(site, m[1], cors);   // sales item 375: a saved one, never sent
    m = route.match(/^\/broadcasts\/([0-9a-f-]{36})\/send$/);
    if (m && method === 'POST') return handleBroadcastSend(req, site, principal, m[1], cors);
    m = route.match(/^\/broadcasts\/([0-9a-f-]{36})\/test$/);
    if (m && method === 'POST') return handleBroadcastTest(site, principal, m[1], cors);   // bold redesign: "Send me a test" — your own address only
    m = route.match(/^\/broadcasts\/([0-9a-f-]{36})\/cancel$/);
    if (m && method === 'POST') return handleBroadcastCancel(site, m[1], cors);
  }
  // ── P2-C: Sales & Customer Lifecycle (authed, site-scoped). One coherent
  //    /sales/* resource surface. Public token actions are handled pre-auth above. ──
  if (route === '/sales/contacts') return handleSalesContacts(req, site, principal, cors);
  // Owner-defined contact custom-field DEFINITIONS (≤5 labeled fields). Literal
  // path — matched before the :id route below (a uuid can't be "fields"). Studio-gated.
  if (route === '/sales/contacts/fields' && (method === 'GET' || method === 'PUT')) return handleSalesContactFields(req, site, principal, cors);
  // items 86 + 105: an import is a record you can undo for a day; two records for one person merge (and unmerge)
  if (route === '/sales/contacts/imports' && (method === 'GET' || method === 'POST')) return (await import('./routes/contacts_more.ts')).handleContactImports(req, site, principal, cors);
  {
    const mi = route.match(/^\/sales\/contacts\/imports\/([0-9a-f-]{36})\/undo$/);
    if (mi && method === 'POST') return (await import('./routes/contacts_more.ts')).handleContactImportUndo(req, site, principal, mi[1], cors);
    const mm = route.match(/^\/sales\/contacts\/([0-9a-f-]{36})\/(merge|unmerge)$/);
    if (mm && method === 'POST') { const cm = await import('./routes/contacts_more.ts'); return mm[2] === 'merge' ? cm.handleContactMerge(req, site, principal, mm[1], cors) : cm.handleContactUnmerge(req, site, principal, mm[1], cors); }
  }
  {
    // Contact DETAIL: tap a contact → their deals + recent activity + last-spoke
    // + custom-field values (GET); edit info + field values (PATCH); remove them
    // from the roster (DELETE — a SOFT delete that cascades to nothing, and that
    // answers 409 with the attached history until ?confirm=1). Site-scoped.
    const m = route.match(/^\/sales\/contacts\/([0-9a-f-]{36})$/);
    if (m && (method === 'GET' || method === 'PATCH' || method === 'DELETE')) return handleSalesContact(req, site, principal, m[1], cors);
    const oe = route.match(/^\/sales\/contacts\/([0-9a-f-]{36})\/other-emails\/([0-9a-f-]{36})$/);   // sales item 357: "Also writes from", Remove
    if (oe && method === 'DELETE') return (await import('./routes/contacts_more.ts')).handleContactOtherEmailRemove(site, oe[1], oe[2], cors);
    // Phase 4 (delete safety): the Undo behind a removal — the soft delete is
    // reversed in place (deleted_at → null). Site-scoped; 404 once nothing is there.
    const mr = route.match(/^\/sales\/contacts\/([0-9a-f-]{36})\/restore$/);
    if (mr && method === 'POST') return handleSalesContactRestore(site, mr[1], cors);
  }
  // Add an EXISTING customer directly — no deal/sign/convert ceremony. Studio-gated
  // like every /sales/* route (relationship feature + the reviewer boundary above).
  if (route === '/sales/customers' && method === 'POST') return handleSalesAddCustomer(req, site, principal, cors);
  if (route.startsWith('/sales/customers/')) {   // builder item 241: a customer's profile, Invite to their portal, Delete and Restore
    const r = await (await import('./routes/customers.ts')).handleCustomerRoute(req, route, method, site, principal, cors);
    if (r) return r;
  }
  // The studio's own services catalog (name + price) that proposal line items are
  // picked from — studio-gated like every /sales/* route (relationship feature + the
  // reviewer boundary above), site-scoped to the studio issuing proposals.
  if (route === '/sales/services' && (method === 'GET' || method === 'PUT')) return handleSalesServices(req, site, principal, cors);
  // Pipeline rollup (open value / won this month / win rate / per-stage) over ALL
  // the site's deals — computed server-side because the list below is paged.
  if (route === '/sales/summary' && method === 'GET') return handleSalesSummary(req, site, principal, cors);
  if (route === '/sales/my-tasks' && method === 'GET') return handleSalesMyTasks(req, site, principal, cors);   // sales review item 29: Home's My tasks
  if (route === '/sales/waiting' && method === 'GET') return (await import('./routes/waiting.ts')).handleSalesWaiting(site, cors);   // builder item 594: the projects on Home's Waiting on them
  // sales items 85 and 106: to-dos for anyone (the To-dos page reads every one), and a call logged for a person with no deal
  if (route === '/sales/tasks' && (method === 'GET' || method === 'POST')) return (await import('./routes/todos.ts')).handleSalesTasks(req, site, principal, cors);
  if (route === '/sales/people/activity' && method === 'POST') return (await import('./routes/todos.ts')).handlePeopleActivity(req, site, principal, cors);
  if (route === '/sales/people/check' && method === 'GET') return handlePeopleCheck(req, site, cors);   // sales item 190: is this someone you already have?
  // sales item 80: email a person from their record or deal; replies come back to the Inbox
  if (route === '/sales/email' && method === 'POST') return (await import('./routes/record_email.ts')).handleRecordEmail(req, site, principal, cors);
  if (route === '/sales/email' && method === 'GET') return (await import('./routes/record_email.ts')).handleRecordEmailInfo(req, site, cors);
  if (route === '/sales/reports' && method === 'GET') return handleSalesReports(req, site, principal, cors);   // sales review item 33: Analytics' fixed reports
  if (route === '/sales/views' && (method === 'GET' || method === 'PUT')) return handleSalesViews(req, site, principal, cors);   // sales review item 31: saved list views
  if (route === '/sales/stages' && (method === 'GET' || method === 'PUT')) return handleSalesStages(req, site, principal, cors);   // sales review item 38: rename the open stages
  if (route === '/email/sending' && method === 'GET') return handleEmailSending(cors);
  if (route === '/sales/export' && method === 'GET') return handleSalesExport(site, principal, cors);   // sales review item 69: one zip of CSVs
  if ((route === '/handover/pack' && method === 'GET') || (route === '/handover/notify' && method === 'POST')) return (await import('./routes/handover_pack.ts')).handleHandoverPack(req, site, principal, cors);   // sales item 93: the hand-over pack for a client who leaves
  if (route === '/sales/setup' && (method === 'GET' || method === 'POST')) return (await import('./routes/setup_strip.ts')).handleSetupStrip(req, site, principal, cors);   // sales item 105: Home's setup strip
  if (route === '/sales/export/accounting' && method === 'GET') return (await import('./routes/accounting_export.ts')).handleAccountingExport(req, site, principal, cors);   // sales item 105: the export for a bookkeeper
  // sales item 94: the month's goal and the AI help switch, and AI help's two presses (lazy: most requests never use them)
  if (route === '/sales/auto-reminders' && (method === 'GET' || method === 'PUT')) return (await import('./routes/auto_reminders.ts')).handleAutoReminders(req, site, principal, cors);   // sales item 390
  if (route === '/sales/goal-ai' && (method === 'GET' || method === 'PUT')) return (await import('./routes/sales_ai.ts')).handleGoalAi(req, jwt, site, principal, cors);
  if (route === '/sales/ai/draft' && method === 'POST') return (await import('./routes/sales_ai.ts')).handleAiDraft(req, jwt, site, principal, cors);
  if (route === '/sales/ai/summary' && (method === 'GET' || method === 'POST')) return (await import('./routes/sales_ai.ts')).handleAiSummary(req, jwt, site, principal, cors);
  // ── Prospects — the lead list (Semrush review, sales item 112). Lazy: most days nobody prospects. ──
  if (route.startsWith('/sales/prospects')) {
    const px = await import('./routes/prospects.ts');
    if (route === '/sales/prospects/discover' && method === 'POST') return px.handleProspectDiscover(req, site, principal, cors);
    if (route === '/sales/prospects/export' && method === 'GET') return px.handleProspectsExport(site, principal, cors);
    if (route === '/sales/prospects') return px.handleProspects(req, site, principal, cors);
    let pm = route.match(/^\/sales\/prospects\/([0-9a-f-]{36})$/);
    if (pm && (method === 'PATCH' || method === 'DELETE')) return px.handleProspect(req, site, principal, pm[1], cors);
    pm = route.match(/^\/sales\/prospects\/([0-9a-f-]{36})\/convert$/);
    if (pm && method === 'POST') return px.handleProspectConvert(req, site, principal, pm[1], cors);
    pm = route.match(/^\/sales\/prospects\/([0-9a-f-]{36})\/draft$/);
    if (pm && method === 'POST') return px.handleProspectDraft(req, site, principal, pm[1], cors, jwt);
    pm = route.match(/^\/sales\/prospects\/([0-9a-f-]{36})\/pack$/);   // item 113: build the next piece of the pitch pack
    if (pm && method === 'POST') return (await import('./routes/pitch_pack.ts')).handleProspectPack(req, site, principal, pm[1], cors);
  }
  // ── Free-tool leads (sales item 114): Site Review / AI Visibility requests on the Prospects page.
  //    Staff-only inside each handler — audit_leads is platform-level, never a client site's. ──
  if (route.startsWith('/sales/tool-leads')) {
    const px = await import('./routes/prospects.ts');
    if (route === '/sales/tool-leads' && method === 'GET') return px.handleToolLeads(site, principal, cors);
    let tl = route.match(/^\/sales\/tool-leads\/([0-9a-f-]{36})$/);
    if (tl && method === 'PATCH') return px.handleToolLead(req, site, principal, tl[1], cors);
    tl = route.match(/^\/sales\/tool-leads\/([0-9a-f-]{36})\/convert$/);
    if (tl && method === 'POST') return px.handleToolLeadConvert(req, site, principal, tl[1], cors);
  }
  if (route === '/email/log-address' && (method === 'GET' || method === 'POST' || method === 'DELETE')) return handleEmailLogAddress(req, site, principal, cors);   // sales review item 69: BCC to log   // sales review item 69: which address mail goes out from, and is it verified
  if (route === '/calendar/link' && (method === 'GET' || method === 'POST' || method === 'DELETE')) {   // sales review item 46: your calendar in Google Calendar
    const { handleCalendarLink } = await import('./routes/calendar.ts');
    return handleCalendarLink(req, site, principal, cors);
  }
  if (route === '/sales/receivables' && method === 'GET') return handleSalesReceivables(req, site, principal, cors);
  if (route === '/sales/invoices' && method === 'GET') return (await import('./routes/invoices_list.ts')).handleSalesInvoicesList(req, site, cors);   // sales item 85: the Invoices page
  // sales item 180: the Documents page (every proposal, estimate and agreement) and its Remind, once per document
  if (route === '/sales/documents' && method === 'GET') return (await import('./routes/documents_list.ts')).handleDocumentsList(req, site, cors);
  if (route === '/sales/documents/remind' && method === 'POST') return (await import('./routes/documents_list.ts')).handleDocumentRemind(req, site, principal, cors);
  if ((route === '/sales/drafts' && method === 'GET') || (route === '/sales/drafts/send' && method === 'POST')) return (await import('./routes/drafts.ts')).handleDrafts(req, route, jwt, site, principal, cors);   // sales item 210: Drafts for your OK, and Send on one of them
  if (route === '/sales/money-home' && method === 'GET') return (await import('./routes/money_home.ts')).handleMoneyHome(req, site, principal, cors);   // sales item 173: the money wall's months and Stripe strip
  if (route === '/sales/deals') return handleSalesDeals(req, site, principal, cors);
  if (route === '/sales/deleted' && method === 'GET') return handleSalesDeleted(site, cors, principal);   // sales item 83: Recently deleted (item 186: your removed logs too)
  {
    // builder item 546: an enquiry back from Recently deleted, and "Erase this person" (what goes, then for good)
    const er = route.match(/^\/sales\/enquiries\/([0-9a-f-]{36})\/restore$/);
    if (er && method === 'POST') return (await import('./routes/erase_person.ts')).handleEnquiryRestore(site, er[1], cors);
    const ep = route.match(/^\/sales\/contacts\/([0-9a-f-]{36})\/erase$/);
    if (ep && (method === 'GET' || method === 'POST')) return (await import('./routes/erase_person.ts')).handleErasePerson(req, method, site, principal, ep[1], cors);
  }
  // builder item 794: a person's data, downloaded or erased (routes/erase_person.ts); no plan area, so any plan answers
  if (route.startsWith('/people/')) {
    const pd = await import('./routes/erase_person.ts');
    if (route === '/people/data' && (method === 'GET' || method === 'POST')) return pd.handlePeopleCopy(req, method, site, principal, cors);
    if (route === '/people/find' && method === 'POST') return pd.handlePeopleFind(req, site, principal, cors);
    if (route === '/people/erase' && (method === 'GET' || method === 'POST')) return pd.handlePeopleErase(req, method, site, principal, cors);
    if (route === '/people/erasures' && method === 'GET') return pd.handleErasures(site, principal, cors);
    const pa = route.match(/^\/people\/erasures\/([0-9a-f-]{36})\/again$/);
    if (pa && (method === 'GET' || method === 'POST')) return pd.handleEraseAgain(req, method, site, principal, pa[1], cors);
  }
  {
    let m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})$/);
    if (m) return handleSalesDeal(req, site, principal, m[1], cors);
    // sales item 83: a deleted deal comes back (Undo, and Recently deleted)
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/restore$/);
    if (m && method === 'POST') return handleSalesRestoreDeal(site, m[1], cors, principal);   // sales item 221: the put-back line names who
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/stage$/);
    if (m && method === 'POST') return handleSalesDealStage(req, site, principal, m[1], cors);
    // Log a call / email / meeting / dated note on the deal — the quick-log that
    // feeds the deal's activity timeline + "last contacted". Site-scoped & authed.
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/activity$/);
    if (m && method === 'POST') return handleSalesDealActivity(req, site, principal, m[1], cors);
    // sales item 191: the deal's older history ("Show older"); item 186: correct or remove a line you logged
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/history$/);
    if (m && method === 'GET') return (await import('./routes/sales_history.ts')).handleDealHistory(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/logs\/([0-9a-f-]{36})$/);
    if (m && method === 'PATCH') return (await import('./routes/sales_history.ts')).handleSalesLog(req, site, principal, m[1], cors);
    // First-class deal to-dos (Salesforce Activities parity)
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/tasks$/);
    if (m && method === 'GET') return handleDealTasksList(req, site, principal, m[1], cors);
    if (m && method === 'POST') return handleDealTaskCreate(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/deal-tasks\/([0-9a-f-]{36})$/);
    if (m && method === 'PATCH') return handleDealTaskUpdate(req, site, principal, m[1], cors);
    // sales item 178: a proposal as a page (lazy: routes/proposal_pages.ts): a new draft from a saved design,
    // and the editor's read and save of a draft's page
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/proposals\/page$/);
    if (m && method === 'POST') return (await import('./routes/proposal_pages.ts')).handleProposalPageCreate(req, site, m[1], cors);
    m = route.match(/^\/sales\/proposals\/([0-9a-f-]{36})\/page$/);
    if (m && method === 'GET') return (await import('./routes/proposal_pages.ts')).handleProposalPageGet(site, m[1], cors);
    if (m && method === 'PUT') return (await import('./routes/proposal_pages.ts')).handleProposalPagePut(req, site, m[1], cors);
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/proposals$/);
    if (m && method === 'POST') return handleSalesProposalCreate(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/contracts$/);
    if (m && method === 'POST') return handleSalesContractCreate(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/convert$/);
    if (m && method === 'POST') return handleSalesConvert(req, site, principal, m[1], cors);
    // Re-send the welcome / set-password email to a converted customer (never got it / it expired).
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/resend-invite$/);
    if (m && method === 'POST') return handleSalesResendInvite(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/invoice$/);
    if (m && method === 'POST') return handleSalesInvoice(req, site, principal, m[1], cors);
    // Payment schedule (deposit + balance / staged installments) — mints the deal's
    // staged invoices atomically. Studio-gated & site-scoped like every authed /sales/*.
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/schedule$/);
    if (m && method === 'POST') return handleSalesSchedule(req, site, principal, m[1], cors);
    // Send/resend ONE existing invoice (a plan stage, or a one-off) — the per-stage
    // "bill this now" action; generates the Stripe link on demand like the deposit path.
    m = route.match(/^\/sales\/invoices\/([0-9a-f-]{36})\/send$/);
    if (m && method === 'POST') return handleSalesInvoiceSend(req, site, principal, m[1], cors);
    // WITHDRAW an invoice raised in error — the only exit an unpaid invoice has
    // other than being paid, and the second teardown for the undismissable
    // `deal_followup`/`invremind:<id>` money notice. Never a paid one (409).
    // Studio-gated & site-scoped like every authed /sales/* route.
    m = route.match(/^\/sales\/invoices\/([0-9a-f-]{36})\/void$/);
    // sales item 372: what a void would meet, asked before the question (GET, so asking can never void)
    if (m && method === 'GET') return (await import('./routes/invoice_payments.ts')).handleInvoiceVoidLook(site, m[1], cors);
    if (m && method === 'POST') { const b = await req.json().catch(() => null) as { part_paid_ok?: unknown } | null; return handleSalesInvoiceVoid(site, principal, m[1], cors, b?.part_paid_ok === true); }
    // Builder list item 175: "Send a test invoice to myself", the email and PDF a customer
    // gets, with sample lines, to the person asking only. Nothing is made; nothing can be paid.
    if (route === '/sales/invoices/test' && method === 'POST') return (await import('./routes/sample_invoice.ts')).handleSampleInvoice(site, principal, cors);
    // Sales item 77: a payment that came in outside Stripe (check, cash, bank transfer,
    // Zelle): all of the invoice or part of it, and Undo for one recorded by mistake.
    m = route.match(/^\/sales\/invoices\/([0-9a-f-]{36})\/payment(\/undo)?$/);
    if (m && method === 'POST') return m[2] ? handleInvoicePaymentUndo(req, site, principal, m[1], cors) : handleInvoicePayment(req, site, principal, m[1], cors);
    // Sales items 162, 165, 166: change an unpaid invoice (the number is kept), give money back by
    // hand on one paid by hand, and send one reminder now (lazy: routes/invoice_changes.ts)
    m = route.match(/^\/sales\/invoices\/([0-9a-f-]{36})$/);
    if (m && method === 'PATCH') return (await import('./routes/invoice_changes.ts')).handleInvoiceEdit(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/invoices\/([0-9a-f-]{36})\/(remind|money-back|not-paid)$/);
    if (m && method === 'POST') { const ic = await import('./routes/invoice_changes.ts'); return m[2] === 'remind' ? ic.handleInvoiceRemindNow(req, site, principal, m[1], cors) : m[2] === 'not-paid' ? ic.handleInvoiceNotPaid(req, site, principal, m[1], cors) : ic.handleInvoiceMoneyBack(req, site, principal, m[1], cors); }
    // sales item 225: money given back by hand, undone · sales item 224: waive the late fee
    m = route.match(/^\/sales\/invoices\/([0-9a-f-]{36})\/(money-back\/undo|waive-late-fee)$/);
    if (m && method === 'POST') { const ic = await import('./routes/invoice_changes.ts'); return m[2] === 'waive-late-fee' ? ic.handleInvoiceWaiveLateFee(req, site, principal, m[1], cors) : ic.handleInvoiceMoneyBackUndo(req, site, principal, m[1], cors); }
    // sales item 171: a customer's statement (a PDF, or emailed); item 176: costs paid for a customer
    if (route === '/sales/statement' && method === 'GET') return (await import('./routes/statement.ts')).handleStatement(req, site, principal, cors);
    if (route === '/sales/statement/email' && method === 'POST') return (await import('./routes/statement.ts')).handleStatementEmail(req, site, principal, cors);
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/costs$/);
    if (m && (method === 'GET' || method === 'POST')) return (await import('./routes/costs.ts')).handleDealCosts(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/costs\/([0-9a-f-]{36})$/);
    if (m && (method === 'PATCH' || method === 'DELETE')) return (await import('./routes/costs.ts')).handleCost(req, site, principal, m[1], cors);
    if (/^\/sales\/time(\/|$)/.test(route)) return (await import('./routes/customer_time.ts')).handleCustomerTime(req, route, site, principal, cors);   // sales item 199
    // Sales item 127: the proof Studio OS holds for a disputed payment, in one zip (lazy: rarely needed)
    m = route.match(/^\/sales\/disputes\/([0-9a-f-]{36})\/proof$/);
    if (m && method === 'GET') return (await import('./routes/dispute_proof.ts')).handleDisputeProof(req, site, principal, m[1], cors);
    // Retainer (recurring SERVICE billing) — set up / cancel a "$X every month/
    // year" on a deal. A separate service-purpose Stripe subscription, distinct
    // from the SaaS subscription (frozen billing boundary). Studio-gated & site-scoped.
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/retainer$/);
    if (m && method === 'POST') return handleSalesRetainer(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/retainer\/cancel$/);
    if (m && method === 'POST') return handleSalesRetainerCancel(req, site, principal, m[1], cors);
    // sales item 261: the monthly care round, one row per running retainer ("This month", care.html)
    if (route === '/sales/care' && method === 'GET') return (await import('./routes/care.ts')).handleCareBoard(req, site, cors);
    m = route.match(/^\/sales\/care\/([0-9a-f-]{36})$/);
    if (m && method === 'PUT') return (await import('./routes/care.ts')).handleCareSave(req, site, principal, m[1], cors);
    // sales item 260: change what a running retainer charges from a day on (DELETE takes it back)
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/retainer\/amount$/);
    if (m && (method === 'POST' || method === 'DELETE')) return (await import('./routes/sales.ts')).handleSalesRetainerAmount(req, site, principal, m[1], cors);
    // sales item 129: email the client a link to Stripe's page for a new card
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/retainer\/card-link$/);
    if (m && method === 'POST') return (await import('./routes/retainer_card.ts')).handleSalesRetainerCardLink(req, site, principal, m[1], cors);
    // Renewal/expiry date on a SIGNED agreement → the 'agreement_renewal' owner
    // reminder before it lapses (never an auto-renew). Site-scoped like every /sales/*.
    m = route.match(/^\/sales\/contracts\/([0-9a-f-]{36})\/term$/);
    if (m && method === 'POST') return handleSalesContractTerm(req, site, principal, m[1], cors);
    if (route === '/sales/templates' && (method === 'GET' || method === 'POST')) return handleSalesTemplates(req, site, principal, cors);
    m = route.match(/^\/sales\/templates\/([0-9a-f-]{36})$/);
    if (m && method === 'DELETE') return handleSalesTemplateDelete(site, m[1], cors);
    // sales item 106: saved to-do lists, and adding one to a deal
    if (route === '/sales/todo-templates') return (await import('./routes/todo_templates.ts')).handleTodoTemplates(req, site, principal, null, cors);
    m = route.match(/^\/sales\/todo-templates\/([0-9a-f-]{36})$/);
    if (m) return (await import('./routes/todo_templates.ts')).handleTodoTemplates(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/tasks\/from-template$/);
    if (m && method === 'POST') return (await import('./routes/todo_templates.ts')).handleDealTasksFromTemplate(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/proposals\/([0-9a-f-]{36})\/send$/);
    if (m && method === 'POST') return handleSalesProposalSend(req, site, principal, m[1], cors);
    // ONE LINK (benchmark 2026-10, item 5): send the proposal AND the agreement
    // in one email, on one deal-bound page (choose → sign → pay). The per-document
    // sends above and below stay for sending one at a time.
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/send$/);
    if (m && method === 'POST') return handleSalesDealSend(req, site, principal, m[1], cors);
    // Revise a sent/declined proposal → a new draft vN+1 on the same deal (clones
    // items + discount/tax + terms, records the trail, supersedes the prior).
    m = route.match(/^\/sales\/proposals\/([0-9a-f-]{36})\/revise$/);
    if (m && method === 'POST') return handleSalesProposalRevise(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/contracts\/([0-9a-f-]{36})\/send$/);
    if (m && method === 'POST') return handleSalesContractSend(req, site, principal, m[1], cors);
    // sales item 181: take back a sent agreement nobody has signed (it reads Withdrawn; the link refuses)
    m = route.match(/^\/sales\/contracts\/([0-9a-f-]{36})\/withdraw$/);
    if (m && method === 'POST') return handleSalesContractWithdraw(site, principal, m[1], cors);
    // sales item 321: withdraw a sent proposal nobody has answered (it reads Withdrawn; its link says it is closed)
    m = route.match(/^\/sales\/proposals\/([0-9a-f-]{36})\/withdraw$/);
    if (m && method === 'POST') return (await import('./routes/sales.ts')).handleSalesProposalWithdraw(site, principal, m[1], cors);
    // Remove a draft that was never sent — the mistaken duplicate. A SOFT delete,
    // and only ever on status='draft': once something is sent, decided or signed
    // it is the record between studio and client and the handler refuses (409).
    // Studio-gated & site-scoped like every authed /sales/* route above.
    m = route.match(/^\/sales\/proposals\/([0-9a-f-]{36})$/);
    if (m && method === 'DELETE') return handleSalesProposalDelete(site, principal, m[1], cors);
    if (m && method === 'PATCH') return handleSalesProposalEdit(req, site, principal, m[1], cors);   // sales item 183: change a draft in place
    m = route.match(/^\/sales\/contracts\/([0-9a-f-]{36})$/);
    if (m && method === 'DELETE') return handleSalesContractDelete(site, principal, m[1], cors);
    // Mint the printable Document-of-Record URL for the deal drawer (proposal /
    // contract / invoice). Studio-gated & site-scoped like every authed /sales/*.
    m = route.match(/^\/sales\/(proposals|contracts|invoices|estimates|charges)\/([0-9a-f-]{36})\/document$/);
    if (m && method === 'GET') return handleSalesDocumentLink(site, (m[1] === 'invoices' ? 'invoice' : m[1] === 'contracts' ? 'contract' : m[1] === 'estimates' ? 'estimate' : m[1] === 'charges' ? 'charge' : 'proposal'), m[2], cors);   // charges: a retainer charge's receipt (sales item 163)
    // ── item 47: estimates (a price before anything is agreed) and recurring
    //    invoices (a fresh bill on a schedule). Studio-gated & site-scoped like
    //    every authed /sales/* route; the client's answer is pre-auth above. ──
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/estimates$/);
    if (m && method === 'POST') return handleEstimateCreate(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/estimates\/([0-9a-f-]{36})\/(send|proposal|invoice|revise)$/);
    if (m && method === 'POST') return m[2] === 'send' ? handleEstimateSend(req, site, principal, m[1], cors) : m[2] === 'proposal' ? handleEstimateToProposal(req, site, principal, m[1], cors) : m[2] === 'revise' ? handleEstimateRevise(req, site, principal, m[1], cors) : handleEstimateToInvoice(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/estimates\/([0-9a-f-]{36})$/);
    if (m && method === 'DELETE') return handleEstimateDelete(site, principal, m[1], cors);
    if (m && method === 'PATCH') return handleEstimateEdit(req, site, principal, m[1], cors);   // sales item 183: change a draft in place
    m = route.match(/^\/sales\/deals\/([0-9a-f-]{36})\/recurring$/);
    if (m && method === 'POST') return handleRecurringStart(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/recurring\/([0-9a-f-]{36})$/);
    if (m && method === 'PATCH') return handleRecurringChange(req, site, principal, m[1], cors);
    m = route.match(/^\/sales\/recurring\/([0-9a-f-]{36})\/(pause|resume|skip|stop)$/);
    if (m && method === 'POST') return handleRecurringAction(req, site, principal, m[1], m[2], cors);
  }
  // ── P2-D: Service Delivery (authed, site-scoped). One coherent /projects/*
  //    resource surface — projects · tasks · milestones · activity. Studio side
  //    manages; the client side reads only client_visible rows (enforced in the
  //    handlers). All access is site_id-scoped for tenant isolation. ──
  if (route === '/projects') return handleProjects(req, jwt, site, principal, cors);
  // sales item 106: the studio's own project templates (GET and POST; DELETE one by its id)
  if (route === '/projects/templates') return handleProjectTemplates(req, jwt, site, principal, null, cors);
  { const m = route.match(/^\/projects\/templates\/([0-9a-f-]{36})$/); if (m) return handleProjectTemplates(req, jwt, site, principal, m[1], cors); }
  if (route === '/projects/names' && (method === 'GET' || method === 'POST')) return (await import('./routes/project_names.ts')).handleProjectNames(req, jwt, site, principal, cors);   // sales item 476
  if (route === '/projects/progress' && method === 'GET') return handleProjectsProgress(req, jwt, site, principal, cors);   // item 86: one read for many
  {
    let m = route.match(/^\/projects\/([0-9a-f-]{36})$/);
    if (m && method === 'DELETE') return (await import('./routes/project_delete.ts')).handleProjectDelete(jwt, site, principal, m[1], cors);   // builder item 954
    if (m) return handleProject(req, jwt, site, principal, m[1], cors);
    // builder item 954: what is on it, asked before Delete, and Undo (the same as Recently deleted's Restore)
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/contents$/);
    if (m && method === 'GET') return (await import('./routes/project_delete.ts')).handleProjectContents(jwt, site, principal, m[1], cors);
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/restore$/);
    if (m && method === 'POST') return (await import('./routes/project_delete.ts')).handleProjectRestore(jwt, site, principal, m[1], cors);
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/report$/);
    if (m && method === 'GET') return handleProjectReport(req, jwt, site, principal, m[1], cors);
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/status$/);
    if (m && method === 'POST') return handleProjectStatus(req, jwt, site, principal, m[1], cors);
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/tasks$/);
    if (m && method === 'POST') return handleTasksCreate(req, jwt, site, principal, m[1], cors);
    // the studio's standard-step picker: add chosen steps of the ten-step
    // delivery checklist (lib/project_checklist.ts) to this project
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/checklist$/);
    if (m && method === 'POST') return handleProjectChecklist(req, jwt, site, principal, m[1], cors);
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/tasks\/([0-9a-f-]{36})$/);
    if (m && method === 'PATCH') return handleTask(req, jwt, site, principal, m[1], m[2], cors);
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/milestones$/);
    if (m && method === 'POST') return handleMilestonesCreate(req, jwt, site, principal, m[1], cors);
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/milestones\/([0-9a-f-]{36})$/);
    if (m && method === 'PATCH') return handleMilestone(req, jwt, site, principal, m[1], m[2], cors);
    // P2-D-2: deliverables (files overlay) + approvals
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/deliverables\/upload-url$/);
    if (m && method === 'POST') return handleDeliverableUploadUrl(req, jwt, site, principal, m[1], cors);
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/deliverables$/);
    if (m && method === 'POST') return handleDeliverablesCreate(req, jwt, site, principal, m[1], cors);
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/deliverables\/([0-9a-f-]{36})\/download$/);
    if (m && method === 'GET') return handleDeliverableDownload(req, jwt, site, principal, m[1], m[2], cors);
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/deliverables\/([0-9a-f-]{36})$/);
    if (m && (method === 'PATCH' || method === 'DELETE')) return handleDeliverable(req, jwt, site, principal, m[1], m[2], cors);
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/approvals$/);
    if (m && method === 'POST') return handleApprovalsCreate(req, jwt, site, principal, m[1], cors);
    // builder item 810: one door to ask the client, and the one list of what was asked; Wrap up's review ask
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/asks$/);
    if (m && (method === 'GET' || method === 'POST')) return (await import('./routes/project_asks.ts')).handleProjectAsks(req, jwt, site, principal, m[1], cors);
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/asks\/([0-9a-f-]{36})$/);   // builder item 1062: one asked by mistake, taken back
    if (m && method === 'PATCH') return (await import('./routes/project_asks.ts')).handleProjectAsk(req, jwt, site, principal, m[1], m[2], cors);
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/wrap\/review$/);
    if (m && method === 'POST') return (await import('./routes/project_wrap.ts')).handleProjectWrapReview(req, jwt, site, principal, m[1], cors);
    m = route.match(/^\/approvals\/([0-9a-f-]{36})\/decide$/);
    if (m && method === 'POST') return handleApprovalDecide(req, jwt, site, principal, m[1], cors);
    // P2-D-3: project messages
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/messages$/);
    if (m && (method === 'GET' || method === 'POST')) return handleMessages(req, jwt, site, principal, m[1], cors);
    // A customer's GENERAL (project-less) messages, surfaced inside their own delivery view.
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/client-messages$/);
    if (m && method === 'GET') return handleProjectClientMessages(req, jwt, site, principal, m[1], cors);
    // P2-D-4: project surveys
    m = route.match(/^\/projects\/([0-9a-f-]{36})\/surveys$/);
    if (m && (method === 'GET' || method === 'POST')) return handleProjectSurveys(req, jwt, site, principal, m[1], cors);
    m = route.match(/^\/surveys\/([0-9a-f-]{36})$/);
    if (m && method === 'GET') return handleSurvey(req, jwt, site, principal, m[1], cors);
    m = route.match(/^\/surveys\/([0-9a-f-]{36})\/respond$/);
    if (m && method === 'POST') return handleSurveyRespond(req, jwt, site, principal, m[1], cors);
  }
  // P2-D-4: support
  if (route === '/support' && (method === 'GET' || method === 'POST')) return handleSupport(req, jwt, site, principal, cors);
  {
    let m = route.match(/^\/support\/([0-9a-f-]{36})$/);
    if (m && (method === 'GET' || method === 'PATCH')) return handleSupportOne(req, jwt, site, principal, m[1], cors);
    m = route.match(/^\/support\/([0-9a-f-]{36})\/messages$/);
    if (m && method === 'POST') return handleSupportMessage(req, jwt, site, principal, m[1], cors);
  }
  // Service-loop edges (#4 saved replies, #5 FAQ): owner-managed JSON settings
  if (route === '/service/saved-replies' && (method === 'GET' || method === 'PUT')) return handleSavedReplies(req, jwt, site, principal, cors);
  if (route === '/service/faq' && (method === 'GET' || method === 'PUT')) return handleFaqAdmin(req, jwt, site, principal, cors);
  // P2-D-3: notifications (derived from the activity log + a per-reader last-seen)
  if (route === '/notifications' && method === 'GET') return handleNotifications(req, jwt, site, principal, cors);
  if (route === '/notifications/read' && method === 'POST') return handleNotificationsRead(req, jwt, site, principal, cors);
  // Slice 2 (Inbox split view): per-thread read mark — opening one conversation
  // clears ITS unread dot only (presence_thread_reads, 0113; tolerant pre-apply).
  if (route === '/threads/read' && method === 'POST') return handleThreadRead(req, jwt, site, principal, cors);
  // FIX 6: the operator's roster of THIS studio's customers (studio-side; site-scoped
  // to the operator's own site via the Agency–Client Bridge). Powers customers.html.
  if (route === '/studio/customers' && method === 'GET') return handleStudioCustomers(req, jwt, site, principal, cors);
  // ── P2-D hardening: the CLIENT App's service-delivery view (Agency–Client
  //    Bridge). The customer is on THEIR OWN site; every action resolves their
  //    client + verifies a service_link before touching agency-site data. ──
  // builder list item 229: a part of the portal the studio turned off for this client is
  // refused here, so hiding it is never only on the screen
  // Round eight, review 05 #5: the portal's own writes are the client's: a decision on an approval,
  // a message, a to-do ticked, an answer, an upload. The studio inside its client (?client=) reads
  // them; it never makes them as the client, so an approval stays the record of who said yes.
  if (route.startsWith('/client/') && principal.scope && method !== 'GET' && method !== 'HEAD') return json({ error: 'client_only', message: 'Only your client can do this. You can see it here; they answer in their portal.' }, 403, cors);
  if (route.startsWith('/client/')) {
    const { partForClientRoute, portalOffFor } = await import('./lib/portal_settings.ts');
    const part = partForClientRoute(route, method);
    if (part && (await portalOffFor(site)).includes(part)) return json({ error: 'hidden', message: 'Your studio has turned this part of your portal off.' }, 403, cors);
  }
  // builder list item 234: the pages and quick links the client's studio made for them, and a page's file
  if (route === '/client/portal-pages' && method === 'GET') return (await import('./routes/client_pages.ts')).handleClientPortalPages(site, cors);
  {
    const pf = route.match(/^\/client\/portal-pages\/files\/([^/]+)$/);
    // builder item 752 (review Dec 13, L04 #17a): a bad % in the address is "not found", not a 500 and a crash row
    if (pf && method === 'GET') { let name: string | null = null; try { name = decodeURIComponent(pf[1]); } catch { name = null; } if (name === null) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors); return (await import('./routes/client_pages.ts')).handleClientPortalPageFile(req, site, name, cors); }
  }
  if (route === '/client/projects' && method === 'GET') return handleClientProjects(req, site, principal, cors);
  if (route === '/client/billing' && method === 'GET') return handleClientBilling(req, site, principal, cors);
  { // sales item 117: the client cancels their own retainer (an owner's call: 'delete' in lib/site_roles.ts)
    const m = route.match(/^\/client\/retainers\/([0-9a-f-]{36})\/cancel$/);
    if (m && method === 'POST') return (await import('./routes/client_retainers.ts')).handleClientRetainerCancel(req, site, principal, m[1], cors);
    // sales item 129: Update your card, Stripe's own page for a new card ('edit': it keeps the retainer paid)
    const c = route.match(/^\/client\/retainers\/([0-9a-f-]{36})\/card$/);
    if (c && method === 'POST') return (await import('./routes/retainer_card.ts')).handleClientRetainerCard(req, site, principal, c[1], cors);
  }
  if (route === '/client/documents' && method === 'GET') return handleClientDocuments(req, site, principal, cors);
  // item 179: the monthly reports that went out, for the client's Documents shelf
  if (route === '/client/reports' && method === 'GET') return (await import('./ops/monthly_report.ts')).handleClientReports(site, cors);
  {
    const m = route.match(/^\/client\/reports\/(\d{4}-\d{2})\/pdf$/);
    if (m && method === 'GET') return (await import('./ops/monthly_report.ts')).handleClientReportPdf(site, m[1], cors);
  }
  if (route === '/client/book' && method === 'GET') return handleClientBook(req, site, principal, cors);
  if (route === '/client/notifications' && method === 'GET') return handleClientNotifications(req, site, principal, cors);
  if (route === '/client/notifications/read' && method === 'POST') return handleClientNotificationsRead(req, site, principal, cors);
  if (route === '/client/services' && method === 'GET') return handleClientServices(req, site, principal, cors);   // R2: the studio's service catalog
  if (route === '/client/website-stats' && method === 'GET') return handleClientWebsiteStats(req, site, principal, cors);   // slice 8b: the portal Home's "Your website" card
  if (route === '/client/website-thumb' && method === 'GET') return handleClientWebsiteThumb(req, site, principal, cors);   // item 179: the card's picture of the site itself
  if (route === '/client/domain' && method === 'GET') return handleClientDomain(site, cors);   // builder item 194: the portal shows the domain's records and a Check button
  if (route === '/client/support' && (method === 'GET' || method === 'POST')) return handleClientSupport(req, site, principal, cors);
  if (route === '/client/faq' && method === 'GET') return handleClientFaq(req, site, principal, cors);   // service edge #5: the studio's FAQ in the portal
  if (route === '/client/kit' && method === 'GET') return (await import('./routes/client_kit.ts')).handleClientKit(req, site, principal, cors);   // builder list item 176: the hand-over kit under Help
  // builder list item 235: Ask a question, answered by AI only from what this client's portal shows them
  if (route === '/client/ask' && (method === 'GET' || method === 'POST')) return (await import('./routes/portal_ask.ts')).handleClientAsk(req, site, principal, cors);
  {
    const m = route.match(/^\/client\/ask\/([0-9a-f-]{36})\/send$/);
    if (m && method === 'POST') return (await import('./routes/portal_ask.ts')).handleClientAskSend(req, site, principal, m[1], cors);
  }
  { // builder list item 200: a fresh link to one kit file, made when the client taps it
    const m = route.match(/^\/client\/kit\/files\/([0-9a-f-]{36})$/);
    if (m && method === 'GET') return (await import('./routes/client_kit.ts')).handleClientKitFile(site, m[1], cors);
  }
  {
    let m = route.match(/^\/client\/projects\/([0-9a-f-]{36})$/);
    if (m && method === 'GET') return handleClientProject(req, site, principal, m[1], cors);
    m = route.match(/^\/client\/projects\/([0-9a-f-]{36})\/report$/);
    if (m && method === 'GET') return handleClientReport(req, site, principal, m[1], cors);
    m = route.match(/^\/client\/projects\/([0-9a-f-]{36})\/messages$/);
    if (m && (method === 'GET' || method === 'POST')) return handleClientMessages(req, site, principal, m[1], cors);
    m = route.match(/^\/client\/projects\/([0-9a-f-]{36})\/tasks\/([0-9a-f-]{36})\/done$/);
    if (m && method === 'POST') return handleClientTaskDone(req, site, principal, m[1], m[2], cors);
    m = route.match(/^\/client\/projects\/([0-9a-f-]{36})\/upload-url$/);
    if (m && method === 'POST') return handleClientUploadUrl(req, site, principal, m[1], cors);
    m = route.match(/^\/client\/projects\/([0-9a-f-]{36})\/uploads$/);
    if (m && method === 'POST') return handleClientUploadCreate(req, site, principal, m[1], cors);
    m = route.match(/^\/client\/deliverables\/([0-9a-f-]{36})\/download$/);
    if (m && method === 'GET') return handleClientDeliverableDownload(req, site, principal, m[1], cors);
    m = route.match(/^\/client\/approvals\/([0-9a-f-]{36})\/decide$/);
    if (m && method === 'POST') return handleClientApprovalDecide(req, site, principal, m[1], cors);
    // builder list item 179, part two: the website draft sent for an OK, drawn in the portal, and notes on its parts
    m = route.match(/^\/client\/approvals\/([0-9a-f-]{36})\/draft$/);
    if (m && method === 'GET') return (await import('./routes/client_drafts.ts')).handleClientDraft(req, site, principal, m[1], cors);
    m = route.match(/^\/client\/approvals\/([0-9a-f-]{36})\/notes$/);
    if (m && method === 'POST') return (await import('./routes/client_drafts.ts')).handleClientDraftNote(req, site, principal, m[1], cors);
    m = route.match(/^\/client\/surveys\/([0-9a-f-]{36})$/);
    if (m && method === 'GET') return handleClientSurvey(req, site, principal, m[1], cors);
    m = route.match(/^\/client\/surveys\/([0-9a-f-]{36})\/respond$/);
    if (m && method === 'POST') return handleClientSurveyRespond(req, site, principal, m[1], cors);
    m = route.match(/^\/client\/support\/([0-9a-f-]{36})$/);
    if (m && method === 'GET') return handleClientSupportOne(req, site, principal, m[1], cors);
    m = route.match(/^\/client\/support\/([0-9a-f-]{36})\/messages$/);
    if (m && method === 'POST') return handleClientSupportMessage(req, site, principal, m[1], cors);
  }
  // ── A7: Workspace context, members, and client-visibility shares ──
  // builder item 406: ?with= brings Home's other reads beside the context, each answered by this
  // router as its own call would be (routes/portal_open.ts)
  // builder 820: the plain frame, marked plan_ended, so the page opens only its data card
  if (planEnded && route === '/portal/context' && method === 'GET') { const r = await handlePortalContext(jwt, site, principal, cors, scopedName); if (!r.ok) return r; const b = await r.json().catch(() => null); return json(b && b.data ? { ...b, data: { ...b.data, plan_ended: true } } : { error: 'read_failed' }, b && b.data ? 200 : 502, cors); }
  if (route === '/portal/context' && method === 'GET' && new URL(req.url).searchParams.has('with')) { const { handlePortalOpen } = await import('./routes/portal_open.ts'); return handlePortalOpen(req, new URL(req.url).searchParams.get('with') || '', () => handlePortalContext(jwt, site, principal, cors, scopedName), (sub) => route_(sub, cors).catch((e) => crashAnswer(sub, e, cors)), cors); }
  if (route === '/portal/context' && method === 'GET') return handlePortalContext(jwt, site, principal, cors, scopedName);
  if (route === '/portal/feed' && method === 'GET') return handlePortalFeed(jwt, site, principal, cors, req.headers.get('x-dds-preview') === '1');
  // Final pass (Nov 8, S1): a studio asked to work with this website's owner; the owner answers
  if (/^\/portal\/studio-requests\/[0-9a-f-]{36}\/(accept|decline)$/.test(route)) {
    const { handleStudioRequests } = await import('./routes/connect_requests.ts');
    return handleStudioRequests(req, route, site, principal, cors);
  }
  if (route === '/portal/members' && method === 'GET') return handleMembersList(jwt, site, principal, cors);
  if (route === '/portal/members' && method === 'POST') return handleMemberAdd(req, jwt, site, principal, cors);
  {
    const m = route.match(/^\/portal\/members\/([0-9a-f-]{36})\/revoke$/);
    if (m && method === 'POST') return handleMemberRevoke(jwt, site, m[1], principal, cors);
    const r = route.match(/^\/portal\/members\/([0-9a-f-]{36})\/role$/);   // builder item 53: change a seat's role
    if (r && method === 'POST') return handleMemberRole(req, jwt, site, r[1], principal, cors);
  }
  // builder item 53: hand the site to a new owner (the owner, or the studio asking the owner)
  if (route === '/portal/transfer' && method === 'POST') { const { handleTransferStart } = await import('./routes/site_transfer.ts'); return handleTransferStart(req, jwt, site, principal, cors); }
  if (route === '/portal/transfer/cancel' && method === 'POST') { const { handleTransferCancel } = await import('./routes/site_transfer.ts'); return handleTransferCancel(jwt, site, principal, cors); }
  if (route === '/portal/shares' && method === 'GET') return handleSharesList(jwt, site, principal, cors);
  if (route === '/portal/shares' && method === 'POST') return handleShareSet(req, jwt, site, principal, cors);

  // ── Phase B: Developer Mode — safe presentation-layer authoring, gated by the
  //    use_developer_mode capability (operator OR developer role). Publishing,
  //    versioning, approval and isolation are unchanged — this only stores the
  //    validated/sanitized theme + CSS + HTML the developer authors.
  if (route === '/dev/files' && method === 'GET') return handleDevFiles(jwt, site, principal, cors);
  if (route === '/dev/customization' && method === 'GET') return handleDevCustomizationGet(jwt, site, principal, cors);
  if (route === '/dev/customization' && method === 'PUT') return handleDevCustomizationPut(req, jwt, site, principal, cors);
  if (route === '/dev/brand-kit' && method === 'GET') return handleBrandKitGet(jwt, site, principal, cors);      // FD-T9
  if (route === '/dev/brand-kit' && method === 'PUT') return handleBrandKitPut(req, jwt, site, principal, cors);  // FD-T9
  if (route === '/dev/brand-kit/apply' && method === 'POST') return handleBrandKitApply(jwt, site, principal, cors);  // G30: one-tap apply-brand

  // ── Phase C: the Client Relationship Center (CRM) — aggregates existing
  //    signals into one calm per-client view + relationship notes. Audience is
  //    studio-vs-client (existing principal/agency signals); reviewer is already
  //    refused. No new permission/visibility/navigation model.
  if (route === '/crm/record' && method === 'GET') return handleCrmRecord(req, jwt, site, principal, cors);
  if (route === '/crm/messages' && method === 'GET') return handleCrmMessages(req, jwt, site, principal, cors);
  if (route === '/crm/activity' && method === 'GET') return handleCrmActivity(req, jwt, site, principal, cors);   // slice 1: the record page's ONE timeline
  if (route === '/crm/search' && method === 'GET') return handleCrmSearch(req, jwt, site, principal, cors);
  if (route === '/crm/recent' && method === 'GET') return (await import('./routes/recent_records.ts')).handleRecentRecords(req, jwt, principal, cors);   // builder item 1063
  if (route === '/crm/profile' && method === 'GET') return handleCrmProfile(jwt, site, principal, cors);
  if (route === '/crm/timeline' && method === 'GET') return handleCrmTimeline(jwt, site, principal, cors);
  if (route === '/crm/notes' && method === 'GET') return handleCrmNotesList(jwt, site, principal, cors);
  if (route === '/crm/notes' && method === 'POST') return handleCrmNoteAdd(req, jwt, site, principal, cors);
  {
    const m = route.match(/^\/crm\/notes\/([0-9a-f-]{36})\/pin$/);
    if (m && method === 'POST') return handleCrmNotePin(req, jwt, site, principal, m[1], cors);
  }
  {
    const m = route.match(/^\/crm\/notes\/([0-9a-f-]{36})$/);
    if (m && method === 'DELETE') return handleCrmNoteDelete(jwt, site, principal, m[1], cors);
  }

  // ── Phase F: authed commercial routes — scheduled publish (FD-1), lead inbox
  //    (FD-2), notify client for one-tap approval (FD-3). Site-scoped via the gate.
  if (route === '/schedule' && method === 'POST') return handleScheduleCreate(req, site, principal, cors);
  if (route === '/schedule' && method === 'GET') return handleScheduleList(site, cors);
  {
    const m = route.match(/^\/schedule\/([0-9a-f-]{36})\/cancel$/);
    if (m && method === 'POST') return handleScheduleCancel(site, m[1], principal, cors);
  }
  if (route === '/forms/inbox' && method === 'GET') return handleFormInbox(site, cors, req);
  // sales item 202: email that didn't land, kept 30 days, and "This is [name], let it in" (routes/inbound_held.ts)
  if (route === '/inbox/held' && method === 'GET') return (await import('./routes/inbound_held.ts')).handleHeldList(req, site, cors);
  if (route === '/inbox/held/people' && method === 'GET') return (await import('./routes/inbound_held.ts')).handleHeldPeople(req, site, cors);
  {
    const m = route.match(/^\/inbox\/held\/([0-9a-f-]{36})\/let-in$/);
    if (m && method === 'POST') return (await import('./routes/inbound_held.ts')).handleHeldLetIn(req, site, principal, m[1], cors);
    const d = route.match(/^\/inbox\/held\/([0-9a-f-]{36})\/dismiss$/);   // sales item 357: "Not someone I know"
    if (d && method === 'POST') return (await import('./routes/inbound_held.ts')).handleHeldDismiss(site, principal, d[1], cors);
  }
  // item 147: one enquiry's attached file (a ten-minute link), and one form's own table of answers
  {
    const m = route.match(/^\/forms\/inbox\/([0-9a-f-]{36})\/files\/(\d{1,2})$/);
    if (m && method === 'GET') return handleFormFile(site, m[1], Number(m[2]), cors);
  }
  if (route === '/forms/answers' && method === 'GET') return handleFormAnswers(req, site, cors);
  {
    const m = route.match(/^\/forms\/inbox\/([0-9a-f-]{36})$/);
    if (m && method === 'POST') return handleFormStatus(req, site, m[1], cors);
    // item 203: delete an enquiry for good, with the files that came with it
    if (m && method === 'DELETE') return handleFormDelete(site, m[1], cors, principal);   // builder item 546: to Recently deleted, by whom
  }
  {
    const m = route.match(/^\/forms\/inbox\/([0-9a-f-]{36})\/reply$/);
    if (m && method === 'POST') return handleFormReply(req, jwt, site, principal, m[1], cors);
  }
  if (route === '/approve/send' && method === 'POST') return handleApproveSend(site, principal, cors);

  // ── Phase BK: Bookings (authed, site-scoped) — the owner defines services +
  //    weekly availability, and manages incoming appointments. Studio-side surface
  //    (the reviewer boundary above already refuses a client_reviewer). Dormant
  //    until migration 0099 is owner-applied (handlers degrade to "unavailable").
  if (route === '/bookings/settings' && method === 'GET') return handleBookingSettingsGet(site, cors);
  if (route === '/bookings/settings' && method === 'PUT') return handleBookingSettingsPut(req, site, principal, cors);
  if (route === '/bookings/types' && method === 'GET') return handleBookingTypesList(site, cors);
  if (route === '/bookings/types' && method === 'POST') return handleBookingTypeCreate(req, site, principal, cors);
  {
    const m = route.match(/^\/bookings\/types\/([0-9a-f-]{36})$/);
    if (m && method === 'PATCH') return handleBookingTypeUpdate(req, site, m[1], principal, cors);
    if (m && method === 'DELETE') return handleBookingTypeDelete(site, m[1], principal, cors);
  }
  {   // builder item 740: "Can be booked online" on a service of the site's own list
    const m = route.match(/^\/offerings\/([0-9a-f-]{36})\/booking$/);
    if (m && method === 'PUT') return handleOfferingBooking(req, site, m[1], principal, cors);
  }
  if (route === '/bookings/appointments' && method === 'GET') return handleBookingAppointments(req, site, cors);
  if (route === '/bookings/appointments' && method === 'POST') return handleOwnerBookingCreate(req, site, principal, cors);   // builder item 544: a booking taken by phone
  // builder item 312: the business's own Stripe, for deposits (connect and disconnect are the owner's: the route says so)
  if (route === '/bookings/stripe' && method === 'GET') return handleStripeGet(site, cors);
  if (route === '/bookings/stripe/connect' && method === 'POST') return handleStripeConnect(site, principal, cors);
  if (route === '/bookings/stripe/refresh' && method === 'POST') return handleStripeRefresh(site, cors);
  if (route === '/bookings/stripe/disconnect' && method === 'POST') return handleStripeDisconnect(site, principal, cors);
  {
    const m = route.match(/^\/bookings\/appointments\/([0-9a-f-]{36})\/(confirm|cancel|complete|no_show|move)$/);
    if (m && method === 'POST') {
      if (m[2] === 'move') return handleOwnerBookingMove(req, site, m[1], principal, cors);   // builder item 544
      if (m[2] === 'confirm') return handleBookingConfirm(site, m[1], principal, cors);
      if (m[2] === 'cancel') return handleBookingCancel(req, site, m[1], principal, cors);
      return handleBookingMark(site, m[1], m[2] as 'complete' | 'no_show', principal, cors, req);
    }
  }

  // ── Phase RV: Reviews (authed, site-scoped) — the owner moderates incoming reviews
  //    (approve / hide / reply) and invites customers to leave one. Studio-side surface
  //    (the reviewer boundary above already refuses a client_reviewer). Dormant until
  //    migration 0101 is owner-applied (handlers degrade to "unavailable"). Note: the
  //    public review page + submit are UUID-pathed (/reviews/:siteId) and matched
  //    pre-auth above; these word-pathed owner routes never collide with them.
  if (route === '/reviews' && method === 'GET') return handleReviewsList(req, site, cors);
  if (route === '/reviews/request' && method === 'POST') return handleReviewRequest(req, site, principal, cors);
  if (route === '/reviews/google-link' && method === 'POST') return handleReviewGoogleLink(req, site, principal, cors);   // item 115: the paste-once Google place id
  // builder items 545 and 378: the listing's Google reviews, which show on the site, and a reply to one (routes/google_reviews.ts)
  if (route === '/reviews/google' && method === 'GET') return handleGoogleReviewsList(req, site, principal, cors);
  {
    const g = route.match(/^\/reviews\/google\/([A-Za-z0-9_-]{4,300})\/(show|reply)$/);
    if (g && method === 'POST') return g[2] === 'show' ? handleGoogleReviewShow(req, site, g[1], cors) : handleGoogleReviewReply(req, site, g[1], principal, cors);
  }
  {
    const m = route.match(/^\/reviews\/([0-9a-f-]{36})\/(approve|hide|reply)$/);
    if (m && method === 'POST') {
      if (m[2] === 'approve') return handleReviewApprove(site, m[1], principal, cors);
      if (m[2] === 'hide') return handleReviewHide(site, m[1], principal, cors);
      return handleReviewReply(req, site, m[1], principal, cors);
    }
  }

  // ── M9.3: Business Moments (client read + dismiss; generation is operator/system) ──
  if (route === '/moments' && method === 'GET') return handleMomentsList(db, site, cors);
  {
    const m = route.match(/^\/moments\/([0-9a-f-]{36})\/dismiss$/);
    if (m && method === 'POST') return handleMomentDismiss(site, m[1], cors);
  }
  // ── M9.4: the Concierge (one host; grounded answers; prepares, never performs) ──
  if (route === '/concierge/ask' && method === 'POST') return handleConciergeAsk(req, site, cors);
  // ── M9.5A: the AI Writer (Draft verb, rung 2 — proposals only; never publishes) ──
  if (route === '/writer/generate' && method === 'POST') return handleWriterGenerate(req, site, cors);
  // ── M9.5H: snippet rewrite for the builder's "Write with AI" (returns text only; stores/publishes nothing) ──
  if (route === '/writer/rewrite' && method === 'POST') return handleWriterRewrite(req, site, cors);
  // ── M9.5B: the AI Editor (improve existing content; shares the Writer's proposal flow) ──
  if (route === '/editor/improve' && method === 'POST') return handleEditorImprove(req, site, cors);
  // ── M9.5C: the AI Reviewer (critique only; no write path to content exists) ──
  if (route === '/review/run' && method === 'POST') return handleReviewRun(req, site, cors);
  // ── M9.5D: the Brand Guardian (protects identity; findings only) ──
  if (route === '/brand/profile' && method === 'GET') return handleBrandProfileGet(db, site, cors);
  if (route === '/brand/studio' && method === 'GET') return (await import('./routes/studio_brand.ts')).handleStudioBrandGet(site, cors);   // builder list item 59: what clients see of this studio
  if (route === '/brand/profile' && method === 'PUT') return handleBrandProfilePut(req, db, site, principal, cors);
  if (route === '/brand/review' && method === 'POST') return handleBrandReviewRun(req, site, cors);
  if (route === '/brand/reports' && method === 'GET') return handleBrandReportList(db, site, cors);
  {
    const m = route.match(/^\/brand\/reports\/([0-9a-f-]{36})(\/dismiss)?$/);
    if (m && !m[2] && method === 'GET') return handleBrandReportGet(db, site, m[1], cors);
    if (m && m[2] === '/dismiss' && method === 'POST') return handleBrandReportDismiss(req, site, m[1], cors);
  }
  // ── M14: Presence Platform Services — ownership (the export) and the launch checklist ──
  if (route === '/export' && method === 'GET') return handleExport(site, principal, cors);
  if (route === '/launch' && method === 'GET') return handleLaunch(site, cors);
  // ── M12: Platform Services — the technical foundation, in plain words; changes only as approved plans ──
  // Self-serve custom domain (the caller's OWN site) — reuses the complete domain
  // core (attach → SSL → live DNS status). Reviewer boundary above already blocks
  // client_reviewers; a site owner or an operator scoped into the client reaches it.
  if (route === '/foundations/domain/lookup' && method === 'GET') return handleDomainLookup(req, site, cors);   // item 162: steps for their provider as they type
  if (route === '/foundations/domain/forward' && (method === 'POST' || method === 'DELETE')) return handleDomainForward(req, method, site, principal, cors);   // item 174: another domain sends visitors here
  // builder item 550: the records screen, for a domain whose records the studio runs
  if (route === '/foundations/records' && method === 'GET') return (await import('./routes/dns_records.ts')).handleRecordsGet(site, cors);
  if (route === '/foundations/records' && method === 'POST') return (await import('./routes/dns_records.ts')).handleRecordsWrite(req, site, principal, cors);
  // builder item 519: find and buy a domain at Name.com, and everything after it (routes/domain_shop.ts)
  if (route === '/domains/shop' || route.startsWith('/domains/shop/')) {
    const S = await import('./routes/domain_shop.ts');
    if (route === '/domains/shop' && method === 'GET') return S.handleShopSearch(req, site, principal, cors);
    if (route === '/domains/shop/mine' && method === 'GET') return S.handleShopMine(site, principal, cors);
    if (route === '/domains/shop/buy' && method === 'POST') return S.handleShopBuy(req, site, principal, cors);
    if (route === '/domains/shop/settings' && method === 'POST') return S.handleShopSettings(req, site, principal, cors);
    if (route === '/domains/shop/renew' && method === 'POST') return S.handleShopRenew(req, site, principal, cors);
    if (route === '/domains/shop/owner' && method === 'POST') return S.handleShopOwner(req, site, principal, cors);
    if (route === '/domains/shop/nameservers' && method === 'POST') return S.handleShopNameservers(req, site, principal, cors);
    if (route === '/domains/shop/auth-code' && method === 'POST') return S.handleShopAuthCode(site, principal, cors);
    if (route === '/domains/shop/forwarding' && (method === 'POST' || method === 'DELETE')) return S.handleShopForwarding(req, method, site, principal, cors);
    if (route === '/domains/shop/transfer' && method === 'POST') return S.handleShopTransfer(req, site, principal, cors);
    if (route === '/domains/shop/transfer/cancel' && method === 'POST') return S.handleShopTransferCancel(site, principal, cors);
    if (route === '/domains/shop/price' && (method === 'GET' || method === 'PUT')) return S.handleShopPrice(req, method, site, principal, cors);
    return json({ error: 'not_found', message: 'No such page.' }, 404, cors);
  }
  if (route === '/foundations/domain' && (method === 'GET' || method === 'POST' || method === 'DELETE')) {
    const r = await handleDomain(req, method, site, principal, cors);
    return r || json({ error: 'method_not_allowed' }, 405, cors);
  }
  if (route === '/foundations' && method === 'GET') return handleFoundationsGet(site, cors);
  if (route === '/foundations/prepare' && method === 'POST') return handleFoundationsPrepare(req, site, principal, cors);
  if (route === '/foundations/plans' && method === 'GET') return handleFoundationsPlans(db, site, cors);
  {
    const m = route.match(/^\/foundations\/plans\/([0-9a-f-]{36})\/decide$/);
    if (m && method === 'POST') return handleFoundationsDecide(req, site, m[1], principal, cors);
    // Nov 12 review, finding 13: the studio marks an approved plan finished
    const d = route.match(/^\/foundations\/plans\/([0-9a-f-]{36})\/done$/);
    if (d && method === 'POST') return handleFoundationsPlanDone(site, d[1], principal, cors);
  }
  // ── M11: Presence Monitor connection (read-only observation of an existing website) ──
  if (route === '/monitor/connection' && method === 'GET') return handleMonitorGet(jwt, site, cors);
  if (route === '/monitor/connection' && method === 'DELETE') return handleMonitorDisconnect(site, principal, cors);
  if (route === '/monitor/connect' && method === 'POST') return handleMonitorConnect(req, site, principal, cors);
  if (route === '/monitor/verify' && method === 'POST') return handleMonitorVerify(site, principal, cors);
  // ── M10: Business Knowledge Import (knowledge in, evidence out) ──
  if (route === '/knowledge/import' && method === 'POST') return handleKnowledgeImport(req, site, principal, cors);
  if (route === '/knowledge/docs' && method === 'GET') return handleKnowledgeList(db, site, cors);
  {
    const m = route.match(/^\/knowledge\/docs\/([0-9a-f-]{36})$/);
    if (m && method === 'DELETE') return handleKnowledgeDelete(site, m[1], principal, cors);
  }
  // ── L5.5: Industry Pack Marketplace — CUSTOMER features (per-site) ──
  if (route === '/marketplace/features' && method === 'GET') return handleMarketplaceFeatures(site, cors);
  // ── L4.0/L4.1: Connected Platform reads (connect/refresh/disconnect) ──
  if (route === '/connections' && method === 'GET') return handleConnectionsList(site, cors);
  // ── Studio audit change 9: the studio asks the client to connect their own Google
  //    (POST, scoped operator); the client's portal reads the ask (GET, their session).
  //    Before the /:key routes — "ask" is not a provider key.
  if (route === '/connections/ask' && method === 'POST') return handleConnectionAsk(req, site, principal, cors);
  if (route === '/connections/ask' && method === 'GET') return handleConnectionAskStatus(req, site, cors);
  // ── L4.3: Connected Platform WRITES — every write is an approval-gated plan ──
  {
    const m = route.match(/^\/connections\/([a-z0-9_]+)\/write(?:\/(prepare|[0-9a-f-]{36}))?(?:\/(decide|execute|rollback))?$/);
    if (m) {
      const key = m[1], seg = m[2], action = m[3];
      if (!seg && method === 'GET') return handleWriteList(site, key, cors);
      if (seg === 'prepare' && method === 'POST') return handleWritePrepare(req, site, key, principal, cors);
      if (seg && seg !== 'prepare' && action === 'decide' && method === 'POST') return handleWriteDecide(req, site, key, seg, principal, cors);
      if (seg && seg !== 'prepare' && action === 'execute' && method === 'POST') return handleWriteExecute(site, key, seg, principal, cors, new URL(req.url).searchParams.get('retry') === 'stale');   // builder item 737
      if (seg && seg !== 'prepare' && action === 'rollback' && method === 'POST') return handleWriteRollback(site, key, seg, principal, cors);
    }
  }
  // GA4 property selection: list what the connected account can read; record the pick
  {
    const m = route.match(/^\/connections\/([a-z0-9_]+)\/(properties|property)$/);
    if (m) {
      if (m[2] === 'properties' && method === 'GET') return handleConnectionProperties(site, m[1], cors);
      if (m[2] === 'property' && method === 'POST') return handleConnectionPropertySelect(req, site, m[1], principal, cors);
    }
  }
  {
    const m = route.match(/^\/connections\/([a-z0-9_]+)(\/connect|\/callback|\/refresh|\/disconnect)?$/);
    if (m) {
      if (!m[2] && method === 'GET') return handleConnectionProfile(site, m[1], cors);
      if (m[2] === '/connect' && method === 'POST') return handleConnectionConnect(req, site, m[1], principal, cors);
      if (m[2] === '/callback' && method === 'POST') return handleConnectionCallback(req, site, m[1], principal, cors);
      if (m[2] === '/refresh' && method === 'POST') return handleConnectionRefresh(site, m[1], cors);
      if (m[2] === '/disconnect' && method === 'POST') return handleConnectionDisconnect(site, m[1], principal, cors);
    }
  }
  // ── Builder list item 58: the monthly report email to this client (ops/monthly_report.ts) ──
  if (route === '/report/monthly' && method === 'GET') return (await import('./ops/monthly_report.ts')).handleReportGet(site, principal, cors);
  if (route === '/report/monthly' && method === 'PUT') return (await import('./ops/monthly_report.ts')).handleReportPut(req, site, principal, cors);
  if (route === '/report/monthly/preview' && method === 'POST') return (await import('./ops/monthly_report.ts')).handleReportPreview(site, principal, cors);
  if (route === '/report/monthly/pdf' && method === 'GET') return (await import('./ops/monthly_report.ts')).handleReportPdf(site, cors);   // item 184
  // ── AN-1: Analytics — plain-English understanding composed from stored signals
  //    (no new engine, no new AI, no fabricated numbers). Site-scoped surfaces.
  // Slice 8: the Business dashboard summary (analytics.html's two-band board)
  if (route === '/analytics/dashboard' && method === 'GET') return handleAnalyticsDashboard(req, site, cors, principal);
  // builder item 374: the AI tools, search engines and other robots that read the site last week,
  // and the addresses asked for that it doesn't have, from the host's counts (read at most daily)
  if (route === '/analytics/robots' && method === 'GET') return handleHostReads(site, cors);

  // ── M9.5E: the Growth Coach (observes, plans, prepares; never executes) ──
  if (route === '/coach/run' && method === 'POST') return handleCoachRun(site, cors);
  if (route === '/coach/health' && method === 'GET') return handleCoachHealth(site, cors);       // PT-6 Business Health Coach
  if (route === '/coach/journey' && method === 'GET') return handleCoachJourney(site, cors);     // PT-7 Customer Timeline
  if (route === '/coach/opportunities' && method === 'GET') return handleCoachList(db, site, cors);
  {
    const m = route.match(/^\/coach\/opportunities\/([0-9a-f-]{36})\/decide$/);
    if (m && method === 'POST') return handleCoachDecide(req, site, m[1], cors);
  }
  if (route === '/review/reports' && method === 'GET') return handleReviewList(db, site, cors);
  {
    const m = route.match(/^\/review\/reports\/([0-9a-f-]{36})(\/dismiss)?$/);
    if (m && !m[2] && method === 'GET') return handleReviewGet(db, site, m[1], cors);
    if (m && m[2] === '/dismiss' && method === 'POST') return handleReviewDismiss(req, site, m[1], cors);
  }
  if (route === '/writer/drafts' && method === 'GET') return handleWriterList(db, site, cors);
  {
    const m = route.match(/^\/writer\/drafts\/([0-9a-f-]{36})(\/accept|\/discard)?$/);
    if (m && !m[2] && method === 'GET') return handleWriterGet(db, site, m[1], cors);
    if (m && m[2] === '/accept' && method === 'POST') return handleWriterAccept(req, site, m[1], principal, cors);
    if (m && m[2] === '/discard' && method === 'POST') return handleWriterDiscard(site, m[1], cors);
  }
  if (route === '/media' && method === 'GET') return handleMediaList(site, cors, req.url);
  if (route === '/location' && (method === 'GET' || method === 'PUT')) { const r = await handleLocation(req, db, site, principal, cors); if (r) return r; }
  if (route === '/settings' && (method === 'GET' || method === 'PUT')) { const r = await handleSettings(req, db, site, principal, cors); if (r) return r; }
  // ── Wave-1 G7: page operations on the settings.pages model (duplicate = a
  //    create-with-source over the ONE pages store; refs = delete-awareness) ──
  if (route === '/pages/duplicate' && method === 'POST') return handlePageDuplicate(req, db, site, principal, cors);
  // builder list item 216: the ready-made pages by what each is for, and a page saved to the studio landing here
  if (route === '/pages/ready' && method === 'GET') return handleReadyPages(site, cors);
  if (route === '/pages/from-saved' && method === 'POST') return handlePageFromSaved(req, site, principal, cors);   // the studio's alone: the route checks, not a seat
  if (route === '/pages/refs' && method === 'GET') return handlePageRefs(req, site, cors);
  if (route === '/pages/deleted' && method === 'GET') return handleDeletedPages(site, cors);   // item 154: pages deleted in the last 30 days
  { const dm = route.match(/^\/pages\/deleted\/([0-9a-f-]{36})\/restore$/); if (dm && method === 'POST') return handleDeletedPageRestore(req, db, site, principal, dm[1], cors); }
  if (route === '/posts/deleted' && method === 'GET') return handleDeletedPosts(site, cors);   // builder item 921: the same for posts, and one row of any list back
  { const im = route.match(/^\/(offerings|testimonials|faqs|posts)\/([0-9a-f-]{36})\/restore$/); if (im && method === 'POST') return handleItemRestore(req, db, site, principal, im[1], im[2], cors); }
  // items 48 and 120: a page's password (only the key made from it is kept)
  if (route === '/page-locks' && method === 'POST') return handlePageLockCreate(req, site, principal, cors);
  if (route === '/page-locks' && method === 'GET') return handlePageLockList(site, cors);
  if (route === '/blocks/suggested' && method === 'GET') return handleBlockSuggestions(site, cors);   // FD-T4 vertical presets
  {   // builder list items 40 and 160: one post live (or off) on its own, and the email it becomes
    const bm = route.match(/^\/posts\/([0-9a-f-]{36})\/(publish|unpublish|email-draft)$/);
    if (bm && bm[2] === 'publish' && method === 'POST') return handlePostPublish(site, principal, bm[1], cors);
    if (bm && bm[2] === 'unpublish' && method === 'POST') return handlePostUnpublish(site, principal, bm[1], cors);
    if (bm && bm[2] === 'email-draft' && method === 'GET') return handlePostEmailDraft(site, bm[1], cors);
  }
  {
    const m = route.match(/^\/(offerings|testimonials|faqs|posts)(?:\/([0-9a-f-]{36}))?$/);
    if (m && m[1] in (await import('./routes/content.ts')).SPECS) { const r = await handleCollection(req, db, site, principal, m[1], m[2] ?? null, cors); if (r) return r; }
  }

  return json({ error: 'not_found', message: `No route for ${method} ${route}.` }, 404, cors);
}
