// ── Builder items 546 and 794: "Erase this person", "Download what we keep", and an enquiry back from Recently deleted ─────
// Whole-product check of Nov 29 2026 (operations and trust): every client site's privacy page
// says a visitor who sent a message, booked or left a review can ask to have it deleted
// (lib/legal_pages.ts), and there was no way to do it: deleting a contact only hid them.
//   GET  /sales/contacts/:id/erase   what will go for good, and what is kept and why
//   POST /sales/contacts/:id/erase   {confirm: their email, or "erase" for someone with none}
// It removes, for this business only: their enquiries and the files sent with them (those in
// Recently deleted too), their bookings and the reminders about them, their reviews, the contact
// with their to-dos and timeline (the database takes those with the contact), and any older
// record of theirs merged into this one. Round eight (review 07 #4): also their other addresses,
// the emails sent to them from their record, email from them that didn't land, and a message or
// booking left with their phone number and no email (not what is, or may be, somebody else's on a shared number: review
// of item 867, Dec 22); matched under every address of theirs, and
// exactly (review L13 #1: an underscore in an address found nothing of theirs). Kept: deals and invoices, which are the business's own
// money records (the deal stays, without them on it), and an unsubscribe, so they are never
// emailed again. Each step is safe to repeat; the first that fails stops the run and says which.
// A line goes in presence_erasures (migration 0358) with the counts and who did it, never the
// person's details. Only the business's owner or its studio may erase; a team seat can't.
//   POST /sales/enquiries/:id/restore   a deleted enquiry back (lib/deleted_rows.ts)
//
// Builder item 794 (reports/data-requests-2026-12-19.md, option A, "finish the person's record"):
//   GET  /people/data?contact=<id>, POST /people/data {contact | email}   Download what we keep: one zip (lib/person_copy.ts)
//   POST /people/find {contact | email}           what is kept, as the erase would say it (Settings' Look them up)
//     Builder item 867: `phone` too, on find, erase and data: the one person here who has the number (lib/person_by_phone.ts)
//   GET  /people/erase?contact=<id>               what will go, as above
//   POST /people/erase {contact | email, confirm, also}
//   GET  /people/erasures                         each erase, dated, its counts and who; never who went
//   GET  /people/erasures/:id/again               after a restore brought rows back: what would go again
//   POST /people/erasures/:id/again {confirm: "erase", people: [the ones ticked]}
// Erase now also reaches the newsletters sent to them, the conversations they started by email,
// emails to them in the outbox, the bell's notices about what they sent, notes and logged emails on
// their deals, AI summaries of them, their name on the list of deleted customers, and (ticked by a
// person, since only a name links them) testimonials and Google review copies under their name. An
// email with no record finds what they sent. The /people routes sit outside /sales, so a plan with
// a website and no sales tools answers its visitors too (middleware/feature.ts has no area for it).
// The erase line keeps keyed fingerprints of their addresses (lib/person_copy.ts eraseMarks), so
// Erase again finds them after a restore (docs/RUN-SHEET.md, Restore), while naming nobody.
// Builder item 871: and the Prospects list (lib/person_prospects.ts): a business whose deal is with them or that carries
// their own name, with its notes, pitch pack and call-backs; any other that points to them is named, and ticked or left,
// in the download too. A pitch pack for another business that names theirs is offered to tick.
// Review of 794a (Dec 20): an erase takes every record of theirs under their addresses, live or deleted (H1);
// Erase again reads only rows dated before the erase it repeats, offers a phone match only to tick, and shows
// each person it found (H2, M3); a failed read never turns into "erased" (M1); whoever may download may look
// (M2); a copy carries no other signer's details (M4) and no row that only shares their phone; a run that stops
// part way still writes its line (L1); any of their addresses confirms (L2); on a studio's own site only its
// Owners and Admins download (L3); fingerprints are per business (L4); an address travels in a body (L7).
// Builder item 1026 (Dec 26): what its readers left open. A number is read the way people write one (phoneTails); the record
// they had before, deleted, goes with the one they have now (same number, same name, no email of its own), and one merged
// twice goes too; a visit or review on somebody else's record stays unless they signed it, and the record is named; with no
// record of theirs, the window says who signed; and what may stay is read to its end, so an erase always ends.
import { json } from '../../_shared/http.ts';
import type { Principal } from '../../_shared/auth.ts';
import type { SiteRow } from '../lib/site.ts';
import { ReadFailed, svc, svcPages } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { filePathsOf, removeFormFiles } from '../lib/form_files.ts';
import { restoreEnquiry } from '../lib/deleted_rows.ts';
import { forgetWhoWasAsked, removeSurveyAnswers, reviewAsksOf, surveyAnswersFor, type ReviewAsk, type SurveyAnswer } from '../lib/survey_answers.ts';
import { ownNames, prospectsAbout, removeNamedPacks, removeProspects, stripDealFacts, withoutFacts, type NamedPack, type ProspectsOf } from '../lib/person_prospects.ts';   // builder item 871
import { cleanEmail, copyZip, eraseMarks, erasureWords, markKeys, marked, emailValue as markEmail, phoneTail, phoneTails, phoneValues, phoneValueWas, type PersonCopy } from '../lib/person_copy.ts';
import { byPhone } from '../lib/person_by_phone.ts';
import { phoneHas, phonePattern } from '../lib/record_search.ts';
import { phoneWords } from '../lib/documents.ts';

const rows = (r: { ok?: boolean; json?: unknown } | null | undefined): any[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as any[] : []);
/** Round eight, review L13 #1: an email as a PostgREST ilike value. The search may find more than
 *  the person (an underscore, a star or a percent sign stands for any letter there, as Postgres reads
 *  it), never less; every row found is then kept only when its address is exactly theirs (sameEmail).
 *  Deleting `_ % * \ , ( )` instead made john_doe@ a search for johndoe@, which found nothing of theirs. */
const emailValue = (e: string) => encodeURIComponent(String(e || '').trim().toLowerCase());
const sameEmail = (a: unknown, b: string) => String(a ?? '').trim().toLowerCase() === b;
/** Pure: may this caller erase a person on this site? The owner on their own site, a co-owner
 *  seat, the studio inside its client, or platform staff. Not a staff, designer or reviewer seat. */
export const mayErase = (p: Pick<Principal, 'member'> & { member?: { role?: string } | null }): boolean => !p.member || p.member.role === 'business_owner';
/** Builder item 794, pure: may this caller see what is kept about one person (Download what we keep,
 *  the list of erases)? Whoever holds the book: the owner, a co-owner or staff seat, the studio inside
 *  its client, platform staff. Never a Designer, Developer or reviewer seat (their own route lists
 *  refuse them first), and a studio teammate whose role reaches only the website, or nothing, gets
 *  no seat on the studio's home and no way into a client (agency/auth.ts homeReach, lib/scope.ts). */
export const mayCopy = (p: Pick<Principal, 'member'> & { member?: { role?: string } | null }): boolean => !p.member || p.member.role === 'business_owner' || p.member.role === 'business_staff';

/** Who a request names: their record, or an email alone (builder item 794), or a phone number with no record (Erase again, and builder item 867). */
export interface PersonKey { contactId?: string; email?: string; phone?: string; /** builder item 871, Erase again only: one business on the Prospects list */ prospectId?: string }
interface Who { prospectId?: string; contact: any | null; merged: any[]; ids: string[]; email: string; phone: string; name: string }

export interface ErasePlan {
  name: string; email: string; merged_ids: string[];
  /** round eight, review 07 #4: every address they are known by here, their phone, and the rows the
   *  first erase left behind: other addresses, emails sent to them, email from them that didn't land */
  emails: string[]; phone: string; /** builder item 867: the numbers whose messages and bookings go, a second one too */ phones?: string[];
  enquiries: Array<{ id: string; fields: unknown }>; deleted_enquiries: Array<{ id: string; files: string[]; row_id?: string }>;
  bookings: string[]; reviews: string[]; todos: number; timeline: number; deals: number; invoices: number;
  sent_emails: string[]; held_emails: string[]; other_addresses: string[];
  /** builder item 794: the places the first erase missed */
  has_record?: boolean; newsletters?: string[]; threads?: string[]; outbox?: string[]; deal_notes?: string[]; summaries?: string[]; time_notes?: string[];
  /** builder item 871: the businesses on the Prospects list that are surely theirs; the deals that stay, and which of
   *  them have a phone, website and address in their notes that "→ Deal" wrote */
  prospects?: Array<{ id: string; name: string; phone: string; with: string }>; deal_ids?: string[]; deal_facts?: number;
  deleted_customers?: string[]; survey_answers?: string[]; agreements?: number; shown_reviews?: number;
  /** builder item 883: the lines that say a review was asked for at their address; each line stays, without it */
  review_asks?: Array<Pick<ReviewAsk, 'id' | 'detail'>>;
  /** review of 794a: the record's own id, carried with the plan (M1), and every other record of theirs, live or deleted (H1) */
  contact_id?: string; other_records?: string[];
  /** re-review of 794a (3): each of those records by name, so a shared office address shows whose record it is */
  other_names?: string[];
  /** the records that share an address with them and stay, by name; and the addresses their fingerprints come from:
   *  their main address first, never a staying record's main address (the coordinator's rule of Dec 20) */
  stay_lines?: string[]; mark_emails?: string[];
  /** the records one of their addresses comes off (it was let in there as an other address) */
  taken_from?: string[];
  /** testimonials and Google review copies under their name: a person ticks the ones that are theirs */
  maybe?: { testimonials: Array<{ id: string; author: string; quote: string; shown: boolean }>; google: Array<{ id: string; reviewer: string; comment: string }>; time?: Array<{ id: string; day: string; customer: string; note: string }>; prospects?: Array<{ id: string; name: string; phone: string; why: string }>; packs?: NamedPack[] };
  /** builder item 1026: with no record, the names signed on what only a phone number led to: it may be two people's */
  signers?: string[];
  /** the business writes notes on the time it logs (sales item 199), so one may name them in a way no search finds */
  time_kept?: boolean;
  /** the words of each note on time logged that goes, for whoever may read them; `time_hidden`: the caller may not, so
   *  neither these nor the ones to tick carry a word, and this many may be about them (second read of sales item 199, 2) */
  time_going?: Array<{ id: string; day: string; customer: string; note: string }>; time_hidden?: number;
  /** a list that came back full: the run goes round again before the person is erased */
  more: boolean;
}
const LIST = 500;
type Rows = { ok?: boolean; json?: unknown } | null;
/** Review of 794a (H2): Erase again reads only what is dated before the erase it repeats, what a restore brought back. */
const upTo = (before: string | undefined, col = 'created_at') => (before ? `&${col}=lte.${encodeURIComponent(before)}` : '');
/** Builder item 685: a place that can't be looked through stops the look-up, the copy and the erase before anything is
 *  done, and the answer names it (index.ts says a ReadFailed's own words). Never "erased" with something of theirs left. */
const looked = (reads: Rows[], where: string): void => {
  if (reads.some((r) => !r || !r.ok)) throw new ReadFailed(where, 0, `We couldn’t look through ${where} just now, so we stopped there and changed nothing. Try again in a moment.`);
};

/** A list read to its end; null when a page of it can't be read. For what may stay: what came with a number of theirs, or
 *  hangs on another person's record. 500 rows that stay brought every round back to the same 500, and the erase erased
 *  nothing and never ended (builder item 1026). */
const readWhole = async (path: string): Promise<Rows> => { const r = await svcPages(path, 'id'); return r && !r.truncated ? { ok: true, json: r.rows } : null; };
/** The records merged into these, and into those in turn, the nearest first: a record merged twice is still theirs (builder
 *  item 1026: it stayed behind, hidden, with its name and number). */
