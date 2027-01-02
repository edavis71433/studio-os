// ═══ THE DOCUMENTS PAGE (sales item 180, Nov 22 2026 review) ═════════════════
//   GET  /sales/documents?today=YYYY-MM-DD   every proposal, estimate and agreement, newest first
//   POST /sales/documents/remind {kind, id}  a reminder with the client's link: one, then one more
//                                             a week later at the soonest (sales item 218)
// "Which proposals are still out?" meant opening deals one by one. This page lists every
// document with its customer, amount and where it stands, in one word (docState), so the page's
// chips (Out, Opened, Accepted, Signed, Expired) are filters over that word. Remind sends the
// client a reminder in its own words (remindCopy: when it went out, how long it's good for) with
// the link they already have (the deal's one link for a proposal or an agreement, the estimate's
// own link). Two at most, a week apart: the guard rides the write (remind_count=eq.<what it was>).
// Studio-gated and site-scoped like every authed /sales/* route.
//
// Sales item 218 (Nov 29 2026 review): an agreement replaced by a newer or a signed one read
// "Out" with a Remind button, and one press would have emailed a client a link to sign what
// they had already signed. A sent proposal or agreement is Replaced when it is no longer what
// the deal's one link shows (replacedBy), and Replaced is never reminded, by hand or by the
// automatic "Still there for you" (autoRemindOk, which that sweep asks first).
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { splitLineItems, proposalTotals, callerToday, acceptedValueCents } from '../lib/sales_lifecycle.ts';
import { linesWithPlan } from '../lib/proposal_page.ts';   // sales item 329: a page's plan
import { sendEmail, type SendResult } from '../commerce/account.ts';
import { cameOf, tag } from '../lib/reminder_once.ts';   // sales item 422
import { loadEmailBrand, EMAIL_BRAND_DEFAULT, emailBand } from '../lib/email_brand.ts';
import { signedOn } from '../lib/signed_time.ts';
import { localClock, studioZone, STUDIO_DEFAULT_TZ } from '../lib/studio_clock.ts';
import { flowLink, dealEvent, docLinkFor } from './sales.ts';
import { estimateLink } from './estimates.ts';

const rows = (r: { json?: unknown } | null | undefined) => (Array.isArray((r as any)?.json) ? (r as any).json : []) as any[];
const nowIso = () => new Date().toISOString();
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
const DAY_MS = 86400_000;
export const DOCS_MAX = 1000;   // per kind; past it `partial` says the list is the newest only
/** Sales item 218: Remind by hand goes twice at most, the second a week after the first. */
export const REMIND_MAX = 2;
export const REMIND_GAP_DAYS = 7;

export type DocKind = 'proposal' | 'estimate' | 'contract';
export type DocState = 'draft' | 'out' | 'opened' | 'accepted' | 'signed' | 'expired' | 'declined' | 'withdrawn' | 'replaced';
/** Why a document reads Replaced: a newer version of it ('version', a proposal's or estimate's own
 *  mark), another agreement on the deal signed ('signed'), another proposal accepted ('accepted'),
 *  or a newer one sent ('newer'). */
export type ReplacedBy = 'version' | 'signed' | 'accepted' | 'newer';

/** Sales item 218: is this sent proposal or agreement still the one the client's link shows?
 *  The deal's one link shows its signed agreement, else its newest one out (flowDocuments in
 *  sales.ts). A proposal's own link opens it (sales item 320, linkedProposal), unless a proposal
 *  sent, accepted or declined after it replaced it. Any other one still marked sent was replaced. A newer draft replaces nothing: the client still holds the old
 *  one. An estimate has its own link, so only its own version mark replaces it. `sameDeal` is the
 *  deal's live documents of the same kind (this one may be among them). Pure. */
