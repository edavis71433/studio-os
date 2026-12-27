// ── Reading a page's tags, whoever wrote them (builder item 957) ──
// Our own pages write every tag one way. A website made elsewhere has its own order, its own quotes and other
// attributes in between (<meta content='…' name="description">), and was told it had no description, no address
// and no share picture. These read a tag by its attributes, so a page is told so only when it has none.
// Pure: for the checks (evidence/providers.ts, optimization/providers.ts) and the move check (monitor/readiness.ts).

const INSIDE = `((?:[^>"']|"[^"]*"|'[^']*')*)`;   // what a tag holds: a ">" in quotes doesn't end it
const attributes = (inside: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const m of inside.matchAll(/([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) out[m[1].toLowerCase()] ??= (m[2] ?? m[3] ?? m[4] ?? '').trim();
  return out;
};
const uncommented = (html: string): string => html.replace(/<!--[\s\S]*?-->/g, '');
const tagsOf = (html: string, name: string) => [...uncommented(html).matchAll(new RegExp(`<${name}\\b${INSIDE}>`, 'gi'))].map((m) => attributes(m[1]));

/** The page's title; null when it has none. */
export const pageTitle = (html: string): string | null => new RegExp(`<title\\b${INSIDE}>([^<]*)</title>`, 'i').exec(uncommented(html))?.[2].trim() ?? null;

/** What a <meta> says under this name (or, for sharing, this property); null when the page has no such tag. */
export function metaSays(html: string, key: string): string | null {
  const said = tagsOf(html, 'meta').filter((a) => [a.name, a.property].some((n) => n?.toLowerCase() === key)).map((a) => a.content || '');
  return said.find(Boolean) ?? said[0] ?? null;
}

/** Has the page a <link> of this kind that leads somewhere? "shortcut icon" is an icon too. */
export const hasLink = (html: string, rel: string): boolean => tagsOf(html, 'link').some((a) => !!a.href && (a.rel || '').toLowerCase().split(/\s+/).includes(rel));

/** The page's data for search engines, block by block, as written. */
export const linkedData = (html: string): string[] =>
  [...html.matchAll(new RegExp(`<script\\b${INSIDE}>([\\s\\S]*?)</script>`, 'gi'))].filter((m) => attributes(m[1]).type?.toLowerCase() === 'application/ld+json').map((m) => m[2]);
