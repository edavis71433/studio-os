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
// booking left with their phone number and no email; matched under every address of theirs, and
// exactly (review L13 #1: an underscore in an address found nothing of theirs). Kept: deals and invoices, which are the business's own
// money records (the deal stays, without them on it), and an unsubscribe, so they are never
// emailed again. Each step is safe to repeat; the first that fails stops the run and says which.
// A line goes in presence_erasures (migration 0358) with the counts and who did it, never the
// person's details. Only the business's owner or its studio may erase; a team seat can't.
//   POST /sales/enquiries/:id/restore   a deleted enquiry back (lib/deleted_rows.ts)
//
// Builder item 794 (reports/data-requests-2026-12-19.md, option A, "finish the person's record"):
//   GET  /people/data?contact=<id> | ?email=      Download what we keep: one zip (lib/person_copy.ts)
//   GET  /people/erase?contact=<id> | ?email=     what will go, as above, found by an email alone too
//   POST /people/erase {contact | email, confirm, also}
//   GET  /people/erasures                         each erase, dated, its counts and who; never who went
//   GET  /people/erasures/:id/again               after a restore brought rows back: what would go again
//   POST /people/erasures/:id/again {confirm: "erase"}
// Erase now also reaches the newsletters sent to them, the conversations they started by email,
// emails to them in the outbox, the bell's notices about what they sent, notes and logged emails on
// their deals, AI summaries of them, their name on the list of deleted customers, and (ticked by a
// person, since only a name links them) testimonials and Google review copies under their name. An
// email with no record finds what they sent. The /people routes sit outside /sales, so a plan with
// a website and no sales tools answers its visitors too (middleware/feature.ts has no area for it).
// The erase line keeps keyed fingerprints of their addresses (lib/person_copy.ts eraseMarks), so
// Erase again finds them after a restore (docs/RUN-SHEET.md, Restore), while naming nobody.
import { json } from '../../_shared/http.ts';
import type { Principal } from '../../_shared/auth.ts';
import type { SiteRow } from '../lib/site.ts';
import { svc, svcPages } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { filePathsOf, removeFormFiles } from '../lib/form_files.ts';
import { restoreEnquiry } from '../lib/deleted_rows.ts';
import { cleanEmail, copyZip, eraseMarks, erasureWords, markKeys, marked, emailValue as markEmail, phoneValue, type PersonCopy } from '../lib/person_copy.ts';

const rows = (r: { ok?: boolean; json?: unknown } | null | undefined): any[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as any[] : []);
/** Round eight, review L13 #1: an email as a PostgREST ilike value. The search may find more than
 *  the person (an underscore, a star or a percent sign stands for any letter there, as Postgres reads
 *  it), never less; every row found is then kept only when its address is exactly theirs (sameEmail).
 *  Deleting `_ % * \ , ( )` instead made john_doe@ a search for johndoe@, which found nothing of theirs. */
const emailValue = (e: string) => encodeURIComponent(String(e || '').trim().toLowerCase());
const sameEmail = (a: unknown, b: string) => String(a ?? '').trim().toLowerCase() === b;
/** Round eight, review 07 #4: a phone number by its digits, the last ten (a leading 1 or +1 drops). */
const phoneDigits = (p: unknown) => { const d = String(p ?? '').replace(/\D/g, ''); return d.length >= 7 ? d.slice(-10) : ''; };
/** Pure: may this caller erase a person on this site? The owner on their own site, a co-owner
 *  seat, the studio inside its client, or platform staff. Not a staff, designer or reviewer seat. */
export const mayErase = (p: Pick<Principal, 'member'> & { member?: { role?: string } | null }): boolean => !p.member || p.member.role === 'business_owner';
/** Builder item 794, pure: may this caller see what is kept about one person (Download what we keep,
 *  the list of erases)? Whoever holds the book: the owner, a co-owner or staff seat, the studio inside
 *  its client, platform staff. Never a Designer, Developer or reviewer seat (their own route lists
 *  refuse them first), and a studio teammate whose role reaches only the website, or nothing, gets
 *  no seat on the studio's home and no way into a client (agency/auth.ts homeReach, lib/scope.ts). */
export const mayCopy = (p: Pick<Principal, 'member'> & { member?: { role?: string } | null }): boolean => !p.member || p.member.role === 'business_owner' || p.member.role === 'business_staff';

/** Who a request names: their record, or an email alone (builder item 794), or (Erase again only) a phone. */
export interface PersonKey { contactId?: string; email?: string; phone?: string }
interface Who { contact: any | null; merged: any[]; ids: string[]; email: string; phone: string; name: string }

export interface ErasePlan {
  name: string; email: string; merged_ids: string[];
  /** round eight, review 07 #4: every address they are known by here, their phone, and the rows the
   *  first erase left behind: other addresses, emails sent to them, email from them that didn't land */
  emails: string[]; phone: string;
  enquiries: Array<{ id: string; fields: unknown }>; deleted_enquiries: Array<{ id: string; files: string[]; row_id?: string }>;
  bookings: string[]; reviews: string[]; todos: number; timeline: number; deals: number; invoices: number;
  sent_emails: string[]; held_emails: string[]; other_addresses: string[];
  /** builder item 794: the places the first erase missed */
  has_record?: boolean; newsletters?: string[]; threads?: string[]; outbox?: string[]; deal_notes?: string[]; summaries?: string[];
  deleted_customers?: string[]; agreements?: number; shown_reviews?: number;
  /** testimonials and Google review copies under their name: a person ticks the ones that are theirs */
  maybe?: { testimonials: Array<{ id: string; author: string; quote: string; shown: boolean }>; google: Array<{ id: string; reviewer: string; comment: string }> };
  /** a list that came back full: the run goes round again before the person is erased */
  more: boolean;
}
const LIST = 500;
type Rows = { ok?: boolean; json?: unknown } | null;

