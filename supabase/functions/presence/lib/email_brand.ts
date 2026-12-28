// ── BR-1 · Brand & Identity — the ONE branded email shell ────────────────────
// Every platform email is wrapped in this shell so the whole experience feels like
// one premium product. It CONSUMES the Brand Kit (the single source of truth) — the
// customer's brand colour + name where we send on their behalf, and a clean Studio
// OS default otherwise. It does NOT add a second email engine: `sendEmail` (the one
// sender) wraps the caller's body HTML with this shell. Email-client-safe: table
// layout + inline styles, no external assets, ~600px, dark-text-on-light.
import { normHex, readableOnWhiteText, darken } from './brand_kit.ts';
import { esc } from './markdown.ts';
import { svc } from './db.ts';
import { siteOrigin } from './site.ts';
import { addressOf } from './doc_context.ts';
import { PLATFORM_POSTAL_TOWN, platformPostalLine } from '../../_shared/postal.ts';
import type { Mailing } from './mailing_address.ts';
import { publicBase } from '../../_shared/public_base.ts';
import type { LiveCopy } from './live_hours.ts';

// builder list item 59: the logo, a signed https URL when the studio set one.
// Sales item 78: the business's address on one line, for the footer of the mail it sends.
// Builder item 532: the site the brand was loaded for, so the one send point knows whose
// unsubscribe list the mail answers to (commerce/account.ts sendScope).
/** `unread` (sales item 479): the business's own name couldn't be read, so `name` is only the platform's. What goes by itself in a
 *  business's name waits for the next run then: a customer doesn't know Studio OS. */
export interface EmailBrand { name: string; accent: string; accentDark: string; logoUrl?: string | null; address?: string | null; siteId?: string; unread?: boolean }
export const EMAIL_BRAND_DEFAULT: EmailBrand = { name: 'Studio OS', accent: '#5b3fa0', accentDark: '#3a2470' };
/** Who runs the platform, with its postal address: the footer of the platform's own mail, and of a
 *  business's optional mail when no address is known for it (an email people can unsubscribe from
 *  should carry one). Builder item 531: this town line stands only until PLATFORM_POSTAL_ADDRESS,
 *  the platform's full mailing address, is set (_shared/postal.ts platformPostalLine). */
export const PLATFORM_POSTAL = PLATFORM_POSTAL_TOWN;

/** What the footer says beyond the brand (sales items 75 and 78). `unsubscribeUrl` is set only on mail
 *  an unsubscribe really stops, and draws a plain Unsubscribe link; `asBusiness` means the brand's
 *  business is the sender, so the footer is that business's name and address, not the platform's.
 *  Builder item 531: `mailing` is the full mailing address found for the business's optional mail
 *  (lib/mailing_address.ts), its own or its studio's. */
export interface EmailShellOpts { unsubscribeUrl?: string | null; asBusiness?: boolean; mailing?: Mailing | null }

