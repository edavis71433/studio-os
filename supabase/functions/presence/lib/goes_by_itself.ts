// ── WHAT GOES BY ITSELF, AND TO WHOM (sales item 417) ─────────────────────────────────────
// 1. Nothing goes by itself to somebody the studio took off its contact list, or deleted as a customer (sales item 469): not an invoice's reminder, the note about a late
//    fee, a payment part, a document's reminder or the note that it has a week left, nor a recurring invoice, which pauses
//    (routes/recurring_invoices.ts). What they owe stays owed, so the studio is
//    told once, with both ways on: send it yourself, or bring them back. What a person presses Send on still goes, and so does a
//    booking's own reminder. Somebody who can't be read is never "removed" and never "no email": the next run asks again.
// 2. A claim in the notice ledger is written before its email goes, so it already says the email went. When it didn't, the claim
//    comes off and the next run tries again; when it never will, or nobody can say, the claim stays and says that.
// Called by commerce/lifecycle.ts, and loaded only when one of these is due.
import { svc, mustRows } from './db.ts';
import { raiseNotice, raiseNoticeDetailed, clearNotice, unclaim } from './notice.ts';
import { HOLD_MS, SAME_KEY_MS, reminderLine } from './reminder_once.ts';
import { wentOut } from './went_out.ts';
import { DELETED_KEEP_DAYS } from './deleted_rows.ts';
import { studioZone, localClock } from './studio_clock.ts';
import { byEmails, byId, byIds, chunks, ids, ms, type Row } from './read_many.ts';
import { normEmail } from './contact_email.ts';
import { deletedCustomers } from './trash_quiet.ts';
import type { SendResult } from '../commerce/account.ts';

/** Who a deal's emails go to. `none`: the deal has nobody on it. `removed`: off the contact list since `at`, and not on it
 *  again under a new record; or `deleted`: the deal was made into a customer this studio deleted, whoever is on it (sales item
 *  469). `unread`: that couldn't be read, so nobody can say. `work` is the deal's title. */
export interface Who { kind: 'here' | 'none' | 'removed' | 'unread'; id: string; name: string; email: string; at: string; work: string; deleted?: true }
interface OnDeal { site_id: string; deal_id?: string | null }
const nobody = (kind: 'none' | 'unread', work = ''): Who => ({ kind, id: '', name: '', email: '', at: '', work });
const keys = (list: unknown[]): string[] => [...new Set(list.map((x) => String(x || '')).filter(Boolean))];
/** Who some deals go to, read together. A record merged into another is that one. */
export async function peopleOn(list: OnDeal[]): Promise<(x: OnDeal) => Who> {
  const read = async (table: string, cols: string, want: string[]) => (await Promise.all(chunks(want).map(async (c) => mustRows<Row>(await svc(`${table}?id=in.(${c.join(',')})&select=${cols}&limit=${c.length}`), table)))).flat();
  const people = new Map<string, Row>(), HOPS = 6, here = new Set<string>(), onList = (p: Row): string => `${p.site_id} ${normEmail(p.email)}`;
  let deals: Map<string, Row>, gone: Awaited<ReturnType<typeof deletedCustomers>>;
  try {
    deals = byId(await read('presence_deals', 'id,site_id,contact_id,title,converted_client_id', keys(list.map((x) => x.deal_id))));
    gone = await deletedCustomers(keys([...deals.values()].map((d) => d.converted_client_id)));
    let next = keys([...deals.values()].map((d) => d.contact_id));
    for (let i = 0; next.length && i < HOPS; i++) {
      const got = await read('presence_contacts', 'id,site_id,name,email,deleted_at,merged_into', next);
      for (const p of got) people.set(String(p.id), p);
      next = keys(got.map((p) => p.merged_into)).filter((id) => !people.has(id));
    }
    // taken off, and on the list again since (they wrote, or somebody added them): the deal keeps the old record. An address is one person's there
    const off = [...people.values()].filter((p) => p.deleted_at && !p.merged_into && normEmail(p.email));
    if (off.length) for (const p of await byEmails(`presence_contacts?site_id=in.(${ids(off.map((o) => o.site_id)).join(',')})&deleted_at=is.null&select=id,site_id,email`, 'email', keys(off.map((o) => normEmail(o.email))))) here.add(onList(p));
  } catch { return () => nobody('unread'); }
  return (x) => {
    const d = deals.get(String(x.deal_id || '')), work = String(d?.title || '').trim();
    let p = d && String(d.site_id) === String(x.site_id) ? people.get(String(d.contact_id || '')) : undefined;
    for (let i = 0; p?.merged_into && i < HOPS; i++) p = people.get(String(p.merged_into));
    if (p && String(p.site_id) !== String(x.site_id)) p = undefined;
    const cut = d && String(d.site_id) === String(x.site_id) ? gone.get(`${d.site_id}|${d.converted_client_id}`) : undefined;
    if (cut) return { kind: 'removed', id: String(p?.id || ''), name: String(p?.name || '').trim() || cut.name, email: String(p?.email || '').trim(), at: cut.at, work, deleted: true };
    if (!p) return nobody('none', work);
    return { kind: p.deleted_at && !here.has(onList(p)) ? 'removed' : 'here', id: String(p.id), name: String(p.name || '').trim(), email: String(p.email || '').trim(), at: String(p.deleted_at || ''), work };
  };
}
export const whoOn = async (x: OnDeal): Promise<Who> => (await peopleOn([x]))(x);

