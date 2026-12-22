// ── A domain plan says "applied" only when it saved, and a repair never works from a read that failed ──
//   deno run --allow-read --allow-env --allow-net tests/presence/domain_plan_677_test.mjs
// Builder item 677, findings F413 and F414 (review of Dec 13 2026).
//   F414  Mark as done answered "applied" without looking at its last save, so the plan came back as still to do.
//   F413  "repair" read the www name when that is the main one, so records that are there read as missing; and a
//         list of wanted records that couldn't be read was "nothing to repair".
//   Beside F413: a look-up the resolver couldn't answer read as no records. Both plans built from that read told people to
//         add records they already have (a second sender record stops a domain's email being trusted), and the steps for
//         moving a site said no email runs on the domain, so nothing stops when the old host is cancelled.
// The real routes, against the pretend database and a stand-in for the resolver.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
for (const k of ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'NETLIFY_AUTH_TOKEN']) Deno.env.delete(k);
const db = installFakePostgrest();
const SITE = '6f000000-0000-4000-8000-000000000001', PLAN = '6f000000-0000-4000-8000-0000000000aa';
const DOMAIN = 'bakery.example', NUM = { A: 1, NS: 2, CNAME: 5, MX: 15, TXT: 16, AAAA: 28, CAA: 257 };
const HAS = {
  [DOMAIN]: { A: ['75.2.60.5'], MX: ['1 smtp.google.com.'], TXT: ['"v=spf1 include:_spf.google.com ~all"'] },
  [`www.${DOMAIN}`]: { CNAME: ['bakery.netlify.app.'] },
  [`_dmarc.${DOMAIN}`]: { TXT: ['"v=DMARC1; p=none"'] },
};
const WANTED = [
  { type: 'A', name: DOMAIN, value: '75.2.60.5', ttl: 3600 }, { type: 'CNAME', name: `www.${DOMAIN}`, value: 'bakery.netlify.app', ttl: 3600 },
  { type: 'TXT', name: DOMAIN, value: 'v=spf1 include:_spf.google.com ~all', ttl: 3600 }, { type: 'TXT', name: `_dmarc.${DOMAIN}`, value: 'v=DMARC1; p=none', ttl: 3600 },
];
let zone = HAS, down = () => false;
const inner = globalThis.fetch;
globalThis.fetch = (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname !== 'cloudflare-dns.com') return inner(url, init);
  const name = u.searchParams.get('name'), type = u.searchParams.get('type');
  if (down(name, type)) return Promise.resolve(new Response('{}', { status: 503 }));
  const Answer = ((zone[name] || {})[type] || []).map((data) => ({ name: name + '.', type: NUM[type], TTL: 300, data }));
  return Promise.resolve(new Response(JSON.stringify({ Status: 0, Answer }), { headers: { 'Content-Type': 'application/json' } }));
};
const F = await import('../../supabase/functions/presence/routes/foundations.ts');
const site = (custom_domain) => ({ id: SITE, client_id: '6f000000-0000-4000-8000-0000000000c1', status: 'live', edition: 'presence', custom_domain, netlify_site_id: null });
const owner = { kind: 'client', userId: '6f000000-0000-4000-8000-0000000000e1', email: 'owner@bakery.example' };
const studio = { ...owner, scope: { site_id: SITE, name: 'Bright Bakery' } };
const said = async (res) => ({ status: res.status, ...(await res.json()) });
const prepare = async (custom, goal) => said(await F.handleFoundationsPrepare(new Request('http://stub.local/x', { method: 'POST', body: JSON.stringify({ goal }) }), site(custom), owner, {}));
const seed = (plans = []) => { db.reset({ presence_infra_plans: plans, presence_dns_zones: [{ site_id: SITE, domain: DOMAIN, records: WANTED }], presence_change_events: [] }); zone = HAS; down = () => false; };

// ═══ F414: the plan's last save ═══
const approved = () => ({ id: PLAN, site_id: SITE, kind: 'registrar_care', title: 'Keep bakery.example safely yours', summary: 's', steps: [{ what: 'Turn on auto-renew', automated: false, done: false }], risk: 'low', reversible: true, rollback_note: '', requires_approval: true, status: 'approved', prior_state: {}, extra: {}, decided_at: '2026-12-20T10:00:00Z', applied_at: null, created_at: '2026-12-20T09:00:00Z' });
{
  seed([approved()]);
  const r = await said(await F.handleFoundationsPlanDone(site(DOMAIN), PLAN, studio, {}));
  ok('a plan marked done is done, and the history says so', r.status === 200 && r.data.status === 'applied' && db.tables.presence_infra_plans[0].status === 'applied' && db.tables.presence_change_events.length === 1, JSON.stringify(r));
}
{
  seed([approved()]);
  // the claim goes through and the last save doesn't: the database refuses only the write that says applied
  const real = globalThis.fetch;
  globalThis.fetch = (url, init = {}) => (init.method === 'PATCH' && /presence_infra_plans/.test(String(url)) && /"status":"applied"/.test(String(init.body)))
    ? Promise.resolve(new Response('{"message":"the database is restarting"}', { status: 503 })) : real(url, init);
  const r = await said(await F.handleFoundationsPlanDone(site(DOMAIN), PLAN, studio, {}));
  globalThis.fetch = real;
  ok('F414: a last save that failed is never "applied"', r.status === 502 && !r.data && /didn’t save/.test(r.message || ''), JSON.stringify(r));
  ok('…nor in the history', !db.tables.presence_change_events.length, JSON.stringify(db.tables.presence_change_events));
  const again = await said(await F.handleFoundationsPlanDone(site(DOMAIN), PLAN, studio, {}));
  ok('…and pressing it again finishes it, with no two-minute wait', again.status === 200 && again.data.status === 'applied', JSON.stringify(again));
}

