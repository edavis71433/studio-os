// ═══ DRAFTS FOR YOUR OK (sales item 210, Dec 21 2026) ═══════════════════════════════
//   GET  /sales/drafts                    every follow-up that is written and ready, each with who it
//                                         is to, why it is here today and the whole message; and the
//                                         ones left out, with why
//   POST /sales/drafts/send {key, body}   one message, to one person, on one press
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
//     windows send one email, and a recipe switched on later never repeats it. A send that surely
//     failed gives its marks back; one the email service never answered keeps them, as it may have gone
//   · every read is strict: a failed one is named (`failed`) or answers 502, never "nothing to send"
//   · Skip is Home's own Snooze (presence_needs_snoozes) on the draft's key, so there is no new table
// Only for the studio's own book: the people whose Home already shows its money, deals and enquiries
// (Owner, Admin, Account manager; agency/auth.ts homeReach), and never inside a client's workspace.
import { json } from '../../_shared/http.ts';
import { suppressionFor } from '../../_shared/email_infra.ts';
import type { Principal } from '../../_shared/auth.ts';
import { svc, mustRows, readAll, ReadFailed } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { tableMissing } from '../lib/table_missing.ts';
import type { SiteRow } from '../lib/site.ts';
import { normEmail, emailsMatch } from '../lib/contact_email.ts';
import { studioZone, localClock } from '../lib/studio_clock.ts';
import { raiseNoticeDetailed } from '../lib/notice.ts';
import { rateAllow } from '../lib/ratelimit.ts';
import { loggedEmailBody } from '../lib/email_log.ts';
import { wordsHtml, QUOTE_EXPIRY_LEAD_DAYS } from '../lib/follow_ups.ts';
import { loadEmailBrand } from '../lib/email_brand.ts';
import { sendEmail, type SendResult } from '../commerce/account.ts';
import { automationSettings, followupSettingsOf, lateFeeDue, saidPaidPauses, AUTOMATION_COLS_0451, type AutomationSettings, type LateFeeSetting } from '../commerce/lifecycle.ts';
import { studioMember, homeReach, type AgencyMember } from '../agency/auth.ts';
import { studioOwnSite } from '../lib/studio_home.ts';
import { replacedBy, canRemind, remindCount, nextRemindAt } from './documents_list.ts';
import { flowLink, docLinkFor } from './sales.ts';
import {
  DRAFT_KINDS, LISTED, TOUCH_DAYS, SKIP_DAYS, FEE_SOON_DAYS, QUIET_WROTE_DAYS, invoiceState, invoiceCase, proposalState, proposalCase, enquiryState, enquiryCase, settle, stopWords, homeLine, readKey, dayOf,
  type Day, type DraftKind, type Found, type Person, type Stop, type Touch,
} from '../lib/drafts.ts';

export const DRAFT_BODY_MAX = 4000;   // as an Inbox reply
/** How long money given back on another invoice of the same deal holds a reminder: they are likely still talking. */
const DEAL_REFUND_DAYS = 30;
const DAY_MS = 86_400_000;
const CHUNK = 40;   // ids or addresses in one read, so its address stays short

type Row = Record<string, any>;
type Case = Found & { row: Row; deal?: Row | null; claimed?: string[] };
interface Ctx { site: SiteRow; agencyId: string; clientId: string; day: Day; business: string; auto: AutomationSettings; fee: LateFeeSetting | null; skips: Map<string, string>;
  gone: () => Promise<Gone>; returns: () => Promise<Row[]>; disputes: () => Promise<Disputes> }
interface Gone { sites: Map<string, 'archived' | 'deleted'>; clients: Map<string, 'archived' | 'deleted'>; emails: Map<string, string> }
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

/** What was skipped and hasn't come back. A database without the Snooze table yet holds nothing back, as
 *  Home's list has it (agency/routes.ts); any other failure is a failed read. */
