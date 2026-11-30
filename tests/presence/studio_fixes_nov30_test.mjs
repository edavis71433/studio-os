// ── The studio's fixes from the hands-on test of Nov 30 2026 (builder items 561, 562, 564) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/studio_fixes_nov30_test.mjs
//
// 561: a post published at 10:47 PM on Sunday Nov 29 in Burbank read "Nov 30, 2026" on the blog:
//      the date was London's. It is the business's own day now (its location's zone).
// 562: Done on Home marked a client site's enquiry read, and it left the studio's Inbox and its
//      "waiting for a reply" count though nobody had replied. The Inbox lists them from the
//      enquiries themselves (agency/site_enquiries.ts), each one waiting until someone replies.
// 564: one part of the server crashing twice in a day kept Health "not well" for hours over
//      crashes a release had fixed, and the outside check blamed "more than 5 crashes in the last
//      hour". Each crash now says which version had it (0343), the repeats count the version
//      running now, and the repeat has its own words, naming the part.
// Drives the real code: the renderer, the shaper, routes/system.ts against a stand-in database.
// The migration's SQL is read where the SQL itself is the contract.
import { pinClock } from './clock.mjs';
const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const SB = 'https://example.supabase.co', SECRET = 'test-scheduler-secret';
Deno.env.set('SUPABASE_URL', SB); Deno.env.set('SERVICE_ROLE_KEY', 'test'); Deno.env.set('SUPABASE_ANON_KEY', 'test'); Deno.env.set('SCHEDULER_SECRET', SECRET);
Deno.env.delete('NETLIFY_AUTH_TOKEN'); Deno.env.delete('PEXELS_API_KEY'); Deno.env.set('RESEND_KEY', 'test-resend-key');

const restoreClock = pinClock('2026-11-30T09:00:00Z');
const now = Date.now();
const ago = (ms) => new Date(now - ms).toISOString();

// the stand-in database: the health counts, the enquiries, and a log of what was asked
let counts = null, countsArg = 'any', enquiries = [];
const asked = [];
globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  const method = String(init.method || 'GET').toUpperCase();
  const path = decodeURIComponent(url.slice(`${SB}/rest/v1/`.length));
  asked.push({ method, path, body: init.body ? String(init.body) : '' });
  const reply = (body, status = 200, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  if (path.startsWith('rpc/presence_health_counts')) {
    const b = init.body ? JSON.parse(String(init.body)) : {};
    // 'old': a database before 0343, whose function takes no version (asked with one: not found)
    if (countsArg === 'old' && 'p_version' in b) return reply({ code: 'PGRST202', message: 'Could not find the function' }, 404);
    return counts ? reply({ ...counts, ...(countsArg === 'old' ? {} : { crash_version: b.p_version ?? null }) }) : reply({ message: 'not found' }, 404);
  }
  if (path.startsWith('presence_form_submissions?')) return reply(enquiries);
  if (method === 'HEAD') return reply(null, 200, { 'content-range': '*/0' });
  return reply([]);
};

// ═══ 561: the blog's dates are the business's own day ═══
{
  const { postDate } = await import('../../supabase/functions/presence/lib/template_kit.ts');
  ok('D1: 10:47 PM on Sunday Nov 29 in Burbank is Nov 29 there (it is 06:47 on the 30th in London)', postDate('2026-11-30T06:47:00Z', 'America/Los_Angeles') === 'Nov 29, 2026', postDate('2026-11-30T06:47:00Z', 'America/Los_Angeles'));
  ok('D2: …the next morning there is Nov 30', postDate('2026-11-30T17:00:00Z', 'America/Los_Angeles') === 'Nov 30, 2026');
  ok('D3: a business in Honolulu and one in London each get their own day', postDate('2026-11-30T09:30:00Z', 'Pacific/Honolulu') === 'Nov 29, 2026' && postDate('2026-11-30T09:30:00Z', 'Europe/London') === 'Nov 30, 2026');
  ok('D4: no zone is Pacific, the zone a location starts with', postDate('2026-11-30T06:47:00Z') === 'Nov 29, 2026' && postDate('2026-11-30T06:47:00Z', '') === 'Nov 29, 2026');
  ok('D5: a zone the clock doesn\'t know gives the UTC day, never an error', postDate('2026-11-30T06:47:00Z', 'Not/AZone') === 'Nov 30, 2026');
  ok('D6: the year turns on the business\'s clock too', postDate('2027-01-01T05:00:00Z', 'America/Los_Angeles') === 'Dec 31, 2026');
  const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
  const fx = JSON.parse(read('supabase/functions/presence/templates/business-classic/1.0.0/fixture.json'));
  const late = { ...fx.content.posts[0], id: 'late', slug: 'late-post', title: 'Late post', published_at: '2026-11-30T06:47:00Z' };
  const snap = { ...fx, created_at: '2026-11-30T07:00:00Z', content: { ...fx.content, posts: [late], locations: [{ ...fx.content.locations[0], timezone: 'America/Los_Angeles' }] } };
  const files = await renderSnapshot(snap, { baseUrl: 'https://example.test', brand: { credit: 'Site by Davis Digital Studio' } });
  const list = String(files['updates/index.html'] || ''), post = String(files['updates/late-post/index.html'] || '');
  ok('D7: the live blog list says Nov 29 for that post', list.includes('>Nov 29, 2026</time>') && !list.includes('Nov 30, 2026'), (list.match(/<time[^>]*>[^<]*<\/time>/) || [''])[0]);
  ok('D8: …and so does the post\'s own page, its machine time unchanged', post.includes('<time datetime="2026-11-30T06:47:00Z">Nov 29, 2026</time>'), (post.match(/<time[^>]*>[^<]*<\/time>/) || [''])[0]);
  const ny = await renderSnapshot({ ...snap, content: { ...snap.content, locations: [{ ...snap.content.locations[0], timezone: 'America/New_York' }] } }, { baseUrl: 'https://example.test', brand: { credit: 'x' } });
  ok('D9: the same post for a business in New York says Nov 30 (1:47 AM there)', String(ny['updates/index.html'] || '').includes('>Nov 30, 2026</time>'));
}

