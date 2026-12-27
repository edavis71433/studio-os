// ── A customer's statement (sales item 171, Nov 22 2026 review) ────────────────
//   GET  /sales/statement?deal=<id>&from=YYYY-MM-DD&to=YYYY-MM-DD&format=pdf|json&today=
//   POST /sales/statement/email   { deal, from, to }   → the same PDF, emailed to the deal's person
// One page: every invoice issued to the customer in those days (an amount owed), every payment
// (an amount paid, by hand or online, part payments too), every retainer charge, every refund or
// dispute lost, each with its day, and a running balance; the balance before the first day
// opens it. The customer is the deal's person: when the deal became a customer account, every
// deal that became the same account counts, so a repeat customer gets one statement.
// Pure shaping in statementRows / statementPdf; the reads here. Studio-gated and site-scoped.
// Sales item 219 (Nov 29 2026 review): two things it said that no other page says.
//   · An invoice that never went to the client is left out, by the rule every other page uses
//     (lib/money_state.ts invoiceNotSent: the later parts of a plan are made unsent at signing,
//     so the day part 1 of 3 was paid the statement read "Owed now $2,000"). An invoice is
//     billed on the day it first went out (first_sent_at), not the day it was made.
//   · Money that went back (a refund, or a dispute lost) is money back that also comes off what
//     was billed, so a refunded invoice ends at zero, as it does on the invoice's own page, the
//     Invoices page and the portal. It used to be added to what was owed.
import { customerOfDeal, dealsOfCustomer } from '../lib/customer_invoices.ts';
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { callerToday } from '../lib/sales_lifecycle.ts';
import { exportPeriod, localYmd, usDate } from '../lib/accounting_export.ts';
import { retainerPayments } from '../lib/invoice_billing.ts';
import { RETURNED_SELECT, returnedPayments } from '../lib/money_returns.ts';
import { invoiceNotSent } from '../lib/money_state.ts';
import { invoiceNo, dayLabel } from '../lib/documents.ts';
import { statementPdf, type StatementLine } from '../lib/doc_pdf.ts';
import { loadEmailBrand, EMAIL_BRAND_DEFAULT, emailBand, emailFacts } from '../lib/email_brand.ts';
import { sendEmail } from '../commerce/account.ts';
import { studioParty, billToForDeal } from '../lib/doc_context.ts';
import { clientWorkName } from '../lib/client_words.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

const rows = (r: { json?: unknown }) => (Array.isArray((r as any)?.json) ? (r as any).json : []) as any[];
const money = (c: number) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface StatementIn { invoices: any[]; charges: Array<{ amount_cents: number; paid_at: string }>; returned: Array<{ amount_cents: number; paid_at: string; kind: string; invoice_id: string }> }
/** The lines, oldest first, with a running balance; `opening` is what was owed before `from`. Pure.
 *  An invoice row whose `not_sent` is true never went to the client and is left out (the read sets
 *  the flag from the row, so a row read without those columns is never mistaken for one). */