async function skipsOf(agencyId: string, nowIso: string): Promise<Row[]> {
  try {
    return (await readAll<Row>(`presence_needs_snoozes?agency_id=eq.${agencyId}&row_key=like.${encodeURIComponent('draft:')}*&until=gt.${encodeURIComponent(nowIso)}&select=row_key,until`, { order: 'row_key.asc', tiebreak: null, what: 'what was skipped' })).rows;
  } catch (e) {
    if (tableMissing(await svc('presence_needs_snoozes?select=row_key&limit=1').catch(() => null))) return [];
    throw e;
  }
}
// ── what every case is judged on ──────────────────────────────────────────────────────
async function context(site: SiteRow, agencyId: string, nowMs: number): Promise<Ctx> {
  const nowIso = new Date(nowMs).toISOString();
  const [tz, sets, who, skips] = await Promise.all([
    studioZone(site.id),
    svc(`presence_settings?site_id=eq.${site.id}&select=${AUTOMATION_COLS_0451},late_fee_mode,late_fee_value,late_fee_days&limit=1`).then((r) => mustRows<Row>(r, 'the studio’s settings')),
    svc(`presence_identity?site_id=eq.${site.id}&select=business_name&limit=1`).then((r) => mustRows<Row>(r, 'the studio’s name')),
    skipsOf(agencyId, nowIso),
  ]);
  const day: Day = { nowMs, tz: tz || null };
  const returns = once(async () => (await readAll<Row>(`presence_money_returns?site_id=eq.${site.id}&status=in.(pending,succeeded,open,lost)&select=id,invoice_id,deal_id,kind,status,happened_at`, { order: 'happened_at.asc', what: 'refunds and disputes' })).rows);
  return {
    site, agencyId, clientId: String(site.client_id || ''), day, business: String(who[0]?.business_name || '').trim(), auto: automationSettings(sets[0]), fee: sets[0] || null,
    skips: new Map(skips.map((r) => [String(r.row_key), String(r.until)])), returns,
    // customers the studio archived or deleted: by their site, by their customer record, and by address
    gone: once(async () => {
      const [links, deleted] = await Promise.all([
        readAll<Row>(`presence_agency_clients?agency_id=eq.${agencyId}&status=in.(archived,trashed)&select=site_id,status`, { order: 'site_id.asc', tiebreak: null, what: 'archived customers' }),
        readAll<Row>(`presence_deleted_customers?studio_site_id=eq.${site.id}&restored_at=is.null&select=id,client_id,email,deleted_at`, { order: 'deleted_at.asc', what: 'deleted customers' }),
      ]);
      const sites = new Map(links.rows.map((l) => [String(l.site_id), l.status === 'archived' ? 'archived' as const : 'deleted' as const]));
      const clients = new Map((sites.size ? await byIds('presence_sites?select=id,client_id', 'id', ids([...sites.keys()]), 'id.asc') : []).filter((s) => s.client_id).map((s) => [String(s.client_id), sites.get(String(s.id))!]));
      for (const d of deleted.rows) if (d.client_id) clients.set(String(d.client_id), 'deleted');
      return { sites, clients, emails: new Map(deleted.rows.filter((d) => d.email).map((d) => [normEmail(d.email), String(d.deleted_at || '')])) };
    }),
    // a dispute that is open, or that went against the studio, holds everything to that person
    disputes: once(async () => {
      const deals = ids((await returns()).filter((r) => r.kind === 'dispute').map((r) => r.deal_id));
      const rows = deals.length ? await byIds(`presence_deals?site_id=eq.${site.id}&select=id,contact_id,converted_client_id`, 'id', deals) : [];
      return { deals: new Set(deals), contacts: new Set(ids(rows.map((d) => d.contact_id))), clients: new Set(ids(rows.map((d) => d.converted_client_id))) };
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
async function peopleOf(c: Ctx, dealIds: string[]): Promise<{ deals: Map<string, Row>; person: (deal: Row | null | undefined) => Person; touch: (dealId: unknown) => Touch | null }> {
  const touchesP = byIds(`presence_deal_events?site_id=eq.${c.site.id}&kind=eq.note&created_at=gt.${encodeURIComponent(isoAgo(c.day.nowMs, TOUCH_DAYS + 1))}&select=id,deal_id,detail,created_at`, 'deal_id', dealIds);
  touchesP.catch(() => null);   // awaited below
  const deals = new Map((dealIds.length ? await byIds(`presence_deals?site_id=eq.${c.site.id}&select=id,stage,source,contact_id,converted_client_id,converted_site_id,deleted_at`, 'id', dealIds) : []).map((d) => [String(d.id), d]));
  const [people, gone, disputes, logged] = await Promise.all([
    byIds(`presence_contacts?site_id=eq.${c.site.id}&select=id,name,email,deleted_at`, 'id', ids([...deals.values()].map((d) => d.contact_id))), c.gone(), c.disputes(), touchesP,
  ]);
  const touches = logged.filter((e) => ['call', 'email', 'meeting'].includes(String(e.detail?.activity_kind))).map((e) => ({ deal: String(e.deal_id), kind: e.detail.activity_kind as Touch['kind'], at: String(e.detail.occurred_at || e.created_at) })).sort((a, b) => a.at.localeCompare(b.at));
  const byId = new Map(people.map((p) => [String(p.id), p]));
  const stopped = await stoppedOf(c, people.map((p) => String(p.email || '')));
  return { deals, touch: (id) => touches.filter((t) => t.deal === String(id || '')).pop() || null, person: (d) => {
    const p = d?.contact_id ? byId.get(String(d.contact_id)) : null, email = String(p?.email || '').trim();
    return { name: String(p?.name || '').trim(), email, stopped: stopped.get(normEmail(email)) || null,
      gone: !d ? null : d.source === 'example' ? 'example' : d.deleted_at || p?.deleted_at ? 'deleted' : gone.clients.get(String(d.converted_client_id || '')) || gone.sites.get(String(d.converted_site_id || '')) || null,
      disputed: !!d && (disputes.deals.has(String(d.id)) || disputes.contacts.has(String(d.contact_id || '')) || disputes.clients.has(String(d.converted_client_id || ''))) };
  } };
}

// ── the three cases ───────────────────────────────────────────────────────────────────
const INVOICE_COLS = 'id,deal_id,number,title,purpose,amount_cents,status,deleted_at,due_date,created_at,updated_at,first_sent_at,stripe_url,processing_since,payment_for,late_fee_cents,late_fee_waived_at,client_says_paid';
/** A ledger row that found nobody to email, or whose email didn't go: it holds its leg, but nobody was reminded. */
const NOT_REACHED = /no client email|wasn’t told|didn’t go out/;
async function invoiceCases(ctx: Promise<Ctx>, siteId: string, nowMs: number): Promise<Case[]> {
  const S = `presence_invoices?site_id=eq.${siteId}`;
  const [c, open] = await Promise.all([ctx, readAll<Row>(`${S}&status=eq.open&deleted_at=is.null&payment_for=is.null&processing_since=is.null&stripe_url=not.is.null&or=(due_date.is.null,due_date.lte.${new Date(nowMs).toISOString().slice(0, 10)})&select=${INVOICE_COLS}`, { order: 'created_at.asc', what: 'overdue invoices' })]);
  const { day, auto } = c, late = open.rows.filter((v) => !invoiceState(v as never, day, auto.invoice_remind_after_days));
  if (!late.length) return [];
  const mine = ids(late.map((v) => v.id));
  const [who, marks, parts, returns] = await Promise.all([
    peopleOf(c, ids(late.map((v) => v.deal_id))),
    Promise.all(chunks(mine, 20).map((part) => readAll<Row>(`presence_plan_notices?client_id=eq.${c.clientId}&kind=eq.deal_followup&or=(${part.map((id) => `period.like.${quoted(`invremind:${id}*`)}`).join(',')})&select=id,period,body,created_at`, { order: 'created_at.asc', what: 'the reminders that went' }))).then((x) => x.flatMap((r) => r.rows)),
    byIds(`${S}&status=eq.paid&deleted_at=is.null&select=id,payment_for,amount_cents,paid_at`, 'payment_for', mine),
    c.returns(),
  ]);
  const today = localClock(day.tz, day.nowMs).ymd;
  return late.map((v) => {
    const id = String(v.id), deal = who.deals.get(String(v.deal_id || '')) || null, p = who.person(deal), mineParts = parts.filter((x) => String(x.payment_for) === id);
    const own = new Set([id, ...mineParts.map((x) => String(x.id))]);
    const legs = marks.map((m) => ({ m, leg: new RegExp(`^invremind:${id}(?::(.*))?$`).exec(String(m.period || '')) })).filter((x) => x.leg).map((x) => ({ leg: x.leg![1] || '', at: String(x.m.created_at || ''), body: String(x.m.body || '') }));
    const reminders = legs.filter((l) => /^(before|due|after|again|latefee|now:[\d-]+|)$/.test(l.leg));
    // the day the app adds its late fee, when that is about to happen: that email changes the pay link
    const feeOn = Array.from({ length: FEE_SOON_DAYS + 1 }, (_, n) => dayOf(new Date(day.nowMs + n * DAY_MS).toISOString(), day.tz)).find((d) => lateFeeDue(v, c.fee, d) > 0) || null;
    const f = invoiceCase(v as never, {
      reminders: reminders.filter((l) => !NOT_REACHED.test(l.body)), claimed: reminders.map((l) => l.leg),
      parts_cents: mineParts.reduce((n, x) => n + Math.max(0, Math.round(Number(x.amount_cents) || 0)), 0), part_paid_at: newest(mineParts.map((x) => x.paid_at)),
      returned: returns.some((r) => r.kind === 'refund' && (own.has(String(r.invoice_id || '')) || (!!v.deal_id && r.deal_id === v.deal_id && String(r.happened_at || '') > isoAgo(nowMs, DEAL_REFUND_DAYS)))),
      says_paid: saidPaidPauses(v.client_says_paid), fee_on: feeOn && feeOn < today ? today : feeOn, touch: who.touch(v.deal_id),
    }, { ...p, disputed: p.disputed || returns.some((r) => r.kind === 'dispute' && own.has(String(r.invoice_id || ''))) }, c.business, { on: auto.invoice_reminders, after_days: auto.invoice_remind_after_days, again: auto.invoice_overdue_repeat }, day);
    return { ...f, row: v, deal, claimed: reminders.map((l) => l.leg) };
  });
}

const PROPOSAL_COLS = 'id,deal_id,title,line_items,status,version,sent_at,first_viewed_at,expires_at,decided_at,created_at,reminded_at,remind_count,deleted_at';
async function proposalCases(ctx: Promise<Ctx>, siteId: string, nowMs: number): Promise<Case[]> {
  const S = `presence_proposals?site_id=eq.${siteId}&deleted_at=is.null`, nowIso = new Date(nowMs).toISOString();
  const [c, { rows: soon }] = await Promise.all([ctx, readAll<Row>(`${S}&status=eq.sent&expires_at=gt.${encodeURIComponent(nowIso)}&expires_at=lte.${encodeURIComponent(isoAgo(nowMs, -QUOTE_EXPIRY_LEAD_DAYS))}&select=${PROPOSAL_COLS}`, { order: 'expires_at.asc', what: 'proposals about to run out' })]), { day } = c;
  if (!soon.length) return [];
  const mine = ids(soon.map((d) => d.id)), dealIds = ids(soon.map((d) => d.deal_id));
  const [who, marks, sameDeal] = await Promise.all([
    peopleOf(c, dealIds),
    Promise.all(chunks(mine).map((part) => readAll<Row>(`presence_plan_notices?client_id=eq.${c.clientId}&kind=eq.deal_followup&period=in.(${part.flatMap((id) => [quoted(`expiry:${id}`), quoted(`remind:${id}`)]).join(',')})&select=id,period,headline,created_at`, { order: 'created_at.asc', what: 'the reminders that went' }))).then((x) => x.flatMap((r) => r.rows)),
    byIds(`${S}&select=${PROPOSAL_COLS}`, 'deal_id', dealIds),
  ]);
  return soon.map((d) => {
    const id = String(d.id), deal = who.deals.get(String(d.deal_id || '')) || null;
    const note = marks.find((m) => m.period === `remind:${id}`), expiry = marks.find((m) => m.period === `expiry:${id}`);
    const replaced = replacedBy('proposal', d, sameDeal);
    const f = proposalCase(d as never, {
      replaced: !!replaced, deal: !deal || deal.deleted_at ? 'gone' : deal.stage === 'lost' ? 'lost' : 'open',
      reminded: { count: remindCount(d), at: d.reminded_at || null, next_at: nextRemindAt(d), may: canRemind('proposal', d, nowIso, deal?.stage, replaced) },
      touch: who.touch(d.deal_id), auto_note: { spent: !!note, at: note && /^Reminder sent/.test(String(note.headline || '')) ? String(note.created_at) : null }, expiry_note_at: expiry ? String(expiry.created_at) : null,
    }, who.person(deal), c.business, c.auto.quote_expiry_reminders, day);
    return { ...f, row: d, deal };
  });
}

const ENQUIRY_COLS = 'id,form_kind,name,email,message,status,spam,created_at,fields';
async function enquiryCases(ctx: Promise<Ctx>, siteId: string, nowMs: number): Promise<Case[]> {
  const site = `site_id=eq.${siteId}`, S = `presence_form_submissions?${site}`;
  // one day either side: the rule counts the studio's own days, the read counts hours
  const [c, lately] = await Promise.all([ctx, readAll<Row>(`${S}&spam=is.false&status=in.(new,read,replied)&created_at=gte.${encodeURIComponent(isoAgo(nowMs, QUIET_WROTE_DAYS + 1))}&created_at=lte.${encodeURIComponent(isoAgo(nowMs, 1))}&select=${ENQUIRY_COLS}`, { order: 'created_at.asc', what: 'enquiries' })]);
  const { day } = c, quiet = lately.rows.filter((e) => !enquiryState(e as never, day));
  if (!quiet.length) return [];
  const mine = ids(quiet.map((e) => e.id)), emails = [...new Set(quiet.map((e) => normEmail(e.email)))], since = encodeURIComponent(String(quiet[0].created_at));
  const [people, later, booked, wrote, bySource, marks, gone, disputes, stopped] = await Promise.all([
    byEmails(`presence_contacts?${site}&select=id,name,email,client_id,deleted_at`, 'email', emails),
    byEmails(`${S}&spam=is.false&created_at=gt.${since}&select=id,email,created_at`, 'email', emails),
    byEmails(`presence_appointments?${site}&created_at=gt.${since}&select=id,customer_email,created_at`, 'customer_email', emails),
    byEmails(`presence_support_requests?${site}&updated_at=gt.${since}&select=id,requester,created_at,updated_at`, 'requester', emails),
    byIds(`presence_deals?${site}&deleted_at=is.null&select=id,source_submission_id`, 'source_submission_id', mine),
    Promise.all(chunks(mine, 20).map((part) => readAll<Row>(`presence_plan_notices?client_id=eq.${c.clientId}&kind=eq.lead_followup&period=in.(${part.flatMap((id) => ['1', '2', 'hand'].map((n) => quoted(`enqfollow:${id}:${n}`))).join(',')})&select=id,period,created_at`, { order: 'created_at.asc', what: 'the follow-ups that went' }))).then((x) => x.flatMap((r) => r.rows)),
    c.gone(), c.disputes(), stoppedOf(c, emails),
  ]);
  const contactIds = ids(people.map((p) => p.id));
  const [dealsOf, touches] = await Promise.all([
    byIds(`presence_deals?${site}&deleted_at=is.null&select=id,contact_id`, 'contact_id', contactIds),
    byIds(`presence_person_events?${site}&kind=in.(call,email,meeting)&deleted_at=is.null&occurred_at=gt.${since}&select=id,contact_id,occurred_at`, 'contact_id', contactIds),
  ]);
  const after = (rows: Row[], col: string, at: string, email: string, on: string, e: Row) => rows.some((r) => normEmail(r[col]) === email && String(r[at] || '') > on && String(r.id) !== String(e.id));
  return quiet.map((e) => {
    const id = String(e.id), email = normEmail(e.email), at = String(e.created_at);
    const theirs = people.filter((p) => normEmail(p.email) === email), live = theirs.filter((p) => !p.deleted_at), has = new Set(theirs.map((p) => String(p.id)));
    // deleted after they wrote: the studio let them go. Someone who wrote again since is a new enquiry
    const let_go = (gone.emails.get(email) || '') > at || (!live.length && theirs.some((p) => String(p.deleted_at || '') > at));
    const f = enquiryCase(e as never, {
      wrote_back: after(later, 'email', 'created_at', email, at, e) || after(wrote, 'requester', 'updated_at', email, at, e), booked: after(booked, 'customer_email', 'created_at', email, at, e),
      customer: bySource.some((d) => String(d.source_submission_id) === id) || live.some((p) => !!p.client_id) || dealsOf.some((d) => has.has(String(d.contact_id))),
      auto_at: newest(marks.filter((m) => m.period === `enqfollow:${id}:1` || m.period === `enqfollow:${id}:2`).map((m) => m.created_at)), hand_at: newest(marks.filter((m) => m.period === `enqfollow:${id}:hand`).map((m) => m.created_at)),
      touched_at: newest(touches.filter((t) => has.has(String(t.contact_id))).map((t) => t.occurred_at)),
    }, { name: String(e.name || '').trim() || String(live[0]?.name || '').trim(), email: String(e.email || '').trim(), gone: let_go ? 'deleted' : null, stopped: stopped.get(email) || null, disputed: theirs.some((p) => disputes.contacts.has(String(p.id))) }, c.business, followupSettingsOf(c.auto), day);
    return { ...f, row: e };
  });
}

/** Every case, settled: what is ready, and what isn't and why. A case whose reads failed is named in `failed`; a read
 *  they all need that fails throws. */
async function loadDrafts(site: SiteRow, agencyId: string): Promise<{ c: Ctx; cases: Case[]; failed: DraftKind[] }> {
  const nowMs = Date.now(), ctx = context(site, agencyId, nowMs);
  const read = { proposal: proposalCases, invoice: invoiceCases, enquiry: enquiryCases };
  const got = await Promise.allSettled(DRAFT_KINDS.map((k) => read[k](ctx, String(site.id), nowMs)));
  const c = await ctx;   // the studio's day, settings and skips: without them nothing can be judged
  const failed = DRAFT_KINDS.filter((_, i) => got[i].status === 'rejected');
  got.forEach((g, i) => { if (g.status === 'rejected') console.error(`[drafts] the ${DRAFT_KINDS[i]} drafts couldn't be read: ${String((g.reason as Error)?.message || g.reason)}`); });
  const cases = got.flatMap((g) => (g.status === 'fulfilled' ? g.value : []));
  return { c, cases: settle(cases, c.skips, c.day) as Case[], failed };
}

/** Home's one row: how many are waiting, or null for none. `failed` when some couldn't be read, so Home says its list is partial. */
export async function draftsForHome(site: SiteRow, agencyId: string): Promise<{ row: ReturnType<typeof homeLine>; failed: boolean }> {
  const { cases, failed } = await loadDrafts(site, agencyId);
  return { row: homeLine(cases.flatMap((f) => (f.draft ? [f.draft] : []))), failed: failed.length > 0 };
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

async function listDrafts(site: SiteRow, member: AgencyMember, cors: Record<string, string>): Promise<Response> {
  const { c, cases, failed } = await loadDrafts(site, member.agency_id), today = localClock(c.day.tz, c.day.nowMs).ymd;
  return json({ data: {
    drafts: cases.flatMap((f) => (f.draft ? [f.draft] : [])),
    left_out: cases.filter((f) => f.stop && LISTED.has(f.stop.why)).map((f) => ({ kind: f.kind, id: f.id, who: f.who, what: f.what, why: stopWords(f.kind, f.stop!, today), href: f.href, ...(f.stop!.why === 'skipped' ? { key: f.key } : {}) })),
    failed, skip_days: SKIP_DAYS, body_max: DRAFT_BODY_MAX,
  } }, 200, cors);
}

/** A record the list no longer holds: what became of it, read on its own. */
async function whatHappened(c: Ctx, kind: DraftKind, id: string): Promise<Stop> {
  const one = async (table: string, cols: string) => mustRows<Row>(await svc(`${table}?id=eq.${id}&site_id=eq.${c.site.id}&select=${cols}&limit=1`), 'that record')[0] as never;
  if (kind === 'invoice') { const v = await one('presence_invoices', INVOICE_COLS); return (v && invoiceState(v, c.day, c.auto.invoice_remind_after_days)) || { why: 'gone' }; }
  if (kind === 'enquiry') { const e = await one('presence_form_submissions', ENQUIRY_COLS); return (e && enquiryState(e, c.day)) || { why: 'gone' }; }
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
  if (now?.draft && now.draft.key !== b.key) return json({ error: 'changed', message: 'This changed since you opened it, so nothing was sent. Here it is as it stands now.', draft: now.draft }, 409, cors);
  if (!now?.draft) return json({ error: 'stopped', message: `${stopWords(asked.kind, now?.stop || await whatHappened(c, asked.kind, asked.id), today)} Nothing was sent.` }, 409, cors);
  return asked.kind === 'enquiry' ? await sendEnquiry(c, now, body, jwt, principal, cors) : await sendDocument(c, now, body, today, principal, cors);
}

/** A write that has to land if it can: tried twice. False when it didn't. */
const twice = async (write: () => Promise<{ ok: boolean }>): Promise<boolean> => { const go = () => write().then((r) => r.ok, () => false); return (await go()) || (await go()); };

// ── the send-once marks ───────────────────────────────────────────────────────────────
/** Marks on the ledger the automatic reminders ask, written before the email. They hold no name, address or words. */
function marker(c: Ctx, kind: 'deal_followup' | 'lead_followup') {
  const made: string[] = [];
  return {
    /** 'created': this press holds it. 'exists': it went already. 'failed': nobody can say, so nothing may go. */
    take: async (period: string) => {
      const r = await raiseNoticeDetailed({ siteId: c.site.id, clientId: c.clientId, kind, period, status: 'dismissed', headline: 'Reminder sent', body: 'Sent from Drafts for your OK.' });
      if (r === 'created') made.push(period);
      return r;
    },
    /** False when one may still be there. */
    giveBack: async (): Promise<boolean> => !made.length || await twice(() => svc(`presence_plan_notices?client_id=eq.${c.clientId}&kind=eq.${kind}&period=in.(${made.map(quoted).join(',')})`, { method: 'DELETE' })),
  };
}
const already = (cors: Record<string, string>) => json({ error: 'already_sent', message: 'This one just went, from another window, someone else here or an automatic reminder. Nothing was sent twice.' }, 409, cors);
const unmarked = (cors: Record<string, string>) => json({ error: 'write_failed', message: 'We couldn’t note that this is being sent, so nothing went out. Try again in a moment.' }, 502, cors);
const notSent = (cors: Record<string, string>) => json({ error: 'not_sent', message: 'That didn’t go out, and nothing changed. Try again in a moment.' }, 502, cors);
const mayHaveGone = (cors: Record<string, string>) => json({ error: 'may_have_gone', message: 'The email service didn’t answer, so this may have gone. To be safe, it’s off this list now. Look for a reply before you write to them.' }, 502, cors);
/** It surely didn't go, but its marks wouldn't come off: every list now counts it as sent. */
const stuck = (cors: Record<string, string>) => json({ error: 'stopped', message: 'That didn’t go out, and we couldn’t clear our own note that it did, so it’s off this list now. Write to them yourself this time.' }, 502, cors);
const refused = (cors: Record<string, string>) => json({ error: 'stopped', message: 'Their address can’t be emailed. Nothing was sent.' }, 409, cors);

/** An invoice's reminder, or a proposal's note: the words, then its own button, built from the record as it is now. */
async function sendDocument(c: Ctx, f: Case, body: string, today: string, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const d = f.draft!, id = d.id, dealId = String(f.row.deal_id || ''), invoice = f.kind === 'invoice', brand = await loadEmailBrand(c.site.id);
  const url = invoice ? String(f.row.stripe_url || '') : await flowLink(c.site.id, dealId, id);
  if (!url || !/^https:\/\//.test(url)) return json({ error: 'no_link', message: 'The button’s link couldn’t be made, so nothing was sent.' }, 502, cors);
  const doc = invoice ? await docLinkFor('invoice', id, c.site.id).catch(() => null) : null;
  const href = (u: string) => u.replace(/"/g, '&quot;');
  const html = `${wordsHtml(body)}<p class="cta"><a href="${href(url)}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">${d.button} →</a></p>`
    + (doc && /^https:\/\//.test(doc) ? `<p style="margin-top:8px"><a href="${href(doc)}" style="color:${brand.accentDark}">View the invoice →</a></p>` : '');

  const marks = marker(c, 'deal_followup');
  const first = await marks.take(invoice ? `invremind:${id}:now:${today}` : `expiry:${id}`);
  if (first !== 'created') return first === 'exists' ? already(cors) : unmarked(cors);
  let undo = marks.giveBack;
  if (invoice) {
    // and the automatic reminder's own leg, so switching the recipe on later doesn't send the same thing again.
    // Taken since the record was read: that reminder just went by itself, so this one doesn't
    const had = f.claimed || [], leg = had.some((l) => l === 'after' || l === '') ? 'again' : 'after', took = await marks.take(`invremind:${id}:${leg}`);
    if (took === 'failed') return (await undo()) ? unmarked(cors) : stuck(cors);
    if (took === 'exists' && !had.includes(leg)) { await undo(); return already(cors); }
  } else {
    // the Documents page's own count, moved on only by the press that finds it as it was (as Remind there does)
    const n = remindCount(f.row), was = Math.trunc(Number(f.row.remind_count) || 0), P = `presence_proposals?id=eq.${id}&site_id=eq.${c.site.id}`;
    const stamp = await svc(`${P}&status=eq.sent&remind_count=lt.${n + 1}${n === 0 ? '&reminded_at=is.null' : ''}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ reminded_at: new Date().toISOString(), remind_count: n + 1 }) }).catch(() => null);
    if (!stamp || !stamp.ok || !Array.isArray(stamp.json)) return (await undo()) ? unmarked(cors) : stuck(cors);
    if (!stamp.json.length) { await undo(); return already(cors); }
    undo = async () => { const off = await marks.giveBack(); return (await twice(() => svc(`${P}&remind_count=eq.${n + 1}`, { method: 'PATCH', body: JSON.stringify({ reminded_at: f.row.reminded_at || null, remind_count: was }) }))) && off; };
  }

  // an invoice reminder is about money they owe, so it goes as today's do; a proposal's note can be unsubscribed from, like its recipe's
  const result: SendResult = {};
  const sent = await sendEmail(d.to.email, d.subject, html, brand, { critical: invoice, asBusiness: true, siteId: c.site.id, result }).catch(() => false);
  if (!sent && result.why !== 'no_answer') { const back = await undo(); return result.why === 'suppressed' ? refused(cors) : back ? notSent(cors) : stuck(cors); }

  // on the deal, as an email written from their record is (routes/record_email.ts)
  const at = new Date().toISOString(), said = sent ? body : `${body}\n\n(The email service didn’t answer, so this one may not have arrived.)`;
  const saved = !!dealId && await keepOnDeal(c.site.id, dealId, principal, { activity_kind: 'email', body: loggedEmailBody(d.subject, said), occurred_at: at, via: 'app', subject: d.subject });
  return sent ? went(d.to.email, saved, cors) : mayHaveGone(cors);
}
/** The email has gone, so the record must say so if it can. */
async function keepOnDeal(siteId: string, dealId: string, principal: Principal, detail: Record<string, unknown>): Promise<boolean> {
  const row = { deal_id: dealId, site_id: siteId, kind: 'note', actor: principal.email || principal.userId || 'system', actor_kind: principal.kind, detail };
  return await twice(() => svc('presence_deal_events', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) }));
}
const went = (to: string, saved: boolean, cors: Record<string, string>) => json({ data: { sent: true, saved, to }, message: saved ? 'Sent, and it’s on their record.' : `It went to ${to}, but we couldn’t keep a copy on their record.` }, 200, cors);

/** An enquiry's follow-up goes as a reply from the Inbox does: from the same route, kept on the enquiry, marked Replied. */
async function sendEnquiry(c: Ctx, f: Case, body: string, jwt: string, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const marks = marker(c, 'lead_followup');
  const first = await marks.take(`enqfollow:${f.id}:hand`);
  if (first !== 'created') return first === 'exists' ? already(cors) : unmarked(cors);
  const { handleFormReply } = await import('./commercial.ts');
  const result: SendResult = {};
  const r = await handleFormReply(new Request('https://studio.os/forms/reply', { method: 'POST', body: JSON.stringify({ body }) }), jwt, c.site, principal, f.id, cors, result).catch(() => null);
  if (r && r.ok) return went(f.draft!.to.email, ((await r.json().catch(() => null)) as { data?: { saved?: boolean } } | null)?.data?.saved !== false, cors);
  if (result.why === 'no_answer') return mayHaveGone(cors);
  const back = await marks.giveBack();
  return result.why === 'suppressed' ? refused(cors) : back ? notSent(cors) : stuck(cors);
}