export function replacedBy(kind: DocKind, d: Record<string, unknown>, sameDeal: Array<Record<string, unknown>> = []): ReplacedBy | null {
  if (String(d?.status || '') !== 'sent') return null;
  if (kind !== 'contract' && splitLineItems(d?.line_items).meta.superseded_by) return 'version';
  if (kind === 'estimate') return null;
  const id = String(d?.id || ''), deal = String(d?.deal_id || ''), made = String(d?.created_at || '');
  const others = (Array.isArray(sameDeal) ? sameDeal : []).filter((o) => !!o && typeof o === 'object'
    && String(o.id || '') !== id && String(o.deal_id || '') === deal && !o.deleted_at
    && !(kind === 'proposal' && splitLineItems(o.line_items).meta.superseded_by));
  const newer = (o: Record<string, unknown>) => !!made && String(o.created_at || '') > made;
  if (kind === 'contract') {
    // Dec 13 2026 review, 04 #1: only one signed AFTER this one was made replaces it. One signed before it is
    // for earlier work (sales item 330: a new proposal on the deal brings its own agreement), and that
    // new agreement is the one to sign, not a Replaced one
    if (others.some((o) => o.status === 'signed' && newer(o))) return 'signed';
    if (others.some((o) => o.status === 'sent' && newer(o))) return 'newer';
    return null;
  }
  // sales item 320: an accepted one replaces only a proposal sent before it. One sent after it is new
  // work, and its own link opens it (lib/sales_lifecycle.ts linkedProposal), so it is still out.
  if (others.some((o) => o.status === 'accepted' && newer(o))) return 'accepted';
  if (others.some((o) => (o.status === 'sent' || o.status === 'declined') && newer(o))) return 'newer';
  return null;
}

/** Where one document stands, in one word. Out and Opened are both still waiting on the client
 *  (Opened: they've looked); a proposal or an estimate past its date is Expired; one a newer
 *  version, a newer one or a signed one replaced is Replaced (`replaced`, from replacedBy); one
 *  the studio took back is Withdrawn (an agreement's 'voided'). Pure. */
export function docState(kind: DocKind, d: Record<string, unknown>, nowIsoStr: string, replaced: ReplacedBy | null = null): DocState {
  const s = String(d?.status || 'draft');
  if (s === 'draft') return 'draft';
  if (s === 'withdrawn' || (kind === 'contract' && s === 'voided')) return 'withdrawn';
  if (kind !== 'contract' && splitLineItems(d?.line_items).meta.superseded_by) return 'replaced';
  if (replaced && s === 'sent') return 'replaced';
  if (s === 'accepted' || s === 'approved') return 'accepted';
  if (s === 'signed') return 'signed';
  if (s === 'declined') return 'declined';
  if (kind !== 'contract' && d?.expires_at && String(d.expires_at) < nowIsoStr) return 'expired';
  return d?.first_viewed_at ? 'opened' : 'out';
}

/** How many reminders went by hand. A document reminded before remind_count was kept (0301)
 *  has only reminded_at, which counts as one. Pure. */
export function remindCount(d: Record<string, unknown>): number {
  return Math.max(Math.trunc(Number(d?.remind_count) || 0), d?.reminded_at ? 1 : 0);
}
/** When the second reminder may go: a week after the first. Null before the first (one may go
 *  now) and after the second (none more). Pure. */
export function nextRemindAt(d: Record<string, unknown>): string | null {
  if (remindCount(d) !== 1) return null;
  const at = Date.parse(String(d?.reminded_at || ''));
  return Number.isFinite(at) ? new Date(at + REMIND_GAP_DAYS * DAY_MS).toISOString() : null;
}
/** May Remind go for this one now? Only while it waits on the client and is still the one their
 *  link shows, never on a deal closed as Not a fit (sales item 217: its links say it's closed),
 *  and at most twice, a week apart (sales item 218). Pure. */
export function canRemind(kind: DocKind, d: Record<string, unknown>, nowIsoStr: string, dealStage?: unknown, replaced: ReplacedBy | null = null): boolean {
  const st = docState(kind, d, nowIsoStr, replaced);
  if (!(st === 'out' || st === 'opened') || dealStage === 'lost') return false;
  const n = remindCount(d);
  if (n === 0) return true;
  if (n >= REMIND_MAX) return false;
  const next = nextRemindAt(d);
  return !!next && next <= nowIsoStr;
}