// ── what the studio is told ──
type About = 'money' | 'agreement' | 'proposal' | 'estimate';
interface Stopped extends OnDeal { who: Who; about: About }
const called = (who: Who): string => who.name || who.email || 'your client';
/** Why nothing goes to them by itself, inside a sentence. */
export const whyOff = (who: Who): string => (who.deleted ? `you deleted ${called(who)} as a customer` : `${called(who)} is off your contact list`);
/** One line for a person and a deal each time they are taken off, so its key names that moment. */
const removedPeriod = (dealId: unknown, who: Who): string => `removed:${dealId}:${who.id}:${who.at.replace(/\D/g, '').slice(0, 14)}`;
export const heldPartPeriod = (invoiceId: string): string => `invremind:${invoiceId}:byitself:off`;
/** How to have them back, on the studio's own clock: Recently deleted holds somebody for a month. */
export async function comesBack(siteId: string, who: Who, then: string): Promise<string> {
  const end = ms(who.at) + DELETED_KEEP_DAYS * 86_400_000;
  if (end <= Date.now()) return who.deleted ? 'start it on a new deal for them.' : `put their name and email on the deal again and ${then}.`;
  const last = localClock(await studioZone(siteId).catch(() => ''), end).ymd;
  return `bring them back and ${then}: Recently deleted keeps them until ${new Date(`${last}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })}.`;
}
/** The same after what they can press now: nothing brings back a customer whose month in Recently deleted is over. */
const orBack = async (siteId: string, who: Who, then: string): Promise<string> => (who.deleted && ms(who.at) + DELETED_KEEP_DAYS * 86_400_000 <= Date.now() ? '.' : `, or ${await comesBack(siteId, who, then)}`);
/** Say once that reminders stopped, for each person and deal. */
async function tellRemoved(list: Stopped[]): Promise<void> {
  const by = new Map(list.map((x) => [removedPeriod(x.deal_id, x.who), x]));
  if (!by.size) return;
  try {
    const told = new Set<string>(), site = new Map<string, string>();
    for (const c of chunks([...by.keys()])) for (const r of mustRows<Row>(await svc(`presence_plan_notices?kind=eq.deal_followup&period=in.(${c.map((p) => `"${p}"`).join(',')})&select=period&limit=${c.length}`), 'what the studio was told')) told.add(String(r.period));
    for (const [key, { who, about, site_id, deal_id }] of by) {
      if (told.has(key)) continue;
      if (!site.has(site_id)) site.set(site_id, String(mustRows<Row>(await svc(`presence_sites?id=eq.${site_id}&select=client_id&limit=1`), 'the studio')[0]?.client_id || ''));
      const clientId = site.get(site_id);
      if (!clientId || !deal_id) continue;
      await raiseNotice({ siteId: site_id, clientId, kind: 'deal_followup', period: removedPeriod(deal_id, who), headline: `Reminders to ${called(who)} have stopped`, push: false,
        body: `${who.deleted ? 'You deleted them as a customer' : 'They’re off your contact list'}, so our reminders about ${who.work || 'their deal'} have stopped. ${about === 'money' ? 'What they owe is still owed.' : `The ${about} is still waiting for them.`} Send it yourself from the deal${await orBack(site_id, who, 'the reminders go on')}` });
    }
  } catch { /* the next run says it */ }
}
/** Say once that a payment part didn't go by itself. */
export async function tellHeldPart(inv: { id: string; site_id: string; stripe_url?: string | null }, title: string, clientId: string, who: Who): Promise<void> {
  if (clientId) await raiseNotice({ siteId: inv.site_id, clientId, kind: 'deal_followup', period: heldPartPeriod(inv.id), headline: `${title} didn’t go by itself`, push: false,
    body: `It was set to go a few days before its date, but ${whyOff(who)}. ${inv.stripe_url ? 'Press Resend on it on the deal.' : `Press Send on it on the deal${await orBack(inv.site_id, who, 'it goes by itself')}`}` });   // with its link made it goes by itself within the day only, so that isn't promised
}

const feeOffPeriod = (invoiceId: string): string => `invremind:${invoiceId}:latefee:off`;
/** A late fee that was due and stays off (sales item 469): said once, on the invoice's own line, which is the mark too. True: it is
 *  left out. 'unread': nobody can say, or the studio couldn't be told, so nothing goes on and the next run asks again. */
export async function feeLeftOut(inv: { id: string; site_id: string; title?: string }, fee: string, clientId: string, who: Who): Promise<boolean | 'unread'> {
  if (!who.deleted) {
    const said = await svc(`presence_plan_notices?kind=eq.deal_followup&period=eq.${encodeURIComponent(feeOffPeriod(inv.id))}&select=id&limit=1`).catch(() => null);
    return said?.ok && Array.isArray(said.json) ? said.json.length > 0 : 'unread';
  }
  const told = await raiseNoticeDetailed({ siteId: inv.site_id, clientId, kind: 'deal_followup', period: feeOffPeriod(inv.id), push: false, headline: `Late fee left out: ${inv.title || 'Invoice'}`,
    body: `A late fee of ${fee} was due, as your settings say, but ${whyOff(who)}, so it wasn’t added and nobody was emailed. It won’t be added by itself later. To ask for it, change the invoice and add a line for it.` });
  return told === 'failed' ? 'unread' : true;
}

// ── a payment part whose link is made and that has no sent date (sales item 460) ──
/** The job's own mark, written before it saves the link: this part is on its way by itself. */
const goingPeriod = (invoiceId: string): string => `invremind:${invoiceId}:byitself:going`;
export const markGoing = async (inv: { id: string; site_id: string; title?: string }, clientId: string): Promise<boolean> =>
  (await raiseNoticeDetailed({ siteId: inv.site_id, clientId, kind: 'deal_followup', period: goingPeriod(inv.id), status: 'dismissed', push: false, headline: `${inv.title || 'A payment part'} is on its way by itself`, body: 'Its pay link is being made, and its email comes next.' })) !== 'failed';
const going = (invoiceId: string, clientId: string): string => `presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.deal_followup&period=eq.${encodeURIComponent(goingPeriod(invoiceId))}`;
/** Its email was refused, so it is with the studio now and never goes by itself again. */
export const unmarkGoing = async (invoiceId: string, clientId: string): Promise<void> => { await svc(going(invoiceId, clientId), { method: 'DELETE' }).catch(() => null); };
/** What the last run left of a part that has its link and no sent date. Its first email goes one time only and is kept under the
 *  invoice's own number (lib/email_outbox.ts), so that is asked first.
 *    { went }   it went then, or it waits there and will go: only the date was never written. Before sales item 460 such a part
 *               was reminded about: with a reminder they have its link too, so it is out since the first one ('reminder')
 *    'refused'  it was written, and the email service or the do-not-send list turned it down
 *    'ours'     the job made this link within the day and never got to the email: it goes now. The same email twice in that day is
 *               one to the sending service, whatever became of the first
 *    'asks'     the link was made some other way (somebody pressed Send), or the day has passed: nobody can say whether they have it
 *    'wait'     somebody is at it this minute
 *    'unread'   that couldn't be read: the next run asks again */
export async function leftPart(inv: { id: string; updated_at?: string | null }, clientId: string, nowMs: number): Promise<{ went: string; ours: boolean; how: 'email' | 'reminder' } | 'ours' | 'refused' | 'asks' | 'wait' | 'unread'> {
  if (nowMs - Date.parse(String(inv.updated_at || '')) < HOLD_MS) return 'wait';
  try {
    const [mail, lines] = await Promise.all([
      svc(`email_outbox?id=eq.${inv.id}&select=status,created_at,last_error&limit=1`).then((r) => mustRows<Row>(r, 'its email')[0]),
      clientId ? svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.deal_followup&period=like.${encodeURIComponent(`invremind:${inv.id}`)}*&select=period,body,created_at&order=created_at.asc&limit=100`).then((r) => mustRows<Row>(r, 'its lines')) : [],
    ]);
    const mark = lines.find((l) => l.period === goingPeriod(inv.id)), reminded = lines.find((l) => reminderLine(l.period, l.body));
    if (mail && nowMs - ms(mail.created_at) < HOLD_MS) return 'wait';
    if (mail) return wentOut(mail) ? { went: String(mail.created_at), ours: !!mark, how: 'email' } : 'refused';
    if (reminded) return { went: String(reminded.created_at), ours: false, how: 'reminder' };
    return mark && nowMs - ms(mark.created_at) < SAME_KEY_MS ? 'ours' : 'asks';
  } catch { return 'unread'; }
}