/** Who the key names on this site. Null when a read failed: nothing is guessed. */
async function whoIs(siteId: string, key: PersonKey): Promise<Who | 'not_found' | null> {
  if (key.contactId) {
    const c = await svc(`presence_contacts?id=eq.${key.contactId}&site_id=eq.${siteId}&select=*&limit=1`).catch(() => null);
    if (!c || !c.ok) return null;
    const contact = rows(c)[0];
    if (!contact) return 'not_found';
    const m = await svc(`presence_contacts?site_id=eq.${siteId}&merged_into=eq.${key.contactId}&select=*&limit=50`).catch(() => null);
    const merged = (m && m.ok ? rows(m) : []).filter((x) => UUID_RE.test(String(x.id)));   // before merges existed: none
    const email = String(contact.email || '').trim();
    return { contact, merged, ids: [key.contactId, ...merged.map((x) => String(x.id))], email, phone: phoneDigits(contact.phone) || merged.map((x) => phoneDigits(x.phone)).find(Boolean) || '', name: String(contact.name || email || 'This person') };
  }
  if (key.phone) return { contact: null, merged: [], ids: [], email: '', phone: phoneDigits(key.phone), name: '' };
  const e = cleanEmail(key.email);
  if (!e) return 'not_found';
  // their record, by this address or by another address of theirs (sales item 202); a record merged into another is that one
  const [c, pe] = await Promise.all([
    svc(`presence_contacts?site_id=eq.${siteId}&email=ilike.${emailValue(e)}&select=id,email,merged_into&limit=20`).catch(() => null),
    svc(`presence_person_emails?site_id=eq.${siteId}&email=eq.${emailValue(e)}&select=contact_id&limit=1`).catch(() => null),
  ]);
  if (!c || !c.ok || !pe || !pe.ok) return null;
  const mine = rows(c).filter((x) => sameEmail(x.email, e));
  const hit = mine.find((x) => !x.merged_into) || mine[0];
  const cid = hit ? String(hit.merged_into || hit.id) : String(rows(pe)[0]?.contact_id || '');
  if (UUID_RE.test(cid)) { const w = await whoIs(siteId, { contactId: cid }); if (w !== 'not_found') return w; }
  return { contact: null, merged: [], ids: [], email: e, phone: '', name: e };
}

