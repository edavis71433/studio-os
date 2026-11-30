// ── Builder item 548: a kit for a bad day ──
//   deno run --allow-read --allow-env tests/presence/bad_day_kit_548_test.mjs
// Whole-product check of Nov 29 2026: the run sheet had nothing for a data leak, both alarms
// ended as an email, and every account was in one person's name. Now: one notice at the top of
// every client's portal, set on Health; an "If I can't work" list on Health, never the codes; and
// a status address an outside monitor can ring a phone from. The run sheet's new pages are words.
// The pure rules first, then the real routes and the portal's context against stubs.
import { pinClock } from './clock.mjs';
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY', SITE_URL: 'https://app.example' })) Deno.env.set(k, v);

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };
const P = '../../supabase/functions/presence';
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const reply = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'content-range': '*/0' } });
const NOW = '2026-11-30T18:00:00.000Z';

const N = await import(`${P}/lib/portal_notice.ts`);
const A = await import(`${P}/lib/outside_accounts.ts`);

// ═══ the notice's rules ═══
{
  const c = (b) => N.checkNotice(b, NOW);
  ok('a notice needs words, at most 300 characters, plain text', !c({}).ok && !c({ text: '   ' }).ok && /300 characters/.test(c({ text: 'x'.repeat(301) }).message) && /no < or >/.test(c({ text: 'see <a href=x>' }).message));
  const good = c({ text: '  Email is slow   today.\nWe’re on it. ', tone: 'warn', until: '2026-12-01T18:00:00Z' });
  ok('…tidied, with its kind and its end time', good.ok && good.notice.text === 'Email is slow today. We’re on it.' && good.notice.tone === 'warn' && good.notice.until === '2026-12-01T18:00:00.000Z', JSON.stringify(good));
  ok('…information unless it says warning; no end time is fine', c({ text: 'Hi', tone: 'loud' }).notice.tone === 'info' && c({ text: 'Hi' }).notice.until === null);
  ok('…an end time that has passed, or isn’t one, is refused', /already passed/.test(c({ text: 'Hi', until: '2026-11-30T17:00:00Z' }).message) && /isn’t a date/.test(c({ text: 'Hi', until: 'soon' }).message));
  ok('the notice clients see: none, ended, or live', N.liveNotice(null, NOW) === null && N.liveNotice({ text: 'Hi', until: '2026-11-30T17:59:59Z' }, NOW) === null && N.liveNotice({ text: 'Hi', tone: 'warn', until: '2026-12-01T00:00:00Z' }, NOW)?.tone === 'warn' && N.liveNotice({ text: '' }, NOW) === null);
}

// ═══ "If I can't work": never the codes ═══
{
  const codes = ['12345678', 'backup code 1234 5678', 'a1b2c-3d4e5 f6g7h-8i9j0', 'Gx8kQ2mP9vL4wR7tZ', 'recovery: 4f3a-9c2e-77b1'];
  const fine = ['Sam Davis, sam@studio.example', 'In the 1Password vault called Studio', 'Sam, 818 555 1234', 'https://example.com/help/abc123def456ghi789', 'Printed, in the office safe, envelope B', 'two-step codes are in the password manager'];
  ok('a line that looks like a code is refused', codes.every((x) => A.looksLikeCode(x)), codes.filter((x) => !A.looksLikeCode(x)).join(' | '));
  ok('…a name, an email, a phone with spaces, an address and a place are fine', fine.every((x) => !A.looksLikeCode(x)), fine.filter((x) => A.looksLikeCode(x)).join(' | '));
  const keys = A.BACKUP_ACCOUNTS.map((a) => a.key);
  ok('the list: the five checked accounts and the five others Studio OS runs on', JSON.stringify(keys) === JSON.stringify(['supabase', 'github', 'netlify', 'stripe', 'resend', 'domain', 'google', 'anthropic', 'cloudflare', 'passwords']) && A.BACKUP_ACCOUNTS.every((a) => a.runs && a.name));
  const lines = A.backupLines([{ account: 'github', second_person: 'Sam', codes_kept: 'Vault', updated_at: NOW, updated_by: 'o@x' }, { account: 'gone', second_person: 'x', codes_kept: 'y', updated_at: NOW, updated_by: '' }]);
  ok('…each with what the owner wrote, an old account dropped', lines.length === 10 && lines.find((l) => l.key === 'github').second_person === 'Sam' && lines.find((l) => l.key === 'supabase').second_person === '' && !lines.some((l) => l.key === 'gone'));
}