async function mergedInto(siteId: string, ids: string[], before = ''): Promise<any[]> {
  const out: any[] = [], seen = new Set(ids);
  for (let next = ids; next.length;) {
    const m = await readWhole(`presence_contacts?site_id=eq.${siteId}&merged_into=in.(${next.join(',')})${upTo(before)}&select=*`);
    looked([m], 'their older records');
    const found = rows(m).filter((x) => UUID_RE.test(String(x.id)) && !seen.has(String(x.id)));
    next = found.map((x) => String(x.id)); next.forEach((x) => seen.add(x)); out.push(...found);
  }
  return out;
}
/** Who the key names on this site. Null when a read failed: nothing is guessed. `below`: the records it was led here from. */
async function whoIs(siteId: string, key: PersonKey, before = '', below: string[] = []): Promise<Who | 'not_found' | null> {
  if (key.contactId) {
    const c = await svc(`presence_contacts?id=eq.${key.contactId}&site_id=eq.${siteId}${upTo(before)}&select=*&limit=1`).catch(() => null);
    if (!c || !c.ok) return null;
    const contact = rows(c)[0];
    if (!contact) return 'not_found';
    const into = String(contact.merged_into || '').toLowerCase(), led = [...below, key.contactId];
    if (UUID_RE.test(into) && !led.includes(into)) { const w = await whoIs(siteId, { contactId: into }, before, led); if (w !== 'not_found') return w; }   // the record it was merged into is the person's
    const merged = await mergedInto(siteId, [key.contactId], before);
    const email = String(contact.email || '').trim();
    return { contact, merged, ids: [key.contactId, ...merged.map((x) => String(x.id))], email, phone: phoneTail(contact.phone) || merged.map((x) => phoneTail(x.phone)).find(Boolean) || '', name: String(contact.name || email || 'This person') };
  }
  if (key.prospectId) {
    const r = await svc(`presence_prospects?id=eq.${key.prospectId}&site_id=eq.${siteId}${upTo(before)}&select=id,business_name&limit=1`).catch(() => null);
    if (!r || !r.ok) return null;
    return rows(r)[0] ? { prospectId: key.prospectId, contact: null, merged: [], ids: [], email: '', phone: '', name: String(rows(r)[0].business_name || 'A business') } : 'not_found';
  }
  if (key.phone && !key.email) return { contact: null, merged: [], ids: [], email: '', phone: phoneTail(key.phone), name: phoneWords(phoneTail(key.phone)) };
  const e = cleanEmail(key.email);
  if (!e) return 'not_found';
  // their record, by its main address, or by the main address of a record merged into it (that one is the record).
  // An address that is only another record's other address (sales item 202) is not that record's person: a company may
  // have let it in (the coordinator's rule of Dec 20). It is then the address alone, and gatherPerson names its holder
  const c = await svc(`presence_contacts?site_id=eq.${siteId}&email=ilike.${emailValue(e)}${upTo(before)}&select=id,email,merged_into,deleted_at&limit=20`).catch(() => null);
  if (!c || !c.ok) return null;
  const mine = rows(c).filter((x) => sameEmail(x.email, e));
  // review of 794a (H1): a deleted record and a live one may share an address (the unique index skips deleted
  // rows); the live one leads, and gatherPerson takes every other record under their addresses too
  const hit = mine.find((x) => !x.merged_into && !x.deleted_at) || mine.find((x) => !x.merged_into) || mine[0];
  const cid = hit ? String(hit.merged_into || hit.id) : '';
  if (UUID_RE.test(cid)) { const w = await whoIs(siteId, { contactId: cid }, before); if (w !== 'not_found') return w; }
  return { contact: null, merged: [], ids: [], email: e, phone: '', name: e };
}

/** Everything kept about them here, read once, as the database keeps it. Null when a read failed. */
export interface Gathered {
  who: Who; emails: string[]; addresses: any[]; otherRecords: any[];
  /** the records that share an address with them and stay (Dec 20 rule); `mail`: so does what was sent from it */
  stays: any[]; takenFrom: any[];
  enquiries: any[]; deletedEnquiries: any[]; bookings: any[]; reviews: any[]; sentEmails: any[]; heldEmails: any[];
  newsletters: any[]; threads: any[]; outbox: any[]; deletedCustomers: any[];
  /** builder item 863: their answers to the project survey */
  surveys: SurveyAnswer[]; reviewAsks: ReviewAsk[];
  prospects: ProspectsOf;
  todos: any[]; timeline: any[]; deals: any[]; dealNotes: any[]; invoices: any[]; agreements: any[]; summaries: any[]; timeNotes: any[]; timeKept: boolean;
  timeLine: (x: any) => { id: string; day: string; customer: string; note: string };
  maybe: NonNullable<ErasePlan['maybe']>; more: boolean;
  /** builder item 867: the numbers of theirs that nobody else here has, and those somebody else has too, with what stays */
  phones: string[]; sharedPhones: Array<{ phone: string; left: number }>;
  /** builder item 1026: what has an address of theirs and is on somebody else's record, which stays; and, for somebody with
   *  no record, the names signed on what is known by a number alone */
  onOthers: Array<{ row: any; bookings: number; reviews: number }>; signers: string[];
}
/** `before`: Erase again's date bound (H2). `typed`: the number they were looked up by, which may be on no record of
 *  theirs. `phones`: what was left with a number of theirs and no email may be someone else's (byNumber below says whose).
 *  The copy, which goes to the person, holds what came under the numbers nobody else here has ('sure'), or nothing that
 *  only shares a number ('none': review of 794a, M4). `prospects`: the businesses on the Prospects list a person ticked as
 *  theirs, for the copy (builder item 871). */
