// ── One services list (builder item 740) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/one_services_740_test.mjs
// Services were typed three times and renames followed none of them. A booking service is now a service of the site's
// own list ticked "Can be booked online" (presence_appointment_types.offering_id, migration 0633). Part A: the price
// rule, pure. Part B: the tick, through the real route against the in-memory database. Part C: a draft edit changes
// nothing live (review of PR 720, M1). Part P: the publish carries it, through the real publish. Part D: before 0633.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
// Part P publishes against a stubbed host: the host's token is read when its module loads (lib/netlify.ts)
Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test');
Deno.env.delete('RESEND_API_KEY');
Deno.env.delete('OPS_ALERT_EMAIL');
let restoreClock = pinClock('2026-12-19T20:00:00Z');
const db = installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const check = async (n, fn) => { let p = false, why = ''; try { p = !!(await fn()); } catch (e) { why = String(e).slice(0, 200); } ok(n, p, why); };

let OS = null, BK = null;
try { OS = await import('../../supabase/functions/presence/lib/one_services.ts'); } catch (e) { ok('the rule exists (lib/one_services.ts)', false, String(e).slice(0, 120)); }
BK = await import('../../supabase/functions/presence/routes/booking.ts');
const { handleCollection } = await import('../../supabase/functions/presence/routes/content.ts');
const { svc } = await import('../../supabase/functions/presence/lib/db.ts');

