// ── WHO WROTE, AND WHO THEY ARE (sales items 210 and 417) ───────────────────────────────
// Has somebody who sent an enquiry been heard from since, or answered? They may write from another address of theirs, and an
// answer can land in the Inbox, in a project, on the form again, as a booking, or in Didn't land. The automatic follow-ups
// (commerce/lifecycle.ts) looked for the enquiry's own address only, so one went to people who had answered. Drafts for your OK
// (routes/drafts.ts) asks the same here, so the two can't say different things of one person.
// Every read is strict: one that fails throws ReadFailed, and is never taken for "they didn't answer".
import { fetchT } from '../../_shared/fetch_t.ts';
import { readAll, ReadFailed } from './db.ts';
import { UUID_RE } from './uuid.ts';
import { normEmail } from './contact_email.ts';
import { dealOutcome, readCloseDates } from './deal_closes.ts';
import { IMPORT_UNDO_HOURS } from '../routes/contacts_more.ts';
import { byEmails, byId, byIds, chunks, ids, ms, type Row } from './read_many.ts';

const SIGN_IN_MS = 3000;   // how long the sign-in service has to say whose a sign-in is

/** The last word on an enquiry, as the record holds it: the studio's newest reply, else when they wrote.
 *  Null when it was marked Replied with no reply kept: nobody can say when. Pure. */
export function lastWord(e: { created_at?: unknown; status?: unknown; fields?: unknown }): { at: number; ours: boolean } | null {
  const msOf = (v: unknown): number | null => { const t = Date.parse(String(v ?? '')); return Number.isFinite(t) ? t : null; };
  const f = e.fields && typeof e.fields === 'object' ? e.fields as Record<string, unknown> : {};
  const replies = (Array.isArray(f.__studio_replies) ? f.__studio_replies : []).map((r: any) => msOf(r?.at)).filter((t: number | null): t is number => t !== null);
  if (replies.length) return { at: Math.max(...replies), ours: true };
  const wrote = msOf(e.created_at);
  return wrote === null || String(e.status || '') === 'replied' ? null : { at: wrote, ours: false };
}

export interface Touch { kind: 'call' | 'email' | 'meeting'; at: string; unsure?: boolean }
const LOGGED = ['call', 'email', 'meeting'];
/** The calls, emails and meetings among a deal's notes, oldest first. */
export const touchesIn = (notes: Row[]): Array<Touch & { deal: string }> => notes.filter((e) => LOGGED.includes(String(e.detail?.activity_kind)))
  .map((e) => ({ deal: String(e.deal_id), kind: e.detail.activity_kind as Touch['kind'], at: String(e.detail.occurred_at || e.created_at), unsure: e.detail.unsure === true })).sort((a, b) => a.at.localeCompare(b.at));

/** The customers this studio deleted: by their number, and when each went, by their number and by their address. */
export interface Deleted { clients: Map<string, string>; since: Map<string, string> }
export async function deletedCustomers(siteId: string): Promise<Deleted> {
  const deleted = await readAll<Row>(`presence_deleted_customers?studio_site_id=eq.${siteId}&restored_at=is.null&select=id,client_id,email,deleted_at`, { order: 'deleted_at.asc', what: 'deleted customers' });
  const back = await byIds(`presence_service_links?agency_site_id=eq.${siteId}&status=eq.active&select=id,customer_client_id`, 'customer_client_id', ids(deleted.rows.map((d) => d.client_id)));
  // deleted, then added again under the same number: the old deletion stays on file, and the studio's link with them is there
  // once more. A contact says nothing of it, since Recently deleted can bring one back by itself
  const again = new Set(back.map((l) => String(l.customer_client_id))), clients = new Map<string, string>(), since = new Map<string, string>();
  for (const d of deleted.rows.filter((d) => !again.has(String(d.client_id)))) {
    if (d.client_id) clients.set(String(d.client_id), 'deleted');
    for (const k of [String(d.client_id || ''), normEmail(d.email)]) if (k) since.set(k, String(d.deleted_at || ''));   // the newest last, as they were read
  }
  return { clients, since };
}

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

