// ── A domain's health: does its DNS point at the site, and is its padlock on? ──
// Moved here from routes/admin.ts (Nov 2026 review, builder list item 134) so the
// client's domain sheet and the daily domain watch (commerce/lifecycle.ts) ask the
// same question the same way. DNS is read over DNS-over-HTTPS (Google's resolver):
// a CNAME to the site's netlify.app name, or one of Netlify's own addresses.
//
// Builder list item 265 (full review of Nov 22, 2026): the list of "ours" used to be the
// one fallback address (platform/dns.ts). Netlify's preferred record is an ALIAS, ANAME or
// flattened CNAME at the bare name pointed at its load balancer, which answers with TWO
// addresses, and a name flattened to the site's own netlify.app answers with others again.
// A client set up that way, or on Cloudflare, was told the second address was a leftover
// to delete, the Domains page said "Not fully set up" for good, and "your website is
// live" never went. So Netlify's addresses are looked up at check time (the load balancer
// name and the site's own netlify.app name), the fallback constant always among them, and
// a Netlify address is never a leftover.
import { getSite, sslStatus } from './netlify.ts';
import { NETLIFY_APEX_IP } from '../platform/dns.ts';
import { hostingNameReady, namesThisSite } from './hosting_name.ts';   // builder item 550
import { guardedFetch } from '../../_shared/tools/url_guard.ts';

/** Netlify's load balancer: the name its guide says to point a bare domain at. */
export const NETLIFY_APEX_NAME = 'apex-loadbalancer.netlify.com';
/** The one address known without a lookup: the fallback A record our connect steps hand out. */
export const NETLIFY_KNOWN_IPS: ReadonlySet<string> = new Set([NETLIFY_APEX_IP]);
const IS_ADDRESS = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Pure: the set of addresses that count as "ours", from the lookups of Netlify's names:
 *  the fallback constant, whatever the load balancer answers, and whatever the site's own
 *  netlify.app name answers. Only real addresses join; a lookup that failed adds nothing. */
export function netlifyAddressSet(lookups: ReadonlyArray<ReadonlyArray<string>>): Set<string> {
  const out = new Set<string>(NETLIFY_KNOWN_IPS);
  for (const list of lookups) for (const ip of list || []) if (IS_ADDRESS.test(String(ip))) out.add(String(ip).toLowerCase());
  return out;
}
/** Netlify's own addresses. Builder item 677 (F260): `short` says a look-up of them failed, so one that isn't
 *  here may still be Netlify's. A short list is never kept, names nothing to delete, and decides no deletion. */
export interface HostAddresses extends ReadonlySet<string> { short?: boolean }
let addrCache: { at: number; target: string | null; set: HostAddresses } | null = null;
const ADDR_CACHE_MS = 60 * 60_000;
/** Netlify's addresses right now, looked up (and kept an hour in this process). `target`
 *  is the site's own netlify.app name when known; its addresses join the set too. */
export async function netlifyAddresses(target: string | null): Promise<HostAddresses> {
  const now = Date.now();
  if (addrCache && now - addrCache.at < ADDR_CACHE_MS && (addrCache.target === target || !target)) return addrCache.set;
  const lists = await Promise.all([NETLIFY_APEX_NAME, ...(target ? [target] : [])].map((n) => dnsAnswer(n, 'A')));
  const set: Set<string> & HostAddresses = netlifyAddressSet(lists.map((l) => l || []));
  if (lists.includes(null)) set.short = true;
  else addrCache = { at: now, target, set };
  return set;
}