// ═══ 562: the client sites' enquiries, from the enquiries themselves ═══
{
  const E = await import('../../supabase/functions/presence/agency/site_enquiries.ts');
  ok('S1: new and read enquiries wait for a reply; replied, not a fit, filed or spam don\'t', E.enquiryWaitsForAnswer({ status: 'new' }) && E.enquiryWaitsForAnswer({ status: 'read' }) && E.enquiryWaitsForAnswer({})
    && !E.enquiryWaitsForAnswer({ status: 'replied' }) && !E.enquiryWaitsForAnswer({ status: 'not_a_fit' }) && !E.enquiryWaitsForAnswer({ status: 'archived' }) && !E.enquiryWaitsForAnswer({ status: 'converted' }) && !E.enquiryWaitsForAnswer({ status: 'new', spam: true }));
  const SITE_A = 'aaaaaaaa-0000-4000-8000-000000000001', SITE_B = 'bbbbbbbb-0000-4000-8000-000000000002', CLIENT_A = 'cccccccc-0000-4000-8000-000000000003';
  const rows = [
    { id: 'e1', site_id: SITE_A, form_kind: 'contact', name: 'Pat Visitor', email: 'pat@example.test', phone: '', message: 'Can you look at my yard?', status: 'read', created_at: ago(3_600_000), fields: { __studio_replies: [] } },
    { id: 'e2', site_id: SITE_B, form_kind: 'quote', name: '', email: 'sam@example.test', message: 'A quote, please', status: 'replied', created_at: ago(7_200_000), fields: { __studio_replies: [{ body: 'Happy to.', at: ago(3_000_000) }] } },
  ];
  const d = E.shapeSiteEnquiries(rows, { [SITE_A]: 'Greenway Landscaping', [SITE_B]: 'Review Plumber' }, new Map([[SITE_A, CLIENT_A]]));
  const [a, b] = d.enquiries;
  ok('S2: each row names whose site it came in on, and that customer', a.customer_name === 'Greenway Landscaping' && a.client_id === CLIENT_A && b.customer_name === 'Review Plumber' && b.client_id === null && a.customer === false);
  ok('S3: a read enquiry nobody answered still waits; a replied one doesn\'t', a.waits === true && a.status === 'read' && b.waits === false);
  ok('S4: the words, the contact and what was sent back come with it, never the raw form fields', a.message === 'Can you look at my yard?' && a.email === 'pat@example.test' && Array.isArray(b.replies) && b.replies.length === 1 && b.replies[0].body === 'Happy to.' && !('fields' in a) && Array.isArray(a.files));
  const many = Array.from({ length: E.SITE_ENQUIRIES_PAGE + 1 }, (_, i) => ({ ...rows[0], id: 'm' + i }));
  const cut = E.shapeSiteEnquiries(many, {}, new Map());
  ok('S5: the newest page of them, and `more` when there were more', cut.enquiries.length === E.SITE_ENQUIRIES_PAGE && cut.more === true && cut.enquiries[0].customer_name === 'A customer' && E.shapeSiteEnquiries(rows, {}, new Map()).more === false);
  enquiries = rows; asked.length = 0;
  const r = await E.readSiteEnquiries([SITE_A, SITE_B, 'not-an-id', SITE_A], { [SITE_A]: 'Greenway Landscaping' }, new Map());
  const q = asked.find((x) => x.path.startsWith('presence_form_submissions?'));
  ok('S6: one read, every state, never spam, newest first, for the sites given (each once, a bad id dropped)', r && r.enquiries.length === 2 && !!q && q.path.includes(`site_id=in.(${SITE_A},${SITE_B})`) && q.path.includes('spam=eq.false') && !/status=/.test(q.path) && q.path.includes('order=created_at.desc') && q.path.includes(`limit=${E.SITE_ENQUIRIES_PAGE + 1}`), q && q.path);
  asked.length = 0;
  const none = await E.readSiteEnquiries([], {}, new Map());
  ok('S7: no sites, no read', none.enquiries.length === 0 && !asked.length);
}

