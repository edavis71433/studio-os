// ── The proposal as a page: the studio's side (sales item 178, Nov 29 2026) ──────────────
//   GET  /sales/proposals/:id/page           everything the editor (proposal.html) needs: the
//        proposal, its page (an older draft opens as a page of its own lines), a signed link
//        for the cover photo, the deal, the person, the studio's name and its services.
//   PUT  /sales/proposals/:id/page           { page, terms?, schedule?, discount?, tax_pct? }:
//        a draft's page, checked (lib/proposal_page.ts). Its title comes from the cover, and
//        its line_items become the lines of the choice the client starts on, with the stored
//        discount, tax, parts and revise trail kept. The guard rides the write (status=draft).
//   POST /sales/deals/:id/proposals/page     { design }: a new draft from one of the saved
//        designs, its packages and add-ons from the studio's services.
// The client reads the page on the deal's one link and the accept writes the chosen lines
// (routes/sales.ts). Before 0316 is in the database, a write here answers "needs a quick
// database update" and changes nothing; reads open an older draft as a page all the same.
import { json } from '../../_shared/http.ts';
import type { SiteRow } from '../lib/site.ts';
import { svc } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { splitLineItems, packLineItems, subtotalOf, normalizeProposalMeta, type ProposalMeta } from '../lib/sales_lifecycle.ts';
import { pricingSays } from '../lib/amount.ts';
import { offeredSchedule, payAll } from '../lib/proposal_schedule.ts';
import { normalizePage, readPage, seedPage, pickServices, pageFromLines, defaultChoice, lineItemsFor, DESIGN_INFO, SECTION_NAMES, type ProposalPage, type SeedInput } from '../lib/proposal_page.ts';
import { signThumb, signOriginal, STILL_OPENS } from '../lib/media.ts';
import { missingColumnSignal } from '../lib/inbound_email.ts';
import { studioZone } from '../lib/studio_clock.ts';
import { loadEmailBrand } from '../lib/email_brand.ts';

const rows = (r: { ok?: boolean; json?: unknown } | null) => (r && r.ok && Array.isArray(r.json) ? r.json : []) as any[];
const SERVICES_CATALOG_NAME = '__services_catalog__';   // the reserved row routes/sales.ts keeps the services in
const NEEDS_UPDATE = { error: 'needs_update', message: 'Proposal pages need a quick database update first. Your words are still on this screen.' };

/** A short-lived signed link for a cover photo from the studio's own photos, wide enough
 *  for a cover. Null when it isn't one of this studio's images. A proposal that went out
 *  keeps the photo it went out with, replaced in Files since or not (builder item 1010). */
export async function photoUrlFor(siteId: string, photoId: string, width = 1800): Promise<string | null> {
  if (!UUID_RE.test(String(photoId || ''))) return null;
  const r = await svc(`presence_media?id=eq.${photoId}&site_id=eq.${siteId}&${STILL_OPENS}&select=storage_path,mime&limit=1`).catch(() => null);
  const m = rows(r)[0];
  if (!m || !/^image\//i.test(String(m.mime || ''))) return null;
  return (await signThumb(String(m.storage_path), String(m.mime), width).catch(() => null)) || (await signOriginal(String(m.storage_path)).catch(() => null));
}
/** A stored page as the client's page shows it: checked, with its cover photo's link. */
export async function pageForView(siteId: string, raw: unknown): Promise<(ProposalPage & { cover: ProposalPage['cover'] & { photo_url?: string } }) | null> {
  const page = readPage(raw);
  if (!page) return null;
  const url = page.design === 'photo' && page.cover.photo_id ? await photoUrlFor(siteId, page.cover.photo_id) : null;
  return url ? { ...page, cover: { ...page.cover, photo_url: url } } : page;
}

async function servicesOf(siteId: string): Promise<Array<{ name: string; price_cents: number }>> {
  const row = rows(await svc(`presence_sales_templates?site_id=eq.${siteId}&kind=eq.proposal&name=eq.${encodeURIComponent(SERVICES_CATALOG_NAME)}&deleted_at=is.null&select=line_items&limit=1`).catch(() => null))[0];
  return (Array.isArray(row?.line_items) ? row.line_items : []).map((i: any) => ({ name: String(i?.label || ''), price_cents: Math.max(0, Math.trunc(Number(i?.unit_cents)) || 0) })).filter((s: any) => s.name);
}
/** Who the proposal is for and from, for a fresh page's cover. */
async function seedFacts(siteId: string, deal: any): Promise<SeedInput & { contact: { name: string; email: string; company: string } | null }> {
  const [c, idn, zone] = await Promise.all([
    deal?.contact_id ? svc(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${siteId}&select=name,email,company&limit=1`).catch(() => null) : Promise.resolve(null),
    svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`).catch(() => null),
    studioZone(siteId).catch(() => 'America/Los_Angeles'),
  ]);
  const contact = rows(c)[0] || null;
  const studio = String(rows(idn)[0]?.business_name || '');
  let dateWords = '';
  try { dateWords = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: zone }); } catch { dateWords = ''; }
  return {
    contact: contact ? { name: String(contact.name || ''), email: String(contact.email || ''), company: String(contact.company || '') } : null,
    dealValueCents: Number(deal?.expected_value_cents) || 0,
    client: contact ? { name: String(contact.name || ''), business: String(contact.company || '') } : null,
    studio: { name: studio, person: '' }, dateWords,
  };
}
async function loadDealRow(siteId: string, id: string) {
  return rows(await svc(`presence_deals?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=id,title,stage,contact_id,expected_value_cents,converted_client_id&limit=1`))[0] || null;
}

