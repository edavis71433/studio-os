// ── "Publish to apply" is said only while something waits (builder item 979) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/nothing_to_publish_979_test.mjs
// About fifty messages in the editor end in "Publish to apply" or the like. A header set back to the one the live site has
// leaves nothing to publish, and the message still said to. What waits is read a moment after every save, so the message is
// put right then, while it is still up. Not by the number on the Publish button: colors, fonts and custom code aren't
// counted there (builder item 866), so the server compares the two versions whole. The server's own answer on a pretend
// site, then the editor's own message on a pretend page.
import { installFakePostgrest } from './fake_pgrst.mjs';

let pass = 0, fail = 0;
const ok = (n, p, note = '') => { p ? pass++ : fail++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const same = (a, b) => [JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a)];

// ═══ 1 · the server: is the draft the live version, whole? ═══
{
  const db = installFakePostgrest(), P = '../../supabase/functions/presence';
  const [{ handleChanges }, { serializeDraft }, { getTemplate }] = await Promise.all([import(`${P}/routes/room.ts`), import(`${P}/lib/serializer.ts`), import(`${P}/lib/render.ts`)]);
  const SITE = '00000000-0000-4000-8000-0000000000a1', SNAP = '00000000-0000-4000-8000-0000000000b1', LIVE = '2026-12-01T10:00:00Z';
  const site = { id: SITE, client_id: '00000000-0000-4000-8000-0000000000c1', status: 'live', last_published_at: LIVE, template_slug: 'restaurant-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
  db.reset({
    presence_sites: [{ ...site }], presence_settings: [{ site_id: SITE, blocks: [{ type: 'richtext', body: 'Open every day.' }], pages: [], nav: [], nav_style: 'centered' }],
    presence_identity: [{ site_id: SITE, business_name: 'Sample Cafe', tagline: 'Soup and bread', description: '', phone: '', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
    presence_dev_customizations: [{ site_id: SITE, theme_tokens: { accent: '#225588' }, custom_css: '', custom_html: '' }],
    presence_locations: [], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_redirects: [], presence_reviews: [], presence_media: [], presence_publishes: [], presence_snapshots: [], presence_change_events: [], presence_domains: [],
  });
  const says = async () => { const { count, as_live, first_publish } = (await (await handleChanges({ ...site }, {})).json()).data; return [count > 0, as_live === true, first_publish]; };
  const settings = db.tables.presence_settings[0], look = db.tables.presence_dev_customizations[0];
  ok('979: a site not published yet has everything to publish', ...same(await says(), [true, false, true]));
  // published as it stands; the database hands an object's keys back in an order of its own
  const { snapshot } = await serializeDraft(SITE, getTemplate(site.template_slug, site.template_version).manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now: LIVE });
  const turned = (v) => (Array.isArray(v) ? v.map(turned) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, turned(x)])) : v);
  db.tables.presence_snapshots.push({ id: SNAP, site_id: SITE, media_manifest: [], ...turned(JSON.parse(JSON.stringify(snapshot))) });
  db.tables.presence_publishes.push({ id: '00000000-0000-4000-8000-0000000000d1', site_id: SITE, status: 'live', snapshot_id: SNAP, created_at: LIVE, completed_at: LIVE, actor_kind: 'client' });
  ok('979: just published: the live site has it all', ...same(await says(), [false, true, false]));
  settings.nav_style = '';
  ok('979: another header: it waits', ...same(await says(), [true, false, false]));
  settings.nav_style = 'centered';
  ok('979: the header put back: the live site has it already', ...same(await says(), [false, true, false]));
  look.theme_tokens = { accent: '#aa3300' };
  ok('979: another color: it waits, though the number on the Publish button leaves it out', (await says())[1] === false);
  look.theme_tokens = { accent: '#225588' }; look.custom_css = '.menu{color:#333}';
  ok('979: the site’s own CSS: the same', (await says())[1] === false);
  look.custom_css = '';
  ok('979: both put back: the live site has it already', ...same(await says(), [false, true, false]));
  // builder item 773: a post changed once carries that day in the live version, and only there
  const POST = { id: '00000000-0000-4000-8000-0000000000e1', site_id: SITE, title: 'Winter soups', slug: 'winter-soups', body_md: 'Leek and potato.', excerpt: '', hero_media_id: null, status: 'published', published_at: '2026-11-20T10:00:00Z', created_at: '2026-11-20T10:00:00Z', deleted_at: null };
  db.tables.presence_posts.push(POST);
  const again = (await serializeDraft(SITE, getTemplate(site.template_slug, site.template_version).manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now: LIVE })).snapshot;
  again.content.posts = again.content.posts.map((p) => ({ ...p, changed_at: '2026-12-01T10:00:00.000Z' }));
  const kept = db.tables.presence_snapshots[0]; Object.assign(kept, JSON.parse(JSON.stringify(again)), { id: SNAP });
  ok('979 with 773: a post changed since it first went out: the live site has it all', again.content.posts.length === 1 && (await says())[1] === true, JSON.stringify(await says()));
  POST.body_md = 'Leek, potato and thyme.';
  ok('979 with 773: its words changed: it waits', (await says())[1] === false);
  POST.body_md = 'Leek and potato.';
  // builder item 749: the map the server draws of the address is no part of a draft's version, and it is a change: it is in the
  // list, and goes up with the next publish
  const MAP = '00000000-0000-4000-8000-0000000000f1', note = { id: '00000000-0000-4000-8000-0000000000f2', site_id: SITE, kind: 'proposal', name: '__place_map__', title: '', body: JSON.stringify({ address: '12 Sample St, Burbank, CA 91502', media_id: MAP }), deleted_at: null, created_at: LIVE, updated_at: LIVE };
  db.tables.presence_locations.push({ id: '00000000-0000-4000-8000-0000000000f3', site_id: SITE, address_line1: '12 Sample St', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', hours: [], holiday_exceptions: [], created_at: LIVE });
  const goesUp = async () => Object.assign(kept, JSON.parse(JSON.stringify((await serializeDraft(SITE, getTemplate(site.template_slug, site.template_version).manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now: LIVE })).snapshot)), { id: SNAP });
  await goesUp();
  ok('979 with 749: an address, no map yet, all of it live', ...same(await says(), [false, true, false]));
  db.tables.presence_media.push({ id: MAP, site_id: SITE, alt_text: 'Map', collection: 'map', storage_path: 'presence-media/x/map.png', mime: 'image/png', width: 768, height: 432, variants: {}, content_hash: 'abc', deleted_at: null, created_at: LIVE });
  (db.tables.presence_sales_templates ??= []).push(note);
  ok('979 with 749: its map is drawn: it waits, so the live site isn’t said to match', ...same(await says(), [true, false, false]));
  await goesUp();
  ok('979 with 749: published with its map: the live site has it all', ...same(await says(), [false, true, false]));
  db.tables.presence_sales_templates.pop(); db.tables.presence_media.pop(); db.tables.presence_locations.pop(); await goesUp();
  // the live site is about to change, or shows another page: then what visitors have isn't this version, whatever it is
  const pubs = db.tables.presence_publishes, home = db.tables.presence_sites[0], next = (status) => ({ id: '00000000-0000-4000-8000-0000000000d2', site_id: SITE, status, snapshot_id: null, created_at: '2026-12-02T10:00:00Z', completed_at: null, actor_kind: 'client' });
  for (const [status, what] of [['queued', 'waiting to go up'], ['deploying', 'going up']]) {
    pubs.push(next(status));
    ok(`979: another version is ${what}: the live site is never said to match`, (await says())[1] === false);
    pubs.pop();
  }
  pubs.push(next('failed'));
  ok('979: one that failed since changed nothing: the live site has it already', ...same(await says(), [false, true, false]));
  pubs.pop();
  home.offline_at = '2026-12-02T10:00:00Z';
  ok('979: the website is offline: visitors have another page, so it is never said to match', (await says())[1] === false);
  home.offline_at = null;
  ok('979: back online: the live site has it already', ...same(await says(), [false, true, false]));
  db.fail.add('presence_sites');
  ok('979: whether it is offline can’t be read: nothing is claimed', (await says().catch(() => [0, false]))[1] === false);
  db.fail.clear();
  db.fail.add('presence_snapshots');
  ok('979: a live version that can’t be read is never “the same”', (await says().catch(() => [0, false]))[1] === false);
  db.fail.clear();
}

