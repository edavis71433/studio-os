// ── A section "until" today, and an event today, last the business's own day (builder item 851) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/business_day_851_test.mjs
// Live on Dec 21 2026 at 5:44 PM in Burbank, a section shown until Dec 21 and an event on Dec 21 were both gone:
// they ended when London's day did, at 4 PM Pacific. The real page is drawn and the real republish sweep is run, with
// the clock at 9 AM and at 5:44 PM Pacific, for a business in Burbank and one in New York. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
Deno.env.set('SUPABASE_URL', 'https://example.supabase.co'); Deno.env.set('SERVICE_ROLE_KEY', 'svc-key'); Deno.env.set('SUPABASE_ANON_KEY', 'anon-key');
const db = installFakePostgrest({});
const B = await import('../../supabase/functions/presence/lib/site_blocks.ts');
const W = await import('../../supabase/functions/presence/lib/content_window.ts');
const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
const SCH = await import('../../supabase/functions/presence/ops/scheduler.ts');
const { fullFixture } = await import('./full_fixture.mjs');
let pass = 0, fail = 0; const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const LA = 'America/Los_Angeles', NY = 'America/New_York';
const NINE = '2026-12-21T17:00:00.000Z', EVE = '2026-12-22T01:44:00.000Z', LATE = '2026-12-22T07:59:00.000Z', NEXT = '2026-12-22T08:01:00.000Z';   // Pacific: 9 AM, 5:44 PM and 11:59 PM on the 21st, 12:01 AM on the 22nd
const RAW = [
  { type: 'cta', text: 'Ends tonight', show_until: '2026-12-21' },
  { type: 'cta', text: 'Starts tomorrow', show_from: '2026-12-22' },
  { type: 'cta', text: 'Only today', show_from: '2026-12-21', show_until: '2026-12-21' },
  { type: 'events', title: 'Coming up', items: [{ name: 'Carols tonight', date: '2026-12-21', time: '19:00' }, { name: 'Boxing Day lunch', date: '2026-12-26' }] },
];
const blocks = B.validateBlocks(RAW);
ok('what is stored doesn’t change: whole days, as before', blocks[0].show_until === '2026-12-21T23:59:59.999Z' && blocks[1].show_from === '2026-12-22T00:00:00.000Z', JSON.stringify(blocks.slice(0, 2)));

// ═══ the page a visitor gets ═══
const FX = fullFixture('atelier');
const page = async (at, tz) => { const s = structuredClone(FX); s.created_at = at; s.content.settings = { ...(s.content.settings || {}), blocks }; s.content.locations = [{ ...((s.content.locations || [])[0] || {}), timezone: tz }]; return String((await renderSnapshot(s, { baseUrl: 'https://site.example', brand: { credit: 'x' } }))['index.html']); };
const has = (html) => ['Ends tonight', 'Starts tomorrow', 'Only today', 'Carols tonight'].filter((t) => html.includes(t)).join(', ');
for (const [when, at, tz, want] of [
  ['9 AM in Burbank', NINE, LA, 'Ends tonight, Only today, Carols tonight'],
  ['5:44 PM in Burbank', EVE, LA, 'Ends tonight, Only today, Carols tonight'],
  ['11:59 PM in Burbank', LATE, LA, 'Ends tonight, Only today, Carols tonight'],
  ['12:01 AM the next day in Burbank', NEXT, LA, 'Starts tomorrow'],
  ['5:44 PM Pacific for a New York business, 8:44 PM there', EVE, NY, 'Ends tonight, Only today, Carols tonight'],
  ['11:59 PM Pacific for a New York business, already the 22nd there', LATE, NY, 'Starts tomorrow'],
  ['5:44 PM Pacific with no time zone on file: Pacific', EVE, '', 'Ends tonight, Only today, Carols tonight'],
]) { const got = has(await page(at, tz)); ok(`${when}: the page shows ${want}`, got === want, got); }

{ // "until 12/31/9999" means for good: in Burbank that day ends in the year 10000, which is written "+010000" and sorts before today
  const [good] = B.validateBlocks([{ type: 'cta', text: 'Always here', show_until: '9999-12-31' }]);
  ok('a section until 12/31/9999 stays up, in Burbank and in New York', [LA, NY].every((tz) => W.isVisibleNow(good, EVE, tz)), String(W.boundAt(good.show_until, 'until', LA)));
  ok('…an event on that day hasn’t passed, and the site isn’t sent again for either', !B.eventPassed('9999-12-31', EVE, LA) && !W.blocksNeedRewindow([good, { type: 'events', items: [{ name: 'One day', date: '9999-12-31' }] }], NINE, EVE, LA)); }

// ═══ the editor's quick redraw of the one section being edited ═══
const SER = await import('../../supabase/functions/presence/lib/serializer.ts'), { getTemplate } = await import('../../supabase/functions/presence/lib/render.ts');
const oneSection = async (at, tz) => { const site = 'a0000000-0000-4000-8000-000000000002'; db.reset({ presence_locations: [{ id: 'l1', site_id: site, timezone: tz, created_at: '2026-01-01T00:00:00Z' }] });
  let html = ''; for (let i = 0; i < RAW.length; i++) html += (await SER.draftSectionHtml(site, getTemplate('atelier', '1.0.0').manifest, RAW, i, at)).html; return has(html); };