/** A DNS answer that tells a failed lookup from an empty one: null when it couldn't be read. */
export async function dnsAnswer(name: string, type: 'A' | 'CNAME', fetchImpl: typeof fetch = fetch): Promise<string[] | null> {
  try {
    const r = await fetchImpl(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) { await r.body?.cancel().catch(() => {}); return null; }
    const j = await r.json();
    // 0 = an answer (or none of this type), 3 = the name doesn't exist; anything else is a failure
    if (j.Status !== 0 && j.Status !== 3) return null;
    return Array.isArray(j.Answer) ? j.Answer.map((a: { data?: unknown }) => String(a.data || '').replace(/\.$/, '').toLowerCase()) : [];
  } catch { return null; }
}
export const dnsLookup = async (name: string, type: 'A' | 'CNAME'): Promise<string[]> => await dnsAnswer(name, type) || [];

// item 162 (review domains finding 24): every record at a name, for the Domains side panel.
// Only the asked type AT that name: a CNAME on the way to an answer is its own row, and the
// addresses behind someone else's name aren't the client's records. TXT keeps its case
// (verification codes are case-sensitive) and loses its quotes.
export const RECORD_TYPE_NUM = { A: 1, CNAME: 5, MX: 15, TXT: 16, AAAA: 28 } as const;
export type RecordType = keyof typeof RECORD_TYPE_NUM;
export function recordsFromAnswer(name: string, type: RecordType, answer: unknown): string[] {
  const want = name.toLowerCase().replace(/\.$/, '');
  return (Array.isArray(answer) ? answer : [])
    .filter((a: any) => a && a.type === RECORD_TYPE_NUM[type] && String(a.name || '').toLowerCase().replace(/\.$/, '') === want)
    .map((a: any) => {
      const d = String(a.data || '');
      return type === 'TXT' ? d.replace(/^"|"$/g, '').replace(/"\s*"/g, '') : d.replace(/\.$/, '').toLowerCase();
    })
    .filter(Boolean);
}
export async function dnsRecords(name: string, type: RecordType): Promise<string[]> {
  try {
    const r = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) { await r.body?.cancel().catch(() => {}); return []; }
    return recordsFromAnswer(name, type, (await r.json()).Answer);
  } catch { return []; }
}

/** Builder item 363: the mail records that take email. A null MX record, RFC 7505's "0 .", which
 *  dnsRecords hands back as "0 ", says the domain takes no email at all, so it never counts as
 *  email running there. A value without its number is a plain host. Pure. */
export function mailHosts(mx: string[]): string[] {
  return mx.filter((v) => {
    const t = String(v || '').trim().split(/\s+/);
    const host = t.length > 1 ? t[1] : /^\d*$/.test(t[0]) ? '' : t[0];
    return host !== '' && host !== '.';
  });
}

/** Item 163: like dnsRecords, but null when the answer couldn't be had. [] only when the
 *  resolver said there are none, so a passing blip never reads as "the email records are gone". */
export async function dnsRecordsSure(name: string, type: RecordType): Promise<string[] | null> {
  try {
    const r = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) { await r.body?.cancel().catch(() => {}); return null; }
    const j = await r.json();
    if (j.Status !== 0 && j.Status !== 3) return null;   // 0: answered; 3: no such name; anything else is a failure
    return recordsFromAnswer(name, type, j.Answer);
  } catch { return null; }
}

/** The one honest wait, said the same way everywhere (Nov 12 review, finding 21: one sheet
 *  said "a few minutes", "within an hour" and "a day or two"). */
export const DOMAIN_WAIT = 'Usually within an hour of adding the records, sometimes a day or two.';

/** The padlock is on (Netlify's words for a live certificate). */
export const certIsOn = (state: string | null | undefined) => state === 'issued' || state === 'renewed';

type SiteAnswer = Awaited<ReturnType<typeof getSite>>;
type SslAnswer = Awaited<ReturnType<typeof sslStatus>>;
/** What a caller has already read, so one open of the sheet asks each thing once (Nov 12
 *  review, finding 25: the sheet asked the hosting company four times and looked the domain
 *  up twice). Anything left out is read here as before. */