// ═══ the routes on Health ═══
const OWNER = { kind: 'staff', userId: 'u-owner', role: 'owner', email: 'owner@platform.example' };
const HELPER = { kind: 'staff', userId: 'u-help', role: 'support', email: 'helper@platform.example' };
let db;
const fresh = (over = {}) => { db = { backups: [], ops: { id: 1 }, before0357: false, writes: [], ...over }; };
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)); const method = (init.method || 'GET').toUpperCase(); const q = decodeURIComponent(u.search);
  const table = u.pathname.replace('/rest/v1/', '');
  if (table === 'platform_account_backups') {
    if (db.before0357) return reply({ code: '42P01', message: 'relation "public.platform_account_backups" does not exist' }, 404);
    if (method === 'GET') return reply(db.backups);
    const b = JSON.parse(init.body); db.writes.push({ table, b, q });
    db.backups = [...db.backups.filter((r) => r.account !== b.account), b]; return reply(null, 201);
  }
  if (table === 'presence_ops_state') {
    if (db.before0357 && (q.includes('portal_notice') || String(init.body || '').includes('portal_notice'))) return reply({ code: '42703', message: 'column presence_ops_state.portal_notice does not exist' }, 400);
    if (method === 'GET') return reply([db.ops]);
    const b = JSON.parse(init.body); db.writes.push({ table, b, q }); db.ops = { ...db.ops, ...b }; return reply(null, 201);
  }
  if (u.pathname === '/auth/v1/user') return reply({}, 401);
  return reply([]);
};
const { handleAdmin } = await import(`${P}/routes/admin.ts`);
const call = async (principal, method, route, body) => {
  const res = await quiet(() => handleAdmin(new Request('http://stub.local/functions/v1/presence' + route, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }), route, method, principal, {}));
  return { status: res.status, body: await res.json() };
};
const restore = pinClock(NOW);
try {
  fresh();
  const l = await call(OWNER, 'GET', '/admin/if-i-cant');
  ok('If I can’t work: every account, none covered yet, the owner may write', l.status === 200 && l.body.data.accounts.length === 10 && l.body.data.covered === 0 && l.body.data.can_edit === true && l.body.data.ready === true && l.body.data.max === 200);
  ok('…other staff read it but can’t write', (await call(HELPER, 'GET', '/admin/if-i-cant')).body.data.can_edit === false && (await call(HELPER, 'PUT', '/admin/if-i-cant/github', { second_person: 'Me' })).status === 403 && db.writes.length === 0);
  const s = await call(OWNER, 'PUT', '/admin/if-i-cant/github', { second_person: '  Sam Davis,   sam@studio.example ', codes_kept: 'In the password manager, vault Studio' });
  const w = db.writes[0] || { b: {} };
  ok('the owner writes one account’s two lines, tidied, with who and when', s.status === 200 && w.b.account === 'github' && w.b.second_person === 'Sam Davis, sam@studio.example' && w.b.codes_kept === 'In the password manager, vault Studio' && w.b.updated_by === 'owner@platform.example' && w.b.updated_at === NOW && /on_conflict=account/.test(w.q), JSON.stringify(w));
  ok('…and the list comes back with one covered', s.body.data.covered === 1 && s.body.data.accounts.find((a) => a.key === 'github').second_person === 'Sam Davis, sam@studio.example');
  const code = await call(OWNER, 'PUT', '/admin/if-i-cant/stripe', { second_person: 'Sam', codes_kept: 'a1b2c-3d4e5' });
  ok('a code is refused, plainly, and nothing is written', code.status === 400 && code.body.error === 'looks_like_code' && /never a code itself/.test(code.body.message) && db.writes.length === 1);
  ok('…as is a line over 200 characters, and an account not on the list', (await call(OWNER, 'PUT', '/admin/if-i-cant/stripe', { second_person: 'x'.repeat(201) })).status === 400 && (await call(OWNER, 'PUT', '/admin/if-i-cant/myspace', { second_person: 'x' })).status === 404 && db.writes.length === 1);
  fresh({ before0357: true });
  ok('before 0357: the list shows with nothing written and says so; a save says it couldn’t', (await call(OWNER, 'GET', '/admin/if-i-cant')).body.data.ready === false && (await call(OWNER, 'PUT', '/admin/if-i-cant/github', { second_person: 'Sam' })).status === 502);

  // the notice
  fresh(); N.forgetPortalNotice();
  const g0 = await call(OWNER, 'GET', '/admin/portal-notice');
  ok('the notice: none up, the owner may put one up', g0.status === 200 && g0.body.data.notice === null && g0.body.data.showing === false && g0.body.data.can_edit === true && g0.body.data.max === 300);
  ok('…other staff can’t', (await call(HELPER, 'PUT', '/admin/portal-notice', { text: 'Hi' })).status === 403 && (await call(HELPER, 'DELETE', '/admin/portal-notice')).status === 403 && db.writes.length === 0);
  ok('…a notice with no words is refused', (await call(OWNER, 'PUT', '/admin/portal-notice', { text: ' ' })).status === 400 && db.writes.length === 0);
  const up = await call(OWNER, 'PUT', '/admin/portal-notice', { text: 'Email is slow today. Your site is fine.', tone: 'warn', until: '2026-12-01T18:00:00Z' });
  const nw = db.writes[0] || { b: {} };
  ok('the owner puts it up: kept on the one ops row with who and when', up.status === 200 && nw.table === 'presence_ops_state' && nw.b.id === 1 && JSON.stringify(nw.b.portal_notice) === JSON.stringify({ text: 'Email is slow today. Your site is fine.', tone: 'warn', until: '2026-12-01T18:00:00.000Z', set_by: 'owner@platform.example', set_at: NOW }) && up.body.data.showing === true, JSON.stringify(nw));
  ok('…and clients see its words and kind at once, nothing about who wrote it', JSON.stringify(await N.portalNoticeForClients(NOW)) === JSON.stringify({ text: 'Email is slow today. Your site is fine.', tone: 'warn' }));
  const down = await call(OWNER, 'DELETE', '/admin/portal-notice');
  ok('the owner takes it down: clients see nothing', down.status === 200 && down.body.data.showing === false && db.ops.portal_notice === null && (await N.portalNoticeForClients(NOW)) === null);
  fresh({ before0357: true }); N.forgetPortalNotice();
  ok('before 0357: putting it up says it couldn’t save, and the portal shows nothing', (await call(OWNER, 'PUT', '/admin/portal-notice', { text: 'Hi' })).status === 502 && (await N.portalNoticeForClients(NOW)) === null);
} finally { restore(); }