// ── GET /sales/proposals/:id/page ──
export async function handleProposalPageGet(site: SiteRow, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const base = 'id,deal_id,title,line_items,terms,status,version,sent_at,first_viewed_at,expires_at';   // expires_at: the editor says Expired (0107, with first_viewed_at)
  let r = await svc(`presence_proposals?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=${base},page&limit=1`);
  let ready = true;
  if (!r.ok && missingColumnSignal(r.json, r.text, 'page')) { ready = false; r = await svc(`presence_proposals?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=${base}&limit=1`); }
  if (!r.ok) return json({ error: 'read_failed', message: 'Couldn’t open this proposal just now. Try again.' }, 502, cors);
  const p = rows(r)[0];
  if (!p) return json({ error: 'not_found', message: 'That proposal isn’t here.' }, 404, cors);
  const deal = await loadDealRow(site.id, p.deal_id);
  const facts = await seedFacts(site.id, deal);
  const [services, brand] = await Promise.all([servicesOf(site.id), loadEmailBrand(site.id).then((b) => ({ name: b.name, accent: b.accent }), () => null)]);
  const stored = readPage(p.page);
  const page = stored || pageFromLines(p.line_items, String(p.title || ''), facts);
  const photo_url = page.cover.photo_id ? await photoUrlFor(site.id, page.cover.photo_id) : null;
  const { meta } = splitLineItems(p.line_items);
  return json({ data: {
    proposal: { id: p.id, deal_id: p.deal_id, title: p.title, status: p.status, version: p.version, sent_at: p.sent_at, first_viewed_at: p.first_viewed_at || null, expires_at: p.expires_at || null, terms: p.terms || '', line_items: p.line_items },
    page, from_lines: !stored, photo_url, ready,
    pricing: { discount: meta.discount ?? null, tax_pct: meta.tax_pct ?? null, schedule: meta.schedule ?? null }, pay_all: payAll.on,
    deal: deal ? { id: deal.id, title: deal.title, stage: deal.stage, converted_client_id: deal.converted_client_id || null } : null,   // sales item 295: whose photos the cover may use
    deal_gone: !deal && (await (await import('./sales.ts')).dealGoneState(site.id, p.deal_id)) === 'gone',   // sales item 540: only when it is known
    contact: facts.contact, studio: { name: facts.studio?.name || brand?.name || '' }, brand,
    services, designs: DESIGN_INFO, sections: SECTION_NAMES,
  } }, 200, cors);
}

