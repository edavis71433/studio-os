// ── Builder item 750: Health and Usage read what is true ─────────────────────────────────
//   deno run --allow-read --allow-env tests/presence/health_usage_reads_750_test.mjs
//
// Dec 13 review (reports 06 #8, 06 #5, L09 opt-i; 00-all-findings.md F687, F444, F458):
//   · the uptime round still probed sites in a studio's Trash, so a trashed site read "not answering" for
//     ever; now the round's own read leaves them out, so they never hold a place at the head of its order;
//   · "App calls this month" read "about N" though each worker writes its count down only every few
//     minutes and short-lived ones end first: it says "at least N", and that the count is partial;
//   · stock photo health remembered a refusal ten minutes after the key was renewed: a refusal is kept a
//     minute, a good answer ten.
// Not here (named in the hand-over note): publishes on sites later moved to the Trash in Usage's month
// (agency/usage.ts with agency/auth.ts), the credit count's "as of", the host plan read from the first
// account the key sees (lib/netlify.ts), and clearing the uptime marks at Move to trash (agency/sites.ts).
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock('2026-12-13T19:00:00.000Z', { ticking: true });
const db = installFakePostgrest({});
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const P = '../../supabase/functions/presence';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;

// ═══ the uptime round leaves the Trash out ═══
{
  const H = await import(`${P}/monitor/heartbeat.ts`);
  const site = (c) => ({ id: uuid(c), client_id: uuid('9'), edition: 'presence', status: 'live', last_published_at: '2026-12-01T00:00:00Z', custom_domain: `${c}.example`, netlify_site_id: null, uptime_checked_at: null, uptime_ok: true, uptime_fail_streak: 0 });
  db.reset({ presence_sites: [site('a'), site('b')], presence_agency_clients: [{ site_id: uuid('a'), status: 'trashed' }, { site_id: uuid('b'), status: 'active' }], presence_ops_state: [] });
  db.log.length = 0;
  await quiet(() => H.runUptimeHeartbeat(10, 50).catch(() => null));
  const round = db.log.filter((l) => l.method === 'GET' && l.url.startsWith('/rest/v1/presence_sites?edition=eq.presence') && l.url.includes('status=in.(ready,live)'));
  ok('the round\'s read leaves out the site in the Trash, and still takes the others', round.length > 0 && round.every((l) => l.url.includes(`id=not.in.(${uuid('a')})`)), round.map((l) => l.url.slice(0, 200)).join(' | '));
}
// ═══ the calls figure is a floor ═══
{
  const U = await import(`${P}/lib/usage_meters.ts`);
  const m = U.databaseMeter(null, { month: '2026-12', calls: 1234, since: '2026-12-01T00:00:00Z' }, U.allowances(), '2026-12-13T19:00:00.000Z');
  ok('"App calls this month" says at least, and why the count is partial', /at least 1,234 of/i.test(m.words) && /a partial count/.test(m.words) && !/[()]/.test(m.words) && !/about 1,234/.test(m.words), m.words);
}
// ═══ stock photo health ═══
{
  const S = await import(`${P}/lib/stock/health.ts`);
  S.forgetStockHealth();
  let refuse = true, asked = 0;
  const provider = { name: 'pexels', available: () => true, search: async () => { asked++; if (refuse) { const e = new Error('refused'); e.status = 401; throw e; } return []; } };
  const t0 = Date.parse('2026-12-13T19:00:00.000Z');
  const a = await S.stockHealth(provider, t0);
  refuse = false;   // the key is renewed
  const b = await S.stockHealth(provider, t0 + 90_000);
  ok('a refusal is remembered a minute, not ten: a minute and a half after the key is renewed, it answers again', a.answered === false && b.answered === true && asked === 2, JSON.stringify([a, b, asked]));
  const c = await S.stockHealth(provider, t0 + 5 * 60_000);
  ok('…and a good answer is still kept ten minutes', c.answered === true && asked === 2);
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ HEALTH AND USAGE READS (builder item 750): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