/** "November 20" on the studio's own calendar. Pure. */
export function dayIn(iso: unknown, tz?: string | null): string {
  const t = Date.parse(String(iso || ''));
  if (!Number.isFinite(t)) return '';
  const fmt = (zone: string) => new Intl.DateTimeFormat('en-US', { timeZone: zone, month: 'long', day: 'numeric' }).format(new Date(t));
  try { return fmt(String(tz || '') || STUDIO_DEFAULT_TZ); } catch { return fmt(STUDIO_DEFAULT_TZ); }
}
/** Whole days from the studio's today to the day `iso` falls on, on its own calendar. Pure. */
export function daysUntil(iso: unknown, nowMs: number, tz?: string | null): number | null {
  const t = Date.parse(String(iso || ''));
  if (!Number.isFinite(t)) return null;
  const dayNo = (ms: number) => { const y = localClock(tz || null, ms).ymd; return Date.UTC(+y.slice(0, 4), +y.slice(5, 7) - 1, +y.slice(8, 10)) / DAY_MS; };
  return Math.round(dayNo(t) - dayNo(nowMs));
}

/** Sales item 218: Remind's own words. The first email said "Your proposal is ready to review";
 *  a reminder says it is one, when the document went out and, for a proposal or an estimate, how
 *  long it is still good for, on the studio's calendar. An agreement has no end date, so it says
 *  none. The second (`nth` 2) checks in rather than repeating the first. Pure. */