// ── who a reminder goes to ──
/** The reminders to send now, each with who it goes to, until `room` of them are found. Somebody taken off the list gets none, and
 *  the studio is told. Somebody who can't be read waits for the next run, and a leg with no email to go to for the overdue one,
 *  which the studio hears. None of those takes one of the run's places. `unread` hears of each that couldn't be read. */
export async function mayRemind<I extends OnDeal, S extends string>(list: Array<{ inv: I; slot: S }>, room: number, unread: (inv: I) => void = () => {}): Promise<Array<{ inv: I; slot: S; to: Who }>> {
  const go: Array<{ inv: I; slot: S; to: Who }> = [], off: Stopped[] = [];
  for (const part of chunks(list)) {
    if (go.length >= room) break;
    const on = await peopleOn(part.map((x) => x.inv));
    for (const x of part) {
      const to = on(x.inv);
      if (to.kind === 'removed') off.push({ site_id: x.inv.site_id, deal_id: x.inv.deal_id, who: to, about: 'money' });
      else if (to.kind === 'unread') unread(x.inv);
      else if ((to.email || x.slot === 'after') && go.length < room) go.push({ ...x, to });
    }
  }
  await tellRemoved(off);
  return go;
}
/** Where a document's reminder goes: their address, '' when the deal has none, or null when it mustn't go now. */
export async function documentTo(doc: { site_id: string; deal_id: string }, about: string): Promise<string | null> {
  const who = await whoOn(doc);
  if (who.kind === 'removed') await tellRemoved([{ site_id: doc.site_id, deal_id: doc.deal_id, who, about: about as About }]);
  return who.kind === 'removed' || who.kind === 'unread' ? null : who.email;
}

