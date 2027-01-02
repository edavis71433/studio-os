// ═══ THE INVOICES PAGE (sales item 85, Nov 2026) ══════════════════════════════
//   GET /sales/invoices?today=YYYY-MM-DD
// Every invoice the studio has sent, newest first: its number, who it is for (the business and
// the person), what it is for, the amount, when it was issued and when it is due, and its state
// in the one money formula's words (lib/money_state.ts, on the caller's day). A part payment
// recorded by hand is its own paid row (payment_for = the invoice it paid toward): the page shows
// it under that invoice and counts it as money in. The page works out its totals and month
// picker from these rows on its own day. Up to INVOICES_MAX; past that, `partial` says so.
import { studioTaxRate } from '../lib/tax_rate.ts';   // builder item 839
import { json } from '../../_shared/http.ts';
import { svc, svcPages } from '../lib/db.ts';
import type { SiteRow } from '../lib/site.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { customersOfDealsForStudio } from '../lib/customer_invoices.ts';   // sales items 395, 453
import { moneyState, invoiceNotSent, partsCentsById } from '../lib/money_state.ts';
import { invoiceNo } from '../lib/documents.ts';
import { typedNote } from '../lib/invoice_note.ts';   // sales item 438
import { callerToday } from '../lib/sales_lifecycle.ts';
import { studioZone } from '../lib/studio_clock.ts';
import { todayIn } from '../lib/special_dates.ts';

const rows = (r: { json?: unknown }) => (Array.isArray((r as any)?.json) ? (r as any).json : []) as any[];
/** Sales item 170: a customer's name printed twice when the business and the person were the
 *  same words. The person is dropped when it is the business, ignoring case and spacing. Pure. */
export function oneName(business: string, person: string): string {
  const norm = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim();
  return business && person && norm(business) === norm(person) ? '' : person;
}
export const INVOICES_MAX = 2000;
const PAGE = 500;

export async function handleSalesInvoicesList(req: Request, site: SiteRow, cors: Record<string, string>): Promise<Response> {
  const today = callerToday(new URL(req.url).searchParams.get('today'), new Date().toISOString());
  const [book, repeating] = await Promise.all([readInvoiceBook(site, today), readRepeating(site).catch(() => null)]);
  if (!book) return json({ error: 'read_failed', message: 'Your invoices couldn’t load just now.' }, 502, cors);
  // builder item 811: the bills that repeat (null when they couldn't be read: the page says so)
  // builder item 839: the Change dialog's tick (none when no rate is set; `tax_unread` when it couldn't be read, so the dialog says so)
  const tax = await studioTaxRate(site.id);
  return json({ data: { items: book.items, today, partial: book.partial, repeating, ...(tax.ok ? tax.rate ? { tax_rate: tax.rate } : {} : { tax_unread: true }) } }, 200, cors);
}

/** Builder item 811 (the Dec 15 whole-app review): the money that repeats on the studio's deals, each recurring
 *  invoice and each retainer, so Invoices shows every bill in one place. Each is started, changed and stopped on
 *  its deal; Invoices lists them and links there. Ended ones are left out. null when a read fails. */