// ═══ F413: the repair ═══
{
  seed();
  const bare = await prepare(DOMAIN, 'dns_repair'), www = await prepare(`www.${DOMAIN}`, 'dns_repair');
  ok('every record in its place: there is nothing to repair', bare.status === 409 && bare.error === 'no_drift', JSON.stringify(bare));
  ok('F413: with www. as the main name too, since the records are kept on the bare name', www.status === 409 && www.error === 'no_drift', JSON.stringify(www).slice(0, 400));
}
{
  seed();
  db.fail.add('presence_dns_zones');
  const r = await prepare(DOMAIN, 'dns_repair');
  ok('F413: a list of wanted records that couldn’t be read is never "nothing to repair"', r.status === 502 && r.error === 'read_failed' && /Try again/.test(r.message), JSON.stringify(r));
}
{
  seed(); down = (_n, type) => type === 'TXT';
  const r = await prepare(DOMAIN, 'dns_repair');
  ok('a look-up that wasn’t answered is no reason to add a record', r.status === 502 && r.error === 'read_failed' && !db.tables.presence_infra_plans.length, JSON.stringify(r).slice(0, 400));
}
{
  seed(); zone = { ...HAS, [`_dmarc.${DOMAIN}`]: {} };
  const r = await prepare(`www.${DOMAIN}`, 'dns_repair');
  const recs = (r.data?.steps || []).flatMap((s) => s.records || []);
  ok('a record that is really missing still gets its plan, with only that record', r.status === 200 && recs.length === 1 && recs[0].name === `_dmarc.${DOMAIN}`, JSON.stringify(r).slice(0, 400));
}

// ═══ beside it: Set up email protection, built from the same read ═══
{
  seed(); down = (name, type) => type === 'TXT' && name === DOMAIN;
  const r = await prepare(DOMAIN, 'email_auth');
  ok('email protection: a sender record that couldn’t be read is never "add one"', r.status === 502 && r.error === 'read_failed' && !db.tables.presence_infra_plans.length, JSON.stringify(r).slice(0, 400));
  seed();
  const both = await prepare(DOMAIN, 'email_auth');
  ok('…and with both records there it says the email is protected, as before', both.status === 409 && both.error === 'already_protected', JSON.stringify(both));
}

// ═══ and the steps for moving a site here ═══
{
  const { handleMove } = await import('../../supabase/functions/presence/routes/old_addresses.ts');
  const mail = async () => (await said(await handleMove(site(DOMAIN), {}))).data?.steps?.find((s) => s.key === 'mail');
  db.reset({
    presence_sites: [{ id: SITE, client_id: '6f000000-0000-4000-8000-0000000000c1', domain_dns_host: '' }], presence_settings: [{ site_id: SITE }], presence_old_pages: [], presence_redirects: [], presence_change_events: [],
    presence_old_sites: [{ site_id: SITE, host: DOMAIN, read_at: '2026-12-10T10:00:00Z', pages: 3, facts: {} }],
    presence_monitor_connections: [{ site_id: SITE, url: `https://${DOMAIN}/`, domain: DOMAIN, status: 'pending' }],
  });
  zone = HAS; down = (_n, type) => type === 'MX';
  const unread = await mail();
  ok('moving a site: mail records nobody answered for are never "no email runs here, nothing there can stop"', unread?.state === 'todo' && /couldn’t be read just now\. Look again before the old host is cancelled/.test(unread.words), JSON.stringify(unread));
  down = () => false; zone = { ...HAS, [DOMAIN]: { A: HAS[DOMAIN].A } };
  const none = await mail();
  ok('…and a domain that answers with none still reads as no email', none?.state === 'done' && /No email runs on/.test(none.words), JSON.stringify(none));
}

const failed = results.filter((x) => !x).length;
console.log(`\n════ DOMAIN PLANS (builder 677, F413 F414): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