for (const [when, at, tz, want] of [
  ['5:44 PM in Burbank', EVE, LA, 'Ends tonight, Only today, Carols tonight'],
  ['12:01 AM the next day in Burbank', NEXT, LA, 'Starts tomorrow'],
  ['8:44 PM in New York', EVE, NY, 'Ends tonight, Only today, Carols tonight'],
  ['11:59 PM Pacific, already the 22nd in New York', LATE, NY, 'Starts tomorrow'],
]) { const got = await oneSection(at, tz); ok(`${when}: a section redrawn while it is edited, the same: ${want}`, got === want, got); }
{ const seen = []; const f = globalThis.fetch; globalThis.fetch = (u, i) => { seen.push(String(u instanceof Request ? u.url : u)); return f(u, i); };
  try { await SER.draftSectionHtml('a0000000-0000-4000-8000-000000000002', getTemplate('atelier', '1.0.0').manifest, [{ type: 'richtext', title: 'Our story', body: 'No dates here.' }], 0, EVE); } finally { globalThis.fetch = f; }
  ok('a page with no dates and no events asks for no time zone', !seen.some((u) => u.includes('presence_locations')), seen.join(' ')); }

// A drawing call that passes the time and not the zone goes by London's day: the redraw above was missed that way.
{ const files = []; const walk = (d) => { for (const e of Deno.readDirSync(d)) { const u = new URL(e.name + (e.isDirectory ? '/' : ''), d); if (e.isDirectory) walk(u); else if (e.name.endsWith('.ts')) files.push(u); } }; walk(new URL('../../supabase/functions/presence/', import.meta.url));
  const calls = files.flatMap((u) => Deno.readTextFileSync(u).split('\n').filter((l) => /(?<!function )\b(renderSiteBlocks|reviewsSchema)\(/.test(l) && /\bnow\b|created_at/.test(l)).map((l) => ({ file: u.pathname.split('/').pop(), zone: /\btz\b|siteZone\(/.test(l) })));
  ok('every drawing call that passes the time passes the zone', calls.length >= 6 && calls.every((c) => c.zone), calls.filter((c) => !c.zone).map((c) => c.file).join(', ') || `${calls.length} calls`); }

// ═══ the sweep that republishes a site when a section starts or ends ═══
const SITE = 'a0000000-0000-4000-8000-000000000001', SNAP = 'b0000000-0000-4000-8000-000000000001';
const sweep = async (at, tz, liveAt = NINE) => { const back = pinClock(at); try {
  db.reset({ presence_sites: [{ id: SITE, client_id: 'c', status: 'live', offline_at: null, next_window_at: null, last_published_at: liveAt }], presence_publishes: [{ id: 'p1', site_id: SITE, status: 'live', snapshot_id: SNAP, created_at: liveAt, completed_at: liveAt }], presence_snapshots: [{ id: SNAP, site_id: SITE, content: { settings: { blocks }, locations: [{ timezone: tz }] } }] });
  const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { const r = await SCH.runWindowExpiries(); return { enqueued: r.enqueued, next: db.tables.presence_sites[0].next_window_at }; } finally { console.error = e; console.warn = w; } } finally { back(); } };
{ const a = await sweep(EVE, LA); ok('at 5:44 PM in Burbank nothing has ended, and it looks again at midnight there', a.enqueued === 0 && a.next === '2026-12-22T08:00:00.000Z', JSON.stringify(a)); }
{ const a = await sweep(EVE, NY); ok('for a New York business it looks again at midnight in New York', a.enqueued === 0 && a.next === '2026-12-22T05:00:00.000Z', JSON.stringify(a)); }
{ const a = await sweep(NEXT, LA); ok('just after midnight in Burbank the site is republished', a.enqueued === 1, JSON.stringify(a)); }

// ═══ the rule by itself ═══
ok('an exact time is that moment, in any zone', W.isVisibleNow({ show_until: '2026-12-21T20:00:00.000Z' }, '2026-12-21T19:59:00.000Z', LA) && !W.isVisibleNow({ show_until: '2026-12-21T20:00:00.000Z' }, '2026-12-21T20:01:00.000Z', LA));
ok('a day the clocks change still ends at midnight there', W.isVisibleNow({ show_until: '2026-11-01T23:59:59.999Z' }, '2026-11-02T07:59:00.000Z', LA) && !W.isVisibleNow({ show_until: '2026-11-01T23:59:59.999Z' }, '2026-11-02T08:00:00.000Z', LA));
ok('a section that starts after it ends still never shows', !W.isVisibleNow({ show_from: '2026-12-23T00:00:00.000Z', show_until: '2026-12-21T23:59:59.999Z' }, EVE, LA));
ok('an event with a zone passes at its own midnight', B.eventPassed('2026-12-21', EVE, LA) === false && B.eventPassed('2026-12-21', NEXT, LA) === true && B.eventPassed('2026-12-21', LATE, NY) === true);
// Building a zone's clock is the slow part (5.7 ms a section on a busy machine), and a page asks for each event's day three times.
{ const Real = Intl.DateTimeFormat; let built = 0; Intl.DateTimeFormat = new Proxy(Real, { construct(T, args) { built++; return new T(...args); } });
  try { for (let i = 0; i < 60; i++) B.eventPassed(`2027-0${1 + (i % 9)}-1${i % 10}`, EVE, 'America/Denver'); } finally { Intl.DateTimeFormat = Real; }
  ok('sixty events build one clock for their zone, not two each', built === 1, `${built} built`); }
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