export async function gatherPerson(siteId: string, who: Who, opts: { before?: string; phones?: 'sure' | 'none'; typed?: string; prospects?: string[] } = {}): Promise<Gathered | null> {
  const b = upTo(opts.before), bDel = upTo(opts.before, 'deleted_at');
  const none = Promise.resolve({ ok: true, json: [] as unknown[] });
  const lower = (xs: unknown[]) => [...new Set(xs.map((e) => String(e ?? '').trim().toLowerCase()).filter((e) => e.includes('@')))];
  // their other addresses (sales item 202), so their messages under any of them are found too
  const pe0 = who.ids.length ? await svc(`presence_person_emails?site_id=eq.${siteId}&contact_id=in.(${who.ids.join(',')})${b}&select=id,email&limit=${LIST}`).catch(() => null) : await none;
  if (!pe0 || !pe0.ok) return null;
  // Which records go (review of 794a, H1; the coordinator's rule of Dec 20): the person's record, the records merged
  // into it, and every other record, live or deleted, whose main address is one of those main addresses, with the
  // records merged into it. An other address (presence_person_emails) never leads to another record: a company the
  // person works for may share one, and an erase can't be undone. A record joined to them only by an other address, in
  // either direction, stays, named in the dialog; where one of their main addresses sits on it as an other address,
  // that address comes off it, since the address is theirs.
  const mains = lower([who.email, ...who.merged.map((x) => x.email)]);
  const same = await Promise.all(mains.map((e) => svc(`presence_contacts?site_id=eq.${siteId}&email=ilike.${emailValue(e)}${b}&select=*&limit=50`).catch(() => null)));
  if (!same.every((r) => r && r.ok)) return null;
  const going = new Set(who.ids);
  const fresh = (x: any) => UUID_RE.test(String(x?.id)) && !going.has(String(x.id));
  const others = [...new Map(same.flatMap((r) => rows(r)).filter((x) => fresh(x) && mains.some((e) => sameEmail(x.email, e))).map((x) => [String(x.id), x])).values()];
  // the ones merged into another first, the farthest one before them, as the erase goes
  const withOlder = async (xs: any[]) => { const ids = xs.map((x) => String(x.id)); return xs.length ? [...(await mergedInto(siteId, ids, opts.before)).filter((x) => fresh(x) && !ids.includes(String(x.id))).reverse(), ...xs] : xs; };
  const otherRecords = await withOlder(others);
  otherRecords.forEach((x) => going.add(String(x.id)));
  // Who else here has a number of theirs, a phone or a second one (Erase again: who had it when the erase was made).
  // Somebody who left only a number is found again by its digits and their name (lib/lead_contact.ts), but a deleted record
  // isn't found, so the app makes them another. So a record with their number and their name is theirs too, and goes, named
  // in the window, when it has no email of its own and no more than one of them all is living: two living people may share a
  // number and a name. It counted as somebody else, and nothing of theirs went (builder item 1026)
  const signed = (v: unknown) => String(v ?? '').trim().toLowerCase();
  const theirCards = () => [who.contact, ...who.merged, ...otherRecords].filter(Boolean);
  const onCard = (x: any) => [...phoneTails(x.phone), ...phoneTails(x.phone2)];
  const theirNumbers = () => [...new Set([who.phone, ...theirCards().flatMap(onCard)].filter(Boolean))];
  const allNumbers = () => [...new Set([...theirNumbers(), phoneTail(opts.typed)].filter(Boolean))];
  const haveIt = new Map<string, any[]>();
  const askWhoHas = async (): Promise<boolean> => {
    const ask = allNumbers().filter((p) => !haveIt.has(p));
    const got = await Promise.all(ask.map((p) => readWhole(`presence_contacts?site_id=eq.${siteId}&or=(phone.ilike.${phonePattern(p)},phone2.ilike.${phonePattern(p)})${b}&select=*`)));
    ask.forEach((p, i) => haveIt.set(p, rows(got[i]).filter((x) => phoneHas(x.phone, p) || phoneHas(x.phone2, p))));
    return got.every((r) => r && r.ok);
  };
  if (!(await askWhoHas())) return null;
  const called = new Set(theirCards().map((x) => signed(x.name)).filter(Boolean)), carried = theirNumbers();
  const namesakes = [...new Map([...haveIt.values()].flat().map((x) => [String(x.id), x])).values()].filter((x) => fresh(x) && !x.merged_into && called.has(signed(x.name)) && onCard(x).some((p) => carried.includes(p)));
  const living = namesakes.filter((x) => !x.deleted_at).length + (theirCards().some((x) => !x.deleted_at) ? 1 : 0);
  const theirsToo = living > 1 ? [] : namesakes.filter((x) => !String(x.email || '').trim());
  if (theirsToo.length) {
    otherRecords.push(...await withOlder(theirsToo));
    otherRecords.forEach((x) => going.add(String(x.id)));
    if (!(await askWhoHas())) return null;   // a number only that record has
  }
  const more = otherRecords.length ? await svc(`presence_person_emails?site_id=eq.${siteId}&contact_id=in.(${otherRecords.map((x) => x.id).join(',')})${b}&select=id,email&limit=${LIST}`).catch(() => null) : await none;
  if (!more || !more.ok) return null;
  const pe: Rows = { ok: true, json: [...rows(pe0), ...rows(more)] };
  const theirs = lower([...mains, ...rows(pe).map((x) => x.email)]);
  const lent = theirs.filter((e) => !mains.includes(e));
  const [holding, owned] = await Promise.all([
    Promise.all(mains.map((e) => svc(`presence_person_emails?site_id=eq.${siteId}&email=eq.${emailValue(e)}${b}&select=id,email,contact_id&limit=20`).catch(() => null))),
    Promise.all(lent.map((e) => svc(`presence_contacts?site_id=eq.${siteId}&email=ilike.${emailValue(e)}${b}&select=id,name,email,phone,deleted_at&limit=20`).catch(() => null))),
  ]);
  if (![...holding, ...owned].every((r) => r && r.ok)) return null;
  const takenOff = holding.flatMap((r) => rows(r)).filter((x) => UUID_RE.test(String(x.contact_id)) && !going.has(String(x.contact_id)));
  const holders = [...new Set(takenOff.map((x) => String(x.contact_id)))];
  const held = holders.length ? await svc(`presence_contacts?site_id=eq.${siteId}&id=in.(${holders.join(',')})${b}&select=id,name,email,phone,deleted_at&limit=50`).catch(() => null) : await none;
  if (!held || !held.ok) return null;
  // one of their other addresses that is a staying record's main address is that record's: its mail stays with it
  const owners = owned.flatMap((r) => rows(r)).filter((x) => fresh(x) && lent.some((e) => sameEmail(x.email, e)));
  const stays = [...new Map([...rows(held).map((x) => ({ ...x, mail: false })), ...owners.map((x) => ({ ...x, mail: true }))].filter(fresh).map((x) => [String(x.id), x])).values()];
  const ownersMain = new Set(owners.map((x) => String(x.email || '').trim().toLowerCase()));
  const emails = theirs.filter((e) => mains.includes(e) || !ownersMain.has(e));
  const ids = [...going].join(',');
  const byIds = (path: string): Promise<Rows> => (ids ? svc(path).catch(() => null) : none);
  const numbers = opts.phones === 'none' ? [] : allNumbers();
  const byEach = (path: (enc: string) => string, read: (path: string) => Promise<Rows> = (x) => svc(x).catch(() => null)): Array<Promise<Rows>> => emails.map((e) => read(path(emailValue(e))));
  const [td, tl, dl, bkC, rvC, seC] = await Promise.all([
    byIds(`presence_deal_tasks?site_id=eq.${siteId}&contact_id=in.(${ids})${b}&select=*&limit=1000`),
    byIds(`presence_person_events?site_id=eq.${siteId}&contact_id=in.(${ids})${b}&select=*&limit=1000`),
    byIds(`presence_deals?site_id=eq.${siteId}&contact_id=in.(${ids})${b}&select=*&limit=${LIST}`),
    byIds(`presence_appointments?site_id=eq.${siteId}&contact_id=in.(${ids})${b}&select=*&limit=${LIST}`),
    byIds(`presence_reviews?site_id=eq.${siteId}&contact_id=in.(${ids})${b}&select=*&limit=${LIST}`),
    byIds(`presence_sent_emails?site_id=eq.${siteId}&contact_id=in.(${ids})${b}&select=*&limit=${LIST}`),
  ]);
  const surveysP = surveyAnswersFor(siteId), reviewAsksP = reviewAsksOf(siteId);
  const [enqE, goneE, bkE, rvE, seE, heldE, nlE, thE, obE, dcE] = await Promise.all([
    Promise.all(byEach((v) => `presence_form_submissions?site_id=eq.${siteId}&email=ilike.${v}${b}&select=*&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_deleted_rows?site_id=eq.${siteId}&kind=eq.enquiry&row->>email=ilike.${v}${bDel}&select=id,row_id,files,row,email:row->>email&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_appointments?site_id=eq.${siteId}&customer_email=ilike.${v}${b}&select=*`, readWhole)),
    Promise.all(byEach((v) => `presence_reviews?site_id=eq.${siteId}&reviewer_email=ilike.${v}${b}&select=*`, readWhole)),
    Promise.all(byEach((v) => `presence_sent_emails?site_id=eq.${siteId}&to_email=ilike.${v}${b}&select=*&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_inbound_held?site_id=eq.${siteId}&from_email=ilike.${v}${b}&select=*&limit=${LIST}`)),
    // builder item 794: newsletters sent to them, the conversations they started by email, and emails to them in the outbox
    Promise.all(byEach((v) => `presence_broadcast_sends?site_id=eq.${siteId}&email=ilike.${v}${b}&select=*&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_support_requests?site_id=eq.${siteId}&requester=ilike.${v}${b}&select=*&limit=${LIST}`)),
    Promise.all(byEach((v) => `email_outbox?site_id=eq.${siteId}&to_email=ilike.${v}${b}&select=id,kind,to_email,subject,status,created_at,sent_at&limit=${LIST}`)),
    // the studio's own list of customers it deleted keeps their name and email (only on the studio's own site)
    Promise.all(byEach((v) => `presence_deleted_customers?studio_site_id=eq.${siteId}&email=ilike.${v}${bDel}&select=id,email&limit=50`)),
  ]);
  // a message or a booking left with a phone number and no email (07 #4): found by its digits in their order, whatever stands
  // between or after them ("(cell)", "818 555 01 42"), and kept by the number itself
  const each = (path: (p: string) => string): Promise<Rows[]> => Promise.all(numbers.map((p) => readWhole(path(phonePattern(p)))));
  const [enqP, bkP, goneP] = await Promise.all([
    each((p) => `presence_form_submissions?phone=ilike.${p}&site_id=eq.${siteId}${b}&select=*`),
    each((p) => `presence_appointments?customer_phone=ilike.${p}&site_id=eq.${siteId}${b}&select=*`),
    // …and one deleted since, which waits whole in Recently deleted for 30 days (review of item 867, Dec 22)
    each((p) => `presence_deleted_rows?site_id=eq.${siteId}&kind=eq.enquiry&row->>phone=ilike.${p}${bDel}&select=id,row_id,files,row,email:row->>email`),
  ]);
  const all = [td, tl, dl, bkC, rvC, seC, ...enqP, ...bkP, ...enqE, ...bkE, ...rvE, ...seE, ...heldE, ...nlE, ...thE, ...obE];
  const surveys = await surveysP, reviewAsks = await reviewAsksP;
  if (!surveys || !reviewAsks || !all.every((r) => r && r.ok)) return null;
  // before 0358 there are no kept enquiries to read, and the deleted-customers list is the studio's alone: those reads may fail without stopping the plan
  // (that was so until builder item 685: 0358 has long been on, so one that fails now stops it)
  looked([...goneE, ...goneP], 'Recently deleted');
  looked(dcE, 'your list of deleted customers');
  const exact = (lists: Rows[], col: string | ((r: any) => unknown)) =>
    lists.flatMap((l) => rows(l)).filter((r) => emails.some((e) => sameEmail(typeof col === 'string' ? r[col] : col(r), e)));
  // Review of builder item 867 (Dec 22): two people can have one number, a household or an office, and an erase can't be
  // undone. What is on somebody else's record is never this person's. And once anybody else here is known by the number
  // (it is on their record, or was left with a booking on it or beside an email of theirs), what was left with it and no
  // email is this person's only when it is signed with their name, and nobody else with the number has that name on a
  // record. The rest stays, and the window says how much (`left`). A number with no record of its own (found by it alone,
  // or Erase again) is whoever left it, but for what somebody with a record signed.
  const names = theirCards().map((x) => signed(x.name)).filter(Boolean);
  const fits = (v: unknown, name: string) => { const n = signed(v), of = name.split(/\s+/); return !!n && n.split(/\s+/).every((w) => of.includes(w)); };   // "Ann" fits Ann Bell
  const theirName = (v: unknown) => names.some((x) => fits(v, x));
  // signed with a name that isn't theirs: somebody else's, record or not. A visit the owner adds by hand with a number and no email makes no record
  const another = (v: unknown) => !!signed(v) && names.length > 0 && !theirName(v);
  const byNumber = numbers.map((p, i) => {
    const sharers = (haveIt.get(p) || []).filter(fresh);
    const at = [
      ...rows(enqP[i]).map((r) => ({ r, as: 'message', phone: r.phone, email: r.email, name: r.name })),
      ...rows(goneP[i]).map((r) => ({ r, as: 'deleted', phone: r.row?.phone, email: r.row?.email, name: r.row?.name })),
      ...rows(bkP[i]).map((r) => ({ r, as: 'booking', phone: r.customer_phone, email: r.customer_email, name: r.customer_name })),
    ].filter((x) => phoneTails(x.phone).includes(p));
    const mail = (x: { email: unknown }) => String(x.email ?? '').trim();
    const shared = !!who.contact && (sharers.length > 0 || at.some((x) => (x.r.contact_id ? !going.has(String(x.r.contact_id)) : false) || (!!mail(x) && !emails.some((e) => sameEmail(x.email, e))) || (!x.r.contact_id && !mail(x) && another(x.name))));
    const isTheirs = (x: { r: any; name: unknown }): boolean => {
      if (x.r.contact_id) return going.has(String(x.r.contact_id));
      const n = signed(x.name);
      if (n && sharers.some((y) => signed(y.name) === n)) return false;
      return !shared || (opts.phones !== 'sure' && !!n && names.includes(n));
    };
    const noMail = at.filter((x) => !mail(x)), theirs = noMail.filter(isTheirs), those = (as: string) => theirs.filter((x) => x.as === as).map((x) => x.r);
    return { phone: p, shared, left: noMail.length - theirs.length, enquiries: those('message'), deleted: those('deleted'), bookings: those('booking'), by: theirs.map((x) => String(x.name ?? '').trim()).filter(Boolean) };
  });
  // builder item 1026: a visit or a review with an address of theirs may hang on somebody else's record: the address was that
  // person's before, or a company's record let it in. Signed with their name, which doesn't fit that record's, it is theirs.
  // Otherwise it is that record's, as with a number: it stays, and the window names whose. An address with no record has no
  // name to go by. A record that is gone keeps nothing
  const hung = [...exact(bkE, 'customer_email').map((r) => ({ r, as: 'booking', name: r.customer_name })), ...exact(rvE, 'reviewer_email').map((r) => ({ r, as: 'review', name: r.reviewer_name }))]
    .filter((x) => UUID_RE.test(String(x.r.contact_id)) && !going.has(String(x.r.contact_id)));
  const hosts = new Map<string, any>(), hostIds = [...new Set(hung.map((x) => String(x.r.contact_id)))];
  for (let i = 0; i < hostIds.length; i += 100) {
    const r = await svc(`presence_contacts?site_id=eq.${siteId}&id=in.(${hostIds.slice(i, i + 100).join(',')})&select=id,name,email,phone,deleted_at&limit=100`).catch(() => null);
    looked([r], 'the records their bookings are on');
    for (const x of rows(r)) hosts.set(String(x.id), x);
  }
  const leftThere = hung.filter((x) => { const host = hosts.get(String(x.r.contact_id)); return host && !(theirName(x.name) && !fits(x.name, signed(host.name))); });
  const staying = new Set(leftThere.map((x) => String(x.r.id))), theirsHere = (r: any) => !staying.has(String(r.id));
  const signers = new Map<string, string>();   // each name as it was first written
  for (const x of byNumber.flatMap((x) => x.by)) if (!signers.has(signed(x))) signers.set(signed(x), x);
  const uniq = <T>(xs: T[], key: (x: T) => string) => [...new Map(xs.map((x) => [key(x), x])).values()];
  const byId = (xs: any[]) => uniq(xs, (x) => String(x.id));
  const deals = rows(dl);
  const dealIds = deals.map((d) => String(d.id)).filter((x) => UUID_RE.test(x));
  const dealList = dealIds.join(',');
  const subjects = [...ids.split(',').filter(Boolean).map((x) => `contact:${x}`), ...dealIds.map((x) => `deal:${x}`)];
  const [inv, notes, ag, sm] = await Promise.all([
    dealIds.length ? svc(`presence_invoices?site_id=eq.${siteId}&deal_id=in.(${dealList})&select=*&limit=1000`).catch(() => null) : none,
    dealIds.length ? svc(`presence_deal_events?site_id=eq.${siteId}&deal_id=in.(${dealList})&kind=eq.note${b}&select=*&limit=1000`).catch(() => null) : none,
    dealIds.length ? svc(`presence_contracts?site_id=eq.${siteId}&deal_id=in.(${dealList})&select=id,deal_id,title,status,signer_name,signer_email,signed_at,sent_at,created_at&limit=200`).catch(() => null) : none,
    // AI summaries of them or their deals (sales item 108)
    subjects.length ? svc(`presence_sales_ai?site_id=eq.${siteId}&kind=eq.summary&subject=in.(${subjects.map((x) => `"${x}"`).join(',')})${b}&select=id&limit=200`).catch(() => null) : none,   // quoted: a colon is reserved in an in-list
  ]);
  looked([ag], 'their agreements');
  looked([sm], 'the AI summaries');
  if (!inv || !inv.ok || !notes || !notes.ok) return null;
  // sales item 199: notes on time logged that are surely about them (the time itself stays), and the ones that may be
  const cards = theirCards(), numbersOf = theirNumbers();   // a second one too (builder item 867)
  const { timeNotesAbout } = await import('../lib/customer_time.ts');
  const time = await timeNotesAbout(siteId, [...cards.map((x) => String(x.client_id || '')), ...deals.map((d) => String(d.converted_client_id || ''))],
    { ids: [...going], names: cards.map((x) => String(x.name || '')), emails, mains, phones: numbersOf }, b);
  if (!time) return null;
  // builder item 871: the businesses on the Prospects list that are theirs, and the ones that may be
  const prospects = await prospectsAbout(siteId, { prospectId: who.prospectId, names: cards.map((x) => String(x.name || '')), own: ownNames(cards, deals.map((d) => d.title)), companies: cards.map((x) => String(x.company || '')), addresses: cards.map((x) => x.address),
    phones: numbersOf, emails, dealIds }, b, opts.prospects || []);
  if (!prospects) return null;
  if (opts.before) { prospects.maybe = []; prospects.namedIn = []; }
  const mayBe = time.maybe;   // Erase again takes none of these: it only says they are there
  const onIds = [...new Set([...time.sure, ...mayBe].map((x) => String(x.customer_client_id)).filter((x) => UUID_RE.test(x)))];
  const onNames = new Map<string, string>();
  for (let i = 0; i < onIds.length; i += 100) for (const x of rows(await svc(`clients?id=in.(${onIds.slice(i, i + 100).join(',')})&select=id,name`).catch(() => null))) onNames.set(String(x.id), String(x.name || '').trim());
  const timeLine = (x: any) => ({ id: String(x.id), day: String(x.day || '').slice(0, 10), customer: onNames.get(String(x.customer_client_id)) || '', note: String(x.note || '') });
  // a testimonial or a Google review copy carries a name only: offered to tick, never taken on a guess
  const nm = String(who.contact?.name || '').trim();
  const asName = nm.length >= 3 && !nm.includes('@') && !opts.before ? encodeURIComponent(nm.replace(/[\\%_]/g, '\\$&')) : '';   // each as itself: a lone backslash at the end is refused as a search, and % and _ stand for any letters
  const [tm, gr] = asName ? await Promise.all([
    svc(`presence_testimonials?site_id=eq.${siteId}&deleted_at=is.null&author=ilike.${asName}&select=id,author,quote,is_visible&limit=20`).catch(() => null),
    svc(`presence_google_reviews?site_id=eq.${siteId}&reviewer=ilike.${asName}&select=id,reviewer,comment&limit=20`).catch(() => null),
  ]) : [null, null];
  if (asName) looked([tm, gr], 'your testimonials and Google reviews');
  const sameName = (v: unknown) => String(v ?? '').trim().toLowerCase() === nm.toLowerCase();
  const lists = [enqE, goneE, seE, heldE, nlE, thE, obE];   // all of what these hold goes; the others were read to their end
  const full = lists.some((ls) => ls.some((l) => rows(l).length >= LIST)) || [dl, bkC, rvC, seC, pe].some((l) => rows(l).length >= LIST);
  return {
    phones: byNumber.filter((x) => !x.shared).map((x) => x.phone), sharedPhones: byNumber.filter((x) => x.shared || x.left).map((x) => ({ phone: x.phone, left: x.left })),
    who, emails, addresses: [...rows(pe), ...takenOff], otherRecords, stays, takenFrom: rows(held).filter((x) => takenOff.some((t) => String(t.contact_id) === String(x.id))),
    enquiries: byId([...exact(enqE, 'email'), ...byNumber.flatMap((x) => x.enquiries)]),
    deletedEnquiries: byId([...exact(goneE, (r) => r.email ?? r.row?.email), ...byNumber.flatMap((x) => x.deleted)]),
    bookings: byId([...rows(bkC), ...exact(bkE, 'customer_email').filter(theirsHere), ...byNumber.flatMap((x) => x.bookings)]),
    reviews: byId([...rows(rvC), ...exact(rvE, 'reviewer_email').filter(theirsHere)]),
    onOthers: [...hosts.values()].map((row) => { const of = (as: string) => new Set(leftThere.filter((x) => x.as === as && String(x.r.contact_id) === String(row.id)).map((x) => x.r.id)).size; return { row, bookings: of('booking'), reviews: of('review') }; }).filter((x) => x.bookings + x.reviews),
    signers: who.contact ? [] : [...signers.values()],
    sentEmails: byId([...rows(seC), ...exact(seE, 'to_email')]),
    heldEmails: byId(exact(heldE, 'from_email')),
    newsletters: byId(exact(nlE, 'email')), threads: byId(exact(thE, 'requester')), outbox: byId(exact(obE, 'to_email')),
    deletedCustomers: byId(exact(dcE.filter((d) => d && d.ok), 'email')),
    // builder item 863: each answer carries whose it is (lib/survey_answers.ts); Erase again takes only what came before
    surveys: surveys.filter((a) => emails.includes(a.email) && (!opts.before || Date.parse(a.at || '') <= Date.parse(opts.before))),
    reviewAsks: reviewAsks.filter((a) => emails.includes(a.to) && (!opts.before || Date.parse(a.at) <= Date.parse(opts.before))),
    todos: rows(td), timeline: rows(tl), deals, invoices: rows(inv), agreements: ag && ag.ok ? rows(ag) : [],
    dealNotes: rows(notes).filter((r) => r && r.detail && typeof r.detail === 'object' && typeof r.detail.activity_kind === 'string'),
    summaries: sm && sm.ok ? rows(sm) : [], timeNotes: time.sure, timeKept: time.any, timeLine, prospects,
    maybe: {
      testimonials: (tm && tm.ok ? rows(tm) : []).filter((t) => sameName(t.author) && UUID_RE.test(String(t.id))).map((t) => ({ id: String(t.id), author: String(t.author || ''), quote: String(t.quote || '').slice(0, 160), shown: t.is_visible !== false })),
      google: (gr && gr.ok ? rows(gr) : []).filter((g) => sameName(g.reviewer) && /^\d{1,18}$/.test(String(g.id))).map((g) => ({ id: String(g.id), reviewer: String(g.reviewer || ''), comment: String(g.comment || '').slice(0, 160) })),
      time: mayBe.map(timeLine),
      prospects: prospects.maybe.map(({ row, why }) => ({ id: String(row.id), name: String(row.business_name || 'A business'), phone: String(row.phone || ''), why })),
      packs: prospects.namedIn,
    },
    more: full,
  };
}

