// ── Builder item 761: a fresh server's first answer is the one every later server gives ─────
//   deno run --allow-read --allow-env --allow-net tests/presence/fresh_server_761_test.mjs
// Each route file loads the first time it is asked for. The kinds of business the studio knows (industry/registry.ts)
// are put on their list by another file as it loads (industry/compose.ts), and the server used to load that file at the
// start for everyone. Once routes loaded late, nothing the marketplace route loads did, so until some other call had
// brought it in, an owner with a restaurant site read "Generic Business pages" on Today and lost two of four lines,
// staff saw 1 kind of business and not 5, preparing the restaurant one was "No such pack", and undoing its install
// saved "Remove Generic Business" (review of Dec 21). Each question below is a fresh server's very first, asked of the
// real router in a worker of its own (fresh_server.mjs), beside the same question to a server that has loaded every
// route. cold_start_size_505_test.mjs finds any other file that fills a list this way.
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + (typeof note === 'string' ? note : JSON.stringify(note)).slice(0, 500)}`); };

const id = (k, n) => `${k}000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const SITE = id('5a', 1), CLIENT = id('cc', 1), OP = id('09', 1), OWNER = id('0e', 1), STAFF = id('0e', 2);
const world = {
  users: { 'jwt-owner': { id: OWNER, email: 'owner@marlow.example' }, 'jwt-staff': { id: STAFF, email: 'help@platform.example' } },
  ownSite: { 'jwt-owner': SITE },
  tables: {
    memberships: [{ user_id: STAFF, tenant_id: '00000000-0000-0000-0000-000000000001', role: 'admin', updated_at: '2026-01-01T00:00:00Z' }], tenants: [],
    clients: [{ id: CLIENT, name: 'Marlow Kitchen', email: 'owner@marlow.example', user_id: OWNER }],
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', template_slug: 'restaurant-classic', template_version: '1.0.0' }],
    presence_entitlements: [{ client_id: CLIENT, product: 'presence', status: 'active', plan: 'studio_os' }],
    presence_identity: [{ site_id: SITE, business_name: 'Marlow Kitchen' }],
    presence_pack_installs: [{ pack_key: 'restaurant', scope: 'global', version: '1.0.0', state: 'enabled', enabled: true }],
    presence_pack_operations: [{ id: OP, site_id: '00000000-0000-0000-0000-000000000000', op: 'install', pack_key: 'restaurant', version: '1.0.0', title: 'Install Restaurant', status: 'executed', blocked: [], rollback: 'Remove it.', created_at: '2026-12-01T00:00:00Z' }],
  },
};
const PRESENCE = new URL('../../supabase/functions/presence/', import.meta.url);
/** Ask one server these questions, in turn, once it has loaded `before` on top of what a wake loads. */
const ask = (asks, before = []) => new Promise((resolve) => {
  const w = new Worker(new URL('./fresh_server.mjs', import.meta.url).href, { type: 'module' });
  const end = (error, answers) => { w.terminate(); resolve(asks.map((_, i) => answers?.[i] || { status: 0, body: null, tables: {}, error })); };
  w.onmessage = ({ data }) => end(data.error, data.answers);
  w.onerror = (e) => { e.preventDefault(); end(e.message); };
  w.postMessage({ ...world, before, asks });
});
const everyRoute = ['agency/routes.ts', ...[...Deno.readDirSync(new URL('routes/', PRESENCE))].map((e) => e.name).filter((n) => n.endsWith('.ts')).sort().map((n) => `routes/${n}`)];
// ids and times differ from one server to the next; nothing else may
const plain = (v) => JSON.parse(JSON.stringify(v ?? null, (k, x) => (k === 'id' || /_at$/.test(k) ? undefined : x)));
const same = (a, b) => JSON.stringify(plain(a)) === JSON.stringify(plain(b));

const newest = (r) => (r.tables?.presence_pack_operations || []).filter((x) => x.id !== OP).at(-1) || {};
const QUESTIONS = [
  { name: 'an owner’s Today, on a restaurant site', jwt: 'jwt-owner', route: '/marketplace/features',
    right: (r) => r.status === 200 && r.body.data.features.length === 4 && r.body.data.features.some((f) => /^Restaurant pages/.test(f.name || f.title || f)) && !/Generic/.test(JSON.stringify(r.body)) },
  { name: 'the kinds of business, for staff', jwt: 'jwt-staff', route: '/marketplace',
    right: (r) => r.status === 200 && r.body.data.platform_packs === 5 && ['generic', 'restaurant', 'coffee_shop', 'home_services', 'pet_grooming'].every((k) => r.body.data.packs.some((p) => p.key === k)) },
  { name: 'preparing the coffee shop one', jwt: 'jwt-staff', route: '/marketplace/coffee_shop/prepare', method: 'POST', body: { op: 'install' },
    right: (r) => r.status === 200 && r.body.data.pack_key === 'coffee_shop' && newest(r).title === 'Install Coffee Shop' },
  { name: 'undoing the restaurant one', jwt: 'jwt-staff', route: `/marketplace/operations/${OP}/rollback`, method: 'POST', body: {},
    right: (r) => r.status === 200 && newest(r).title === 'Remove Restaurant' && newest(r).pack_key === 'restaurant' },
];
ok('the list of routes is read here (guard against an empty list)', everyRoute.length > 100 && everyRoute.includes('routes/marketplace.ts'), `${everyRoute.length}`);
const asks = QUESTIONS.map(({ route, method, jwt, body }) => ({ route, method, jwt, body }));
const [late, ...fresh] = await Promise.all([ask(asks, everyRoute), ...asks.map((q) => ask([q]).then(([a]) => a))]);
for (const [i, { name, right }] of QUESTIONS.entries()) {
  const [a, b] = [fresh[i], late[i]];
  ok(`${name}: right when it is a fresh server’s first question`, !a.error && right(a), a.error || { status: a.status, body: a.body, saved: newest(a).title });
  ok(`${name}: the same from a server that has loaded every route`, !b.error && right(b) && same(a.body, b.body), b.error || { status: b.status, body: b.body });
}

const passed = results.filter(Boolean).length;
console.log(`\n════ A FRESH SERVER’S FIRST ANSWER, ITEM 761: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