export async function readRepeating(site: SiteRow): Promise<any[] | null> {
  const zoneQ = studioZone(site.id).catch(() => '');
  const [rec, ret] = await Promise.all([
    svcPages(`presence_recurring_invoices?site_id=eq.${site.id}&deleted_at=is.null&status=in.(active,paused)&select=id,deal_id,title,amount_cents,every,next_on,status,taxed`, 'created_at'),
    svcPages(`presence_deals?site_id=eq.${site.id}&deleted_at=is.null&retainer=not.is.null&select=id,title,contact_id,converted_client_id,retainer`, 'created_at'),
  ]);
  if (!rec || !ret) return null;
  const live = ret.rows.filter((d: any) => d && d.retainer && typeof d.retainer === 'object' && ['pending', 'active', 'past_due'].includes(String(d.retainer.status || '')));
  // builder item 735: a retainer's next charge is a moment, told as the studio's own day (its text is London's: a day late for one set up after 4 PM in Burbank)
  const zone = await zoneQ;
  for (const d of live) if (d.retainer.current_period_end) d.retainer = { ...d.retainer, current_period_end: todayIn(String(d.retainer.current_period_end), zone) };
  const dealIds = [...new Set(rec.rows.map((r: any) => String(r.deal_id || '')).filter((x: string) => UUID_RE.test(x)))].filter((id) => !live.some((d: any) => d.id === id));
  const chunk = (list: string[]) => { const out: string[][] = []; for (let i = 0; i < list.length; i += 100) out.push(list.slice(i, i + 100)); return out; };
  const more = (await Promise.all(chunk(dealIds).map((c) => svc(`presence_deals?id=in.(${c.join(',')})&site_id=eq.${site.id}&select=id,title,contact_id,converted_client_id`).then(rows).catch(() => [] as any[])))).flat();
  const deals = new Map<string, any>([...live, ...more].map((d: any) => [String(d.id), d]));
  const whose = await customersOfDealsForStudio(site.id, [...deals.values()]) || startedFor;   // sales item 395
  const contactIds = [...new Set([...deals.values()].map((d: any) => String(d.contact_id || '')).filter((x: string) => UUID_RE.test(x)))];
  const clientIds = [...new Set([...deals.values()].map(whose).filter((x: string) => UUID_RE.test(x)))];
  const [people, customers] = await Promise.all([
    Promise.all(chunk(contactIds).map((c) => svc(`presence_contacts?id=in.(${c.join(',')})&site_id=eq.${site.id}&select=id,name,email,company`).then(rows).catch(() => [] as any[]))).then((x) => x.flat()),
    Promise.all(chunk(clientIds).map((c) => svc(`clients?id=in.(${c.join(',')})&select=id,name,email`).then(rows).catch(() => [] as any[]))).then((x) => x.flat()),
  ]);
  const person = new Map<string, any>(people.map((x: any) => [String(x.id), x])), customer = new Map<string, any>(customers.map((x: any) => [String(x.id), x]));
  const who = (dealId: string) => {
    const d = deals.get(dealId), p = d ? person.get(String(d.contact_id || '')) : null, k = d ? customer.get(whose(d)) : null;
    const business = k ? String(k.name || k.email || '') : (p && p.company ? String(p.company) : '');
    return { deal_title: d ? String(d.title || '') : '', business, person: oneName(business, p ? String(p.name || p.email || '') : '') };
  };
  const every = (v: unknown) => (v === 'year' ? 'year' : v === 'quarter' ? 'quarter' : 'month');
  return [
    ...rec.rows.map((r: any) => ({ kind: 'recurring', id: String(r.id), deal_id: r.deal_id || null, title: String(r.title || 'Recurring invoice'), amount_cents: Number(r.amount_cents) || 0, ...(r.taxed === true ? { taxed: true } : {}), every: every(r.every), status: String(r.status || 'active'), next_on: r.status === 'active' ? (r.next_on || null) : null, ...who(String(r.deal_id || '')) })),
    ...live.map((d: any) => ({ kind: 'retainer', id: String(d.id), deal_id: String(d.id), title: String(d.title || 'Retainer'), amount_cents: Number(d.retainer.amount_cents) || 0, every: d.retainer.interval === 'year' ? 'year' : 'month', status: String(d.retainer.status), next_on: d.retainer.status === 'active' ? (String(d.retainer.current_period_end || '').slice(0, 10) || null) : null, ...who(String(d.id)) })),
  ];
}

/** When whose each deal is can't be read: only the customer a started one names itself. */
const startedFor = (d: any) => String(d?.converted_client_id || '');

/** Every invoice row the studio has, newest first, each with who it is for. The Invoices page
 *  and the export for a bookkeeper (sales item 105) read the same book. `more` adds what only
 *  the export needs: each invoice's lines and its payment note. null = a page couldn't be read
 *  (part of the book is not the book). */
