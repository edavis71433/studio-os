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
