// ── What every published page shares beyond its template's look (builder items 288, 293, 294, 306, Nov 2026 review) ──
// The eight templates draw one shell (lib/template_kit.ts); these are the rules and the few
// lines of script that shell carries on every site, whatever the template:
//   · item 288: the phone menu. Under 721px the header is a slim bar, the business name and a
//     Menu button, and the menu's links and the search box sit in a sheet that opens under it.
//     A dropdown opens on a tap. The button says whether the sheet is open (aria-expanded),
//     Escape closes it and puts the keyboard back on the button, and with scripts off the whole
//     menu simply shows, as it did before. On a wider screen nothing here changes the layout:
//     the sheet is display:contents, so the links keep their place in the header row.
//   · item 294: a jump to a spot on the page (a menu link to a section, the skip link, a button
//     to a form, closing a photo opened large) lands under the stuck header. The script measures
//     the header and the page scrolls to leave room for it (scroll-padding-top); a header that
//     scrolls away leaves none.
//   · item 293: the welcome photo takes a shape, 16:9 on wide screens and 4:3 on a phone, cropped
//     around the focal point the owner set (template_kit draws the point).
//   · item 306: on a phone, the small links a thumb must hit (phone numbers, email, the footer's
//     Privacy and Accessibility, the sign-up box's tick, "All updates") are 44px tall.
//   · item 430: a business name long enough to wrap keeps the phone bar at about 60px: the name
//     is a little smaller there (its own box, .brand-name, in template_kit). Builder item 828 (live
//     check, Dec 21): it was also held to two lines, which cut a longer name off; it now takes the
//     lines it needs
//   · item 968: beside Call and Menu a phone 320 wide left the name about 70px, so an ordinary one ("Two Brothers
//     Landscaping") took four lines with a word cut in two. There the two buttons are a little narrower and the name a
//     little smaller. A site named by its web address has the narrower buttons on any phone (LONG_NAME_CSS).
//   · item 462: the sheet closes on any link tapped in it (a link to a part of the same page
//     included), reaches no lower than the phone bar's top, dims the page behind it, and a tap
//     on the dimmed page only closes it; the page the visitor is on is marked in it. Turned
//     sideways, every .wrap keeps clear of the camera island (the pages draw under it, as
//     viewport-fit=cover asks, for the phone bar's foot), by a see-through edge as wide as the
//     phone's own safe area, so coloured bands still reach the screen's edges.
//   · onceStyles: a page that holds two forms carries the forms' style once.
//   · item 473: a link with no style of its own takes the look's darker accent, never the browser's
//     blue (zero weight: every rule a template or a section gives its links still wins); the built-in
//     pages (About, FAQ, Contact, the services list) give their heading and words room, as sections do.
//   · item 476: "words over a light photo" washed the whole photo to fog under 72% white. The shade now sits
//     behind the words only, fading out across the photo (on a phone, where the words fill the width, a
//     band behind them), and the line under the name is in the page's ink, not grey (Eric picked this,
//     version A, beside a frosted panel and the dark veil: reports/sites-polish-dec-6/veil/).
//   · item 469: on a phone, a Call button beside Menu and a Call row at the top of the sheet,
//     whenever the business has a number to dial (template_kit draws them, and leaves them out
//     when the owner turns the style setting call_button off). Both are plain links, so they
//     work with scripts off; on a wider screen neither shows.
//   · item 470: the menu folds whenever the header's row doesn't fit, not only on a phone. A site's
//     own fold width is worked out when it is drawn (template_kit's foldWidth, from the name, the
//     links and the template's type sizes), so the first paint and the editor's canvas already
//     fold; on the visitor's screen the script then measures the row, and where it still doesn't
//     fit (another font, a wider one) it raises that width to where it does. A dropdown opens on a
//     tap on any screen without a mouse, folded or not.
// This file imports nothing, so a browser spec can draw a page with it and reach only this file.

export const MENU_BREAK = 720;   // px: at this width and under, the menu always folds (a phone)
/** Builder item 470: a fold width that means "always", for a row too long for the widest page. */
export const FOLD_ALWAYS = 99999;

/** The Menu button in the header's bar. Its icon is drawn here (no outside file); the words
 *  stay beside it, since an unlabelled ☰ is the thing people miss. */