/** Everything kept about them here, read once, as the database keeps it. Null when a read failed. */
export interface Gathered {
  who: Who; emails: string[]; addresses: any[];
  enquiries: any[]; deletedEnquiries: any[]; bookings: any[]; reviews: any[]; sentEmails: any[]; heldEmails: any[];
  newsletters: any[]; threads: any[]; outbox: any[]; deletedCustomers: any[];
  todos: any[]; timeline: any[]; deals: any[]; dealNotes: any[]; invoices: any[]; agreements: any[]; summaries: any[];
  maybe: NonNullable<ErasePlan['maybe']>; more: boolean;
}
export async function gatherPerson(siteId: string, who: Who): Promise<Gathered | null> {
  const none = Promise.resolve({ ok: true, json: [] as unknown[] });
  const ids = who.ids.join(',');
  const byIds = (path: string): Promise<Rows> => (ids ? svc(path).catch(() => null) : none);
  // their other addresses (sales item 202), so their messages under any of them are found too
  const pe = await byIds(`presence_person_emails?site_id=eq.${siteId}&contact_id=in.(${ids})&select=id,email&limit=${LIST}`);
  if (!pe || !pe.ok) return null;
  const emails = [...new Set([who.email, ...who.merged.map((x) => String(x.email || '')), ...rows(pe).map((x) => String(x.email || ''))].map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@')))];
  const phone = who.phone;
  const byEach = (path: (enc: string) => string): Array<Promise<Rows>> => emails.map((e) => svc(path(emailValue(e))).catch(() => null));
  const [td, tl, dl, bkC, rvC, seC] = await Promise.all([
    byIds(`presence_deal_tasks?site_id=eq.${siteId}&contact_id=in.(${ids})&select=*&limit=1000`),
    byIds(`presence_person_events?site_id=eq.${siteId}&contact_id=in.(${ids})&select=*&limit=1000`),
    byIds(`presence_deals?site_id=eq.${siteId}&contact_id=in.(${ids})&select=*&limit=${LIST}`),
    byIds(`presence_appointments?site_id=eq.${siteId}&contact_id=in.(${ids})&select=*&limit=${LIST}`),
    byIds(`presence_reviews?site_id=eq.${siteId}&contact_id=in.(${ids})&select=*&limit=${LIST}`),
    byIds(`presence_sent_emails?site_id=eq.${siteId}&contact_id=in.(${ids})&select=*&limit=${LIST}`),
  ]);
  const [enqE, goneE, bkE, rvE, seE, heldE, nlE, thE, obE, dcE] = await Promise.all([
    Promise.all(byEach((v) => `presence_form_submissions?site_id=eq.${siteId}&email=ilike.${v}&select=*&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_deleted_rows?site_id=eq.${siteId}&kind=eq.enquiry&row->>email=ilike.${v}&select=id,row_id,files,row,email:row->>email&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_appointments?site_id=eq.${siteId}&customer_email=ilike.${v}&select=*&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_reviews?site_id=eq.${siteId}&reviewer_email=ilike.${v}&select=*&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_sent_emails?site_id=eq.${siteId}&to_email=ilike.${v}&select=*&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_inbound_held?site_id=eq.${siteId}&from_email=ilike.${v}&select=*&limit=${LIST}`)),
    // builder item 794: newsletters sent to them, the conversations they started by email, and emails to them in the outbox
    Promise.all(byEach((v) => `presence_broadcast_sends?site_id=eq.${siteId}&email=ilike.${v}&select=*&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_support_requests?site_id=eq.${siteId}&requester=ilike.${v}&select=*&limit=${LIST}`)),
    Promise.all(byEach((v) => `email_outbox?site_id=eq.${siteId}&to_email=ilike.${v}&select=id,kind,to_email,subject,status,created_at,sent_at&limit=${LIST}`)),
    // the studio's own list of customers it deleted keeps their name and email (only on the studio's own site)
    Promise.all(byEach((v) => `presence_deleted_customers?studio_site_id=eq.${siteId}&email=ilike.${v}&select=id,email&limit=50`)),
  ]);
  // a message or a booking left with a phone number and no email (07 #4): found by the phone's last four, kept by all its digits
  const [enqP, bkP] = phone ? await Promise.all([
    svc(`presence_form_submissions?site_id=eq.${siteId}&phone=ilike.*${phone.slice(-4)}&select=*&limit=${LIST}`).catch(() => null),
    svc(`presence_appointments?site_id=eq.${siteId}&customer_phone=ilike.*${phone.slice(-4)}&select=*&limit=${LIST}`).catch(() => null),
  ]) : [await none, await none];
  const all = [td, tl, dl, bkC, rvC, seC, enqP, bkP, ...enqE, ...bkE, ...rvE, ...seE, ...heldE, ...nlE, ...thE, ...obE];
  if (!all.every((r) => r && r.ok)) return null;
  // before 0358 there are no kept enquiries to read, and the deleted-customers list is the studio's alone: those reads may fail without stopping the plan
  const exact = (lists: Rows[], col: string | ((r: any) => unknown)) =>
    lists.flatMap((l) => rows(l)).filter((r) => emails.some((e) => sameEmail(typeof col === 'string' ? r[col] : col(r), e)));
  const noEmailSamePhone = (r: any, emailCol: string, phoneCol: string) => !String(r[emailCol] ?? '').trim() && phoneDigits(r[phoneCol]) === phone;
  const uniq = <T>(xs: T[], key: (x: T) => string) => [...new Map(xs.map((x) => [key(x), x])).values()];
  const byId = (xs: any[]) => uniq(xs, (x) => String(x.id));
  const deals = rows(dl);
  const dealIds = deals.map((d) => String(d.id)).filter((x) => UUID_RE.test(x));
  const dealList = dealIds.join(',');
  const subjects = [...who.ids.map((x) => `contact:${x}`), ...dealIds.map((x) => `deal:${x}`)];
  const [inv, notes, ag, sm] = await Promise.all([
    dealIds.length ? svc(`presence_invoices?site_id=eq.${siteId}&deal_id=in.(${dealList})&select=*&limit=1000`).catch(() => null) : none,
    dealIds.length ? svc(`presence_deal_events?site_id=eq.${siteId}&deal_id=in.(${dealList})&kind=eq.note&select=*&limit=1000`).catch(() => null) : none,
    dealIds.length ? svc(`presence_contracts?site_id=eq.${siteId}&deal_id=in.(${dealList})&select=id,deal_id,title,status,signer_name,signer_email,signed_at,sent_at,created_at&limit=200`).catch(() => null) : none,
    // AI summaries of them or their deals (sales item 108); before 0201 there are none to read
    subjects.length ? svc(`presence_sales_ai?site_id=eq.${siteId}&kind=eq.summary&subject=in.(${subjects.map((x) => `"${x}"`).join(',')})&select=id&limit=200`).catch(() => null) : none,   // quoted: a colon is reserved in an in-list
  ]);
  if (!inv || !inv.ok || !notes || !notes.ok) return null;
  // a testimonial or a Google review copy carries a name only: offered to tick, never taken on a guess
  const nm = String(who.contact?.name || '').trim();
  const asName = nm.length >= 3 && !nm.includes('@') ? encodeURIComponent(nm) : '';
  const [tm, gr] = asName ? await Promise.all([
    svc(`presence_testimonials?site_id=eq.${siteId}&deleted_at=is.null&author=ilike.${asName}&select=id,author,quote,is_visible&limit=20`).catch(() => null),
    svc(`presence_google_reviews?site_id=eq.${siteId}&reviewer=ilike.${asName}&select=id,reviewer,comment&limit=20`).catch(() => null),
  ]) : [null, null];
  const sameName = (v: unknown) => String(v ?? '').trim().toLowerCase() === nm.toLowerCase();
  const enquiries = byId([...exact(enqE, 'email'), ...rows(enqP).filter((r) => noEmailSamePhone(r, 'email', 'phone'))]);
  const deletedEnquiries = uniq(exact(goneE.filter((g) => g && g.ok), (r) => r.email ?? r.row?.email), (g) => String(g.id));
  const bookings = byId([...rows(bkC), ...exact(bkE, 'customer_email'), ...rows(bkP).filter((r) => noEmailSamePhone(r, 'customer_email', 'customer_phone'))]);
  const lists = [enqE, goneE, bkE, rvE, seE, heldE, nlE, thE, obE];
  const full = lists.some((ls) => ls.some((l) => rows(l).length >= LIST)) || [dl, bkC, rvC, seC, pe, enqP, bkP].some((l) => rows(l).length >= LIST);
  return {
    who, emails, addresses: rows(pe), enquiries, deletedEnquiries, bookings,
    reviews: byId([...rows(rvC), ...exact(rvE, 'reviewer_email')]),
    sentEmails: byId([...rows(seC), ...exact(seE, 'to_email')]),
    heldEmails: byId(exact(heldE, 'from_email')),
    newsletters: byId(exact(nlE, 'email')), threads: byId(exact(thE, 'requester')), outbox: byId(exact(obE, 'to_email')),
    deletedCustomers: byId(exact(dcE.filter((d) => d && d.ok), 'email')),
    todos: rows(td), timeline: rows(tl), deals, invoices: rows(inv), agreements: ag && ag.ok ? rows(ag) : [],
    dealNotes: rows(notes).filter((r) => r && r.detail && typeof r.detail === 'object' && typeof r.detail.activity_kind === 'string'),
    summaries: sm && sm.ok ? rows(sm) : [],
    maybe: {
      testimonials: (tm && tm.ok ? rows(tm) : []).filter((t) => sameName(t.author) && UUID_RE.test(String(t.id))).map((t) => ({ id: String(t.id), author: String(t.author || ''), quote: String(t.quote || '').slice(0, 160), shown: t.is_visible !== false })),
      google: (gr && gr.ok ? rows(gr) : []).filter((g) => sameName(g.reviewer) && /^\d{1,18}$/.test(String(g.id))).map((g) => ({ id: String(g.id), reviewer: String(g.reviewer || ''), comment: String(g.comment || '').slice(0, 160) })),
    },
    more: full,
  };
}

const planOf = (g: Gathered): ErasePlan => ({
  name: g.who.name || g.who.email || 'This person', email: g.who.email, merged_ids: g.who.merged.map((x) => String(x.id)), emails: g.emails, phone: g.who.phone,
  has_record: !!g.who.contact,
  enquiries: g.enquiries.map((e) => ({ id: String(e.id), fields: e.fields })),
  deleted_enquiries: g.deletedEnquiries.map((x) => ({ id: String(x.id), files: Array.isArray(x.files) ? x.files.map(String) : [], row_id: UUID_RE.test(String(x.row_id || '')) ? String(x.row_id) : undefined })),
  bookings: g.bookings.map((b) => String(b.id)), reviews: g.reviews.map((r) => String(r.id)),
  shown_reviews: g.reviews.filter((r) => r.status === 'approved').length,
  todos: g.todos.length, timeline: g.timeline.length, deals: g.deals.length, invoices: g.invoices.length, agreements: g.agreements.length,
  sent_emails: g.sentEmails.map((x) => String(x.id)), held_emails: g.heldEmails.map((x) => String(x.id)), other_addresses: g.addresses.map((x) => String(x.id)),
  newsletters: g.newsletters.map((x) => String(x.id)), threads: g.threads.map((x) => String(x.id)), outbox: g.outbox.map((x) => String(x.id)),
  deal_notes: g.dealNotes.map((x) => String(x.id)), summaries: g.summaries.map((x) => String(x.id)), deleted_customers: g.deletedCustomers.map((x) => String(x.id)),
  maybe: g.maybe, more: g.more,
});
const nothingKept = (p: ErasePlan) => !p.has_record && ![p.enquiries, p.deleted_enquiries, p.bookings, p.reviews, p.sent_emails, p.held_emails, p.newsletters || [], p.threads || [], p.outbox || [], p.deleted_customers || []].some((l) => l.length);

/** Everything that would go, read once. Null when a read failed: nothing is guessed. */
export async function erasePlanFor(siteId: string, key: PersonKey): Promise<ErasePlan | 'not_found' | null> {
  const who = await whoIs(siteId, key);
  if (!who || who === 'not_found') return who;
  const g = await gatherPerson(siteId, who);
  return g ? planOf(g) : null;
}
/** The plan for a person's record (builder item 546's way in). */
export const erasePlan = (siteId: string, contactId: string) => erasePlanFor(siteId, { contactId });

/** Pure: the plan in the words the dialog shows. */
export function planWords(p: ErasePlan): { goes: string[]; kept: string[] } {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const len = (x: unknown[] | undefined) => (Array.isArray(x) ? x.length : 0);
  const others = (p.emails || []).filter((e) => e !== p.email.toLowerCase()).length;
  const told = len(p.enquiries) + len(p.deleted_enquiries) + len(p.bookings) + len(p.reviews);
  const goes = [
    p.has_record === false ? `Everything kept here under ${p.email}` : `${p.name}${p.email ? `, ${p.email}` : ''}, and everything written about them here`,
    ...(others ? [n(others, 'other email address of theirs', 'other email addresses of theirs')] : []),
    ...(p.enquiries.length + p.deleted_enquiries.length ? [n(p.enquiries.length + p.deleted_enquiries.length, 'message they sent, with its files', 'messages they sent, with their files')] : []),
    ...(p.bookings.length ? [n(p.bookings.length, 'booking', 'bookings')] : []),
    ...(p.reviews.length ? [n(p.reviews.length, 'review', 'reviews')] : []),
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
    ...(len(p.summaries) ? [n(len(p.summaries), 'AI summary of them or their deals', 'AI summaries of them or their deals')] : []),
    ...(len(p.deleted_customers) ? ['Their name and email on your list of deleted customers'] : []),
    ...(p.merged_ids.length ? [n(p.merged_ids.length, 'older record of theirs merged into this one', 'older records of theirs merged into this one')] : []),
  ];
  const kept = [
    ...(p.deals ? [`${n(p.deals, 'deal stays', 'deals stay')}, without them on ${p.deals === 1 ? 'it' : 'them'}: ${p.deals === 1 ? 'it is' : 'they are'} the business’s own record`] : []),
    // round eight, review 07 #4: said plainly, not "without them on it"
    ...(p.deals ? ['An agreement they signed, or a proposal or estimate they accepted, keeps the name and email they signed with and where they signed from: it is the record of who agreed'] : []),
    ...(p.invoices ? [`${n(p.invoices, 'invoice stays', 'invoices stay')}, as tax rules ask`] : []),
    'If they unsubscribed, their email stays on the do-not-email list, so they are never emailed again',
    // builder item 794: what the database can't take back by itself
    ...(p.shown_reviews ? ['Their review stays on your live website until you publish again, and in the saved versions made before today'] : []),
    'Copies in the daily backups go by themselves within 35 days',
  ];
  return { goes, kept };
}

/** Carry out a plan. The first step that fails stops the run, named; every step is safe to repeat.
 *  `keepPerson`: a list came back full, so the person and their addresses stay for another round.
 *  `also`: the testimonials and Google review copies a person ticked as theirs (builder item 794). */
export async function carryOut(siteId: string, contactId: string, p: ErasePlan, keepPerson = false, also: { testimonials: string[]; google: string[] } = { testimonials: [], google: [] }): Promise<{ ok: true; counts: Record<string, number> } | { ok: false; step: string }> {
  const gone = async (table: string, ids: string[], step: string, size = 100): Promise<boolean> => {
    for (let i = 0; i < ids.length; i += size) {
      const d = await svc(`${table}?site_id=eq.${siteId}&id=in.(${ids.slice(i, i + size).join(',')})`, { method: 'DELETE' }).catch(() => null);
      if (!d || !d.ok) return false;
    }
    return true;
  };
  for (const e of p.enquiries) {
    if (!(await removeFormFiles(filePathsOf(e.fields)))) return { ok: false, step: 'files' };
    const d = await svc(`presence_form_submissions?id=eq.${e.id}&site_id=eq.${siteId}`, { method: 'DELETE' }).catch(() => null);
    if (!d || !d.ok) return { ok: false, step: 'enquiries' };
  }
  for (const g of p.deleted_enquiries) {
    if (!(await removeFormFiles(g.files))) return { ok: false, step: 'files' };
    const d = await svc(`presence_deleted_rows?id=eq.${g.id}&site_id=eq.${siteId}`, { method: 'DELETE' }).catch(() => null);
    if (!d || !d.ok) return { ok: false, step: 'deleted enquiries' };
  }
  if (p.bookings.length) {
    const list = p.bookings.join(',');
    for (const b of p.bookings) await svc(`presence_plan_notices?kind=eq.booking_reminder&period=like.${encodeURIComponent(`remind:${b}:`)}*`, { method: 'DELETE' }).catch(() => null);
    const d = await svc(`presence_appointments?site_id=eq.${siteId}&id=in.(${list})`, { method: 'DELETE' }).catch(() => null);
    if (!d || !d.ok) return { ok: false, step: 'bookings' };
  }
  if (p.reviews.length) {
    const d = await svc(`presence_reviews?site_id=eq.${siteId}&id=in.(${p.reviews.join(',')})`, { method: 'DELETE' }).catch(() => null);
    if (!d || !d.ok) return { ok: false, step: 'reviews' };
  }
  // round eight, review 07 #4: the emails sent to them from their record, and email from them that didn't land
  for (const [table, ids, step] of [['presence_sent_emails', p.sent_emails, 'sent emails'], ['presence_inbound_held', p.held_emails, 'held emails']] as const) {
    if (!(await gone(table, ids, step))) return { ok: false, step };
  }
  // builder item 794: newsletters sent to them, their conversations (each message goes with its
  // conversation), emails to them in the outbox, notes and logged emails on their deals, AI summaries
  const more: Array<[string, string[], string]> = [
    ['presence_broadcast_sends', p.newsletters || [], 'newsletters'], ['presence_support_requests', p.threads || [], 'conversations'],
    ['email_outbox', p.outbox || [], 'outbox'], ['presence_deal_events', p.deal_notes || [], 'deal notes'], ['presence_sales_ai', p.summaries || [], 'AI summaries'],
  ];
  for (const [table, ids, step] of more) if (!(await gone(table, ids, step))) return { ok: false, step };
  // the bell's notices about what they sent: each one's key carries the message's, booking's, review's or email's id
  const told = [...p.enquiries.map((e) => e.id), ...p.deleted_enquiries.map((g) => g.row_id || ''), ...p.bookings, ...p.reviews, ...(p.outbox || [])].filter((x) => UUID_RE.test(x));
  for (let i = 0; i < told.length; i += 20) {
    const d = await svc(`presence_plan_notices?site_id=eq.${siteId}&or=(${told.slice(i, i + 20).map((x) => `period.like.*${x}*`).join(',')})`, { method: 'DELETE' }).catch(() => null);
    if (!d || !d.ok) return { ok: false, step: 'notices' };
  }
  // ticked as theirs: a testimonial, a Google review copy (the review itself stays on Google)
  const tIds = also.testimonials.filter((x) => (p.maybe?.testimonials || []).some((t) => t.id === x));
  const gIds = also.google.filter((x) => (p.maybe?.google || []).some((g) => g.id === x));
  if (!(await gone('presence_testimonials', tIds, 'testimonials'))) return { ok: false, step: 'testimonials' };
  if (!(await gone('presence_google_reviews', gIds, 'Google review copies'))) return { ok: false, step: 'Google review copies' };
  if (p.deleted_customers?.length) {
    const d = await svc(`presence_deleted_customers?studio_site_id=eq.${siteId}&id=in.(${p.deleted_customers.join(',')})`, { method: 'PATCH', body: JSON.stringify({ name: '', email: '' }) }).catch(() => null);
    if (!d || !d.ok) return { ok: false, step: 'deleted customers' };
  }
  if (!keepPerson) {
    // their other addresses: after everything found by them, so a retry still finds what is left
    if (p.other_addresses.length) {
      const d = await svc(`presence_person_emails?site_id=eq.${siteId}&id=in.(${p.other_addresses.join(',')})`, { method: 'DELETE' }).catch(() => null);
      if (!d || !d.ok) return { ok: false, step: 'other addresses' };
    }
    // the older records merged into this one first, then the person: their to-dos and timeline go with them
    for (const id of contactId ? [...p.merged_ids, contactId] : []) {
      const d = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${siteId}`, { method: 'DELETE' }).catch(() => null);
      if (!d || !d.ok) return { ok: false, step: 'contact' };
    }
  }
  return { ok: true, counts: {
    enquiries: p.enquiries.length + p.deleted_enquiries.length, bookings: p.bookings.length, reviews: p.reviews.length, sent_emails: p.sent_emails.length, held_emails: p.held_emails.length,
    other_addresses: keepPerson ? 0 : p.other_addresses.length, todos: keepPerson ? 0 : p.todos, timeline: keepPerson ? 0 : p.timeline, merged: keepPerson ? 0 : p.merged_ids.length,
    newsletters: (p.newsletters || []).length, threads: (p.threads || []).length, outbox: (p.outbox || []).length, deal_notes: (p.deal_notes || []).length,
    ai_summaries: (p.summaries || []).length, testimonials: tIds.length, google_reviews: gIds.length, deleted_customers: (p.deleted_customers || []).length,
    deals_kept: p.deals, invoices_kept: p.invoices,
  } };
}

/** Run a whole erase for one key: round after round while a list came back full, the person last.
 *  The counts add up; the kept counts are the last round's. */
async function eraseRounds(siteId: string, key: PersonKey, first: ErasePlan, also: { testimonials: string[]; google: string[] }): Promise<{ ok: true; counts: Record<string, number>; shown: boolean } | { ok: false; step: string; message: string }> {
  let p = first;
  const counts: Record<string, number> = {};
  let shown = false;
  for (let round = 0; ; round++) {
    shown = shown || !!p.shown_reviews;
    const cid = p.has_record === false ? '' : (key.contactId || await contactOf(siteId, key));
    const done = await carryOut(siteId, cid, p, p.more, round === 0 ? also : { testimonials: [], google: [] });
    if (!done.ok) return { ok: false, step: done.step, message: `Part of it is erased, but the ${done.step} step didn’t go through. Press Erase again: it picks up where it stopped.` };
    for (const [k, v] of Object.entries(done.counts)) counts[k] = k.endsWith('_kept') ? v : (counts[k] || 0) + v;
    if (!p.more) break;
    if (round >= 19) return { ok: false, step: 'more', message: 'A great deal is erased, and there is still more. Press Erase again to finish.' };
    const again = await erasePlanFor(siteId, key);
    if (!again || again === 'not_found') return { ok: false, step: 'read again', message: 'Part of it is erased, but reading what is left didn’t go through. Press Erase again: it picks up where it stopped.' };
    p = again;
  }
  counts.record = first.has_record === false ? 0 : 1;
  // what the live website shows until it is published again: an approved review, a ticked Google copy or a shown testimonial
  shown = shown || (counts.google_reviews || 0) > 0 || also.testimonials.some((t) => (first.maybe?.testimonials || []).some((m) => m.id === t && m.shown));
  return { ok: true, counts, shown };
}
/** The record an email names, for the erase that found them by it. */
async function contactOf(siteId: string, key: PersonKey): Promise<string> {
  if (key.contactId || !key.email) return key.contactId || '';
  const w = await whoIs(siteId, key);
  return w && w !== 'not_found' && w.contact ? String(w.contact.id) : '';
}

/** The line that says an erase happened: counts and who, never the person. Builder item 794: with
 *  their fingerprints, so Erase again can find them after a restore (before 0640: without them). */
async function logErasure(siteId: string, principal: Principal, counts: Record<string, number>, marks: string[], againOf?: string): Promise<void> {
  const base = { site_id: siteId, erased_by: String(principal.email || principal.userId || 'owner').slice(0, 200), counts };
  const w = await svc('presence_erasures', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...base, marks, ...(againOf ? { again_of: againOf } : {}) }) }).catch(() => null);
  if (!w || !w.ok) await svc('presence_erasures', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(base) }).catch(() => null);
}

const keyWords = (key: PersonKey) => (key.email ? 'Nothing is kept about that address here.' : 'That person isn’t here any more.');
/** GET: what goes and what stays. POST: the erase, once their email (or the word erase) is typed. */
async function eraseFor(req: Request, method: string, site: SiteRow, principal: Principal, key: PersonKey, cors: Record<string, string>, body: Record<string, unknown> = {}): Promise<Response> {
  if (!mayErase(principal as never)) return json({ error: 'forbidden', message: 'Only the business’s owner or its studio can erase a person.' }, 403, cors);
  const plan = await erasePlanFor(site.id, key);
  if (plan === 'not_found') return json({ error: 'not_found', message: keyWords(key) }, 404, cors);
  if (!plan) return json({ error: 'read_failed', message: 'We couldn’t gather what belongs to them just now, so nothing was erased. Try again in a moment.' }, 502, cors);
  const nothing = nothingKept(plan);
  const words = planWords(plan);
  if (method === 'GET') {
    return json({ data: { name: plan.name, email: plan.email, has_record: plan.has_record !== false, nothing, goes: nothing ? [] : words.goes, kept: words.kept,
      confirm_with: plan.email ? 'email' : 'word', maybe: plan.maybe || { testimonials: [], google: [] } } }, 200, { ...cors, 'Cache-Control': 'no-store' });
  }
  if (nothing) return json({ error: 'not_found', message: keyWords(key) }, 404, cors);
  const typed = String(body.confirm ?? '').trim().toLowerCase();
  const want = plan.email ? plan.email.toLowerCase() : 'erase';
  if (typed !== want) return json({ error: 'confirm', message: plan.email ? 'Type their email address exactly, to show it’s the right person.' : 'Type the word erase to confirm.' }, 400, cors);
  const ticked = (Array.isArray(body.also) ? body.also : []).map(String);
  const also = { testimonials: ticked.filter((x) => x.startsWith('t:')).map((x) => x.slice(2)), google: ticked.filter((x) => x.startsWith('g:')).map((x) => x.slice(2)) };
  const run = await eraseRounds(site.id, key, plan, also);
  if (!run.ok) return json({ error: 'partly', step: run.step, message: run.message }, 502, cors);
  // the record of the erasure: counts and who, never the person's details (before 0358 there's no table: the erasure still stands)
  await logErasure(site.id, principal, run.counts, eraseMarks(plan.emails, plan.phone));
  return json({ data: { ok: true, erased: true, counts: run.counts, publish: run.shown } }, 200, cors);
}

export async function handleErasePerson(req: Request, method: string, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  let b: Record<string, unknown> = {};
  if (method === 'POST') { try { b = await req.json(); } catch { /* answered below */ } }
  return eraseFor(req, method, site, principal, { contactId: id }, cors, b);
}

/** Builder item 794: who /people/... names: ?contact= (their record) or ?email= (found by it, record or none). */
function keyOf(src: { get(k: string): string | null | undefined }): PersonKey | null {
  const c = String(src.get('contact') || '').trim();
  if (c) return UUID_RE.test(c) ? { contactId: c.toLowerCase() } : null;
  const e = cleanEmail(src.get('email'));
  return e ? { email: e } : null;
}
const askedFor = (cors: Record<string, string>) => json({ error: 'bad_request', message: 'Type the email address they use, like name@example.com.' }, 400, cors);

/** GET /people/erase?contact=|email=, POST /people/erase {contact | email, confirm, also}. */
export async function handlePeopleErase(req: Request, method: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: Record<string, unknown> = {};
  if (method === 'POST') { try { b = await req.json(); } catch { /* answered below */ } }
  const key = method === 'POST' ? keyOf({ get: (k) => (b[k] === undefined || b[k] === null ? null : String(b[k])) }) : keyOf(new URL(req.url).searchParams);
  if (!key) return askedFor(cors);
  return eraseFor(req, method, site, principal, key, cors, b);
}

/** GET /people/data?contact=|email=: Download what we keep, one zip (lib/person_copy.ts). */
export async function handlePeopleCopy(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!mayCopy(principal as never)) return json({ error: 'forbidden', message: 'Only the business’s owner, its team or its studio can download what is kept about someone.' }, 403, cors);
  const key = keyOf(new URL(req.url).searchParams);
  if (!key) return askedFor(cors);
  const who = await whoIs(site.id, key);
  if (who === 'not_found') return json({ error: 'not_found', message: keyWords(key) }, 404, cors);
  const g = who ? await gatherPerson(site.id, who) : null;
  if (!who || !g) return json({ error: 'read_failed', message: 'We couldn’t gather what is kept about them just now. Try again in a moment.' }, 502, cors);
  if (nothingKept(planOf(g))) return json({ error: 'not_found', message: keyWords(key) }, 404, cors);
  // what only the copy needs: each conversation's messages, each newsletter's subject, the signing records, the do-not-email mark, the business's name
  const threadIds = g.threads.map((t) => String(t.id)).filter((x) => UUID_RE.test(x));
  const sendIds = [...new Set(g.newsletters.map((x) => String(x.broadcast_id || '')).filter((x) => UUID_RE.test(x)))];
  const dealIds = g.deals.map((d) => String(d.id)).filter((x) => UUID_RE.test(x));
  const empty = Promise.resolve(null);
  const [msgs, casts, signs, ident] = await Promise.all([
    threadIds.length ? svc(`presence_support_messages?site_id=eq.${site.id}&request_id=in.(${threadIds.join(',')})&deleted_at=is.null&select=request_id,body,author_kind,created_at&order=created_at.asc&limit=1000`).catch(() => null) : empty,
    sendIds.length ? svc(`presence_broadcasts?site_id=eq.${site.id}&id=in.(${sendIds.join(',')})&select=id,subject,sent_at`).catch(() => null) : empty,
    dealIds.length ? svc(`presence_sign_evidence?site_id=eq.${site.id}&deal_id=in.(${dealIds.join(',')})&select=doc_kind,signer_name,ip,created_at&limit=200`).catch(() => null) : empty,
    svc(`presence_identity?site_id=eq.${site.id}&select=business_name&limit=1`).catch(() => null),
  ]);
  const subj = new Map(rows(casts).map((x) => [String(x.id), String(x.subject || '')]));
  let doNotEmail: PersonCopy['doNotEmail'] = null;
  if (g.emails[0]) {
    try { const { suppressionDetail } = await import('../../_shared/email_infra.ts'); const sup = await suppressionDetail(g.emails[0], site.id); if (sup) doNotEmail = { reason: String(sup.reason || ''), since: String(sup.since || '') }; } catch { /* the copy says nothing of it */ }
  }
  const copy: PersonCopy = {
    business: String(rows(ident)[0]?.business_name || ''), made: new Date().toISOString(),
    name: g.who.name, email: g.who.email, emails: g.emails, phone: g.who.phone, contact: g.who.contact, merged: g.who.merged,
    enquiries: g.enquiries, deletedEnquiries: g.deletedEnquiries, bookings: g.bookings, reviews: g.reviews, sentEmails: g.sentEmails, heldEmails: g.heldEmails,
    newsletters: g.newsletters.map((x) => ({ ...x, subject: subj.get(String(x.broadcast_id)) || '' })),
    threads: g.threads.map((t) => ({ ...t, messages: rows(msgs).filter((m) => String(m.request_id) === String(t.id)) })),
    outbox: g.outbox, timeline: g.timeline, todos: g.todos, deals: g.deals, dealNotes: g.dealNotes, invoices: g.invoices, agreements: g.agreements,
    signing: rows(signs), doNotEmail, more: g.more,
  };
  const zip = copyZip(copy);
  return new Response(zip.bytes.buffer as ArrayBuffer, { status: 200, headers: { ...cors, 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${zip.name}"`, 'Access-Control-Expose-Headers': 'Content-Disposition', 'Cache-Control': 'no-store' } });   // the page names the file as the server does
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

/** The people on this site whose address or phone carries one of these fingerprints. Null when a read failed. */
export async function findMarked(siteId: string, marks: string[]): Promise<PersonKey[] | null> {
  const keys = markKeys();
  if (!keys.length || !marks.length) return [];
  const cols: Array<[string, string, 'e' | 'p']> = [
    ['presence_contacts', 'email', 'e'], ['presence_person_emails', 'email', 'e'], ['presence_form_submissions', 'email', 'e'], ['presence_appointments', 'customer_email', 'e'],
    ['presence_reviews', 'reviewer_email', 'e'], ['presence_sent_emails', 'to_email', 'e'], ['presence_inbound_held', 'from_email', 'e'], ['presence_broadcast_sends', 'email', 'e'],
    ['presence_support_requests', 'requester', 'e'], ['presence_contacts', 'phone', 'p'], ['presence_form_submissions', 'phone', 'p'], ['presence_appointments', 'customer_phone', 'p'],
  ];
  const read = await Promise.all(cols.map(([t, c]) => svcPages(`${t}?site_id=eq.${siteId}&select=id,${c}`, 'id', 1000, 50)));
  if (read.some((x) => !x)) return null;
  const values = cols.flatMap(([, c, k], i) => read[i]!.rows.map((r) => (k === 'e' ? (cleanEmail(r[c]) ? markEmail(r[c]) : '') : phoneValue(r[c])))).filter(Boolean);
  const hit = marked(values, marks, keys);
  const out: PersonKey[] = [];
  const seen = new Set<string>();
  for (const v of hit.filter((x) => x.startsWith('e:'))) {
    const w = await whoIs(siteId, { email: v.slice(2) });
    if (!w) return null;
    if (w === 'not_found') continue;
    const id = w.contact ? `c:${w.contact.id}` : `e:${w.email}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(w.contact ? { contactId: String(w.contact.id) } : { email: w.email });
    if (w.phone) seen.add(`p:${w.phone}`);
  }
  for (const v of hit.filter((x) => x.startsWith('p:'))) if (!seen.has(v)) { seen.add(v); out.push({ phone: v.slice(2) }); }
  return out;
}

/** GET /people/erasures/:id/again: what would go again, in counts. POST {confirm: "erase"}: erase them again. */
export async function handleEraseAgain(req: Request, method: string, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  if (!mayErase(principal as never)) return json({ error: 'forbidden', message: 'Only the business’s owner or its studio can erase a person.' }, 403, cors);
  const r = await svc(`presence_erasures?id=eq.${id}&site_id=eq.${site.id}&select=id,marks&limit=1`).catch(() => null);
  const line = r && r.ok ? rows(r)[0] : null;
  if (r && r.ok && !line) return json({ error: 'not_found', message: 'That erase isn’t on the list.' }, 404, cors);
  const marks = line && Array.isArray(line.marks) ? line.marks.map(String) : [];
  if (!marks.length) return json({ error: 'no_marks', message: 'This erase was made before Erase again existed, so who went can’t be found again here.' }, 409, cors);
  const people = await findMarked(site.id, marks);
  if (!people) return json({ error: 'read_failed', message: 'We couldn’t look through this business just now. Nothing was erased.' }, 502, cors);
  const plans: Array<{ key: PersonKey; plan: ErasePlan }> = [];
  for (const key of people) {
    const plan = await erasePlanFor(site.id, key);
    if (!plan) return json({ error: 'read_failed', message: 'We couldn’t gather what came back just now. Nothing was erased.' }, 502, cors);
    if (plan !== 'not_found' && !nothingKept(plan)) plans.push({ key, plan });
  }
  const would: Record<string, number> = {};
  const add = (k: string, v: number) => { would[k] = (would[k] || 0) + v; };
  for (const { plan: p } of plans) { add('enquiries', p.enquiries.length + p.deleted_enquiries.length); add('bookings', p.bookings.length); add('reviews', p.reviews.length); add('sent_emails', p.sent_emails.length); add('held_emails', p.held_emails.length); add('newsletters', (p.newsletters || []).length); add('threads', (p.threads || []).length); }
  would.record = plans.some((x) => x.plan.has_record !== false) ? 1 : 0;
  if (method === 'GET') return json({ data: { found: plans.length, what: plans.length ? erasureWords(would) : 'Nothing of theirs is here now.' } }, 200, { ...cors, 'Cache-Control': 'no-store' });
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { /* answered below */ }
  if (String(b.confirm ?? '').trim().toLowerCase() !== 'erase') return json({ error: 'confirm', message: 'Type the word erase to confirm.' }, 400, cors);
  if (!plans.length) return json({ data: { ok: true, erased: false, found: 0 } }, 200, cors);
  const total: Record<string, number> = {};
  for (const { key, plan } of plans) {
    const run = await eraseRounds(site.id, key, plan, { testimonials: [], google: [] });
    if (!run.ok) return json({ error: 'partly', step: run.step, message: run.message }, 502, cors);
    for (const [k, v] of Object.entries(run.counts)) total[k] = (total[k] || 0) + v;
  }
  total.record = Math.min(1, total.record || 0);
  await logErasure(site.id, principal, total, marks, id);
  return json({ data: { ok: true, erased: true, found: plans.length, counts: total } }, 200, cors);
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