export interface DomainRead { nf?: SiteAnswer | null; ssl?: SslAnswer | null; lookups?: Lookup; names?: NameCheck[] }
/** What one name's records say. `failed` (builder item 677): one of the two questions got no answer, so "none" isn't known. */
export interface Lookup { cnames: string[]; aRecords: string[]; failed?: true }

export async function lookupName(name: string): Promise<Lookup> {
  const [cnames, aRecords] = await Promise.all([dnsAnswer(name, 'CNAME'), dnsAnswer(name, 'A')]);
  return { cnames: cnames || [], aRecords: aRecords || [], ...(cnames && aRecords ? {} : { failed: true as const }) };
}

/** Pure: the registered name a domain sits under, when the lookup hasn't said. Two parts
 *  (bistro.com), or three where the ending is itself two parts (bistro.co.uk). */
export function guessRegistered(domain: string): string {
  const parts = String(domain || '').toLowerCase().replace(/\.$/, '').split('.');
  const twoPartEnding = parts.length >= 3 && parts[parts.length - 1].length === 2 && ['co', 'com', 'org', 'net', 'ac', 'gov', 'edu'].includes(parts[parts.length - 2]);
  return parts.slice(-(twoPartEnding ? 3 : 2)).join('.');
}

export interface ConnectRecord { type: 'A' | 'CNAME'; host: string; name: string; value: string }
/** Pure: the records that connect a domain, written the way a provider's form wants them
 *  (Nov 12 review, finding 19). A registered name, with or without "www.", gets the usual two:
 *  "@" to the address and "www" to the site. A sub-name (shop.bistro.com) gets ONE record for
 *  itself: it used to be shown the "@" and "www" pair, which the check never looks at and
 *  which can take over the main site at bistro.com. */
export function connectRecords(domain: string, registered: string | null | undefined, target: string | null): { kind: 'pair' | 'sub'; records: ConnectRecord[] } {
  const d = String(domain || '').toLowerCase().replace(/\.$/, '');
  const bare = d.startsWith('www.') ? d.slice(4) : d;
  const reg = String(registered || '').toLowerCase() || guessRegistered(bare);
  const site = target || '';
  if (bare === reg || !bare.endsWith('.' + reg)) return { kind: 'pair', records: [
    { type: 'A', host: '@', name: bare, value: NETLIFY_APEX_IP },
    { type: 'CNAME', host: 'www', name: 'www.' + bare, value: site },
  ] };
  return { kind: 'sub', records: [{ type: 'CNAME', host: d.slice(0, -(reg.length + 1)), name: d, value: site }] };
}

