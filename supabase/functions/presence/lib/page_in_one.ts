// ── One page that stands on its own (builder item 879) ───────────────────────
// A published page links two files of its own: its stylesheet, and the site's script (lib/template_kit.ts
// SITE_JS: the phone menu, the gallery's zoom view, the slideshow's arrows, the footer's year). A look at a
// draft hands over one page with nothing beside it, so both have to be written into the page. Five places
// wrote the styles in, each with its own two lines, and none of them wrote the script: the page asked the
// app's address for /assets/site-….js, got a 404, and Menu, the gallery and the slideshow did nothing in the
// app's Preview or on the link a client opens on their phone. This is the one place that does it now
// (tests/presence/draft_scripts_879_test.mjs holds that no other file does), and a caller says what its page
// is for.
//
// Only the site's own two files go in. The script a site with no domain carries (lib/built_in_address.ts,
// assets/no-domain-….js) is about a published site's address, and is never part of a draft.
//
// This file imports nothing, so a browser spec can draw a page with it and the server's start stays as light.
type FileMap = Record<string, string | Uint8Array>;

/** What a page is for:
 *  · `page`: a private link. The page is written into a tab, with an address of its own (draft.html).
 *  · `frame`: the app's Preview and Look, a frame with no address of its own and no way to the app.
 *  · `sealed`: the client portal's full-size draft, the same kind of frame, where onlyItsOwnScripts below
 *    keeps every other script on the page off.
 *  · `picture`: a thumbnail or a sample, which runs nothing. */
export type PageUse = 'page' | 'frame' | 'sealed' | 'picture';

/** The site's own stylesheet or script, by its name in the drawn files. */
const ownFile = (files: FileMap, kind: 'css' | 'js'): string => Object.keys(files).find((k) => k.startsWith('assets/site-') && k.endsWith(`.${kind}`)) || '';

/** A script's words as they can stand inside <script>…</script>: an end tag or a comment mark in one of its
 *  strings has its "<" spelled \x3C, the same character to the script and nothing at all to the browser reading
 *  the page. Anything else goes in as written. */
const asWritten = (js: string): string => js.replace(/<(?=!--|\/?script)/gi, '\\x3C');

// A frame drawn from text has no address of its own (about:srcdoc), and its links are read against the app's:
// a gallery photo, whose link is "#g-1", would load the app inside the frame, where the app refuses to be
// shown. So a "#…" link moves the page itself, in place, as it does on the published site (and adds no step to
// the app's Back button). The zoom view's own links are written out in full first, because the site's script
// follows them from the keyboard and a swipe too.
const linksJs = (rest: string): string => '(function(){var A="about:srcdoc";if(location.href.indexOf(A)!==0)return;'
  + '[].forEach.call(document.querySelectorAll(".lb a[href^=\'#\']"),function(a){a.setAttribute("href",A+a.getAttribute("href"))});'
  + 'document.addEventListener("click",function(e){var a=!e.defaultPrevented&&e.target.closest&&e.target.closest("a[href]");if(!a)return;'
  + 'var h=a.getAttribute("href");if(h.indexOf(A)===0)h=h.slice(A.length);' + rest
  + 'if(h.charAt(0)==="#"){e.preventDefault();location.replace(A+h)}})})();';
/** Preview and Look: the page's other links are the app's to follow (presence-core.js loadPreview). */
const FRAME_LINKS = linksJs('');
/** The portal: a link to another page of the draft asks the portal to turn to it (routes/client_drafts.ts
 *  DRAFT_NAV), and a link that leaves the draft does nothing. */
const SEALED_LINKS = linksJs('if(h.indexOf("#dds-draft-page=")===0){e.preventDefault();parent.postMessage({ddsDraftPage:h.slice(16)},"*");return}if(h.charAt(0)!=="#"){e.preventDefault();return}');
const linksFor = (use: PageUse): string => (use === 'frame' ? FRAME_LINKS : use === 'sealed' ? SEALED_LINKS : '');

/** One drawn page with its own two files written into it. The script goes last in the page, where a deferred
 *  file would have run. Pure. */
export function pageInOne(html: string, files: FileMap, use: PageUse): string {
  const css = ownFile(files, 'css'), js = ownFile(files, 'js');
  let out = html;
  // functions, not strings: a "$&" in the developer's own CSS or in a script goes in as written (review Dec 13, L08 #5)
  if (css) out = out.replace(/<link rel="stylesheet" href="[^"]*">/, () => `<style>${files[css]}</style>`);
  const tag = js ? `<script src="/${js}" defer></script>` : '';
  const links = linksFor(use) && `<script>${linksFor(use)}</script>`;
  const end = (add: string) => { const at = out.lastIndexOf('</body>'); out = at < 0 ? out + add : out.slice(0, at) + add + out.slice(at); };
  if (tag && out.includes(tag)) {
    out = out.replace(tag, '');
    if (use !== 'picture') end(`<script>${asWritten(String(files[js]))}</script>`);
  }
  if (links) end(links);
  return out;
}

async function fingerprint(text: string): Promise<string> {
  let s = ''; for (const b of new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))) s += String.fromCharCode(b);
  return btoa(s);
}
/** The portal's page, finished: a rule at the very top of it that lets two scripts run, each named by its
 *  fingerprint: the site's own, and the lines above that follow its links. Everything else on the page stays
 *  off, as it always was in the portal: no form is sent, no visit counted, and nothing slipped into the page
 *  can run. A page may carry a rule of its own (lib/render.ts PUBLISHED_CSP): the browser holds it to both. */
export async function onlyItsOwnScripts(html: string, files: FileMap): Promise<string> {
  const js = ownFile(files, 'js');
  const named = await Promise.all([...(js ? [asWritten(String(files[js]))] : []), SEALED_LINKS].map(fingerprint));
  const rule = `<meta http-equiv="Content-Security-Policy" content="script-src ${named.map((n) => `'sha256-${n}'`).join(' ')}; object-src 'none'; base-uri 'none'; form-action 'none'">`;
  return /<head\b[^>]*>/i.test(html) ? html.replace(/<head\b[^>]*>/i, (head) => head + rule) : rule + html;
}