export function remindCopy(kind: DocKind, o: { title?: unknown; studio?: string | null; sentAt?: unknown; expiresAt?: unknown; nth: number; tz?: string | null; nowMs: number }): { subject: string; kicker: string; line: string; label: string } {
  const what = kind === 'contract' ? 'agreement' : kind;
  const title = String(o.title || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  const who = String(o.studio || '').trim();
  const sent = dayIn(o.sentAt, o.tz);
  const second = Number(o.nth) >= 2;
  const a = kind === 'estimate' ? 'an' : 'a';
  // who sent it, and when: "Blue Finch Studio sent you a proposal on November 20"
  const from = `${who ? esc(who) : 'We'} sent you ${kind === 'contract' ? 'an agreement to sign' : `${a} ${what}`}${sent ? ` on ${esc(sent)}` : ''}`;
  let left = '';
  if (kind !== 'contract') {
    const n = daysUntil(o.expiresAt, o.nowMs, o.tz), until = dayIn(o.expiresAt, o.tz);
    if (n !== null && until) left = n <= 0 ? ' It runs out today.' : n === 1 ? ` It’s good until tomorrow, ${esc(until)}.` : ` It’s good for ${n} more days, until ${esc(until)}.`;
  }
  const end = kind === 'contract' ? ' Nothing is final until you sign.' : kind === 'estimate' ? ' You can approve it, or say not now, on the page. Nothing is charged.' : ' Nothing is final until you accept.';
  const line = second
    ? `Just checking in. ${from}, and it’s still waiting for you.${left}${end}`
    : `A quick reminder: ${from}, and it’s still here for you.${left}${end}`;
  const subject = `${second ? 'Still waiting for you' : 'A reminder'}: ${title || `your ${what}`}`;
  const label = kind === 'contract' ? 'Review and sign' : kind === 'estimate' ? 'See the estimate' : 'Review the proposal';
  return { subject, kicker: 'Reminder', line, label };
}

/** Send Remind's email. 'no_email' when the deal has nobody to send to; 'failed' when the
 *  sending service didn't take it; 'unsure' when it gave no clear answer, so it may have gone
 *  (sales item 422). Not kept for a later retry: a reminder that waits could land
 *  after they have answered, so a failed one simply isn't spent and Remind can be pressed again. */
async function emailReminder(siteId: string, dealId: string, kind: DocKind, url: string | null, d: Record<string, unknown>, nth: number): Promise<'sent' | 'no_email' | 'failed' | 'unsure'> {
  if (!url || !UUID_RE.test(dealId)) return 'failed';
  try {
    // sales item 480: a question that got no answer is never "no email": nothing goes, and the reminder isn't used up
    const { askTwice } = await import('../lib/their_answer.ts');
    const deal = await askTwice(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&select=contact_id&limit=1`), who = rows(deal)[0]?.contact_id;
    const person = who ? await askTwice(`presence_contacts?id=eq.${who}&site_id=eq.${siteId}&select=email&limit=1`) : deal;
    if (!deal?.ok || !person?.ok) return 'failed';
    const email = who ? String(rows(person)[0]?.email || '') : '';
    if (!email) return 'no_email';
    const [brand, tz] = await Promise.all([loadEmailBrand(siteId), studioZone(siteId)]);
    if (brand.unread) return 'failed';
    const copy = remindCopy(kind, { title: d.title, studio: brand.name !== EMAIL_BRAND_DEFAULT.name ? brand.name : null, sentAt: d.sent_at, expiresAt: d.expires_at, nth, tz, nowMs: Date.now() });
    const btn = `<a href="${url}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">${copy.label}</a>`;
    const reply = '<p style="color:#6b6478;font-size:14px;margin-top:14px">Have a question? Just reply to this email.</p>';
    // a document they are waiting on, sent because the studio pressed Remind: like the first email
    const result: SendResult = {};
    const ok = await sendEmail(email, copy.subject, `${emailBand(copy.kicker, copy.subject)}<p>${copy.line}</p><p class="cta">${btn}</p>${reply}`, brand, { critical: true, asBusiness: true, siteId, result, key: `docremind-${d.id}-${nth}-${tag(email)}` });
    const came = cameOf(ok, result);
    return came === 'sent' || came === 'unsure' ? came : 'failed';
  } catch { return 'failed'; }
}

const COLS: Record<DocKind, string> = {
  proposal: 'id,deal_id,title,line_items,status,version,sent_at,first_viewed_at,expires_at,decided_at,created_at,reminded_at,remind_count,page_price:page->price',   // sales item 329: the page's price, for its plan
  estimate: 'id,deal_id,title,line_items,status,sent_at,first_viewed_at,expires_at,decided_at,created_at,reminded_at,remind_count',
  contract: 'id,deal_id,title,status,sent_at,first_viewed_at,signed_at,signer_name,created_at,reminded_at,remind_count',
};
const TABLE: Record<DocKind, string> = { proposal: 'presence_proposals', estimate: 'presence_estimates', contract: 'presence_contracts' };

/** Sales item 218: may the automatic "Still there for you" reminder (commerce/lifecycle.ts
 *  runSalesDocReminders) go for this one? Not once the studio reminded them by hand, and not
 *  for one a newer or a signed one replaced. A failed read says no: the sweep tries again on its
 *  next run, and nothing wrong goes out meanwhile. */
export async function autoRemindOk(kind: DocKind, doc: { id: string; site_id: string; deal_id: string }): Promise<boolean> {
  if (!UUID_RE.test(String(doc?.deal_id || '')) || !UUID_RE.test(String(doc?.site_id || ''))) return false;
  const r = await svc(`${TABLE[kind]}?deal_id=eq.${doc.deal_id}&site_id=eq.${doc.site_id}&deleted_at=is.null&select=${COLS[kind]}&limit=50`).catch(() => null);
  if (!r || !r.ok) return false;
  const sameDeal = rows(r), me = sameDeal.find((x) => String(x.id) === String(doc.id));
  if (!me || me.status !== 'sent') return false;
  return remindCount(me) === 0 && !replacedBy(kind, me, sameDeal);
}

export async function handleDocumentsList(req: Request, site: SiteRow, cors: Record<string, string>): Promise<Response> {
  const today = callerToday(new URL(req.url).searchParams.get('today'), nowIso());
  const read = (k: DocKind) => svc(`${TABLE[k]}?site_id=eq.${site.id}&deleted_at=is.null&select=${COLS[k]}&order=created_at.desc&limit=${DOCS_MAX}`);
  const [p, e, c, tz, back] = await Promise.all([read('proposal'), read('estimate'), read('contract'), studioZone(site.id).catch(() => ''), import('../lib/came_back_marks.ts').then((m) => m.cameBackMarks(site.id)).catch(() => null)]);   // tz: the day an agreement was signed is the studio's
  if (!p.ok || !c.ok) return json({ error: 'read_failed', message: 'Your documents couldn’t load just now.' }, 502, cors);
  // sales item 329: a page proposal's lines with the plan its starting package is paid by (a page saved before the fix kept none)
  const props = rows(p).map((x: any) => ({ ...x, line_items: linesWithPlan(x) })), ests = e.ok ? rows(e) : [], cons = rows(c);   // estimates: [] if that read fails, as the deal page does
  const dealIds = [...new Set([...props, ...ests, ...cons].map((x) => String(x.deal_id || '')).filter((x) => UUID_RE.test(x)))];
  const chunks: string[][] = []; for (let i = 0; i < dealIds.length; i += 100) chunks.push(dealIds.slice(i, i + 100));
  const deals = (await Promise.all(chunks.map((ids) => svc(`presence_deals?id=in.(${ids.join(',')})&site_id=eq.${site.id}&select=id,title,contact_id,stage,expected_value_cents,deleted_at`).then(rows).catch(() => [] as any[])))).flat();
  const contactIds = [...new Set(deals.map((d: any) => String(d.contact_id || '')).filter((x: string) => UUID_RE.test(x)))];
  const cchunks: string[][] = []; for (let i = 0; i < contactIds.length; i += 100) cchunks.push(contactIds.slice(i, i + 100));
  const people = (await Promise.all(cchunks.map((ids) => svc(`presence_contacts?id=in.(${ids.join(',')})&site_id=eq.${site.id}&select=id,name,company`).then(rows).catch(() => [] as any[])))).flat();
  const dealBy = new Map(deals.map((d: any) => [String(d.id), d])), personBy = new Map(people.map((x: any) => [String(x.id), x]));
  // sales item 218: each deal's documents of a kind, so a replaced one can be told from the current one
  const byDeal = (list: any[]) => { const m = new Map<string, any[]>(); for (const x of list) { const k = String(x.deal_id || ''); if (!m.has(k)) m.set(k, []); m.get(k)!.push(x); } return m; };
  const sameDeal: Record<DocKind, Map<string, any[]>> = { proposal: byDeal(props), estimate: byDeal(ests), contract: byDeal(cons) };
  // an agreement carries no price of its own: the deal's accepted proposal, else its open one, else the deal's value
  // sales item 329: and its plan, so an agreement for a plan priced only by the month reads "$19.99 a month", never $0
  const priceOf = (dealId: string): { cents: number; plan: { cents: number; every: 'month' | 'year' } | null; value_cents: number | null } => {
    const mine = props.filter((x) => String(x.deal_id) === dealId && !splitLineItems(x.line_items).meta.superseded_by);
    const pick = mine.find((x) => x.status === 'accepted') || mine.find((x) => x.status === 'sent');
    if (!pick) return { cents: Math.max(0, Number(dealBy.get(dealId)?.expected_value_cents) || 0), plan: null, value_cents: null };
    const v = acceptedValueCents(pick.line_items);
    return { cents: proposalTotals(pick.line_items).total_cents, plan: v.plan, value_cents: v.plan ? v.value_cents : null };
  };
  const now = nowIso();
  const one = (kind: DocKind, x: any) => {
    const d = dealBy.get(String(x.deal_id || '')), who = d ? personBy.get(String(d.contact_id || '')) : null;
    const replaced = replacedBy(kind, x, sameDeal[kind].get(String(x.deal_id || '')) || []);
    const state = docState(kind, x, now, replaced);
    // Dec 13 2026 review, 04 #8: a proposal priced only by the month read $0 here (PR 694 fixed the
    // client's page and the deal). It carries its plan, and value_cents is what an accept makes the
    // deal's value (its one-time total plus the plan's first year), as Home's Won this month counts it
    const v = kind === 'proposal' ? acceptedValueCents(x.line_items) : null;
    const price = kind === 'contract' ? priceOf(String(x.deal_id || '')) : null;
    return {
      kind, id: x.id, deal_id: x.deal_id, deal_title: String(d?.title || ''), deal_gone: !d || !!d.deleted_at,
      title: String(x.title || (kind === 'contract' ? 'Agreement' : kind === 'estimate' ? 'Estimate' : 'Proposal')), version: Number(x.version) || 1,
      business: String(who?.company || ''), person: String(who?.name || ''),
      amount_cents: price ? price.cents : proposalTotals(x.line_items).total_cents,
      plan: v ? v.plan : price ? price.plan : null, value_cents: v ? v.value_cents : price ? price.value_cents : null,
      state, replaced_by: state === 'replaced' ? (replaced || 'version') : null,
      ...(state === 'out' && back?.has(`${String(x.deal_id || '').toLowerCase()}:${kind}`) ? { came_back: true } : {}),   // sales item 598: its email came back
      sent_at: x.sent_at || null, opened_at: x.first_viewed_at || null, expires_at: x.expires_at || null,
      decided_at: x.decided_at || x.signed_at || null, ...(x.signed_at ? { signed_on: signedOn(x.signed_at, tz) } : {}), created_at: x.created_at,
      reminded_at: x.reminded_at || null, remind_count: remindCount(x), next_remind_at: (state === 'out' || state === 'opened') ? nextRemindAt(x) : null,
      can_remind: canRemind(kind, x, now, d?.stage, replaced),
      view_url: null as string | null,   // sales item 241: filled below
    };
  };
  const items = [...props.map((x) => one('proposal', x)), ...ests.map((x) => one('estimate', x)), ...cons.map((x) => one('contract', x))]
    .filter((x) => !x.deal_gone)
    .sort((a, b) => String(b.sent_at || b.created_at || '').localeCompare(String(a.sent_at || a.created_at || '')));
  // Sales item 241: a row opens the document as the client sees it (the branded copy their email links
  // to, which marks nothing opened), not the deal. A draft nobody sent has no client copy yet.
  await Promise.all(items.map(async (x) => { if (x.state !== 'draft') x.view_url = await docLinkFor(x.kind, String(x.id), site.id).catch(() => null); }));
  return json({ data: { items, today, partial: props.length >= DOCS_MAX || ests.length >= DOCS_MAX || cons.length >= DOCS_MAX } }, 200, cors);
}

const REPLACED_WORDS: Record<ReplacedBy, string> = {
  version: 'A newer version replaced this one, so there’s nothing to remind them of.',
  signed: 'Another agreement on this deal is signed, so there’s nothing to remind them of.',
  accepted: 'They accepted another proposal on this deal, so there’s nothing to remind them of.',
  newer: 'A newer one went out after this, so there’s nothing to remind them of. Their link shows the newer one.',
};

// ═══ REMIND: one, then one more a week later ═══
export async function handleDocumentRemind(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const kind = (['proposal', 'estimate', 'contract'] as const).find((k) => k === b.kind);
  const id = String(b.id || '');
  if (!kind || !UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  // sales item 480: a question that got no answer is asked once more, and is never "it isn't here", nor "that deal is open"
  const { askTwice, saveTheirs } = await import('../lib/their_answer.ts');
  const unchecked = () => json({ error: 'unavailable', message: 'We couldn’t check this document just now. Nothing was sent. Try again.' }, 503, cors);
  const dq = await askTwice(`${TABLE[kind]}?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=${COLS[kind]}&limit=1`), d = rows(dq)[0];
  if (!dq?.ok) return unchecked();
  if (!d) return json({ error: 'not_found', message: 'That document isn’t here.' }, 404, cors);
  const dealId = String(d.deal_id || '');
  // sales item 217: a deal closed as Not a fit has nothing to remind them of
  const deals = UUID_RE.test(dealId) ? await askTwice(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}&select=stage&limit=1`) : dq, dealRow = UUID_RE.test(dealId) ? rows(deals)[0] : null;
  if (!deals?.ok) return unchecked();
  if (dealRow?.stage === 'lost') return json({ error: 'closed', message: 'This deal is closed as Not a fit, so there’s nothing to remind them of. Reopen the deal first.' }, 409, cors);
  // sales item 218: one a newer or a signed one replaced is not what their link shows
  let replaced: ReplacedBy | null = replacedBy(kind, d, []);
  if (!replaced && kind !== 'estimate' && d.status === 'sent' && UUID_RE.test(dealId)) {
    const sib = await svc(`${TABLE[kind]}?deal_id=eq.${dealId}&site_id=eq.${site.id}&deleted_at=is.null&select=${COLS[kind]}&limit=50`);
    if (!sib.ok) return unchecked();
    replaced = replacedBy(kind, d, rows(sib));
  }
  if (replaced) return json({ error: 'replaced', replaced_by: replaced, message: REPLACED_WORDS[replaced] }, 409, cors);
  const st = docState(kind, d, nowIso());
  if (st === 'expired') return json({ error: 'expired', message: 'It has expired. Revise it to send them a fresh one.' }, 409, cors);
  if (st !== 'out' && st !== 'opened') return json({ error: 'not_waiting', message: 'They aren’t waiting on this one any more, so there’s nothing to remind them of.' }, 409, cors);
  const n = remindCount(d), stored = Math.trunc(Number(d.remind_count) || 0);
  if (n >= REMIND_MAX) return json({ error: 'already_reminded', reminded_at: d.reminded_at, remind_count: n, message: 'You’ve reminded them twice. Nothing more goes from here, so it never nags. A call or a note of your own lands best now.' }, 409, cors);
  const next = nextRemindAt(d);
  if (n === 1 && (!next || next > nowIso())) {
    const tz = await studioZone(site.id);
    return json({ error: 'too_soon', reminded_at: d.reminded_at, remind_count: n, next_remind_at: next, message: `You reminded them on ${dayIn(d.reminded_at, tz)}. One more can go from ${dayIn(next, tz)}, a week after the first.` }, 409, cors);
  }
  // the guard: only the press that moves the count on sends. A second tab's press finds the
  // count already at what it would make it (lt), so it matches nothing and sends nothing.
  const at = nowIso(), mine = `${TABLE[kind]}?id=eq.${id}&site_id=eq.${site.id}&remind_count=eq.${n + 1}`;
  // saved, and only the answer lost: the row holds this press's own moment (lib/their_answer.ts)
  const stamp = await saveTheirs(() => svc(`${TABLE[kind]}?id=eq.${id}&site_id=eq.${site.id}&status=eq.sent&remind_count=lt.${n + 1}${n === 0 ? '&reminded_at=is.null' : ''}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ reminded_at: at, remind_count: n + 1 }) }), `${mine}&reminded_at=eq.${encodeURIComponent(at)}&select=id&limit=1`);
  if (!stamp) return json({ error: 'conflict', message: 'That didn’t go through just now. Nothing was sent. Try again.' }, 409, cors);
  if (!stamp[0]) return json({ error: 'already_reminded', message: 'A reminder just went from another window, so nothing more was sent.' }, 409, cors);
  let sent: 'sent' | 'no_email' | 'failed' | 'unsure' = 'failed';
  try {
    const url = kind === 'estimate' ? await estimateLink(site.id, id) : await flowLink(site.id, dealId, kind === 'proposal' ? id : null);   // sales item 320: a proposal's reminder opens it
    sent = await emailReminder(site.id, dealId, kind, url, d, n + 1);
  } catch { sent = 'failed'; }
  if (sent === 'no_email' || sent === 'failed') {
    // nothing reached them, so this reminder isn't spent: put the count and the day back
    const back = () => svc(mine, { method: 'PATCH', body: JSON.stringify({ reminded_at: d.reminded_at || null, remind_count: stored }) }).then((r) => r.ok, () => false);
    if (!(await back()) && !(await back())) return json({ error: 'not_sent', message: 'The reminder didn’t go, and we couldn’t take our own note of it back, so this may say you reminded them. Write to them yourself, or try again next week.' }, 409, cors);
    return json(sent === 'no_email'
      ? { error: 'not_sent', message: 'There’s no email for them on this deal, so nothing was sent. Add one to the deal, then press Remind.' }
      : { error: 'not_sent', message: 'The reminder couldn’t be sent just now, so nothing went and it isn’t used up. Try again in a few minutes.' }, 409, cors);
  }
  if (UUID_RE.test(dealId)) await dealEvent(site.id, dealId, 'note', principal, { detail: { change: 'reminded', what: kind, doc_id: id, nth: n + 1, ...(sent === 'unsure' ? { unsure: true } : {}) } });
  const after = { reminded_at: at, remind_count: n + 1 };
  // sales item 422: it may have gone, so it counts: a second press sends nothing more
  if (sent === 'unsure') return json({ error: 'may_have_gone', ...after, next_remind_at: nextRemindAt(after), message: 'The email service gave no clear answer, so this reminder may have gone. To be safe it counts as sent, so they never get it twice. Look for a reply, or give them a call.' }, 502, cors);
  return json({ data: { ok: true, kind, id, ...after, next_remind_at: nextRemindAt(after) } }, 200, cors);
}
