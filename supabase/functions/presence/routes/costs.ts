// ── Costs paid for a customer (sales item 176, Nov 22 2026 review) ─────────────
// A domain renewal, stock photos, a plugin: money the studio paid out for a customer had no
// place. presence_customer_costs (migration 0250) holds each one: what, how much, the day, a
// receipt from Files, whether it goes on the next invoice, and the invoice it went on.
//   GET    /sales/deals/:id/costs       the deal's costs, newest first
//   POST   /sales/deals/:id/costs       { label, amount_cents, spent_on, bill?, receipt_media_id?, note? }
//   PATCH  /sales/costs/:id             the same fields; bill: false takes it off the next invoice
//   DELETE /sales/costs/:id             a soft delete (never one already billed)
// "+ Invoice" on the deal adds every unbilled cost as a line (routes/sales.ts, unbilledCosts +
// costLines) and marks them billed; the bookkeeper file lists them (costs.csv). Studio-gated
// and site-scoped like every authed /sales/* route; before APPLY-0250 every call answers 503.
// Sales item 220 (Nov 29 2026 review): a cost is let go again when its invoice is voided, or
// when Change on the invoice drops its line (freeCostsOf, droppedCosts), so it waits for the
// next invoice and can be changed or removed. And what is left of the proposal to bill never
// counts a cost as a piece of the job (costsByInvoice, lib/invoice_billing.ts leftToBill).
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { tableMissing } from '../lib/table_missing.ts';   // builder item 868
import { callerToday } from '../lib/sales_lifecycle.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { centsSent, amountSays } from '../lib/amount.ts';   // builder item 996

const rows = (r: { json?: unknown }) => (Array.isArray((r as any)?.json) ? (r as any).json : []) as any[];
const COLS = 'id,site_id,deal_id,customer_client_id,label,amount_cents,spent_on,receipt_media_id,bill,invoice_id,note,created_at,updated_at';
const unavailable = (cors: Record<string, string>) => json({ error: 'unavailable', message: 'Costs need a quick database update first. Nothing changed.' }, 503, cors);
const tidy = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export interface CostRow { id: string; label: string; amount_cents: number; spent_on: string }
const costRows = (list: any[]): CostRow[] => list.map((c) => ({ id: String(c.id), label: String(c.label || 'Cost'), amount_cents: Math.round(Number(c.amount_cents) || 0), spent_on: String(c.spent_on || '').slice(0, 10) })).filter((c) => c.amount_cents > 0);
// ── Which invoice a cost is on, when its mark got lost (sales item 458) ──
// The mark (invoice_id) is written after the invoice, and taken off after a void. Its answer can get lost both ways: the cost
// was billed a second time on the next invoice, or stayed on a voided one and nobody was ever asked for it. The invoices
// themselves tell: a voided one holds no cost, and one that has a cost's own line, with no cost on it for that line, holds it.
/** Where each of a deal's costs really is, for the ones whose mark says otherwise. Pure. */
export function costsAstray(costs: Array<{ id: string; label: string; amount_cents: number; bill?: boolean; invoice_id?: string | null }>, invoices: Array<{ id: string; status: string; deleted_at?: string | null; lines?: unknown }>): Map<string, string | null> {
  const out = new Map<string, string | null>(), live = invoices.filter((v) => v.status !== 'void' && !v.deleted_at), off = new Set(invoices.filter((v) => !live.includes(v)).map((v) => v.id));
  for (const c of costs) if (c.invoice_id && off.has(c.invoice_id)) out.set(c.id, null);
  const loose = costs.filter((c) => c.bill !== false && (!c.invoice_id || out.has(c.id)));
  for (const v of live) {
    let left = (Array.isArray(v.lines) ? v.lines as any[] : []).filter((l) => /^cost:/i.test(String(l?.label || '').trim()));
    for (const c of costs.filter((x) => x.invoice_id === v.id)) { const kept = left.findIndex((l) => sameLine(l, c)), at = kept >= 0 ? kept : left.findIndex((l) => Math.round(Number(l.amount_cents) || 0) === c.amount_cents); if (at >= 0) left = left.filter((_, i) => i !== at); }
    for (const l of left) { const i = loose.findIndex((c) => sameLine(l, c)); if (i >= 0) { out.set(loose[i].id, v.id); loose.splice(i, 1); } }
  }
  return out;
}
const sameLine = (l: any, c: { label: string; amount_cents: number }): boolean => Math.round(Number(l?.amount_cents) || 0) === c.amount_cents && String(l?.label || '').trim().toLowerCase() === costLines([{ id: '', spent_on: '', ...c }])[0].label.trim().toLowerCase();
/** A deal's costs with the invoice each is really on, and which marks have to be put right. [] before the table exists; null
 *  when they, or the invoices, couldn't be read. */
