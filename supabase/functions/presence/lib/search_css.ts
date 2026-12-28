// ── The site search's rules: the box in the header and the /search/ page ─────────────────────────
// Appended to each template's stylesheet (lib/search_index.ts names them for the templates). This file
// imports nothing, so a browser spec can draw a header with the real rules
// (tests/e2e/site-top-619-623.spec.ts, builder item 621).

// ── Shared CSS — appended to each template's stylesheet (like BLOCK_CSS). Uses
//    var() fallbacks so it is portable across every template's palette. ──
export const SEARCH_CSS = `
.sitesearch{display:flex;align-items:center;gap:6px;border:1px solid var(--line,#e2e4e1);border-radius:999px;padding:5px 12px;background:var(--card,#fff);max-width:200px}
.sitesearch .ss-ic{color:var(--soft,#5b6572);display:inline-flex}
.sitesearch input{border:0;background:transparent;font:inherit;font-size:max(16px,.92rem);color:var(--ink,#1c2430);width:100%;outline:none;padding:2px 0}
.sitesearch input::placeholder{color:var(--soft,#5b6572)}
.search-page .searchmain{margin:8px 0 6px}
.search-page input[type=search]{width:100%;max-width:520px;font:inherit;font-size:1.05rem;padding:13px 16px;border:1px solid var(--line,#e2e4e1);border-radius:12px;background:var(--card,#fff);color:var(--ink,#1c2430)}
.search-page input[type=search]:focus{outline:2px solid var(--dds-ring,var(--accent));outline-offset:1px}
.search-status{color:var(--soft,#5b6572);font-size:.95rem;margin:6px 0 14px}
.search-note{color:var(--soft,#5b6572)}
.search-results{list-style:none;margin:0;padding:0;display:grid;gap:2px;max-width:640px}
.search-hit a{display:block;text-decoration:none;color:inherit;padding:13px 14px;border:1px solid transparent;border-radius:12px}
.search-hit a:hover,.search-hit a:focus{background:var(--wash,var(--paper,#f2f4f2));border-color:var(--line,#e2e4e1)}
.search-hit .sh-title{font-weight:700;color:var(--ink,#1c2430);margin-right:9px}
.search-hit .sh-kind{font-size:.72rem;letter-spacing:.05em;text-transform:uppercase;color:var(--accent);vertical-align:middle}
.search-hit .sh-snip{display:block;color:var(--soft,#5b6572);font-size:.92rem;margin-top:3px}
.tagbar{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 22px}
.tagchip{font:inherit;font-size:.85rem;font-weight:600;padding:6px 13px;border-radius:999px;border:1px solid var(--line,#e2e4e1);background:var(--card,#fff);color:var(--soft,#5b6572);cursor:pointer}
.tagchip:hover{color:var(--ink,#1c2430)}
.tagchip.on{background:var(--accent);border-color:var(--accent);color:#fff}
.post-tags{list-style:none;display:flex;flex-wrap:wrap;gap:7px;margin:8px 0 0;padding:0}
.post-tags li{font-size:.78rem;font-weight:600;color:var(--accent);background:var(--wash,var(--paper,#f2f4f2));border-radius:999px;padding:3px 10px}
@media (max-width:640px){.sitesearch{max-width:150px}}`;

// Builder item 621: on a computer the header keeps to one row. With a long menu the search box
// used to drop to a row of its own. Now it takes what room the row has left, up to its usual width
// (its basis is the round button, so it never starts a row by itself), and with no room left for
// the word "Search" it shows the magnifier alone: pressed or tabbed to, the box opens over the menu. A
// browser without container queries keeps the narrow box. Rows only: a template whose header
// stacks its parts (Editorial) and the Centered header leave this out. Phones are unchanged: there
// the box sits in the menu.
export const SEARCH_ROW_CSS = `
@media (min-width:721px){
header.site .nav:not(.centered) .sitesearch{flex:1 1 42px;min-width:42px;position:relative;container:ss/inline-size}
@container ss (max-width:72px){
.sitesearch .ss-ic{margin:0 auto}
.sitesearch input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;padding:0;border-radius:999px}
.sitesearch input:focus{inset:50% 0 auto auto;transform:translateY(-50%);width:min(280px,60vw);height:auto;opacity:1;cursor:text;padding:10px 16px;background:var(--card,#fff);border:1px solid var(--line,#e2e4e1);box-shadow:0 10px 28px rgba(0,0,0,.16);z-index:5}
}
}`;
