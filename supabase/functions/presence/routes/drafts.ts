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
import { svc, mustRows, readAll, ReadFailed } from '../lib/db.ts';
import { byId, byIds, chunks, ids, newest, orNoTable, type Row } from '../lib/read_many.ts';
import { deletedCustomers, touchesIn, whoWrote } from '../lib/who_wrote.ts';
import { agreementsOf } from '../lib/deposit_agreement.ts';
import { dueMoves } from '../lib/due_moved.ts';
import type { SiteRow } from '../lib/site.ts';
import { normEmail } from '../lib/contact_email.ts';
import { studioZone, localClock } from '../lib/studio_clock.ts';
import { raiseNoticeDetailed, type RaiseOutcome } from '../lib/notice.ts';
import { claimSays } from '../lib/goes_by_itself.ts';
import { rateAllow } from '../lib/ratelimit.ts';
import { loggedEmailBody } from '../lib/email_log.ts';
import { wordsHtml, lastWord, QUOTE_EXPIRY_LEAD_DAYS } from '../lib/follow_ups.ts';
import { loadEmailBrand, EMAIL_BRAND_DEFAULT } from '../lib/email_brand.ts';
import { sendEmail, fromFor, platformSenderName, type SendResult } from '../commerce/account.ts';
import { automationSettings, followupSettingsOf, lateFeeDue, saidPaidPauses, invoiceReminderPeriod, AUTOMATION_COLS_0451, type AutomationSettings, type LateFeeSetting } from '../commerce/lifecycle.ts';
import { studioMember, homeReach, type AgencyMember } from '../agency/auth.ts';
import { studioOwnSite } from '../lib/studio_home.ts';
import { replacedBy, canRemind, remindCount, nextRemindAt } from './documents_list.ts';
import { flowLink, docLinkFor } from './sales.ts';
import {
  DRAFT_KINDS, LISTED, TOUCH_DAYS, SKIP_DAYS, PERSON_GAP_DAYS, FEE_SOON_DAYS, QUIET_WROTE_DAYS, invoiceState, invoiceCase, proposalState, proposalCase, enquiryState, enquiryCase, settle, stopWords, homeLine, readKey, dayOf,
  type Day, type DraftKind, type Found, type Person, type Stop, type Touch,
} from '../lib/drafts.ts';

export const DRAFT_BODY_MAX = 4000;   // as an Inbox reply
/** How long money given back on something else of the same deal holds a reminder: they are likely still talking. */
const DEAL_REFUND_DAYS = 30;
const DAY_MS = 86_400_000;
/** Two days between two emails to one person: so a proposal that ran out since its note went, and an enquiry answered by its
 *  follow-up, are read for this long after. Neither is drafted again; the rules see when the email went. */
const JUST_OVER_DAYS = PERSON_GAP_DAYS + 1;

type Case = Found & { row: Row; deal?: Row | null; claimed?: string[] };
interface Ctx { site: SiteRow; agencyId: string; clientId: string; day: Day; business: string; email: string; auto: AutomationSettings; fee: LateFeeSetting | null; skips: Map<string, string>;
  gone: () => Promise<Gone>; returns: () => Promise<Row[]>; disputes: () => Promise<Disputes> }
type Away = 'archived' | 'trashed' | 'deleted';
interface Gone { sites: Map<string, Away>; clients: Map<string, Away>; since: Map<string, string> }   // since: when each deleted customer went, by their number and by their address
interface Disputes { deals: Set<string>; contacts: Set<string>; clients: Set<string> }