/** A record in a line of the dialog: its name and address, or its phone, and that it's already deleted. */
const recordName = (x: any): string => `${[String(x.name || '').trim(), String(x.email || '').trim()].filter(Boolean).join(', ') || String(x.phone || '').trim() || 'A record with no name'}${x.deleted_at ? ', already deleted' : ''}`;
const planOf = (g: Gathered): ErasePlan => ({
  name: g.who.name || g.who.email || 'This person', email: g.who.email, merged_ids: g.who.merged.map((x) => String(x.id)).reverse(), emails: g.emails, phone: g.who.phone, phones: g.phones,
  has_record: !!g.who.contact, contact_id: g.who.contact && UUID_RE.test(String(g.who.contact.id)) ? String(g.who.contact.id) : '',
  other_records: g.otherRecords.map((x) => String(x.id)),
  other_names: g.otherRecords.map(recordName), taken_from: g.takenFrom.map(recordName),
  stay_lines: [...g.stays.map((x) => `${recordName(x)}, shares an address with them${x.mail ? ', so its record and what was sent from that address stay' : ''}. If that record is theirs too, erase it from its own page.`),
    ...g.onOthers.map((x) => { const n = x.bookings + x.reviews, what = [x.bookings ? `${x.bookings} booking${x.bookings === 1 ? '' : 's'}` : '', x.reviews ? `${x.reviews} review${x.reviews === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ');
      return `${what} left with an address of theirs ${n === 1 ? 'is' : 'are'} on the record of ${recordName(x.row)}, and ${n === 1 ? 'stays' : 'stay'} there`; }),
    ...g.sharedPhones.filter((x) => x.left).map((x) => `${x.left === 1 ? '1 message or booking' : `${x.left} messages and bookings`} left with ${phoneWords(x.phone)} and no email ${x.left === 1 ? 'stays' : 'stay'}: someone else here has that number too`)],
  mark_emails: g.emails,   // their main address first; never a staying record's main address (gatherPerson leaves it out)
  enquiries: g.enquiries.map((e) => ({ id: String(e.id), fields: e.fields })),
  deleted_enquiries: g.deletedEnquiries.map((x) => ({ id: String(x.id), files: Array.isArray(x.files) ? x.files.map(String) : [], row_id: UUID_RE.test(String(x.row_id || '')) ? String(x.row_id) : undefined })),
  bookings: g.bookings.map((b) => String(b.id)), reviews: g.reviews.map((r) => String(r.id)),
  shown_reviews: g.reviews.filter((r) => r.status === 'approved').length,
  todos: g.todos.length, timeline: g.timeline.length, deals: g.deals.length, invoices: g.invoices.length, agreements: g.agreements.length,
  sent_emails: g.sentEmails.map((x) => String(x.id)), held_emails: g.heldEmails.map((x) => String(x.id)), other_addresses: g.addresses.map((x) => String(x.id)),
  newsletters: g.newsletters.map((x) => String(x.id)), threads: g.threads.map((x) => String(x.id)), outbox: g.outbox.map((x) => String(x.id)),
  deal_notes: g.dealNotes.map((x) => String(x.id)), summaries: g.summaries.map((x) => String(x.id)), time_notes: g.timeNotes.map((x) => String(x.id)), time_going: g.timeNotes.map(g.timeLine), deleted_customers: g.deletedCustomers.map((x) => String(x.id)),
  survey_answers: g.surveys.map((x) => x.id), review_asks: g.reviewAsks.map((x) => ({ id: x.id, detail: x.detail })),
  prospects: g.prospects.sure.map((x) => ({ id: String(x.id), name: String(x.business_name || 'A business'), phone: String(x.phone || ''),
    with: [String(x.notes || '').trim() ? 'your notes on it' : '', g.prospects.packs.some((k) => String(k.prospect_id) === String(x.id)) ? 'its pitch pack' : '', g.prospects.todos.some((t) => String(t.prospect_id) === String(x.id)) ? 'its call-backs' : ''].filter(Boolean).join(', ') })),
  deal_ids: g.deals.map((x) => String(x.id)), deal_facts: g.deals.filter((x) => withoutFacts(x.notes) !== String(x.notes ?? '')).length,
  maybe: g.maybe, time_kept: g.timeKept, more: g.more, signers: g.signers,
});
/** Pure: the names people signed, in a row: "Ann Bell and Bob Bell", "Ann, Bob, Cy, Dee, Eve and 2 more". */
const inARow = (xs: string[]): string => { const x = xs.slice(0, 5), more = xs.length - x.length; return more ? `${x.join(', ')} and ${more} more` : x.length > 1 ? `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}` : x[0] || ''; };
/** Pure: could these names be more than one person's? "Ann" and "Ann Bell" are one. */
const twoPeople = (xs: string[]): boolean => { const w = xs.map((x) => x.toLowerCase().split(/\s+/)); return w.some((a) => w.some((b) => !a.every((y) => b.includes(y)) && !b.every((y) => a.includes(y)))); };
const nothingKept = (p: ErasePlan) => !p.has_record && ![p.other_addresses, p.enquiries, p.deleted_enquiries, p.bookings, p.reviews, p.sent_emails, p.held_emails, p.newsletters || [], p.threads || [], p.outbox || [], p.deleted_customers || [], p.survey_answers || [], p.review_asks || [], p.prospects || [], p.other_records || [], p.time_notes || []].some((l) => l.length);

/** Everything that would go, read once. Null when a read failed: nothing is guessed. */
export async function erasePlanFor(siteId: string, key: PersonKey, opts: { before?: string } = {}): Promise<ErasePlan | 'not_found' | null> {
  const who = await whoIs(siteId, key, opts.before || '');
  if (!who || who === 'not_found') return who;
  const g = await gatherPerson(siteId, who, { before: opts.before, typed: key.phone });
  return g ? planOf(g) : null;
}
/** The plan for a person's record (builder item 546's way in). */
export const erasePlan = (siteId: string, contactId: string) => erasePlanFor(siteId, { contactId });

/** Pure: the plan in the words the dialog shows. */
export function planWords(p: ErasePlan): { goes: string[]; kept: string[] } {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const len = (x: unknown[] | undefined) => (Array.isArray(x) ? x.length : 0);
  const others = (p.emails || []).filter((e) => e !== p.email.toLowerCase()).length;
  const waiting = len(p.deleted_enquiries), sent = len(p.enquiries) + waiting, told = sent + len(p.bookings) + len(p.reviews);
  const goes = [
    p.has_record === false ? `Everything kept here under ${p.email || p.name}` : `${p.name}${p.email ? `, ${p.email}` : ''}: their record here, with everything written on it`,
    ...(others ? [n(others, 'other email address of theirs', 'other email addresses of theirs')] : []),
    ...(p.taken_from || []).slice(0, 10).map((x) => `Their address comes off ${x}`),
    // review of item 867: said when it is in Recently deleted, or nobody finds what the count means
    ...(sent ? [`${n(sent, 'message they sent', 'messages they sent')}${waiting === sent ? ', in Recently deleted' : ''}, with ${sent === 1 ? 'its' : 'their'} files${waiting && waiting < sent ? `, ${waiting} of them in Recently deleted` : ''}`] : []),
    ...(p.bookings.length ? [n(p.bookings.length, 'booking', 'bookings')] : []),
    ...(p.reviews.length ? [n(p.reviews.length, 'review', 'reviews')] : []),
    // builder item 1026: nobody here has a record with the number, so what was signed is all that says who it is, or that it is two people
    ...(len(p.signers) ? [`Signed ${inARow(p.signers!)}${twoPeople(p.signers!) ? `. If they are ${len(p.signers) === 2 ? 'two people, both are' : 'different people, all of them are'} in this` : ''}`] : []),
    ...(len(p.survey_answers) ? [n(len(p.survey_answers), 'answer to your project survey', 'answers to your project survey')] : []),   // builder item 863
    ...(len(p.review_asks) ? [len(p.review_asks) === 1 ? 'Their address on your note of asking them for a review' : `Their address on your ${len(p.review_asks)} notes of asking them for a review`] : []),   // builder item 883
    ...(p.prospects || []).map((x) => `${x.name}, on your Prospects list${x.with ? `, with ${x.with.replace(/, ([^,]*)$/, ' and $1')}` : ''}`),   // builder item 871
    ...(p.deal_facts ? [`The phone number, website and address your Prospects list put in the notes of ${n(p.deal_facts, 'deal', 'deals')}`] : []),
    ...(p.sent_emails?.length ? [n(p.sent_emails.length, 'email sent to them from here, with what it linked', 'emails sent to them from here, with what they linked')] : []),
    ...(p.held_emails?.length ? [n(p.held_emails.length, 'email from them waiting in Didn’t land', 'emails from them waiting in Didn’t land')] : []),
    // builder item 794: the places the first erase missed
    ...(len(p.newsletters) ? [n(len(p.newsletters), 'newsletter sent to them, the record of it', 'newsletters sent to them, the record of each')] : []),
    ...(len(p.threads) ? [n(len(p.threads), 'conversation they started by email, every message in it', 'conversations they started by email, every message in them')] : []),
    ...(len(p.outbox) ? [n(len(p.outbox), 'email to them in the outbox', 'emails to them in the outbox')] : []),
    ...(told ? ['The notices in your bell about what they sent'] : []),
    ...(p.todos ? [n(p.todos, 'to-do about them', 'to-dos about them')] : []),
    ...(p.timeline ? [n(p.timeline, 'call, email or note on their timeline', 'calls, emails and notes on their timeline')] : []),
    ...(len(p.deal_notes) ? [n(len(p.deal_notes), 'call, email or note logged on their deals', 'calls, emails and notes logged on their deals')] : []),
    ...(len(p.time_notes) ? [n(len(p.time_notes), 'note on time logged about them; the time itself stays', 'notes on time logged about them; the time itself stays') + (p.time_hidden === undefined ? '' : '. Only this studio’s team can read the words')] : []),
    ...(len(p.summaries) ? [n(len(p.summaries), 'AI summary of them or their deals', 'AI summaries of them or their deals')] : []),
    ...(len(p.deleted_customers) ? ['Their name and email on your list of deleted customers'] : []),
    ...(p.merged_ids.length ? [n(p.merged_ids.length, 'older record of theirs merged into this one', 'older records of theirs merged into this one')] : []),
    // re-review of 794a (3): each other record under their addresses, by name
    ...(p.other_names || []).slice(0, 10).map((x) => `Also ${x}`),
    ...(len(p.other_records) > 10 ? [`${len(p.other_records) - 10} more records under their addresses`] : []),
  ];
  const packs = len(p.maybe?.packs), shops = [...(p.prospects || []), ...(p.maybe?.prospects || [])];
  const kept = [
    ...(p.deals ? [`${n(p.deals, 'deal stays', 'deals stay')}, without them on ${p.deals === 1 ? 'it' : 'them'}: ${p.deals === 1 ? 'it is' : 'they are'} the business’s own record. ${p.deals === 1 ? 'It keeps its title and what you typed in its notes' : 'They keep their titles and what you typed in their notes'}`] : []),
    // round eight, review 07 #4: said plainly, not "without them on it"
    ...(p.deals ? ['An agreement they signed, or a proposal or estimate they accepted, keeps the name and email they signed with and where they signed from: it is the record of who agreed'] : []),
    ...(p.invoices ? [`${n(p.invoices, 'invoice stays', 'invoices stay')}, as tax rules ask`] : []),
    'If they unsubscribed, their email stays on the do-not-email list, so they are never emailed again',
    // builder item 794: what the database can't take back by itself
    ...(p.shown_reviews ? ['Their review stays on your live website until you publish again, and in the saved versions made before today'] : []),
    // sales item 199: notes on time logged, found by words, so what no search can be sure of is said
    ...(p.time_hidden ? [`${n(p.time_hidden, 'note on time logged may be about them, and stays. Only this studio’s team can read it, so ask someone on it to look them up here', 'notes on time logged may be about them, and stay. Only this studio’s team can read them, so ask someone on it to look them up here')}`] : []),
    ...(len(p.maybe?.time) ? [`${n(len(p.maybe?.time), 'note on time logged may be about them. Tick it below if it is, or it stays', 'notes on time logged may be about them. Tick the ones that are, or they stay')}`] : []),
    ...(p.time_kept ? ['A note on time logged that calls them something else, or uses only their first name on another customer’s time'] : []),
    // builder item 871: a business that may be theirs is named and left, unless it is ticked
    ...(len(p.maybe?.prospects) ? [`${n(len(p.maybe?.prospects), 'business on your Prospects list may be theirs. Tick it below if it is, or it stays', 'businesses on your Prospects list may be theirs. Tick the ones that are, or they stay')}`] : []),
    ...(packs ? [`${n(packs, 'pitch pack made for another business names theirs as one nearby. Tick it below to delete that pack. If you rebuild it instead, the name may come', 'pitch packs made for other businesses name theirs as one nearby. Tick them below to delete those packs. If you rebuild them instead, the name may come')} back: Google picks who is nearby`] : []),
    // review 2 of Prospects, 9: what no search can tie to the business
    ...(shops.length ? ['The website and AI checks run for a pitch pack, with the business’s name and website in them', 'An older call-back that was never tied to the business on your Prospects list: look in To-dos for its name'] : []),
    ...shops.filter((x) => !String(x.phone || '').trim()).slice(0, 5).map((x) => `If a backup is ever restored, Erase again can’t find ${x.name}, which has no phone number on your list: take it off by hand then`),
    // the coordinator's rule of Dec 20: a record joined to them only by an other address stays, named
    ...(p.stay_lines || []).slice(0, 10),
    'Copies in the daily backups go by themselves within 35 days',
  ];
  return { goes, kept };
}

type Ticks = { testimonials: string[]; google: string[]; time?: string[]; prospects?: string[]; packs?: string[] };
const NO_TICKS: Ticks = { testimonials: [], google: [], time: [], prospects: [], packs: [] };
/** What was ticked, by the letter in front of each id. */
function ticksOf(also: unknown): Required<Ticks> {
  const t = (Array.isArray(also) ? also : []).map(String), of = (k: string) => t.filter((x) => x.startsWith(k)).map((x) => x.slice(2));
  return { testimonials: of('t:'), google: of('g:'), time: of('n:'), prospects: of('p:'), packs: of('k:') };
}
/** Builder item 871: the businesses on the Prospects list this erase takes: the sure ones, and the offered ones that were ticked. */
const prospectsOf = (p: ErasePlan, also: Ticks) => [...(p.prospects || []), ...(p.maybe?.prospects || []).filter((x) => (also.prospects || []).includes(x.id))];
/** Carry out a plan. The first step that fails stops the run, named, with what it erased so far (review of 794a,
 *  L1); every step is safe to repeat. `keepPerson`: a list came back full, so the person and their addresses stay
 *  for another round. `also`: the testimonials, Google review copies and notes on time logged a person ticked as theirs (builder item 794). */
export async function carryOut(siteId: string, contactId: string, p: ErasePlan, keepPerson = false, also: Ticks = NO_TICKS): Promise<{ ok: true; counts: Record<string, number> } | { ok: false; step: string; counts: Record<string, number> }> {
  const c: Record<string, number> = { enquiries: 0, bookings: 0, reviews: 0, sent_emails: 0, held_emails: 0, other_addresses: 0, todos: 0, timeline: 0, merged: 0, other_records: 0, newsletters: 0, threads: 0, outbox: 0, deal_notes: 0, time_notes: 0, ai_summaries: 0, testimonials: 0, google_reviews: 0, deleted_customers: 0, record: 0, deals_kept: p.deals, invoices_kept: p.invoices };
  const stop = (step: string) => ({ ok: false as const, step, counts: c });
  const gone = async (table: string, ids: string[], size = 100): Promise<boolean> => {
    for (let i = 0; i < ids.length; i += size) {
      const d = await svc(`${table}?site_id=eq.${siteId}&id=in.(${ids.slice(i, i + size).join(',')})`, { method: 'DELETE' }).catch(() => null);
      if (!d || !d.ok) return false;
    }
    return true;
  };
  for (const e of p.enquiries) {
    if (!(await removeFormFiles(filePathsOf(e.fields)))) return stop('files');
    const d = await svc(`presence_form_submissions?id=eq.${e.id}&site_id=eq.${siteId}`, { method: 'DELETE' }).catch(() => null);
    if (!d || !d.ok) return stop('enquiries');
    c.enquiries++;
  }
  for (const g of p.deleted_enquiries) {
    if (!(await removeFormFiles(g.files))) return stop('files');
    const d = await svc(`presence_deleted_rows?id=eq.${g.id}&site_id=eq.${siteId}`, { method: 'DELETE' }).catch(() => null);
    if (!d || !d.ok) return stop('deleted enquiries');
    c.enquiries++;
  }
  if (p.bookings.length) {
    for (const b of p.bookings) await svc(`presence_plan_notices?kind=eq.booking_reminder&period=like.${encodeURIComponent(`remind:${b}:`)}*`, { method: 'DELETE' }).catch(() => null);
    if (!(await gone('presence_appointments', p.bookings))) return stop('bookings');   // a hundred at a time: a longer address is refused (builder item 1026)
    c.bookings = p.bookings.length;
  }
  if (p.reviews.length) {
    if (!(await gone('presence_reviews', p.reviews))) return stop('reviews');
    c.reviews = p.reviews.length;
  }
  // round eight, review 07 #4: the emails sent to them from their record, and email from them that didn't land; builder
  // item 794: newsletters sent to them, their conversations (each message goes with its conversation), emails to them in
  // the outbox, notes and logged emails on their deals, AI summaries
  const steps: Array<[string, string[], string, string]> = [
    ['presence_sent_emails', p.sent_emails, 'sent emails', 'sent_emails'], ['presence_inbound_held', p.held_emails, 'held emails', 'held_emails'],
    ['presence_broadcast_sends', p.newsletters || [], 'newsletters', 'newsletters'], ['presence_support_requests', p.threads || [], 'conversations', 'threads'],
    ['email_outbox', p.outbox || [], 'outbox', 'outbox'], ['presence_deal_events', p.deal_notes || [], 'deal notes', 'deal_notes'], ['presence_sales_ai', p.summaries || [], 'AI summaries', 'ai_summaries'],
  ];
  for (const [table, ids, step, key] of steps) { if (!(await gone(table, ids))) return stop(step); c[key] = ids.length; }
  const ticked = (also.time || []).filter((x) => (p.maybe?.time || []).some((t) => t.id === x));
  for (let i = 0, t = [...(p.time_notes || []), ...ticked]; i < t.length; i += 100) {   // sales item 199: the words go, the minutes stay
    const d = await svc(`presence_customer_time?site_id=eq.${siteId}&id=in.(${t.slice(i, i + 100).join(',')})`, { method: 'PATCH', body: JSON.stringify({ note: '' }) }).catch(() => null);
    if (!d || !d.ok) return stop('notes on time logged');
    c.time_notes = t.length;
  }
  // builder item 863: their answers to the project survey, by the ids that are this studio's
  if (p.survey_answers?.length) {
    if (!(await removeSurveyAnswers(p.survey_answers))) return stop('survey answers');
    c.survey_answers = p.survey_answers.length;
  }
  // builder item 883: then the address on the lines that say who was asked. After the answers, which are found by it
  if (p.review_asks?.length) {
    if (!(await forgetWhoWasAsked(p.review_asks))) return stop('review asks');
    c.review_asks = p.review_asks.length;
  }
  // the bell's notices about what they sent: each one's key carries the message's, booking's, review's or email's id
  const told = [...p.enquiries.map((e) => e.id), ...p.deleted_enquiries.map((g) => g.row_id || ''), ...p.bookings, ...p.reviews, ...(p.outbox || [])].filter((x) => UUID_RE.test(x));
  for (let i = 0; i < told.length; i += 20) {
    const d = await svc(`presence_plan_notices?site_id=eq.${siteId}&or=(${told.slice(i, i + 20).map((x) => `period.like.*${x}*`).join(',')})`, { method: 'DELETE' }).catch(() => null);
    if (!d || !d.ok) return stop('notices');
  }
  // builder item 871: the deal stays without what "→ Deal" copied into its notes; the businesses go, then the packs that name one
  if (p.deal_facts && !(await stripDealFacts(siteId, p.deal_ids || []))) return stop('deals');
  const shops = prospectsOf(p, also).map((x) => x.id), named = (p.maybe?.packs || []).filter((k) => (also.packs || []).includes(k.id));
  if (shops.length) {
    if (!(await removeProspects(siteId, shops))) return stop('Prospects list');
    c.prospects = shops.length;
  }
  if (named.length) {
    if (!(await removeNamedPacks(siteId, named))) return stop('pitch packs');
    c.pitch_packs = named.length;
  }
  // ticked as theirs: a testimonial, a Google review copy (the review itself stays on Google)
  const tIds = also.testimonials.filter((x) => (p.maybe?.testimonials || []).some((t) => t.id === x));
  const gIds = also.google.filter((x) => (p.maybe?.google || []).some((g) => g.id === x));
  if (!(await gone('presence_testimonials', tIds))) return stop('testimonials');
  c.testimonials = tIds.length;
  if (!(await gone('presence_google_reviews', gIds))) return stop('Google review copies');
  c.google_reviews = gIds.length;
  if (p.deleted_customers?.length) {
    const d = await svc(`presence_deleted_customers?studio_site_id=eq.${siteId}&id=in.(${p.deleted_customers.join(',')})`, { method: 'PATCH', body: JSON.stringify({ name: '', email: '' }) }).catch(() => null);
    if (!d || !d.ok) return stop('deleted customers');
    c.deleted_customers = p.deleted_customers.length;
  }
  if (!keepPerson) {
    // sales item 453: a customer whose main contact they were names nobody. Before their record goes, so a retry still finds it
    const { forgetMain } = await import('../lib/own_person.ts');
    if (!(await forgetMain(siteId, [...(p.other_records || []), ...p.merged_ids, contactId], 'erase'))) return stop('main contact');
    // their other addresses: after everything found by them, so a retry still finds what is left
    if (p.other_addresses.length) {
      const d = await svc(`presence_person_emails?site_id=eq.${siteId}&id=in.(${p.other_addresses.join(',')})`, { method: 'DELETE' }).catch(() => null);
      if (!d || !d.ok) return stop('other addresses');
      c.other_addresses = p.other_addresses.length;
    }
    // review of 794a (H1): every other record of theirs, live or deleted, then the older records merged into
    // this one, then the person: the to-dos and timeline of each go with it
    for (const id of p.other_records || []) {
      const d = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${siteId}`, { method: 'DELETE' }).catch(() => null);
      if (!d || !d.ok) return stop('contact');
      c.other_records++;
    }
    for (const id of contactId ? [...p.merged_ids, contactId] : []) {
      const d = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${siteId}`, { method: 'DELETE' }).catch(() => null);
      if (!d || !d.ok) return stop('contact');
      if (id === contactId) c.record = 1; else c.merged++;
    }
    c.todos = p.todos; c.timeline = p.timeline;
  }
  return { ok: true, counts: c };
}

/** Run a whole erase for one key: round after round while a list came back full, the person last. The counts add
 *  up, the kept counts are the last round's; a run that stops part way still says what it erased (L1). Review of
 *  794a (M1): the record's id comes with the plan, never from a second read that could fail into "no record". */
async function eraseRounds(siteId: string, key: PersonKey, first: ErasePlan, also: Ticks, before = ''): Promise<{ ok: true; counts: Record<string, number>; shown: boolean } | { ok: false; step: string; message: string; counts: Record<string, number> }> {
  let p = first;
  const counts: Record<string, number> = {};
  const add = (cs: Record<string, number>) => { for (const [k, v] of Object.entries(cs)) counts[k] = k.endsWith('_kept') ? v : (counts[k] || 0) + v; };
  let shown = false;
  for (let round = 0; ; round++) {
    shown = shown || !!p.shown_reviews;
    const done = await carryOut(siteId, p.has_record === false ? '' : (p.contact_id || ''), p, p.more, round === 0 ? also : NO_TICKS);
    add(done.counts);
    if (!done.ok) return { ok: false, step: done.step, counts, message: `Part of it is erased, but the ${done.step} step didn’t go through. Press Erase again: it picks up where it stopped.` };
    if (!p.more) break;
    if (round >= 19) return { ok: false, step: 'more', counts, message: 'A great deal is erased, and there is still more. Press Erase again to finish.' };
    const again = await erasePlanFor(siteId, key, { before }).catch(() => null);   // some is erased by now: the words below say so
    if (!again || again === 'not_found') return { ok: false, step: 'read again', counts, message: 'Part of it is erased, but reading what is left didn’t go through. Press Erase again: it picks up where it stopped.' };
    p = again;
  }
  counts.record = Math.min(1, counts.record || 0);
  // what the live website shows until it is published again: an approved review, a ticked Google copy or a shown testimonial
  shown = shown || (counts.google_reviews || 0) > 0 || also.testimonials.some((t) => (first.maybe?.testimonials || []).some((m) => m.id === t && m.shown));
  return { ok: true, counts, shown };
}

/** The line that says an erase happened: counts and who, never the person. Builder item 794: with their fingerprints,
 *  so Erase again can find them after a restore (before 0640: without them). Review of 794a (L1): a run that stopped
 *  part way writes its line too, marked partial, and the run that finishes adds to that same line. Re-review (2): that
 *  line is this person's only when an address says so (a phone may be a household's), and the finished line keeps every
 *  fingerprint and is dated when it finished, since Erase again looks only before it. (4): only a missing column loses
 *  the fingerprints; a brief failure is tried once more with them. */
async function logErasure(siteId: string, principal: Principal, counts: Record<string, number>, person: { emails: string[]; phone: string; phones?: string[] }, again?: { of: string; marks: string[] }): Promise<void> {
  const marks = again ? again.marks : [...new Set([...eraseMarks(siteId, person.emails, person.phone), ...(person.phones || []).flatMap((x) => eraseMarks(siteId, [], x))])];
  const own = again ? [] : (person.emails.length ? eraseMarks(siteId, person.emails, '') : marks);
  if (own.length) {
    const r = await svc(`presence_erasures?site_id=eq.${siteId}&marks=ov.{${own.join(',')}}&select=id,counts,marks&order=erased_at.desc&limit=5`).catch(() => null);
    const open = rows(r).find((x) => x && x.counts && x.counts.partial);
    if (open && UUID_RE.test(String(open.id))) {
      const merged: Record<string, number> = { ...open.counts };
      for (const [k, v] of Object.entries(counts)) merged[k] = k.endsWith('_kept') || k === 'record' || k === 'partial' ? Math.max(Number(merged[k]) || 0, Number(v) || 0) : (Number(merged[k]) || 0) + (Number(v) || 0);
      if (!counts.partial) delete merged.partial;
      const patch = { counts: merged, marks: [...new Set([...(Array.isArray(open.marks) ? open.marks.map(String) : []), ...marks])], ...(counts.partial ? {} : { erased_at: new Date().toISOString() }) };
      const u = await svc(`presence_erasures?id=eq.${open.id}&site_id=eq.${siteId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) }).catch(() => null);
      if (u && u.ok) return;
    }
  }
  const base = { site_id: siteId, erased_by: String(principal.email || principal.userId || 'owner').slice(0, 200), counts };
  const post = (line: Record<string, unknown>) => svc('presence_erasures', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(line) }).catch(() => null);
  const line = { ...base, marks, ...(again ? { again_of: again.of } : {}) };
  const w = await post(line);
  if (w && w.ok) return;
  const { lacksColumn } = await import('../agency/auth.ts');
  if (lacksColumn(w, 'marks') || lacksColumn(w, 'again_of')) { await post(base); return; }
  const again2 = await post(line);
  if (!again2 || !again2.ok) console.error('[erase] the line of an erase could not be written');   // the erase itself stands
}
const erasedSome = (counts: Record<string, number>) => Object.entries(counts).some(([k, v]) => !k.endsWith('_kept') && k !== 'partial' && Number(v) > 0);