// ═══ 2 · the message ═══
const CORE = Deno.readTextFileSync(new URL('../../presence-core.js', import.meta.url));
const source = (name) => { const at = CORE.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm')); return at < 0 ? '' : CORE.slice(at, CORE.indexOf('\n}', at) + 2); };
const line = (start) => { const at = CORE.indexOf(`\n${start}`); return at < 0 ? '' : CORE.slice(at, CORE.indexOf('\n', at + 1)); };
const PARTS = [line('const TO_PUBLISH ='), line('let SAID_PUBLISH ='), line('const postNew ='), line('const postWaits ='),   // builder item 921: the refresh also asks which posts still wait
  ...['toast', 'saidPublish', 'readChanges', 'scheduleChangesRefresh'].map(source)].join('\n');

/** The editor after a save. `waits`: what the server says about the draft, and which draft it says it of. */
const open = (waits = {}) => {
  const up = [], page = { waits: { count: 0, as_live: true, draft_hash: 'v2', ...waits }, gate: null };
  const S = { draftHash: 'v2', changes: null };
  const ctx = {
    HB_BOOK: null, readHoursBooking: () => {},   // builder item 978: with booking on, the hours note is read again as well
    S, window: { ddsToast: (words, kind) => { const t = { words, kind, isConnected: true, remove() { t.isConnected = false; up.splice(up.indexOf(t), 1); } }; up.push(t); return t; } }, tabHeard: () => {},
    api: async () => { const answer = structuredClone(page.waits); await page.gate; if (page.refuse) throw new Error('No.'); return { data: answer }; }, $: () => ({ classList: { contains: () => false } }),
    ...Object.fromEntries(['renderPosts', 'renderPublishButton', 'renderBizWaiting', 'renderTodoLine', 'renderStageStatus', 'dcSyncPageSwitch'].map((n) => [n, () => {}])),
  };
  const run = new Function(...Object.keys(ctx), `let STALE_TOAST = null, LEFT_FAILED = false, DRAFT_SEED = false, WRITES_ANSWERED = 0, DRAFT_WRITES_OUT = 0, READ = Promise.resolve();
    const debounce = (_k, f) => { READ = f(); };
    ${PARTS}
    return { toast, refresh: () => { scheduleChangesRefresh(); return READ; }, save: { out: () => { DRAFT_WRITES_OUT++; }, lands: (v) => { DRAFT_WRITES_OUT--; WRITES_ANSWERED++; S.draftHash = v; } } };`)(...Object.values(ctx));
  return { ...run, S, page, up, says: () => up.map((t) => t.words) };
};
/** What is on the screen once what waits has been read, after one message. */
const after = async (words, waits) => { const e = open(waits); e.toast(words); await e.refresh(); return e.says(); };
const MATCHES = ' Your live site already matches.';