// ═══ 564: a crash a release fixed stops counting; the repeat says which part ═══
{
  const SYS = await import('../../supabase/functions/presence/routes/system.ts');
  const { BUILD } = await import('../../supabase/functions/presence/lib/build_stamp.ts');
  const health = async () => { const res = await SYS.handleSystem(new Request(`${SB}/functions/v1/presence/system/health`, { headers: { 'x-system-secret': SECRET } }), '/system/health', 'GET', {}); return (await res.json().catch(() => null))?.data; };
  const BASE = {
    active_sites: 10, ent_paused: 0, ent_lapsed: 0, last_cycle: { status: 'done', started_at: ago(300_000), finished_at: ago(240_000), site_id: null },
    failures_24h: 0, last_failure: null, stuck_runs: 0, live_sites: 2, domains_watched: 0, domains_soon: 0, notices: 0, failed_publishes: 0, ai_ops: 0, paid_publishes_30d: 0,
    crashes_1h: 0, crashes_24h: 6, ledger_newest: 343, ledger_rows: 60, outbox_waiting: 0, outbox_failed_7d: 0, outbox_waiting_1h: 0, outbox_failed_24h: 0,
  };
  // Nov 30's case: six photo crashes yesterday, on the version before the fix; none on the version now
  counts = { ...BASE, crash_routes_24h: { 'presence:POST /stock/import': 6 }, crash_repeats_24h: 0, crash_routes_now: {} };
  countsArg = 'new'; asked.length = 0;
  let h = await health();
  const call = asked.find((x) => x.path.startsWith('rpc/presence_health_counts'));
  ok('V1: the health check asks for the counts of the version running now', !!call && JSON.parse(call.body || '{}').p_version === BUILD && BUILD === 'dev', call && call.body);
  ok('V2: yesterday\'s photo crashes, fixed by this release, don\'t keep Health red', h?.ok === true && h?.crash_alarm === false && h?.crashes?.repeats_today === 0 && h?.crashes?.version === BUILD);
  ok('V3: …though the Health page still lists them (the day\'s crashes, every version)', h?.crashes?.last_day === 6);
  counts = { ...BASE, crash_routes_24h: { 'presence:POST /stock/import': 6, 'presence:GET /site': 2 }, crash_repeats_24h: 1, crash_routes_now: { 'presence:GET /site': 2 } };
  h = await health();
  ok('V4: a part crashing twice on the version running now sounds the alarm', h?.ok === false && h?.crash_alarm === true && h?.crashes?.repeats_today === 1 && h?.crashes?.hour_alarm === false);
  ok('V5: …naming that route for the watchdog\'s email, not the busier one from before the release', h?.crashes?.worst_route === 'GET /site' && h?.crashes?.worst_route_count === 2, h?.crashes?.worst_route);
  ok('V6: …and its part in words', h?.crashes?.repeat_part === 'the website editor', h?.crashes?.repeat_part);
  SYS.forgetStatusMemo();
  let st = await SYS.publicStatus();
  ok('V7: the outside check\'s read keeps the hour\'s count and the repeat apart: crashes true, repeats false', st.ok === false && st.crashes === true && st.repeats === false && st.repeat_part === 'the website editor', JSON.stringify(st));
  counts = { ...BASE, crashes_1h: 6, crash_routes_24h: { 'presence:GET /a': 6 }, crash_repeats_24h: 0, crash_routes_now: {} };
  SYS.forgetStatusMemo(); st = await SYS.publicStatus();
  ok('V8: six crashes in an hour is the hour\'s alarm only: crashes false, repeats true, no part named', st.ok === false && st.crashes === false && st.repeats === true && st.repeat_part === null);
  counts = { ...BASE, crash_routes_24h: { 'presence:POST /stock/import': 2 }, crash_repeats_24h: 1, crash_routes_now: { 'presence:POST /stock/import': 2 } };
  SYS.forgetStatusMemo(); st = await SYS.publicStatus();
  ok('V9: photo crashes are named as photos', st.repeats === false && st.repeat_part === 'photos');
  ok('V10: the part, from a route in any form, or nothing when it is none of them', SYS.crashPart('presence:POST /stock/import') === 'photos' && SYS.crashPart('GET /bookings/settings') === 'bookings' && SYS.crashPart('/forms/inbox') === 'forms and enquiries' && SYS.crashPart('POST /stockroom') === null && SYS.crashPart('') === null && SYS.crashPart(null) === null);
  const j = SYS.judgeHealth({ ...BASE, crashes_1h: 6, crash_repeats_24h: 1 }, true);
  ok('V11: both at once: one alarm, both named', j.crashAlarm === true && j.crashHour === true && j.crashRepeat === true);
  // a database before 0343: asked with the version, it doesn't know the argument (404). The release
  // waits for 0343, so this is only a database put back by hand: the counts come in one wave, as before
  // 0247, judged without the repeats, and the check is never asked twice
  countsArg = 'old'; asked.length = 0;
  counts = { ...BASE, crash_routes_24h: { 'presence:POST /stock/import': 6 }, crash_repeats_24h: 1 };
  h = await health();
  const calls = asked.filter((x) => x.path.startsWith('rpc/presence_health_counts'));
  ok('V12: before 0343, one ask, then the counts read the old way, and no false alarm from what can\'t be counted', calls.length === 1 && h?.crash_alarm === false && h?.crashes?.repeats_today === null, `${calls.length} asks, alarm ${h?.crash_alarm}`);
  countsArg = 'new';
}

