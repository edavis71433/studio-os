// ── The hand-over pack for a client who leaves (sales item 93) ─────────────────
//   GET  /handover/pack     the zip (lib/handover_pack.ts says what is in it). The
//                           studio scoped into the client (the record's More menu), or
//                           the business's own owner (the portal's Help tab).
//   POST /handover/notify   the studio emails the business's owner that the pack is
//                           ready in their portal. Once in two minutes at most.
// Making the pack changes nothing: the site stays live until the studio pauses it.
// Builder item 534: the website in it is the site as it is LIVE (the newest live version), not
// the draft, and its start page says the day; a site never published hands over its draft, and
// says that. Changes made after the live day that weren't published are counted, not included.
// A website on its own host isn't in it: no page of it was ever kept here, and the sheets say where it is.
// A read of their customers or invoices that fails builds nothing and says so: a
// hand-over with holes in it is worse than none. A file that can't be fetched comes
// as a link instead, said in photos-and-files/LINKS.txt.
import { json } from '../../_shared/http.ts';
import { mustRows, svc, svcPages } from '../lib/db.ts';
import { askTwice } from '../lib/their_answer.ts';
import type { EmailBrand } from '../lib/email_brand.ts';
import { toCsv, zipStore } from '../lib/zip_csv.ts';
import { readReservedJsonOrThrow, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { invoiceNo } from '../lib/documents.ts';
import { waitingInvoicesOf } from '../lib/customer_invoices.ts';
import { customerCsvs, invoicesCsv, domainText, ownsText, startHereHtml, planFiles, safeName, uniqueNames, PACK_LINK_DAYS, type DomainFacts } from '../lib/handover_pack.ts';
import { dayIn } from '../lib/day_in.ts';
import { elsewhereHost, freeAddressFrom, readRecordedAddress } from '../lib/portal_address.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

const rows = (r: { json?: unknown } | null) => (r && Array.isArray((r as any).json) ? (r as any).json : []) as any[];
const SB_URL = () => Deno.env.get('SUPABASE_URL') || '';
const SB_SERVICE = () => Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
export const NOTIFY_GAP_MS = 120_000;

/** The studio that looks after this business, by its link, and its name. */
async function studioOf(site: SiteRow): Promise<{ siteId: string | null; name: string; brand?: EmailBrand; unread: boolean }> {
  const read = await askTwice(`presence_service_links?customer_site_id=eq.${site.id}&status=eq.active&select=agency_site_id&order=created_at.desc&limit=1`), link = rows(read)[0];
  const siteId = link?.agency_site_id ? String(link.agency_site_id) : null;
  if (!siteId) return { siteId: null, name: 'your studio', unread: !read?.ok };
  const { loadEmailBrand } = await import('../lib/email_brand.ts');
  const ask = () => loadEmailBrand(siteId).catch(() => null); let b = await ask(); if (!b || b.unread) b = await ask();
  return { siteId, name: (b && b.name) || 'your studio', brand: b || undefined, unread: false };   // a name that can’t be read holds nothing back (builder item 972): it says “your studio”
}
const extOf = (path: string, mime: string) => {
  const m = /\.([a-z0-9]{2,5})$/i.exec(path); if (m) return '.' + m[1].toLowerCase();
  return ({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/svg+xml': '.svg', 'application/pdf': '.pdf' } as Record<string, string>)[mime] || '';
};
/** Who handles their email, from the domain's MX records ("Google Workspace", or the host's name). */
export function mailHostOf(mx: string[]): string {
  const all = mx.join(' ').toLowerCase();
  if (!all) return '';
  if (/google\.com|googlemail\.com/.test(all)) return 'Google Workspace';
  if (/outlook\.com|office365|protection\.outlook/.test(all)) return 'Microsoft 365';
  if (/zoho\./.test(all)) return 'Zoho Mail';
  if (/secureserver\.net/.test(all)) return 'GoDaddy email';
  if (/registrar-servers\.com|privateemail/.test(all)) return 'Namecheap email';
  const host = /(?:^|\s)\d*\s*([a-z0-9.-]+\.[a-z]{2,})\.?$/.exec(mx[0].toLowerCase());
  return host ? host[1].split('.').slice(-2).join('.') : '';
}

export async function handleHandoverPack(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const role = String((principal as any)?.member?.role || '');
  const studio = !!(principal as any)?.scope;
  // the studio, scoped in, or the business's own owner: their customers and money are in it
  if (!studio && role && role !== 'business_owner') return json({ error: 'forbidden', message: 'The hand-over pack is for the business’s owner.' }, 403, cors);
  if (req.method === 'POST') return notify(site, principal, studio, cors);

  const S = site.id;
  const madeAt = new Date().toISOString();
  const [{ dnsRecords }, { signOriginal, fetchVariants, BUCKET }, { getTemplate, renderSnapshot }, { serializeDraft }, { siteOrigin, waitsForDomain }] = await Promise.all([
    import('../lib/domain_health.ts'), import('../lib/media.ts'), import('../lib/render.ts'), import('../lib/serializer.ts'), import('../lib/site.ts')]);
  // the website as publish draws it, with its photos at the sizes its pages ask for, and no
  // form, booking or visit-counter address: a site that runs on any host (a form becomes email)
  // Builder item 309: with no domain of its own yet, its pages name no host as their original. They named the built-in
  // address, which asks to be left out of search, so on the client's new domain Google would have been sent back to it.
  const draw = async (snapshot: Parameters<typeof renderSnapshot>[0]) => {
    const address = siteOrigin(site), pages = await renderSnapshot(snapshot, { baseUrl: address });
    return waitsForDomain(site) ? (await import('../lib/built_in_address.ts')).withoutHost(pages, address) : pages;
  };
  const drawSite = async () => {
    if (site.edition === 'monitor') {
      const [who, own_host] = await Promise.all([svc(`presence_identity?site_id=eq.${S}&select=business_name&limit=1`).then((r) => mustRows(r, 'their name')[0]), ownHostOf(site)]);
      return { pages: {}, photos: { files: {} as Record<string, Uint8Array>, failed: [] as string[] }, business: String(who?.business_name || ''), own_host, live_at: null, unpublished: 0 };
    }
    // builder item 534: the site as it is live, when it has been published
    const live = await liveVersion(S);
    if (live) {
      const lt = getTemplate(String(live.template_slug || ''), String(live.template_version || ''));
      if (lt) {
        const snapshot = { content: live.content, content_contract_version: live.content_contract_version, template_slug: live.template_slug, template_version: live.template_version,
          created_at: live.created_at || madeAt, ...(live.dev_customization ? { dev_customization: live.dev_customization } : {}) } as any;
        const pages = await draw(snapshot);
        const photos = await fetchVariants(Array.isArray(live.media_manifest) ? live.media_manifest : []).catch(() => ({ files: {} as Record<string, Uint8Array>, failed: ['all'] }));
        return { pages, photos, business: String((live.content as any)?.identity?.business_name || ''), from: 'live' as const, live_at: live.live_at, unpublished: live.unpublished };
      }
    }
    const t = getTemplate(String((site as any).template_slug || ''), String((site as any).template_version || ''));
    if (!t) return null;
    const { snapshot, mediaManifest } = await serializeDraft(S, t.manifest, { templateSlug: String((site as any).template_slug), templateVersion: String((site as any).template_version), now: madeAt });
    const pages = await draw(snapshot);
    const photos = await fetchVariants(mediaManifest).catch(() => ({ files: {} as Record<string, Uint8Array>, failed: ['all'] }));
    return { pages, photos, business: String((snapshot.content as any)?.identity?.business_name || ''), from: 'draft' as const, live_at: null, unpublished: 0 };
  };
  const [ex, mediaQ, subsQ, apptQ, revQ, invQ, siteQ, notes, connQ, who, tz] = await Promise.all([
    drawSite().catch(() => null),
    svcPages(`presence_media?site_id=eq.${S}&deleted_at=is.null&select=id,storage_path,alt_text,mime,bytes`, 'created_at').catch(() => null),
    svcPages(`presence_form_submissions?site_id=eq.${S}&spam=is.false&select=created_at,form_kind,name,email,phone,message,source_page,status`, 'created_at').catch(() => null),
    svcPages(`presence_appointments?site_id=eq.${S}&select=slot_start,slot_start_local,type_name,customer_name,customer_email,customer_phone,duration_min,price_cents,status,note`, 'created_at').catch(() => null),
    svcPages(`presence_reviews?site_id=eq.${S}&select=created_at,reviewer_name,reviewer_email,rating,body,status,owner_reply`, 'created_at').catch(() => null),
    // sales item 383: with a job's invoices from before Start building, as their portal lists them
    site.client_id ? Promise.all([svcPages(`presence_invoices?customer_client_id=eq.${encodeURIComponent(String(site.client_id))}&deleted_at=is.null&select=id,site_id,title,amount_cents,status,due_date,paid_at,created_at,number,payment_for,paid_method,processing_since,first_sent_at,stripe_url,link_gen`, 'created_at'), waitingInvoicesOf(String(site.client_id), 'id,site_id,title,amount_cents,status,due_date,paid_at,created_at,number,payment_for,paid_method,processing_since,first_sent_at,stripe_url,link_gen')])
      .then(([mine, waiting]) => mine && waiting ? { ...mine, rows: [...mine.rows, ...waiting].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))) } : null).catch(() => null) : Promise.resolve({ rows: [], truncated: false }),
    svc(`presence_sites?id=eq.${S}&select=custom_domain,domain_registrar,domain_expires_at,domain_dns_host,domain_registered_name&limit=1`).catch(() => null),
    readReservedJsonOrThrow(S, RESERVED_NAMES.domainNotes).catch(() => undefined),   // whose account their domain is in: unread, the pack told them to look for it in their own
    svc(`presence_connections?site_id=eq.${S}&select=provider_key,status&limit=50`).catch(() => null),
    studioOf(site),
    import('../lib/studio_clock.ts').then((m) => m.studioZone(S)).catch(() => ''),   // builder item 735: the days in the pack are the business's own
  ]);
  // sales item 346: the domain row and the connections too, or the pack says "no domain" and
  // "no Google listing" to a client who has both
  if (!ex || !mediaQ || !subsQ || !apptQ || !revQ || !invQ || !siteQ?.ok || !connQ?.ok || notes === undefined) {
    return json({ error: 'read_failed', message: 'We couldn’t gather everything for the pack just now, so nothing was downloaded. Try again in a moment.' }, 502, cors);
  }
  const business = ex.business.trim() || 'This business';
  const files: Array<{ name: string; data: Uint8Array }> = [];
  const enc = new TextEncoder();
  const text = (name: string, s: string) => files.push({ name, data: enc.encode(s) });

  // the website, every page as plain files, and the photos its pages show
  const pages = Object.entries(ex.pages).filter(([, v]) => typeof v === 'string') as Array<[string, string]>;
  for (const [path, body] of pages) text(`website/${path.replace(/^\/+/, '')}`, body);
  for (const [path, bytes] of Object.entries(ex.pages)) if (bytes instanceof Uint8Array) files.push({ name: `website/${path.replace(/^\/+/, '')}`, data: bytes });
  // item 208 lets a photo size be named by its digest and loaded later; no live list is passed here, but load any that are
  for (const [path, v] of Object.entries(ex.photos.files)) { const data = v instanceof Uint8Array ? v : await v.load(); if (data) files.push({ name: `website/${path.replace(/^\/+/, '')}`, data }); }
  if (ex.photos.failed.length) text('website/PHOTOS-MISSING.txt', `${ex.photos.failed.length} photo size${ex.photos.failed.length === 1 ? '' : 's'} couldn't be fetched when this pack was made, so a page may show an empty frame. The full-size photos are in photos-and-files/.\r\n`);

  // their photos and files: the smaller ones inside, a very large one (or one that won't come) as a link
  // each named for what it shows (its alt text or document name), with its own extension
  const names = uniqueNames(mediaQ.rows.map((m: any) => {
    const path = String(m.storage_path || ''), base = String(m.alt_text || '').slice(0, 60) || (path.split('/').pop() || '').replace(/\.[a-z0-9]{2,5}$/i, '');
    return safeName(base, `file-${String(m.id).slice(0, 8)}`).replace(/\.[a-z0-9]{2,5}$/i, '') + extOf(path, String(m.mime || ''));
  }));
  const media = mediaQ.rows.map((m: any, i: number) => ({ id: String(m.id), path: String(m.storage_path || ''), mime: String(m.mime || ''), bytes: Number(m.bytes) || 0, name: names[i] }));
  const plan = planFiles(media);
  const linked = [...plan.linked];
  const auth = { Authorization: `Bearer ${SB_SERVICE()}`, apikey: SB_SERVICE() };
  for (let i = 0; i < plan.inside.length; i += 6) {
    await Promise.all(plan.inside.slice(i, i + 6).map(async (m) => {
      try {
        const r = await fetch(`${SB_URL()}/storage/v1/object/authenticated/${BUCKET}/${m.path.replace(`${BUCKET}/`, '')}`, { headers: auth });
        if (!r.ok) { linked.push(m); return; }
        files.push({ name: `photos-and-files/${m.name}`, data: new Uint8Array(await r.arrayBuffer()) });
      } catch { linked.push(m); }
    }));
  }
  if (linked.length) {
    const lines = await Promise.all(linked.map(async (m) => `${m.name}\r\n  ${(await signOriginal(m.path, PACK_LINK_DAYS * 86400).catch(() => null)) || '(this one couldn’t be linked; ask your studio for it)'}\r\n`));
    text('photos-and-files/LINKS.txt', [`These files are too large to fit in the pack, or didn't come through. Each link downloads the file and works for ${PACK_LINK_DAYS} days.`, '', ...lines].join('\r\n'));
  }

  // their customers, and their invoices from the studio
  const csvs = customerCsvs({ submissions: subsQ.rows, appointments: apptQ.rows, reviews: revQ.rows }, tz);
  for (const c of csvs) text(c.name, c.text);
  // sales item 363: the studio's own day for each date on the sheet (the invoices are the studio's, on its site)
  const invTz = invQ.rows.length ? await (await import('../lib/studio_clock.ts')).studioZone(String(invQ.rows[0].site_id || '')).catch(() => '') : '';
  const inv = invoicesCsv(invQ.rows, invoiceNo, invTz);
  text('invoices-from-us.csv', inv.text);

  // the domain: the registry's facts, the studio's notes, and the records live now
  const sr = rows(siteQ)[0] || {};
  const own_host = ('own_host' in ex ? ex.own_host : null) ?? null;
  const domain = own_host !== null ? domainAt(own_host) : sr.custom_domain ? String(sr.custom_domain) : null;
  const n = (notes && typeof notes === 'object' ? notes : {}) as { account?: string; renews?: string };
  const records: DomainFacts['records'] = [];
  let mx: string[] = [];
  if (domain) {
    const bare = String(sr.domain_registered_name || (domain.startsWith('www.') ? domain.slice(4) : domain));
    const ask = async (name: string, type: 'A' | 'AAAA' | 'CNAME' | 'MX' | 'TXT') => { for (const v of await dnsRecords(name, type).catch(() => [] as string[])) records.push({ name, type, value: v }); };
    await Promise.all([...new Set([bare, `www.${bare}`, domain])].flatMap((nm) => (['A', 'AAAA', 'CNAME'] as const).map((t) => ask(nm, t))).concat([ask(bare, 'MX'), ask(bare, 'TXT'), ask(`_dmarc.${bare}`, 'TXT')]));
    mx = records.filter((r) => r.type === 'MX').map((r) => r.value);
  }
  const facts: DomainFacts = { domain, registrar: String(sr.domain_registrar || ''), expires_at: sr.domain_expires_at || null, dns_host: String(sr.domain_dns_host || ''), whose: String(n.account || '').trim(), auto_renew: n.renews === 'yes' ? true : n.renews === 'no' ? false : null, records, own_host };
  text('their-domain.txt', domainText(facts));
  const conns = rows(connQ).filter((c: any) => c.status === 'connected').map((c: any) => String(c.provider_key));
  text('who-owns-what.txt', ownsText({ studio: who.name, business, domain, own_host, registrar: facts.registrar, whose: facts.whose, google_listing: conns.includes('google_business_profile'), search_console: conns.includes('google_search_console'), mail_host: mailHostOf(mx) }));
  text('START-HERE.html', startHereHtml({ business, studio: who.name, made_at: madeAt, pages: pages.filter(([p]) => p.endsWith('.html')).length, files_inside: plan.inside.length - (linked.length - plan.linked.length), files_linked: linked.length,
    counts: { enquiries: csvs[0].count, bookings: csvs[1].count, reviews: csvs[2].count }, invoices: inv.count, domain,
    from: 'from' in ex ? ex.from : undefined, live_at: ex.live_at, unpublished: ex.unpublished, tz, own_host }));   // builder item 534
  const zip = zipStore(files);
  const slug = safeName(business.toLowerCase(), 'business').replace(/[^a-z0-9-]+/g, '').slice(0, 40) || 'business';
  return new Response(zip.buffer as ArrayBuffer, { status: 200, headers: { ...cors, 'Access-Control-Expose-Headers': 'Content-Disposition', 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="hand-over-pack-${slug}-${dayIn(madeAt, tz)}.zip"`, 'Cache-Control': 'no-store' } });
}

/** Where a website on its own host is, '' when no address is on file. Throws when that can't be read. */
async function ownHostOf(site: { id: string; edition?: string | null; custom_domain?: string | null }): Promise<string> {
  const kept = await readRecordedAddress(site.id);
  if (kept === 'failed') throw new Error('their address');
  return elsewhereHost(site, kept);
}
/** The domain that is theirs there: none at a website builder's free address. */
const domainAt = (host: string): string | null => (host && !freeAddressFrom(host) ? host : null);

/** Builder item 534: the newest live version of the site, as it is published, and how many
 *  changes were made after it that weren't published. Null for a site never published. A read that
 *  fails throws: the draft went into the pack in the live website's place, as "never published". */
async function liveVersion(siteId: string): Promise<{ content: unknown; media_manifest: unknown; content_contract_version: unknown; template_slug: string; template_version: string; dev_customization?: unknown; created_at: string | null; live_at: string; unpublished: number } | null> {
  const pub = mustRows(await svc(`presence_publishes?site_id=eq.${siteId}&status=eq.live&snapshot_id=not.is.null&select=snapshot_id,created_at,completed_at&order=created_at.desc&limit=1`), 'the live version')[0];
  if (!pub?.snapshot_id) return null;
  const snap = mustRows(await svc(`presence_snapshots?id=eq.${pub.snapshot_id}&site_id=eq.${siteId}&select=content,media_manifest,content_contract_version,template_slug,template_version,dev_customization,created_at&limit=1`), 'the live version')[0];
  if (!snap?.content) return null;
  const liveAt = String(pub.completed_at || pub.created_at || '');
  const { draftChangesOnly } = await import('../lib/provenance.ts');
  const after = liveAt ? mustRows(await svc(`presence_change_events?site_id=eq.${siteId}&${draftChangesOnly()}&created_at=gt.${encodeURIComponent(liveAt)}&select=id&limit=100`), 'the changes since').length : 0;
  return { ...snap, live_at: liveAt, unpublished: after };
}

/** The studio tells the business's owner that the pack is waiting in their portal. */
async function notify(site: SiteRow, principal: Principal, studio: boolean, cors: Record<string, string>): Promise<Response> {
  if (!studio) return json({ error: 'forbidden', message: 'Only your studio can send this.' }, 403, cors);
  const { clientPlaces } = await import('../lib/client_reach.ts');
  const at = await clientPlaces(site.client_id), owner = at.client;   // sales item 475: a record that couldn't be read is not one with no email
  const to = String(owner?.contact_email || owner?.email || at.contact?.email || at.person?.email || '').trim();
  if (!to && at.unread) return json({ error: 'read_failed', message: 'That didn’t send just now. Try again.' }, 502, cors);
  if (!to) return json({ error: 'no_email', message: 'This business has no email address on file, so there is no one to send it to.' }, 422, cors);
  // the leaving list asks with an id and a client alone, so what the website is is read here: ours, or on its own host
  const own_host = await svc(`presence_sites?id=eq.${site.id}&select=id,edition,custom_domain&limit=1`).then((r) => { const s = mustRows(r, 'their website')[0]; return s?.edition === 'monitor' ? ownHostOf(s) : null; }).catch(() => undefined);
  if (own_host === undefined) return json({ error: 'read_failed', message: 'That didn’t send just now. Try again.' }, 502, cors);
  const who = await studioOf(site);   // sales item 475: whose client this is, and so where the button leads, is known, or it doesn't go
  if (who.unread) return json({ error: 'read_failed', message: 'That didn’t send just now. Try again.' }, 502, cors);
  // once in two minutes at most: a second press is never a second email
  // sales item 475: `sent_at` is what the leaving list calls Emailed, so it is written once the email has gone. Before that only
  // `tried_at` is, and the day of an earlier one stays
  const now = Date.now(), who_ = principal.email || principal.userId || 'system';
  let refused = '';
  const kept = await updateReservedJson(site.id, RESERVED_NAMES.handoverPack, (cur: any) => {
    const since = (t: unknown) => now - (Date.parse(String(t || '')) || 0) < NOTIFY_GAP_MS;
    refused = since(cur?.sent_at) ? 'That email went a moment ago.' : since(cur?.tried_at) ? 'That email is being sent. Give it two minutes, then look again.' : '';
    return refused ? cur : { ...(cur || {}), tried_at: new Date(now).toISOString() };
  }, who_);
  if (refused) return json({ error: 'double_tap', message: refused }, 409, cors);
  if (!kept) return json({ error: 'write_failed', message: 'That didn’t send just now. Try again.' }, 502, cors);
  const { sendEmail } = await import('../commerce/account.ts');
  const base = (Deno.env.get('APP_URL') || 'https://app.davisdigitalstudio.com').replace(/\/$/, '');
  const portal = who.siteId ? `${base}/portal.html?studio=${encodeURIComponent(who.siteId)}` : `${base}/client.html`;
  const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
  const { personToGreet } = await import('../lib/customer_names.ts');   // builder item 972: a person, never the business's first word
  const first = await personToGreet(who.siteId, { clientId: String(site.client_id || ''), clientName: owner?.name, customerSiteId: site.id, to });
  const what = own_host === null ? 'Everything you need to run your website on your own is ready in one download: your website as plain files' : 'Everything we keep for you is ready in one download';
  const domain = own_host === null || domainAt(own_host) ? ' your domain and the records that keep your email working,' : '';
  const sent = await sendEmail(to, 'Your hand-over pack is ready',
    `<p>${first ? `Hi ${esc(first)},` : 'Hello,'}</p><p>${what}${own_host === null ? ',' : ':'} your photos and files,${domain} your customers' enquiries, bookings and reviews, and your invoices from ${esc(who.name)}.</p>${own_host ? `<p>Your website stays where it is, at <strong>${esc(own_host)}</strong>, with its own host, so its pages aren’t in the download.</p>` : ''}<p>Sign in to your portal, open <strong>Account</strong>, and press <strong>Download your hand-over pack</strong>.</p><p class="cta"><a href="${esc(portal)}" style="display:inline-block;background:${who.brand?.accent || '#5b3fa0'};color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none">Open your portal</a></p>`,
    who.brand, { critical: true, siteId: who.siteId || undefined });
  if (!sent) {
    // the email didn't leave: the next press may try again at once
    await updateReservedJson(site.id, RESERVED_NAMES.handoverPack, (cur: any) => ({ ...(cur || {}), tried_at: null }), 'system').catch(() => null);
    return json({ error: 'send_failed', message: 'The email didn’t go out just now. Try again.' }, 502, cors);
  }
  const note = () => updateReservedJson(site.id, RESERVED_NAMES.handoverPack, () => ({ sent_at: new Date(now).toISOString(), sent_to: to, by: principal.email || principal.userId || null }), who_).catch(() => null);
  if (!await note()) await note();
  return json({ data: { sent: true, to } }, 200, cors);
}
