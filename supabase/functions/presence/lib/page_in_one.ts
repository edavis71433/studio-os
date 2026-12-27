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

// ── What a press does in a draft ──
// Builder item 918: a draft has nothing behind it, so a form can't be sent, a search has nothing to look in and
// a file isn't there. On a private link Send went to the app's own page, and the draft was gone with everything
// typed; in the frames the press did nothing. Now such a press stops, and one line beside it says why, for the
// next few seconds or until the next press. A form is stopped at the press: a frame that may not send forms
// never says one was sent, and nobody is asked to fill in a form that goes nowhere. (Chrome doesn't close a
// pop-up by its × in such a frame either, so that is done here.)
//
// Builder item 879: a frame drawn from text has no address of its own (about:srcdoc), and its links are read
// against the app's: a gallery photo, whose link is "#g-1", would load the app inside the frame, where the app
// refuses to be shown. So a "#…" link moves the page itself, in place, as it does on the published site (and
// adds no step to the app's Back button). The zoom view's own links are written out in full first, because the
// site's script follows them from the keyboard and a swipe too.
const pressJs = (links: string, start = ''): string => '(function(){var D=document,A="about:srcdoc",F=location.href.indexOf(A)===0,N,R,T,'
  + 'W=D.currentScript.hasAttribute("data-live")?"This works once it\u2019s on your live site.":"This works once your site is live.";'
  + 'function hush(){clearTimeout(T);if(N)N.remove();N=0}'
  // under what was pressed (R, where it stood: a phone's menu shuts at the press), or over it when there's no
  // room, never off the screen or on the line at the foot; inside a pop-up, which covers the page; and it stays
  // put with a header or a pop-up that stays put, where the page moves under it
  + 'function say(t){hush();var p=t.closest("dialog[open]"),b=D.getElementById("presence-preview-badge"),w=D.documentElement.clientWidth,end=b?b.getBoundingClientRect().top:innerHeight,s="absolute",x=t,m,y;'
  + 'for(;x;x=x.parentElement)if(/fixed|sticky/.test(getComputedStyle(x).position))s="fixed";'
  + 'N=D.createElement("div");N.setAttribute("role","alert");N.textContent=W;N.style.cssText="position:"+s+";left:0;top:0;z-index:2147483647;box-sizing:border-box;width:max-content;max-width:min(320px,calc(100vw - 24px));margin:0;padding:9px 14px;border:1px solid rgba(255,255,255,.5);border-radius:8px;background:#3a2470;color:#fff;font:600 14px/1.4 system-ui,-apple-system,\'Segoe UI\',sans-serif;text-align:left";'
  + '(p||D.body).appendChild(N);m=N.getBoundingClientRect();y=R.bottom+8;if(y+m.height+8>end)y=R.top-8-m.height;'
  + 'N.style.left=Math.max(12,Math.min(R.left,w-12-m.width))-m.left+"px";N.style.top=Math.max(8,Math.min(y,end-8-m.height))-m.top+"px";T=setTimeout(hush,8000)}'
  + 'if(F){[].forEach.call(D.querySelectorAll(".lb a[href^=\'#\']"),function(a){a.setAttribute("href",A+a.getAttribute("href"))});' + start + '}'
  + 'D.addEventListener("click",function(e){hush();var t=e.target.closest&&e.target.closest("a,button,input");R=t&&t.getBoundingClientRect()},true);'
  + 'D.addEventListener("keydown",function(e){var t=e.target;if(e.key!=="Enter"||e.defaultPrevented||e.isComposing||t.tagName!=="INPUT"||!t.form||/^(submit|button|reset|image|file|checkbox|radio)$/.test(t.type))return;e.preventDefault();R=t.getBoundingClientRect();say(t)});'
  + 'D.addEventListener("submit",function(e){var f=e.target;if(f.getAttribute("method")==="dialog")return;e.preventDefault();if(!N){R=f.getBoundingClientRect();say(f)}},true);'
  + 'D.addEventListener("click",function(e){var t=!e.defaultPrevented&&e.target.closest&&e.target.closest("a[href],button,input"),f=t&&t.form,h;if(!t)return;'
  + 'if(f){if(t.type!=="submit"&&t.type!=="image")return;e.preventDefault();if(f.getAttribute("method")==="dialog")f.closest("dialog").close();else say(t);return}'
  + 'h=t.getAttribute("href");if(h===null)return;if(h.indexOf(A)===0)h=h.slice(A.length);if(/^\\/(?!\\/)[^?#]*\\./.test(h)){e.preventDefault();return say(t)}'
  + links + '})})();';
const JUMP = 'if(F&&h.charAt(0)==="#"){e.preventDefault();location.replace(A+h)}';
/** A private link: the page's links are written for the tab it opens in (linksInside). Builder item 1118: a photo or a
 *  document offered as a download has an address of its own for ten minutes (lib/preview_env.ts signPreviewImages), so
 *  the line above that looks for a file of the site's own doesn't see it, and the press put the bare photo in the
 *  draft's place. It opens in a tab of its own, as it does in Preview. */
