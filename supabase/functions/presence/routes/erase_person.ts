// ── Builder item 546: "Erase this person", and an enquiry back from Recently deleted ─────
// Whole-product check of Nov 29 2026 (operations and trust): every client site's privacy page
// says a visitor who sent a message, booked or left a review can ask to have it deleted
// (lib/legal_pages.ts), and there was no way to do it: deleting a contact only hid them.
//   GET  /sales/contacts/:id/erase   what will go for good, and what is kept and why
//   POST /sales/contacts/:id/erase   {confirm: their email, or "erase" for someone with none}
// It removes, for this business only: their enquiries and the files sent with them (those in
// Recently deleted too), their bookings and the reminders about them, their reviews, the contact
// with their to-dos and timeline (the database takes those with the contact), and any older
// record of theirs merged into this one. Kept: deals and invoices, which are the business's own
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
/** An email as a PostgREST ilike value: no wildcards of its own, the dot and @ as they are. */
const emailValue = (e: string) => encodeURIComponent(String(e || '').trim().replace(/[%_*\\,()]/g, ''));
/** Pure: may this caller erase a person on this site? The owner on their own site, a co-owner
 *  seat, the studio inside its client, or platform staff. Not a staff, designer or reviewer seat. */
export const mayErase = (p: Pick<Principal, 'member'> & { member?: { role?: string } | null }): boolean => !p.member || p.member.role === 'business_owner';

export interface ErasePlan {
  name: string; email: string; merged_ids: string[];
  enquiries: Array<{ id: string; fields: unknown }>; deleted_enquiries: Array<{ id: string; files: string[] }>;
  bookings: string[]; reviews: string[]; todos: number; timeline: number; deals: number; invoices: number;
}

/** Everything that would go, read once. Null when a read failed: nothing is guessed. */
export async function erasePlan(siteId: string, contactId: string): Promise<ErasePlan | 'not_found' | null> {
  const c = await svc(`presence_contacts?id=eq.${contactId}&site_id=eq.${siteId}&select=id,name,email&limit=1`).catch(() => null);
  if (!c || !c.ok) return null;
  const contact = rows(c)[0];
  if (!contact) return 'not_found';
  const email = String(contact.email || '').trim();
  const m = await svc(`presence_contacts?site_id=eq.${siteId}&merged_into=eq.${contactId}&select=id&limit=50`).catch(() => null);
  const merged = m && m.ok ? rows(m).map((x) => String(x.id)) : [];   // before merges existed: none
  const ids = [contactId, ...merged].join(',');
  const byEmail = email ? emailValue(email) : '';
  const none = Promise.resolve({ ok: true, json: [] as unknown[] });
  const [enq, gone, bk, rv, td, tl, dl] = await Promise.all([
    byEmail ? svc(`presence_form_submissions?site_id=eq.${siteId}&email=ilike.${byEmail}&select=id,fields&limit=500`) : none,
    byEmail ? svc(`presence_deleted_rows?site_id=eq.${siteId}&kind=eq.enquiry&row->>email=ilike.${byEmail}&select=id,files&limit=500`) : none,
    svc(`presence_appointments?site_id=eq.${siteId}&or=(contact_id.in.(${ids})${byEmail ? `,customer_email.ilike.${byEmail}` : ''})&select=id&limit=500`),
    svc(`presence_reviews?site_id=eq.${siteId}&or=(contact_id.in.(${ids})${byEmail ? `,reviewer_email.ilike.${byEmail}` : ''})&select=id&limit=500`),
    svc(`presence_deal_tasks?site_id=eq.${siteId}&contact_id=in.(${ids})&select=id&limit=1000`),
    svc(`presence_person_events?site_id=eq.${siteId}&contact_id=in.(${ids})&select=id&limit=1000`),
    svc(`presence_deals?site_id=eq.${siteId}&contact_id=in.(${ids})&select=id&limit=500`),
  ].map((p) => p.catch(() => null)));
  // before 0358 there are no kept enquiries to read: that one read may fail without stopping the plan
  if (![enq, bk, rv, td, tl, dl].every((r) => r && r.ok)) return null;
  const dealIds = rows(dl).map((d) => String(d.id));
  const inv = dealIds.length ? await svc(`presence_invoices?site_id=eq.${siteId}&deal_id=in.(${dealIds.join(',')})&select=id&limit=1000`).catch(() => null) : { ok: true, json: [] };
  if (!inv || !inv.ok) return null;
  return {
    name: String(contact.name || email || 'This person'), email, merged_ids: merged,
    enquiries: rows(enq).map((e) => ({ id: String(e.id), fields: e.fields })),
    deleted_enquiries: gone && gone.ok ? rows(gone).map((g) => ({ id: String(g.id), files: Array.isArray(g.files) ? g.files.map(String) : [] })) : [],
    bookings: rows(bk).map((b) => String(b.id)), reviews: rows(rv).map((r) => String(r.id)),
    todos: rows(td).length, timeline: rows(tl).length, deals: dealIds.length, invoices: rows(inv).length,
  };
}