export function menuButtonHtml(): string {
  return `<button class="menu-btn" type="button" aria-expanded="false" aria-controls="site-menu">`
    + `<svg class="mb-open" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>`
    + `<svg class="mb-close" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`
    + `<span>Menu</span></button>`;
}

/** Item 469: the phone header's Call button, drawn in the site's own button style (.btn) beside
 *  Menu, and the Call row at the top of the sheet. `tel` is the number to dial and `shown` the
 *  number as the owner wrote it, both already made safe by the caller. */
export function callButtonHtml(tel: string): string {
  return `<a class="btn call-btn" href="tel:${tel}">Call</a>`;
}
export function menuCallHtml(tel: string, shown: string): string {
  return `<li class="menu-call"><a href="tel:${tel}">Call ${shown}</a></li>`;
}

/** The first-paint rules for the phone menu, in every page's head beside the template's own, so a
 *  phone never paints the whole menu before the stylesheet arrives. The Call button's rules live
 *  only here (item 469), above the template's own button rules: every page carries them. So do the
 *  Menu button's (item 968): the stylesheet, which comes after, adds only what is not here. */
export function shellCritical(fold = MENU_BREAK): string {
  return `.menu-btn{display:none}.site-menu{display:contents}header.site .call-btn,.menu-call{display:none}@media (max-width:${fold}px){.site-menu{display:none}.menu-btn{display:inline-flex;align-items:center;gap:8px;min-height:44px;min-width:44px;padding:0 14px;border:1px solid var(--line,#ddd);border-radius:999px;background:transparent;color:inherit;font:inherit;font-weight:600}header.site .call-btn{display:inline-flex;align-items:center;min-height:44px;margin-left:auto;padding:0 16px}}`;
}
export const SHELL_CRITICAL = shellCritical();

/** With scripts off, the menu shows whole, as it always did, and the button goes. */
export function shellNoscript(fold = MENU_BREAK): string {
  return `<noscript><style>@media (max-width:${fold}px){.site-menu{display:block;position:static;box-shadow:none;max-height:none;padding:0 0 10px}.menu-btn{display:none}.site-menu nav.primary ul.subnav{display:block}}</style></noscript>`;
}
export const SHELL_NOSCRIPT = shellNoscript();

// Item 968: the phone header's two buttons a little narrower and nearer, so the name beside them has about 25px more.
const TIGHT_HEADER = 'header.site .nav{gap:8px}header.site .call-btn,.menu-btn{padding:0 10px;gap:6px}';

