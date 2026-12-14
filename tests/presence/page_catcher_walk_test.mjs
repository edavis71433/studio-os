// ── Every app page sends its script errors to the crash list (builder items 755 and 680) ──────
//   deno run --allow-read tests/presence/page_catcher_walk_test.mjs
// Builder item 510 (Dec 7) gave the app one catcher for script errors, page-errors.js. shell.js loads
// it on the studio's pages; a page without the shell loads it itself, after a one-line keeper in its
// <head> that holds the errors from before it loads. Until Dec 13 sixteen pages a client signs, books
// and pays on loaded neither (report 07 finding 8): a break there went unseen. No test listed the
// pages, so nothing noticed (report 24 finding 2).
//
// This walks every page in the site's root folder, not a list of the pages someone remembered: each
// one loads the shell, or loads the catcher with its keeper first, or is named below as not part of
// the app with the reason. A new page that does none of the three fails here until it is placed.

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

// Pages that are not the app: they send nothing to the app's crash list, on purpose.
const NOT_APP = {
  'the studio\'s own marketing site, its legal pages and its 404 (no app script on them)': [
    'index', 'about', 'contact', 'services', 'pricing', 'work', 'industries', 'how-we-work', 'monthly-retainer',
    'seo-strategy', 'web-design', 'accessibility', 'ai-disclaimer', 'audit', 'buy-audit', 'burbank-web-design',
    'glendale-web-design', 'pasadena-web-design', 'health-wellness-web-design', 'home-services-web-design',
    'restaurant-web-design', 'retail-web-design', 'salon-web-design', 'privacy', 'terms', 'portal-terms', '404',
    'styleguide', 'email-signature'],
  'the free tools, served on the tools address with their own pages': [
    'tools', 'ai-critique', 'ai-visibility', 'local-visibility', 'pricing-estimator', 'roi-calculator', 'report-card',
    'report', 'site-review'],
  'old addresses that only send the visitor on to the page that replaced them': [
    'app-door', 'approval-center', 'attention', 'business-insights', 'content-tree', 'leads', 'schedule',
    'snapshot-history', 'timeline', 'upcoming', 'website-health'],
  'old pages nothing links to any more (builder item 769)': ['admin-growth', 'payment-canceled'],
  'the accessibility checker, a tool for this project, not a page anyone is sent to': ['a11y'],
};
const named = new Map(Object.entries(NOT_APP).flatMap(([why, pages]) => pages.map((p) => [p, why])));

const KEEPER = `<script>window.__ddsErrs=[];['error','unhandledrejection'].forEach(function(t){addEventListener(t,function(e){__ddsErrs.length<20&&__ddsErrs.push(e)})})</script><script src="/page-errors.js" defer></script>`;
const pages = [...Deno.readDirSync(ROOT)].filter((e) => e.isFile && e.name.endsWith('.html')).map((e) => e.name.slice(0, -5)).sort();
ok('the walk finds the site\'s pages', pages.length > 80, `${pages.length}`);

const unplaced = [], keeperLate = [], wrongGroup = [];
let viaShell = 0, viaCatcher = 0;
for (const name of pages) {
  const html = read(`${name}.html`);
  const shell = /<script[^>]+src="\/?shell\.js/.test(html);
  const catcher = html.includes('src="/page-errors.js"');
  if (named.has(name)) { if (shell || catcher) wrongGroup.push(name); continue; }
  if (shell) { viaShell++; continue; }
  if (!catcher) { unplaced.push(name); continue; }
  viaCatcher++;
  // the keeper and the catcher sit together in <head>, before any other script, so an error from
  // the page's first line is held until the catcher sends it
  const head = html.slice(0, html.indexOf('</head>'));
  const firstScript = head.indexOf('<script');
  if (!head.includes(KEEPER) || firstScript !== head.indexOf(KEEPER)) keeperLate.push(name);
}
ok('every page loads the shell, or the catcher, or is named here as not part of the app', unplaced.length === 0, `not placed: ${unplaced.join(', ')}`);
ok('each page that loads the catcher itself has the keeper first in its <head>, before any other script', keeperLate.length === 0, keeperLate.join(', '));
ok('a page named as not part of the app loads neither (else it belongs with the app pages)', wrongGroup.length === 0, wrongGroup.join(', '));
const gone = [...named.keys()].filter((n) => !pages.includes(n));
ok('every page named here still exists (a removed page comes off this list)', gone.length === 0, gone.join(', '));

// The pages report 07 found without it, by name: where a client signs, books and pays
const PUBLIC = ['proposal', 'sign', 'booking', 'intake', 'approve', 'card', 'doc', 'review', 'payment-success',
  'join', 'unsubscribe', 'pitch', 'draft', 'project-survey', 'spam', 'status', 'connections-callback'];
const without = PUBLIC.filter((n) => !read(`${n}.html`).includes(KEEPER));
ok('the pages a client signs, books and pays on send their script errors (report 07 finding 8)', without.length === 0, without.join(', '));
console.log(`(${viaShell} pages through the shell, ${viaCatcher} with the catcher themselves, ${named.size} named as not the app)`);

const passed = results.filter((r) => r.p).length;
console.log(`\n════ PAGE ERRORS ON EVERY APP PAGE: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
