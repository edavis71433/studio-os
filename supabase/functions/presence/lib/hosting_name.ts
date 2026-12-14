// ── The hosting name: a client's www points at a name on the studio's domain (builder item 550) ──
// Eric, Nov 30. A client's domain pointed straight at the host, so if the hosting account were lost
// or suspended, every client would have to change records at their own domain company before their
// site came back. From the first connection, a client's www (or the one sub-name a site lives on)
// points at the site's hosting name instead: <presence-xxxx>.<HOSTING_DOMAIN>, a name on the studio's
// own domain. Moving every site to another host is then one action on the studio's side: attach the
// domains there, and Studio OS rewrites each hosting name's record to the new host.
//
// No wildcard, ever (the coordinator's check, Dec 6): a host such as Netlify gives a name nobody
// holds to whichever account attaches it first, so "*.sites" pointing at the host would let a
// stranger serve a page under the studio's name. Instead HOSTING_DOMAIN is its own zone, handed to
// the studio's records service (Route 53, the same one the records screen runs), and each name
// exists only while a site holds it: claimed first on the site's own host, so nobody else can
// attach it, then its one record written; released in the opposite order, its record first.
//
// Off until HOSTING_DOMAIN is set and the records service runs that zone (Eric's steps). A site whose
// name couldn't be claimed keeps today's records, www straight at the host's own name, so nothing
// ever points at a name that doesn't answer. The root of a domain (example.com without www) can't
// point at a name with a plain record, so it keeps the host's address; where the client's domain
// company offers an ALIAS or ANAME record, it can point at the hosting name too (the Domain sheet
// says so).
import { hostedName } from './site.ts';
import { getSite, setDomainAliases } from './netlify.ts';
import { findHostedZone } from './route53.ts';
import { readReservedJson, writeReservedJson, RESERVED_NAMES } from './reserved_store.ts';
import { applyRecords, removeRecord, dnsWriteActive } from '../platform/managed_dns.ts';

