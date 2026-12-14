// ── One "is it live" rule, one list of a site's own pages (builder item 680) ──────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/one_live_rule_680_test.mjs
// Two hand-kept copies that drifted (report L15, 19h and 19j):
//   · the launch checklist ticked "Website published" from the last publish date alone, so a site
//     taken offline still ticked it; lib/site_live.ts is the one rule everywhere else;
//   · the forwards' "this site's own pages" were two lists, 13 in routes/search.ts and 6 in
//     routes/site_import.ts, so an imported page whose old address is /faq could get a forward from a
//     built-in page's address. Both now read one list.
Deno.env.set('SUPABASE_URL', 'https://db.test');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest({});
const realFetch = globalThis.fetch;
globalThis.fetch = (u, i) => (String(u).startsWith('https://db.test/') ? realFetch(u, i) : Promise.resolve(new Response('', { status: 404 })));

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const { siteLaunchChecklist } = await import('../../supabase/functions/presence/routes/services.ts');

const SITE = { id: '68000000-0000-4000-8000-000000000001', client_id: '68000000-0000-4000-8000-000000000002', status: 'live', last_published_at: '2026-12-01T18:00:00Z', template_slug: 'meadow', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const step = (c, name) => (c.items || c.steps || c).find?.((s) => s.step === name) || (c.items || c.steps || []).find((s) => s.step === name);
const seed = (offline) => { db.tables.presence_sites = [{ ...SITE, offline_at: offline ? '2026-12-05T18:00:00Z' : null, uptime_fail_streak: 0 }]; };

seed(false);
const live = await siteLaunchChecklist(SITE);
ok('a published site that is up ticks "Website published"', step(live, 'Website published')?.state === 'done', JSON.stringify(step(live, 'Website published')));
seed(true);
const off = await siteLaunchChecklist(SITE);
ok('a site taken offline does not tick "Website published" (the one live rule, lib/site_live.ts)', step(off, 'Website published')?.state === 'todo', JSON.stringify(step(off, 'Website published')));

// ── the one list of a site's own pages ──
const { SITE_OWN_PAGES } = await import('../../supabase/functions/presence/lib/site_pages.ts');
const { FIXED } = await import('../../supabase/functions/presence/routes/search.ts');
const { importOwnPages } = await import('../../supabase/functions/presence/routes/site_import.ts');
ok('one list of a site\'s own pages, with the built-in pages in it', Array.isArray(SITE_OWN_PAGES) && ['/faq/', '/services/', '/contact/', '/about/', '/menu/'].every((p) => SITE_OWN_PAGES.includes(p)), JSON.stringify(SITE_OWN_PAGES));
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
ok('…the forwards\' rule (search.ts) holds exactly that list', same(FIXED, SITE_OWN_PAGES));
const own = importOwnPages([{ slug: 'our-story' }]);
ok('…and the old-site import\'s forwards hold all of it, with the site\'s own pages beside it (it had six of the thirteen)', SITE_OWN_PAGES.every((p) => own.has(p)) && own.has('/our-story/') && own.size === SITE_OWN_PAGES.length + 1);

const passed = results.filter((r) => r.p).length;
console.log(`\n════ ONE LIVE RULE, ONE PAGE LIST: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