/** For somebody who may not read the notes on time logged: how many, never a word, and none to tick (second read, 2). */
async function withoutTimeWords(p: ErasePlan, site: SiteRow, principal: Principal): Promise<ErasePlan> {
  if (!p.time_notes?.length && !p.maybe?.time?.length) return p;
  const { readsTimeHere } = await import('../lib/customer_time.ts');
  if (await readsTimeHere(site, principal).catch(() => null)) return p;
  return { ...p, time_going: [], time_hidden: p.maybe?.time?.length || 0, maybe: p.maybe && { ...p.maybe, time: [] } };
}
/** Nothing is surely theirs, but a business on the Prospects list (builder item 871) or a note on time logged may be. */
const onlyMaybe = (p: ErasePlan) => nothingKept(p) && !!(p.maybe?.prospects?.length || p.maybe?.time?.length || p.time_hidden);
const keyWords = (key: PersonKey) => (key.phone ? 'Nothing is kept about that number here.' : key.email ? 'Nothing is kept about that address here.' : 'That person isn’t here any more.');
/** The same when something was looked through: what they left on somebody else's record stays, and is named as the look-up names it. */
const nothingWords = (key: PersonKey, p: ErasePlan) => (p.stay_lines?.length && (key.phone || key.email) ? `${keyWords(key).slice(0, -1)} by itself. ${p.stay_lines.map((x) => x.replace(/\.$/, '')).join('. ')}.` : keyWords(key));
/** GET: what goes and what stays (review of 794a, M2: whoever may download may look). POST: the erase, once their
 *  email (or the word erase) is typed, by the owner, a co-owner or the studio. */
