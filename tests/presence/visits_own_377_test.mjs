// ── Builder item 377: visits count only from the site's own addresses; the owner can opt a device out ──
//   deno run --allow-read --allow-env --allow-net tests/presence/visits_own_377_test.mjs
// The database is fake_pgrst. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { runTracker } from './tracker_run.mjs';
const db = installFakePostgrest({});
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const P = '../../supabase/functions/presence';
const C = await import(`${P}/routes/collect.ts`);
const { trackerScript } = await import(`${P}/lib/visits.ts`);
const SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', BARE = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
db.reset({ presence_sites: [{ id: SITE, custom_domain: 'www.pine-and-pour.example' }, { id: BARE, custom_domain: null }], presence_visits: [], presence_locations: [] });
{
  const hosts = await C.siteHosts(SITE);
  ok('377: a site’s own addresses: its domain, with and without www, and its built-in address', hosts && ['www.pine-and-pour.example', 'pine-and-pour.example', 'presence-aaaaaaaa1111.netlify.app'].every((h) => hosts.has(h)) && hosts.size === 3, JSON.stringify([...(hosts || [])]));
  ok('377: a visit from one of them counts; from anywhere else it doesn’t', C.fromOwnAddress('pine-and-pour.example', hosts) && C.fromOwnAddress('PRESENCE-aaaaaaaa1111.netlify.app', hosts) && !C.fromOwnAddress('copy-of-the-site.example', hosts) && !C.fromOwnAddress('abc--presence-aaaaaaaa1111.netlify.app', hosts));
  ok('377: a beacon that names no page, or a site that couldn’t be read, still counts', C.fromOwnAddress('', hosts) && C.fromOwnAddress('anywhere.example', null));
  const bare = await C.siteHosts(BARE);
  ok('377: a site with no domain yet counts only at its built-in address', bare.size === 1 && bare.has('presence-bbbbbbbb2222.netlify.app'));
  const send = async (origin) => {
    const before = (db.tables.presence_visits || []).length;
    await C.handleCollect(new Request('https://fn.test/px/' + SITE, { method: 'POST', headers: { origin, 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15', 'x-forwarded-for': '203.0.113.' + Math.floor(Math.random() * 200) }, body: JSON.stringify({ k: 'pageview', p: '/' }) }), SITE, {});
    return (db.tables.presence_visits || []).length - before;
  };
  ok('377: the collector keeps a visit from the site', (await send('https://pine-and-pour.example')) === 1);
  ok('377: …and drops one from a page that isn’t the site', (await send('https://copy-of-the-site.example')) === 0);
}
{
  // "Don't count my visits on this device" opens the site with ?dds-nocount=1. The counter keeps one note
  // in that browser for this site, and sends nothing from it after that; ?dds-nocount=0 takes it away.
  // A visitor gets nothing kept. The counter runs here in a stand-in browser (tracker_run.mjs).
  const t = trackerScript(SITE, 'https://fn.test');
  const store = {};
  const visit = runTracker(t, { search: '', store });
  ok('377: a visitor: counted, and nothing kept in their browser', visit.sent.length === 1 && visit.writes.length === 0 && Object.keys(store).length === 0);
  const press = runTracker(t, { search: '?dds-nocount=1', store });
  ok('377: the owner’s press: one note, dds-nocount, and this visit isn’t counted', JSON.stringify(press.writes) === JSON.stringify([['set', 'dds-nocount', '1']]) && press.sent.length === 0 && store['dds-nocount'] === '1');
  ok('377: …and the flag leaves the address at once, so a copied link can’t switch anyone else off', press.address === '/menu/');
  const later = runTracker(t, { search: '?utm_source=flyer', store });
  ok('377: that browser’s later visits aren’t counted, and nothing more is written', later.sent.length === 0 && later.writes.length === 0 && later.address === null);
  const back = runTracker(t, { search: '?utm_source=flyer&dds-nocount=0', hash: '#hours', store });
  ok('377: ?dds-nocount=0 takes the note away and counts again, keeping the rest of the address', JSON.stringify(back.writes) === JSON.stringify([['remove', 'dds-nocount']]) && back.sent.length === 1 && back.sent[0].u.s === 'flyer' && back.address === '/menu/?utm_source=flyer#hours' && !('dds-nocount' in store));
  const other = { 'someone-else': 'x' };
  const mixed = runTracker(t, { search: '?dds-nocount=1&page=2', store: other });
  ok('377: only its own key is touched, and the rest of the address stays', mixed.writes.every((w) => w[1] === 'dds-nocount') && other['someone-else'] === 'x' && mixed.address === '/menu/?page=2');
  const dnt = runTracker(t, { search: '?dds-nocount=1', dnt: true, store: {} });
  ok('377: Do Not Track and Global Privacy Control still come first: nothing sent, nothing kept', dnt.sent.length === 0 && dnt.writes.length === 0 && runTracker(t, { search: '?dds-nocount=1', gpc: true, store: {} }).writes.length === 0);
  ok('377: no cookie, no session storage', !/document\.cookie|sessionStorage/.test(t));
}
const failed = results.filter((r) => !r.p);
console.log(`\n════ VISITS FROM THE SITE ITSELF (377): ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