const once = <T>(fn: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= fn()); };
const isoAgo = (nowMs: number, days: number) => new Date(nowMs - days * DAY_MS).toISOString();
const quoted = (v: string) => encodeURIComponent('"' + v.replace(/[\\"]/g, (c) => '\\' + c) + '"');

/** What was skipped and hasn't come back. A database without the Snooze table yet holds nothing back, as
 *  Home's list has it (agency/routes.ts), and one without the table after it has nobody leaving; any other failure is a failed read. */
const skipsOf = (agencyId: string, nowIso: string): Promise<Row[]> =>
  orNoTable('presence_needs_snoozes', readAll<Row>(`presence_needs_snoozes?agency_id=eq.${agencyId}&row_key=like.${encodeURIComponent('draft:')}*&until=gt.${encodeURIComponent(nowIso)}&select=row_key,until`, { order: 'row_key.asc', tiebreak: null, what: 'what was skipped' }));
/** The last day of each customer who is leaving the studio, or has left it (routes/customer_ending.ts), by their number. */
const lastDaysOf = async (siteId: string): Promise<Map<string, string>> =>
  new Map((await orNoTable('presence_customer_endings', readAll<Row>(`presence_customer_endings?studio_site_id=eq.${siteId}&stopped_at=is.null&select=id,client_id,last_day`, { order: 'last_day.asc', what: 'who is leaving' }))).map((r) => [String(r.client_id), String(r.last_day)]));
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
        deletedCustomers(site.id),
      ]);
      const sites = new Map(links.rows.map((l) => [String(l.site_id), l.status === 'archived' ? 'archived' : 'trashed'] as [string, Away]));
      const theirs = await byIds('presence_sites?select=id,client_id', 'id', ids([...sites.keys()]), 'id.asc');
      const clients = new Map([...theirs.filter((s) => s.client_id).map((s) => [String(s.client_id), sites.get(String(s.id))!] as [string, Away]), ...[...deleted.clients.keys()].map((k) => [k, 'deleted'] as [string, Away])]), since = deleted.since;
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
async function invoiceCases(ctx: Promise<Ctx>, siteId: string, nowMs: number): Promise<Case[]> {
  const S = `presence_invoices?site_id=eq.${siteId}`;
  const [c, open] = await Promise.all([ctx, readAll<Row>(`${S}&status=eq.open&deleted_at=is.null&payment_for=is.null&processing_since=is.null&stripe_url=not.is.null&or=(due_date.is.null,due_date.lte.${new Date(nowMs).toISOString().slice(0, 10)})&select=${INVOICE_COLS}`, { order: 'created_at.asc', what: 'overdue invoices' })]);
  const { day, auto } = c, late = open.rows.filter((v) => !invoiceState(v as never, day, auto.invoice_remind_after_days));
  if (!late.length) return [];
  const mine = ids(late.map((v) => v.id));
  const [moved, who, marks, parts, returns, agreement] = await Promise.all([
    dueMoves(late, nowMs),   // sales item 468
    peopleOf(c, ids(late.map((v) => v.deal_id))),
    Promise.all(chunks(mine, 20).map((part) => readAll<Row>(`presence_plan_notices?client_id=eq.${c.clientId}&kind=eq.deal_followup&or=(${part.map((id) => `period.like.${quoted(`invremind:${id}*`)}`).join(',')})&select=id,period,body,created_at`, { order: 'created_at.asc', what: 'the reminders that went' }))).then((x) => x.flatMap((r) => r.rows)),
    byIds(`${S}&status=eq.paid&deleted_at=is.null&select=id,payment_for,amount_cents,paid_at`, 'payment_for', mine),
    c.returns(),
    agreementsOf(late),
  ]);
  const today = localClock(day.tz, day.nowMs).ymd, refunds = returns.filter((r) => r.kind === 'refund');
  return late.map((v) => {
    const id = String(v.id), deal = who.deals.get(String(v.deal_id || '')) || null, p = who.person(deal, v), mineParts = parts.filter((x) => String(x.payment_for) === id);
    const own = new Set([id, ...mineParts.map((x) => String(x.id))]);
    const legs = marks.map((m) => ({ m, leg: new RegExp(`^invremind:${id}(?::(.*))?$`).exec(String(m.period || '')) })).filter((x) => x.leg).map((x) => ({ leg: x.leg![1] || '', at: String(x.m.created_at || ''), unsure: unsure(x.m), body: String(x.m.body || '') }));
    const reminders = legs.filter((l) => /^(before|due|after|again|latefee|now:[\d-]+|)$/.test(l.leg));
    // the day the app adds its late fee, when that is about to happen: that email changes the pay link
    const feeOn = legs.some((l) => l.leg === 'latefee:off') ? null : Array.from({ length: FEE_SOON_DAYS + 1 }, (_, n) => dayOf(new Date(day.nowMs + n * DAY_MS).toISOString(), day.tz)).find((d) => lateFeeDue({ ...v, first_sent_at: moved(v, day.tz) || v.first_sent_at }, c.fee, d, day.tz) > 0) || null;
    const f = invoiceCase(v as never, {
      reminders: reminders.filter((l) => !NOT_REACHED.test(l.body)), claimed: reminders.map((l) => l.leg),
      parts_cents: mineParts.reduce((n, x) => n + Math.max(0, Math.round(Number(x.amount_cents) || 0)), 0), part_paid_at: newest(mineParts.map((x) => x.paid_at)),
      returned: refunds.some((r) => own.has(String(r.invoice_id || ''))) ? 'this' : refunds.some((r) => !!v.deal_id && r.deal_id === v.deal_id && String(r.happened_at || '') > isoAgo(nowMs, DEAL_REFUND_DAYS)) ? 'deal' : null,
      says_paid: saidPaidPauses(v.client_says_paid), fee_on: feeOn && feeOn < today ? today : feeOn, touch: who.touch(v.deal_id), agreement: agreement(v),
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

// ── an enquiry that went quiet: who wrote, and who they are, is lib/who_wrote.ts's to say, as for the automatic follow-ups ──
const ENQUIRY_COLS = 'id,form_kind,name,email,message,status,spam,created_at,fields';
async function enquiryCases(ctx: Promise<Ctx>, siteId: string, nowMs: number): Promise<Case[]> {
  const S = `presence_form_submissions?site_id=eq.${siteId}`;
  // days either side: the rule counts the studio's own days, the read counts hours, and one followed up on its last day is read on
  const [c, lately] = await Promise.all([ctx, readAll<Row>(`${S}&spam=is.false&status=in.(new,read,replied)&created_at=gte.${encodeURIComponent(isoAgo(nowMs, QUIET_WROTE_DAYS + JUST_OVER_DAYS))}&created_at=lte.${encodeURIComponent(isoAgo(nowMs, 1))}&select=${ENQUIRY_COLS}`, { order: 'created_at.asc', what: 'enquiries' })]);
  const { day } = c, plan = followupSettingsOf(c.auto), answered = (e: Row) => { const w = lastWord(e); return !!w?.ours && w.at > nowMs - JUST_OVER_DAYS * DAY_MS; };
  const quiet = lately.rows.filter((e) => { const s = enquiryState(e as never, day, plan.days[0]); return !s || s.why === 'no_email' || answered(e); });
  if (!quiet.length) return [];
  const [people, marks, disputes, stopped, account, team] = await Promise.all([
    whoWrote(siteId, quiet, c.gone),
    Promise.all(chunks(ids(quiet.map((e) => e.id)), 20).map((part) => readAll<Row>(`presence_plan_notices?client_id=eq.${c.clientId}&kind=eq.lead_followup&period=in.(${part.flatMap((id) => ['1', '2', 'hand'].map((n) => quoted(`enqfollow:${id}:${n}`))).join(',')})&select=id,period,headline,body,created_at`, { order: 'created_at.asc', what: 'the follow-ups that went' }))).then((x) => x.flatMap((r) => r.rows)),
    c.disputes(), stoppedOf(c, quiet.map((e) => String(e.email || ''))),
    byIds('clients?deleted_at=is.null&select=id,email,contact_email', 'id', ids([c.clientId]), 'id.asc'),
    readAll<Row>(`presence_agency_members?agency_id=eq.${c.agencyId}&status=eq.active&select=id,email`, { order: 'created_at.asc', what: 'who works here' }).then((r) => r.rows),
  ]);
  /** The studio's own addresses: its account's, the one on its website, and those of whoever works there. */
  const here = new Set([c.email, ...account.flatMap((a) => [a.email, a.contact_email]), ...team.map((t) => t.email)].map(normEmail).filter(Boolean));
  return quiet.map((e) => {
    const id = String(e.id), email = normEmail(e.email), x = people.get(id)!, hand = marks.find((m) => m.period === `enqfollow:${id}:hand`);
    const f = enquiryCase(e as never, {
      ...x, yourself: here.has(email),
      auto: marks.filter((m) => !ours(m)).map((m) => ({ n: [1, 2].find((n) => m.period === `enqfollow:${id}:${n}`) || 0, at: String(m.created_at), says: claimSays(m.headline) })).filter((m) => m.n),
      hand: hand ? { at: String(hand.created_at), unsure: unsure(hand) } : null,
    }, { name: x.names[0] || '', email: String(e.email || '').trim(), gone: x.let_go ? 'deleted' : null, stopped: stopped.get(email) || null, disputed: x.contacts.some((k) => disputes.contacts.has(k)) }, c.business, plan, day);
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
  const at = new Date().toISOString();
  const [saved] = await Promise.all([!!dealId && keepOnDeal(c.site.id, dealId, principal, { activity_kind: 'email', body: loggedEmailBody(d.subject, body, !sent), occurred_at: at, via: 'app', subject: d.subject, ...(sent ? {} : { unsure: true }) }), sent && marks.sure()]);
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
