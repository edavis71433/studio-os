// ── Builder item 558: the Customer Timeline reads the search codes where they are ──────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/customer_timeline_558_test.mjs
// The business journey (GET /coach/journey) asked the business details for a "settings" column they never had, so the
// database refused the read every time (seen in its log, Nov 29 and 30 2026) and "Findable on search" could never tick.
// The Google and Bing codes are with the site's settings, where Search reads them. The assistant's facts asked for the
// same column. The pretend database here refuses any column the migrations never made, as the real one does.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-20T18:00:00Z');
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), CLIENT = uuid('2');
const db = installFakePostgrest({ columns: true });
const COACH = await import('../../supabase/functions/presence/routes/coach.ts');
const G = await import('../../supabase/functions/presence/concierge/grounding.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', last_published_at: '2026-11-02T10:00:00Z' };
const world = (settings) => { db.madeUp = []; db.reset({
  presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', created_at: '2026-10-01T00:00:00Z' }],
  // builder item 827: the step ticks once the live version carries the code, so the live version here was published with it
  presence_publishes: [{ id: uuid('3'), site_id: SITE, status: 'live', snapshot_id: uuid('4'), created_at: '2026-11-02T09:59:00Z', completed_at: '2026-11-02T10:00:00Z' }],
  // the codes' part only, as the journey reads it (select=v:content->settings->verification)
  presence_snapshots: [{ id: uuid('4'), site_id: SITE, v: { google: settings.google_site_verification || undefined, bing: settings.bing_site_verification || undefined } }],
  presence_identity: [{ site_id: SITE, business_name: 'Copper Line Plumbing', description: 'Repairs and new pipes, the same day.', service_area: 'Burbank and Glendale' }],
  presence_settings: [{ site_id: SITE, industry_key: 'plumber', google_site_verification: '', bing_site_verification: '', ...settings }],
  presence_form_submissions: [], presence_visits: [], presence_entitlements: [], presence_offerings: [],
}); };
const searchStep = async () => { const r = await COACH.handleCoachJourney(site, {}); const b = await r.json(); return (b.data.steps || b.data.milestones || b.data.timeline || b.data).find((s) => s.key === 'indexed'); };

world({ google_site_verification: 'google-code-1' });
let s = await searchStep();
ok('with a Google code saved, “Findable on search” is done', s?.achieved === true, JSON.stringify(s));
world({ bing_site_verification: 'bing-code-1' });
s = await searchStep();
ok('…and with a Bing one', s?.achieved === true, JSON.stringify(s));
world({});
s = await searchStep();
ok('with neither it isn’t', !!s && s.achieved === false, JSON.stringify(s));
ok('no read named a column its table doesn’t have', db.madeUp.length === 0, db.madeUp.join(' | '));

world({});
const mem = await G.loadBusinessMemory(site);
ok('the assistant isn’t told to ask for a description or an area the business has already given', !/descri|area|where you/i.test(JSON.stringify(mem.priorities)), JSON.stringify(mem.priorities));
ok('…and what kind of business it is', /plumber/i.test(JSON.stringify(mem)), JSON.stringify(mem).slice(0, 300));
ok('…reading only what is there', db.madeUp.length === 0, db.madeUp.join(' | '));

// the check itself: a made-up column is refused as the database refuses it, a real one isn't
{
  db.refusedOnPurpose = true;
  const get = async (q) => { const r = await fetch(`https://db.test/rest/v1/${q}`, { headers: { Authorization: 'Bearer svc-key' } }); return [r.status, (await r.json())?.code]; };
  ok('a made-up column in a select, an order or a filter is refused', JSON.stringify([await get('presence_identity?select=business_name,settings'), await get('presence_identity?order=nope.asc'), await get('presence_identity?nope=eq.1')]) === JSON.stringify([[400, '42703'], [400, '42703'], [400, '42703']]));
  ok('an alias, a cast, a json path and an embedded table are read as they are', (await get('presence_deal_events?select=who:deal_id,created_at::date,detail->>body,presence_deals(title)&kind=eq.note'))[0] === 200);
  const w = await fetch('https://db.test/rest/v1/presence_identity', { method: 'POST', headers: { Authorization: 'Bearer svc-key' }, body: JSON.stringify({ site_id: uuid('9'), settings: {} }) });
  ok('…and so is a write of one', w.status === 400 && (await w.json())?.code === 'PGRST204');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