export async function domainHealth(site: { id?: string; custom_domain: string | null; netlify_site_id: string | null }, pre: DomainRead = {}) {
  if (!site.custom_domain) {
    const nf = site.netlify_site_id ? await getSite(site.netlify_site_id) : { ok: false as const, site: undefined };
    return {
      custom_domain: null, health: 'no_domain',
      message: 'No custom domain attached — the site serves from its netlify.app address.',
      netlify_subdomain: nf.ok && nf.site ? nf.site.default_domain : null,
      dns: null, ssl: null,
    };
  }
  const nf = 'nf' in pre ? pre.nf : site.netlify_site_id ? await getSite(site.netlify_site_id) : null;
  const target = nf && nf.ok && nf.site ? nf.site.default_domain.toLowerCase() : null;
  const { cnames, aRecords, failed } = pre.lookups || await lookupName(site.custom_domain);
  const ours = await netlifyAddresses(target);
  // builder item 550: a www pointed at the site's hosting name, on the studio's domain, points here
  const hosting = await hostingNameReady(site.id);
  const dnsOk = namesThisSite(cnames, target, hosting) || aRecords.some((ip) => ours.has(ip));
  const ssl = ('ssl' in pre ? pre.ssl : site.netlify_site_id ? await sslStatus(site.netlify_site_id) : null) || { ok: false, state: 'unknown', expires_at: null };
  const sslOk = certIsOn(ssl.state);
  const health = !dnsOk ? 'dns_pending' : !sslOk ? 'ssl_pending' : 'ok';
  // round eight, review 06 #3: right, but straight at the host, when the site has its name on the
  // studio's domain: said, with the one change, so the studio can move the site later on its own
  const straight = !!hosting && !!target && cnames.includes(target) && !cnames.includes(hosting);
  const message =
    health === 'ok' && straight ? `The records point at the site and the padlock is on. One change lets your studio move the site to another host later without asking you: point ${site.custom_domain} at ${hosting} instead of ${target}.`
    : health === 'ok' ? 'The records point at the site and the padlock is on.'
    : health === 'ssl_pending' ? `The records are right. The padlock is being switched on. ${DOMAIN_WAIT}`
    : failed || ours.short ? `We couldn’t check where ${site.custom_domain} points just now. Check again in a minute.`
    : `The records for ${site.custom_domain} don’t point at the site yet${aRecords.length ? ` (it goes to ${aRecords.join(', ')} now)` : ' (no record found)'}.`;
  return {
    custom_domain: site.custom_domain, health, message,
    netlify_subdomain: target,
    dns: { ok: dnsOk, cname: cnames, a: aRecords, expected_cname: hosting || target, expected_apex_ip: [...ours], hosting_name: hosting || null, ...(straight ? { straight_to_host: true } : {}) },
    ssl: { state: ssl.state, expires_at: ssl.expires_at },
  };
}

// ── the padlock watch (item 134, review findings 4 and 20) ──
// Home's thresholds (14 days, a day stuck) live with Home's list: agency/needs_you.ts.

/** Pure: what the daily watch records about the padlock, from one health check.
 *  `pendingSince` starts when the records are right but no padlock is on, and
 *  clears when it comes on (or the records go wrong again, which is the client's
 *  side, not stuck on ours). `reask` says to ask Netlify for it again. */
export function padlockAfterCheck(h: { health: string; ssl: { state: string; expires_at: string | null } | null }, prevPendingSince: string | null, nowIso: string) {
  const state = h.ssl ? h.ssl.state : null;
  const on = certIsOn(state);
  const waiting = h.health === 'ssl_pending';
  return {
    cert_state: state,
    cert_expires_at: on && h.ssl ? h.ssl.expires_at : null,
    cert_pending_since: waiting ? (prevPendingSince || nowIso) : null,
    reask: waiting,
  };
}

// ── "Connected" means the domain shows OUR site, and both names work (item 134,
//    review findings 3 and 5) ──────────────────────────────────────────────────
// Uptime used to call any normal answer "Connected", so a registrar's parking page,
// an old host or a caching proxy all read as healthy. Our own July incident was
// exactly that (docs/runbooks/DOMAIN-STALE-CACHE.md): "serves Netlify headers" is
// not "serves our deploy", and only comparing the page proves it. So once a day the
// home page at the domain is compared with the home page at the site's own hosting
// address, byte for byte, and both names (the bare name and "www.") are checked.
// Builder item 309: so the hosting address keeps answering with the page itself. Forwarded to the
// domain, it would be compared with itself, and a parking page would pass as our latest site.

export type Serving = 'latest' | 'old_copy' | 'other' | 'unreachable';

/** Pure: what the domain is showing, from the two fetches. */
export function classifyServing(d: { ok: boolean; server: string; hash: string | null }, origin: { ok: boolean; hash: string | null }): Serving | null {
  if (!origin.ok || !origin.hash) return null;            // our own copy didn't answer: nothing to compare with
  if (!d.ok || !d.hash) return 'unreachable';
  if (d.hash === origin.hash) return 'latest';
  return /netlify/i.test(d.server) ? 'old_copy' : 'other';  // Netlify, but not this deploy (another project, a cache); or someone else entirely
}