const SITE = '74074074-0000-4000-8000-000000000740', OFF = '74000000-0000-4000-8000-0000000000a1', OFF2 = '74000000-0000-4000-8000-0000000000a2';
const site = { id: SITE, client_id: '74000000-0000-4000-8000-0000000000c1', status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0' };
const P = { kind: 'owner', userId: 'u1', tenantId: null, role: null, email: 'o@example.com', jwt: 'j', requestId: 'r' };
const body = async (r) => { try { return await r.json(); } catch { return null; } };
function seed(over = {}) {
  db.reset({
    presence_sites: [site],
    presence_offerings: [
      { id: OFF, site_id: SITE, name: 'Leak repair', category: 'Services', description: '', price_text: '$95', is_visible: true, sort_order: 0, deleted_at: null },
      { id: OFF2, site_id: SITE, name: 'Water heaters', category: 'Services', description: '', price_text: 'From $400', is_visible: true, sort_order: 1, deleted_at: null },
    ],
    presence_appointment_types: [], presence_appointments: [], presence_change_events: [],
    ...over,
  });
}
const tick = async (id, b) => { const r = await BK.handleOfferingBooking(new Request('http://x', { method: 'PUT', body: JSON.stringify(b) }), site, id, P, {}); return { status: r.status, body: await body(r) }; };
const types = () => (db.tables.presence_appointment_types || []).filter((t) => t.site_id === SITE && !t.deleted_at);
const svcDb = (path, init) => svc(path, init);
const collection = async (method, id, b) => { const r = await handleCollection(new Request('http://x/offerings/' + id, { method, body: b ? JSON.stringify(b) : undefined, headers: { 'Content-Type': 'application/json' } }), svcDb, site, P, 'offerings', id, {}); return { status: r.status, body: await body(r) }; };

// ═══ A. the price a booking can take as it is ═══
if (OS) {
  ok('A1: a plain amount is taken as it is', [OS.plainCents('$95'), OS.plainCents('95'), OS.plainCents('$1,200'), OS.plainCents(' $95.50 '), OS.plainCents('$0')].join() === '9500,9500,120000,9550,0');
  ok('A2: a price in words is asked for, never guessed', [OS.plainCents('From $95'), OS.plainCents('$95 an hour'), OS.plainCents('MP'), OS.plainCents('Free'), OS.plainCents(''), OS.plainCents('$95-120'), OS.plainCents('$12,34')].every((x) => x === null));
  ok('A3: a change follows by name, order and a plain price; words keep the booking’s own price', JSON.stringify(OS.followFrom({ name: ' Drain cleaning ', sort_order: 3, price_text: '$120', description: 'x' })) === JSON.stringify({ name: 'Drain cleaning', sort_order: 3, price_cents: 12000 })
    && JSON.stringify(OS.followFrom({ price_text: 'From $120' })) === '{}');
}

// ═══ B. the tick ═══
await check('B1: ticked, the service becomes bookable: its name, its order, its plain price and an hour to start', async () => {
  seed();
  const r = await tick(OFF, { bookable: true });
  const t = types()[0];
  return r.status === 201 && t && t.offering_id === OFF && t.name === 'Leak repair' && t.price_cents === 9500 && t.duration_min === 60 && t.active === true && t.sort_order === 0 && r.body.data.type.offering_id === OFF && r.body.data.price_asked === false;
});
await check('B2: a price in words keeps its words on the site, and the booking takes the number asked', async () => {
  seed();
  const r = await tick(OFF2, { bookable: true, duration_min: 90, price_cents: 40000 });
  const t = types()[0], o = db.tables.presence_offerings.find((x) => x.id === OFF2);
  return r.status === 201 && t.price_cents === 40000 && t.duration_min === 90 && o.price_text === 'From $400' && r.body.data.price_asked === true;
});
await check('B3: ticked again, the same booking service, never a second', async () => {
  seed();
  await tick(OFF, { bookable: true });
  const r = await tick(OFF, { bookable: true, duration_min: 45 });
  return r.status === 200 && types().length === 1 && types()[0].duration_min === 45;
});
await check('B4: unticked, no new bookings, every booking made stays, and it says how many are still to come', async () => {
  seed();
  await tick(OFF, { bookable: true });
  const T = types()[0].id;
  db.tables.presence_appointments.push(
    { id: 'a1', site_id: SITE, type_id: T, type_name: 'Leak repair', status: 'confirmed', slot_start: '2026-12-22T17:00:00Z', slot_end: '2026-12-22T18:00:00Z', duration_min: 60, price_cents: 9500 },
    { id: 'a2', site_id: SITE, type_id: T, type_name: 'Leak repair', status: 'pending', slot_start: '2026-12-23T17:00:00Z', slot_end: '2026-12-23T18:00:00Z', duration_min: 60, price_cents: 9500 },
    { id: 'a3', site_id: SITE, type_id: T, type_name: 'Leak repair', status: 'completed', slot_start: '2026-12-01T17:00:00Z', slot_end: '2026-12-01T18:00:00Z', duration_min: 60, price_cents: 9500 },
  );
  const r = await tick(OFF, { bookable: false });
  return r.status === 200 && types()[0].active === false && r.body.data.future === 2 && db.tables.presence_appointments.length === 3;
});
await check('B5: a service of another site, or none, is not found', async () => {
  seed();
  const r = await tick('74000000-0000-4000-8000-0000000000ff', { bookable: true });
  const bad = await tick('not-a-uuid', { bookable: true });
  return r.status === 404 && bad.status === 404 && types().length === 0;
});

// ═══ C. review of PR 720 (M1): a draft edit changes nothing on the live booking form ═══
// The live booking form asks for its services on every visit, so a booking service changed by a draft save changed the
// live site with no publish. Only the tick and the untick are live presses; the rest waits for a publish (Part P).
await check('C1: a draft rename leaves the booking service as it is', async () => {
  seed();
  await tick(OFF, { bookable: true });
  const r = await collection('PATCH', OFF, { name: 'Leak fixing' });
  return r.status === 200 && types()[0].name === 'Leak repair';
});
await check('C2: a draft change to a plain price leaves the booking price', async () => {
  seed();
  await tick(OFF, { bookable: true });
  await collection('PATCH', OFF, { price_text: '$110' });
  return types()[0].price_cents === 9500;
});
await check('C3: a draft move leaves the booking form’s order', async () => {
  seed();
  await tick(OFF, { bookable: true });
  await collection('PATCH', OFF, { sort_order: 5 });
  return types()[0].sort_order === 0;
});
await check('C4: a service removed in the draft still takes bookings until a publish', async () => {
  seed();
  await tick(OFF, { bookable: true });
  const r = await collection('DELETE', OFF);
  return r.status === 200 && types()[0].active === true;
});
await check('C5: a service that isn’t bookable changes nothing in Bookings', async () => {
  seed();
  const r = await collection('PATCH', OFF2, { name: 'Tankless heaters' });
  return r.status === 200 && types().length === 0;
});
// review of PR 720 (S5, S6)
await check('C6: only a yes or a no is a tick; anything else is refused and changes nothing', async () => {
  seed();
  await tick(OFF, { bookable: true });
  const a = await tick(OFF, {}), b = await tick(OFF, { bookable: 'true' }), c = await tick(OFF, { bookable: 1 });
  return [a.status, b.status, c.status].every((x) => x === 400) && types()[0].active === true;
});
await check('C7: two first ticks at once: one booking service, and the second press is answered with it', async () => {
  seed();
  db.tables.presence_appointment_types = [];
  const realFetch = globalThis.fetch;
  let posts = 0;
  globalThis.fetch = async (url, init = {}) => {
    // the second press's insert meets the first one's row, as the one-link rule (0633's index) refuses it
    if (String(url).includes('/rest/v1/presence_appointment_types') && String(init.method || 'GET').toUpperCase() === 'POST' && ++posts === 2) {
      return new Response(JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint "presence_appointment_types_offering_uidx"' }), { status: 409 });
    }
    return realFetch(url, init);
  };
  const first = await tick(OFF, { bookable: true });
  db.tables.presence_appointment_types.forEach((t) => { t.__keep = true; });
  // the second press read "no booking service yet" before the first one wrote: it inserts too
  const realSvc = globalThis.fetch;
  const second = await (async () => {
    const was = db.tables.presence_appointment_types; db.tables.presence_appointment_types = [];
    let readOnce = false;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url), m = String(init.method || 'GET').toUpperCase();
      if (u.includes('/rest/v1/presence_appointment_types') && m === 'GET' && !readOnce) { readOnce = true; return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
      if (u.includes('/rest/v1/presence_appointment_types') && m === 'GET') db.tables.presence_appointment_types = was;
      return realSvc(url, init);
    };
    const r = await tick(OFF, { bookable: true });
    db.tables.presence_appointment_types = was;
    return r;
  })();
  globalThis.fetch = realFetch;
  return first.status === 201 && second.status === 200 && second.body.data.type.id === first.body.data.type.id && types().length === 1;
});

// ═══ P. review of PR 720 (M1): the publish carries a service's changes to its booking service ═══
// Through the real publish (routes/publish.ts) against a stubbed host, as tests/presence/offline_cleared_243_test.mjs does.
{
  const LOC = '74000000-0000-4000-8000-0000000000f1', HID = '74000000-0000-4000-8000-0000000000a3';
  let nf = { states: {}, nextId: 1, live: null };
  const realFetch = globalThis.fetch;
  const reply = (b, st = 200) => new Response(JSON.stringify(b), { status: st, headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url)), m = String(init.method || 'GET').toUpperCase();
    if (u.hostname === 'api.netlify.com') {
      const p = u.pathname.replace('/api/v1', '');
      if (m === 'GET' && /^\/sites\/[^/]+$/.test(p)) return reply({ id: 'nf1', name: 'presence-x', default_domain: 'presence-x.netlify.app', custom_domain: null, state: 'current', published_deploy: nf.live ? { id: nf.live } : null });
      if (m === 'POST' && /^\/sites\/[^/]+\/deploys$/.test(p)) return reply({ id: `dep${nf.nextId++}`, required: [] });
      if (m === 'GET' && /^\/deploys\/[^/]+$/.test(p)) { const id = p.split('/').pop(); const st = nf.states[id] || 'ready'; if (st === 'ready') nf.live = id; return reply({ id, state: st }); }
      return reply({}, 404);
    }
    return realFetch(url, init);
  };
  const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
  const PUB = await import('../../supabase/functions/presence/routes/publish.ts');
  const { reconcileOnePublish } = await import('../../supabase/functions/presence/lib/deploy_reconcile.ts');
  const hours = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: day === 'sun', intervals: day === 'sun' ? [] : [{ open: '09:00', close: '17:00' }] }));
  const liveSite = () => ({ ...db.tables.presence_sites[0] });
  function seedLive() {
    db.reset({
      presence_sites: [{ ...site, status: 'ready', netlify_site_id: 'nf1', custom_domain: null, last_published_at: null, offline_at: null, next_window_at: null }],
      presence_identity: [{ site_id: SITE, business_name: 'Ridge Plumbing', tagline: '', description: 'Plumbing in Burbank.', phone: '555-0100', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
      presence_locations: [{ id: LOC, site_id: SITE, address_line1: '1 Main St', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', timezone: 'America/Los_Angeles', hours, holiday_exceptions: [], temporarily_closed: false, created_at: '2026-01-01T00:00:00Z' }],
      presence_offerings: [
        { id: OFF, site_id: SITE, name: 'Leak repair', category: 'Services', description: '', price_text: '$95', is_visible: true, sort_order: 0, deleted_at: null, created_at: '2026-01-01T00:00:00Z' },
        { id: OFF2, site_id: SITE, name: 'Water heaters', category: 'Services', description: '', price_text: 'From $400', is_visible: true, sort_order: 1, deleted_at: null, created_at: '2026-01-01T00:00:00Z' },
        { id: HID, site_id: SITE, name: 'Kept for booking', category: 'Services', description: 'Kept so online booking has this service.', price_text: '$50', is_visible: false, sort_order: 1000, deleted_at: null, created_at: '2026-01-01T00:00:00Z' },
      ],
      presence_testimonials: [], presence_faqs: [], presence_redirects: [], presence_dev_customizations: [], presence_reviews: [], presence_posts: [], presence_media: [],
      presence_settings: [{ site_id: SITE, category_order: [], nav: null, blocks: [], pages: [] }], presence_content_library: [],
      presence_publishes: [], presence_snapshots: [], presence_change_events: [], presence_page_locks: [], presence_plan_notices: [], presence_appointments: [],
      presence_appointment_types: [
        { id: '74000000-0000-4000-8000-0000000000b1', site_id: SITE, offering_id: OFF, name: 'Leak repair', duration_min: 60, price_cents: 9500, active: true, sort_order: 0, deleted_at: null },
        { id: '74000000-0000-4000-8000-0000000000b2', site_id: SITE, offering_id: OFF2, name: 'Water heaters', duration_min: 90, price_cents: 40000, active: true, sort_order: 1, deleted_at: null },
        { id: '74000000-0000-4000-8000-0000000000b3', site_id: SITE, offering_id: HID, name: 'Kept for booking', duration_min: 30, price_cents: 5000, active: true, sort_order: 1000, deleted_at: null },
      ],
    });
    nf = { states: {}, nextId: 1, live: null };
  }
  const publish = () => quiet(async () => { const r = await PUB.handlePublish(null, liveSite(), P, {}); return { status: r.status, body: await body(r) }; });
  const typeOf = (off) => (db.tables.presence_appointment_types || []).find((t) => t.offering_id === off);
  await check('P1: the publish carries a draft rename, a plain price and the order to the booking form', async () => {
    seedLive();
    await collection('PATCH', OFF, { name: 'Leak fixing', price_text: '$110', sort_order: 3 });
    const before = typeOf(OFF).name;
    const r = await publish();
    const t = typeOf(OFF);
    return before === 'Leak repair' && r.status === 200 && r.body.data.status === 'live' && t.name === 'Leak fixing' && t.price_cents === 11000 && t.sort_order === 3;
  });
  await check('P2: a price in words keeps the booking’s own price at publish', async () => {
    seedLive();
    await collection('PATCH', OFF2, { price_text: 'From $450' });
    await publish();
    return typeOf(OFF2).price_cents === 40000;
  });
  await check('P3: a service removed in the draft stops new bookings when the site is published, its bookings kept', async () => {
    seedLive();
    db.tables.presence_appointments.push({ id: 'a1', site_id: SITE, type_id: typeOf(OFF).id, type_name: 'Leak repair', status: 'confirmed', slot_start: '2026-12-22T17:00:00Z', slot_end: '2026-12-22T18:00:00Z', duration_min: 60, price_cents: 9500 });
    await collection('DELETE', OFF);
    const draft = typeOf(OFF).active;
    await publish();
    return draft === true && typeOf(OFF).active === false && db.tables.presence_appointments.length === 1 && typeOf(OFF2).active === true;
  });
  await check('P4: a hidden service kept for booking is left as it is: not shown is not removed', async () => {
    seedLive();
    await publish();
    const t = typeOf(HID);
    return t.active === true && t.name === 'Kept for booking' && t.price_cents === 5000;
  });
  await check('P5: a deploy the host finishes later carries it when it goes live, and not before', async () => {
    seedLive();
    await collection('PATCH', OFF, { name: 'Leak fixing' });
    nf.states = { dep1: 'processing' };
    Deno.env.set('DEPLOY_POLL_MS', '50');   // the publish hands a deploy still building to the reconciler (lib/netlify.ts's bounded poll)
    restoreClock();   // that poll waits on the real clock, which a pinned one never lets pass
    const r = await publish();
    restoreClock = pinClock('2026-12-19T20:00:00Z');
    Deno.env.delete('DEPLOY_POLL_MS');
    const waiting = typeOf(OFF).name;
    const row = (db.tables.presence_publishes || []).find((p) => p.status === 'deploying');
    nf.states = {};
    const done = row ? await quiet(() => reconcileOnePublish({ id: row.id, site_id: SITE, netlify_deploy_id: row.netlify_deploy_id, created_at: row.created_at }, Date.parse('2026-12-19T20:05:00Z'))) : null;
    return r.body.data.status === 'publishing' && waiting === 'Leak repair' && done === 'live' && typeOf(OFF).name === 'Leak fixing';
  });
  await check('P6: Publish again of the earlier version puts its names back on the booking form too', async () => {
    seedLive();
    await publish();
    const first = (db.tables.presence_publishes || []).find((p) => p.status === 'live');
    for (const sn of db.tables.presence_snapshots) sn.created_at = new Date().toISOString();
    await collection('PATCH', OFF, { name: 'Leak fixing' });
    await publish();
    const renamed = typeOf(OFF).name;
    const back = await quiet(async () => { const r = await PUB.handleRestore(new Request('http://x', { method: 'POST', body: JSON.stringify({ publish_id: first.id }) }), liveSite(), P, {}); return { status: r.status, body: await body(r) }; });
    return renamed === 'Leak fixing' && back.status === 200 && typeOf(OFF).name === 'Leak repair';
  });
  globalThis.fetch = realFetch;
}

// ═══ D. a database before 0633 ═══
await check('D1: before the link column, the tick says it needs one database step and changes nothing', async () => {
  seed();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => (String(url).includes('/rest/v1/presence_appointment_types') && String(url).includes('offering_id')
    ? new Response(JSON.stringify({ code: '42703', message: 'column presence_appointment_types.offering_id does not exist' }), { status: 400 }) : realFetch(url, init));
  const r = await tick(OFF, { bookable: true });
  const p = await collection('PATCH', OFF, { name: 'Leak fixing' });
  globalThis.fetch = realFetch;
  return r.status === 503 && r.body.error === 'needs_update' && types().length === 0 && p.status === 200;   // and a draft edit still saves
});

restoreClock();
const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
