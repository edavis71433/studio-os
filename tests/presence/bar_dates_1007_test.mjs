// ── The announcement bar comes down on its day by itself (builder item 1007) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/bar_dates_1007_test.mjs
// The editor says the bar "comes off after the date you choose". The page is drawn right on either side of that midnight,
// but the job that sends a site again on a section's last day didn't look at the bar, so "Holiday hours until Dec 24"
// stayed on the live site until somebody published. The real job is run over a pretend database, with the clock on
// either side of midnight in Burbank and in New York, and the page is drawn as the job would draw it. At the end the whole
// way: a real publish to a pretend host with the bar up, the night passing, and what the host is sent; and every other way
// a version goes live after that day (Bring back online, a new address, Publish again, a publish the host finishes past
// midnight). Names are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
Deno.env.set('SUPABASE_URL', 'https://example.supabase.co'); Deno.env.set('SERVICE_ROLE_KEY', 'svc-key'); Deno.env.set('SUPABASE_ANON_KEY', 'anon-key');
Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test'); Deno.env.delete('RESEND_API_KEY'); Deno.env.delete('OPS_ALERT_EMAIL'); Deno.env.set('DEPLOY_POLL_MS', '1500');   // the last case waits on a slow host
const db = installFakePostgrest({});
// the host, pretend: it keeps each file it is sent, by its fingerprint
const host = { has: new Map(), deploys: [], live: null, slow: false }, pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url instanceof Request ? url.url : url)), m = (init.method || 'GET').toUpperCase(), p = u.pathname.replace('/api/v1', '');
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  if (m === 'POST' && u.pathname === '/rest/v1/presence_publishes') init = { ...init, body: JSON.stringify({ created_at: new Date().toISOString(), ...JSON.parse(init.body) }) };   // the database's own now(), which the stand-in keeps apart from the suite's clock
  if (u.hostname !== 'api.netlify.com') return u.pathname.startsWith('/storage/v1/') ? new Response('photo') : pg(url, init);
  if (m === 'GET' && /^\/sites\/[^/]+$/.test(p)) return json({ id: 'nf1', name: 'marlows', default_domain: 'marlows.netlify.app', custom_domain: null, state: 'current', published_deploy: host.live ? { id: host.live } : null });
  if (m === 'POST' && p.endsWith('/deploys')) { const files = JSON.parse(init.body).files, id = `dep${host.deploys.length + 1}`; host.deploys.push({ id, files }); return json({ id, required: [...new Set(Object.values(files))].filter((d) => !host.has.has(d)) }); }
  if (m === 'PUT') { const b = new Uint8Array(await new Response(init.body).arrayBuffer()); host.has.set([...new Uint8Array(await crypto.subtle.digest('SHA-1', b))].map((x) => x.toString(16).padStart(2, '0')).join(''), new TextDecoder().decode(b)); return json({}); }
  if (m === 'GET' && p.startsWith('/deploys/')) { const id = p.split('/').pop(); if (host.slow) return json({ id, state: 'processing' }); host.live = id; return json({ id, state: 'ready' }); }
  return json({}, 404);
};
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

