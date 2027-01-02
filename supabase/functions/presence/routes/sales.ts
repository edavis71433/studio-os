// ── Sales & Customer Lifecycle routes (Presence CMS Phase 2, P2-C) ───────────
// One coherent /sales/* resource surface (NOT the legacy 185-route RPC shape):
//   contacts · deals(+stage) · proposals(+send/decide) · contracts(+send/sign)
//   · convert. Every query is site_id-scoped (tenant isolation); send/decide/
//   sign/convert are idempotent. Convert bridges to the existing, idempotent
//   provisionForSignup — no second provisioning path, no legacy data.
import { linkKey, signedWithAny } from '../../_shared/link_keys.ts';   // builder item 394: each kind of link has its own key
import { appBase } from '../../_shared/app_url.ts';   // builder item 388: every link starts at the app's address
import { json } from '../../_shared/http.ts';
import { mustRows, ReadFailed, svc, svcCount, svcPages, readAll } from '../lib/db.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { sendEmail, findClientByEmail, createAuthUser, createContactAndClient, deleteAuthUser, generateSetPasswordLink, validEmail, undoCustomerAccount, type SendResult } from '../commerce/account.ts';
import { mintSignInLink } from '../lib/workspace.ts';
import { holdsSite } from '../lib/workspace.ts';   // sales item 293: is the one looking at a link the studio itself
import { provisionForSignup, provisionCode, provisionWords } from '../commerce/provision.ts';   // Dec 19 2026: a failed provision names its step
import { rateAllow, clientIp, tooMany } from '../lib/ratelimit.ts';
import { studioMember } from '../agency/auth.ts';
import { roomOf, roomFullMessage, studioList, addsToRoom } from '../lib/site_room.ts';
import { isCustomerOfStudio, claimPortfolioSite, requestConnection } from '../lib/connect_requests.ts';
import { ensureProjectForDeal } from '../lib/deal_handoff.ts';
import { ensureBridge, linksForCustomer, emailOperator, tickChecklistForDeal, ownerReplyTo, type Link } from '../lib/service_bridge.ts';
import { loadEmailBrand, EMAIL_BRAND_DEFAULT, emailBand, emailFacts } from '../lib/email_brand.ts';
import { applyPlaceholders, buildPlaceholderValues, depositSplit, formatLongDate } from '../lib/doc_placeholders.ts';
import { raiseNotice, raiseNoticeAgain, clearNotice, clearNoticePrefix, dealFollowupPeriodPrefix, dealFollowupLegacyPeriod, dealTaskPeriodPrefix, nextStepPeriodPrefix, raiseNoticeDetailed } from '../lib/notice.ts';
import { moveDeal } from '../lib/deal_move.ts';   // sales item 582
import { askTwice, saveTheirs, tellOnce, untoldAnswer } from '../lib/their_answer.ts';
import { idFrom } from '../lib/one_time_id.ts';
import { stripeConfigured, createServicePaymentLink, createServiceRetainerLink, deactivatePaymentLink, cancelSubscription } from '../commerce/stripe.ts';
import { CHANGED_WHILE_SENDING, firstLineId, keepPayLink, payWords, sameLink, stampFirstSent } from '../lib/pay_link.ts';
import { typedNote } from '../lib/invoice_note.ts';   // sales item 438
import { shouldAskReminders } from '../lib/reminder_ask.ts';   // sales item 166
import { wroteJustNow } from '../lib/reminder_once.ts';
import { cleanLines } from '../lib/invoice_changes.ts';   // sales item 170
import { centsSent, amountSays, pricingSays, MOST_CENTS } from '../lib/amount.ts';   // builder item 996
import { withTax, taxOn, taxRate, isTaxLine, NO_RATE, RATE_MOVED } from '../lib/invoice_tax.ts';   // builder item 839
import { studioTaxRate } from '../lib/tax_rate.ts';
import { missingColumnSignal } from '../lib/inbound_email.ts';   // sales item 238: only a missing column drops a plan's switch
import { moneyState, moneyBuckets, invoiceNotSent, SENT_INVOICE_FILTER, partsCentsById } from '../lib/money_state.ts';
import { studioDay, studioZone } from '../lib/studio_clock.ts';   // sales item 152
import { signedFacts, signedWords } from '../lib/signed_time.ts';
import { dealInTrash, heldReminders, remindersOn } from '../lib/reminders_go.ts';   // builder item 750
import { todayIn } from '../lib/special_dates.ts';   // Dec 13 2026 review: the studio's day, the one helper
import { ownStripeRefused, OWN_STRIPE_MESSAGE } from '../commerce/own_stripe.ts';   // sales item 149
import { buildMyTasks, MY_TASKS_MAX } from '../lib/my_tasks.ts';
import { revenueByMonth, moneyInMonths, dealsByStage, wonAndLost, enquiriesBySource, overdueInvoices, OPEN_STAGES as REPORT_OPEN_STAGES } from '../lib/sales_reports.ts';
import { RETURNED_SELECT, returnedPayments } from '../lib/money_returns.ts';   // sales items 126, 127
import { isDay } from '../lib/special_dates.ts';   // builder item 954: the date asked for at Start building
import { normalizeViews, normalizeViewList, isViewList } from '../lib/saved_views.ts';
import { readReservedJsonOrThrow, readReservedJson, writeReservedJson, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { normalizeGoalAi, goalProgress } from '../lib/sales_ai.ts';
import { normalizeStageNames, stageLabels, loadStageLabels, forgetStageLabels, renameMovedTo, DEFAULT_STAGE_LABEL, normalizeStageChances, stageChances, loadStageChances, forgetStageChances, expectedValue, DEFAULT_STAGE_CHANCE } from '../lib/stage_names.ts';
import { validateRetainerInput, mergeRetainerState, retainerSubscriptionIds, type RetainerState } from '../commerce/retainers.ts';
import { leftToBill, taxOnTop, billedGroups, moneyBackWords, reuseDecision, retainerPaid, retainerPayments, linesFromProposal } from '../lib/invoice_billing.ts';   // sales items 107, 108, 81, 120, 220, 343
import { editionFor } from '../commerce/catalog.ts';
import type { PlanKey } from '../commerce/catalog.ts';
import { hmacHex, timingSafeEqual } from '../../_shared/hmac.ts';
import { signDocToken, readDocToken, lastingRecord, renderDocument, invoiceNo, dayLabel, type DocKind } from '../lib/documents.ts';
// sales item 82: the same documents as real PDFs. lib/doc_pdf.ts is asked for where one is made: 30 kB the jobs would read for nothing
import { docContextFor } from '../lib/doc_context.ts';   // sales item 81: from, billed to, dates, part payments
import { declineReason, declineWords, validSignerEmail, maskEmail, agreementHtml } from '../lib/agreement_layout.ts';   // sales item 88
import { partsIntoAgreement, planIntoAgreement } from '../lib/agreement_words.ts';   // sales items 106, 349
import { normalizeSchedule, offeredSchedule, payAll, scheduleView, signingPart, partsAtSigning, isPlanPart, type SchedulePart } from '../lib/proposal_schedule.ts';   // sales items 106, 349
import { readPage, checkChoice, defaultChoice, lineItemsFor, withChosen, choiceWords, hasChoices, linesWithPlan } from '../lib/proposal_page.ts';   // sales item 178; 329: a page's plan
import { pageForView } from './proposal_pages.ts';   // sales item 178: the page, with its cover photo's link
import {
  canTransition, undoLostAllowed, isStage, normalizeLineItems, canDecideProposal, contractHash,
  canSignContract, convertOutcome, clampLimit, type Stage,
  buildPaymentSchedule, depositBalanceStages, equalInstallmentStages, type StageInput,
  summarizePipeline, ALL_TIME_WINDOW_DAYS, nextStepStaleAfter, DEAL_WORTH_INVOICES,
  splitLineItems, packLineItems, normalizeProposalMeta, proposalTotals, computeProposalTotals, subtotalOf, type ProposalMeta, acceptedValueCents, agreedValue, agreedProposals, extraSentAt, proposalForAgreement, normalizeRecurring,
  currentProposal, linkedProposal, flowSignGate, stageAfterSignature, callerToday, callerOffsetMinutes,
} from '../lib/sales_lifecycle.ts';
import { agreementFigures, billedSinceDraft, coversWorkAfter, proposalsOfAgreement, recordedCovers, proposalsToAgree, toAgree, type AgreementPlan, paymentPlanOf } from '../lib/agreement_covers.ts';   // sales item 373
import {
  isDealActivityKind, isTalkKind, TALK_KINDS, activityNeedsBody, cleanActivityBody, normalizeOccurredAt,
  buildActivityDetail, mergeDealTimeline, lastContactedAt, type DealActivityKind,
  markMine, dealChanges,   // sales items 186 and 191
} from '../crm/deal_activity.ts';
import { seatCan } from '../lib/site_roles.ts';
import { ROLE_REFUSED } from '../lib/member_gate.ts';
import { composeContactDetail } from '../crm/contact_detail.ts';
import { normalizeFieldDefs, normalizeFieldValues, applyFieldValues, type CustomFieldDef } from '../crm/custom_fields.ts';
import { findPossibleDuplicates, phoneKey, sameName } from '../crm/dedupe.ts';
import { normalizeFoundVia } from '../lib/found_via.ts';   // sales review item 69: "How did they find you?"
import { stageNotes, normalizeStageNotes, withStageNote, isNoteStage, STAGE_NOTE_DEFAULTS } from '../lib/stage_notes.ts';   // item 124: what to do now at each stage
import { missingInsertColumns } from '../lib/inbound_email.ts';
import { summarizeAttachments, attachmentWarning, duplicateHints, listSentence } from '../crm/contact_links.ts';
import { cutAtWord } from '../lib/cut_words.ts';   // sales item 482
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { emailConfirmed } from '../../_shared/auth.ts';   // builder item 487: the invite's door needs a confirmed sign-in
import { UUID_RE } from '../lib/uuid.ts';
import { teamOf, isMine, mineFilter, ownerToSet, type Team } from '../lib/team_owner.ts';   // item 37: owners and Mine
import { readCloseDates, isWonDeal, closedLately, wonByMonth, recentWins } from '../lib/deal_closes.ts';
import { dealsAtWorth } from '../lib/deal_worth.ts';   // sales item 493
import { cleanRounds, roundsUsed, roundsLine } from '../lib/revision_rounds.ts';   // sales item 179
import { reopenEnquiry } from '../lib/enquiry_state.ts';
import { agreementOut, agreementTakenBack, agreementWentOut, saysItIsOut } from '../lib/accepted_notice.ts';   // sales item 399
import { workDoneAt } from '../lib/parts_later.ts';   // sales item 400
import { normEmail, emailMatch, isUniqueViolation } from '../lib/contact_email.ts';   // item 110 (K1): one person, one email, whatever its capitals
import { contactMoreFrom, cleanTag, CONTACT_MORE_COLS } from '../lib/contact_fields.ts';   // item 89: address, job title, second phone, tags
import { letterPattern } from '../../_shared/letters.ts';   // sales item 413
import { phoneDigits } from '../lib/record_search.ts';   // sales item 192: a phone number by its digits in the Contacts box
import { cleanNoteText, GOOD_TO_KNOW_MAX } from '../lib/sales_ai.ts';   // sales item 211: Good to know about them
import { normalizeListFilters, quietCutoff, contactedContactIds, owingContactIds, keepIds, type ListFilters } from '../lib/list_filters.ts';   // item 90: field filters
import { lazyRoutes } from '../lib/lazy.ts';
import { CONTACT_FIELDS_NAME, loadContactFieldDefs, contactIn, newContactRow, importIncoming } from '../lib/contact_row.ts';   // item 122: one cleaning for the add form and a whole-file import
import { clientBook, namesAnother, othersNamed, type ClientBook } from '../lib/client_book.ts';   // sales item 544: whose names these are
import { blanksBack, putTogether, titleNamesNobody, wordsOf, type Theirs } from '../lib/template_words.ts';
import { clientWorkName, proposalHeadline, signedName, withWork } from '../lib/client_words.ts';   // sales item 273: what a client reads for the work, never the deal's title
import { publicBase } from '../../_shared/public_base.ts';
import { asKept } from '../../_shared/half_emoji.ts';
import type { NextFacts, NextStep } from '../lib/next_step.ts';   // round ten, builder items 807 and 812: a client's one next job. Its rules load with a deal's page: the 15-minute job reads this file for its repeat invoices
// item 86: imports that update and can be undone. They load with the first row that carries an import's id, before anything is
// written (builder item 761): the 15-minute job reads this file for its repeat invoices, and no chore imports anybody.
const { liveImport, importUpdate, noteImportRow } = lazyRoutes(() => import('./contacts_more.ts'));

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;                       // expected_close: ISO date only
const CONVERT_PLANS = new Set(['presence', 'cms_only', 'business_os_only', 'presence_monitor', 'presence_managed']);
const pickPlan = (p: unknown): PlanKey => (typeof p === 'string' && CONVERT_PLANS.has(p) ? p : 'presence') as PlanKey;
const clean = (s: unknown, max = 500) => String(s ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
const nowIso = () => new Date().toISOString();
// The studio's services catalog lives as ONE reserved template row (kind=proposal,
// this sentinel name) so it reuses the existing site-scoped, deny-all, function-
// mediated sales-templates store with NO new migration. Hidden from the template list.
const SERVICES_CATALOG_NAME = '__services_catalog__';
// The site's contact custom-field DEFINITIONS: CONTACT_FIELDS_NAME and loadContactFieldDefs
// live in lib/contact_row.ts (item 122), beside the cleaning an import shares with the add form.
// the reserved store's rows (lib/reserved_store.ts) never show as templates either
const NOT_RESERVED_STORE = Object.values(RESERVED_NAMES).map((n) => `&name=neq.${encodeURIComponent(n)}`).join('');
/** Every Studio OS settings row is named __like_this__; no template may be. */
export const isReservedName = (n: unknown) => /^__.*__$/.test(String(n ?? '').trim());
// A machine marker older presence_contacts rows still carry in their notes: it said
// "auto-connect this email to this studio the moment they self-serve sign up". Builder
// item 199 (Nov 15 2026) closed self-serve sign-up and took that join with it (it
// trusted an email nobody had proved), so nothing writes or reads the marker for a
// join any more; crm.ts only keeps it out of the notes it shows.
import { CONNECT_INTENT_TAG } from '../lib/connect_intent.ts';
export { CONNECT_INTENT_TAG } from '../lib/connect_intent.ts';   // builder item 505: its own small file
const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
export const actorOf = (p: Principal) => ({ actor: p.email || p.userId || 'system', actor_kind: p.kind });
const siteUrl = () => appBase();
export const fnBase = publicBase;   // builder item 549: a document's links name the server's public address
/** Where a Document of Record OPENS: the doc.html viewer on OUR origin — never
 *  the raw edge-function URL. Supabase's default *.supabase.co domain rewrites
 *  GET text/html responses to text/plain, so a direct link to the server-
 *  rendered /sales/doc/<token> route shows raw HTML source in a browser.
 *  doc.html fetches that same route and renders it. Same app address every
 *  emailed absolute link uses (appBase(), builder item 388). The GET route itself stays — the viewer
 *  (and any previously emailed direct link) still hits it. */
export function docViewerUrl(token: string): string { return `${siteUrl()}/doc.html?t=${encodeURIComponent(token)}`; }

// ── signed accept/sign links (reuse the house HMAC idiom; new sales scope) ──
// Builder item 394: the key for proposal, agreement, estimate and document links, its own
// (_shared/link_keys.ts), never the scheduler's secret; links signed before still open.
export function linkSecret(): string | null {
  return linkKey('sales') || null;
}
function b64url(s: string): string { return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64url(s: string): string { const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : ''; return atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad); }
// Three token kinds share one signature: `proposal` and `contract` name ONE
// document (the links sent before Oct 2026 — they keep working); `flow` names
// the DEAL, so one link carries choose → sign → pay and the page reads whatever
// the deal currently has (benchmark 2026-10, item 5). `estimate` (item 47) names
// ONE estimate, whose page is its own (routes/estimates.ts).
export type SalesTokenKind = 'proposal' | 'contract' | 'flow' | 'estimate';
export async function signSalesToken(payload: { t: SalesTokenKind; id: string; site_id: string; exp: number; p?: string }, secret: string): Promise<string> {
  const body = b64url(JSON.stringify(payload));
  return `${body}.${await hmacHex(secret, body)}`;
}
export async function verifySalesToken(token: string, secret: string, nowSec: number): Promise<{ t: SalesTokenKind; id: string; site_id: string; exp: number; p?: string } | null> {
  const parts = String(token || '').split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  if (!(await signedWithAny('sales', secret, async (k) => timingSafeEqual(parts[1], await hmacHex(k, parts[0]))))) return null;
  let p: any; try { p = JSON.parse(unb64url(parts[0])); } catch { return null; }
  if (!p || (p.t !== 'proposal' && p.t !== 'contract' && p.t !== 'flow' && p.t !== 'estimate') || !UUID_RE.test(p.id || '') || !UUID_RE.test(p.site_id || '') || typeof p.exp !== 'number') return null;
  if (p.exp < nowSec) return null;
  if (p.p !== undefined && (p.t !== 'flow' || !UUID_RE.test(String(p.p)))) return null;   // sales item 320: the proposal a flow link was sent for
  return p;
}
/** The ONE client link for a deal: sign.html with a deal-bound `flow` token.
 *  Every send (proposal, agreement, or both at once) and every reminder mints
 *  this same URL, so the client only ever holds one link. Null when no signing secret is configured.
 *  It lasts 32 days: a proposal is good to the end of the studio's 30th day (markProposalSent), up to 25
 *  hours past the minute it was sent, and at 30 days to the minute its link died first (sales item 422).
 *  Sales item 320: a link made for a proposal also names it (`p`), so it opens the proposal it was
 *  sent for even when the deal already has an older accepted one (lib/sales_lifecycle.ts linkedProposal). */
export const FLOW_TTL_SEC = 32 * 86400;   // an estimate's own link lasts as long (routes/estimates.ts)
export async function flowLink(siteId: string, dealId: string, proposalId?: string | null): Promise<string | null> {
  const secret = linkSecret();
  if (!secret || !UUID_RE.test(dealId || '')) return null;
  const token = await signSalesToken({ t: 'flow', id: dealId, site_id: siteId, exp: Math.floor(Date.now() / 1000) + FLOW_TTL_SEC, ...(UUID_RE.test(String(proposalId || '')) ? { p: String(proposalId) } : {}) }, secret);
  return `${siteUrl()}/sign.html?t=${token}`;
}
/** Does this token reach this document? A document token must name the document
 *  itself; a flow token must name the document's deal. Anything else: no. */
function tokenCovers(tok: { t: string; id: string }, kind: 'proposal' | 'contract', docId: string, dealId: unknown): boolean {
  if (tok.t === kind) return tok.id === docId;
  if (tok.t === 'flow') return typeof dealId === 'string' && tok.id === dealId;
  return false;
}
/** The deal's CURRENT documents as the client should see them: the newest
 *  proposal that was actually sent and not superseded (an accepted one wins),
 *  and the newest agreement that is out or signed. Drafts never show — a client
 *  sees only what the studio sent. `contract_pending` says a draft exists, so the
 *  page can say "your studio is preparing the agreement" instead of nothing. */
async function flowDocuments(siteId: string, dealId: string, linkedId?: string, keepEarlier = false): Promise<{ proposal: any | null; proposal_pending: boolean; contract: any | null; contract_pending: boolean; contract_withdrawn: boolean; since: string | null; extra: boolean }> {
  // EVERY live proposal row (drafts and superseded versions included): the pure
  // currentProposal() decides which one the client sees — and whether the deal
  // is between versions (Revise → v1 superseded, v2 still a draft), which must
  // read as PENDING, never as "no proposal". first_viewed_at/expires_at land
  // with migration 0107 — same tolerant read as the public view.
  // sales item 88: sent_at and version too, for the page's "Prepared … · Version 2" line
  // sales item 178: the proposal's page (0316); before it, the read without it
  // sales item 330: decided_at too, the cutoff for an accepted proposal from before sent_at was kept
  let pr = await svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&select=id,title,line_items,subtotal_cents,currency,terms,status,decided_at,first_viewed_at,expires_at,sent_at,version,page&order=created_at.desc&limit=20`);
  if (!pr.ok) pr = await svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&select=id,title,line_items,subtotal_cents,currency,terms,status,decided_at,first_viewed_at,expires_at,sent_at,version&order=created_at.desc&limit=20`);
  if (!pr.ok) pr = await svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&select=id,title,line_items,subtotal_cents,currency,terms,status&order=created_at.desc&limit=20`);
  const { proposal, pending } = linkedProposal<any>(rows(pr), linkedId);   // sales item 320: the one this link was sent for, else the deal's current one
  // sales item 88: the studio's countersignature lands with 0176 — tolerant read before it
  let cr = await svc(`presence_contracts?deal_id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&select=id,title,body,content_hash,status,signed_at,signer_name,signer_email,countersigned_name,countersigned_title,countersigned_at,sent_at,created_at,terms_snapshot&order=created_at.desc&limit=20`);
  if (!cr.ok) cr = await svc(`presence_contracts?deal_id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&select=id,title,body,content_hash,status,signed_at,signer_name,signer_email,sent_at,created_at,terms_snapshot&order=created_at.desc&limit=20`);
  const all = rows(cr);
  // sales item 330 (Dec 12 live check): accepting a new proposal on a deal whose agreement was already signed took
  // the client to that old agreement, with Pay next (and before the answer, Sign read as done). An agreement signed
  // before the proposal shown was sent (sent_at is set once, at the first send), and everything made before it, was
  // for earlier work: the page goes on to this proposal's own agreement (on its way, out to sign, or taken back)
  // and its own deposit (`since`). A deal closed as Not a fit keeps showing the one they signed (keepEarlier, 182).
  const ms = (v: unknown) => Date.parse(String(v || ''));
  const st = proposal?.status;
  const sentAt = !keepEarlier && (st === 'accepted' || st === 'sent') ? ms(proposal.sent_at || (st === 'accepted' ? proposal.decided_at : '')) : NaN;
  const before = Number.isFinite(sentAt) ? all.filter((c) => c.status === 'signed' && ms(c.signed_at) < sentAt) : [];
  const earlier = before.length ? Math.max(...before.map((c) => ms(c.signed_at))) : NaN;
  // sales item 371: on a proposal's own link, for one sent as an extra to work already agreed, the agreements sent
  // (signed or taken back) before it went out were for that work: the page goes on to its own agreement, never the
  // first one, and to its own deposit (`since`). The deal's own link, an agreement's email, shows as it did.
  const extraAt = !keepEarlier && linkedId ? ms(extraSentAt(rows(pr), proposal)) : NaN;
  const cons0 = Number.isFinite(earlier) ? all.filter((c) => !(ms(c.created_at) <= earlier)) : all;
  // …and a draft is its own only when it says it covers this proposal, or, saying nothing, was written since: the first
  // job's agreement, never sent, read as "The agreement is on its way" on the extra's page
  const ownDraft = (c: any) => recordedCovers(c).length ? proposalsOfAgreement<any>(rows(pr), c).some((p) => String(p.id) === String(proposal?.id)) : ms(c.created_at) >= extraAt;
  const cons = Number.isFinite(extraAt) ? cons0.filter((c) => c.status === 'draft' ? ownDraft(c) : !(ms(c.sent_at || c.signed_at || c.created_at) < extraAt)) : cons0;
  const cut = Math.max(Number.isFinite(earlier) ? earlier : -Infinity, Number.isFinite(extraAt) ? extraAt : -Infinity);
  const contract = cons.find((c) => c.status === 'signed') || cons.find((c) => c.status === 'sent') || null;
  // sales item 181: the one they had was taken back to be updated (and no new draft yet)
  const contract_pending = !contract && cons.some((c) => c.status === 'draft');
  return { proposal, proposal_pending: pending, contract, contract_pending, contract_withdrawn: !contract && !contract_pending && cons.some((c) => c.status === 'voided'), since: Number.isFinite(cut) ? new Date(cut).toISOString() : null, extra: Number.isFinite(extraAt) };
}

/** Mint a URL to the branded, printable Document of Record for an artifact. The
 *  page is server-rendered by handleSalesDocument (a signed `doc` token, site_id
 *  inside it) and saved as PDF via the browser. 90-day exp: an emailed copy is a
 *  keepable record, so it outlives the 30-day accept/sign links. Null when no
 *  signing secret is configured. */
async function docLink(kind: DocKind, id: string, siteId: string, emailed = true): Promise<string | null> {
  const secret = linkSecret();
  if (!secret) return null;
  // e: 1 = this copy went out in an email, so opening it is the client opening it (item 69)
  const token = await signDocToken({ t: 'doc', k: kind, id, site_id: siteId, exp: Math.floor(Date.now() / 1000) + 90 * 86400, ...(emailed ? { e: 1 } : {}) }, secret);
  return docViewerUrl(token);
}
/** The same emailed-copy link, for the receipt a recorded payment sends (routes/invoice_payments.ts). */
export const docLinkFor = docLink;

// ── deal events (sales audit) + provenance mirror ──
export async function dealEvent(siteId: string, dealId: string, kind: string, principal: Principal, extra: Record<string, unknown> = {}): Promise<boolean> {
  const { actor, actor_kind } = actorOf(principal);
  return await svc('presence_deal_events', { method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ deal_id: dealId, site_id: siteId, kind, actor, actor_kind, ...extra }) }).then((r) => r.ok, () => false);
}

/** Item 69 ("did they open it?"): the first time the client opens a document's
 *  page, the deal says so — "They opened your proposal". The conditional stamp is
 *  the once-guard: only the request that sets first_viewed_at writes the line, so
 *  reloads and a second tab add nothing. Proposals have had the column since 0107;
 *  agreements and invoices get it in 0144 (before that the stamp fails and nothing
 *  is written). Never throws. */
const OPEN_SYS: Principal = { kind: 'public', userId: 'client-link', tenantId: null, role: null, email: null, jwt: null, requestId: 'doc-open' } as Principal;
export async function firstOpen(table: 'presence_proposals' | 'presence_contracts' | 'presence_invoices' | 'presence_estimates', id: string, siteId: string, dealId: unknown, what: 'proposal' | 'agreement' | 'invoice' | 'deposit' | 'estimate'): Promise<void> {
  try {
    if (!UUID_RE.test(String(id || ''))) return;
    const r = await svc(`${table}?id=eq.${id}&site_id=eq.${siteId}&first_viewed_at=is.null`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ first_viewed_at: nowIso() }) });
    if (!r.ok || !rows(r)[0] || !UUID_RE.test(String(dealId || ''))) return;
    await dealEvent(siteId, String(dealId), 'doc_opened', OPEN_SYS, { detail: { what, doc_id: id } });
  } catch { /* an open is a nicety */ }
}

/** Sales item 293: the studio opening its own link to look isn't the client opening it. The owner's
 *  own visit wrote "They opened your proposal" on the deal and Opened in Documents. The page sends the
 *  signed-in person's token when this browser has one (x-dds-user-jwt); it counts as the studio only
 *  when that sign-in is the link's business: its owner, or a seat there (lib/workspace.ts holdsSite; a
 *  client's sign-in reads only its own business). Never throws: anything else is the client, as before. */
export async function studioLooks(req: Request, siteId: string): Promise<boolean> {
  const jwt = String(req.headers.get('x-dds-user-jwt') || '').trim();
  if (!jwt || jwt.length > 8192 || !UUID_RE.test(String(siteId || ''))) return false;
  return await holdsSite(jwt, siteId);
}

/** Sales item 184: where a signature, an accept or an approval came from, the internet address and
 *  the browser, kept privately with it (presence_sign_evidence, APPLY-0290: no policy, so only the
 *  server reads it) for the certificate. Once per document. Best-effort: the yes already stands. */
export async function keepEvidence(siteId: string, dealId: unknown, kind: 'contract' | 'proposal' | 'estimate', docId: string, name: string, req: Request): Promise<void> {
  if (!UUID_RE.test(String(dealId || '')) || !UUID_RE.test(docId)) return;
  // sales item 240: the address the host reports (lib/host_ip.ts), never the first entry of x-forwarded-for, which the signer's software can write
  const ip = (await import('../lib/host_ip.ts')).hostIp(req) || 'unknown';
  const row = { site_id: siteId, deal_id: String(dealId), doc_kind: kind, doc_id: docId, signer_name: clean(name, 120), ip: clean(ip, 64), user_agent: clean(req.headers.get('user-agent'), 400) };
  for (let i = 0; i < 2; i++) {
    const r = await svc('presence_sign_evidence?on_conflict=doc_kind,doc_id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(row) }).catch(() => ({ ok: false }));
    if (r.ok) return;
  }
  console.warn(`[sign-evidence] not kept for ${kind} ${docId}`);
}
/** The evidence kept with one document, for its certificate (never sent to a page as data). */
export async function evidenceFor(siteId: string, kind: 'contract' | 'proposal' | 'estimate', docId: string): Promise<{ ip: string; user_agent: string } | null> {
  if (!UUID_RE.test(docId)) return null;
  const r = await svc(`presence_sign_evidence?doc_kind=eq.${kind}&doc_id=eq.${docId}&site_id=eq.${siteId}&select=ip,user_agent&limit=1`).catch(() => null);
  const e = r && r.ok ? rows(r)[0] : null;
  return e ? { ip: String(e.ip || ''), user_agent: String(e.user_agent || '') } : null;
}
/** A history line Studio OS writes on the deal for its documents: a kind='note' row whose detail
 *  carries `change` (no new deal-event kind, as sales item 191), read by dealChangeLine. */
export async function docChangeLine(siteId: string, dealId: string, principal: Principal, detail: Record<string, unknown>): Promise<void> {
  await dealEvent(siteId, dealId, 'note', principal, { detail });
}
/** Sales item 182: closing a deal as Not a fit takes back what is still out on it. A proposal or an
 *  estimate waiting for an answer reads Withdrawn and an agreement waiting to be signed is taken
 *  back (voided), so no client link can say yes to a closed deal. Money is the studio's: an unpaid
 *  deposit is voided only when they say so (the page asks). Returns how many of each. */
export async function withdrawOpenDocs(siteId: string, dealId: string, principal: Principal, why: 'not_a_fit' | 'deal_deleted' = 'not_a_fit', clientId?: unknown): Promise<{ proposals: number; estimates: number; agreements: number }> {
  const at = nowIso();
  const take = async (table: string, to: string): Promise<string[]> => {
    const theirs = `${table}?deal_id=eq.${dealId}&site_id=eq.${siteId}`, write = () => svc(`${theirs}&status=eq.sent&deleted_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: to, withdrawn_at: at, withdrawn_why: why }) }).catch(() => null);
    let r = await write();
    if (!r?.ok) { await write(); r = await svc(`${theirs}&status=eq.${to}&withdrawn_at=eq.${encodeURIComponent(at)}&select=id`).catch(() => null); }   // sales item 475: once more, or a closed deal's papers stay out; and what it took is read by its own moment
    return (r?.ok ? rows(r) : []).map((x: any) => `"remindfail:${x.id}"`);
  };
  const took = await Promise.all([take('presence_proposals', 'withdrawn'), take('presence_estimates', 'withdrawn'), take('presence_contracts', 'voided')]), [proposals, estimates, agreements] = took.map((x) => x.length), of = took.flat();
  // sales item 479: "Reminder didn’t send" about one of them stayed on Home for good, though no reminder is still to go
  if (clientId && of.length) await svc(`presence_plan_notices?client_id=eq.${clientId}&kind=eq.deal_followup&status=eq.active&period=in.(${of.join(',')})`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) }).catch(() => {});
  const n = { proposals, estimates, agreements };
  if (proposals + estimates + agreements) await docChangeLine(siteId, dealId, principal, { change: 'withdrawn', why, ...n });
  return n;
}
/** Sales item 221 (Nov 29 2026 review): Restore puts back out what deleting the deal took back
 *  (every row withdrawn for 'deal_deleted', whenever that was; nothing a Not a fit close took). */
export async function restoreDeletedDocs(siteId: string, dealId: string, principal: Principal): Promise<number> {
  const back = (table: string, from: string) => svc(`${table}?deal_id=eq.${dealId}&site_id=eq.${siteId}&status=eq.${from}&withdrawn_why=eq.deal_deleted&deleted_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'sent', withdrawn_at: null, withdrawn_why: '' }) })
    .then((r) => (r.ok ? rows(r).length : 0)).catch(() => 0);
  const [proposals, estimates, agreements] = await Promise.all([back('presence_proposals', 'withdrawn'), back('presence_estimates', 'withdrawn'), back('presence_contracts', 'voided')]);
  if (proposals + estimates + agreements) await docChangeLine(siteId, dealId, principal, { change: 'restored', why: 'deal_deleted', proposals, estimates, agreements });
  return proposals + estimates + agreements;
}
/** Sales item 221: a deleted deal says yes to nothing. Deleting it withdraws what was out; this is
 *  the check at each door for anything that wasn't (deleted before that, or in the same moment).
 *  'gone' when the deal is deleted or not there, 'unknown' when the read failed, '' when it's here. */
export async function dealGoneState(siteId: string, dealId: unknown): Promise<'' | 'gone' | 'unknown'> {
  if (!UUID_RE.test(String(dealId || ''))) return 'gone';
  const r = await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&select=deleted_at&limit=1`).catch(() => null);
  if (!r || !r.ok) return 'unknown';
  const d = rows(r)[0];
  return !d || d.deleted_at ? 'gone' : '';
}
/** Sales item 540: nothing goes out for a deal in Recently deleted. Every door of it is shut, so the client's link would
 *  open nothing. The refusal to answer with, or null when the deal is there. */
async function dealAway(siteId: string, dealId: unknown, what: 'proposal' | 'agreement'): Promise<{ status: number; body: Record<string, unknown> } | null> {
  const gone = await dealGoneState(siteId, dealId);
  return gone === 'gone' ? { status: 409, body: { error: 'deal_gone', message: `This ${what}’s deal is in Recently deleted, so it can’t be sent and its link opens nothing. Bring the deal back first.` } }
    : gone ? { status: 503, body: { error: 'unavailable', message: 'We couldn’t check this deal just now, so nothing was sent. Try again in a moment.' } } : null;
}
/** Builder item 75's Undo puts a Not a fit deal straight back; what that close took back goes back
 *  out with it (only rows withdrawn for not_a_fit since the close, which is at most 30 minutes ago). */
export async function restoreClosedDocs(siteId: string, dealId: string, principal: Principal, sinceIso: string): Promise<number> {
  const since = encodeURIComponent(sinceIso);
  const back = (table: string, from: string) => svc(`${table}?deal_id=eq.${dealId}&site_id=eq.${siteId}&status=eq.${from}&withdrawn_why=eq.not_a_fit&withdrawn_at=gte.${since}&deleted_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'sent', withdrawn_at: null, withdrawn_why: '' }) })
    .then((r) => (r.ok ? rows(r).length : 0)).catch(() => 0);
  const [proposals, estimates, agreements] = await Promise.all([back('presence_proposals', 'withdrawn'), back('presence_estimates', 'withdrawn'), back('presence_contracts', 'voided')]);
  if (proposals + estimates + agreements) await docChangeLine(siteId, dealId, principal, { change: 'restored', proposals, estimates, agreements });
  return proposals + estimates + agreements;
}

/** R1: auto-advance the deal stage AND record the stage_change (pipeline history
 *  no longer jumps silently). Guarded to `from` stages; only emits when a row moved. */
// Phase 4 (delete safety): Undo for a removed contact. The DELETE above is a
// soft delete (deleted_at), so restoring is the same one-column write back —
// nothing was cascaded, every FK still points at the row. 404 when the id is
// not a removed contact on this site (already restored, or never here).
export async function handleSalesContactRestore(site: SiteRow, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const r = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${site.id}&deleted_at=not.is.null&select=id,name,email`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ deleted_at: null }) });
  if (!r.ok) return json({ error: 'write_failed', message: 'We couldn’t put that contact back just now — please try again.' }, 502, cors);
  const row = rows(r)[0];
  if (!row) return json({ error: 'not_found', message: 'That contact isn’t in the removed list — refresh to see the current roster.' }, 404, cors);
  return json({ data: { ok: true, restored: true, id: row.id, name: String(row.name || row.email || 'Contact') } }, 200, cors);
}

// ═══ RECENTLY DELETED (sales item 83) ═══
// One place for what was deleted in the last 30 days: deals, contacts and to-dos. Each was a
// soft delete (deleted_at), so bringing one back is that same one-column write the other way.
// A contact merged into another is listed apart (merged): its Restore is the merge's own Undo
// (unmerge), which puts it back with what moved (sales item 271: it was left out, so after the
// message's Undo had gone nothing could bring them back).
// Every read is best-effort and says when it failed (never a false "nothing deleted").
export const DELETED_DAYS = 30;
export async function handleSalesDeleted(site: SiteRow, cors: Record<string, string>, principal?: Principal): Promise<Response> {
  const since = encodeURIComponent(new Date(Date.now() - DELETED_DAYS * 86_400_000).toISOString());
  const failed: string[] = [];
  const read = async (key: string, ...paths: string[]): Promise<any[]> => {
    for (const p of paths) { const r = await svc(p).catch(() => null); if (r && r.ok) return rows(r); if (r && r.status !== 400) break; }
    failed.push(key); return [];
  };
  const labelsP = loadStageLabels(site.id).catch(() => null);
  // sales item 186: the calls, emails, meetings and notes you removed (yours only: only you can put them back)
  const logsP = principal ? import('./sales_history.ts').then((m) => m.deletedLogs(site.id, principal.email || principal.userId || 'system')).catch(() => null) : Promise.resolve([] as any[]);
  // builder item 241: a deleted customer, and whether their website went to the Trash with them
  const deletedCustomersP = import('./customers.ts').then((m) => m.deletedCustomers(site.id)).catch(() => null);
  // builder item 546: the enquiries deleted in the last 30 days, which can come back too
  const deletedEnquiriesP = import('../lib/deleted_rows.ts').then((m) => m.deletedEnquiries(site.id, decodeURIComponent(since))).catch(() => null);
  const deletedProjectsP = import('./project_delete.ts').then((m) => m.deletedProjects(site.id, decodeURIComponent(since))).catch(() => ({ projects: [], partial: ['projects'] }));   // builder item 954
  const [deals, contacts, todos, mergedAway] = await Promise.all([
    read('deals', `presence_deals?site_id=eq.${site.id}&deleted_at=gte.${since}&select=id,title,stage,expected_value_cents,contact_id,deleted_at&order=deleted_at.desc&limit=200`),
    // merged_into lands with APPLY-0168; before it, every removed contact is a plain delete
    read('contacts', `presence_contacts?site_id=eq.${site.id}&deleted_at=gte.${since}&merged_into=is.null&select=id,name,email,company,deleted_at&order=deleted_at.desc&limit=200`,
      `presence_contacts?site_id=eq.${site.id}&deleted_at=gte.${since}&select=id,name,email,company,deleted_at&order=deleted_at.desc&limit=200`),
    // item 85: a to-do may be for a person or a customer (APPLY-0173); before it, the older select
    read('todos', `presence_deal_tasks?site_id=eq.${site.id}&deleted_at=gte.${since}&select=id,title,deal_id,contact_id,client_id,due_date,deleted_at&order=deleted_at.desc&limit=200`,
      `presence_deal_tasks?site_id=eq.${site.id}&deleted_at=gte.${since}&select=id,title,deal_id,due_date,deleted_at&order=deleted_at.desc&limit=200`),
    // sales item 271: who was set aside by a merge, and into whom (an Undo is offered for 30 days, as here)
    read('merged', `presence_contacts?site_id=eq.${site.id}&deleted_at=gte.${since}&merged_into=not.is.null&select=id,name,email,company,deleted_at,merged_into&order=deleted_at.desc&limit=200`),
  ]);
  // who a deal was with, and which deal a to-do was on (deleted ones too: they label history)
  const ids = (list: any[], k: string) => [...new Set(list.map((x) => String(x?.[k] || '')).filter((x) => UUID_RE.test(x)))].slice(0, 200);
  const personIds = [...new Set([...ids(deals, 'contact_id'), ...ids(todos, 'contact_id'), ...ids(mergedAway, 'merged_into')])];
  const [people, todoDeals, customers] = await Promise.all([
    personIds.length ? read('names', `presence_contacts?site_id=eq.${site.id}&id=in.(${personIds.join(',')})&select=id,name,email`) : Promise.resolve([] as any[]),
    ids(todos, 'deal_id').length ? read('names', `presence_deals?site_id=eq.${site.id}&id=in.(${ids(todos, 'deal_id').join(',')})&select=id,title,deleted_at`) : Promise.resolve([] as any[]),
    ids(todos, 'client_id').length ? read('names', `clients?id=in.(${ids(todos, 'client_id').join(',')})&select=id,name,email`) : Promise.resolve([] as any[]),
  ]);
  const who = new Map(people.map((c: any) => [String(c.id), String(c.name || c.email || '')]));
  const customer = new Map(customers.map((k: any) => [String(k.id), String(k.name || k.email || '')]));
  const onDeal = new Map(todoDeals.map((d: any) => [String(d.id), d]));
  const labels = await labelsP;
  const goneCustomers = await deletedCustomersP;
  if (goneCustomers === null) failed.push('customers');
  const goneLogs = await logsP;
  if (goneLogs === null) failed.push('logs');
  const goneEnquiries = await deletedEnquiriesP;
  if (goneEnquiries === null) failed.push('enquiries');
  const goneProjects = await deletedProjectsP;
  failed.push(...goneProjects.partial);
  const logDeals = new Map<string, string>();
  {
    const dids = [...new Set((goneLogs || []).map((l: any) => String(l.deal_id || '')).filter((x) => UUID_RE.test(x)))].slice(0, 200);
    const pids = [...new Set((goneLogs || []).map((l: any) => String(l.contact_id || '')).filter((x) => UUID_RE.test(x) && !who.has(x)))].slice(0, 200);
    const kids = [...new Set((goneLogs || []).map((l: any) => String(l.client_id || '')).filter((x) => UUID_RE.test(x) && !customer.has(x)))].slice(0, 200);
    const [ld, lp, lk] = await Promise.all([
      dids.length ? read('names', `presence_deals?site_id=eq.${site.id}&id=in.(${dids.join(',')})&select=id,title`) : Promise.resolve([] as any[]),
      pids.length ? read('names', `presence_contacts?site_id=eq.${site.id}&id=in.(${pids.join(',')})&select=id,name,email`) : Promise.resolve([] as any[]),
      kids.length ? read('names', `clients?id=in.(${kids.join(',')})&select=id,name,email`) : Promise.resolve([] as any[]),
    ]);
    for (const d of ld) logDeals.set(String(d.id), String(d.title || 'a deal'));
    for (const c of lp) who.set(String(c.id), String(c.name || c.email || ''));
    for (const k of lk) customer.set(String(k.id), String(k.name || k.email || ''));
  }
  // sales item 286: one delete, one row. A customer's delete took their people with it, and those
  // were listed again as Contacts, each with a Restore of its own; they ride on the customer's row now
  const withCustomer = new Set<string>((goneCustomers || []).flatMap((k: any) => (Array.isArray(k.person_ids) ? k.person_ids : []).map(String)));
  const keptContacts = contacts.filter((c: any) => !withCustomer.has(String(c.id)));
  return json({ data: {
    days: DELETED_DAYS,
    customers: (goneCustomers || []).map((k: any) => ({ ...k, people: Array.isArray(k.person_ids) ? k.person_ids.length : 0 })),
    enquiries: goneEnquiries || [],   // builder item 546: Restore is POST /sales/enquiries/:id/restore
    projects: goneProjects.projects,   // builder item 954: Restore is POST /projects/:id/restore
    deals: deals.map((d: any) => ({ id: d.id, title: String(d.title || 'Untitled deal'), stage: d.stage, stage_label: (labels && labels[d.stage]) || DEFAULT_STAGE_LABEL[d.stage as Stage] || d.stage, value_cents: Number(d.expected_value_cents) || 0, person: who.get(String(d.contact_id || '')) || '', deleted_at: d.deleted_at })),
    contacts: keptContacts.map((c: any) => ({ id: c.id, name: String(c.name || c.email || 'Contact'), email: String(c.email || ''), company: String(c.company || ''), deleted_at: c.deleted_at })),
    // sales item 271: set aside by a merge; Restore is POST /sales/contacts/:id/unmerge
    merged: mergedAway.map((c: any) => ({ id: c.id, name: String(c.name || c.email || 'Contact'), email: String(c.email || ''), company: String(c.company || ''), deleted_at: c.deleted_at, into_id: String(c.merged_into || ''), into_name: who.get(String(c.merged_into || '')) || '' })),
    // item 85: a to-do for a person or a customer names them and opens their record; one of your own, the To-dos page
    todos: todos.map((t: any) => { const d = onDeal.get(String(t.deal_id || '')); return { id: t.id, title: String(t.title || 'To-do'), due_date: t.due_date || null, deal_id: t.deal_id || null, deal_title: d ? String(d.title || '') : '', deal_gone: !!(d && d.deleted_at),
      for_name: t.deal_id ? (d ? String(d.title || '') : '') : t.contact_id ? (who.get(String(t.contact_id)) || '') : t.client_id ? (customer.get(String(t.client_id)) || '') : 'yourself',
      href: t.deal_id ? `/pipeline.html?deal=${t.deal_id}` : t.contact_id ? `/crm.html?contact=${t.contact_id}` : t.client_id ? `/crm.html?client_id=${t.client_id}` : '/todos.html', deleted_at: t.deleted_at }; }),
    // sales item 186: a removed call, email, meeting or note says whose it was and opens where it lived
    logs: (goneLogs || []).map((l: any) => ({ id: l.id, kind: l.kind, body: l.body.slice(0, 200), at: l.at, deleted_at: l.removed_at,
      for_name: l.deal_id ? (logDeals.get(String(l.deal_id)) || '') : l.contact_id ? (who.get(String(l.contact_id)) || '') : (customer.get(String(l.client_id || '')) || ''),
      href: l.deal_id ? `/pipeline.html?deal=${l.deal_id}` : l.contact_id ? `/crm.html?contact=${l.contact_id}` : l.client_id ? `/crm.html?client_id=${l.client_id}` : '/recently-deleted.html' })),
    partial: failed,
  } }, 200, cors);
}

const RESTORE_SYS: Principal = { kind: 'client', userId: 'restore', tenantId: null, role: null, email: null, jwt: null, requestId: 'deal-restore' } as Principal;
// Sales item 83: a deleted deal comes back, as it was. The website enquiry it came from went back
// to the queue when it was deleted; it is this deal's again, unless the enquiry has become
// another deal since (one enquiry, one deal: then this one comes back without the link).
export async function handleSalesRestoreDeal(site: SiteRow, id: string, cors: Record<string, string>, principal?: Principal): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const cur = await svc(`presence_deals?id=eq.${id}&site_id=eq.${site.id}&deleted_at=not.is.null&select=id,source_submission_id&limit=1`);
  if (!cur.ok) return json({ error: 'read_failed', message: 'We couldn’t bring that deal back just now — please try again.' }, 502, cors);
  const was = rows(cur)[0];
  if (!was) return json({ error: 'not_found', message: 'That deal isn’t in Recently deleted. Refresh to see what’s there.' }, 404, cors);
  const sub = UUID_RE.test(String(was.source_submission_id || '')) ? String(was.source_submission_id) : '';
  const other = sub ? rows(await svc(`presence_deals?site_id=eq.${site.id}&source_submission_id=eq.${sub}&deleted_at=is.null&id=neq.${id}&select=id&limit=1`))[0] : null;
  const patch: Record<string, unknown> = { deleted_at: null, ...(other ? { source_submission_id: null } : {}) };
  const r = await svc(`presence_deals?id=eq.${id}&site_id=eq.${site.id}&deleted_at=not.is.null&select=id,title`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
  if (!r.ok) return json({ error: 'write_failed', message: 'We couldn’t bring that deal back just now — please try again.' }, 502, cors);
  const row = rows(r)[0];
  if (!row) return json({ error: 'not_found', message: 'That deal isn’t in Recently deleted. Refresh to see what’s there.' }, 404, cors);
  if (sub && !other) await markSubmissionConverted(site.id, sub);
  // sales item 221: what deleting it took back goes back out with it
  const putBack = await restoreDeletedDocs(site.id, id, principal || RESTORE_SYS);
  return json({ data: { ok: true, restored: true, id: row.id, title: String(row.title || 'Deal'), put_back: putBack } }, 200, cors);
}

// Phase 3 (stage-aware): a free-text next step that names a thing that has now
// happened ("Sign contract" after the signature, "Request the deposit" once the
// deal is won) is cleared, so the record never shows an overdue step for work
// that is done. Pure rule in lib/sales_lifecycle.ts; best-effort here — a
// pre-0089 database without the column simply keeps going.
/** Sales item 222: a to-do's or a next step's reminder goes when the thing is dealt with. A
 *  ticked, moved or deleted to-do takes down every reminder it had (keyed by due date); a deal
 *  whose next step moved, or that closed, converted or was deleted, takes down its next step's,
 *  and a deal leaving the pipeline its open to-dos' too. Best-effort, never throws. */
export async function clearDealReminders(clientId: string | null | undefined, opts: { taskIds?: string[]; dealId?: string; withTasks?: boolean; siteId?: string }): Promise<void> {
  if (!clientId) return;
  try {
    const ids = [...(opts.taskIds || [])];
    if (opts.dealId && opts.withTasks && opts.siteId) {
      const t = await svc(`presence_deal_tasks?site_id=eq.${opts.siteId}&deal_id=eq.${opts.dealId}&select=id&limit=200`).catch(() => null);
      for (const r of (t && t.ok ? rows(t) : [])) ids.push(String(r.id));
    }
    await Promise.all([
      ...ids.filter((x) => UUID_RE.test(x)).map((x) => clearNoticePrefix(clientId, 'deal_task_due', dealTaskPeriodPrefix(x))),
      ...(opts.dealId && UUID_RE.test(opts.dealId) ? [clearNoticePrefix(clientId, 'deal_task_due', nextStepPeriodPrefix(opts.dealId))] : []),
    ]);
  } catch { /* best-effort */ }
}

export async function clearStaleNextStep(siteId: string, dealId: string, event: 'signed' | 'won'): Promise<void> {
  try {
    const r = await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&select=next_step&limit=1`);
    const cur = rows(r)[0]?.next_step;
    if (!nextStepStaleAfter(cur, event)) return;
    await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}`, { method: 'PATCH', body: JSON.stringify({ next_step: '', next_step_at: null }) });   // builder item 681: '' not null, the column is NOT NULL (the clear failed quietly)
    const owner = rows(await svc(`presence_sites?id=eq.${siteId}&select=client_id&limit=1`))[0]?.client_id;
    await clearDealReminders(owner, { dealId });   // sales item 222
  } catch { /* best-effort */ }
}

async function advanceStage(siteId: string, dealId: string, to: Stage, from: Stage[], principal: Principal) {
  await moveDeal(siteId, dealId, to, from, actorOf(principal));   // the line only when a row actually moved; asked twice (sales item 582)
}

// ═══ CONTACTS ═══
/** The order a contacts page is read in (item 110, K4): one of the roster's columns, then id,
 *  so offset pages never repeat or skip a person. No sort = newest edits first, as before. */
const CONTACT_SORTS = new Set(['name', 'company', 'email', 'phone', 'updated_at']);
export function contactsOrder(sort: unknown, dir: unknown): string {
  const k = String(sort ?? '');
  if (!CONTACT_SORTS.has(k)) return 'updated_at.desc,id.desc';
  return `${k}.${dir === 'desc' ? 'desc' : 'asc'},id.desc`;
}
// item 90: the people a worked-out filter keeps, in the list's order. Their deals (deleted ones
// too: a call logged on a deal since deleted was still a call) name whose activity is whose; the
// calls, emails and meetings since the cutoff say who was contacted; the invoices still waiting
// say who owes you. null = a read failed (the page says so, never a wrong list).
/** Builder items 411 and 679: every row of a read, a page at a time (a read gives 1,000 at most, whatever it asks for). `cut`: there
 *  were more than 20,000. `status`: why it failed. */
interface Whole { ok: boolean; status: number; json: any[]; cut: boolean }
const whole = (path: string, order = 'id.asc'): Promise<Whole> => readAll(path, { order }).then((r) => ({ ok: true, status: 200, json: r.rows, cut: r.cut }), (e) => ({ ok: false, status: Number(e?.status) || 0, json: [], cut: false }));
async function contactFilterIds(siteId: string, more: string, order: string, lf: ListFilters, nowMs: number): Promise<{ ids: string[]; partial: boolean } | null> {
  const cutoff = lf.quiet ? quietCutoff(lf.quiet, nowMs) : '';
  const invoices = `presence_invoices?site_id=eq.${siteId}&status=eq.open&deleted_at=is.null`;
  const [dealsR, eventsR, invR, orderedR, personR] = await Promise.all([
    whole(`presence_deals?site_id=eq.${siteId}&contact_id=not.is.null&select=id,contact_id,converted_client_id,deleted_at`),
    lf.quiet ? whole(`presence_deal_events?site_id=eq.${siteId}&kind=eq.note&created_at=gte.${encodeURIComponent(cutoff)}&select=deal_id,detail,created_at`) : null,
    lf.owes ? whole(`${invoices}&${SENT_INVOICE_FILTER}&select=deal_id,customer_client_id,status,processing_since`)   // sales item 141: sent ones only
      .then((r) => r.status === 400 ? whole(`${invoices}&select=deal_id,customer_client_id,status,processing_since`) : r)   // …before APPLY-0188, and before 0132
      .then((r) => r.status === 400 ? whole(`${invoices}&select=deal_id,customer_client_id,status`) : r) : null,
    whole(`presence_contacts?site_id=eq.${siteId}${more}&select=id`, order),
    // item 85: a call, email or meeting logged for the person with no deal counts too
    lf.quiet ? whole(`presence_person_events?site_id=eq.${siteId}&deleted_at=is.null&contact_id=not.is.null&kind=in.(${TALK_KINDS.join(',')})&occurred_at=gte.${encodeURIComponent(cutoff)}&select=contact_id`) : null,
  ]);
  const unread = (r: Whole | null) => !!r && !r.ok;
  // (before APPLY-0173 there is no table for a person's own, 400 or 404, and nothing to count)
  if (unread(dealsR) || unread(eventsR) || unread(invR) || unread(orderedR) || (unread(personR) && ![400, 404].includes(personR!.status))) return null;
  const deals = rows(dealsR);
  const dealContact = new Map<string, string>(deals.map((d: any) => [String(d.id), String(d.contact_id)]));
  const not: Array<Set<string>> = [];
  if (lf.nodeal) not.push(new Set(deals.filter((d: any) => !d.deleted_at).map((d: any) => String(d.contact_id))));
  if (lf.quiet && eventsR) not.push(contactedContactIds(rows(eventsR), dealContact, cutoff));
  if (lf.quiet && personR?.ok) not.push(new Set(rows(personR).map((e: any) => String(e.contact_id))));
  let only: Set<string> | null = null;
  if (lf.owes && invR) {
    // sales item 395: an invoice on a job nobody has started doesn't carry its customer yet, but it is theirs: all their
    // people owe it, as they do an invoice that names them
    const job = new Map<string, any>(deals.filter((d: any) => !d.deleted_at).map((d: any) => [String(d.id), d]));
    const waiting = rows(invR).filter((i: any) => !i.customer_client_id && job.has(String(i.deal_id)));
    const whose = await (await import('../lib/customer_invoices.ts')).customersOfDealsForStudio(siteId, waiting.map((i: any) => job.get(String(i.deal_id))));
    if (!whose) return null;
    const invoices = rows(invR).map((i: any) => i.customer_client_id ? i : { ...i, customer_client_id: whose(job.get(String(i.deal_id))) || null });
    const clientIds = [...new Set(invoices.map((i: any) => String(i.customer_client_id || '')).filter((x: string) => UUID_RE.test(x)))];
    const clientContacts = new Map<string, string[]>();
    for (let i = 0; i < clientIds.length; i += 100) {
      const cr = await whole(`presence_contacts?site_id=eq.${siteId}&deleted_at=is.null&client_id=in.(${clientIds.slice(i, i + 100).join(',')})&select=id,client_id`);
      if (!cr.ok && cr.status !== 400) return null;   // 400 = no client_id column yet: nobody is a customer's person
      for (const c of rows(cr)) { const k = String(c.client_id); clientContacts.set(k, [...(clientContacts.get(k) || []), String(c.id)]); }
    }
    only = owingContactIds(invoices, dealContact, clientContacts);
  }
  const ordered = rows(orderedR).map((r: any) => String(r.id));
  return { ids: keepIds(ordered, only, not), partial: [dealsR, eventsR, invR, orderedR, personR].some((x) => x?.cut) };
}
/** Sales item 192: what the Contacts list's own box finds, as one PostgREST or=(…) part. A name,
 *  email, company, job title or town holding the words; a whole tag ("restaurant", as the tag
 *  filter reads one); and a phone number by its digits in either number, whatever marks were
 *  written between them ("(555) 010-4410" for "5550104410" or "010 4410"), never digits that
 *  merely come in that order with others between. `q` is already cleaned of filter grammar. */
export function contactSearchFilter(q: string): string {
  const like = `ilike.*${encodeURIComponent(q)}*`;
  const tag = cleanTag(q), digits = phoneDigits(q);
  const run = digits ? encodeURIComponent(digits.split('').join('[^0-9]*')) : '';
  const near = encodeURIComponent(letterPattern(q));   // sales item 413: José, for "jose"
  return `&or=(name.${like},email.${like},company.${like}${near ? `,name.imatch.${near},company.imatch.${near}` : ''},job_title.${like},address->>city.${like}${tag ? `,tags.cs.${encodeURIComponent(`{"${tag}"}`)}` : ''}${run ? `,phone.match.${run},phone2.match.${run}` : ''})`;
}
/** Builder item 503: the page size a picker's read (fields=pick: ids and names only) may ask for. */
export const PICK_PAGE = 1000;

export async function handleSalesContacts(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (req.method === 'GET') {
    const u = new URL(req.url);
    const q = clean(u.searchParams.get('q'), 80).replace(/[(),*"\\]/g, ' ').trim();   // L2: neutralize PostgREST filter grammar
    const limit = clampLimit(u.searchParams.get('limit'));
    const offset = Math.max(0, Math.trunc(Number(u.searchParams.get('offset'))) || 0);
    // include_deleted=1 is for LABELLING ONLY — pipeline.html joins contact names
    // onto deals it already has, and a soft-deleted contact's historical deals
    // must still say whose they are rather than degrade to "—". It never widens
    // tenant scope (site_id is still pinned) and the roster never asks for it.
    const withDeleted = u.searchParams.get('include_deleted') === '1';
    // item 65: ids=<uuid,…> looks up exactly those contacts (Pipeline's "Send an
    // update" for picked deals read only the newest 100 and dropped older ones).
    // Up to 100 per call, UUIDs only, still pinned to this site.
    const ids = [...new Set(String(u.searchParams.get('ids') || '').split(',').map((x) => x.trim().toLowerCase()).filter((x) => UUID_RE.test(x)))].slice(0, 100);
    // Phase 2: client_id (migration 0130) rides the select — the roster links a
    // person to their customer. A database without the column 400s the widened
    // select; retry the narrow one so the roster never goes dark pre-apply.
    // item 66: the filters past the site pin, shared by the page read and its count
    let more = withDeleted ? '' : '&deleted_at=is.null';
    if (q) more += contactSearchFilter(q);
    if (ids.length) more += `&id=in.(${ids.join(',')})`;
    // item 110 (K4): past 100 people the page can't sort or filter what it hasn't loaded, so
    // it asks here: since= (an ISO time) is "Recently updated", customer=yes|no is People's
    // Customers / Not yet, and sort= + dir= order every page, so page one is the real top
    const since = String(u.searchParams.get('since') || '');
    if (/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(since) && Number.isFinite(Date.parse(since))) more += `&updated_at=gte.${encodeURIComponent(since)}`;
    const cust = u.searchParams.get('customer');
    if (cust === 'yes') more += '&client_id=not.is.null'; else if (cust === 'no') more += '&client_id=is.null';
    // item 89: tag=restaurant lists everyone with that tag (tags @> '{restaurant}', presence_contacts_tags_idx)
    const tag = cleanTag(u.searchParams.get('tag'));
    if (tag) more += `&tags=cs.${encodeURIComponent(`{"${tag.replace(/["\\]/g, '')}"}`)}`;
    // item 90: field filters. How they found you (via=) and when they were added (created_since=,
    // the start of the page's own month) are plain filters; "not contacted in N days" (quiet=),
    // "owes you money" (owes=1) and "no deal yet" (nodeal=1) are worked out from their deals and
    // invoices below (lib/list_filters.ts), then the page is cut from what is left
    const lf = normalizeListFilters({ quiet: u.searchParams.get('quiet'), owes: u.searchParams.get('owes'), nodeal: u.searchParams.get('nodeal'), via: u.searchParams.get('via') });
    if (lf.via) more += `&found_via=eq.${encodeURIComponent(lf.via)}`;
    const added = String(u.searchParams.get('created_since') || '');
    if (/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(added) && Number.isFinite(Date.parse(added))) more += `&created_at=gte.${encodeURIComponent(added)}`;
    const computed = !!(lf.quiet || lf.owes || lf.nodeal) && !ids.length && !withDeleted;
    const order = contactsOrder(u.searchParams.get('sort'), u.searchParams.get('dir'));
    // item 66: id breaks ties in the order, so offset pages never repeat or skip a person
    const mkPath = (cols: string) => `presence_contacts?site_id=eq.${site.id}${more}&select=${cols}${withDeleted ? ',deleted_at' : ''}&order=${order}&limit=${limit}&offset=${offset}`;
    // builder item 503: the to-do picker's people in one call: id, name and email, up to PICK_PAGE a page
    // (it read 100 at a time, one page after another, up to fifty). The roster's filters and order; the
    // answer says its page size, so a page reading an older server keeps paging by 100.
    if (u.searchParams.get('fields') === 'pick' && !computed) {
      const pickLimit = Math.min(PICK_PAGE, Math.max(1, Math.trunc(Number(u.searchParams.get('limit'))) || PICK_PAGE));
      const pr = await svc(`presence_contacts?site_id=eq.${site.id}${more}&select=id,name,email&order=${order}&limit=${pickLimit}&offset=${offset}`);
      if (!pr.ok) return json({ error: 'read_failed', message: 'People couldn’t load just now.' }, 502, cors);
      return json({ data: rows(pr), limit: pickLimit, offset }, 200, cors);
    }
    // item 90: with a worked-out filter, the page is the people kept, read by id in their order
    let pageIds: string[] | null = null, keptTotal: number | null = null, partial = false;
    if (computed) {
      const cut = await contactFilterIds(site.id, more, order, lf, Date.now());
      if (!cut) return json({ error: 'read_failed', message: 'We couldn’t work out that filter just now. Try again in a moment.' }, 502, cors);
      pageIds = cut.ids.slice(offset, offset + limit); keptTotal = cut.ids.length; partial = cut.partial;
    }
    const byIds = (cols: string) => `presence_contacts?site_id=eq.${site.id}&deleted_at=is.null&id=in.(${(pageIds || []).join(',')})&select=${cols}`;
    const pathFor = (cols: string) => pageIds ? byIds(cols) : mkPath(cols);
    // item 66: total=1 asks how many match in all (one HEAD count beside the page
    // read, so every page costs the same two reads at any roster size). The pages
    // that list people ask for it to say "Showing 100 of N"; nobody else pays.
    const totalP = keptTotal !== null ? Promise.resolve(keptTotal) : u.searchParams.get('total') === '1' ? svcCount(`presence_contacts?site_id=eq.${site.id}${more}`).catch(() => null) : Promise.resolve(undefined);
    // item 89: the row shows a job title and tags, and a second phone to call; before APPLY-0166 the older select.
    // item 105: found_via rides along for the list's "How they found you" chart (APPLY-0143; without it, every
    // contact counts as not recorded).
    let list: any[] = [];
    if (!pageIds || pageIds.length) {
      let r = await svc(pathFor(`id,name,email,phone,company,client_id,updated_at,found_via,${CONTACT_MORE_COLS.join(',')}`));
      if (!r.ok && r.status === 400) r = await svc(pathFor('id,name,email,phone,company,client_id,updated_at,found_via'));
      if (!r.ok && r.status === 400) r = await svc(pathFor('id,name,email,phone,company,client_id,updated_at'));
      if (!r.ok && r.status === 400) r = await svc(pathFor('id,name,email,phone,company,updated_at'));
      if (!r.ok) return json({ error: 'read_failed', message: 'We couldn’t load your contacts just now.' }, 502, cors);
      list = rows(r);
      if (pageIds) { const at = new Map(pageIds.map((id, i) => [id, i])); list.sort((a, b) => (at.get(String(a.id)) ?? 0) - (at.get(String(b.id)) ?? 0)); }
    }
    // dupes=1: the roster's quiet "possible duplicate" hint. Same normalisation
    // the CREATE-time prompt uses (phoneKey → "5550102468" === "(555) 010-2468";
    // nameSimilarity → "Jordan" ≈ "Jordon"), just run across the page instead of
    // against one new arrival. Opt-in so no other caller pays for the scan.
    const hints = u.searchParams.get('dupes') === '1' ? duplicateHints(list) : null;
    if (hints) for (const c of list) { const h = hints[String(c.id)]; if (h) c.possible_duplicate_of = h; }
    const total = await totalP;
    // total: the count when asked for (null when the count failed: the page then
    // offers "Show more" while a page comes back full, and never claims a number)
    // partial (item 90): a worked-out filter couldn't look through everything
    return json({ data: list, limit, offset, ...(total === undefined ? {} : { total }), ...(partial ? { partial: true } : {}) }, 200, cors);
  }
  if (req.method === 'POST') {
    let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
    // item 122: cleaned by the one set of rules a whole-file import uses too (lib/contact_row.ts);
    // your own fields (item 86: an import can fill them) are checked against their definitions
    const c = contactIn(b, b.custom && typeof b.custom === 'object' ? await loadContactFieldDefs(site.id) : []);
    if (!c) return json({ error: 'validation', message: 'A contact needs a name or an email.' }, 422, cors);
    const { email, name, phone } = c;
    // duplicate protection: reuse an existing contact for this (site, email) — matched the
    // way the database's rule matches, whatever the capitals (item 110, K1)
    const sameEmail = () => svc(`presence_contacts?site_id=eq.${site.id}&${emailMatch(email)}&deleted_at=is.null&select=id,name,email,phone,company&limit=1`);
    // item 86: a row of an import carries its import's id; the import says whether someone
    // already here is updated with what the file has, and notes each row for its Undo
    const imp = b.import_id ? await liveImport(site.id, b.import_id) : null;
    if (email) {
      const existing = await sameEmail();
      if (existing.ok && rows(existing)[0]) {
        if (imp && imp.on_existing === 'update') {
          const u = await importUpdate(site.id, imp.id, rows(existing)[0], importIncoming(c));
          if (u) return json({ data: u.row, deduped: true, updated: u.updated }, 200, cors);
        }
        // sales item 268: Add a contact (same_email 'ask') says whose email it is instead of quietly
        // keeping none of what was typed; 'add' puts what they don't have yet on that person
        const hit = rows(existing)[0];
        if (!imp && b.same_email === 'ask') return json({ error: 'email_taken', match: hit, message: `This email belongs to ${hit.name || hit.email}.` }, 409, cors);
        if (!imp && b.same_email === 'add') {
          const full = rows(await svc(`presence_contacts?id=eq.${hit.id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,name,email,phone,company,found_via,${CONTACT_MORE_COLS.join(',')}&limit=1`))[0] || hit;
          const { patch, added, kept } = (await import('../lib/contact_merge.ts')).addDetails(full, importIncoming(c));   // builder item 761: loads when asked for
          if (!Object.keys(patch).length) return json({ data: hit, deduped: true, added, kept }, 200, cors);
          const up = await svc(`presence_contacts?id=eq.${hit.id}&site_id=eq.${site.id}&select=id,name,email,phone,company`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
          if (!up.ok || !rows(up)[0]) return json({ error: 'write_failed', message: `Those details didn’t reach ${hit.name || 'them'} just now. Try again.` }, 502, cors);
          return json({ data: rows(up)[0], deduped: true, added, kept }, 200, cors);
        }
        // sales item 382: what they said in the Inbox's New enquiry goes under their note; it was dropped without a word.
        // Under what is there, once, and never cutting it: `note_kept` says when it couldn't be kept.
        if (!imp && b.keep_note === true && c.notes) {
          const cur = rows(await svc(`presence_contacts?id=eq.${hit.id}&site_id=eq.${site.id}&deleted_at=is.null&select=notes&limit=1`))[0];
          const was = String(cur?.notes || ''), next = was.trim() ? `${was.trim()}\n\n${c.notes}` : c.notes;
          let kept = !!cur && was.includes(c.notes);
          if (cur && !kept && next.length <= 2000) kept = rows(await svc(`presence_contacts?id=eq.${hit.id}&site_id=eq.${site.id}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ notes: next }) })).length > 0;
          return json({ data: hit, deduped: true, note_kept: kept }, 200, cors);
        }
        return json({ data: hit, deduped: true }, 200, cors);
      }
    }
    // sales item 190: a row of an import with a phone and no email is matched on the phone, so a
    // file of people with phones and no emails no longer comes in twice
    if (imp && !email && phone) {
      const same = (await samePhone(site.id, phone))[0];
      if (same) {
        if (imp.on_existing === 'update') {
          const u = await importUpdate(site.id, imp.id, same, importIncoming(c));
          if (u) return json({ data: u.row, deduped: true, updated: u.updated }, 200, cors);
        }
        return json({ data: same, deduped: true }, 200, cors);
      }
    }
    // FUZZY near-duplicate: past the exact-email check, a typo'd re-entry
    // ("Jayne" for "Jane") or an alt format ("Doe, Jane") with the same phone
    // can still be the same person. When the caller opts in (dedupe_check) and
    // hasn't yet confirmed, surface the possible matches for a gentle
    // "Is this the same person as {X}?" prompt — NEVER auto-merge, never block a
    // deliberate save. Bulk CSV import doesn't set the flag (exact-email dedupe
    // already covers its common case), so it stays fast.
    if (b.dedupe_check === true && b.confirm !== true && (name || phone)) {
      const matches = await possibleSamePeople(site.id, { name, phone, email });
      if (matches.length) return json({ error: 'possible_duplicate', matches, message: `This looks like someone you already have. Is it the same person?` }, 409, cors);
    }
    // item 69: "How did they find you?" ('' = not recorded); item 89: address, job title, second phone, tags
    // sales item 230: a row of an import says so, so "All contacts" leaves them out until they reply, book or buy
    const ins = await insertWithFoundVia('presence_contacts', { ...newContactRow(site.id, c), ...(imp ? { came_in: 'import' } : {}) });
    // K6: two adds of one new person at once (two rows of one import file, two tabs) both pass
    // the check above; the database refuses the second, and that is the same person, not a failure
    if (!ins.ok && email && isUniqueViolation(ins)) {
      const again = await sameEmail();
      if (again.ok && rows(again)[0]) return json({ data: rows(again)[0], deduped: true }, 200, cors);
    }
    if (!ins.ok || !rows(ins)[0]) return json({ error: 'write_failed', message: 'That contact didn’t save — please try again.' }, 502, cors);
    if (imp) await noteImportRow(site.id, imp.id, rows(ins)[0].id, 'added');   // item 86: Undo takes them off again
    // item 89: before APPLY-0166 the contact saves without its new fields, and the answer says so
    if (ins.dropped.some((c) => (CONTACT_MORE_COLS as readonly string[]).includes(c))) return json({ data: rows(ins)[0], warning: 'fields_unavailable', message: 'Saved — the address, job title, second phone and tags need a quick database update before they stick.' }, 201, cors);
    return json({ data: rows(ins)[0] }, 201, cors);
  }
  return json({ error: 'method_not_allowed' }, 405, cors);
}

// ── sales item 190: "is this someone you already have?" on every way a person is added ──
// The pool is the newest 1,000 people (it was the first 1,000 the database gave, so past a
// thousand a recent one could be missed), plus anyone of any age with the same email or phone.
const DUP_COLS = 'id,name,email,phone,company';
async function samePhone(siteId: string, phone: string): Promise<any[]> {
  const key = phoneKey(phone);
  if (key.length < 7) return [];
  const r = await svc(`presence_contacts?site_id=eq.${siteId}&deleted_at=is.null&phone=like.*${encodeURIComponent(key.slice(-4))}&select=${DUP_COLS}&order=created_at.desc&limit=50`).catch(() => null);
  return r ? rows(r).filter((c: any) => phoneKey(c.phone) === key) : [];
}
export async function possibleSamePeople(siteId: string, who: { name?: string; phone?: string; email?: string }) {
  const [pool, byEmail, byPhone] = await Promise.all([
    svc(`presence_contacts?site_id=eq.${siteId}&deleted_at=is.null&select=${DUP_COLS}&order=created_at.desc&limit=1000`).then(rows).catch(() => [] as any[]),
    who.email ? svc(`presence_contacts?site_id=eq.${siteId}&${emailMatch(who.email)}&deleted_at=is.null&select=${DUP_COLS}&limit=1`).then(rows).catch(() => [] as any[]) : Promise.resolve([] as any[]),
    who.phone ? samePhone(siteId, who.phone).catch(() => [] as any[]) : Promise.resolve([] as any[]),
  ]);
  const seen = new Set<string>(), all: any[] = [];
  for (const c of [...byEmail, ...byPhone, ...pool]) { const k = String(c?.id || ''); if (k && !seen.has(k)) { seen.add(k); all.push(c); } }
  return findPossibleDuplicates({ name: who.name, phone: who.phone, email: who.email }, all, 5);
}
/** GET /sales/people/check?name=&email=&phone= → { matches }: Add a customer and + Create ask
 *  before adding someone, the way Add a contact does. A read: it saves nothing. Each match says
 *  whether they are a customer yet (`customer`, sales item 407). */
export async function handlePeopleCheck(req: Request, site: SiteRow, cors: Record<string, string>): Promise<Response> {
  const u = new URL(req.url);
  const name = clean(u.searchParams.get('name'), 120), email = clean(u.searchParams.get('email'), 160).toLowerCase(), phone = clean(u.searchParams.get('phone'), 40);
  if (!name && !email && !phone) return json({ data: { matches: [] } }, 200, cors);
  return json({ data: { matches: await (await import('./customers.ts')).withCustomer(site.id, await possibleSamePeople(site.id, { name, email, phone })) } }, 200, cors);
}

/** Item 69 (and 89): insert a row; when the database doesn't have one of the newer
 *  optional columns yet (found_via before APPLY-0143; job_title, phone2, address,
 *  tags before APPLY-0166), retry once without the ones it names — never silently
 *  dropping anything else. `dropped` says which were left out. */
const OPTIONAL_INSERT_COLS = ['found_via', 'custom', 'came_in', ...CONTACT_MORE_COLS];   // came_in: sales item 230 (0303)
/** The newer optional columns arrive in groups (one migration each): one of a group
 *  missing means the whole group is. */
export function missingGroups(missing: string[]): string[] {
  const more = CONTACT_MORE_COLS as readonly string[];
  return [...new Set(missing.flatMap((c) => more.includes(c) ? [...more] : [c]))];
}
async function insertWithFoundVia(table: string, row: Record<string, unknown>) {
  const post = (body: unknown) => svc(table, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) });
  let rest = { ...row }, r = await post(rest);
  const dropped: string[] = [];
  // each try drops what the database said it doesn't have yet, a group at a time (at most three tries)
  for (let n = 0; n < 3 && !r.ok; n++) {
    const optional = OPTIONAL_INSERT_COLS.filter((c) => c in rest);
    const missing = optional.length ? missingGroups(missingInsertColumns(r.json, r.text, optional)).filter((c) => c in rest) : [];
    if (!missing.length) break;
    for (const c of missing) { delete rest[c]; dropped.push(c); }
    r = await post(rest);
  }
  return { ...r, dropped };
}

// ═══ CONTACT CUSTOM FIELD DEFINITIONS (site-level, ≤5, no migration) ══════════
// The owner's own labeled fields (text/number/date/select) live as ONE reserved
// presence_sales_templates row (kind=proposal, CONTACT_FIELDS_NAME), its `body`
// holding the definitions JSON — reusing the site-scoped, deny-all, function-
// mediated store exactly like the services catalog. Per-contact VALUES live in
// presence_contacts.custom (migration 0097). Studio-gated & site-scoped.
export async function handleSalesContactFields(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (req.method === 'GET') return json({ data: await loadContactFieldDefs(site.id) }, 200, cors);
  if (req.method === 'PUT') {
    let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
    if (!Array.isArray(b.fields)) return json({ error: 'validation', message: 'Send your fields as a list.' }, 422, cors);
    const defs = normalizeFieldDefs(b.fields);                      // caps to ≤5, slugs unique keys, validates types
    const body = JSON.stringify(defs);
    // upsert the ONE reserved row (find-or-create) — a solo operator edits their
    // own field set, no concurrent-writer race to design around.
    const existing = mustRows(await svc(`presence_sales_templates?site_id=eq.${site.id}&kind=eq.proposal&name=eq.${encodeURIComponent(CONTACT_FIELDS_NAME)}&deleted_at=is.null&select=id&limit=1`), 'the studio’s own contact fields')[0];   // not read is not "none": a second list went in beside it
    const wrote = existing
      ? rows(await svc(`presence_sales_templates?id=eq.${existing.id}&site_id=eq.${site.id}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ body, updated_at: nowIso() }) }))[0]
      : rows(await svc('presence_sales_templates', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ site_id: site.id, kind: 'proposal', name: CONTACT_FIELDS_NAME, title: '', body, created_by: principal.email || principal.userId || 'system' }) }))[0];
    if (!wrote) return json({ error: 'write_failed', message: 'Your fields didn’t save — please try again.' }, 502, cors);
    return json({ data: defs }, 200, cors);
  }
  return json({ error: 'method_not_allowed' }, 405, cors);
}

// ═══ STAGE NAMES (sales review item 38) ═══════════════════════════════════════
// The four open stages can be renamed; Won and Not a fit keep their names.
// GET → { labels (all six), custom (just the renames), chances (all six percents,
// item 69) }; PUT { names?, chances? } replaces whichever it is given (an empty
// name, or a percent back at its default, puts the default back). A PUT with
// only names never touches the percents, and the other way round.
// Sales item 124: each stage's "what to do now" note rides along: GET adds `notes` (all
// six, the studio's own or the starter), `notes_custom` and `note_defaults`; PUT { note:
// { stage, text } } changes ONE stage's note on what is kept now (a teammate's edit of
// another stage is never written over), and an empty note or the starter note puts the
// starter back. A failed read of the notes answers `notes: null`, never the starters
// pretending to be the studio's.
export async function handleSalesStages(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  // no row yet is every starter note ({}); a read that failed is null
  const notesP = (): Promise<unknown | null> => readReservedJsonOrThrow(site.id, RESERVED_NAMES.stageNotes).then((v) => v ?? {}).catch(() => null);
  const notesOf = (raw: unknown | null) => raw === null ? { notes: null, notes_custom: null } : { notes: stageNotes(raw), notes_custom: normalizeStageNotes(raw) };
  const payload = (custom: Record<string, string>, chancesCustom: Record<string, number>, notesRaw: unknown | null = null) =>
    ({ labels: stageLabels(custom), custom, defaults: DEFAULT_STAGE_LABEL, chances: stageChances(chancesCustom), chance_defaults: DEFAULT_STAGE_CHANCE, ...notesOf(notesRaw), note_defaults: STAGE_NOTE_DEFAULTS });
  // bug hunt C4: a read that failed is not "nothing renamed, every percent as usual" —
  // the page showed the defaults, and the next save wrote them over the real ones. Both
  // reads are strict: the GET says it couldn't load (Settings then hides the blocks),
  // and a PUT that can't read the half it keeps saves nothing.
  const readBoth = () => Promise.all([readReservedJsonOrThrow(site.id, RESERVED_NAMES.stageNames), readReservedJsonOrThrow(site.id, RESERVED_NAMES.stageChances)]);
  if (req.method === 'GET') {
    let names: unknown, chances: unknown;
    const notes = notesP();
    try { [names, chances] = await readBoth(); }
    catch { return json({ error: 'read_failed', message: 'Your deal stages couldn’t load just now.' }, 502, cors); }
    return json({ data: payload(normalizeStageNames(names), normalizeStageChances(chances), await notes) }, 200, cors);
  }
  if (req.method === 'PUT') {
    let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
    const by = principal.email || principal.userId || 'system';
    const hasNames = !!b && typeof b === 'object' && 'names' in b, hasChances = !!b && typeof b === 'object' && 'chances' in b;
    // item 124: one stage's note, written on what is kept now (compare-and-swap)
    if (b && typeof b === 'object' && b.note && typeof b.note === 'object' && !hasNames && !hasChances) {
      if (!isNoteStage(b.note.stage)) return json({ error: 'validation', message: 'Which stage is this note for?' }, 422, cors);
      const kept = await updateReservedJson(site.id, RESERVED_NAMES.stageNotes, (cur) => withStageNote(cur, b.note.stage, b.note.text), by);
      if (!kept) return json({ error: 'write_failed', message: 'That note didn’t save — please try again.' }, 502, cors);
      let names: unknown, chances: unknown;
      try { [names, chances] = await readBoth(); } catch { names = {}; chances = {}; }
      return json({ data: payload(normalizeStageNames(names), normalizeStageChances(chances), kept) }, 200, cors);
    }
    if (!hasNames && !hasChances) return json({ error: 'validation', message: 'Nothing to save.' }, 422, cors);
    let curNames: unknown, curChances: unknown;
    try { [curNames, curChances] = await readBoth(); }
    catch { return json({ error: 'read_failed', message: 'Your deal stages couldn’t be read just now, so nothing was saved. Please try again.' }, 502, cors); }
    const custom = hasNames ? normalizeStageNames(b.names) : normalizeStageNames(curNames);
    const chancesCustom = hasChances ? normalizeStageChances(b.chances) : normalizeStageChances(curChances);
    const okNames = hasNames ? await writeReservedJson(site.id, RESERVED_NAMES.stageNames, custom, by) : true;
    const okChances = hasChances ? await writeReservedJson(site.id, RESERVED_NAMES.stageChances, chancesCustom, by) : true;
    forgetStageLabels(site.id); forgetStageChances(site.id);   // batch B: what was kept goes at once
    if (!okNames || !okChances) return json({ error: 'write_failed', message: `Your ${!okNames && !okChances ? 'stage names and percents' : !okNames ? 'stage names' : 'stage percents'} didn’t save — please try again.` }, 502, cors);
    return json({ data: payload(custom, chancesCustom, await notesP()) }, 200, cors);
  }
  return json({ error: 'method_not_allowed' }, 405, cors);
}

// ═══ SAVED LIST VIEWS (sales review item 31) ══════════════════════════════════
// Named views on Customers, Contacts and Pipeline — the fixed view they start
// from, the search, the columns shown and the sort — shared by the studio's team.
// One reserved JSON row (lib/reserved_store.ts); every write is normalized
// (lib/saved_views.ts). PUT replaces ONE list's views and returns them all.
export async function handleSalesViews(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (req.method === 'GET') {
    // final pass (Nov 8, batch D): a failed read is not "no saved views" — the page then built
    // its list from nothing, and its next save replaced the team's views
    try { return json({ data: normalizeViews(await readReservedJsonOrThrow(site.id, RESERVED_NAMES.savedViews)) }, 200, cors); }
    catch { return json({ error: 'read_failed', message: 'Your saved views couldn’t load just now.' }, 502, cors); }
  }
  if (req.method === 'PUT') {
    let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
    if (!isViewList(b?.list)) return json({ error: 'validation', message: 'Which list are these views for?' }, 422, cors);
    // F9 (final pass): only THIS list changes, applied to whatever is saved now —
    // a teammate saving a Pipeline view a moment earlier no longer loses theirs
    const views = normalizeViewList(b.views);
    const all = await updateReservedJson(site.id, RESERVED_NAMES.savedViews, (cur) => { const next = normalizeViews(cur); next[b.list as keyof typeof next] = views; return next; }, principal.email || principal.userId || 'system');
    return all ? json({ data: all }, 200, cors) : json({ error: 'write_failed', message: 'Your view didn’t save — please try again.' }, 502, cors);
  }
  return json({ error: 'method_not_allowed' }, 405, cors);
}

// ═══ CONTACT DETAIL (tap a contact → who they are, their deals, their activity) ═
// The read the flat contacts list never had: the contact + their deals (stage +
// value + when last contacted) + a merged recent-activity feed across those
// deals + "last spoke {when}" + their custom-field values. Reuses the deal-
// activity timeline machinery (composeContactDetail) so a contact's activity
// reads identically to a deal's. Site-scoped & studio-gated like every /sales/*.
async function loadContact(siteId: string, id: string) {
  // deploy-order tolerant: `custom` lands with migration 0097 — try the full
  // select, fall back to the pre-0097 shape so a deploy ahead of the migration
  // never breaks the contacts surface (same posture as the deals next_step cols).
  // item 69: found_via (APPLY-0143) first, then without it, then the pre-0097 shape;
  // item 89: the address, job title, second phone and tags (APPLY-0166) before all of them
  let r = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=id,name,email,phone,company,notes,created_at,updated_at,custom,found_via,${CONTACT_MORE_COLS.join(',')}&limit=1`);
  if (!r.ok) r = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=id,name,email,phone,company,notes,created_at,updated_at,custom,found_via&limit=1`);
  if (!r.ok) r = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=id,name,email,phone,company,notes,created_at,updated_at,custom&limit=1`);
  if (!r.ok) r = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=id,name,email,phone,company,notes,created_at,updated_at&limit=1`);
  return rows(r)[0] || null;
}

// ── What would deleting this contact leave behind? ───────────────────────────
// presence_contacts is referenced by exactly THREE foreign keys — presence_deals
// .contact_id (0074), presence_appointments.contact_id (0099) and
// presence_reviews.contact_id (0101) — all `on delete set null`. Everything
// else (proposals, agreements, invoices, projects) hangs off the DEAL, so it is
// reached through those deals, not through the contact.
//
// (The legacy `contacts` table at 0000_baseline.sql:648 — clients/projects/
// prospects/audit_leads/events/partnerships hang off THAT one — is a different
// table entirely. This page and every /sales/* route read presence_contacts.)
//
// Each count is independent and each may FAIL. A failed count is reported as
// unknown, never as zero — a silent zero here would be the difference between
// "nothing attached, delete freely" and destroying the shape of a real customer
// relationship. `unknown` names every count we could not take.
async function contactAttachments(siteId: string, contactId: string) {
  const counts: Record<string, number> = {};
  const unknown: string[] = [];
  const take = async (label: string, path: string) => {
    const c = await svcCount(path).catch(() => null);
    if (c === null) { unknown.push(label); return 0; }
    return c;
  };
  const dealRows = await svc(`presence_deals?contact_id=eq.${contactId}&site_id=eq.${siteId}&deleted_at=is.null&select=id,stage,converted_client_id,converted_at&limit=200`);
  if (!dealRows.ok) unknown.push('deals');
  const deals = rows(dealRows);
  counts.deals = deals.length;
  counts.won_deals = deals.filter(isWonDeal).length;
  const ids = deals.map((d: any) => d.id).filter(Boolean);
  if (ids.length) {
    const inList = `in.(${ids.join(',')})`;
    const [sc, pi, oi, pr] = await Promise.all([
      take('agreements', `presence_contracts?site_id=eq.${siteId}&deal_id=${inList}&status=eq.signed&deleted_at=is.null`),
      take('invoices', `presence_invoices?site_id=eq.${siteId}&deal_id=${inList}&status=eq.paid&deleted_at=is.null`),
      take('invoices', `presence_invoices?site_id=eq.${siteId}&deal_id=${inList}&status=eq.open&deleted_at=is.null`),
      take('projects', `presence_projects?site_id=eq.${siteId}&deal_id=${inList}&deleted_at=is.null`),
    ]);
    counts.signed_contracts = sc; counts.paid_invoices = pi; counts.open_invoices = oi; counts.projects = pr;
  }
  // Bookings (0099) and reviews (0101) point at the contact directly. Both
  // tables post-date the contacts table, so a workspace deployed ahead of those
  // migrations simply reports them unknown rather than 502-ing the whole delete.
  const [ap, rv] = await Promise.all([
    // builder item 546: neither table has a deleted_at, so asking for one made both counts "not known"
    take('bookings', `presence_appointments?site_id=eq.${siteId}&contact_id=eq.${contactId}`),
    take('reviews', `presence_reviews?site_id=eq.${siteId}&contact_id=eq.${contactId}`),
  ]);
  counts.appointments = ap; counts.reviews = rv;
  return { summary: summarizeAttachments(counts), unknown: [...new Set(unknown)] };
}

/** Sales item 211: a person's "Good to know about them" ('' when empty); null when it can't be read
 *  (before APPLY-0287 there is no column), so the record shows no box rather than an empty one. */
async function goodToKnowOf(siteId: string, id: string): Promise<string | null> {
  const r = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${siteId}&select=good_to_know&limit=1`).catch(() => null);
  return r && r.ok && Array.isArray(r.json) && r.json[0] ? String(r.json[0].good_to_know ?? '') : null;
}
export async function handleSalesContact(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const contact = await loadContact(site.id, id);
  if (!contact) {
    // A DELETE of a contact that is ALREADY gone is a success, not an error —
    // Eric tapping Delete twice (or on a stale roster) must not be told the
    // operation failed when the end state is exactly what he asked for. Any
    // other method still 404s.
    if (req.method === 'DELETE') {
      const gone = rows(await svc(`presence_contacts?id=eq.${id}&site_id=eq.${site.id}&deleted_at=not.is.null&select=id&limit=1`))[0];
      if (gone) return json({ data: { ok: true, deleted: true, already: true } }, 200, cors);
    }
    return json({ error: 'not_found', message: 'That contact is no longer here.' }, 404, cors);
  }

  if (req.method === 'GET') {
    const defs = await loadContactFieldDefs(site.id);
    const deals = rows(await svc(`presence_deals?contact_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,stage,expected_value_cents,expected_close,converted_client_id,updated_at&order=updated_at.desc&limit=100`));
    let events: any[] = [];
    if (deals.length) {
      const ids = deals.map((d: any) => d.id).filter(Boolean);
      events = rows(await svc(`presence_deal_events?site_id=eq.${site.id}&deal_id=in.(${ids.join(',')})&select=id,deal_id,kind,from_stage,to_stage,detail,actor,created_at&order=created_at.desc&limit=200`));
    }
    const composed = composeContactDetail(deals, events, { timelineLimit: 30 });
    const custom = normalizeFieldValues(defs, contact.custom);
    return json({ data: {
      contact: { id: contact.id, name: contact.name, email: contact.email, phone: contact.phone, company: contact.company, notes: String(contact.notes || '').split(CONNECT_INTENT_TAG).join('').trim(), created_at: contact.created_at, updated_at: contact.updated_at, custom,
        found_via: contact.found_via || '', job_title: contact.job_title || '', phone2: contact.phone2 || '', address: contact.address || {}, tags: Array.isArray(contact.tags) ? contact.tags : [],   // item 89
        good_to_know: await goodToKnowOf(site.id, id),   // sales item 211: null before APPLY-0287 (the record then shows no box)
        // sales item 357: the other addresses mail from them lands by ("Also writes from", with Remove); null when unread
        other_emails: await svc(`presence_person_emails?site_id=eq.${site.id}&contact_id=eq.${id}&select=id,email,added_by,created_at&order=created_at.asc&limit=20`).then((r) => (r.ok && Array.isArray(r.json) ? r.json.map((x: any) => ({ id: String(x.id), email: String(x.email || ''), added_by: String(x.added_by || '') })) : null), () => null) },
      deals: composed.deals, timeline: composed.timeline, last_contacted_at: composed.last_contacted_at,
      custom_fields: defs,
    } }, 200, cors);
  }

  if (req.method === 'PATCH') {
    let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
    const patch: Record<string, unknown> = {};
    if (b.name !== undefined) patch.name = clean(b.name, 120);
    if (b.phone !== undefined) patch.phone = clean(b.phone, 40);
    if (b.company !== undefined) patch.company = clean(b.company, 120);
    if (b.notes !== undefined) {
      const note = clean(b.notes, 100_000);   // sales item 382: said, never cut
      if (note.length > 2000) return json({ error: 'validation', message: `That note is too long: it’s ${note.length.toLocaleString('en-US')} characters, and a note holds 2,000. Shorten it, then save.` }, 422, cors);
      patch.notes = note;
    }
    if (b.found_via !== undefined) patch.found_via = normalizeFoundVia(b.found_via);   // item 69
    // sales item 211: "Good to know about them", the note AI help reads (APPLY-0287)
    if (b.good_to_know !== undefined) {
      if (b.good_to_know !== null && typeof b.good_to_know !== 'string') return json({ error: 'validation', message: 'Write the note in words.' }, 422, cors);
      patch.good_to_know = cleanNoteText(b.good_to_know ?? '', GOOD_TO_KNOW_MAX);
    }
    Object.assign(patch, contactMoreFrom(b));   // item 89: address, job title, second phone, tags
    // sales item 358: the same rules on edit as on add: a name or an email stays, and an email is one
    const nameAfter = 'name' in patch ? String(patch.name || '') : String(contact.name || '');
    const emailAfter = b.email !== undefined ? clean(b.email, 160) : String(contact.email || '');
    if (!nameAfter.trim() && !emailAfter.trim()) return json({ error: 'validation', message: 'A contact needs a name or an email.' }, 422, cors);
    if (b.email !== undefined && emailAfter.trim() && emailAfter.trim().toLowerCase() !== String(contact.email || '').trim().toLowerCase() && !validEmail(emailAfter.trim())) return json({ error: 'validation', message: 'That email doesn’t look right. Check it and try again.' }, 422, cors);
    if (b.email !== undefined) {
      const email = clean(b.email, 160).toLowerCase();
      if (email && email !== String(contact.email || '').toLowerCase()) {
        // keep the (site, email) uniqueness honest with a plain-language 409
        const dup = rows(await svc(`presence_contacts?site_id=eq.${site.id}&${emailMatch(email)}&id=neq.${id}&deleted_at=is.null&select=id&limit=1`))[0];
        if (dup) return json({ error: 'email_taken', message: 'Another contact already uses that email.' }, 409, cors);
      }
      patch.email = email;
    }
    // custom-field values: merge the incoming patch into the stored bag (only
    // defined keys; an empty value clears a field). Validated per type.
    let touchesCustom = false;
    if (b.custom !== undefined) {
      const defs = await loadContactFieldDefs(site.id);
      patch.custom = applyFieldValues(defs, contact.custom, b.custom);
      touchesCustom = true;
    }
    if (!Object.keys(patch).length) return json({ error: 'empty_update' }, 400, cors);
    let up = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${site.id}&select=id,name,email,phone,company,notes,updated_at,custom`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
    // sales item 404: the address their customer signs in with stays theirs when it is corrected. A new name with it is somebody else
    const same = (x: unknown, y: unknown) => String(x || '').trim().toLowerCase() === String(y || '').trim().toLowerCase();
    // ("Theo" filled out to "Theo Brand" is the same person). One that couldn't be kept is said, with what puts it right
    const kept = !(up.ok && rows(up)[0] && 'email' in patch && !same(patch.email, contact.email) && (same(nameAfter, contact.name) || sameName(nameAfter, contact.name)))
      || await (await import('../lib/customer_invoices.ts')).keepSignInAddress(site.id, { id, email: contact.email }, String(patch.email || ''));
    const note = kept ? {} : { warning: 'old_email_not_kept', message: `Saved, but we couldn’t keep ${contact.email} on their record just now. If they sign in with it, their next job may not show in their portal. Put it back, save, then change it again.` };
    // sales item 211, deploy-order tolerance: before APPLY-0287 the note has no column; it is saved alone, so it says so
    if (!up.ok && 'good_to_know' in patch && missingInsertColumns(up.json, up.text, ['good_to_know']).length) {
      return json({ error: 'fields_unavailable', message: '“Good to know about them” needs a quick database update before it can be saved.' }, 409, cors);
    }
    if (up.ok && rows(up)[0] && 'good_to_know' in patch) return json({ data: { ...rows(up)[0], good_to_know: patch.good_to_know, ...('found_via' in patch ? { found_via: patch.found_via } : {}) }, ...note }, 200, cors);
    // item 89, deploy-order tolerance: before APPLY-0166 the new fields can't be saved — the
    // rest of the save still goes through, and the answer says what didn't stick
    let moreLate: string[] = [];
    const morePresent = (CONTACT_MORE_COLS as readonly string[]).filter((c) => c in patch);
    if (!up.ok && morePresent.length) {
      moreLate = missingInsertColumns(up.json, up.text, morePresent).length ? morePresent : [];   // they arrive together (APPLY-0166)
      if (moreLate.length) {
        for (const c of moreLate) delete patch[c];
        if (!Object.keys(patch).length) return json({ error: 'fields_unavailable', message: 'The address, job title, second phone and tags need a quick database update before they can be saved.' }, 409, cors);
        up = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${site.id}&select=id,name,email,phone,company,notes,updated_at,custom`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
      }
    }
    if (up.ok && rows(up)[0] && moreLate.length) return json({ data: rows(up)[0], warning: 'fields_unavailable', message: 'Saved — the address, job title, second phone and tags need a quick database update before they stick.' }, 200, cors);
    // item 69, deploy-order tolerance: before APPLY-0143 there is no found_via column —
    // the rest of the save still goes through, and the answer says what didn't stick.
    let foundViaLate = false;
    if (!up.ok && 'found_via' in patch && missingInsertColumns(up.json, up.text, ['found_via']).length) {
      delete patch.found_via; foundViaLate = true;
      if (!Object.keys(patch).length) return json({ error: 'found_via_unavailable', message: '“How did they find you?” needs a quick database update before it can be saved.' }, 409, cors);
      up = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${site.id}&select=id,name,email,phone,company,notes,updated_at,custom`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
    }
    if (up.ok && rows(up)[0] && foundViaLate) return json({ data: rows(up)[0], warning: 'found_via_unavailable', message: 'Saved — “How did they find you?” needs a quick database update before it sticks.' }, 200, cors);
    if (up.ok && rows(up)[0] && 'found_via' in patch) return json({ data: { ...rows(up)[0], found_via: patch.found_via }, ...note }, 200, cors);
    // deploy-order tolerance: before 0097 the `custom` column doesn't exist — a
    // whole detail save (name/phone/notes) must not 502 over it.
    if (!up.ok && touchesCustom) {
      delete patch.custom;
      up = Object.keys(patch).length
        ? await svc(`presence_contacts?id=eq.${id}&site_id=eq.${site.id}&select=id,name,email,phone,company,notes,updated_at`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) })
        : up;
      if (up.ok) return json({ data: rows(up)[0], warning: 'custom_unavailable', message: 'Saved — custom fields need a quick update before they’ll stick.' }, 200, cors);
    }
    // sales item 358: a clash the look-up above didn't see (saved at the same moment) says what it is
    if (!up.ok && 'email' in patch && isUniqueViolation(up)) return json({ error: 'email_taken', message: 'Another contact already uses that email.' }, 409, cors);
    if (!up.ok || !rows(up)[0]) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
    return json({ data: rows(up)[0], ...note }, 200, cors);
  }

  if (req.method === 'DELETE') {
    // SOFT delete — `deleted_at`, the pattern every other removable entity in
    // this schema uses (0074 partial indexes; the deal DELETE above; the draft
    // proposal/agreement deletes). ONE row is written. Nothing cascades: the
    // deals, agreements, invoices, projects, bookings and reviews that reference
    // this contact are untouched, and their FKs still point at the row.
    //
    // ALWAYS TWO-STEP. A DELETE without ?confirm=1 writes NOTHING — it is a dry
    // run that answers 409 with the INVENTORY, so the browser can put the facts
    // in front of Eric ("Jordan has 1 deal, 1 signed agreement, 1 paid invoice
    // and 1 project") instead of a generic "Are you sure?". He decides; the
    // second DELETE carries ?confirm=1 and performs it. The dry run runs even
    // when nothing is attached, so no unconfirmed request can ever remove a
    // contact — the confirm is built from what the database actually says, not
    // from what the roster happened to be showing.
    const u = new URL(req.url);
    const confirmed = u.searchParams.get('confirm') === '1';
    const who = String(contact.name || contact.email || contact.phone || 'This contact');
    const { summary, unknown } = await contactAttachments(site.id, id);
    if (!confirmed) {
      // A count we could NOT take is reported as such. Claiming "nothing
      // attached" off a failed query is exactly the silent-catch defect this
      // codebase keeps paying for.
      const blind = unknown.length
        ? ` We couldn’t check ${listSentence(unknown)} just now, so there may be more attached than this shows.`
        : '';
      return json({
        error: summary.total > 0 ? 'has_history' : 'confirm_required',
        message: (attachmentWarning(who, summary)
          || `Nothing else in your workspace is attached to ${who} — no deals, invoices, projects or bookings.`) + blind,
        attachments: summary.counts, items: summary.items, converted: summary.converted,
        unknown, name: who, has_history: summary.total > 0,
      }, 409, cors);
    }
    const del = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ deleted_at: nowIso() }) });
    if (!del.ok) return json({ error: 'write_failed', message: `We couldn’t remove ${who} — the change didn’t reach the database (${del.status}). Nothing was deleted; please try again.` }, 502, cors);
    if (!rows(del)[0]) return json({ error: 'write_failed', message: `We couldn’t remove ${who} — no matching contact was updated. Refresh and try again.` }, 502, cors);
    return json({ data: { ok: true, deleted: true, name: who, kept: summary.counts, kept_items: summary.items } }, 200, cors);
  }

  return json({ error: 'method_not_allowed' }, 405, cors);
}

// ═══ PIPELINE SUMMARY (the calm "your numbers" rollup) ═══════════════════════
// The missing pipeline TOTAL: open value, won-this-month, win rate, per-stage —
// computed server-side over ALL the site's deals, because the deals list is PAGED
// (the browser only ever holds a page of ≤100, so it can't total them honestly).
// The pure summarizePipeline does the math; this just fetches the minimal columns.
// Site-scoped & studio-gated like every authed /sales/* route.
// ── Sales item 215: Home's "Money in", read and worked out the way Analytics' is (the reports
//    route below): paid invoices, retainer payments and money that went back, by the studio's
//    own day, for this month and last. 70 days back covers last month whatever the zone. ──
export async function readMoneyIn(site: SiteRow, now: string) {
  const since = encodeURIComponent(new Date(Date.parse(now) - 70 * 86400_000).toISOString());
  const [paid, events, back, tz] = await Promise.all([
    svcPages(`presence_invoices?site_id=eq.${site.id}&deleted_at=is.null&status=eq.paid&paid_at=gte.${since}&select=amount_cents,paid_at`, 'paid_at'),
    svcPages(`presence_deal_events?site_id=eq.${site.id}&kind=eq.invoice_paid&detail->>retainer=eq.true&created_at=gte.${since}&select=kind,detail,created_at`, 'created_at'),
    svcPages(`presence_money_returns?site_id=eq.${site.id}&counted_cents=gt.0&counted_at=gte.${since}&select=${RETURNED_SELECT}`, 'counted_at'),
    studioZone(site.id),
  ]);
  if (!paid || !events || !back) return null;   // a read that failed sends no figure, never a wrong one
  return moneyInMonths(revenueByMonth(paid.rows, now, retainerPayments(events.rows), returnedPayments(back.rows), tz));
}
export async function handleSalesSummary(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, cors);
  const namesP = loadStageLabels(site.id).catch(() => null);   // item 38 names; batch B: read with the others, not after
  const chancesP = loadStageChances(site.id);   // item 69: each open stage's chance (defaults when unreadable)
  const goalP = readReservedJson(site.id, RESERVED_NAMES.salesGoalAi);   // sales item 94: the month's goal (none when unreadable: the card stays away)
  // A solo studio's whole pipeline is small; scan a generous cap. `truncated`
  // tells the truth if we ever hit it — the totals are then a floor, never a
  // fabricated whole-set sum.
  const CAP = 2000;
  const moneyInP = readMoneyIn(site, nowIso()).catch(() => null);   // sales item 215: side by side with the reads below; a failed read sends none
  const [r, invR] = await Promise.all([
    svc(`presence_deals?site_id=eq.${site.id}&deleted_at=is.null&select=id,title,stage,expected_value_cents,converted_client_id,converted_at,updated_at&limit=${CAP}`),
    // AR rollup — "who owes me money" across every deal, in one place (a Salesforce
    // gap: invoices were only ever visible one-deal-at-a-time). Open invoices only;
    // processing_since (migration 0132) with the pre-0132 fallback.
    (async () => { let q = await svc(`presence_invoices?site_id=eq.${site.id}&deleted_at=is.null&status=eq.open&${SENT_INVOICE_FILTER}&select=amount_cents,due_date,processing_since&limit=1000`); /* sales item 141: an invoice nobody sent is not owed yet; before APPLY-0188 the plain reads */ if (!q.ok) q = await svc(`presence_invoices?site_id=eq.${site.id}&deleted_at=is.null&status=eq.open&select=amount_cents,due_date,processing_since&limit=1000`); if (!q.ok) q = await svc(`presence_invoices?site_id=eq.${site.id}&deleted_at=is.null&status=eq.open&select=amount_cents,due_date&limit=1000`); return q; })(),
  ]);
  if (!r.ok) return json({ error: 'read_failed', message: 'We couldn’t total your pipeline just now.' }, 502, cors);
  // item 65: overdue against the page's local day (?today=), the UTC day without it
  const today = callerToday(new URL(req.url).searchParams.get('today'), nowIso());
  // Oct 2026 (item 2): the SAME formula as /sales/receivables' total — outstanding
  // is what still WAITS on a client (upcoming + overdue); a processing payment is
  // on its way and gets its own number, so the Outstanding tile and the money band
  // can never disagree about the same invoice.
  const b = moneyBuckets(rows(invR), today);
  const ar = { outstanding_cents: b.upcoming.cents + b.overdue.cents, count: b.upcoming.count + b.overdue.count, overdue_cents: b.overdue.cents, overdue_count: b.overdue.count, processing_cents: b.processing.cents, processing_count: b.processing.count };
  // Phase 3: the win rate counts every closed deal (all time), not a rolling 90
  // days — three won deals read "100% (1 of 1)" under the old window.
  // item 104: "Won this month" on the caller's month and clock (?today= and ?tzo=), the UTC one without them
  // sales item 360: a win counts in the month it was won, as Analytics counts it, not the month of its last edit. Home's
  // six-month line and Recent wins come from here too. 215 days covers those six months; when the days can't be read
  // they aren't sent, and neither is the goal: the pages say so, or leave them out
  const at = nowIso(), tzo = callerOffsetMinutes(new URL(req.url).searchParams.get('tzo'));
  // builder item 812, sales item 493: a deal with no value is worth its invoices, as the list, its cards and Analytics say
  const mine = `site_id=eq.${site.id}`;
  const [closes, deals] = await Promise.all([readCloseDates(closedLately(rows(r), Date.parse(at), 215), mine), dealsAtWorth(rows(r), mine)]);
  const sum = summarizePipeline(deals, at, ALL_TIME_WINDOW_DAYS, { today, offsetMinutes: tzo }, closes.closedAt);
  const names = await namesP;   // item 38: the studio's own stage names
  if (names) sum.by_stage = sum.by_stage.map((s) => ({ ...s, label: names[s.stage] || s.label }));
  // item 69: "Expected" = each open deal's value times its stage's percent
  const chances = await chancesP;
  const ex = expectedValue(deals, chances);
  sum.by_stage = sum.by_stage.map((s) => ({ ...s, chance: chances[s.stage] ?? null, expected_cents: ex.by_stage[s.stage] ?? 0 }));
  // sales item 94: the month's goal against won this month and what open deals should still bring
  const goal = goalProgress(normalizeGoalAi(await goalP).goal_cents, sum.won_month.value_cents, ex.value_cents);
  const wins = closes.partial ? { won_month: null, goal: null } : { goal, won_months: wonByMonth(deals, at, tzo, closes.closedAt), recent_wins: recentWins(deals, Date.parse(at), 90, 6, closes.closedAt) };
  return json({ data: { ...sum, ar, expected: { value_cents: ex.value_cents }, ...wins, money_in: await moneyInP }, truncated: deals.length >= CAP }, 200, cors);
}

// ═══ RECEIVABLES — the "who owes me money" list behind the AR strip ═══
/** How far back the receivables payload's Paid bucket looks. */
const PAID_WINDOW_DAYS = 30;
/** Open invoices are read this many at a time, up to this many pages (5,000 open invoices). */
export const RECEIVABLES_PAGE = 500, RECEIVABLES_MAX_PAGES = 10;
export async function handleSalesReceivables(req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  // item 65: the page sends its local day as ?today= (older pages and the reports: UTC)
  try { return json({ data: await loadReceivables(site, callerToday(new URL(req.url).searchParams.get('today'), nowIso())) }, 200, cors); }
  catch { return json({ error: 'read_failed', message: 'Who owes you couldn’t load just now.' }, 502, cors); }   // batch D: never "all paid up" on a failed read
}
/** The receivables payload itself — shared with the agency home's "Needs you"
 *  (agency/routes.ts), so the money rows there, the roster's Outstanding column
 *  and Pipeline's Outstanding tile are the same rows under the same formula. */
export async function loadReceivables(site: SiteRow, todayYmd?: string) {
  // stripe_url rides along so the list rows can offer the SAME per-invoice
  // actions the deal drawer has (Send vs Resend label, Copy link) — chasing
  // payment is this list's whole point, and voiding a mistake shouldn't
  // require a detour through the deal.
  // processing_since lands with migration 0132 — deploy-order tolerant (full
  // select first, pre-0132 shape second) so Today's money band never blanks.
  const SEL = 'id,title,amount_cents,due_date,deal_id,created_at,stripe_url';
  // item 110 (K6): every open invoice, a page at a time. One read of 300 left a studio past
  // that with customers who "owe nothing" and an "Owes you" that undercounted without a word.
  // id breaks ties so pages never repeat or skip one.
  // sales item 81: the invoice's number rides along (APPLY-0167), so Who owes you can name it.
  // Each older shape is tried in turn, and the pages after the first keep the shape that worked.
  const page = (sel: string, off: number) => svc(`presence_invoices?site_id=eq.${site.id}&deleted_at=is.null&status=eq.open&select=${sel}&order=due_date.asc.nullslast,created_at.asc,id.asc&limit=${RECEIVABLES_PAGE}&offset=${off}`);
  // sales item 141: first_sent_at and link_gen (APPLY-0188) tell an invoice nobody sent yet
  let sel = `${SEL},processing_since,number,first_sent_at,link_gen`;
  let invR = await page(sel, 0);
  if (!invR.ok) { sel = `${SEL},processing_since,number`; invR = await page(sel, 0); }
  if (!invR.ok) { sel = `${SEL},processing_since`; invR = await page(sel, 0); }
  if (!invR.ok) { sel = SEL; invR = await page(sel, 0); }
  // final pass (Nov 8, batch D): open invoices that couldn't be read are a failure, never an
  // empty book — Who owes you said "all paid up", the overdue report $0 and Home's Needs you
  // left the money out without saying it was partial. Every caller has its honest path.
  if (!invR.ok) throw new Error('receivables_read_failed');
  const invs = rows(invR);
  for (let n = 1; n < RECEIVABLES_MAX_PAGES && rows(invR).length >= RECEIVABLES_PAGE; n++) {
    invR = await page(sel, n * RECEIVABLES_PAGE);
    if (!invR.ok) throw new Error('receivables_read_failed');   // part of the book is not the book
    invs.push(...rows(invR));
  }
  // Oct 2026 benchmark (item 2): the Paid bucket — what landed in the last 30
  // days — rides along so the band can show all four states from ONE list.
  // Best-effort: a failed read here drops the Paid bucket, never the band.
  const since = new Date(Date.now() - PAID_WINDOW_DAYS * 86400_000).toISOString();
  // sales items 126, 127: what came back through Stripe rides along, so the bucket counts what
  // was kept (APPLY-0233; before it, the old shape)
  const paidQ = (sel: string) => svc(`presence_invoices?site_id=eq.${site.id}&deleted_at=is.null&status=eq.paid&paid_at=gte.${encodeURIComponent(since)}&select=${sel}&order=paid_at.desc&limit=300`).catch(() => ({ ok: false, json: [] }));
  let paidR: { ok: boolean; json?: unknown } = await paidQ('id,title,amount_cents,status,paid_at,deal_id,refunded_cents,dispute_status,payment_for');
  if (!paidR.ok) paidR = await paidQ('id,title,amount_cents,status,paid_at,deal_id');
  const paidRows = rows(paidR);
  // Dec 13 2026 review, 04 #6: the parts paid toward each invoice in the window ride along (parts_cents
  // and payment_for), so money given back beyond the last part comes off the parts counted beside it
  const paidParts = partsCentsById(paidRows);
  const dealIds = [...new Set([...invs, ...paidRows].map((i: any) => i.deal_id).filter(Boolean))];
  const dealById: Record<string, string> = {};
  // Oct 2026 studio audit (change 10): each item also names the deal's CUSTOMER
  // (converted_client_id / converted_site_id) so the agency roster can total
  // what each client owes. Both null on an unconverted deal.
  const dealCustomer: Record<string, { client_id: string | null; site_id: string | null }> = {};
  const contactOfDeal = new Map<string, string>();
  // sales item 403: part of whose invoice is whose couldn't be read, so a customer's total may be short; Customers and Home say so
  let unsure = false;
  const known = (r: { ok: boolean; json?: unknown }) => { if (!r.ok) unsure = true; return rows(r); };
  if (dealIds.length) for (const d of known(await svc(`presence_deals?id=in.(${dealIds.join(',')})&site_id=eq.${site.id}&select=id,title,converted_client_id,converted_site_id,contact_id`))) {
    dealById[String(d.id)] = String(d.title || '');
    dealCustomer[String(d.id)] = { client_id: d.converted_client_id ? String(d.converted_client_id) : null, site_id: d.converted_site_id ? String(d.converted_site_id) : null };
    if (!d.converted_client_id && !d.converted_site_id && UUID_RE.test(String(d.contact_id || ''))) contactOfDeal.set(String(d.id), String(d.contact_id));
  }
  // sales item 375: a second deal for someone already a customer isn't converted, so its invoice was named by the
  // deal's title. Whose it is, by the studio's rule (lib/customer_invoices.ts), while they're still the studio's. Best-effort, like the names.
  if (contactOfDeal.size) {
    const got = await (await import('../lib/customer_invoices.ts')).customersOfPeopleForStudio(site.id, [...contactOfDeal.values()]), whose = got || new Map<string, string>();
    if (!got) unsure = true;
    const mine = [...new Set(whose.values())], links: any[] = [];
    for (let k = 0; k < mine.length; k += 100) links.push(...known(await svc(`presence_service_links?agency_site_id=eq.${site.id}&customer_client_id=in.(${mine.slice(k, k + 100).join(',')})&status=eq.active&select=customer_client_id,customer_site_id&limit=1000`).catch(() => ({ ok: false, json: [] }))));
    for (const [dealId, contactId] of contactOfDeal) {
      const id = whose.get(contactId) || '', theirs = links.filter((l: any) => String(l.customer_client_id) === id);
      if (theirs.length) dealCustomer[dealId] = { client_id: id, site_id: String(theirs.find((l: any) => l.customer_site_id)?.customer_site_id || '') || null };
    }
  }
  const customerOf = (dealId: unknown) => dealCustomer[String(dealId || '')] || { client_id: null, site_id: null };
  // builder item 615's follow-up: each invoice's customer by name, the name Customers gives them, so a
  // customer with no site of ours is named on Home's Waiting list (it found names by site, and fell
  // back to the deal's title). Best-effort: a failed read leaves the deal's title.
  const customerName = await invoiceCustomerNames(site.id, Object.values(dealCustomer)).catch(() => ({} as Record<string, string>));
  const today = todayYmd || nowIso().slice(0, 10);
  // `state` is the one formula (lib/money_state.ts) against the caller's day: the
  // page's local day when it sent ?today= (item 65), else the server's UTC day.
  // `overdue` stays for older page builds. Today re-runs the same mirrored formula
  // against the studio's local day, so its chips and the record's agree.
  // sales item 141: a draft (never sent) is not owed: it stays on its deal's Billing tab with its Send button, and off this list
  const items = invs.filter((i: any) => !invoiceNotSent(i)).map((i: any) => ({ id: i.id, number: i.number ?? null, title: String(i.title || 'Invoice'), amount_cents: Number(i.amount_cents) || 0, due_date: i.due_date, status: 'open', processing_since: i.processing_since || null, state: moneyState(i, today), overdue: moneyState(i, today) === 'overdue', deal_id: i.deal_id || null, deal: i.deal_id ? (dealById[String(i.deal_id)] || '') : '', stripe_url: i.stripe_url || null, client_id: customerOf(i.deal_id).client_id, customer_site_id: customerOf(i.deal_id).site_id, customer: customerName[String(customerOf(i.deal_id).client_id || '')] || null }));
  const paid = paidRows.map((i: any) => ({ id: i.id, title: String(i.title || 'Invoice'), amount_cents: Number(i.amount_cents) || 0, status: 'paid', state: moneyState({ ...i, status: 'paid', parts_cents: paidParts.get(String(i.id)) || 0 }, today), refunded_cents: Number(i.refunded_cents) || 0, dispute_status: i.dispute_status || null, paid_at: i.paid_at, deal_id: i.deal_id || null, deal: i.deal_id ? (dealById[String(i.deal_id)] || '') : '', ...(i.payment_for ? { payment_for: String(i.payment_for) } : {}), ...(paidParts.get(String(i.id)) ? { parts_cents: paidParts.get(String(i.id)) } : {}) }));
  const buckets = moneyBuckets([...items, ...paid], today);
  // total_cents = what is still WAITING on a client (upcoming + overdue) — a
  // processing payment is on its way, not due; it has its own number.
  return { items, paid, buckets, unsure, paid_window_days: PAID_WINDOW_DAYS, total_cents: buckets.upcoming.cents + buckets.overdue.cents, overdue_cents: buckets.overdue.cents, processing_cents: buckets.processing.cents };
}

/** Builder item 615's follow-up: the customers behind a studio's invoices, by name (lib/customer_names.ts,
 *  the business first, as Customers and Home's roster name them), keyed by their customer record. A
 *  customer nothing names is left out, so the caller keeps the deal's title. */
export async function invoiceCustomerNames(studioSiteId: string, customers: Array<{ client_id: string | null; site_id: string | null }>): Promise<Record<string, string>> {
  const siteOf = new Map<string, string | null>();
  for (const c of customers) if (c.client_id && UUID_RE.test(c.client_id) && !siteOf.get(c.client_id)) siteOf.set(c.client_id, c.site_id);
  const ids = [...siteOf.keys()];
  if (!ids.length) return {};
  const { loadCustomerNames } = await import('../lib/customer_names.ts');
  const recs = rows(await svc(`clients?id=in.(${ids.join(',')})&select=id,name&limit=1000`));
  const recName = new Map(recs.map((c: any) => [String(c.id), c.name]));
  const named = await loadCustomerNames(studioSiteId, ids.map((id) => ({ clientId: id, clientName: recName.get(id), customerSiteId: siteOf.get(id) || null })));
  const out: Record<string, string> = {};
  for (const id of ids) { const n = String(named[id]?.name || '').trim(); if (n && n !== 'Customer') out[id] = n; }
  return out;
}

// ═══ DEAL TASKS — first-class to-dos on a deal (Salesforce Activities parity) ═══
// Multiple to-dos, each with a due date + done-state, vs the old single "next step".
// All reads/writes tolerate migration 0108 not being applied yet (degrade to empty).
export async function handleDealTasksList(_req: Request, site: SiteRow, _principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  const path = (cols: string) => `presence_deal_tasks?site_id=eq.${site.id}&deal_id=eq.${dealId}&deleted_at=is.null&select=${cols}&order=status.asc,due_date.asc.nullslast,created_at.asc&limit=200`;
  let r = await svc(path('id,title,due_date,status,completed_at,created_at,assigned_to'));   // item 37: the owner (APPLY-0199)
  if (!r.ok) r = await svc(path('id,title,due_date,status,completed_at,created_at'));
  if (!r.ok) return json({ data: [] }, 200, cors);   // table not migrated yet → empty, never breaks the deal
  return json({ data: rows(r) }, 200, cors);
}
export async function handleDealTaskCreate(req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  // sales item 135: a to-do goes only on one of this studio's own deals. Another studio's
  // deal id, or a deleted deal, is refused the way every other deal route refuses it.
  const deal = rows(await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}&deleted_at=is.null&select=id&limit=1`))[0];
  if (!deal) return json({ error: 'not_found', message: 'That deal is no longer here.' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const title = clean(b.title, 200);
  if (!title) return json({ error: 'validation', message: 'Give the to-do a title.' }, 422, cors);
  const due = (typeof b.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.due_date)) ? b.due_date : null;
  // item 37: whoever adds a to-do owns it (before APPLY-0199 it saves without its owner)
  const row: Record<string, unknown> = { site_id: site.id, deal_id: dealId, title, due_date: due, status: 'open', ...(principal.userId && UUID_RE.test(principal.userId) ? { assigned_to: principal.userId } : {}) };
  let ins = await svc('presence_deal_tasks', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) });
  if (!ins.ok && 'assigned_to' in row && missingInsertColumns(ins.json, ins.text, ['assigned_to']).length) { delete row.assigned_to; ins = await svc('presence_deal_tasks', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) }); }
  if (!ins.ok || !rows(ins)[0]) return json({ error: 'write_failed', message: 'Deal to-dos need a database update (migration 0108) before they can be saved.' }, 502, cors);
  return json({ data: rows(ins)[0] }, 201, cors);
}
export async function handleDealTaskUpdate(req: Request, site: SiteRow, principal: Principal, taskId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(taskId)) return json({ error: 'bad_request' }, 400, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const patch: Record<string, unknown> = {};
  // sales item 83: a deleted to-do comes back from Recently deleted (404 when it isn't there)
  if (b.restore === true) {
    const up = await svc(`presence_deal_tasks?id=eq.${taskId}&site_id=eq.${site.id}&deleted_at=not.is.null&select=id,title`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ deleted_at: null }) });
    if (!up.ok) return json({ error: 'write_failed', message: 'We couldn’t bring that to-do back just now — please try again.' }, 502, cors);
    const row = rows(up)[0];
    return row ? json({ data: { ok: true, restored: true, id: row.id, title: String(row.title || 'To-do') } }, 200, cors) : json({ error: 'not_found', message: 'That to-do isn’t in Recently deleted. Refresh to see what’s there.' }, 404, cors);
  }
  if (b.delete === true) patch.deleted_at = nowIso();
  else if (b.status === 'done') { patch.status = 'done'; patch.completed_at = nowIso(); }
  else if (b.status === 'open') { patch.status = 'open'; patch.completed_at = null; }
  else if (b.title !== undefined) { const t = clean(b.title, 200); if (!t) return json({ error: 'validation', message: 'Say what needs doing.' }, 422, cors); patch.title = t; }
  // sales item 200: a to-do moves to another day (or to no day), and goes to someone else, in the same save as its words
  if (b.due_date !== undefined && !patch.deleted_at && b.status === undefined) {
    const due = b.due_date ? clean(b.due_date, 10) : '';
    if (due && !DATE_RE.test(due)) return json({ error: 'validation', message: 'The day must be a date (YYYY-MM-DD).' }, 422, cors);
    patch.due_date = due || null;
  }
  if (b.for !== undefined && !patch.deleted_at && b.status === undefined) {
    const f = b.for && typeof b.for === 'object' ? b.for : {};
    const t = await (await import('./todos.ts')).resolveTarget(site.id, { deal_id: f.deal_id, contact_id: f.contact_id, client_id: f.client_id });
    if ('error' in t) return json({ error: 'bad_target', message: t.error }, 422, cors);
    patch.deal_id = t.deal_id; patch.contact_id = t.contact_id; patch.client_id = t.client_id;
  }
  // item 37: the owner is changed on the to-do, to someone on the team (empty = the business owner)
  if (b.assigned_to !== undefined && !patch.deleted_at) { const o = ownerToSet(await teamOf(principal), b.assigned_to); if (!o.ok) return json({ error: 'validation', message: 'That person isn’t on your team.' }, 422, cors); patch.assigned_to = o.value; }
  if (!Object.keys(patch).length) return json({ error: 'bad_request' }, 400, cors);
  // sales item 200: only a to-do that is still here changes (a deleted one comes back from Recently deleted)
  const up = await svc(`presence_deal_tasks?id=eq.${taskId}&site_id=eq.${site.id}${patch.deleted_at ? '' : '&deleted_at=is.null'}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
  if (!up.ok) return json({ error: 'write_failed', message: 'That didn’t save. Try again in a moment.' }, 502, cors);
  // sales item 358: a to-do deleted in another tab (or not this studio's) changed nothing: said, never "saved"
  if (!rows(up).length) return json({ error: 'not_found', message: 'That to-do isn’t here any more.' }, 404, cors);
  // sales item 222: ticked, moved, deleted or given to someone else, its "Overdue" reminder goes
  if (patch.deleted_at || patch.status === 'done' || 'due_date' in patch || 'deal_id' in patch) await clearDealReminders(site.client_id, { taskIds: [taskId] });
  return json({ data: { ok: true } }, 200, cors);
}

// ═══ FIXED REPORTS — Analytics' five printable tables (sales review item 33) ═══
// Revenue by month against last year · open deals by stage with days in stage ·
// won and not a fit (by source, by reason) · enquiries by page · overdue
// invoices. Each read is best-effort: a failed one marks ITS report unavailable,
// never a false zero. The shaping lives in lib/sales_reports.ts.
export async function handleSalesReports(_req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  const now = nowIso();
  const failed = new Set<string>();
  const labelsP = loadStageLabels(site.id).catch(() => undefined);   // item 38 names; batch B: read with the others, not after
  const chancesP = loadStageChances(site.id);   // item 69: each stage's percent, for the expected column
  const read = async (key: string, path: string) => { try { const r = await svc(path); if (!r.ok) { failed.add(key); return []; } return rows(r); } catch { failed.add(key); return []; } };
  const since24 = new Date(Date.now() - 2 * 366 * 86400_000).toISOString();
  const since365 = new Date(Date.now() - 366 * 86400_000).toISOString();
  // sales item 120 (code pass finding 54): revenue is every payment, page by page (one read
  // answers 1,000 rows at most): paid invoices, and retainer charges, which are only ever a
  // deal event. Either read failing marks revenue unavailable, never a number that is low.
  const pages = async (key: string, path: string, order: string) => { const r = await svcPages(path, order).catch(() => null); if (!r) { failed.add(key); return []; } return r.rows; };
  const [paid, retainerEvents, deals, subs, rcv, returnedRows] = await Promise.all([
    pages('revenue', `presence_invoices?site_id=eq.${site.id}&deleted_at=is.null&status=eq.paid&paid_at=gte.${encodeURIComponent(since24)}&select=amount_cents,paid_at`, 'paid_at'),
    pages('revenue', `presence_deal_events?site_id=eq.${site.id}&kind=eq.invoice_paid&detail->>retainer=eq.true&created_at=gte.${encodeURIComponent(since24)}&select=kind,detail,created_at`, 'created_at'),
    // item 69: found_via rides along; before APPLY-0143 the same read without it
    // builder item 411: every deal and every enquiry, a page at a time (limit=2000 and 5000 quietly got 1,000)
    (async () => {
      const cols = 'id,title,stage,source,source_submission_id,expected_value_cents,created_at,updated_at,converted_client_id,converted_at,lost_reason';
      const r = await svcPages(`presence_deals?site_id=eq.${site.id}&deleted_at=is.null&select=${cols},found_via`, 'id').catch(() => null);
      return r ? r.rows : pages('deals', `presence_deals?site_id=eq.${site.id}&deleted_at=is.null&select=${cols}`, 'id');
    })(),
    pages('enquiries', `presence_form_submissions?site_id=eq.${site.id}&spam=is.false&created_at=gte.${encodeURIComponent(since365)}&select=id,source_page,status,created_at`, 'id'),
    loadReceivables(site).catch(() => { failed.add('overdue'); return null; }),
    // sales items 126, 127: refunds made in Stripe and disputes lost, off the month they happened
    pages('revenue', `presence_money_returns?site_id=eq.${site.id}&counted_cents=gt.0&counted_at=gte.${encodeURIComponent(since24)}&select=${RETURNED_SELECT}`, 'counted_at'),
  ]);
  // when each open deal last moved INTO its current stage
  const open = deals.filter((d: any) => REPORT_OPEN_STAGES.includes(String(d.stage)) && !d.converted_client_id);
  const lastMoveInto: Record<string, string> = {};
  const stageOf = new Map(open.map((d: any) => [String(d.id), String(d.stage)]));
  const openChunks: string[][] = [];
  for (let i = 0; i < open.length; i += 100) { const ids = open.slice(i, i + 100).map((d: any) => String(d.id)).filter((x: string) => UUID_RE.test(x)); if (ids.length) openChunks.push(ids); }
  // batch B (final pass, Nov 8): the batches side by side, like the close dates below
  // builder item 411: paged, oldest first, then turned so the newest move wins below
  for (const ev of await Promise.all(openChunks.map((ids) => pages('stages', `presence_deal_events?site_id=eq.${site.id}&kind=eq.stage_change&deal_id=in.(${ids.join(',')})&select=deal_id,to_stage,created_at`, 'created_at').then((x) => x.reverse())))) {
    for (const e of ev) { const k = String(e.deal_id); if (!lastMoveInto[k] && String(e.to_stage) === stageOf.get(k)) lastMoveInto[k] = String(e.created_at); }
  }
  // F5 (final pass): when each closed deal actually closed — its newest move into
  // Won or Not a fit — so a later edit can't pull an old deal into the window.
  // Chunks run side by side; a failed read marks the report partial, never wrong.
  // Bug hunt H1: one reader, shared with the dashboard's tiles (lib/deal_closes.ts)
  // sales item 493: each deal at what Pipeline says it is worth
  const [{ closedAt }, worth] = await Promise.all([
    readCloseDates(deals, `site_id=eq.${site.id}`, async (path) => { const r = await svcPages(path, 'created_at').catch(() => null); if (!r) { failed.add('closes'); return null; } return r.rows.reverse(); }),
    dealsAtWorth(deals, `site_id=eq.${site.id}`),
  ]);
  const becameDeal = new Set<string>(deals.map((d: any) => String(d.source_submission_id || '')).filter(Boolean));
  const dealsOff = failed.has('deals');   // the pipeline and won/lost reports both stand on the deals read
  return json({ data: {
    generated_at: now,
    // sales item 152: months are cut on the studio's own day (its location's zone, Pacific without one)
    revenue: failed.has('revenue') ? { unavailable: true } : revenueByMonth(paid, now, retainerPayments(retainerEvents), returnedPayments(returnedRows), await studioZone(site.id)),
    pipeline: dealsOff ? { unavailable: true } : { ...dealsByStage(worth, lastMoveInto, now, await labelsP, await chancesP), partial: failed.has('stages') },
    outcomes: dealsOff ? { unavailable: true } : { ...wonAndLost(worth, now, 365, closedAt), partial: failed.has('closes') },
    enquiries: failed.has('enquiries') ? { unavailable: true } : enquiriesBySource(subs, becameDeal, now),
    overdue: failed.has('overdue') || !rcv ? { unavailable: true } : overdueInvoices((rcv as any).items || [], callerToday(new URL(_req.url).searchParams.get('today'), now)),   // sales item 345
  } }, 200, cors);
}

// ═══ MY TASKS — Home's one list of the studio's own to-dos (sales review item 29) ═══
// Next steps on open deals · open deal to-dos (not on a lost deal) · studio-side
// project tasks (unassigned or mine) on active/on-hold projects. Every read is
// best-effort: a failed slot contributes nothing and `partial` says so, never a
// false "nothing to do". The rule lives in lib/my_tasks.ts.
// Shared with the calendar link (item 46), which puts the dated ones in Google Calendar.
export async function loadMyTasks(siteId: string, userId: string | null, team: Team | null = null): Promise<{ all: ReturnType<typeof buildMyTasks>; partial: boolean; cut: boolean }> {
  let partial = false;
  // sales item 246: each read takes one more than it keeps, so a list that stops at its cap says so (`cut`)
  // instead of quietly ending at 200
  let cut = false;
  const keep = <T,>(list: T[], n: number): T[] => { if (list.length > n) { cut = true; return list.slice(0, n); } return list; };
  const read = async (path: string) => { try { const r = await svc(path); if (!r.ok) { partial = true; return []; } return rows(r); } catch { partial = true; return []; } };
  // item 85: a to-do may be for a person or a customer (APPLY-0173); before it, the older select
  const tasksPath = (cols: string) => `presence_deal_tasks?site_id=eq.${siteId}&status=eq.open&deleted_at=is.null&select=${cols}&order=due_date.asc.nullslast,created_at.asc&limit=201`;   // batch B: ordered, so the cap keeps the soonest
  const [dealsRead, dealTasksRead, projectTasksRead] = await Promise.all([
    read(`presence_deals?site_id=eq.${siteId}&deleted_at=is.null&stage=in.(lead,qualified,proposal,contract)&select=id,title,stage,next_step,next_step_at,assigned_to&order=updated_at.desc&limit=201`),
    // item 37: each to-do's owner (APPLY-0199), then the item 85 select, then the oldest
    svc(tasksPath('id,deal_id,contact_id,client_id,prospect_id,title,due_date,status,assigned_to'))   // sales item 255: the prospect (APPLY-0655)
      .then((r) => r.ok ? r : svc(tasksPath('id,deal_id,contact_id,client_id,title,due_date,status,assigned_to')))
      .then((r) => r.ok ? rows(r) : svc(tasksPath('id,deal_id,contact_id,client_id,title,due_date,status')).then((r2) => r2.ok ? rows(r2) : read(tasksPath('id,deal_id,title,due_date,status'))))
      .catch(() => read(tasksPath('id,deal_id,title,due_date,status'))),
    read(`presence_tasks?site_id=eq.${siteId}&status=in.(todo,in_progress,blocked)&client_action_required=eq.false&deleted_at=is.null&select=id,project_id,title,status,due_date,assigned_to,client_action_required,sort_order&order=due_date.asc.nullslast,created_at.asc&limit=301`),   // batch B: ordered, so the cap keeps the soonest
  ]);
  const deals = keep(dealsRead, 200), dealTasks = keep(dealTasksRead as any[], 200), projectTasks = keep(projectTasksRead, 300);
  const ids = (list: any[], k: string) => [...new Set(list.map((x) => String(x?.[k] || '')).filter((x) => UUID_RE.test(x)))];
  const dealIds = ids(dealTasks, 'deal_id'), projIds = ids(projectTasks, 'project_id');
  const personIds = ids(dealTasks, 'contact_id'), customerIds = ids(dealTasks, 'client_id'), prospectIds = ids(dealTasks, 'prospect_id');
  const [taskDeals, projects, people, customers, prospects] = await Promise.all([
    dealIds.length ? read(`presence_deals?id=in.(${dealIds.join(',')})&site_id=eq.${siteId}&deleted_at=is.null&select=id,title,stage`) : Promise.resolve([]),
    projIds.length ? read(`presence_projects?id=in.(${projIds.join(',')})&site_id=eq.${siteId}&deleted_at=is.null&select=id,name,status`) : Promise.resolve([]),
    personIds.length ? read(`presence_contacts?id=in.(${personIds.join(',')})&site_id=eq.${siteId}&select=id,name,email,deleted_at`) : Promise.resolve([]),
    customerIds.length ? read(`clients?id=in.(${customerIds.join(',')})&select=id,name,email`) : Promise.resolve([]),
    prospectIds.length ? read(`presence_prospects?id=in.(${prospectIds.join(',')})&site_id=eq.${siteId}&select=id,business_name,deleted_at`) : Promise.resolve([]),
  ]);
  // item 37: with a second person on the team, My tasks is yours (a deal or to-do with no owner is the business owner's)
  const mine = team && team.ids.length > 1 ? (o: unknown) => isMine(team, o) : undefined;
  return { all: buildMyTasks({ deals, dealTasks, taskDeals, projectTasks, projects, userId, people, customers, prospects, mine }), partial, cut };
}
export async function handleSalesMyTasks(_req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const { all, partial, cut } = await loadMyTasks(site.id, principal.userId || null, await teamOf(principal));
  // sales item 158: `now` is what Home's heading counts (not the project steps waiting behind an earlier one),
  // over the whole list, so it matches To-dos' "open" past the 50 Home shows
  return json({ data: { items: all.slice(0, MY_TASKS_MAX), total: all.length, now: all.filter((t) => !t.later).length, partial, cut } }, 200, cors);
}

// ═══ DEALS ═══
export async function handleSalesDeals(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (req.method === 'GET') {
    const u = new URL(req.url);
    const stage = u.searchParams.get('stage');
    const q = clean(u.searchParams.get('q'), 80).replace(/[(),*"\\]/g, ' ').trim();   // L2: neutralize PostgREST filter grammar
    const limit = clampLimit(u.searchParams.get('limit'));
    const offset = Math.max(0, Math.trunc(Number(u.searchParams.get('offset'))) || 0);
    // next_step/next_step_at land with migration 0089 — try the full select, fall
    // back to the pre-0089 shape so a deploy ahead of the migration never breaks
    // the pipeline list.
    // item 90: created_at rides along for the "Added this month" filter
    // item 37: assigned_to (the owner, 0074) rides along, and mine=1 asks for the caller's own
    const baseCols = 'id,title,stage,source,expected_value_cents,expected_close,contact_id,converted_client_id,assigned_to,updated_at,created_at';
    const mine = u.searchParams.get('mine') === '1' ? mineFilter(await teamOf(principal)) : '';
    // sales item 121: the board asks for the OPEN deals only (open=1), page by page, so an open deal
    // nobody has touched for months never drops off behind a hundred newer won ones. And the name
    // search is a filter PostgREST reads: `title=ilike.*q*` (it was `&title.ilike.*q*`, a part with no
    // "=" that PostgREST quietly ignores, so + Create's search by deal name found only what was already loaded).
    const openOnly = u.searchParams.get('open') === '1';
    // sales item 188: people=1 (Pipeline's search box) finds a deal by its person's name, email or
    // company too, the way the page's own filter matches what is loaded. Removed people count: their deals are still theirs.
    let who = '';
    // sales item 413: "jose" finds José's deals, and "cafe luna" the deal called Café Luna
    const like = encodeURIComponent(`*${q}*`), near = mine ? '' : encodeURIComponent(letterPattern(q)), titled = `title.ilike.${like}${near ? `,title.imatch.${near}` : ''}`;
    if (q && u.searchParams.get('people') === '1' && !mine) {
      const found = await svc(`presence_contacts?site_id=eq.${site.id}&or=(name.ilike.${like},email.ilike.${like},company.ilike.${like}${near ? `,name.imatch.${near},company.imatch.${near}` : ''})&select=id&limit=200`).catch(() => null);
      const ids = (found ? rows(found) : []).map((c: any) => String(c.id)).filter((x: string) => UUID_RE.test(x));
      if (ids.length) who = `&or=(${ids.length > 100 ? `title.ilike.${like}` : titled},contact_id.in.(${ids.join(',')}))`;   // an address has only so much room
    }
    const filters = `${openOnly ? `&stage=in.(${REPORT_OPEN_STAGES.join(',')})&converted_client_id=is.null` : stage && isStage(stage) ? `&stage=eq.${stage}` : ''}${who || (q ? near ? `&or=(${titled})` : `&title=ilike.*${encodeURIComponent(q)}*` : '')}${mine}`;
    // id breaks ties in the order, so offset pages never repeat or skip a deal (item 66's rule for contacts)
    const order = 'updated_at.desc,id.desc';
    // item 105: found_via (APPLY-0143) rides along for the list's "Where they came from" chart, then the same read without it.
    // builder item 503: the to-do picker's deals in one call (id, title, stage), up to PICK_PAGE a page, with
    // the list's own filters (open=1 is the open stages, not yet a customer); the answer says its page size
    if (u.searchParams.get('fields') === 'pick') {
      const pickLimit = Math.min(PICK_PAGE, Math.max(1, Math.trunc(Number(u.searchParams.get('limit'))) || PICK_PAGE));
      const pr = await svc(`presence_deals?site_id=eq.${site.id}&deleted_at=is.null&select=id,title,stage,converted_client_id&order=${order}&limit=${pickLimit}&offset=${offset}${filters}`);
      if (!pr.ok) return json({ error: 'read_failed', message: 'Deals couldn’t load just now.' }, 502, cors);
      return json({ data: rows(pr), limit: pickLimit, offset }, 200, cors);
    }
    let r = await svc(`presence_deals?site_id=eq.${site.id}&deleted_at=is.null&select=${baseCols},next_step,next_step_at,found_via&order=${order}&limit=${limit}&offset=${offset}${filters}`);
    if (!r.ok) r = await svc(`presence_deals?site_id=eq.${site.id}&deleted_at=is.null&select=${baseCols},next_step,next_step_at&order=${order}&limit=${limit}&offset=${offset}${filters}`);
    if (!r.ok) r = await svc(`presence_deals?site_id=eq.${site.id}&deleted_at=is.null&select=${baseCols}&order=${order}&limit=${limit}&offset=${offset}${filters}`);
    if (!r.ok) return json({ error: 'read_failed', message: 'We couldn’t load your pipeline just now.' }, 502, cors);
    const deals = rows(r);
    // "Last contacted" per card — ONE extra query over the manual activities
    // (kind='note') for the page's deals, folded to the latest occurred_at each.
    // The thing an owner most wants at a glance, without an N+1.
    if (deals.length) {
      // builder item 503: the four reads below need only the page's deals, so they go out side by side
      // (they waited one after another: notes, agreements, open invoices, names); each keeps its own fallback
      await Promise.all([
        (async () => {
          try {
            const ids = deals.map((d: any) => d.id).filter(Boolean);
            const acts = rows(await svc(`presence_deal_events?site_id=eq.${site.id}&kind=eq.note&deal_id=in.(${ids.join(',')})&select=deal_id,detail,created_at&order=created_at.desc&limit=1000`));
            const latest: Record<string, string> = {};
            for (const a of acts) {
              const d = a && typeof a.detail === 'object' ? a.detail : null;
              if (!d || !isTalkKind(d.activity_kind)) continue;   // what was logged as talking to them, never a note (sales item 454)
              const at = (typeof d.occurred_at === 'string' && d.occurred_at) || String(a.created_at || '');
              if (at && (!latest[a.deal_id] || at > latest[a.deal_id])) latest[a.deal_id] = at;
            }
            for (const d of deals) d.last_contacted_at = latest[d.id] || null;
          } catch { /* the list still loads without the last-contacted hint */ }
        })(),
        (async () => {
          // Agreement-signed flag per card — ONE query for signed contracts among the
          // page's deals, so a signed deal reads "Agreement signed ✓" instead of the
          // stale "Agreement out" (the drawer already knew; the list badge didn't).
          try {
            const ids = deals.map((d: any) => d.id).filter(Boolean);
            const signed = new Set(rows(await svc(`presence_contracts?site_id=eq.${site.id}&status=eq.signed&deal_id=in.(${ids.join(',')})&deleted_at=is.null&select=deal_id`)).map((c: any) => c.deal_id));
            for (const d of deals) d.agreement_signed = signed.has(d.id);
          } catch { /* badge falls back to the plain stage label */ }
        })(),
        (async () => {
          // item 90: what each deal is still owed (open invoices, not a payment already on its way),
          // for the list's "Owes you money" filter. null = couldn't tell (the filter then says so)
          try {
            const ids = deals.map((d: any) => d.id).filter(Boolean);
            let ir = await svc(`presence_invoices?site_id=eq.${site.id}&status=eq.open&deleted_at=is.null&${SENT_INVOICE_FILTER}&deal_id=in.(${ids.join(',')})&select=deal_id,amount_cents,status,processing_since&limit=1000`);   // sales item 141: sent ones only
            if (!ir.ok) ir = await svc(`presence_invoices?site_id=eq.${site.id}&status=eq.open&deleted_at=is.null&deal_id=in.(${ids.join(',')})&select=deal_id,amount_cents,status,processing_since&limit=1000`);
            if (!ir.ok) ir = await svc(`presence_invoices?site_id=eq.${site.id}&status=eq.open&deleted_at=is.null&deal_id=in.(${ids.join(',')})&select=deal_id,amount_cents,status&limit=1000`);
            if (!ir.ok) throw new Error('invoices');
            const owed: Record<string, number> = {};
            for (const i of rows(ir)) if (!i.processing_since) owed[i.deal_id] = (owed[i.deal_id] || 0) + (Number(i.amount_cents) || 0);
            for (const d of deals) d.owes_cents = owed[d.id] || 0;
          } catch { for (const d of deals) d.owes_cents = null; }
        })(),
        // builder item 812 (live check Dec 20): every invoice tied to each deal, however it was made (an unsent one too:
        // the read above counts sent ones only), so Pipeline's worth, its card and its panel never read $0 beside one.
        // null = couldn't tell: the page then keeps the deal's own value
        (async () => {
          try {
            const ids = deals.map((d: any) => d.id).filter(Boolean);
            const ir = await svc(`presence_invoices?site_id=eq.${site.id}&deal_id=in.(${ids.join(',')})&${DEAL_WORTH_INVOICES}&select=id,deal_id,title,number,amount_cents,status,purpose,stripe_url,first_sent_at,link_gen,processing_since&order=created_at.asc,id.asc&limit=1000`);
            if (!ir.ok) throw new Error('invoices');
            const by: Record<string, any[]> = {};
            for (const i of rows(ir)) (by[i.deal_id] = by[i.deal_id] || []).push({ id: i.id, title: i.title || null, number: i.number ?? null, amount_cents: Number(i.amount_cents) || 0, status: i.status, purpose: i.purpose || null, not_sent: invoiceNotSent(i), processing: !!i.processing_since });
            for (const d of deals) { const l = by[d.id] || []; d.invoices = l; d.invoiced_cents = l.reduce((a: number, i: any) => a + i.amount_cents, 0); }
          } catch { for (const d of deals) { d.invoices = null; d.invoiced_cents = null; } }
        })(),
        // sales item 298: Home names each deal by the person it's with (with=names), not by its title with
        // the title's initials; one read for the page's people. Pipeline reads its contacts itself.
        u.searchParams.get('with') === 'names' ? (async () => {
          try {
            const cids = [...new Set(deals.map((d: any) => String(d.contact_id || '')).filter((x: string) => UUID_RE.test(x)))];
            const people = cids.length ? rows(await svc(`presence_contacts?site_id=eq.${site.id}&id=in.(${cids.join(',')})&select=id,name,company,email&limit=1000`)) : [];
            const byId = new Map(people.map((c: any) => [String(c.id), c]));
            for (const d of deals) { const c: any = byId.get(String(d.contact_id || '')); d.contact_name = c ? (String(c.name || '').trim() || String(c.company || '').trim() || String(c.email || '').trim() || null) : null; }
          } catch { /* Home falls back to the deal's title */ }
        })() : Promise.resolve(),
      ]);
    }
    // Sales review B4: a closed deal whose next step names work that is behind
    // it ("Sign Contract" on a Won deal) read as overdue in red. The page hides
    // a finished step and never paints a closed deal's step as due.
    for (const d of deals as any[]) {
      if ((d.stage === 'won' || d.stage === 'lost') && d.next_step) d.next_step_done = nextStepStaleAfter(d.next_step, 'won');
    }
    return json({ data: deals, limit, offset }, 200, cors);
  }
  if (req.method === 'POST') {
    let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
    const title = clean(b.title, 200);
    if (!title) return json({ error: 'validation', message: 'A deal needs a title.' }, 422, cors);
    const worth = centsSent(b.expected_value_cents);   // builder item 996: words were saved as $0, and more than $1,000,000 as $1,000,000
    if (worth === undefined) return json({ error: 'validation', field: 'expected_value_cents', message: amountSays() }, 422, cors);
    let contactId: string | null = UUID_RE.test(b.contact_id || '') ? b.contact_id : null;
    if (contactId) { // tenant guard: the contact must belong to this site
      const c = await svc(`presence_contacts?id=eq.${contactId}&site_id=eq.${site.id}&select=id&limit=1`);
      if (!rows(c)[0]) return json({ error: 'bad_contact', message: 'That contact isn’t in this workspace.' }, 422, cors);
    }
    let srcSub: string | null = UUID_RE.test(b.source_submission_id || '') ? b.source_submission_id : null;
    // The enquiry TEXT travels with the deal. The one-tap "→ Deal" (the Inbox enquiry pane)
    // only ever carried name/email, so the message that started the whole
    // relationship — "we need a site before our March opening" — was lost the
    // moment the enquiry became a deal, and the drawer showed a bare "No notes".
    // The same tenant-guard read that validates the submission also fetches its
    // message; it lands in the deal's notes (visible + editable in Details) and
    // rides the immutable 'created' event so the record keeps it even after the
    // notes are rewritten. Server-side on purpose: EVERY creator that links a
    // submission gets this, not just the leads page.
    let enquiry = '';
    if (srcSub) {
      const s = await svc(`presence_form_submissions?id=eq.${srcSub}&site_id=eq.${site.id}&select=id,message&limit=1`);
      const sub = rows(s)[0];
      if (!sub) srcSub = null; else enquiry = clean(sub.message, 2000);
    }
    // P2-F G1 — DEDUPE conversion: a website enquiry becomes at most ONE deal.
    // A second "add to pipeline" click (or a retry) returns the existing deal
    // instead of creating a duplicate.
    if (srcSub) {
      const existing = rows(await svc(`presence_deals?site_id=eq.${site.id}&source_submission_id=eq.${srcSub}&deleted_at=is.null&select=id,title,stage,source,expected_value_cents,expected_close,contact_id,converted_client_id,updated_at&limit=1`))[0];
      if (existing) return json({ data: existing, already_converted: true }, 200, cors);
    }
    const closeDate = b.expected_close ? clean(b.expected_close, 10) : '';
    if (closeDate && !DATE_RE.test(closeDate)) return json({ error: 'validation', message: 'Expected close must be a date (YYYY-MM-DD).' }, 422, cors);
    // sales review item 32: an imported deal may start at any OPEN stage (it was
    // already there in the old tool). Won stays convert-only; Not a fit is not imported.
    const startStage = (!srcSub && ['qualified', 'proposal', 'contract'].includes(String(b.stage))) ? String(b.stage) : 'lead';
    // item 69: how they found you: the pick, else "Website" for a website enquiry, else what their contact says
    let foundVia = normalizeFoundVia(b.found_via);
    if (!foundVia && srcSub) foundVia = 'Website';
    if (!foundVia && contactId) {
      const fr = await svc(`presence_contacts?id=eq.${contactId}&site_id=eq.${site.id}&select=found_via&limit=1`).catch(() => null);   // before APPLY-0143 this 400s: nothing to inherit
      foundVia = fr && fr.ok ? normalizeFoundVia(rows(fr)[0]?.found_via) : '';
    }
    // item 37: whoever adds a deal owns it; one made from a website enquiry starts with the business
    // owner; a named owner must be on the team
    let owner: string | null = principal.userId && UUID_RE.test(principal.userId) ? principal.userId : null;
    if (srcSub || b.assigned_to !== undefined) {
      const team = await teamOf(principal);
      if (b.assigned_to !== undefined) { const o = ownerToSet(team, b.assigned_to); if (!o.ok) return json({ error: 'validation', message: 'That person isn’t on your team.' }, 422, cors); owner = o.value; }
      else owner = team.owner || owner;
    }
    const ins = await insertWithFoundVia('presence_deals', { site_id: site.id, contact_id: contactId, title, stage: startStage, ...(owner ? { assigned_to: owner } : {}),
        source: clean(b.source, 40) || (srcSub ? 'website_form' : 'manual'), source_submission_id: srcSub,
        expected_value_cents: worth || 0,
        expected_close: closeDate || null, notes: clean(b.notes, 2000) || (enquiry ? clean(`Website enquiry: ${enquiry}`, 2000) : ''),
        ...(foundVia ? { found_via: foundVia } : {}) });
    if (!ins.ok || !rows(ins)[0]) return json({ error: 'write_failed', message: 'That deal didn’t save — please try again.' }, 502, cors);
    const deal = rows(ins)[0];
    // Mark the originating website enquiry converted (system status) so the leads
    // inbox reflects it and it can't be converted again.
    if (srcSub) await svc(`presence_form_submissions?id=eq.${srcSub}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'converted' }) }).catch(() => {});
    // detail (a real jsonb column) carries the submission link + the enquiry
    // text. It used to ride source_submission_id as a TOP-LEVEL key — a column
    // presence_deal_events does not have — so PostgREST 400'd the insert and
    // dealEvent's best-effort catch swallowed it: the 'created' event was never
    // written at all. The link now lives where the schema can keep it.
    await dealEvent(site.id, deal.id, 'created', principal, { to_stage: startStage, detail: { source_submission_id: srcSub, ...(enquiry ? { enquiry: enquiry.slice(0, 500) } : {}) } });
    return json({ data: deal }, 201, cors);
  }
  return json({ error: 'method_not_allowed' }, 405, cors);
}

/** Sales item 139: what still has to be settled before a deal may be deleted, in the words the
 *  Delete button shows ("Cancel the retainer and void invoice #0012 first"), or '' when nothing.
 *  A sent invoice is one with a pay link, a first-sent day, an earlier link, or a payment settling
 *  (the same rule as lib/money_state.ts invoiceNotSent); a draft nobody sent goes with the deal.
 *  A read that fails refuses too: "delete, and hope" is the wrong default for money. */
export async function moneyStillRunning(siteId: string, dealId: string, retainer: unknown): Promise<string> {
  const parts = await runningOn(siteId, dealId, retainer);
  if (!parts) return 'We couldn’t check this deal’s invoices just now, so it wasn’t deleted. Try again in a moment.';
  if (!parts.length) return '';
  const what = andList(parts);
  return `This deal still has money running. ${what.charAt(0).toUpperCase() + what.slice(1)} first, then delete it.`;
}
const andList = (parts: string[]): string => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);
/** What still runs on a deal, each as what to do about it, or null when it couldn't be read. `stays`: the deal stays and only its
 *  customer goes, so what would go by itself later counts too. */
async function runningOn(siteId: string, dealId: string, retainer: unknown, stays = false): Promise<string[] | null> {
  const parts: string[] = [], called = (i: any): string => `“${String(i.title || 'Invoice').slice(0, 60)}”`;
  const r = retainer && typeof retainer === 'object' ? retainer as { status?: unknown; ends_at?: unknown; extra_subscription_ids?: unknown[] } : null;
  const extra = Array.isArray(r?.extra_subscription_ids) && r!.extra_subscription_ids!.length > 0;
  // one that is set to end charges nothing more, and there is nothing left to press about it
  if (r && !(stays && r.status === 'active' && r.ends_at && !extra) && (r.status === 'active' || r.status === 'past_due' || r.status === 'pending' || extra)) parts.push(r.status === 'pending' ? 'cancel the retainer that is waiting for approval' : 'cancel the retainer');
  let q = await svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${siteId}&status=eq.open&deleted_at=is.null&payment_for=is.null&select=id,number,title,stripe_url,first_sent_at,link_gen,processing_since${stays ? ',send_on_due' : ''}&order=created_at.asc&limit=50`);
  if (!q.ok && q.status === 400) q = await svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${siteId}&status=eq.open&deleted_at=is.null&select=id,number,title,stripe_url,processing_since&order=created_at.asc&limit=50`);
  if (!q.ok || !Array.isArray(q.json)) return null;
  const sent = rows(q).filter((i: any) => !invoiceNotSent(i));
  if (stays) {
    const later = rows(q).filter((i: any) => invoiceNotSent(i) && i.send_on_due === true);
    if (later.length) parts.push(`stop ${later.length === 1 ? called(later[0]) : `the ${later.length} parts of its payment plan`} from going by ${later.length === 1 ? 'itself' : 'themselves'}`);
    const every = await svc(`presence_recurring_invoices?deal_id=eq.${dealId}&site_id=eq.${siteId}&status=eq.active&deleted_at=is.null&select=id,title&limit=50`);
    if (!every.ok ? every.status !== 404 : !Array.isArray(every.json)) return null;   // 404: before migration 0145 there are none
    if (rows(every).length) parts.push(`stop ${rows(every).length === 1 ? `the recurring invoice ${called(rows(every)[0])}` : `its ${rows(every).length} recurring invoices`}`);
  }
  if (sent.length) parts.push(`void ${sent.length === 1 ? 'invoice ' + (invoiceNo(sent[0].number) || `“${String(sent[0].title || 'Invoice').slice(0, 40)}”`) : `its ${sent.length} unpaid invoices`}${stays ? sent.length === 1 ? ' or mark it paid' : ' or mark them paid' : ''}`);
  return parts;
}
/** The same for a customer about to be deleted (sales item 469): money ran on after them, a card charged every month among it.
 *  '' when nothing runs on any deal of theirs. Throws when that can't be read, so nobody is deleted on a guess. */
export async function customerMoneyRunning(siteId: string, clientId: string, name: string): Promise<string> {
  const unread = () => new ReadFailed('what still runs for them', 0, 'We couldn’t check what’s still running for them just now, so nobody was deleted. Try again in a moment.');
  const deals = await (await import('../lib/customer_invoices.ts')).dealsOfCustomer(clientId, { siteId, select: 'title,retainer' });
  if (!deals) throw unread();
  const say: string[] = [];
  let more = 0;
  for (const d of deals) {
    const parts = await runningOn(siteId, String(d.id), d.retainer, true);
    if (!parts) throw unread();
    if (parts.length && say.length === 3) more++;
    else if (parts.length) say.push(`On “${String(d.title || 'Deal').slice(0, 60)}”, ${andList(parts)}.`);
  }
  if (!say.length) return '';
  return `${name || 'This customer'} still has money running. ${say.join(' ')}${more ? ` There is money running on ${more} more of their deals too.` : ''} Then you can delete them.`;
}

/** Sales item 179: the client's change requests on the deal's project, each a round used. */
export async function projectRoundsUsed(siteId: string, deal: { id?: unknown; created_project_id?: unknown }): Promise<number> {
  let pid = UUID_RE.test(String(deal?.created_project_id || '')) ? String(deal.created_project_id) : '';
  if (!pid && UUID_RE.test(String(deal?.id || ''))) pid = String(rows(await svc(`presence_projects?deal_id=eq.${deal.id}&site_id=eq.${siteId}&deleted_at=is.null&select=id&limit=1`).catch(() => ({ json: [] })))[0]?.id || '');
  if (!UUID_RE.test(pid)) return 0;
  return roundsUsed(rows(await svc(`presence_approvals?project_id=eq.${pid}&site_id=eq.${siteId}&status=eq.changes_requested&client_visible=is.true&deleted_at=is.null&select=status&limit=200`).catch(() => ({ json: [] }))));
}
/** One deal, or null when it is gone. One that couldn't be read throws, so nobody is told it is gone (sales item 456). */
export async function loadDeal(siteId: string, id: string) {
  const r = await svc(`presence_deals?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=*&limit=1`).catch(() => null);
  if (!r?.ok || !Array.isArray(r.json)) throw new ReadFailed('the deal', r?.status ?? 0, 'We couldn’t open this deal just now, so nothing was changed. Try again in a moment.');
  return r.json[0] || null;
}

export async function handleSalesDeal(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const deal = await loadDeal(site.id, id);
  if (!deal) return json({ error: 'not_found', message: 'That deal is no longer here.' }, 404, cors);
  if (req.method === 'GET') {
    const stageNamesP = loadStageLabels(site.id).catch(() => null);   // item 38 names; batch B: read with the others, not after
    const [contact, proposals, contracts, events, invoices, estimates, recurring, paidEvents, returned, costs, back] = await Promise.all([
      // sales item 81: the address their invoices print — the contact's own (item 89's column), when it is there
      deal.contact_id ? svc(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${site.id}&select=id,name,email,phone,company,notes,address&limit=1`).then((r) => r.ok ? r : svc(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${site.id}&select=id,name,email,phone,company,notes&limit=1`)) : Promise.resolve({ json: [] }),
      // first_viewed_at/expires_at land with migration 0107 — tolerant fetch so the
      // proposals list never disappears if a deploy is ahead of the migration.
      // sales item 88: why a client declined (decided_reason lands with 0176; the note was always there)
      (async () => { let r = await svc(`presence_proposals?deal_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,line_items,subtotal_cents,currency,status,version,created_at,sent_at,decided_at,first_viewed_at,expires_at,decided_note,decided_reason,decided_name,withdrawn_at,withdrawn_why,page&order=created_at.desc`); if (!r.ok) r = await svc(`presence_proposals?deal_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,line_items,subtotal_cents,currency,status,version,created_at,sent_at,decided_at,first_viewed_at,expires_at,decided_note,decided_reason,decided_name,withdrawn_at,withdrawn_why&order=created_at.desc`); if (!r.ok) r = await svc(`presence_proposals?deal_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,line_items,subtotal_cents,currency,status,version,created_at,sent_at,decided_at,first_viewed_at,expires_at,decided_note&order=created_at.desc`); if (!r.ok) r = await svc(`presence_proposals?deal_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,line_items,subtotal_cents,currency,status,version,created_at,sent_at,decided_at&order=created_at.desc`); return r; })(),
      // `body` rides along so the deal page can run its editorial guard before
      // SENDING a draft: the per-package agreements ship with [BRACKETED] fill-in
      // points, and a client must never receive [LIST THE FIVE CORE PAGES]. It is
      // the same owner-scoped text the agreement form already holds — no new
      // exposure, and the deal read already carries proposals' full line_items.
      // sales item 88: the studio's countersignature (0176) — tolerant read before it
      svc(`presence_contracts?deal_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,body,status,signer_name,signed_at,version,terms_snapshot,proposal_id,countersigned_name,withdrawn_at,withdrawn_why,created_at&order=created_at.desc`).then((r) => r.ok ? r : svc(`presence_contracts?deal_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,body,status,signer_name,signed_at,version,terms_snapshot&order=created_at.desc`)),
      svc(`presence_deal_events?deal_id=eq.${id}&site_id=eq.${site.id}&select=id,kind,from_stage,to_stage,detail,actor,created_at&order=created_at.desc&limit=80`),
      // processing_since lands with migration 0132 — tolerant fetch (same posture
      // as the proposals read above) so the record's Billing tab never blanks.
      // item 107: recurring_id rides along (0145) so the record can tell what's left of the proposal
      // sales items 77 and 81: the invoice's number and how a recorded payment came in (APPLY-0167)
      (async () => { let r = await svc(`presence_invoices?deal_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,description,amount_cents,purpose,status,stripe_url,due_date,paid_at,created_at,processing_since,recurring_id,number,paid_method,paid_note,payment_for,paid_private_note,refunded_cents,dispute_status,first_sent_at,link_gen,lines,client_says_paid,late_fee_cents,created_by,send_on_due&order=due_date.asc.nullsfirst,created_at.asc`); /* sales items 172, 167 (APPLY-0250); 400: whether a payment plan wrote it, and whether it goes by itself */ if (!r.ok) r = await svc(`presence_invoices?deal_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,description,amount_cents,purpose,status,stripe_url,due_date,paid_at,created_at,processing_since,recurring_id,number,paid_method,paid_note,payment_for,paid_private_note,refunded_cents,dispute_status,first_sent_at,link_gen,lines&order=due_date.asc.nullsfirst,created_at.asc`); /* sales item 162: description and lines, for Change */ /* sales item 141: first_sent_at and link_gen say whether it ever went out */ if (!r.ok) r = await svc(`presence_invoices?deal_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,amount_cents,purpose,status,stripe_url,due_date,paid_at,created_at,processing_since,recurring_id,number,paid_method,paid_note,payment_for,paid_private_note,refunded_cents,dispute_status&order=due_date.asc.nullsfirst,created_at.asc`); /* sales items 126, 127: before APPLY-0233, without what came back */ if (!r.ok) r = await svc(`presence_invoices?deal_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,amount_cents,purpose,status,stripe_url,due_date,paid_at,created_at,processing_since,recurring_id,number,paid_method,paid_note,payment_for,paid_private_note&order=due_date.asc.nullsfirst,created_at.asc`); /* before APPLY-0188: without the private note */ if (!r.ok) r = await svc(`presence_invoices?deal_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,amount_cents,purpose,status,stripe_url,due_date,paid_at,created_at,processing_since,recurring_id,number,paid_method,paid_note,payment_for&order=due_date.asc.nullsfirst,created_at.asc`); if (!r.ok) r = await svc(`presence_invoices?deal_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,amount_cents,purpose,status,stripe_url,due_date,paid_at,created_at,processing_since,recurring_id&order=due_date.asc.nullsfirst,created_at.asc`); if (!r.ok) r = await svc(`presence_invoices?deal_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,amount_cents,purpose,status,stripe_url,due_date,paid_at,created_at,processing_since&order=due_date.asc.nullsfirst,created_at.asc`); if (!r.ok) r = await svc(`presence_invoices?deal_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,amount_cents,purpose,status,stripe_url,due_date,paid_at,created_at&order=due_date.asc.nullsfirst,created_at.asc`); return r; })(),
      // item 47: the deal's estimates and recurring invoices — both [] before APPLY-0145
      import('./estimates.ts').then((m) => m.estimatesForDeal(site.id, id)).catch(() => []),
      import('./recurring_invoices.ts').then((m) => m.recurringForDeal(site.id, id)).catch(() => []),
      // item 108 (J4): every payment on the deal, beyond the 80 newest events above —
      // a retainer charge is only ever an event, so this is where it is counted
      svc(`presence_deal_events?deal_id=eq.${id}&site_id=eq.${site.id}&kind=eq.invoice_paid&select=kind,detail,created_at&order=created_at.desc&limit=1000`).catch(() => ({ ok: false, json: [] })),
      // sales items 126, 127: each refund and dispute on the deal's payments (APPLY-0233; [] before it)
      import('../commerce/charge_returns.ts').then((m) => m.returnsForDeal(site.id, id)).catch(() => []),
      // sales item 386: the costs waiting for the next invoice, so the form shows them in its total before the press
      import('./costs.ts').then((m) => m.dealCosts(site.id, id)).catch(() => null),
      // sales item 598: which of its papers and invoices came back, by this studio's own lines. Null: couldn't be read, and then nothing is said
      import('../lib/came_back_marks.ts').then((m) => m.cameBackMarks(site.id)).catch(() => null),
    ]);
    const eventRows = rows(events);
    // Oct 2026 benchmark (item 2): every invoice row carries its money state from
    // the one formula (lib/money_state.ts, server UTC day); the record re-runs the
    // mirrored formula against the studio's local day for its chips.
    const invToday = nowIso().slice(0, 10);
    // sales item 141: not_sent rides along so every page's mirror of the formula reads a draft as one
    // sales item 234: a row paid in parts carries what the parts came to, so "Refunded" compares with the whole invoice
    const partsBy = partsCentsById(rows(invoices));
    const invoiceRows = rows(invoices).map((i: any) => { const parts = partsBy.get(String(i.id)) || 0; const row = { ...i, processing_since: i.processing_since || null, not_sent: invoiceNotSent(i), ...(parts ? { parts_cents: parts } : {}), ...(costs ? { cost_cents: costs.on.get(String(i.id)) || 0 } : {}) }; return { ...row, state: moneyState(row, invToday) }; });
    for (const i of invoiceRows) i.note = typedNote(i);   // sales item 438: what a person typed, for Change's note box
    // builder item 839: tax added by hand is on top of a price that had none, so the form's "what's left" leaves it out
    const tax_unclear = taxOnTop(agreedProposals(rows(proposals)).map((p: any) => proposalTotals(p.line_items).tax_cents > 0), invoiceRows as any[]) || null;
    // ONE reverse-chronological timeline: manual activities (call/email/meeting/
    // dated note) + system events live in the same presence_deal_events table, so
    // they merge by EFFECTIVE time (occurred_at for a back-dated log). `events`
    // stays for backward-compat; `timeline` + `last_contacted_at` are the new shape.
    const stageNames = await stageNamesP;   // item 38: "Moved to <their name for it>"
    // sales item 186: the reader's own hand-logged lines can be corrected or removed (markMine)
    const timeline = markMine(mergeDealTimeline(eventRows).map((it) => (stageNames && it.kind === 'stage_change' ? { ...it, text: renameMovedTo(it.text, stageNames) } : it)), actorOf(principal).actor);
    // Sales review B5: one total per proposal, after discount and tax — the
    // record showed the stored pre-discount subtotal while the deal page added
    // up the lines ($0 after a full discount) for the same draft.
    // Sales item 329 (Dec 14 live check): with the plan a page's starting package is paid by, as the accept keeps
    // it, so a proposal priced only by the month reads "$19.99 a month" here and on Pipeline, never $0
    const proposalRows = rows(proposals).map((p: any) => { const li = linesWithPlan(p); return { ...p, line_items: li, total_cents: proposalTotals(li).total_cents, plan: acceptedValueCents(li).plan }; });
    // item 108 (J4): the retainer's payments, for Paid. null = couldn't read them (never a false $0)
    const retainer_paid = (paidEvents as any)?.ok ? retainerPaid(rows(paidEvents as any)) : null;
    // sales item 191: the read holds the newest 80 lines; history_before is where "Show older" starts (GET /sales/deals/:id/history)
    const historyBefore = eventRows.length >= 80 ? String(eventRows[eventRows.length - 1].created_at || '') || null : null;
    // sales item 179: rounds of changes, counted on the deal's project (null when the deal doesn't count them)
    const rounds = deal.revision_rounds === null || deal.revision_rounds === undefined ? null : (() => ({ included: Number(deal.revision_rounds), used: 0 }))();
    if (rounds) { rounds.used = await projectRoundsUsed(site.id, deal); (rounds as any).line = roundsLine(rounds); }
    // sales item 228: after an agreement was taken back, what sending the corrected one does about
    // its deposit (a fresh one from the new price, or the open one as it is), for the Send question
    // sales item 269: each draft carries the send rule's answer (they choose first; written before their choice)
    const conRows = rows(contracts).map((k: any) => k.status === 'draft' ? { ...k, waits: agreementWaitsFor(proposalRows, k) } : k), draftCon = conRows.find((k: any) => k.status === 'draft');
    // sales item 373: what an agreement written now covers and comes to, when that isn't just the newest accepted proposal,
    // and the same for a draft already written. Worked out here, so the page adds nothing up itself. And what sending
    // either does about its deposit: with several covered, one open from before is for less than the agreement says
    // sales item 386: and what a blank "+ Invoice" would bill of them, from the sum that bills it. Null: nothing accepted, or a read failed
    const agreedNow = agreedProposals(proposalRows as any[]);
    const left_to_bill_cents = agreedNow.length && costs && !tax_unclear && (invoices as { ok?: boolean })?.ok !== false
      ? leftToBill(agreedNow.reduce((n: number, p: any) => n + (Number(p.total_cents) || 0), 0), invoiceRows, returned).left_cents : null;
    const notJustNewest = (list: any[]) => list.length > 1 || (list.length === 1 && list[0].id !== agreedNow[0]?.id);
    const openNow = (proposals as { ok?: boolean })?.ok !== false && (contracts as { ok?: boolean })?.ok !== false ? proposalsToAgree(proposalRows as any[], conRows) : [];
    // with two or more to agree, which ones is the studio's pick: work billed since its yes starts unticked
    const invoicesOk = (invoices as { ok?: boolean })?.ok !== false;
    const to_agree = notJustNewest(openNow) ? toAgree(proposalRows as any[], openNow, invoicesOk ? invoiceRows : null) : null;
    for (const k of conRows) if (k.status === 'draft') {
      const c = proposalsOfAgreement(proposalRows as any[], k), late = notJustNewest(c) && invoicesOk ? billedSinceDraft(proposalRows as any[], c, invoiceRows, k) : '';
      if (notJustNewest(c)) k.agrees = { ...agreementFigures(c), ...(late ? { billed_since: late } : {}) };
    }
    const anyVoided = conRows.some((k: any) => k.status === 'voided');
    // sales item 397: and a first agreement beside an open deposit, which may be from an older price
    const openDeposit = invoiceRows.some((i: any) => i.purpose === 'deposit' && i.status === 'open' && !i.processing_since);
    const deposit_next = draftCon
      ? (draftCon.agrees && draftCon.agrees.count > 1) || openNow.length > 1 || anyVoided || openDeposit ? await depositNext(site, { ...draftCon, deal_id: id }, anyVoided) : null
      : to_agree || openDeposit ? await depositNext(site, unwritten(id, to_agree ? to_agree.ids : openNow.map((x: any) => String(x.id))), anyVoided) : null;
    // sales item 270: the studio's time zone, so an agreement drafted on the page is dated the studio's day, as the server dates one
    const studio_tz = await studioZone(site.id).catch(() => '');
    const last_contacted_at = lastContactedAt(eventRows);
    // builder item 811: the studio's late fee, for the invoice form's tick (null: none set, or it couldn't be read)
    // PR 712 review S1: a read that fails is 'unread' (the form still shows the tick), never "no late fee"
    let tax_rate: number | null = null;
    const lateFeeRead = await svc(`presence_settings?site_id=eq.${site.id}&select=late_fee_mode,late_fee_value,late_fee_days,invoice_tax_rate&limit=1`).then((r) => {
      if (!r.ok || !Array.isArray(r.json)) return 'unread' as const;
      const x = rows(r)[0] || null; const mode = String(x?.late_fee_mode || 'off');
      tax_rate = taxRate(x?.invoice_tax_rate);   // builder item 839: the invoice form's tick (null: none set)
      return x && (mode === 'flat' || mode === 'percent') && Number(x.late_fee_value) > 0 ? { mode, value: Math.trunc(Number(x.late_fee_value)), days: Math.max(1, Math.min(90, Math.trunc(Number(x.late_fee_days)) || 7)) } : null;
    }).catch(() => 'unread' as const);
    const late_fee = lateFeeRead === 'unread' ? null : lateFeeRead;
    // round ten (builder items 807, 812, sales item 369): the deal's one next job, from the one rule
    // review M4: a read that failed is not "none": with no sure proposals, agreements or invoices there is no next job
    const readsOk = (proposals as { ok?: boolean })?.ok !== false && (contracts as { ok?: boolean })?.ok !== false && (invoices as { ok?: boolean })?.ok !== false;
    // sales item 374: the retainer bills less than the plans they agreed to, and what to do about it
    const plan_short = readsOk ? (await import('../lib/next_step.ts')).planShort(proposalRows, deal.retainer, Array.isArray(recurring) ? recurring : []) : null;
    const next_job = readsOk ? await dealNextJob(site, principal, deal, { proposals: proposalRows, contracts: conRows, invoices: invoiceRows, recurring: Array.isArray(recurring) ? recurring : [], last_contacted_at, tz: studio_tz }) : null;
    return json({ data: { deal, contact: rows(contact)[0] || null, proposals: proposalRows, contracts: conRows.map((k: any) => ({ ...k, ...signedFacts(k, studio_tz) })), events: eventRows, timeline, history_before: historyBefore, rounds, last_contacted_at, costs_waiting_cents: costs ? costs.waiting_cents : null, left_to_bill_cents, deposit_next, to_agree, plan_short, payment_plan: paymentPlanOf(rows(invoices)), studio_tz, late_fee, tax_rate, ...(lateFeeRead === 'unread' ? { tax_unread: true } : {}), ...(tax_unclear ? { tax_unclear } : {}), ...(lateFeeRead === 'unread' ? { late_fee_unread: true } : {}), next_job, ...(back ? { came_back: [...invoiceRows.filter((i: any) => i.status === 'open' && back.has(String(i.id).toLowerCase())).map((i: any) => i.id), ...['proposal', 'contract', 'estimate'].filter((k) => back.has(`${id.toLowerCase()}:${k}`))] } : {}), invoices: invoiceRows, estimates, recurring, retainer_paid, returns: returned } }, 200, cors);
  }
  if (req.method === 'PATCH') {
    let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
    const patch: Record<string, unknown> = {};
    if (b.title !== undefined) patch.title = clean(b.title, 200);
    // sales item 358: a deal keeps a title on edit, as on create (blank rows and "Signed — " emails)
    if (b.title !== undefined && !String(patch.title || '').trim()) return json({ error: 'validation', message: 'A deal needs a title.' }, 422, cors);
    if (b.notes !== undefined) patch.notes = clean(b.notes, 2000);
    if (b.expected_value_cents !== undefined) {   // builder item 996, as above
      const worth = centsSent(b.expected_value_cents);
      if (worth === undefined) return json({ error: 'validation', field: 'expected_value_cents', message: amountSays() }, 422, cors);
      patch.expected_value_cents = worth || 0;
    }
    if (b.expected_close !== undefined) { const cd = b.expected_close ? clean(b.expected_close, 10) : ''; if (cd && !DATE_RE.test(cd)) return json({ error: 'validation', message: 'Expected close must be a date (YYYY-MM-DD).' }, 422, cors); patch.expected_close = cd || null; }
    // item 37: the owner can be changed on the deal, to someone on the team (empty = the business owner)
    if (b.assigned_to !== undefined) { const o = ownerToSet(await teamOf(principal), b.assigned_to); if (!o.ok) return json({ error: 'validation', message: 'That person isn’t on your team.' }, 422, cors); patch.assigned_to = o.value; }
    if (b.found_via !== undefined) patch.found_via = normalizeFoundVia(b.found_via);   // item 69: "How did they find you?"
    if (b.revision_rounds !== undefined) {   // sales item 179: rounds of changes included (empty = not counted)
      const rr = cleanRounds(b.revision_rounds);
      if (!rr.ok) return json({ error: 'validation', message: 'Rounds of changes must be a whole number from 0 to 20, or left empty.' }, 422, cors);
      patch.revision_rounds = rr.value;
    }
    // The deal's CONTACT is editable AFTER creation. Both the name and the email
    // are optional on the create form, so a deal can start with contact_id null —
    // and a null contact is exactly why emailSalesDoc/emailInvoice return false,
    // meaning nothing (agreement, proposal, deposit, welcome) can ever send
    // itself. Without this branch such a deal could never gain a contact. Same
    // tenant guard the POST above uses; an explicit null (or '') clears the link,
    // and a malformed id is an honest 422 rather than a silent unlink.
    if (b.contact_id !== undefined) {
      const raw = b.contact_id;
      if (raw === null || raw === '') patch.contact_id = null;
      else if (!UUID_RE.test(String(raw))) return json({ error: 'bad_contact', message: 'That contact isn’t in this workspace.' }, 422, cors);
      else {
        const c = await svc(`presence_contacts?id=eq.${raw}&site_id=eq.${site.id}&select=id&limit=1`);
        if (!rows(c)[0]) return json({ error: 'bad_contact', message: 'That contact isn’t in this workspace.' }, 422, cors);
        patch.contact_id = raw;
      }
    }
    // "Next step + when" — the one field that keeps a solo seller's pipeline
    // honest (columns arrive with migration 0089; harmless to omit before then).
    if (b.next_step !== undefined) patch.next_step = clean(b.next_step, 200);
    if (b.next_step_at !== undefined) { const nd = b.next_step_at ? clean(b.next_step_at, 10) : ''; if (nd && !DATE_RE.test(nd)) return json({ error: 'validation', message: 'The next-step date must be a date (YYYY-MM-DD).' }, 422, cors); patch.next_step_at = nd || null; }
    if (!Object.keys(patch).length) return json({ error: 'empty_update' }, 400, cors);
    let up = await svc(`presence_deals?id=eq.${id}&site_id=eq.${site.id}&select=*`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
    // Deploy-order tolerance: before migration 0089 the next-step columns don't
    // exist — a whole Details save (value/close/notes) must not 502 over them.
    if (!up.ok && ('next_step' in patch || 'next_step_at' in patch)) {
      delete patch.next_step; delete patch.next_step_at;
      if (Object.keys(patch).length) up = await svc(`presence_deals?id=eq.${id}&site_id=eq.${site.id}&select=*`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
    }
    // item 69: likewise before APPLY-0143 (no found_via column): the rest of the save goes through
    if (!up.ok && 'found_via' in patch && missingInsertColumns(up.json, up.text, ['found_via']).length) {
      delete patch.found_via;
      if (!Object.keys(patch).length) return json({ error: 'found_via_unavailable', message: '“How did they find you?” needs a quick database update before it can be saved.' }, 409, cors);
      up = await svc(`presence_deals?id=eq.${id}&site_id=eq.${site.id}&select=*`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
    }
    if (!up.ok || !rows(up)[0]) return json({ error: 'write_failed' }, 502, cors);
    // sales item 222: a next step that moved, was ticked or was changed takes its passed-date reminder down
    if (('next_step_at' in patch && String(patch.next_step_at || '') !== String(deal.next_step_at || '').slice(0, 10)) || ('next_step' in patch && String(patch.next_step || '') !== String(deal.next_step || ''))) await clearDealReminders(site.client_id, { dealId: id });
    // sales item 191: a ticked next step, and a changed value, close date or owner, each write a line
    // in the deal's history; Undo on a ticked step (step_undo) takes its "Done:" line back
    {
      const hx = await import('./sales_history.ts');
      await hx.writeDealChanges(site.id, id, principal, dealChanges(deal, patch, b.step_done === true));
      if (b.step_undo === true && typeof patch.next_step === 'string' && patch.next_step) await hx.undoStepDone(site.id, id, principal, patch.next_step);
    }
    // item 69: set once, shown everywhere — the deal's person gets the same answer
    // when theirs is still blank (best-effort; never overwrites one already given)
    const savedDeal = rows(up)[0];
    if (patch.found_via && savedDeal.contact_id && UUID_RE.test(String(savedDeal.contact_id))) {
      await svc(`presence_contacts?id=eq.${savedDeal.contact_id}&site_id=eq.${site.id}&found_via=eq.`, { method: 'PATCH', body: JSON.stringify({ found_via: patch.found_via }) }).catch(() => {});
    }
    return json({ data: savedDeal }, 200, cors);
  }
  if (req.method === 'DELETE') {
    // Soft-delete: the deal leaves the pipeline but its history (events,
    // proposals, contracts, invoices) is retained — deleted_at is the same
    // pattern every other soft-deleted entity uses (0074 partial indexes).
    // A converted/won deal is NOT deletable (it produced a real customer).
    if (deal.stage === 'converted' || deal.converted_at) return json({ error: 'won_deal', message: 'This deal became a customer — it can’t be deleted. Manage the customer from Projects.' }, 409, cors);
    // Sales item 139 (Nov 22 2026 review): deleting only hid the deal, and its money kept running:
    // an unpaid sent invoice stayed open with a live pay link (and reminders, with the switch on),
    // and a retainer kept charging in Stripe while every read here skipped the deleted deal, so
    // the charges went unrecorded and the Cancel button was gone with the deal. Refuse while
    // the deal has a sent, unpaid invoice or a waiting or live retainer, and say which.
    const running = await moneyStillRunning(site.id, id, deal.retainer);
    if (running) return json({ error: 'money_running', message: running }, 409, cors);
    const del = await svc(`presence_deals?id=eq.${id}&site_id=eq.${site.id}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ deleted_at: new Date().toISOString() }) });
    if (!del.ok || !rows(del)[0]) return json({ error: 'write_failed' }, 502, cors);
    // A deal that left the pipeline can't still be "waiting on you" — runDealFollowups
    // raised deal_followup on `deal:<id>` and nothing took it down, so a deleted deal
    // kept nagging from a list that no longer had anywhere to send the owner.
    // (recurrence fix) the stall nudge is now weekly-bucketed (`deal:<id>:w<n>`,
    // lib/notice.ts dealFollowupPeriod), so the clear is PREFIX-based — every
    // bucket at once — plus the pre-bucket legacy exact key.
    if (site.client_id) { await clearNoticePrefix(site.client_id, 'deal_followup', dealFollowupPeriodPrefix(id)); await clearNotice(site.client_id, 'deal_followup', dealFollowupLegacyPeriod(id)); }
    await clearDealReminders(site.client_id, { dealId: id, withTasks: true, siteId: site.id });   // sales item 222: its next step's and its to-dos' reminders go with it
    // bug hunt C5: the website enquiry it came from said "In pipeline — view deal" for
    // ever, with nothing to open; it goes back to the queue (a customer's stays theirs)
    if (deal.source_submission_id) await reopenEnquiry(site.id, deal.source_submission_id);
    // Sales item 221 (Nov 29 2026 review): its sent proposal, estimate and agreement stayed out, so
    // the automatic reminder emailed the client links that no longer opened, and the estimate's
    // could still be approved. What is out is withdrawn, as Not a fit does; Restore puts it back.
    const withdrawn = await withdrawOpenDocs(site.id, id, principal, 'deal_deleted', site.client_id);
    return json({ data: { ok: true, deleted: true, withdrawn } }, 200, cors);
  }
  return json({ error: 'method_not_allowed' }, 405, cors);
}

// ═══ A deal's one next job (round ten, builder items 807 and 812, sales item 369) ═══════════
/** The facts lib/next_step.ts needs beyond the deal read's own rows: whether the enquiry it came
 *  from still waits for a reply, the studio's invoice reminder switch, and for a customer their
 *  website and project. Each read that fails leaves its fact unknown, which only changes the
 *  words (never "Reply" or "Reminders go on their own" from a read that didn't come back). */
export async function dealNextJob(site: SiteRow, principal: Principal, deal: any, parts: { proposals: any[]; contracts: any[]; invoices: any[]; recurring: any[]; last_contacted_at: string | null; tz?: string }): Promise<NextStep | null> {
  try {
    const sub = String(deal?.source_submission_id || '');
    const askReply = String(deal?.stage || '') === 'lead' && !parts.last_contacted_at && UUID_RE.test(sub);
    const converted = UUID_RE.test(String(deal?.converted_client_id || ''));
    const projectId = String(deal?.created_project_id || '');
    const owed = parts.invoices.filter((i: any) => i?.status === 'open').map((i: any) => ({ ...i, deal_id: deal.id }));
    const [enq, reminders, website, project, inTrash, held] = await Promise.all([
      askReply ? svc(`presence_form_submissions?id=eq.${sub}&site_id=eq.${site.id}&select=status&limit=1`).then((r) => (r.ok ? rows(r)[0] || null : null)).catch(() => null) : Promise.resolve(null),
      remindersOn(site.id),
      converted ? import('./customers.ts').then((m) => m.websiteFactsFor(String(deal.converted_client_id), principal)).catch(() => null) : Promise.resolve(null),
      converted && UUID_RE.test(projectId) ? svc(`presence_projects?id=eq.${projectId}&site_id=eq.${site.id}&deleted_at=is.null&select=id,status&limit=1`).then((r) => (r.ok ? rows(r)[0] || null : null)).catch(() => null) : Promise.resolve(null),
      owed.length ? dealInTrash(deal, site.id) : Promise.resolve(false),   // what the card says of their reminders is what the job does (builder item 750)
      heldReminders(site.id, owed),
    ]);
    // sales item 375: the deal's own project was put away, and they have another still going: the path is that one's
    const going = converted && String(project?.status || '') === 'archived' ? (await import('./customers.ts').then((m) => m.customerProject(site.id, String(deal.converted_client_id))).catch(() => null)) || project : project;
    const today = todayIn(nowIso(), parts.tz || null);
    // builder item 909: somebody leaving has their leaving list as the next step (a read that fails is no card, not a guess)
    const leaving = converted ? await import('./customer_ending.ts').then((m) => m.leavingFacts(site.id, String(deal.converted_client_id), principal, today)) : null;
    const facts: NextFacts = {
      leaving, deal, proposals: parts.proposals, contracts: parts.contracts, invoices: parts.invoices, recurring: parts.recurring,
      awaiting_reply: !!enq && (enq.status === 'new' || enq.status === 'read'),
      work_done_at: converted ? await workDoneAt(site.id, parts.invoices, project, website) : null,   // sales item 400: a payment for when the work is done
      invoice_reminders: reminders, in_trash: inTrash, reminders_held: held,
      today,
      ...(converted ? { customer: website ? { client_id: deal.converted_client_id, website } : null, project: going } : {}),
    };
    return (await import('../lib/next_step.ts')).nextStep({ ...facts, now: nowIso() });
  } catch { return null; }   // the deal read stands without it; the page then shows no card
}

// ═══ ACTIVITY LOG (quick-log a call / email / meeting / dated note) ═══════════
// The highest-value CRM gap: let a solo owner answer "when did I last talk to
// them, and what did we say?". A manual activity rides the EXISTING
// presence_deal_events ledger as a kind='note' row (permitted since 0074), its
// jsonb `detail` carrying { activity_kind, body, occurred_at } — NO migration.
// It merges with system events into the ONE deal timeline the drawer already
// shows. Studio-gated & site-scoped like every authed /sales/* route.
export async function handleSalesDealActivity(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
  const deal = await loadDeal(site.id, id);
  if (!deal) return json({ error: 'not_found', message: 'That deal is no longer here.' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const kind = b.kind as DealActivityKind;
  if (!isDealActivityKind(kind)) return json({ error: 'validation', message: 'Pick a call, email, meeting, or note.' }, 422, cors);
  const body = cleanActivityBody(b.body);
  if (activityNeedsBody(kind) && !body) return json({ error: 'validation', message: 'Write a short note.' }, 422, cors);
  const occurredAt = normalizeOccurredAt(b.occurred_at, nowIso());
  const { actor, actor_kind } = actorOf(principal);
  const ins = await svc('presence_deal_events', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ deal_id: id, site_id: site.id, kind: 'note', actor, actor_kind, detail: buildActivityDetail(kind, body, occurredAt) }) });
  if (!ins.ok || !rows(ins)[0]) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  // Bump the deal so a freshly-contacted deal rises in the pipeline list (best-effort).
  await svc(`presence_deals?id=eq.${id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ updated_at: nowIso() }) }).catch(() => {});
  // sales item 85: "Follow up on [day]" in the same step adds a to-do on the deal, due that day
  let followUp: any = null;
  if (typeof b.follow_up === 'string' && DATE_RE.test(b.follow_up)) {
    // sales item 214: whoever logs the call owns its follow-up (item 37's rule: whoever adds a to-do owns it).
    // It had no owner, so with a second person on the team it landed on the business owner's list.
    const { insertTodo } = await import('./todos.ts');
    const t = await insertTodo(site.id, { deal_id: id, contact_id: null, client_id: null }, clean(b.follow_up_title, 200) || 'Follow up', b.follow_up, principal.userId || null);
    followUp = t.row ? t.row : { error: 'That follow-up to-do didn’t save. Add it from the To-do tab.' };
  }
  return json({ data: { item: rows(ins)[0], ...(isTalkKind(kind) ? { last_contacted_at: occurredAt } : {}), ...(followUp ? { follow_up: followUp } : {}) } }, 201, cors);
}

export async function handleSalesDealStage(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  let to = b.to as Stage;
  if (!isStage(to)) return json({ error: 'bad_stage' }, 422, cors);
  const deal = await loadDeal(site.id, id);
  if (!deal) return json({ error: 'not_found' }, 404, cors);
  // sales item 311: "Reopen this deal" puts a Not a fit deal back at the stage it closed from (it went to
  // New lead), however long ago; with no such move on record, New lead as before
  const reopen = b.reopen === true && deal.stage === 'lost' && b.undo !== true;
  if (reopen) {
    const closed = rows(await svc(`presence_deal_events?deal_id=eq.${id}&site_id=eq.${site.id}&kind=eq.stage_change&to_stage=eq.lost&select=from_stage&order=created_at.desc&limit=1`).catch(() => ({ json: [] })))[0];
    const from = String(closed?.from_stage || '');
    to = (['lead', 'qualified', 'proposal', 'contract'].includes(from) ? from : 'lead') as Stage;
  }
  if (deal.stage === to) return json({ data: deal }, 200, cors); // idempotent no-op
  // builder item 75: Undo, after "Mark as not a fit" (one deal or many), puts the deal back where
  // it was. The ladder only reopens a Not a fit deal as a new lead, so the way back is allowed only
  // as that Undo: the deal is still Not a fit, and its newest move was into Not a fit from that
  // very stage, a short while ago. The reason it was given goes with it.
  const undo = b.undo === true && deal.stage === 'lost' && to !== 'won' && to !== 'lost';
  let closedAt = '';   // sales item 182: when it closed, so its Undo puts back only what that close took back
  if (undo) {
    const last = rows(await svc(`presence_deal_events?deal_id=eq.${id}&site_id=eq.${site.id}&kind=eq.stage_change&select=from_stage,to_stage,created_at&order=created_at.desc&limit=1`))[0];
    if (!undoLostAllowed(last, to, Date.now())) return json({ error: 'undo_expired', message: 'That can’t be undone any more. Open the deal and reopen it instead.' }, 409, cors);
    closedAt = String(last?.created_at || '');
  } else if (!reopen && !canTransition(deal.stage, to)) return json({ error: 'invalid_transition', message: `A deal can’t move from ${deal.stage} to ${to}.` }, 409, cors);
  const patch: Record<string, unknown> = { stage: to };
  // sales item 475: what they still owe is read before the deal closes. Read after, a lost answer closed it without the question
  const still = to === 'lost' ? { open_deposit: await openDepositOf(site.id, id), open_money: await liveMoneyOf(site.id, id, deal.retainer) } : null;
  if (to === 'lost') patch.lost_reason = clean(b.reason, 200);
  if (undo || (deal.stage === 'lost' && to !== 'lost')) patch.lost_reason = '';   // sales item 311: an open deal keeps no not-a-fit reason
  const up = await svc(`presence_deals?id=eq.${id}&site_id=eq.${site.id}&stage=eq.${deal.stage}&select=*`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
  if (!up.ok || !rows(up)[0]) return json({ error: 'conflict', message: 'That deal just changed — refresh and try again.' }, 409, cors); // optimistic: stage guard in WHERE
  await dealEvent(site.id, id, 'stage_change', principal, { from_stage: deal.stage, to_stage: to, ...(undo ? { detail: { undo: true } } : {}) });
  // sales item 222: a closed deal's passed next step stops asking; Not a fit takes its to-dos quiet too
  if (to === 'won' || to === 'lost') await clearDealReminders(site.client_id, { dealId: id, withTasks: to === 'lost', siteId: site.id });
  // sales item 182: Not a fit takes back what is still out (the client's links refuse it), and
  // names an unpaid deposit for the page to ask about; its Undo puts the documents back out
  // sales item 229: and names everything else still live with the client, for one question
  if (still) return json({ data: rows(up)[0], withdrawn: await withdrawOpenDocs(site.id, id, principal, 'not_a_fit', site.client_id), ...still }, 200, cors);
  if (undo && closedAt) await restoreClosedDocs(site.id, id, principal, new Date(Date.parse(closedAt) - 60_000).toISOString());
  // Sales review B4: moving to Won by hand never retired "Sign contract" (only
  // the signature and convert paths did), so a won deal kept a red overdue step.
  if (to === 'won') { await clearStaleNextStep(site.id, id, 'won'); const fresh = await loadDeal(site.id, id).catch(() => null); if (fresh) return json({ data: fresh }, 200, cors); }
  return json({ data: rows(up)[0] }, 200, cors);
}

// ═══ SAVED TEMPLATES (proposals + contracts) ═══
// Save once, reuse on every deal — the repeat-operator time-saver. Contract bodies
// may carry {{client_name}} / {{deal_title}} (the client's name for the work), filled at create time.
async function loadTemplate(siteId: string, id: string, kind: 'proposal' | 'contract') {
  if (!UUID_RE.test(id)) return null;
  return rows(await svc(`presence_sales_templates?id=eq.${id}&site_id=eq.${siteId}&kind=eq.${kind}&deleted_at=is.null&select=*&limit=1`))[0] || null;
}
// ── One client's words never reach the next through a template (sales item 544, Dec 27 2026) ──
const bookFor = (siteId: string, deal: any, principal: Principal): Promise<ClientBook> => clientBook(siteId, deal, principal.email || '');
const BOOK_UNREAD = (done: 'kept' | 'written' | 'sent') => ({ error: 'unavailable', message: `We couldn’t check this against your clients’ names just now, so nothing was ${done}. Try again in a moment.` });
/** Everything on the deal that is this client's: who they are, what the work is called, and each price it has had. */
async function theirWords(siteId: string, dealId: string, principal: Principal, covers: string[]): Promise<Theirs> {
  const deal = mustRows(await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&select=*&limit=1`), 'the deal')[0] || { id: dealId };
  const [book, pq, facts] = await Promise.all([bookFor(siteId, deal, principal), svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${siteId}&select=title,page,line_items&order=created_at.desc&limit=100`), fillFacts(siteId, deal, covers)]);
  if (facts.unread) throw new ReadFailed('the proposal’s parts', 0, '');   // its payment passages couldn't be told from the client's own
  const props = mustRows(pq, 'the proposals'), contact = book.contact, name = String(contact?.name || '').trim(), company = String(contact?.company || '').trim();
  const at = (cents: number) => ({ ...facts.values, ...buildPlaceholderValues({ deal: { work: facts.values.deal_title, expected_value_cents: cents }, contact, studioName: facts.values.studio_name, tz: facts.tz }) });
  const passages = [{ parts: facts.plan?.parts, total: facts.plan?.total_cents ?? facts.cents, plan: facts.recurring, values: facts.values }, ...props.map((p: any) => {
    const { meta } = splitLineItems(p.line_items), sch = normalizeSchedule(meta.schedule ?? null), total = proposalTotals(p.line_items).total_cents;
    return { parts: sch.ok ? sch.parts : null, total, plan: normalizeRecurring(meta.recurring), values: at(total) };
  }), { total: Math.trunc(Number(deal.expected_value_cents)) || 0, values: at(Math.trunc(Number(deal.expected_value_cents)) || 0) }];
  const names: Theirs['names'] = [{ name: company || name, as: 'client_company' }, { name: company ? name : '', as: 'client_name' }, ...book.own.map((n) => ({ name: n, as: 'client_company' as const }))];
  return { names, works: [facts.values.deal_title === 'the project' ? '' : facts.values.deal_title, ...props.map((p: any) => proposalHeadline(p)), String(deal.title || '')], emails: [String(contact?.email || '')], phones: [String(contact?.phone || ''), String(contact?.phone2 || '')], places: [contact?.address || {}], prices: passages.map((p) => p.total), studio: facts.values.studio_name, others: book.others, passages };
}
/** What "Save as template" keeps of a deal's document. `check`: the words for the studio to read, nothing written. `checked`: the
 *  words they read. Neither (a page open from before this): kept when nothing in it needs a person's look. */
async function fromDeal(site: SiteRow, principal: Principal, b: any, doc: { deal_id: string; title: string; body: string; lines: string[]; covers?: string[] }, agreement: boolean): Promise<{ title: string; body: string; lines: string[] } | { no: Record<string, unknown>; status: number }> {
  const most = agreement ? 50000 : 5000, no = (message: string) => ({ no: { error: 'validation', message }, status: 422 });
  if (b.checked === true) {
    const lines = doc.lines.map((l, i) => (Array.isArray(b.lines) ? clean(b.lines[i], 200) : l)), body = String(b.body ?? '').trim();
    if (agreement && !body) return no('A contract template needs the agreement text.');
    if (body.length > most) return no(`That is too long to keep: ${most.toLocaleString('en-US')} letters at most. Shorten it, then save it again.`);
    if (lines.some((l) => !l)) return no('Every line needs a name.');
    return { title: clean(b.title, 200), body, lines };
  }
  const who = await theirWords(site.id, doc.deal_id, principal, doc.covers || []).catch(() => null);
  if (!who) return { no: BOOK_UNREAD('kept'), status: 503 };
  // an agreement's title keeps its shape ("Service agreement — {{client_company}}"); a proposal's own goes when it names somebody
  const T = agreement ? blanksBack(doc.title, who) : { text: titleNamesNobody(doc.title, who, who.works[who.works.length - 1]) ? doc.title : '', put: [], look: [] };
  const parts = [{ in: 'title', ...T }, { in: 'body', ...blanksBack(doc.body, who, agreement) }, ...doc.lines.map((l, i) => ({ in: `line:${i}`, ...blanksBack(l, who, false) }))];
  const kept = { title: parts[0].text, body: parts[1].text, lines: parts.slice(2).map((p) => p.text) }, look = parts.flatMap((p) => p.look.map((l) => ({ in: p.in, ...l })));
  if (b.check === true) return { no: { data: { ...kept, put: putTogether(parts.flatMap((p) => p.put)), title_gone: !!doc.title && !kept.title, look } }, status: 200 };
  if (look.length || kept.body.length > most) return { no: { error: 'check_first', message: 'Some of its words may be this client’s, so it wasn’t saved. Refresh this page, then save it as a template again to check them.' }, status: 409 };
  return { ...kept, title: clean(b.title, 200) || kept.title };
}
/** Before a draft is written from a template, or a draft goes out: does it name another client of this studio? Null: no, or they said
 *  yes to it. Else the answer to give. */
async function anotherNamed(siteId: string, deal: any, principal: Principal, texts: unknown[], what: Parameters<typeof namesAnother>[1], label = ''): Promise<{ body: Record<string, unknown>; status: number } | null> {
  const book = await bookFor(siteId, deal, principal).catch(() => null);
  if (!book) return { body: BOOK_UNREAD(/ template$/.test(what) ? 'written' : 'sent'), status: 503 };
  const found = othersNamed(book, texts);
  return found.length ? { body: namesAnother(found, what, label), status: 409 } : null;
}
const proposalWords = (p: any): unknown[] => [p?.title, p?.terms, ...splitLineItems(p?.line_items).items.map((i) => i.label), ...wordsOf(p?.page)];
const agreementWords = (c: any): unknown[] => [c?.title, c?.body];

/** What a saved proposal keeps besides its words, said in the box: a discount or a payment day may be this client's alone. Pure. */
export function comesAlong(meta: ProposalMeta): string {
  const s = normalizeSchedule(meta.schedule ?? null), days = s.ok ? (s.parts || []).filter((p) => p.when === 'date' && p.date).map((p) => formatLongDate(new Date(`${p.date}T00:00:00Z`))) : [];
  const extra = [meta.discount && `${meta.discount.mode === 'percent' ? `${meta.discount.value}%` : `$${(meta.discount.value / 100).toLocaleString('en-US')}`} off`, meta.tax_pct && `${meta.tax_pct}% sales tax`].filter(Boolean).join(' and ');
  const many = days.length > 1, itself = s.ok && (s.parts || []).some((p) => p.auto);
  return `Its prices come along${extra ? `, with ${extra}` : ''}.${days.length ? ` So ${many ? 'do its payment days' : 'does its payment day'}, ${days.join(' and ')}: change ${many ? 'them' : 'it'} on each new proposal.` : ''}${itself ? ' “Send each dated part by itself” stays ticked.' : ''}`;
}

export async function handleSalesTemplates(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (req.method === 'GET') {
    // Opt-in: the studio's NEWEST saved agreement, WITH its body — so an empty
    // agreement form can default to their own saved wording ahead of the
    // built-in one. Exactly ONE row: a body is up to 50KB, which is why the
    // plain list (100 rows) never carries bodies at all. Site-scoped like the
    // list. This is the ONE route that hands a BODY to the deal page, and that
    // body is seeded straight into the agreement textarea — so the reserved
    // rows are excluded BOTH ways, by kind AND by name, exactly like the plain
    // list. __crm_contact_fields__'s body is contact field-definition JSON; one
    // mislabelled row and a client would be reading it as their contract.
    const q = new URL(req.url).searchParams;
    if (q.get('with_body') === 'contract') {
      const id = q.get('id') || '', dealId = q.get('deal') || '';   // sales item 544: the one Use was pressed on, and whose deal it is for
      const one = await svc(`presence_sales_templates?site_id=eq.${site.id}${UUID_RE.test(id) ? `&id=eq.${id}` : ''}&kind=eq.contract&deleted_at=is.null&name=neq.${encodeURIComponent(SERVICES_CATALOG_NAME)}&name=neq.${encodeURIComponent(CONTACT_FIELDS_NAME)}${NOT_RESERVED_STORE}&select=id,name,title,body,updated_at&order=updated_at.desc&limit=1`);
      if (!one.ok) return json({ error: 'read_failed' }, 502, cors);
      const t = rows(one)[0];
      if (!t) return json({ data: [] }, 200, cors);
      // An agreement form fills itself with these words, with no press on Use: one that names another client of the
      // studio is handed over only when it was asked for by itself, to be changed
      const named = await bookFor(site.id, UUID_RE.test(dealId) ? await loadDeal(site.id, dealId) : null, principal).then((b) => othersNamed(b, [t.title, t.body])).catch(() => null);
      if (!named) return json({ error: 'read_failed' }, 502, cors);
      return json({ data: named.length && !UUID_RE.test(id) ? [] : [t], ...(named.length ? { named: { template: t.name, names: named.map((x) => x.name) } } : {}) }, 200, cors);
    }
    // the reserved rows (services catalog + contact field defs) are NOT reusable templates — keep them out of the list
    const r = await svc(`presence_sales_templates?site_id=eq.${site.id}&deleted_at=is.null&name=neq.${encodeURIComponent(SERVICES_CATALOG_NAME)}&name=neq.${encodeURIComponent(CONTACT_FIELDS_NAME)}${NOT_RESERVED_STORE}&select=id,kind,name,title,line_items,updated_at&order=updated_at.desc&limit=100`);
    return r.ok ? json({ data: rows(r) }, 200, cors) : json({ error: 'read_failed' }, 502, cors);
  }
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const kind = b.kind === 'contract' ? 'contract' : b.kind === 'proposal' ? 'proposal' : null;
  if (!kind) return json({ error: 'bad_kind', message: 'A template is a proposal or a contract.' }, 422, cors);
  const name = clean(b.name, 120);
  if (!name && b.check !== true) return json({ error: 'validation', message: 'Give the template a name.' }, 422, cors);
  // Final pass (Nov 8, S2): a name like __calendar_feed__ is one of Studio OS's own
  // settings rows (lib/reserved_store.ts, the services catalog, contact fields). A
  // template with that name became a second settings row — a seat without the
  // "configure" right could plant a calendar link or rename stages that way.
  if (isReservedName(name)) return json({ error: 'reserved_name', message: 'That name is kept for Studio OS’s own settings. Please choose another.' }, 422, cors);
  let title = clean(b.title, 200), body = '', line_items: unknown[] = [];
  if (UUID_RE.test(b.from_proposal_id || '')) {   // save an existing proposal as the template
    const pq = await svc(`presence_proposals?id=eq.${b.from_proposal_id}&site_id=eq.${site.id}&deleted_at=is.null&select=title,line_items,terms,deal_id&limit=1`), p = rows(pq)[0];
    if (!pq.ok) return json(BOOK_UNREAD('kept'), 503, cors);
    if (!p) return json({ error: 'not_found', message: 'That proposal isn’t here.' }, 404, cors);
    // Keep the items + any discount/tax, but DROP the revise trail (revised_from/
    // superseded_by) — a reusable template isn't a version of anything. Sales item 106:
    // its payment parts ride along, and its terms are kept in the template's body.
    const sp = splitLineItems(p.line_items);
    // sales item 544: with this client's words taken out. Its prices stay, they are what the template is for
    const t = await fromDeal(site, principal, b, { deal_id: p.deal_id, title: p.title, body: clean(p.terms, 5000).replace(/\r\n?/g, '\n'), lines: sp.items.map((i) => i.label) }, false);
    if ('no' in t && t.status === 200) Object.assign(t.no.data as Record<string, unknown>, { stays: comesAlong(sp.meta) });   // what the box doesn't show as words
    if ('no' in t) return json(t.no, t.status, cors);
    title = t.title; body = t.body; line_items = packLineItems(sp.items.map((x, i) => ({ ...x, label: t.lines[i] })), { discount: sp.meta.discount ?? null, tax_pct: sp.meta.tax_pct ?? null, schedule: sp.meta.schedule ?? null });
  } else if (UUID_RE.test(b.from_contract_id || '')) {   // save an existing contract as the template
    const cq = await svc(`presence_contracts?id=eq.${b.from_contract_id}&site_id=eq.${site.id}&deleted_at=is.null&select=title,body,deal_id,terms_snapshot&limit=1`), c = rows(cq)[0];
    if (!cq.ok) return json(BOOK_UNREAD('kept'), 503, cors);
    if (!c) return json({ error: 'not_found', message: 'That agreement isn’t here.' }, 404, cors);
    const t = await fromDeal(site, principal, b, { deal_id: c.deal_id, title: c.title, body: String(c.body || '').replace(/\r\n?/g, '\n'), lines: [], covers: Array.isArray(c.terms_snapshot?.covers) ? c.terms_snapshot.covers.map(String) : [] }, true);
    if ('no' in t) return json(t.no, t.status, cors);
    title = t.title; body = t.body;
  } else {
    body = clean(b.body, 50000);
    if (kind === 'proposal') { const norm = normalizeLineItems(b.line_items); if (!norm.ok) return json({ error: 'validation', message: norm.error }, 422, cors); line_items = norm.items; }
    if (kind === 'contract' && !body) return json({ error: 'validation', message: 'A contract template needs the agreement text.' }, 422, cors);
  }
  const ins = await svc('presence_sales_templates', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: site.id, kind, name, title, body, line_items, created_by: principal.email || principal.userId || 'system' }) });
  return (ins.ok && rows(ins)[0]) ? json({ data: rows(ins)[0] }, 201, cors) : json({ error: 'write_failed' }, 502, cors);
}
export async function handleSalesTemplateDelete(site: SiteRow, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  // S2: a settings row is not a template — never removed through this door
  const row = rows(await svc(`presence_sales_templates?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=name&limit=1`))[0];
  if (!row) return json({ error: 'not_found' }, 404, cors);
  if (isReservedName(row.name)) return json({ error: 'reserved_name', message: 'That isn’t a template.' }, 422, cors);
  const up = await svc(`presence_sales_templates?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ deleted_at: nowIso() }) });
  return rows(up)[0] ? json({ data: { ok: true } }, 200, cors) : json({ error: 'not_found' }, 404, cors);
}
// ═══ STUDIO SERVICES CATALOG ═════════════════════════════════════════════════
// The studio's own sellable services (name + price) — the palette a proposal line
// item is picked from. Stored as ONE reserved template row (kind=proposal, the
// SERVICES_CATALOG_NAME sentinel) so it reuses the existing site-scoped, deny-all,
// function-mediated sales-templates store — NO new migration. Services are kept in
// the same LineItem shape the store already holds ({ label, qty, unit_cents });
// the API speaks { name, price_cents } to the UI. Site-scoped like every /sales/*.
async function loadServicesCatalog(siteId: string): Promise<Array<{ name: string; price_cents: number }>> {
  const row = rows(await svc(`presence_sales_templates?site_id=eq.${siteId}&kind=eq.proposal&name=eq.${encodeURIComponent(SERVICES_CATALOG_NAME)}&deleted_at=is.null&select=id,line_items&limit=1`))[0];
  const items = row && Array.isArray(row.line_items) ? row.line_items : [];
  return items
    .map((i: any) => ({ name: String(i?.label || ''), price_cents: Math.max(0, Math.trunc(Number(i?.unit_cents)) || 0) }))
    .filter((s: any) => s.name);
}
export async function handleSalesServices(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (req.method === 'GET') return json({ data: await loadServicesCatalog(site.id), pay_all: payAll.on }, 200, cors);   // sales item 634
  if (req.method === 'PUT') {
    let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
    if (!Array.isArray(b.services)) return json({ error: 'validation', message: 'Send your services as a list.' }, 422, cors);
    if (b.services.length > 40) return json({ error: 'validation', message: 'You can keep up to 40 services here.' }, 422, cors);
    // clean + bound each; drop blank-name rows (an empty row left behind in the editor)
    const items: Array<{ label: string; qty: number; unit_cents: number }> = [];
    for (const s of b.services) {
      const name = clean(s?.name, 120);                                            // ≤120, control-char stripped (same as line items)
      if (!name) continue;
      const price = centsSent((s as any)?.price_cents);   // 0 to $1,000,000; builder item 996: words were kept as $0
      if (price === undefined) return json({ error: 'validation', field: 'price_cents', message: amountSays(MOST_CENTS, name) }, 422, cors);
      items.push({ label: name, qty: 1, unit_cents: price || 0 });
    }
    // upsert the ONE reserved row (find-or-create). A single studio operator edits
    // their own catalog — no concurrent-writer race to design around.
    const existing = rows(await svc(`presence_sales_templates?site_id=eq.${site.id}&kind=eq.proposal&name=eq.${encodeURIComponent(SERVICES_CATALOG_NAME)}&deleted_at=is.null&select=id&limit=1`))[0];
    const wrote = existing
      ? rows(await svc(`presence_sales_templates?id=eq.${existing.id}&site_id=eq.${site.id}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ line_items: items, updated_at: nowIso() }) }))[0]
      : rows(await svc('presence_sales_templates', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ site_id: site.id, kind: 'proposal', name: SERVICES_CATALOG_NAME, title: '', line_items: items, created_by: principal.email || principal.userId || 'system' }) }))[0];
    if (!wrote) return json({ error: 'write_failed', message: 'Your services didn’t save — please try again.' }, 502, cors);
    return json({ data: items.map((i) => ({ name: i.label, price_cents: i.unit_cents })) }, 200, cors);
  }
  return json({ error: 'method_not_allowed' }, 405, cors);
}

/** Fill a template's {{tokens}} from the deal — see lib/doc_placeholders.ts for
 *  the full list and, more importantly, what each one degrades to when the deal
 *  doesn't have the data. This half does the two site-scoped reads (the contact,
 *  and the studio's own business_name — the same presence_identity row
 *  loadEmailBrand and the client's bizName() use); the substitution itself is
 *  pure and unit-tested. Both reads are best-effort: a template must still draft
 *  when identity or the contact can't be read, degrading to readable text rather
 *  than leaving a literal {{token}} in something a client is asked to sign. */
/** Sales item 144 (Nov 22 2026 review): the price an agreement prints and its deposit is
 *  minted from. The deal's typed value used to fill them, and the proposal's total only
 *  flowed into the deal when that value was empty, so a deal typed at $3,000 with a proposal
 *  accepted at $3,450 got an agreement for $3,000 and a $1,500 deposit. The newest proposal
 *  the client has seen (accepted first, else sent; never a draft or a revised-away one) wins;
 *  with none, the deal's value as before. `differs` says the two disagree, for the warning. */
export async function dealPriceCents(siteId: string, deal: { id?: unknown; expected_value_cents?: unknown } | null, agreement?: { created_at?: unknown; terms_snapshot?: unknown } | null, going = ''): Promise<{ cents: number; from: 'proposal' | 'deal'; proposal_cents: number | null; differs: boolean; plan?: ProposalMeta['recurring'] | AgreementPlan; failed?: true }> {
  const typed = Math.max(0, Math.trunc(Number(deal?.expected_value_cents)) || 0);
  if (!deal?.id || !UUID_RE.test(String(deal.id))) return { cents: typed, from: 'deal', proposal_cents: null, differs: false };
  // sales item 329: with the plan a page's starting package is paid by, so an agreement sent while a proposal priced
  // only by the month is out says the plan and asks no deposit of the deal's typed value
  // PR 712 review M1: a read that fails is a failed price, never "no proposal": the typed value would have printed as the
  // fee and asked a deposit of half of it on a plan priced only by the month
  const pq = await svc(`presence_proposals?deal_id=eq.${deal.id}&site_id=eq.${siteId}&status=in.(accepted,sent${going ? ',draft' : ''})&deleted_at=is.null&select=id,status,line_items,created_at,page_price:page->price&order=created_at.desc&limit=100`).catch(() => null);
  if (!pq || !pq.ok || !Array.isArray(pq.json)) return { cents: typed, from: 'deal', proposal_cents: null, differs: false, failed: true };
  const all = asSent(rows(pq), going).filter((x: any) => x.status !== 'draft').map((x: any) => ({ ...x, line_items: linesWithPlan(x) })), list = all.filter((x: any) => !splitLineItems(x.line_items).meta.superseded_by);
  // sales item 373: an agreement that covers several accepted proposals is priced from all of them, added up
  const covers = proposalsOfAgreement(all, agreement);
  if (covers.length > 1) {
    const sum = agreementFigures(covers), plan = sum.plan ? { plan: sum.plan } : {};
    return { cents: sum.total_cents, from: 'proposal', proposal_cents: sum.total_cents || null, differs: sum.total_cents > 0 && typed > 0 && typed !== sum.total_cents, ...plan };
  }
  // sales item 371: for one agreement, never the price of a proposal drafted after it
  const p = covers[0] || list.find((x: any) => x.status === 'accepted') || list.find((x: any) => x.status === 'sent');
  if (!p) return { cents: typed, from: 'deal', proposal_cents: null, differs: false };
  const total = Math.min(1_000_000_00, proposalTotals(p.line_items).total_cents);
  // sales item 331: a proposal whose price is only a plan (each month or year) has no project fee or deposit; the
  // deal's value counts the plan's first year once they accept, and is never printed or billed as a fee
  // sales item 349: the plan rides along, so the agreement can say it (planIntoAgreement)
  const plan = acceptedValueCents(p.line_items).plan ? normalizeRecurring(splitLineItems(p.line_items).meta?.recurring) : null;
  if (!(total > 0)) return plan ? { cents: 0, from: 'proposal', proposal_cents: null, differs: false, plan } : { cents: typed, from: 'deal', proposal_cents: null, differs: false };
  return { cents: total, from: 'proposal', proposal_cents: total, differs: typed > 0 && typed !== total, ...(plan ? { plan } : {}) };
}

/** Sales item 456: a draft that goes out in the same press, read as sent, so what the agreement beside it asks for is known
 *  before either goes. Pure. */
const asSent = (list: any[], going: string): any[] => going ? list.map((x) => x.id === going && x.status === 'draft' ? { ...x, status: 'sent' } : x) : list;

/** Sales item 373: the deal's proposals, signed agreements and invoices, for which accepted ones have no agreement yet
 *  and which of those are billed already. Null when one can't be read: never "none". */
async function dealToAgree(siteId: string, dealId: string): Promise<{ all: any[]; agreed: any[]; open: any[]; invoices: any[]; voided: boolean } | null> {
  const [pq, cq, iq] = await Promise.all([
    svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${siteId}&status=in.(accepted,sent)&deleted_at=is.null&select=id,status,line_items,created_at,decided_at,page_price:page->price&order=created_at.desc&limit=100`).catch(() => null),
    svc(`presence_contracts?deal_id=eq.${dealId}&site_id=eq.${siteId}&status=in.(signed,voided)&deleted_at=is.null&select=id,status,proposal_id,terms_snapshot,created_at,signed_at&order=created_at.desc&limit=100`).catch(() => null),
    svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&select=id,status,purpose,amount_cents,payment_for,created_at&order=created_at.desc&limit=500`).catch(() => null),
  ]);
  if (!pq?.ok || !cq?.ok || !iq?.ok) return null;
  const all = rows(pq).map((x: any) => ({ ...x, line_items: linesWithPlan(x) }));
  return { all, agreed: agreedProposals(all), open: proposalsToAgree(all, rows(cq)), invoices: rows(iq), voided: rows(cq).some((k: any) => k.status === 'voided') };
}
/** An agreement not written yet, for these proposals, as the deposit rule reads one. */
const unwritten = (dealId: string, covers: string[]) => ({ id: '', deal_id: dealId, body: 'deposit', terms_snapshot: { covers } });
/** What sending an agreement does about its deposit, for the page's Send question (`corrected` false: none was taken back). */
const depositNext = (site: SiteRow, contract: any, voided: boolean) => depositPlanFor(site, contract)
  .then(({ deal: _deal, ...plan }) => ({ contract_id: String(contract.id), ...(voided ? {} : { corrected: false }), ...plan })).catch(() => null);

/** What this deal fills a document's blanks with: the values, and the parts and plan that reword the payment passages. */
async function fillFacts(siteId: string, deal: any, covers: string[] = []) {
  const agreement = covers.length ? { terms_snapshot: { covers } } : null;   // sales item 373: the proposals it is written for
  let contact: { name?: string; company?: string } | null = null;
  let studioName = '';
  // sales item 144: the proposal's total fills the fee, deposit and balance when the client has one
  const price = await dealPriceCents(siteId, deal, agreement).catch(() => ({ failed: true } as { failed: true; from?: undefined; cents?: undefined; plan?: undefined }));
  if (price && price.from === 'proposal') deal = { ...deal, expected_value_cents: price.cents };
  // PR 712 review M1: a price that couldn't be read leaves the fee and deposit as honest blanks ("[project fee]"), never the typed value
  if (price?.failed) deal = { ...deal, expected_value_cents: 0 };
  try { if (deal.contact_id) contact = rows(await svc(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${siteId}&select=name,company&limit=1`))[0] || null; } catch { /* best-effort */ }
  try { studioName = rows(await svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`))[0]?.business_name || ''; } catch { /* best-effort */ }
  const tz = await studioZone(siteId).catch(() => '');   // sales item 270: the Effective date is the studio's day
  deal = { ...deal, work: await clientWorkName(siteId, deal?.id, covers) };   // sales item 488: what the client signs names the work as they know it
  // sales item 106: a proposal paid in parts rewrites the standard half-and-half passages
  const plan = deal?.id ? await proposalSchedule(siteId, deal.id, false, agreement).catch(() => 'unread' as const) : null;
  return { deal, contact, studioName, tz, plan: plan === 'unread' ? null : plan, unread: plan === 'unread', recurring: price?.plan || null, cents: Number(price?.cents) || 0, values: buildPlaceholderValues({ deal, contact, studioName, tz }) };
}
type FillFacts = Awaited<ReturnType<typeof fillFacts>>;
function fillPlaceholders(f: FillFacts, text: string): string {
  if (f.unread) throw new ReadFailed('the proposal’s parts', 0, 'We couldn’t read how their proposal is paid just now, so no agreement was made. Try again in a moment.');
  if (f.plan) text = partsIntoAgreement(text, f.plan.parts, f.plan.total_cents).text;
  if (f.recurring) text = planIntoAgreement(text, f.recurring, f.cents).text;   // sales item 349: the plan they accepted, in the agreement
  return applyPlaceholders(text, f.values);
}

// ═══ PROPOSALS ═══
export async function handleSalesProposalCreate(req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  const deal = await loadDeal(site.id, dealId);
  if (!deal) return json({ error: 'not_found' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  if (b.template_id) {   // one-tap: draft from a saved template
    const t = await loadTemplate(site.id, String(b.template_id), 'proposal');
    if (!t) return json({ error: 'not_found', message: 'That template isn’t here.' }, 404, cors);
    if (b.names_ok !== true) { const no = await anotherNamed(site.id, deal, principal, proposalWords({ ...t, terms: t.body }), 'proposal template', t.name); if (no) return json(no.body, no.status, cors); }   // sales item 544
    // sales item 106: a template also brings its terms (kept in its body) and its payment parts (its meta)
    // the editor may send its own (adjusted) lines with the template's id: those win
    b = { ...b, line_items: b.line_items !== undefined ? b.line_items : t.line_items, title: b.title || t.title, terms: b.terms !== undefined ? b.terms : String(t.body || ''), ...(b.schedule === undefined ? { schedule: splitLineItems(t.line_items).meta.schedule ?? null } : {}) };
  }
  const norm = normalizeLineItems(b.line_items);
  if (!norm.ok) return json({ error: 'validation', message: norm.error }, 422, cors);
  // Discount + tax: the owner's fields win; otherwise carry any pricing a template
  // brought in via its line_items (never the revise trail on a plain create).
  const no = pricingSays(b); if (no) return json(no, 422, cors);   // builder item 996
  const bodyMeta = normalizeProposalMeta(b);
  const tplMeta = splitLineItems(b.line_items).meta;
  // sales item 106: paid in parts — the editor's parts win, else the template's
  const sch = offeredSchedule(b.schedule !== undefined ? b.schedule : (tplMeta.schedule ?? null));
  if (!sch.ok) return json({ error: 'validation', message: sch.error }, 422, cors);
  const meta: ProposalMeta = { discount: bodyMeta.discount ?? tplMeta.discount ?? null, tax_pct: bodyMeta.tax_pct ?? tplMeta.tax_pct ?? null, schedule: sch.parts };
  if (b.template_id) {   // sales item 544: the blanks a template keeps, filled in for this client, with this proposal's own price
    const f = await fillFacts(site.id, deal), v = buildPlaceholderValues({ deal: { ...f.deal, expected_value_cents: proposalTotals(packLineItems(norm.items, meta)).total_cents }, contact: f.contact, studioName: f.studioName, tz: f.tz });
    b.title = applyPlaceholders(clean(b.title, 200), v); b.terms = applyPlaceholders(clean(b.terms, 5000), v);
    norm.items = norm.items.map((i) => ({ ...i, label: clean(applyPlaceholders(i.label, v), 200) || i.label }));
  }
  const ins = await svc('presence_proposals', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: site.id, deal_id: dealId, title: clean(b.title, 200) || 'Proposal',
      line_items: packLineItems(norm.items, meta), subtotal_cents: norm.subtotal_cents, currency: clean(b.currency, 8) || 'usd',
      terms: clean(b.terms, 5000), status: 'draft' }) });
  if (!ins.ok || !rows(ins)[0]) return json({ error: 'write_failed' }, 502, cors);
  return json({ data: rows(ins)[0] }, 201, cors);
}

// ═══ EDIT A DRAFT (sales item 183) ═══════════════════════════════════════════
// A proposal that was never sent can be changed in place: its lines, discount, tax, payment
// parts, title and notes. Once it is sent it is the record, and Revise makes the next version.
// The guard rides the write (status=eq.draft), so a send that lands first wins.
export async function handleSalesProposalEdit(req: Request, site: SiteRow, _principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  let pr0 = await svc(`presence_proposals?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,status,line_items,page&limit=1`);   // sales item 178: and its page (0316)
  if (!pr0.ok) pr0 = await svc(`presence_proposals?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,status,line_items&limit=1`);
  const p = rows(pr0)[0];
  if (!p) return json({ error: 'not_found', message: 'That proposal isn’t here.' }, 404, cors);
  if (p.page) return json({ error: 'use_page', message: 'This proposal is a page. Change it on its page.' }, 409, cors);
  if (p.status !== 'draft') return json({ error: 'already_sent', message: 'This was already sent, so it stays as it went out. Revise it to send a new version.' }, 409, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const prior = splitLineItems(p.line_items);
  const norm = normalizeLineItems(b.line_items !== undefined ? b.line_items : prior.items);
  if (!norm.ok) return json({ error: 'validation', message: norm.error }, 422, cors);
  if (!norm.items.length) return json({ error: 'validation', message: 'Keep at least one line.' }, 422, cors);
  const no = pricingSays(b); if (no) return json(no, 422, cors);   // builder item 996
  const bodyMeta = normalizeProposalMeta(b);
  const sch = offeredSchedule(b.schedule !== undefined ? b.schedule : (prior.meta.schedule ?? null));
  if (!sch.ok) return json({ error: 'validation', message: sch.error }, 422, cors);
  const meta: ProposalMeta = { discount: b.discount !== undefined ? (bodyMeta.discount ?? null) : (prior.meta.discount ?? null), tax_pct: b.tax_pct !== undefined ? (bodyMeta.tax_pct ?? null) : (prior.meta.tax_pct ?? null), revised_from: prior.meta.revised_from ?? null, schedule: sch.parts };
  const patch: Record<string, unknown> = { line_items: packLineItems(norm.items, meta), subtotal_cents: norm.subtotal_cents };
  if (b.title !== undefined) patch.title = clean(b.title, 200) || 'Proposal';
  if (b.terms !== undefined) patch.terms = clean(b.terms, 5000);
  const up = await svc(`presence_proposals?id=eq.${id}&site_id=eq.${site.id}&status=eq.draft&deleted_at=is.null&select=*`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
  if (!up.ok) return json({ error: 'conflict', message: 'That didn’t save just now. Nothing changed. Try again.' }, 409, cors);
  if (!rows(up)[0]) return json({ error: 'already_sent', message: 'This was sent while you were editing it. Revise it to send a new version.' }, 409, cors);
  return json({ data: rows(up)[0] }, 200, cors);
}

// ═══ REVISE (versioning) — clone a sent/declined proposal as vN+1 ═════════════
// Renegotiation is universal, but a sent/declined proposal was a dead end. Revise
// creates a NEW draft proposal on the SAME deal at version = prior.version + 1,
// carrying the prior's line items, discount/tax, terms and title (the editor may
// have edited any of them), records the trail (new.revised_from → prior), and
// stamps the prior as superseded (prior.superseded_by → new). Supersession lives
// in the reserved line_items meta — no status-enum migration on a live table — and
// is enforced at decide time so the prior's public link can never be accepted once
// it's been replaced. Studio-gated & site-scoped like every authed /sales/* route.
export async function handleSalesProposalRevise(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const prior = rows(await svc(`presence_proposals?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=*&limit=1`))[0];
  if (!prior) return json({ error: 'not_found', message: 'That proposal isn’t here.' }, 404, cors);
  // sales item 182: a withdrawn one too, once the deal is reopened (a fresh version goes out)
  if (prior.status !== 'sent' && prior.status !== 'declined' && prior.status !== 'withdrawn') return json({ error: 'bad_state', message: 'Only a proposal you’ve sent (or one the client declined or you withdrew) can be revised.' }, 409, cors);
  const priorSplit = splitLineItems(prior.line_items);
  if (priorSplit.meta.superseded_by) return json({ error: 'already_revised', message: 'This proposal was already revised — edit the newest version instead.' }, 409, cors);
  let b: any = {}; try { b = await req.json(); } catch { /* body optional — a blank body clones the prior as-is */ }
  // Edited data from the drawer editor, else clone the prior's exactly.
  const rawItems = (b.line_items !== undefined) ? b.line_items : priorSplit.items;
  const norm = normalizeLineItems(rawItems);
  if (!norm.ok) return json({ error: 'validation', message: norm.error }, 422, cors);
  const no = pricingSays(b); if (no) return json(no, 422, cors);   // builder item 996
  const bodyMeta = normalizeProposalMeta(b);
  const sch = offeredSchedule(b.schedule !== undefined ? b.schedule : (priorSplit.meta.schedule ?? null));   // sales item 106
  if (!sch.ok) return json({ error: 'validation', message: sch.error }, 422, cors);
  const meta: ProposalMeta = {
    discount: (b.discount !== undefined) ? (bodyMeta.discount ?? null) : (priorSplit.meta.discount ?? null),
    tax_pct: (b.tax_pct !== undefined) ? (bodyMeta.tax_pct ?? null) : (priorSplit.meta.tax_pct ?? null),
    revised_from: id,
    schedule: sch.parts,
  };
  const newVersion = (Math.trunc(Number(prior.version)) || 1) + 1;
  // sales item 178: a page is revised as a page, its lines the choice it starts on, never what a client chose before
  const priorPage = readPage(prior.page);
  if (priorPage) delete priorPage.chosen;
  const priorPageLines = priorPage ? lineItemsFor(priorPage, defaultChoice(priorPage), packLineItems([], meta)) : null;
  const title = clean(b.title, 200) || prior.title || 'Proposal';
  const terms = (b.terms !== undefined) ? clean(b.terms, 5000) : String(prior.terms || '');
  const ins = await svc('presence_proposals', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: site.id, deal_id: prior.deal_id, title,
      ...(priorPage ? { line_items: priorPageLines!.line_items, subtotal_cents: subtotalOf(priorPageLines!.items), page: priorPage } : { line_items: packLineItems(norm.items, meta), subtotal_cents: norm.subtotal_cents }),
      currency: prior.currency || 'usd', terms, status: 'draft', version: newVersion }) });
  const created = rows(ins)[0];
  if (!created) return json({ error: 'write_failed', message: 'The revision didn’t save — please try again.' }, 502, cors);
  // Stamp the prior superseded (merge into ITS meta — keeps its own items+pricing).
  // Best-effort: the new draft is authoritative; the decide guard also protects the
  // prior via the new proposal's trail, so a missed stamp can't be accepted twice.
  const priorPacked = packLineItems(priorSplit.items, { ...priorSplit.meta, superseded_by: created.id });
  await svc(`presence_proposals?id=eq.${id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ line_items: priorPacked }) }).catch(() => {});
  // No dedicated deal event: the version trail (prior shown Superseded → the new
  // vN+1 draft) is the visible record, and presence_deal_events has no 'revised'
  // kind (its CHECK constraint would reject one, and a generic 'note' reads wrong).
  return json({ data: created, revised_from: id, version: newVersion }, 201, cors);
}

const INVOICE_UNREAD = 'We couldn’t read that invoice just now, so nothing changed. Try again in a moment.';
/** The deal's person, for an email to them. Asked twice: a question that got no answer isn't somebody without an email (sales item 479). */
async function mailTo(siteId: string, dealId: string): Promise<{ name: string; email: string }> {
  const deal = rows(await askTwice(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&select=contact_id&limit=1`) || {})[0];
  const c = deal?.contact_id ? rows(await askTwice(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${siteId}&select=name,email&limit=1`) || {})[0] : null;
  return { name: String(c?.name || ''), email: String(c?.email || '') };
}
/** Sales item 595: whoever opens the link can answer, and the email never said so. */
const holderLine = (signs: boolean) => `<p style="font-size:13px;color:#6b6478;margin:10px 0 0">Whoever opens this link can ${signs ? 'sign' : 'accept'} for you, so only pass it on to somebody who may.</p>`;
/** Auto-email a signed proposal/contract link to the deal's contact, so "Send"
 *  is one click — not send → copy link → switch to email → paste → send. Uses
 *  the STUDIO's brand (never the platform name — secrecy rule). Best-effort: it
 *  never blocks the send; the link is still returned for manual sharing, and it
 *  no-ops cleanly when the contact has no email or email isn't configured. */
export async function emailSalesDoc(siteId: string, dealId: string | null, kind: 'proposal' | 'contract', url: string | null, contractId = ''): Promise<boolean> {
  if (!url || !dealId) return false;
  try {
    const { email } = await mailTo(siteId, dealId);
    if (!email) return false;
    const brand = await loadEmailBrand(siteId);
    if (brand.unread) return false;   // sales item 479: never in the name Studio OS because a question got lost
    const subject = kind === 'contract' ? 'Your agreement is ready to sign' : 'Your proposal is ready to review';
    // sales item 92: in the studio's own name, not "your studio"
    const who = brand.name !== EMAIL_BRAND_DEFAULT.name ? brand.name.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string)) + ' has' : 'We have';
    const line = kind === 'contract'
      ? `${who} prepared an agreement for you. Review and sign it here — nothing is final until you do.`
      : `${who} prepared a proposal for you. Take a look whenever you’re ready — nothing is final until you accept.`;
    const label = kind === 'contract' ? 'Review &amp; sign →' : 'Review the proposal →';
    const btn = `<a href="${url}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">${label}</a>`;
    return await sendEmail(String(email), subject, `${emailBand(kind === 'contract' ? 'Agreement' : 'Proposal', subject)}<p>${line}</p><p class="cta">${btn}</p>${holderLine(kind === 'contract')}`, brand, { critical: true, asBusiness: true, siteId, keep: kind === 'contract' ? 'agreement' : 'proposal', ...(contractId ? carries(contractId) : {}) });   // sales item 297: a proposal is kept as one   // a doc THEY are waiting to sign = transactional; their answer lands in the Inbox
  } catch { return false; }
}

/** Which agreement an email carries, kept with it: so a copy of the signature goes only where this one went (sales item 595). */
const carries = (contractId: string) => ({ about: { contract_id: contractId } as any });

/** ONE email for the one link: "Your proposal and agreement from <studio>".
 *  Sent by the combined send (handleSalesDealSend) — the client gets one message,
 *  one button, one page. Best-effort; false when the deal has no contact email. */
async function emailSalesFlow(siteId: string, dealId: string, url: string | null, has: { proposal: boolean; contract: boolean }, contractId = ''): Promise<boolean> {
  if (!url) return false;
  try {
    const { email } = await mailTo(siteId, dealId);
    if (!email) return false;
    const brand = await loadEmailBrand(siteId);
    if (brand.unread) return false;   // sales item 479: never in the name Studio OS because a question got lost
    const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
    const who = esc(brand.name);
    const what = has.proposal && has.contract ? 'proposal and agreement' : has.contract ? 'agreement' : 'proposal';
    const line = has.proposal && has.contract
      ? `${who} has prepared your proposal and agreement. It’s all on one page: accept the proposal, sign the agreement, then pay the deposit — nothing is final until you act.`
      : has.contract
        ? `${who} has prepared your agreement. Read and sign it on one page — nothing is final until you do.`
        : `${who} has prepared your proposal. Take a look whenever you’re ready — nothing is final until you accept.`;
    const label = has.contract ? 'Review &amp; sign →' : 'Review the proposal →';
    const btn = `<a href="${url}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">${label}</a>`;
    return await sendEmail(String(email), `Your ${what} from ${brand.name}`, `${emailBand(what, has.contract ? 'Ready for you to review and sign' : 'Ready for you to review')}<p>${line}</p><p class="cta">${btn}</p>${holderLine(has.contract)}`, brand, { critical: true, asBusiness: true, siteId, keep: has.contract ? 'agreement' : 'proposal', ...(has.contract && contractId ? carries(contractId) : {}) });   // sales item 297   // a doc THEY are waiting to sign = transactional; their answer lands in the Inbox
  } catch { return false; }
}

/** What Send and + Invoice mail (sales item 423). An invoice's first email goes one time only: of two presses at the same moment, or a
 *  press and the job that sends the monthly ones, the second sends nothing (`again`, as for a double tap). `went`: it went at that time,
 *  and nobody wrote it down. One whose first email was refused goes anew. `theirs`: somebody else's is on its way this very moment. */
interface Mailed { emailed: boolean; again: boolean; changed: boolean; went: string; theirs: boolean; waiting?: boolean }   // waiting (sales item 631): the email service is down, and it is tried again for a day
async function mailOnce(siteId: string, inv: any, title: string, url: string, justTouched: boolean): Promise<Mailed> {
  if (justTouched && inv.first_sent_at) return { emailed: false, again: true, changed: false, went: '', theirs: false };
  const mail = async (once: boolean) => {
    const said: { changed?: boolean; once: boolean; result: SendResult } = { once, result: {} };
    const ok = await emailInvoice(siteId, inv.deal_id, title, url, Number(inv.amount_cents), inv.id, undefined, said);
    return { ok, changed: !!said.changed, before: said.result.before || '', now: wroteJustNow(said.result), state: said.result.state };
  };
  let m = await mail(!inv.first_sent_at);
  if (!m.ok && m.before) m = await mail(false);
  return { emailed: m.ok && !m.before, again: m.ok && m.now, changed: m.changed, went: m.ok && !m.now ? m.before : '', theirs: m.ok && m.now && (m.state !== 'sent' || !!inv.recurring_id), waiting: m.ok && m.state === 'queued' };
}
/** The last time anybody touched it, or it first went out: the round that sends a payment part it had begun earlier writes only that date. */
const touchedAt = (inv: any): number => Math.max(...[inv.updated_at || inv.created_at, inv.first_sent_at].map((d) => Date.parse(String(d || '')) || 0));
/** After it: the line in the deal's history, and the first sent date, which reminders count from (sales item 118). The first real send
 *  writes the line, or a link repair; a plain resend doesn't spam it. Of two that find the first email gone each writes the line, under
 *  one number, so it is there once (sales item 536). While somebody else's is on its way both are theirs: it may still be refused. And a
 *  recurring invoice's are its schedule's, which says for which month, and comes back to one it hasn't finished. */
async function wroteSent(siteId: string, dealId: string, inv: any, m: Mailed, repaired: boolean, principal: Principal, purpose: unknown): Promise<void> {
  if (m.theirs) return;
  const first = !inv.first_sent_at;
  if (dealId && (first || (repaired && !m.again))) await dealEvent(siteId, dealId, 'invoice_sent', principal, { ...(first ? { id: await firstLineId(inv.id) } : {}), detail: { invoice_id: inv.id, amount_cents: Number(inv.amount_cents), purpose } });
  await stampFirstSent(inv.id, siteId, m.went || nowIso());
}
const wentAlready = async (siteId: string, at: string): Promise<string> => `This already went out ${(await import('../agency/needs_you.ts')).publishTimeWords(at, await studioZone(siteId).catch(() => ''), nowIso())}, so nothing more was sent. Press Send again if they need another copy.`;

/** Email the customer their invoice/deposit pay link, on the studio's brand. Best-effort.
 *  `note` (item 47) is one plain sentence under the first line — a recurring
 *  invoice says which one it is and when it's due.
 *  Sales item 81: it greets the person by their first name, gives the invoice its
 *  number and says when it's due; item 82: the invoice goes with it as a PDF.
 *  Item 423: `said.once` is the invoice's first email, which can go one time only; `said.result` says what came of it. */
export async function emailInvoice(siteId: string, dealId: string, title: string, url: string, amountCents: number, invoiceId?: string, note?: string, said?: { changed?: boolean; once?: boolean; result?: SendResult }): Promise<boolean> {
  try {
    const contact = await mailTo(siteId, dealId), email = contact.email;
    if (!email) return false;
    const brand = await loadEmailBrand(siteId);
    if (brand.unread) return false;   // sales item 479
    const amount = '$' + (amountCents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const escH = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
    const btn = `<a href="${url}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Pay ${amount} securely →</a>`;
    // the invoice as its page prints it: number, due date, lines, both addresses
    const row = invoiceId ? await docRow('invoice', invoiceId, siteId).catch(() => null) : null;
    const no = invoiceNo(row?.number);
    const ctx = row ? await docContextFor(siteId, 'invoice', row).catch(() => null) : null;
    const due = row?.due_date ? `due ${dayLabel(row.due_date, ctx?.tz)}` : 'due on receipt';
    const isDeposit = row?.purpose === 'deposit' || /^deposit/i.test(title);
    const who = brand.name && brand.name !== EMAIL_BRAND_DEFAULT.name ? escH(brand.name) : '';   // sales item 92: no "Your studio" stand-in
    const first = firstNameOf(contact?.name);
    const what = (isDeposit ? `a deposit request${no ? ' ' + no : ''}` : (no ? `invoice ${no}` : 'an invoice')) + (title && !/^(invoice|deposit)$/i.test(title.trim()) ? ` (${escH(title)})` : '');
    // A branded, printable copy of the invoice (a keepable record alongside the pay link).
    const doc = invoiceId ? await docLink('invoice', invoiceId, siteId) : null;
    let pdf: { filename: string; content: Uint8Array } | null = null;
    if (row) try { const { documentPdf, pdfFileName } = await import('../lib/doc_pdf.ts'); const { deal_id: _d, ...data } = row; pdf = { filename: pdfFileName('invoice', row), content: documentPdf('invoice', data, brand, ctx) }; } catch { pdf = null; }   // the invoice goes without it
    // sales item 350 (review L15 #13a): "attached as a PDF" only when one is (it was said whenever the link was made)
    const docLine = doc ? `<p style="margin-top:6px">${pdf ? `The ${isDeposit ? 'request' : 'invoice'} is attached as a PDF. ` : ''}<a href="${doc}" style="color:${brand.accentDark}">View it online →</a></p>` : '';
    const noteLine = note ? `<p>${escH(note)}</p>` : '';
    // sales item 168: how else to pay, under the button
    const { payOtherLines } = await import('../lib/documents.ts');
    const other = payOtherLines(ctx?.payOther);
    const otherLine = other.length ? `<p style="color:#6b6478;font-size:14px;margin-top:10px"><b style="color:#1b1525">Other ways to pay:</b> ${other.map(escH).join(' · ')}${no ? `. Please quote ${no}.` : ''}</p>` : '';
    // sales item 394: read once more, right before it goes. A change or a payment that landed while this was written has its
    // own link and amount: the email would ask for the old one, with a link that no longer works
    if (invoiceId) {
      const { outboxStillTrue } = await import('../lib/email_outbox.ts');
      const now = await svc(`presence_invoices?id=eq.${invoiceId}&site_id=eq.${siteId}&select=status,stripe_url,amount_cents,deleted_at,processing_since&limit=1`);
      if (now.ok && !outboxStillTrue({ invoice_id: invoiceId, status: 'open', url, amount_cents: amountCents }, rows(now)[0] || null).ok) { if (said) said.changed = true; return false; }
    }
    return await sendEmail(String(email), `${title}${no ? ' ' + no : ''} — ${amount}`,
      `${emailBand(`${isDeposit ? 'Deposit request' : 'Invoice'}${no ? ' ' + no : ''}`, title)}<p>${first ? `Hi ${escH(first)},` : 'Hi there,'}</p><p>${who ? `${who} has sent you` : 'Here is'} ${what} for <strong>${amount}</strong>, ${due}. You can pay securely here — nothing else needed.</p>${noteLine}${emailFacts([['Due', row?.due_date ? dayLabel(row.due_date, ctx?.tz) : 'On receipt'], ['Amount due', amount]], { big: true })}<p class="cta">${btn}</p>${otherLine}${docLine}`,
      brand, { critical: true, asBusiness: true, siteId, keep: 'money', result: said?.result, ...(said?.once ? { once: invoiceId } : {}), ...(invoiceId ? { about: { invoice_id: invoiceId, status: 'open' as const, url, amount_cents: amountCents } } : {}), ...(pdf ? { attachments: [pdf] } : {}) });   // a payment link = transactional; their answer lands in the Inbox; sales item 237: what it says, checked again if it waits
  } catch { return false; }
}
/** The first name a greeting uses: the first word of the name, if it reads as one. Pure. */
export function firstNameOf(name: unknown): string {
  const w = String(name || '').trim().split(/\s+/)[0] || '';
  return /^[\p{L}][\p{L}'’.-]{0,30}$/u.test(w) ? w : '';
}

/** Every invoice of a deal and the moment it was saved, for isPlanPart; null when it couldn't be read. */
const dealInvoiceMoments = async (siteId: string, dealId: string): Promise<any[] | null> => {
  const r = await svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${siteId}&payment_for=is.null&select=id,created_at&order=created_at.desc&limit=500`).catch(() => null);
  return r?.ok ? rows(r) : null;
};
/** Which invoice, for a button or a question: "invoice #0042, Extra page, $300.00", or "invoice for $300.00, Extra page" while
 *  it has no number. Pure. */
export function invoiceName(i: { number?: unknown; title?: unknown; purpose?: unknown; amount_cents?: unknown }): string {
  const what = i.purpose === 'deposit' ? 'deposit request' : 'invoice', no = invoiceNo(i.number), title = String(i.title || '').trim();
  const sum = '$' + ((Number(i.amount_cents) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const words = title && !/^(deposit|invoice)$/i.test(title) ? `, ${title.length > 60 ? title.slice(0, 59).trimEnd() + '…' : title}` : '';
  return no ? `${what} ${no}${words}, ${sum}` : `${what} for ${sum}${words}`;
}
/** …at the start of a sentence, with the comma that closes it. Pure. */
const invoiceIs = (i: Parameters<typeof invoiceName>[0]): string => { const s = invoiceName(i); return s.charAt(0).toUpperCase() + s.slice(1) + (s.includes(', ') ? ',' : ''); };

/** Sales item 398: the open invoice "Replace it" was pressed on, read again: this deal's, of the same kind, with no money on
 *  it or on its way. `open: false` when it is no longer one that can be (the caller says so once it knows of no newer one). */
async function toReplace(siteId: string, dealId: string, b: any, principal: Principal, cors: Record<string, string>): Promise<Response | { row: any; open: boolean }> {
  const id = String(b.replace_id || ''), purpose = b.purpose === 'deposit' ? 'deposit' : 'service';
  const no = (message: string, status = 409, error = 'conflict') => json({ error, message }, status, cors);
  // Replacing voids, and making an invoice is a smaller right: a seat that may not press Void can't do it from here
  if (principal.member && !seatCan(principal.member, 'delete')) return no(ROLE_REFUSED, 403, 'forbidden');
  if (!UUID_RE.test(id) || b.send === false) return json({ error: 'bad_request' }, 400, cors);
  const r = await svc(`presence_invoices?id=eq.${id}&site_id=eq.${siteId}&deal_id=eq.${dealId}&deleted_at=is.null&select=*&limit=1`).catch(() => null);
  if (!r?.ok) return no('We couldn’t read the open one just now, so nothing was sent. Try again.', 502, 'read_failed');
  const row = rows(r)[0];
  if (!row || row.status !== 'open' || (row.purpose || 'service') !== purpose) return { row: row || { id }, open: false };
  // a repeating invoice is made once for its date, and a plan's parts add up to its total: neither has another in its place
  const all = await dealInvoiceMoments(siteId, dealId);
  if (!all) return no('We couldn’t check whether that one is part of a plan, so nothing was sent. Try again.', 502, 'read_failed');
  const why = row.recurring_id ? 'a repeating invoice' : isPlanPart(row, all) ? 'part of a payment plan' : '';
  if (why) return no(`${invoiceIs(row)} is ${why}, so use Change or Void on that invoice itself. Nothing was sent.`);
  if (row.processing_since) return no('The client has already paid that one, and the payment is on its way from their bank. Nothing was sent.');
  const { partPaidOn } = await import('./invoice_payments.ts'), paid = await partPaidOn(siteId, id);
  if (paid === null) return no('We couldn’t check whether part of it is paid, so nothing was sent. Try again.', 502, 'read_failed');
  if (paid > 0) return no(`$${(paid / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} of that one is already paid, so it can’t be replaced. Use Change on it instead. Nothing was sent.`);
  return { row, open: true };
}

/** Turn a deal (its accepted proposal, or an explicit amount) into a payable invoice
 *  or deposit: create the presence_invoices row, generate a non-expiring Stripe
 *  payment link, email the customer, record the event. Service billing — kept
 *  separate from the SaaS subscription, on the one Stripe authority. */
export async function handleSalesInvoice(req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  if (!stripeConfigured()) return json({ error: 'unavailable', message: 'Connect Stripe before sending invoices.' }, 503, cors);
  if (ownStripeRefused(site.id, principal)) return json({ error: 'not_your_stripe', message: OWN_STRIPE_MESSAGE }, 403, cors);   // sales item 149
  const deal = await loadDeal(site.id, dealId);
  if (!deal) return json({ error: 'not_found' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { /* body optional */ }
  const asked = centsSent(b.amount_cents), typed = asked !== null;
  if (asked === undefined) return json({ error: 'validation', field: 'amount_cents', message: amountSays() }, 422, cors);   // builder item 996
  let amountCents: number | null = asked;
  const usd2 = (c: unknown) => '$' + ((Number(c) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Item 107 (J2): left blank, "+ Invoice" bills what is LEFT of the accepted
  // proposal's final total (after discount and tax): every invoice already raised
  // on the deal, a deposit included, comes off first. It used to bill the whole
  // total again, or quietly re-send an older open invoice instead.
  let fromProposal: { total_cents: number; billed_cents: number; left_cents: number; back_cents?: number; at_stake_cents?: number } | null = null;
  // sales item 176: costs paid for this customer that are waiting for the next invoice ride on it as lines. Sales item
  // 380: every amount this route offers has them in it already, and a yes to an offer sends the same form again with the
  // number it showed (expect_cents), never as an amount: that added the costs a second time ($518.00 offered, $536.00 billed)
  const { unbilledCosts, costLines, costsOn } = await import('./costs.ts');
  // Sales item 398: "Replace it": this one goes in the place of an open one, which is voided with its link. What the old
  // one billed is free again, and the costs on it come along.
  const old = b.replace_id ? await toReplace(site.id, dealId, b, principal, cors) : null;
  if (old instanceof Response) return old;
  const [waiting, riding] = b.add_costs === false ? [[], []] : await Promise.all([unbilledCosts(site.id, dealId), old?.open ? costsOn(site.id, old.row.id) : []]);
  const costs = waiting && riding && [...waiting, ...riding];
  if (!costs) return json({ error: 'read_failed', message: 'We couldn’t read the costs waiting on this deal, so nothing was sent. Try again.' }, 502, cors);
  const costCents = costs.reduce((n, c) => n + c.amount_cents, 0);
  const seen = Number.isFinite(Number(b.expect_cents)) && Number(b.expect_cents) > 0 ? Math.trunc(Number(b.expect_cents)) : null;
  if (b.force === true && costCents && seen === null) return json({ error: 'reload', message: `This page is from before an update, so nothing was sent: ${usd2(costCents)} in costs is waiting and would be billed twice. Reload the page, then press + Invoice again.` }, 409, cors);
  let lines: Array<{ label: string; qty: number; amount_cents: number }> | null = null;   // sales item 81
  if (amountCents === null && !typed) {
    // sales item 371: what was agreed is every accepted proposal on the deal (lib/sales_lifecycle.ts agreedProposals,
    // a revision's old version left out), billed in the order they were accepted
    const aq = await svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${site.id}&status=eq.accepted&deleted_at=is.null&select=status,deleted_at,line_items,subtotal_cents,decided_at&order=decided_at.asc&limit=200`).catch(() => null);
    if (!aq?.ok) return json({ error: 'read_failed', message: 'We couldn’t read what they agreed to, so nothing was sent. Try again.' }, 502, cors);   // sales item 458
    const agreed = agreedProposals(rows(aq));
    if (agreed.length) {
      // sales item 343: what came back (refunded_cents, dispute_status, the deal's refunds and disputes)
      // is read with it, so only money kept counts; every pack these columns need is long applied
      const ir = await svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${site.id}&deleted_at=is.null&status=in.(open,paid,void)&select=id,amount_cents,status,paid_at,recurring_id,title,purpose,number,payment_for,late_fee_cents,refunded_cents,dispute_status,lines&order=created_at.asc&limit=500`);
      const back = ir.ok ? await svc(`presence_money_returns?site_id=eq.${site.id}&deal_id=eq.${dealId}&select=invoice_id,kind,status,amount_cents,counted_cents,happened_at,closed_at&order=happened_at.asc&limit=500`) : null;
      if (!ir.ok || !back || !back.ok) return json({ error: 'read_failed', message: 'We couldn’t check what’s already billed on this deal, so nothing was sent. Try again.' }, 502, cors);
      // sales item 220: what each invoice carried in costs paid for the customer is no piece of the
      // job's price either (the costs table says which invoice each one went on)
      const costOn = await (await import('./costs.ts')).costsByInvoice(site.id, dealId);
      if (costOn === null) return json({ error: 'read_failed', message: 'We couldn’t check what’s already billed on this deal, so nothing was sent. Try again.' }, 502, cors);
      if (old?.open) ir.json = rows(ir).filter((i) => i.id !== old.row.id);
      for (const i of rows(ir)) i.cost_cents = costOn.get(String(i.id)) || 0;
      // builder item 839: tax added to an invoice made by hand is on top of a price that had none
      const unclear = taxOnTop(agreed.map((p) => proposalTotals(p.line_items).tax_cents > 0), rows(ir));
      if (unclear) return json({ error: 'tax_unclear', message: `${unclear} Nothing was sent.` }, 422, cors);
      fromProposal = leftToBill(agreed.reduce((n, p) => n + proposalTotals(p.line_items).total_cents, 0), rows(ir), rows(back));
      if (fromProposal.billed_cents > 0 && fromProposal.left_cents < 50) return json({ error: 'fully_billed', message: `${agreed.length > 1 ? 'The accepted proposals' : 'The accepted proposal'} (${usd2(fromProposal.total_cents)}) ${agreed.length > 1 ? 'are' : 'is'} already billed in full. Enter an amount to bill something else.` }, 422, cors);
      amountCents = fromProposal.left_cents;
      // sales item 343: money that went back is billed again only once the form has named it (a refund
      // is sometimes a discount); a page that didn't name it is told here, before anything is saved
      if ((fromProposal.back_cents || 0) > 0 && b.money_back_seen !== true) {
        const words = moneyBackWords(rows(ir), rows(back), await studioZone(site.id).catch(() => ''));
        return json({ error: 'money_went_back', amount_cents: amountCents + costCents, back_cents: fromProposal.back_cents, message: words.join(' ') + (costCents ? ` The ${usd2(costCents)} in costs waiting goes with it.` : '') }, 409, cors);
      }
      // sales item 81: the invoice carries the proposal's lines, and what was billed before
      // comes off by name ("Less deposit #0012"); a part payment counts with its invoice, and
      // the late fee and costs it carried stay with it (sales item 220); only what was kept comes off (343)
      const billed = billedGroups(rows(ir), rows(back)).filter((g) => g.job_cents > 0).map((g) => {
        const i = g.row || {};
        return {
          label: `${i.purpose === 'deposit' ? 'deposit' : 'invoice'}${i.number ? ' ' + invoiceNo(i.number) : ''}${i.title && !/^(deposit|invoice)$/i.test(String(i.title).trim()) && !i.payment_for ? ` (${String(i.title).slice(0, 60)})` : ''}`,
          amount_cents: g.job_cents,
        };
      });
      // sales item 371: each agreed proposal's lines in turn, then what was billed before coming off
      lines = agreed.flatMap((p, k) => { const { items, meta } = splitLineItems(p.line_items); return linesFromProposal(items, computeProposalTotals(items, meta), meta, k === agreed.length - 1 ? billed : []); });
      if (lines.reduce((n, l) => n + l.amount_cents, 0) !== amountCents) lines = null;   // never lines that disagree with the amount
    }
  }
  // sales item 170: lines typed on the form ("+ another line") go with the invoice when they add up to its amount
  // sales item 392: one line is kept too: its words and its quantity were lost, and only its total was saved
  if (!lines && Array.isArray(b.lines) && b.lines.length) {
    const c = cleanLines(b.lines);
    if (!c.ok) return json({ error: 'validation', message: c.message }, 422, cors);
    const sum = c.lines.reduce((n, l) => n + l.amount_cents, 0);
    if (amountCents === null) amountCents = sum;
    if (sum !== amountCents) return json({ error: 'validation', message: 'The lines don’t add up to the amount. Fix one or the other.' }, 422, cors);
    lines = c.lines;
  }
  if (!amountCents || amountCents < 50) return json({ error: 'validation', message: 'Enter an amount to invoice (or accept a proposal first).' }, 422, cors);
  // builder item 839: the lines the studio ticked are taxed at its own rate, worked out here (lib/invoice_tax.ts). The
  // page says which rate it showed; one changed since is said before anything is saved
  const taxPct = await (async (): Promise<number | null | Response> => {
    if (fromProposal && Array.isArray(b.lines) && b.lines.some((l: any) => l?.taxed === true)) return json({ error: 'validation', message: 'Type the amount to add tax to it. Left blank, it bills what’s left of the proposal, with the proposal’s own tax.' }, 422, cors);
    if (fromProposal || !lines?.some((l) => (l as { taxed?: boolean }).taxed)) return null;
    if (lines.some((l) => isTaxLine(l.label))) return json({ error: 'validation', message: 'One of the lines is already a tax line. Take it off, then tick the lines to tax.' }, 422, cors);
    const got = await studioTaxRate(site.id);
    if (!got.ok) return json({ error: 'read_failed', message: 'We couldn’t read your tax rate, so nothing was sent. Try again.' }, 502, cors);
    if (!got.rate) return json({ error: 'validation', message: NO_RATE }, 422, cors);
    if (taxRate(b.tax_pct) !== got.rate) return json({ error: 'rate_changed', tax_pct: got.rate, message: RATE_MOVED }, 409, cors);
    if (!taxOn(lines, got.rate)) return json({ error: 'validation', message: 'The lines you ticked come to nothing, so there is no tax to add. Untick them.' }, 422, cors);
    return got.rate;
  })();
  if (taxPct instanceof Response) return taxPct;
  if (costs.length) {
    const base = lines && lines.length ? lines : [{ label: clean(b.title, 200) || (b.purpose === 'deposit' ? 'Deposit' : 'Invoice'), qty: 1, amount_cents: amountCents }];
    lines = [...base, ...costLines(costs)];
    amountCents += costCents;
  }
  if (taxPct && lines) { amountCents += taxOn(lines, taxPct); lines = withTax(lines, taxPct); }
  const purpose = b.purpose === 'deposit' ? 'deposit' : 'service';
  // the deal's newest open invoice, and its newest one of any kind (sales item 387)
  const ours = `presence_invoices?deal_id=eq.${dealId}&site_id=eq.${site.id}&purpose=eq.${purpose}&deleted_at=is.null`;
  const [moments, openRead, lastRead] = await Promise.all([dealInvoiceMoments(site.id, dealId), svc(`${ours}&status=eq.open&select=*&order=created_at.desc&limit=50`), svc(`${ours}&status=in.(open,paid)&payment_for=is.null&select=id,amount_cents,status&order=created_at.desc&limit=1`)]);
  if (!moments || !openRead.ok || !lastRead.ok) return json({ error: 'read_failed', message: 'We couldn’t check what’s already billed on this deal, so nothing was sent. Try again.' }, 502, cors);
  const opens = rows(openRead);
  let inv = opens[0];
  const open_invoices = opens.map((i) => ({ id: i.id, number: i.number ?? null, title: i.title, amount_cents: i.amount_cents, not_sent: invoiceNotSent(i), name: invoiceName(i), can_replace: !i.recurring_id && !isPlanPart(i, moments) }));
  const last = rows(lastRead)[0], newest_id = last ? String(last.id) : null;
  // what the costs came to that rode on an open invoice whose pay link failed: this press finishes that one (sales item 362)
  const rode = inv && !inv.stripe_url && !costs.length ? (await (await import('./costs.ts')).costsByInvoice(site.id, dealId).catch(() => null))?.get(String(inv.id)) || 0 : 0;
  const finishes = rode > 0 && Math.round(Number(inv.amount_cents) || 0) === amountCents + rode;
  // sales item 380: the number they said yes to, or nothing
  // (a press that finishes an invoice saved without its pay link bills that one, its costs with it)
  const bills = finishes && b.force !== true ? amountCents + rode : amountCents;
  if (!old && seen !== null && seen !== bills) return json({ error: 'amount_changed', amount_cents: bills, message: `This would bill ${usd2(bills)} now, not the ${usd2(seen)} you were shown, so nothing was sent. Open the form again to check it.` }, 409, cors);
  if (amountCents > 100000000) return json({ error: 'validation', message: 'That amount is over $1,000,000 — double-check it and try again.' }, 422, cors);
  // what's left after a deposit reads as the balance it is
  const title = clean(b.title, 200) || (purpose === 'deposit' ? 'Deposit' : (fromProposal && fromProposal.billed_cents > 0 ? 'Balance' : 'Invoice'));
  const description = clean(b.description, 1000) || withWork(title, await clientWorkName(site.id, deal.id));   // sales item 273
  const dueDate = (typeof b.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.due_date)) ? b.due_date : null;

  // IDEMPOTENT: a double-tap (or a retry after a link failure) must never mint a
  // second open invoice. Reuse the existing open row for this deal+purpose —
  // repair its missing link if that's why the operator is retrying.
  // (Deliberate tradeoff: no DB unique index on open deal+purpose, because
  // `force: true` legitimately opens a second one — e.g. milestone 2 while
  // milestone 1 is still unpaid. A simultaneous double-POST race can therefore
  // still double-insert; the UI path can't produce it.)
  let reused = !!inv;
  // Sales item 387: "Send another" was said about the invoices the form knew of (newest_id). Its answer can be lost after
  // the invoice was made and emailed, and the same button pressed again billed the client twice: a newer one asks again
  if ((b.force === true || old) && last) {
    if (!b.newest_id) return json({ error: 'reload', message: 'This page is from before an update, so nothing was sent. Reload the page, then press + Invoice again.' }, 409, cors);
    if (String(b.newest_id) !== newest_id) {
      const said = `${purpose === 'deposit' ? 'A deposit request' : 'An invoice'} for ${usd2(last.amount_cents)} was made on this deal a moment ago${last.status === 'paid' ? ', and it’s paid' : ''}, so nothing more was sent.`;
      return inv ? json({ error: 'already_open', open_invoice: inv, open_invoices, newest_id, amount_cents: amountCents, message: said }, 409, cors) : json({ error: 'amount_changed', amount_cents: amountCents, message: `${said} Open the form again to check it.` }, 409, cors);
    }
  }
  if (old && !old.open) return json({ error: 'conflict', message: 'That one isn’t open any more, so nothing was sent. Load the page again to see it.' }, 409, cors);
  if (old && seen !== amountCents) {   // said first, with both numbers; the yes comes back with the number shown
    const onIt = (riding || []).reduce((n, c) => n + c.amount_cents, 0), name = invoiceIs(old.row);
    return json({ error: 'replace_check', amount_cents: amountCents, newest_id, message: `${invoiceNotSent(old.row) ? `${name} was never sent. It is voided` : `${name} is voided, its link stops working`}, and this one for ${usd2(amountCents)} takes its place.${onIt ? ` The ${usd2(onIt)} in costs on the old one goes with it.` : ''}` }, 409, cors);
  }
  if (inv && (b.force === true || old)) { reused = false; inv = null; }   // explicit "yes, another one"
  // HONESTY GUARD: an open invoice exists and the amount asked for — typed, or
  // what's left of the proposal — is DIFFERENT: never silently send the old
  // amount. And one already sent is re-sent only when the operator asks for it
  // (its own Resend), never as a side effect of "+ Invoice" (item 107, J2).
  if (inv) {
    const what = purpose === 'deposit' ? 'deposit request' : 'invoice';
    // sales item 398: nothing closes one when another is paid, so it says so; and every open one is named, not only the newest
    const several = opens.length > 1 ? ` There are ${opens.length} open ${what}s on this deal: ${opens.slice(0, 4).map((i) => usd2(i.amount_cents)).join(', ')}${opens.length > 4 ? ' and more' : ''}.` : '';
    const both = `${several} If you send another, ${opens.length > 1 ? `all ${opens.length + 1}` : 'both'} can be paid.`;
    // sales item 312: "Save without sending" meeting an open one is a save, not a send: it answered
    // "already sent a moment ago, link copied" and made nothing. Say what happened, in a save's words
    if (b.send === false) return json({ error: 'already_open', open_invoice: inv, open_invoices, newest_id, amount_cents: amountCents, message: `Nothing was saved: this deal already has an open ${what} for ${usd2(inv.amount_cents)}${invoiceNotSent(inv) ? ', not sent yet' : ''}.${both.replace('send another', 'save another and send it')} Open that one, or press Save another.` }, 409, cors);
    let decision = reuseDecision(inv, amountCents, Date.now());
    // Dec 13 2026 review, 04 #15 (sales item 362): Send again after a failed pay link. The first try saved the invoice
    // with the costs riding on it and marked them billed, so this try's amount has none and read as a different
    // invoice ("There's already an open invoice for $X"). The same invoice with its costs is the one to finish
    if (decision === 'mismatch' && finishes) { decision = 'repair'; amountCents += rode; }
    if (decision === 'mismatch') {
      const wanted = (fromProposal ? ` What’s left of the accepted proposal is ${usd2(amountCents - costCents)}.` : '') + (costCents ? ` The ${usd2(costCents)} in costs waiting goes with it.` : '');
      return json({ error: 'amount_mismatch', open_invoice: inv, open_invoices, newest_id, amount_cents: amountCents, message: `There's already an open ${what} for ${usd2(inv.amount_cents)} on this deal.${wanted} Resend that one, or send another for ${fromProposal || costCents ? usd2(amountCents) : 'the new amount'}.${both}` }, 409, cors);
    }
    if (decision === 'ask') return json({ error: 'already_open', open_invoice: inv, open_invoices, newest_id, amount_cents: amountCents, message: `There's already an open ${what} for ${usd2(inv.amount_cents)} on this deal, and it was sent. Resend that one, or send another.${both}` }, 409, cors);
  }
  let replaced: { id: string; amount_cents: number; link_live: boolean } | null = null;
  if (!inv) {
    const newRow: Record<string, unknown> = { site_id: site.id, deal_id: dealId, customer_client_id: deal.converted_client_id || null, customer_site_id: deal.converted_site_id || null, title, description, amount_cents: amountCents, currency: 'usd', purpose, status: 'open', due_date: dueDate, created_by: principal.email || principal.userId || 'system' };
    if (lines && lines.length) newRow.lines = lines;
    // sales item 438: a typed note is printed under the lines, so one plain amount gets a line of its own, its title. The
    // note used to take its place
    else if (typedNote({ title, description })) newRow.lines = [{ label: title, qty: 1, amount_cents: amountCents }];
    // Builder item 811: the form's late fee tick, its default from Settings. Unticked, this invoice is made with its
    // fee waived ahead (late_fee_waived_at, APPLY-0297), so the late fee run never adds one; ticked, as before.
    if (b.late_fee === false) newRow.late_fee_waived_at = nowIso();
    // (before APPLY-0167: the invoice, without its lines.) Sales item 458: saved and not heard, it is looked up, so it goes on
    inv = (await insertOnce([newRow], ['lines'])).made?.[0];
    if (!inv) return json({ error: 'write_failed', message: 'We couldn’t save that invoice, so nothing was sent. Try again.' }, 502, cors);
    if (old) {   // the old one goes before the new one has a link, so there is never a moment when both can be paid
      const v = await handleSalesInvoiceVoid(site, principal, old.row.id, cors), said = await v.json().catch(() => ({}));
      if (!v.ok || said.already) {
        const back = await svc(`presence_invoices?id=eq.${inv.id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ deleted_at: nowIso() }) }).catch(() => null);
        return json({ error: 'conflict', message: `${said.already ? 'Somebody voided it a moment ago.' : said.message || 'The old one couldn’t be voided.'} Nothing new was sent${back?.ok ? '' : ', but the new one is on the deal as not sent yet: void it there'}.` }, 409, cors);
      }
      replaced = { id: old.row.id, amount_cents: Number(old.row.amount_cents), link_live: said.data?.link_deactivated === false };
    }
    if (costs.length) await (await import('./costs.ts')).markCostsBilled(site.id, costs.map((c) => c.id), String(inv.id));   // sales item 176
    // sales item 164: "Save without sending" keeps it as a draft (sales item 141's "Not sent yet"):
    // no number (it takes one when it first goes out, 0421, sales item 296), no pay link, no email, no history line until Send
    if (b.send === false) return json({ data: inv, url: null, emailed: false, reused: false, saved: true, amount_cents: Number(inv.amount_cents) }, 201, cors);
  }
  let payUrl: string | null = inv.stripe_url || null;
  let repaired = false;
  if (!payUrl) {
    try {
      // Use the STORED row's words so a retry sends Stripe identical params
      // under the per-row idempotency key (changed params + same key = hard error).
      const link = await createServicePaymentLink({ amountCents: Number(inv.amount_cents), currency: 'usd', ...(await payWords(inv)), invoiceId: inv.id, gen: inv.link_gen });
      payUrl = link.url; repaired = true;
      if (!(await keepPayLink(inv, link))) return json({ error: 'conflict', message: CHANGED_WHILE_SENDING }, 409, cors);   // sales item 389
    } catch {
      // sales item 362 (04 #15): the way to finish it is the invoice's own Send, which never makes another; pressing
      // "+ Invoice" again asked about a second invoice once costs had ridden on this one
      return json({ data: { ...inv, stripe_url: null }, warning: 'link_failed', ...(replaced ? { replaced } : {}), message: 'Invoice saved, but the payment link didn’t generate. Press Send on it in the list to finish this same invoice; it won’t make another.' }, 200, cors);
    }
  }
  // Email throttle: a reuse within 2 minutes of the last touch is a double-tap,
  // not a deliberate resend — don't send the client two identical emails.
  const lastTouch = touchedAt(inv);
  const m = await mailOnce(site.id, inv, String(inv.title || title), payUrl, reused && !repaired && (Date.now() - lastTouch) < 120000), { emailed, again: doubleTap } = m;
  if (m.changed) return json({ error: 'conflict', message: CHANGED_WHILE_SENDING }, 409, cors);   // sales item 394
  if (!doubleTap && !m.went) await svc(`presence_invoices?id=eq.${inv.id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ updated_at: nowIso() }) }).catch(() => {});
  // `repaired` = the FIRST attempt's link failed before its event could be
  // recorded — the retry that completes it must write the history line.
  await wroteSent(site.id, dealId, inv, m, repaired, principal, purpose);
  if (inv.purpose === 'deposit') await depositThere(site, dealId);
  if (m.went) return json({ error: 'already_sent', message: await wentAlready(site.id, m.went) }, 409, cors);
  // double_tap: the server held the email back (sent under two minutes ago), so the page can say so (item 107)
  // sales item 166: the first send with reminders off asks "Remind them if it isn't paid?" once
  const askReminders = emailed ? await shouldAskReminders(site.id) : false;
  return json({ data: { ...inv, stripe_url: payUrl }, url: payUrl, emailed, ...(m.waiting ? { waiting: true } : {}), reused, double_tap: doubleTap, amount_cents: Number(inv.amount_cents), ask_reminders: askReminders, ...(replaced ? { replaced } : {}) }, reused ? 200 : 201, cors);
}

/** PAYMENT SCHEDULE — turn a deal total into an ordered set of STAGED invoices
 *  (deposit + balance, or N milestone installments). Pure composition over the
 *  existing invoice model: each stage is an ordinary presence_invoices row (its
 *  own Stripe link + reminder sweep + independent webhook settlement), grouped by
 *  deal_id and ordered by due_date — NO new table/column/migration. The stage math
 *  (sum == total, remainder-on-last, non-decreasing dates, ≤12 stages) is the pure
 *  buildPaymentSchedule; this handler just mints the rows and links/emails the
 *  first (due-now) stage. Later stages are sent on demand (see handleSalesInvoiceSend).
 *  Guarded: refuses if the deal already carries live invoices, so a plan is never
 *  a second, double-billing money source. */
const PLAN_UNREAD = { error: 'read_failed', message: 'We couldn’t check what this deal already has just now, so no plan was made. Try again in a moment.' };
export async function handleSalesSchedule(req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  if (ownStripeRefused(site.id, principal)) return json({ error: 'not_your_stripe', message: OWN_STRIPE_MESSAGE }, 403, cors);   // sales item 149
  if (!stripeConfigured()) return json({ error: 'unavailable', message: 'Connect Stripe before setting up a payment plan.' }, 503, cors);
  const deal = await loadDeal(site.id, dealId);
  if (!deal) return json({ error: 'not_found' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }

  // Total to schedule: explicit > accepted proposal subtotal > the deal's own value.
  // sales item 349 (L15 #19a): an emptied total (null, '') is "not given", and the proposal's is used; Number('') is 0
  const asked = centsSent(b.total_cents);
  if (asked === undefined) return json({ error: 'validation', field: 'total_cents', message: amountSays() }, 422, cors);   // builder item 996: words fell back to the agreed total, unsaid
  let total: number | null = asked;
  if (total === null) {
    // sales item 371: what was agreed is every accepted proposal on the deal, added up (a revision's old version left out)
    const aq = await svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${site.id}&status=eq.accepted&deleted_at=is.null&select=status,deleted_at,line_items,subtotal_cents&order=decided_at.asc&limit=200`).catch(() => null);
    if (!aq?.ok) return json(PLAN_UNREAD, 502, cors);   // sales item 456: never a plan over a guessed total
    const agreed = agreedProposals(rows(aq));
    total = agreed.length ? agreedValue(agreed).one_time_cents : (Number(deal.expected_value_cents) || null);
  }
  if (!total || total < 50) return json({ error: 'validation', message: 'Set the total to schedule — accept a proposal, set the deal value, or enter an amount.' }, 422, cors);

  // Compose the stage list from the friendly spec (or a raw stages array the
  // preview already computed). The pure builder is authoritative either way.
  let stages: StageInput[];
  if (Array.isArray(b.stages)) stages = b.stages as StageInput[];
  else if (b.mode === 'installments') stages = equalInstallmentStages({ total_cents: total, count: Number(b.count), first_due_date: b.first_due_date ?? null, interval_days: Number(b.interval_days) });
  else stages = depositBalanceStages({ deposit_type: b.deposit_type === 'amount' ? 'amount' : 'percent', deposit_value: Number(b.deposit_value), deposit_due_date: b.deposit_due_date ?? null, balance_due_date: b.balance_due_date ?? null });

  const built = buildPaymentSchedule(total, stages);
  if (!built.ok) return json({ error: 'validation', message: built.error }, 422, cors);

  // A plan is the single money source for the deal — refuse if live invoices
  // already exist (never double-bill). Voided ones don't count.
  const eq = await svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${site.id}&status=in.(open,paid)&deleted_at=is.null&select=id&limit=1`).catch(() => null);
  if (!eq?.ok) return json(PLAN_UNREAD, 502, cors);   // sales item 456: "none" was assumed, and a second plan went out beside an open invoice
  const EXISTS = { error: 'schedule_exists', message: 'This deal already has invoices — settle or remove them before setting up a payment plan.' };
  if (rows(eq)[0]) return json(EXISTS, 409, cors);

  // Mint every stage in ONE bulk insert (atomic: all rows or none).
  const work = await clientWorkName(site.id, dealId);   // sales item 273
  // sales item 238: "Send each payment by itself": every stage after the first that has a date goes
  // by itself a few days before it (the first goes now, below). Every row says so, true or false:
  // see insertOnce.
  const byItself = b.send_on_date === true;
  const insBody = built.stages.map((s, i) => ({
    site_id: site.id, deal_id: dealId, customer_client_id: deal.converted_client_id || null, customer_site_id: deal.converted_site_id || null,
    title: s.label, description: withWork(s.label, work), amount_cents: s.amount_cents, currency: 'usd',
    purpose: s.purpose, status: 'open', due_date: s.due_date, created_by: principal.email || principal.userId || 'system',
    send_on_due: byItself && i > 0 && !!s.due_date, mint_key: `plan:${dealId}:${i}`,   // two presses at once make one plan
  }));
  const { made: created, clash } = await insertOnce(insBody);
  if (clash) return json(EXISTS, 409, cors);
  if (!created) return json({ error: 'write_failed', message: 'The payment plan didn’t save — please try again.' }, 502, cors);
  if (site.client_id) await clearNoticePrefix(String(site.client_id), 'invoice_void_paid', `plannotmade:${dealId}:`).catch(() => {});   // sales item 482: Home asked for this plan

  // Link the FIRST (due-now) stage now and email it — the deposit is payable
  // immediately, exactly like today's single deposit. Later stages get their link
  // ON DEMAND when the operator sends them (handleSalesInvoiceSend); the reminder
  // sweep then nudges any sent-but-unpaid stage as its due date arrives.
  const sendFirst = b.send_first !== false;
  const first = created[0];
  let emailed = false, linked = false;
  const mail: SendResult = {};   // sales item 631: kept to go later isn't "emailed"
  if (sendFirst && first) {
    try {
      const link = await createServicePaymentLink({ amountCents: Number(first.amount_cents), currency: 'usd', description: String(first.description || first.title), invoiceId: first.id });
      if (!(await keepPayLink(first, link))) throw new Error('changed');   // sales item 389
      first.stripe_url = link.url; linked = true;
      emailed = await emailInvoice(site.id, dealId, String(first.title), link.url, Number(first.amount_cents), first.id, undefined, { once: true, result: mail });
      await stampFirstSent(first.id, site.id, nowIso());
      await dealEvent(site.id, dealId, 'invoice_sent', principal, { id: await firstLineId(first.id), detail: { invoice_id: first.id, amount_cents: Number(first.amount_cents), purpose: first.purpose, schedule: true } });
    } catch { /* the plan is saved; the first stage's link can be generated later via Send */ }
  }
  const view = created.map((c) => ({ id: c.id, label: c.title, amount_cents: Number(c.amount_cents), due_date: c.due_date || null, purpose: c.purpose, status: c.status, stripe_url: c.stripe_url || null, send_on_due: c.send_on_due === true }));
  return json({ data: { stages: view, total_cents: built.total_cents, count: view.length, linked, emailed, ...(emailed && mail.state === 'queued' ? { waiting: true } : {}) } }, 201, cors);
}

/** Send (or resend) ONE existing invoice — the per-stage action a payment plan
 *  needs (e.g. "bill the balance now that the milestone is reached"). Reuses the
 *  exact single-invoice primitives: generate the Stripe link on demand if missing,
 *  email the client on the studio's brand, record the history line. Idempotent and
 *  double-tap-throttled like handleSalesInvoice. Works for ANY open invoice, so a
 *  plan stage and a one-off invoice share one send path (no parallel system). */
export async function handleSalesInvoiceSend(req: Request, site: SiteRow, principal: Principal, invoiceId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(invoiceId)) return json({ error: 'bad_request' }, 400, cors);
  if (!stripeConfigured()) return json({ error: 'unavailable', message: 'Connect Stripe before sending invoices.' }, 503, cors);
  if (ownStripeRefused(site.id, principal)) return json({ error: 'not_your_stripe', message: OWN_STRIPE_MESSAGE }, 403, cors);   // sales item 149
  const invR = await askTwice(`presence_invoices?id=eq.${invoiceId}&site_id=eq.${site.id}&deleted_at=is.null&select=*&limit=1`), inv = rows(invR || {})[0];
  if (!invR?.ok) return json({ error: 'read_failed', message: INVOICE_UNREAD }, 502, cors);   // sales item 479
  if (!inv) return json({ error: 'not_found', message: 'That invoice is no longer here.' }, 404, cors);
  if (inv.status !== 'open') return json({ error: 'bad_state', message: inv.status === 'paid' ? 'That stage is already paid.' : 'That invoice isn’t open.' }, 409, cors);
  // Oct 2026 (item 2): the client already paid — Stripe is settling it. Nothing to resend.
  if (inv.processing_since) return json({ error: 'processing', message: 'The client has already paid this — the payment is settling with Stripe. Nothing to resend.' }, 409, cors);
  const hadLink = !!inv.stripe_url;
  let payUrl: string | null = inv.stripe_url || null;
  let repaired = false;
  if (!payUrl) {
    try {
      const link = await createServicePaymentLink({ amountCents: Number(inv.amount_cents), currency: 'usd', ...(await payWords(inv)), invoiceId: inv.id, gen: inv.link_gen });
      payUrl = link.url; repaired = true;
      if (!(await keepPayLink(inv, link))) return json({ error: 'conflict', message: CHANGED_WHILE_SENDING }, 409, cors);   // sales item 389
    } catch {
      return json({ data: { ...inv, stripe_url: null }, warning: 'link_failed', message: 'The payment link didn’t generate — tap Send again (it finishes this same stage).' }, 200, cors);
    }
  }
  // A resend within 2 minutes of the last touch is a double-tap, not a deliberate
  // resend — don't send the client two identical emails.
  const lastTouch = touchedAt(inv);
  const m = await mailOnce(site.id, inv, String(inv.title || 'Invoice'), payUrl!, hadLink && !repaired && (Date.now() - lastTouch) < 120000), { emailed, again: doubleTap } = m;
  if (m.changed) return json({ error: 'conflict', message: CHANGED_WHILE_SENDING }, 409, cors);   // sales item 394
  if (!doubleTap && !m.went) await svc(`presence_invoices?id=eq.${inv.id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ updated_at: nowIso() }) }).catch(() => {});
  await wroteSent(site.id, inv.deal_id, inv, m, repaired, principal, inv.purpose);   // a plan stage sent weeks after the plan was made counts from today
  if (inv.purpose === 'deposit') await depositThere(site, inv.deal_id);
  if (m.went) return json({ error: 'already_sent', message: await wentAlready(site.id, m.went) }, 409, cors);
  const askReminders = emailed ? await shouldAskReminders(site.id) : false;   // sales item 166
  return json({ data: { ...inv, stripe_url: payUrl }, url: payUrl, emailed, ...(m.waiting ? { waiting: true } : {}), resent: hadLink && !repaired, double_tap: doubleTap, ask_reminders: askReminders }, 200, cors);
}

/** WITHDRAW an invoice that should never have been raised.
 *
 *  `presence_invoices.status` has carried 'void' since 0086 and pipeline.html has
 *  always rendered a "Voided" row — but NOTHING in the platform ever wrote it, so
 *  the state was unreachable. An invoice raised in error (wrong amount, wrong
 *  deal, duplicate of a plan stage) could only be cleared by PAYING it. Worse, it
 *  stranded the money notice: `deal_followup` + `invremind:<id>` is deliberately
 *  UNDISMISSABLE (lib/inbox_feed.ts — hiding "Still unpaid" does not make an
 *  invoice paid), and its ONLY teardown was the Stripe paid echo. A mistaken
 *  invoice therefore left a permanent "Still unpaid" row on Today with no way out.
 *  This route is that second teardown, and clearing the notice is half its point.
 *
 *  ── WHICH STATUSES MAY BE VOIDED ────────────────────────────────────────────
 *  This table has no draft/sent split — an invoice is `open` from the moment it
 *  is minted, and "sent" is merely the presence of `stripe_url` (the Stripe link
 *  the client was emailed). So:
 *
 *    open, never sent   → VOID. It was a mistake before it left the building.
 *    open, already sent → VOID, deliberately. This is the case that MATTERS: the
 *                         wrong invoice you already emailed is exactly the one
 *                         you need to withdraw, and refusing here would leave the
 *                         gap open for every invoice that ever reached a client.
 *                         It is not a quiet retraction — the Stripe payment link
 *                         is deactivated so the withdrawn amount cannot still be
 *                         charged, and the deal ledger records who voided what.
 *    paid               → NEVER. 409. Money changed hands; a paid invoice is a
 *                         financial record and a receipt the client is holding.
 *                         Refunds are Stripe's job, not a status rewrite: one made
 *                         there reaches the invoice by itself (sales item 126).
 *    open, part paid    → VOID the rest, once it has been said first (sales item 372):
 *                         without `partPaidSaid` it answers 409 part_paid with the words
 *                         for the question, and changes nothing. The money already in
 *                         stays in the paid totals until its own line is undone.
 *    void               → IDEMPOTENT 200 (`already: true`), the same shape
 *                         handleSalesProposalDecide / handleSalesContractSign use
 *                         for "you already got what you asked for". Nothing is
 *                         re-written, no second event, no second notice clear.
 *
 *  Modelled on handleSalesProposalDelete: UUID validated before interpolation,
 *  site-scoped read, an authoritative status guard, and that SAME guard in the
 *  PATCH's WHERE so a payment landing mid-flight wins the race rather than being
 *  overwritten by a void. `!up.ok` (infrastructure — nothing changed) and an ok
 *  PATCH matching no row (the genuine race) are told apart honestly, and the race
 *  branch re-reads so the operator is told WHICH thing happened rather than
 *  guessing. Unlike the draft deletes this is NOT a soft delete: a voided invoice
 *  stays visible as "Voided" — the withdrawal is part of the record, not a hole. */
export async function handleSalesInvoiceVoid(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>, partPaidSaid = false): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  // processing_since lands with migration 0132 — tolerant read (pre-0132 shape second)
  let invR = await askTwice(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,deal_id,status,title,amount_cents,purpose,stripe_payment_link_id,processing_since&limit=1`);
  if (invR && !invR.ok && invR.status < 500) invR = await askTwice(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,deal_id,status,title,amount_cents,purpose,stripe_payment_link_id&limit=1`);
  const inv = rows(invR || {})[0];
  if (!invR?.ok) return json({ error: 'read_failed', message: INVOICE_UNREAD }, 502, cors);   // sales item 479
  if (!inv) return json({ error: 'not_found', message: 'That invoice is no longer here.' }, 404, cors);
  if (inv.status === 'paid') return json({ error: 'already_paid', message: 'This invoice is paid — it’s a financial record and stays. Refund it in Stripe if the money needs to go back, and the invoice will show it.' }, 409, cors);
  // Oct 2026 (item 2): the client already paid and Stripe is settling it — voiding
  // now would leave money landing on a withdrawn invoice. Wait for it to land.
  if (inv.status === 'open' && inv.processing_since) return json({ error: 'processing', message: 'The client has already paid this — the payment is settling with Stripe. Let it land, then refund it in Stripe if the money needs to go back, and the invoice will show it.' }, 409, cors);
  if (inv.status === 'void') return json({ data: { ok: true, id, status: 'void' }, already: true }, 200, cors);
  if (!partPaidSaid) {
    const { partPaidOn, voidSaysFirst, VOID_UNREAD } = await import('./invoice_payments.ts');
    const paid = await partPaidOn(site.id, id);
    if (paid === null) return json({ error: 'read_failed', message: VOID_UNREAD }, 502, cors);
    if (paid > 0) return json({ error: 'part_paid', part_paid_cents: paid, message: `${voidSaysFirst(paid, Number(inv.amount_cents) || 0)} Load the page again, then press Void.` }, 409, cors);
  }
  const up = await svc(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&status=eq.open&deleted_at=is.null${sameLink(inv)}&select=id,deal_id`,
    { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'void', updated_at: nowIso() }) });
  if (!up.ok) return json({ error: 'conflict', message: 'Couldn’t void it just now — nothing changed. Try again.' }, 409, cors);   // infrastructure ≠ race (review F1)
  if (!rows(up)[0]) {
    // The genuine race: the row moved between our read and our write. Say WHICH —
    // "the payment landed" and "your other tab already voided it" are different
    // answers and the operator must not be handed the wrong one.
    const now = rows(await svc(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&select=status&limit=1`))[0];
    if (now?.status === 'void') return json({ data: { ok: true, id, status: 'void' }, already: true }, 200, cors);
    if (now?.status === 'paid') return json({ error: 'already_paid', message: 'That payment landed while you were voiding — a paid invoice is a financial record and stays.' }, 409, cors);
    return json({ error: 'conflict', message: 'This invoice changed while you were voiding it — reload and take another look.' }, 409, cors);
  }
  // HALF THE POINT: take down the undismissable "Still unpaid" row. Exact period,
  // so only THIS invoice's reminder goes — other deals' follow-ups are untouched.
  await clearNotice(site.client_id, 'deal_followup', `invremind:${id}`);
  await clearNoticePrefix(site.client_id, 'deal_followup', `invremind:${id}:`);   // the Oct 2026 three-leg rows (−7 · due · +N)
  // A withdrawn invoice must not still be payable. Best-effort and deliberately
  // AFTER the status write: the row is the authority, and a Stripe hiccup must
  // not leave a void that didn't happen.
  //
  // But best-effort is not the same as SILENT. deactivatePaymentLink used to
  // swallow a throw and a non-2xx alike, so a confirmed take-down, a Stripe
  // refusal and a dead network all produced this identical body and the operator
  // was told an unqualified "Invoice voided". `link_deactivated` rides back so
  // the deal page can say the link may still be live and what to do about it.
  //   true  → Stripe confirmed the link is inactive
  //   false → it may still be live (Stripe said no, or could not be reached)
  //   null  → there was no link to take down; that is not a failure
  //
  // Even `true` is not "nobody can pay this": deactivating a Payment Link does
  // NOT kill Checkout Sessions already minted from it, so a client who had the
  // page open can still complete it. That lands on the webhook, which refuses to
  // resurrect the invoice and raises an `invoice_void_paid` operator notice
  // (stripe-webhook/index.ts) — so the money is visible in-app either way.
  let linkDeactivated: boolean | null = null;
  if (inv.stripe_payment_link_id) linkDeactivated = await deactivatePaymentLink(String(inv.stripe_payment_link_id)).catch(() => false);
  // Sales item 220 (Nov 29 2026 review): the costs paid for the customer that rode on it wait for
  // the next invoice again. They used to stay "on invoice 0012" for good: never billed, and
  // refused when the studio tried to change or remove them.
  const freed = await (await import('./costs.ts')).freeCostsOf(site.id, id).catch(() => null) || [];   // sales item 458: when that got lost, a voided invoice holds no cost all the same (costsAstray)
  // Sales item 226: a word from the client that they paid another way goes with the invoice
  await (await import('./invoice_changes.ts')).clearSaidPaid(site, id).catch(() => {});
  // The deal's ledger is where "this money was withdrawn, by whom" lives.
  if (inv.deal_id) await dealEvent(site.id, inv.deal_id, 'invoice_voided', principal, { detail: { invoice_id: id, amount_cents: Number(inv.amount_cents) || 0, purpose: String(inv.purpose || 'service'), title: String(inv.title || ''), ...(freed.length ? { costs_freed: freed.length } : {}) } });
  return json({ data: { ok: true, id, status: 'void', link_deactivated: linkDeactivated, costs_freed: freed.length, costs_freed_cents: freed.reduce((n, c) => n + c.amount_cents, 0) } }, 200, cors);
}

/** Email the client their non-expiring retainer authorization link, on the
 *  studio's brand. Best-effort — it never blocks setup; the link is still returned. */
async function emailRetainerLink(siteId: string, dealId: string, url: string, amountCents: number, interval: 'month' | 'year'): Promise<boolean> {
  try {
    const { email } = await mailTo(siteId, dealId);
    if (!email) return false;
    const brand = await loadEmailBrand(siteId);
    if (brand.unread) return false;   // sales item 479: never in the name Studio OS because a question got lost
    const amount = '$' + (amountCents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
    const per = interval === 'year' ? 'year' : 'month';
    const escH = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
    const work = await clientWorkName(siteId, dealId);   // builder item 972: what it's for, in the client's own name for it (sales item 273), never the deal's title
    const btn = `<a href="${url}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Set up your ${amount}/${per} retainer →</a>`;
    return await sendEmail(String(email), `Your retainer: ${amount} every ${per}`,
      `<p>${brand.name !== EMAIL_BRAND_DEFAULT.name ? escH(brand.name) + ' has' : 'We have'} set up an ongoing retainer${work ? ` for <strong>${escH(work)}</strong>` : ''}: <strong>${amount} every ${per}</strong>.</p><p>You approve it securely through Stripe, and you can cancel any time.</p><p class="cta">${btn}</p>`,
      brand, { critical: true, asBusiness: true, siteId, keep: 'money' });   // a payment authorization the client is expecting = transactional; their answer lands in the Inbox
  } catch { return false; }
}

/** RETAINER — set up recurring SERVICE billing on a deal: "$X every month/year".
 *  Starts a Stripe recurring subscription tagged with a SERVICE purpose (metadata),
 *  DISTINCT from the customer's SaaS subscription. The client authorizes via Stripe
 *  (their consent) exactly like existing service payments — nothing is auto-charged.
 *  State lives on the deal (presence_deals.retainer jsonb, 0096) so no SaaS
 *  lifecycle can ever touch it. ONE calm toggle — never a plan-builder. */
export async function handleSalesRetainer(req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  if (!stripeConfigured()) return json({ error: 'unavailable', message: 'Connect Stripe before setting up a retainer.' }, 503, cors);
  if (ownStripeRefused(site.id, principal)) return json({ error: 'not_your_stripe', message: OWN_STRIPE_MESSAGE }, 403, cors);   // sales item 149
  const deal = await loadDeal(site.id, dealId);
  if (!deal) return json({ error: 'not_found' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  // sales item 349 (review 04 #2): left blank, the retainer starts from the plan they accepted (amount and how often)
  if (b.amount_cents === undefined || b.amount_cents === null || String(b.amount_cents).trim() === '') {
    // sales item 371: every agreed proposal's plan, added up (the monthly total, else the yearly)
    const agreed = agreedProposals(rows(await svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${site.id}&status=eq.accepted&deleted_at=is.null&select=status,deleted_at,line_items&order=decided_at.asc&limit=200`)));
    const plan = agreed.length ? agreedValue(agreed).plan : null;
    if (plan) b = { ...b, amount_cents: plan.cents, interval: b.interval || plan.every };
  }
  const v = validateRetainerInput(b.amount_cents, b.interval);
  if (!v.ok) return json({ error: 'validation', message: v.error }, 422, cors);
  const prior: Partial<RetainerState> | null = (deal.retainer && typeof deal.retainer === 'object') ? deal.retainer : null;
  // One retainer at a time — a live one must be canceled before starting another
  // (never two recurring charges on one deal).
  if (prior && (prior.status === 'active' || prior.status === 'past_due')) {
    return json({ error: 'retainer_exists', retainer: prior, message: 'This deal already has an active retainer. Cancel it before starting a new one.' }, 409, cors);
  }
  // A still-PENDING retainer at the same amount+interval → return the existing link
  // (idempotent re-tap), never mint a second Stripe link.
  if (prior && prior.status === 'pending' && Number(prior.amount_cents) === v.value.amount_cents && prior.interval === v.value.interval && prior.checkout_url) {
    return json({ data: { retainer: prior, url: prior.checkout_url, reused: true } }, 200, cors);
  }
  const now = nowIso();
  // Sales item 140 (Nov 22 2026 review): a waiting retainer being replaced (a different amount or
  // term) kept its old link live, so the old email could still start charges at the old price.
  // The old link is switched off first; when Stripe won't confirm that, the set-up stops here.
  if (prior && prior.status === 'pending' && prior.stripe_payment_link_id && !(await deactivatePaymentLink(String(prior.stripe_payment_link_id)))) {
    return json({ error: 'old_link_live', message: 'The earlier retainer link couldn’t be switched off with Stripe just now, so nothing was changed. Try again in a moment.' }, 502, cors);
  }
  // Seed a PENDING marker FIRST — this write gates on the 0096 column, so BEFORE
  // any Stripe object is created it fails fast on a pre-migration environment
  // (never an orphan subscription). Idempotent shape via mergeRetainerState.
  const pending = mergeRetainerState((prior && prior.status === 'canceled') ? null : prior, {
    status: 'pending', amount_cents: v.value.amount_cents, interval: v.value.interval,
    stripe_subscription_id: null, stripe_customer_id: null, stripe_payment_link_id: null,
    checkout_url: null, current_period_end: null, canceled_at: null, created_at: now,
  }, now);
  const seed = await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ retainer: pending }) });
  if (!seed.ok || !rows(seed)[0]) return json({ error: 'unavailable', message: 'Retainers need a one-time database update before they can be set up.' }, 503, cors);
  // Create the non-expiring recurring authorization link (client authorizes via Stripe).
  let link: { url: string; id: string; priceId: string };
  try {
    // Dec 13 2026 review, L15 #6: Stripe prints the product's name on its pay page, the receipt and each
    // renewal, and it was the deal's title (the studio's own label). The client's name for the work, as
    // invoices use (sales item 273)
    link = await createServiceRetainerLink({ productName: withWork('Retainer', await clientWorkName(site.id, dealId)), amountCents: v.value.amount_cents, interval: v.value.interval, dealId, siteId: site.id, askedAt: now });
  } catch (e) {
    // Roll the pending marker back so the deal never shows a broken retainer.
    await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ retainer: prior && prior.status !== 'canceled' ? prior : null }) }).catch(() => {});
    return json({ error: 'link_failed', message: 'We couldn’t set up the retainer link — please try again.', detail: String((e as Error).message || e) }, 502, cors);
  }
  const withLink = mergeRetainerState(pending, { stripe_payment_link_id: link.id, checkout_url: link.url }, now);
  const kept = await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ retainer: withLink }) });
  if (!kept.ok || !rows(kept)[0]) {
    // Dec 13 2026 review, L15 #7 (sales item 339): a link not kept on the deal was still emailed, and a second press
    // made a second live link that nothing could switch off. It is switched off now, and nothing is sent
    await deactivatePaymentLink(link.id).catch(() => false);
    await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ retainer: prior && prior.status !== 'canceled' ? prior : null }) }).catch(() => {});
    return json({ error: 'write_failed', message: 'The retainer link didn’t save, so it was switched off and nothing was sent. Try again in a moment.' }, 502, cors);
  }
  const emailed = await emailRetainerLink(site.id, dealId, link.url, v.value.amount_cents, v.value.interval);
  await dealEvent(site.id, dealId, 'recurring_invoice', principal, { detail: { of: 'retainer', action: 'set_up', amount_cents: v.value.amount_cents, every: v.value.interval, emailed } });   // sales item 482
  return json({ data: { retainer: withLink, url: link.url, emailed } }, 201, cors);
}

/** Cancel a deal's retainer: stop future Stripe billing (cancel the subscription,
 *  or deactivate the pending authorization link) and mark it canceled. Never
 *  refunds or touches past charges. Idempotent. */
export async function handleSalesRetainerCancel(req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  const deal = await loadDeal(site.id, dealId);
  if (!deal) return json({ error: 'not_found' }, 404, cors);
  const prior: Partial<RetainerState> | null = (deal.retainer && typeof deal.retainer === 'object') ? deal.retainer : null;
  // sales item 117: a retainer approved twice has more than one subscription, and Cancel
  // stops every one of them (it used to stop the newest and leave the other charging)
  const subs = retainerSubscriptionIds(prior);
  const extras = (prior?.extra_subscription_ids || []).length;
  if (!prior || (prior.status === 'canceled' && !extras)) return json({ data: { retainer: prior || null, canceled: true, already: true } }, 200, cors);
  const now = nowIso();
  if (subs.length) {
    for (const id of subs) {
      const r = await cancelSubscription(id);
      if (!r.ok) return json({ error: 'cancel_failed', message: 'We couldn’t cancel the retainer with Stripe just now — please try again.', detail: r.error }, 502, cors);
    }
  }
  if (prior.status === 'pending' && prior.stripe_payment_link_id) {
    // pending: kill the link so no one authorizes it (also when an old link's approval is running as an
    // extra beside it). Sales item 140: the answer used to be thrown away, so a link Stripe never
    // switched off still read "cancelled" and could be approved later.
    if (!(await deactivatePaymentLink(String(prior.stripe_payment_link_id)))) return json({ error: 'cancel_failed', message: 'We couldn’t switch the retainer link off with Stripe just now, so it is still live. Try again in a moment.' }, 502, cors);
  }
  const next = { ...mergeRetainerState(prior, { status: 'canceled', canceled_at: prior.canceled_at || now }, now), extra_subscription_ids: [] };
  const up = await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ retainer: next }) });
  if (!up.ok || !rows(up)[0]) return json({ error: 'write_failed' }, 502, cors);
  await dealEvent(site.id, dealId, 'recurring_invoice', principal, { detail: { of: 'retainer', action: prior.status === 'canceled' ? 'second_stopped' : 'canceled', was: prior.status } });   // sales item 482
  return json({ data: { retainer: next, canceled: true } }, 200, cors);
}

/** Sales item 260: POST /sales/deals/:id/retainer/amount { amount_cents, starts_on } changes what a
 *  running retainer charges from a day on; DELETE takes a change back before it starts. The client
 *  hears 30 days before (at once when sooner) and Stripe takes the new price on the day
 *  (commerce/retainer_change.ts). Nothing is charged for the change itself. */
export async function handleSalesRetainerAmount(req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  const deal = await loadDeal(site.id, dealId);
  if (!deal) return json({ error: 'not_found' }, 404, cors);
  const { changeProblem, changeStep, tellClient, tellOn } = await import('../commerce/retainer_change.ts');
  const { updateRetainer } = await import('../commerce/retainers.ts');
  const prior = (deal.retainer && typeof deal.retainer === 'object') ? deal.retainer : null;
  // L03 #10: the studio's day decides when the client hears, as the daily step does
  const now = nowIso(), today = todayIn(now, await studioZone(site.id).catch(() => '')) || now.slice(0, 10);
  // a change made on the retainer as it is when it's written (L03 #10): a Stripe message may land meanwhile
  const save = async (change: (cur: Record<string, any>) => Record<string, unknown> | null, first: typeof deal | null = deal) => {
    const r = await updateRetainer(dealId, site.id, change, first);
    return r.ok ? r.retainer : null;
  };
  if (req.method === 'DELETE') {
    if (!prior?.change) return json({ data: { retainer: prior, change: null } }, 200, cors);
    const next = await save((cur) => ({ ...cur, change: null }));
    if (!next) return json({ error: 'write_failed', message: 'That didn’t save. Try again.' }, 502, cors);
    await dealEvent(site.id, dealId, 'recurring_invoice', principal, { detail: { of: 'retainer', action: 'change_undone', amount_cents: prior.amount_cents, every: prior.interval } });   // sales item 482
    return json({ data: { retainer: next, change: null } }, 200, cors);
  }
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const amount = Math.round(Number(b.amount_cents));
  const startsOn = String(b.starts_on ?? '').trim();
  const problem = changeProblem(prior, amount, startsOn, today);
  if (problem) return json({ error: 'validation', message: problem }, 422, cors);
  const change = { amount_cents: amount, starts_on: startsOn, asked_at: now, by: principal.email || null, told_at: null as string | null, applied_at: null, tries: 0, last_error: null };
  // Dec 13 2026 review, L15 #4: saved first, then the client is told, then "told" is written down. It
  // emailed the new price before saving it, so a save that failed left a client told about a price rise
  // that wasn't on record, and the retry emailed them again. A tell that fails, or whose mark doesn't
  // land, is done by the daily step (it tells anyone whose change has no told_at, on its day or at once).
  let next = await save((cur) => ({ ...cur, change }));
  if (!next) return json({ error: 'write_failed', message: 'That didn’t save. Try again.' }, 502, cors);
  await dealEvent(site.id, dealId, 'recurring_invoice', principal, { detail: { of: 'retainer', action: 'changed', amount_cents: amount, every: prior.interval, on: startsOn } });   // sales item 482
  // within 30 days of the day, the client hears now; otherwise the daily step tells them on the day
  let told = false;
  if (changeStep(change, today) === 'tell') {
    told = await tellClient({ ...deal, site_id: site.id }, prior, change, today).catch(() => false);
    if (told) {
      change.told_at = now;
      const marked = await save((cur) => (cur.change && cur.change.asked_at === change.asked_at && cur.change.amount_cents === change.amount_cents ? { ...cur, change: { ...cur.change, told_at: now } } : null), null);   // read again: the deal moved with the save above
      if (marked) next = marked;
    }
  }
  return json({ data: { retainer: next, change, told, tell_on: told ? today : tellOn(startsOn) } }, 200, cors);
}

/** Set (or clear) the renewal / expiry date on a SIGNED agreement. Stored in the
 *  contract's existing terms_snapshot jsonb (no new column). A distinct
 *  'agreement_renewal' owner reminder (commerce/lifecycle.ts) then nudges before it
 *  lapses — never an auto-renew. Signed-only, so the immutable content_hash is
 *  untouched (terms_snapshot is a side annotation, not part of the signed bytes). */
export async function handleSalesContractTerm(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const c = rows(await svc(`presence_contracts?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,terms_snapshot,status&limit=1`))[0];
  if (!c) return json({ error: 'not_found', message: 'That agreement isn’t here.' }, 404, cors);
  if (c.status !== 'signed') return json({ error: 'not_signed', message: 'Add a renewal date once the agreement is signed.' }, 409, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const raw = typeof b.term_end === 'string' ? b.term_end.trim() : '';
  if (raw && !DATE_RE.test(raw)) return json({ error: 'validation', message: 'The renewal date must be a date (YYYY-MM-DD).' }, 422, cors);
  const terms = (c.terms_snapshot && typeof c.terms_snapshot === 'object') ? { ...c.terms_snapshot } : {};
  if (raw) terms.term_end = raw; else delete terms.term_end;
  const up = await svc(`presence_contracts?id=eq.${id}&site_id=eq.${site.id}&select=id,terms_snapshot`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ terms_snapshot: terms }) });
  if (!up.ok || !rows(up)[0]) return json({ error: 'write_failed' }, 502, cors);
  return json({ data: { term_end: raw || null } }, 200, cors);
}

/** Sales item 349 (review 04 #2): the studio's line when the client accepted a plan by the month or
 *  year. It said only "Prepare the agreement", and the monthly charge started only if the studio
 *  remembered to set up the retainer and typed the same number. '' when there is no plan. Pure. */
export function planWords(a: { one_time_cents?: number; plan?: { cents?: number; every?: string } | null } | null | undefined): string {
  const c = Math.max(0, Math.round(Number(a?.plan?.cents) || 0)), every = a?.plan?.every === 'year' ? 'year' : 'month';
  if (!c) return '';
  const m = (x: number) => '$' + Math.floor(x / 100).toLocaleString('en-US') + (x % 100 ? '.' + String(x % 100).padStart(2, '0') : '');
  const once = Math.max(0, Math.round(Number(a?.one_time_cents) || 0));
  return once > 0
    ? `The client accepted your proposal: ${m(once)}, then ${m(c)} a ${every}. Prepare the agreement to sign, and set up the retainer for the ${m(c)} a ${every} from the deal (its amount is filled in).`
    : `The client chose a plan of ${m(c)} a ${every}, with no one-time fee. Set up the retainer from the deal (its amount is filled in), and prepare the agreement to sign.`;
}

/** The deposit as the signature lands: asked for and not paid, not known (a failed read is never "none"), or nothing to wait for. */
type DepositAtSigning = 'open' | 'unread' | '';
/** What the studio does next, for the bell and the email. Nothing writes either again, so it stays true once the deposit is paid. */
const thenBuild = (deposit: DepositAtSigning, deal: string): string => deposit === 'open' ? `Once their deposit is paid, press Start building on ${deal}`
  : deposit === 'unread' ? `We couldn’t check whether a deposit is still to pay, so look at their invoices first. Then press Start building on ${deal}` : `Press Start building on ${deal} whenever you’re ready`;
/** W1: a client just accepted a proposal / signed a contract via the token link.
 *  The deal advanced, but the studio has no live surface telling them so — they'd
 *  only find out by opening Pipeline and clicking each deal. Raise ONE notice on
 *  the deal's (agency) site so "ready to convert {name}" lands on the operator's
 *  Today / Attention / bell with a deep-link to Pipeline. Deals only ever live on
 *  agency sites, so this is operator-only by construction. Best-effort. One row
 *  per deal per event (the stable `period`, which Needs you and the Inbox read the
 *  deal's id out of); a second yes brings that row back (sales item 371).
 *
 *  `docId` (the proposal/contract that just landed) is the TEARDOWN half: the
 *  same client decision that raises "ready to convert" also ends the wait that
 *  runSalesDocReminders was nudging about, so the `remind:<doc>` follow-up row
 *  goes here. It rides this helper because this is the one place that has
 *  already resolved the site's client_id — the clear costs no extra read. */
async function raiseDealReady(siteId: string, dealId: string, event: 'accepted' | 'signed', docId?: string, accepted?: { one_time_cents: number; plan: { cents: number; every: 'month' | 'year' } | null }, another = false, more = '', deposit: DepositAtSigning = '', signedBy = 'The client signed.'): Promise<boolean> {
  try {
    const site = rows(await askTwice(`presence_sites?id=eq.${siteId}&select=client_id&limit=1`) || {})[0];
    if (!site?.client_id) return false; // no owning client → nowhere calm to surface it
    const [deal, out] = await Promise.all([askTwice(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&select=title,converted_client_id,retainer&limit=1`).then((r) => rows(r || {})[0]), event === 'accepted' && agreementOut(siteId, dealId)]);
    const title = deal?.title || 'a deal', started = !!deal?.converted_client_id;
    // sales item 371: a second yes says it is one (needs_you.ts reads the deal's title after these words)
    const headline = event === 'signed' ? (another ? `They signed another agreement — ${title}` : deposit && !started ? `Agreement signed — ${title}` : `Agreement signed — ready to start building ${title}`)   // sales item 541: not while the deposit waits
      : another ? `They accepted another proposal — ${title}` : `Proposal accepted — ${title}`;
    // sales item 374: a plan accepted while a retainer runs can't be set up as a second one, so its words never say to
    const short = event === 'accepted' && accepted?.plan && ['active', 'past_due', 'trialing', 'pending'].includes(String(deal?.retainer?.status || ''))
      ? await (async () => (await import('../lib/next_step.ts')).planShort(rows(await svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${siteId}&status=eq.accepted&deleted_at=is.null&select=id,status,line_items,deleted_at&limit=200`).catch(() => ({ json: [] }))), deal.retainer, await import('./recurring_invoices.ts').then((m) => m.recurringForDeal(siteId, dealId)).catch(() => [])))().catch(() => ({ words: 'A retainer already runs on this deal.', fix: 'Open the deal to see whether it covers the new plan too.' })) : null;   // its rules can't load: the studio is told all the same
    const body = event === 'signed'
      ? started ? `${signedBy} ${another ? 'It adds to the project you’ve already started with them.' : 'You’ve already started their project.'}`
        : `${signedBy} ${thenBuild(deposit, 'their deal')}: their project starts, and you tick whether to make their website and invite them to their portal.`   // builder item 818: one name for it. Words that are still true once they have paid: nothing writes this row again
      : short ? `The client accepted another proposal with a plan. ${short.words} ${short.fix}`
      : planWords(accepted) || (another ? 'It adds to what they already agreed on this deal. Bill it, or send its agreement, when you’re ready.' : 'The client accepted your proposal. Prepare the agreement to sign when you’re ready.');
    const fresh = await raiseNoticeAgain({ siteId, clientId: site.client_id, kind: 'deal_signed', period: `${event}:${dealId}`, headline, body: (out ? saysItIsOut(body) : body) + more });   // sales item 399: sent in the same link, their agreement is with them already
    // "Proposal accepted — prepare the agreement" is done once the agreement is
    // signed; leaving it up listed both steps side by side (sales review B3).
    if (event === 'signed') await clearNotice(site.client_id, 'deal_signed', `accepted:${dealId}`);
    // the document is decided — it is no longer waiting on anyone.
    // BELT-AND-BRACES ONLY: runDocumentReminders now raises `remind:<doc>` as a
    // silent ledger row (status 'dismissed'), so for anything raised after that
    // change there is no ACTIVE row here to clear and this line is a no-op. It
    // stays for the rows raised BEFORE it — those are still active, and this is
    // the only thing that takes them down. Delete it once none can be left.
    if (docId) await clearNotice(site.client_id, 'deal_followup', `remind:${docId}`);
    if (docId) await clearNotice(site.client_id, 'deal_followup', `remindfail:${docId}`);   // sales item 350: its "Reminder didn't send" is settled too
    // THE SEND-ONCE GATE, handed back to the caller: the studio was told just now, so
    // its email may go. Both callers come here only after a status flip that lets one
    // request through (`status=eq.sent` in the write, and the row it returned), so a
    // replayed accept or sign, or two at once, never reach this a second time. Sales
    // item 371: the gate used to be the row's key alone, once per deal for good, so a
    // second proposal accepted or agreement signed on a deal told nobody.
    return fresh;
  } catch { /* non-fatal — the deal event + Pipeline still record it */ }
  return false;
}

/** The studio's own date a proposal or an estimate is good until, for the client's page: the end of a day in Burbank is
 *  already the next one in New York (sales item 422). Null when it has no end, or the studio's zone can't be read. */
export async function lastDay(siteId: string, at: unknown): Promise<string | null> {
  if (!at) return null;
  try { return (await import('../lib/day_in.ts')).dayIn(String(at), await studioZone(siteId)) || null; } catch { return null; }
}

/** draft → sent for a proposal: the status flip (guarded in the WHERE), the
 *  30-day expiry (to the end of the studio's 30th day, as an estimate's: sales item 422), the deal event and the stage move. Null when the row had
 *  already left draft (a send landed first). Shared by the per-document send
 *  and the one-link send below — ONE transition, two doors. */
async function markProposalSent(site: SiteRow, principal: Principal, p: any): Promise<any | null | 'unsaved'> {
  // The expiry is written with the status flip, in one write. The signing link lasts longer (FLOW_TTL_SEC), so it
  // is this that blocks a late acceptance once the last day is over.
  // Sales item 355 (22 #3b, 04 #14d, L15 #19b): it was a second write started and never waited for, so
  // if it was lost the proposal never expired
  const up = await markSent('presence_proposals', site.id, p.id, { expires_at: (await import('../lib/estimates.ts')).estimateExpiresAt(Date.now(), await studioZone(site.id).catch(() => '')) });
  if (!up || up === 'unsaved') return up;
  await dealEvent(site.id, p.deal_id, 'proposal_sent', principal, { detail: { proposal_id: p.id } });
  // move the deal to 'proposal' if it's earlier (guarded; records the stage change)
  await advanceStage(site.id, p.deal_id, 'proposal', ['lead', 'qualified'], principal);
  return up;
}
/** The flip itself. Null: it had already left draft. When the save got no answer the row is read again: with this press's own
 *  moment on it, it was saved. 'unsaved': it wasn't, or nobody can say, so the caller emails nothing (sales item 456). */
async function markSent(table: 'presence_proposals' | 'presence_contracts', siteId: string, id: string, more: Record<string, unknown> = {}): Promise<any | null | 'unsaved'> {
  const sent_at = nowIso(), one = `${table}?id=eq.${id}&site_id=eq.${siteId}`;
  const up = await svc(`${one}&status=eq.draft&select=*`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'sent', sent_at, ...more }) }).catch(() => null);
  if (up?.ok && Array.isArray(up.json)) return up.json[0] || null;
  const v = await svc(`${one}&status=eq.sent&sent_at=eq.${encodeURIComponent(sent_at)}&select=*&limit=1`).catch(() => null);
  return (v?.ok && rows(v)[0]) || 'unsaved';
}
const NOT_MARKED = { error: 'write_failed', message: 'We couldn’t save that this was sent, so nothing was emailed. Refresh the deal, then press Send again.' };
/** draft → sent for an agreement: the status flip (guarded), the deal event,
 *  and the deposit mint (ensureDepositForContractSend — at most once, ever).
 *  `row` is null when the agreement had already left draft, or (`unsaved`) when that couldn't be saved.
 *  `plan` is what it does about its deposit, worked out before it went (sales item 456). */
async function markContractSent(site: SiteRow, principal: Principal, c: any, plan: DepositPlan): Promise<{ row: any | null; deposit: Awaited<ReturnType<typeof ensureDepositForContractSend>>; unsaved?: true }> {
  const row = await markSent('presence_contracts', site.id, c.id);
  if (!row || row === 'unsaved') return { row: null, deposit: { minted: false }, ...(row ? { unsaved: true as const } : {}) };
  await dealEvent(site.id, c.deal_id, 'contract_sent', principal, { detail: { contract_id: c.id } });
  await agreementWentOut(site, c.deal_id);   // sales item 399: "Proposal accepted, prepare the agreement" is done
  // sales item 369: Agreement out, now that one is, once no proposal is still waiting for their answer (sent with
  // the proposal in one link, it moves when they accept, as before)
  const waiting = rows(await svc(`presence_proposals?deal_id=eq.${c.deal_id}&site_id=eq.${site.id}&status=eq.sent&deleted_at=is.null&select=line_items&limit=20`).catch(() => ({ json: [] }))).filter((x: any) => !splitLineItems(x.line_items).meta.superseded_by);
  if (!waiting.length) await advanceStage(site.id, c.deal_id, 'contract', ['lead', 'qualified', 'proposal'], principal);
  // The agreement just promised a 50% deposit — make sure the sign page can
  // collect it (see ensureDepositForContractSend; at most once, never $0).
  const deposit = await ensureDepositForContractSend(site, principal, row, true, plan);
  return { row, deposit };
}

/** Sales item 544, the last look before a draft goes out: it names another client of this studio, and nobody has said yes to that. */
async function namesAsked(req: Request, site: SiteRow, principal: Principal, dealId: string, texts: unknown[], what: 'proposal' | 'agreement' | 'both', given?: any) {
  const b = given || await req.clone().json().catch(() => null);
  if (b?.names_ok === true) return null;
  return anotherNamed(site.id, await loadDeal(site.id, dealId), principal, texts, what);
}

export async function handleSalesProposalSend(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const r = await svc(`presence_proposals?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=*&limit=1`);
  const p = rows(r)[0];
  if (!p) return json({ error: 'not_found' }, 404, cors);
  const away = (p.status === 'sent' || p.status === 'draft') && await dealAway(site.id, p.deal_id, 'proposal');   // sales item 540
  if (away) return json(away.body, away.status, cors);
  if (p.status === 'sent') { // idempotent: already sent → return the existing link
    return json({ data: p, url: await flowLink(site.id, p.deal_id, p.id), already_sent: true }, 200, cors);   // sales item 320: Copy link names this proposal
  }
  if (p.status !== 'draft') return json({ error: 'bad_state', message: 'Only a draft proposal can be sent.' }, 409, cors);
  const no = await namesAsked(req, site, principal, p.deal_id, proposalWords(p), 'proposal');
  if (no) return json(no.body, no.status, cors);
  const sentRow = await markProposalSent(site, principal, p);
  if (sentRow === 'unsaved') return json(NOT_MARKED, 502, cors);
  if (!sentRow) return json({ error: 'conflict', message: 'This proposal changed while it was being sent. Refresh and try again.' }, 409, cors);
  const url = await flowLink(site.id, p.deal_id, p.id);   // the human signing PAGE (one link per deal), not the raw API; sales item 320: it opens this proposal
  const emailed = await emailSalesDoc(site.id, p.deal_id, 'proposal', url);   // auto-send to the contact
  return json({ data: sentRow, url, emailed }, 200, cors);
}

/** ONE LINK, ONE EMAIL (benchmark 2026-10, item 5): send the proposal and the
 *  agreement together. Each draft makes the same draft → sent transition its own
 *  send makes (markProposalSent / markContractSent — the deposit mints itself
 *  there), then ONE email carries the deal's flow link. A document that is
 *  already out simply rides along: the page shows whatever the deal has.
 *  Body (optional): { proposal_id, contract_id } to name the drafts; default is
 *  the newest draft of each, else the newest sent one. Studio-gated & site-scoped. */
export async function handleSalesDealSend(req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  const deal = await loadDeal(site.id, dealId);
  if (!deal) return json({ error: 'not_found' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { /* body optional */ }
  // sales item 458: one that couldn't be read was "there is none", and what was meant for one email went as one of the two
  const [pq, cq] = await Promise.all(['presence_proposals', 'presence_contracts'].map((t) => svc(`${t}?deal_id=eq.${dealId}&site_id=eq.${site.id}&deleted_at=is.null&select=*&order=created_at.desc&limit=20`).catch(() => null)));
  if (!pq?.ok || !cq?.ok) return json({ error: 'unavailable', message: 'We couldn’t read this deal’s proposal and agreement just now, so nothing was sent. Try again in a moment.' }, 503, cors);
  const props = rows(pq).filter((p) => !splitLineItems(p.line_items).meta.superseded_by), cons = rows(cq);
  const pick = (list: any[], wanted: unknown) => UUID_RE.test(String(wanted || '')) ? (list.find((x) => x.id === wanted) || null) : (list.find((x) => x.status === 'draft') || list.find((x) => x.status === 'sent' || x.status === 'accepted' || x.status === 'signed') || null);
  let proposal = pick(props, b.proposal_id);
  let contract = pick(cons, b.contract_id);
  if (!proposal && !contract) return json({ error: 'nothing_to_send', message: 'Draft a proposal or an agreement first.' }, 409, cors);
  const sent = { proposal: false, contract: false };
  let deposit: Awaited<ReturnType<typeof ensureDepositForContractSend>> = { minted: false };
  // PR 712 review M1, sales item 456: everything the two go by is read before either is marked as sent, with the proposal
  // in this press read as sent. What can't be read stops both: no guessed fee or deposit, and never one of them alone
  const goes = proposal?.status === 'draft' ? String(proposal.id) : '';
  // sales item 178: with a proposal they choose from, the agreement stays a draft until they accept
  const waits = contract && contract.status === 'draft' ? await agreementWaits(site.id, dealId, contract, goes) : null;
  const plan = contract && contract.status === 'draft' && !waits ? await depositPlanFor(site, contract, true, goes).catch(() => ({ mint: false, unread: true } as DepositPlan)) : null;
  if (waits === AGREEMENT_UNREAD || plan?.unread) return json(AGREEMENT_UNREAD, 503, cors);
  // sales item 544: one question for what goes in this press, before either is marked
  const going = [...(goes ? proposalWords(proposal) : []), ...(plan ? agreementWords(contract) : [])];
  const no = going.length ? await namesAsked(req, site, principal, dealId, going, goes && plan ? 'both' : goes ? 'proposal' : 'agreement', b) : null;
  if (no) return json(no.body, no.status, cors);
  if (goes) {
    const row = await markProposalSent(site, principal, proposal);
    if (row === 'unsaved') return json(NOT_MARKED, 502, cors);
    if (row) { proposal = row; sent.proposal = true; }
  }
  if (contract && plan) {
    const r = await markContractSent(site, principal, contract, plan);
    // the proposal is marked and nothing was emailed: the next press sends the agreement, and the two go in one email
    if (r.unsaved) return json(NOT_MARKED, 502, cors);
    if (r.row) { contract = r.row; sent.contract = true; deposit = r.deposit; }
  }
  else if (contract && contract.status === 'sent') deposit = await ensureDepositForContractSend(site, principal, contract);   // an older send still lands its signer on pay (idempotent)
  const url = await flowLink(site.id, dealId, proposal?.id);   // sales item 320: the proposal it went with
  // Nothing newly out → nothing to announce (same rule as the per-document
  // resend): hand the link back for copying, email nobody twice.
  if (!sent.proposal && !sent.contract) return json({ data: { proposal, contract, deposit }, url, emailed: false, sent, already_sent: true, ...(waits ? { agreement_waits: waits.message } : {}) }, waits && !proposal ? 409 : 200, cors);
  // the email describes what is WAITING on them: a proposal only while it is
  // still open (an accepted or declined one is not a step to take), the
  // agreement only while it is unsigned
  const emailed = await emailSalesFlow(site.id, dealId, url, {
    proposal: !!proposal && proposal.status === 'sent',
    contract: !!contract && contract.status === 'sent',
  }, contract?.id);
  return json({ data: { proposal, contract, deposit }, url, emailed, sent, ...(waits ? { agreement_waits: waits.message } : {}) }, 200, cors);
}

/** Sales item 160: does any other proposal on the deal say it was revised from this one? Pure. */
export function supersededByNewer(id: string, others: Array<{ id?: unknown; line_items?: unknown }>): boolean {
  return (others || []).some((o) => String(o?.id || '') !== id && String(splitLineItems(o?.line_items).meta.revised_from || '') === id);
}

/** Public (token) OR authed proposal decision. */
export async function handleSalesProposalDecide(req: Request, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  if (!(await rateAllow(`sales_decide:${clientIp(req)}`, 20, 60))) return tooMany(cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const decision = b.decision === 'accepted' ? 'accepted' : b.decision === 'declined' ? 'declined' : null;
  if (!decision) return json({ error: 'bad_decision' }, 422, cors);
  const secret = linkSecret();
  if (!secret) return json({ error: 'unavailable' }, 503, cors);
  const tok = await verifySalesToken(String(b.token || ''), secret, Math.floor(Date.now() / 1000));
  // a proposal link must name THIS proposal; a flow link must name its deal (checked below)
  if (!tok || !(tok.t === 'proposal' ? tok.id === id : tok.t === 'flow')) return json({ error: 'invalid_link', message: 'This link isn’t valid or has expired.' }, 403, cors);
  const r = await svc(`presence_proposals?id=eq.${id}&site_id=eq.${tok.site_id}&select=*&limit=1`);
  const p = rows(r)[0];
  if (!p) return json({ error: 'not_found' }, 404, cors);
  if (!tokenCovers(tok, 'proposal', id, p.deal_id)) return json({ error: 'invalid_link', message: 'This link isn’t valid or has expired.' }, 403, cors);
  // sales item 221: a deleted deal's proposal can't be answered
  const gone = await dealGoneState(tok.site_id, p.deal_id);
  if (gone === 'unknown') return json({ error: 'unavailable', message: 'We couldn’t check this proposal just now. Try again in a moment.' }, 503, cors);
  if (gone) return json({ error: 'withdrawn', message: 'Your studio withdrew this proposal, so it can’t be answered. Ask them if you have questions.' }, 409, cors);
  // A revised (superseded) proposal's old link can NEVER be accepted — the studio
  // replaced it with a newer version (the enforcement point for revise/supersede).
  if (splitLineItems(p.line_items).meta.superseded_by) return json({ error: 'superseded', message: 'This proposal was replaced by a newer version — ask your studio for the latest.' }, 409, cors);
  // Sales item 160 (Nov 22 2026 review): Revise stamps the old one "superseded" as a best-effort
  // write, so when that one write failed the old link could still be accepted. The new version
  // always names the one it revised (meta.revised_from), so a newer version on the same deal
  // that names THIS proposal refuses the accept too. A read that fails refuses as well.
  // Dec 13 2026 review, 04 #1: and one the Documents page calls Replaced (a newer proposal sent, or a
  // newer one already answered: documents_list.ts replacedBy) can't be answered either. A client with
  // the old page still open in a tab accepted it, the deal's price, the agreement and the deposit
  // followed the old one, and the newer one could be accepted as well.
  {
    const later = await svc(`presence_proposals?deal_id=eq.${p.deal_id}&site_id=eq.${tok.site_id}&deleted_at=is.null&id=neq.${id}&select=id,deal_id,status,created_at,deleted_at,line_items&limit=50`);
    if (!later.ok) return json({ error: 'read_failed', message: 'We couldn’t check this proposal just now. Try again in a moment.' }, 502, cors);   // 502: a page reads a 503 as "not switched on"
    if (decision === 'accepted' && supersededByNewer(id, rows(later))) return json({ error: 'superseded', message: 'This proposal was replaced by a newer version — ask your studio for the latest.' }, 409, cors);
    const { replacedBy } = await import('./documents_list.ts');
    if (replacedBy('proposal', p, rows(later))) return json({ error: 'replaced', message: 'Your studio sent you a newer proposal, so this one can’t be answered. Use the link in their latest email.' }, 409, cors);
  }
  // Expired proposals can't be ACCEPTED (declining is always allowed). expires_at is
  // present only after migration 0107 — undefined here is simply "no expiry".
  if (decision === 'accepted' && p.expires_at && String(p.expires_at) < nowIso()) return json({ error: 'expired', message: 'This proposal has expired — ask your studio to send an updated one.' }, 409, cors);
  const already = () => json({ data: { status: decision }, already: true }, 200, cors);   // idempotent
  if (p.status === decision) return await untoldAnswer(tok.site_id, p.deal_id, 'proposal_decided', { proposal_id: id, decision }, p.decided_at) && await decidedNow(req, tok.site_id, p, cors) || already();   // sales item 458
  // sales item 182: a proposal the studio withdrew (the deal closed as Not a fit) refuses, and says so
  if (p.status === 'withdrawn') return json({ error: 'withdrawn', message: 'Your studio withdrew this proposal, so it can’t be answered. Ask them if you have questions.' }, 409, cors);
  if (!canDecideProposal(p.status, decision)) return json({ error: 'bad_state', message: 'This proposal can’t be updated.' }, 409, cors);
  // sales item 184: accepting takes the name they type, kept with where it came from
  const yesName = decision === 'accepted' ? clean(b.name, 120) : '';
  if (decision === 'accepted' && !yesName) return json({ error: 'name_needed', message: 'Type your full name to accept.' }, 422, cors);
  // Sales item 88: a decline can say why — one of the page's reasons and a note ("what would
  // make this a yes?"). decided_reason lands with 0176; before it the reason rides the note.
  const reason = decision === 'declined' ? declineReason(b.reason) : '';
  const note = clean(b.note, 500);
  const decidedAt = nowIso();
  // Sales item 178: a proposal that is a page is accepted with what the client chose, checked again
  // against what it offered. The chosen lines go into line_items in the SAME guarded write as the
  // status, so the deal's value, the agreement, the deposit and every invoice read the chosen price,
  // and the page keeps what they chose and when. No choice sent: the one the page started on.
  const page = decision === 'accepted' ? readPage(p.page) : null;
  let chosen: { line_items: unknown[]; subtotal_cents: number; page: unknown; words: string } | null = null;
  if (page && (page.price.lines.length || page.price.packages.length || page.price.addons.length)) {
    const c = checkChoice(page, b.choice ?? defaultChoice(page));
    if (!c.ok) return json({ error: c.error, message: c.message }, 422, cors);
    const li = lineItemsFor(page, c.choice, p.line_items);
    chosen = { line_items: li.line_items, subtotal_cents: subtotalOf(li.items), page: withChosen(page, c.choice, decidedAt), words: choiceWords(page, c.choice) };
  }
  const one = `presence_proposals?id=eq.${id}&site_id=eq.${tok.site_id}`, patchUrl = `${one}&status=eq.sent&select=deal_id,status`;
  const answer = { status: decision, decided_at: decidedAt, decided_note: note, ...(reason ? { decided_reason: reason } : {}), ...(yesName ? { decided_name: yesName } : {}), ...(chosen ? { line_items: chosen.line_items, subtotal_cents: chosen.subtotal_cents, page: chosen.page } : {}) };
  const write = async (body: unknown) => await svc(patchUrl, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) });
  const up = await saveTheirs(async () => {
    const first = await write(answer);
    return !first.ok && first.status === 400 && reason ? await write({ status: decision, decided_at: decidedAt, decided_note: declineWords(reason, note).slice(0, 500) }) : first;
  }, `${one}&status=eq.${decision}&decided_at=eq.${encodeURIComponent(decidedAt)}&select=deal_id,status&limit=1`);
  if (!up) return json({ error: 'write_failed', message: 'We couldn’t save your answer just now. Please try again in a moment.' }, 502, cors);   // sales item 458
  if (!up[0]) return json({ error: 'conflict', message: 'This proposal was answered or changed a moment ago. Refresh to see where it stands.' }, 409, cors);
  return await decidedNow(req, tok.site_id, { ...p, ...answer }, cors) || already();
}
/** Everything their answer to a proposal sets going, once: the history's line carries the answer's own number, so of two presses
 *  the one that writes it does the rest (sales item 458). `p` is the proposal as it was saved. Null when the other one did. */
async function decidedNow(req: Request, siteId: string, p: any, cors: Record<string, string>): Promise<Response | null> {
  const tok = { site_id: siteId }, id = String(p.id), dealId = String(p.deal_id), decision = p.status as 'accepted' | 'declined';
  const yesName = decision === 'accepted' ? String(p.decided_name || '') : '', reason = String(p.decided_reason || ''), note = String(p.decided_note || '');
  const page = decision === 'accepted' ? readPage(p.page) : null, chose = page?.chosen ? choiceWords(page, page.chosen) : '';
  const sys: Principal = { kind: 'public', userId: 'proposal-link', tenantId: null, role: null, email: null, jwt: null, requestId: 'proposal-decide' } as Principal;
  // ── The price flows forward: ACCEPTING a proposal sets the deal value ──
  // expected_value_cents is what the contract placeholders print (a 0 value
  // degrades to "[project fee]"/"[50% deposit]" — lib/doc_placeholders.ts) and
  // what summarizePipeline rolls into "Won this month" — so a proposal-priced
  // deal left at 0 made Eric retype the number into the agreement and then won
  // as $0. Set from the accepted proposal's FINAL total (post discount + tax,
  // the same proposalTotals the invoice default uses). Sales item 234 (Nov 29
  // review): it was filled only while still 0, so a deal typed at $3,000 with a
  // proposal accepted at $3,450 kept $3,000, though the warning before Send says
  // the value follows once they accept. Now the accepted total is the deal's
  // value whatever it was, and the old one is kept on the record. The write is
  // guarded by the value it read, so a change the studio makes in that same
  // moment is never overwritten. Best-effort: the accept itself already stands.
  // The change rides the proposal_decided event's detail (value_backfilled_cents,
  // and value_was_cents when it replaced one) so it's on the deal's record.
  // Sales item 331: a plan that follows the price (each month or year) counts its first
  // year too, so a monthly-only accept sets a value as well, and the event says so
  // (value_first_year: "Value counts the first year of the $150 a month plan").
  let backfilledCents = 0, wasCents = 0, firstYear: { cents: number; every: 'month' | 'year' } | null = null;
  let another = false;   // sales item 371: they had already said yes to other work on this deal
  let valueStands = false;   // sales item 475: it couldn't be read or saved, so the studio is told
  if (decision === 'accepted') {
    try {
      // Sales item 371: the deal's value is what was agreed, every accepted proposal on it (lib/sales_lifecycle.ts
      // agreedValue), this one as they chose it. An extra one adds to it and never takes its place; a revision's old
      // version is left out. When the others can't be read the value is left as it was.
      const otherQ = await askTwice(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${tok.site_id}&status=eq.accepted&deleted_at=is.null&id=neq.${id}&select=id,status,line_items,deleted_at&limit=200`);
      if (!otherQ?.ok) throw new Error('the other proposals could not be read');
      another = agreedProposals(rows(otherQ)).length > 0;
      const av = agreedValue([...rows(otherQ), { status: 'accepted', deleted_at: null, line_items: p.line_items }]);   // bounded like every value write; sales item 178: what they chose
      const total = av.value_cents;
      const now = total > 0 ? mustRows<any>(await askTwice(`presence_deals?id=eq.${dealId}&site_id=eq.${tok.site_id}&select=expected_value_cents&limit=1`), 'the deal’s value')[0] : null;
      const was = Math.max(0, Math.trunc(Number(now?.expected_value_cents)) || 0);
      if (now && was !== total) {
        const set = () => svc(`presence_deals?id=eq.${dealId}&site_id=eq.${tok.site_id}&expected_value_cents=eq.${was}&select=id`,
          { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ expected_value_cents: total }) }).catch(() => null);
        const bf = await set(), heard = bf?.ok ? bf : await set();
        // (no row on the second go: the first one was done and not heard, or the studio changed it that moment. The deal tells)
        const done = heard?.ok && (rows(heard)[0] || (!bf?.ok && Number(mustRows<any>(await askTwice(`presence_deals?id=eq.${dealId}&site_id=eq.${tok.site_id}&select=expected_value_cents&limit=1`), 'the deal’s value')[0]?.expected_value_cents) === total));
        if (done) { backfilledCents = total; wasCents = was; firstYear = av.plan; } else valueStands = !heard?.ok;
      }
    } catch { valueStands = true; }   // the summary and the placeholders keep reading the stored value
  }
  // sales item 293: the history's accept line says what they chose and the total ("Proposal accepted Nov 29" said neither)
  const acceptedCents = decision === 'accepted' ? proposalTotals(p.line_items).total_cents : 0;
  const mine = await tellOnce({ id: await idFrom(`proposal_decided:${id}:${Date.parse(String(p.decided_at))}`), deal_id: dealId, site_id: tok.site_id, kind: 'proposal_decided', ...actorOf(sys), detail: { proposal_id: id, decision, ...(yesName ? { name: yesName } : {}), ...(chose ? { chose } : {}), ...(acceptedCents > 0 ? { total_cents: acceptedCents } : {}), ...(backfilledCents ? { value_backfilled_cents: backfilledCents } : {}), ...(wasCents ? { value_was_cents: wasCents } : {}), ...(firstYear ? { value_first_year: firstYear } : {}), ...(decision === 'declined' && (reason || note) ? { reason, note } : {}) } });
  if (!mine) return null;
  if (yesName) await keepEvidence(tok.site_id, dealId, 'proposal', id, yesName, req);   // sales item 184
  if (decision === 'accepted') {
    // sales item 369: the deal moves to Agreement out only once an agreement is out. Accepting moved it there with
    // none written, and its tips said "Check they've signed". Until one is sent it stays where its tips say "The
    // day they say yes, send the agreement" (sending one moves it, markContractSent)
    const out = rows(await askTwice(`presence_contracts?deal_id=eq.${dealId}&site_id=eq.${tok.site_id}&status=in.(sent,signed)&deleted_at=is.null&select=id&limit=1`) || {})[0];
    if (out) await advanceStage(tok.site_id, dealId, 'contract', ['lead', 'qualified', 'proposal'], sys);
    else await advanceStage(tok.site_id, dealId, 'proposal', ['lead', 'qualified'], sys);
    await raiseDealReady(tok.site_id, dealId, 'accepted', id, acceptedValueCents(p.line_items), another, (await import('../lib/who_signed.ts')).acceptedWords((await mailTo(tok.site_id, dealId)).name, yesName) + (valueStands ? ' We couldn’t change the deal’s value to what they agreed, so check it on the deal.' : ''));   // W1: tell the studio (and clear the proposal's reminder row); sales item 349: a plan says to set up the retainer
  } else {
    // A decline deserves a heads-up too — silence here means the studio keeps
    // waiting on a deal that already said no. Best-effort, idempotent per deal.
    // Sales item 88: it says what would make it a yes, and the studio gets it by email too.
    try {
      const st = rows(await askTwice(`presence_sites?id=eq.${tok.site_id}&select=client_id&limit=1`) || {})[0];
      if (st?.client_id) await clearNotice(st.client_id, 'deal_followup', `remindfail:${id}`);   // no note about it is still to go (sales item 417)
      const dealRow = rows(await askTwice(`presence_deals?id=eq.${dealId}&site_id=eq.${tok.site_id}&select=title,assigned_to&limit=1`) || {})[0];   // assigned_to: sales item 214
      const title = dealRow?.title || 'a deal';
      const why = declineWords(reason, note);
      // (sales item 458: when the line couldn't be written, the email goes all the same)
      const fresh = st?.client_id ? await raiseNoticeDetailed({ siteId: tok.site_id, clientId: st.client_id, kind: 'deal_followup', period: `declined:${dealId}`, headline: `They passed on the proposal — ${title}`, body: why ? `What would make it a yes — ${why}. An updated proposal can answer it.` : 'The client declined. A quick follow-up note often keeps the door open — or send an updated proposal.' }) : 'failed';
      if (fresh !== 'exists') {
        const base = appBase();
        const e = (x: string) => x.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
        await emailOperator(tok.site_id, `They passed on the proposal — ${title}`,
          `<p>The client declined the proposal for <b>${e(String(title))}</b>.</p>${why ? `<p>What would make it a yes: ${e(why)}</p>` : '<p>They didn’t say why.</p>'}<p>Revise sends them an updated one on the same link.</p>`,
          'proposal_declined', { label: 'Open the deal', href: `${base}/pipeline.html?deal=${dealId}` }, { owner: dealRow?.assigned_to, deal: dealId, once: `declined:${id}:${Date.parse(String(p.decided_at))}` }).catch(() => {});   // sales item 214: to the deal's owner
      }
    } catch { /* non-fatal */ }
  }
  return json({ data: { status: decision } }, 200, cors);
}

/** Remove a proposal that was never sent (the mistaken duplicate draft).
 *
 *  Only `status='draft'` goes. The moment a proposal is sent it stops being a
 *  working document and becomes part of the record between the studio and the
 *  client — sent, accepted and declined all stay, and say so (409). The guard
 *  lives HERE, not in the deal page: hiding a button would leave the route open.
 *
 *  The removal is SOFT — `deleted_at`, the same shape handleSalesTemplateDelete
 *  uses. Every read already filters `deleted_at=is.null`, so the row leaves the
 *  deal immediately while staying recoverable in the table. `status=eq.draft`
 *  rides in the PATCH's WHERE as well as the read, so a send landing between the
 *  two loses the race rather than quietly deleting a sent proposal. */
export async function handleSalesProposalDelete(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const r = await svc(`presence_proposals?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,deal_id,status,title&limit=1`);
  const p = rows(r)[0];
  if (!p) return json({ error: 'not_found' }, 404, cors);
  if (p.status !== 'draft') return json({ error: 'already_sent', message: 'This was already sent — it stays on the record.' }, 409, cors);
  const up = await svc(`presence_proposals?id=eq.${id}&site_id=eq.${site.id}&status=eq.draft&deleted_at=is.null&select=id`,
    { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ deleted_at: nowIso() }) });
  // Two different things fail here and the operator must not be told the wrong
  // one (review F1): !up.ok is infrastructure — nothing was removed, try again;
  // an ok PATCH matching NO row is the genuine race (a send/sign landed between
  // our read and our write), and that document really did leave the drafts.
  if (!up.ok) return json({ error: 'conflict', message: 'Couldn’t remove it just now — nothing changed. Try again.' }, 409, cors);
  if (!rows(up)[0]) return json({ error: 'already_sent', message: 'This was already sent — it stays on the record.' }, 409, cors);
  // The row is hidden, so the deal's history is the only place the removal shows.
  await dealEvent(site.id, p.deal_id, 'proposal_deleted', principal, { detail: { proposal_id: id, title: String(p.title || '') } });
  return json({ data: { ok: true, id } }, 200, cors);
}

// ═══ CONTRACTS ═══
/** Sales item 488: a draft saved before its Project line took the client's name for the work, put right on the studio's
 *  press before it goes out (agreement-kit.js askWorkName). Only a draft; what it covers stays as it is. */
async function rewordDraft(siteId: string, dealId: string, d: any, cors: Record<string, string>): Promise<Response> {
  const id = String(d?.id || ''), body = clean(d?.body, 50001);
  if (!UUID_RE.test(id) || !body) return json({ error: 'validation', message: 'A contract needs a body.' }, 422, cors);
  if (body.length > 50000) return json({ error: 'too_long', message: 'This agreement is as long as one can be, so its words weren’t changed and nothing was sent.' }, 422, cors);
  const c = mustRows(await svc(`presence_contracts?id=eq.${id}&deal_id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&select=title,status,terms_snapshot&limit=1`), 'the agreement')[0];
  if (!c) return json({ error: 'not_found', message: 'That agreement isn’t here. It may have been removed.' }, 404, cors);
  const out = json({ error: 'not_draft', message: 'This agreement went out already, so its words stay as they are. Refresh the deal to see it.' }, 409, cors);
  if (c.status !== 'draft') return out;
  const up = await svc(`presence_contracts?id=eq.${id}&site_id=eq.${siteId}&status=eq.draft&deleted_at=is.null&select=id,title,body,content_hash,status`, { method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ title: clean(d.title, 200) || c.title, body, content_hash: await contractHash(body, c.terms_snapshot || {}) }) });
  if (!up.ok) return json({ error: 'write_failed', message: 'That didn’t save just now, so nothing was sent. Try again in a moment.' }, 502, cors);
  return rows(up)[0] ? json({ data: rows(up)[0] }, 200, cors) : out;
}

export async function handleSalesContractCreate(req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  const deal = await loadDeal(site.id, dealId);
  if (!deal) return json({ error: 'not_found' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  if (b.draft) return rewordDraft(site.id, dealId, b.draft, cors);
  // Sales item 373: the accepted proposals this agreement is for, kept with it. The page names the ones ticked, whose
  // words it wrote; a template's words are filled here, for the ones ticked to start with (lib/agreement_covers.ts
  // toAgree: never work already billed); and with only one to agree it is that one
  const asked: string[] = Array.isArray(b.covers) ? [...new Set<string>(b.covers.map((x: unknown) => String(x)))].slice(0, 100) : [];
  const now = await dealToAgree(site.id, dealId);
  if (!now && (asked.length || b.template_id || b.preview)) return json({ error: 'unavailable', message: 'We couldn’t read this deal’s proposals just now, so nothing was saved. Try again in a moment.' }, 503, cors);
  if (asked.some((x) => !now?.open.some((p: any) => String(p.id) === x))) return json({ error: 'proposals_changed', message: 'The proposals they accepted changed since this page opened. Refresh, then write the agreement again.' }, 409, cors);
  const open: any[] = now?.open || [];
  // the ticks changed on the page: what the agreement comes to now, worked out here. Nothing is written
  if (b.preview === true) {
    if (!asked.length) return json({ error: 'validation', message: 'Tick at least one proposal.' }, 422, cors);
    const to_agree = toAgree(now!.all, open, now!.invoices, asked);
    return json({ data: { to_agree, deposit_next: await depositNext(site, unwritten(dealId, to_agree.ids), now!.voided) } }, 200, cors);
  }
  const covers = asked.length ? asked
    : b.template_id ? (open.length ? toAgree(now!.all, open, now!.invoices).ids : [])
    : open.length === 1 && open[0].id === now?.agreed[0]?.id ? [String(open[0].id)] : [];
  if (b.template_id) {   // one-tap: draft from a saved template, placeholders filled from the deal
    const t = await loadTemplate(site.id, String(b.template_id), 'contract');
    if (!t) return json({ error: 'not_found', message: 'That template isn’t here.' }, 404, cors);
    if (b.names_ok !== true) { const no = await anotherNamed(site.id, deal, principal, agreementWords(t), 'agreement template', t.name); if (no) return json(no.body, no.status, cors); }   // sales item 544
    const f = await fillFacts(site.id, deal, covers);
    // the title has its blanks too, and never the template's own name, which is the studio's word for it
    b = { ...b, body: fillPlaceholders(f, String(t.body || '')), title: b.title || applyPlaceholders(String(t.title || ''), f.values).replace(/\s*[—–-]\s*the client\s*$/, '') };
  }
  const body = asKept(clean(b.body, 50000));
  if (!body) return json({ error: 'validation', message: 'A contract needs a body.' }, 422, cors);
  const { covers: _covers, ...given } = (b.terms_snapshot && typeof b.terms_snapshot === 'object') ? b.terms_snapshot : {} as any;
  const terms = asKept(covers.length ? { ...given, covers } : given);   // the fingerprint is of what is stored
  const hash = await contractHash(body, terms);
  let proposalId: string | null = UUID_RE.test(b.proposal_id || '') ? b.proposal_id : null;
  if (proposalId) { const pp = await svc(`presence_proposals?id=eq.${proposalId}&site_id=eq.${site.id}&deal_id=eq.${dealId}&select=id&limit=1`); if (!rows(pp)[0]) proposalId = null; }
  const ins = await svc('presence_contracts', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: site.id, deal_id: dealId, proposal_id: proposalId, title: clean(b.title, 200) || 'Service agreement', body, content_hash: hash, terms_snapshot: terms, status: 'draft' }) });
  if (!ins.ok || !rows(ins)[0]) return json({ error: 'write_failed' }, 502, cors);
  return json({ data: { ...rows(ins)[0], content_hash: hash } }, 201, cors);
}

/** The signed agreement promises a deposit — SOMEBODY has to mint it.
 *
 *  doc_placeholders prints "50% deposit ($X)" into the agreement, and the sign
 *  page's sign→pay handoff (handleSalesContractSign) can only land on pay if an
 *  OPEN deposit invoice already exists on the deal — which used to require Eric
 *  to remember "Request a deposit" before every send, while the drawer tip
 *  promised "once they sign, they can pay right away". So contract SEND mints
 *  it: purpose='deposit' (the same shape "Request a deposit" writes), amount
 *  from the SAME depositSplit the placeholder renderer printed — one source of
 *  truth, so the invoice can never disagree with the signed page.
 *
 *  Every reason NOT to mint is deliberate:
 *    • the agreement text never says "deposit" → the document made no promise,
 *      so no invoice is invented for it
 *    • the deal has no value → the doc printed "[50% deposit]" (an honest
 *      blank, not a number) → nothing to mint; `warning:'no_value'` rides back
 *      so the drawer can say "set the deal value" (its pre-send confirm warns
 *      too — same shape as the unfilledBlanks guard)
 *    • ANY deposit invoice already exists on the deal — open (pre-created, or a
 *      prior send minted it), paid (money already moved), or void (Eric
 *      deliberately withdrew one; re-minting would overrule him). This is the
 *      idempotency: send → resend → resend mints AT MOST ONCE, ever.
 *    • Stripe isn't configured → a linkless invoice can't land anyone on pay
 *    • the split is under Stripe's ~$0.50 floor → NEVER a $0 invoice
 *
 *  Deliberately NOT emailed: the client just received the agreement email, and
 *  the pay link is handed to them ON the sign page the moment they sign
 *  (sales.ts sign→pay). The drawer's Send/Resend chases it if needed, and the
 *  unpaid-reminder sweep picks it up like any open invoice. Best-effort: a mint
 *  failure never blocks the send; a link failure leaves the row for the
 *  drawer's Send button to repair (handleSalesInvoiceSend). */
/** Sales item 106: the payment parts of the proposal an agreement goes with, when it is
 *  paid in parts: the accepted one, else (unless `acceptedOnly`) the newest one sent or
 *  drafted, since the proposal and the agreement often go out together on one link. */
export async function proposalSchedule(siteId: string, dealId: string, acceptedOnly = false, agreement?: { created_at?: unknown; terms_snapshot?: unknown } | null, going = ''): Promise<{ parts: SchedulePart[]; total_cents: number; since?: string; id?: string; ids?: string[] } | null> {
  // sales item 456: a read that failed throws. It was "not paid in parts", and $3,000 paid 40/30/30 asked for a $1,500 deposit
  const all = asSent(mustRows(await svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${siteId}&status=in.(accepted,sent,draft)&deleted_at=is.null&select=id,status,line_items,created_at&order=created_at.desc&limit=100`), 'the deal’s proposals'), going);
  const list = all.filter((x: any) => !splitLineItems(x.line_items).meta.superseded_by);
  // sales item 373: one that covers several has one set of parts, added up. `since` is the newest one's: this
  // agreement's own deposit and parts can only be made after every proposal it covers was written
  const covers = proposalsOfAgreement(all, agreement);
  if (covers.length > 1) {
    const sum = agreementFigures(covers);
    return sum.parts ? { parts: sum.parts, total_cents: sum.total_cents, ...(covers[0].created_at ? { since: String(covers[0].created_at) } : {}), id: sum.ids[0], ids: sum.ids } : null;
  }
  // sales item 371: for one agreement, never the parts of a proposal drafted after it
  const p = covers[0] || list.find((x: any) => x.status === 'accepted') || (acceptedOnly ? null : (list.find((x: any) => x.status === 'sent') || list.find((x: any) => x.status === 'draft')));
  if (!p) return null;
  const sch = normalizeSchedule(splitLineItems(p.line_items).meta.schedule ?? null);
  if (!sch.ok || !sch.parts) return null;
  return { parts: sch.parts, total_cents: proposalTotals(p.line_items).total_cents, ...(p.created_at ? { since: String(p.created_at) } : {}), ...(p.id ? { id: String(p.id) } : {}) };
}
/** What sending this agreement does about its deposit, worked out without changing anything, so
 *  the page can say it in the Send question (sales item 228) and the send can do exactly that.
 *  mint: a deposit request of amount_cents is made with it ('fresh' when an earlier one was
 *  voided and this is the corrected agreement, or it covers work accepted since); open: the one already
 *  open goes with it as it is (`new_cents` is what this agreement's price would make; `fresh_after_void`:
 *  voiding the open one first would make that one, so the page may promise it; `none`: this agreement asks for none). */
export type DepositPlan = { mint: boolean; amount_cents?: number; label?: string; fresh?: boolean; open?: { id: string; amount_cents: number } | null; new_cents?: number; fresh_after_void?: true; none?: true; warning?: string; deal?: any; unread?: true };
export async function depositPlanFor(site: SiteRow, contract: any, allowFresh = true, going = ''): Promise<DepositPlan> {
  const dealId = contract?.deal_id;
  if (!dealId || !UUID_RE.test(String(dealId))) return { mint: false };
  // Sales item 106: the proposal this agreement goes with is paid in parts. A first part
  // "when you sign" is the deposit; a schedule without one has no deposit (signing makes
  // every part), whatever the agreement's words say
  const plan = await proposalSchedule(site.id, dealId, false, contract, going).catch(() => 'unread' as const);
  if (plan === 'unread') return { mint: false, unread: true };   // sales item 456
  const first = plan ? signingPart(plan.parts, plan.total_cents) : null;
  // a read that failed is not "no deposit yet": it would have made a second one
  const priorR = await svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${site.id}&purpose=eq.deposit&deleted_at=is.null&select=id,status,amount_cents,processing_since,created_at&order=created_at.desc&limit=20`).catch(() => null);
  if (!priorR?.ok) return { mint: false, unread: true };
  const prior = rows(priorR), live = prior.find((i: any) => i.status !== 'void');
  const open = live?.status === 'open' && !live.processing_since ? { id: String(live.id), amount_cents: Number(live.amount_cents) || 0 } : null;
  // the parts, or the document's words, ask for nothing at signing; one already open is still asked for then (sales item 397)
  if (plan ? !first : !/deposit/i.test(String(contract.body || ''))) return { mint: false, ...(open ? { open, none: true as const } : {}) };
  const deal = await loadDeal(site.id, dealId).catch(() => 'unread' as const);
  if (deal === 'unread') return { mint: false, unread: true };
  if (!deal) return { mint: false };
  // sales item 144: the deposit is half of what the agreement printed, the proposal's total when there is one
  const price = first ? null : await dealPriceCents(site.id, deal, contract, going).catch(() => null);
  if (!first && (!price || price.failed)) return { mint: false, unread: true };   // PR 712 review M1: no deposit from a guessed price
  const deposit_cents = first ? first.amount_cents : depositSplit(price?.cents ?? deal.expected_value_cents).deposit_cents;
  // sales items 329, 370: a plan by the month or year with no one-time fee has no deposit, and the deal's value isn't
  // missing: "set the deal value" was said on the send of an agreement for a plan
  const planOnly = !!(price && price.from === 'proposal' && price.plan && !(price.cents > 0));
  const label = first ? first.label : 'Deposit';
  // AT MOST ONCE, until the agreement is corrected. An open (or settling) or paid deposit means
  // the deal's deposit story is being told: never a second one. A void one used to block for good
  // as well, so the corrected agreement sent after "Take it back" (deposit voided) asked for
  // nothing: the client signed, found nothing to pay, and the deal moved to Won (sales item 228).
  // Now a void one blocks only while no earlier agreement on the deal was taken back. Once one was,
  // this send is the corrected agreement, and it gets a fresh deposit from the new price. So does
  // an agreement that covers work accepted after the last deposit was made (sales item 373): that
  // deposit never asked for it. One voided with neither stays the studio's own call.
  const freshOnce = async (): Promise<boolean | null> => {   // null: it couldn't be read
    const back = await svc(`presence_contracts?deal_id=eq.${dealId}&site_id=eq.${site.id}&status=eq.voided&deleted_at=is.null${contract.id ? `&id=neq.${contract.id}` : ''}&select=id&limit=1`).catch(() => null);
    if (!back || !back.ok) return null;
    if (rows(back)[0]) return true;
    const said = await svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${site.id}&status=in.(accepted,sent)&deleted_at=is.null&select=id,status,line_items,created_at,decided_at&order=created_at.desc&limit=100`).catch(() => null);
    return said?.ok ? coversWorkAfter(rows(said), contract, prior[0].created_at) : null;
  };
  if (live) {
    return { mint: false, open, new_cents: deposit_cents, ...(open && allowFresh && open.amount_cents !== deposit_cents && await freshOnce() ? { fresh_after_void: true as const } : {}) };
  }
  let fresh = false;
  if (prior.length) {
    // only this agreement's FIRST send: a re-send (Copy link re-sends) never overrules a void
    const again = allowFresh && await freshOnce();
    if (again === null) return { mint: false, unread: true };   // sales item 456: a corrected agreement went out asking for nothing
    if (!again) return { mint: false };
    fresh = true;
  }
  if (deposit_cents < 50) return planOnly ? { mint: false } : { mint: false, warning: 'no_value' };         // the doc printed "[50% deposit]" — the deal needs a value
  if (!stripeConfigured()) return { mint: false };
  return { mint: true, amount_cents: deposit_cents, label, ...(fresh ? { fresh: true } : {}), deal };
}
/** There is a deposit to pay, or nothing to pay one for any more: the line that said it wasn't ready comes down (sales item 456). */
const depositThere = async (site: SiteRow, dealId: unknown): Promise<void> => { if (site.client_id && dealId) await clearNoticePrefix(site.client_id, 'invoice_void_paid', `nodeposit:${dealId}:`).catch(() => {}); };
const money = (cents: number): string => '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
async function ensureDepositForContractSend(site: SiteRow, principal: Principal, contract: any, firstSend = false, known?: DepositPlan): Promise<{ minted: boolean; amount_cents?: number; invoice_id?: string; warning?: string; fresh?: boolean }> {
  const dealId = String(contract?.deal_id || '');
  // sales item 456: `known` was worked out before the agreement went. Asked for here, one that can't be read is said
  const planned = known || await depositPlanFor(site, contract, firstSend).catch(() => ({ mint: false, unread: true } as DepositPlan));
  if (planned.unread) return { minted: false, warning: 'unread' };
  if (!planned.mint || !planned.deal) return { minted: false, ...(planned.warning ? { warning: planned.warning } : {}) };
  // the agreement is out and asks for a deposit that isn't there to pay: nobody else would tell the studio
  const untold = async (body: string) => {
    const to = await studioAndDeal(site.id, dealId);
    if (to) await raiseNoticeAgain({ siteId: site.id, clientId: to.clientId, kind: 'invoice_void_paid', period: `nodeposit:${dealId}:${contract?.id}`, headline: `The deposit isn’t ready to pay: ${to.title}`.slice(0, 140), body }).catch(() => false);
    return { minted: false, warning: 'not_made' };
  };
  try {
    const deal = planned.deal, deposit_cents = Number(planned.amount_cents) || 0;
    const first = planned.label && planned.label !== 'Deposit' ? { label: planned.label } : null;
    const description = withWork(first ? first.label : 'Deposit', await clientWorkName(site.id, deal.id));   // sales item 273
    // sales item 342 (04 #14c): "at most once" was a read, then a write, so Send and a quick Copy link at the same
    // moment could make two deposits. The deposit carries its agreement's once-only key (0601): a second one clashes
    const { made, clash } = await insertOnce([{ site_id: site.id, deal_id: dealId, customer_client_id: deal.converted_client_id || null, customer_site_id: deal.converted_site_id || null, title: first ? first.label : 'Deposit', description, amount_cents: deposit_cents, currency: 'usd', purpose: 'deposit', status: 'open', due_date: null, created_by: principal.email || principal.userId || 'system', mint_key: `agreement-deposit:${String(contract?.id || '')}` }]);
    if (clash) return { minted: false };   // the other press made it
    if (!made) return await untold(`The agreement went out, but the ${money(deposit_cents)} it asks for at signing couldn’t be saved, so they’d find nothing to pay. Press Copy link on the agreement to try again, or press Request a deposit on the deal.`);
    const inv = made[0];
    let linked = false;
    try {
      const link = await createServicePaymentLink({ amountCents: deposit_cents, currency: 'usd', description, invoiceId: inv.id });
      linked = await keepPayLink(inv, link);   // sales item 389
      await stampFirstSent(inv.id, site.id, nowIso());   // it goes out with the agreement
    } catch { /* the row stands; the drawer's Send repairs the link under the same idempotency key */ }
    // sales item 350 (review L15 #13d): "Invoice sent" in the history only when its pay link was made. It was written
    // either way, so the Billing tab said Not sent while the history said Sent; the drawer's Send writes it later
    if (linked) await dealEvent(site.id, dealId, 'invoice_sent', principal, { detail: { invoice_id: inv.id, amount_cents: deposit_cents, purpose: 'deposit', auto: 'contract_send', ...(planned.fresh ? { fresh: true } : {}) } });
    else await untold(`The agreement went out, but the pay link for its ${money(deposit_cents)} deposit couldn’t be made, so they’d find nothing to pay when they sign. Press Send on the deposit, on the deal.`);
    if (linked) await depositThere(site, dealId);
    return { minted: true, amount_cents: deposit_cents, invoice_id: inv.id, ...(planned.fresh ? { fresh: true } : {}) };
  } catch { return { minted: false }; }
}

/** Sales item 178: when the deal's proposal lets the client choose (packages or add-ons), the agreement
 *  waits for their choice. Sending the agreement is what makes the deposit and prints the price, both
 *  from the accepted proposal, so it goes after they accept, as it always has: accept, then the
 *  agreement, then the deposit. An agreement drafted before they chose may print the old price, so it
 *  is made again. Null when nothing waits (no page, no choices, or before 0316). */
export async function agreementWaits(siteId: string, dealId: string, contract: { created_at?: unknown } | null, going = ''): Promise<{ error: string; message: string } | null> {
  const pr = await svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&status=in.(sent,accepted${going ? ',draft' : ''})&select=id,status,line_items,decided_at,page&order=created_at.desc&limit=20`).catch(() => null);
  if (pr && !pr.ok && missingColumnSignal(pr.json, pr.text, 'page')) return null;   // before 0316
  // sales item 456: a read that failed was "nothing to wait for", and the agreement went out before they chose
  if (!pr?.ok || !Array.isArray(pr.json)) return AGREEMENT_UNREAD;
  return agreementWaitsFor(asSent(rows(pr), going), contract);
}
/** What sending an agreement answers when something it goes by can't be read: nothing went (sales item 456). */
const AGREEMENT_UNREAD = { error: 'unavailable', message: 'We couldn’t read this deal’s price just now, so nothing was sent. Try again in a moment.' };
/** The rule itself, from the deal's proposals (newest first). Sales item 269: the deal read puts
 *  it on each draft agreement, so the page holds a Send the server would refuse, and says why. */
export function agreementWaitsFor(proposals: any[], contract: { created_at?: unknown } | null): { error: string; message: string } | null {
  const live = (Array.isArray(proposals) ? proposals : []).filter((x: any) => (x?.status === 'sent' || x?.status === 'accepted') && !splitLineItems(x.line_items).meta.superseded_by);
  const cur = live.find((x: any) => x.status === 'accepted') || live.find((x: any) => x.status === 'sent');
  if (!cur || !hasChoices(readPage(cur.page))) return null;
  if (cur.status !== 'accepted') return { error: 'choose_first', message: 'They choose first. The agreement goes out after they accept, priced from what they chose.' };
  if (contract?.created_at && cur.decided_at && Date.parse(String(contract.created_at)) < Date.parse(String(cur.decided_at))) return { error: 'agreement_before_choice', message: 'This agreement was written before they chose. Make it again from your wording so its price is what they chose.' };
  return null;
}

export async function handleSalesContractSend(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const r = await svc(`presence_contracts?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=*&limit=1`);
  const c = rows(r)[0];
  if (!c) return json({ error: 'not_found' }, 404, cors);
  const mkLink = () => flowLink(site.id, c.deal_id);   // the deal's ONE link — it shows the agreement (and the proposal before it)
  if (c.status === 'signed') return json({ error: 'already_signed' }, 409, cors);
  // sales item 358: a taken-back agreement says so (it answered a bare "conflict")
  if (c.status === 'voided') return json({ error: 'voided', message: 'This agreement was taken back, so it can’t be sent. Make a new one from the deal.' }, 409, cors);
  const away = await dealAway(site.id, c.deal_id, 'agreement');   // sales item 540
  if (away) return json(away.body, away.status, cors);
  if (c.status === 'sent') {
    // A RESEND still ensures the deposit exists (the helper's at-most-once guard
    // makes it idempotent — a resend can never mint a second one), so an
    // agreement sent before this existed still lands its signer on pay.
    const dep = await ensureDepositForContractSend(site, principal, c);
    return json({ data: c, url: await mkLink(), content_hash: c.content_hash, already_sent: true, deposit: dep }, 200, cors);
  }
  // sales item 178: a proposal the client chooses from goes first; the agreement follows their choice
  const waits = await agreementWaits(site.id, c.deal_id, c);
  if (waits) return json(waits, waits === AGREEMENT_UNREAD ? 503 : 409, cors);
  // PR 712 review M1, sales item 456: what it asks for at signing is worked out before it goes. Its deposit, the deal or
  // the price couldn't be read: nothing is sent with a guessed fee, or with no deposit and nobody told
  const plan = await depositPlanFor(site, c, true).catch(() => ({ mint: false, unread: true } as DepositPlan));
  if (plan.unread) return json(AGREEMENT_UNREAD, 503, cors);
  const no = await namesAsked(req, site, principal, c.deal_id, agreementWords(c), 'agreement');   // sales item 544
  if (no) return json(no.body, no.status, cors);
  // draft → sent + the deposit mint, the one transition markContractSent owns
  const { row, deposit, unsaved } = await markContractSent(site, principal, c, plan);
  if (!row) return unsaved ? json(NOT_MARKED, 502, cors) : json({ error: 'conflict', message: 'This agreement changed while it was being sent. Refresh the deal and try again.' }, 409, cors);
  const link = await mkLink();
  const emailed = await emailSalesDoc(site.id, c.deal_id, 'contract', link, c.id);   // auto-send to the contact
  return json({ data: row, url: link, content_hash: c.content_hash, emailed, deposit }, 200, cors);
}

/** Sales item 229 (Nov 29 2026 review): closing a deal as Not a fit asked only about the deposit,
 *  while any other sent invoice kept its live link, reminders and late fee, and a retainer waiting
 *  for approval could still be started by the client. This is everything still live with them:
 *  each sent, unpaid invoice (the same sent rule as everywhere, lib/money_state.ts; not one whose
 *  payment is settling) and a retainer waiting for approval. The page names them all in one
 *  question, and a yes voids and cancels them through the usual routes (the money code's own). */
export async function liveMoneyOf(siteId: string, dealId: string, retainer: unknown): Promise<{ invoices: Array<{ id: string; number: string; title: string; amount_cents: number; purpose: string }>; retainer: { amount_cents: number; interval: string } | null }> {
  let q = await svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${siteId}&status=eq.open&deleted_at=is.null&payment_for=is.null&select=id,number,title,amount_cents,purpose,stripe_url,first_sent_at,link_gen,processing_since&order=created_at.asc&limit=50`).catch(() => null);
  if (!q || !q.ok) q = await svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${siteId}&status=eq.open&deleted_at=is.null&select=id,number,title,amount_cents,purpose,stripe_url,processing_since&order=created_at.asc&limit=50`).catch(() => null);
  if (!q?.ok) throw new ReadFailed('what they still owe', q?.status || 0, OWED_UNREAD);
  const invoices = rows(q).filter((i: any) => !invoiceNotSent(i) && !i.processing_since)
    .map((i: any) => ({ id: String(i.id), number: invoiceNo(i.number) || '', title: String(i.title || 'Invoice'), amount_cents: Number(i.amount_cents) || 0, purpose: String(i.purpose || '') }));
  const r = retainer && typeof retainer === 'object' ? retainer as { status?: unknown; amount_cents?: unknown; interval?: unknown } : null;
  return { invoices, retainer: r && r.status === 'pending' ? { amount_cents: Number(r.amount_cents) || 0, interval: r.interval === 'year' ? 'year' : 'month' } : null };
}
const OWED_UNREAD = 'We couldn’t check what they still owe just now, so nothing changed. Please try again in a moment.';
/** An unpaid deposit request still open on the deal (not one whose payment is settling), for the
 *  page to ask "void it too?" after taking back an agreement or closing the deal (items 181, 182). Asked before either is
 *  done: when it can't be read it throws ReadFailed, and nothing has changed (sales item 475). */
async function openDepositOf(siteId: string, dealId: string): Promise<{ id: string; amount_cents: number } | null> {
  const r = await askTwice(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${siteId}&purpose=eq.deposit&status=eq.open&deleted_at=is.null&select=id,amount_cents,processing_since&order=created_at.desc&limit=1`);
  if (!r?.ok) throw new ReadFailed('their deposit', r?.status || 0, OWED_UNREAD);
  const d = rows(r)[0];
  return d && !d.processing_since ? { id: String(d.id), amount_cents: Number(d.amount_cents) || 0 } : null;
}

// ═══ TAKE IT BACK (sales item 181) ═══
// A sent agreement nobody has signed can be taken back: it reads Withdrawn on the deal (status
// 'voided', allowed since 0074), the client's link says the studio is updating it and refuses a
// signature, and the deal's history says so. The guard rides the write (status=eq.sent), so a
// signature that lands first wins. The unpaid deposit is the studio's call: the answer names it,
// the page asks, and only a yes voids it, through the existing void route.
export async function handleSalesContractWithdraw(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const c = rows(await svc(`presence_contracts?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,deal_id,status,title&limit=1`))[0];
  if (!c) return json({ error: 'not_found', message: 'That agreement isn’t here.' }, 404, cors);
  if (c.status === 'signed') return json({ error: 'already_signed', message: 'This agreement is signed, so it stays on the record.' }, 409, cors);
  if (c.status === 'voided') return json({ data: c, already: true, open_deposit: await openDepositOf(site.id, c.deal_id) }, 200, cors);
  if (c.status !== 'sent') return json({ error: 'not_sent', message: 'This agreement was never sent. Delete the draft instead.' }, 409, cors);
  const open_deposit = await openDepositOf(site.id, c.deal_id);
  const up = await svc(`presence_contracts?id=eq.${id}&site_id=eq.${site.id}&status=eq.sent&deleted_at=is.null&select=id,deal_id,status,title,withdrawn_at`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'voided', withdrawn_at: nowIso(), withdrawn_why: 'studio' }) });
  if (!up.ok) return json({ error: 'conflict', message: 'Couldn’t take it back just now. Nothing changed. Try again.' }, 409, cors);
  if (!rows(up)[0]) return json({ error: 'already_signed', message: 'They signed it just now, so it stays on the record.' }, 409, cors);
  await docChangeLine(site.id, c.deal_id, principal, { change: 'withdrawn', what: 'agreement', title: String(c.title || '') });
  if (site.client_id) await clearNotice(site.client_id, 'deal_followup', `remind:${id}`);   // its reminder row, if one is up
  if (site.client_id) await clearNotice(site.client_id, 'deal_followup', `remindfail:${id}`);   // nor is a note about it still to go (sales item 417)
  await agreementTakenBack(site, c.deal_id);   // sales item 399: what they accepted waits for one again
  await depositThere(site, c.deal_id);
  return json({ data: rows(up)[0], open_deposit }, 200, cors);
}

// ═══ WITHDRAW A PROPOSAL (sales item 321) ═══
// A sent proposal nobody has answered can be withdrawn, as a sent agreement can be taken back (181):
// it reads Withdrawn on the deal, its link says it is closed and whom to ask (sign.html, as 294),
// Accept refuses it, and the deal's history says so. The guard rides the write (status=eq.sent),
// so an answer that lands first wins. Revise still makes a fresh version from it.
export async function handleSalesProposalWithdraw(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const p = rows(await svc(`presence_proposals?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,deal_id,status,title,line_items&limit=1`))[0];
  if (!p) return json({ error: 'not_found', message: 'That proposal isn’t here.' }, 404, cors);
  if (p.status === 'withdrawn') return json({ data: { id: p.id, deal_id: p.deal_id, status: p.status, title: p.title }, already: true }, 200, cors);
  if (p.status === 'accepted') return json({ error: 'already_accepted', message: 'They accepted this proposal, so it stays on the record.' }, 409, cors);
  if (p.status === 'declined') return json({ error: 'already_declined', message: 'They declined this proposal, so there’s nothing to withdraw.' }, 409, cors);
  if (p.status !== 'sent') return json({ error: 'not_sent', message: 'This proposal was never sent. Delete the draft instead.' }, 409, cors);
  if (splitLineItems(p.line_items).meta.superseded_by) return json({ error: 'superseded', message: 'A newer version replaced this proposal, so its link already opens that one.' }, 409, cors);
  const up = await svc(`presence_proposals?id=eq.${id}&site_id=eq.${site.id}&status=eq.sent&deleted_at=is.null&select=id,deal_id,status,title,withdrawn_at`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'withdrawn', withdrawn_at: nowIso(), withdrawn_why: 'studio' }) });
  if (!up.ok) return json({ error: 'conflict', message: 'Couldn’t withdraw it just now. Nothing changed. Try again.' }, 409, cors);
  if (!rows(up)[0]) return json({ error: 'already_answered', message: 'They answered it just now, so it stays as they left it.' }, 409, cors);
  await docChangeLine(site.id, p.deal_id, principal, { change: 'withdrawn', what: 'proposal', title: String(p.title || '') });
  if (site.client_id) await clearNotice(site.client_id, 'deal_followup', `remind:${id}`);   // its reminder row, if one is up
  if (site.client_id) await clearNotice(site.client_id, 'deal_followup', `remindfail:${id}`);   // nor is a note about it still to go (sales item 417)
  return json({ data: rows(up)[0] }, 200, cors);
}

/** Remove an agreement that was never sent for signature.
 *
 *  Same rule as the proposal, and it matters more: `sent` means somebody is
 *  holding a signing link, `signed` is an executed agreement and `voided` is the
 *  record of one being withdrawn. None of those may be removed by any path — a
 *  signature is permanent. Only a `draft` goes, and softly (`deleted_at`), with
 *  `status=eq.draft` in the PATCH's WHERE so a send that lands mid-flight wins.
 *  `content_hash` and the signing evidence are never touched. */
export async function handleSalesContractDelete(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const r = await svc(`presence_contracts?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,deal_id,status,title&limit=1`);
  const c = rows(r)[0];
  if (!c) return json({ error: 'not_found' }, 404, cors);
  if (c.status === 'signed') return json({ error: 'already_signed', message: 'This agreement is signed — it stays on the record.' }, 409, cors);
  if (c.status !== 'draft') return json({ error: 'already_sent', message: 'This was already sent — it stays on the record.' }, 409, cors);
  const up = await svc(`presence_contracts?id=eq.${id}&site_id=eq.${site.id}&status=eq.draft&deleted_at=is.null&select=id`,
    { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ deleted_at: nowIso() }) });
  if (!up.ok) return json({ error: 'conflict', message: 'Couldn’t remove it just now — nothing changed. Try again.' }, 409, cors);   // review F1: infra failure ≠ race
  if (!rows(up)[0]) return json({ error: 'already_sent', message: 'This was already sent — it stays on the record.' }, 409, cors);
  await dealEvent(site.id, c.deal_id, 'contract_deleted', principal, { detail: { contract_id: id, title: String(c.title || '') } });
  return json({ data: { ok: true, id } }, 200, cors);
}

/** Public (token) contract signing — version-integrity enforced. */
export async function handleSalesContractSign(req: Request, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  if (!(await rateAllow(`sales_sign:${clientIp(req)}`, 20, 60))) return tooMany(cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const secret = linkSecret();
  if (!secret) return json({ error: 'unavailable' }, 503, cors);
  const tok = await verifySalesToken(String(b.token || ''), secret, Math.floor(Date.now() / 1000));
  // a contract link must name THIS agreement; a flow link must name its deal (checked below)
  if (!tok || !(tok.t === 'contract' ? tok.id === id : tok.t === 'flow')) return json({ error: 'invalid_link', message: 'This link isn’t valid or has expired.' }, 403, cors);
  const r = await svc(`presence_contracts?id=eq.${id}&site_id=eq.${tok.site_id}&select=*&limit=1`);
  const c = rows(r)[0];
  if (!c) return json({ error: 'not_found' }, 404, cors);
  if (!tokenCovers(tok, 'contract', id, c.deal_id)) return json({ error: 'invalid_link', message: 'This link isn’t valid or has expired.' }, 403, cors);
  const already = async () => json({ data: { status: 'signed', signed_at: c.signed_at, ...signedFacts(c, await studioZone(tok.site_id).catch(() => '')) }, already: true }, 200, cors); // idempotent
  if (c.status === 'signed') return await untoldSignature(tok.site_id, c) ? await signedNow(req, tok.site_id, id, c, { name: String(c.signer_name || ''), email: String(c.signer_email || ''), at: String(c.signed_at), counter: c.countersigned_name ? { name: String(c.countersigned_name), title: String(c.countersigned_title || ''), business: '' } : null }, cors) || await already() : await already();
  // sales item 221: a deleted deal's agreement can't be signed
  const gone = await dealGoneState(tok.site_id, c.deal_id);
  if (gone === 'unknown') return json({ error: 'unavailable', message: 'We couldn’t check this agreement just now. Try again in a moment.' }, 503, cors);
  if (gone) return json({ error: 'withdrawn', message: 'Your studio withdrew this agreement, so it can’t be signed. Ask them if you have questions.' }, 409, cors);
  // FORCED ORDER on the one-link page: choose, THEN sign. The page locks the
  // agreement until the proposal is accepted; this is the same rule server-side,
  // so a hand-built request can't skip the step. A per-document contract link
  // (sent on its own, no proposal in play) is not subject to it.
  if (tok.t === 'flow') {
    const { proposal, proposal_pending } = await flowDocuments(tok.site_id, tok.id, tok.p);   // sales item 320: the same proposal the page shows
    const gate = flowSignGate({ proposal, pending: proposal_pending });   // pure — tested on the revise window
    if (gate) return json(gate, 409, cors);
  }
  // sales item 181: an agreement the studio took back can't be signed, and the page says why
  if (c.status === 'voided') return json({ error: 'withdrawn', message: 'Your studio took this agreement back to update it, so it can’t be signed. They’ll send you the new one.' }, 409, cors);
  // Dec 13 2026 review, 04 #1: nor one the Documents page calls Replaced: a newer agreement was sent,
  // or another on the deal is already signed (documents_list.ts replacedBy). An old tab signed the
  // older one, and a deal could end with two signed agreements at two prices.
  {
    const others = await svc(`presence_contracts?deal_id=eq.${c.deal_id}&site_id=eq.${tok.site_id}&deleted_at=is.null&id=neq.${id}&select=id,deal_id,status,created_at,deleted_at&limit=50`);
    if (!others.ok) return json({ error: 'read_failed', message: 'We couldn’t check this agreement just now. Try again in a moment.' }, 502, cors);
    const { replacedBy } = await import('./documents_list.ts');
    const why = replacedBy('contract', c, rows(others));
    if (why) return json({ error: 'replaced', message: why === 'signed' ? 'An agreement for this work is already signed, so this older one can’t be. Ask your studio if you have questions.' : 'Your studio sent you a newer agreement, so this one can’t be signed. Use the link in their latest email.' }, 409, cors);
  }
  const presented = clean(b.presented_hash, 64);
  const chk = canSignContract(c.status, c.content_hash, presented);
  if (!chk.ok) return json({ error: chk.reason, message: chk.reason === 'version_mismatch' ? 'This agreement was updated — please reload the latest version before signing.' : 'This agreement can’t be signed right now.' }, 409, cors);
  const signerName = clean(b.signer_name, 120);
  const signerEmail = clean(b.signer_email, 160).toLowerCase();
  if (!signerName) return json({ error: 'validation', message: 'Please type your name to sign.' }, 422, cors);
  // sales item 88 (file 07 finding 9): the signed copy goes to the signer, so their email is required
  if (!validSignerEmail(signerEmail)) return json({ error: 'email_needed', message: 'Type your email too, so your signed copy can reach you.' }, 422, cors);
  const signedAt = nowIso();   // ONE timestamp — the evidence, the stored row, and the emailed certificate all agree
  const evidence = { hash: c.content_hash, at: signedAt, token_exp: tok.exp, ip_hash: await hmacHex(secret, (await import('../lib/host_ip.ts')).hostIp(req) || 'unknown') }; // R3: hashed signer IP for legal signing evidence; sales item 240: as the host reports it
  // Sales item 88: signed by both sides. The studio's signature (Settings → who signs for the
  // studio) is added in the SAME write as the client's, with the same moment — one person, no
  // extra step. Before 0176 the columns aren't there and the client's signature still stands.
  const { studioSigner } = await import('./proposal_answers.ts');
  const counter = await studioSigner(tok.site_id).catch(() => null);
  const signUrl = `presence_contracts?id=eq.${id}&site_id=eq.${tok.site_id}&status=eq.sent&content_hash=eq.${c.content_hash}&select=deal_id`;
  const signed = { status: 'signed', signer_name: signerName, signer_email: signerEmail, signed_at: signedAt, signed_evidence: evidence };
  const save = (body: unknown) => svc(signUrl, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) }).catch(() => null);
  let up = await save(counter && counter.name ? { ...signed, countersigned_name: counter.name, countersigned_title: counter.title, countersigned_at: signedAt } : signed);
  if (up && !up.ok && up.status === 400 && counter && counter.name) up = await save(signed);
  if (!up?.ok) {
    // sales item 456: no answer. Saved and only not heard, it carries this very moment, and everything after a signature follows
    const v = await svc(`presence_contracts?id=eq.${id}&site_id=eq.${tok.site_id}&status=eq.signed&signed_at=eq.${encodeURIComponent(signedAt)}&select=deal_id&limit=1`).catch(() => null);
    if (!v?.ok || !rows(v)[0]) return json({ error: 'write_failed', message: 'We couldn’t save your signature just now. Please press Sign again in a moment.' }, 502, cors);
    up = v;
  }
  if (!rows(up)[0]) return json({ error: 'conflict', message: 'This agreement changed — reload and sign again.' }, 409, cors); // hash guard in WHERE = version integrity
  return await signedNow(req, tok.site_id, id, c, { name: signerName, email: signerEmail, at: signedAt, counter }, cors) || await already();
}
/** Sales item 456: a signature that was saved while the press stopped right there: nothing after it happened. The next press of the
 *  same link finds it signed with no line in the deal's history, and does the rest. Asked only of the last week's. */
async function untoldSignature(siteId: string, c: any): Promise<boolean> {
  if (!(Date.now() - Date.parse(String(c.signed_at || '')) < 7 * 86400_000)) return false;
  const said = await svc(`presence_deal_events?deal_id=eq.${c.deal_id}&site_id=eq.${siteId}&kind=eq.contract_signed&detail->>contract_id=eq.${c.id}&select=id&limit=1`).catch(() => null);
  return !!said?.ok && Array.isArray(said.json) && !said.json.length;
}
/** Everything a signature sets going, once: the history's line carries the agreement's own id, so of two presses the one that
 *  writes it does the rest. Null when the other one did. */
async function signedNow(req: Request, siteId: string, id: string, c: any, by: { name: string; email: string; at: string; counter: { name: string; title: string; business: string } | null }, cors: Record<string, string>): Promise<Response | null> {
  const tok = { site_id: siteId }, dealId = c.deal_id, signerName = by.name, signerEmail = by.email, signedAt = by.at, counter = by.counter;
  const sys: Principal = { kind: 'public', userId: 'contract-link', tenantId: null, role: null, email: null, jwt: null, requestId: 'contract-sign' } as Principal;
  const { actor, actor_kind } = actorOf(sys);
  const line = await svc('presence_deal_events', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ id, deal_id: dealId, site_id: siteId, kind: 'contract_signed', actor, actor_kind, detail: { contract_id: id, signer: signerName, ...(counter && counter.name ? { countersigned_by: counter.name } : {}) } }) }).catch(() => null);
  if (line && !line.ok && isUniqueViolation(line)) return null;
  // sales item 371: another agreement on the deal was signed before this one
  const signedBefore = rows(await svc(`presence_contracts?deal_id=eq.${dealId}&site_id=eq.${siteId}&status=eq.signed&deleted_at=is.null&id=neq.${id}&select=id&limit=1`).catch(() => ({ json: [] }))).length > 0;
  await keepEvidence(tok.site_id, dealId, 'contract', id, signerName, req);   // sales item 184: where it was signed from, for the certificate
  await advanceStage(tok.site_id, dealId, 'contract', ['lead', 'qualified', 'proposal'], sys);
  await clearStaleNextStep(tok.site_id, dealId, 'signed');   // Phase 3: "Sign contract" is done now
  // SIGNATURE MOVES THE DEAL (studio audit 2026-10, change 7). The leaders move
  // the stage on signature; we used to raise "ready to convert" and leave the
  // deal at Agreement out. Pure rule (stageAfterSignature): no deposit still
  // waiting on the client → Won now; a deposit still open → stay at Agreement
  // out and let its payment echo (routes/commerce.ts) finish the move. The
  // "ready to convert" notice below is raised either way — convert is still the
  // operator's step. Best-effort: a failed read simply leaves the stage.
  let deposit: DepositAtSigning = 'unread';   // sales item 541: while one is asked for and not paid, nothing says to start building yet
  try {
    const curStage = String(rows(await askTwice(`presence_deals?id=eq.${dealId}&site_id=eq.${tok.site_id}&select=stage&limit=1`) || {})[0]?.stage || 'contract');
    let depR: any = await askTwice(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${tok.site_id}&purpose=eq.deposit&deleted_at=is.null&select=status,purpose,processing_since,deleted_at&limit=20`);
    if (!depR?.ok) depR = await svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${tok.site_id}&purpose=eq.deposit&deleted_at=is.null&select=status,purpose,deleted_at&limit=20`);   // pre-0132
    deposit = !depR.ok ? 'unread' : rows(depR).some((d: any) => d.status === 'open') ? 'open' : '';
    if (depR.ok && stageAfterSignature({ currentStage: curStage, deposits: rows(depR) }) === 'won') {   // unread is not "nothing left to pay"
      await advanceStage(tok.site_id, dealId, 'won', ['lead', 'qualified', 'proposal', 'contract'], sys);
      await clearStaleNextStep(tok.site_id, dealId, 'won');
    }
  } catch { /* the signature stands; the stage move is best-effort */ }
  // sales item 595: whoever holds the link can sign, so who signed is set against who it was sent to
  const W = await import('../lib/who_signed.ts').catch(() => null), sentTo = W && await W.signedFor(tok.site_id, dealId, c.id, c.sent_at, signerEmail).catch(() => null);
  await raiseDealReady(tok.site_id, dealId, 'signed', id, undefined, signedBefore, '', deposit, W?.signedWords(sentTo, signerName, signerEmail));   // W1: "ready to convert {name}" → operator Today/Attention/bell (and clear the agreement's reminder row)

  // ── TELL THE OPERATOR. A client signed a contract and the studio got NO email:
  // the notice above lands on Today/Attention/bell, which only helps someone who
  // is already looking at the app. A signature is the single most important
  // thing that happens in this product, so it gets mail too — the same shape
  // commerce/lifecycle.ts uses everywhere. Sales item 458: it goes also when that line
  // couldn't be written, one time only: a replayed sign POST stops at the history's line,
  // and the email is kept under the agreement's own number and tried again for a day.
  // Recipient is studioRecipient's fallback chain (identity email → the owner's
  // own clients row → OPS_ALERT_EMAIL), never the bare presence_identity.email
  // that is blank on this very site.

  // Sales item 106: paid in parts — signing makes the later parts as invoices, each with its due
  // date (a "days after you sign" part counts from today). They wait on the Billing tab for the
  // studio's Send, like any open invoice. At most once: a deal that already has them is left.
  // sales item 396: today at the studio, the day the signed paper prints (from 4 PM in Burbank it was tomorrow)
  await mintLaterParts(tok.site_id, dealId, await studioDay(tok.site_id, signedAt), c);

  // The delivery checklist's step 1 is a FACT the system just established, so it
  // ticks itself rather than waiting for the studio to remember. A no-op when
  // the deal hasn't been converted yet — the usual order is sign THEN convert,
  // and the handoff's own reconcileChecklistFacts reads the signed contract back
  // out and ticks it there, so the step is right either way. Idempotent by
  // construction (the PATCH matches only a not-yet-done row).
  await tickChecklistForDeal(tok.site_id, dealId, 'agreement_signed', 'contract-sign', 'system').catch(() => false);

  // EXECUTED COPY: the email is the durable record ("you'll always be able to ask
  // for a copy" — now they don't have to ask). Full agreement text + signature
  // facts, on the studio's brand, to the signer (falls back to the deal contact).
  const signedWhen = signedFacts({ signed_at: signedAt, countersigned_at: signedAt }, await studioZone(tok.site_id).catch(() => ''));   // the page, both emails and the PDF say the same time
  let copyEmailed = false;
  let copyState: 'sent' | 'queued' | 'refused' = 'refused';   // sales item 350: what became of their copy
  let signedPdf: { filename: string; content: Uint8Array } | null = null;
  try {
    const to = signerEmail || sentTo?.email || '';
    if (to) {
      const brand = await loadEmailBrand(tok.site_id);
      const escHtml = (s: string) => s.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch] as string));
      // A branded, print-ready copy of the signed Document of Record (the same
      // content_hash + evidence, rendered as a certificate) they can save as PDF.
      const doc = await docLink('contract', id, tok.site_id);
      const docLine = doc ? `<p style="margin:12px 0 0"><a href="${doc}" style="color:${brand.accentDark}">View / print your copy →</a></p>` : '';
      // sales item 82: the signed agreement goes with it as a PDF, a copy that outlives any link
      try {
        const row = await docRow('contract', id, tok.site_id);
        if (row && row.status === 'signed') { const { documentPdf, pdfFileName } = await import('../lib/doc_pdf.ts'); const ctx = await docContextFor(tok.site_id, 'contract', row); const { deal_id: _d, ...data } = row; signedPdf = { filename: pdfFileName('contract', row), content: documentPdf('contract', data, brand, ctx) }; }
      } catch { signedPdf = null; }
      // Signature certificate: name · timestamp (the studio's time, zone named) · document fingerprint —
      // only facts this request already holds; deliberately no IP or device data.
      // sales item 88: the agreement laid out with its headings and numbered sections, signed by both
      const counterLine = counter && counter.name ? `Countersigned for ${escHtml(counter.business || 'the studio')} by: <strong>${escHtml(counter.name)}</strong>${counter.title ? ', ' + escHtml(counter.title) : ''}<br>` : '';
      const copyResult: { state?: 'sent' | 'queued' | 'refused' } = {};
      copyEmailed = await sendEmail(to, `Your signed copy — ${c.title || 'Service agreement'}`,
        emailBand('Signed agreement', 'Your signed copy') +
        `<p>Here's your copy of the agreement, exactly as signed${counter && counter.name ? ' by both of you' : ''}. Keep this email — it's your record.</p>` +
        `<div style="border:1px solid #e5e0d6;border-radius:12px;padding:16px 18px;margin:12px 0;font-size:14px">${agreementHtml(String(c.body || ''), { email: true, accent: brand.accentDark })}</div>` +
        `<p style="font-size:13px;color:#6b6478;margin:14px 0 4px"><strong>Signature certificate</strong></p>` +
        `<div style="border:1px solid #e5e0d6;border-radius:12px;padding:12px 18px;font-size:13px;color:#6b6478;line-height:1.7">` +
        `Signed by: <strong>${escHtml(signerName)}</strong> (${escHtml(signerEmail)})<br>` + counterLine +
        `Signed at: ${escHtml(signedWhen.signed_words || '')}<br>` +
        `Document fingerprint: <span style="font-family:ui-monospace,Menlo,Consolas,monospace;overflow-wrap:anywhere">${String(c.content_hash || '')}</span></div>` +
        docLine + (signedPdf ? `<p style="font-size:13px;color:#6b6478;margin:8px 0 0">The signed agreement is attached as a PDF.</p>` : ''),
        brand, { critical: true, asBusiness: true, siteId: tok.site_id, keep: 'agreement', ...(signedPdf ? { attachments: [signedPdf] } : {}), result: copyResult }).catch(() => false);   // their signed legal record = transactional; their answer lands in the Inbox
      copyState = copyEmailed ? (copyResult.state === 'queued' ? 'queued' : 'sent') : 'refused';
    }
  } catch { /* the signature stands; the copy email is best-effort */ }

  // sales item 595: signed by somebody else, so the person it was emailed to gets the copy too, once
  const told = sentTo?.other ? await W!.tellWhoItWasSentTo(tok.site_id, id, sentTo, { name: signerName, when: signedWhen.signed_words || '', title: String(c.title || 'Service agreement') }, signedPdf).catch(() => 'refused' as const) : 'refused';
  const toldWords = sentTo ? W!.toldWords(sentTo, told) : '';

  // Sales item 350 (review L15 #13b): the studio hears about the signature AFTER the client's signed copy was sent,
  // in words from what really happened to it. It said "Their signed copy is already on its way to them" first,
  // and whether or not the copy went.
  const copyWords = copyState === 'sent' ? 'Their signed copy went to them by email.'
    : copyState === 'queued' ? 'Their signed copy is waiting to go out by email. It’s tried again every 15 minutes for a day.'
    : 'Their signed copy didn’t go out by email, so send it to them from the deal: View / print.';
  try {
    const signedDeal = rows(await askTwice(`presence_deals?id=eq.${dealId}&site_id=eq.${tok.site_id}&select=title,assigned_to,converted_client_id&limit=1`) || {})[0];   // assigned_to: sales item 214
    const dealTitle = String(signedDeal?.title || 'a deal');
    const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
    const base = appBase();
    await emailOperator(tok.site_id,
      `Signed — ${dealTitle}`,
      `<p><b>${esc(signerName)}</b> signed <b>${esc(String(c.title || 'the service agreement'))}</b>.${toldWords ? ' ' + esc(toldWords) : ''}</p>` +
      `<table style="margin:8px 0;border-collapse:collapse">` +
      `<tr><td style="padding:2px 12px 2px 0;color:#666">Deal</td><td><b>${esc(dealTitle)}</b></td></tr>` +
      `<tr><td style="padding:2px 12px 2px 0;color:#666">Signed by</td><td>${esc(signerName)}${signerEmail ? ` · ${esc(signerEmail)}` : ''}</td></tr>` +
      `<tr><td style="padding:2px 12px 2px 0;color:#666">Signed at</td><td>${esc(signedWhen.signed_words || '')}</td></tr>` +
      `</table>` +
      `<p>${copyWords} ${signedDeal?.converted_client_id ? `You’ve already started their project${signedBefore ? ', and this adds to it' : ''}.` : `${thenBuild(deposit, 'the deal')}: their project starts, and you tick whether to make their website and invite them to their portal.`}</p>`,
      'contract_signed', { label: 'Open the deal', href: `${base}/pipeline.html?deal=${dealId}` }, { owner: signedDeal?.assigned_to, deal: dealId, once: `signed:${id}` });   // sales item 214: to the deal's owner
  } catch { /* the signature stands; its echo is best-effort */ }

  // SIGN → PAY, one session: if a deposit is already waiting on this deal, hand
  // its payment link straight back — the moment of "yes" is the moment to pay.
  let pay: { url: string; amount_cents: number } | null = null;
  try {
    // Oct 2026 (item 2): a deposit whose payment is already settling is not
    // waiting — its link is spent (tolerant: pre-0132 the filter 400s → fall back)
    let depR = await svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${tok.site_id}&purpose=eq.deposit&status=eq.open&processing_since=is.null&deleted_at=is.null&select=stripe_url,amount_cents&order=created_at.desc&limit=1`);
    if (!depR.ok) depR = await svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${tok.site_id}&purpose=eq.deposit&status=eq.open&deleted_at=is.null&select=stripe_url,amount_cents&order=created_at.desc&limit=1`);
    const dep = rows(depR)[0];
    if (dep?.stripe_url) pay = { url: String(dep.stripe_url), amount_cents: Number(dep.amount_cents) || 0 };
  } catch { /* optional */ }
  return json({ data: { status: 'signed', signed_at: signedAt, ...signedWhen, pay_url: pay?.url || null, pay_amount_cents: pay?.amount_cents || null, copy_emailed: copyEmailed } }, 200, cors);
}

// Sales item 88: who signs for the studio, shown beside the client's signature before they
// sign (and, once signed, the name that was stamped); and where an answer to a question goes.
async function pageSigner(siteId: string, contract: any): Promise<{ name: string; title: string; business: string } | null> {
  if (!contract) return null;
  const { studioSigner } = await import('./proposal_answers.ts');
  const now = await studioSigner(siteId).catch(() => null);
  if (contract.status === 'signed' && contract.countersigned_name) return { name: String(contract.countersigned_name), title: String(contract.countersigned_title || ''), business: now?.business || '' };
  return now;
}
// The deal's person, read once: where an answer to a question goes (masked), and who the
// page is for ("Proposal for Corner Café", the agreement's two parties).
async function pageContact(siteId: string, dealId: unknown): Promise<{ ask: { email: string; needs_email: boolean } | null; client: { name: string; business: string } | null }> {
  if (!UUID_RE.test(String(dealId || ''))) return { ask: null, client: null };
  try {
    const deal = rows(await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&select=contact_id&limit=1`))[0];
    const c = deal?.contact_id ? rows(await svc(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${siteId}&select=name,email,company&limit=1`))[0] : null;
    const email = String(c?.email || '');
    const client = c ? { name: String(c.name || '').trim().slice(0, 120), business: String(c.company || '').trim().slice(0, 120) } : null;
    return { ask: { email: maskEmail(email), needs_email: !email }, client: client && (client.name || client.business) ? client : null };
  } catch { return { ask: null, client: null }; }
}
// A signed agreement's PDF, for the page's Download the PDF (the same document the signed-copy
// email attaches). Opening it is not the emailed copy being opened, so no `e`.
async function signedPdfUrl(siteId: string, contract: any): Promise<string | null> {
  if (contract?.status !== 'signed' || !UUID_RE.test(String(contract?.id || ''))) return null;
  const secret = linkSecret();
  if (!secret) return null;
  const token = await signDocToken({ t: 'doc', k: 'contract', id: String(contract.id), site_id: siteId, exp: Math.floor(Date.now() / 1000) + 90 * 86400 }, secret);
  return `${fnBase()}/functions/v1/presence/sales/doc/${encodeURIComponent(token)}?format=pdf`;
}

/** Sales item 106: the parts of a paid-in-parts proposal after the first become invoices once
 *  the agreement is signed. Idempotent: any invoice already titled "Part 2 of …" (or later)
 *  on the deal means they were made. Best-effort; the signature never waits on it. */
export async function mintLaterParts(siteId: string, dealId: string, signedYmd: string, agreement?: { id?: unknown; created_at?: unknown; terms_snapshot?: unknown } | null): Promise<number> {
  // sales item 456: a question that got no answer is asked once more, the whole way through: what was made is found, never
  // made again. When it still can't be done, the studio is told. It was silent when the plan, the deal or the save was the one
  const at = { why: '', since: '' };
  for (let go = 0; go < 2; go++) {
    const made = await laterParts(siteId, dealId, signedYmd, agreement, at).catch(() => null);
    if (made !== null) return made;
  }
  await planNotMade(siteId, dealId, at.since || String(agreement?.id || signedYmd), at.why || 'something went wrong on our side just then');
  return 0;
}
/** One go at it. Null, or a throw, when a question got no answer: `at.why` says which. */
async function laterParts(siteId: string, dealId: string, signedYmd: string, agreement: { id?: unknown; created_at?: unknown; terms_snapshot?: unknown } | null | undefined, at: { why: string; since: string }): Promise<number | null> {
  at.why = 'the proposal couldn’t be read just then';
  const plan = await proposalSchedule(siteId, dealId, true, agreement);
  if (!plan) return 0;
  at.since = String(plan.since || '');
  at.why = 'the deal’s invoices couldn’t be read just then';   // sales item 349: a failed read is said, never "made already"
  const got = await svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&select=id,title,purpose,amount_cents,status,payment_for,created_at&limit=100`);
  if (!got.ok) return null;
  // sales item 349 (review 04 #12): only parts made for THIS proposal count as made; a second proposal on the same
  // deal (new work) found the first one's "Part 2 of …" and made nothing, saying nothing
  const all = rows(got);
  const since = Date.parse(String(plan.since || '')) || 0;
  const madeAt = (i: any) => Date.parse(String(i.created_at || '')) || 0;
  const recent = all.filter((i: any) => !since || madeAt(i) >= since - 60_000);
  if (recent.some((i: any) => /^Part \d+ of /.test(String(i.title || '')) && !/^Part 1 of /.test(String(i.title || '')) && i.status !== 'void')) return 0;   // made already
  // the deposit already on the deal decides: part 1 → the rest; none → every part; anything else → none.
  // Sales item 228: a voided deposit isn't the deal's deposit (a corrected agreement makes a fresh one)
  const isDeposit = (i: any) => i.purpose === 'deposit' && i.status !== 'void';
  const deposits = recent.filter(isDeposit);
  // PR 704 review, M1: a deposit made BEFORE this proposal is still this plan's part 1 when this proposal revised the
  // one it was asked for, or when no other accepted proposal on the deal claims it. It was dropped with the filter
  // above, so a revised plan billed part 1 again beside the paid deposit (a double charge). When it can't be told
  // whose it is, nothing is made and the studio is told: a part is never made that could be a second charge.
  const older = since ? all.filter((i: any) => isDeposit(i) && madeAt(i) < since - 60_000) : [];
  if (older.length) {
    at.why = 'the deal’s proposals couldn’t be read just then, so it wasn’t clear whether its earlier deposit is this plan’s first part';
    const pq = await svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&select=id,status,decided_at,line_items&limit=50`);
    if (!pq.ok) return null;
    const props = rows(pq).map((x: any) => ({ id: String(x.id), status: String(x.status || ''), decided: Date.parse(String(x.decided_at || '')) || 0, from: String(splitLineItems(x.line_items).meta.revised_from || '') }));
    // this proposal and the versions it revised
    const line = new Set<string>();
    const planFor = plan.ids || [String(plan.id || '')];   // sales item 373: every proposal the agreement covers
    for (const pid of planFor) for (let cur = props.find((x) => x.id === pid); cur && !line.has(cur.id); cur = cur.from ? props.find((x) => x.id === cur!.from) : undefined) line.add(cur.id);
    const revised = line.size > planFor.length;
    const others = props.filter((x) => x.status === 'accepted' && !line.has(x.id));
    let unclear = false;
    for (const d of older) {
      const otherWork = others.some((o) => o.decided && o.decided <= madeAt(d));   // asked for after earlier work was accepted
      // a revision whose earlier version could have asked for it too: both could claim it, so whose it is can't be told
      // (work A accepted, then B1 with its deposit, revised to B2 and accepted). Never a second part 1 on a guess
      if (otherWork && revised) { unclear = true; continue; }
      if (otherWork) continue;   // that earlier work's deposit
      if (revised || !others.length) { deposits.push(d); continue; }   // a revision's, or nobody else's: this plan's part 1
      unclear = true;
    }
    if (unclear) { await planNotMade(siteId, dealId, String(plan.since || ''), 'a deposit on the deal was asked for before this proposal, and it isn’t clear whether it was for this work or for earlier work'); return 0; }
  }
  const stages = partsAtSigning(plan.parts, plan.total_cents, signedYmd, deposits);
  // sales item 634: all of it was asked for with the agreement (a part of it may be paid already), so no later part is missing
  const askedFor = (d: any): number => [d, ...all.filter((i: any) => d.id && i.payment_for === d.id)].reduce((n, i) => n + Math.trunc(Number(i.amount_cents)), 0);
  if (!stages.length && plan.parts.length === 1 && deposits.length === 1 && askedFor(deposits[0]) === plan.total_cents) return 0;
  // sales item 349 (04 #12): the deposit isn't the plan's part 1 (changed, or part paid before the signature): the
  // parts were not made, and the studio is told so, never left to notice the money not asked for
  if (!stages.length) { await planNotMade(siteId, dealId, String(plan.since || ''), 'the deposit on the deal isn’t the plan’s first part (it was changed, or part of it was paid before the signature)'); return 0; }
  at.why = 'the deal couldn’t be read just then';
  const deal = await loadDeal(siteId, dealId);
  if (!deal) return 0;
  at.why = 'they couldn’t be saved just then';
  const work = await clientWorkName(siteId, dealId);   // sales item 273
  const { made, clash } = await insertOnce(stages.map((st, i) => ({ site_id: siteId, deal_id: dealId, customer_client_id: deal.converted_client_id || null, customer_site_id: deal.converted_site_id || null,
    title: st.label, description: withWork(st.label, work), amount_cents: st.amount_cents, currency: 'usd', purpose: st.purpose || 'service', status: 'open', due_date: st.due_date ?? null, created_by: 'payment-plan',
    send_on_due: st.send_on_due === true,   // sales item 238: a part set to go by itself (APPLY-0452)
    ...(agreement?.id ? { mint_key: `agreement-part:${agreement.id}:${i}` } : {}) })));
  return clash ? 0 : made && made.length;
}
/** Sales item 349 (review 04 #12): a Needs you line when signing made none of a plan's later parts. */
async function planNotMade(siteId: string, dealId: string, since: string, why: string): Promise<void> {
  const to = await studioAndDeal(siteId, dealId);
  if (to) await raiseNotice({ siteId, clientId: to.clientId, kind: 'invoice_void_paid', period: `plannotmade:${dealId}:${since.slice(0, 19)}`,
    headline: cutAtWord(`The later parts weren’t made: ${to.title}`, 140),
    body: `The agreement is signed, but the payment plan’s later parts weren’t made as invoices, because ${why}. Make each of them with + Invoice on the deal, so the client is asked for them.` }).catch(() => false);
}
/** Whose bell a deal's line goes on, and the deal's title. The studio is asked for twice: without it nobody is told. */
async function studioAndDeal(siteId: string, dealId: string): Promise<{ clientId: string; title: string } | null> {
  const own = () => svc(`presence_sites?id=eq.${siteId}&select=client_id&limit=1`).then((r) => r.ok ? r : null, () => null);
  const clientId = String(rows(await own() || await own() || {})[0]?.client_id || '');
  if (!clientId) return null;
  return { clientId, title: String(rows(await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&select=title&limit=1`).catch(() => ({ json: [] })))[0]?.title || 'a deal') };
}
/** Invoices the app makes by itself, or a plan's, in one insert: all of them or none. Sales item 456: each carries its own id
 *  and a once-only key (0601), so when the answer is lost they are looked up, and tried once more under the same ids. Never
 *  two of one. `clash`: another press made them. `made` null: they couldn't be saved.
 *  Sales item 238: every row carries the same keys, send_on_due true or false: PostgREST refuses a many-row insert whose rows
 *  don't all have the same (PGRST102), and live on Dec 7 a plan whose first part had none was refused, then written by the
 *  retry below with the switch gone from every part. Only a column that isn't there yet (0452, 0601) is left out. */
async function insertOnce(list: Array<Record<string, unknown>>, late: string[] = []): Promise<{ made: any[] | null; clash: boolean }> {
  let body: Array<Record<string, unknown>> = list.map((r) => ({ id: crypto.randomUUID(), ...r }));
  const post = () => svc('presence_invoices', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body.length === 1 ? body[0] : body) }).catch(() => null);
  for (let go = 0; go < 2; go++) {
    let ins = await post();
    const gone = ins && !ins.ok ? missingInsertColumns(ins.json, ins.text, ['mint_key', 'send_on_due', ...late]) : [];
    if (gone.length) { body = body.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !gone.includes(k)))); ins = await post(); }
    if (ins?.ok && rows(ins).length === body.length) return { made: rows(ins), clash: false };
    const no = !!ins && !ins.ok && ins.status < 500;   // it answered no: a clash, or a row it won't take
    const had = await svc(`presence_invoices?id=in.(${body.map((r) => r.id).join(',')})&select=*`).catch(() => null);
    if (had?.ok && rows(had).length === body.length) return { made: body.map((r) => rows(had).find((x) => x.id === r.id)), clash: false };
    if (no) return { made: null, clash: isUniqueViolation(ins!) };
  }
  return { made: null, clash: false };
}

// ═══ PUBLIC VIEW (token) — a prospect reviews the proposal/contract before acting ═══
export async function handleSalesPublicView(req: Request, token: string, cors: Record<string, string>): Promise<Response> {
  if (!(await rateAllow(`sales_view:${clientIp(req)}`, 60, 60))) return tooMany(cors);
  const secret = linkSecret();
  if (!secret) return json({ error: 'unavailable' }, 503, cors);
  const tok = await verifySalesToken(token, secret, Math.floor(Date.now() / 1000));
  if (!tok) return json({ error: 'invalid_link', message: 'This link isn’t valid or has expired.' }, 403, cors);
  // The page carries the STUDIO's identity — a prospect should see who they're
  // hiring, not a generic plum. Accent is Brand-Kit contrast-safe already.
  let brand: { name: string; accent: string } | null = null;
  try { const eb = await loadEmailBrand(tok.site_id); brand = { name: eb.name, accent: eb.accent }; } catch { /* neutral fallback */ }
  const looking = await studioLooks(req, tok.site_id);   // sales item 293: the studio's own look marks nothing opened
  // item 47: an estimate's link opens the estimate's own page (Approve · Not now)
  if (tok.t === 'estimate') return (await import('./estimates.ts')).estimatePublicView(tok, brand, cors, looking);
  if (tok.t === 'flow') {
    // ONE PAGE: the proposal, the agreement and the deposit for this deal, in
    // the order the client walks them. The forced order is enforced HERE as well
    // as on the page: the agreement's text (and the hash the sign route needs)
    // leaves the server only once the proposal is accepted, and the pay link
    // only once the agreement is signed.
    const deal = rows(await svc(`presence_deals?id=eq.${tok.id}&site_id=eq.${tok.site_id}&deleted_at=is.null&select=id,title,stage&limit=1`))[0];
    if (!deal) {
      // sales item 294: a deleted deal's link said "This link isn't working. We couldn't find that", with no
      // studio name. Its proposal was withdrawn with it, so it says so, and how to reach the studio.
      const gone = rows(await svc(`presence_deals?id=eq.${tok.id}&site_id=eq.${tok.site_id}&deleted_at=not.is.null&select=id&limit=1`).catch(() => ({ json: [] })))[0];
      if (!gone) return json({ error: 'not_found' }, 404, cors);
      return json({ data: { kind: 'flow', brand, closed: true, withdrawn: true, studio_email: await ownerReplyTo(tok.site_id), deal: { id: gone.id }, proposal: null, proposal_pending: false, contract: null, contract_pending: false } }, 200, cors);
    }
    const { proposal, proposal_pending, contract, contract_pending, contract_withdrawn, since, extra } = await flowDocuments(tok.site_id, tok.id, tok.p, deal.stage === 'lost');
    // sales item 182: a deal closed as Not a fit shows that it is closed, and nothing to answer
    // (an agreement they already signed stays theirs to read: closing only takes back what is out)
    // sales item 273: the deal's own title is the studio's label, so the client's page never gets it
    if (deal.stage === 'lost' && contract?.status !== 'signed') return json({ data: { kind: 'flow', brand, closed: true, deal: { id: deal.id }, proposal: null, proposal_pending: false, contract: null, contract_pending: false, deposit: null } }, 200, cors);
    // Item 69: each document the client can actually read counts as opened (firstOpen).
    const opens: Promise<void>[] = [];
    if (proposal && proposal.status !== 'withdrawn' && !proposal.first_viewed_at && !looking) opens.push(firstOpen('presence_proposals', proposal.id, tok.site_id, tok.id, 'proposal'));
    // chosen = the agreement may be read: the proposal is accepted, or the deal
    // never had one in play. Between versions (proposal_pending) it stays locked.
    const chosen = proposal ? proposal.status === 'accepted' : !proposal_pending;
    const contractOut = !contract ? null
      : chosen ? { id: contract.id, title: contract.title, body: contract.body, content_hash: contract.content_hash, status: contract.status, signed_at: contract.signed_at, signer_name: contract.signer_name,
        ...(contract.status === 'signed' ? { signer_email: contract.signer_email || '', countersigned_name: contract.countersigned_name || '', countersigned_title: contract.countersigned_title || '', countersigned_at: contract.countersigned_at || null, ...signedFacts(contract, await studioZone(tok.site_id).catch(() => '')) } : {}) }
      : { id: contract.id, title: contract.title, status: contract.status, locked: true };
    if (contract && chosen && !looking) opens.push(firstOpen('presence_contracts', contract.id, tok.site_id, tok.id, 'agreement'));
    let deposit: { amount_cents: number; status: string; paid_at: string | null; url: string | null; processing: boolean; emailed: boolean } | null = null;
    try {
      // Sales item 118: a deposit paid by bank transfer is SETTLING (processing_since,
      // 0132). Its link took its one payment, so the page must say "Payment on its
      // way" and offer no Pay button; it used to show "Amount due" and a button that
      // opened a switched-off Stripe page. Before 0132 the wider read is refused.
      const depQ = (cols: string) => svc(`presence_invoices?deal_id=eq.${tok.id}&site_id=eq.${tok.site_id}&purpose=eq.deposit&status=in.(open,paid)&deleted_at=is.null&select=${cols}&order=created_at.desc&limit=1`);
      let depR = await depQ('id,amount_cents,status,stripe_url,paid_at,processing_since,first_sent_at,created_at');
      if (!depR.ok) depR = await depQ('id,amount_cents,status,stripe_url,paid_at,created_at');
      const dep0 = rows(depR)[0];
      // sales item 330: a deposit asked before this proposal's agreement was for the earlier work
      const dep = dep0 && !(since && Date.parse(String(dep0.created_at || '')) <= Date.parse(since)) ? dep0 : undefined;
      const settling = !!dep && dep.status === 'open' && !!dep.processing_since;
      if (dep) deposit = { amount_cents: Number(dep.amount_cents) || 0, status: String(dep.status), paid_at: dep.paid_at || null, processing: settling, emailed: !!dep.first_sent_at, url: (contract?.status === 'signed' && dep.status === 'open' && !settling && dep.stripe_url) ? String(dep.stripe_url) : null };
      if (dep && deposit?.url && !looking) opens.push(firstOpen('presence_invoices', String(dep.id), tok.site_id, tok.id, 'deposit'));   // the pay button is in front of them
    } catch { /* optional — the page says "nothing to pay right now" */ }
    await Promise.all(opens);
    const expired = !!(proposal?.expires_at && String(proposal.expires_at) < nowIso());
    const [signer, pc, pdfUrl, expires_on] = await Promise.all([pageSigner(tok.site_id, contractOut), pageContact(tok.site_id, tok.id), signedPdfUrl(tok.site_id, contractOut), lastDay(tok.site_id, proposal?.expires_at)]);
    // sales item 106: how they'll pay, part by part, when the proposal is paid in parts
    const schedule = proposal ? scheduleView(splitLineItems(proposal.line_items).meta.schedule ?? null, proposalTotals(proposal.line_items).total_cents) : null;
    if (proposal?.page) proposal.page = await pageForView(tok.site_id, proposal.page);   // sales item 178: the page, with its cover photo's link
    if (proposal?.status === 'withdrawn') proposal.studio_email = await ownerReplyTo(tok.site_id);   // sales item 320: whom to ask about the one this link was for (as 294)
    return json({ data: { kind: 'flow', brand, deal: { id: deal.id }, proposal: proposal ? { ...proposal, expired, expires_on, schedule } : null, proposal_pending, extra, contract: contractOut && pdfUrl ? { ...contractOut, pdf_url: pdfUrl } : contractOut, contract_pending, contract_withdrawn, deposit, studio_signer: signer, ask: pc.ask, client: pc.client } }, 200, cors);
  }
  if (tok.t === 'proposal') {
    // first_viewed_at/expires_at land with migration 0107 — try the full select, fall
    // back to the pre-0107 shape so a deploy ahead of the migration never breaks the
    // public proposal view.
    let pr = await svc(`presence_proposals?id=eq.${tok.id}&site_id=eq.${tok.site_id}&deleted_at=is.null&select=id,deal_id,title,line_items,subtotal_cents,currency,terms,status,first_viewed_at,expires_at,sent_at,version,page&limit=1`);   // sales item 178: and its page (0316)
    if (!pr.ok) pr = await svc(`presence_proposals?id=eq.${tok.id}&site_id=eq.${tok.site_id}&deleted_at=is.null&select=id,deal_id,title,line_items,subtotal_cents,currency,terms,status,first_viewed_at,expires_at,sent_at,version&limit=1`);
    if (!pr.ok) pr = await svc(`presence_proposals?id=eq.${tok.id}&site_id=eq.${tok.site_id}&deleted_at=is.null&select=id,deal_id,title,line_items,subtotal_cents,currency,terms,status&limit=1`);
    const { deal_id: propDeal, ...p } = rows(pr)[0] || {} as any;
    if (!p.id) return json({ error: 'not_found' }, 404, cors);
    // stamp the FIRST open so the operator knows the prospect saw it — and (item 69)
    // say so on the deal (best-effort; no-ops before the migration adds the column).
    if (!p.first_viewed_at && !looking) await firstOpen('presence_proposals', tok.id, tok.site_id, propDeal, 'proposal');
    const expired = !!(p.expires_at && String(p.expires_at) < nowIso());
    const schedule = scheduleView(splitLineItems(p.line_items).meta.schedule ?? null, proposalTotals(p.line_items).total_cents);   // sales item 106
    const [pc, expires_on] = await Promise.all([pageContact(tok.site_id, propDeal), lastDay(tok.site_id, p.expires_at)]);
    if (p.page) p.page = await pageForView(tok.site_id, p.page);   // sales item 178: the page, with its cover photo's link
    const studioEmail = p.status === 'withdrawn' ? await ownerReplyTo(tok.site_id) : '';   // sales item 294: whom to ask about a closed one
    return json({ data: { kind: 'proposal', brand, expired, expires_on, ...p, schedule, ask: pc.ask, client: pc.client, ...(studioEmail ? { studio_email: studioEmail } : {}) } }, 200, cors);
  }
  // sales item 88: the countersignature (0176) — tolerant read before it
  let cq = await svc(`presence_contracts?id=eq.${tok.id}&site_id=eq.${tok.site_id}&deleted_at=is.null&select=id,deal_id,title,body,content_hash,status,signed_at,signer_name,signer_email,countersigned_name,countersigned_title,countersigned_at&limit=1`);
  if (!cq.ok) cq = await svc(`presence_contracts?id=eq.${tok.id}&site_id=eq.${tok.site_id}&deleted_at=is.null&select=id,deal_id,title,body,content_hash,status,signed_at&limit=1`);
  const { deal_id: conDeal, ...c } = rows(cq)[0] || {} as any;
  if (!c.id) return json({ error: 'not_found' }, 404, cors);
  if (!looking) await firstOpen('presence_contracts', tok.id, tok.site_id, conDeal, 'agreement');   // item 69; sales item 293: not the studio's own look
  const [cSigner, cPc, cPdf, cZone] = await Promise.all([pageSigner(tok.site_id, c), pageContact(tok.site_id, conDeal), signedPdfUrl(tok.site_id, c), c.signed_at ? studioZone(tok.site_id).catch(() => '') : '']);
  return json({ data: { kind: 'contract', brand, ...c, ...signedFacts(c, cZone), ...(cPdf ? { pdf_url: cPdf } : {}), studio_signer: cSigner, ask: cPc.ask, client: cPc.client } }, 200, cors); // content_hash is presented back on sign (version integrity)
}

// ═══ BRANDED DOCUMENT OF RECORD (token) — a printable, keepable copy ═════════
// Server-renders a self-contained, print-optimized branded HTML document for a
// proposal / invoice / deposit / SIGNED contract, authorized ONLY by a signed
// `doc` token (its own type — a doc link only RENDERS, it can never mutate; the
// site_id lives inside the token, so it's tenant-safe pre-auth). It renders the
// EXISTING immutable rows — the signed contract's exact body + typed signer + UTC
// timestamp + content_hash + signed_evidence become a visible certificate of
// record. No new storage, table, column, or migration. Opened directly in a
// browser (like /p/<token>) and saved as PDF via the page's Print affordance.
export async function handleSalesDocument(req: Request, token: string, cors: Record<string, string>): Promise<Response> {
  const htmlResp = (body: string, status = 200) => new Response(body, { status, headers: { ...cors, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' } });
  const errPage = (msg: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Document unavailable</title><div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:520px;margin:80px auto;padding:0 20px;color:#1b1525;text-align:center"><h1 style="font-weight:500">This document link isn’t working</h1><p style="color:#6b6478">${msg}</p></div>`;
  // Sales item 82: ?format=pdf answers the same document as a real PDF file
  const asPdf = new URL(req.url).searchParams.get('format') === 'pdf';
  const errResp = (msg: string, status: number) => asPdf ? json({ error: 'unavailable', message: msg }, status, cors) : htmlResp(errPage(msg), status);
  if (!(await rateAllow(`sales_doc:${clientIp(req)}`, 60, 60))) return errResp('Too many requests — try again in a moment.', 429);
  const secret = linkSecret();
  if (!secret) return errResp('This link isn’t available right now.', 503);
  // Sales item 79: the signature first, the date once the document is known: a link to a
  // signed agreement or a receipt keeps working after its date (lastingRecord)
  const tok = await readDocToken(token, secret);
  if (!tok) return errResp('This link isn’t complete. Open it again from your email, or ask whoever sent it for a fresh copy.', 403);
  let brand: { name: string; accent: string; accentDark: string } | undefined;
  try { brand = await loadEmailBrand(tok.site_id); } catch { /* neutral default in the renderer */ }
  const row = await docRow(tok.k, tok.id, tok.site_id);
  const expired = tok.exp < Math.floor(Date.now() / 1000);
  const sender = brand?.name && brand.name !== EMAIL_BRAND_DEFAULT.name ? brand.name : 'whoever sent it';
  if (expired && !lastingRecord(tok.k, row)) return errResp(`It has expired. Ask ${sender} for a fresh copy. Nothing is lost.`, 403);
  if (!row) return errResp(`This ${tok.k === 'contract' ? 'agreement' : tok.k} is no longer available.`, 404);
  // Item 69: the copy linked from the invoice EMAIL (e: 1) counts as the client opening
  // it; the drawer's own Open/print link never does, nor does fetching its PDF.
  if (tok.k === 'invoice' && tok.e === 1 && !asPdf) await firstOpen('presence_invoices', tok.id, tok.site_id, row.deal_id, row.purpose === 'deposit' ? 'deposit' : 'invoice');
  // sales item 337: Documents calls a sent one with a newer one after it Replaced, and its copy said "nothing is
  // final until you accept". The same rule says so here; a read that fails leaves the document's own version mark.
  if (tok.k === 'proposal' || tok.k === 'contract' || tok.k === 'estimate') {
    const { replacedBy, docState } = await import('./documents_list.ts');
    const sib = tok.k !== 'estimate' && row.status === 'sent' && row.deal_id ? await svc(`${tok.k === 'proposal' ? 'presence_proposals' : 'presence_contracts'}?deal_id=eq.${row.deal_id}&site_id=eq.${tok.site_id}&deleted_at=is.null&select=id,deal_id,status,created_at,deleted_at${tok.k === 'proposal' ? ',line_items' : ''}&order=created_at.desc&limit=100`).catch(() => null) : null;
    const by = replacedBy(tok.k, row, sib && sib.ok ? rows(sib) : []);
    if (docState(tok.k, row, nowIso(), by) === 'replaced') row.replaced = by || 'version';
  }
  const { documentPdf, pdfFileName } = await import('../lib/doc_pdf.ts');
  const pdfName = pdfFileName(tok.k, row);
  // sales item 172: an unpaid invoice's page can say "Paid another way? Tell us", posted under its own token
  const said = tok.k === 'invoice' && row.status === 'open' && !row.processing_since && row.stripe_url ? { saidPaidUrl: `${fnBase()}/functions/v1/presence/sales/doc/${encodeURIComponent(token)}/said-paid`, saidPaid: row.client_says_paid && typeof row.client_says_paid === 'object' ? row.client_says_paid : null, saidPaidStops: (Number(row.said_paid_refused) || 0) >= 2 } : {};   // sales item 226
  const ctx = await docContextFor(tok.site_id, tok.k, row, { pdfUrl: `${fnBase()}/functions/v1/presence/sales/doc/${encodeURIComponent(token)}?format=pdf`, pdfName, pageUrl: docViewerUrl(token), ...said });
  const { deal_id: _deal, ...data } = row;
  if (asPdf) {
    return new Response(documentPdf(tok.k, data, brand, ctx), { status: 200, headers: { ...cors, 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${pdfName}"`, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
  }
  return htmlResp(renderDocument(tok.k, data, brand, ctx));
}

/** One document's row, as its paper may say it: an older invoice's kept words can end in the deal's own title (sales item 441). */
export async function docRow(kind: DocKind, id: string, siteId: string): Promise<any | null> {
  const row = await storedRow(kind, id, siteId);
  return row && kind === 'invoice' ? (await import('../lib/older_words.ts')).asClientReads(siteId, row) : row;
}
/** That row as it is stored, site-scoped, with the columns its page prints. Sales item 81's
 *  columns (number, how it was paid, its lines) first; before APPLY-0167 the old shape. */
async function storedRow(kind: DocKind, id: string, siteId: string): Promise<any | null> {
  if (!UUID_RE.test(id)) return null;
  const one = async (path: string) => { const r = await svc(path); return r.ok ? (rows(r)[0] || null) : undefined; };
  // sales items 183, 184: who said yes (the typed name) and where from, for the printed copy
  const withYes = async (row: any, k: 'proposal' | 'estimate') => (row && row.decided_name ? { ...row, sign_evidence: await evidenceFor(siteId, k, id) } : row) || null;
  // sales item 329: with the plan a page's starting package is paid by, so its copy never prints a $0 total
  if (kind === 'proposal') { const p = await one(`presence_proposals?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=id,deal_id,title,line_items,subtotal_cents,currency,terms,status,created_at,sent_at,decided_at,decided_name,page_price:page->price&limit=1`); return withYes(p ? { ...p, line_items: linesWithPlan(p) } : p, 'proposal'); }
  if (kind === 'estimate') return withYes(await one(`presence_estimates?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=id,deal_id,title,line_items,subtotal_cents,currency,terms,status,sent_at,expires_at,decided_at,decided_name&limit=1`), 'estimate');
  // sales item 163: a retainer charge's receipt is the deal event that recorded the charge, drawn as a paid invoice
  if (kind === 'charge') return (await import('../commerce/retainers.ts')).chargeReceiptRow(id, siteId);
  if (kind === 'invoice') {
    const base = 'id,deal_id,title,description,amount_cents,currency,purpose,status,stripe_url,due_date,paid_at,created_at';
    // processing_since (0132): the page says "Payment on its way" while a bank payment settles (sales item 118)
    // sales item 145: what came back after the payment (APPLY-0233), so the page and PDF never say "Paid in full" after a refund
    // sales item 172: what the client told us (APPLY-0250), so the page says so instead of asking again
    // sales item 226: how often the studio said Not received (APPLY-0297): after two, a claim pauses nothing
    const withRefused = await one(`presence_invoices?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=${base},number,paid_method,paid_note,payment_for,lines,processing_since,refunded_cents,dispute_status,client_says_paid,late_fee_cents,said_paid_refused&limit=1`);
    if (withRefused !== undefined) return withRefused;
    const withSaid = await one(`presence_invoices?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=${base},number,paid_method,paid_note,payment_for,lines,processing_since,refunded_cents,dispute_status,client_says_paid,late_fee_cents&limit=1`);
    if (withSaid !== undefined) return withSaid;
    const withBack = await one(`presence_invoices?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=${base},number,paid_method,paid_note,payment_for,lines,processing_since,refunded_cents,dispute_status&limit=1`);
    if (withBack !== undefined) return withBack;
    const full = await one(`presence_invoices?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=${base},number,paid_method,paid_note,payment_for,lines,processing_since&limit=1`);
    return full !== undefined ? full : ((await one(`presence_invoices?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=${base}&limit=1`)) || null);
  }
  // sales item 88: the studio's countersignature (APPLY-0176); before it the old shape
  const cbase = 'id,deal_id,title,body,content_hash,status,signer_name,signer_email,signed_at,signed_evidence,sent_at,created_at';
  const cfull = await one(`presence_contracts?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=${cbase},countersigned_name,countersigned_title,countersigned_at&limit=1`);
  const con = cfull !== undefined ? cfull : ((await one(`presence_contracts?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=${cbase}&limit=1`)) || null);
  // sales item 184: a signed agreement's certificate prints where it was signed from
  return con && con.status === 'signed' ? { ...con, sign_evidence: await evidenceFor(siteId, 'contract', id) } : con;
}

// ═══ DOCUMENT LINK (authed) — mint the printable document URL for the CRM ════
// The operator opens/prints a branded document from the deal drawer. Verifies the
// artifact belongs to THIS site (tenant-safe), then mints a 30-day `doc` token and
// returns the URL to the server-rendered page above. Studio-gated like every
// authed /sales/* route.
const DOC_TABLE: Record<DocKind, string> = { proposal: 'presence_proposals', contract: 'presence_contracts', invoice: 'presence_invoices', estimate: 'presence_estimates', charge: 'presence_deal_events' };
export async function handleSalesDocumentLink(site: SiteRow, kind: DocKind, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const secret = linkSecret();
  if (!secret) return json({ error: 'unavailable', message: 'Document links aren’t available in this environment.' }, 503, cors);
  const exists = rows(await svc(`${DOC_TABLE[kind]}?id=eq.${id}&site_id=eq.${site.id}${kind === 'charge' ? '&kind=eq.invoice_paid' : '&deleted_at=is.null'}&select=id&limit=1`))[0];   // a charge is a deal event (no deleted_at)
  if (!exists) return json({ error: 'not_found', message: 'That document isn’t here.' }, 404, cors);
  const token = await signDocToken({ t: 'doc', k: kind, id, site_id: site.id, exp: Math.floor(Date.now() / 1000) + 30 * 86400 }, secret);
  // sales item 82: the same document as a PDF (the record's PDF button downloads it)
  return json({ url: docViewerUrl(token), pdf_url: `${fnBase()}/functions/v1/presence/sales/doc/${encodeURIComponent(token)}?format=pdf` }, 200, cors);
}

// ── Builder item 198: the one site-limit rule at the sales doors (lib/site_room.ts) ──
// Add a customer and Convert put the customer's site in the studio's list, so a full
// plan is refused before anything is made, the way + New site refuses. Only a studio
// (an agency member) has a list, and an email whose site is already in it adds nothing.
async function fullPlanFor(principal: Principal, email: string): Promise<{ used: number; limit: number | null } | null> {
  if (!principal.jwt) return null;
  const am = await studioMember(principal).catch(() => null);
  if (!am) return null;
  const list = await studioList(am.agency_id);
  if (!list) return null;
  const room = roomOf(list.map((l) => l.status), am.client_limit);
  if (!room.full) return null;
  const existing = email ? await findClientByEmail(email).catch(() => null) : null;
  if (existing) {
    const q = await svc(`presence_sites?client_id=eq.${existing.id}&select=id&limit=5`).catch(() => null);
    const theirs = q ? rows(q) : [];
    if (theirs.some((x) => !addsToRoom(list, String(x.id)))) return null;   // already in the list
  }
  return { used: room.used, limit: room.limit };
}

// ═══ CONVERT TO CUSTOMER (idempotent) ═══
const NOT_SAVED = 'We couldn’t save them as your customer just now, so nothing changed. Press Start building again in a moment.';
const HALF_SAVED = 'They’re saved as your customer, but we couldn’t make their project just now. Press Start building again in a moment.';
const NOT_FINISHED = 'They’re saved as your customer, but we couldn’t finish just now. Press Start building again in a moment.';
/** Sales item 471: the project and the link that puts them on Customers, asked a second time when the first didn't go through.
 *  Neither is ever made twice. `done` is false when they still aren't there. */
async function handOff(siteId: string, deal: any, o: { clientId: string; customerSiteId: string | null; actor: string; actorKind: string; targetDate: string | null; customerName?: string }): Promise<{ project: any; done: boolean }> {
  const once = (d: any) => ensureProjectForDeal({ agencySiteId: siteId, deal: d, ...o }).catch(() => null);
  let got = await once(deal);
  if (!got?.ok || got.linked === false) {
    const now = await loadDeal(siteId, String(deal.id)).catch(() => null);
    got = (now && await once(now)) || got;
  }
  return { project: got?.project || null, done: !!got?.ok && got.linked !== false };
}
/** What follows a deal that became a customer: the line in its history, no next step to chase, no "ready to convert", and the
 *  customer's number on what was billed before. `finished`: only when an earlier press that was cut off never got to it. The line
 *  is written last, so it says that all of it is done; each of the others is safe to repeat. */
async function settleConverted(site: SiteRow, principal: Principal, dealId: string, to: { clientId: string; siteId: string | null; at: string }, finished = false): Promise<void> {
  if (finished) {
    const q = await (await import('../lib/their_answer.ts')).askTwice(`presence_deal_events?deal_id=eq.${dealId}&site_id=eq.${site.id}&kind=eq.converted&select=id&limit=1`);
    if (!q?.ok) throw new ReadFailed('the deal’s history', q?.status ?? 0, NOT_FINISHED);   // no answer isn't "nobody did it"
    if (rows(q)[0]) return;
  }
  await clearDealReminders(site.client_id, { dealId });   // sales item 222: a customer's deal has no next step to chase (its to-dos are still reminded)
  await clearStaleNextStep(site.id, dealId, 'won');   // Phase 3: closing/signing/deposit steps are behind us
  // BILLING BACKFILL: deposits/invoices sent BEFORE convert were written with customer_client_id NULL (the customer didn't exist
  // yet). Stamp them now so the customer's money story is whole; a site made later is stamped then (linkCustomerSite).
  await svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${site.id}&customer_client_id=is.null`, {
    method: 'PATCH', body: JSON.stringify({ customer_client_id: to.clientId, customer_site_id: to.siteId }) }).catch(() => null);
  await dealEvent(site.id, dealId, 'converted', principal, { id: await idFrom(`converted:${dealId}:${Date.parse(to.at)}`), to_stage: 'won', detail: { client_id: to.clientId, site_id: to.siteId } });
}
export async function handleSalesConvert(req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  let cb: any = {}; try { cb = await req.json(); } catch { /* body optional */ }
  const deal = await loadDeal(site.id, dealId);
  if (!deal) return json({ error: 'not_found' }, 404, cors);
  // builder item 954: when they hope to launch, asked for and never required; a day that doesn't exist stops it here
  const targetDate = cb?.target_date ? String(cb.target_date) : null;
  if (targetDate && !isDay(targetDate)) return json({ error: 'validation', message: 'That date isn’t on the calendar. Pick another.' }, 422, cors);
  const outcome = convertOutcome({ stage: deal.stage, converted_client_id: deal.converted_client_id });
  if (outcome === 'already_converted') { // idempotent: return the existing customer/workspace (+ ensure the project handoff)
    const { actor, actor_kind } = actorOf(principal);
    const ph = await handOff(site.id, deal, { clientId: deal.converted_client_id, customerSiteId: deal.converted_site_id, actor, actorKind: actor_kind, targetDate });
    if (!ph.done) return json({ error: 'write_failed', message: HALF_SAVED }, 502, cors);   // sales item 471
    await settleConverted(site, principal, dealId, { clientId: deal.converted_client_id, siteId: deal.converted_site_id, at: String(deal.converted_at || '') }, true);
    if (site.client_id) { await clearNotice(site.client_id, 'deal_signed', `signed:${dealId}`); await clearNotice(site.client_id, 'deal_signed', `accepted:${dealId}`); await clearNoticePrefix(site.client_id, 'deal_followup', dealFollowupPeriodPrefix(dealId)); await clearNotice(site.client_id, 'deal_followup', dealFollowupLegacyPeriod(dealId)); } // already a customer → drop any lingering "ready to convert" + "follow up on this deal" notice (the stall nudge is weekly-bucketed now → prefix clear + legacy key)
    return json({ data: { converted: true, client_id: deal.converted_client_id, site_id: deal.converted_site_id, project_id: ph.project?.id || deal.created_project_id || null, target_date: ph.project?.target_date || null, onboarding: '/get-started.html', idempotent: true } }, 200, cors);
  }
  if (outcome === 'blocked_lost') return json({ error: 'lost', message: 'A lost deal can’t be converted.' }, 409, cors);
  if (outcome === 'blocked_stage') return json({ error: 'not_ready', message: 'Sign the agreement before converting this deal to a customer.' }, 409, cors);
  const unread = (e: unknown): never => { throw new ReadFailed('the customer', e instanceof ReadFailed ? e.status : 0, NOT_SAVED); };   // sales item 471
  // Who they are, read before the deal is held. Sales item 495: their customer name is on their portal and in their
  // emails, so it is never the deal's title. A read that fails stops here: it isn't "nobody", and made a second customer.
  const contact = deal.contact_id ? await svc(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${site.id}&select=name,email,company,client_id&limit=1`).then((r) => mustRows<any>(r, 'the deal’s person')[0]).catch(unread) : null;
  const businessName = clean(contact?.company, 120) || clean(contact?.name, 120) || clean(cb?.name, 120) || clean(await signedName(site.id, dealId).catch(unread), 120) || clean(contact?.email, 120);
  if (!businessName && !contact?.client_id) return json({ error: 'needs_name', message: 'Nobody on this deal has a name yet. Type their name, or add them to the deal first.' }, 422, cors);

  // CLAIM the deal atomically BEFORE any account/provisioning work, so two
  // concurrent converts can NEVER double-create a customer or workspace. A prior
  // claim that never finished (>5 min stale) is reclaimable → a failed attempt
  // self-heals. `converted_at` is the claim marker; `converted_client_id` is the
  // completion marker (checked by convertOutcome above).
  const mine = nowIso(), claimBody = () => JSON.stringify({ converted_at: mine });
  const unclaim = () => svc(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}&converted_client_id=is.null&converted_at=eq.${encodeURIComponent(mine)}`, { method: 'PATCH', body: JSON.stringify({ converted_at: null }) }).catch(() => {});
  // sales item 471: a question on the way that gets no answer lets the deal go again, so Start building can be pressed again
  const stop = async (e?: unknown): Promise<never> => { await unclaim(); return unread(e); };
  let claim = await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}&converted_client_id=is.null&converted_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: claimBody() }).catch(stop);
  if (!claim.ok) return await stop();
  if (!rows(claim)[0]) {
    const staleBefore = new Date(Date.now() - 5 * 60_000).toISOString();
    claim = await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}&converted_client_id=is.null&converted_at=lt.${encodeURIComponent(staleBefore)}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: claimBody() }).catch(stop);
  }
  if (!rows(claim)[0]) { // another convert holds the claim (or it just finished)
    const fresh = await loadDeal(site.id, dealId).catch(() => null);
    if (fresh?.converted_client_id && fresh.created_project_id) return json({ data: { converted: true, client_id: fresh.converted_client_id, site_id: fresh.converted_site_id, project_id: fresh.created_project_id, idempotent: true } }, 200, cors);
    return json({ error: 'conversion_in_progress', message: 'This deal is already being converted — refresh in a moment.' }, 409, cors);
  }

  const email = clean(contact?.email, 160).toLowerCase();
  // Builder item 615 (Eric, Nov 30): "it shouldnt auto create a site when i create a record unless i
  // indicate it or go to sites and create new site." Convert saves the customer the way Add a customer
  // does (builder item 241, routes/customers.ts): their record with no owner, the person in the
  // contacts, this deal's project. No website, no workspace, no sign-in and nobody emailed; their
  // profile offers Create website and Invite to their portal. A plan sent by an older page is ignored,
  // and a full plan stops nothing, since nothing joins the studio's list of sites here.

  // 1) the customer: found, or saved with no owner. Someone else's account is asked, never taken.
  // builder 888: when "are they yours" can't be read, the claim is let go before it stops, so Start building can be pressed again
  const saved = await customerForDeal(site, contact?.client_id ? String(contact.client_id) : null, email, businessName || 'New customer').catch(stop);
  if (saved.error === 'needs_acceptance') {
    // S1: the deal's email already has an account that isn't yours — ask first;
    // once they accept, Convert again and it goes through as for any customer.
    await unclaim();
    if (!(await askToConnect(site, principal, email, businessName))) return requestUnavailable(cors);
    return json({ error: 'needs_acceptance', message: 'They already have a Studio OS account, so we asked them to accept you. Convert again once they say yes.' }, 409, cors);   // under 160: the deal page shows it whole
  }
  if (!saved.clientId) {
    await unclaim();
    return json({ error: saved.error || 'client_failed', message: saved.message || 'We couldn’t save the customer just now. Please try again.' }, saved.status || 502, cors);
  }
  const clientId = saved.clientId;
  const customerSiteId = saved.siteId;   // a workspace they already had, never a new one
  if (!(await linkContactToCustomer(site.id, deal.contact_id, clientId))) await linkContactToCustomer(site.id, deal.contact_id, clientId);   // Phase 2: the contact belongs to the customer now

  // 2) stamp the chain onto the deal (we hold the claim). Dec 13 2026 review, L15 #1: a customer may
  //    have many deals now (migration 0551 dropped 0074's one-deal-per-customer index), so a returning
  //    customer's second deal links to them, gets its own project, and its invoices reach their portal.
  const up = await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}&converted_client_id=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ converted_client_id: clientId, converted_site_id: customerSiteId, stage: 'won' }) }).catch(() => null);
  // sales item 471: no answer isn't a no. It is asked whether it was saved before anything is taken back
  const stamped = !!(up?.ok && rows(up)[0]) || (!(up?.ok) && String((await loadDeal(site.id, dealId).catch(() => null))?.converted_client_id || '') === clientId);
  if (!stamped) {
    // stamp failed (before 0551, a customer already linked to another deal was refused here). Take back ONLY the
    // record this convert saved (never a customer it found) and its contact link; release the claim.
    let cleared = true;
    if (saved.created) {
      const { undoDelete } = await import('../lib/undo_left.ts');   // round eight: a take-back that doesn't land is noted
      cleared = await undoDelete(`clients?id=eq.${clientId}`, 'a customer record made by Convert');
      // K6: a link to a customer that no longer exists showed "Customer ↗" on People and opened nothing
      await svc(`presence_contacts?site_id=eq.${site.id}&client_id=eq.${clientId}`, { method: 'PATCH', body: JSON.stringify({ client_id: null }) }).catch(() => {});
    }
    await unclaim();
    const fresh = await loadDeal(site.id, dealId).catch(() => null);
    if (fresh?.converted_client_id) return json({ data: { converted: true, client_id: fresh.converted_client_id, site_id: fresh.converted_site_id, idempotent: true } }, 200, cors);
    const { LEFT_BEHIND } = await import('../lib/undo_left.ts');
    // When the take-back didn't land, "nothing changed" isn't true: say what was left. Under 160 characters,
    // so the deal page shows it whole (pipeline.html nice()).
    return json({ error: 'convert_conflict', message: cleared ? 'This deal couldn’t be linked to the customer just now, so nothing changed. Try Convert again in a moment.' : `This deal couldn’t be linked. Try Convert again.${LEFT_BEHIND}` }, 409, cors);
  }
  // Seam 1: a workspace they already had stays on the studio's list (idempotent; solo owners skip it)
  const managed = customerSiteId ? await linkAgencyPortfolio(principal, customerSiteId, email) : false;

  // 3) SERVICE-DELIVERY HANDOFF (Agency–Client Bridge): the authoritative project on THIS
  //    (agency) site for the customer, and the link that puts them on Customers with a
  //    profile. Idempotent (deal.created_project_id UNIQUE + bridge UNIQUE). Self-guard: a
  //    deal whose contact IS the studio itself must not bridge the studio to itself.
  const selfConvert = clientId === site.client_id;
  const handoff = selfConvert
    ? { project: null, done: true }
    : await handOff(site.id, deal, { clientId, customerSiteId, actor: actorOf(principal).actor, actorKind: actorOf(principal).actor_kind, targetDate, customerName: saved.created ? businessName : '' });
  if (!handoff.done) {
    // sales item 471: it said "is your customer, with their project" and they were on no list, and the deal had no Start
    // building left to press. All of it is taken back, as Add a customer does, and the button stays
    const now = await loadDeal(site.id, dealId).catch(() => null), made = String(now?.created_project_id || handoff.project?.id || '');
    const back = now && await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}&converted_client_id=eq.${clientId}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ converted_client_id: null, converted_site_id: null, converted_at: null, stage: deal.stage, created_project_id: deal.created_project_id || null }) }).catch(() => null);
    if (!back?.ok) return json({ error: 'write_failed', message: HALF_SAVED }, 502, cors);   // the same press finishes it: nothing of it is made twice
    const { undoDelete, LEFT_BEHIND } = await import('../lib/undo_left.ts');
    let cleared = true;
    if (UUID_RE.test(made) && made !== String(deal.created_project_id || '')) {
      cleared = await undoDelete(`presence_service_links?project_id=eq.${made}&agency_site_id=eq.${site.id}`, 'a link made by Start building');
      cleared = !!(await svc(`presence_projects?id=eq.${made}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ deleted_at: nowIso(), name: '' }) }).catch(() => null))?.ok && cleared;
    }
    if (saved.created) {
      await svc(`presence_contacts?site_id=eq.${site.id}&client_id=eq.${clientId}`, { method: 'PATCH', body: JSON.stringify({ client_id: contact?.client_id || null }) }).catch(() => {});
      cleared = await undoDelete(`clients?id=eq.${clientId}`, 'a customer record made by Start building') && cleared;
    }
    return json({ error: 'write_failed', message: cleared ? NOT_SAVED : `They aren’t your customer yet. Press Start building again.${LEFT_BEHIND}` }, 502, cors);
  }
  await settleConverted(site, principal, dealId, { clientId, siteId: customerSiteId, at: mine });
  if (site.client_id) { await clearNotice(site.client_id, 'deal_signed', `signed:${dealId}`); await clearNotice(site.client_id, 'deal_signed', `accepted:${dealId}`); await clearNoticePrefix(site.client_id, 'deal_followup', dealFollowupPeriodPrefix(dealId)); await clearNotice(site.client_id, 'deal_followup', dealFollowupLegacyPeriod(dealId)); } // the deal is a customer now — clear the "ready to convert" + stale "follow up on this deal" notices (weekly-bucketed → prefix clear + legacy key)

  return json({ data: { converted: true, client_id: clientId, ...(saved.created ? { name: businessName } : {}), site_id: customerSiteId, project_id: handoff.project?.id || null, target_date: handoff.project?.target_date || null, invited: false, managed, profile_url: `/crm.html?client_id=${clientId}`, portal_url: `${siteUrl()}/portal.html?studio=${site.id}` } }, 200, cors);
}

/** Builder item 615: the customer a won deal becomes, found or saved the way Add a customer saves
 *  one (item 241). First the deal's person, when they are already one of this studio's customers;
 *  then an account with their email that is this studio's, or the studio itself; someone else's
 *  account answers needs_acceptance. Else a new record with no owner, so nobody signs in to it
 *  until they are invited. A workspace they already have comes back; none is ever made here. */
async function customerForDeal(site: SiteRow, contactClientId: string | null, email: string, businessName: string): Promise<{ clientId?: string; siteId: string | null; created: boolean; error?: string; message?: string; status?: number }> {
  const workspaceOf = async (id: string): Promise<string | null> => mustRows<{ id: string }>(await svc(`presence_sites?client_id=eq.${id}&select=id&limit=1`), 'their website')[0]?.id || null;
  const ours = async (id: string) => id === site.client_id || await isCustomerOfStudio(site.id, id);
  if (contactClientId && UUID_RE.test(contactClientId) && await ours(contactClientId)) return { clientId: contactClientId, siteId: await workspaceOf(contactClientId), created: false };
  if (email) {
    const existing = await findClientByEmail(email);
    if (existing && !(await ours(existing.id))) return { siteId: null, created: false, error: 'needs_acceptance' };
    if (existing) return { clientId: existing.id, siteId: await workspaceOf(existing.id), created: false };
  }
  const id = crypto.randomUUID();   // ours, so one whose answer got lost can be taken back (sales item 471)
  const ci = await svc('clients', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ id, name: businessName, status: 'active' }) }).catch(() => ({ ok: false, status: 0, json: null, text: '' }));
  const made = ci.ok && Array.isArray(ci.json) && ci.json[0]?.id ? String(ci.json[0].id) : '';
  if (made) return { clientId: made, siteId: null, created: true };
  if (!ci.status || ci.status >= 500) await svc(`clients?id=eq.${id}`, { method: 'DELETE' }).catch(() => null);
  if (/23502|not-null/i.test(String(ci.text || ''))) return { siteId: null, created: false, error: 'needs_database_step', message: 'Saving a customer without setting them up needs one database step first.', status: 503 };
  return { siteId: null, created: false, error: 'client_failed', message: 'We couldn’t save the customer just now. Please try again.', status: 502 };
}

/** Re-send the welcome / sign-in email to an already-converted customer —
 *  the "they never got it / it expired" recovery. Reuses the ONE invite helper
 *  (sendCustomerInvite → a fresh magic link, set-password as the fallback), so a
 *  resend is byte-identical to the original. Only for a converted deal with an email on file;
 *  logged as an email activity on the deal timeline. Idempotent to re-tap. */
export async function handleSalesResendInvite(req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
  const deal = await loadDeal(site.id, dealId);
  if (!deal) return json({ error: 'not_found', message: 'That deal is no longer here.' }, 404, cors);
  if (!deal.converted_client_id) return json({ error: 'not_converted', message: 'Convert this deal to a customer first — then you can send the welcome email.' }, 409, cors);
  // Email lives on the deal's contact (same source convert used to provision).
  const contact = deal.contact_id ? rows(await svc(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${site.id}&select=email&limit=1`))[0] : null;
  const email = clean(contact?.email, 160).toLowerCase();
  if (!email || !validEmail(email)) return json({ error: 'no_email', message: 'This customer has no email on file, so there’s nothing to send. Add an email to their contact first.' }, 409, cors);
  // builder item 615: a customer saved at Convert has no sign-in yet, so their first welcome email is
  // Invite to their portal's (routes/customers.ts): their sign-in, the workspace the portal needs, the email
  const owner = rows(await svc(`clients?id=eq.${deal.converted_client_id}&select=email,contact_email,contact_id&limit=1`))[0];
  if (owner && !String(owner.email || owner.contact_email || '').trim() && !owner.contact_id) {
    const { handleCustomerInvite } = await import('./customers.ts');
    const r = await handleCustomerInvite(new Request(req.url, { method: 'POST', body: JSON.stringify({ email }) }), site, principal, String(deal.converted_client_id), cors);
    if (r.status !== 200) return r;
    const d = ((await r.json().catch(() => null)) || {}).data || {};
    if (!d.invited) return json({ error: 'send_failed', message: 'Their sign-in is ready, but the welcome email didn’t go out. Please try again in a moment.' }, 502, cors);
    await dealEvent(site.id, dealId, 'note', principal, { detail: { ...buildActivityDetail('email', `Portal invitation sent to ${email}`, nowIso()), via: 'app' } });
    return json({ data: { sent: true, email, invited: true } }, 200, cors);
  }
  const sent = await sendCustomerInvite(site.id, email, false);
  if (!sent) return json({ error: 'send_failed', message: 'We couldn’t send the welcome email just now — please try again in a moment.' }, 502, cors);
  // sales item 186 (live check, Nov 23): Studio OS wrote this line, so it says so (via 'app') and stays as it happened
  await dealEvent(site.id, dealId, 'note', principal, { detail: { ...buildActivityDetail('email', `Welcome email re-sent to ${email}`, nowIso()), via: 'app' } });
  return json({ data: { sent: true, email } }, 200, cors);
}

// ═══ SHARED PROVISIONING INTERNALS ═══════════════════════════════════════════
// The account + workspace provisioning that BOTH the deal→convert ceremony and
// the direct "Add a customer" path run — extracted so there is exactly ONE
// provisioner, never a parallel one. Placed after handleSalesConvert so the
// convert flow reads top-to-bottom; both callers reference these by name.

interface CustomerAccountResult {
  ok: boolean;
  error?: string; message?: string; httpStatus?: number;
  clientId?: string; siteId?: string; hosted?: boolean;
  isNewLogin: boolean;            // a login we just minted (needs a set-password invite)
  alreadyExisted: boolean;        // an account for this email already existed (reused, never duplicated)
  createdClient: boolean;         // WE inserted the clients row → safe to roll back
  createdAuthId: string | null;   // WE minted the auth login → safe to roll back
}

/** Resolve or create the customer's login + client record, then run the ONE
 *  idempotent provisioning path (entitlement + site + hosting + seeds + first-run).
 *  Reuses an existing account by email — NEVER duplicates a customer. Rolls back
 *  ONLY what it created if provisioning fails, so a partial run never lingers.
 *  Add a customer's 'provision' mode runs it; Convert no longer does (builder item 615). */
export async function provisionCustomerAccount(opts: {
  email: string; businessName: string; plan: PlanKey; actorEmail?: string | null;
  // S1: the studio asking. An account that already exists is only reused when it
  // is this studio's own (or the studio itself); otherwise → needs_acceptance,
  // before anything of theirs is provisioned, re-planned or linked.
  studioSiteId?: string; studioClientId?: string | null;
}): Promise<CustomerAccountResult> {
  const { email, businessName, plan } = opts;
  // Track what WE created for clean rollback. `createdClient` is NEVER set for a
  // REUSED existing customer, so rollback can never delete someone else's account.
  let clientId: string | null = null, createdAuthId: string | null = null;
  let createdClient = false, isNewLogin = false, alreadyExisted = false;
  const fail = (error: string, message: string, httpStatus = 502): CustomerAccountResult =>
    ({ ok: false, error, message, httpStatus, isNewLogin, alreadyExisted, createdClient, createdAuthId });

  if (email) {
    const unread = () => fail('client_failed', 'We couldn’t check whether they already have an account just now. Please try again in a moment.');   // sales item 471: never "nobody"
    const existing = await findClientByEmail(email).catch(() => undefined);
    if (existing === undefined) return unread();
    if (existing && opts.studioSiteId && existing.id !== opts.studioClientId && !(await isCustomerOfStudio(opts.studioSiteId, existing.id))) {
      return { ok: false, error: 'needs_acceptance', message: 'They already have a Studio OS account.', httpStatus: 409, isNewLogin, alreadyExisted: true, createdClient, createdAuthId };
    }
    if (existing) { clientId = existing.id; alreadyExisted = true; }  // reuse — never duplicate a customer
    else {
      const auth = await createAuthUser(email, crypto.randomUUID() + 'Aa1!');
      if ('id' in auth) {
        createdAuthId = auth.id;
        const chain = await createContactAndClient(auth.id, email, businessName);
        if ('error' in chain) { await deleteAuthUser(auth.id); return fail('client_failed', 'We couldn’t create the customer account — please try again.'); }
        clientId = chain.clientId; createdClient = true; isNewLogin = true;
      } else if (auth.error === 'account_exists') {                 // they already sign in; link a client by email if missing
        alreadyExisted = true;
        const again = await findClientByEmail(email).catch(() => undefined);
        if (again === undefined) return unread();
        clientId = again?.id || null;
        if (clientId && opts.studioSiteId && clientId !== opts.studioClientId && !(await isCustomerOfStudio(opts.studioSiteId, clientId))) {
          return { ok: false, error: 'needs_acceptance', message: 'They already have a Studio OS account.', httpStatus: 409, isNewLogin, alreadyExisted: true, createdClient, createdAuthId };
        }
        if (!clientId) { const ci = await svc('clients', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ name: businessName, email, contact_email: email, status: 'active' }) }); clientId = rows(ci)[0]?.id || null; if (clientId) createdClient = true; }
      } else { return fail('auth_failed', 'We couldn’t set up the customer’s login — please try again.'); }
    }
  } else {
    // no email → a studio-managed workspace (no self-serve login yet; invite later).
    // Builder list item 135: "+ New site" on Sites makes exactly this, and Invite
    // the owner (agency/sites.ts) gives it a login later. Until migration 0152 lets
    // clients.email be empty, the database refuses the row: say so plainly.
    const ci = await svc('clients', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ name: businessName, status: 'active' }) });
    clientId = rows(ci)[0]?.id || null; if (clientId) createdClient = true;
    if (!clientId && /23502|not-null/i.test(String(ci.text || ''))) return fail('needs_database_step', 'Making a site before its owner is invited needs one database step first.', 503);
  }
  if (!clientId) return fail('client_failed', 'We couldn’t create the customer account — please try again.');

  // reuse the ONE idempotent provisioning path (entitlement + site + hosting + seeds + first-run)
  const prov = await provisionForSignup({ clientId, businessName, plan, patch: { status: 'active' } as any, actorEmail: opts.actorEmail });
  if (!prov.ok) {
    const cleared = createdClient ? await undoCustomerAccount(clientId, createdAuthId) : true;   // roll back only what WE created (cascade drops site+entitlement); item 137: and its old contacts row
    const { LEFT_BEHIND } = await import('../lib/undo_left.ts');
    // Dec 19 2026: the step that stopped it, with Netlify's status at a hosting step ("hosting_create_failed 401"),
    // in place of one word for every failure; the person reads a plain sentence (commerce/provision.ts provisionWords)
    const msg = provisionWords(prov) + (cleared ? '' : LEFT_BEHIND);
    return { ok: false, error: provisionCode(prov), message: msg, httpStatus: 502, isNewLogin, alreadyExisted, createdClient, createdAuthId };
  }
  return { ok: true, clientId, siteId: prov.siteId, hosted: prov.hosted, isNewLogin, alreadyExisted, createdClient, createdAuthId };
}

/** Record the customer's OWN website address on a workspace we don't host.
 *
 *  Reuses presence_monitor_connections wholesale — the table 0031 already
 *  created for exactly this ("A Monitor site's link to the customer's existing
 *  website. Read-only forever"), with the same token/method shape
 *  handleMonitorConnect writes, so /monitor/connection, /monitor/verify, the
 *  readiness report and the evidence collector all pick it up unchanged and
 *  Eric can edit or disconnect it later from presence.html's Monitor card.
 *  No new column, no new table, no second source of truth for "their domain".
 *
 *  status stays 'pending': OUR ownership proof (meta tag / DNS TXT) is what
 *  gates observation of their pages. It deliberately does NOT gate Search
 *  Console, which does its own verification — Google answers 403/404 for a
 *  property the connected account doesn't own, so an unverified row can only
 *  ever fail closed.
 *
 *  Idempotent (site_id is the PK, on_conflict merge). Best-effort: a customer is
 *  still successfully added if this write fails. Returns the stored host. */
export async function recordExistingWebsite(
  siteId: string, plan: PlanKey, websiteUrl: string, principal: Principal, label: string,
): Promise<string | null> {
  try {
    if (!websiteUrl) return null;
    if (editionFor(plan) !== 'monitor') return null;   // we host it — there is no external site to record
    let url: URL;
    try {
      url = new URL(/^https?:\/\//i.test(websiteUrl) ? websiteUrl : `https://${websiteUrl}`);
      if (!/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) return null;
    } catch { return null; }
    const clean1 = `${url.protocol}//${url.host}/`;
    const token = 'dds-' + crypto.randomUUID().replace(/-/g, '').slice(0, 24);
    // create-only on the token/status: never re-issue a proof for a connection
    // that already exists (merge-duplicates would otherwise reset a verified one).
    const have = rows(await svc(`presence_monitor_connections?site_id=eq.${siteId}&select=site_id,domain&limit=1`))[0];
    if (have) return have.domain ? String(have.domain) : null;
    const w = await svc('presence_monitor_connections', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ site_id: siteId, url: clean1, domain: url.hostname, platform: 'custom', method: 'meta', token, status: 'pending', last_check_note: '' }),
    });
    if (!w.ok) return null;
    // item 239: on the customer's own site, as the studio working for them, the way the Monitor
    // card's own Connect records it (routes/monitor.ts); the studio's site refused a 'client' line
    await writeChangeEvent({ siteId, entityType: 'settings', entityId: null, action: 'update', summary: `Recorded the existing website ${url.hostname} (hosted elsewhere)`, principal: { ...principal, scope: { site_id: siteId, name: label } }, provenance: 'human', fields: ['monitor_connection'] });
    return url.hostname;
  } catch { return null; }
}

/** Seam 1: if the operator runs an AGENCY, add the customer to their managed
 *  portfolio (presence_agency_clients) so the Studio App can service them via
 *  scope-switching. Idempotent (site_id PK). Best-effort; solo owners skip it. */
async function linkAgencyPortfolio(principal: Principal, siteId: string | undefined, email: string): Promise<boolean> {
  try {
    if (!siteId || !principal.jwt) return false;
    const am = await studioMember(principal);
    if (!am) return false;
    // Final pass (Nov 8, S1): insert-only. The old merge-duplicates upsert on the
    // site_id key moved a site another studio managed into this one's portfolio.
    // Callers reach here only for a site this studio created or a customer who is
    // already this studio's (see customerConsent below).
    const c = await claimPortfolioSite(am.agency_id, siteId, email || am.email);
    return c === 'linked' || c === 'already';
  } catch { return false; } // portfolio link is best-effort
}

/** Builder item 487: the invitation's button. This studio's sign-in page with the client's email
 *  filled in; the address rides after the #, so it never reaches a server's log, and the page
 *  takes it out of the address bar once read. '' for a studio id that isn't one. Pure. */
export function inviteDoorUrl(base: string, studioSiteId: string, email: string): string {
  const id = String(studioSiteId || '').trim().toLowerCase();
  const to = String(email || '').trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) || !validEmail(to)) return '';
  return `${base}/portal.html?studio=${id}#email=${encodeURIComponent(to)}`;
}
/** Builder item 487: can the sign-in page email this address a code? Only when its sign-in exists
 *  and its email is confirmed (GoTrue sends an unconfirmed one nothing while new sign-ups are off).
 *  The admin list's filter over-matches, so the address must be the exact one. Never throws:
 *  false when it can't tell. */
export async function signInReady(email: string): Promise<boolean> {
  const want = String(email || '').trim().toLowerCase();
  const base = Deno.env.get('SUPABASE_URL') || '', key = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!want || !base || !key) return false;
  try {
    const r = await fetch(`${base}/auth/v1/admin/users?page=1&per_page=50&filter=${encodeURIComponent(want)}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    const j = r.ok ? await r.json().catch(() => null) : null;
    const list: Array<Record<string, unknown>> = Array.isArray(j?.users) ? j.users : Array.isArray(j) ? j : [];
    const user = list.find((u) => String(u?.email || '').trim().toLowerCase() === want);
    return !!user && emailConfirmed(user as { email_confirmed_at?: unknown });
  } catch { return false; }
}

/** The one-tap sign-in invite: a GoTrue magic link (invite for a new login,
 *  magiclink for an existing one — the same minter the reviewer invite uses, so
 *  a client and a reviewer get the same kind of door) that signs them straight
 *  in at the portal, which routes them to their client landing. No password to
 *  set; they can add one later from "Forgot your password?". If no magic link
 *  can be minted, a signed set-password link is the fallback; if neither can, the
 *  plain portal door (one-time code). Best-effort — never blocks the set-up.
 *
 *  Answers TRUE ONLY WHEN THE EMAIL LEFT (builder item 192). It used to send without
 *  waiting and answer true whatever happened, so "Invitation sent" showed for an
 *  address on the bounce list, with the mail service down, or with no mail key at
 *  all. Every caller hands the answer to its page as `invited`, and the pages
 *  already say "our email didn't go out, share their sign-in page" for false.
 *
 *  ON THE STUDIO'S BRAND, in the studio's voice — never the platform's. The
 *  client just signed with THEIR studio; a "welcome to Studio OS" from an
 *  unknown sender reads like phishing and breaks the same secrecy rule
 *  emailSalesDoc documents ("never the platform name"). `siteId` is the
 *  STUDIO's site (every caller holds it), so loadEmailBrand resolves the same
 *  name + accent the proposal/contract/invoice emails already wear. */
export async function sendCustomerInvite(siteId: string, email: string, _isNewLogin: boolean, opts: { firstName?: string } = {}): Promise<boolean> {
  if (!email) return false;
  const first = firstNameOf(opts.firstName || '');   // builder item 348: greeted by name when we know it
  // The app's pages (set-password, portal) live on the app's own address, not the main
  // site: davisdigitalstudio.com is Squarespace now, where these pages answer "not found"
  // (its forward to the app drops everything after the "?"). So the link uses appBase()
  // (_shared/app_url.ts): SITE_URL, which production sets to the app's address, else the
  // app's address itself (builder item 388). Whatever it is must also be on the Supabase
  // project's list of allowed redirect addresses, or a sign-in link lands on the project's
  // Site URL instead.
  const base = appBase();
  const brand = await loadEmailBrand(siteId).catch(() => EMAIL_BRAND_DEFAULT);
  // A studio that never filled its identity card resolves to the platform-default
  // brand name; the subject then stays bare rather than greeting the client from
  // a product they've never heard of.
  const studioName = brand.name !== EMAIL_BRAND_DEFAULT.name ? brand.name : '';
  // Converted customers are CLIENTS — they land in their client portal (client.html),
  // where they work WITH the studio (files, approvals, messages, invoices), NOT the
  // Studio OS operator surfaces. The magic link lands on the portal door, which asks
  // /portal/context and sends a client to their landing (client.html) — the same
  // leg the reviewer invite (lib/workspace.ts sendSiteInvite) takes. The set-
  // password fallback keeps ?next=/client.html (whitelisted in set-password.html's
  // NEXT_OK). Self-running workspaces are a different persona (self-serve signup).
  // Builder item 487: the button opens this studio's sign-in page with their email filled in
  // (inviteDoorUrl), where one tap emails them a code. It works any time: the one-use
  // sign-in link it replaces died within an hour or a day (a Supabase setting), though the studio
  // counts an invite good for 7 days. The door can only email a code to a sign-in that exists with
  // its email confirmed (new sign-ups are off, and an unconfirmed one is sent nothing), which every
  // invite path makes first (attachOwnerLogin, provisionCustomerAccount: email_confirm). A sign-in
  // that isn't ready keeps the one-use link, as before.
  const door = await signInReady(email) ? inviteDoorUrl(base, siteId, email) : '';
  const magic = door ? '' : await mintSignInLink(email, '/portal.html').catch(() => '');
  const link = door || magic ? '' : await generateSetPasswordLink(email, `${base}/set-password.html?next=/client.html`);
  const btnStyle = `display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none`;
  const cta = door
    ? `<p class="cta"><a href="${door}" style="${btnStyle}">Open your client portal →</a></p><p style="font-size:13px;color:#6b6478">The button opens your portal’s sign-in page with your email filled in. Tap “Email me a code” and type the code we send you. It works any time, with no password to remember.</p>`
    : magic
    // builder item 274 (Nov 22 review): the button works once, for a short while (a Supabase setting, see lib/workspace.ts sendInviteLink); the portal door below works any time
    ? `<p class="cta"><a href="${magic}" style="${btnStyle}">Sign in to your client portal →</a></p><p style="font-size:13px;color:#6b6478">No password to set — this button signs you straight in. It works once, for a short while. After that, open <a href="${base}/portal.html?studio=${siteId}" style="color:#6b6478">your portal’s sign-in page</a>, enter this email address, and we’ll email you a code. Want a password for next time? Use “Forgot your password?” on the sign-in page any time.</p>`
    : link
    ? `<p class="cta"><a href="${link}" style="${btnStyle}">Create your password &amp; sign in →</a></p>`
    : `<p class="cta"><a href="${base}/portal.html?studio=${siteId}" style="${btnStyle}">Sign in at your portal →</a></p><p style="font-size:13px;color:#6b6478">No password needed — we’ll email you a one-time code.</p>`;
  const { emailBand, emailPreheader } = await import('../lib/email_brand.ts');
  const left = await sendEmail(email, `Your client portal is ready${studioName ? ` — ${studioName}` : ''}`,
    emailPreheader('One place for your website, your project and your papers. Press the button to come in.') +
    emailBand(studioName ? 'Your client portal' : '', studioName ? `${studioName} invited you` : 'Your client portal') +   // item 348: the band has a title, never a bare "Welcome"
    `<p>${first ? `Hi ${first.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string))},` : 'Welcome,'} your client portal is ready. It’s the one place where we work together from here:</p>` +
    `<ul style="margin:8px 0;padding-left:20px">` + (await inviteParts(siteId, studioName)).map((li) => `<li>${li}</li>`).join('') + `</ul>` +
    cta +
    `<p style="font-size:13px;color:#6b6478">You can sign in any time at <a href="${base}/portal.html?studio=${siteId}">your portal</a>. If anything looks off, just reply to this email.</p>`,   // builder list item 59: the sign-in page shows the studio's name and logo
  brand, { critical: true, asBusiness: true, siteId, keep: 'sign_in' }).catch(() => false);   // login access = transactional; a message to the studio — their answer lands in the Inbox
  return left === true;
}

/** Builder 709 (review 05 #12): what the invite promises, from the parts this studio has on. The list
 *  promised messages, files and invoices whatever the studio had switched off. A failed read promises
 *  only the project, never a part that may be off. */
export async function inviteParts(studioSiteId: string, studioName: string): Promise<string[]> {
  const who = studioName ? studioName.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string)) : 'us';
  let off: string[] | null = null;
  try {
    const [{ readReservedJsonOrThrow, RESERVED_NAMES }, { normalizePortal }] = await Promise.all([import('../lib/reserved_store.ts'), import('../lib/portal_settings.ts')]);
    off = ((normalizePortal(await readReservedJsonOrThrow(studioSiteId, RESERVED_NAMES.portalSettings)).off) || []) as string[];
  } catch { off = null; }
  const on = (k: string) => !!off && !off.includes(k);
  return [
    'watch your project’s progress as it happens',
    ...(on('messages') ? [`send messages straight to ${who}`] : []),
    ...(on('files') ? ['share files and approve work'] : []),
    ...(on('invoices') ? ['see every invoice and payment in one place'] : []),
  ];
}

/** Form the Agency–Client Bridge for a customer that has NO originating deal (a
 *  direct add or a connect-by-email).
 *  Reuses the ONE frozen bridge path (ensureBridge + presence_customer_agency =
 *  one primary agency per customer) — never a parallel bridge. Idempotent: reuses
 *  an existing link for this customer under this studio instead of minting a second
 *  empty project. Returns which happened (bridged / already owned elsewhere). */
export async function bridgeCustomerToStudio(opts: {
  agencySiteId: string; clientId: string; customerSiteId: string | null; label: string;
  links?: Link[];   // builder 888: their links, when the caller read them before it changed anything ([] for a customer just made)
}): Promise<{ bridged: boolean; projectId: string | null; ownedElsewhere: boolean; restored?: { name: string; people_left: number; people_note: string } }> {
  const { agencySiteId, clientId, customerSiteId, label } = opts;
  // builder item 868: someone in Recently deleted comes back whole first, and their link is live before it is looked for, so two presses never make two projects
  const restored = await (await import('../lib/deleted_customer.ts')).bringBackDeleted(agencySiteId, clientId, customerSiteId);
  const links = (!restored && opts.links) || await linksForCustomer(clientId);   // stops when it can't be read (builder 888); read again when somebody has just come back
  const mine = links.find((l) => l.agency_site_id === agencySiteId);
  if (mine) return { bridged: true, projectId: mine.project_id, ownedElsewhere: false, ...(restored ? { restored } : {}) };   // reuse — no duplicate project
  if (links.length) return { bridged: false, projectId: null, ownedElsewhere: true };       // linked to a DIFFERENT agency already
  const ins = await svc('presence_projects', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: agencySiteId, client_id: clientId, name: String(label || 'New project').slice(0, 200), description: '', status: 'active', client_visible: true }) });
  const project = rows(ins)[0];
  if (!project) return { bridged: false, projectId: null, ownedElsewhere: false };
  const make = () => ensureBridge(agencySiteId, project.id, clientId, customerSiteId, null);
  let bridged = await make();
  if (bridged === 'failed') bridged = await make();   // sales item 471: once more, and one that couldn't be saved isn't another studio's customer
  if (bridged !== 'linked') { await svc(`presence_projects?id=eq.${project.id}`, { method: 'PATCH', body: JSON.stringify({ deleted_at: nowIso(), name: '' }) }).catch(() => {}); return { bridged: false, projectId: null, ownedElsewhere: bridged === 'elsewhere' }; } // customer belongs to another agency — drop our orphan
  return { bridged: true, projectId: project.id, ownedElsewhere: false };
}

/** Find-or-create the site-scoped CRM contact for (site, email), so the person is in
 *  the studio's contacts. Reuses the presence_contacts store's (site,email)
 *  uniqueness — no new table. */
// Phase 2 (one customer model): a contact belongs to the customer it became.
// presence_contacts.client_id (migration 0130) is set here on deal convert and
// on "Add a customer"; best-effort — a database without the column just keeps
// the two unlinked (the roster then shows company text, no record link).
export async function linkContactToCustomer(siteId: string, contactId: string | null | undefined, clientId: string | null | undefined): Promise<boolean> {
  if (!contactId || !clientId || !UUID_RE.test(String(contactId)) || !UUID_RE.test(String(clientId))) return true;
  try { return (await svc(`presence_contacts?id=eq.${contactId}&site_id=eq.${siteId}`, { method: 'PATCH', body: JSON.stringify({ client_id: clientId }) })).ok; } catch { return false; }   // best-effort: false when it wasn't saved
}
// …and the website enquiry that started it all is marked converted, so it leaves
// the queue and Today the same way a deal conversion does.
/** Builder item 808 (round ten): the Inbox's Make customer is the one box now, which saves (mode
 *  'save'), so the enquiry it came from leaves the queue the way the old set-up did, once the
 *  customer is really saved. Hands the answer back as it was. */
async function enquiryDone(siteId: string, submissionId: unknown, res: Response): Promise<Response> {
  if (res.status < 300) await markSubmissionConverted(siteId, submissionId);
  return res;
}
async function markSubmissionConverted(siteId: string, submissionId: unknown): Promise<void> {
  const id = String(submissionId || '');
  if (!UUID_RE.test(id)) return;
  try { await svc(`presence_form_submissions?id=eq.${id}&site_id=eq.${siteId}`, { method: 'PATCH', body: JSON.stringify({ status: 'converted' }) }); } catch { /* best-effort */ }
}

export async function ensureConnectContact(siteId: string, emailIn: string, name: string) {
  const email = normEmail(emailIn);   // K1: an enquiry's Jane@Example.com is the contact jane@example.com
  const existing = rows(await svc(`presence_contacts?site_id=eq.${siteId}&${emailMatch(email)}&deleted_at=is.null&select=id,notes&limit=1`))[0];
  if (existing) return existing;
  const ins = await svc('presence_contacts', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: siteId, name: name || '', email, notes: '' }) });
  // K6: an import adding the same new person twice at once — the second is them, not a failure
  if (!ins.ok && isUniqueViolation(ins)) return rows(await svc(`presence_contacts?site_id=eq.${siteId}&${emailMatch(email)}&deleted_at=is.null&select=id,notes&limit=1`))[0] || null;
  return rows(ins)[0] || null;
}

// ── An account that already exists is asked, not taken (final pass, Nov 8: S1) ──
// When the email belongs to an account that isn't already this studio's customer,
// nothing is provisioned, linked or bridged: the studio's request waits for the
// owner to accept it in their own workspace (routes/connect_requests.ts).
const NEEDS_ACCEPTANCE_LINE = 'They already have a Studio OS account, so they need to say yes first. They’ll see your request the next time they sign in.';
async function askToConnect(site: SiteRow, principal: Principal, email: string, name: string): Promise<boolean> {
  const am = principal.jwt ? await studioMember(principal).catch(() => null) : null;
  const ok = await requestConnection({ studioSiteId: site.id, agencyId: am?.agency_id || null, email, name, requestedBy: principal.email || principal.userId || '' });
  if (ok) {
    await ensureConnectContact(site.id, email, name).catch(() => null);   // they're in your contacts meanwhile
  }
  return ok;
}
const requestUnavailable = (cors: Record<string, string>) => json({ error: 'request_unavailable', message: 'We couldn’t send your request just now. Please try again in a little while.' }, 503, cors);

// ═══ ADD A CUSTOMER (direct — no sales ceremony) ═════════════════════════════
// The owner already has customers (people he's served for years). TWO paths, his
// choice (owner's words: "there should be two options"):
//   A) mode='provision' (default) — set them up NOW: reuse the SAME provisioning
//      internals (account + workspace + service-role entitlement + agency bridge +
//      set-password invite). Idempotent: an email that already has a workspace
//      returns a friendly "already set up", never a duplicate.
//   B) mode='connect' — record the email and email nobody (the Customers CSV import;
//      builder item 199 took "they'll sign up themselves" out of Add a customer). An
//      account that is already this studio's customer → bridge it NOW; someone else's
//      → ask (S1). No account → a contact in the studio's list, nothing more. NEVER
//      provisions a workspace, mints a login, or sends a set-password email.
// A SERVICE customer either way — active access, no Stripe subscription (billing
// stays the studio's own invoicing, P2-E).
export async function handleSalesAddCustomer(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const email = clean(b.email, 160).toLowerCase();
  const name = clean(b.name, 120);
  const phone = clean(b.phone, 40);
  const businessNameIn = clean(b.business_name, 120);
  // builder item 241: 'save' is Add a customer's (the customer and nothing else); 'connect' is the
  // Customers CSV import's (the person in the contacts); 'provision' sets them up now (Duplicate site)
  // The box sends 'connect' with save: true, which a server from before item 241 reads as connect
  // (a contact, nobody emailed) in the time between the pages going live and the deploy.
  // Round ten (review M1, builder item 808): a request that names no mode SAVES them. It defaulted to set them up now,
  // so an Inbox tab opened before the deploy (whose Make customer posted no mode) or any direct call made a workspace
  // and emailed a sign-in link with nothing ticked. Only a request that says 'provision' (+ New site's Duplicate,
  // sites.html) sets them up; 'connect' alone is the Customers CSV import's.
  const mode = b.mode === 'provision' ? 'provision' : b.mode === 'connect' && b.save !== true ? 'connect' : 'save';
  // builder item 868: someone in Recently deleted is asked about, never brought back by a spreadsheet's row (routes/customers.ts)
  const away = (email ? validEmail(email) : mode === 'save' && phone && name) ? await (await import('./customers.ts')).inRecentlyDeleted(site.id, { email, phone, name, business: businessNameIn, anyway: b.new_anyway === true }, cors) : null;
  if (away) return away;
  // sales item 150: a customer can be saved with a name and a phone and no email (a plumber who
  // gave a mobile number). Setting them up now (provision) still needs the address their sign-in
  // link goes to. The refusal no longer talks about an invitation that is not sent.
  if (!email || !validEmail(email)) {
    if (mode === 'save' && !email && phone && name) return enquiryDone(site.id, b.source_submission_id, await (await import('./customers.ts')).saveNewCustomer(site, { email: '', phone, name, businessName: businessNameIn, label: businessNameIn || name }, cors));
    if (mode === 'save') return json({ error: 'validation', message: phone ? 'Enter their name too, so you know who this is.' : 'Enter their email or phone number to save them.' }, 422, cors);
    return json({ error: 'validation', message: mode === 'connect' ? 'Enter their email address.' : 'Enter their email — that’s where their sign-in link goes.' }, 422, cors);
  }
  const businessName = businessNameIn || name || (email.split('@')[0] || 'New customer');
  const portalUrl = `${siteUrl()}/portal.html?studio=${site.id}`;   // builder list item 59: the sign-in page shows this studio's name and logo

  // ── B) CONNECT BY EMAIL — record intent; provision NOTHING ──────────────────
  //    (and SAVE, builder item 241: the same for an account that already exists)
  if (mode === 'connect' || mode === 'save') {
    const existing = await findClientByEmail(email);
    if (existing && existing.id !== site.client_id && !(await isCustomerOfStudio(site.id, existing.id))) {
      // S1: someone else's account — ask, don't take
      if (!(await askToConnect(site, principal, email, businessName))) return requestUnavailable(cors);
      return json({ data: { mode, requested: true, pending: true, connected: false, email, message: NEEDS_ACCEPTANCE_LINE } }, 200, cors);
    }
    if (existing) {
      // Already this studio's customer → (re)connect: idempotent, nothing taken.
      const clientId = existing.id;
      await (await import('../lib/deleted_customer.ts')).bringBackDeleted(site.id, clientId);   // builder item 868: deleted over 30 days ago and not let go yet: back first, so the contact found below is the one they had
      const customerSite = rows(await svc(`presence_sites?client_id=eq.${clientId}&select=id&limit=1`))[0];
      const managed = await linkAgencyPortfolio(principal, customerSite?.id, email);
      // Sales item 377: Add a customer with another customer's sign-in email says "nothing new was made", and it added the
      // person typed to that customer's people. Someone already in the contacts is linked; nobody new is made.
      if (mode === 'save' && existing.name) {
        const had = rows(await svc(`presence_contacts?site_id=eq.${site.id}&${emailMatch(email)}&deleted_at=is.null&select=id&limit=1`))[0];
        if (had) await linkContactToCustomer(site.id, had.id, clientId);
      } else {
        const ct = await ensureConnectContact(site.id, email, name);   // record them in the CRM
        await linkContactToCustomer(site.id, ct?.id, clientId);
      }
      await markSubmissionConverted(site.id, b.source_submission_id);
      let projectId: string | null = null, bridged = false, ownedElsewhere = false;
      if (clientId !== site.client_id) {   // self-guard: never bridge the studio to itself
        const r = await bridgeCustomerToStudio({ agencySiteId: site.id, clientId, customerSiteId: customerSite?.id || null, label: businessName });
        projectId = r.projectId; bridged = r.bridged; ownedElsewhere = r.ownedElsewhere;
        if (!bridged && !ownedElsewhere) return json({ error: 'write_failed', message: 'We couldn’t put them on Customers just now. Please try again.' }, 502, cors);   // sales item 471: it said "Connected"
      }
      // sales item 268: the answer names whose email it is, so Add a customer never opens another
      // customer's profile without saying so
      return json({ data: { mode, connected: true, created: false, client_id: clientId, name: existing.name || '', site_id: customerSite?.id || null, project_id: projectId, managed, bridged, owned_elsewhere: ownedElsewhere, portal_url: portalUrl, message: 'Connected to their workspace.' } }, 200, cors);
    }
    // builder item 241: Add a customer saves the customer and nothing else (routes/customers.ts)
    if (mode === 'save') return enquiryDone(site.id, b.source_submission_id, await (await import('./customers.ts')).saveNewCustomer(site, { email, phone, name, businessName: businessNameIn, label: businessName }, cors));
    // No account yet → they're saved to the studio's contacts, and nothing else happens.
    // Nobody signs up by themselves (builder item 199), so the studio sets them up from
    // Add a customer when it's ready; no marker waits for a sign-up.
    const contact = await ensureConnectContact(site.id, email, name);
    return json({ data: { mode: 'connect', pending: true, connected: false, email, contact_id: contact?.id || null, message: `Saved ${email} to your contacts. Set them up from Add a customer when you’re ready.` } }, 200, cors);
  }

  // ── A) SET THEM UP NOW (existing behavior) ──────────────────────────────────
  // item 198: a full plan is refused before anything is made (Home, Customers and
  // Contacts all add here; the same rule as + New site)
  const fullAt = await fullPlanFor(principal, email);
  if (fullAt) return json({ error: 'client_limit', message: roomFullMessage(fullAt.limit, 'add'), room: { ...fullAt, full: true } }, 409, cors);
  const plan = pickPlan(b.edition);   // "what they get" (default presence); reuse the convert whitelist
  const existingWebsite = clean(b.website_url, 200);   // their OWN site, when we don't host it

  const acct = await provisionCustomerAccount({ email, businessName, plan, actorEmail: principal.email, studioSiteId: site.id, studioClientId: site.client_id });
  if (acct.error === 'needs_acceptance') {
    if (!(await askToConnect(site, principal, email, businessName))) return requestUnavailable(cors);
    return json({ data: { already_exists: true, requested: true, created: false, message: NEEDS_ACCEPTANCE_LINE } }, 200, cors);
  }
  if (!acct.ok || !acct.clientId) return json({ error: acct.error || 'provision_incomplete', message: acct.message || 'We couldn’t set up the customer’s account — please try again.' }, acct.httpStatus || 502, cors);
  const clientId = acct.clientId;

  // managed portfolio (Seam 1) + agency bridge (one primary agency per customer).
  const managed = await linkAgencyPortfolio(principal, acct.siteId, email);

  // Not every customer is a greenfield build. When the plan says we DON'T host
  // their website (a monitor-edition workspace — 0031: "observing the customer's
  // EXISTING external website"), record where that website actually is. This is
  // the one fact everything downstream needs: Search Console reports on a
  // verified DOMAIN property regardless of who serves the pages, so with the
  // address on file their established search presence syncs immediately — and
  // without it the analytics board can only say "we don't know where their site
  // is", which is what it now says instead of "publish it first".
  const externalDomain = acct.siteId ? await recordExistingWebsite(acct.siteId, plan, existingWebsite, principal, businessName) : null;

  // Agency–Client Bridge via the shared helper (ensureBridge — one primary agency
  // per customer; idempotent; reuses an existing link; refuses a customer owned by
  // another agency). Self-guard: never bridge the studio to itself.
  let projectId: string | null = null, bridged = false, ownedElsewhere = false;
  if (clientId !== site.client_id) {
    const r = await bridgeCustomerToStudio({ agencySiteId: site.id, clientId, customerSiteId: acct.siteId || null, label: businessName, ...(acct.createdClient ? { links: [] } : {}) });
    projectId = r.projectId; bridged = r.bridged; ownedElsewhere = r.ownedElsewhere;
  }

  // Phase 2: the person is a contact who belongs to this customer, and the
  // enquiry that started it (when one did) is converted.
  { const ct = await ensureConnectContact(site.id, email, name); await linkContactToCustomer(site.id, ct?.id, clientId); await markSubmissionConverted(site.id, b.source_submission_id); }

  // Already had a workspace → friendly "they're already set up" (with a link), no
  // duplicate, no fresh invite (they already have access).
  if (acct.alreadyExisted) {
    return json({ data: { already_exists: true, created: false, client_id: clientId, site_id: acct.siteId, project_id: projectId, managed, external_domain: externalDomain, portal_url: portalUrl, message: 'They already have a workspace — nothing was duplicated.' } }, 200, cors);
  }
  const invited = await sendCustomerInvite(site.id, email, acct.isNewLogin);
  return json({ data: { created: true, client_id: clientId, site_id: acct.siteId, project_id: projectId, hosted: acct.hosted, invited, managed, bridged, owned_elsewhere: ownedElsewhere, plan, external_domain: externalDomain, portal_url: portalUrl } }, 201, cors);
}