// ── PUT /sales/proposals/:id/page ──
export async function handleProposalPagePut(req: Request, site: SiteRow, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json', message: 'That didn’t come through. Try again.' }, 400, cors); }
  const n = normalizePage(b?.page);
  if (!n.ok) return json({ error: 'validation', message: n.error }, 422, cors);
  const cur = rows(await svc(`presence_proposals?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,status,line_items&limit=1`))[0];
  if (!cur) return json({ error: 'not_found', message: 'That proposal isn’t here.' }, 404, cors);
  if (cur.status !== 'draft') return json({ error: 'already_sent', message: 'This was already sent, so it stays as it went out. Revise it to send a new version.' }, 409, cors);
  // the stored discount, tax and parts stay unless the editor sends its own; the revise trail always stays
  const prior = splitLineItems(cur.line_items).meta;
  const no = pricingSays(b); if (no) return json(no, 422, cors);   // builder item 996
  const bodyMeta = normalizeProposalMeta(b);
  const sch = offeredSchedule(b?.schedule !== undefined ? b.schedule : (prior.schedule ?? null));
  if (!sch.ok) return json({ error: 'validation', message: sch.error }, 422, cors);
  const meta: ProposalMeta = {
    discount: b?.discount !== undefined ? (bodyMeta.discount ?? null) : (prior.discount ?? null),
    tax_pct: b?.tax_pct !== undefined ? (bodyMeta.tax_pct ?? null) : (prior.tax_pct ?? null),
    revised_from: prior.revised_from ?? null, schedule: sch.parts,
  };
  // sales item 329: the lines keep the plan the starting package is paid by (each month or year), as the
  // accept does; without it a proposal priced only by the month read $0 everywhere while it was out
  const li = lineItemsFor(n.page, defaultChoice(n.page), packLineItems([], meta));
  const patch: Record<string, unknown> = { page: n.page, line_items: li.line_items, subtotal_cents: subtotalOf(li.items), title: n.page.cover.title || 'Proposal' };
  if (b?.terms !== undefined) patch.terms = String(b.terms ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, 5000);
  const up = await svc(`presence_proposals?id=eq.${id}&site_id=eq.${site.id}&status=eq.draft&deleted_at=is.null&select=id,title,line_items,subtotal_cents,terms,status,page`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
  if (!up.ok && missingColumnSignal(up.json, up.text, 'page')) return json(NEEDS_UPDATE, 503, cors);
  if (!up.ok) return json({ error: 'conflict', message: 'That didn’t save just now. Nothing changed. Try again.' }, 409, cors);
  const row = rows(up)[0];
  if (!row) return json({ error: 'already_sent', message: 'This was sent while you were editing it. Revise it to send a new version.' }, 409, cors);
  return json({ data: row }, 200, cors);
}

// ── POST /sales/deals/:id/proposals/page ──
export async function handleProposalPageCreate(req: Request, site: SiteRow, dealId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  let b: any = {}; try { b = await req.json(); } catch { /* a design is optional: the photo cover */ }
  const deal = await loadDealRow(site.id, dealId);
  if (!deal) return json({ error: 'not_found', message: 'That deal isn’t here.' }, 404, cors);
  if (deal.stage === 'lost') return json({ error: 'closed', message: 'This deal is closed as Not a fit. Reopen it to send something new.' }, 409, cors);
  // sales item 378: the deal's value counts the work already agreed (and its plan's first year), so an extra proposal that
  // opened at it asked for the first job again. The first starts at the value; one with work already agreed, at nothing
  const agreedIn = (table: string, status: string) => svc(`${table}?deal_id=eq.${dealId}&site_id=eq.${site.id}&status=eq.${status}&deleted_at=is.null&select=id&limit=1`);
  const [facts, services, said, signed] = await Promise.all([seedFacts(site.id, deal), servicesOf(site.id), agreedIn('presence_proposals', 'accepted'), agreedIn('presence_contracts', 'signed')]);
  if (!said.ok || !signed.ok) return json({ error: 'read_failed', message: 'Couldn’t start the proposal just now. Try again.' }, 502, cors);
  if (rows(said).length || rows(signed).length) facts.dealValueCents = 0;
  // sales item 275: from the deal's value, or the services ticked on Start (an older page sends neither)
  const start = b?.start === 'deal' ? 'deal' as const : Array.isArray(b?.packages) ? 'picked' as const : undefined;
  const page = seedPage({ ...facts, design: b?.design, services: b?.services === false ? [] : services, start, picked: start === 'picked' ? pickServices(services, b.packages) : undefined });
  const li = lineItemsFor(page, defaultChoice(page), []);   // sales item 329: with the starting package's plan, when it has one
  const ins = await svc('presence_proposals', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: site.id, deal_id: dealId, title: page.cover.title || 'Proposal', line_items: li.line_items, subtotal_cents: subtotalOf(li.items), currency: 'usd', terms: '', status: 'draft', page }) });
  if (!ins.ok && missingColumnSignal(ins.json, ins.text, 'page')) return json(NEEDS_UPDATE, 503, cors);
  const row = rows(ins)[0];
  if (!ins.ok || !row) return json({ error: 'write_failed', message: 'Couldn’t start the proposal just now. Try again.' }, 502, cors);
  return json({ data: { id: row.id, deal_id: dealId } }, 201, cors);
}