async function costsNow(siteId: string, dealId: string): Promise<{ costs: any[]; astray: Map<string, string | null>; marked: Map<string, string | null>; noTable?: boolean } | null> {
  const r = await svc(`presence_customer_costs?site_id=eq.${siteId}&deal_id=eq.${dealId}&deleted_at=is.null&select=${COLS}&order=spent_on.asc,created_at.asc&limit=700`).catch(() => null);
  if (!r) return null;
  if (!r.ok) return tableMissing(r) ? { costs: [], astray: new Map(), marked: new Map(), noTable: true } : null;
  const costs = rows(r), marked = new Map(costs.map((c) => [String(c.id), c.invoice_id || null]));
  if (!costs.length) return { costs, astray: new Map(), marked };
  const v = await svc(`presence_invoices?site_id=eq.${siteId}&deal_id=eq.${dealId}&payment_for=is.null&select=id,status,deleted_at,lines&order=created_at.asc&limit=500`).catch(() => null);
  if (!v?.ok) return null;
  const astray = costsAstray(costs.map((c) => ({ ...c, label: String(c.label || 'Cost'), amount_cents: Math.round(Number(c.amount_cents) || 0) })), rows(v));
  return { costs: costs.map((c) => (astray.has(String(c.id)) ? { ...c, invoice_id: astray.get(String(c.id)) } : c)), astray, marked };
}
/** The deal's costs waiting for the next invoice (bill on, on no invoice). [] before the table exists; null when they
 *  couldn't be read, or a lost mark couldn't be put right, so the caller says so and never leaves one off without a word. */
export async function unbilledCosts(siteId: string, dealId: string): Promise<CostRow[] | null> {
  if (!UUID_RE.test(dealId)) return [];
  const now = await costsNow(siteId, dealId);
  if (!now) return null;
  for (const [id, to] of now.astray) if (!(await setCosts(siteId, [id], now.marked.get(id) || null, to))) return null;
  return costRows(now.costs.filter((c) => c.bill === true && !c.invoice_id));
}
/** Costs that are on one invoice (or on none) put on another (or on none). Tried twice, and an answer that got lost is looked up:
 *  the write leaves its own moment. The rows it changed; null when nobody can say. */
async function setCosts(siteId: string, ids: string[] | null, was: string | null, to: string | null): Promise<any[] | null> {
  const which = `presence_customer_costs?site_id=eq.${siteId}&deleted_at=is.null${ids ? `&id=in.(${ids.join(',')})` : ''}`, at = new Date().toISOString();
  for (let go = 0; go < 2; go++) {
    const r = await svc(`${which}&invoice_id=${was ? `eq.${was}` : 'is.null'}&select=id,label,amount_cents`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ invoice_id: to, updated_at: at }) }).catch(() => null);
    if (r?.ok) return rows(r);
    if (r && tableMissing(r)) return [];
    const did = await svc(`${which}&invoice_id=${to ? `eq.${to}` : 'is.null'}&updated_at=eq.${encodeURIComponent(at)}&select=id,label,amount_cents`).catch(() => null);
    if (did?.ok && rows(did).length) return rows(did);
  }
  return null;
}
/** The costs riding on one invoice (sales item 398: replaced, they go on the new one). Null when they couldn't be read. */
export async function costsOn(siteId: string, invoiceId: string): Promise<CostRow[] | null> {
  const r = await svc(`presence_customer_costs?site_id=eq.${siteId}&invoice_id=eq.${invoiceId}&deleted_at=is.null&select=id,label,amount_cents,spent_on&order=spent_on.asc,created_at.asc&limit=200`).catch(() => null);
  return !r ? null : r.ok ? costRows(rows(r)) : tableMissing(r) ? [] : null;
}
/** A deal's costs for its own page: what waits for the next invoice, and what each invoice carries. Null when they couldn't
 *  be read (the page says so). */