async function eraseFor(req: Request, method: string, site: SiteRow, principal: Principal, key: PersonKey, cors: Record<string, string>, body: Record<string, unknown> = {}): Promise<Response> {
  if (method === 'GET' ? !mayCopy(principal as never) : !mayErase(principal as never)) {
    return json({ error: 'forbidden', message: method === 'GET' ? 'Only the business’s owner, its team or its studio can see what is kept about someone.' : 'Only the business’s owner or its studio can erase a person.' }, 403, cors);
  }
  const whole = await erasePlanFor(site.id, key);
  if (whole === 'not_found') return json({ error: 'not_found', message: keyWords(key) }, 404, cors);
  if (!whole) return json({ error: 'read_failed', message: 'We couldn’t gather what belongs to them just now, so nothing was erased. Try again in a moment.' }, 502, cors);
  const plan = await withoutTimeWords(whole, site, principal);
  const perhaps = onlyMaybe(plan), nothing = nothingKept(plan) && !perhaps;
  const words = planWords(plan);
  if (method === 'GET') {
    return json({ data: { name: plan.name, email: plan.email, has_record: plan.has_record !== false, nothing, goes: nothing || perhaps ? [] : words.goes, going_notes: plan.time_going || [],
      time_maybe: plan.time_hidden ?? plan.maybe?.time?.length ?? 0, time_words: plan.time_hidden === undefined, kept: words.kept, stays: plan.stay_lines || [],
      confirm_with: plan.email ? 'email' : 'word', maybe: plan.maybe || { testimonials: [], google: [], time: [], prospects: [], packs: [] } } }, 200, { ...cors, 'Cache-Control': 'no-store' });
  }
  if (nothing) return json({ error: 'not_found', message: nothingWords(key, plan) }, 404, cors);
  const typed = String(body.confirm ?? '').trim().toLowerCase();
  // review of 794a (L2): any address they are known by here confirms it, the one they were found by included
  const fits = plan.email ? typed === plan.email.toLowerCase() || plan.emails.includes(typed) : typed === 'erase';
  if (!fits) return json({ error: 'confirm', message: plan.email ? 'Type their email address exactly, to show it’s the right person.' : 'Type the word erase to confirm.' }, 400, cors);
  const also = ticksOf(body.also);
  const shops = prospectsOf(plan, also);
  if (perhaps && !shops.length && !(also.time || []).some((x) => (plan.maybe?.time || []).some((t) => t.id === x))) {
    const biz = !!plan.maybe?.prospects?.length, notes = !!plan.maybe?.time?.length;
    return json({ error: 'pick', message: biz && notes ? 'Nothing was erased. Tick what is theirs, or press Cancel.' : biz ? 'Nothing was erased. Tick the business that is theirs, or press Cancel.' : notes ? 'Nothing was erased. Tick the notes that are about them, or press Cancel.'
      : 'Nothing was erased. Only this studio’s team can read the notes that may be about them, so ask someone on it to do this.' }, 400, cors);
  }
  const person = { emails: plan.mark_emails || plan.emails, phone: plan.phone, phones: [...(plan.phones || []), ...shops.map((x) => x.phone)] };
  const run = await eraseRounds(site.id, key, plan, also);
  if (!run.ok) {
    if (erasedSome(run.counts)) await logErasure(site.id, principal, { ...run.counts, partial: 1 }, person);
    return json({ error: 'partly', step: run.step, message: run.message }, 502, cors);
  }
  // the record of the erasure: counts and who, never the person's details (before 0358 there's no table: the erasure still stands)
  await logErasure(site.id, principal, run.counts, person);
  return json({ data: { ok: true, erased: true, counts: run.counts, publish: run.shown } }, 200, cors);
}

export async function handleErasePerson(req: Request, method: string, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  let b: Record<string, unknown> = {};
  if (method === 'POST') { try { b = await req.json(); } catch { /* answered below */ } }
  return eraseFor(req, method, site, principal, { contactId: id }, cors, b);
}

/** Builder item 794: who /people/... names: `contact` (their record), `email` (found by it, record or none) or `phone` (settled). */
function keyOf(src: { get(k: string): string | null | undefined }): PersonKey | null {
  const c = String(src.get('contact') || '').trim();
  if (c) return UUID_RE.test(c) ? { contactId: c.toLowerCase() } : null;
  const e = cleanEmail(src.get('email'));
  const d = e ? '' : phoneTail(src.get('phone'));
  return e ? { email: e } : d ? { phone: d } : null;
}
const askedFor = (cors: Record<string, string>) => json({ error: 'bad_request', message: 'Type the email address or phone number they use, like name@example.com or (818) 555-0142.' }, 400, cors);
/** Builder item 867: a phone number as the one person who has it here, or, when nobody does, as what was left with it and
 *  no email. Several people: the look-up lists them to pick from (`list`), and an erase or a download takes nobody.
 *  Whoever may not look (mayCopy) learns no name: their key goes on as it came, and the caller refuses them. */
