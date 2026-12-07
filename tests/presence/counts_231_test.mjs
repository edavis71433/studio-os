// ── Sales item 231 (live pass, Dec 6): one count, labelled the same everywhere ───────
//   deno run --allow-read --allow-env tests/presence/counts_231_test.mjs
// What was still off on Analytics, driven through the real code:
//  · a "Needs attention 1, 1 site needs a look" card in What stands out beside the "Needs you 4"
//    tile, which counts Home's own list: two sets with two names. The card is gone.
//  · "1 of 4 published client needs Google Search Console connected" while 3 of the 4 sites were
//    drafts: it is counted out of the sites Google can reach.
// Made-up names only.
import { portfolioInsights } from '../../supabase/functions/presence/analytics/compose.ts';
import { connectSearchWords } from '../../supabase/functions/presence/routes/analytics.ts';

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const NOW = Date.parse('2026-12-06T18:00:00Z');

{
  const sites = [
    { name: 'Greenway Gardens', attention: 2, leads_waiting: 1, visitors: 3, last_published_at: '2026-11-30T00:00:00Z' },
    { name: 'Quill Books', attention: 0, leads_waiting: 0, visitors: 0, last_published_at: null },
    { name: 'Blue Finch Café', attention: 1, leads_waiting: 0, visitors: 0, last_published_at: null },
  ];
  const { headline, insights } = portfolioInsights(sites, NOW);
  ok('What stands out has no Needs attention card of its own', !insights.some((i) => i.key === 'attention' || /Needs attention/.test(i.title)), JSON.stringify(insights.map((i) => i.title)));
  ok('…and still says what stands out about the 3 sites', headline === 'Across 3 sites, here’s what stands out.' && insights.some((i) => i.key === 'growing'), headline);
}
ok('Search Console: counted out of the published sites only', connectSearchWords(1, 1) === '1 of 1 published site needs Google Search Console connected', connectSearchWords(1, 1));
ok('…plural when there are more', connectSearchWords(2, 3) === '2 of 3 published sites need Google Search Console connected');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