/** What is known of whoever sent an enquiry. */
export interface EnquiryPerson {
  wrote_back: boolean;          // since the last word on it: another enquiry, or a message, from any address of theirs
  unchecked: boolean;           // someone wrote since then, and nobody can say just now whether it was them
  booked: boolean;              // a booking since they wrote
  made_deal: boolean;           // a deal was made from it
  customer: boolean;            // they have a deal that isn't lost, or a customer record
  closed: boolean;              // a deal of theirs was closed as Not a fit since they wrote: that is the studio's answer
  touched_at: string | null;    // the newest call, email or meeting the studio logged with them, or its newest answer to them anywhere else
  let_go: boolean;              // since they wrote, their customer or every contact of theirs was deleted
  names: string[];              // on the enquiry, then on the records of theirs that are still here
  contacts: string[];           // every record of theirs
}
/** That, for each of one site's enquiries (id, name, email, status, created_at, fields), by the enquiry's id. */
export async function whoWrote(siteId: string, quiet: Row[], deleted: () => Promise<Deleted> = () => deletedCustomers(siteId)): Promise<Map<string, EnquiryPerson>> {
  if (!quiet.length) return new Map();
  const site = `site_id=eq.${siteId}`, S = `presence_form_submissions?${site}`;
  const mine = ids(quiet.map((e) => e.id)), emails = [...new Set(quiet.map((e) => normEmail(e.email)))].filter(Boolean);
  const since = encodeURIComponent(String(quiet.reduce((a, b) => (ms(b.created_at) < ms(a.created_at) ? b : a)).created_at));   // the oldest of them
  const PEOPLE = `presence_contacts?${site}&select=id,name,email,client_id,came_in,created_at,deleted_at,merged_into,merge_record`;
  // what came from these addresses: every enquiry, with what the studio answered. And since, a booking, or an email that waits in Didn't land
  const from = (list: string[]) => Promise.all([
    byEmails(`${S}&spam=is.false&select=id,email,status,created_at,fields`, 'email', list),
    byEmails(`presence_appointments?${site}&created_at=gt.${since}&select=id,customer_email,created_at`, 'customer_email', list),
    byEmails(`presence_inbound_held?${site}&created_at=gt.${since}&select=id,from_email,created_at`, 'from_email', list),
  ]);
  const saidP = saidSince(site, since);
  saidP.catch(() => null);   // awaited below
  const [people, filed, own, bySource, gone, accounts] = await Promise.all([
    byEmails(PEOPLE, 'email', emails),
    byEmails(`presence_person_emails?${site}&select=id,email,contact_id,client_id`, 'email', emails),
    from(emails),
    byIds(`presence_deals?${site}&deleted_at=is.null&select=id,source_submission_id`, 'source_submission_id', mine),
    deleted(),
    // whoever signs in with one of these addresses, as the Inbox knows a customer (inbound_email.ts matchSiteIdentity): their card may hold only a phone number
    Promise.all(['email', 'contact_email'].map((col) => byEmails('clients?deleted_at=is.null&select=id,email,contact_email', col, emails, 'id.asc'))).then((x) => x.flat()),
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
  /** Taken off as the import they came in with was undone, which it can be for a day (contacts_more.ts): nobody was let go. */
  const undone = (p: Row) => p.came_in === 'import' && ms(p.deleted_at) - ms(p.created_at) <= IMPORT_UNDO_HOURS * 3_600_000;
  /** A customer the studio still has. */
  const there = (k: unknown) => !!k && gone.clients.get(String(k)) !== 'deleted' && (!numbers.includes(String(k)) || kept.some((r) => String(r.id) === String(k)));
  return new Map(quiet.map((e) => {
    const id = String(e.id), email = normEmail(e.email), at = ms(e.created_at), word = lastWord(e)?.at || at;
    const filing = filed.find((f) => normEmail(f.email) === email), them = whose(book, email, filing), theirs = [...them.values()], live = theirs.filter((p) => !p.deleted_at);
    const all = new Set([email, ...[...theirs, ...book.mails.filter((m) => them.has(String(m.contact_id)))].map((x) => normEmail(x.email)).filter(Boolean)]), hers = (list: string[] | null) => !!list?.some((a) => all.has(a));
    const others = asked.filter((r) => String(r.id) !== id && hers([normEmail(r.email)])), deals = book.deals.filter((d) => them.has(String(d.contact_id)));
    // every customer they are or were: on file for their address, signing in with it, on a record of theirs, or made by a deal. And when
    // the studio last deleted one of those, or one with this address. Someone added again since is here
    const signsIn = accounts.filter((a) => [a.email, a.contact_email].some((x) => normEmail(x) === email) && links.some((l) => String(l.customer_client_id) === String(a.id)));
    const customers = [filing?.client_id, ...signsIn.map((a) => a.id), ...theirs.map((p) => p.client_id), ...deals.map((d) => d.converted_client_id)].map((k) => String(k || ''));
    const left = Math.max(0, ...[...customers, email].map((k) => ms(gone.since.get(k))));
    const cut = left > at && !live.some((p) => ms(p.created_at) > left);
    // The app files an empty contact for whoever writes in (lib/lead_contact.ts), so one with this address doesn't say who they are: all
    // their records do. Merging someone, or taking them off the contact list, leaves their customer and their deals where they were
    // (sales.ts). A deal lost before they wrote is over, and a won one is once the customer it made was deleted and their contact with it
    const lost = (d: Row) => dealOutcome(d) === 'lost', closedOn = (d: Row) => closes.closedAt[String(d.id)];
    const counts = (d: Row) => { const p = them.get(String(d.contact_id))!; return lost(d) ? !closedOn(d) && ms(d.updated_at) > at : !dealOutcome(d) || !p.deleted_at || !(d.converted_client_id || p.client_id); };
    const touched = Math.max(0, ...book.logs.filter((t) => them.has(String(t.contact_id))).map((t) => ms(t.occurred_at)), ...onDeals.filter((t) => !t.unsure && deals.some((d) => String(d.id) === t.deal)).map((t) => ms(t.at)),
      ...said.filter((l) => hers(l.to) && !hers(l.by)).map((l) => l.at), ...others.map((r) => lastWord(r)).map((w) => (w?.ours ? w.at : 0)));
    return [id, {
      // an email still in Didn't land counts from the day they wrote: nobody may have seen it
      wrote_back: others.some((r) => ms(r.created_at) > word) || said.some((l) => l.at > word && hers(l.by)) || held.some((h) => ms(h.created_at) > at && hers([normEmail(h.from_email)])),
      unchecked: said.some((l) => l.at > word && (!l.by || !l.to)),
      booked: booked.some((b) => ms(b.created_at) > at && hers([normEmail(b.customer_email)])),
      made_deal: bySource.some((d) => String(d.source_submission_id) === id),
      customer: customers.some(there) || (!cut && deals.some(counts)),
      closed: deals.some((d) => lost(d) && ms(closedOn(d)) > at),
      touched_at: touched ? new Date(touched).toISOString() : null,
      let_go: cut || (!live.length && theirs.some((p) => ms(p.deleted_at) > at && !undone(p))),
      names: [e, ...live].map((p) => String(p.name || '').trim()).filter(Boolean), contacts: theirs.map((p) => String(p.id)),
    }] as [string, EnquiryPerson];
  }));
}

/** For the automatic follow-ups: may one go on this enquiry now? Never once they've been heard from or answered, nor to somebody
 *  who has a deal, is a customer or was let go: the studio deals with those from there, as Drafts for your OK says. 'wait' when that
 *  can't be read, or somebody wrote and nobody can say who just now: the next run asks again. Read once for each site. */
export function stillQuiet(due: Array<Row & { site_id: string }>): (e: Row & { site_id: string }) => Promise<'go' | 'stop' | 'wait'> {
  const sites = new Map<string, Promise<Map<string, EnquiryPerson> | null>>();
  return async (e) => {
    if (!sites.has(e.site_id)) sites.set(e.site_id, whoWrote(e.site_id, due.filter((d) => d.site_id === e.site_id)).catch((err) => { console.error(`[follow-ups] who wrote couldn't be read, so none goes: ${String(err?.message || err)}`); return null; }));
    const x = (await sites.get(e.site_id)!)?.get(String(e.id));
    if (!x || x.unchecked) return 'wait';
    return x.made_deal || x.wrote_back || x.booked || x.customer || x.closed || x.let_go || ms(x.touched_at) > (lastWord(e)?.at ?? 0) ? 'stop' : 'go';
  };
}
