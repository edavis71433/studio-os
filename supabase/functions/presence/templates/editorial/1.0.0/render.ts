// ── editorial 1.0.0 — the look (Phase PT) ───────────────────────────────────
// A genuinely different design LANGUAGE from Business Classic: a serif, print-
// inspired editorial look — a double-ruled masthead, centered wordmark, uppercase
// letter-spaced labels, an oversized serif headline, offerings as a ruled list
// (not cards), oversized italic pull-quotes, hairline rules, and a restrained
// oxblood accent on warm paper. Only the presentation differs; a customer would
// never guess it shares its drawing with Business Classic. Consumes the same
// Design Studio dev tokens.
// Everything else (the page shell, the home page's section order, every page, the helpers
// and the site files) is the one drawing all eight templates share: lib/template_kit.ts.
import { BLOCK_CSS } from '../../../lib/site_blocks.ts';
import { SEARCH_CSS } from '../../../lib/search_index.ts';
import { makeRender } from '../../../lib/template_kit.ts';

// ═════════ CSS — a modern, confident, industry-neutral look (zero external assets) ═════════
const CSS = `:root{--ink:#1a1a1c;--soft:#5f5a52;--paper:var(--bg,#f6f3ec);--card:#fbf9f4;--accent:#6d232a;--accent-dark:#4f181d;--line:#ddd6c8;--wash:#efe9dc}
html{font-size:calc(100% * var(--font-scale,1))}
*{margin:0;padding:0;box-sizing:border-box}
picture{display:contents}
body{font-family:var(--font-body,"Iowan Old Style","Palatino Linotype",Palatino,Georgia,"Times New Roman",serif);background:var(--paper);color:var(--ink);line-height:1.7;font-size:1.06rem;-webkit-font-smoothing:antialiased}
h1,h2,h3{font-family:var(--font-display,"Iowan Old Style",Palatino,Georgia,serif);line-height:1.1;letter-spacing:-.01em;font-weight:600}
h1{font-size:clamp(2.6rem,7vw,4.6rem)}h2{font-size:clamp(1.5rem,3.4vw,2.1rem);margin-bottom:18px}h3{font-size:1.2rem}
.skip{position:absolute;left:-9999px}.skip:focus{left:0;background:var(--ink);color:var(--paper);padding:10px 18px;z-index:99}
.wrap{max-width:1080px;margin:0 auto;padding:0 26px}
.annbar{background:var(--ink);color:var(--paper);text-align:center;padding:9px 16px;font-size:.9rem;letter-spacing:.02em}
.annbar a{color:var(--paper)}
.notice{background:var(--wash);color:var(--accent-dark);text-align:center;padding:10px 16px;font-size:.92rem}
header.site{background:var(--paper);border-top:3px double var(--ink);position:sticky;top:0;z-index:20}
.nav{display:flex;flex-direction:column;align-items:center;gap:6px;padding-top:16px;padding-bottom:0;border-bottom:1px solid var(--line)}
.brand{font-family:var(--font-display,"Iowan Old Style",Palatino,Georgia,serif);font-weight:600;font-size:1.9rem;letter-spacing:.01em;color:var(--ink);text-decoration:none;display:inline-flex;align-items:center}
.brandlogo{height:38px;width:auto;vertical-align:middle;margin-right:12px}
nav.primary{width:100%}
nav.primary ul{display:flex;gap:2px;list-style:none;flex-wrap:wrap;justify-content:center;padding:8px 0 12px}
nav.primary a{display:inline-block;padding:6px 14px;text-decoration:none;color:var(--soft);font-weight:600;font-size:.74rem;letter-spacing:.16em;text-transform:uppercase}
nav.primary a:hover{color:var(--accent)}
nav.primary a[aria-current="page"]{color:var(--accent)}
.hero{padding-top:calc(84px * var(--spacing-scale,1));padding-bottom:calc(56px * var(--spacing-scale,1));text-align:center}
.hero .kicker{color:var(--accent);font-weight:700;font-size:.76rem;letter-spacing:.22em;text-transform:uppercase}
.hero h1{margin:18px auto 16px;max-width:16ch;text-wrap:balance}
.tagline{font-size:1.35rem;font-style:italic;color:var(--soft);max-width:44ch;margin:0 auto}
.cta-row{display:flex;gap:14px;margin-top:32px;flex-wrap:wrap;justify-content:center}
.btn{display:inline-block;background:var(--ink);color:var(--paper);padding:13px 26px;border-radius:var(--radius,2px);text-decoration:none;font-weight:600;font-size:.78rem;letter-spacing:.14em;text-transform:uppercase;font-family:var(--font-body,Georgia,serif)}
.btn:hover{background:var(--accent)}
.btn.ghost{background:transparent;color:var(--ink);border:1px solid var(--ink)}
.btn.ghost:hover{background:var(--ink);color:var(--paper)}
.hero-img{margin:44px auto 0;max-width:920px;overflow:hidden;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.hero-img img{width:100%;height:auto;display:block}
.hero-split{display:grid;grid-template-columns:1fr 1fr;gap:44px;align-items:center;text-align:left}
.hero-split h1{margin-left:0;margin-right:0}
.hero-split .cta-row{justify-content:flex-start}
.hero-split .split-img{overflow:hidden}
.hero-split .split-img img{width:100%;height:100%;min-height:320px;object-fit:cover;display:block}
@media (max-width:760px){.hero-split{grid-template-columns:1fr;text-align:center}.hero-split .cta-row{justify-content:center}}
.strip{border-top:1px solid var(--line);border-bottom:1px solid var(--line);font-size:.72rem;letter-spacing:.16em;text-transform:uppercase;color:var(--soft)}
.strip .wrap{display:flex;gap:26px;flex-wrap:wrap;justify-content:center;padding:14px 26px}
.strip a{color:var(--accent);text-decoration:none}
.strip .em-line a{text-decoration:underline;text-underline-offset:3px}
.open-now{font-weight:700}.open-now.yes{color:#2e6b45}.open-now.no{color:#9b3a26}
.block{padding-top:calc(62px * var(--spacing-scale,1));padding-bottom:calc(62px * var(--spacing-scale,1))}
.block>.wrap>h1::before,.block>.wrap>h2::before,.block.wrap>h1::before,.block.wrap>h2::before{content:"";display:block;width:56px;border-top:2px solid var(--accent);margin:0 var(--mark-r,0) 18px var(--mark-l,0)}
.block.alt{background:var(--card);border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.svc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:0 40px;margin-top:8px}
.svc{border-top:1px solid var(--line);padding:20px 0}
:is(.svc,.card) .nm{font-family:var(--font-display,Georgia,serif);font-weight:600;font-size:1.2rem}
:is(.svc,.card) .ds{color:var(--soft);font-size:1rem;margin-top:6px}
:is(.svc,.card) .pr{color:var(--accent);font-weight:600;margin-top:8px;font-variant-numeric:tabular-nums}
.svc img{width:100%;height:auto;margin-top:14px}
.cat-h{margin-top:38px;padding-bottom:6px;border-bottom:2px solid var(--ink);font-size:.8rem;letter-spacing:.16em;text-transform:uppercase;color:var(--ink);font-weight:700}
h2.cat-h{margin-bottom:0}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:26px}
.card{background:transparent;border:none;border-top:1px solid var(--line);padding:24px 0}
:is(.block--bg-accent,.block--bg-dark,.block--bg-photo) .card{padding-inline:20px}
blockquote.t{position:relative;padding-top:8px}
blockquote.t p{font-family:var(--font-display,Georgia,serif);font-size:1.3rem;font-style:italic;line-height:1.5}
blockquote.t footer{margin-top:14px;color:var(--soft);font-size:.74rem;letter-spacing:.12em;text-transform:uppercase;font-weight:600}
dl.faq dt{font-family:var(--font-display,Georgia,serif);font-weight:600;font-size:1.15rem;margin-top:24px;padding-top:24px;border-top:1px solid var(--line)}
dl.faq dt:first-of-type{border-top:none;padding-top:0;margin-top:0}
dl.faq dd{color:var(--soft);margin-top:8px}
table.hours{border-collapse:collapse;width:100%;max-width:440px}
table.hours caption{text-align:left;font-family:var(--font-display,Georgia,serif);font-weight:600;margin-bottom:12px;font-size:1.15rem}
table.hours th{text-align:left;font-weight:400;padding:8px 14px 8px 0;color:var(--soft)}
table.hours td{padding:8px 0;font-variant-numeric:tabular-nums}
table.hours tr{border-bottom:1px solid var(--line)}
.holiday{margin-top:16px;font-size:.94rem}.holiday ul{list-style:none;margin:6px 0 0}.holiday li+li{margin-top:6px}
address{font-style:normal}
form.card{border-top:2px solid var(--ink);padding-top:24px}
form.card label{font-weight:600;font-size:.74rem;letter-spacing:.1em;text-transform:uppercase;color:var(--soft)}
:root{--field-radius:2px}form.card input,form.card textarea{width:100%;padding:12px;border:1px solid var(--line);border-radius:var(--radius,var(--field-radius));font:inherit;margin-top:6px;background:var(--card,#fff);color:var(--ink)}
form.card input:focus,form.card textarea:focus{outline:2px solid var(--dds-ring);outline-offset:1px}
form.card p{margin-bottom:16px}
.hp{position:absolute;left:-9999px;height:1px;overflow:hidden}
.post-list article{padding:26px 0;border-top:1px solid var(--line)}
.post-list article:first-of-type{border-top:none}
.post-list h2 a{color:var(--ink);text-decoration:none}
.post-list h2 a:hover{color:var(--accent)}
.post-meta{color:var(--soft);font-size:.72rem;letter-spacing:.14em;text-transform:uppercase;margin:6px 0 10px}
article.post{max-width:680px;margin:0 auto}
article.post p{margin-bottom:18px}
.prose>:first-child{margin-top:0}.prose>:last-child{margin-bottom:0}
.prose h2,.prose h3{margin:1.4em 0 .5em}
.prose p{margin:0 0 1em}
.prose ul,.prose ol{margin:0 0 1em;padding-left:1.4em}
.prose li{margin:.2em 0}
.prose blockquote{border-left:3px solid var(--accent);padding-left:16px;margin:0 0 1em;color:var(--soft)}
.prose a{color:var(--accent);text-decoration:underline}
footer.site{background:var(--card);color:var(--ink);border-top:3px double var(--ink);padding:52px 0 34px;margin-top:72px}
footer.site a{color:var(--accent)}
footer.site h2{font-family:var(--font-display,Georgia,serif);font-size:1.3rem}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:34px}
.credit{margin-top:34px;padding-top:20px;border-top:1px solid var(--line);font-size:.72rem;letter-spacing:.1em;text-transform:uppercase;color:var(--soft);display:flex;gap:16px;flex-wrap:wrap}
:root{--dds-ring:var(--accent)}.annbar{--dds-ring:var(--paper)}
:focus-visible{outline:2px solid var(--dds-ring);outline-offset:2px}
@media (prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}
@media (max-width:640px){.hero{padding-top:56px;padding-bottom:40px}.block{padding-top:46px;padding-bottom:46px}}
${BLOCK_CSS}
${SEARCH_CSS}`;