/** The footer's lines, each as HTML and as plain text, the Unsubscribe line last. Pure. */
function footerLines(brand: EmailBrand, opts: EmailShellOpts): Array<{ html: string; text: string }> {
  const name = esc(brand.name);
  const unsub = typeof opts.unsubscribeUrl === 'string' && /^https:\/\//.test(opts.unsubscribeUrl) ? opts.unsubscribeUrl : '';
  const lines: Array<{ html: string; text: string }> = [];
  const put = (html: string, text: string) => lines.push({ html, text });
  const strong = `<strong style="color:#6b6478;font-weight:600">${name}</strong>`;
  if (opts.asBusiness && brand.name !== EMAIL_BRAND_DEFAULT.name) {
    const address = String(brand.address || '').trim();
    const m = unsub && opts.mailing && opts.mailing.line ? opts.mailing : null;
    if (m && (m.from === 'own' || m.from === 'business')) put(`${strong} · ${esc(m.line)}`, `${brand.name} · ${m.line}`);
    else if (m) {
      // item 531: the studio's (or the platform's) address, said as theirs
      put(strong, brand.name);
      const via = m.from === 'studio' && m.via ? `${m.via} · ` : '';
      put(`Sent through ${esc(via)}${esc(m.line)}`, `Sent through ${via}${m.line}`);
    } else {
      put(`${strong}${address ? ` · ${esc(address)}` : ''}`, `${brand.name}${address ? ` · ${address}` : ''}`);
      if (unsub && !address) put(`Sent through ${esc(platformPostalLine())}`, `Sent through ${platformPostalLine()}`);
    }
  } else {
    const by = brand.name === EMAIL_BRAND_DEFAULT.name ? 'Sent by Studio OS.' : `Sent by ${brand.name}${/[.!?]$/.test(brand.name) ? '' : '.'}`;   // item 348: a client has never heard of Studio OS
    put(esc(by), by);
    put(esc(platformPostalLine()), platformPostalLine());
  }
  if (unsub) put(`Don’t want these emails? <a href="${esc(unsub)}" style="color:#6b6478;text-decoration:underline">Unsubscribe</a>`, `Unsubscribe: ${unsub}`);
  return lines;
}

/** The footer's lines, as HTML. Pure. */
export function emailFooterHtml(brand: EmailBrand, opts: EmailShellOpts = {}): string {
  return footerLines(brand, opts).map((l) => l.html).join('<br>');
}

/** Builder item 531: the footer's name and address lines as plain text, for the email's text part
 *  (the Unsubscribe line is added there on its own). Pure. */
export function emailFooterText(brand: EmailBrand, opts: EmailShellOpts = {}): string {
  const lines = footerLines(brand, opts);
  const unsub = typeof opts.unsubscribeUrl === 'string' && /^https:\/\//.test(opts.unsubscribeUrl);
  return (unsub ? lines.slice(0, -1) : lines).map((l) => l.text).join('\n');
}

/** Derive an email brand from a stored Brand Kit + the business name. Pure.
 *  Accent is contrast-safe (white text on it stays readable), reusing brand_kit. */
export function brandFromKit(kit: { primary?: string } | null | undefined, businessName?: string | null): EmailBrand {
  const primary = normHex(kit?.primary) || EMAIL_BRAND_DEFAULT.accent;
  const accent = readableOnWhiteText(primary);
  return { name: (businessName || '').trim() || EMAIL_BRAND_DEFAULT.name, accent, accentDark: darken(accent, 0.16) };
}

// Sales item 125: the emails wear the new look. The card opens with a band in the brand's colour
// carrying its logo or name; an email about a document says what it is there too (emailBand).
const BAND_MARK = /^\s*<!--band:([^\u001f]*)\u001f(.*?)-->/;
// builder item 348: a short preview line, the words a mail app shows under the subject before
// the email is opened. Put FIRST in the body (before emailBand); the shell lifts it into a
// hidden span at the top, so it is never seen as text inside the email.
const PRE_MARK = /^\s*<!--pre:(.*?)-->/;
export const PREHEADER_MAX = 110;
export function emailPreheader(words: unknown): string {
  const t = esc(String(words ?? '').replace(/\s+/g, ' ').trim().slice(0, PREHEADER_MAX)).replace(/--/g, '&#45;&#45;');
  return t ? `<!--pre:${t}-->` : '';
}
const bandSafe = (s: unknown) => esc(String(s ?? '').trim().slice(0, 140)).replace(/--/g, '&#45;&#45;');
/** A headline for the band, to put FIRST in an email's body: small words over a title
 *  ("Invoice #0013" over "Website refresh"). The shell lifts it into the band; a mail app never
 *  shows it as text. Pure. */
export function emailBand(kicker: unknown, title: unknown): string {
  const t = bandSafe(title);
  return t ? `<!--band:${bandSafe(kicker)}\u001f${t}-->` : '';
}
/** A small box of facts for a document email: rows of a label and a value, the last one large
 *  when `big` (the amount). `tone: 'good'` is the green of something paid or signed. Every style
 *  is inline (mail apps drop style blocks). Values are escaped here. Pure. */
