// ── The announcement bar comes down on its day by itself (builder item 1007) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/bar_dates_1007_test.mjs
// The editor says the bar "comes off after the date you choose". The page is drawn right on either side of that midnight,
// but the job that sends a site again on a section's last day didn't look at the bar, so "Holiday hours until Dec 24"
// stayed on the live site until somebody published. The real job is run over a pretend database, with the clock on
// either side of midnight in Burbank and in New York, and the page is drawn as the job would draw it. Names are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
Deno.env.set('SUPABASE_URL', 'https://example.supabase.co'); Deno.env.set('SERVICE_ROLE_KEY', 'svc-key'); Deno.env.set('SUPABASE_ANON_KEY', 'anon-key');
const db = installFakePostgrest({});
const W = await import('../../supabase/functions/presence/lib/content_window.ts');
const SCH = await import('../../supabase/functions/presence/ops/scheduler.ts');
const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
const { fullFixture } = await import('./full_fixture.mjs');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note ? `— ${note}` : ''); } };

const LA = 'America/Los_Angeles', NY = 'America/New_York';
// Pacific: 9 AM on Dec 22; 5:44 PM and 11:59 PM on Dec 24; 12:01 AM and 9 AM on Dec 25
const LIVE = '2026-12-22T17:00:00.000Z', EVE = '2026-12-25T01:44:00.000Z', LATE = '2026-12-25T07:59:00.000Z', NEXT = '2026-12-25T08:01:00.000Z', DAY = '2026-12-25T17:00:00.000Z';
const bar = (expires_at = '2026-12-24T23:59:59+00:00') => ({ text: 'Holiday hours until Dec 24', url: '/contact/', expires_at });   // as the database gives it back

// ═══ the job that sends a site again on a section's day ═══
const SITE = 'a0000000-0000-4000-8000-000000000001', SNAP = 'b0000000-0000-4000-8000-000000000001';
const sweep = async (at, settings, { tz = LA, liveAt = LIVE, more = {} } = {}) => {
  const back = pinClock(at), e = console.error, w = console.warn; console.error = console.warn = () => {};
  try {
    db.reset({ presence_sites: [{ id: SITE, client_id: 'c', status: 'live', offline_at: null, next_window_at: null, last_published_at: liveAt }],
      presence_publishes: [{ id: 'p1', site_id: SITE, status: 'live', snapshot_id: SNAP, created_at: liveAt, completed_at: liveAt }],
      presence_snapshots: [{ id: SNAP, site_id: SITE, content: { settings, locations: [{ timezone: tz, ...more }] } }], presence_scheduled_publishes: [] });
    const r = await SCH.runWindowExpiries();
    return { sent: r.enqueued, next: db.tables.presence_sites[0].next_window_at, row: db.tables.presence_scheduled_publishes[0] || null };
  } finally { console.error = e; console.warn = w; back(); }
};
const at = (x) => JSON.stringify(x);

{ const a = await sweep(LIVE, { announcement: bar() });
  ok('a bar that ends on the 24th: the site is looked at again as that day ends in Burbank', a.sent === 0 && a.next === '2026-12-25T08:00:00.000Z', at(a)); }
{ const a = await sweep(EVE, { announcement: bar() });
  ok('…at 5:44 PM on its last day nothing is sent', a.sent === 0 && a.next === '2026-12-25T08:00:00.000Z', at(a)); }
{ const a = await sweep(NEXT, { announcement: bar() });
  ok('…just after midnight there the site is sent again, by itself', a.sent === 1, at(a));
  ok('…as the live version it is, not the draft', a.row?.snapshot_id === SNAP && a.row?.created_by === 'scheduler:rewindow' && a.row?.kind === 'publish', at(a.row)); }
{ const a = await sweep(LATE, { announcement: bar() }, { tz: NY });
  ok('…and for a New York business as the day ends in New York', a.sent === 1, at(a));
  const b = await sweep(LIVE, { announcement: bar() }, { tz: NY });
  ok('…looked at again then', b.sent === 0 && b.next === '2026-12-25T05:00:00.000Z', at(b)); }
{ const a = await sweep(DAY, { announcement: bar() }, { liveAt: NEXT });
  ok('a site sent again after the bar came down isn’t sent a second time', a.sent === 0 && a.next === 'infinity', at(a)); }
{ const a = await sweep(DAY, { announcement: bar(null) });
  ok('a bar with no day stays, and the site isn’t looked at again', a.sent === 0 && a.next === 'infinity', at(a)); }
{ const a = await sweep(DAY, { announcement: { text: '   ', expires_at: bar().expires_at } });
  ok('a bar with no words was never up, so its day sends nothing', a.sent === 0 && a.next === 'infinity', at(a)); }
{ const a = await sweep(DAY, { announcement: bar('9999-12-31T23:59:59+00:00') });
  ok('one until 12/31/9999 is for good', a.sent === 0, at(a)); }
{ const a = await sweep(LIVE, { announcement: bar(), blocks: [{ type: 'cta', text: 'Last cookies', show_until: '2026-12-23T23:59:59.999Z' }] });
  ok('with a section that ends sooner, the sooner day comes first', a.next === '2026-12-24T08:00:00.000Z', at(a));
  const b = await sweep('2026-12-24T17:00:00.000Z', { announcement: bar(), blocks: [{ type: 'cta', text: 'Last cookies', show_until: '2026-12-23T23:59:59.999Z' }] }, { liveAt: '2026-12-24T08:01:00.000Z' });
  ok('…and the bar’s next', b.sent === 0 && b.next === '2026-12-25T08:00:00.000Z', at(b)); }

