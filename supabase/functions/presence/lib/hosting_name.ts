// ── The hosting name: a client's www points at a name on the studio's domain (builder item 550) ──
// Eric, Nov 30. A client's domain pointed straight at the host, so if the hosting account were lost
// or suspended, every client would have to change records at their own domain company before their
// site came back. From the first connection, a client's www (or the one sub-name a site lives on)
// points at the site's hosting name instead: <presence-xxxx>.<HOSTING_DOMAIN>, a name on the studio's
// own domain. Those names all point at the host through ONE wildcard record the studio keeps at its
// own domain company (*.<HOSTING_DOMAIN>, to the host's edge). The host still serves each client by
// the name the visitor asked for, so nothing else changes. Moving every site to another host is
// then one change on the studio's side: attach the domains there, then point that one record at it.
//
// Off until HOSTING_DOMAIN is set (Eric's step, once the wildcard record answers): the records a
// client is given stay as they were, www straight at the host's own name. The root of a domain
// (example.com without www) can't point at a name with a plain record, so it keeps the host's
// address; where the client's domain company offers an ALIAS or ANAME record, it can point at the
// hosting name too (the Domain sheet says so). Pure apart from reading the setting.
import { hostedName } from './site.ts';

/** A plain host name: labels of letters, digits and hyphens, two or more of them. */
const HOST_RE = /^(?=.{4,190}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const plain = (h: unknown): string => String(h ?? '').trim().toLowerCase().replace(/\.$/, '');

/** The studio's hosting zone (sites.example.com), or '' when it is off or isn't a host name.
 *  A leading "*." from the wildcard record, as typed, is dropped. */
export function hostingZone(raw: string = Deno.env.get('HOSTING_DOMAIN') || ''): string {
  const z = plain(raw).replace(/^\*\./, '');
  return HOST_RE.test(z) ? z : '';
}

/** One site's hosting name (presence-1a2b3c4d5e6f.sites.example.com), or '' when it is off. */
export function hostingNameFor(siteId: string | null | undefined, zone: string = hostingZone()): string {
  return zone && siteId ? `${hostedName(String(siteId))}.${zone}` : '';
}

/** What a client's www, or the one sub-name a site lives on, is pointed at: the site's hosting
 *  name when it is on, else the host's own name for the site (presence-xxxx.netlify.app). */
export function connectTarget(siteId: string | null | undefined, hostName: string | null, zone: string = hostingZone()): string | null {
  return hostingNameFor(siteId, zone) || hostName;
}

/** Does any of these CNAME answers name this site, by its host's own name or its hosting name? */
export function namesThisSite(cnames: readonly string[], ...targets: Array<string | null | undefined>): boolean {
  const want = new Set(targets.map(plain).filter(Boolean));
  return want.size > 0 && cnames.some((c) => want.has(plain(c)));
}