/** Pure: the plan in the words the dialog shows. */
export function planWords(p: ErasePlan): { goes: string[]; kept: string[] } {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const goes = [
    `${p.name}${p.email ? `, ${p.email}` : ''}, and everything written about them here`,
    ...(p.enquiries.length + p.deleted_enquiries.length ? [n(p.enquiries.length + p.deleted_enquiries.length, 'message they sent, with its files', 'messages they sent, with their files')] : []),
    ...(p.bookings.length ? [n(p.bookings.length, 'booking', 'bookings')] : []),
    ...(p.reviews.length ? [n(p.reviews.length, 'review', 'reviews')] : []),
    ...(p.todos ? [n(p.todos, 'to-do about them', 'to-dos about them')] : []),
    ...(p.timeline ? [n(p.timeline, 'call, email or note on their timeline', 'calls, emails and notes on their timeline')] : []),
    ...(p.merged_ids.length ? [n(p.merged_ids.length, 'older record of theirs merged into this one', 'older records of theirs merged into this one')] : []),
  ];
  const kept = [
    ...(p.deals ? [`${n(p.deals, 'deal stays', 'deals stay')}, without them on ${p.deals === 1 ? 'it' : 'them'}: ${p.deals === 1 ? 'it is' : 'they are'} the business’s own record`] : []),
    ...(p.invoices ? [`${n(p.invoices, 'invoice stays', 'invoices stay')}, as tax rules ask`] : []),
    'If they unsubscribed, their email stays on the do-not-email list, so they are never emailed again',
  ];
  return { goes, kept };
}

/** Carry out a plan. The first step that fails stops the run, named; every step is safe to repeat. */
export async function carryOut(siteId: string, contactId: string, p: ErasePlan): Promise<{ ok: true; counts: Record<string, number> } | { ok: false; step: string }> {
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
  // the older records merged into this one first, then the person: their to-dos and timeline go with them
  for (const id of [...p.merged_ids, contactId]) {
    const d = await svc(`presence_contacts?id=eq.${id}&site_id=eq.${siteId}`, { method: 'DELETE' }).catch(() => null);
    if (!d || !d.ok) return { ok: false, step: 'contact' };
  }
  return { ok: true, counts: { enquiries: p.enquiries.length + p.deleted_enquiries.length, bookings: p.bookings.length, reviews: p.reviews.length, todos: p.todos, timeline: p.timeline, merged: p.merged_ids.length, deals_kept: p.deals, invoices_kept: p.invoices } };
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
  const done = await carryOut(site.id, id, plan);
  if (!done.ok) return json({ error: 'partly', step: done.step, message: `Part of it is erased, but the ${done.step} step didn’t go through. Press Erase again: it picks up where it stopped.` }, 502, cors);
  // the record of the erasure: counts and who, never the person's details (before 0358 there's no table: the erasure still stands)
  await svc('presence_erasures', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ site_id: site.id, erased_by: String(principal.email || principal.userId || 'owner').slice(0, 200), counts: done.counts }) }).catch(() => null);
  return json({ data: { ok: true, erased: true, counts: done.counts } }, 200, cors);
}

/** POST /sales/enquiries/:id/restore: an enquiry back from Recently deleted, as it was. */
export async function handleEnquiryRestore(site: SiteRow, id: string, cors: Record<string, string>): Promise<Response> {
  const r = await restoreEnquiry(site.id, id);
  if (!r.ok) return json({ error: r.status === 404 ? 'not_found' : r.status === 400 ? 'bad_request' : 'write_failed', message: r.message }, r.status, cors);
  return json({ data: { ok: true, restored: true, id, name: r.name } }, 200, cors);
}
