// ── Builder item 546: "Erase this person", and an enquiry back from Recently deleted ─────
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
import { json } from '../../_shared/http.ts';
import type { Principal } from '../../_shared/auth.ts';
import type { SiteRow } from '../lib/site.ts';
import { svc } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { filePathsOf, removeFormFiles } from '../lib/form_files.ts';
import { restoreEnquiry } from '../lib/deleted_rows.ts';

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

export interface ErasePlan {
  name: string; email: string; merged_ids: string[];
  /** round eight, review 07 #4: every address they are known by here, their phone, and the rows the
   *  first erase left behind: other addresses, emails sent to them, email from them that didn't land */
  emails: string[]; phone: string;
  enquiries: Array<{ id: string; fields: unknown }>; deleted_enquiries: Array<{ id: string; files: string[] }>;
  bookings: string[]; reviews: string[]; todos: number; timeline: number; deals: number; invoices: number;
  sent_emails: string[]; held_emails: string[]; other_addresses: string[];
  /** a list that came back full: the run goes round again before the person is erased */
  more: boolean;
}
const LIST = 500;

/** Everything that would go, read once. Null when a read failed: nothing is guessed. */
export async function erasePlan(siteId: string, contactId: string): Promise<ErasePlan | 'not_found' | null> {
  const c = await svc(`presence_contacts?id=eq.${contactId}&site_id=eq.${siteId}&select=id,name,email,phone&limit=1`).catch(() => null);
  if (!c || !c.ok) return null;
  const contact = rows(c)[0];
  if (!contact) return 'not_found';
  const email = String(contact.email || '').trim();
  const m = await svc(`presence_contacts?site_id=eq.${siteId}&merged_into=eq.${contactId}&select=id,email,phone&limit=50`).catch(() => null);
  const mergedRows = m && m.ok ? rows(m) : [];   // before merges existed: none
  const merged = mergedRows.map((x) => String(x.id)).filter((x) => UUID_RE.test(x));
  const ids = [contactId, ...merged].join(',');
  // their other addresses (sales item 202), so their messages under any of them are found too
  const pe = await svc(`presence_person_emails?site_id=eq.${siteId}&contact_id=in.(${ids})&select=id,email&limit=${LIST}`).catch(() => null);
  if (!pe || !pe.ok) return null;
  const emails = [...new Set([email, ...mergedRows.map((x) => String(x.email || '')), ...rows(pe).map((x) => String(x.email || ''))].map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@')))];
  const phone = phoneDigits(contact.phone) || mergedRows.map((x) => phoneDigits(x.phone)).find(Boolean) || '';
  const none = Promise.resolve({ ok: true, json: [] as unknown[] });
  const byEach = (path: (enc: string) => string) => emails.map((e) => svc(path(emailValue(e))).catch(() => null));
  const [td, tl, dl, bkC, rvC, seC] = await Promise.all([
    svc(`presence_deal_tasks?site_id=eq.${siteId}&contact_id=in.(${ids})&select=id&limit=1000`),
    svc(`presence_person_events?site_id=eq.${siteId}&contact_id=in.(${ids})&select=id&limit=1000`),
    svc(`presence_deals?site_id=eq.${siteId}&contact_id=in.(${ids})&select=id&limit=${LIST}`),
    svc(`presence_appointments?site_id=eq.${siteId}&contact_id=in.(${ids})&select=id&limit=${LIST}`),
    svc(`presence_reviews?site_id=eq.${siteId}&contact_id=in.(${ids})&select=id&limit=${LIST}`),
    svc(`presence_sent_emails?site_id=eq.${siteId}&contact_id=in.(${ids})&select=id&limit=${LIST}`),
  ].map((p) => p.catch(() => null)));
  const [enqE, goneE, bkE, rvE, seE, heldE] = await Promise.all([
    Promise.all(byEach((v) => `presence_form_submissions?site_id=eq.${siteId}&email=ilike.${v}&select=id,email,fields&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_deleted_rows?site_id=eq.${siteId}&kind=eq.enquiry&row->>email=ilike.${v}&select=id,files,email:row->>email&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_appointments?site_id=eq.${siteId}&customer_email=ilike.${v}&select=id,customer_email&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_reviews?site_id=eq.${siteId}&reviewer_email=ilike.${v}&select=id,reviewer_email&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_sent_emails?site_id=eq.${siteId}&to_email=ilike.${v}&select=id,to_email&limit=${LIST}`)),
    Promise.all(byEach((v) => `presence_inbound_held?site_id=eq.${siteId}&from_email=ilike.${v}&select=id,from_email&limit=${LIST}`)),
  ]);
  // a message or a booking left with a phone number and no email (07 #4): found by the phone's last four, kept by all its digits
  const [enqP, bkP] = phone ? await Promise.all([
    svc(`presence_form_submissions?site_id=eq.${siteId}&phone=ilike.*${phone.slice(-4)}&select=id,email,phone,fields&limit=${LIST}`).catch(() => null),
    svc(`presence_appointments?site_id=eq.${siteId}&customer_phone=ilike.*${phone.slice(-4)}&select=id,customer_email,customer_phone&limit=${LIST}`).catch(() => null),
  ]) : [await none, await none];
  const all = [td, tl, dl, bkC, rvC, seC, enqP, bkP, ...enqE, ...bkE, ...rvE, ...seE, ...heldE];
  if (!all.every((r) => r && r.ok)) return null;
  // before 0358 there are no kept enquiries to read: that one read may fail without stopping the plan
  const exact = (lists: Array<{ ok?: boolean; json?: unknown } | null>, col: string | ((r: any) => unknown)) =>
    lists.flatMap((l) => rows(l)).filter((r) => emails.some((e) => sameEmail(typeof col === 'string' ? r[col] : col(r), e)));
  const noEmailSamePhone = (r: any, emailCol: string, phoneCol: string) => !String(r[emailCol] ?? '').trim() && phoneDigits(r[phoneCol]) === phone;
  const dealIds = rows(dl).map((d) => String(d.id));
  const inv = dealIds.length ? await svc(`presence_invoices?site_id=eq.${siteId}&deal_id=in.(${dealIds.join(',')})&select=id&limit=1000`).catch(() => null) : { ok: true, json: [] };
  if (!inv || !inv.ok) return null;
  const uniq = <T>(xs: T[], key: (x: T) => string) => [...new Map(xs.map((x) => [key(x), x])).values()];
  const enquiries = uniq([...exact(enqE, 'email'), ...rows(enqP).filter((r) => noEmailSamePhone(r, 'email', 'phone'))], (e) => String(e.id));
  const deleted = uniq(exact(goneE.filter((g) => g && g.ok), (r) => r.email ?? r.row?.email), (g) => String(g.id));
  const bookings = [...new Set([...rows(bkC).map((b) => String(b.id)), ...exact(bkE, 'customer_email').map((b) => String(b.id)), ...rows(bkP).filter((r) => noEmailSamePhone(r, 'customer_email', 'customer_phone')).map((b) => String(b.id))])];
  const reviews = [...new Set([...rows(rvC).map((r) => String(r.id)), ...exact(rvE, 'reviewer_email').map((r) => String(r.id))])];
  const sent = [...new Set([...rows(seC).map((r) => String(r.id)), ...exact(seE, 'to_email').map((r) => String(r.id))])];
  const held = [...new Set(exact(heldE, 'from_email').map((r) => String(r.id)))];
  const full = [enqE, goneE, bkE, rvE, seE, heldE].some((ls) => ls.some((l) => rows(l).length >= LIST)) || [dl, bkC, rvC, seC, pe, enqP, bkP].some((l) => rows(l).length >= LIST);
  return {
    name: String(contact.name || email || 'This person'), email, merged_ids: merged, emails, phone,
    enquiries: enquiries.map((e) => ({ id: String(e.id), fields: e.fields })),
    deleted_enquiries: deleted.map((g) => ({ id: String(g.id), files: Array.isArray(g.files) ? g.files.map(String) : [] })),
    bookings, reviews, todos: rows(td).length, timeline: rows(tl).length, deals: dealIds.length, invoices: rows(inv).length,
    sent_emails: sent, held_emails: held, other_addresses: rows(pe).map((x) => String(x.id)), more: full,
  };
}

/** Pure: the plan in the words the dialog shows. */
export function planWords(p: ErasePlan): { goes: string[]; kept: string[] } {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const others = (p.emails || []).filter((e) => e !== p.email.toLowerCase()).length;
  const goes = [
    `${p.name}${p.email ? `, ${p.email}` : ''}, and everything written about them here`,
    ...(others ? [n(others, 'other email address of theirs', 'other email addresses of theirs')] : []),
    ...(p.enquiries.length + p.deleted_enquiries.length ? [n(p.enquiries.length + p.deleted_enquiries.length, 'message they sent, with its files', 'messages they sent, with their files')] : []),
    ...(p.bookings.length ? [n(p.bookings.length, 'booking', 'bookings')] : []),
    ...(p.reviews.length ? [n(p.reviews.length, 'review', 'reviews')] : []),
    ...(p.sent_emails?.length ? [n(p.sent_emails.length, 'email sent to them from here, with what it linked', 'emails sent to them from here, with what they linked')] : []),
    ...(p.held_emails?.length ? [n(p.held_emails.length, 'email from them waiting in Didn’t land', 'emails from them waiting in Didn’t land')] : []),
    ...(p.todos ? [n(p.todos, 'to-do about them', 'to-dos about them')] : []),
    ...(p.timeline ? [n(p.timeline, 'call, email or note on their timeline', 'calls, emails and notes on their timeline')] : []),
    ...(p.merged_ids.length ? [n(p.merged_ids.length, 'older record of theirs merged into this one', 'older records of theirs merged into this one')] : []),
  ];
  const kept = [
    ...(p.deals ? [`${n(p.deals, 'deal stays', 'deals stay')}, without them on ${p.deals === 1 ? 'it' : 'them'}: ${p.deals === 1 ? 'it is' : 'they are'} the business’s own record`] : []),
    // round eight, review 07 #4: said plainly, not "without them on it"
    ...(p.deals ? ['An agreement they signed, or a proposal or estimate they accepted, keeps the name and email they signed with and where they signed from: it is the record of who agreed'] : []),
    ...(p.invoices ? [`${n(p.invoices, 'invoice stays', 'invoices stay')}, as tax rules ask`] : []),
    'If they unsubscribed, their email stays on the do-not-email list, so they are never emailed again',
  ];
  return { goes, kept };
}

/** Carry out a plan. The first step that fails stops the run, named; every step is safe to repeat.
 *  `keepPerson`: a list came back full, so the person and their addresses stay for another round. */
export async function carryOut(siteId: string, contactId: string, p: ErasePlan, keepPerson = false): Promise<{ ok: true; counts: Record<string, number> } | { ok: false; step: string }> {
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
    for (let i = 0; i < ids.length; i += 100) {
      const d = await svc(`${table}?site_id=eq.${siteId}&id=in.(${ids.slice(i, i + 100).join(',')})`, { method: 'DELETE' }).catch(() => null);
      if (!d || !d.ok) return { ok: false, step };
    }
  }
  if (!keepPerson) {
    // their other addresses: after everything found by them, so a retry still finds what is left
    if (p.other_addresses.length) {
      const d = await svc(`presence_person_emails?site_id=eq.${siteId}&id=in.(${p.other_addresses.join(',')})`, { method: 'DELETE' }).catch(() => null);
      if (!d || !d.ok) return { ok: false, step: 'other addresses' };
    }
    // the older records merged into this one first, then the person: their to-dos and timeline go with them
    for (const id of [...p.merged_ids, contactId]) {
      const d = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${siteId}`, { method: 'DELETE' }).catch(() => null);
      if (!d || !d.ok) return { ok: false, step: 'contact' };
    }
  }
  return { ok: true, counts: { enquiries: p.enquiries.length + p.deleted_enquiries.length, bookings: p.bookings.length, reviews: p.reviews.length, sent_emails: p.sent_emails.length, held_emails: p.held_emails.length, other_addresses: keepPerson ? 0 : p.other_addresses.length, todos: keepPerson ? 0 : p.todos, timeline: keepPerson ? 0 : p.timeline, merged: keepPerson ? 0 : p.merged_ids.length, deals_kept: p.deals, invoices_kept: p.invoices } };
}

export async function handleErasePerson(req: Request, method: string, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  if (!mayErase(principal as never)) return json({ error: 'forbidden', message: 'Only the business’s owner or its studio can erase a person.' }, 403, cors);
  const plan = await erasePlan(site.id, id);
  if (plan === 'not_found') return json({ error: 'not_found', message: 'That person isn’t here any more.' }, 404, cors);
  if (!plan) return json({ error: 'read_failed', message: 'We couldn’t gather what belongs to them just now, so nothing was erased. Try again in a moment.' }, 502, cors);
  const words = planWords(plan);
  if (method === 'GET') return json({ data: { name: plan.name, email: plan.email, goes: words.goes, kept: words.kept, confirm_with: plan.email ? 'email' : 'word' } }, 200, { ...cors, 'Cache-Control': 'no-store' });
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { /* answered below */ }
  const typed = String(b.confirm ?? '').trim().toLowerCase();
  const want = plan.email ? plan.email.toLowerCase() : 'erase';
  if (typed !== want) return json({ error: 'confirm', message: plan.email ? 'Type their email address exactly, to show it’s the right person.' : 'Type the word erase to confirm.' }, 400, cors);
  // a list that came back full (500 messages, say) is erased, read again and erased again, and the person last
  let p: ErasePlan = plan;
  const counts: Record<string, number> = {};
  for (let round = 0; ; round++) {
    const done = await carryOut(site.id, id, p, p.more);
    if (!done.ok) return json({ error: 'partly', step: done.step, message: `Part of it is erased, but the ${done.step} step didn’t go through. Press Erase again: it picks up where it stopped.` }, 502, cors);
    for (const [k, v] of Object.entries(done.counts)) counts[k] = k.endsWith('_kept') ? v : (counts[k] || 0) + v;
    if (!p.more) break;
    if (round >= 19) return json({ error: 'partly', step: 'more', message: 'A great deal is erased, and there is still more. Press Erase again to finish.' }, 502, cors);
    const again = await erasePlan(site.id, id);
    if (!again || again === 'not_found') return json({ error: 'partly', step: 'read again', message: 'Part of it is erased, but reading what is left didn’t go through. Press Erase again: it picks up where it stopped.' }, 502, cors);
    p = again;
  }
  // the record of the erasure: counts and who, never the person's details (before 0358 there's no table: the erasure still stands)
  await svc('presence_erasures', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ site_id: site.id, erased_by: String(principal.email || principal.userId || 'owner').slice(0, 200), counts }) }).catch(() => null);
  return json({ data: { ok: true, erased: true, counts } }, 200, cors);
}

/** POST /sales/enquiries/:id/restore: an enquiry back from Recently deleted, as it was. */
export async function handleEnquiryRestore(site: SiteRow, id: string, cors: Record<string, string>): Promise<Response> {
  const r = await restoreEnquiry(site.id, id);
  if (!r.ok) return json({ error: r.status === 404 ? 'not_found' : r.status === 400 ? 'bad_request' : 'write_failed', message: r.message }, r.status, cors);
  return json({ data: { ok: true, restored: true, id, name: r.name } }, 200, cors);
}