// (the rules below are explained at the top of this file; no comments ride to the site)
// Builder item 981: --dds-ring is what the ring round the keyboard's place is drawn in (each template names its own);
// the welcome photo and the cookie question are dark, with white words.
// Item 470: .dds-row is the script's measuring pose, the header's row unwrapped for a moment so its
// full width can be read (never painted: it is taken off in the same moment).
export function shellCss(fold = MENU_BREAK): string {
  return `
html{scroll-padding-top:calc(var(--hdr-h,72px) + 12px)}
.dds-row,.dds-row nav.primary ul{flex-wrap:nowrap!important}.dds-row .brand{white-space:nowrap;flex-shrink:0}
.hero-img img{aspect-ratio:16/9;object-fit:cover}
@media (max-width:640px){.hero-img img{aspect-ratio:4/3}}
.hero-photo{position:relative;isolation:isolate;overflow:hidden;min-height:min(72vh,640px);display:flex;align-items:center}
.hero-photo .hero-bg{position:absolute;inset:0;z-index:-2}
.hero-photo .hero-bg picture,.hero-photo .hero-bg img{width:100%;height:100%;object-fit:cover;display:block}
.hero-photo::before{content:"";position:absolute;inset:0;z-index:-1;background:rgba(12,10,16,.55)}
.hero-photo .hero-copy{width:100%}
.hero-photo.veil-dark,.hero-photo.veil-dark h1,.hero-photo.veil-dark .tagline{color:#fff}
.hero-photo.veil-dark .kicker{color:#fff;background:rgba(255,255,255,.16)}
.hero-photo.veil-dark .btn.ghost{color:#fff;border-color:rgba(255,255,255,.75);background:transparent}
.hero-photo.veil-dark .hp-title,.hero-photo.veil-dark .hp-contact a{color:#fff}
@media (max-width:640px){.hero-photo{min-height:min(60vh,520px)}}
.brand[style] .brandlogo{height:var(--logo-h)}
.brand-logo-only .brandlogo{margin-right:0}
.hero-photo.veil-dark,#presence-consent{--dds-ring:#fff}
.sitesearch:focus-within{outline:2px solid var(--dds-ring,var(--accent,#333));outline-offset:2px}
:where(a:not([class])){color:var(--accent-dark,var(--accent))}
body{overflow-wrap:break-word}.hero,.annbar,.post-cats,.post-text,.post-author,.post-more,.search-hit,.item{overflow-wrap:anywhere}
.built>h1{margin:0 0 .45em}.built>p,.built>.prose{margin:0 0 1em}.built>h2{margin:1.6em 0 .5em}
:where(.wrap){border:0 solid transparent;border-width:0 env(safe-area-inset-right) 0 env(safe-area-inset-left)}:where(.wrap .wrap){border-width:0}
@media (max-width:${fold}px){
html{--hdr-h:64px}
header.site .nav{position:relative;flex-direction:row;flex-wrap:nowrap;align-items:center;justify-content:space-between;gap:12px;padding-top:8px;padding-bottom:8px}
header.site .brand{font-size:1.05rem;line-height:1.2;min-height:44px;display:inline-flex;align-items:center;min-width:0}
.site-menu,header.site .brand-name{overflow-wrap:anywhere}
header.site .brand[style] .brandlogo{height:min(var(--logo-h),44px)}
.menu-btn{font-size:.95rem;cursor:pointer;flex:none}
.menu-btn .mb-close{display:none}
.menu-btn[aria-expanded="true"] .mb-open{display:none}
.menu-btn[aria-expanded="true"] .mb-close{display:block}
.site-menu{display:none;position:absolute;left:0;right:0;top:100%;background:var(--card,var(--paper,#fff));border-bottom:1px solid var(--line,#ddd);box-shadow:0 0 0 100vmax rgba(0,0,0,.4);clip-path:inset(0 -100vmax -100vmax);padding:8px 16px 18px;max-height:calc(100vh - 72px);overflow:auto;z-index:30;text-align:left}
.site-menu.open{display:block}
.site-menu nav.primary ul{display:flex;flex-direction:column;gap:0;padding:0;justify-content:flex-start}
.site-menu nav.primary a{display:flex;align-items:center;justify-content:space-between;min-height:48px;padding:10px 8px;font-size:1.02rem;border-radius:10px;border-bottom:0}
.site-menu [aria-current]{font-weight:700;text-decoration:underline 2px var(--accent);text-underline-offset:6px}
.site-menu .menu-call{display:block}.site-menu .menu-call a{font-weight:700;color:var(--accent-dark,var(--accent))}
.site-menu nav.primary ul.subnav{display:none;position:static;box-shadow:none;border:0;padding:0 0 6px 18px;min-width:0;background:transparent}
.site-menu nav.primary li.has-sub.open>ul.subnav,.site-menu nav.primary li.has-sub:focus-within>ul.subnav{display:block}
.site-menu nav.primary li.has-sub.open>a .sub-caret{transform:rotate(180deg)}
.site-menu .sitesearch{max-width:none;margin:10px 0 0;min-height:44px}
}
@media (max-width:345px){${TIGHT_HEADER}header.site .brand{font-size:.95rem}}
@media (max-width:${MENU_BREAK}px){
a[href^="tel:"],a[href^="mailto:"],.strip a,.credit a,.post-more a,footer.site .cols a,.map-dir a,.annbar a{display:inline-flex;align-items:center;min-height:44px}
.nl-form .nl-consent label{min-height:44px;align-items:center}
.nl-form .nl-consent input{width:22px;height:22px;margin:0 2px 0 0}
}
@media print{.menu-btn{display:none}.site-menu{display:block;position:static;box-shadow:none}}`;
}
export const SHELL_CSS = shellCss();
/** Builder item 968: for a name with a word longer than words are (cellWords in lib/head_fit.ts marks where it may wrap), which took
 *  three or four lines beside Call and Menu. Rides only on a site with such a name (lib/template_kit.ts). */
export const LONG_NAME_CSS = `\n@media (max-width:430px){${TIGHT_HEADER}}`;