// ═══ the whole way: published with the bar up, the night passes, and the host gets the site without it ═══
{ const { handlePublish, takeSiteOffline, handleBackOnline, republishForAddress, handleRestore } = await import('../../supabase/functions/presence/routes/publish.ts');
  const quiet = async (when, fn) => { const back = pinClock(when, { ticking: true }), e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; back(); } };
  const hours = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: day === 'sun', intervals: day === 'sun' ? [] : [{ open: '09:00', close: '17:00' }] }));
  const site = { id: SITE, client_id: 'c', status: 'ready', last_published_at: null, template_slug: 'restaurant-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: 'nf1', edition: 'presence', offline_at: null, next_window_at: null };
  db.reset({ presence_sites: [site], presence_identity: [{ site_id: SITE, business_name: 'Marlow’s Kitchen', tagline: 'Supper, slowly', description: 'A neighbourhood kitchen.', phone: '555-0100', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
    presence_locations: [{ id: 'f0000001-0000-4000-8000-000000000001', site_id: SITE, address_line1: '1 Main St', city: 'Burbank', region: 'CA', postal_code: '91501', country: 'US', timezone: LA, hours, holiday_exceptions: [], temporarily_closed: false, created_at: '2026-01-01T00:00:00Z' }],
    presence_settings: [{ site_id: SITE, category_order: [], nav: null, blocks: [], pages: [], announcement_text: bar().text, announcement_url: bar().url, announcement_expires_at: bar().expires_at }],
    ...Object.fromEntries(['offerings', 'testimonials', 'faqs', 'redirects', 'dev_customizations', 'reviews', 'posts', 'media', 'content_library', 'publishes', 'snapshots', 'change_events', 'page_locks', 'plan_notices', 'scheduled_publishes'].map((t) => [`presence_${t}`, []])) });
  const now = () => db.tables.presence_sites[0], sent = (d) => Object.fromEntries(Object.entries(d?.files || {}).map(([f, k]) => [f, host.has.get(k) || ''])), up = (files) => Object.entries(files).filter(([f, t]) => f.endsWith('.html') && t.includes('class="annbar"')).length;
  const out = await quiet(LIVE, async () => (await handlePublish(null, { ...now() }, { kind: 'client', userId: 'u1', email: 'owner@example.com' }, {})).status);
  const first = sent(host.deploys[0]);
  ok('the whole way: published on the 22nd, the bar is on every page', out === 200 && up(first) > 3, `${out}, on ${up(first)} pages`);
  db.tables.presence_identity[0].tagline = 'A new line nobody has published';   // the draft goes on
  const tick = (when) => quiet(when, async () => [await SCH.runWindowExpiries(), await SCH.runDuePublishes()]);
  await tick(EVE);
  ok('…on its last evening nothing goes out', host.deploys.length === 1, String(host.deploys.length));
  const [, went] = await tick(NEXT), second = sent(host.deploys[1]);
  ok('…after midnight the site goes out by itself, with the bar on no page', host.deploys.length === 2 && went.failures === 0 && Object.keys(second).length === Object.keys(first).length && up(second) === 0, JSON.stringify([host.deploys.length, went, up(second)]));
  ok('…and the draft’s new words stay in the draft', !Object.values(second).some((t) => t.includes('nobody has published')) && String(second['/index.html']).includes('Supper, slowly'));
  const noBar = (t) => t.replace(/<div class="annbar"[^>]*>.*?<\/div>/, ''), others = Object.keys(first).filter((f) => noBar(first[f]) !== second[f]);
  ok('…nothing else on it is changed but the day the privacy page and the sitemap give', others.every((f) => /privacy|sitemap|accessibility/.test(f)), others.join(', '));
  await tick('2026-12-25T08:16:00.000Z');
  ok('…and a quarter of an hour later it isn’t sent again', host.deploys.length === 2 && now().next_window_at === 'infinity', JSON.stringify([host.deploys.length, now().next_window_at]));

  // ═══ every other way a version goes live once its last day has passed ═══
  const owner = { kind: 'client', userId: 'u1', email: 'owner@example.com' }, FRESH = structuredClone(db.tables), DEC23 = '2026-12-23T17:00:00.000Z', DEC28 = '2026-12-28T17:00:00.000Z';
  const again = async () => { host.deploys = []; host.live = null; host.slow = false; db.reset({ ...structuredClone(FRESH), presence_publishes: [], presence_snapshots: [], presence_scheduled_publishes: [], presence_change_events: [], presence_sites: [{ ...FRESH.presence_sites[0], status: 'ready', last_published_at: null, next_window_at: null }] }); await quiet(LIVE, () => handlePublish(null, { ...now() }, owner, {})); };
  const onLive = () => up(sent(host.deploys.find((d) => d.id === host.live))), later = async () => { for (const t of ['2026-12-28T17:15:00.000Z', '2026-12-28T17:30:00.000Z']) await quiet(t, async () => [await SCH.runWindowExpiries(), await SCH.runDuePublishes(), await SCH.runReconcileStuckPublishes()]); };
  await again(); const was = onLive();
  await quiet(DEC23, () => takeSiteOffline({ ...now() }, owner)); await quiet(DEC28, () => handleBackOnline({ ...now() }, owner, {}));
  { const back = onLive(), n = host.deploys.length; await later(); ok('taken offline on the 23rd and brought back on the 28th: the site is up without the bar', was > 3 && back === 0 && onLive() === 0 && host.deploys.length === n, `the bar on ${was}, ${back} and ${onLive()} pages`); }
  await again(); await tick(NEXT); now().custom_domain = 'marlowskitchen.example';
  { const r = await quiet(DEC28, () => republishForAddress(SITE, owner)); ok('a new address on the 28th sends the site again without it', r.status === 'live' && onLive() === 0, `${r.status}, the bar on ${onLive()} pages`); }
  await again(); const first28 = db.tables.presence_publishes[0].id; db.tables.presence_settings[0].announcement_text = ''; await quiet(DEC23, () => handlePublish(null, { ...now() }, owner, {}));
  { const r = await quiet(DEC28, () => handleRestore(new Request('https://x/', { method: 'POST', body: JSON.stringify({ publish_id: first28 }) }), { ...now() }, owner, {})); ok('Publish again on the 28th, of the version that had it: the same', r.status === 200 && onLive() === 0, `${r.status}, the bar on ${onLive()} pages`); }
  // the round itself starts seconds after midnight: the minute it allows for makes it look once more, never again and again
  await again(); const rounds = [];
  for (const t of ['2026-12-25T08:00:12.000Z', '2026-12-25T08:15:12.000Z', '2026-12-25T08:30:12.000Z', '2026-12-25T08:45:12.000Z']) { await tick(t); rounds.push([host.deploys.length, db.tables.presence_scheduled_publishes.length, onLive()]); }
  ok('a round that starts seconds after midnight takes it down, looks once more, and is done', rounds[0][0] === 2 && rounds.every((r) => r[2] === 0) && rounds[3][0] <= 3 && rounds[3][1] <= 2 && rounds[3][1] === rounds[2][1] && now().next_window_at === 'infinity', JSON.stringify([rounds, now().next_window_at]));
  await again(); db.tables.presence_identity[0].tagline = 'Pressed at the last minute'; host.slow = true;
  await quiet('2026-12-25T07:59:30.000Z', () => handlePublish(null, { ...now() }, owner, {})); host.slow = false;
  const tick3 = (when) => quiet(when, async () => [await SCH.runWindowExpiries(), await SCH.runDuePublishes(), await SCH.runReconcileStuckPublishes()]);
  { await tick3('2026-12-25T08:15:00.000Z'); const stillOn = onLive(); await tick3('2026-12-25T08:30:00.000Z'); const down = onLive(), n = host.deploys.length; await tick3('2026-12-25T08:45:00.000Z');
    ok('published half a minute before midnight and up after it: the next round takes the bar down, once', stillOn > 3 && down === 0 && host.deploys.length === n && now().next_window_at === 'infinity', JSON.stringify([stillOn, down, n, host.deploys.length, now().next_window_at])); } }

// ═══ sections alone, as before ═══
ok('a site with no bar counts its sections alone', W.windowedBlocks({ blocks: [{ type: 'richtext' }] }).length === 1 && W.windowedBlocks({}).length === 0 && W.windowedBlocks('junk').length === 0 && W.windowedBlocks({ announcement: 'junk' }).length === 0);

console.log(`\n════ THE BAR COMES DOWN BY ITSELF (item 1007): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
