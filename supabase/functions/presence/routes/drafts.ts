// ═══ DRAFTS FOR YOUR OK (sales item 210, Dec 21 2026) ═══════════════════════════════
//   GET  /sales/drafts                    every follow-up that is written and ready, each with who it
//                                         is to, why it is here today and the whole message; and the
//                                         ones left out, with why
//   POST /sales/drafts/send {key, body, to, subject}   one message, to the one address its card showed and under its subject, on one press
// Recipes send fixed words on a timer, and the AI buttons work one record at a time; nothing put the
// follow-ups that are due in front of the studio, already written. lib/drafts.ts holds the rules and
// the words. This file reads the records and sends the one that was pressed.
//
// How the promises are kept:
//   · one loader (loadDrafts) answers Home's count, the list and Send, so they can't disagree
//   · Send runs that loader again. A record that moved on stops it, in words; an amount that changed
//     sends nothing and hands back the fresh draft; a read that fails sends nothing
//   · the send-once mark is written BEFORE the email, on the ledger the automatic reminders ask
//     (presence_plan_notices, unique on client, kind and period), under the keys they use. So two
//     windows send one email, and a recipe switched on later never repeats it. A mark says that the
//     email may have gone until the email service has taken it. A send that surely failed gives its
//     marks back, those whose own answer was lost too: each carries its press's number, so nobody
//     else's is touched. One the email service gave no clear answer about keeps them
//   · every read is strict: a failed one is named (`failed`) or answers 502, never "nothing to send".
//     One thing is asked outside the database, whose sign-in a message is under. With no answer, the
//     enquiries it may be about are held back and called unread, and the rest can still go
//   · Skip is Home's own Snooze (presence_needs_snoozes) on the draft's key, so there is no new table
// Only for the studio's own book: the people whose Home already shows its money, deals and enquiries
// (Owner, Admin, Account manager; agency/auth.ts homeReach), and never inside a client's workspace.
import { json } from '../../_shared/http.ts';
import { suppressionFor } from '../../_shared/email_infra.ts';
import type { Principal } from '../../_shared/auth.ts';
import { fetchT } from '../../_shared/fetch_t.ts';
import { svc, mustRows, readAll, ReadFailed } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { tableMissing } from '../lib/table_missing.ts';
import type { SiteRow } from '../lib/site.ts';
import { normEmail, emailsMatch } from '../lib/contact_email.ts';
import { studioZone, localClock } from '../lib/studio_clock.ts';
import { raiseNoticeDetailed, type RaiseOutcome } from '../lib/notice.ts';
import { claimSays } from '../lib/goes_by_itself.ts';
import { rateAllow } from '../lib/ratelimit.ts';
import { loggedEmailBody } from '../lib/email_log.ts';
import { wordsHtml, QUOTE_EXPIRY_LEAD_DAYS } from '../lib/follow_ups.ts';
import { loadEmailBrand, EMAIL_BRAND_DEFAULT } from '../lib/email_brand.ts';
import { dealOutcome, readCloseDates } from '../lib/deal_closes.ts';
import { sendEmail, fromFor, platformSenderName, type SendResult } from '../commerce/account.ts';
import { automationSettings, followupSettingsOf, lateFeeDue, saidPaidPauses, invoiceReminderPeriod, AUTOMATION_COLS_0451, type AutomationSettings, type LateFeeSetting } from '../commerce/lifecycle.ts';
import { studioMember, homeReach, type AgencyMember } from '../agency/auth.ts';
import { studioOwnSite } from '../lib/studio_home.ts';
import { replacedBy, canRemind, remindCount, nextRemindAt } from './documents_list.ts';
import { flowLink, docLinkFor } from './sales.ts';
import {
  DRAFT_KINDS, LISTED, TOUCH_DAYS, SKIP_DAYS, PERSON_GAP_DAYS, FEE_SOON_DAYS, QUIET_WROTE_DAYS, invoiceState, invoiceCase, proposalState, proposalCase, enquiryState, enquiryCase, lastWord, settle, stopWords, homeLine, readKey, dayOf,
  type Day, type DraftKind, type Found, type InvoiceContext, type Person, type Stop, type Touch,
} from '../lib/drafts.ts';

export const DRAFT_BODY_MAX = 4000;   // as an Inbox reply
/** How long money given back on something else of the same deal holds a reminder: they are likely still talking. */
const DEAL_REFUND_DAYS = 30;
const DAY_MS = 86_400_000;
const CHUNK = 40;   // ids or addresses in one read, so its address stays short
const SIGN_IN_MS = 3000;   // how long the sign-in service has to say whose a sign-in is
const UNDO_RUN_MS = 10 * 60_000;   // undoing an import of thousands of contacts is over well within this
/** Two days between two emails to one person: so a proposal that ran out since its note went, and an enquiry answered by its
 *  follow-up, are read for this long after. Neither is drafted again; the rules see when the email went. */
const JUST_OVER_DAYS = PERSON_GAP_DAYS + 1;

type Row = Record<string, any>;
type Case = Found & { row: Row; deal?: Row | null; claimed?: string[] };
interface Ctx { site: SiteRow; agencyId: string; clientId: string; day: Day; business: string; email: string; auto: AutomationSettings; fee: LateFeeSetting | null; skips: Map<string, string>;
  gone: () => Promise<Gone>; returns: () => Promise<Row[]>; disputes: () => Promise<Disputes> }
type Away = 'archived' | 'trashed' | 'deleted';
interface Gone { sites: Map<string, Away>; clients: Map<string, Away>; since: Map<string, string> }   // since: when each deleted customer went, by their number and by their address
interface Disputes { deals: Set<string>; contacts: Set<string>; clients: Set<string> }

