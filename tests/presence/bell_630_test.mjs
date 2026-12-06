// ── Builder item 630 (live pass, Dec 6): a site in the Trash leaves the bell ──────
//   deno run --allow-read --allow-env tests/presence/bell_630_test.mjs
// The bell's updates listed a Dec 2 booking on the plumber test site, which is in the Trash,
// though its alerts had gone. The news per site now takes the sites the alerts count, the
// active ones. Driven through the real siteNews. Made-up names only.
import { siteNews } from '../../supabase/functions/presence/agency/routes.ts';

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const NOW = '2026-12-06T18:00:00.000Z';
const names = { live: 'Bacchus Kitchen', trash: 'Review Test Plumber' };
const notices = [
  { id: 'a', site_id: 'live', kind: 'site_published', period: 'pub:1', headline: 'Published 2 changes', body: '', created_at: '2026-12-05T20:00:00Z' },
  { id: 'b', site_id: 'trash', kind: 'site_published', period: 'pub:2', headline: 'Published', body: '', created_at: '2026-12-02T17:00:00Z' },
];
ok('with the active sites given, a site in the Trash is left out', siteNews(notices, names, NOW, 12, new Set(), new Set(['live'])).map((n) => n.id).join() === 'a');
ok('…and its news comes back when the site is active again', siteNews(notices, names, NOW, 12, new Set(), new Set(['live', 'trash'])).map((n) => n.id).sort().join() === 'a,b');
ok('without the list (an older caller), every named site, as before', siteNews(notices, names, NOW).length === 2);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