// ═══ the page the job then draws ═══
const FX = fullFixture('atelier');
const drawn = async (when, tz, expires) => { const s = structuredClone(FX); s.created_at = when; s.content.settings = { ...(s.content.settings || {}), announcement: bar(expires) }; s.content.locations = [{ ...((s.content.locations || [])[0] || {}), timezone: tz }];
  return Object.entries(await renderSnapshot(s, { baseUrl: 'https://marlows.example' })).filter(([f, t]) => f.endsWith('.html') && String(t).includes('class="annbar"')).length; };
{ const before = await drawn(LATE, LA), after = await drawn(NEXT, LA);
  ok('drawn a minute before midnight the bar is on every page; a minute after, on none', before > 3 && after === 0, `${before} and ${after}`); }

// ═══ one rule: whenever the drawn page changes, the job sends the site, and only then ═══
{ const wrong = [];
  for (const tz of [LA, NY, 'America/Phoenix', 'Pacific/Honolulu', ''])
    for (const exp of ['2026-12-24T23:59:59+00:00', '2026-12-24T23:59:59Z', '2026-11-01T23:59:59+00:00', '2027-03-14T23:59:59+00:00', null, ''])
      for (const [a, b] of [[LIVE, EVE], [EVE, LATE], [LATE, NEXT], [LIVE, NEXT], ['2026-10-30T12:00:00.000Z', LIVE], [NEXT, '2027-06-01T12:00:00.000Z']]) {
        const blocks = W.windowedBlocks({ announcement: bar(exp) }, [{ timezone: tz }]);
        const page = async (t) => (await drawnFast(t, tz, exp));
        if ((await page(a) !== await page(b)) !== W.blocksNeedRewindow(blocks, a, b, W.siteZone([{ timezone: tz }]))) wrong.push([tz, exp, a, b].join(' '));
      }
  ok('the job sends a site exactly when the bar on its page would change: 180 pairs of times, five time zones, the days the clocks change among them', wrong.length === 0, `${wrong.length} wrong: ${wrong.slice(0, 3).join(' | ')}`); }
async function drawnFast(when, tz, expires) { const s = structuredClone(FX); s.created_at = when; s.content = { ...s.content, posts: [], offerings: [], faqs: [], testimonials: [], settings: { announcement: bar(expires) }, locations: [{ ...((FX.content.locations || [])[0] || {}), timezone: tz }] };
  return String((await renderSnapshot(s, { baseUrl: 'https://marlows.example' }))['index.html']).includes('class="annbar"'); }

// ═══ sections alone, as before ═══
ok('a site with no bar counts its sections alone', W.windowedBlocks({ blocks: [{ type: 'richtext' }] }).length === 1 && W.windowedBlocks({}).length === 0 && W.windowedBlocks('junk').length === 0 && W.windowedBlocks({ announcement: 'junk' }).length === 0);

console.log(`\n════ THE BAR COMES DOWN BY ITSELF (item 1007): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
