// ── Motion on the live site (builder list items 158 and 302, Nov 2026) ─────────
// One picker in Styles. "Gentle" (item 158) fades each section after the first up a little as it
// scrolls into view. Item 302 adds three bolder choices that cost no weight (a few lines of CSS,
// the same tiny script): "Slide", each section slides in from the side its words sit on;
// "Scale", each section grows from a touch smaller; "Zoom", the gentle rise plus a slow, steady
// zoom on the welcome photo. All four lift buttons, cards and photos a little under the pointer.
// The style setting `motion` (lib/devmode.ts) names the choice; off is no setting at all, so a
// site without it is drawn exactly as before.
// Kind by design: nothing is hidden until the script runs (without it every section just
// shows), a visitor whose device asks for less motion gets none, the first section (the
// part people land on) never waits, and anything already on screen shows at once. The
// builder's canvas never moves (lib/render.ts leaves it out there). This file imports
// nothing, so a browser spec can scroll a real page drawn with it, and lib/render.ts reads it
// only for a site that has a motion.
type FileMap = Record<string, string | Uint8Array>;

export const MOTIONS = ['gentle', 'slide', 'scale', 'zoom'] as const;
export type Motion = typeof MOTIONS[number];

// How a section comes in (builder item 940). While it waits below the screen it is only see-through:
// it keeps its full size and its own place, so a link to it, a reload and Back land exactly where they
// do on a still site, and a long one never leaves a gap or jumps. Its style is a short run (dds-in)
// from the moment it comes in, and once that ends nothing of it is left on the section.
//   Slide: from the side its words sit on, the left for the welcome, then left and right by turns.
//   The page is clipped sideways (item 463; clip, not hidden: it makes no scroll box, so nothing
//   inside stops sticking), so nothing off to the side can be dragged into view.
//   Scale: it grows about its middle while it is moved up by half of what it is short, so its top edge,
//   where its heading is, stays put however long it is.
// What the keyboard is on is never see-through.
const COMES_IN = (from: string) => `.dds-rise:not(:focus-within){opacity:0}.dds-up{animation:dds-in .7s ease backwards}@keyframes dds-in{from{opacity:0;${from}}}`;
const FROM_BELOW = COMES_IN('translate:0 18px');
const LIFT = '.btn,.svc,.card,.teaser-card,.gallery .ga img,.post-thumb img,.rw-card{transition:transform .18s ease,box-shadow .18s ease}'
  + '.btn:hover,.svc:hover,.card:hover,.teaser-card:hover,.rw-card:hover{transform:translateY(-3px)}'
  + '.gallery .ga img:hover,.post-thumb img:hover{transform:scale(1.03)}';
// The welcome photo's frame in each opening: Classic, words over the photo, photo beside the text, the
// colour panel, and the editorial's one to three (lib/template_kit.ts). The photo grows inside it.
const ZOOM = '.hero-img,.hero-bg,.split-img{overflow:hidden}:is(.hero-img,.hero-bg,.split-img,.op-photo,.op-ph) img{animation:dds-zoom 18s ease-out both}@keyframes dds-zoom{to{scale:1.08}}';
// The restaurant design narrows and rounds the photo itself and leaves its frame as wide as the page, so
// a zooming photo grew past its own edges and lost its corners: under Zoom the frame takes its shape.
const ZOOM_FRAME: Record<string, string> = { 'restaurant-classic': '.hero-img{max-width:860px;border-radius:14px;margin-left:auto;margin-right:auto}' };
const forMotion = (rules: string) => `@media screen and (prefers-reduced-motion:no-preference){${rules}}`;
export const MOTION_CSS: Record<Motion, string> = {
  gentle: forMotion(FROM_BELOW + LIFT),
  slide: forMotion(`${COMES_IN('translate:var(--dds-x)')}main{overflow-x:clip;--dds-x:-40px}main>section:nth-of-type(2n+3){--dds-x:40px}${LIFT}`),
  scale: forMotion(COMES_IN('scale:.94;translate:0 -3%') + LIFT),
  zoom: forMotion(FROM_BELOW + LIFT + ZOOM),
};
// Which sections wait is settled by the browser's own first look at the page, by when a reload, Back or
// a link has put it at its place: each one after the first that is still below the screen is marked
// (dds-rise), and one already in sight is never hidden, not even for a frame. A marked section comes in
// once (dds-up), as its top passes the bottom tenth of the screen. It simply shows, with no motion, when
// somebody is already there: it holds what a link or the keyboard went to, or it is met above the
// middle of the screen (a jump, a very quick scroll, scrolling back up). The last one still waiting is
// watched to the screen's very edge and brings in all that is left, so a last section of one line can't
// stay hidden inside that bottom tenth.
// It watches the page itself (root:document): inside Preview's walled-off frame a browser would otherwise
// leave out that bottom tenth, and sections would come in sooner there than on the live site.
// Until that first look nothing is hidden, so a browser without IntersectionObserver, a visitor asking
// for less motion, or a script that fails leaves every section showing.
export const MOTION_JS = '(()=>{if(!window.IntersectionObserver||matchMedia("(prefers-reduced-motion: reduce)").matches)return;'
  + 'let q=s=>[...document.querySelectorAll(s)],r="dds-rise",'
  + 'v=(n,s)=>{let c=n.classList;c.remove(r);s||(c.add("dds-up"),n.addEventListener("animationend",e=>e.target==n&&c.remove("dds-up")))},'
  + 'p=new IntersectionObserver(a=>a.some(e=>e.isIntersecting)&&q("."+r).forEach(n=>v(n))),'
  + 'o=new IntersectionObserver(a=>{a.forEach(e=>{let n=e.target,c=n.classList,y=e.boundingClientRect.top,t=n.matches(":target")||n.querySelector(":target,:focus");'
  + 'n.dds?c.contains(r)&&(t||e.isIntersecting)&&v(n,t||y<innerHeight/2):t||y<innerHeight||c.add(r);n.dds=1});'
  + 'let w=q("."+r);w[0]&&p.observe(w.pop())},{root:document,rootMargin:"0px 0px -10% 0px"});'
  + 'q("main>section~section").forEach(n=>o.observe(n))})();';

/** The setting as stored: one of the four choices, or null for none. Pure. */
export function motionOf(raw: unknown): Motion | null { return typeof raw === 'string' && (MOTIONS as readonly string[]).includes(raw) ? raw as Motion : null; }

/** Every page with sections, given the choice. Off, or a page with no <main>, is left exactly
 *  as it was. `template` is the site's design, for the one whose photo has no frame of its own. Pure. */
export function applyMotion(fileMap: FileMap, raw: unknown, { template = '' }: { template?: string } = {}): FileMap {
  const mode = motionOf(raw);
  if (!mode) return fileMap;
  const style = `<style id="dds-motion">${MOTION_CSS[mode]}${mode === 'zoom' && ZOOM_FRAME[template] ? forMotion(ZOOM_FRAME[template]) : ''}</style>`;
  const script = `<script id="dds-motion-js">${MOTION_JS}</script>`;
  const out: FileMap = {};
  for (const [path, html] of Object.entries(fileMap)) {
    if (typeof html !== 'string' || !path.endsWith('.html') || !/<main[\s>]/.test(html) || html.includes('id="dds-motion"')) { out[path] = html; continue; }
    let next = html.includes('</head>') ? html.replace('</head>', () => `${style}</head>`) : style + html;
    next = next.includes('</body>') ? next.replace('</body>', () => `${script}</body>`) : next + script;
    out[path] = next;
  }
  return out;
}
