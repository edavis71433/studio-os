// ── Builder item 732: moving a site's old addresses, past the first line and past 1,000 ─────────
//   deno run --allow-read --allow-env --allow-net tests/presence/old_addresses_732_test.mjs
//
// Review Dec 13: L08 #9 a pasted list lost its first line when it was bare names ("about-us,
// about"), and everything past line 1,000, with "0 skipped"; L13 #3 past 1,000 kept addresses the
// list showed 1,000, the check refused the rest as "not on the kept list" and the card counted
// 1,000; L15 #11 the Search tab said "50 forwarded" for any site with more. The database here gives
// no read more than 1,000 rows, as the real one does. Every business here is made up.
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest({ columns: true, maxRows: 1000, unique: { presence_old_pages: [['site_id', 'path']], presence_old_sites: [['site_id']], presence_redirects: [['site_id', 'from_path']] } });
const R = await import('../../supabase/functions/presence/lib/redirect_import.ts');
const O = await import('../../supabase/functions/presence/routes/old_addresses.ts');
const S = await import('../../supabase/functions/presence/routes/search_tab.ts');
const H = await import('../../supabase/functions/presence/routes/search.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };

// ═══ L08 #9: the pasted list ═══
{
  const bare = R.parseRedirectList('about-us, about\nour-team, about');
  ok('L08 #9: a list that starts with bare names keeps its first line', bare.pairs.length === 2 && bare.pairs[0].from === 'about-us', JSON.stringify(bare));
  const head = R.parseRedirectList('Old URL,New URL\n/about-us,/about/');
  ok('L08 #9: a real heading is still left out', head.pairs.length === 1 && head.pairs[0].from === '/about-us', JSON.stringify(head.pairs));
  ok('L08 #9: so is "from, to"', R.parseRedirectList('from\tto\n/a\t/b').pairs.length === 1);
  ok('S8 (PR 703 review): a heading left out is said in the plan, never silently', head.problems.some((p) => p.line === 1 && /heading and left out/.test(p.reason)));
  ok('S8: a first pair where only one cell reads like a heading is kept ("where we are, about")', R.parseRedirectList('where we are, about\n/x,/y').pairs.length === 2);
  const long = R.parseRedirectList(Array.from({ length: 1200 }, (_, i) => `/old-${i + 1},/new/`).join('\n'));
  const said = long.problems.find((p) => /200 more lines/.test(p.reason));
  ok('L08 #9: past 1,000 lines, the lines not read are counted and said', long.pairs.length === 1000 && !!said, JSON.stringify(long.problems.slice(0, 2)));
  const plan = R.planImport({ ...long, existing: [], ownPages: new Set(['/']) });
  ok('L08 #9: …so the plan does not say "0 skipped"', plan.skipped >= 1, `skipped ${plan.skipped}`);
}

// ═══ L13 #3: the kept list past 1,000 ═══
const SITE = 'dddd1111-2222-4333-8444-555566667777';
const cors = {};
const owner = { kind: 'client', userId: 'u1', email: 'owner@shop.example', requestId: 't' };
const site = (x = {}) => ({ id: SITE, client_id: 'c1', edition: 'presence', status: 'live', netlify_site_id: 'nf1', custom_domain: 'shop.example', last_published_at: '2026-12-01T00:00:00Z', template_slug: 'harbor', template_version: '1.0.0', ...x });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const kept = Array.from({ length: 1500 }, (_, i) => ({ site_id: SITE, path: `/product/item-${String(i + 1).padStart(4, '0')}/`, from_host: 'old-shop.example', source: 'sitemap', kept_at: '2026-12-01T00:00:00Z' }));
db.reset({
  presence_sites: [site()], presence_settings: [{ site_id: SITE, pages: [], nav: [], industry_key: 'retail' }], presence_posts: [], presence_faqs: [],
  presence_old_pages: kept, presence_old_sites: [{ site_id: SITE, host: 'old-shop.example', read_at: '2026-12-01T00:00:00Z', pages: 1500, facts: {} }],
  presence_redirects: Array.from({ length: 120 }, (_, i) => ({ site_id: SITE, from_path: `/old-${i + 1}/`, to_path: i === 119 ? 'https://partner-shop.example/' : '/' })),
  presence_monitor_connections: [], presence_visits: [], presence_change_events: [], presence_identity: [{ site_id: SITE, seo_title: 'Shop', seo_description: 'A shop' }],
});
{
  const list = await res(await O.handleOldPagesList(site(), cors));
  ok('L13 #3: the kept list shows all 1,500', list.status === 200 && (list.body?.data?.pages || []).length === 1500 && list.body?.data?.total === 1500, `${(list.body?.data?.pages || []).length} shown, total ${list.body?.data?.total}`);
  const add = await O.keepOldAddresses(SITE, 'old-shop.example', ['/product/item-0001/', '/product/item-1499/', '/brand-new/'], 'list');
  ok('L13 #3: keeping more knows all 1,500 already kept: only the new one is added', add.ok && add.added === 1 && add.total === 1501, JSON.stringify(add));
  const mv = await res(await O.handleMove(site(), cors));
  ok('L13 #3: the move card reads every kept address', mv.status === 200 && JSON.stringify(mv.body).includes('1501'), JSON.stringify(mv.body?.data?.steps?.[0] || mv.body).slice(0, 300));
}

// ═══ builder item 822's column check: the Google tag from the old site ═══
// The move page asked the site's settings for "ad_tags", a column they never had (0155 made google_tag_id), so a tag
// already on the new site was always listed as still to bring.
{
  const move = async (tag) => { db.tables.presence_settings[0].google_tag_id = tag; db.tables.presence_old_sites[0].facts = { tags: ['G-ABC1234567'] }; return JSON.stringify((await res(await O.handleMove(site(), cors))).body); };
  ok('822: the old site’s Google tag, already on the new one, is said to be there', (await move('G-ABC1234567')).includes('Its analytics tag G-ABC1234567 is on the new site.'));
  ok('822: …and one that isn’t yet, isn’t', !(await move('')).includes('is on the new site.'));
  db.tables.presence_old_sites[0].facts = {}; db.tables.presence_settings[0].google_tag_id = '';
}

// ═══ L15 #11: the Search tab's count, and the link check's outside forwards ═══
{
  const x = await S.searchTabExtras(site(), { address: null, consoleConnected: false, listingConnected: false, period: null, review: null });
  ok('L15 #11: the Search tab counts all 120 forwards, not 50', x.tools.redirects === 120, String(x.tools.redirects));
  const asked = [];
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => { const u = String(url); if (u.startsWith('https://partner-shop.example')) { asked.push(u); return new Response('ok', { status: 200 }); } return inner(url, init); };
  const h = await res(await H.handleSearchHealth(site(), cors));
  globalThis.fetch = inner;
  ok('L15 #11: the link check looks at a forward to another website past the first 50', h.status === 200 && asked.length >= 1, JSON.stringify(h.body?.data?.links || h.body).slice(0, 200));
}

const failed = results.filter((r) => !r.p);
console.log(`\n════ OLD ADDRESSES, ITEM 732: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