/** Pure: the other name of the pair, or null for a sub-name that has no "www." twin.
 *  `registered` is the registered name the lookup found (lib/rdap.ts), when known. */
export function twinName(domain: string, registered?: string | null): string | null {
  const d = String(domain || '').toLowerCase();
  if (d.startsWith('www.')) return d.slice(4);
  const reg = String(registered || '').toLowerCase();
  if (reg) return d === reg ? 'www.' + d : null;       // a sub-name (shop.example.com) has no "www." twin
  return d.split('.').length === 2 ? 'www.' + d : null;  // not looked up yet: only a plain two-part name is surely registered
}

/** One name's records test. Builder item 465: `via` says a name whose records don't point here
 *  reaches the site all the same, because its own page is our latest one: through a proxy in
 *  front ('proxy': someone other than the host answered), or by a record the lookup can't see
 *  behind ('page': the host answered, as with a flattened record). */
export interface NameCheck { name: string; points: boolean; leftovers: string[]; via?: 'proxy' | 'page'; unsure?: true }   // unsure: item 677, a look-up failed, so nobody can say where it points
export interface CheckLine { key: string; ok: boolean; words: string; unsure?: true }   // unsure: item 677, nobody could look it up, so it isn't a fault
/** What one name's own page showed, compared with ours, and who answered the name (the Server
 *  header of its first answer, before any redirect). */
export interface PageSeen { serving: Serving | null; server: string }

/** Pure: builder item 465 (full review of Nov 29, 2026, back office finding 4). Behind a proxy
 *  such as Cloudflare's, a name's records are the proxy's addresses, so the records test fails
 *  for good, though the name shows our latest page. A name whose own page matches ours points
 *  here: through a proxy when someone other than the host answered it. The "www." twin's page
 *  is compared too, so it is rescued the same way (item 265 rescued the main name only). */
export function namesReached(names: readonly NameCheck[], pages: Readonly<Record<string, PageSeen | null | undefined>>): NameCheck[] {
  return names.map((n) => {
    if (n.points) return n;
    const seen = pages[String(n.name || '').toLowerCase()];
    if (!seen || seen.serving !== 'latest') return n;
    return { ...n, points: true, via: /netlify/i.test(seen.server) ? 'page' as const : 'proxy' as const };
  });
}

/** Pure: builder item 465. The records test (domainHealth) after the pages were compared: when
 *  the main name's records failed but its own page is our latest one (namesReached), it points
 *  here, through a proxy or not, and the padlock decides the rest, as for any domain. */
export function healthReached<H extends { custom_domain: string | null; health: string; message: string; dns: Record<string, unknown> | null; ssl: { state: string } | null }>(h: H, names: readonly NameCheck[]): H {
  if (!h || h.health !== 'dns_pending' || !h.custom_domain) return h;
  const main = names.find((n) => String(n.name || '').toLowerCase() === String(h.custom_domain).toLowerCase());
  if (!main || !main.points || !main.via) return h;
  const on = certIsOn(h.ssl ? h.ssl.state : null), proxy = main.via === 'proxy';
  const first = proxy ? `${h.custom_domain} points here through a proxy` : 'The records point at the site';
  return { ...h, health: on ? 'ok' : 'ssl_pending', message: on ? `${first}, and the padlock is on.` : `${first}. The padlock is being switched on. ${DOMAIN_WAIT}`,
    dns: h.dns ? { ...h.dns, ok: true, via: main.via } : h.dns } as H;
}

/** Pure: the checklist the sheet and the Domains page show, one line per thing. Item 265:
 *  when the domain is showing our latest page, that name points here whatever its records
 *  look like (a flattened record, a proxy in front), so its "points here" line passes. Item 465:
 *  each name's own page is compared (namesReached), the twin's ("www.") too, and a name reached
 *  through a proxy says so. Without that, the twin keeps its own records test. */