// ═══ the portal's context carries it to a client ═══
{
  const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
  const SITE = uuid('a'), CLIENT = uuid('c');
  const USERS = { 'jwt-customer': { id: uuid('1'), email: 'customer@example.com' }, 'jwt-reviewer': { id: uuid('5'), email: 'reviewer@example.com' } };
  let notice = { text: 'We’re fixing a problem with email. Your site is fine.', tone: 'info', until: null, set_by: 'owner@platform.example', set_at: NOW };
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url), 'http://stub.local');
    const token = (new Headers(init.headers).get('Authorization') || '').replace(/^Bearer /, '');
    if (u.pathname === '/auth/v1/user') return USERS[token] ? reply(USERS[token]) : reply({}, 401);
    const table = u.pathname.replace('/rest/v1/', '');
    if (table === 'presence_site_members') return reply(decodeURIComponent(u.search).includes(USERS['jwt-reviewer'].id) ? [{ site_id: SITE, email: USERS['jwt-reviewer'].email, user_id: USERS['jwt-reviewer'].id, role: 'client_reviewer', status: 'active' }] : []);
    if (table === 'presence_service_links') return reply([{ project_id: uuid('d'), agency_site_id: uuid('e') }]);
    if (table === 'presence_ops_state') return reply([{ portal_notice: notice }]);
    return reply([]);
  };
  const { handlePortalContext } = await import(`${P}/routes/workspace.ts`);
  const site = { id: SITE, client_id: CLIENT, status: 'live', last_published_at: '2026-01-01T00:00:00Z', template_slug: 'business-classic', template_version: '1.0.0', edition: 'presence' };
  const who = (jwt) => ({ kind: 'client', userId: USERS[jwt].id, tenantId: null, role: 'client', email: USERS[jwt].email, jwt, requestId: 'test' });
  const ctx = async (jwt) => { const res = await quiet(() => handlePortalContext(jwt, site, who(jwt), {})); return (await res.json()).data; };
  N.forgetPortalNotice();
  const c = await ctx('jwt-customer');
  ok('a client’s portal context carries the notice’s words and kind', c.is_managed_client === true && JSON.stringify(c.platform_notice) === JSON.stringify({ text: 'We’re fixing a problem with email. Your site is fine.', tone: 'info' }), JSON.stringify(c.platform_notice));
  notice = { ...notice, until: '2026-11-01T00:00:00Z' }; N.forgetPortalNotice();
  ok('…an ended notice isn’t shown', (await ctx('jwt-customer')).platform_notice === null);
}

// ═══ the status address an outside monitor rings from ═══
{
  let counts = null;
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    if (u.pathname.startsWith('/rest/v1/rpc/presence_health_counts')) return counts ? reply(counts) : reply({ message: 'down' }, 500);   // presence_health_counts_for since 0343
    return reply({ message: 'down' }, 500);   // the database is down: every read fails
  };
  Deno.env.set('SCHEDULER_SECRET', 'x');
  const { handleStatus, forgetStatusMemo } = await import(`${P}/routes/system.ts`);
  // index.ts reads ?alarm=1 from the address and hands it in (nothing in routes/system.ts reads an address)
  const ask = async (q) => { forgetStatusMemo(); const res = await quiet(() => handleStatus(new Request('http://stub.local/functions/v1/presence/status' + q), {}, new URL('http://x/' + q).searchParams.get('alarm') === '1')); return { status: res.status, ok: (await res.json()).data.ok }; };
  counts = null;
  const down = await ask('?alarm=1'), downPlain = await ask('');
  ok('with ?alarm=1 a red status answers 503, so a monitor that reads only the number rings', down.status === 503 && down.ok === false);
  ok('…without it, the answer is 200 as before, for the outside check that reads the parts', downPlain.status === 200 && downPlain.ok === false);
}

const passed = results.filter((x) => x.p).length;
console.log(`\n════ A KIT FOR A BAD DAY (builder item 548): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
