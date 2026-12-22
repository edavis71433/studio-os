// ── The twelve optimization providers (M10) ─────────────────────────────────
// Pure functions, same Provider interface as M9.0: (input, emit) → measured
// observations. No I/O, no clock, no interpretation, no scores, no customer
// language beyond the catalog's observation sentences. Each stands alone —
// the registry runner already guarantees a throwing provider contributes
// nothing and poisons nothing. When a probe wasn't possible (input.opt fields
// null), a provider observes NOTHING rather than guessing — absence of
// evidence is recorded honestly by the run's provider record.
import type { ObservationInput } from '../evidence/collect.ts';
import type { Provider } from '../evidence/providers.ts';
import { normName, normPrice, digitsOnly } from './knowledge.ts';
import { dialable } from '../lib/phone_bar.ts';
import { numbersIn, ownNumbers } from '../lib/own_numbers.ts';

const all = (html: string, re: RegExp) => [...html.matchAll(re)];
const bodyText = (h: string) => h.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const daysBetween = (a: string, b: string) => Math.floor((new Date(a).getTime() - new Date(b).getTime()) / 86400000);

// ── Builder item 591: a new site made only from the product's own parts starts clean ──
// "Pages hidden from Google" counted the three pages every site keeps out of search on purpose: the
// thank-you and not-sent pages a form lands on and the search page (lib/template_kit.ts marks them,
// robots.txt names two of them). Only the pages the owner hides count now.
export const HIDDEN_BY_DESIGN = new Set(['/thanks/', '/not-sent/', '/search/']);
// "Hidden parts a keyboard can still reach" read the 600 characters that FOLLOW each part marked
// aria-hidden, so a link that only sat near a hidden icon counted: the Menu button's two icons put
// every page of every site on the list. A part is now read whole, to its own closing tag, and only
// what a keyboard can land on inside it counts: a link, a button, a box to type in or pick from, or
// anything given a place in the order. One taken out of the order (tabindex="-1") or switched off
// (disabled) can't be reached, so it doesn't count (a form's spam trap, a photo's zoom backdrop and a
// post's picture link are all built that way).
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const REACHABLE = /<(?:a\b[^>]*\shref=|button\b|select\b|textarea\b|summary\b|iframe\b|input\b(?![^>]*\stype="?hidden\b)|[a-z][a-z0-9-]*\b[^>]*\s(?:tabindex="?\d|contenteditable(?:="?(?:true|plaintext-only)"?)?(?=[\s/>])))[^>]*>/gi;
/** The whole of the element whose opening tag starts at `at` (`tag` is its name), to its own
 *  closing tag; a void or self-closed one is its tag alone. Pure. */