export async function dealCosts(siteId: string, dealId: string): Promise<{ waiting_cents: number; on: Map<string, number> } | null> {
  const now = await costsNow(siteId, dealId);
  if (!now) return null;
  const on = new Map<string, number>();
  for (const c of now.costs) if (c.invoice_id) on.set(String(c.invoice_id), (on.get(String(c.invoice_id)) || 0) + Math.max(0, Math.round(Number(c.amount_cents) || 0)));
  return { waiting_cents: costRows(now.costs.filter((c) => c.bill === true && !c.invoice_id)).reduce((n, c) => n + c.amount_cents, 0), on };
}
/** Each cost as an invoice line, named as a cost. Pure. */
export function costLines(costs: CostRow[]): Array<{ label: string; qty: number; amount_cents: number }> {
  return costs.map((c) => ({ label: `Cost: ${c.label}`.slice(0, 200), qty: 1, amount_cents: c.amount_cents }));
}
/** The costs an invoice now carries. When it can't be written down, the invoice's own lines still tell (costsAstray). */
export async function markCostsBilled(siteId: string, ids: string[], invoiceId: string): Promise<void> {
  if (ids.length) await setCosts(siteId, ids, null, invoiceId);
}
/** Sales item 220: what the costs on each of a deal's invoices add up to, invoice id → cents, so
 *  "what is left to bill" leaves them out. An empty map before the table exists (APPLY-0250);
 *  null when the read failed, so the caller never bills on a guess. */
export async function costsByInvoice(siteId: string, dealId: string): Promise<Map<string, number> | null> {
  const out = new Map<string, number>();
  if (!UUID_RE.test(dealId)) return out;
  const r = await svc(`presence_customer_costs?site_id=eq.${siteId}&deal_id=eq.${dealId}&invoice_id=not.is.null&deleted_at=is.null&select=invoice_id,amount_cents&limit=500`).catch(() => null);
  if (!r) return null;
  if (!r.ok) return tableMissing(r) ? out : null;
  for (const c of rows(r)) out.set(String(c.invoice_id), (out.get(String(c.invoice_id)) || 0) + Math.max(0, Math.round(Number(c.amount_cents) || 0)));
  return out;
}
/** Sales item 220: an invoice that was voided gives its costs back: they wait for the next
 *  invoice again, and can be changed or removed. It used to keep them "on invoice 0012" for good.
 *  Answers the costs it let go ([] before the table exists, or when nothing rode on it), or null when nobody can say. */
export async function freeCostsOf(siteId: string, invoiceId: string, onlyIds?: string[]): Promise<Array<{ id: string; label: string; amount_cents: number }> | null> {
  const ids = onlyIds ? onlyIds.filter((x) => UUID_RE.test(String(x))) : null;
  if (!UUID_RE.test(invoiceId) || (ids && !ids.length)) return [];
  const freed = await setCosts(siteId, ids, invoiceId, null);
  return freed && freed.map((c) => ({ id: String(c.id), label: String(c.label || 'Cost'), amount_cents: Math.round(Number(c.amount_cents) || 0) }));
}
/** Sales item 220: which of an invoice's costs a change of its lines dropped. A cost stays on the
 *  invoice while a line still carries it: its own "Cost: …" line, or, when the words were changed,
 *  a line that still starts "Cost:" with its amount (each line holds one cost). An invoice taken
 *  down to one amount is passed as its one line (its title). No lines tells nothing: every cost
 *  stays. Pure. */