export async function readInvoiceBook(site: SiteRow, today: string, more = false): Promise<{ items: any[]; partial: boolean } | null> {
  const base = 'id,title,description,amount_cents,purpose,status,due_date,paid_at,created_at,deal_id,customer_client_id,stripe_url';
  // number, how it was paid and part payments land with APPLY-0167; processing_since with 0132;
  // what came back through Stripe with APPLY-0233 (sales items 126, 127)
  // sales item 141: first_sent_at and link_gen (APPLY-0188) say whether an invoice ever went out
  // sales item 162: lines ride along (the page's Change dialog edits them); the export asked for them before
  // sales item 238 (APPLY-0452): whether a plan's part goes by itself
  // builder item 811: paid_ref, the Stripe payment that paid it, for "Refund a card payment in Stripe"
  const shapes = [`${base},processing_since,number,paid_method,paid_note,payment_for,refunded_cents,dispute_status,first_sent_at,link_gen,lines,client_says_paid,late_fee_cents,send_on_due,paid_ref`, `${base},processing_since,number,paid_method,paid_note,payment_for,refunded_cents,dispute_status,first_sent_at,link_gen,lines,client_says_paid,late_fee_cents,send_on_due`, `${base},processing_since,number,paid_method,paid_note,payment_for,refunded_cents,dispute_status,first_sent_at,link_gen,lines,client_says_paid,late_fee_cents`, `${base},processing_since,number,paid_method,paid_note,payment_for,refunded_cents,dispute_status,first_sent_at,link_gen,lines`, `${base},processing_since,number,paid_method,paid_note,payment_for,refunded_cents,dispute_status${more ? ',lines' : ''}`, `${base},processing_since,number,paid_method,paid_note,payment_for${more ? ',lines' : ''}`, `${base},processing_since`, base];
  const page = (sel: string, off: number) => svc(`presence_invoices?site_id=eq.${site.id}&deleted_at=is.null&select=${sel}&order=created_at.desc,id.desc&limit=${PAGE}&offset=${off}`);
  let sel = shapes[0], r = await page(sel, 0);
  for (let i = 1; !r.ok && i < shapes.length; i++) { sel = shapes[i]; r = await page(sel, 0); }
  if (!r.ok) return null;
  const all = rows(r);
  while (rows(r).length >= PAGE && all.length < INVOICES_MAX) {
    r = await page(sel, all.length);
    if (!r.ok) return null;
    all.push(...rows(r));
  }
  // who each is for: the deal's title and person, and the customer it was billed to
  const ids = (k: string) => [...new Set(all.map((i: any) => String(i[k] || '')).filter((x: string) => UUID_RE.test(x)))];
  const chunk = (list: string[]) => { const out: string[][] = []; for (let i = 0; i < list.length; i += 100) out.push(list.slice(i, i + 100)); return out; };
  const dealRows = (await Promise.all(chunk(ids('deal_id')).map((c) => svc(`presence_deals?id=in.(${c.join(',')})&site_id=eq.${site.id}&select=id,title,contact_id,converted_client_id`).then(rows).catch(() => [] as any[])))).flat();
  // sales item 395: a job nobody has started is its customer's, as it will be once it is (an invoice moved from "Rosa" to
  // "Oak Bakery" the day Start building was pressed). Unread, the bookkeeper's copy isn't made; the page names what it can
  const read = await customersOfDealsForStudio(site.id, dealRows);
  if (!read && more) return null;
  const whose = read || startedFor;
  const contactIds = [...new Set(dealRows.map((d: any) => String(d.contact_id || '')).filter((x: string) => UUID_RE.test(x)))];
  const clientIds = [...new Set([...ids('customer_client_id'), ...dealRows.map(whose).filter((x: string) => UUID_RE.test(x))])];
  // sales item 152: each refund or lost dispute with the day it happened, so the page takes it off that month, not the month the invoice was paid (APPLY-0233; [] before it)
  // builder item 411: every refund and lost dispute, a page at a time (limit=2000 quietly got 1,000)
  // sales item 225: each one's id and whether it was given back by hand, so the row can undo it
  const returnedQ = svcPages(`presence_money_returns?site_id=eq.${site.id}&applies_to=eq.invoice&counted_cents=gt.0&select=id,invoice_id,counted_cents,counted_at,kind,stripe_id`, 'counted_at').then((r) => r ? r.rows : []).catch(() => [] as any[]);
  const [people, customers, returnedRows, back] = await Promise.all([
    Promise.all(chunk(contactIds).map((c) => svc(`presence_contacts?id=in.(${c.join(',')})&site_id=eq.${site.id}&select=id,name,email,company`).then(rows).catch(() => [] as any[]))).then((x) => x.flat()),
    Promise.all(chunk(clientIds).map((c) => svc(`clients?id=in.(${c.join(',')})&select=id,name,email`).then(rows).catch(() => [] as any[]))).then((x) => x.flat()),
    returnedQ,
    more ? null : import('../lib/came_back_marks.ts').then((m) => m.cameBackMarks(site.id)).catch(() => null),   // sales item 598: whose email came back
  ]);
  const returnedBy = new Map<string, Array<{ cents: number; at: string; kind: string; id?: string; by_hand?: boolean }>>();
  for (const r of returnedRows) { const k = String(r.invoice_id || ''); if (!k) continue; const l = returnedBy.get(k) || []; l.push({ cents: Number(r.counted_cents) || 0, at: String(r.counted_at || ''), kind: String(r.kind || 'refund'), ...(String(r.stripe_id || '').startsWith('hand:') ? { id: String(r.id), by_hand: true } : {}) }); returnedBy.set(k, l); }
  const byId = <T,>(list: any[]) => new Map<string, T>(list.map((x: any) => [String(x.id), x]));
  const deal = byId<any>(dealRows), person = byId<any>(people), customer = byId<any>(customers);
  const partsBy = partsCentsById(all);   // sales item 234: "Refunded" compares with the whole invoice
  const items = all.map((i: any) => {
    const parts = partsBy.get(String(i.id)) || 0;
    const d = deal.get(String(i.deal_id || ''));
    const p = d ? person.get(String(d.contact_id || '')) : null;
    const k = customer.get(String(i.customer_client_id || whose(d)));
    return {
      id: i.id, number: i.number ?? null, number_label: invoiceNo(i.number), title: String(i.title || ''), purpose: i.purpose || 'invoice',
      amount_cents: Number(i.amount_cents) || 0, status: String(i.status || 'open'), not_sent: invoiceNotSent(i), state: moneyState({ ...i, not_sent: invoiceNotSent(i), parts_cents: parts }, today), ...(parts ? { parts_cents: parts } : {}),
      due_date: i.due_date || null, issued_at: i.created_at, paid_at: i.paid_at || null, paid_method: i.paid_method || '',
      processing: !!i.processing_since, payment_for: i.payment_for || null, has_link: !!i.stripe_url, went_out: !!i.first_sent_at, ...(i.status === 'open' && back?.has(String(i.id).toLowerCase()) ? { came_back: true } : {}),   // sales item 322: it went to the client; 598: and its email came back
      refunded_cents: Number(i.refunded_cents) || 0, dispute_status: i.dispute_status || null,
      deal_id: i.deal_id || null, deal_title: d ? String(d.title || '') : '',
      business: k ? String(k.name || k.email || '') : (p && p.company ? String(p.company) : ''),
      // sales item 170: the person once, never under a business of the same name
      person: oneName(k ? String(k.name || k.email || '') : (p && p.company ? String(p.company) : ''), p ? String(p.name || p.email || '') : ''),
      // sales item 169: the row's menu copies the pay link and sends from here
      pay_url: i.stripe_url && /^https:\/\//.test(String(i.stripe_url)) ? String(i.stripe_url) : null,
      // sales item 148: the page's Record a payment box offers a receipt only when there is someone to email
      has_email: !!(p && p.email), first: p ? String(p.name || '').trim().split(/\s+/)[0] || '' : '',
      returned: returnedBy.get(String(i.id)) || [],
      note: typedNote(i), lines: Array.isArray(i.lines) ? i.lines : [],
      // sales items 172, 167: what the client told us, and a late fee added
      client_says_paid: i.client_says_paid && typeof i.client_says_paid === 'object' ? i.client_says_paid : null, late_fee_cents: Number(i.late_fee_cents) || 0,
      send_on_due: i.send_on_due === true,   // sales item 238: a plan's part set to go by itself
      // builder item 811: the card or bank payment Stripe holds for it, so the row can open it there to refund it
      stripe_payment: i.status === 'paid' && !i.paid_method && /^pi_[A-Za-z0-9]+$/.test(String(i.paid_ref || '')) ? String(i.paid_ref) : null,
      ...(more ? { paid_note: String(i.paid_note || '') } : {}),
    };
  });
  return { items, partial: all.length >= INVOICES_MAX };
}