/** Take those lines down once they aren't so: the person is back, the deal has somebody else or is gone, nothing waits for them
 *  any more, or the part went. A read that fails leaves them all. */
export async function tidyRemoved(): Promise<void> {
  try {
    const lines = mustRows<Row>(await svc(`presence_plan_notices?kind=eq.deal_followup&status=eq.active&or=(period.like.${encodeURIComponent('"removed:*"')},period.like.${encodeURIComponent('"invremind:*:byitself*"')})&select=id,site_id,client_id,period&order=created_at.asc&limit=500`), 'the lines about people taken off');
    if (!lines.length) return;
    const of = (n: Row): string => String(n.period).split(':')[1];
    const people = lines.filter((n) => String(n.period).startsWith('removed:')), parts = lines.filter((n) => !people.includes(n));
    const waits = (table: string, status: string) => byIds(`${table}?status=eq.${status}&deleted_at=is.null&select=id,deal_id`, 'deal_id', ids(people.map(of)));
    const [invoices, ...rest] = await Promise.all([
      byIds('presence_invoices?select=id,site_id,deal_id,status,deleted_at,first_sent_at,stripe_url', 'id', ids(parts.map(of))),
      waits('presence_invoices', 'open'), waits('presence_contracts', 'sent'), waits('presence_proposals', 'sent'), waits('presence_estimates', 'sent'),
    ]);
    const waiting = new Set(rest.flat().map((r) => String(r.deal_id))), part = byId(invoices);
    const on = await peopleOn([...people.map((n) => ({ site_id: n.site_id, deal_id: of(n) })), ...invoices.map((v) => ({ site_id: v.site_id, deal_id: v.deal_id }))]);
    for (const n of lines) {
      const inv = part.get(of(n)), who = people.includes(n) ? on({ site_id: n.site_id, deal_id: of(n) }) : inv ? on({ site_id: inv.site_id, deal_id: inv.deal_id }) : nobody('none');
      const so = people.includes(n) ? waiting.has(of(n)) && String(n.period) === removedPeriod(of(n), who) : !!inv && inv.status === 'open' && !inv.deleted_at && !inv.first_sent_at;
      // sales item 460: why a part couldn't go stays until it went, by itself or by hand, or is no longer asked for
      if (/:byitself$/.test(String(n.period))) { if (!so) await clearNotice(String(n.client_id), 'deal_followup', String(n.period)); continue; }
      if (who.kind !== 'unread' && !(who.kind === 'removed' && so)) await clearNotice(String(n.client_id), 'deal_followup', String(n.period));
    }
  } catch { /* a line too many for an hour, never one too few */ }
}

