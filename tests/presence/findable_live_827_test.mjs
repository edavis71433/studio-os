// ── Builder item 827 (live check, Dec 21): "Findable on search" ticks once the code is on the live site ──────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/findable_live_827_test.mjs
// The business journey (GET /coach/journey) ticked "Findable on search" as soon as a Google or Bing code was typed,
// before anything was published, while the Google page still said "Not listed on search yet". It ticks now only when
// the version live on the site carries a code, and until then it says what the Google page says. Made-up business.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T18:00:00Z');
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), CLIENT = uuid('2'), SNAP_OLD = uuid('4'), SNAP_NEW = uuid('5');
const db = installFakePostgrest({ columns: true });
const COACH = await import('../../supabase/functions/presence/routes/coach.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', last_published_at: '2026-12-21T17:00:00Z' };
// a kept version as the journey's read answers it: only the codes' part, `v` (select=v:content->settings->verification),
// null when the version has none; the pretend database gives back the row as it is seeded
const snap = (id, verification) => ({ id, site_id: SITE, v: verification || null, created_at: '2026-12-21T16:59:00Z' });
const world = ({ codes = {}, publishes = [], snapshots = [] }) => { db.madeUp = []; db.reset({
  presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', created_at: '2026-10-01T00:00:00Z' }],
  presence_publishes: publishes, presence_snapshots: snapshots,
  presence_settings: [{ site_id: SITE, industry_key: 'landscaping', google_site_verification: '', bing_site_verification: '', ...codes }],
  presence_form_submissions: [], presence_visits: [], presence_entitlements: [],
}); };
const pub = (id, snapshot_id, at) => ({ id, site_id: SITE, status: 'live', snapshot_id, created_at: at, completed_at: at });
const step = async () => { const r = await COACH.handleCoachJourney(site, {}); const b = await r.json(); return b.data.milestones.find((s) => s.key === 'indexed'); };

// a code typed, nothing published yet
world({ codes: { google_site_verification: 'google-code-827' } });
let s = await step();
ok('A1: a code typed before any publish: not ticked', s?.achieved === false, JSON.stringify(s));
ok('A2: …and it says what the Google page says, and what puts it right', /^Not listed on search yet\./.test(s?.note || '') && /next publish/.test(s?.note || ''), s?.note);

// published before the code was typed: the live version has no code
world({ codes: { google_site_verification: 'google-code-827' }, publishes: [pub(uuid('6'), SNAP_OLD, '2026-12-20T10:00:00Z')], snapshots: [snap(SNAP_OLD, null)] });
s = await step();
ok('A3: live, but the live version was published before the code: not ticked', s?.achieved === false, JSON.stringify(s));
ok('A4: …the same words', /^Not listed on search yet\./.test(s?.note || '') && /next publish/.test(s?.note || ''), s?.note);

// published with the code
world({ codes: { google_site_verification: 'google-code-827' }, publishes: [pub(uuid('6'), SNAP_OLD, '2026-12-20T10:00:00Z'), pub(uuid('7'), SNAP_NEW, '2026-12-21T17:00:00Z')], snapshots: [snap(SNAP_OLD, null), snap(SNAP_NEW, { google: 'google-code-827' })] });
s = await step();
ok('A5: once the live version carries the code, it ticks', s?.achieved === true, JSON.stringify(s));
const asked = db.reads('presence_snapshots').map((c) => c.url);
ok('A5b: …reading only the codes’ part of the live version, never the whole of it', asked.length === 1 && asked[0].includes('select=v:content->settings->verification') && !/select=content(&|$)/.test(asked[0]), JSON.stringify(asked));
ok('A6: …dated by the publish that put it live', s?.at === '2026-12-21T17:00:00Z', s?.at);

// a Bing code, live
world({ codes: { bing_site_verification: 'bing-code-827' }, publishes: [pub(uuid('7'), SNAP_NEW, '2026-12-21T17:00:00Z')], snapshots: [snap(SNAP_NEW, { bing: 'bing-code-827' })] });
s = await step();
ok('A7: a Bing code on the live site ticks it too', s?.achieved === true, JSON.stringify(s));

// no code at all
world({ publishes: [pub(uuid('7'), SNAP_NEW, '2026-12-21T17:00:00Z')], snapshots: [snap(SNAP_NEW, null)] });
s = await step();
ok('A8: no code: not ticked, and it says what the Google page says', s?.achieved === false && /^Not listed on search yet\./.test(s?.note || '') && !/next publish/.test(s?.note || ''), JSON.stringify(s));
ok('A9: no read named a column its table doesn’t have', db.madeUp.length === 0, db.madeUp.join(' | '));
ok('A10: with no code typed, the live version isn’t read at all', db.reads('presence_snapshots').length === 0, JSON.stringify(db.reads('presence_snapshots')));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
