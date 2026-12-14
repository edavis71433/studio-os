// ── Builder item 698: a second outage the same day tells people again ─────────────────────
//   deno run --allow-read --allow-env tests/presence/second_outage_698_test.mjs
//
// Dec 13 review, report L10 #2 (00-all-findings.md F173): the "your site is down" notice is keyed by the
// site and the UTC day it was confirmed. When the site came back, the day's row was dismissed but kept the
// key, so a second outage the same day raised nothing and told no one (the alarm silent for an afternoon),
// and then everyone got "it's back". Now a new confirmed outage brings the dismissed row back and tells
// again; an outage still going (its row still active) stays quiet, as before.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock('2026-12-13T09:00:00.000Z', { ticking: true });
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('OPS_ALERT_EMAIL', 'ops@studio.example');
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
const pg = globalThis.fetch;
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const sent = [];
globalThis.fetch = async (url, init = {}) => {
  if (String(url).includes('api.resend.com')) { const b = JSON.parse(String(init.body || '{}')); sent.push({ to: Array.isArray(b.to) ? b.to[0] : b.to, subject: String(b.subject || '') }); return new Response(JSON.stringify({ id: 're' + sent.length }), { status: 200 }); }
  return pg(url, init);
};
const P = '../../supabase/functions/presence';
const { notifyConfirmedDown, notifySiteRecovered } = await import(`${P}/monitor/heartbeat.ts`);
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), CLIENT = uuid('b');
const site = { id: SITE, client_id: CLIENT, custom_domain: 'pine.example', netlify_site_id: null };
const downMails = () => sent.filter((m) => m.to === 'ops@studio.example' && /Site down/.test(m.subject)).length;
// the platform's copy is sent without waiting (monitor/heartbeat.ts), so give it a moment to land
const settle = () => new Promise((r) => setTimeout(r, 300));
const active = () => (db.tables.presence_plan_notices || []).filter((n) => n.kind === 'site_down' && n.status === 'active').length;
db.reset({ presence_sites: [{ id: SITE, client_id: CLIENT }], clients: [{ id: CLIENT, name: 'Pine & Pour', email: 'owner@pine.example' }], presence_plan_notices: [] });

const morning = Date.parse('2026-12-13T09:00:00.000Z');
await quiet(() => notifyConfirmedDown(site, 'https://pine.example', morning)); await settle();
ok('the morning outage is told, and the notice is up', downMails() === 1 && active() === 1, JSON.stringify([downMails(), active()]));
await quiet(() => notifySiteRecovered(site));
ok('it comes back: the notice comes down', active() === 0);
await quiet(() => notifyConfirmedDown(site, 'https://pine.example', morning + 4 * 3600_000)); await settle();
ok('a second outage that afternoon is told again, and the notice is back up', downMails() === 2 && active() === 1, JSON.stringify([downMails(), active()]));
await quiet(() => notifyConfirmedDown(site, 'https://pine.example', morning + 5 * 3600_000)); await settle();
ok('…while the same outage still going stays quiet: no storm', downMails() === 2 && active() === 1);

const passed = results.filter((r) => r.p).length;
console.log(`\n════ SECOND OUTAGE (builder item 698): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
