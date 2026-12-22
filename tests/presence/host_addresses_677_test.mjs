// ── A failed look-up of the host's own addresses is never kept, and never decides a deletion ──
//   deno run --allow-read --allow-env --allow-net tests/presence/host_addresses_677_test.mjs
// Builder item 677, finding F260 (review of Dec 13 2026). Netlify's addresses are looked up at check time and kept
// an hour. A look-up that failed was kept too, as a list with one address on it: for that hour a domain on Netlify's
// second address read "doesn't point here yet", an owner was told to delete it, and the same short list helped
// decide whether a site's hosting may be deleted under its domain. Drives the real lib/domain_health.ts and
// lib/hosting_guard.ts against stand-ins for the resolver and the host.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
for (const k of ['HOSTING_DOMAIN', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY']) Deno.env.delete(k);
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
installFakePostgrest();

const LB = 'apex-loadbalancer.netlify.com', FIRST = '75.2.60.5', SECOND = '99.83.231.61', SIX = '2600:1f18::1', OLD = '203.0.113.9';
const NUM = { A: 1, CNAME: 5, AAAA: 28 };
const reply = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
// the outside world: what each name answers, and which names the resolver can't answer for right now
const W = { dns: {}, down: new Map(), asked: [] };
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'dns.google') {
    const name = u.searchParams.get('name'), type = u.searchParams.get('type');
    W.asked.push(`${name} ${type}`);
    const how = W.down.get(name);
    if (how === 'refused') return reply({ Status: 2, Comment: 'server failure' });
    if (how === 'error') return reply({}, 503);
    if (how === 'gone') throw new TypeError('network down');
    return reply({ Status: 0, Answer: ((W.dns[name] || {})[type] || []).map((data) => ({ name: name + '.', type: NUM[type], data })) });
  }
  if (u.hostname === 'api.netlify.com') {
    if (u.pathname.endsWith('/ssl')) return reply({ state: 'issued', expires_at: '2027-06-01T00:00:00Z', domains: [] });
    const id = u.pathname.split('/').pop();
    return reply({ id, name: id, default_domain: `${id}.netlify.app`, custom_domain: null, domain_aliases: [], state: 'current' });
  }
  if (u.hostname === 'cloudflare-dns.com' || u.hostname.endsWith('.example') || u.hostname.endsWith('.netlify.app')) return reply({ Status: 3 }, 404);   // no page to compare with
  return inner(url, init);
};
const D = await import('../../supabase/functions/presence/lib/domain_health.ts');
const G = await import('../../supabase/functions/presence/lib/hosting_guard.ts');
/** One site of its own each time, so nothing kept for another one answers for it. */
let n = 0;
const world = (records) => {
  const id = `presence-${++n}`, domain = `bakery${n}.example`;
  W.dns = { [LB]: { A: [FIRST, SECOND], AAAA: [SIX] }, [`${id}.netlify.app`]: { A: ['18.208.88.157'], AAAA: ['2600:1f18::9'] }, [domain]: records };
  W.down = new Map(); W.asked = [];
  return { site: { id: `5e000000-0000-4000-8000-00000000000${n}`, custom_domain: domain, netlify_site_id: id }, target: `${id}.netlify.app`, domain };
};

for (const how of ['refused', 'error', 'gone']) {
  const { target } = world({});
  W.down.set(LB, how);
  await D.netlifyAddresses(target); await D.netlifyAddresses6(target);
  W.down.clear();
  const four = await D.netlifyAddresses(target), six = await D.netlifyAddresses6(target);
  ok(`a look-up that failed (${how}) isn't kept: the next check asks again and has both of Netlify's addresses`, four.has(SECOND) && six.has(SIX), JSON.stringify([[...four], [...six]]));
}
{
  const { target } = world({});
  W.down.set(target, 'refused');
  await D.netlifyAddresses(target);
  W.down.clear();
  ok('…nor one of the site’s own address on the host', (await D.netlifyAddresses(target)).has('18.208.88.157'));
  W.asked = [];
  await D.netlifyAddresses(target); await D.netlifyAddresses6(target); await D.netlifyAddresses6(target);
  ok('a list that came back whole is kept, as before', !W.asked.some((q) => q.endsWith(' A')) && W.asked.filter((q) => q === `${LB} AAAA`).length <= 1, W.asked.join(', '));
}
{
  const { target, domain, site } = world({ A: [FIRST, SECOND], AAAA: [SIX] });
  W.down.set(LB, 'refused');
  const c = await D.checkName(domain, target);
  ok('while Netlify’s addresses can’t be looked up, an owner is told to delete nothing', c.points === true && c.leftovers.length === 0, JSON.stringify(c));
  const t = await D.domainTruth(site, domain);
  ok('…so the list kept for the day names no record to delete', !t.checklist.some((l) => l.key.startsWith('leftover:')), JSON.stringify(t.checklist));
  W.down.clear();
  W.dns[domain] = { A: [FIRST, OLD], AAAA: ['2001:db8::7'] };
  const later = await D.checkName(domain, target);
  ok('…and a real old record is still named once they can be', JSON.stringify(later.leftovers) === JSON.stringify([OLD, '2001:db8::7']), JSON.stringify(later));
}
{
  const { target, domain, site } = world({ A: [SECOND] });
  W.down.set(LB, 'error');
  const h = await D.domainHealth(site);
  ok('a domain on an address the short list lacks isn’t told its records are wrong', !/don’t point at the site/.test(h.message) && /couldn’t check where/.test(h.message), h.message);
  const lines = D.domainChecklist({ domain, names: [await D.checkName(domain, target)], padlockOn: true, padlockNames: [], serving: 'unreachable' });
  ok('…and its line says it couldn’t be checked, not that it doesn’t point here', lines[0].ok === false && !/doesn’t point here/.test(lines[0].words) && /couldn’t check/.test(lines[0].words), JSON.stringify(lines[0]));
  W.down.clear();
  const again = await D.domainHealth(site);
  ok('…a minute later it reads as right', again.health === 'ok', JSON.stringify([again.health, again.message]));
}
{
  const { target, domain, site } = world({ A: [FIRST] });
  await D.netlifyAddresses(target);   // Netlify's own list is whole
  W.down.set(domain, 'refused');
  const h = await D.domainHealth(site), c = await D.checkName(domain, target);
  ok('the domain’s own look-up failing isn’t "no record found" either', /couldn’t check where/.test(h.message) && c.points === false && c.unsure === true, JSON.stringify([h.message, c]));
  W.down.clear(); W.dns[domain] = {};
  ok('…and a domain with no record still says so', /no record found/.test((await D.domainHealth(site)).message));
}
{
  const { site } = world({ A: [SECOND] });
  W.down.set(LB, 'refused');
  const hold = await G.domainStillPointsHere(site);
  ok('hosting is never deleted on a failed look-up of the host’s addresses', hold.held === true && hold.why === 'unknown', JSON.stringify(hold));
  ok('…and the studio is told why it stays', /couldn’t check where/.test(G.heldWords(hold)), G.heldWords(hold));
  W.down.clear();
  const next = await G.domainStillPointsHere(site);
  ok('…the next day’s look finds that the domain points here', next.held === true && next.why === 'points', JSON.stringify(next));
}
{
  const { site } = world({ A: [OLD] });
  const away = await G.domainStillPointsHere(site);
  ok('a domain that points elsewhere still lets the hosting go', away.held === false, JSON.stringify(away));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ THE HOST'S OWN ADDRESSES (builder 677, F260): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