export function emailFacts(rows: Array<[string, string]>, o: { big?: boolean; tone?: 'good' } = {}): string {
  const live = rows.filter((r) => r && String(r[1] ?? '').trim());
  if (!live.length) return '';
  const bg = o.tone === 'good' ? '#e7f1ea' : '#f6f3ee', soft = o.tone === 'good' ? '#2f6a4a' : '#6b6478', ink = o.tone === 'good' ? '#2f6a4a' : '#1b1525';
  const tr = live.map(([k, v], i) => {
    const last = !!o.big && i === live.length - 1;
    return `<tr><td style="padding:5px 12px 5px 0;font-size:14px;color:${last ? ink : soft};${last ? 'font-weight:600' : ''}">${esc(k)}</td><td align="right" style="padding:5px 0;color:${ink};${last ? "font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:600" : 'font-size:14px'}">${esc(v)}</td></tr>`;
  }).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${bg};border-radius:14px;margin:14px 0"><tr><td style="padding:11px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${tr}</table></td></tr></table>`;
}

// Builder item 972: a word of 20 letters or more (a link someone pasted, above all) may break anywhere, so no email is
// wider than the phone it's read on. Only those words: the same rule on the whole body also cut the short ones in the
// little tables, "Servic" with an "e" under it. The band and the footer have no tables, so there it is on the cell.
// "&amp;" is one letter to whoever reads it, and a word is only ever taken from its start, so never from inside one.
const ANYWHERE = 'overflow-wrap:anywhere;word-break:break-word';
const LONG_WORD = /(<!--[\s\S]*?-->|<(?:[^"'>]|"[^"]*"|'[^']*')*>)|(?<![^\s>])(?:&#?\w+;|&(?!#?\w+;)|[^\s<&]){20,}/g;
const breakLong = (html: string): string => html.replace(LONG_WORD, (word, tag) => tag ? word : `<span style="${ANYWHERE}">${word}</span>`);

/** Wrap a body HTML fragment in the branded shell. Pure. Idempotent (a body that's
 *  already a full document is returned untouched, so nothing double-wraps). */
export function brandEmailShell(bodyHtml: string, brand: EmailBrand = EMAIL_BRAND_DEFAULT, opts: EmailShellOpts = {}): string {
  let b = String(bodyHtml || '');
  if (/^\s*<!doctype|<html[\s>]/i.test(b)) return b;
  const name = esc(brand.name);
  // item 348: the preview line, lifted out of the body (hidden in the mail, read by the preview)
  const pre = PRE_MARK.exec(b);
  if (pre) b = b.slice(pre[0].length);
  const preheader = pre && pre[1] ? `<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:#f4f2ef;opacity:0">${pre[1]}${'&nbsp;&zwnj;'.repeat(40)}</div>` : '';
  // a headline the caller set for the band (emailBand), lifted out of the body
  const mark = BAND_MARK.exec(b);
  if (mark) b = b.slice(mark[0].length);
  const sans = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const headline = mark ? `${mark[1] ? `<div style="font-family:${sans};font-size:11px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:#ffffff;opacity:.82;margin-top:18px">${mark[1]}</div>` : ''}<div style="font-family:Fraunces,Georgia,'Times New Roman',serif;font-size:26px;line-height:1.25;color:#ffffff;margin-top:${mark[1] ? '4px' : '16px'}">${mark[2]}</div>` : '';
  // builder list item 59: the studio's logo in place of its name when it set one (the name stays as the alt text); on the band it sits on a white chip
  const logo = typeof brand.logoUrl === 'string' && /^https:\/\//.test(brand.logoUrl) ? `<img src="${esc(brand.logoUrl)}" alt="${name}" style="display:block;height:34px;width:auto;max-width:220px;border:0;background:#ffffff;border-radius:9px;padding:6px 10px">` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>a{color:${brand.accentDark}} .cta a{color:#ffffff!important;padding:12px 22px!important;font-weight:600}</style></head>
<body style="margin:0;padding:0;background:#f4f2ef;-webkit-font-smoothing:antialiased">${preheader}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2ef"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 1px 3px rgba(27,21,37,.08)">
<tr><td bgcolor="${brand.accent}" style="background:${brand.accent};padding:22px 30px ${mark ? '26px' : '22px'};${ANYWHERE}">${logo || `<div style="font-family:${sans};font-weight:600;font-size:19px;color:#ffffff;letter-spacing:-.01em">${name}</div>`}${headline}</td></tr>
<tr><td style="padding:24px 30px 28px;font-family:${sans};font-size:15px;line-height:1.6;color:#1b1525">${breakLong(b)}</td></tr>
<tr><td style="padding:16px 30px;border-top:1px solid #eee9e0;font-family:-apple-system,'Segoe UI',sans-serif;font-size:12px;line-height:1.5;color:#6b6478;${ANYWHERE}">${emailFooterHtml(brand, opts)}</td></tr>
</table></td></tr></table></body></html>`;
}

/** The business name on a site's account (clients.name), '' when there is none or the read fails. */
export async function accountNameOf(siteId: string): Promise<string> { return (await accountName(siteId)) ?? ''; }
/** The same, and null when it couldn't be read. */
async function accountName(siteId: string): Promise<string | null> {
  try {
    if (!/^[0-9a-f-]{36}$/.test(siteId)) return '';
    const s = await svc(`presence_sites?id=eq.${siteId}&select=client_id&limit=1`);
    const clientId = s.ok && Array.isArray(s.json) ? String(s.json[0]?.client_id || '') : '';
    if (!/^[0-9a-f-]{36}$/.test(clientId)) return told(s) ? '' : null;
    const c = await svc(`clients?id=eq.${clientId}&select=name&limit=1`);
    return told(c) ? accountNameFrom(Array.isArray(c.json) ? c.json[0]?.name : '') : null;
  } catch { return null; }
}
/** The database answered, if only that it has no such column. Pure. */
const told = (r: { ok: boolean; status: number }): boolean => r.ok || r.status < 500;
/** A name fit to show: trimmed, at most 80 characters, never the platform's own. Pure. */
export function accountNameFrom(raw: unknown): string {
  const n = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return n && n !== EMAIL_BRAND_DEFAULT.name ? n : '';
}

/** Load the email brand for a site (its Brand Kit + business name + logo), or the
 *  Studio OS default. Used by customer-facing emails so they feel on-brand.
 *  Builder item 860: with no name in Business details it goes by the name on the account, as the
 *  pages do (item 179): "Your estimate from Studio OS" named a business nobody had heard of.
 *  Builder list item 59: the logo is the site's own (Files › Set as logo), signed
 *  for the life of an email by default; a page asks for a shorter `logoTtl`. */
export const EMAIL_LOGO_TTL = 400 * 24 * 60 * 60;   // an email is read for a long time
export async function loadEmailBrand(siteId: string, opts: { logoTtl?: number; live?: LiveCopy | null | Promise<LiveCopy | null | undefined> } = {}): Promise<EmailBrand> {
  try {
    // builder item 1094: with `live` (the live site's copy, or its answer on the way), the name and the address are the live
    // site's; what is typed stands in where there is no such copy, or it couldn't be read
    const up = Promise.resolve(opts.live).catch(() => null);
    const read = () => Promise.all([
      svc(`presence_settings?site_id=eq.${siteId}&select=brand_kit,logo_media_id&limit=1`),
      up.then((live) => (live?.who.name ? null : svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`))),
      // sales item 78: the address on the site's Business details, for the footer of mail the business sends
      up.then((live) => (live ? null : svc(`presence_locations?site_id=eq.${siteId}&select=address_line1,address_line2,city,region,postal_code&limit=1`).catch(() => null))),
    ]);
    // sales item 479: asked once more before their email goes out in our name; not of a database that only hangs
    const since = Date.now(), first = await read().catch((e) => { if (Date.now() - since > 5_000) throw e; return null; });
    const [s, i, l] = first && told(first[0]) && (!first[1] || told(first[1])) ? first : await read();
    const row = (s.ok && Array.isArray(s.json) && s.json[0]) || null;
    const kit = row?.brand_kit || null;
    const live = await up;
    const own = live?.who.name || String((i?.ok && Array.isArray(i.json) && i.json[0]?.business_name) || '').trim(), account = own ? '' : await accountName(siteId);
    const brand: EmailBrand = brandFromKit(kit, own || account || '');
    if (!own && ((i && !told(i)) || account === null)) brand.unread = true;
    const address = addressOf(live ? live.place : (l?.ok && Array.isArray(l.json) && l.json[0]) || null).split('\n').filter(Boolean).join(', ');
    if (address) brand.address = address;
    const logoId = String(row?.logo_media_id || kit?.logo_media_id || '');
    // builder item 348: an email is read for years, and a signed address runs out. Mail gets a
    // stable public address that forwards to a fresh signed one each time (routes/studio_brand.ts
    // handlePublicStudioLogo); a page, which asks for a short logoTtl, keeps the signed address.
    const logoUrl = !logoId ? null : opts.logoTtl == null ? await stableLogoUrl(siteId, logoId) : await studioLogoUrl(siteId, logoId, opts.logoTtl);
    brand.siteId = siteId;   // item 532: whose unsubscribe list its mail answers to
    return logoUrl ? { ...brand, logoUrl } : brand;
  } catch {
    // item 532: a brand that couldn't be read still names its site, so the business's own
    // unsubscribe list is still the one its mail checks
    return /^[0-9a-f-]{36}$/i.test(String(siteId || '')) ? { ...EMAIL_BRAND_DEFAULT, siteId, unread: true } : EMAIL_BRAND_DEFAULT;
  }
}

