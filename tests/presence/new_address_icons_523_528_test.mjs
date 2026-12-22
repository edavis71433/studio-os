// ── What Google and browsers see: the new address and the site's own icons (builder items 523, 528) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/new_address_icons_523_528_test.mjs
// Nov 29 2026 whole-product check. 523: after a domain was connected the pages kept naming the
// built-in address to Google until someone edited something and published, and "Your website is
// live" went out all the same. 528: every client site showed the host's logo wherever something
// asked for favicon.ico, and had no home-screen icon. The publish runs for real on the in-memory
// database; the host (Netlify) and the photo store are stand-ins, as in offline_cleared_243_test.mjs.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test');
Deno.env.delete('RESEND_API_KEY');
Deno.env.delete('OPS_ALERT_EMAIL');
const db = installFakePostgrest();
const pg = globalThis.fetch;
const restoreClock = pinClock('2026-11-30T15:00:00Z', { ticking: true });

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE = hex('a', 1), MEDIA = hex('b', 1), OFFER = hex('c', 1), LOC = hex('f', 1), ICON = hex('d', 1);

// ── the host and the photo store, stand-ins that keep what was sent ──
const sha1 = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const enc = new TextEncoder(), dec = new TextDecoder();
let nf, iconBytes = null;
const resetHost = () => { nf = { has: new Map(), deploys: [], live: null, nextId: 1 }; };
resetHost();
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.netlify.com') {
    const p = u.pathname.replace('/api/v1', '');
    if (method === 'GET' && /^\/sites\/[^/]+$/.test(p)) return json({ id: 'nf1', name: 'presence-a', default_domain: 'presence-a.netlify.app', custom_domain: null, domain_aliases: [], state: 'current', published_deploy: nf.live ? { id: nf.live } : null });
    if (method === 'POST' && /^\/sites\/[^/]+\/deploys$/.test(p)) {
      const b = JSON.parse(init.body); const id = `dep${nf.nextId++}`;
      nf.deploys.push({ id, files: b.files });
      return json({ id, required: [...new Set(Object.values(b.files))].filter((d) => !nf.has.has(d)) });
    }
    if (method === 'PUT' && /^\/deploys\/[^/]+\/files\//.test(p)) { const bytes = new Uint8Array(await new Response(init.body).arrayBuffer()); nf.has.set(await sha1(bytes), bytes); return json({}); }
    if (method === 'GET' && /^\/deploys\/[^/]+$/.test(p)) { const id = p.split('/').pop(); nf.live = id; return json({ id, state: 'ready' }); }
    return json({}, 404);
  }
  if (u.pathname.startsWith('/storage/v1/render/image/') || u.pathname.startsWith('/storage/v1/object/authenticated/')) {
    if (iconBytes && /icon\.png/.test(u.pathname) && u.searchParams.get('format') === 'origin') return new Response(iconBytes, { status: 200 });
    return new Response(enc.encode(`img:${u.pathname}:${u.searchParams.get('width')}`), { status: 200 });
  }
  return pg(url, init);
};
// what the newest deploy holds at a path, as the host has it
const fileOf = (path, at = -1) => { const d = nf.deploys.at(at); const sha = d && d.files['/' + path.replace(/^\//, '')]; return sha ? nf.has.get(sha) : null; };
const textOf = (path, at) => { const b = fileOf(path, at); return b ? dec.decode(b) : ''; };

const P = '../../supabase/functions/presence';
const { handlePublish, republishForAddress } = await import(`${P}/routes/publish.ts`);
const { handleChanges } = await import(`${P}/routes/room.ts`);
const I = await import(`${P}/lib/icon_png.ts`);
const F = await import(`${P}/lib/icon_files.ts`);
const H = await import(`${P}/lib/domain_health.ts`);
const { renderSnapshot } = await import(`${P}/lib/render.ts`);
const { fixture, TEMPLATES } = await import('./full_fixture.mjs');

const site = { id: SITE, client_id: 'client-a', status: 'ready', last_published_at: null, template_slug: 'restaurant-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: 'nf1', edition: 'presence' };
const hours = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: day === 'sun', intervals: day === 'sun' ? [] : [{ open: '09:00', close: '17:00' }] }));
function seed() {
  db.reset({
    presence_sites: [{ ...site, offline_at: null, next_window_at: null }],
    presence_identity: [{ site_id: SITE, business_name: 'Sample Cafe', tagline: 'Good food', description: 'A neighbourhood cafe.', phone: '555-0100', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
    presence_locations: [{ id: LOC, site_id: SITE, address_line1: '1 Main St', city: 'Town', region: 'CA', postal_code: '90000', country: 'US', timezone: 'America/Los_Angeles', hours, holiday_exceptions: [], temporarily_closed: false, created_at: '2026-01-01T00:00:00Z' }],
    presence_offerings: [{ id: OFFER, site_id: SITE, name: 'Dish', category: 'Mains', description: '', price_text: '$9', media_id: MEDIA, is_visible: true, sort_order: 0, deleted_at: null, created_at: '2026-01-01T00:00:00Z' }],
    presence_testimonials: [], presence_faqs: [], presence_redirects: [], presence_dev_customizations: [], presence_reviews: [], presence_posts: [],
    presence_media: [{ id: MEDIA, site_id: SITE, storage_path: `presence-media/${SITE}/photo.jpg`, alt_text: 'A plate', mime: 'image/jpeg', width: 1600, height: 1000, focal_x: null, focal_y: null, deleted_at: null }],
    presence_settings: [{ site_id: SITE, category_order: [], nav: null, blocks: [], pages: [] }],
    presence_content_library: [],
    presence_publishes: [], presence_snapshots: [], presence_change_events: [], presence_page_locks: [], presence_plan_notices: [],
  });
}
const OWNER = { kind: 'client', userId: 'u1', email: 'owner@example.com' };
const answer = async (res) => ({ status: res.status, body: await res.json() });
const siteRow = () => db.tables.presence_sites[0];
const publish = () => quiet(async () => answer(await handlePublish(null, { ...siteRow() }, OWNER, {})));
const changes = async () => (await answer(await handleChanges({ ...siteRow() }, {}))).body?.data;
// a domain change, a moment after the newest publish (the stand-in database keeps its own clock)
const domainEvent = (summary) => { const last = db.tables.presence_publishes.map((p) => String(p.created_at)).sort().at(-1) || '2026-11-08T12:00:00Z'; db.tables.presence_change_events.push({ id: crypto.randomUUID(), site_id: SITE, entity_type: 'domain', action: 'create', summary, created_at: new Date(Date.parse(last) + 500).toISOString() }); };
const PNG = [137, 80, 78, 71, 13, 10, 26, 10];
const startsWith = (b, head) => !!b && head.every((x, i) => b[i] === x);

// ═══ 528. the icons, drawn ═══
{
  // every template's letter icon, as it publishes (the site's accent on it)
  const drawn = [];
  for (const slug of TEMPLATES) {
    const svg = String((await renderSnapshot(fixture(slug), { baseUrl: 'https://example.com' }))['favicon.svg'] || '');
    const spec = I.iconSpecFromSvg(svg);
    const files = spec ? await I.letterIconFiles(svg) : null;
    drawn.push({ slug, spec, files });
  }
  ok('528.1: every template’s letter icon is read: its square, its letter, its kind of type', drawn.every((d) => d.spec && /^[A-Z0-9&]$/.test(d.spec.letter.charAt(0)) && d.spec.bg.length === 3), JSON.stringify(drawn.filter((d) => !d.spec).map((d) => d.slug)));
  ok('528.2: …the Georgia ones are drawn in a serif, the others in a sans', drawn.filter((d) => d.spec && d.spec.serif).map((d) => d.slug).sort().join() === ['atelier', 'meadow', 'restaurant-classic'].join() || drawn.filter((d) => d.spec && d.spec.serif).length === 3, drawn.map((d) => `${d.slug}:${d.spec && d.spec.serif}`).join(' '));
  ok('528.3: Slate’s ring is read too', !!drawn.find((d) => d.slug === 'slate')?.spec?.ring);
  for (const d of drawn) {
    const ico = d.files?.ico, touch = d.files?.touch;
    const v = ico ? new DataView(ico.buffer) : null;
    ok(`528.4 ${d.slug}: favicon.ico holds three PNG pictures, 16, 32 and 48 pixels`, !!v && v.getUint16(0, true) === 0 && v.getUint16(2, true) === 1 && v.getUint16(4, true) === 3 && [ico[6], ico[22], ico[38]].join() === '16,32,48' && startsWith(ico.subarray(v.getUint32(18, true)), PNG));
    ok(`528.5 ${d.slug}: the home-screen icon is a 180 pixel PNG`, startsWith(touch, PNG) && new DataView(touch.buffer).getUint32(16) === 180 && new DataView(touch.buffer).getUint32(20) === 180);
  }
  // the pixels: the phone's icon is a full square of the site's colour, the tab's has rounded corners, the letter sits in the middle
  const spec = drawn.find((d) => d.slug === 'business-classic').spec;
  const big = I.drawIcon(spec, 180, true), small = I.drawIcon(spec, 32);
  const px = (buf, size, x, y) => [...buf.subarray((y * size + x) * 4, (y * size + x) * 4 + 4)];
  ok('528.6: the phone’s icon fills its square with the site’s own colour, corners and all (the phone rounds them)', JSON.stringify(px(big, 180, 0, 0)) === JSON.stringify([...spec.bg, 255]) && JSON.stringify(px(big, 180, 179, 179)) === JSON.stringify([...spec.bg, 255]));
  ok('528.7: the tab’s icon has rounded corners: a corner pixel is clear, the edge’s middle is the colour', px(small, 32, 0, 0)[3] < 40 && px(small, 32, 16, 0)[3] === 255);
  const inked = (buf, size) => { let n = 0; for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const [r, g, b] = px(buf, size, x, y); if (Math.abs(r - spec.ink[0]) + Math.abs(g - spec.ink[1]) + Math.abs(b - spec.ink[2]) < 30) n++; } return n; };
  ok('528.8: the letter is there, in the letter’s colour, and none of it touches the edges', inked(big, 180) > 800 && inked(small, 32) > 20 && [0, 179].every((e) => [...Array(180).keys()].every((i) => JSON.stringify(px(big, 180, e, i).slice(0, 3)) === JSON.stringify(spec.bg))), String(inked(big, 180)));
  ok('528.9: the same icon draws the same bytes every time (a publish with nothing new sends nothing)', JSON.stringify([...(await I.letterIconFiles(drawn[0].files ? String((await renderSnapshot(fixture(drawn[0].slug), { baseUrl: 'https://example.com' }))['favicon.svg']) : ''))?.touch || []].slice(0, 400)) === JSON.stringify([...drawn[0].files.touch].slice(0, 400)));
  const S = await import(`${P}/lib/icon_glyphs.ts`);
  ok('528.10: an accented letter is drawn as its plain one; a letter the set doesn’t have leaves the square alone', I.glyphFor('É', S.SANS_GLYPHS) === S.SANS_GLYPHS.glyphs.E && I.glyphFor('ö', S.SERIF_GLYPHS) === S.SERIF_GLYPHS.glyphs.O && I.glyphFor('你', S.SANS_GLYPHS) === null && I.drawIcon({ ...spec, letter: '你' }, 16).length === 16 * 16 * 4);
  ok('528.11: something that isn’t a letter icon gives no files', I.iconSpecFromSvg('<svg></svg>') === null && (await I.letterIconFiles('<svg><circle r="3"/></svg>')) === null);
  // the home-screen link
  const pages = F.withTouchIcon({ 'index.html': '<head><link rel="icon" href="/favicon.svg" type="image/svg+xml"><title>x</title></head>', 'mine.html': '<head><link rel="icon" href="/img/a.webp"><link rel="apple-touch-icon" href="/img/a.webp"></head>', 'bare.html': '<head><title>y</title></head>', 'a.css': 'x' });
  ok('528.12: a page names the home-screen icon right after its tab icon; one that names its own keeps it; a page with no icon gets it at the end of its head', pages['index.html'] === '<head><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><title>x</title></head>' && pages['mine.html'].split('apple-touch-icon').length === 2 && pages['bare.html'] === '<head><title>y</title><link rel="apple-touch-icon" href="/apple-touch-icon.png"></head>' && pages['a.css'] === 'x');
  // the owner's own picture
  const ref = { variants: { w400: '/img/abc-400.webp' } };
  const manifest = (ext) => [{ media_id: ICON, storage_path: `presence-media/${SITE}/icon.${ext}`, variants: [{ name: 'w400', width: 400, format: 'webp', output_path: '/img/abc-400.webp' }] }];
  const png = await I.encodePng(2, 2, new Uint8Array(16).fill(200));
  const fakeFetch = (bytes) => async () => new Response(bytes, { status: 200 });
  ok('528.13: the owner’s own PNG picture is used, cropped square by the photo store', JSON.stringify([...(await F.ownerIconPng(ref, manifest('png'), fakeFetch(png)))]) === JSON.stringify([...png]));
  ok('528.14: a photo that isn’t a PNG, or an answer that isn’t one, falls back to the letter icon', (await F.ownerIconPng(ref, manifest('jpg'), fakeFetch(png))) === null && (await F.ownerIconPng(ref, manifest('png'), fakeFetch(enc.encode('not a picture')))) === null && (await F.ownerIconPng(null, manifest('png'), fakeFetch(png))) === null);
  const both = await F.rootIconFiles({ 'favicon.svg': String((await renderSnapshot(fixture('harbor'), { baseUrl: 'https://example.com' }))['favicon.svg']) }, ref, manifest('png'), fakeFetch(png));
  ok('528.15: with the owner’s PNG, both files are theirs', JSON.stringify([...both['apple-touch-icon.png']]) === JSON.stringify([...png]) && new DataView(both['favicon.ico'].buffer).getUint16(4, true) === 1);
}

// ═══ 528 + 523. a real publish, then the address changes ═══
{
  seed(); resetHost();
  const first = await publish();
  ok('set-up: the first publish went live', first.status === 200 && first.body.data.status === 'live', JSON.stringify(first.body).slice(0, 200));
  const ico = fileOf('favicon.ico'), touch = fileOf('apple-touch-icon.png'), home = textOf('index.html');
  ok('528.16: the publish sends favicon.ico and the home-screen icon, so the host’s logo never stands in', startsWith(ico, [0, 0, 1, 0, 3, 0]) && startsWith(touch, PNG));
  ok('528.17: every page names the home-screen icon after its tab icon', /<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml"><link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/.test(home) && /apple-touch-icon\.png/.test(textOf('about/index.html')));
  // builder item 309: it named the built-in address, which now asks to be left out of search. With no domain yet the link names
  // no host, so on a domain connected later these same pages are never sent back to it (built_in_address_309_test.mjs)
  ok('523.1: a site on its built-in address names no host to Google yet', home.includes('<link rel="canonical" href="/">'), (home.match(/rel="canonical"[^>]*>/) || [''])[0]);
  const c0 = await changes();
  ok('523.2: with nothing new, Publish has nothing waiting', c0.count === 0 && !c0.address_waiting);
  // the domain is connected; the draft has a change the owner hasn't published
  db.tables.presence_identity[0].tagline = 'A new tagline, not published yet';
  siteRow().custom_domain = 'bakery.example';
  domainEvent('Attached domain bakery.example');
  const deploysBefore = nf.deploys.length;
  const r = await quiet(() => republishForAddress(SITE, OWNER));
  const home2 = textOf('index.html');
  ok('523.3: the live version goes up again by itself, with the new address', r.status === 'live' && nf.deploys.length === deploysBefore + 1, JSON.stringify(r));
  ok('523.4: every page now gives Google the domain: the page, the sitemap, the robots file', home2.includes('<link rel="canonical" href="https://bakery.example/">') && textOf('sitemap.xml').includes('<loc>https://bakery.example/</loc>') && textOf('robots.txt').includes('Sitemap: https://bakery.example/sitemap.xml') && !home2.includes('netlify.app/"'));
  ok('523.5: only the live version went up: the draft’s unpublished change stays in the draft', !home2.includes('A new tagline, not published yet') && home2.includes('Good food'));
  const rec = db.tables.presence_publishes.at(-1);
  ok('523.6: Versions names it for what it is', rec.kind === 'restore' && rec.change_summary === 'Published again with the new address, bakery.example', JSON.stringify(rec));
  const note = db.tables.presence_plan_notices.filter((n) => n.kind === 'site_published').at(-1);
  ok('523.7: the update says it went up with the new address, not that an earlier version came back', note && note.headline === 'Published again with the new address' && /new address/.test(note.body), JSON.stringify(note));
  ok('523.8: the icons go up again with it', startsWith(fileOf('favicon.ico'), [0, 0, 1, 0, 3, 0]));
  const c1 = await changes();
  ok('523.9: nothing about the address waits any more; the draft’s own change does', !c1.address_waiting && c1.count === 1, JSON.stringify(c1).slice(0, 300));
  // the main name switched while publishing can't happen: offline here
  siteRow().custom_domain = 'www.bakery.example';
  domainEvent('Made www.bakery.example the main name (bakery.example sends visitors there)');
  siteRow().offline_at = '2026-11-30T15:00:00Z';
  const off = await quiet(() => republishForAddress(SITE, OWNER));
  ok('523.10: a site that is offline is left: Back online draws the new address anyway', off.status === 'skipped' && off.why === 'offline');
  siteRow().offline_at = null;
  const c2 = await changes();
  ok('523.11: until it goes up, Publish shows the address change as waiting, first, with the new address', c2.address_waiting === true && c2.count === 2 && c2.changes[0].section === 'site' && c2.changes[0].sentence === 'Every page gives Google www.bakery.example as its address.', JSON.stringify(c2.changes));
  const pub = await publish();
  const c3 = await changes();
  ok('523.12: a publish carries it, and nothing waits any more', pub.status === 200 && textOf('index.html').includes('<link rel="canonical" href="https://www.bakery.example/">') && !c3.address_waiting && c3.count === 0, JSON.stringify(c3).slice(0, 200));
  domainEvent('Added oldname.example, which forwards to www.bakery.example');
  const c4 = await changes();
  ok('523.13: a domain forwarding here waits for a publish too, said in its own words', c4.address_waiting === true && c4.changes[0].sentence === 'Your list of domains that forward here goes live.');
  seed(); resetHost();
  ok('523.14: a site never published has nothing to go up again', (await quiet(() => republishForAddress(SITE, OWNER))).status === 'skipped' && nf.deploys.length === 0);
}

// ═══ 523. the domain check says what the pages give Google ═══
{
  const names = [{ name: 'bakery.example', points: true, leftovers: [] }];
  const base = { domain: 'bakery.example', names, padlockOn: true, padlockNames: ['bakery.example'], serving: 'latest' };
  const good = H.domainChecklist({ ...base, canonical: 'https://bakery.example/' });
  const stale = H.domainChecklist({ ...base, canonical: 'https://presence-a1.netlify.app/' });
  ok('523.15: pages that give Google the domain pass a line of their own', good.some((l) => l.key === 'address' && l.ok && l.words === 'Your pages give Google bakery.example as their address') && H.checklistOk(good));
  ok('523.16: pages that still give the built-in address hold "live" back and say what fixes it', stale.some((l) => l.key === 'address' && !l.ok && l.words === 'Your pages still give Google presence-a1.netlify.app as their address. Publish again and they give bakery.example') && !H.checklistOk(stale));
  ok('523.17: no line when the domain shows something else, or names no address (the list is as before)', !H.domainChecklist({ ...base, serving: 'other', canonical: 'https://x.example/' }).some((l) => l.key === 'address') && !H.domainChecklist(base).some((l) => l.key === 'address'));
  ok('523.18: the address is read from the page’s own link', H.canonicalOf('<head><link rel="canonical" href="https://bakery.example/menu/"></head>') === 'https://bakery.example/menu/' && H.canonicalOf("<link href='https://a.example/' rel=canonical>") === 'https://a.example/' && H.canonicalOf('<p>no link</p>') === null && H.canonicalHost('https://WWW.Bakery.example/x') === 'www.bakery.example');
}

restoreClock();
console.log(`\n════ NEW ADDRESS + ICONS (items 523, 528): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
