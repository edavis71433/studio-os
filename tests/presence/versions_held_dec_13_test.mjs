// ── Versions and a publish set for later, told true (sixth full review, Dec 13 2026) ──
// Report 01 #2: a publish set for later holds the draft as it was when it was set (routes/commercial.ts
//   keeps a copy then) and the scheduler sends that copy, but Versions drew today's draft for it,
//   Look opened today's draft and Compare set today's draft against the live site. Now the picture
//   (GET /preview?scheduled_id=) and Compare (scheduled:<id>) read the kept copy, as it will go out:
//   with the blog posts live then (lib/held_publish.ts, which the scheduler reads too).
// Report 01 #3: "Leave it" said the waiting publish still went out; the scheduler sets aside one that
//   a newer version went live over. GET /schedule now says which (set_aside), only when it knows.
// Report 01 #4: Bring back to draft promised a safety copy that nothing could open. The copy is now
//   kept as a checkpoint saved automatically, named for what it held, and the answer names it.
// Report L14 #6: Versions named London's day: a version published at 5:30 PM in Burbank on Dec 12
//   was "Dec 13" in the restore lines, and Timewarp's Dec 12 missed it.
// Real handlers against the shared in-memory PostgREST. The page's half is
// tests/e2e/editor-fixes-dec-13.spec.ts.
//   deno run --allow-read --allow-env --allow-net tests/presence/versions_held_dec_13_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
// the fixtures hold calendar dates (an evening publish in Burbank on Dec 12): the clock is held still
const restoreClock = pinClock('2026-12-13T12:00:00Z');
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE = uuid('a'), OTHER = uuid('b'), U = uuid('3');
const db = installFakePostgrest();
const P = await import('../../supabase/functions/presence/routes/publish.ts');
const R = await import('../../supabase/functions/presence/routes/room.ts');
const C = await import('../../supabase/functions/presence/routes/commercial.ts');
const V = await import('../../supabase/functions/presence/routes/preview.ts');
const H = await import('../../supabase/functions/presence/lib/held_publish.ts');
const SCH = await import('../../supabase/functions/presence/ops/scheduler.ts');
const { RESERVED_NAMES } = await import('../../supabase/functions/presence/lib/reserved_store.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const cors = {};
const site = { id: SITE, client_id: 'client-a', status: 'live', last_published_at: null, template_slug: 'restaurant-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const get = (path) => new Request(`https://fn.test/functions/v1/presence${path}`, { method: 'GET' });
const post = (path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'Content-Type': 'application/json' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const later = (days) => new Date(Date.now() + days * 86400000).toISOString();
const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();

// a draft the serializer can freeze, as + New site makes one
const world = (extra = {}) => db.reset({
  presence_sites: [{ ...site }],
  presence_identity: [{ site_id: SITE, business_name: 'Greenway Lawn Co', tagline: 'Lawns cut on Tusday', description: 'Mowing and edging.', phone: '', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
  presence_locations: [], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_redirects: [], presence_reviews: [], presence_dev_customizations: [], presence_media: [],
  presence_settings: [{ site_id: SITE, blocks: [{ type: 'richtext', title: 'Welcome', body: 'We cut lawns.' }], pages: [], nav: [] }],
  presence_snapshots: [], presence_launches: [], presence_publishes: [], presence_change_events: [], presence_deleted_pages: [], presence_scheduled_publishes: [], presence_sales_templates: [],
  ...extra,
});
const tagline = (t) => { db.tables.presence_identity[0].tagline = t; };
// a publish set for later, as the Publish panel sets one: today's draft frozen now
async function scheduleNow(when = later(3)) {
  const r = await res(await C.handleScheduleCreate(post('/schedule', { scheduled_for: when, kind: 'publish', note: 'Spring prices go live' }), site, owner, cors));
  const row = db.tables.presence_scheduled_publishes.find((x) => x.id === r.body?.data?.id);
  if (row) { row.status ??= 'pending'; row.created_at = new Date().toISOString(); }   // the table's own defaults: pending, and now()
  return { ...r, row };
}
// a version live on the site: its own snapshot of the draft as it is now
async function goLive(at) {
  const cp = await res(await P.handleCheckpointSave(post('/publishes/checkpoints', { name: 'live copy' }), site, owner, cors));
  const snap = db.tables.presence_snapshots.at(-1);
  db.tables.presence_launches = db.tables.presence_launches.filter((l) => l.id !== cp.body?.data?.id);   // only its snapshot is wanted
  const pub = { id: hex(9, db.tables.presence_publishes.length + 1), site_id: SITE, kind: 'publish', status: 'live', change_summary: 'Published', version_label: '', created_at: at, completed_at: at, snapshot_id: snap.id, actor_kind: 'client' };
  db.tables.presence_publishes.push(pub);
  return pub;
}

// ═══ 01 #2: the picture and Compare of a publish set for later are the copy that goes ═══
{
  world();
  tagline('Lawns mown weekly');      // what the live site says
  const first = await goLive(ago(5));
  tagline('Lawns cut on Tusday');    // the change set for later, with a typo in it
  const sched = await scheduleNow();
  ok('a publish set for later keeps a copy of the draft as it is now', sched.status === 200 && !!sched.row?.snapshot_id, JSON.stringify(sched.body));
  tagline('Lawns cut on Tuesday');   // the typo fixed the day after it was set
  const held = await H.heldPublish(SITE, sched.row.id);
  ok('held copy: the draft as it was when it was set, the typo and all', held.ok && held.snapshot.content?.identity?.tagline === 'Lawns cut on Tusday', JSON.stringify(held).slice(0, 200));
  ok('held copy: drawn on the clock of its own time, not today', held.ok && held.snapshot.created_at === new Date(sched.row.scheduled_for).toISOString());
  const pic = await V.handlePreview(get(`/preview?scheduled_id=${sched.row.id}&page=/`), site, cors);
  const html = await pic.text();
  ok('the picture (scheduled_id): the copy that goes out, not today’s draft', pic.status === 200 && html.includes('Lawns cut on Tusday') && !html.includes('Lawns cut on Tuesday'), html.slice(0, 120));
  const draft = await (await V.handlePreview(get('/preview?version=draft&page=/'), site, cors)).text();
  ok('…while today’s draft has the fix', draft.includes('Lawns cut on Tuesday'));
  const cmp = await res(await P.handleCompareVersions(get(`/publishes/compare?a=live&b=${encodeURIComponent('scheduled:' + sched.row.id)}`), site, cors));
  ok('Compare: what changes on the live site is the kept copy’s change, the typo’s tagline', cmp.status === 200 && cmp.body?.data?.to?.ref === 'scheduled:' + sched.row.id && JSON.stringify(cmp.body?.data?.changes || []).includes('Tusday') && !JSON.stringify(cmp.body?.data?.changes || []).includes('Tuesday'), JSON.stringify(cmp.body).slice(0, 400));
  ok('Compare: the kept copy is dated by its time', cmp.body?.data?.to?.at === sched.row.scheduled_for);
  // the scheduler sends it with the blog posts live then, and so do the picture and Compare
  const live = db.tables.presence_snapshots.find((x) => x.id === first.snapshot_id);
  live.content.posts = [{ id: 'post-1', title: 'Winter hours', slug: 'winter-hours', body_md: 'Open late.', status: 'published', published_at: ago(1) }];
  const withPosts = await H.heldPublish(SITE, sched.row.id);
  ok('held copy: the blog posts live today ride with it, as the scheduler sends them', withPosts.ok && (withPosts.snapshot.content.posts || []).some((x) => x.id === 'post-1'));
  const asSent = await H.asItGoesOut(SITE, held.snapshot.content, []);
  ok('…the same rule the scheduler reads (asItGoesOut)', asSent.changed && asSent.content.posts.some((x) => x.id === 'post-1'));
  ok('the scheduler still names its helpers as before', SCH.newerVersionLiveSince === H.newerVersionLiveSince && SCH.sameSiteBesidesPosts === H.sameSiteBesidesPosts);
  // what isn't waiting, or isn't this site's, or can't be read
  const done = { ...sched.row, id: hex(7, 1), status: 'done' };
  const theirs = { ...sched.row, id: hex(7, 2), site_id: OTHER };
  db.tables.presence_scheduled_publishes.push(done, theirs);
  ok('a publish that went already isn’t drawn as waiting', (await H.heldPublish(SITE, done.id)).status === 404);
  ok('another site’s isn’t drawn here', (await H.heldPublish(SITE, theirs.id)).status === 404);
  const otherPic = await V.handlePreview(get(`/preview?scheduled_id=${theirs.id}&page=/`), site, cors);
  ok('…nor through the picture’s door', otherPic.status === 404);
  db.fail.add('presence_scheduled_publishes');
  const broke = await H.heldPublish(SITE, sched.row.id);
  ok('a read that fails says so: never "not waiting"', !broke.ok && broke.status === 502 && broke.error === 'read_failed');
  db.fail.delete('presence_scheduled_publishes');
}

// ═══ 01 #3: GET /schedule says which waiting publish will be set aside, only when it knows ═══
{
  world();
  await goLive(ago(5));
  const stays = await scheduleNow(later(3));
  const list1 = await res(await C.handleScheduleList(site, cors));
  const row1 = (list1.body?.data?.scheduled || []).find((x) => x.id === stays.row.id);
  ok('nothing newer live since it was set: it will go (set_aside false)', list1.status === 200 && row1?.set_aside === false, JSON.stringify(list1.body));
  ok('the kept copy’s id and who set it stay on the server', row1 && !('snapshot_id' in row1) && !('created_by' in row1));
  tagline('A newer tagline');
  await goLive(new Date(Date.now() + 1000).toISOString());   // a publish by hand, after it was set
  const list2 = await res(await C.handleScheduleList(site, cors));
  const row2 = (list2.body?.data?.scheduled || []).find((x) => x.id === stays.row.id);
  ok('a newer version went live over it: set aside at its time, and it says so', row2?.set_aside === true, JSON.stringify(row2));
  ok('the scheduler agrees: it would set that one aside', await H.newerVersionLiveSince(SITE, String(stays.row.created_at), String(stays.row.snapshot_id)) === true);
  db.tables.presence_scheduled_publishes.push({ id: hex(7, 9), site_id: SITE, snapshot_id: stays.row.snapshot_id, kind: 'publish', scheduled_for: later(0.01), status: 'pending', summary: 'A timed section went live or came down', created_by: 'scheduler:rewindow', created_at: ago(0) });
  const list3 = await res(await C.handleScheduleList(site, cors));
  const resend = (list3.body?.data?.scheduled || []).find((x) => x.id === hex(7, 9));
  ok('the timed-section sweep’s own re-send is marked as one, and nothing is said of setting it aside', resend?.resend === true && !('set_aside' in resend), JSON.stringify(resend));
  db.failMethod.set('presence_publishes', 'GET');
  const list4 = await res(await C.handleScheduleList(site, cors));
  const row4 = (list4.body?.data?.scheduled || []).find((x) => x.id === stays.row.id);
  ok('the live versions can’t be read: the row is listed, and nothing is said either way', list4.status === 200 && row4 && !('set_aside' in row4), JSON.stringify(row4));
  db.failMethod.delete('presence_publishes');
  db.fail.add('presence_scheduled_publishes');
  const list5 = await res(await C.handleScheduleList(site, cors));
  ok('the list itself can’t be read: an error, never "nothing is waiting"', list5.status === 502 && list5.body?.error === 'read_failed' && !list5.body?.data, JSON.stringify(list5.body));
  db.fail.delete('presence_scheduled_publishes');
}

// ═══ 01 #4: the draft a restore sets aside is kept in Versions, saved automatically ═══
{
  world();
  const cp = await res(await P.handleCheckpointSave(post('/publishes/checkpoints', { name: 'Before the spring menu' }), site, owner, cors));
  tagline('A week of work since');
  const back = await res(await P.handleCheckpointRestore(post(`/publishes/checkpoints/${cp.body.data.id}/restore`), site, owner, cp.body.data.id, cors));
  const d = back.body?.data || {};
  const safety = db.tables.presence_snapshots.find((x) => x.id === d.safety_snapshot_id);
  ok('restore: done, and the answer names the copy it set aside', back.status === 200 && !!safety && safety.content?.identity?.tagline === 'A week of work since', JSON.stringify(d));
  const kept = db.tables.presence_launches.find((l) => l.id === d.safety_checkpoint_id);
  ok('the copy is a checkpoint, named for what it held', kept?.status === 'checkpoint' && kept?.snapshot_id === d.safety_snapshot_id && kept?.name === 'Your draft before returning to “Before the spring menu”', JSON.stringify(kept));
  ok('…and the words say where it is, and offer to put it back', d.set_aside === 'Your draft from before is kept as a safety copy in Versions, under Saved automatically.' && d.put_back === 'Put my draft back' && !/safety copy/.test(d.message), JSON.stringify(d));
  const list = await res(await P.handleCheckpointList(site, cors, get('/publishes/checkpoints')));
  const row = (list.body?.data || []).find((c) => c.id === d.safety_checkpoint_id);
  ok('Versions lists it, saved automatically, with Look, Compare and Bring back as any checkpoint', row?.auto === true, JSON.stringify(list.body?.data));
  // the copy can't be listed: the restore still stands, and the words say what is true
  tagline('More work');
  db.failMethod.set('presence_launches', 'POST');
  const again = await res(await P.handleCheckpointRestore(post(`/publishes/checkpoints/${cp.body.data.id}/restore`), site, owner, cp.body.data.id, cors));
  db.failMethod.delete('presence_launches');
  ok('the checkpoint can’t be written: the restore stands, the copy is named for Put my draft back', again.status === 200 && !!again.body?.data?.safety_snapshot_id && !again.body?.data?.safety_checkpoint_id && again.body?.data?.set_aside === 'Your previous draft was set aside as a safety copy. Nothing was lost.', JSON.stringify(again.body));
  // Bring back to draft on a publish, and Put my draft back
  world({ presence_locations: [{ id: hex(5, 1), site_id: SITE, timezone: 'America/Los_Angeles', address_line1: '', city: '', region: '', postal_code: '', country: 'US', hours: {} }] });
  const evening = await goLive('2026-12-13T01:30:00.000Z');   // 5:30 PM in Burbank on Dec 12
  tagline('Changed since');
  const r1 = await res(await R.handleRestoreToDraft(post('/restore-to-draft', { publish_id: evening.id }), site, owner, cors));
  ok('L14 #6: the version published on the evening of Dec 12 in Burbank is "Dec 12", not London’s Dec 13', /^The version from Dec 12 is now in your draft/.test(r1.body?.data?.message || ''), r1.body?.data?.message);
  const k1 = db.tables.presence_launches.find((l) => l.id === r1.body?.data?.safety_checkpoint_id);
  ok('…and the copy it set aside is named with that day', k1?.name === 'Your draft before bringing back the version from Dec 12', JSON.stringify(k1));
  const put = await res(await R.handleRestoreToDraft(post('/restore-to-draft', { snapshot_id: r1.body.data.safety_snapshot_id }), site, owner, cors));
  ok('Put my draft back brings the draft from before the restore', put.status === 200 && db.tables.presence_identity[0].tagline === 'Changed since', JSON.stringify(put.body));
  ok('…and keeps the draft it replaces too', db.tables.presence_launches.some((l) => l.id === put.body?.data?.safety_checkpoint_id && l.name === 'Your draft before it was put back'));
  // the same on any machine: a business in Tokyo, whose day is neither this machine's nor the server's
  world({ presence_locations: [{ id: hex(5, 2), site_id: SITE, timezone: 'Asia/Tokyo', address_line1: '', city: '', region: '', postal_code: '', country: 'JP', hours: {} }] });
  const tokyo = await goLive('2026-12-12T20:00:00.000Z');   // 5 AM on Dec 13 in Tokyo
  const r2 = await res(await R.handleRestoreToDraft(post('/restore-to-draft', { publish_id: tokyo.id }), site, owner, cors));
  ok('L14 #6: the day is the business’s own wherever the server runs (Tokyo: Dec 13)', /^The version from Dec 13 is now in your draft/.test(r2.body?.data?.message || ''), r2.body?.data?.message);
}

// ═══ L14 #6: the days Versions names are the site's own ═══
{
  ok('a moment is named by the site’s day', P.siteDay('2026-12-13T01:30:00Z', 'America/Los_Angeles') === 'Dec 12' && P.siteDay('2026-12-13T01:30:00Z', 'Europe/London') === 'Dec 13');
  ok('a zone the clock doesn’t know is the default zone, Pacific', P.siteDay('2026-12-13T01:30:00Z', 'Mars/Olympus') === 'Dec 12' && P.siteDay('2026-12-13T01:30:00Z', '') === 'Dec 12');
  ok('Publish again names that day too', P.publishedAgainSummary({ created_at: '2026-12-13T01:30:00Z' }, 'America/Los_Angeles') === 'Published again: the version from Dec 12' && P.publishedAgainSummary({ version_label: 'Spring menu', created_at: '2026-12-13T01:30:00Z' }, null) === 'Published again: “Spring menu”');
  ok('a picked day ends at midnight where the business is', P.dayEndForTimewarp('2026-12-12', 'America/Los_Angeles') === '2026-12-13T07:59:59.999Z' && P.dayEndForTimewarp('2026-07-04', 'America/New_York') === '2026-07-05T03:59:59.999Z');
  ok('…a full moment or a day that isn’t one passes as before', P.dayEndForTimewarp('2026-12-12T10:00:00Z', 'America/Los_Angeles') === '2026-12-12T10:00:00Z' && P.dayEndForTimewarp('2026-13-45', 'America/Los_Angeles') === '2026-13-45T23:59:59.999Z');
  world();   // no location: the default zone
  db.tables.presence_publishes = [
    { id: hex(9, 1), site_id: SITE, kind: 'publish', status: 'live', change_summary: 'Morning', version_label: '', created_at: '2026-12-12T17:00:00.000Z', completed_at: '2026-12-12T17:00:00.000Z', snapshot_id: hex(4, 1) },
    { id: hex(9, 2), site_id: SITE, kind: 'publish', status: 'live', change_summary: 'Evening', version_label: '', created_at: '2026-12-13T01:30:00.000Z', completed_at: '2026-12-13T01:30:00.000Z', snapshot_id: hex(4, 2) },
    { id: hex(9, 3), site_id: SITE, kind: 'publish', status: 'live', change_summary: 'Next morning', version_label: '', created_at: '2026-12-13T17:00:00.000Z', completed_at: '2026-12-13T17:00:00.000Z', snapshot_id: hex(4, 3) },
  ];
  const tw = await res(await P.handleTimewarp(get('/publishes/timewarp?date=2026-12-12'), site, cors));
  ok('Timewarp on Dec 12 finds the version published that evening in Burbank', tw.body?.data?.publish_id === hex(9, 2), JSON.stringify(tw.body));
  ok('…and says the day it was live, the site’s own', tw.body?.data?.message === 'Here’s your website as it looked on December 12, 2026.', tw.body?.data?.message);
}

restoreClock();
console.log(`\nversions_held_dec_13_test: ${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