async function settled(site: SiteRow, principal: Principal, key: PersonKey, cors: Record<string, string>, list = false): Promise<PersonKey | Response> {
  if (!key.phone || !mayCopy(principal as never)) return key;
  const r = await byPhone(site.id, key.phone);
  if (!r) return json({ error: 'read_failed', message: 'We couldn’t look that number up just now. Try again in a moment.' }, 502, cors);
  if (!('several' in r)) return { ...r, phone: key.phone };   // the number goes along: what was left with it and no email is theirs too
  if (list) return json({ data: { several: r.several, number: phoneWords(key.phone) } }, 200, { ...cors, 'Cache-Control': 'no-store' });
  return json({ error: 'several', message: 'More than one person here has that number. Look them up again and pick one.' }, 409, cors);
}
/** Review of 794a (L7): an address travels in a request's body, never its address, so request logs don't keep it. */
async function keyFrom(req: Request, method: string): Promise<{ key: PersonKey | null; body: Record<string, unknown>; inUrl: boolean }> {
  if (method !== 'POST') { const sp = new URL(req.url).searchParams, inUrl = !!(sp.get('email') || sp.get('phone')); return { key: inUrl ? null : keyOf(sp), body: {}, inUrl }; }
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { /* answered by the caller */ }
  return { key: keyOf({ get: (k) => (b[k] === undefined || b[k] === null ? null : String(b[k])) }), body: b, inUrl: false };
}
const inUrlRefused = (cors: Record<string, string>) => json({ error: 'bad_request', message: 'Send the address or number in the request’s body, so it stays out of the logs.' }, 400, cors);

/** GET /people/erase?contact=, POST /people/erase {contact | email | phone, confirm, also}. */
export async function handlePeopleErase(req: Request, method: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const k = await keyFrom(req, method);
  if (k.inUrl) return inUrlRefused(cors);
  if (!k.key) return askedFor(cors);
  const key = await settled(site, principal, k.key, cors);
  return key instanceof Response ? key : eraseFor(req, method, site, principal, key, cors, k.body);
}
/** POST /people/find {email | contact | phone}: what is kept about them, as Erase this person would say it (Settings' Look them up). */
export async function handlePeopleFind(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const k = await keyFrom(req, 'POST');
  if (!k.key) return askedFor(cors);
  const key = await settled(site, principal, k.key, cors, true);
  return key instanceof Response ? key : eraseFor(req, 'GET', site, principal, key, cors);
}