export function droppedCosts(costs: Array<{ id: string; label: string; amount_cents: number }>, lines: unknown): string[] {
  if (!Array.isArray(lines) || !lines.length) return [];
  const left = (lines as any[]).map((l) => ({ label: String(l?.label || '').trim().toLowerCase(), cents: Math.round(Number(l?.amount_cents) || 0), used: false }));
  const keep = new Set<string>();
  for (const c of costs) {   // the cost's own words first, so a second cost of the same amount can't take its line
    const want = costLines([{ id: c.id, label: c.label, amount_cents: c.amount_cents, spent_on: '' }])[0].label.trim().toLowerCase();
    const hit = left.find((l) => !l.used && l.label === want);
    if (hit) { hit.used = true; keep.add(c.id); }
  }
  for (const c of costs) {
    if (keep.has(c.id)) continue;
    const hit = left.find((l) => !l.used && /^cost:/.test(l.label) && l.cents === c.amount_cents);
    if (hit) { hit.used = true; keep.add(c.id); }
  }
  return costs.filter((c) => !keep.has(c.id)).map((c) => c.id);
}
/** The costs an invoice carries now, for a change of its lines. [] when none or before the table; null when they couldn't be read. */
export async function costsOnInvoice(siteId: string, invoiceId: string): Promise<Array<{ id: string; label: string; amount_cents: number }> | null> {
  if (!UUID_RE.test(invoiceId)) return [];
  const r = await svc(`presence_customer_costs?site_id=eq.${siteId}&invoice_id=eq.${invoiceId}&deleted_at=is.null&select=id,label,amount_cents&order=spent_on.asc,created_at.asc&limit=50`).catch(() => null);
  return r?.ok ? rows(r).map((c) => ({ id: String(c.id), label: String(c.label || 'Cost'), amount_cents: Math.round(Number(c.amount_cents) || 0) })) : r && tableMissing(r) ? [] : null;
}

/** The fields a cost takes, checked. Pure. */
export function validateCost(b: any, todayYmd: string, partial = false): { ok: true; value: Record<string, unknown> } | { ok: false; message: string } {
  const out: Record<string, unknown> = {};
  if (b?.label !== undefined || !partial) { const label = tidy(b?.label, 200); if (!label) return { ok: false, message: 'Say what the cost was for.' }; out.label = label; }
  if (b?.amount_cents !== undefined || !partial) { const c = centsSent(b?.amount_cents); if (c === undefined) return { ok: false, message: amountSays() }; if (!c) return { ok: false, message: 'Enter what it cost.' }; out.amount_cents = c; }
  if (b?.spent_on !== undefined || !partial) { const on = String(b?.spent_on || todayYmd).trim(); if (!YMD.test(on) || !Number.isFinite(Date.parse(on + 'T12:00:00Z'))) return { ok: false, message: 'Enter the day you paid it.' }; if (on > todayYmd) return { ok: false, message: 'The day can’t be in the future.' }; out.spent_on = on; }
  if (b?.bill !== undefined) out.bill = b.bill !== false;
  if (b?.receipt_media_id !== undefined) { const m = b.receipt_media_id === null || b.receipt_media_id === '' ? null : String(b.receipt_media_id); if (m && !UUID_RE.test(m)) return { ok: false, message: 'That receipt isn’t one of your files.' }; out.receipt_media_id = m; }
  if (b?.note !== undefined) out.note = tidy(b.note, 300);
  return { ok: true, value: out };
}

