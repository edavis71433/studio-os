// ── The forwards a site goes by, and the pages at their addresses (builder item 963) ─────────
// The host answers a forward before any page at its address: every one is written forced (lib/template_kit.ts). So one left
// where a page is now, because its old page was renamed and a new one was made there, would hide that page. It waits instead:
// it is kept, and in force again when the page is gone. Every version of a site is built through this (lib/serializer.ts), so
// it holds however a page came to its address: made, renamed, brought in, put back, or moved by the kind of business. Pure.
import { companionKind } from './page_access.ts';

/** The most forwards a site keeps. The check before a publish holds to it, and so does everything that adds one. */
export const REDIRECT_CAP = 500;

/** The addresses of a site's own pages: its page of what it offers (`offeringPath`, lib/industry_vocab.ts siteVocab) and each
 *  page somebody made. A private page is at none, nor is one whose sections show on About or Contact. */
export function pageAddresses(pages: unknown, offeringPath: string): string[] {
  const own = (Array.isArray(pages) ? pages : []) as Array<{ slug?: string; access?: string; serves?: string } | null>;
  return [offeringPath, ...own.filter((p) => p?.slug && p.access !== 'private' && !companionKind(p)).map((p) => `/${p!.slug}/`)];
}

const at = (d: unknown) => Date.parse(String(d ?? '')) || 0;
/** `rows` without the ones that wait. `pages` are the site's pageAddresses. `posts` are its updates: one takes its address when
 *  it is written or published, whichever is later, so a forward made after that was made on purpose and stays. A forward with a
 *  "?" part and a folder rule answer other addresses than a page's own, so they never wait. One that leads to another forward's
 *  address goes straight to where that one leads: two can meet like that once the page between them is gone, and the site must
 *  still publish. One that goes round in a circle leads nobody anywhere, so it is left out while it does: two updates that
 *  aren't out yet and trade addresses leave two like that, and one of them waits as soon as its update is out. */
export function forwardsInForce<T extends { from_path: string; to_path: string; created_at?: string | null }>(rows: T[], pages: Iterable<string>, posts: Array<{ slug?: string | null; created_at?: string | null; published_at?: string | null }> = []): T[] {
  const there = new Set(pages);
  const since = new Map(posts.map((p) => [`/updates/${p.slug}/`, Math.max(at(p.created_at), at(p.published_at))]));
  const on = rows.filter((r) => {
    const path = String(r.from_path).replace(/\/?$/, '/'), made = at(r.created_at);
    return !there.has(path) && !(made && made < (since.get(path) ?? 0));
  });
  const next = new Map(on.map((r) => [r.from_path, r.to_path]));
  return on.flatMap((r) => {
    let to = r.to_path;
    for (const been = new Set([r.from_path]); next.has(to); to = next.get(to)!) { if (been.has(to)) return []; been.add(to); }   // round in a circle
    return [to === r.to_path ? r : { ...r, to_path: to }];
  });
}