/** Builder item 1264: a logo, a name, Call and Menu in one row leave the name what is over. On an ordinary phone that was 42px
 *  beside a wide logo: the name stood letter by letter in sixteen lines and the bar covered half the screen. `stackAt` is the
 *  screen's width at and under which the name needs more than two lines beside the logo (0: it always has the room); from there
 *  down `stackCss` puts it under the logo in small letters, where it has all that Call and Menu leave. Worked out from the
 *  site's own name, font and logo, as the menu's fold is. `two`: what the name needs on two lines, in ems (lib/head_fit.ts
 *  nameWidth); `logo`: its width on a phone; `edge`: the page's margin. Pure. */
const CALL = 80, MENU = 104, GAPS = 24, BESIDE = 12, PHONE_REM = 1.05 * 16;
export function stackAt(name: { two: number }, o: { logo: number; call: boolean; edge: number; scale?: number }): number {
  if (!o.logo || !name.two) return 0;
  const box = name.two * PHONE_REM * (o.scale && o.scale > 0 ? o.scale : 1);
  const need = Math.ceil(2 * o.edge + (o.call ? CALL : 0) + MENU + (o.call ? GAPS : GAPS / 2) + o.logo + BESIDE + box);
  return need <= 320 ? 0 : Math.min(need, 560);
}
export const stackCss = (at: number): string => at ? `\n@media (max-width:${at}px){${TIGHT_HEADER}header.site .brand{flex-direction:column;align-items:flex-start;justify-content:center;gap:3px}`
  + 'header.site .brand:not(.brand-logo-only) .brandlogo{height:min(var(--logo-h,32px),32px);max-width:100%;object-fit:contain;object-position:left;margin-right:0}header.site .brand-name{font-size:.8rem;line-height:1.2}}' : '';

/** Builder item 476: "Words over a light photo" (hero_layout 'photo-light'): a soft-edged shade behind the
 *  words only, in the look's page colour, with every word on it in the page's ink. Eric's version A. It
 *  was a fade from the left edge that ran out before a long name did, and Atelier and Editorial centre
 *  their words, so the right half and the second button sat on the bare photo (live checks, Dec 21). As
 *  wide as the words, it reads on any photo and leaves the rest of the photo clear. Its rules ride only
 *  on a site drawn with that opening (lib/template_kit.ts), so every other page stays as light as before. */
export const HERO_LIGHT_CSS = `
.hero-photo.veil-light::before{background:none}
.hero-photo.veil-light .hl-words{display:inline-block;vertical-align:top;max-width:100%}
.hero-photo.veil-light .hero-copy{container-type:inline-size}.hero-photo.veil-light .hl-words h1{container-type:normal!important;min-width:min(100cqw,var(--e))!important}
.hero-photo.veil-light :is(.hl-words,.hc-words){position:relative;z-index:0}
.hero-photo.veil-light :is(.hl-words,.hc-words)::before{content:"";position:absolute;inset:-72px -96px;z-index:-1;border-radius:96px;background:var(--paper,var(--cream,#fff));opacity:.86;filter:blur(38px)}
.hero-photo.veil-light :is(.tagline,.kicker){color:var(--ink,#1c2430)}
.hero-photo.veil-light .btn.ghost{color:var(--ink,#1c2430);border-color:var(--ink,#1c2430);background:var(--paper,var(--cream,#fff))}
.hero-photo.veil-light .hero-card{position:relative;z-index:1}`;