export function statementRows(x: StatementIn, p: { from: string; to: string }, tz = 0): { opening: number; lines: StatementLine[]; closing: number; owed_now: number; on_its_way: number } {
  const ev: Array<{ at: string; day: string; what: string; ref: string; owed: number; paid: number }> = [];
  let onItsWay = 0;
  const byId = new Map(x.invoices.map((i) => [String(i.id), i]));
  const paidToward = (id: unknown) => x.invoices.filter((q) => String(q.payment_for) === String(id) && q.status === 'paid').reduce((n, q) => n + Math.round(Number(q.amount_cents) || 0), 0);
  for (const i of x.invoices) {
    const unsent = i.not_sent === true;
    if (i.status === 'void' || i.status === 'canceled' || unsent) {   // unsent (sales items 219, 376): never sent, so only what was already paid toward it counts
      // Dec 13 2026 review, 04 #5: the app's advice for an invoice where only the late fee is left is to
      // void it, "what was paid toward it stays paid". The statement skipped the voided invoice but kept
      // its part payments, so $400 paid toward it read as a $400 credit off everything else they owed.
      // A voided invoice is billed for exactly what was paid toward it, so it ends at zero.
      const kept = i.payment_for ? 0 : paidToward(i.id);
      if (kept > 0) {
        const on = String(i.first_sent_at || i.created_at || '');
        ev.push({ at: on, day: localYmd(on, tz), what: `${i.purpose === 'deposit' ? 'Deposit request' : 'Invoice'}${i.title ? ': ' + String(i.title).slice(0, 60) : ''}, the part paid (${unsent ? 'the rest isn’t sent yet' : 'the rest was withdrawn'})`, ref: invoiceNo(i.number), owed: kept, paid: 0 });
      }
      continue;
    }
    const parent = i.payment_for ? byId.get(String(i.payment_for)) : null;
    const no = invoiceNo(parent ? parent.number : i.number);
    if (!i.payment_for) {
      const billed = Math.round(Number(i.amount_cents) || 0) + paidToward(i.id);
      const on = String(i.first_sent_at || i.created_at || '');   // billed the day it first went out
      ev.push({ at: on, day: localYmd(on, tz), what: `${i.purpose === 'deposit' ? 'Deposit request' : 'Invoice'}${i.title ? ': ' + String(i.title).slice(0, 60) : ''}`, ref: no, owed: billed, paid: 0 });
    }
    // sales item 393: a bank payment on its way isn't in yet, but the client has made it, so it isn't asked for again
    if (i.status === 'open' && i.processing_since) {
      const cents = Math.round(Number(i.amount_cents) || 0); onItsWay += cents;
      ev.push({ at: String(i.processing_since), day: localYmd(i.processing_since, tz), what: 'Payment, on its way from the bank', ref: no, owed: 0, paid: cents });
    }
    if (i.status === 'paid' && i.paid_at) ev.push({ at: String(i.paid_at), day: localYmd(i.paid_at, tz), what: `Payment${parent ? ' (part)' : ''}${i.paid_method ? ', by ' + String(i.paid_method).replace('_', ' ') : ', online'}`, ref: no, owed: 0, paid: Math.round(Number(i.amount_cents) || 0) });
  }
  for (const c of x.charges) ev.push({ at: c.paid_at, day: localYmd(c.paid_at, tz), what: 'Retainer charge', ref: '', owed: c.amount_cents, paid: c.amount_cents });
  // sales item 219: money back is less paid AND less billed, so the balance stands where it was
  for (const r of x.returned) ev.push({ at: r.paid_at, day: localYmd(r.paid_at, tz), what: r.kind === 'dispute' ? 'Dispute lost: the payment went back to them' : 'Refund: money given back to them', ref: invoiceNo(byId.get(r.invoice_id)?.number), owed: -r.amount_cents, paid: -r.amount_cents });
  ev.sort((a, b) => a.at.localeCompare(b.at));
  let bal = 0, opening = 0;
  const lines: StatementLine[] = [];
  const cell = (c: number) => (c > 0 ? money(c) : c < 0 ? '−' + money(-c) : '');
  for (const e of ev) {
    if (e.day < p.from) { bal += e.owed - e.paid; opening = bal; continue; }
    if (e.day > p.to) continue;
    bal += e.owed - e.paid;
    lines.push({ day: usDate(e.day), what: e.what, ref: e.ref, owed: cell(e.owed), paid: cell(e.paid), balance: money(bal) });
  }
  const owedNow = ev.reduce((n, e) => n + e.owed - e.paid, 0);
  return { opening, lines, closing: bal, owed_now: owedNow, on_its_way: onItsWay };
}