const PAGE_PRESSES = pressJs('if(t.hasAttribute("download")){e.preventDefault();window.open(h,"_blank","noopener")}');
/** Preview and Look: the page's other links are the app's to follow (presence-core.js loadPreview). */
const FRAME_PRESSES = pressJs(JUMP);
/** The portal: a link to another page of the draft asks the portal to turn to it (routes/client_drafts.ts
 *  DRAFT_NAV), one that leaves the draft says it can't yet, and one that opens a form opens it here, because
 *  the site's own few lines for that aren't among the two scripts that may run. A frame opened at a part of its
 *  page is named after the part (client.html openDraftFull). */
const SEALED_PRESSES = pressJs('if(!F)return;if(h.indexOf("#dds-draft-page=")===0){e.preventDefault();parent.postMessage({ddsDraftPage:h.slice(16)},"*");return}'
  + 'if(h.charAt(0)!=="#"){e.preventDefault();return say(t)}'
  + 'if(h.indexOf("#form-")===0){var d=D.getElementById(h.slice(1)),p=D.getElementById("presence-"+h.slice(1));if(d||p){e.preventDefault();if(!d)p.scrollIntoView();else if(!d.open)d.showModal();return}}'
  + JUMP, 'if(name)location.replace(A+"#"+name)');
const pressesFor = (use: PageUse): string => (use === 'page' ? PAGE_PRESSES : use === 'frame' ? FRAME_PRESSES : use === 'sealed' ? SEALED_PRESSES : '');

/** A drawn page's links to the site's own pages, as the place that shows the draft can follow them: `nav`, then
 *  the page's path. `page` is the page they are on. Builder item 918: a link to a part of a page
 *  ("/our-work/#prices") left the draft, because only a bare page's was rewritten; the part goes along now, and a
 *  part of the page being read is a jump down it. A file ("/files/0a1b.pdf") was taken for a page, and saved as
 *  one: an address with a dot in it isn't a page's, so it stays as it is, and the lines above answer the press.
 *  Pure. */
export function linksInside(html: string, nav: string, page = '/'): string {
  const bare = (path: string) => path.replace(/^\/+|\/+$/g, ''), here = bare(page);
  return html.replace(/href="\/(?!\/)([^"#?]*)(?:\?[^"#]*)?(#[^"]*)?"/g, (whole, path: string, part = '') => {
    if (path.includes('.')) return whole;
    if (part && bare(path) === here) return `href="${part}"`;
    return `href="${nav}${nav.startsWith('#') ? encodeURIComponent(`/${path}${part}`) : encodeURIComponent(`/${path}`) + part}"`;   // the portal's is one "#…" already
  });
}

/** One drawn page with its own two files written into it, and the lines above that answer a press. The scripts go
 *  last in the page, where a deferred file would have run. `live`: the site has been published, so what can't
 *  work here does there (lib/site_live.ts publishedOnce). Pure. */
export function pageInOne(html: string, files: FileMap, use: PageUse, live = false): string {
  const css = ownFile(files, 'css'), js = ownFile(files, 'js');
  let out = html;
  // functions, not strings: a "$&" in the developer's own CSS or in a script goes in as written (review Dec 13, L08 #5)
  if (css) out = out.replace(/<link rel="stylesheet" href="[^"]*">/, () => `<style>${files[css]}</style>`);
  const tag = js ? `<script src="/${js}" defer></script>` : '';
  const end = (add: string) => { const at = out.lastIndexOf('</body>'); out = at < 0 ? out + add : out.slice(0, at) + add + out.slice(at); };
  if (tag && out.includes(tag)) {
    out = out.replace(tag, '');
    if (use !== 'picture') end(`<script>${asWritten(String(files[js]))}</script>`);
  }
  if (pressesFor(use)) end(`<script${live ? ' data-live' : ''}>${pressesFor(use)}</script>`);
  return out;
}

async function fingerprint(text: string): Promise<string> {
  let s = ''; for (const b of new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))) s += String.fromCharCode(b);
  return btoa(s);
}
/** The portal's page, finished: a rule at the very top of it that lets two scripts run, each named by its
 *  fingerprint: the site's own, and the lines above that answer a press. Everything else on the page stays
 *  off, as it always was in the portal: no form is sent, no visit counted, and nothing slipped into the page
 *  can run. A page may carry a rule of its own (lib/render.ts PUBLISHED_CSP): the browser holds it to both. */
export async function onlyItsOwnScripts(html: string, files: FileMap): Promise<string> {
  const js = ownFile(files, 'js');
  const named = await Promise.all([...(js ? [asWritten(String(files[js]))] : []), SEALED_PRESSES].map(fingerprint));
  const rule = `<meta http-equiv="Content-Security-Policy" content="script-src ${named.map((n) => `'sha256-${n}'`).join(' ')}; object-src 'none'; base-uri 'none'; form-action 'none'">`;
  return /<head\b[^>]*>/i.test(html) ? html.replace(/<head\b[^>]*>/i, (head) => head + rule) : rule + html;
}