export function domainChecklist(i: { domain: string; names: NameCheck[]; padlockOn: boolean; padlockNames: string[]; serving: Serving | null; compared?: boolean; canonical?: string | null }): CheckLine[] {
  const out: CheckLine[] = [];
  const shownAt = (name: string) => i.serving === 'latest' && name.toLowerCase() === String(i.domain || '').toLowerCase();
  for (const n of i.names) {
    const points = n.points || shownAt(n.name);
    out.push({ key: `points:${n.name}`, ok: points, words: !points ? n.unsure ? `We couldn’t check where ${n.name} points just now` : `${n.name} doesn’t point here yet` : n.via === 'proxy' ? `${n.name} points here through a proxy` : `${n.name} points here`, ...(!points && n.unsure ? { unsure: true as const } : {}) });
    for (const ip of n.leftovers) out.push({ key: `leftover:${n.name}:${ip}`, ok: false, words: ip.includes(':') ? `An old IPv6 record is still on ${n.name}: delete the AAAA record ${ip} at the provider, or many phones reach the old site` : `An old record is still on ${n.name}: delete ${ip} at the provider` });
  }
  if (i.padlockOn) {
    const missing = i.names.filter((n) => (n.points || shownAt(n.name)) && i.padlockNames.length && !i.padlockNames.includes(n.name)).map((n) => n.name);
    out.push(missing.length
      ? { key: 'padlock', ok: false, words: `The padlock doesn’t cover ${missing.join(' or ')} yet` }
      : { key: 'padlock', ok: true, words: i.names.length > 1 ? 'The padlock covers both names' : 'The padlock is on' });
  } else out.push({ key: 'padlock', ok: false, words: 'The padlock isn’t on yet' });
  // Nov 12 review, finding 16: when our own copy of the page didn't answer there was nothing to
  // compare with, and the list used to pass without the comparison. Now that is a line of its own.
  if (i.serving === null && i.compared === false) out.push({ key: 'serving', ok: false, words: 'We couldn’t compare the page just now. Check again in a minute' });
  if (i.serving) out.push({ key: 'serving', ok: i.serving === 'latest', words: {
    latest: 'Showing your latest site',
    old_copy: 'Showing an old copy of the site (another hosting project or a cache is answering)',
    other: 'Showing something else (a parking page, an old host or a proxy)',
    unreachable: `${i.domain} didn’t answer just now`,
  }[i.serving] });
  // Builder item 523: the page at the domain names its own address for Google (the "real address"
  // link). Connecting a domain used to publish nothing, so the pages kept naming the built-in
  // address, and "Your website is live" went out all the same. Said only when the domain shows
  // our latest page and the page names an address.
  const named = canonicalHost(i.canonical);
  if (i.serving === 'latest' && named) {
    const ok = named === String(i.domain || '').toLowerCase();
    out.push({ key: 'address', ok, words: ok ? `Your pages give Google ${i.domain} as their address` : `Your pages still give Google ${named} as their address. Publish again and they give ${i.domain}` });
  }
  // Builder item 309: pages that went up before there was a domain name no host in that link (lib/built_in_address.ts)
  if (i.serving === 'latest' && /^\//.test(String(i.canonical || ''))) out.push({ key: 'address', ok: false, words: `Your pages went up before ${i.domain} was connected. Publish again and they give Google ${i.domain} as their address` });
  return out;
}
/** The host a page's "real address" link names, or null. Pure. */
export function canonicalHost(url: string | null | undefined): string | null {
  try { return url ? new URL(url).hostname.toLowerCase() : null; } catch { return null; }
}
/** The "real address" link a page names (<link rel="canonical">), from its HTML. Pure. */
export function canonicalOf(html: string): string | null {
  const tag = /<link\b[^>]*\brel=["']?canonical["']?[^>]*>/i.exec(String(html || '').slice(0, 300_000));
  return tag ? (/\bhref=["']([^"']+)["']/i.exec(tag[0])?.[1] || null) : null;
}
export const checklistOk = (lines: CheckLine[]) => lines.length > 0 && lines.every((l) => l.ok);

// `server` is who answered the page in the end; `by` (builder item 465) is who answered the name
// itself, its first hop: a proxy in front of "www." that passes on the host's redirect to the main
// name answers first, though the host answers the page.
async function pageHash(url: string): Promise<{ ok: boolean; server: string; by: string; hash: string | null; canonical?: string | null }> {
  const hops: string[] = [];
  try {
    // builder item 204: a typed domain is fetched through the guarded fetcher (no private or internal address, on any hop)
    const r = await guardedFetch(url, { signal: AbortSignal.timeout(8000), headers: { 'Cache-Control': 'no-cache', 'User-Agent': 'StudioOS-DomainCheck/1.0' } },
      { onHop: (res) => { hops.push(String(res.headers.get('server') || '')); } });
    const server = String(r.headers.get('server') || ''), by = hops.length ? hops[0] : server;
    if (!r.ok) { await r.body?.cancel().catch(() => {}); return { ok: false, server, by, hash: null }; }
    const buf = new Uint8Array(await r.arrayBuffer());
    const dig = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
    // builder item 523: the address the page names for Google
    const canonical = canonicalOf(new TextDecoder().decode(buf.subarray(0, 300_000)));
    return { ok: true, server, by, hash: Array.from(dig).map((b) => b.toString(16).padStart(2, '0')).join(''), canonical };
  } catch { return { ok: false, server: '', by: hops[0] || '', hash: null }; }
}

/** Builder item 465: what the page at one name shows, compared with the site's own copy at its
 *  hosting address, and who answered the name. Both go through the URL guard (pageHash). */
export async function pageSeenAt(name: string, target: string | null): Promise<PageSeen> {
  const [at, origin] = await Promise.all([pageHash(`https://${String(name).toLowerCase()}/`), target ? pageHash(`https://${target}/`) : Promise.resolve({ ok: false, server: '', by: '', hash: null })]);
  return { serving: classifyServing(at, origin), server: at.by };
}

/** Pure: one name's check, from its two lookups. An address lookup on a name that is a pointer
 *  answers with the pointer first and the addresses behind it after, so `aRecords` can hold a
 *  NAME ("www" pointing at the bare domain is how most providers set it up). That name used to
 *  be read as an old record: "delete x.com at the provider", and an owner who obeyed took www.
 *  offline (Nov 12 review, finding 17). Leftovers are real addresses only, and only on a name
 *  that holds its own records: behind a pointer the addresses belong to the name pointed at,
 *  which is checked on its own line. Item 265: `ourIps` is every address Netlify answers
 *  with today (netlifyAddresses); none of them is ever a leftover. */
// Builder item 364: an IPv6 record (AAAA) the old host left on a name that now points here sends
// many phone visitors, whose networks prefer IPv6, to the old site. It is a leftover like an old
// IPv4 one, unless it is one of Netlify's own (`ours6`: the load balancer's and the site's own
// netlify.app name's IPv6 addresses, looked up at check time).
export function nameCheckFrom(name: string, target: string | null, cnames: string[], aRecords: string[], ourIps: HostAddresses = NETLIFY_KNOWN_IPS, hosting = '', aaaa: string[] = [], ours6: HostAddresses = new Set<string>()): NameCheck {
  const viaCname = namesThisSite(cnames, target, hosting);   // builder item 550: or the site's hosting name
  const ours = aRecords.filter((ip) => ourIps.has(ip));
  const leftovers = cnames.length || !ours.length ? [] : [
    ...ourIps.short ? [] : aRecords.filter((ip) => IS_ADDRESS.test(ip) && !ourIps.has(ip)),   // item 677: on a short list it may be Netlify's own
    ...ours6.short ? [] : aaaa.map((ip) => String(ip).toLowerCase()).filter((ip) => ip.includes(':') && !ours6.has(ip)),   // item 364
  ];
  const points = viaCname || ours.length > 0;
  return { name, points, leftovers, ...(!points && ourIps.short && aRecords.some((ip) => IS_ADDRESS.test(ip)) ? { unsure: true as const } : {}) };
}
let addr6Cache: { at: number; target: string | null; set: HostAddresses } | null = null;
/** Netlify's own IPv6 addresses now (builder item 364), kept an hour like netlifyAddresses. A name
 *  may have none, so here only a look-up that failed makes the list short. */
export async function netlifyAddresses6(target: string | null): Promise<HostAddresses> {
  const now = Date.now();
  if (addr6Cache && now - addr6Cache.at < ADDR_CACHE_MS && (addr6Cache.target === target || !target)) return addr6Cache.set;
  const lists = await Promise.all([NETLIFY_APEX_NAME, ...(target ? [target] : [])].map((n) => dnsRecordsSure(n, 'AAAA')));
  const set: Set<string> & HostAddresses = new Set(lists.flatMap((l) => l || []).map((ip) => String(ip).toLowerCase()).filter((ip) => ip.includes(':')));
  if (lists.includes(null)) set.short = true;
  else addr6Cache = { at: now, target, set };
  return set;
}
export async function checkName(name: string, target: string | null, hosting = ''): Promise<NameCheck> {
  const [{ cnames, aRecords, failed }, ours, aaaa, ours6] = await Promise.all([lookupName(name), netlifyAddresses(target), dnsRecords(name, 'AAAA').catch(() => [] as string[]), netlifyAddresses6(target)]);
  const c = nameCheckFrom(name, target, cnames, aRecords, ours, hosting, aaaa, ours6);
  return failed && !c.points ? { ...c, unsure: true } : c;
}

/** The live checks for one hosted site: both names, the padlock's names, and what the domain shows.
 *  Builder item 465: the page is compared at each name whose records don't point here, the
 *  "www." twin's too (the main name's page is always compared: it is what the domain shows), and
 *  `names` comes back with the ones whose page matched ours marked as pointing here (namesReached). */
export async function domainTruth(site: { id?: string; custom_domain: string; netlify_site_id: string }, registered?: string | null, pre: DomainRead = {}) {
  const nf = 'nf' in pre ? pre.nf : await getSite(site.netlify_site_id);
  const target = nf && nf.ok && nf.site ? nf.site.default_domain.toLowerCase() : null;
  const main = site.custom_domain.toLowerCase();
  const twin = twinName(site.custom_domain, registered);
  const hosting = pre.names ? '' : await hostingNameReady(site.id);
  const checked = pre.names || await Promise.all([main, ...(twin ? [twin] : [])].map((n) => checkName(n, target, hosting)));
  const ssl = ('ssl' in pre ? pre.ssl : await sslStatus(site.netlify_site_id)) || { ok: false, state: 'unknown', expires_at: null };
  const looked = [main, ...checked.filter((c) => !c.points && String(c.name || '').toLowerCase() !== main).map((c) => String(c.name).toLowerCase())];
  const [seen, atOrigin] = await Promise.all([Promise.all(looked.map((n) => pageHash(`https://${n}/`))), target ? pageHash(`https://${target}/`) : Promise.resolve({ ok: false, server: '', by: '', hash: null })]);
  const pages: Record<string, PageSeen> = {};
  looked.forEach((n, i) => { pages[n] = { serving: classifyServing(seen[i], atOrigin), server: seen[i].by }; });
  const serving = pages[main].serving;
  const names = namesReached(checked, pages);
  const lines = domainChecklist({ domain: site.custom_domain, names, padlockOn: certIsOn(ssl.state), padlockNames: ssl.domains || [], serving, compared: serving !== null, canonical: seen[0]?.canonical ?? null });
  return { serving, checklist: lines, all_ok: checklistOk(lines), names };
}
