// The studio's own sales tax rate, from Settings (builder item 839, 0670). `ok: false` = it couldn't
// be read, so a caller about to bill stops rather than send an invoice with its tax missing.
import { svc } from './db.ts';
import { taxRate } from './invoice_tax.ts';

export async function studioTaxRate(siteId: string): Promise<{ ok: true; rate: number | null } | { ok: false }> {
  const r = await svc(`presence_settings?site_id=eq.${encodeURIComponent(siteId)}&select=invoice_tax_rate&limit=1`).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return { ok: false };
  return { ok: true, rate: taxRate(r.json[0]?.invoice_tax_rate) };
}
