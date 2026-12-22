// ── Which business a web address is (sales item 354, review Dec 13) ─────────────────────
// Many small businesses give Google a Facebook, Instagram, Yelp or Linktree page as their
// website. Every such page shares one host, so "same host, same business" made every other
// Facebook-page business read "already saved" once one was kept, and Save skipped them without
// a word. On a shared host the page (host and path) is the business; such a page is also no
// website of their own, the warmest kind of lead.

/** Hosts where many businesses each have a page. A subdomain of one counts too. */
export const SHARED_HOSTS: readonly string[] = [
  'facebook.com', 'fb.com', 'instagram.com', 'yelp.com', 'linktr.ee', 'sites.google.com', 'google.com',
  'g.page', 'goo.gl', 'nextdoor.com', 'tiktok.com', 'x.com', 'twitter.com', 'linkedin.com', 'squareup.com',
  'yellowpages.com', 'angi.com', 'thumbtack.com', 'houzz.com', 'bbb.org', 'tripadvisor.com', 'mapquest.com',
];
const hostOf = (u: unknown): string => { try { return new URL(String(u)).hostname.toLowerCase().replace(/^(www|m|mobile|web)\./, ''); } catch { return ''; } };

/** Is this address a page on a shared host (not a website of the business's own)? Pure. */
export function onSharedHost(u: unknown): boolean {
  const h = hostOf(u);
  return !!h && SHARED_HOSTS.some((s) => h === s || h.endsWith(`.${s}`));
}

/** The key that says two addresses are the same business: the host, or on a shared host the host
 *  and the page's path (lower case, no trailing slash). '' when it isn't an address. Pure. */
export function businessKey(u: unknown): string {
  const h = hostOf(u);
  if (!h) return '';
  if (!onSharedHost(u)) return h;
  let path = ''; try { path = new URL(String(u)).pathname.toLowerCase().replace(/\/+$/, ''); } catch { path = ''; }
  return `${h}${path}`;
}

/** The page an address opens: its host and path, and what picks the page after "?" (never where the click came from).
 *  Two businesses can share a host nobody listed above (an ordering or booking site), so an address on its own says
 *  "the same business" only when the page is the same (review 2 of Prospects, 10). '' when it isn't an address. Pure. */
export function pageKey(u: unknown): string {
  let x: URL; try { x = new URL(String(u)); } catch { return ''; }
  const asks = [...x.searchParams].filter(([k]) => !/^(?:utm_|y_source|ref$|source$|src$|hl$|fbclid|gclid|gad_|mc_)/i.test(k)).map(([k, v]) => `${k}=${v}`).sort().join('&').toLowerCase();
  return `${hostOf(u)}${x.pathname.toLowerCase().replace(/\/(?:index|default|home)\.(?:html?|php|aspx?)$/, '').replace(/\/+$/, '')}${asks ? `?${asks}` : ''}`;
}

const core = (n: unknown) => ` ${String(n ?? '').normalize('NFKD').replace(/\p{M}|['\u2018\u2019]/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter((w) => w && !/^(?:the|and|inc|llc|ltd|co|corp|company)$/.test(w)).join(' ')} `;
/** Is this address already on the list for the same business? The same page, or the same host under a name that holds
 *  the other ("Old Diner" and "The Old Diner Co"): Joe's and Bob's pages on one ordering site are two businesses. Pure. */
export function savedAlready(kept: { business_name?: unknown; website?: unknown }[], name: unknown, website: unknown): boolean {
  const page = pageKey(website), host = businessKey(website), n = core(name);
  return !!page && kept.some((k) => pageKey(k.website) === page || (businessKey(k.website) === host && n.trim() !== '' && core(k.business_name).trim() !== '' && (n.includes(core(k.business_name)) || core(k.business_name).includes(n))));
}