/** A plain host name: labels of letters, digits and hyphens, two or more of them. */
const HOST_RE = /^(?=.{4,190}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const plain = (h: unknown): string => String(h ?? '').trim().toLowerCase().replace(/\.$/, '');

/** The studio's hosting zone (sites.example.com), or '' when it is off or isn't a host name.
 *  A leading "*." and a final dot, if typed, are dropped: the zone is a name, never a wildcard. */
export function hostingZone(raw: string = Deno.env.get('HOSTING_DOMAIN') || ''): string {
  const z = plain(raw).replace(/^\*\./, '');
  return HOST_RE.test(z) ? z : '';
}

/** One site's hosting name (presence-1a2b3c4d5e6f.sites.example.com), or '' when it is off. */
export function hostingNameFor(siteId: string | null | undefined, zone: string = hostingZone()): string {
  return zone && siteId ? `${hostedName(String(siteId))}.${zone}` : '';
}

/** What a client's www, or the one sub-name a site lives on, is pointed at: the site's hosting
 *  name once it is ready (hostingNameReady), else the host's own name (presence-xxxx.netlify.app). */
export function connectTarget(ready: string | null | undefined, hostName: string | null): string | null {
  return ready || hostName;
}

/** Does any of these CNAME answers name this site, by its host's own name or its hosting name? */
export function namesThisSite(cnames: readonly string[], ...targets: Array<string | null | undefined>): boolean {
  const want = new Set(targets.map(plain).filter(Boolean));
  return want.size > 0 && cnames.some((c) => want.has(plain(c)));
}

const lc = (h: unknown) => String(h ?? '').trim().toLowerCase().replace(/\.$/, '');
interface HostingState { name?: string; target?: string; at?: string }

/** The site's hosting name once it is ready (held on its host, its record written), else ''. */
export async function hostingNameReady(siteId: string | null | undefined): Promise<string> {
  const want = hostingNameFor(siteId);
  if (!want) return '';
  const st = await readReservedJson(String(siteId), RESERVED_NAMES.hostingName).catch(() => null) as HostingState | null;
  return st && lc(st.name) === want ? want : '';
}

/** Make the site's hosting name ready: held on the site's own host FIRST, so no other account can
 *  attach it, and only then its one record in the studio's zone, pointing at the site's own host
 *  name. Anything that doesn't go takes back what it did and answers '' (the site keeps today's
 *  records). Each connect looks at the hold and the record themselves, never only at what the
 *  site remembers, and adds just what is missing: a remembered name can be out of date, such as
 *  one brought back with a site's rows from a daily copy (item 614) after the name was let go. */
export async function claimHostingName(site: { id: string; netlify_site_id?: string | null }, hostName: string | null, by = 'studio'): Promise<string> {
  const zone = hostingZone(), name = hostingNameFor(site.id, zone);
  if (!name || !hostName || !site.netlify_site_id || !dnsWriteActive()) return '';
  const z = await findHostedZone(zone).catch(() => null);
  if (!z || !z.ok || !z.zone) return '';
  const nf = await getSite(site.netlify_site_id).catch(() => null);
  if (!nf || !nf.ok || !nf.site) return '';
  const had = (nf.site.domain_aliases || []).map(lc);
  const added = !had.includes(name);
  if (added) {
    const a = await setDomainAliases(site.netlify_site_id, [...had, name]).catch(() => ({ ok: false }));
    if (!(a as { ok?: boolean }).ok) return '';
  }
  const w = await applyRecords(z.zone.id, [{ type: 'CNAME', name, value: lc(hostName), ttl: 300 }], `Studio OS hosting name for ${site.id}`);
  if (!w.ok) { if (added) await setDomainAliases(site.netlify_site_id, had).catch(() => null); return ''; }
  await writeReservedJson(site.id, RESERVED_NAMES.hostingName, { name, target: lc(hostName), at: new Date().toISOString() }, by);
  return name;
}

/** Round eight, review 06 #3: a domain connected while hosting names were off, or on a bad minute
 *  (Route 53 or the host said no once), was left pointing straight at the host for good: the name
 *  was claimed only when the domain was attached. The daily domain round (commerce/lifecycle.ts
 *  checkOneDomain) asks here again, once a day. The name it holds is then the one the Domain sheet
 *  shows (dns.expected_cname) and asks for (lib/domain_health.ts). '' when hosting names are off,
 *  the site has no domain or no host, or it still couldn't. */
export async function claimHostingNameLater(site: { id: string; custom_domain?: string | null; netlify_site_id?: string | null }, hostName: string | null): Promise<string> {
  if (!site.custom_domain || !site.netlify_site_id || !hostName || !hostingNameFor(site.id) || !dnsWriteActive()) return '';
  const ready = await hostingNameReady(site.id).catch(() => '');
  if (ready) return ready;
  return await claimHostingName(site, hostName, 'domain-watch').catch(() => '');
}

/** Let the site's hosting name go: its record FIRST, then its hold on the host, so the name never
 *  answers while nobody holds it. True when there is nothing left of it; false when its record
 *  couldn't go, and then the hold stays too, and whoever asked (a hosting takedown) waits. */
export async function releaseHostingName(site: { id: string; netlify_site_id?: string | null }, by = 'studio'): Promise<boolean> {
  const st = await readReservedJson(site.id, RESERVED_NAMES.hostingName).catch(() => null) as HostingState | null;
  const name = lc(st?.name);
  if (!name) return true;
  if (!dnsWriteActive()) return false;
  const z = await findHostedZone(name.split('.').slice(1).join('.')).catch(() => null);
  if (!z || !z.ok) return false;
  if (z.zone) {
    const r = await removeRecord(z.zone.id, { type: 'CNAME', name, value: lc(st?.target) }, 'Studio OS hosting name released');
    if (!r.ok) return false;
  }
  if (site.netlify_site_id) {
    const nf = await getSite(site.netlify_site_id).catch(() => null);
    if (nf && nf.ok && nf.site) {
      const left = (nf.site.domain_aliases || []).filter((a) => lc(a) !== name);
      if (left.length !== (nf.site.domain_aliases || []).length) await setDomainAliases(site.netlify_site_id, left).catch(() => null);
    }
  }
  await writeReservedJson(site.id, RESERVED_NAMES.hostingName, null, by);
  return true;
}

/** Builder item 671 (review 06 #3): for Website health, the same fact the Domain sheet says
 *  (lib/domain_health.ts): the domain's records point at the host's own name, not at the site's
 *  name on the studio's domain, so the studio couldn't move the site without the client. Null
 *  when they don't, when no hosting name is ready, or when a read fails (nothing is said then).
 *  `lookup` answers the domain's CNAME targets; `ready` the site's hosting name. */
export async function straightToHost(site: { id: string; custom_domain: string | null }, deps: { ready?: (id: string) => Promise<string>; lookup?: (name: string) => Promise<{ cnames: string[] }> } = {}): Promise<{ name: string; host: string } | null> {
  if (!site.custom_domain) return null;
  try {
    const ready = await (deps.ready || hostingNameReady)(site.id);
    if (!ready) return null;
    const look = deps.lookup || (async (n: string) => (await import('./domain_health.ts')).lookupName(n));
    const cnames = ((await look(site.custom_domain)).cnames || []).map((c) => String(c).toLowerCase().replace(/\.$/, ''));
    const host = cnames.find((c) => /\.netlify\.app$/.test(c));
    return host && !cnames.includes(ready.toLowerCase()) ? { name: ready, host } : null;
  } catch { return null; }
}
