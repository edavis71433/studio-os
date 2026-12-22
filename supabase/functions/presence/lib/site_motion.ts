// ── Motion on the live site (builder list items 158 and 302, Nov 2026) ─────────
// One picker in Styles. "Gentle" (item 158) fades each section after the first up a little as it
// scrolls into view. Item 302 adds three bolder choices that cost no weight (a few lines of CSS,
// the same tiny script): "Slide", each section slides in from the side its words sit on;
// "Scale", each section grows from a touch smaller; "Zoom", the gentle rise plus a slow, steady
// zoom on the welcome photo. All four lift buttons, cards and photos a little under the pointer.
// The style setting `motion` (lib/devmode.ts) names the choice; off is no setting at all, so a
// site without it is drawn exactly as before. Item 942 adds two settings beside it: `motion_speed`
// (slow or quick; none is Normal) and `motion_cards` (on: cards and photos come in one by one).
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
const COMES_IN = (from: string) => ({ run }: Speed) => `.dds-rise:not(:focus-within){opacity:0}.dds-up{animation:dds-in ${run}s ease backwards}@keyframes dds-in{from{opacity:0;${from}}}`;
const FROM_BELOW = COMES_IN('translate:0 18px'), FROM_THE_SIDE = COMES_IN('translate:var(--dds-x)'), GROWN = COMES_IN('scale:.94;translate:0 -3%');
// How long a section takes to come in and the welcome photo to zoom, in seconds, and how long after one
// card the next one starts, in thousandths of a second.
type Speed = { run: string; zoom: number; step: number };
const NORMAL: Speed = { run: '.7', zoom: 18, step: 100 };
const SPEEDS: Record<string, Speed> = { slow: { run: '1.2', zoom: 28, step: 150 }, quick: { run: '.4', zoom: 11, step: 60 } };
const LIFT = '.btn,.svc,.card,.teaser-card,.gallery .ga img,.post-thumb img,.rw-card{transition:transform .18s ease,box-shadow .18s ease}'
  + '.btn:hover,.svc:hover,.card:hover,.teaser-card:hover,.rw-card:hover{transform:translateY(-3px)}'
  + '.gallery .ga img:hover,.post-thumb img:hover{transform:scale(1.03)}';
// The welcome photo's frame in each opening: Classic, words over the photo, photo beside the text, the
// colour panel, and the editorial's one to three (lib/template_kit.ts). The photo grows inside it.
const ZOOM = ({ zoom }: Speed) => `.hero-img,.hero-bg,.split-img{overflow:hidden}:is(.hero-img,.hero-bg,.split-img,.op-photo,.op-ph) img{animation:dds-zoom ${zoom}s ease-out both}@keyframes dds-zoom{to{scale:1.08}}`;
// The restaurant design narrows and rounds the photo itself and leaves its frame as wide as the page, so
// a zooming photo grew past its own edges and lost its corners: under Zoom the frame takes its shape.
const ZOOM_FRAME: Record<string, string> = { 'restaurant-classic': '.hero-img{max-width:860px;border-radius:14px;margin-left:auto;margin-right:auto}' };
const forMotion = (rules: string) => `@media screen and (prefers-reduced-motion:no-preference){${rules}}`;
const css = (s: Speed, template = ''): Record<Motion, string> => ({
  gentle: forMotion(FROM_BELOW(s) + LIFT),
  slide: forMotion(`${FROM_THE_SIDE(s)}main{overflow-x:clip;--dds-x:-40px}main>section:nth-of-type(2n+3){--dds-x:40px}${LIFT}`),
  scale: forMotion(GROWN(s) + LIFT),
  zoom: forMotion(FROM_BELOW(s) + LIFT + ZOOM(s) + (ZOOM_FRAME[template] || '')),
});
export const MOTION_CSS = css(NORMAL);
// What comes in: each section after the first, and each thing inside a box marked data-dds-each (below).
// Which of them wait is settled by the browser's own first look at the page, by when a reload, Back or
// a link has put it at its place: one that is still below the screen is marked (dds-rise), and one
// already in sight is never hidden, not even for a frame. A marked one comes in once (dds-up), as its
// top passes the bottom tenth of the screen. It simply shows, with no motion, when somebody is already
// there: it holds what a link or the keyboard went to or is inside it, or it is met above the middle of
// the screen (a jump, a very quick scroll, scrolling back up). The last one still waiting is watched to
// the screen's very edge and brings in all that is left, so a last section of one line can't stay
// hidden inside that bottom tenth.
// With a step, those that come into sight together take turns, a step apart and never more than five:
// the heading's section, then its cards. One waiting its turn is still only marked, so what is true of
// a waiting one (the keyboard, printing) is true of it, and it simply shows if the keyboard got there first.
// It watches the page itself (root:document): inside Preview's walled-off frame a browser would otherwise
// leave out that bottom tenth, and sections would come in sooner there than on the live site.
// Until that first look nothing is hidden, so a browser without IntersectionObserver, a visitor asking
// for less motion, or a script that fails leaves every section showing.
const js = (step: number) => '(()=>{if(!window.IntersectionObserver||matchMedia("(prefers-reduced-motion: reduce)").matches)return;'
  + 'let q=s=>[...document.querySelectorAll(s)],r="dds-rise",i,'
  + 'h=n=>n.closest(":target")||n.querySelector(":target,:focus"),'
  + 'v=(n,s)=>{let c=n.classList,f=()=>{c.contains(r)&&(c.remove(r),s||h(n)||(c.add("dds-up"),n.addEventListener("animationend",e=>e.target==n&&c.remove("dds-up"))))};'
  + (step ? `s||!i++?f():setTimeout(f,Math.min(i-1,5)*${step})},` : 'f()},')
  + 'p=new IntersectionObserver(a=>{i=0;a.some(e=>e.isIntersecting)&&q("."+r).forEach(n=>v(n))}),'
  + 'o=new IntersectionObserver(a=>{i=0;a.forEach(e=>{let n=e.target,c=n.classList,y=e.boundingClientRect.top,t=h(n);'
  + 'n.dds?c.contains(r)&&(t||e.isIntersecting)&&v(n,t||y<innerHeight/2):t||y<innerHeight||c.add(r);n.dds=1});'
  + 'let w=q("."+r);w[0]&&p.observe(w.pop())},{root:document,rootMargin:"0px 0px -10%"});'
  + 'q("main>section~section,[data-dds-each]>*").forEach(n=>o.observe(n))})();';