const ids = (list: unknown[]): string[] => [...new Set(list.map((x) => String(x || '')).filter((x) => UUID_RE.test(x)))];
const chunks = <T>(list: T[], n = CHUNK): T[][] => { const out: T[][] = []; for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out; };
const once = <T>(fn: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= fn()); };
const isoAgo = (nowMs: number, days: number) => new Date(nowMs - days * DAY_MS).toISOString();
const quoted = (v: string) => encodeURIComponent('"' + v.replace(/[\\"]/g, (c) => '\\' + c) + '"');
/** Every row whose `col` is one of these ids, or ReadFailed. */
async function byIds(path: string, col: string, vals: string[], order = 'created_at.asc'): Promise<Row[]> {
  return (await Promise.all(chunks(vals).map((c) => readAll<Row>(`${path}&${col}=in.(${c.join(',')})`, { order })))).flatMap((r) => r.rows);
}
/** Every row for these addresses, whatever their capitals, or ReadFailed. */
async function byEmails(path: string, col: string, emails: string[], order = 'created_at.asc'): Promise<Row[]> {
  return (await Promise.all(chunks(emails).map((c) => readAll<Row>(`${path}&${emailsMatch(c, col)}`, { order })))).flatMap((r) => r.rows);
}
const newest = (list: Array<string | null | undefined>): string | null => list.filter((t): t is string => !!t).sort().pop() || null;
const ms = (v: unknown): number => Date.parse(String(v ?? '')) || 0;
const byId = (rows: Row[]): Map<string, Row> => new Map(rows.map((r) => [String(r.id), r]));

/** What was skipped and hasn't come back. A database without the Snooze table yet holds nothing back, as
 *  Home's list has it (agency/routes.ts), and one without the table after it has nobody leaving; any other failure is a failed read. */
const skipsOf = (agencyId: string, nowIso: string): Promise<Row[]> =>
  orNoTable('presence_needs_snoozes', readAll<Row>(`presence_needs_snoozes?agency_id=eq.${agencyId}&row_key=like.${encodeURIComponent('draft:')}*&until=gt.${encodeURIComponent(nowIso)}&select=row_key,until`, { order: 'row_key.asc', tiebreak: null, what: 'what was skipped' }));
/** The last day of each customer who is leaving the studio, or has left it (routes/customer_ending.ts), by their number. */
const lastDaysOf = async (siteId: string): Promise<Map<string, string>> =>
  new Map((await orNoTable('presence_customer_endings', readAll<Row>(`presence_customer_endings?studio_site_id=eq.${siteId}&stopped_at=is.null&select=id,client_id,last_day`, { order: 'last_day.asc', what: 'who is leaving' }))).map((r) => [String(r.client_id), String(r.last_day)]));
async function orNoTable(table: string, read: Promise<{ rows: Row[] }>): Promise<Row[]> {
  try { return (await read).rows; } catch (e) {
    if (tableMissing(await svc(`${table}?select=*&limit=1`).catch(() => null))) return [];
    throw e;
  }
}
// ── what every case is judged on ──────────────────────────────────────────────────────
/** With no name in Settings, the one the business's email goes out under, asked of the email itself, so a card never says another. */
const mailName = async (siteId: string): Promise<string> => { const { name } = await loadEmailBrand(siteId); return name === EMAIL_BRAND_DEFAULT.name ? '' : name; };
async function context(site: SiteRow, agencyId: string, nowMs: number): Promise<Ctx> {
  const nowIso = new Date(nowMs).toISOString();
  const [tz, sets, who, skips] = await Promise.all([
    studioZone(site.id),
    svc(`presence_settings?site_id=eq.${site.id}&select=${AUTOMATION_COLS_0451},late_fee_mode,late_fee_value,late_fee_days&limit=1`).then((r) => mustRows<Row>(r, 'the studio’s settings')),
    svc(`presence_identity?site_id=eq.${site.id}&select=business_name,email&limit=1`).then((r) => mustRows<Row>(r, 'the studio’s name')),
    skipsOf(agencyId, nowIso),
  ]);
  const day: Day = { nowMs, tz: tz || null };
  const returns = once(async () => (await readAll<Row>(`presence_money_returns?site_id=eq.${site.id}&status=in.(pending,succeeded,open,lost)&select=id,invoice_id,deal_id,kind,status,happened_at`, { order: 'happened_at.asc', what: 'refunds and disputes' })).rows);
  return {
    site, agencyId, clientId: String(site.client_id || ''), day, business: String(who[0]?.business_name || '').trim() || await mailName(site.id), email: String(who[0]?.email || ''), auto: automationSettings(sets[0]), fee: sets[0] || null,
    skips: new Map(skips.map((r) => [String(r.row_key), String(r.until)])), returns,
    // customers whose site the studio archived or put in the Trash (nothing is asked of either, as on Home), and those it
    // deleted: by their site, by their customer record, and by address
    gone: once(async () => {
      const [links, deleted] = await Promise.all([
        readAll<Row>(`presence_agency_clients?agency_id=eq.${agencyId}&status=in.(archived,trashed)&select=site_id,status`, { order: 'site_id.asc', tiebreak: null, what: 'archived customers' }),
        readAll<Row>(`presence_deleted_customers?studio_site_id=eq.${site.id}&restored_at=is.null&select=id,client_id,email,deleted_at`, { order: 'deleted_at.asc', what: 'deleted customers' }),
      ]);
      const sites = new Map(links.rows.map((l) => [String(l.site_id), l.status === 'archived' ? 'archived' : 'trashed'] as [string, Away]));
      const [theirs, back] = await Promise.all([
        byIds('presence_sites?select=id,client_id', 'id', ids([...sites.keys()]), 'id.asc'),
        byIds(`presence_service_links?agency_site_id=eq.${site.id}&status=eq.active&select=id,customer_client_id`, 'customer_client_id', ids(deleted.rows.map((d) => d.client_id))),
      ]);
      const clients = new Map(theirs.filter((s) => s.client_id).map((s) => [String(s.client_id), sites.get(String(s.id))!]));
      // deleted, then added again under the same number: the old deletion stays on file, and the studio's link with them is there
      // once more. A contact says nothing of it, since Recently deleted can bring one back by itself
      const again = new Set(back.map((l) => String(l.customer_client_id))), since = new Map<string, string>();
      for (const d of deleted.rows.filter((d) => !again.has(String(d.client_id)))) {
        if (d.client_id) clients.set(String(d.client_id), 'deleted');
        for (const k of [String(d.client_id || ''), normEmail(d.email)]) if (k) since.set(k, String(d.deleted_at || ''));   // the newest last, as they were read
      }
      return { sites, clients, since };
    }),
    // a dispute that is open, or that went against the studio, holds everything to that person
    disputes: once(async () => {
      const on = (await returns()).filter((r) => r.kind === 'dispute'), deals = ids(on.map((r) => r.deal_id));
      const [rows, bills] = await Promise.all([byIds(`presence_deals?site_id=eq.${site.id}&select=id,contact_id,converted_client_id`, 'id', deals), byIds(`presence_invoices?site_id=eq.${site.id}&select=id,customer_client_id`, 'id', ids(on.map((r) => r.invoice_id)))]);
      const contacts = ids(rows.map((d) => d.contact_id)), people = byId(await byIds(`presence_contacts?site_id=eq.${site.id}&select=id,client_id`, 'id', contacts)), deal = byId(rows), bill = byId(bills);
      // one customer each, told as everywhere here: the one the invoice names, else its deal's, else its person's. So a dispute over
      // a colleague's other business isn't taken for one with the business they share
      const clients = on.map((r) => { const d = deal.get(String(r.deal_id)); return bill.get(String(r.invoice_id))?.customer_client_id || d?.converted_client_id || people.get(String(d?.contact_id))?.client_id; });
      return { deals: new Set(deals), contacts: new Set(contacts), clients: new Set(ids(clients)) };
    }),
  };
}
/** What the do-not-send list says of each address, for this business's mail. Strict: a list that can't be read is no "yes". */
async function stoppedOf(c: Ctx, emails: string[]): Promise<Map<string, Person['stopped']>> {
  const want = [...new Set(emails.map(normEmail).filter(Boolean))], rows: Row[] = [];
  for (const r of await Promise.all(chunks(want).map((part) => svc(`suppressed_emails?email=in.(${part.map(quoted).join(',')})&select=*&limit=1000`)))) rows.push(...mustRows<Row>(r, 'the do-not-send list'));
  return new Map(want.map((e) => { const why = suppressionFor(rows.filter((r) => normEmail(r.email) === e), c.site.id)?.reason; return [e, !why ? null : why === 'opt_out' || why === 'complaint' ? why : 'bounce'] as const; }));
}
const LOGGED = ['call', 'email', 'meeting'];
/** The calls, emails and meetings among a deal's notes, oldest first. */
const touchesIn = (notes: Row[]): Array<Touch & { deal: string }> => notes.filter((e) => LOGGED.includes(String(e.detail?.activity_kind)))
  .map((e) => ({ deal: String(e.deal_id), kind: e.detail.activity_kind as Touch['kind'], at: String(e.detail.occurred_at || e.created_at), unsure: e.detail.unsure === true })).sort((a, b) => a.at.localeCompare(b.at));
/** Who each deal's messages go to: its own contact, as the invoice and the proposal themselves went. And the newest
 *  email, call or meeting logged on the deal. */
async function peopleOf(c: Ctx, dealIds: string[]): Promise<{ deals: Map<string, Row>; person: (deal: Row | null | undefined, invoice?: Row) => Person; customer: (deal: Row | null | undefined) => string; touch: (dealId: unknown) => Touch | null }> {
  const touchesP = byIds(`presence_deal_events?site_id=eq.${c.site.id}&kind=eq.note&created_at=gt.${encodeURIComponent(isoAgo(c.day.nowMs, TOUCH_DAYS + 1))}&select=id,deal_id,detail,created_at`, 'deal_id', dealIds);
  touchesP.catch(() => null);   // awaited below
  const deals = new Map((dealIds.length ? await byIds(`presence_deals?site_id=eq.${c.site.id}&select=id,stage,source,contact_id,converted_client_id,converted_site_id,deleted_at`, 'id', dealIds) : []).map((d) => [String(d.id), d]));
  const [people, gone, disputes, logged] = await Promise.all([
    byIds(`presence_contacts?site_id=eq.${c.site.id}&select=id,name,email,client_id,deleted_at`, 'id', ids([...deals.values()].map((d) => d.contact_id))), c.gone(), c.disputes(), touchesP,
  ]);
  const touches = touchesIn(logged), contacts = byId(people);
  const stopped = await stoppedOf(c, people.map((p) => String(p.email || '')));
  // whose it is, as agency/overdue_sites.ts tells it: the invoice's own customer, else its deal's, else its person's. Someone
  // with two businesses is linked to the one they became last, so an archived one never speaks for the other's work
  const of = (d: Row | null | undefined, inv?: Row) => [[inv?.customer_client_id, inv?.customer_site_id], [d?.converted_client_id, d?.converted_site_id], [contacts.get(String(d?.contact_id || ''))?.client_id]].map(ids);
  return { deals, touch: (id) => touches.filter((t) => t.deal === String(id || '')).pop() || null, customer: (d) => (of(d).find((x) => x.length) || [''])[0], person: (d, inv) => {
    const p = d?.contact_id ? contacts.get(String(d.contact_id)) : null, email = String(p?.email || '').trim(), named = of(d, inv);
    const away = (named.find((x) => x.length) || []).map((x) => gone.clients.get(x) || gone.sites.get(x)).find((x) => !!x) || null;
    return { name: String(p?.name || '').trim(), email, stopped: stopped.get(normEmail(email)) || null,
      // someone taken off the contact list by hand still owes what they owe (sales.ts keeps it all): not drafted, and said
      gone: !d ? null : d.source === 'example' ? 'example' : d.deleted_at || away === 'deleted' ? 'deleted' : away || (p?.deleted_at ? 'removed' : null),
      disputed: !!d && (disputes.deals.has(String(d.id)) || disputes.contacts.has(String(d.contact_id || '')) || named.flat().some((x) => disputes.clients.has(x))) };
  } };
}

// ── the three cases ───────────────────────────────────────────────────────────────────
const INVOICE_COLS = 'id,deal_id,customer_client_id,customer_site_id,number,title,purpose,mint_key,amount_cents,status,deleted_at,due_date,created_at,updated_at,first_sent_at,stripe_url,processing_since,payment_for,late_fee_cents,late_fee_waived_at,client_says_paid';
/** A ledger row that found nobody to email, or whose email didn't go: it holds its leg, but nobody was reminded. */
const NOT_REACHED = /no client email|wasn’t told|didn’t go out/;
/** One of ours that the email service hasn't said it took. */
const MAYBE = 'May have gone', PRESS = 'from Drafts for your OK, press', unsure = (mark: Row): boolean => String(mark.body || '').startsWith(MAYBE);
const ours = (mark: Row): boolean => String(mark.body || '').includes(PRESS);
/** The agreement a deposit waits for. The app makes one as an agreement goes out (sales.ts), under its key, or before there
 *  were keys with a line in the deal's history, and the client finds it on their page once they've signed. While that agreement
 *  stands it decides. Taken back, or replaced by a later one on the deal, it's one that is out now, or one they signed since the
 *  deposit was made: never an older one.
 *  A deposit the studio asked for by hand went to them in an email of its own, and waits for nothing. */
const keyOf = (inv: Row): string => /^agreement-deposit:(.+)$/.exec(String(inv.mint_key || ''))?.[1] || '';
function agreementOf(inv: Row, all: Row[], history: Row[]): InvoiceContext['agreement'] {
  const key = keyOf(inv);
  if (inv.purpose !== 'deposit' || !(key || history.some((e) => e.detail?.auto === 'contract_send' && String(e.detail.invoice_id) === String(inv.id)))) return { waits: null, signed_at: null };
  const stand = all.filter((k) => String(k.deal_id) === String(inv.deal_id) && k.status !== 'voided' && !replacedBy('contract', k, all)), own = stand.find((k) => String(k.id) === key);
  const signed = (own ? [own] : stand).filter((k) => k.status === 'signed' && (!!own || String(k.signed_at || '') > String(inv.created_at || '')));
  return signed.length ? { waits: null, signed_at: newest(signed.map((k) => k.signed_at)) } : { waits: own || stand.some((k) => k.status === 'sent') ? 'signing' : 'off', signed_at: null };
}
async function invoiceCases(ctx: Promise<Ctx>, siteId: string, nowMs: number): Promise<Case[]> {
  const S = `presence_invoices?site_id=eq.${siteId}`;
  const [c, open] = await Promise.all([ctx, readAll<Row>(`${S}&status=eq.open&deleted_at=is.null&payment_for=is.null&processing_since=is.null&stripe_url=not.is.null&or=(due_date.is.null,due_date.lte.${new Date(nowMs).toISOString().slice(0, 10)})&select=${INVOICE_COLS}`, { order: 'created_at.asc', what: 'overdue invoices' })]);
  const { day, auto } = c, late = open.rows.filter((v) => !invoiceState(v as never, day, auto.invoice_remind_after_days));
  if (!late.length) return [];
  const mine = ids(late.map((v) => v.id)), deposits = late.filter((v) => v.purpose === 'deposit');
  const [who, marks, parts, returns, agreements, history] = await Promise.all([
    peopleOf(c, ids(late.map((v) => v.deal_id))),
    Promise.all(chunks(mine, 20).map((part) => readAll<Row>(`presence_plan_notices?client_id=eq.${c.clientId}&kind=eq.deal_followup&or=(${part.map((id) => `period.like.${quoted(`invremind:${id}*`)}`).join(',')})&select=id,period,body,created_at`, { order: 'created_at.asc', what: 'the reminders that went' }))).then((x) => x.flatMap((r) => r.rows)),
    byIds(`${S}&status=eq.paid&deleted_at=is.null&select=id,payment_for,amount_cents,paid_at`, 'payment_for', mine),
    c.returns(),
    byIds(`presence_contracts?site_id=eq.${siteId}&deleted_at=is.null&select=id,deal_id,status,signed_at,created_at`, 'deal_id', ids(deposits.map((v) => v.deal_id))),
    byIds(`presence_deal_events?site_id=eq.${siteId}&kind=eq.invoice_sent&select=id,deal_id,detail,created_at`, 'deal_id', ids(deposits.filter((v) => !keyOf(v)).map((v) => v.deal_id))),
  ]);
  const today = localClock(day.tz, day.nowMs).ymd, refunds = returns.filter((r) => r.kind === 'refund');
  return late.map((v) => {
    const id = String(v.id), deal = who.deals.get(String(v.deal_id || '')) || null, p = who.person(deal, v), mineParts = parts.filter((x) => String(x.payment_for) === id);
    const own = new Set([id, ...mineParts.map((x) => String(x.id))]);
    const legs = marks.map((m) => ({ m, leg: new RegExp(`^invremind:${id}(?::(.*))?$`).exec(String(m.period || '')) })).filter((x) => x.leg).map((x) => ({ leg: x.leg![1] || '', at: String(x.m.created_at || ''), unsure: unsure(x.m), body: String(x.m.body || '') }));
    const reminders = legs.filter((l) => /^(before|due|after|again|latefee|now:[\d-]+|)$/.test(l.leg));
    // the day the app adds its late fee, when that is about to happen: that email changes the pay link
    const feeOn = Array.from({ length: FEE_SOON_DAYS + 1 }, (_, n) => dayOf(new Date(day.nowMs + n * DAY_MS).toISOString(), day.tz)).find((d) => lateFeeDue(v, c.fee, d) > 0) || null;
    const f = invoiceCase(v as never, {
      reminders: reminders.filter((l) => !NOT_REACHED.test(l.body)), claimed: reminders.map((l) => l.leg),
      parts_cents: mineParts.reduce((n, x) => n + Math.max(0, Math.round(Number(x.amount_cents) || 0)), 0), part_paid_at: newest(mineParts.map((x) => x.paid_at)),
      returned: refunds.some((r) => own.has(String(r.invoice_id || ''))) ? 'this' : refunds.some((r) => !!v.deal_id && r.deal_id === v.deal_id && String(r.happened_at || '') > isoAgo(nowMs, DEAL_REFUND_DAYS)) ? 'deal' : null,
      says_paid: saidPaidPauses(v.client_says_paid), fee_on: feeOn && feeOn < today ? today : feeOn, touch: who.touch(v.deal_id), agreement: agreementOf(v, agreements, history),
    }, { ...p, disputed: p.disputed || returns.some((r) => r.kind === 'dispute' && own.has(String(r.invoice_id || ''))) }, c.business, { on: auto.invoice_reminders, after_days: auto.invoice_remind_after_days, again: auto.invoice_overdue_repeat }, day);
    return { ...f, row: v, deal, claimed: reminders.map((l) => l.leg) };
  });
}

const PROPOSAL_COLS = 'id,deal_id,title,line_items,status,version,sent_at,first_viewed_at,expires_at,decided_at,created_at,reminded_at,remind_count,deleted_at';
async function proposalCases(ctx: Promise<Ctx>, siteId: string, nowMs: number): Promise<Case[]> {
  const S = `presence_proposals?site_id=eq.${siteId}&deleted_at=is.null`, nowIso = new Date(nowMs).toISOString(), from = isoAgo(nowMs, JUST_OVER_DAYS);
  const [c, { rows: soon }] = await Promise.all([ctx, readAll<Row>(`${S}&status=eq.sent&expires_at=gt.${encodeURIComponent(from)}&expires_at=lte.${encodeURIComponent(isoAgo(nowMs, -QUOTE_EXPIRY_LEAD_DAYS))}&select=${PROPOSAL_COLS}`, { order: 'expires_at.asc', what: 'proposals about to run out' })]), { day } = c;
  if (!soon.length) return [];
  const mine = ids(soon.map((d) => d.id)), dealIds = ids(soon.map((d) => d.deal_id));
  const [who, lastDays, marks, sameDeal] = await Promise.all([
    peopleOf(c, dealIds), lastDaysOf(siteId),
    Promise.all(chunks(mine).map((part) => readAll<Row>(`presence_plan_notices?client_id=eq.${c.clientId}&kind=eq.deal_followup&period=in.(${part.flatMap((id) => [quoted(`expiry:${id}`), quoted(`remind:${id}`)]).join(',')})&select=id,period,headline,body,created_at`, { order: 'created_at.asc', what: 'the reminders that went' }))).then((x) => x.flatMap((r) => r.rows)),
    byIds(`${S}&select=${PROPOSAL_COLS}`, 'deal_id', dealIds),
  ]);
  return soon.map((d) => {
    const id = String(d.id), deal = who.deals.get(String(d.deal_id || '')) || null;
    const note = marks.find((m) => m.period === `remind:${id}`), expiry = marks.find((m) => m.period === `expiry:${id}`);
    const replaced = replacedBy('proposal', d, sameDeal), yes = sameDeal.some((o) => o.deal_id === d.deal_id && o.status === 'accepted');
    const f = proposalCase(d as never, {
      replaced: !!replaced, deal: !deal || deal.deleted_at ? 'gone' : deal.stage === 'lost' ? 'lost' : deal.stage === 'won' && !yes ? 'won' : 'open',
      reminded: { count: remindCount(d), at: d.reminded_at || null, next_at: nextRemindAt(d), may: canRemind('proposal', d, nowIso, deal?.stage, replaced) },
      touch: who.touch(d.deal_id), auto_note: { spent: !!note, at: note && /^Reminder (sent|may have gone)/.test(String(note.headline || '')) ? String(note.created_at) : null }, expiry: expiry ? { at: String(expiry.created_at), ...(ours(expiry) ? { unsure: unsure(expiry) } : { unsure: true, auto: true, says: claimSays(expiry.headline) }) } : null,
      last_day: lastDays.get(who.customer(deal)) || null,
    }, who.person(deal), c.business, c.auto.quote_expiry_reminders, day);
    return { ...f, row: d, deal };
  });
}

// ── who wrote, and who they are ────────────────────────────────────────────────────────
/** Whose each sign-in is, asked of the sign-in service: its address, or '' when there's no such sign-in. One it couldn't say isn't in the answer. */
async function askSignIns(list: string[]): Promise<Map<string, string>> {
  const base = Deno.env.get('SUPABASE_URL') || '', key = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '', out = new Map<string, string>();
  for (const part of chunks(list, 10)) {
    const had = out.size;
    await Promise.all(part.map(async (id) => {
      const r = await fetchT(`${base}/auth/v1/admin/users/${id}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } }, SIGN_IN_MS).catch(() => null);
      const u = r?.ok ? await r.json().catch(() => null) : null;
      if (u || r?.status === 404) out.set(id, normEmail(u?.email));
    }));
    if (out.size < had + part.length) break;   // it isn't answering, so the rest aren't asked
  }
  return out;
}
/** One thing said in the Inbox or in a project: when, the addresses of whoever said it, and of the person whose conversation
 *  it is. Null for a sign-in nobody can say anything about just now: it may be anyone's. */
interface Said { at: number; by: string[] | null; to: string[] | null }
/** Everything said since. By when each thing was said, never by when its conversation last moved: closing one, or giving it to
 *  someone, moves that too, and nobody wrote. */
async function saidSince(site: string, since: string): Promise<Said[]> {
  const read = async (path: string, what: string) => (await readAll<Row>(path, { order: 'created_at.asc', what })).rows;
  const TALK = `presence_support_requests?${site}&select=id,requester,client_id,created_at`, NEW = `&created_at=gt.${since}`, LINE = `${NEW}&select=id,author,created_at`;
  const [opened, lines, project] = await Promise.all([
    read(TALK + NEW, 'messages in the Inbox'),
    read(`presence_support_messages?${site}${LINE},request_id`, 'messages in the Inbox'),
    read(`presence_project_messages?${site}${LINE}&audience=eq.client`, 'messages in projects'),
  ]);
  const talks = byId(opened);
  for (const r of await byIds(TALK, 'id', ids(lines.map((l) => l.request_id)).filter((id) => !talks.has(id)))) talks.set(String(r.id), r);
  // each under a name: an address, or a sign-in's number (inbound_email.ts). A conversation is its requester's: a line of theirs
  // carries the same name, and anyone else's in it is the studio's
  const all = [...opened.map((r) => ({ ...r, author: r.requester, talk: r })), ...lines.map((l) => ({ ...l, talk: talks.get(String(l.request_id)) })), ...project.map((l) => ({ ...l, talk: undefined }))] as Array<Row & { talk?: Row }>;
  const said = all.map((l) => ({ at: ms(l.created_at), by: normEmail(l.author), to: normEmail(l.talk?.requester), client: String(l.talk?.client_id || '') }));
  // a sign-in's address is on the record the app knows it by: a customer's own contact, a seat on a customer's account, or the studio's team
  const names = ids(said.flatMap((l) => [l.by, l.to])), named = new Map<string, string[]>();
  const add = (id: unknown, ...emails: unknown[]) => named.set(String(id), [...(named.get(String(id)) || []), ...emails.map(normEmail).filter(Boolean)]);
  const [customers, ...known] = await Promise.all([
    byIds('clients?select=id,email,contact_email', 'id', ids(said.map((l) => l.client)), 'id.asc'),
    byIds('contacts?select=id,email,auth_user_id', 'auth_user_id', names, 'id.asc'),
    byIds('presence_site_members?select=id,email,user_id', 'user_id', names),
    byIds('presence_agency_members?select=id,email,user_id', 'user_id', names),
  ]);
  for (const c of customers) add(c.id, c.email, c.contact_email);
  for (const p of known.flat()) add(p.auth_user_id || p.user_id, p.email);
  // a customer's conversation is under the customer's own addresses too, whoever of theirs wrote it: whoever signed in by one of
  // those is on none of the three. Only a sign-in that nothing here knows is asked about
  const of = (name: string, client = ''): string[] | null => { const own = UUID_RE.test(name) ? named.get(name) : [name]; return own || client ? [...(own || []), ...(named.get(client) || [])].filter(Boolean) : null; };
  const both = (l: typeof said[number]): Said => ({ at: l.at, by: of(l.by, l.by === l.to ? l.client : ''), to: of(l.to, l.client) });
  const strangers = ids(said.flatMap((l) => { const x = both(l); return [x.by ? '' : l.by, x.to ? '' : l.to]; }));
  for (const [id, email] of await askSignIns(strangers)) add(id, email);
  return said.map(both);
}

/** The people behind some addresses: their records, followed along every merge both ways, with the other addresses on file for
 *  them, their deals and what was logged with them since. */
interface Book { contacts: Map<string, Row>; mails: Row[]; deals: Row[]; logs: Row[] }
async function bookOf(site: string, people: string, start: Row[], filed: Row[], since: string): Promise<Book> {
  const b: Book = { contacts: byId(start), mails: [], deals: [], logs: [] }, seen = new Set<string>();
  for (let next = ids([...start.flatMap((p) => [p.id, p.merged_into]), ...filed.map((f) => f.contact_id)]); next.length;) {
    for (const id of next) seen.add(id);
    const [up, down, mails, deals, logs] = await Promise.all([
      byIds(people, 'id', next.filter((id) => !b.contacts.has(id))),
      byIds(people, 'merged_into', next),
      byIds(`presence_person_emails?${site}&select=id,email,contact_id`, 'contact_id', next),
      byIds(`presence_deals?${site}&deleted_at=is.null&select=id,contact_id,stage,converted_client_id,updated_at`, 'contact_id', next),
      byIds(`presence_person_events?${site}&kind=in.(call,email,meeting)&deleted_at=is.null&occurred_at=gt.${since}&select=id,contact_id,occurred_at`, 'contact_id', next),
    ]);
    for (const p of [...up, ...down]) b.contacts.set(String(p.id), p);
    b.mails.push(...mails); b.deals.push(...deals); b.logs.push(...logs);
    next = ids([...up, ...down].flatMap((p) => [p.id, p.merged_into])).filter((id) => !seen.has(id));
  }
  return b;
}
/** Whose address this is: every record it leads to, along the merges. `filing`: who it is on file for as an "also writes from" address. */
function whose(b: Book, email: string, filing: Row | undefined): Map<string, Row> {
  const them = new Map<string, Row>(), has = (id: unknown) => them.has(String(id || ''));
  // a merge files the address it drops (contacts_more.ts), so whose that one is now, the file says: it can be let in for someone
  // else later, or taken off again, and then the merge says nothing of whoever writes from it
  const dropped = (p: Row) => { const e = normEmail(p.merge_record?.kept_email); return !!e && e === normEmail(p.email); };
  const filedFor = (p: Row) => String(b.mails.find((m) => normEmail(m.email) === normEmail(p.email))?.contact_id || '');
  const takenOff = (p: Row) => dropped(p) && b.contacts.has(String(p.merged_into || '')) && !has(filedFor(p));
  const leadsTo = (p: Row) => (dropped(p) ? filedFor(p) : String(p.merged_into || ''));
  for (let n = -1; n < them.size;) {
    n = them.size;
    for (const [id, p] of b.contacts) {
      if (!has(id) && (id === String(filing?.contact_id) || [...them.values()].some((x) => leadsTo(x) === id) || ((normEmail(p.email) === email || has(p.merged_into)) && !takenOff(p)))) them.set(id, p);
    }
  }
  return them;
}

const ENQUIRY_COLS = 'id,form_kind,name,email,message,status,spam,created_at,fields';
async function enquiryCases(ctx: Promise<Ctx>, siteId: string, nowMs: number): Promise<Case[]> {
  const site = `site_id=eq.${siteId}`, S = `presence_form_submissions?${site}`;
  // days either side: the rule counts the studio's own days, the read counts hours, and one followed up on its last day is read on
  const [c, lately] = await Promise.all([ctx, readAll<Row>(`${S}&spam=is.false&status=in.(new,read,replied)&created_at=gte.${encodeURIComponent(isoAgo(nowMs, QUIET_WROTE_DAYS + JUST_OVER_DAYS))}&created_at=lte.${encodeURIComponent(isoAgo(nowMs, 1))}&select=${ENQUIRY_COLS}`, { order: 'created_at.asc', what: 'enquiries' })]);
  const { day } = c, plan = followupSettingsOf(c.auto), answered = (e: Row) => { const w = lastWord(e as never); return !!w?.ours && w.at > nowMs - JUST_OVER_DAYS * DAY_MS; };
  const quiet = lately.rows.filter((e) => { const s = enquiryState(e as never, day, plan.days[0]); return !s || s.why === 'no_email' || answered(e); });
  if (!quiet.length) return [];
  const mine = ids(quiet.map((e) => e.id)), emails = [...new Set(quiet.map((e) => normEmail(e.email)))].filter(Boolean), since = encodeURIComponent(String(quiet[0].created_at));
  const PEOPLE = `presence_contacts?${site}&select=id,name,email,client_id,came_in,created_at,deleted_at,merged_into,merge_record`;
  // what came from these addresses: every enquiry, with what the studio answered. And since, a booking, or an email that waits in Didn't land
  const from = (list: string[]) => Promise.all([
    byEmails(`${S}&spam=is.false&select=id,email,status,created_at,fields`, 'email', list),
    byEmails(`presence_appointments?${site}&created_at=gt.${since}&select=id,customer_email,created_at`, 'customer_email', list),
    byEmails(`presence_inbound_held?${site}&created_at=gt.${since}&select=id,from_email,created_at`, 'from_email', list),
  ]);
  const saidP = saidSince(site, since);
  saidP.catch(() => null);   // awaited below
  const [people, filed, own, bySource, marks, gone, disputes, stopped, accounts, team, imports] = await Promise.all([
    byEmails(PEOPLE, 'email', emails),
    byEmails(`presence_person_emails?${site}&select=id,email,contact_id,client_id`, 'email', emails),
    from(emails),
    byIds(`presence_deals?${site}&deleted_at=is.null&select=id,source_submission_id`, 'source_submission_id', mine),
    Promise.all(chunks(mine, 20).map((part) => readAll<Row>(`presence_plan_notices?client_id=eq.${c.clientId}&kind=eq.lead_followup&period=in.(${part.flatMap((id) => ['1', '2', 'hand'].map((n) => quoted(`enqfollow:${id}:${n}`))).join(',')})&select=id,period,headline,body,created_at`, { order: 'created_at.asc', what: 'the follow-ups that went' }))).then((x) => x.flatMap((r) => r.rows)),
    c.gone(), c.disputes(), stoppedOf(c, emails),
    // whoever signs in with one of these addresses, as the Inbox knows a customer (inbound_email.ts matchSiteIdentity): their card may hold only a phone number
    Promise.all(['email', 'contact_email'].map((col) => byEmails('clients?deleted_at=is.null&select=id,email,contact_email', col, emails, 'id.asc'))).then((x) => x.flat()),
    readAll<Row>(`presence_agency_members?agency_id=eq.${c.agencyId}&status=eq.active&select=id,email`, { order: 'created_at.asc', what: 'who works here' }).then((r) => r.rows),
    orNoTable('presence_contact_imports', readAll<Row>(`presence_contact_imports?${site}&undone_at=gt.${since}&select=id,created_at,undone_at`, { order: 'undone_at.asc', what: 'the imports that were undone' })),
  ]);
  // who they are, and every other address of theirs: an answer from any of them is an answer
  const book = await bookOf(site, PEOPLE, people, filed, since);
  // a customer deleted for good leaves its number behind on their contact, so those are looked up
  const numbers = ids([...book.contacts.values()].map((p) => p.client_id));
  const [rest, notes, closes, said, kept, links] = await Promise.all([
    from([...new Set([...book.contacts.values(), ...book.mails].map((x) => normEmail(x.email)))].filter((x) => x && !emails.includes(x))),
    byIds(`presence_deal_events?${site}&kind=eq.note&created_at=gt.${since}&select=id,deal_id,detail,created_at`, 'deal_id', ids(book.deals.map((d) => d.id))),
    readCloseDates(book.deals.filter((d) => dealOutcome(d) === 'lost'), site),
    saidP, byIds('clients?select=id', 'id', numbers, 'id.asc'),
    byIds(`presence_service_links?agency_site_id=eq.${siteId}&select=id,customer_client_id`, 'customer_client_id', ids(accounts.map((a) => a.id))),   // this studio's customers, or that were: never another's
  ]);
  if (closes.partial) throw new ReadFailed('when their deals closed');
  const [asked, booked, held] = own.map((rows, i) => [...rows, ...rest[i]]), onDeals = touchesIn(notes);
  /** Taken off as the import they came in with was undone (contacts_more.ts): nobody was let go. The undo is noted first, and its
   *  people go in the moments after it. Whoever was taken off by hand went at some other time. */
  const undone = (p: Row) => p.came_in === 'import' && imports.some((i) => { const after = ms(p.deleted_at) - ms(i.undone_at); return ms(p.created_at) >= ms(i.created_at) && after >= 0 && after <= UNDO_RUN_MS; });
  /** The studio's own addresses: its account's, the one on its website, and those of whoever works there. */
  const here = new Set([c.email, ...accounts.filter((a) => String(a.id) === c.clientId).flatMap((a) => [a.email, a.contact_email]), ...team.map((t) => t.email)].map(normEmail).filter(Boolean));
  /** A customer the studio still has. */
  const there = (k: unknown) => !!k && gone.clients.get(String(k)) !== 'deleted' && (!numbers.includes(String(k)) || kept.some((r) => String(r.id) === String(k)));
  return quiet.map((e) => {
    const id = String(e.id), email = normEmail(e.email), at = ms(e.created_at), word = lastWord(e as never)?.at || at;
    const filing = filed.find((f) => normEmail(f.email) === email), them = whose(book, email, filing), theirs = [...them.values()], live = theirs.filter((p) => !p.deleted_at);
    const all = new Set([email, ...[...theirs, ...book.mails.filter((m) => them.has(String(m.contact_id)))].map((x) => normEmail(x.email)).filter(Boolean)]), hers = (list: string[] | null) => !!list?.some((a) => all.has(a));
    const others = asked.filter((r) => String(r.id) !== id && hers([normEmail(r.email)])), deals = book.deals.filter((d) => them.has(String(d.contact_id)));
    // every customer they are or were: on file for their address, signing in with it, on a record of theirs, or made by a deal. And when
    // the studio last deleted one of those, or one with this address. Someone added again since is here
    const signsIn = accounts.filter((a) => [a.email, a.contact_email].some((x) => normEmail(x) === email) && links.some((l) => String(l.customer_client_id) === String(a.id)));
    const customers = [filing?.client_id, ...signsIn.map((a) => a.id), ...theirs.map((p) => p.client_id), ...deals.map((d) => d.converted_client_id)].map((k) => String(k || ''));
    const left = Math.max(0, ...[...customers, email].map((k) => ms(gone.since.get(k))));
    const cut = left > at && !live.some((p) => ms(p.created_at) > left), let_go = cut || (!live.length && theirs.some((p) => ms(p.deleted_at) > at && !undone(p)));
    // The app files an empty contact for whoever writes in (lib/lead_contact.ts), so one with this address doesn't say who they are: all
    // their records do. Merging someone, or taking them off the contact list, leaves their customer and their deals where they were
    // (sales.ts). A deal lost before they wrote is over, and a won one is once the customer it made was deleted and their contact with it
    const lost = (d: Row) => dealOutcome(d) === 'lost', closedOn = (d: Row) => closes.closedAt[String(d.id)];
    const counts = (d: Row) => { const p = them.get(String(d.contact_id))!; return lost(d) ? !closedOn(d) && ms(d.updated_at) > at : !dealOutcome(d) || !p.deleted_at || !(d.converted_client_id || p.client_id); };
    const touched = Math.max(0, ...book.logs.filter((t) => them.has(String(t.contact_id))).map((t) => ms(t.occurred_at)), ...onDeals.filter((t) => !t.unsure && deals.some((d) => String(d.id) === t.deal)).map((t) => ms(t.at)),
      ...said.filter((l) => hers(l.to) && !hers(l.by)).map((l) => l.at), ...others.map((r) => lastWord(r as never)).map((w) => (w?.ours ? w.at : 0)));
    const hand = marks.find((m) => m.period === `enqfollow:${id}:hand`);
    const f = enquiryCase(e as never, {
      // an email still in Didn't land counts from the day they wrote: nobody may have seen it
      wrote_back: others.some((r) => ms(r.created_at) > word) || said.some((l) => l.at > word && hers(l.by)) || held.some((h) => ms(h.created_at) > at && hers([normEmail(h.from_email)])),
      unchecked: said.some((l) => l.at > word && (!l.by || !l.to)),
      booked: booked.some((b) => ms(b.created_at) > at && hers([normEmail(b.customer_email)])),
      made_deal: bySource.some((d) => String(d.source_submission_id) === id), yourself: here.has(email),
      customer: customers.some(there) || (!cut && deals.some(counts)),
      closed: deals.some((d) => lost(d) && ms(closedOn(d)) > at),
      auto: marks.filter((m) => !ours(m)).map((m) => ({ n: [1, 2].find((n) => m.period === `enqfollow:${id}:${n}`) || 0, at: String(m.created_at), says: claimSays(m.headline) })).filter((m) => m.n),
      hand: hand ? { at: String(hand.created_at), unsure: unsure(hand) } : null,
      touched_at: touched ? new Date(touched).toISOString() : null,
    }, { name: [e, ...live].map((p) => String(p.name || '').trim()).find(Boolean) || '', email: String(e.email || '').trim(), gone: let_go ? 'deleted' : null, stopped: stopped.get(email) || null, disputed: theirs.some((p) => disputes.contacts.has(String(p.id))) }, c.business, plan, day);
    return { ...f, row: e };
  });
}

/** Every case, settled: what is ready, and what isn't and why. A kind whose reads failed is named in `failed`; a read
 *  they all need that fails throws. `unread` is what the list and Home say couldn't be read: those, and the enquiries when
 *  one of them couldn't be checked. */
async function loadDrafts(site: SiteRow, agencyId: string): Promise<{ c: Ctx; cases: Case[]; failed: DraftKind[]; unread: DraftKind[] }> {
  const nowMs = Date.now(), ctx = context(site, agencyId, nowMs);
  const read = { proposal: proposalCases, invoice: invoiceCases, enquiry: enquiryCases };
  const got = await Promise.allSettled(DRAFT_KINDS.map((k) => read[k](ctx, String(site.id), nowMs)));
  const c = await ctx;   // the studio's day, settings and skips: without them nothing can be judged
  const failed = DRAFT_KINDS.filter((_, i) => got[i].status === 'rejected');
  got.forEach((g, i) => { if (g.status === 'rejected') console.error(`[drafts] the ${DRAFT_KINDS[i]} drafts couldn't be read: ${String((g.reason as Error)?.message || g.reason)}`); });
  const cases = settle(got.flatMap((g) => (g.status === 'fulfilled' ? g.value : [])), c.skips, c.day) as Case[];
  return { c, cases, failed, unread: DRAFT_KINDS.filter((k) => failed.includes(k) || cases.some((f) => f.kind === k && f.stop?.why === 'unchecked')) };
}

/** Home's one row: how many are waiting, or null for none. `failed` when some couldn't be read, so Home says its list is partial. */
export async function draftsForHome(site: SiteRow, agencyId: string): Promise<{ row: ReturnType<typeof homeLine>; failed: boolean }> {
  const { cases, unread } = await loadDrafts(site, agencyId);
  return { row: homeLine(cases.flatMap((f) => (f.draft ? [f.draft] : []))), failed: unread.length > 0 };
}

// ── the door ──────────────────────────────────────────────────────────────────────────
/** The studio's own site, by the rule Home goes by (agency/routes.ts ownSiteOf): its home on record, else the one site
 *  its first Owner owns. Never a client's, and a studio whose own site can't be told for certain has no drafts. */
async function isOwnSite(member: AgencyMember, siteId: string): Promise<boolean> {
  if (member.home_site_id) return member.home_site_id === siteId;
  const own = await studioOwnSite(member.agency_id);
  if (!own.ok) throw new ReadFailed('which site is the studio’s own');
  return own.certain && own.site?.id === siteId;
}

export async function handleDrafts(req: Request, route: string, jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const sending = route === '/sales/drafts/send';
  if (req.method !== (sending ? 'POST' : 'GET')) return json({ error: 'method_not_allowed' }, 405, cors);
  const nope = () => json({ error: 'forbidden', message: 'These drafts are for the people who see your studio’s money, deals and enquiries.' }, 403, cors);
  if (principal.scope) return nope();
  try {
    const member: AgencyMember | null = await studioMember(principal, { stopOnFail: true });
    if (!member || homeReach(member.role) !== 'full' || !(await isOwnSite(member, String(site.id)))) return nope();
    return sending ? await sendDraft(req, jwt, site, member, principal, cors) : await listDrafts(site, member, cors);
  } catch (e) {
    console.error(`[drafts] stopped: ${String((e as Error)?.message || e)}`);
    return json({ error: 'read_failed', message: sending ? 'We couldn’t check the record just now, so nothing was sent. Try again in a moment.' : 'Your drafts couldn’t be read just now. That doesn’t mean there are none. Try again in a moment.' }, 502, cors);
  }
}

/** Who their mail app says it is from: the business, as the one send point writes it, or the platform when it has no name to go by. */
const senderOf = (business: string): string => /^"([^"]+)" </.exec(fromFor('a@b.co', business))?.[1] || `${platformSenderName()}, because your business has no name in Settings yet`;
async function listDrafts(site: SiteRow, member: AgencyMember, cors: Record<string, string>): Promise<Response> {
  const { c, cases, unread } = await loadDrafts(site, member.agency_id), today = localClock(c.day.tz, c.day.nowMs).ymd;
  return json({ data: {
    drafts: cases.flatMap((f) => (f.draft ? [f.draft] : [])),
    left_out: cases.filter((f) => f.stop && LISTED.has(f.stop.why)).map((f) => ({ kind: f.kind, id: f.id, who: f.who, what: f.what, why: stopWords(f.kind, f.stop!, today), href: f.href, ...(f.stop!.why === 'skipped' ? { key: f.key } : {}) })),
    failed: unread, from: senderOf(c.business), skip_days: SKIP_DAYS, body_max: DRAFT_BODY_MAX,
  } }, 200, cors);
}

/** A record the list no longer holds: what became of it, read on its own. */
async function whatHappened(c: Ctx, kind: DraftKind, id: string): Promise<Stop> {
  const one = async (table: string, cols: string) => mustRows<Row>(await svc(`${table}?id=eq.${id}&site_id=eq.${c.site.id}&select=${cols}&limit=1`), 'that record')[0] as never;
  if (kind === 'invoice') { const v = await one('presence_invoices', INVOICE_COLS); return (v && invoiceState(v, c.day, c.auto.invoice_remind_after_days)) || { why: 'gone' }; }
  if (kind === 'enquiry') { const e = await one('presence_form_submissions', ENQUIRY_COLS); return (e && enquiryState(e, c.day, followupSettingsOf(c.auto).days[0])) || { why: 'gone' }; }
  const d = await one('presence_proposals', PROPOSAL_COLS);
  return (d && proposalState(d, { replaced: false, deal: 'open' }, c.day)) || { why: 'gone' };
}

async function sendDraft(req: Request, jwt: string, site: SiteRow, member: AgencyMember, principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const asked = readKey(b?.key);
  if (!asked) return json({ error: 'bad_request', message: 'Send works on one draft at a time. Open the list again and press Send on the one you want.' }, 400, cors);
  const body = typeof b.body === 'string' ? b.body.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim() : '';
  if (!body) return json({ error: 'validation', message: 'The message is empty, so nothing was sent.' }, 422, cors);
  if (body.length > DRAFT_BODY_MAX) return json({ error: 'too_long', message: `That message is too long to send. Keep it under ${DRAFT_BODY_MAX.toLocaleString('en-US')} characters.` }, 422, cors);
  if (!(await rateAllow(`draft-send:${site.id}`, 60, 3600))) return json({ error: 'rate_limited', message: 'That’s a lot of messages in an hour. Try again in a little while.' }, 429, cors);

  // the whole list again, now: the record, who they are, and what has gone to them since
  const { c, cases, failed } = await loadDrafts(site, member.agency_id), today = localClock(c.day.tz, c.day.nowMs).ymd;
  if (failed.length) return json({ error: 'read_failed', message: 'We couldn’t check the record just now, so nothing was sent. Try again in a moment.' }, 502, cors);
  const now = cases.find((f) => f.kind === asked.kind && f.id.toLowerCase() === asked.id);
  // the key holds the record's date and amount, never whose it is or how it is headed: the card's address and its subject ("runs out
  // today" moves on at midnight) come with the press. A page from before the subject did sends none
  if (now?.draft && (now.draft.key !== b.key || normEmail(b.to) !== normEmail(now.draft.to.email) || (typeof b.subject === 'string' && b.subject !== now.draft.subject))) return json({ error: 'changed', message: 'This changed since you opened it, so nothing was sent. Here it is as it stands now.', draft: now.draft }, 409, cors);
  if (!now?.draft) return json({ error: 'stopped', message: `${stopWords(asked.kind, now?.stop || await whatHappened(c, asked.kind, asked.id), today)} Nothing was sent.` }, 409, cors);
  return asked.kind === 'enquiry' ? await sendEnquiry(c, now, body, jwt, principal, cors) : await sendDocument(c, now, body, today, principal, cors);
}

/** A write that has to land if it can: tried twice. False when it didn't. */
const twice = async (write: () => Promise<{ ok: boolean }>): Promise<boolean> => { const go = () => write().then((r) => r.ok, () => false); return (await go()) || (await go()); };

// ── the send-once marks ───────────────────────────────────────────────────────────────
/** Marks on the ledger the automatic reminders ask, written before the email. They hold no name, address or words, and say
 *  no more than that it may have gone until the email service has taken it. */
function marker(c: Ctx, kind: 'deal_followup' | 'lead_followup') {
  const mine: string[] = [], press = `${PRESS} ${crypto.randomUUID()}.`, body = `${MAYBE} ${press}`;
  const ours = () => `presence_plan_notices?client_id=eq.${c.clientId}&kind=eq.${kind}&period=in.(${mine.map(quoted).join(',')})&body=eq.${encodeURIComponent(body)}`;
  return {
    /** Off again. False when one may still be there. */
    giveBack: async (): Promise<boolean> => !mine.length || await twice(() => svc(ours(), { method: 'DELETE' })),
    /** The email service took it. When that can't be noted, the list goes on saying that it may have gone. */
    sure: () => twice(() => svc(ours(), { method: 'PATCH', body: JSON.stringify({ body: `Sent ${press}` }) })),
    /** Each key in turn. 'created': this press holds them all. 'exists': another has one. 'failed': nobody can say, so nothing may go. */
    take: async (periods: string[]): Promise<RaiseOutcome> => {
      for (const period of periods) {
        const r = await raiseNoticeDetailed({ siteId: c.site.id, clientId: c.clientId, kind, period, status: 'dismissed', headline: 'Reminder sent', body });
        if (r !== 'exists') mine.push(period);   // a write that failed may have landed all the same
        if (r !== 'created') return r;
      }
      return 'created';
    },
  };
}
const already = (cors: Record<string, string>) => json({ error: 'already_sent', message: 'Another window, someone else here or an automatic reminder got to this one first, so nothing was sent twice. Open the list again to see how it stands.' }, 409, cors);
/** Nobody can say that it didn't go: the email service gave no answer, or one that isn't about the email. A 500 or more is its front
 *  door, or the service falling over, and it may have taken the email first. What it won't take, it says with a 4xx. */
const unclear = (r: SendResult): boolean => r.why === 'no_answer' || Number(r.status) >= 500;
const mayHaveGone = (cors: Record<string, string>) => json({ error: 'may_have_gone', message: 'We didn’t get a clear answer from the email service, so this may have gone. To be safe, it’s off this list now. Look for a reply before you write to them.' }, 502, cors);
const refused = (cors: Record<string, string>) => json({ error: 'stopped', message: 'Their address can’t be emailed. Nothing was sent.' }, 409, cors);
/** Nothing went. `back`: every mark this press wrote is off again, so it can be tried again. If not, the next list may count it as sent. */
const nothingWent = (error: 'write_failed' | 'not_sent', back: boolean, cors: Record<string, string>) => json(!back
  ? { error: 'stopped', message: 'That didn’t go out, and we couldn’t clear our own note that it did. If it’s gone from this list next time, write to them yourself.' }
  : { error, message: error === 'not_sent' ? 'That didn’t go out, and nothing changed. Try again in a moment.' : 'We couldn’t note that this is being sent, so nothing went out. Try again in a moment.' }, 502, cors);
/** A mark this press couldn't have, with everything it wrote taken back. */
const unheld = async (took: RaiseOutcome, undo: () => Promise<boolean>, cors: Record<string, string>) => { const back = await undo(); return took === 'exists' ? already(cors) : nothingWent('write_failed', back, cors); };

/** An invoice's reminder, or a proposal's note: the words, then its own button, built from the record as it is now. */
async function sendDocument(c: Ctx, f: Case, body: string, today: string, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const d = f.draft!, id = d.id, dealId = String(f.row.deal_id || ''), invoice = f.kind === 'invoice', brand = await loadEmailBrand(c.site.id);
  const url = invoice ? String(f.row.stripe_url || '') : await flowLink(c.site.id, dealId, id);
  if (!url || !/^https:\/\//.test(url)) return json({ error: 'no_link', message: 'The button’s link couldn’t be made, so nothing was sent.' }, 502, cors);
  const doc = invoice ? await docLinkFor('invoice', id, c.site.id).catch(() => null) : null;
  const href = (u: string) => u.replace(/"/g, '&quot;');
  const html = `${wordsHtml(body)}<p class="cta"><a href="${href(url)}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">${d.button} →</a></p>`
    + (doc && /^https:\/\//.test(doc) ? `<p style="margin-top:8px"><a href="${href(doc)}" style="color:${brand.accentDark}">View the invoice →</a></p>` : '');

  // and the automatic reminder's own legs, so switching the recipe on later doesn't say it again: the overdue one, or the
  // one a week after it, and "due today", which a later day in Settings would still send. One that landed since the
  // record was read just went by itself, so this one doesn't
  const had = f.claimed || [], legs = (['due', had.some((l) => l === 'after' || l === '') ? 'again' : 'after'] as const).filter((l) => !had.includes(l));
  const marks = marker(c, 'deal_followup');
  const took = await marks.take(invoice ? [`invremind:${id}:now:${today}`, ...legs.map((l) => invoiceReminderPeriod(id, l))] : [`expiry:${id}`]);
  if (took !== 'created') return await unheld(took, marks.giveBack, cors);
  let undo = marks.giveBack;
  if (!invoice) {
    // the Documents page's own count, moved on only by the press that finds it as it was (as Remind there does)
    const n = remindCount(f.row), was = Math.trunc(Number(f.row.remind_count) || 0), P = `presence_proposals?id=eq.${id}&site_id=eq.${c.site.id}`, at = new Date().toISOString();
    undo = async () => { const off = await marks.giveBack(); return (await twice(() => svc(`${P}&reminded_at=eq.${encodeURIComponent(at)}`, { method: 'PATCH', body: JSON.stringify({ reminded_at: f.row.reminded_at || null, remind_count: was }) }))) && off; };   // by its moment: never another press's
    const stamp = await svc(`${P}&status=eq.sent&remind_count=lt.${n + 1}${n === 0 ? '&reminded_at=is.null' : ''}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ reminded_at: at, remind_count: n + 1 }) }).catch(() => null);
    if (!stamp || !stamp.ok || !Array.isArray(stamp.json)) return await unheld('failed', undo, cors);
    if (!stamp.json.length) return await unheld('exists', marks.giveBack, cors);
  }

  // an invoice reminder is about money they owe, so it goes as today's do; a proposal's note can be unsubscribed from, like its recipe's
  const result: SendResult = {};
  const sent = await sendEmail(d.to.email, d.subject, html, brand, { critical: invoice, asBusiness: true, siteId: c.site.id, result }).catch(() => false);
  if (!sent && !unclear(result)) { const back = await undo(); return result.why === 'suppressed' ? refused(cors) : nothingWent('not_sent', back, cors); }

  // on the deal, as an email written from their record is (routes/record_email.ts)
  const at = new Date().toISOString(), said = sent ? body : `${body}\n\n(The email service gave no clear answer, so this one may not have arrived.)`;
  const [saved] = await Promise.all([!!dealId && keepOnDeal(c.site.id, dealId, principal, { activity_kind: 'email', body: loggedEmailBody(d.subject, said), occurred_at: at, via: 'app', subject: d.subject, ...(sent ? {} : { unsure: true }) }), sent && marks.sure()]);
  return sent ? went(d.to.email, saved, cors) : mayHaveGone(cors);
}
/** The email has gone, so the record must say so if it can, and once: a second try after a lost answer finds the first by its id. */
async function keepOnDeal(siteId: string, dealId: string, principal: Principal, detail: Record<string, unknown>): Promise<boolean> {
  const row = { id: crypto.randomUUID(), deal_id: dealId, site_id: siteId, kind: 'note', actor: principal.email || principal.userId || 'system', actor_kind: principal.kind, detail };
  return await twice(() => svc('presence_deal_events', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) }).then((r) => ({ ok: r.ok || r.status === 409 })));
}
const went = (to: string, saved: boolean, cors: Record<string, string>) => json({ data: { sent: true, saved, to }, message: saved ? 'Sent, and it’s on their record.' : `It went to ${to}, but we couldn’t keep a copy on their record.` }, 200, cors);

/** An enquiry's follow-up goes as a reply from the Inbox does: from the same route, kept on the enquiry, marked Replied. Nobody asked
 *  for it, though, so it can be unsubscribed from, as the automatic one can. */
async function sendEnquiry(c: Ctx, f: Case, body: string, jwt: string, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const { handleFormReply } = await import('./commercial.ts');   // before the marks: one that couldn't load would leave them behind
  // its own, and the two the automatic follow-ups ask: one that may have gone leaves the enquiry waiting, so nothing on it would stop them
  const marks = marker(c, 'lead_followup');
  const took = await marks.take(['hand', '1', '2'].map((n) => `enqfollow:${f.id}:${n}`));
  if (took !== 'created') return await unheld(took, marks.giveBack, cors);
  const result: SendResult = {};
  const r = await handleFormReply(new Request('https://studio.os/forms/reply', { method: 'POST', body: JSON.stringify({ body }) }), jwt, c.site, principal, f.id, cors, result, true).catch(() => null);
  const kept = r && r.ok ? ((await r.json().catch(() => null)) as { data?: { saved?: boolean } } | null)?.data?.saved !== false : false;
  // the sender's own answer counts too. Nothing in handleFormReply can fail once its email has gone, and if that ever changes, it still went
  if ((r && r.ok) || result.state === 'sent' || result.state === 'queued') { await marks.sure(); return went(f.draft!.to.email, kept, cors); }
  if (unclear(result)) return mayHaveGone(cors);
  const back = await marks.giveBack();
  return result.why === 'suppressed' ? refused(cors) : nothingWent('not_sent', back, cors);
}
