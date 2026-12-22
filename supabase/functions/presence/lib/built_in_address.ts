// ── A site with no domain of its own waits for Google (builder item 309) ─────
// Until a real domain is connected a site answers at its built-in address, presence-<12 hex>.netlify.app (lib/site.ts
// hostedName). Its pages there ask search engines to leave them out, and its sitemap isn't offered to them.
//
// The rule above all: a site on its own domain is never told noindex. A published page is a fixed file, the host serves
// the same files at every address, and its _headers file can't name one (rules go by path only). So nothing the publish
// writes may say noindex: it would follow the site onto a domain connected later. Instead each page loads one small
// script of the site's own (never an inline one: the site's content rule, lib/site_csp.ts), which adds the noindex only
// where the page is read at exactly this site's built-in address. Google reads a noindex added by a script
// (developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics, "Use robots meta tags
// carefully"); a search engine that runs no scripts may still list the built-in address, as before.
//
// The "real address" link had the same trap one step away: a page that went up before the domain named the built-in
// address as the original, so on the domain it would send Google to a page that asks to be left out. Until there is a
// domain the link names no host: the original is the address the page is read at.
//
// Once a domain is connected the site goes up again with it (routes/publish.ts republishForAddress) and none of this is
// in its files: the pages name the domain, the sitemap is offered, and there is no script that could say noindex.
import type { FileMap } from './render_types.ts';

const BUILT_IN = /^https:\/\/(presence-[0-9a-f]{12}\.netlify\.app)$/;

/** The script for one site: at its own built-in address, and nowhere else, the page says noindex (once: a page that
 *  says it already is left as it is). Pure. */
export const waitScript = (host: string): string =>
  `(function(){if(location.hostname!==${JSON.stringify(host)})return;var D=document,m=D.querySelectorAll('meta[name="robots"]'),i;for(i=0;i<m.length;i++)if(/noindex/i.test(m[i].content))return;m=D.createElement("meta");m.name="robots";m.content="noindex";D.head.appendChild(m)})();\n`;

/** The drawn site naming no host as its original, and offering no sitemap: each page is its own original wherever it is
 *  read. `baseUrl` is its built-in address; any other is given back as it came, so a site on its own domain is never
 *  touched. The hand-over pack takes this alone: a leaving client puts those pages on a domain of their own. Pure. */
export function withoutHost(files: FileMap, baseUrl: string): FileMap {
  if (!BUILT_IN.test(baseUrl)) return files;
  const out: FileMap = {};
  for (const [name, body] of Object.entries(files)) {
    if (typeof body !== 'string') out[name] = body;
    else if (name.endsWith('.html')) out[name] = body.replace(`<link rel="canonical" href="${baseUrl}/`, '<link rel="canonical" href="/');
    else if (name === 'robots.txt') out[name] = body.replace(/\n*^Sitemap:.*$/gim, '');
    else out[name] = body;
  }
  return out;
}

/** The site as it goes up while it has no domain of its own (the caller says so, waitsForDomain): naming no host, and
 *  each page asking to be left out of search at the built-in address. Pure. */
export function waitForDomain(files: FileMap, baseUrl: string): FileMap {
  const host = BUILT_IN.exec(baseUrl)?.[1];
  if (!host) return files;
  const js = waitScript(host), path = `assets/no-domain-${fnv1a(js)}.js`, tag = `<script src="/${path}" defer></script>`;
  const out = withoutHost(files, baseUrl);
  for (const [name, body] of Object.entries(out)) if (typeof body === 'string' && name.endsWith('.html')) out[name] = body.replace('</head>', () => `${tag}\n</head>`);
  out[path] = js;
  return out;
}

// named by what it holds, like the site's other files under /assets/ (kept a year by browsers)
function fnv1a(s: string): string {
  let h = 0xcbf29ce484222325n;
  for (const b of new TextEncoder().encode(s)) h = BigInt.asUintN(64, (h ^ BigInt(b)) * 0x100000001b3n);
  return h.toString(16).padStart(16, '0');
}