export async function handleDealCosts(req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  if (req.method === 'GET') {
    const now = await costsNow(site.id, dealId);
    if (!now || now.noTable) return now ? unavailable(cors) : json({ error: 'read_failed', message: 'We couldn’t read the costs just now. Try again.' }, 502, cors);
    const items = now.costs.slice(-200).reverse();   // newest first
    return json({ data: { items, unbilled_cents: items.filter((c) => c.bill && !c.invoice_id).reduce((n: number, c: any) => n + (Number(c.amount_cents) || 0), 0) } }, 200, cors);
  }
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const deal = rows(await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}&deleted_at=is.null&select=id,converted_client_id&limit=1`))[0];
  if (!deal) return json({ error: 'not_found', message: 'That deal is no longer here.' }, 404, cors);
  const today = callerToday(new URL(req.url).searchParams.get('today'), new Date().toISOString());
  const v = validateCost(b, today);
  if (!v.ok) return json({ error: 'validation', message: v.message }, 422, cors);
  if (v.value.receipt_media_id) {
    const m = rows(await svc(`presence_media?id=eq.${v.value.receipt_media_id}&site_id=eq.${site.id}&deleted_at=is.null&select=id&limit=1`).catch(() => ({ json: [] })))[0];
    if (!m) return json({ error: 'validation', message: 'That receipt isn’t one of your files.' }, 422, cors);
  }
  const ins = await svc('presence_customer_costs', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ site_id: site.id, deal_id: dealId, customer_client_id: deal.converted_client_id || null, bill: true, note: '', ...v.value, created_by: principal.email || principal.userId || '' }) });
  const row = rows(ins)[0];
  if (!ins.ok || !row) return tableMissing(ins) ? unavailable(cors) : json({ error: 'write_failed', message: 'That cost didn’t save. Nothing changed. Try again.' }, 502, cors);
  return json({ data: row }, 201, cors);
}

export async function handleCost(req: Request, site: SiteRow, _principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const got = await svc(`presence_customer_costs?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=${COLS}&limit=1`).catch(() => ({ ok: false, json: null }));
  if (!got.ok) return unavailable(cors);
  const row = rows(got)[0];
  if (!row) return json({ error: 'not_found', message: 'That cost is no longer here.' }, 404, cors);
  if (UUID_RE.test(String(row.deal_id || ''))) {   // sales item 458: whether it is billed, by the invoices themselves
    const now = await costsNow(site.id, row.deal_id), to = now?.astray.get(id);
    if (!now || (to !== undefined && !(await setCosts(site.id, [id], row.invoice_id || null, to)))) return json({ error: 'read_failed', message: 'We couldn’t check whether this cost is billed, so nothing changed. Try again.' }, 502, cors);
    if (to !== undefined) row.invoice_id = to;
  }
  if (req.method === 'DELETE') {
    if (row.invoice_id) return json({ error: 'billed', message: 'This cost is already on an invoice, so it stays. Change the invoice instead.' }, 409, cors);
    const del = await svc(`presence_customer_costs?id=eq.${id}&site_id=eq.${site.id}&invoice_id=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ deleted_at: new Date().toISOString() }) });
    if (!del.ok || !rows(del)[0]) return json({ error: 'conflict', message: 'That changed just now. Reload and take another look.' }, 409, cors);
    return json({ data: { ok: true, deleted: true } }, 200, cors);
  }
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const today = callerToday(new URL(req.url).searchParams.get('today'), new Date().toISOString());
  const v = validateCost(b, today, true);
  if (!v.ok) return json({ error: 'validation', message: v.message }, 422, cors);
  if (row.invoice_id && ('amount_cents' in v.value || 'bill' in v.value)) return json({ error: 'billed', message: 'This cost is already on an invoice, so its amount stays. Change the invoice instead.' }, 409, cors);
  if (!Object.keys(v.value).length) return json({ data: row }, 200, cors);
  const up = await svc(`presence_customer_costs?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=${COLS}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...v.value, updated_at: new Date().toISOString() }) });
  if (!up.ok || !rows(up)[0]) return json({ error: 'write_failed', message: 'That didn’t save. Nothing changed. Try again.' }, 502, cors);
  return json({ data: rows(up)[0] }, 200, cors);
}