async function readStatement(site: SiteRow, dealId: string): Promise<{ invoices: any[]; charges: Array<{ amount_cents: number; paid_at: string }>; returned: ReturnType<typeof returnedPayments>; deals: string[] } | null> {
  const deal = rows(await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}&deleted_at=is.null&select=id,contact_id,converted_client_id&limit=1`))[0];
  if (!deal) return null;
  // every deal of the same customer counts (sales item 388: the one rule, lib/customer_invoices.ts), or, for someone who
  // isn't a customer yet, every deal of theirs that isn't somebody else's. A read that fails is said, never a shorter statement
  const customer = await customerOfDeal(site.id, deal);
  if (customer === null) return null;
  const own = customer ? await dealsOfCustomer(customer, { siteId: site.id })
    : deal.contact_id ? await svc(`presence_deals?site_id=eq.${site.id}&contact_id=eq.${deal.contact_id}&converted_client_id=is.null&deleted_at=is.null&select=id&limit=200`).then((r) => (r.ok ? rows(r) : null)) : [];
  if (!own) return null;
  const dealIds = [...new Set([String(deal.id), ...own.map((d: any) => String(d.id))])];
  const inQ = `deal_id=in.(${dealIds.join(',')})`;
  // sales item 219: whether each went out (stripe_url, first_sent_at, link_gen, processing_since: APPLY-0188)
  let ir = await svc(`presence_invoices?site_id=eq.${site.id}&${inQ}&deleted_at=is.null&select=id,number,title,amount_cents,purpose,status,paid_at,paid_method,payment_for,created_at,refunded_cents,stripe_url,first_sent_at,link_gen,processing_since&order=created_at.asc&limit=1000`);
  if (!ir.ok) return null;
  // the flag only where the row carries the columns that decide it; an older read never hides a row
  const invoices = rows(ir).map((i: any) => ('link_gen' in i ? { ...i, not_sent: invoiceNotSent(i) } : i));
  const ev = await svc(`presence_deal_events?site_id=eq.${site.id}&${inQ}&kind=eq.invoice_paid&detail->>retainer=eq.true&select=kind,detail,created_at&order=created_at.asc&limit=1000`).catch(() => ({ ok: false, json: null }));
  const ret = await svc(`presence_money_returns?site_id=eq.${site.id}&${inQ}&counted_cents=gt.0&select=${RETURNED_SELECT}&order=counted_at.asc&limit=500`).catch(() => ({ ok: false, json: null }));
  return { invoices, charges: ev.ok ? retainerPayments(rows(ev)) : [], returned: ret.ok ? returnedPayments(rows(ret)) : [], deals: dealIds };
}

async function buildStatement(req: Request, site: SiteRow, dealId: string, fromRaw: unknown, toRaw: unknown): Promise<{ pdf: Uint8Array<ArrayBuffer>; name: string; who: string; email: string; p: { from: string; to: string }; sum: ReturnType<typeof statementRows> } | { error: string; message: string; status: number }> {
  if (!UUID_RE.test(dealId)) return { error: 'bad_request', message: 'Which customer?', status: 400 };
  const today = callerToday(new URL(req.url).searchParams.get('today'), new Date().toISOString());
  const p = exportPeriod(fromRaw, toRaw, today);
  if ('error' in p) return { error: 'validation', message: p.error, status: 422 };
  const x = await readStatement(site, dealId);
  if (!x) return { error: 'read_failed', message: 'The customer’s invoices couldn’t load just now. Try again.', status: 502 };
  const [studio, billTo, brand] = await Promise.all([studioParty(site.id), billToForDeal(site.id, dealId), loadEmailBrand(site.id).catch(() => null)]);
  const tzo = Math.max(-840, Math.min(840, Math.trunc(Number(new URL(req.url).searchParams.get('tzo')) || 0)));
  const sum = statementRows({ invoices: x.invoices, charges: x.charges, returned: x.returned }, p, tzo);
  // sales item 446: with no name on the deal, their address, else their own name for the work; never the deal's title
  const who = String(billTo?.company || billTo?.name || billTo?.email || await clientWorkName(site.id, dealId) || 'Customer');
  const pdf = statementPdf({ from: p.from, to: p.to, opening: money(sum.opening), closing: money(sum.closing), lines: sum.lines, who, studio: { ...studio.party, name: brand?.name && brand.name !== EMAIL_BRAND_DEFAULT.name ? brand.name : studio.party.name || 'Studio OS' }, billTo, issued: dayLabel(today, studio.tz) }, brand);
  return { pdf, name: `Statement-${p.from}-to-${p.to}.pdf`, who, email: String(billTo?.email || ''), p, sum };
}

export async function handleStatement(req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  const u = new URL(req.url);
  const built = await buildStatement(req, site, String(u.searchParams.get('deal') || ''), u.searchParams.get('from'), u.searchParams.get('to'));
  if ('error' in built) return json({ error: built.error, message: built.message }, built.status, cors);
  if (u.searchParams.get('format') === 'json') return json({ data: { from: built.p.from, to: built.p.to, who: built.who, has_email: !!built.email, opening_cents: built.sum.opening, closing_cents: built.sum.closing, owed_now_cents: built.sum.owed_now, on_its_way_cents: built.sum.on_its_way, lines: built.sum.lines } }, 200, cors);
  return new Response(built.pdf, { status: 200, headers: { ...cors, 'Access-Control-Expose-Headers': 'Content-Disposition', 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${built.name}"`, 'Cache-Control': 'no-store' } });
}

export async function handleStatementEmail(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const built = await buildStatement(req, site, String(b.deal || ''), b.from, b.to);
  if ('error' in built) return json({ error: built.error, message: built.message }, built.status, cors);
  if (!built.email) return json({ error: 'no_email', message: 'There’s no email on this customer’s contact, so the statement can’t be sent. Download it instead.' }, 409, cors);
  const brand = await loadEmailBrand(site.id);
  const studio = brand.name && brand.name !== EMAIL_BRAND_DEFAULT.name ? brand.name : 'your studio';
  const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
  const sent = await sendEmail(built.email, `Your statement from ${studio}: ${usDate(built.p.from)} to ${usDate(built.p.to)}`,
    emailBand('Statement', `${usDate(built.p.from)} to ${usDate(built.p.to)}`) + `<p>Here is your statement from ${esc(studio)}: every invoice and payment in those days, with the balance as it went.</p>` +
    emailFacts([['Owed now', money(Math.max(0, built.sum.owed_now))], ...(built.sum.on_its_way > 0 ? [['On its way', money(built.sum.on_its_way)] as [string, string]] : [])], { big: true }) + `<p>It is attached as a PDF. Have a question about it? Just reply to this email.</p>`,
    brand, { critical: true, asBusiness: true, siteId: site.id, keep: 'money', attachments: [{ filename: built.name, content: built.pdf }] }).catch(() => false);
  if (!sent) return json({ error: 'send_failed', message: 'The statement didn’t send. Try again, or download it.' }, 502, cors);
  // sales item 422: the deal's history keeps it, with its days
  await (await import('./sales.ts')).dealEvent(site.id, String(b.deal), 'note', principal, { detail: { change: 'statement', from: built.p.from, to: built.p.to } });
  return json({ data: { sent: true, to_first: built.who } }, 200, cors);
}