/** Builder item 860: the brand of an email a website's own visitor gets ("Join our list", the welcome after it, the
 *  automatic reply to a message). With no name on file anywhere it goes by the website's address, where they just were. */
export async function visitorBrand(siteId: string): Promise<EmailBrand> {
  const b = await loadEmailBrand(siteId);
  if (b.name !== EMAIL_BRAND_DEFAULT.name) return b;
  const r = await svc(`presence_sites?id=eq.${siteId}&select=id,custom_domain,netlify_site_id&limit=1`).catch(() => null);
  const name = siteOrigin(r?.ok && Array.isArray(r.json) ? r.json[0] : null).replace(/^https:\/\//, '');
  return name ? { ...b, name } : b;
}

/** The public, never-expiring address of a site's logo for email (a 302 to a fresh signed
 *  address on every open), or null when there is no usable logo file. */
export async function stableLogoUrl(siteId: string, mediaId: string): Promise<string | null> {
  const signed = await studioLogoUrl(siteId, mediaId, 60);   // only to know the file is there and is an image
  if (!signed) return null;
  const base = publicBase();   // builder item 549
  return base ? `${base}/functions/v1/presence/public/studio/${siteId}/logo` : signed;
}

/** A signed https URL for a site's logo, or null when the file is gone, isn't an
 *  image, or the store won't sign. Best-effort: a brand without a logo is still a brand. */
export async function studioLogoUrl(siteId: string, mediaId: string, expiresIn: number): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/.test(mediaId)) return null;
  try {
    const m = await svc(`presence_media?id=eq.${mediaId}&site_id=eq.${siteId}&deleted_at=is.null&select=storage_path,mime&limit=1`);
    const row = (m.ok && Array.isArray(m.json) && m.json[0]) as { storage_path?: string; mime?: string } | null;
    if (!row?.storage_path || !/^image\//.test(String(row.mime || ''))) return null;
    const { signOriginal } = await import('./media.ts');
    return await signOriginal(row.storage_path, expiresIn);
  } catch { return null; }
}
