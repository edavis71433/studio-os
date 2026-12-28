// ── What a document shows beyond its own row (sales items 81 and 82) ─────────
// The reads behind lib/documents.ts's DocContext: who it is from (the studio's
// Business details and location), who it is billed to (the deal's person, their
// address, or their own site's address once they're a customer), the studio's
// time zone for the dates, and the part payments recorded toward an invoice.
// Every read is best-effort and site-scoped: a document still renders, with less
// on it, when one fails or a column isn't there yet (before APPLY-0167).
import { svc } from './db.ts';
import { UUID_RE } from './uuid.ts';
import type { DocContext, DocParty, DocPayment } from './documents.ts';

const rows = (r: { json?: unknown }) => (Array.isArray((r as any)?.json) ? (r as any).json : []) as any[];
const first = async (path: string) => { try { const r = await svc(path); return r.ok ? rows(r)[0] || null : null; } catch { return null; } };

/** A state written as two letters reads as its post office code: "Ca" is CA (sales item 296:
 *  the printable said "Burbank, Ca"). Anything longer stays as written. Pure. */
export const stateWords = (s: unknown): string => { const t = String(s ?? '').trim(); return /^[a-z]{2}$/i.test(t) ? t.toUpperCase() : t; };
/** "120 Main St\nBurbank, CA 91502" from a presence_locations row. Pure. */
export function addressOf(loc: any): string {
  if (!loc) return '';
  const city = [String(loc.city || '').trim(), [stateWords(loc.region), String(loc.postal_code || '').trim()].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [loc.address_line1, loc.address_line2, city].map((l) => String(l || '').trim()).filter(Boolean).join('\n');
}

/** A contact's address as lines. Sales item 89 keeps it as { street, city, state,
 *  zip, country }; plain text is read as it is. '' for none. Pure. */
export function addressText(a: unknown): string {
  if (!a) return '';
  if (typeof a === 'string') return a.trim();
  if (typeof a !== 'object') return '';
  const o = a as Record<string, unknown>;
  const t = (k: string) => String(o[k] ?? '').trim();
  const city = [t('city'), [stateWords(t('state')), t('zip')].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [t('street'), city, t('country')].filter(Boolean).join('\n');
}

/** The studio as it signs its documents: Business details (name, email, phone)
 *  and its location's address, plus the time zone its dates are told in. */
export async function studioParty(siteId: string): Promise<{ party: DocParty; tz: string | null; payOther: string }> {
  const [id, loc, set] = await Promise.all([
    first(`presence_identity?site_id=eq.${siteId}&select=business_name,email,phone&limit=1`),
    first(`presence_locations?site_id=eq.${siteId}&select=address_line1,address_line2,city,region,postal_code,timezone,phone&order=created_at.asc,id.asc&limit=1`),   // the main one, as studio_clock.ts studioZone reads it: a document and its page never tell two zones
    first(`presence_settings?site_id=eq.${siteId}&select=invoice_pay_other,invoice_tax_id&limit=1`),   // sales item 168 (APPLY-0250; null before it)
  ]);
  return {
    party: { name: String(id?.business_name || ''), email: String(id?.email || ''), phone: String(id?.phone || loc?.phone || ''), address: addressOf(loc), taxId: String(set?.invoice_tax_id || '').trim() },
    tz: loc?.timezone ? String(loc.timezone) : null,
    payOther: String(set?.invoice_pay_other || '').trim(),
  };
}

/** Who a deal's documents are billed to: its person (name, business, email,
 *  phone, address), and — when they have no address on file and are already a
 *  customer — the address on their own site's Business details. */
export async function billToForDeal(siteId: string, dealId: unknown): Promise<DocParty | null> {
  if (!UUID_RE.test(String(dealId || ''))) return null;
  const deal = await first(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&select=contact_id,title,converted_site_id&limit=1`);
  if (!deal) return null;
  let c: any = null;
  if (UUID_RE.test(String(deal.contact_id || ''))) {
    // the address is sales item 89's column; before it exists the same read without it
    c = await first(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${siteId}&select=name,email,phone,company,address&limit=1`)
      || await first(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${siteId}&select=name,email,phone,company&limit=1`);
  }
  let address = addressText(c?.address);
  if (!address && UUID_RE.test(String(deal.converted_site_id || ''))) {
    address = addressOf(await first(`presence_locations?site_id=eq.${deal.converted_site_id}&select=address_line1,address_line2,city,region,postal_code&limit=1`));
  }
  if (!c && !address) return null;
  return { name: String(c?.name || ''), company: String(c?.company || ''), email: String(c?.email || ''), phone: String(c?.phone || ''), address };
}

/** The part payments recorded toward an invoice (item 77), oldest first. */
export async function partPayments(siteId: string, invoiceId: string): Promise<DocPayment[]> {
  if (!UUID_RE.test(invoiceId)) return [];
  try {
    const r = await svc(`presence_invoices?payment_for=eq.${invoiceId}&site_id=eq.${siteId}&status=eq.paid&deleted_at=is.null&select=amount_cents,paid_at,paid_method,paid_note&order=paid_at.asc&limit=50`);
    return r.ok ? rows(r).map((p) => ({ amount_cents: Number(p.amount_cents) || 0, paid_at: p.paid_at || null, paid_method: String(p.paid_method || ''), paid_note: String(p.paid_note || '') })) : [];
  } catch { return []; }
}

/** Sales item 145: the refunds and lost disputes counted against an invoice (presence_money_returns,
 *  APPLY-0233), each with its day, oldest first. [] before the table exists or when nothing came back. */
export async function invoiceReturns(siteId: string, invoiceId: string): Promise<Array<{ cents: number; at: string | null; kind: string; method?: string }>> {
  if (!UUID_RE.test(invoiceId)) return [];
  try {
    const r = await svc(`presence_money_returns?invoice_id=eq.${invoiceId}&site_id=eq.${siteId}&applies_to=eq.invoice&counted_cents=gt.0&select=counted_cents,counted_at,kind,method&order=counted_at.asc&limit=50`);
    return r.ok ? rows(r).map((x) => ({ cents: Number(x.counted_cents) || 0, at: x.counted_at || null, kind: String(x.kind || 'refund'), method: String(x.method || '') })) : [];
  } catch { return []; }
}

/** Everything one document needs around its row, read side by side. */
export async function docContextFor(siteId: string, kind: 'proposal' | 'contract' | 'invoice' | 'estimate' | 'charge', row: any, extra: Partial<DocContext> = {}): Promise<DocContext> {
  const dealId = row?.deal_id;
  const [studio, billTo, payments, work, returned, pageUrl] = await Promise.all([
    studioParty(siteId),
    billToForDeal(siteId, dealId),
    kind === 'invoice' && row?.id ? partPayments(siteId, String(row.id)) : Promise.resolve([] as DocPayment[]),
    // sales item 273: "For" names the work as the client knows it (the proposal's headline), never the deal's title
    import('./client_words.ts').then((m) => m.clientWorkName(siteId, dealId)).catch(() => ''),   // loads with a document: the 15-minute job reads this file for its emails' looks
    // sales item 145: only when money came back (the row says so), so a plain receipt costs no extra read
    kind === 'invoice' && row?.id && (Number(row?.refunded_cents) > 0 || row?.dispute_status) ? invoiceReturns(siteId, String(row.id)) : Promise.resolve([] as Array<{ cents: number; at: string | null; kind: string; method?: string }>),
    // sales item 412: its page online, for the PDF that can't write a name in another alphabet
    'pageUrl' in extra || !row?.id ? null : import('../routes/sales.ts').then((m) => m.docLinkFor(kind, String(row.id), siteId)).catch(() => null),
  ]);
  return { studio: studio.party, tz: studio.tz, billTo, payments, forWhat: work || null, returned, payOther: studio.payOther || null, pageUrl, ...extra };
}
