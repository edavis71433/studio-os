// ── Builder item 377: visits count only from the site's own addresses; a device can opt out ──
//   deno run --allow-read --allow-env --allow-net tests/presence/visits_own_377_test.mjs
// The database is fake_pgrst. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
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
  const t = trackerScript(SITE, 'https://fn.test');
  ok('377: the counter reads ?dds-nocount, keeps the flag on this device, and sends nothing while it is set', /dds-nocount=\(\[01\]\)/.test(t) && /localStorage\.setItem\('dds-nocount','1'\)/.test(t) && /localStorage\.getItem\('dds-nocount'\)==='1'\)return/.test(t) && /localStorage\.removeItem\('dds-nocount'\)/.test(t));
  ok('377: Do Not Track and Global Privacy Control still come first', t.indexOf('globalPrivacyControl') < t.indexOf('dds-nocount'));
}
const failed = results.filter((r) => !r.p);
console.log(`\n════ VISITS FROM THE SITE ITSELF (377): ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
