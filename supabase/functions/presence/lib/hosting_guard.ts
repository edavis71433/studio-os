// ── Builder item 534: hosting is never deleted under a domain that still points at it ─────
// Four clean-ups delete a site's hosting: the Trash after 90 days (ops/site_trash.ts), a
// lapsed account's wind-down (commerce/lifecycle.ts), an account deletion (commerce/
// deletion.ts) and the operator's "deleting" state (routes/admin.ts). None looked at whether
// the client's domain still pointed at the hosting. A domain left pointing at deleted hosting
// shows the host's error page, and the host lets another account take a name that points at
// it and isn't in use, so a stranger could put their own page on a past client's domain
// (whole-product check of Nov 29 2026, gap 7). Now each clean-up asks here first, and while
// the domain still points here the hosting stays and the clean-up tries again on its next run.
//
// "Points here": either name of the pair (the domain and its "www." twin) has a CNAME to this
// site's own host address, or an A record to the host's addresses; or the daily domain check
// last saw this site's own page there (domain_serving 'latest', which covers a domain behind a
// proxy). A lookup that fails can't say no, so it holds: never delete on a guess.
import { getSite } from './netlify.ts';
import { netlifyAddresses, twinName } from './domain_health.ts';
import { hostingNameReady, hostingZone, namesThisSite } from './hosting_name.ts';   // builder item 550

export interface HostingHold {
  /** true: keep the hosting; the domain points here, or it couldn't be told */
  held: boolean;
  why: 'points' | 'unknown' | null;
  domain: string | null;
  /** the names that point here */
  names: string[];
}

const DOH = 'https://dns.google/resolve';
/** A DNS answer that tells a failed lookup from an empty one: null when it couldn't be read. */
export async function dnsAnswer(name: string, type: 'A' | 'CNAME', fetchImpl: typeof fetch = fetch): Promise<string[] | null> {
  try {
    const r = await fetchImpl(`${DOH}?name=${encodeURIComponent(name)}&type=${type}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const j = await r.json();
    // 0 = an answer (or none of this type), 3 = the name doesn't exist; anything else is a failure
    if (j.Status !== 0 && j.Status !== 3) return null;
    return Array.isArray(j.Answer) ? j.Answer.map((a: { data?: unknown }) => String(a.data || '').replace(/\.$/, '').toLowerCase()) : [];
  } catch { return null; }
}

/** Pure: does one name point at this hosting? `target` is the site's own host address
 *  (presence-xxxx.netlify.app), null when it couldn't be read; `hostIps` the host's addresses.
 *  A CNAME to some other host address isn't ours, unless ours couldn't be read. */
export function namePointsHere(cnames: readonly string[], aRecords: readonly string[], target: string | null, hostIps: ReadonlySet<string>, hosting = ''): 'yes' | 'no' | 'unknown' {
  // builder item 550: a name pointed at the site's hosting name is the studio's to move, whichever
  // host answers for it right now, so the hosting it reaches is never taken from under it
  if (namesThisSite(cnames, target, hosting)) return 'yes';
  if (aRecords.some((ip) => hostIps.has(ip))) return 'yes';
  if (!target && cnames.some((c) => c.endsWith('.netlify.app'))) return 'unknown';
  return 'no';
}

/** May this site's hosting be deleted? Not while its own domain points at it (see above).
 *  A site with no domain of its own has nothing pointing at it but its built-in address,
 *  which goes with the hosting. Never throws.
 *  Round eight, review L06 #4: every name the host holds for the site is looked at, a forwarding
 *  domain too (builder item 553: the client's old name, kept on the host as an alias). Only the
 *  main domain and its www twin were, so a client who moved the main domain away but left the old
 *  name pointing here had the hosting deleted under it: the gap item 534 was written to close. A
 *  host that can't be read can't say which names it holds, so the hosting stays for a day. */
export async function domainStillPointsHere(site: { id?: string; custom_domain?: string | null; netlify_site_id?: string | null; domain_serving?: string | null; domain_registered_name?: string | null }, fetchImpl: typeof fetch = fetch): Promise<HostingHold> {
  const clean = (v: unknown) => String(v || '').trim().toLowerCase().replace(/\.$/, '');
  const domain = clean(site.custom_domain);
  try {
    // the daily check saw this site's own page at the domain: it points here, through a proxy or not
    if (domain && site.domain_serving === 'latest') return { held: true, why: 'points', domain, names: [domain] };
    const nf = site.netlify_site_id ? await getSite(site.netlify_site_id).catch(() => null) : null;
    // the host's 404 is an answer: the hosting is already gone, and it holds no names (a deletion,
    // the Trash purge and the wind-down then finish, as they did before round eight)
    const gone = !!nf && !nf.ok && nf.status === 404;
    const hostRead = gone || !!(nf && nf.ok && nf.site);
    const target = hostRead && !gone ? String(nf!.site!.default_domain || '').toLowerCase() || null : null;
    const hosting = await hostingNameReady(site.id);   // builder item 550
    // the host's own names for the site go with the hosting: its built-in address, and its hosting name on the studio's domain
    const zone = hostingZone();
    const ours = (n: string) => n === hosting || n.endsWith('.netlify.app') || (!!zone && n.endsWith('.' + zone));
    const aliases = hostRead && !gone ? ((nf!.site as { domain_aliases?: unknown }).domain_aliases as unknown[] || []).map(clean).filter((a) => a && !ours(a)) : [];
    const names = [...new Set([domain, domain ? twinName(domain, site.domain_registered_name || null) : null, ...aliases].filter((x): x is string => !!x))];
    if (!names.length) return site.netlify_site_id && !hostRead ? { held: true, why: 'unknown', domain: null, names: [] } : { held: false, why: null, domain: null, names: [] };
    const ips = await netlifyAddresses(target).catch(() => new Set<string>());
    const here: string[] = [];
    let unknown = site.netlify_site_id ? !hostRead : false;
    for (const name of names) {
      const [cn, a] = await Promise.all([dnsAnswer(name, 'CNAME', fetchImpl), dnsAnswer(name, 'A', fetchImpl)]);
      if (cn === null || a === null) { unknown = true; continue; }
      const p = namePointsHere(cn, a, target, ips, hosting);
      if (p === 'yes') here.push(name); else if (p === 'unknown') unknown = true;
    }
    if (here.length) return { held: true, why: 'points', domain: here.includes(domain) ? domain : here[0], names: here };
    if (unknown) return { held: true, why: 'unknown', domain: domain || null, names: [] };
    return { held: false, why: null, domain: domain || null, names: [] };
  } catch {
    return { held: true, why: 'unknown', domain: domain || null, names: [] };
  }
}

/** Pure: the sentence for a studio when hosting stays. */
export function heldWords(h: HostingHold): string {
  if (h.held && !h.domain) return 'Its hosting stays for now: we couldn’t read which domains its host holds for it, and it’s never removed on a guess. We’ll look again tomorrow.';
  if (!h.held || !h.domain) return '';
  return h.why === 'points'
    ? `Its hosting stays while ${h.domain} still points here, so nobody else can take the domain. Ask the owner to point it to their new host, or remove the domain from the site.`
    : `Its hosting stays for now: we couldn’t check where ${h.domain} points, and it’s never removed on a guess. We’ll look again tomorrow.`;
}