function wholeElement(html: string, at: number, tag: string, openLen: number): string {
  const open = html.slice(at, at + openLen);
  if (VOID_TAGS.has(tag) || /\/>$/.test(open)) return open;
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = at + openLen;
  let depth = 1;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[1]) { if (--depth === 0) return html.slice(at, m.index + m[0].length); }
    else if (!/\/>$/.test(m[0])) depth++;
  }
  return html.slice(at);   // never closed: the rest of the page is inside it
}
/** How many parts of a page are hidden from screen readers yet hold something a keyboard can land on. Pure. */
export function hiddenButReachable(html: string): number {
  let n = 0;
  for (const m of html.matchAll(/<([a-z][a-z0-9-]*)\b[^>]*\saria-hidden="true"[^>]*>/gi)) {
    const part = wholeElement(html, m.index!, m[1].toLowerCase(), m[0].length);
    if ([...part.matchAll(REACHABLE)].some((t) => !/\stabindex="?-\d/i.test(t[0]) && !/\sdisabled(?:[\s=>]|$)/i.test(t[0]))) n++;
  }
  return n;
}

export const OPTIMIZATION_PROVIDERS: Provider[] = [

  { name: 'infrastructure', provide(i, emit) {
    const o = i.opt; if (!o?.domain) return;
    if (o.dns) {
      if (!o.dns.apex) emit('infrastructure.dns_apex_unresolved', 'dns', o.domain, { domain: o.domain, status: 'NXDOMAIN/empty' });
      if (!o.dns.www) emit('infrastructure.dns_www_unresolved', 'dns', `www.${o.domain}`, { domain: o.domain });
    }
    if (o.domainExpires) {
      const days = daysBetween(o.domainExpires, i.now);
      if (days >= 0 && days <= 45) emit('infrastructure.domain_expiring', 'rdap', o.domain, { domain: o.domain, expires: o.domainExpires, days });
    }
    if (o.httpProbe) {
      if (!o.httpProbe.redirectsToHttps && o.httpProbe.status > 0 && o.httpProbe.status < 500) {
        emit('infrastructure.http_not_redirected', 'probe', o.domain, { domain: o.domain, status: o.httpProbe.status });
      }
      if (o.httpProbe.hops >= 3) emit('infrastructure.redirect_chain', 'probe', o.domain, { from: `http://${o.domain}/`, hops: o.httpProbe.hops });
    }
    // L3 — CAA: without a CAA record, any certificate authority may issue a
    // certificate for the domain. Only meaningful once the domain resolves.
    if (o.dns && o.dns.apex && !o.dns.caa) emit('infrastructure.caa_missing', 'dns', o.domain, { domain: o.domain });
  } },

  { name: 'email_auth', provide(i, emit) {
    const o = i.opt; if (!o?.domain || !o.dns) return;
    if (!o.dns.mx) return;                                  // no mail on this domain — nothing to authenticate
    if (!o.dns.spf) emit('infrastructure.spf_missing', 'dns', o.domain, { domain: o.domain });
    if (!o.dns.dmarc) emit('infrastructure.dmarc_missing', 'dns', o.domain, { domain: o.domain });
  } },

  { name: 'technical_seo', provide(i, emit) {
    const o = i.opt;
    if (o?.robotsTxt) {
      // a global block: "User-agent: *" section containing "Disallow: /" exactly
      const sections = o.robotsTxt.split(/(?=user-agent:)/i);
      const star = sections.find((s) => /^user-agent:\s*\*/i.test(s.trim()));
      if (star && /^\s*disallow:\s*\/\s*$/im.test(star)) emit('seo.robots_blocks_all', 'live', 'robots.txt');
    }
    if (o?.sitemapXml && i.pages.length) {
      const listed = all(o.sitemapXml, /<loc>([^<]+)<\/loc>/gi).map((m) => { try { return new URL(m[1]).pathname; } catch { return m[1]; } });
      const norm = (p: string) => (p.replace(/\/$/, '') || '/');
      const set = new Set(listed.map(norm));
      for (const p of i.pages) {
        if (!set.has(norm(p.path))) emit('seo.sitemap_page_missing', 'live', p.path, { page: p.path, count: listed.length });
      }
    }
    // orphan pages: in the file map but linked from nowhere
    if (i.fileMapFrom !== 'none' && i.pages.length > 1) {
      const linked = new Set<string>(['/']);
      for (const p of i.pages) for (const m of all(p.html, /href="(\/[^"#?]*)"/gi)) {
        linked.add((m[1].replace(/\/$/, '') || '/'));
      }
      for (const p of i.pages) {
        const norm = (p.path.replace(/\/$/, '') || '/');
        if (!linked.has(norm)) emit('seo.orphan_page', 'render', p.path, { page: p.path });
      }
    }
    // duplicate pages: identical normalized body text
    const seen = new Map<string, string>();
    for (const p of i.pages) {
      const body = bodyText(p.html);
      if (body.length < 80) continue;
      const key = body.toLowerCase();
      if (seen.has(key)) emit('seo.duplicate_page', 'render', `${seen.get(key)}≡${p.path}`, { a: seen.get(key)!, b: p.path });
      else seen.set(key, p.path);
    }
    // L3 — indexability: a page telling search engines not to index it (meta
    // robots noindex, or an X-Robots-Tag on the live home response)
    for (const p of i.pages) {
      const robots = (p.html.match(/<meta\s+name="robots"\s+content="([^"]*)"/i) || [])[1] || '';
      if (/noindex/i.test(robots) && !HIDDEN_BY_DESIGN.has(p.path)) emit('seo.noindex', 'render', p.path, { page: p.path });   // builder item 591
    }
  } },

  { name: 'aeo', provide(i, emit) {
    const faqs = i.draft.faqs || [];   // snapshot faqs are the visible set
    const ld = i.pages.flatMap((p) => all(p.html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi).map((m) => m[1]));
    const parsed = ld.map((b) => { try { return JSON.parse(b); } catch { return null; } }).filter(Boolean);
    const types = new Set(parsed.flatMap((j) => (Array.isArray(j) ? j : [j]).map((n) => String((n as Record<string, unknown>)['@type'] || ''))));
    if (faqs.length >= 2 && !types.has('FAQPage')) emit('aeo.faq_schema_missing', 'render', '/', { count: faqs.length });
    if (parsed.length && ![...parsed].some((j) => 'sameAs' in ((Array.isArray(j) ? j[0] : j) || {}))) {
      const social = i.draft.identity?.social;
      const hasSocial = social && typeof social === 'object' && Object.values(social).some(Boolean);
      if (!hasSocial) emit('aeo.entity_links_missing', 'render', '/');
    }
    if (faqs.length >= 2) {
      const avg = Math.round(faqs.reduce((n, f) => n + String(f.answer || '').split(/\s+/).filter(Boolean).length, 0) / faqs.length);
      if (avg > 0 && avg < 15) emit('aeo.answers_thin', 'content', '', { avg, floor: 15 });
    }
    const home = i.pages.find((p) => p.path === '/');
    if (home) {
      const text = home.html;
      const loc = i.draft.locations?.[0];
      const missing: string[] = [];
      if (!i.draft.identity?.business_name || !text.includes(i.draft.identity.business_name)) missing.push('name');
      if (loc?.address_line1 && loc.goes_to_customers !== true && !text.includes(loc.address_line1)) missing.push('address');   // item 334: shown as the area instead
      // builder item 911: a location's own number shows in place of the main one, and it is the business's phone too
      const shown = dialable(i.live ?? i.draft).slice(-4);
      if (i.draft.identity?.phone && !text.includes(String(i.draft.identity.phone).slice(-4)) && !(shown && text.includes(shown))) missing.push('phone');
      const hasHours = (loc?.hours || []).some((d) => !d.closed && (d.intervals || []).length);
      if (hasHours && !/\d{1,2}(:\d{2})?\s*(am|pm|–|-)/i.test(bodyText(text))) missing.push('hours');
      if (missing.length) emit('aeo.citation_facts_incomplete', 'render', '/', { missing: missing.join(', ') });
    }
  } },

  { name: 'accessibility_deep', provide(i, emit) {
    for (const p of i.pages) {
      const fields = all(p.html, /<(input|select|textarea)\b[^>]*>/gi)
        .filter((m) => !/type="(hidden|submit|button)"/i.test(m[0]) && !/aria-label|aria-labelledby/i.test(m[0]));
      const labeledIds = new Set(all(p.html, /<label\b[^>]*\bfor="([^"]+)"/gi).map((m) => m[1]));
      // builder item 653: a label that wraps its box labels it too (a row of radio buttons inside one label),
      // when the label has words of its own beside the box
      const wraps = all(p.html, /<label\b[^>]*>([\s\S]*?)<\/label>/gi)
        .filter((m) => m[1].replace(/<[^>]*>/g, ' ').trim().length > 0)
        .map((m) => [m.index ?? 0, (m.index ?? 0) + m[0].length]);
      const wrapped = (at: number) => wraps.some(([from, to]) => at > from && at < to);
      const unlabeled = fields.filter((m) => { const id = (m[0].match(/\bid="([^"]+)"/i) || [])[1]; return (!id || !labeledIds.has(id)) && !wrapped(m.index ?? 0); });
      if (unlabeled.length) emit('accessibility.form_label_missing', 'render', p.path, { page: p.path, count: unlabeled.length });
      const pos = all(p.html, /tabindex="(\d+)"/gi).find((m) => Number(m[1]) > 0);
      if (pos) emit('accessibility.tabindex_positive', 'render', p.path, { page: p.path, value: pos[1] });
      if (hiddenButReachable(p.html)) emit('accessibility.aria_hidden_focusable', 'render', p.path, { page: p.path });   // builder item 591
      // L3 — data tables need header cells a screen reader can announce. A table
      // with data rows but no <th> and not marked presentational is unreadable.
      for (const t of all(p.html, /<table\b[\s\S]*?<\/table>/gi)) {
        const html = t[0];
        if (/role=["']?presentation/i.test(html)) continue;   // layout table, explicitly not data
        if (/<td\b/i.test(html) && !/<th\b/i.test(html)) { emit('accessibility.table_structure', 'render', p.path, { page: p.path }); break; }
      }
    }
  } },

  { name: 'performance_deep', provide(i, emit) {
    const h = i.opt?.homeProbe; if (!h) return;
    // builder item 700 (review 11 #5): no "sent without compression" line. The server's own fetch
    // unpacks every page and drops its content-encoding header, so it can't see how a page
    // travelled: the line went to every site, brotli-compressed ones too.
    if (!h.cacheControl) emit('performance.cache_headers_missing', 'live', h.url);
    const BUDGET = 1800;
    if (h.ms > BUDGET) emit('performance.slow_response', 'live', h.url, { url: h.url, ms: h.ms, budget: BUDGET });
    // L3 — CDN: no vendor edge headers and no CDN-ish server token means the site
    // is likely served from a single origin (slower for distant visitors)
    const cdnServer = /cloudflare|netlify|vercel|fastly|akamai|cloudfront|amazons3|fly\.io/i.test(h.server);
    if (!h.cdnHint && !cdnServer) emit('performance.cdn_absent', 'live', h.url, { server: h.server || 'unknown' });
  } },

  { name: 'lazy_loading', provide(i, emit) {
    // L3 — images should defer off-screen loading; flag pages with several images
    // where none opt into lazy loading (the first image is legitimately eager).
    for (const p of i.pages) {
      const imgs = all(p.html, /<img\b[^>]*>/gi).map((m) => m[0]);
      if (imgs.length < 4) continue;
      const lazy = imgs.filter((t) => /loading=["']?lazy/i.test(t)).length;
      if (lazy === 0) emit('performance.lazy_loading_missing', 'render', p.path, { page: p.path, images: imgs.length });
    }
  } },

  { name: 'local_presence_deep', provide(i, emit) {
    // NAP consistency: a phone rendered anywhere must be one of the business's own (builder item 911): by its ten
    // digits, with the emergency line's and each location's. The one on the live site counts too, until the number
    // that replaces it is published: the site shows one number till then
    const [draftPhone] = numbersIn(i.draft.identity?.phone), own = ownNumbers(i.draft, i.live);
    if (!draftPhone) return;
    for (const p of i.pages) {
      const rendered = [...new Set((bodyText(p.html).match(/\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}/g) || []).map(digitsOnly))];
      const stranger = rendered.find((r) => !own.includes(r));
      if (stranger) {
        emit('local_presence.nap_inconsistent', 'render', p.path, { field: 'phone', a: draftPhone, b: stranger });
        break;
      }
    }
  } },

  { name: 'analytics', provide(i, emit) {
    // builder item 700 (review L11 #1): every site the studio hosts counts its own visits (the
    // Analytics page shows them), so only a site hosted elsewhere with no Google Analytics
    // connected has no visitor counting. The line used to be said for every site, always.
    const keys = Array.isArray((i as { connectedKeys?: unknown }).connectedKeys) ? (i as { connectedKeys: string[] }).connectedKeys : [];
    const elsewhere = i.external === true || i.site?.edition === 'monitor';
    if (elsewhere && !keys.includes('google_analytics')) emit('analytics.not_connected', 'destinations', '');
  } },

  { name: 'trust_deep', provide(i, emit) {
    if (!String(i.draft.identity?.story || '').trim()) emit('trust.team_info_missing', 'draft', 'story');
  } },

  { name: 'visual_assets', provide(i, emit) {
    if (!i.mediaRows.length) { emit('media.imagery_none', 'media', ''); return; }
    const home = i.pages.find((p) => p.path === '/');
    if (home && !/property="og:image"/i.test(home.html)) emit('media.og_image_missing', 'render', '/', { page: '/' });
  } },

  { name: 'knowledge', provide(i, emit) {
    const docs = i.opt?.knowledgeDocs || [];
    if (!docs.length) return;
    const offerings = (i.draft.offerings || []).filter((o) => o.is_visible !== false);
    const byName = new Map(offerings.map((o) => [normName(o.name), o]));
    const [sitePhone] = numbersIn(i.draft.identity?.phone), own = ownNumbers(i.draft, i.live);   // builder item 911
    const hasHours = (i.draft.locations?.[0]?.hours || []).some((d) => !d.closed && (d.intervals || []).length);
    for (const doc of docs) {
      const x = doc.extracted;
      let unlisted = 0;
      for (const item of x.items || []) {
        const site = byName.get(normName(item.name));
        if (!site) {
          if (unlisted++ < 5) emit('knowledge.item_unlisted', 'document', `${doc.id}:${item.name}`, { doc: doc.filename, name: item.name, price: item.price_text });
        } else if (site.price_text && item.price_text && normPrice(site.price_text) && normPrice(item.price_text) &&
                   normPrice(site.price_text) !== normPrice(item.price_text)) {
          emit('knowledge.price_mismatch', 'document', `${doc.id}:${item.name}`, { doc: doc.filename, name: item.name, doc_price: item.price_text, site_price: site.price_text });
        }
      }
      const docPhone = (x.phones || []).map(digitsOnly).find((p) => sitePhone && !own.includes(p));
      if (docPhone) emit('knowledge.phone_mismatch', 'document', doc.id, { doc: doc.filename, doc_phone: docPhone.replace(/(\d{3})(\d{3})(\d{4})/, '($1) $2-$3'), site_phone: String(i.draft.identity?.phone || '') });
      if ((x.hours_lines || []).length && !hasHours) emit('knowledge.hours_available', 'document', doc.id, { doc: doc.filename, count: x.hours_lines.length });
    }
  } },
];
