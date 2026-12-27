// ── The question the restore rehearsal asks is one the server answers (builder item 952) ──────
//   deno run --allow-read --allow-env --allow-net tests/presence/restore_rehearsal_question_952_test.mjs
// Once a week scripts/restore-rehearsal.sh loads the daily copy into a scratch database and asks the app's server for
// one client's website, as somebody on that client's studio's team. It runs a week at a time, on GitHub's machine, so a
// change to that route, its headers or a column the question is found with would show days later, as a failed rehearsal
// with nothing wrong in the copy. This holds the two together on every pull request: the script's own headers go to the
// real router, its answer is judged by the script's own rule, and every column its query names is one the migrations make.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { schemaFromMigrations } from './schema_from_migrations.mjs';
import { pinClock } from './clock.mjs';
let pass = 0, fail = 0; const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const SH = Deno.readTextFileSync(new URL('../../scripts/restore-rehearsal.sh', import.meta.url));

// ═══ who it asks about ═══
const sql = SH.match(/"\s*(select m\.agency_id, m\.user_id, s\.id[\s\S]*?limit \d+)"/)?.[1] || '';
const S = { ...schemaFromMigrations(), 'auth.users': Object.fromEntries(['id', 'deleted_at', 'banned_until'].map((c) => [c, {}])) };   // Supabase's own table: the three columns it reads
const alias = Object.fromEntries([...sql.matchAll(/(?:from|join) (?:public\.)?([a-z_.]+) (\w+)\b/g)].map((m) => [m[2], m[1]]));
const named = [...sql.matchAll(/\b([a-z])\.([a-z_]+)\b/g)].map((m) => [alias[m[1]], m[2]]);
ok('the query is found, over seven tables', Object.keys(alias).length === 7 && named.length > 20, JSON.stringify(alias));
ok('every table and column it names is there', named.every(([t, c]) => t && S[t] && c in S[t]), JSON.stringify(named.filter(([t, c]) => !t || !S[t] || !(c in S[t]))));
const lists = (t, c, words) => { const l = S[t][c].lists || []; return !l.length || words.every((w) => l.every((x) => x.allowed.includes(w))); };
ok('…and every word it looks for is one the column takes', lists('presence_agency_members', 'role', ['owner', 'admin', 'account_manager']) && lists('presence_agency_members', 'status', ['active']) && lists('presence_agencies', 'status', ['active']) && lists('presence_agency_clients', 'status', ['active']) && lists('presence_entitlements', 'status', ['active']) && lists('presence_entitlements', 'product', ['presence']));

// ═══ what it asks, put to the real router ═══
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const restore = pinClock('2026-12-22T18:00:00Z');
const site = (id, client) => ({ id, client_id: client, status: 'live', last_published_at: null, template_slug: 'atelier', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' });
const PERSON = uuid('a'), STUDIO = uuid('5'), OTHER = uuid('6'), HERS = uuid('2'), THEIRS = uuid('3');
const db = installFakePostgrest({ users: { 'the-pass': { id: PERSON, email: 'studio@example.test' } }, ownSite: {} });
const seat = (id, agency, role) => ({ id, agency_id: agency, email: 'studio@example.test', role, user_id: PERSON, status: 'active', created_at: '2026-01-01T00:00:00Z' });
const world = (role) => ({ memberships: [], contacts: [], presence_site_members: [], presence_scoped_access_events: [],
  clients: [{ id: uuid('b'), tenant_id: uuid('9'), email: 'one@example.test' }, { id: uuid('c'), tenant_id: uuid('9'), email: 'two@example.test' }],
  presence_sites: [site(HERS, uuid('b')), site(THEIRS, uuid('c'))],
  presence_entitlements: [uuid('b'), uuid('c')].map((client_id) => ({ client_id, product: 'presence', status: 'active', plan: 'presence' })),
  presence_agencies: [STUDIO, OTHER].map((id, n) => ({ id, name: `Studio ${n}`, status: 'active', seat_limit: 5, client_limit: 50, plan: 'agency', branding: {} })),
  presence_agency_members: [seat(uuid('7'), OTHER, 'owner'), seat(uuid('8'), STUDIO, role)],   // two studios: the header says which
  presence_agency_clients: [{ agency_id: STUDIO, site_id: HERS, status: 'active' }, { agency_id: OTHER, site_id: THEIRS, status: 'active' }],
  presence_identity: [{ site_id: HERS, business_name: 'Maple Bakery' }, { site_id: THEIRS, business_name: 'Elm Books' }] });
const queue = []; let wake = null;
Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
Deno.serveHttp = () => ({ nextRequest: () => new Promise((r) => { if (queue.length) r(queue.shift()); else wake = r; }), close() {} });
await import('../../supabase/functions/presence/index.ts');
const send = (request) => new Promise((resolve) => { const ev = { request, respondWith: async (r) => { resolve(await r); } }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
// the script's own headers, with this world's values in its variables
const from = SH.indexOf('code=$(curl -sS -o "$WORK/answer.json"'), call = SH.slice(from, SH.indexOf('|| code=000', from));
const ask = async (studio, siteId, pass = 'the-pass') => {
  const value = { ANON_KEY: 'scratch-anon', token: pass, studio, site: siteId, API_URL: 'http://stub.local' }, fill = (s) => s.replace(/\$(\w+)/g, (_, k) => value[k]);
  const r = await send(new Request(fill(call.match(/"(\$API_URL[^"]*)"/)[1]), { headers: Object.fromEntries([...call.matchAll(/-H "([^:"]+): ([^"]+)"/g)].map((m) => [m[1], fill(m[2])])) }));
  return { status: r.status, body: await r.json().catch(() => null) };
};
// the script's own rule for a yes, read as jq reads it: parts joined by "and", each a place in the answer, or the kind of thing there, and what it has to be
const at = (v, path) => path.split('.').filter(Boolean).reduce((o, k) => o?.[k] ?? null, v), kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
const rule = (SH.match(/jq -e --arg s "\$site" '([^']+)'/)?.[1] || '').split(' and ').map((p) => p.match(/^(?:\((\.[\w.]+) \| type\)|(\.[\w.]+)) == (?:\$(s)|"(\w+)")$/));
const good = (a, siteId) => a.status === 200 && rule.every((m) => m && (m[1] ? kind(at(a.body, m[1])) : at(a.body, m[2])) === (m[3] ? siteId : m[4]));
ok('the script asks one route, with five headers, and its rule for a yes is one this can read', call.includes('/functions/v1/presence/site"') && (call.match(/-H "/g) || []).length === 5 && rule.length === 2 && rule.every(Boolean));
for (const role of ['owner', 'admin', 'account_manager']) {
  db.reset(world(role)); const a = await ask(STUDIO, HERS);
  ok(`somebody on the client's studio's team (${role}) is answered with that client's website and business`, good(a, HERS) && a.body.data.identity.business_name === 'Maple Bakery', JSON.stringify([a.status, a.body])?.slice(0, 300));
}
{ db.reset(world('owner')); const wrong = await ask(OTHER, HERS), stranger = await ask(STUDIO, HERS, 'no-such-pass');
  ok('…the other studio of the same person is refused, and so is a pass the sign-in service doesn\'t know: a yes means something', !good(wrong, HERS) && wrong.status >= 400 && stranger.status === 401, JSON.stringify([wrong.status, stranger.status])); }
{ db.reset({ ...world('owner'), presence_identity: [] }); const a = await ask(STUDIO, HERS); ok('…a website whose business details didn\'t come back is not a yes', !good(a, HERS), JSON.stringify(a.body)?.slice(0, 200)); }
restore();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