// The header's height, for the page's jumps; the sheet; a dropdown that opens on a tap.
// Tiny and first-party: the site's own content rule names it by its fingerprint (lib/site_csp.ts).
// Item 462: fit() holds the sheet between its own top and the phone bar's (the bar is 0 tall where
// it isn't shown), on opening and on every resize, as a phone's address bar comes and goes. A tap on
// the dimmed page closes the sheet and goes no further (caught before the page's own handlers),
// except on the phone bar, which isn't dimmed. A link tapped in the sheet closes it, unless the tap
// only opened a dropdown.
// Item 470: room() finds the rules that fold the menu once (the page's first-paint rules and the
// stylesheet's: the ones naming .site-menu under a max-width), and while the menu isn't folded it
// measures the row unwrapped (.dds-row); a row wider than its room raises those rules' width to
// where it fits, so the menu folds. It runs on load, on every resize and once the fonts are in, and
// only ever raises: the width drawn into the page is where the row was worked out not to fit.
// Folded is read from the Menu button being shown. Without a mouse (hover:none), a dropdown opens on a
// tap in the row too, a second tap follows its link, and a tap elsewhere closes it.
export const MENU_JS = '(function(){var D=document,r=D.documentElement,h=D.querySelector("header.site"),b=h&&h.querySelector(".menu-btn"),m=h&&h.querySelector(".site-menu"),n=h&&h.querySelector(".nav"),F=[],i,j,R;'
  + 'for(i=0;i<D.styleSheets.length;i++)try{R=D.styleSheets[i].cssRules;for(j=0;j<R.length;j++)if(R[j].media&&/max-width/.test(R[j].media.mediaText)&&R[j].cssText.indexOf(".site-menu")>0)F.push(R[j])}catch(e){}'
  + 'function fo(){return!!b&&b.offsetWidth>0}'
  + 'function room(){if(!n||!F.length||fo())return;var u=n.querySelector("ul"),o;n.classList.add("dds-row");o=Math.max(n.scrollWidth-n.clientWidth,u?u.scrollWidth-u.clientWidth:0);n.classList.remove("dds-row");if(o>1)F.forEach(function(x){x.media.mediaText="(max-width:"+Math.ceil(innerWidth+o+8)+"px)"})}'
  + 'function fit(){if(m){var f=D.querySelector(".dds-phonebar");m.style.maxHeight=Math.max(120,innerHeight-m.getBoundingClientRect().top-(f?f.offsetHeight:0))+"px"}}'
  + 'function size(){room();var p=h?getComputedStyle(h).position:"";r.style.setProperty("--hdr-h",(h&&(p==="sticky"||p==="fixed")?h.offsetHeight:0)+"px");fit()}size();addEventListener("resize",size);if(D.fonts)D.fonts.ready.then(size);'
  + 'if(!b||!m)return;var hv=matchMedia("(hover:hover)");'
  + 'function set(on){m.classList.toggle("open",on);b.setAttribute("aria-expanded",on?"true":"false");if(on){h.classList.remove("dds-hdr-off");fit()}}'
  + 'function shut(t){[].forEach.call(m.querySelectorAll("li.open"),function(l){if(!l.contains(t)){l.classList.remove("open");l.firstChild.setAttribute("aria-expanded","false")}})}'
  + 'b.addEventListener("click",function(){set(!m.classList.contains("open"))});'
  + 'D.addEventListener("keydown",function(e){if(e.key==="Escape"&&m.classList.contains("open")){set(false);b.focus()}});'
  + 'D.addEventListener("click",function(e){var t=e.target;if(m.classList.contains("open")&&!h.contains(t)){set(false);if(!(t.closest&&t.closest(".dds-phonebar"))){e.preventDefault();e.stopPropagation()}}else if(!fo())shut(t)},true);'
  + 'addEventListener("resize",function(){if(!fo()){set(false);shut()}});'
  + 'm.addEventListener("click",function(e){var k=fo();if(!e.target.closest||!k&&hv.matches)return;var a=e.target.closest("li.has-sub>a");if(a&&m.contains(a)){var li=a.parentNode,open=li.classList.contains("open");if(a.getAttribute("role")==="button"||!open){e.preventDefault();if(!k)shut(li);li.classList.toggle("open",!open);a.setAttribute("aria-expanded",open?"false":"true");return}}if(k&&e.target.closest("a"))set(false)});'
  + 'm.addEventListener("keydown",function(e){var t=e.target;if((e.key==="Enter"||e.key===" ")&&t&&t.matches&&t.matches("li.has-sub>a[role=button]")){e.preventDefault();t.click()}})})();';

/** A style a page already carries is drawn once: two forms on one page brought the forms' 3 kB
 *  style twice. The first copy holds for the whole page; a <noscript> style is never touched.
 *  Pure. */
export function onceStyles(html: string): string {
  const seen = new Set<string>();
  return html.replace(/(?<!<noscript>)<style>([\s\S]*?)<\/style>/g, (all, css: string) => (seen.has(css) ? '' : (seen.add(css), all)));
}