export const MOTION_JS = js(0);

/** The setting as stored: one of the four choices, or null for none. Pure. */
export function motionOf(raw: unknown): Motion | null { return typeof raw === 'string' && (MOTIONS as readonly string[]).includes(raw) ? raw as Motion : null; }

// Item 942: the boxes whose children come in by themselves, marked here so that the script names no class
// (the trimmer in lib/site_blocks.ts reads a page's scripts for the classes it uses).
//   Cards and photos laid out in rows, with `motion_cards` on. A masonry or filmstrip gallery has no rows.
//   A page that is one section (Services, About, FAQ, Contact, Updates, or an owner's title and one
//   section): its first section never moves, so below the first screen its rows, questions and updates
//   come in by themselves whatever the switch says, and on the built-in pages everything else in it too.
//   What is there to be read from top to bottom (an update, privacy, an owner's long text) stays still.
const ROWS = 'svc-grid|cards|card-grid|gallery|cols|rw-grid|ft-grid|fn-list|pp-grid', LISTS = 'faq|post-list';
function markEach(html: string, cards: boolean): string {
  const from = html.indexOf('<main'), to = html.indexOf('</main>', from), at = to < 0 ? html.length : to;
  const parts = html.slice(from, at).split('<section'), is = (p: string, c: string) => new RegExp(`^[^>]* class="[^"]*\\b(?:${c})\\b`).test(p);
  const lone = parts.slice(1).filter((p) => !is(p, 'hero')).length === 1;
  const marked = parts.map((p, i) => {
    if (!i || is(p, 'hero')) return p;
    const built = is(p, 'built'), boxes = [...(cards || built || lone ? [ROWS] : []), ...(built || lone ? [LISTS] : []), ...(built ? ['prose'] : [])].join('|');
    if (!boxes) return p;
    const inside = p.replace(new RegExp(`<(?:div|ul|ol|dl) class="(${boxes})(?=[ "])[^"]*"`, 'g'), (tag, box) => box === 'gallery' && is(p, 'v-masonry|v-filmstrip') ? tag : `${tag} data-dds-each`);
    return built ? ` data-dds-each${inside}` : inside;
  });
  return html.slice(0, from) + marked.join('<section') + html.slice(at);
}

/** Every page with sections, given the choice. Off, or a page with no <main>, is left exactly
 *  as it was. `template` is the site's design, for the one whose photo has no frame of its own;
 *  `speed` and `cards` are the two settings beside the choice, as stored. Pure. */
export function applyMotion(fileMap: FileMap, raw: unknown, { template = '', speed, cards }: { template?: string; speed?: unknown; cards?: unknown } = {}): FileMap {
  const mode = motionOf(raw);
  if (!mode) return fileMap;
  const pace = (typeof speed === 'string' && SPEEDS[speed]) || NORMAL, each = cards === 'on';
  const style = `<style id="dds-motion">${css(pace, template)[mode]}</style>`;
  const script = `<script id="dds-motion-js">${js(each ? pace.step : 0)}</script>`;
  const out: FileMap = {};
  for (const [path, html] of Object.entries(fileMap)) {
    if (typeof html !== 'string' || !path.endsWith('.html') || !/<main[\s>]/.test(html) || html.includes('id="dds-motion"')) { out[path] = html; continue; }
    let next = markEach(html, each);
    next = next.includes('</head>') ? next.replace('</head>', () => `${style}</head>`) : style + next;
    next = next.includes('</body>') ? next.replace('</body>', () => `${script}</body>`) : next + script;
    out[path] = next;
  }
  return out;
}