{ // the messages, as the editor has them
  const SAID = {
    'Header: Standard — publish to apply': 'Header: Standard.', 'Saved — publish to apply': 'Saved.', 'Layout: Classic. Publish to apply.': 'Layout: Classic.', 'Original style. Publish to see it live.': 'Original style.',
    'Logo taken off. Publish to take it off your live site.': 'Logo taken off.', 'Brand applied — publish to take it live': 'Brand applied.', 'Menu saved — publish to update your live site': 'Menu saved.', 'Menu updated. Publish to put it live.': 'Menu updated.',
    'Broken links will show “Lost”. Publish to apply.': 'Broken links will show “Lost”.', 'Hidden from the menu. It still opens by its link. Publish to apply.': 'Hidden from the menu. It still opens by its link.',
    'Brand colour saved, darkened a little so white words on buttons stay readable. Publish to see it live.': 'Brand colour saved, darkened a little so white words on buttons stay readable.',
  };
  const odd = [];
  for (const [words, start] of Object.entries(SAID)) { const got = await after(words); if (JSON.stringify(got) !== JSON.stringify([start + MATCHES])) odd.push(JSON.stringify(got)); }
  ok('979: nothing waits: the message says the live site has it already, whichever it was', !odd.length, odd.join('; '));
  const still = [];
  for (const words of Object.keys(SAID)) for (const waits of [{ count: 2, as_live: undefined }, { as_live: undefined }]) { const got = await after(words, waits); if (got[0] !== words || got.length !== 1) still.push(JSON.stringify(got)); }
  ok('979: something waits, counted or not: it stays as it was', !still.length, still.join('; '));
}
{ // only when that is known, and only that message
  ok('979: a message about anything else is left alone', ...same(await after('Saved. It goes live when you publish.'), ['Saved. It goes live when you publish.']));
  const gone = open(); gone.toast('Saved — publish to apply'); gone.up[0].remove(); await gone.refresh();
  ok('979: one that has gone isn’t said again', ...same(gone.says(), []));
  const e = open(); e.toast('Header: Standard — publish to apply'); await e.refresh(); await e.refresh();
  ok('979: put right once', ...same(e.says(), ['Header: Standard.' + MATCHES]));
  const two = open(); two.toast('Saved — publish to apply'); two.toast('Couldn’t save the photo.', true); await two.refresh();
  ok('979: a failure beside it stays', ...same(two.says(), ['Couldn’t save the photo.', 'Saved.' + MATCHES]));
  const lost = open(); lost.toast('Saved — publish to apply'); lost.page.refuse = true; await lost.refresh();
  ok('979: what waits can’t be read: nothing is claimed', ...same(lost.says(), ['Saved — publish to apply']));
}
{ // an answer that left before a newer save says nothing about it
  let go; const e = open(); e.page.gate = new Promise((r) => { go = r; });
  e.toast('Header: Standard — publish to apply'); const read = e.refresh();
  e.save.out(); e.save.lands('v3'); e.toast('Layout: Type only. Publish to apply.'); go(); await read;
  ok('979: read before a newer save landed: both are left as they are', ...same(e.says(), ['Header: Standard — publish to apply', 'Layout: Type only. Publish to apply.']));
  e.page.gate = null; e.page.waits = { count: 0, draft_hash: 'v3' }; await e.refresh();
  ok('979: and the newer one waits', ...same(e.says().at(-1), 'Layout: Type only. Publish to apply.'));
  const out = open(); out.toast('Header: Standard — publish to apply'); out.save.out(); await out.refresh();
  ok('979: the same while a save is on its way', ...same(out.says(), ['Header: Standard — publish to apply']));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