// ── an email that went under a claim, and what became of it ──
/** `again`: it surely didn't go, and may later. `bad`: this one is never taken. `stopped`: nothing may go to them. `unsure`: no
 *  answer, so it may have gone. Pure. */
export function becameOf(ok: boolean, r: SendResult): 'sent' | 'again' | 'bad' | 'stopped' | 'unsure' {
  if (ok) return 'sent';
  if (r.why === 'no_answer') return 'unsure';
  if (r.why === 'service') {
    // this very email went before, with words a little different: the service remembers its key for a day
    if (r.status === 409) return /invalid_idempotent_request/.test(r.said || '') ? 'sent' : 'unsure';
    return r.status === 400 || r.status === 413 || r.status === 422 ? 'bad' : 'again';
  }
  return r.state ? 'stopped' : 'again';   // unsubscribed, or no email is set up here; with no answer at all, it never got as far as the service
}
/** What an automatic email's own line says became of it, read back from its headline (settleClaim's words, and those of a document's
 *  reminder): 'missed' never reached them. 'ran' is all a line from before sales item 417 can say: it says it went either way. Pure. */
export function claimSays(headline: unknown): 'ran' | 'maybe' | 'missed' {
  const said = /^(?:Follow-up \d|Reminder) (didn’t send|wasn’t emailed|may have gone)\b/.exec(String(headline ?? ''))?.[1];
  return !said ? 'ran' : said === 'may have gone' ? 'maybe' : 'missed';
}
/** What the claim is about: its own key and the key of the studio's line, "Follow-up 1", "Lena Ortiz", "Our follow-up email to them",
 *  and where their address is kept. */
export interface Claim { siteId: string; clientId: string; kind: 'lead_followup' | 'deal_followup'; period: string; failed: string; name: string; about: string; it: string; where: string }
/** After the send. 'again' is what the 15-minute job should hear as failed, so it comes back for it. */
export async function settleClaim(c: Claim, ok: boolean, r: SendResult): Promise<ReturnType<typeof becameOf>> {
  const came = becameOf(ok, r), claim = `presence_plan_notices?client_id=eq.${encodeURIComponent(c.clientId)}&kind=eq.${c.kind}&period=eq.${encodeURIComponent(c.period)}`;
  const note = (headline: string, body: string) => svc(claim, { method: 'PATCH', body: JSON.stringify({ headline: headline.slice(0, 200), body }) }).catch(() => null);
  const { siteId, clientId } = c, headline = `${c.name} didn’t send: ${c.about}`;
  const tell = (body: string) => c.kind === 'lead_followup' ? raiseNotice({ siteId, clientId, kind: 'lead_followup', period: c.failed, headline, body, push: false })
    : raiseNotice({ siteId, clientId, kind: 'deal_followup', period: c.failed, headline, body, push: false });
  if (came === 'sent') await clearNotice(c.clientId, c.kind, c.failed);   // an earlier try that failed is history now
  else if (came === 'again') {
    if (await unclaim(c.clientId, c.kind, c.period)) await tell(`${c.it} didn’t go out. We’ll try again soon. If this stays here, write to them yourself.`);
    else { await note(headline, `${c.it} didn’t go out, and it isn’t tried again.`); await tell(`${c.it} didn’t go out, and it isn’t tried again. Write to them yourself.`); }   // sales item 478
  } else if (came === 'bad') {
    await note(headline, `${c.it} was refused by the email service, so it never reached them.`);
    await tell(`${c.it} was refused by the email service. Check their email address ${c.where}, or write to them yourself.`);
  } else if (came === 'stopped') await note(`${c.name} wasn’t emailed: ${c.about}`, r.why === 'suppressed' ? 'They unsubscribed, or their address doesn’t take our email.' : 'Email isn’t set up here.');
  else await note(`${c.name} may have gone: ${c.about}`, 'The email service gave no answer, so it may have reached them. It isn’t tried again, so they never get it twice.');
  return came;
}