const CRITICAL = `:root{--ink:#1a1a1c;--soft:#5f5a52;--paper:var(--bg,#f6f3ec);--accent:#6d232a;--line:#ddd6c8}html{font-size:calc(100% * var(--font-scale,1))}*{margin:0;padding:0;box-sizing:border-box}body{font-family:var(--font-body,"Iowan Old Style",Palatino,Georgia,serif);background:var(--paper);color:var(--ink);line-height:1.7;font-size:17px}h1{font-size:clamp(2.6rem,7vw,4.6rem);line-height:1.1;font-family:var(--font-display,Georgia,serif);font-weight:600}.skip{position:absolute;left:-9999px}.skip:focus{left:0;background:var(--ink);color:var(--paper);padding:10px 18px;z-index:99}.wrap{max-width:1080px;margin:0 auto;padding:0 26px}header.site{border-top:3px double var(--ink)}.nav{display:flex;flex-direction:column;align-items:center;gap:6px;padding-top:16px;padding-bottom:0;border-bottom:1px solid var(--line)}.brand{font-family:var(--font-display,Georgia,serif);font-weight:600;font-size:1.9rem;color:var(--ink);text-decoration:none}nav.primary ul{display:flex;gap:2px;list-style:none;flex-wrap:wrap;justify-content:center;padding:8px 0 12px}nav.primary a{display:inline-block;padding:6px 14px;text-decoration:none;color:#5f5a52;font-weight:600;font-size:.74rem;letter-spacing:.16em;text-transform:uppercase}.hero{padding-top:84px;padding-bottom:56px;text-align:center}`;

export const render = makeRender({
  css: CSS, critical: CRITICAL,
  header: { link: 10.6, pad: 30, name: 0, max: 1080, edge: 26 },   // builder item 470: its header row, measured with its own fonts
  favicon: (letter) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#6d232a" data-accent="fill"/><text x="32" y="44" font-family="system-ui,sans-serif" font-size="34" font-weight="600" fill="#f6f3ec" text-anchor="middle">${letter}</text></svg>`,
  postFrame: 'margin:20px 0;border-radius:14px;overflow:hidden',
});