/** GET /people/data?contact=, POST /people/data {email | contact, also: ['p:<prospect ticked as theirs>']}: Download what we keep, one zip (lib/person_copy.ts). */
export async function handlePeopleCopy(req: Request, method: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!mayCopy(principal as never)) return json({ error: 'forbidden', message: 'Only the business’s owner, its team or its studio can download what is kept about someone.' }, 403, cors);
  // review of 794a (L3), decision 4 of the people-access plan: on a studio's own site every client's records are kept,
  // so a seat there downloads only as an Owner or Admin (a Co-owner seat), as Download my data does
  const role = String((principal as any)?.member?.role || '');
  if (role && role !== 'business_owner') {
    const { studioHomeOf } = await import('../lib/studio_home.ts');
    const h = await studioHomeOf(site).catch(() => ({ ok: false as const }));
    if (!h.ok || h.studio) return json({ error: 'forbidden', message: 'Downloading what is kept about someone on the studio’s own site is for its Owners and Admins.' }, 403, cors);
  }
  const k = await keyFrom(req, method);
  if (k.inUrl) return inUrlRefused(cors);
  if (!k.key) return askedFor(cors);
  const key = await settled(site, principal, k.key, cors);
  if (key instanceof Response) return key;
  const who = await whoIs(site.id, key);
  if (who === 'not_found') return json({ error: 'not_found', message: keyWords(key) }, 404, cors);
  // builder item 867: what was left with a number and no email is in the copy when the number is how they are known: no
  // record has it, or theirs has no address and is the only one here with it. The READ-ME says to check it is theirs
  const alone = !!who && !!who.contact && !who.email && !who.merged.some((x) => cleanEmail(x.email));
  const g = who ? await gatherPerson(site.id, who, { phones: alone || (!who.contact && !who.email) ? 'sure' : 'none', prospects: ticksOf(k.body.also).prospects }) : null;
  if (!who || !g) return json({ error: 'read_failed', message: 'We couldn’t gather what is kept about them just now. Try again in a moment.' }, 502, cors);
  const seen = await withoutTimeWords(planOf(g), site, principal);
  if (onlyMaybe(seen)) return json({ error: 'not_found', message: seen.maybe?.prospects?.length ? 'Nothing here is surely theirs yet. Tick the business on your Prospects list that is theirs, then download.' : 'Nothing here is surely theirs. A note on time logged may be about them: Erase this person says how many.' }, 404, cors);
  if (nothingKept(seen)) return json({ error: 'not_found', message: nothingWords(key, seen) }, 404, cors);
  const timeHidden = seen.time_hidden === undefined ? 0 : g.timeNotes.length + seen.time_hidden;
  // what only the copy needs: each conversation's messages, each newsletter's subject, the signing records, the do-not-email mark, the business's name
  const threadIds = g.threads.map((t) => String(t.id)).filter((x) => UUID_RE.test(x));
  const sendIds = [...new Set(g.newsletters.map((x) => String(x.broadcast_id || '')).filter((x) => UUID_RE.test(x)))];
  const dealIds = g.deals.map((d) => String(d.id)).filter((x) => UUID_RE.test(x));
  const zone = import('../lib/studio_clock.ts').then((m) => m.studioZone(site.id)).catch(() => '');   // builder item 735: read beside the rest
  // builder item 685: a hundred ids to one ask. A longer address is refused, and the copy would stop there every time
  const byHundreds = async (ids: string[], path: (some: string) => string): Promise<Rows[]> => {
    const got: Rows[] = [];
    for (let i = 0; i < ids.length; i += 100) got.push(await svc(path(ids.slice(i, i + 100).join(','))).catch(() => null));
    return got;
  };
  const [msgs, casts, signs, ident] = await Promise.all([
    byHundreds(threadIds, (x) => `presence_support_messages?site_id=eq.${site.id}&request_id=in.(${x})&deleted_at=is.null&select=request_id,body,author,author_kind,created_at&order=created_at.asc&limit=1000`),
    byHundreds(sendIds, (x) => `presence_broadcasts?site_id=eq.${site.id}&id=in.(${x})&select=id,subject,sent_at`),
    byHundreds(dealIds, (x) => `presence_sign_evidence?site_id=eq.${site.id}&deal_id=in.(${x})&select=doc_kind,doc_id,signer_name,ip,created_at&limit=200`),
    svc(`presence_identity?site_id=eq.${site.id}&select=business_name&limit=1`).catch(() => null),
  ]);
  for (const [r, where] of [[msgs, 'their conversations'], [casts, 'the newsletters sent to them'], [signs, 'the signing records']] as const) looked(r, where);
  const subj = new Map(casts.flatMap((r) => rows(r)).map((x) => [String(x.id), String(x.subject || '')]));
  let doNotEmail: PersonCopy['doNotEmail'] = null;
  if (g.emails[0]) {
    try { const { suppressionDetail } = await import('../../_shared/email_infra.ts'); const sup = await suppressionDetail(g.emails[0], site.id); if (sup) doNotEmail = { reason: String(sup.reason || ''), since: String(sup.since || '') }; } catch { /* the copy says nothing of it */ }
  }
  // review of 794a (M4): another signer's name, address and where they signed from are theirs, not this person's: an
  // agreement someone else signed keeps its title and state without them, and only this person's signing records go in
  // builder item 863: each survey answer by its project's name
  const projIds = [...new Set([...g.surveys, ...g.reviewAsks].map((a) => a.project_id || '').filter((x) => UUID_RE.test(x)))];
  const projs = projIds.length ? await svc(`presence_projects?site_id=eq.${site.id}&id=in.(${projIds.join(',')})&select=id,name`).catch(() => null) : null;
  const projName = new Map(rows(projs).map((x) => [String(x.id), String(x.name || '')]));
  const own = (k: any) => g.emails.includes(String(k?.signer_email || '').trim().toLowerCase());
  const ownDocs = new Set(g.agreements.filter(own).map((k) => String(k.id)));
  const nm = String(g.who.contact?.name || '').trim().toLowerCase();
  const agreements = g.agreements.map((k) => (own(k) ? k : { ...k, signer_name: '', signer_email: '' }));
  const signing = signs.flatMap((r) => rows(r)).filter((x) => ownDocs.has(String(x.doc_id)) || (!!nm && String(x.signer_name || '').trim().toLowerCase() === nm));
  const copy: PersonCopy = {
    business: String(rows(ident)[0]?.business_name || ''), made: new Date().toISOString(), zone: await zone,
    name: g.who.name, email: g.who.email, emails: g.emails, phone: g.who.phone, contact: g.who.contact, merged: [...g.who.merged, ...g.otherRecords],
    enquiries: g.enquiries, deletedEnquiries: g.deletedEnquiries, bookings: g.bookings, reviews: g.reviews, sentEmails: g.sentEmails, heldEmails: g.heldEmails,
    newsletters: g.newsletters.map((x) => ({ ...x, subject: subj.get(String(x.broadcast_id)) || '' })),
    threads: g.threads.map((t) => ({ ...t, messages: msgs.flatMap((r) => rows(r)).filter((m) => String(m.request_id) === String(t.id)) })),
    outbox: g.outbox, timeline: g.timeline, todos: [...new Map([...g.todos, ...g.prospects.todos].map((x) => [String(x.id), x])).values()], deals: g.deals, dealNotes: g.dealNotes, timeNotes: seen.time_hidden === undefined ? g.timeNotes : [], timeLeft: { maybe: seen.maybe?.time?.length || 0, hidden: timeHidden }, invoices: g.invoices, agreements,
    signing, surveys: g.surveys.map((a) => ({ ...a, project: projName.get(a.project_id || '') || '' })), reviewAsks: g.reviewAsks.map((a) => ({ at: a.at, project: projName.get(a.project_id) || '' })), doNotEmail, byNumber: g.phones.length > 0, numberLeftOut: g.sharedPhones.length > 0, addressLeftOut: g.onOthers.length > 0,
    more: g.more || msgs.some((r) => rows(r).length >= 1000) || signs.some((r) => rows(r).length >= 200),   // either came back full: there may be more, and the copy says so
    prospects: g.prospects.sure.map((x) => ({ ...x, pitch_pack: g.prospects.packs.find((k) => String(k.prospect_id) === String(x.id)) || null })),
  };
  const zip = copyZip(copy);
  return new Response(zip.bytes.buffer as ArrayBuffer, { status: 200, headers: { ...cors, 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${zip.name}"`, 'Access-Control-Expose-Headers': 'Content-Disposition, X-DDS-Maybe-Notes, X-DDS-Left-Notes, X-DDS-Maybe-Prospects', 'X-DDS-Maybe-Prospects': String((g.maybe.prospects || []).length), 'X-DDS-Maybe-Notes': String(seen.maybe?.time?.length || 0), 'X-DDS-Left-Notes': String(timeHidden), 'Cache-Control': 'no-store' } });   // the page says how many notes on time logged may be about them and are left out, and names the file as the server does
}

/** GET /people/erasures: each erase on this business, newest first: when, who did it, its counts. Never who went. */
export async function handleErasures(site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!mayCopy(principal as never)) return json({ error: 'forbidden', message: 'Only the business’s owner, its team or its studio can see this.' }, 403, cors);
  let r = await svc(`presence_erasures?site_id=eq.${site.id}&select=id,erased_at,erased_by,counts,marks,again_of&order=erased_at.desc&limit=100`).catch(() => null);
  if (!r || !r.ok) r = await svc(`presence_erasures?site_id=eq.${site.id}&select=id,erased_at,erased_by,counts&order=erased_at.desc&limit=100`).catch(() => null);   // before 0640
  if (!r || !r.ok) return json({ error: 'read_failed', message: 'The list of erases couldn’t load just now.' }, 502, { ...cors, 'Cache-Control': 'no-store' });
  const list = rows(r).map((x) => ({ id: String(x.id), at: String(x.erased_at || ''), by: String(x.erased_by || ''), what: erasureWords(x.counts),
    can_again: Array.isArray(x.marks) && x.marks.length > 0, again_of: x.again_of ? String(x.again_of) : null }));
  return json({ data: { erasures: list, may_erase: mayErase(principal as never) } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

/** The people on this site whose rows carry one of these fingerprints, among rows dated before `before` (review of
 *  794a, H2: what a restore brought back, never what someone gave after the erase). An address names a person; a phone
 *  alone names a record that has it (M3) or a message or booking left with it and no address, and is only ever offered
 *  for the owner to tick (`how: 'phone'`). Null when a read failed. */
export async function findMarked(siteId: string, marks: string[], before: string): Promise<Array<{ key: PersonKey; how: 'email' | 'phone' | 'address' }> | null> {
  const keys = markKeys();
  if (!keys.length || !marks.length) return [];
  const cols: Array<[string, string, 'e' | 'p', string]> = [
    ['presence_contacts', 'email', 'e', ''], ['presence_person_emails', 'email', 'e', ''], ['presence_form_submissions', 'email', 'e', ''], ['presence_appointments', 'customer_email', 'e', ''],
    ['presence_reviews', 'reviewer_email', 'e', ''], ['presence_sent_emails', 'to_email', 'e', ''], ['presence_inbound_held', 'from_email', 'e', ''], ['presence_broadcast_sends', 'email', 'e', ''],
    ['presence_support_requests', 'requester', 'e', ''], ['presence_contacts', 'phone', 'p', ''], ['presence_form_submissions', 'phone', 'p', 'email'], ['presence_appointments', 'customer_phone', 'p', 'customer_email'],
    ['presence_contacts', 'phone2', 'p', ''],   // builder item 867, and what waits in Recently deleted (its review)
    ['presence_prospects', 'phone', 'p', ''],   // builder item 871
    ['presence_deleted_rows', 'row->>email', 'e', ''], ['presence_deleted_rows', 'row->>phone', 'p', 'row->>email'],
  ];
  const kept = (t: string) => (t === 'presence_deleted_rows' ? `&kind=eq.enquiry${upTo(before, 'deleted_at')}` : upTo(before));
  const held = (r: any, c: string) => { const k = c.replace('row->>', ''); return k === c ? r[c] : r[k] ?? r.row?.[k]; };
  const read = await Promise.all(cols.map(([t, c, , also]) => svcPages(`${t}?site_id=eq.${siteId}${kept(t)}&select=id,${c}${also ? ',' + also : ''}`, 'id', 1000, 50)));
  if (cols.some(([t], i) => t === 'presence_deleted_rows' && !read[i])) looked([null], 'Recently deleted');   // builder item 685: named here too
  if (read.some((x) => !x)) return null;
  const want = (v: string) => marked(siteId, [v], marks, keys).length > 0;
  const emails = new Set<string>(), recs: Array<{ id: string; p: string }> = [], loose = new Set<string>(), shops: string[] = [];
  cols.forEach(([t, c, k, also], i) => {
    for (const r of read[i]!.rows) {
      if (k === 'e') { const e = cleanEmail(held(r, c)); if (e && want(markEmail(e))) emails.add(e); continue; }
      const vals = phoneValues(held(r, c)), v = vals.find(want) || (vals.length && want(phoneValueWas(held(r, c))) ? vals[0] : '');   // or as it was read before builder item 1026
      if (!v) continue;
      if (t === 'presence_contacts') { if (UUID_RE.test(String(r.id))) recs.push({ id: String(r.id), p: v }); }
      else if (t === 'presence_prospects') { if (UUID_RE.test(String(r.id))) shops.push(String(r.id)); }
      else if (!String(held(r, also) ?? '').trim()) loose.add(v);
    }
  });
  // builder item 863: someone who only ever answered the project survey is found by it too
  const [answers, asked] = await Promise.all([surveyAnswersFor(siteId), reviewAsksOf(siteId)]);
  if (!answers || !asked) return null;
  for (const a of answers) if (Date.parse(a.at || '') <= Date.parse(before) && cleanEmail(a.email) && want(markEmail(a.email))) emails.add(a.email);
  for (const a of asked) if (Date.parse(a.at) <= Date.parse(before) && cleanEmail(a.to) && want(markEmail(a.to))) emails.add(a.to);
  const out: Array<{ key: PersonKey; how: 'email' | 'phone' | 'address' }> = [];
  // the coordinator's rule of Dec 20: a record whose main address isn't the erase's first fingerprint was found only
  // through an other address, and may be a company's: offered for the owner to tick (`how: 'address'`), like a phone
  const isMain = (e: string) => !!cleanEmail(e) && marks.length > 0 && marked(siteId, [markEmail(e)], [marks[0]], keys).length > 0;
  const seen = new Set<string>();
  // the address leads: each one that carries a fingerprint names a person, their record if they have one
  for (const e of emails) {
    const w = await whoIs(siteId, { email: e }, before);
    if (!w) return null;
    if (w === 'not_found') continue;
    const id = w.contact ? `c:${w.contact.id}` : `e:${w.email}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ key: w.contact ? { contactId: String(w.contact.id) } : { email: w.email }, how: w.contact && !isMain(w.email) ? 'address' : 'email' });
    if (w.phone) seen.add(`p:${w.phone}`);
  }
  for (const r of recs) if (!seen.has(`c:${r.id}`)) { seen.add(`c:${r.id}`); seen.add(r.p); out.push({ key: { contactId: r.id }, how: 'phone' }); }
  for (const v of loose) if (!seen.has(v)) { seen.add(v); out.push({ key: { phone: v.slice(2) }, how: 'phone' }); }
  for (const x of shops) out.push({ key: { prospectId: x }, how: 'phone' });
  return out;
}
const keyId = (k: PersonKey) => (k.contactId ? `c:${k.contactId}` : k.email ? `e:${k.email}` : k.prospectId ? `b:${k.prospectId}` : `p:${k.phone || ''}`);
const planCounts = (p: ErasePlan): Record<string, number> => ({
  record: p.has_record === false ? 0 : 1, enquiries: p.enquiries.length + p.deleted_enquiries.length, bookings: p.bookings.length, reviews: p.reviews.length,
  sent_emails: p.sent_emails.length, held_emails: p.held_emails.length, newsletters: (p.newsletters || []).length, threads: (p.threads || []).length,
  outbox: (p.outbox || []).length, time_notes: (p.time_notes || []).length, survey_answers: (p.survey_answers || []).length, review_asks: (p.review_asks || []).length, prospects: (p.prospects || []).length, other_records: (p.other_records || []).length,
});

/** GET /people/erasures/:id/again: each person found again, what each would lose, and how they were found. POST
 *  {confirm: "erase", people: [ids]}: erase again the people ticked (review of 794a, H2). */
export async function handleEraseAgain(req: Request, method: string, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  if (!mayErase(principal as never)) return json({ error: 'forbidden', message: 'Only the business’s owner or its studio can erase a person.' }, 403, cors);
  const r = await svc(`presence_erasures?id=eq.${id}&site_id=eq.${site.id}&select=id,marks,erased_at&limit=1`).catch(() => null);
  if (!r || !r.ok) return json({ error: 'read_failed', message: 'We couldn’t read that erase just now. Nothing was erased. Try again in a moment.' }, 502, cors);
  const line = rows(r)[0];
  if (!line) return json({ error: 'not_found', message: 'That erase isn’t on the list.' }, 404, cors);
  const marks = Array.isArray(line.marks) ? line.marks.map(String) : [];
  if (!marks.length) return json({ error: 'no_marks', message: 'This erase was made before Erase again existed, so who went can’t be found again here.' }, 409, cors);
  const before = String(line.erased_at || '');
  const found = await findMarked(site.id, marks, before);
  if (!found) return json({ error: 'read_failed', message: 'We couldn’t look through this business just now. Nothing was erased.' }, 502, cors);
  const people: Array<{ id: string; how: 'email' | 'phone' | 'address'; key: PersonKey; plan: ErasePlan }> = [];
  // re-review of 794a: a record, or an address, that another person listed already covers isn't listed on its own;
  // the records come first, so an address alone is judged against every one of them
  const covered = new Set<string>();
  const turn = (k: PersonKey) => (k.contactId ? 0 : k.prospectId ? 2 : 1);
  for (const f of [...found].sort((x, y) => turn(x.key) - turn(y.key))) {
    if ((f.key.contactId && covered.has(f.key.contactId)) || (f.key.email && covered.has(`e:${f.key.email}`)) || (f.key.phone && covered.has(`p:${f.key.phone}`)) || (f.key.prospectId && covered.has(`b:${f.key.prospectId}`))) continue;
    const plan = await erasePlanFor(site.id, f.key, { before });
    if (!plan) return json({ error: 'read_failed', message: 'We couldn’t gather what came back just now. Nothing was erased.' }, 502, cors);
    if (plan === 'not_found' || nothingKept(plan)) continue;
    [plan.contact_id || '', ...plan.merged_ids, ...(plan.other_records || []), ...plan.emails.map((e) => `e:${e}`), ...(plan.phones || []).map((p) => `p:${p}`), ...(plan.prospects || []).map((x) => `b:${x.id}`)].filter(Boolean).forEach((x) => covered.add(x));
    people.push({ id: keyId(f.key), how: f.how, key: f.key, plan });
  }
  // a note ticked by hand the first time comes back with a restore, and only a person can say it is about them
  const maybeHere = (p: ErasePlan) => { const k = p.maybe?.time?.length || 0; return k ? ` ${k === 1 ? '1 note on time logged may be about them too, and stays: Erase this person offers it to tick.' : `${k} notes on time logged may be about them too, and stay: Erase this person offers them to tick.`}` : ''; };
  const who = (p: ErasePlan) => (p.has_record !== false ? `${p.name}${p.email ? `, ${p.email}` : ''}` : p.email || (p.phone ? `Someone who left the phone number ending ${p.phone.slice(-4)}${p.signers?.length ? `, signed ${inARow(p.signers)}` : ''}` : p.prospects?.length ? p.name : 'Someone'));
  if (method === 'GET') {
    return json({ data: { found: people.length, what: people.length ? `${people.length} ${people.length === 1 ? 'person' : 'people'} found again` : 'Nothing of theirs is here now.',
      people: people.map((x) => ({ id: x.id, how: x.how, who: who(x.plan), what: erasureWords(planCounts(x.plan)) + maybeHere(x.plan) })) } }, 200, { ...cors, 'Cache-Control': 'no-store' });
  }
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { /* answered below */ }
  if (String(b.confirm ?? '').trim().toLowerCase() !== 'erase') return json({ error: 'confirm', message: 'Type the word erase to confirm.' }, 400, cors);
  const picked = new Set((Array.isArray(b.people) ? b.people : []).map(String));
  const chosen = people.filter((x) => picked.has(x.id));
  if (!people.length) return json({ data: { ok: true, erased: false, found: 0 } }, 200, cors);
  if (!chosen.length) return json({ error: 'pick', message: 'Tick who to erase again.' }, 400, cors);
  const total: Record<string, number> = {};
  for (const x of chosen) {
    const run = await eraseRounds(site.id, x.key, x.plan, NO_TICKS, before);
    for (const [k, v] of Object.entries(run.counts)) total[k] = (total[k] || 0) + v;
    if (!run.ok) { if (erasedSome(total)) await logErasure(site.id, principal, { ...total, partial: 1 }, { emails: [], phone: '' }, { of: id, marks }); return json({ error: 'partly', step: run.step, message: run.message }, 502, cors); }
  }
  await logErasure(site.id, principal, total, { emails: [], phone: '' }, { of: id, marks });   // record: how many people's records went (re-review, 5)
  return json({ data: { ok: true, erased: true, found: chosen.length, counts: total } }, 200, cors);
}

/** Builder item 794: inside a client, a person on the client's own book (someone who wrote to its website,
 *  booked or left a review) lives on the client's site, never the studio's, so /crm/record opened the studio's
 *  and found nobody. The record is theirs alone: their details, Download what we keep and Erase this person,
 *  each read on the client's site (crm.html personOnClient). Null when they aren't on the client's book. */
export async function clientPersonRecord(siteId: string, contactId: string): Promise<{ data: Record<string, unknown> } | null> {
  if (!UUID_RE.test(contactId)) return null;
  const r = await svc(`presence_contacts?id=eq.${contactId}&site_id=eq.${siteId}&select=name,company,email,phone&limit=1`).catch(() => null);
  const pc = rows(r)[0];
  if (!pc) return null;
  return { data: {
    identity: { contact_id: contactId, deal_id: null, client_id: null, customer_site_id: null, project_id: null, person_site: 'client' },
    header: { name: pc.name || pc.email || 'Contact', company: pc.company || '', email: pc.email || '', phone: pc.phone || '', status: 'contact' },
    highlights: {}, sections: { overview: false, details: true, deal: false, delivery: false }, default_tab: 'details', canonical: { key: 'contact', value: contactId },
  } };
}

/** POST /sales/enquiries/:id/restore: an enquiry back from Recently deleted, as it was. */
export async function handleEnquiryRestore(site: SiteRow, id: string, cors: Record<string, string>): Promise<Response> {
  const r = await restoreEnquiry(site.id, id);
  if (!r.ok) return json({ error: r.status === 404 ? 'not_found' : r.status === 400 ? 'bad_request' : 'write_failed', message: r.message }, r.status, cors);
  return json({ data: { ok: true, restored: true, id, name: r.name } }, 200, cors);
}