// ═══ 564: the migration, its pack, the crash's version and the release's stamp (the SQL is the contract) ═══
{
  const code = (sql) => sql.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
  const def = (sql) => { const i = sql.indexOf('create or replace function public.presence_health_counts(p_version text default null)'); return i < 0 ? '' : sql.slice(i, sql.indexOf('$$;', i) + 3); };
  const keys = (s) => [...code(def(s)).matchAll(/^\s+'([a-z0-9_]+)',/gm)].map((m) => m[1]);
  const m306 = read('supabase/migrations/0306_health_truth.sql'), m343 = read('supabase/migrations/0343_crash_versions.sql'), p343 = read('docs/presence/APPLY-0343-prod.sql');
  const keys306 = [...code(m306.slice(m306.indexOf('create or replace function public.presence_health_counts()'))).matchAll(/^\s+'([a-z0-9_]+)',/gm)].map((m) => m[1]);
  ok('M1: 0343 keeps every count 0306 had, and adds the version\'s', keys306.length > 20 && keys306.every((k) => keys(m343).includes(k)) && keys(m343).includes('crash_routes_now'), keys(m343).join(','));
  ok('M2: the function is the same in the migration and its pack', !!def(m343) && def(m343) === def(p343));
  ok('M3: the repeats and the routes now are counted for the version asked (every version when none is)', (code(def(m343)).match(/and \(p_version is null or version = p_version\)/g) || []).length === 2);
  for (const [n, s] of [['0343', m343], ['APPLY-0343', p343]]) {
    ok(`M4 ${n}: the column, the old function gone first, read-only, the service role only, and 343 written down`, /alter table public\.ops_errors add column if not exists version text;/.test(code(s)) && code(s).indexOf('drop function if exists public.presence_health_counts();') < code(s).indexOf('create or replace function public.presence_health_counts(p_version text default null)')
      && /stable\s+as \$\$/.test(def(s)) && s.includes('revoke all on function public.presence_health_counts(text) from public, anon, authenticated;') && s.includes('grant execute on function public.presence_health_counts(text) to service_role;') && /select public\.presence_ledger_note\(343, 'crash_versions'\);/.test(code(s)));
  }
  const deploy = read('.github/workflows/deploy.yml');
  const stampAt = deploy.indexOf('- name: Stamp the server with this commit'), presenceAt = deploy.indexOf('- name: Deploy presence (PRODUCTION)');
  ok('M5: the release stamps the server with its commit just before it deploys it, and stops if the stamp didn\'t take', stampAt > 0 && stampAt < presenceAt && deploy.slice(stampAt, presenceAt).includes('supabase/functions/presence/lib/build_stamp.ts') && (deploy.slice(stampAt, presenceAt).match(/exit 1/g) || []).length === 2);
  const stamp = read('supabase/functions/presence/lib/build_stamp.ts');
  ok('M6: the stamp holds exactly the line the release replaces', stamp.split('\n').filter((l) => l === "export const BUILD = 'dev';").length === 1);
}

restoreClock();
const failed = results.filter((p) => !p).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
